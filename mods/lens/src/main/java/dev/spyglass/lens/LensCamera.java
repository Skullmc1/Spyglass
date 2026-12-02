package dev.spyglass.lens;

public final class LensCamera {
    private static volatile boolean active = false;
    private static volatile double x = 0.0;
    private static volatile double y = 64.0;
    private static volatile double z = 0.0;
    private static volatile float yaw = 0.0f;
    private static volatile float pitch = 0.0f;
    private static volatile float roll = 0.0f;
    private static volatile Float fovOverride = null;
    private static volatile boolean hideHand = false;

    // Follow / tracking camera state (pure Java — shared across all MC versions)
    private static volatile boolean followActive = false;
    private static volatile String followTarget = "self";
    private static volatile String followMode = "over_shoulder";
    private static volatile double followOffsetX = 0.0;
    private static volatile double followOffsetY = 2.0;
    private static volatile double followOffsetZ = -4.0;
    private static volatile double followDistance = 4.2;
    private static volatile double followHeightOffset = 1.7;
    private static volatile double followShoulderOffset = 0.65;
    private static volatile double followOrbitSpeedDegPerSec = 45.0;
    private static volatile double followStartAngleDeg = 0.0;
    private static volatile double followLookOffsetX = 0.0;
    private static volatile double followLookOffsetY = 1.25;
    private static volatile double followLookOffsetZ = 0.0;
    private static volatile double followSmoothing = 0.22;
    private static volatile long followStartNanos = 0L;
    private static volatile long followLastUpdateNanos = 0L;
    private static volatile boolean followInitialized = false;

    private LensCamera() {}

    public static void set(double cx, double cy, double cz, float cyaw, float cpitch, Float fov, boolean hide) {
        set(cx, cy, cz, cyaw, cpitch, 0.0f, fov, hide);
    }

    public static void set(double cx, double cy, double cz, float cyaw, float cpitch, float croll, Float fov, boolean hide) {
        followActive = false;
        followInitialized = false;
        x = cx;
        y = cy;
        z = cz;
        yaw = cyaw;
        pitch = cpitch;
        roll = croll;
        fovOverride = fov;
        hideHand = hide;
        active = true;
    }

    public static void startFollow(
            String target,
            String mode,
            double offsetX,
            double offsetY,
            double offsetZ,
            double distance,
            double heightOffset,
            double shoulderOffset,
            double orbitSpeedDegPerSec,
            double startAngleDeg,
            double lookOffsetX,
            double lookOffsetY,
            double lookOffsetZ,
            double smoothing,
            float croll,
            Float fov,
            boolean hide
    ) {
        followTarget = (target != null && !target.isBlank()) ? target : "self";
        followMode = (mode != null && !mode.isBlank()) ? mode.toLowerCase(java.util.Locale.ROOT) : "over_shoulder";
        followOffsetX = offsetX;
        followOffsetY = offsetY;
        followOffsetZ = offsetZ;
        followDistance = Math.max(0.25, distance);
        followHeightOffset = heightOffset;
        followShoulderOffset = shoulderOffset;
        followOrbitSpeedDegPerSec = orbitSpeedDegPerSec;
        followStartAngleDeg = startAngleDeg;
        followLookOffsetX = lookOffsetX;
        followLookOffsetY = lookOffsetY;
        followLookOffsetZ = lookOffsetZ;
        followSmoothing = Math.max(0.0, Math.min(0.99, smoothing));
        roll = croll;
        fovOverride = fov;
        hideHand = hide;
        long now = System.nanoTime();
        followStartNanos = now;
        followLastUpdateNanos = now;
        followInitialized = false;
        followActive = true;
        active = true;
    }

    public static void updateFollowPose(double targetX, double targetY, double targetZ, float targetYawDeg) {
        if (!followActive) return;
        long now = System.nanoTime();
        double elapsedSec = Math.max(0.0, (now - followStartNanos) / 1_000_000_000.0);
        double dtSec = Math.max(0.0, Math.min(0.1, (now - followLastUpdateNanos) / 1_000_000_000.0));
        followLastUpdateNanos = now;

        double desX;
        double desY;
        double desZ;
        switch (followMode) {
            case "offset" -> {
                desX = targetX + followOffsetX;
                desY = targetY + followOffsetY;
                desZ = targetZ + followOffsetZ;
            }
            case "orbit" -> {
                double angleRad = Math.toRadians(followStartAngleDeg + followOrbitSpeedDegPerSec * elapsedSec);
                desX = targetX + Math.sin(angleRad) * followDistance;
                desY = targetY + followHeightOffset;
                desZ = targetZ + Math.cos(angleRad) * followDistance;
            }
            default -> {
                // over_shoulder: behind target facing yaw + optional right-shoulder lateral offset
                double yawRad = Math.toRadians(targetYawDeg);
                double fwdX = -Math.sin(yawRad);
                double fwdZ = Math.cos(yawRad);
                double rightX = -Math.cos(yawRad);
                double rightZ = -Math.sin(yawRad);
                desX = targetX - fwdX * followDistance + rightX * followShoulderOffset;
                desY = targetY + followHeightOffset;
                desZ = targetZ - fwdZ * followDistance + rightZ * followShoulderOffset;
            }
        }

        double lookX = targetX + followLookOffsetX;
        double lookY = targetY + followLookOffsetY;
        double lookZ = targetZ + followLookOffsetZ;

        if (!followInitialized || followSmoothing <= 0.001) {
            x = desX;
            y = desY;
            z = desZ;
            followInitialized = true;
        } else {
            double alpha = 1.0 - Math.pow(followSmoothing, dtSec * 20.0);
            alpha = Math.max(0.0, Math.min(1.0, alpha));
            x = x + (desX - x) * alpha;
            y = y + (desY - y) * alpha;
            z = z + (desZ - z) * alpha;
        }

        double lx = lookX - x;
        double ly = lookY - y;
        double lz = lookZ - z;
        double horiz = Math.hypot(lx, lz);
        float desYaw = (float) Math.toDegrees(Math.atan2(-lx, lz));
        float desPitch = (float) (-Math.toDegrees(Math.atan2(ly, Math.max(1e-6, horiz))));

        if (followSmoothing <= 0.001 || dtSec <= 1e-6) {
            yaw = desYaw;
            pitch = desPitch;
        } else {
            double rotAlpha = 1.0 - Math.pow(followSmoothing * 0.65, dtSec * 20.0);
            rotAlpha = Math.max(0.0, Math.min(1.0, rotAlpha));
            float diffYaw = wrapDegrees(desYaw - yaw);
            yaw = yaw + (float) (diffYaw * rotAlpha);
            pitch = pitch + (float) ((desPitch - pitch) * rotAlpha);
        }
    }

    private static float wrapDegrees(float deg) {
        float d = deg % 360.0f;
        if (d >= 180.0f) d -= 360.0f;
        if (d < -180.0f) d += 360.0f;
        return d;
    }

    public static void setHideHand(boolean hide) {
        hideHand = hide;
    }

    public static void reset() {
        active = false;
        followActive = false;
        followInitialized = false;
        roll = 0.0f;
        fovOverride = null;
        hideHand = false;
    }

    public static boolean isActive() {
        return active;
    }

    public static boolean isFollowActive() {
        return followActive;
    }

    public static String getFollowTarget() {
        return followTarget;
    }

    public static double getX() {
        return x;
    }

    public static double getY() {
        return y;
    }

    public static double getZ() {
        return z;
    }

    public static float getYaw() {
        return yaw;
    }

    public static float getPitch() {
        return pitch;
    }

    public static float getRoll() {
        return roll;
    }

    public static boolean hasFovOverride() {
        return fovOverride != null;
    }

    public static float getFov() {
        return fovOverride != null ? fovOverride : 70.0f;
    }

    public static boolean isHideHand() {
        return hideHand || active;
    }
}

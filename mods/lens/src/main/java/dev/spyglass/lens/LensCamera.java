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

    private LensCamera() {}

    public static void set(double cx, double cy, double cz, float cyaw, float cpitch, Float fov, boolean hide) {
        set(cx, cy, cz, cyaw, cpitch, 0.0f, fov, hide);
    }

    public static void set(double cx, double cy, double cz, float cyaw, float cpitch, float croll, Float fov, boolean hide) {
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

    public static void setHideHand(boolean hide) {
        hideHand = hide;
    }

    public static void reset() {
        active = false;
        roll = 0.0f;
        fovOverride = null;
        hideHand = false;
    }

    public static boolean isActive() {
        return active;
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

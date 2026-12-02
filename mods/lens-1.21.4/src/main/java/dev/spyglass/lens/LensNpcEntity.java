package dev.spyglass.lens;

import com.mojang.authlib.GameProfile;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.player.RemotePlayer;
import net.minecraft.network.chat.Component;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.player.PlayerModelPart;
import net.minecraft.world.phys.Vec3;

public final class LensNpcEntity extends RemotePlayer {
    private final String npcId;
    private Component customDisplayName;
    private boolean nameTagVisible = true;

    private boolean moving = false;
    private boolean sprintingMove = false;
    private double moveStartX;
    private double moveStartY;
    private double moveStartZ;
    private double moveEndX;
    private double moveEndY;
    private double moveEndZ;
    private float moveStartYaw;
    private float moveStartPitch;
    private float moveEndYaw;
    private float moveEndPitch;
    private boolean explicitYaw = false;
    private long moveStartNanos = 0L;
    private long moveDurationNanos = 0L;
    private String moveEasing = "ease_in_out";
    private Vec3 lookAtTarget = null;

    public LensNpcEntity(ClientLevel level, GameProfile profile, String npcId) {
        super(level, profile);
        this.npcId = npcId;
        this.customDisplayName = Component.literal(profile.getName());
        this.noPhysics = true;
    }

    public String getNpcId() {
        return npcId;
    }

    public Component getCustomDisplayName() {
        return customDisplayName;
    }

    public void setCustomDisplayName(String name) {
        this.customDisplayName = (name == null || name.isBlank()) ? null : Component.literal(name);
    }

    public boolean isNameTagVisible() {
        return nameTagVisible;
    }

    public void setNameTagVisible(boolean visible) {
        this.nameTagVisible = visible;
    }

    public void setLookAtTarget(Vec3 target) {
        this.lookAtTarget = target;
        if (target != null) {
            applyLookAt(target);
        }
    }

    public void snapPose(double x, double y, double z, float yaw, float pitch, Float headYaw) {
        this.moving = false;
        this.sprintingMove = false;
        this.setSprinting(false);
        this.setPos(x, y, z);
        this.xo = x;
        this.yo = y;
        this.zo = z;
        this.setYRot(yaw);
        this.yRotO = yaw;
        this.setXRot(pitch);
        this.xRotO = pitch;
        float hy = headYaw != null ? headYaw : yaw;
        this.yHeadRot = hy;
        this.yHeadRotO = hy;
        this.yBodyRot = yaw;
        this.yBodyRotO = yaw;
        this.walkAnimation.setSpeed(0.0f);
        this.xCloak = x; this.xCloakO = x;
        this.yCloak = y; this.yCloakO = y;
        this.zCloak = z; this.zCloakO = z;
    }

    public void startMove(
            double targetX,
            double targetY,
            double targetZ,
            Float targetYaw,
            Float targetPitch,
            long durationMs,
            String easing,
            boolean sprint
    ) {
        this.moveStartX = this.getX();
        this.moveStartY = this.getY();
        this.moveStartZ = this.getZ();
        this.moveEndX = targetX;
        this.moveEndY = targetY;
        this.moveEndZ = targetZ;
        this.moveStartYaw = this.getYRot();
        this.moveStartPitch = this.getXRot();
        this.explicitYaw = targetYaw != null;
        if (targetYaw != null) {
            this.moveEndYaw = targetYaw;
        } else {
            double dx = targetX - this.moveStartX;
            double dz = targetZ - this.moveStartZ;
            if (dx * dx + dz * dz > 1e-6) {
                this.moveEndYaw = (float) (Math.toDegrees(Math.atan2(-dx, dz)));
            } else {
                this.moveEndYaw = this.moveStartYaw;
            }
        }
        this.moveEndPitch = targetPitch != null ? targetPitch : this.moveStartPitch;
        this.moveStartNanos = System.nanoTime();
        this.moveDurationNanos = Math.max(1L, durationMs) * 1_000_000L;
        this.moveEasing = easing != null ? easing : "ease_in_out";
        this.sprintingMove = sprint;
        this.setSprinting(sprint);
        this.moving = true;
    }

    private void applyLookAt(Vec3 target) {
        double dx = target.x - this.getX();
        double dy = target.y - (this.getY() + this.getEyeHeight());
        double dz = target.z - this.getZ();
        double horiz = Math.sqrt(dx * dx + dz * dz);
        if (horiz > 1e-5 || Math.abs(dy) > 1e-5) {
            float yaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
            float pitch = (float) -Math.toDegrees(Math.atan2(dy, Math.max(1e-5, horiz)));
            this.yHeadRot = yaw;
            this.setYRot(yaw);
            this.yBodyRot = yaw;
            this.setXRot(pitch);
        }
    }

    @Override
    public boolean isModelPartShown(PlayerModelPart part) {
        return true;
    }

    @Override
    public boolean isPushable() {
        return false;
    }

    @Override
    public boolean shouldRenderAtSqrDistance(double distSqr) {
        return distSqr < 65536.0;
    }

    @Override
    public void tick() {
        this.xo = this.getX();
        this.yo = this.getY();
        this.zo = this.getZ();
        this.yRotO = this.getYRot();
        this.xRotO = this.getXRot();
        this.yHeadRotO = this.yHeadRot;
        this.yBodyRotO = this.yBodyRot;
        this.tickCount++;
        this.updateSwingTime();

        if (this.moving) {
            double rawT = (double) (System.nanoTime() - this.moveStartNanos) / (double) this.moveDurationNanos;
            double clamped = Mth.clamp(rawT, 0.0, 1.0);
            double t = applyEasing(clamped, this.moveEasing);
            double nx = Mth.lerp(t, this.moveStartX, this.moveEndX);
            double ny = Mth.lerp(t, this.moveStartY, this.moveEndY);
            double nz = Mth.lerp(t, this.moveStartZ, this.moveEndZ);
            double dx = nx - this.getX();
            double dy = ny - this.getY();
            double dz = nz - this.getZ();
            this.setPos(nx, ny, nz);

            float yaw = lerpAngle(this.moveStartYaw, this.moveEndYaw, (float) t);
            float pitch = Mth.lerp((float) t, this.moveStartPitch, this.moveEndPitch);
            this.setYRot(yaw);
            this.yBodyRot = yaw;
            this.yHeadRot = yaw;
            this.setXRot(pitch);

            float stepDist = (float) Math.hypot(dx, dz);
            float walkSpeed = Math.min(stepDist * (this.sprintingMove ? 6.5f : 4.5f), 1.0f);
            this.walkAnimation.update(walkSpeed, 0.4f, this.sprintingMove ? 1.35f : 1.0f);
            tickCloakSpring();

            if (rawT >= 1.0) {
                this.moving = false;
                this.sprintingMove = false;
                this.setSprinting(false);
                this.setPos(this.moveEndX, this.moveEndY, this.moveEndZ);
                this.walkAnimation.update(0.0f, 0.4f, 1.0f);
            }
        } else {
            this.walkAnimation.update(0.0f, 0.4f, 1.0f);
            tickCloakSpring();
        }

        if (this.lookAtTarget != null) {
            applyLookAt(this.lookAtTarget);
        }
    }

    @Override
    public void aiStep() {
        // Controlled strictly by LensNpcEntity.tick() to avoid gravity/network drift
    }

    private void tickCloakSpring() {
        this.xCloakO = this.xCloak;
        this.yCloakO = this.yCloak;
        this.zCloakO = this.zCloak;
        double dx = this.getX() - this.xCloak;
        double dy = this.getY() - this.yCloak;
        double dz = this.getZ() - this.zCloak;
        if (Math.abs(dx) > 10.0) { this.xCloak = this.getX(); this.xCloakO = this.xCloak; }
        if (Math.abs(dz) > 10.0) { this.zCloak = this.getZ(); this.zCloakO = this.zCloak; }
        if (Math.abs(dy) > 10.0) { this.yCloak = this.getY(); this.yCloakO = this.yCloak; }
        this.xCloak += dx * 0.25;
        this.zCloak += dz * 0.25;
        this.yCloak += dy * 0.25;
    }

    private static float lerpAngle(float from, float to, float t) {
        float delta = Mth.wrapDegrees(to - from);
        return from + delta * t;
    }

    private static double applyEasing(double t, String easing) {
        return switch (easing) {
            case "linear" -> t;
            case "ease_out" -> 1.0 - Math.pow(1.0 - t, 3.0);
            default -> t < 0.5 ? 4.0 * t * t * t : 1.0 - Math.pow(-2.0 * t + 2.0, 3.0) / 2.0;
        };
    }
}

package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensCamera;
import dev.spyglass.lens.LensRpcRouter;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockGetter;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Camera.class)
public abstract class CameraMixin {
    @Shadow
    private boolean initialized;

    @Shadow
    private BlockGetter level;

    @Shadow
    private Entity entity;

    @Shadow
    private boolean detached;

    @Shadow
    @Final
    private Quaternionf rotation;

    @Shadow
    @Final
    private Vector3f forwards;

    @Shadow
    @Final
    private Vector3f up;

    @Shadow
    @Final
    private Vector3f left;

    @Shadow
    protected abstract void setRotation(float yRot, float xRot);

    @Shadow
    protected abstract void setPosition(double x, double y, double z);

    @Inject(method = "setup", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideCameraPose(
            BlockGetter level,
            Entity entity,
            boolean detached,
            boolean thirdPersonReverse,
            float partialTick,
            CallbackInfo ci
    ) {
        if (LensCamera.isActive()) {
            if (LensCamera.isFollowActive()) {
                LensRpcRouter.updateFollowCamera(Minecraft.getInstance(), partialTick);
            }
            this.initialized = true;
            this.level = level;
            this.entity = entity;
            this.detached = true;
            this.setRotation(LensCamera.getYaw(), LensCamera.getPitch());
            float roll = LensCamera.getRoll();
            if (Math.abs(roll) > 1e-4f) {
                float rad = (float) Math.toRadians(roll);
                this.rotation.rotateZ(rad);
                this.up.rotateAxis(rad, this.forwards.x, this.forwards.y, this.forwards.z);
                this.left.rotateAxis(rad, this.forwards.x, this.forwards.y, this.forwards.z);
            }
            this.setPosition(LensCamera.getX(), LensCamera.getY(), LensCamera.getZ());
            ci.cancel();
        }
    }
}

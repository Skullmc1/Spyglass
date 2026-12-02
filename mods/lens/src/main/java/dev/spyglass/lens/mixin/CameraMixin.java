package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensCamera;
import dev.spyglass.lens.LensRpcRouter;
import net.minecraft.client.Camera;
import net.minecraft.client.Minecraft;
import org.joml.Quaternionf;
import org.joml.Vector3f;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(Camera.class)
public abstract class CameraMixin {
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

    @Inject(method = "alignWithEntity", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideCameraPose(float partialTick, CallbackInfo ci) {
        if (LensCamera.isActive()) {
            if (LensCamera.isFollowActive()) {
                LensRpcRouter.updateFollowCamera(Minecraft.getInstance(), partialTick);
            }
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

    @Inject(method = "calculateFov", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideFov(float partialTick, CallbackInfoReturnable<Float> cir) {
        if (LensCamera.hasFovOverride()) {
            cir.setReturnValue(LensCamera.getFov());
        }
    }
}

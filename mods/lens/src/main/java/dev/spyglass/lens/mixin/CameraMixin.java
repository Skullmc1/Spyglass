package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensCamera;
import net.minecraft.client.Camera;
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
    protected abstract void setRotation(float yRot, float xRot);

    @Shadow
    protected abstract void setPosition(double x, double y, double z);

    @Inject(method = "alignWithEntity", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideCameraPose(float partialTick, CallbackInfo ci) {
        if (LensCamera.isActive()) {
            this.detached = true;
            this.setRotation(LensCamera.getYaw(), LensCamera.getPitch());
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

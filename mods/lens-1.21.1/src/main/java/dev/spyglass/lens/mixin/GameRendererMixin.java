package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensCamera;
import net.minecraft.client.Camera;
import net.minecraft.client.renderer.GameRenderer;
import org.joml.Matrix4f;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(GameRenderer.class)
public final class GameRendererMixin {
    @Inject(method = "renderItemInHand", at = @At("HEAD"), cancellable = true)
    private void spyglass$hideHand(Camera camera, float partialTick, Matrix4f projectionMatrix, CallbackInfo ci) {
        if (LensCamera.isHideHand()) {
            ci.cancel();
        }
    }

    @Inject(method = "getFov", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideFov(
            Camera camera,
            float partialTick,
            boolean useFovSetting,
            CallbackInfoReturnable<Double> cir
    ) {
        if (LensCamera.hasFovOverride()) {
            cir.setReturnValue((double) LensCamera.getFov());
        }
    }
}

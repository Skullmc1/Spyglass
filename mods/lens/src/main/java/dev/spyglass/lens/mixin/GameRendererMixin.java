package dev.spyglass.lens.mixin;

import com.mojang.renderpearl.api.textures.GpuTextureView;
import dev.spyglass.lens.LensCamera;
import net.minecraft.client.renderer.GameRenderer;
import net.minecraft.client.renderer.state.level.CameraRenderState;
import net.minecraft.client.renderer.state.level.PlayerRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(GameRenderer.class)
public final class GameRendererMixin {
    @Inject(method = "renderItemInHand", at = @At("HEAD"), cancellable = true)
    private void spyglass$hideHand(
            CameraRenderState cameraState,
            PlayerRenderState playerState,
            GpuTextureView target,
            CallbackInfo ci
    ) {
        if (LensCamera.isHideHand()) {
            ci.cancel();
        }
    }
}

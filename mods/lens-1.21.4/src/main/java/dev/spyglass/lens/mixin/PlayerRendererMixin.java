package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensSkinManager;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.entity.player.PlayerRenderer;
import net.minecraft.client.renderer.entity.state.PlayerRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(PlayerRenderer.class)
public abstract class PlayerRendererMixin {
    @Inject(
            method = "extractRenderState(Lnet/minecraft/client/player/AbstractClientPlayer;Lnet/minecraft/client/renderer/entity/state/PlayerRenderState;F)V",
            at = @At("TAIL")
    )
    private void spyglass$overrideNameTag(AbstractClientPlayer entity, PlayerRenderState state, float partialTick, CallbackInfo ci) {
        LensSkinManager.NameOverride override = LensSkinManager.resolveNameOverride(entity);
        if (override == null) return;
        if (Boolean.FALSE.equals(override.showNameTag())) {
            state.nameTag = null;
        } else if (override.displayName() != null) {
            state.nameTag = override.displayName();
        }
    }
}

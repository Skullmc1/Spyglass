package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensSkinManager;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.entity.player.PlayerRenderer;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyVariable;

@Mixin(PlayerRenderer.class)
public abstract class PlayerRendererMixin {
    @ModifyVariable(
            method = "renderNameTag(Lnet/minecraft/client/player/AbstractClientPlayer;Lnet/minecraft/network/chat/Component;Lcom/mojang/blaze3d/vertex/PoseStack;Lnet/minecraft/client/renderer/MultiBufferSource;IF)V",
            at = @At("HEAD"),
            argsOnly = true,
            ordinal = 0
    )
    private Component spyglass$overrideDisplayName(Component original, AbstractClientPlayer entity) {
        LensSkinManager.NameOverride override = LensSkinManager.resolveNameOverride(entity);
        if (override != null && override.displayName() != null) {
            return override.displayName();
        }
        return original;
    }
}

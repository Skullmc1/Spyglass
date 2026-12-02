package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensSkinManager;
import net.minecraft.client.entity.ClientAvatarEntity;
import net.minecraft.client.renderer.entity.player.AvatarRenderer;
import net.minecraft.client.renderer.entity.state.AvatarRenderState;
import net.minecraft.world.entity.Avatar;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(AvatarRenderer.class)
public abstract class AvatarRendererMixin<T extends Avatar & ClientAvatarEntity> {
    @Inject(
            method = "shouldShowName(Lnet/minecraft/world/entity/Avatar;D)Z",
            at = @At("HEAD"),
            cancellable = true
    )
    private void spyglass$overrideShouldShowName(T entity, double distSqr, CallbackInfoReturnable<Boolean> cir) {
        LensSkinManager.NameOverride override = LensSkinManager.resolveNameOverride(entity);
        if (override != null && override.showNameTag() != null) {
            cir.setReturnValue(override.showNameTag());
        }
    }

    @Inject(
            method = "extractRenderState(Lnet/minecraft/world/entity/Avatar;Lnet/minecraft/client/renderer/entity/state/AvatarRenderState;F)V",
            at = @At("TAIL")
    )
    private void spyglass$overrideNameTag(T entity, AvatarRenderState state, float partialTick, CallbackInfo ci) {
        LensSkinManager.NameOverride override = LensSkinManager.resolveNameOverride(entity);
        if (override == null) {
            return;
        }
        if (Boolean.FALSE.equals(override.showNameTag())) {
            state.nameTag = null;
        } else if (override.displayName() != null) {
            state.nameTag = override.displayName();
        }
    }
}

package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensSkinManager;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.entity.LivingEntityRenderer;
import net.minecraft.world.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(LivingEntityRenderer.class)
public abstract class LivingEntityRendererMixin<T extends LivingEntity> {
    @Inject(method = "shouldShowName(Lnet/minecraft/world/entity/LivingEntity;D)Z", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideShouldShowName(T entity, double distSqr, CallbackInfoReturnable<Boolean> cir) {
        if (entity instanceof AbstractClientPlayer acp) {
            LensSkinManager.NameOverride override = LensSkinManager.resolveNameOverride(acp);
            if (override != null && override.showNameTag() != null) {
                cir.setReturnValue(override.showNameTag());
            }
        }
    }
}

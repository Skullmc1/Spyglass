package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensSkinManager;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.world.entity.player.PlayerSkin;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(AbstractClientPlayer.class)
public abstract class AbstractClientPlayerMixin {
    @Inject(method = "getSkin", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideSkin(CallbackInfoReturnable<PlayerSkin> cir) {
        PlayerSkin override = LensSkinManager.resolveSkin((AbstractClientPlayer) (Object) this);
        if (override != null) {
            cir.setReturnValue(override);
        }
    }
}

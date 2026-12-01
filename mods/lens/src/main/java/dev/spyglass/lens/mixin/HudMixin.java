package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensTelemetry;
import net.minecraft.client.gui.Hud;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Hud.class)
public final class HudMixin {
    @Inject(method = "setTitle", at = @At("HEAD"))
    private void spyglass$onSetTitle(Component title, CallbackInfo ci) {
        LensTelemetry.onTitle(title != null ? title.getString() : null);
    }

    @Inject(method = "setSubtitle", at = @At("HEAD"))
    private void spyglass$onSetSubtitle(Component subtitle, CallbackInfo ci) {
        LensTelemetry.onSubtitle(subtitle != null ? subtitle.getString() : null);
    }

    @Inject(method = "setOverlayMessage", at = @At("HEAD"))
    private void spyglass$onSetOverlayMessage(Component message, boolean tinted, CallbackInfo ci) {
        LensTelemetry.onActionBar(message != null ? message.getString() : null);
    }

    @Inject(method = "clearTitles", at = @At("HEAD"))
    private void spyglass$onClearTitles(CallbackInfo ci) {
        LensTelemetry.onClearTitles();
    }
}

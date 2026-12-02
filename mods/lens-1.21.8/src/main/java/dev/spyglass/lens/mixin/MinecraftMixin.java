package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensBootstrap;
import dev.spyglass.lens.LensRpcRouter;
import dev.spyglass.lens.LensTelemetry;
import dev.spyglass.lens.LensVirtualMouse;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.Screen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Minecraft.class)
public final class MinecraftMixin {
    @Inject(method = "setScreen", at = @At("HEAD"))
    private void spyglass$onSetScreen(Screen screen, CallbackInfo ci) {
        if (screen == null) {
            LensVirtualMouse.clear();
        }
        LensTelemetry.onScreenChange(screen);
    }

    @Inject(method = "runTick", at = @At("RETURN"))
    private void spyglass$onRenderFrame(boolean renderLevel, CallbackInfo ci) {
        LensRpcRouter router = LensBootstrap.getRouter();
        if (router != null) {
            router.onRenderFrame((Minecraft) (Object) this);
        }
    }
}

package dev.spyglass.lens.mixin;

import com.mojang.blaze3d.platform.Window;
import dev.spyglass.lens.LensBootstrap;
import org.lwjgl.sdl.SDLVideo;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyArg;

@Mixin(Window.class)
public abstract class WindowMixin {
    @ModifyArg(
            method = "createWindow",
            at = @At(
                    value = "INVOKE",
                    target = "Lcom/mojang/renderpearl/api/device/GpuBackend;createWindow(Ljava/lang/String;IIJ)J"
            ),
            index = 3
    )
    private long spyglass$hideBackgroundWindow(long flags) {
        if (LensBootstrap.isBackgroundMode()) {
            return flags | SDLVideo.SDL_WINDOW_HIDDEN;
        }
        return flags;
    }
}

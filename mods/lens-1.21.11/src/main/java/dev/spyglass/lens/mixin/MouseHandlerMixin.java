package dev.spyglass.lens.mixin;

import com.mojang.blaze3d.platform.Window;
import dev.spyglass.lens.LensVirtualMouse;
import net.minecraft.client.Minecraft;
import net.minecraft.client.MouseHandler;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(MouseHandler.class)
public final class MouseHandlerMixin {
    @Inject(method = "xpos()D", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideRawX(CallbackInfoReturnable<Double> cir) {
        if (LensVirtualMouse.isActive()) {
            Window w = Minecraft.getInstance().getWindow();
            if (w != null) {
                cir.setReturnValue(LensVirtualMouse.getGuiX() * w.getGuiScale());
            }
        }
    }

    @Inject(method = "ypos()D", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideRawY(CallbackInfoReturnable<Double> cir) {
        if (LensVirtualMouse.isActive()) {
            Window w = Minecraft.getInstance().getWindow();
            if (w != null) {
                cir.setReturnValue(LensVirtualMouse.getGuiY() * w.getGuiScale());
            }
        }
    }
}

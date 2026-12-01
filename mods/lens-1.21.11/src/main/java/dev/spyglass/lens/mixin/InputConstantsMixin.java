package dev.spyglass.lens.mixin;

import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.Window;
import dev.spyglass.lens.LensVirtualMouse;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(InputConstants.class)
public final class InputConstantsMixin {
    @Inject(method = "isKeyDown", at = @At("HEAD"), cancellable = true)
    private static void spyglass$virtualModifiers(Window window, int key, CallbackInfoReturnable<Boolean> cir) {
        if (LensVirtualMouse.isShiftHeld() && (key == InputConstants.KEY_LSHIFT || key == InputConstants.KEY_RSHIFT)) {
            cir.setReturnValue(true);
            return;
        }
        if (LensVirtualMouse.isCtrlHeld() && (key == InputConstants.KEY_LCONTROL || key == InputConstants.KEY_RCONTROL)) {
            cir.setReturnValue(true);
            return;
        }
        if (LensVirtualMouse.isAltHeld() && (key == InputConstants.KEY_LALT || key == InputConstants.KEY_RALT)) {
            cir.setReturnValue(true);
        }
    }
}

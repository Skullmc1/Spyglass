package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensPlayerController;
import net.minecraft.client.player.Input;
import net.minecraft.client.player.KeyboardInput;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(KeyboardInput.class)
public abstract class KeyboardInputMixin extends Input {
    @Inject(method = "tick(ZF)V", at = @At("TAIL"))
    private void spyglass$overridePlayerInput(boolean isSneaking, float sneakSlowDownFactor, CallbackInfo ci) {
        if (LensPlayerController.isActive()) {
            float f = LensPlayerController.currentForward();
            float s = LensPlayerController.currentStrafe();
            this.up = f > 0.1f;
            this.down = f < -0.1f;
            this.left = s > 0.1f;
            this.right = s < -0.1f;
            this.jumping = LensPlayerController.currentJump();
            this.shiftKeyDown = LensPlayerController.currentSneak();
            float mult = this.shiftKeyDown ? sneakSlowDownFactor : 1.0f;
            this.forwardImpulse = f * mult;
            this.leftImpulse = s * mult;
        }
    }
}

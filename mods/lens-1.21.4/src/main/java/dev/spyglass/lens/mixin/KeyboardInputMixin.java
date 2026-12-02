package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensPlayerController;
import net.minecraft.client.player.ClientInput;
import net.minecraft.client.player.KeyboardInput;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(KeyboardInput.class)
public abstract class KeyboardInputMixin extends ClientInput {
    @Inject(method = "tick()V", at = @At("TAIL"))
    private void spyglass$overridePlayerInput(CallbackInfo ci) {
        if (LensPlayerController.isActive()) {
            this.keyPresses = LensPlayerController.currentInput();
            this.forwardImpulse = LensPlayerController.currentForward();
            this.leftImpulse = LensPlayerController.currentStrafe();
        }
    }
}

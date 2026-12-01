package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensCamera;
import net.minecraft.client.Camera;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.level.BlockGetter;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Camera.class)
public abstract class CameraMixin {
    @Shadow
    private boolean initialized;

    @Shadow
    private BlockGetter level;

    @Shadow
    private Entity entity;

    @Shadow
    private boolean detached;

    @Shadow
    protected abstract void setRotation(float yRot, float xRot);

    @Shadow
    protected abstract void setPosition(double x, double y, double z);

    @Inject(method = "setup", at = @At("HEAD"), cancellable = true)
    private void spyglass$overrideCameraPose(
            BlockGetter level,
            Entity entity,
            boolean detached,
            boolean thirdPersonReverse,
            float partialTick,
            CallbackInfo ci
    ) {
        if (LensCamera.isActive()) {
            this.initialized = true;
            this.level = level;
            this.entity = entity;
            this.detached = true;
            this.setRotation(LensCamera.getYaw(), LensCamera.getPitch());
            this.setPosition(LensCamera.getX(), LensCamera.getY(), LensCamera.getZ());
            ci.cancel();
        }
    }
}

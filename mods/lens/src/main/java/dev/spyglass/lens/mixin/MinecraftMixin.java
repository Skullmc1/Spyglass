package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensBootstrap;
import dev.spyglass.lens.LensRpcRouter;
import net.minecraft.client.Minecraft;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(Minecraft.class)
public final class MinecraftMixin {
    @Inject(method = "runTick", at = @At("RETURN"))
    private void spyglass$onRenderFrame(boolean renderLevel, CallbackInfo ci) {
        LensRpcRouter router = LensBootstrap.getRouter();
        if (router != null) {
            router.onRenderFrame((Minecraft) (Object) this);
        }
    }
}

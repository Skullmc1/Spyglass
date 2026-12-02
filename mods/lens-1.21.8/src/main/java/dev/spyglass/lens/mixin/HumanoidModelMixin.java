package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensRigManager;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.renderer.entity.state.HumanoidRenderState;
import net.minecraft.client.renderer.entity.state.PlayerRenderState;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(HumanoidModel.class)
public abstract class HumanoidModelMixin<T extends HumanoidRenderState> {
    @Inject(
            method = "setupAnim(Lnet/minecraft/client/renderer/entity/state/HumanoidRenderState;)V",
            at = @At("TAIL")
    )
    private void spyglass$applySkeletalRig(T state, CallbackInfo ci) {
        if (state instanceof PlayerRenderState prs) {
            LensRigManager.applyRig(prs.id, (HumanoidModel<?>) (Object) this);
        }
    }
}

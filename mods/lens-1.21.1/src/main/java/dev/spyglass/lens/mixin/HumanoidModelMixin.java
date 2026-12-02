package dev.spyglass.lens.mixin;

import dev.spyglass.lens.LensRigManager;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.PlayerModel;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.world.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

@Mixin(HumanoidModel.class)
public abstract class HumanoidModelMixin<T extends LivingEntity> {
    @Inject(
            method = "setupAnim(Lnet/minecraft/world/entity/LivingEntity;FFFFF)V",
            at = @At("TAIL")
    )
    private void spyglass$applySkeletalRig(
            T entity,
            float limbSwing,
            float limbSwingAmount,
            float ageInTicks,
            float netHeadYaw,
            float headPitch,
            CallbackInfo ci
    ) {
        if (entity instanceof AbstractClientPlayer) {
            HumanoidModel<?> self = (HumanoidModel<?>) (Object) this;
            LensRigManager.applyRig(entity.getId(), self);
            if (self instanceof PlayerModel<?> pm) {
                pm.hat.copyFrom(pm.head);
                pm.jacket.copyFrom(pm.body);
                pm.leftSleeve.copyFrom(pm.leftArm);
                pm.rightSleeve.copyFrom(pm.rightArm);
                pm.leftPants.copyFrom(pm.leftLeg);
                pm.rightPants.copyFrom(pm.rightLeg);
            }
        }
    }
}

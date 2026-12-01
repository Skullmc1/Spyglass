package dev.spyglass.lens.mixin;

import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.gen.Accessor;

@Mixin(AbstractContainerScreen.class)
public interface AbstractContainerScreenAccessor {
    @Accessor("leftPos")
    int spyglass$getLeftPos();

    @Accessor("topPos")
    int spyglass$getTopPos();

    @Accessor("imageWidth")
    int spyglass$getImageWidth();

    @Accessor("imageHeight")
    int spyglass$getImageHeight();
}

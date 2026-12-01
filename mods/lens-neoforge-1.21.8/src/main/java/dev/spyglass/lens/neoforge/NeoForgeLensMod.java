package dev.spyglass.lens.neoforge;

import dev.spyglass.lens.LensBootstrap;
import dev.spyglass.lens.LensCamera;
import dev.spyglass.lens.LensRpcRouter;
import dev.spyglass.lens.LensTelemetry;
import dev.spyglass.lens.LensVirtualMouse;
import net.minecraft.client.Minecraft;
import net.neoforged.api.distmarker.Dist;
import net.neoforged.bus.api.IEventBus;
import net.neoforged.fml.common.Mod;
import net.neoforged.fml.event.lifecycle.FMLClientSetupEvent;
import net.neoforged.neoforge.client.event.ClientChatReceivedEvent;
import net.neoforged.neoforge.client.event.ClientPlayerNetworkEvent;
import net.neoforged.neoforge.client.event.ClientTickEvent;
import net.neoforged.neoforge.common.NeoForge;

@Mod(value = "spyglass_lens", dist = Dist.CLIENT)
public final class NeoForgeLensMod {
    public NeoForgeLensMod(IEventBus modEventBus) {
        modEventBus.addListener(FMLClientSetupEvent.class, setupEvent ->
                setupEvent.enqueueWork(() -> {
                    LensRpcRouter router = LensBootstrap.startIfConfigured();
                    if (router == null) {
                        return;
                    }

                    NeoForge.EVENT_BUS.addListener(ClientTickEvent.Post.class, event ->
                            router.onClientTick(Minecraft.getInstance())
                    );

                    NeoForge.EVENT_BUS.addListener(ClientPlayerNetworkEvent.LoggingIn.class, event -> {
                        LensTelemetry.reset();
                        LensVirtualMouse.clear();
                        LensCamera.reset();
                        router.onServerJoined(Minecraft.getInstance());
                    });

                    NeoForge.EVENT_BUS.addListener(ClientPlayerNetworkEvent.LoggingOut.class, event -> {
                        LensVirtualMouse.clear();
                        LensCamera.reset();
                        router.onServerDisconnected(Minecraft.getInstance());
                    });

                    NeoForge.EVENT_BUS.addListener(ClientChatReceivedEvent.System.class, event -> {
                        if (event.isOverlay()) {
                            LensTelemetry.onActionBar(event.getMessage().getString());
                        } else {
                            LensTelemetry.onChatMessage(event.getMessage().getString());
                        }
                    });

                    NeoForge.EVENT_BUS.addListener(ClientChatReceivedEvent.Player.class, event ->
                            LensTelemetry.onChatMessage(event.getMessage().getString())
                    );
                })
        );
    }
}

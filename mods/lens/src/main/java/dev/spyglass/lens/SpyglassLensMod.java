package dev.spyglass.lens;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientReceiveMessageEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;

public final class SpyglassLensMod implements ClientModInitializer {
    @Override
    public void onInitializeClient() {
        LensRpcRouter router = LensBootstrap.startIfConfigured();
        if (router == null) {
            return;
        }

        ClientTickEvents.END_CLIENT_TICK.register(router::onClientTick);
        ClientPlayConnectionEvents.JOIN.register((handler, sender, client) -> {
            LensTelemetry.reset();
            LensVirtualMouse.clear();
            LensCamera.reset();
            router.onServerJoined(client);
        });
        ClientPlayConnectionEvents.DISCONNECT.register((handler, client) -> {
            LensVirtualMouse.clear();
            LensCamera.reset();
            router.onServerDisconnected(client);
        });
        ClientReceiveMessageEvents.GAME.register((message, overlay) -> {
            if (overlay) {
                LensTelemetry.onActionBar(message.getString());
            } else {
                LensTelemetry.onChatMessage(message.getString());
            }
        });
        ClientReceiveMessageEvents.CHAT.register((message, signedMessage, sender, params, receptionTimestamp) ->
                LensTelemetry.onChatMessage(message.getString())
        );
    }
}

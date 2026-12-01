package dev.spyglass.lens;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientReceiveMessageEvents;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class SpyglassLensMod implements ClientModInitializer {
    public static final String MOD_ID = "spyglass-lens";
    public static final String MOD_VERSION = "0.1.0";
    public static final String PROTOCOL_VERSION = "0.1.0";
    public static final Logger LOGGER = LoggerFactory.getLogger("SpyglassLens");

    private static LensRpcRouter router;
    private static LensWebSocketServer wsServer;

    @Override
    public void onInitializeClient() {
        String portProp = System.getProperty("spyglass.rpc.port", "").trim();
        if (portProp.isEmpty()) {
            LOGGER.info("Spyglass Lens loaded in dormant mode (no -Dspyglass.rpc.port set).");
            return;
        }

        int port;
        try {
            port = Integer.parseInt(portProp);
        } catch (NumberFormatException e) {
            LOGGER.error("Invalid -Dspyglass.rpc.port value: {}", portProp);
            return;
        }
        if (port <= 0) {
            return;
        }

        router = new LensRpcRouter();
        wsServer = new LensWebSocketServer(port, router);
        router.setEventSink(wsServer::broadcastEvent);
        LensTelemetry.setEventSink(wsServer::broadcastEvent);
        wsServer.start();

        ClientTickEvents.END_CLIENT_TICK.register(client -> router.onClientTick(client));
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

        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            if (wsServer != null) {
                try {
                    wsServer.stop(1000);
                } catch (InterruptedException ignored) {
                    Thread.currentThread().interrupt();
                }
            }
        }, "spyglass-lens-shutdown"));

        LOGGER.info("Spyglass Lens RPC listening on ws://127.0.0.1:{}", port);
    }
}

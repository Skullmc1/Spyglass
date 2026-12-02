package dev.spyglass.lens;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class LensBootstrap {
    public static final String MOD_ID = "spyglass-lens";
    public static final String MOD_VERSION = "0.4.0";
    public static final String PROTOCOL_VERSION = "0.1.0";
    public static final Logger LOGGER = LoggerFactory.getLogger("SpyglassLens");

    private static volatile LensRpcRouter router;
    private static volatile LensWebSocketServer wsServer;

    private LensBootstrap() {}

    public static synchronized LensRpcRouter startIfConfigured() {
        if (router != null) {
            return router;
        }
        String portProp = System.getProperty("spyglass.rpc.port", "").trim();
        if (portProp.isEmpty()) {
            LOGGER.info("Spyglass Lens loaded in dormant mode (no -Dspyglass.rpc.port set).");
            return null;
        }

        int port;
        try {
            port = Integer.parseInt(portProp);
        } catch (NumberFormatException e) {
            LOGGER.error("Invalid -Dspyglass.rpc.port value: {}", portProp);
            return null;
        }
        if (port <= 0) {
            return null;
        }

        router = new LensRpcRouter();
        wsServer = new LensWebSocketServer(port, router);
        router.setEventSink(wsServer::broadcastEvent);
        LensTelemetry.setEventSink(wsServer::broadcastEvent);
        wsServer.start();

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
        return router;
    }

    public static LensRpcRouter getRouter() {
        return router;
    }
}

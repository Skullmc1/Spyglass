package dev.spyglass.lens;

import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class LensBootstrap {
    public static final String MOD_ID = "spyglass-lens";
    public static final String MOD_VERSION = "0.6.0";
    public static final String PROTOCOL_VERSION = "0.1.0";
    public static final Logger LOGGER = LoggerFactory.getLogger("SpyglassLens");

    private static volatile LensRpcRouter router;
    private static volatile LensWebSocketServer wsServer;

    private LensBootstrap() {}

    public static boolean isBackgroundMode() {
        String portProp = System.getProperty("spyglass.rpc.port", "").trim();
        if (portProp.isEmpty()) {
            return false;
        }
        return !"false".equalsIgnoreCase(System.getProperty("spyglass.background", "true").trim());
    }

    private static void startParentWatchdogIfConfigured() {
        String pidProp = System.getProperty("spyglass.parentPid", "").trim();
        if (pidProp.isEmpty()) {
            return;
        }
        long parentPid;
        try {
            parentPid = Long.parseLong(pidProp);
        } catch (NumberFormatException e) {
            LOGGER.warn("Invalid -Dspyglass.parentPid value: {}", pidProp);
            return;
        }
        if (parentPid <= 0) {
            return;
        }

        Thread watchdog = new Thread(() -> {
            while (true) {
                try {
                    Thread.sleep(2000L);
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    return;
                }
                Optional<ProcessHandle> parent = ProcessHandle.of(parentPid);
                if (parent.isEmpty() || !parent.get().isAlive()) {
                    LOGGER.warn("Spyglass parent process {} exited; shutting down Minecraft client.", parentPid);
                    Thread forceHalt = new Thread(() -> {
                        try {
                            Thread.sleep(3000L);
                        } catch (InterruptedException ignored) {
                            // proceed to halt
                        }
                        Runtime.getRuntime().halt(0);
                    }, "spyglass-force-halt");
                    forceHalt.setDaemon(true);
                    forceHalt.start();

                    if (wsServer != null) {
                        try {
                            wsServer.stop(500);
                        } catch (InterruptedException ignored) {
                            Thread.currentThread().interrupt();
                        }
                    }
                    System.exit(0);
                    return;
                }
            }
        }, "spyglass-parent-watchdog");
        watchdog.setDaemon(true);
        watchdog.start();
        LOGGER.info("Spyglass parent-PID watchdog active (watching PID {}).", parentPid);
    }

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
        startParentWatchdogIfConfigured();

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

package dev.spyglass.lens;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import java.net.InetSocketAddress;
import java.util.concurrent.CompletableFuture;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;

public final class LensWebSocketServer extends WebSocketServer {
    private static final Gson GSON = new GsonBuilder().serializeNulls().create();
    private final LensRpcRouter router;

    public LensWebSocketServer(int port, LensRpcRouter router) {
        super(new InetSocketAddress("127.0.0.1", port));
        this.router = router;
        setReuseAddr(true);
    }

    @Override
    public void onOpen(WebSocket conn, ClientHandshake handshake) {
        SpyglassLensMod.LOGGER.info("Host connected to Spyglass Lens RPC from {}", conn.getRemoteSocketAddress());
    }

    @Override
    public void onClose(WebSocket conn, int code, String reason, boolean remote) {
        SpyglassLensMod.LOGGER.info("Host disconnected from Spyglass Lens RPC (code={})", code);
    }

    @Override
    public void onMessage(WebSocket conn, String message) {
        String id = "unknown";
        try {
            JsonObject req = JsonParser.parseString(message).getAsJsonObject();
            id = req.has("id") ? req.get("id").getAsString() : "unknown";
            String method = req.get("method").getAsString();
            JsonObject params = req.has("params") && req.get("params").isJsonObject()
                    ? req.getAsJsonObject("params")
                    : new JsonObject();

            final String reqId = id;
            CompletableFuture<JsonElement> future = router.handle(method, params);
            future.whenComplete((result, err) -> {
                if (!conn.isOpen()) {
                    return;
                }
                if (err != null) {
                    Throwable cause = err.getCause() != null ? err.getCause() : err;
                    String code = cause instanceof LensRpcException lre ? lre.getCode() : "INTERNAL_ERROR";
                    sendError(conn, reqId, code, cause.getMessage() != null ? cause.getMessage() : cause.toString());
                } else {
                    JsonObject resp = new JsonObject();
                    resp.addProperty("id", reqId);
                    resp.addProperty("ok", true);
                    resp.add("result", result != null ? result : new JsonObject());
                    conn.send(GSON.toJson(resp));
                }
            });
        } catch (Exception e) {
            sendError(conn, id, "BAD_REQUEST", e.getMessage() != null ? e.getMessage() : e.toString());
        }
    }

    @Override
    public void onError(WebSocket conn, Exception ex) {
        SpyglassLensMod.LOGGER.error("Spyglass Lens WebSocket error", ex);
    }

    @Override
    public void onStart() {
        SpyglassLensMod.LOGGER.info("Spyglass Lens WebSocket server started on port {}", getPort());
    }

    public void broadcastEvent(String eventName, JsonObject payload) {
        JsonObject ev = new JsonObject();
        ev.addProperty("event", eventName);
        ev.addProperty("timestamp", System.currentTimeMillis());
        ev.add("payload", payload != null ? payload : new JsonObject());
        broadcast(GSON.toJson(ev));
    }

    private void sendError(WebSocket conn, String id, String code, String message) {
        if (!conn.isOpen()) {
            return;
        }
        JsonObject err = new JsonObject();
        err.addProperty("code", code);
        err.addProperty("message", message);

        JsonObject resp = new JsonObject();
        resp.addProperty("id", id);
        resp.addProperty("ok", false);
        resp.add("error", err);
        conn.send(GSON.toJson(resp));
    }

    public static final class LensRpcException extends RuntimeException {
        private final String code;

        public LensRpcException(String code, String message) {
            super(message);
            this.code = code;
        }

        public String getCode() {
            return code;
        }
    }
}

package dev.spyglass.lens;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.Locale;
import java.util.concurrent.CompletableFuture;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.util.Mth;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.player.Input;
import net.minecraft.world.phys.Vec2;
import net.minecraft.world.phys.Vec3;

public final class LensPlayerController {
    private static volatile boolean active = false;
    private static volatile boolean moveToMode = false;
    private static volatile double targetX;
    private static volatile double targetZ;
    private static volatile double stopDistance = 0.4;
    private static volatile boolean autoJump = true;

    private static volatile float forward = 0.0f;
    private static volatile float strafe = 0.0f;
    private static volatile boolean sprint = false;
    private static volatile boolean sneak = false;
    private static volatile boolean jump = false;

    private static volatile Vec3 lookAtPos = null;
    private static volatile String lookAtEntity = null;

    private static volatile long endTimeNanos = 0L;
    private static volatile CompletableFuture<JsonElement> pendingFuture = null;

    private LensPlayerController() {}

    public static boolean isActive() {
        return active;
    }

    public static Input currentInput() {
        return new Input(
                forward > 0.1f,
                forward < -0.1f,
                strafe > 0.1f,
                strafe < -0.1f,
                jump,
                sneak,
                sprint
        );
    }

    public static float currentForward() { return forward; }
    public static float currentStrafe() { return strafe; }

    public static Vec2 currentMoveVector() {
        Vec2 v = new Vec2(strafe, forward);
        return v.lengthSquared() > 1.0f ? v.normalized() : v;
    }

    public static void clear() {
        active = false;
        moveToMode = false;
        forward = 0.0f;
        strafe = 0.0f;
        sprint = false;
        sneak = false;
        jump = false;
        lookAtPos = null;
        lookAtEntity = null;
        endTimeNanos = 0L;
        CompletableFuture<JsonElement> fut = pendingFuture;
        pendingFuture = null;
        if (fut != null && !fut.isDone()) {
            JsonObject res = new JsonObject();
            res.addProperty("ok", true);
            res.addProperty("arrived", false);
            res.addProperty("x", 0.0);
            res.addProperty("y", 0.0);
            res.addProperty("z", 0.0);
            res.addProperty("yaw", 0.0f);
            res.addProperty("pitch", 0.0f);
            fut.complete(res);
        }
    }

    public static CompletableFuture<JsonElement> apply(Minecraft client, JsonObject params) {
        LocalPlayer player = client.player;
        if (player == null) {
            return CompletableFuture.failedFuture(new IllegalStateException("Player is not in a world."));
        }

        if (getOptBool(params, "stop", false)) {
            clear();
            player.setSprinting(false);
            return CompletableFuture.completedFuture(snapshot(player, true));
        }

        // Immediate actions
        if (params.has("selectSlot") && !params.get("selectSlot").isJsonNull()) {
            int slot = Mth.clamp(params.get("selectSlot").getAsInt(), 0, 8);
            player.getInventory().setSelectedSlot(slot);
        }

        String chat = getOptString(params, "chat");
        if (chat != null && !chat.isBlank() && client.getConnection() != null) {
            client.getConnection().sendChat(chat);
        }

        String swingHand = getOptString(params, "swingHand");
        if ("main".equalsIgnoreCase(swingHand)) {
            player.swing(InteractionHand.MAIN_HAND);
        } else if ("off".equalsIgnoreCase(swingHand)) {
            player.swing(InteractionHand.OFF_HAND);
        }

        // Orientation overrides
        Float yaw = getOptFloat(params, "yaw");
        Float pitch = getOptFloat(params, "pitch");
        if (yaw != null) {
            player.setYRot(yaw);
            player.yHeadRot = yaw;
        }
        if (pitch != null) {
            player.setXRot(Mth.clamp(pitch, -90.0f, 90.0f));
        }

        Vec3 explicitLookAt = null;
        if (params.has("lookAt") && params.get("lookAt").isJsonObject()) {
            JsonObject la = params.getAsJsonObject("lookAt");
            explicitLookAt = new Vec3(la.get("x").getAsDouble(), la.get("y").getAsDouble(), la.get("z").getAsDouble());
        }
        String explicitLookAtEntity = getOptString(params, "lookAtEntity");
        if (explicitLookAt != null) {
            facePosition(player, explicitLookAt);
        } else if (explicitLookAtEntity != null && !explicitLookAtEntity.isBlank()) {
            Vec3 entityEye = resolveEntityEye(client, explicitLookAtEntity);
            if (entityEye != null) {
                facePosition(player, entityEye);
            }
        }

        boolean hasMoveTo = params.has("moveTo") && params.get("moveTo").isJsonObject();
        boolean hasDirectInput = params.has("forward") || params.has("strafe")
                || params.has("sprint") || params.has("sneak") || params.has("jump");

        if (!hasMoveTo && !hasDirectInput) {
            return CompletableFuture.completedFuture(snapshot(player, true));
        }

        // Cancel any previous waiter cleanly
        CompletableFuture<JsonElement> prev = pendingFuture;
        if (prev != null && !prev.isDone()) {
            prev.complete(snapshot(player, false));
        }
        pendingFuture = null;

        boolean wait = getOptBool(params, "wait", false);
        long now = System.nanoTime();

        lookAtPos = explicitLookAt;
        lookAtEntity = explicitLookAtEntity;
        sprint = getOptBool(params, "sprint", false);
        sneak = getOptBool(params, "sneak", false);
        jump = getOptBool(params, "jump", false);

        if (hasMoveTo) {
            JsonObject mt = params.getAsJsonObject("moveTo");
            targetX = mt.get("x").getAsDouble();
            targetZ = mt.get("z").getAsDouble();
            stopDistance = params.has("stopDistance") && !params.get("stopDistance").isJsonNull()
                    ? params.get("stopDistance").getAsDouble() : 0.4;
            autoJump = getOptBool(params, "autoJump", true);
            long timeoutMs = params.has("timeoutMs") && !params.get("timeoutMs").isJsonNull()
                    ? params.get("timeoutMs").getAsLong() : 15_000L;
            moveToMode = true;
            forward = 1.0f;
            strafe = 0.0f;
            endTimeNanos = now + Math.max(100L, timeoutMs) * 1_000_000L;
            active = true;
            if (sprint && !sneak) {
                player.setSprinting(true);
            }
        } else {
            moveToMode = false;
            forward = params.has("forward") && !params.get("forward").isJsonNull()
                    ? Mth.clamp(params.get("forward").getAsFloat(), -1.0f, 1.0f) : 0.0f;
            strafe = params.has("strafe") && !params.get("strafe").isJsonNull()
                    ? Mth.clamp(params.get("strafe").getAsFloat(), -1.0f, 1.0f) : 0.0f;
            long durationMs = params.has("durationMs") && !params.get("durationMs").isJsonNull()
                    ? params.get("durationMs").getAsLong() : 0L;
            endTimeNanos = durationMs > 0 ? now + durationMs * 1_000_000L : 0L;
            active = true;
            player.setSprinting(sprint && forward > 0.1f && !sneak);
        }

        if (wait && endTimeNanos > 0L) {
            CompletableFuture<JsonElement> fut = new CompletableFuture<>();
            pendingFuture = fut;
            return fut;
        }
        return CompletableFuture.completedFuture(snapshot(player, !moveToMode));
    }

    public static void tick(Minecraft client) {
        if (!active) return;
        LocalPlayer player = client.player;
        if (player == null || client.level == null) {
            clear();
            return;
        }

        long now = System.nanoTime();
        if (moveToMode) {
            double dx = targetX - player.getX();
            double dz = targetZ - player.getZ();
            double dist = Math.hypot(dx, dz);
            if (dist <= stopDistance) {
                finish(player, true);
                return;
            }
            if (endTimeNanos > 0L && now >= endTimeNanos) {
                finish(player, false);
                return;
            }

            float moveYaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
            if (lookAtPos != null) {
                facePosition(player, lookAtPos);
                // Compute move vector relative to player's look yaw so player strafes accurately
                double relRad = Math.toRadians(moveYaw - player.getYRot());
                forward = (float) Math.cos(relRad);
                strafe = (float) -Math.sin(relRad);
            } else if (lookAtEntity != null && !lookAtEntity.isBlank()) {
                Vec3 eye = resolveEntityEye(client, lookAtEntity);
                if (eye != null) {
                    facePosition(player, eye);
                    double relRad = Math.toRadians(moveYaw - player.getYRot());
                    forward = (float) Math.cos(relRad);
                    strafe = (float) -Math.sin(relRad);
                } else {
                    player.setYRot(moveYaw);
                    player.yHeadRot = moveYaw;
                    forward = 1.0f;
                    strafe = 0.0f;
                }
            } else {
                player.setYRot(moveYaw);
                player.yHeadRot = moveYaw;
                forward = 1.0f;
                strafe = 0.0f;
            }

            jump = autoJump && player.horizontalCollision && player.onGround();
            if (sprint && !sneak && forward > 0.5f) {
                player.setSprinting(true);
            }
        } else {
            if (lookAtPos != null) {
                facePosition(player, lookAtPos);
            } else if (lookAtEntity != null && !lookAtEntity.isBlank()) {
                Vec3 eye = resolveEntityEye(client, lookAtEntity);
                if (eye != null) {
                    facePosition(player, eye);
                }
            }
            if (endTimeNanos > 0L && now >= endTimeNanos) {
                finish(player, true);
            }
        }
    }

    private static void finish(LocalPlayer player, boolean arrived) {
        active = false;
        moveToMode = false;
        forward = 0.0f;
        strafe = 0.0f;
        sprint = false;
        sneak = false;
        jump = false;
        lookAtPos = null;
        lookAtEntity = null;
        endTimeNanos = 0L;
        player.setSprinting(false);
        CompletableFuture<JsonElement> fut = pendingFuture;
        pendingFuture = null;
        if (fut != null && !fut.isDone()) {
            fut.complete(snapshot(player, arrived));
        }
    }

    private static Vec3 resolveEntityEye(Minecraft client, String spec) {
        if (client.level == null || spec == null) return null;
        String clean = spec.trim();
        if (clean.toLowerCase(Locale.ROOT).startsWith("npc:")) {
            LensNpcEntity npc = LensNpcManager.getNpc(clean.substring(4));
            return npc != null ? npc.getEyePosition() : null;
        }
        for (AbstractClientPlayer p : client.level.players()) {
            if (clean.equalsIgnoreCase(p.getGameProfile().getName())) {
                return p.getEyePosition();
            }
        }
        // Fallback: also check NPC by bare ID
        LensNpcEntity npc = LensNpcManager.getNpc(clean);
        if (npc != null) return npc.getEyePosition();
        return null;
    }

    private static void facePosition(LocalPlayer player, Vec3 target) {
        double dx = target.x - player.getX();
        double dy = target.y - player.getEyeY();
        double dz = target.z - player.getZ();
        double horiz = Math.sqrt(dx * dx + dz * dz);
        if (horiz > 1e-5 || Math.abs(dy) > 1e-5) {
            float yaw = (float) Math.toDegrees(Math.atan2(-dx, dz));
            float pitch = (float) -Math.toDegrees(Math.atan2(dy, Math.max(1e-5, horiz)));
            player.setYRot(yaw);
            player.yHeadRot = yaw;
            player.setXRot(Mth.clamp(pitch, -90.0f, 90.0f));
        }
    }

    private static JsonObject snapshot(LocalPlayer player, boolean arrived) {
        JsonObject res = new JsonObject();
        res.addProperty("ok", true);
        res.addProperty("arrived", arrived);
        res.addProperty("x", player.getX());
        res.addProperty("y", player.getY());
        res.addProperty("z", player.getZ());
        res.addProperty("yaw", player.getYRot());
        res.addProperty("pitch", player.getXRot());
        return res;
    }

    private static String getOptString(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsString() : null;
    }

    private static Float getOptFloat(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsFloat() : null;
    }

    private static boolean getOptBool(JsonObject obj, String key, boolean fallback) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsBoolean() : fallback;
    }
}

package dev.spyglass.lens;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.mojang.blaze3d.platform.InputConstants;
import com.mojang.blaze3d.platform.NativeImage;
import com.mojang.blaze3d.platform.Window;
import dev.spyglass.lens.mixin.AbstractContainerScreenAccessor;
import dev.spyglass.lens.mixin.BossHealthOverlayAccessor;
import dev.spyglass.lens.mixin.KeyboardHandlerAccessor;
import dev.spyglass.lens.mixin.TextDisplayAccessor;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.Comparator;
import java.util.Deque;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ThreadLocalRandom;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.core.particles.DustParticleOptions;
import net.minecraft.core.particles.ParticleOptions;
import net.minecraft.core.particles.ParticleType;
import net.minecraft.core.particles.SimpleParticleType;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import java.util.function.BiConsumer;
import java.util.function.Function;
import net.minecraft.SharedConstants;
import net.minecraft.client.Minecraft;
import net.minecraft.client.Screenshot;
import net.minecraft.client.gui.components.AbstractWidget;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.components.LerpingBossEvent;
import net.minecraft.client.gui.components.events.ContainerEventHandler;
import net.minecraft.client.gui.components.events.GuiEventListener;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.DisconnectedScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.inventory.AbstractContainerScreen;
import net.minecraft.client.input.CharacterEvent;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.client.input.MouseButtonInfo;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.component.DataComponents;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.world.Difficulty;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.entity.Display;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.decoration.ArmorStand;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.inventory.ClickType;
import net.minecraft.world.inventory.Slot;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.component.CustomModelData;
import net.minecraft.world.item.component.ItemLore;
import net.minecraft.world.level.gamerules.GameRules;
import net.minecraft.world.level.GameType;
import net.minecraft.world.level.LevelSettings;
import net.minecraft.world.level.WorldDataConfiguration;
import net.minecraft.world.level.levelgen.WorldDimensions;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.presets.WorldPresets;
import net.minecraft.world.phys.AABB;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import net.minecraft.world.scores.DisplaySlot;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.PlayerScoreEntry;
import net.minecraft.world.scores.Scoreboard;

public final class LensRpcRouter {
    private final List<PendingWait> waiters = new CopyOnWriteArrayList<>();
    private final List<PendingCapture> pendingCaptures = new CopyOnWriteArrayList<>();
    private final Deque<String> warnings = new ArrayDeque<>();
    private BiConsumer<String, JsonObject> eventSink = (ev, payload) -> {};
    private volatile CompletableFuture<JsonElement> pendingConnect;
    private volatile String pendingServerAddress;
    private volatile CompletableFuture<JsonElement> pendingSingleplayer;
    private volatile String pendingWorldName;
    private volatile Runnable deferredSingleplayerStart;
    private volatile ActivePathJob activePathJob;
    private volatile ActiveVideoStream activeVideoStream;

    public void setEventSink(BiConsumer<String, JsonObject> sink) {
        this.eventSink = sink;
    }

    public CompletableFuture<JsonElement> handle(String method, JsonObject params) {
        return switch (method) {
            case "ping" -> runOnClient(this::handlePing);
            case "connect" -> handleConnect(params);
            case "disconnect" -> runOnClient(this::handleDisconnect);
            case "open_singleplayer" -> handleOpenSingleplayer(params);
            case "server_command" -> handleServerCommand(params);
            case "get_state" -> runOnClient(this::handleGetState);
            case "send_command" -> runOnClient(client -> handleSendCommand(client, params));
            case "wait_ready" -> handleWaitReady(params);
            case "capture" -> handleCapture(params);
            case "render_path" -> handleRenderPath(params);
            case "start_video" -> handleStartVideo(params);
            case "stop_video" -> handleStopVideo();
            case "click_slot" -> runOnClient(client -> handleClickSlot(client, params));
            case "hover_slot" -> runOnClient(client -> handleHoverSlot(client, params));
            case "clear_hover" -> runOnClient(client -> handleClearHover());
            case "close_screen" -> runOnClient(this::handleCloseScreen);
            case "set_camera" -> runOnClient(client -> handleSetCamera(params));
            case "follow_camera" -> runOnClient(client -> handleFollowCamera(client, params));
            case "reset_camera" -> runOnClient(client -> handleResetCamera());
            case "use_item" -> runOnClient(client -> handleUseItem(client, params));
            case "interact_block" -> runOnClient(client -> handleInteractBlock(client, params));
            case "click_widget" -> runOnClient(client -> handleClickWidget(client, params));
            case "type_text" -> runOnClient(client -> handleTypeText(client, params));
            case "press_key" -> runOnClient(client -> handlePressKey(client, params));
            case "clear_chat" -> runOnClient(this::handleClearChat);
            case "set_skin" -> runOnClient(client -> handleSetSkin(client, params));
            case "clear_skin" -> runOnClient(client -> handleClearSkin(client, params));
            case "set_name" -> runOnClient(client -> handleSetName(params));
            case "spawn_npc" -> runOnClient(client -> handleSpawnNpc(client, params));
            case "update_npc" -> runOnClient(client -> handleUpdateNpc(client, params));
            case "remove_npc" -> runOnClient(client -> handleRemoveNpc(client, params));
            case "set_rig" -> runOnClient(client -> handleSetRig(params));
            case "clear_rig" -> runOnClient(client -> handleClearRig(params));
            case "player_control" -> handlePlayerControl(params);
            case "spawn_particle" -> runOnClient(client -> handleSpawnParticle(client, params));
            case "play_sound" -> runOnClient(client -> handlePlaySound(client, params));
            default -> CompletableFuture.failedFuture(
                    new LensWebSocketServer.LensRpcException("METHOD_NOT_FOUND", "Unknown method: " + method)
            );
        };
    }

    public void onServerJoined(Minecraft client) {
        JsonObject payload = new JsonObject();
        payload.addProperty("serverAddress", currentServerAddress(client));
        if (client.player != null) {
            payload.addProperty("playerName", client.player.getGameProfile().name());
        }
        eventSink.accept("connected", payload);

        CompletableFuture<JsonElement> connectFuture = this.pendingConnect;
        if (connectFuture != null && !connectFuture.isDone()) {
            this.pendingConnect = null;
            JsonObject res = new JsonObject();
            res.addProperty("connected", true);
            res.addProperty("serverAddress", pendingServerAddress != null ? pendingServerAddress : currentServerAddress(client));
            res.addProperty("playerName", client.player != null ? client.player.getGameProfile().name() : "unknown");
            connectFuture.complete(res);
        }

        CompletableFuture<JsonElement> spFuture = this.pendingSingleplayer;
        if (spFuture != null && !spFuture.isDone() && client.hasSingleplayerServer()) {
            this.pendingSingleplayer = null;
            JsonObject res = new JsonObject();
            res.addProperty("joined", true);
            res.addProperty("worldName", pendingWorldName != null ? pendingWorldName : "spyglass_test");
            res.addProperty("playerName", client.player != null ? client.player.getGameProfile().name() : "unknown");
            spFuture.complete(res);
        }
    }

    public void onServerDisconnected(Minecraft client) {
        LensNpcManager.clearAll(client);
        LensRigManager.clearRig(null);
        LensPlayerController.clear();
        LensCamera.reset();
        JsonObject payload = new JsonObject();
        eventSink.accept("disconnected", payload);
    }

    public void onClientTick(Minecraft client) {
        LensNpcManager.tick(client);
        LensPlayerController.tick(client);
        if (client.getToastManager() != null) {
            client.getToastManager().clear();
        }

        if (pendingConnect != null && !pendingConnect.isDone()) {
            Screen screen = client.screen;
            if (screen instanceof DisconnectedScreen) {
                CompletableFuture<JsonElement> f = this.pendingConnect;
                this.pendingConnect = null;
                f.completeExceptionally(new LensWebSocketServer.LensRpcException(
                        "CONNECT_FAILED",
                        "Disconnected while joining server: " + screen.getTitle().getString()
                ));
            } else if (client.level != null && client.player != null) {
                onServerJoined(client);
            }
        }

        if (deferredSingleplayerStart != null && client.getOverlay() == null) {
            Runnable start = this.deferredSingleplayerStart;
            this.deferredSingleplayerStart = null;
            start.run();
        }

        if (pendingSingleplayer != null && !pendingSingleplayer.isDone()) {
            if (client.level != null && client.player != null && client.hasSingleplayerServer()) {
                onServerJoined(client);
            }
        }

        if (!pendingCaptures.isEmpty()) {
            Iterator<PendingCapture> it = pendingCaptures.iterator();
            while (it.hasNext()) {
                PendingCapture cap = it.next();
                if (cap.remainingTicks <= 0) {
                    pendingCaptures.remove(cap);
                    executeCaptureNow(client, cap);
                } else {
                    cap.remainingTicks--;
                }
            }
        }

        if (waiters.isEmpty()) {
            return;
        }
        long now = System.currentTimeMillis();
        boolean rpLoading = client.getOverlay() != null;
        int pendingChunks = client.levelRenderer != null && !client.levelRenderer.hasRenderedAllSections() ? 1 : 0;

        for (PendingWait w : waiters) {
            long elapsed = now - w.startedAtMs;
            if (elapsed > w.timeoutMs) {
                waiters.remove(w);
                w.future.completeExceptionally(new LensWebSocketServer.LensRpcException(
                        "WAIT_TIMEOUT",
                        "wait_ready timed out after " + w.timeoutMs + "ms (rpLoading=" + rpLoading + ", pendingChunks=" + pendingChunks + ")"
                ));
                continue;
            }
            boolean rpOk = !w.waitForRp || !rpLoading;
            boolean inWorldOk = client.level != null && client.player != null;
            boolean chunksOk = !w.waitForChunks || pendingChunks == 0;

            if (rpOk && inWorldOk && chunksOk) {
                w.settledTicks++;
                if (w.settledTicks >= w.settleFrames) {
                    waiters.remove(w);
                    JsonObject res = new JsonObject();
                    res.addProperty("ready", true);
                    res.addProperty("elapsedMs", elapsed);
                    res.addProperty("pendingChunkBuilds", pendingChunks);
                    w.future.complete(res);
                }
            } else {
                w.settledTicks = 0;
            }
        }
    }

    private CompletableFuture<JsonElement> runOnClient(Function<Minecraft, JsonElement> fn) {
        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            try {
                future.complete(fn.apply(client));
            } catch (Exception e) {
                future.completeExceptionally(e);
            }
        });
        return future;
    }

    private JsonElement handlePing(Minecraft client) {
        JsonObject res = new JsonObject();
        res.addProperty("protocolVersion", LensBootstrap.PROTOCOL_VERSION);
        res.addProperty("mcVersion", SharedConstants.getCurrentVersion().name());
        res.addProperty("modVersion", LensBootstrap.MOD_VERSION);
        res.addProperty("inWorld", client.level != null && client.player != null);
        String addr = currentServerAddress(client);
        if (addr != null) res.addProperty("serverAddress", addr); else res.add("serverAddress", JsonNull.INSTANCE);
        Screen screen = client.screen;
        if (screen != null) res.addProperty("screenClass", screen.getClass().getName()); else res.add("screenClass", JsonNull.INSTANCE);
        return res;
    }

    private CompletableFuture<JsonElement> handleConnect(JsonObject params) {
        String host = params.get("host").getAsString();
        int port = params.get("port").getAsInt();
        String address = host + ":" + port;

        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            try {
                LensVirtualMouse.clear();
                if (client.level != null) {
                    client.disconnect(new TitleScreen(), false);
                }
                this.pendingServerAddress = address;
                this.pendingConnect = future;
                ServerData data = new ServerData("Spyglass", address, ServerData.Type.OTHER);
                data.setResourcePackStatus(ServerData.ServerPackStatus.ENABLED);
                ConnectScreen.startConnecting(
                        new TitleScreen(),
                        client,
                        new ServerAddress(host, port),
                        data,
                        false,
                        null
                );
            } catch (Exception e) {
                this.pendingConnect = null;
                future.completeExceptionally(e);
            }
        });
        return future;
    }

    private JsonElement handleDisconnect(Minecraft client) {
        LensVirtualMouse.clear();
        LensCamera.reset();
        if (client.level != null) {
            client.disconnect(new TitleScreen(), false);
        } else {
            client.setScreen(new TitleScreen());
        }
        JsonObject res = new JsonObject();
        res.addProperty("disconnected", true);
        return res;
    }

    private CompletableFuture<JsonElement> handleOpenSingleplayer(JsonObject params) {
        String worldName = params.has("worldName") ? params.get("worldName").getAsString() : "spyglass_test";
        boolean flat = !params.has("flat") || params.get("flat").getAsBoolean();
        boolean reset = !params.has("reset") || params.get("reset").getAsBoolean();

        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        Runnable launchTask = () -> {
            try {
                LensVirtualMouse.clear();
                LensCamera.reset();
                if (client.level != null) {
                    client.disconnect(new TitleScreen(), false);
                }
                this.pendingWorldName = worldName;
                this.pendingSingleplayer = future;

                var levelSource = client.getLevelSource();
                boolean exists = levelSource.levelExists(worldName);
                if (exists && reset) {
                    try (var access = levelSource.createAccess(worldName)) {
                        access.deleteLevel();
                    }
                    exists = false;
                }

                if (exists) {
                    client.createWorldOpenFlows().openWorld(worldName, () -> client.setScreen(new TitleScreen()));
                } else {
                    LevelSettings settings = new LevelSettings(
                            worldName,
                            GameType.CREATIVE,
                            false,
                            Difficulty.PEACEFUL,
                            true,
                            new GameRules(FeatureFlags.DEFAULT_FLAGS),
                            WorldDataConfiguration.DEFAULT
                    );
                    WorldOptions options = flat
                            ? new WorldOptions(0L, false, false)
                            : WorldOptions.defaultWithRandomSeed();
                    Function<HolderLookup.Provider, WorldDimensions> dimsFn = flat
                            ? registries -> registries
                                    .lookupOrThrow(Registries.WORLD_PRESET)
                                    .getOrThrow(WorldPresets.FLAT)
                                    .value()
                                    .createWorldDimensions()
                            : WorldPresets::createNormalWorldDimensions;
                    client.createWorldOpenFlows().createFreshLevel(
                            worldName,
                            settings,
                            options,
                            dimsFn,
                            new TitleScreen()
                    );
                }
            } catch (Exception e) {
                this.pendingSingleplayer = null;
                future.completeExceptionally(e);
            }
        };
        client.execute(() -> {
            if (client.getOverlay() != null) {
                this.deferredSingleplayerStart = launchTask;
            } else {
                launchTask.run();
            }
        });
        return future;
    }

    private CompletableFuture<JsonElement> handleServerCommand(JsonObject params) {
        String raw = params.get("command").getAsString().trim();
        String cmd = raw.startsWith("/") ? raw.substring(1) : raw;

        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            IntegratedServer server = client.getSingleplayerServer();
            if (server == null) {
                future.completeExceptionally(new LensWebSocketServer.LensRpcException(
                        "NO_INTEGRATED_SERVER",
                        "No integrated singleplayer server is running"
                ));
                return;
            }
            server.execute(() -> {
                try {
                    server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), cmd);
                    JsonObject res = new JsonObject();
                    res.addProperty("executed", true);
                    future.complete(res);
                } catch (Exception e) {
                    future.completeExceptionally(e);
                }
            });
        });
        return future;
    }

    private JsonElement handleSendCommand(Minecraft client, JsonObject params) {
        if (client.player == null || client.getConnection() == null) {
            throw new LensWebSocketServer.LensRpcException("NOT_IN_WORLD", "Player is not connected to a server");
        }
        String raw = params.get("command").getAsString().trim();
        if (raw.startsWith("/")) {
            client.getConnection().sendCommand(raw.substring(1));
        } else {
            client.getConnection().sendChat(raw);
        }
        JsonObject res = new JsonObject();
        res.addProperty("sent", true);
        return res;
    }

    private JsonElement handleClickSlot(Minecraft client, JsonObject params) {
        if (client.player == null || client.gameMode == null) {
            throw new LensWebSocketServer.LensRpcException("NOT_IN_WORLD", "Player is not in a world");
        }
        Screen screen = client.screen;
        if (!(screen instanceof AbstractContainerScreen<?> containerScreen)) {
            throw new LensWebSocketServer.LensRpcException("NO_CONTAINER_SCREEN", "No container GUI is currently open");
        }
        int slotIndex = params.get("slot").getAsInt();
        String button = params.has("button") ? params.get("button").getAsString() : "left";
        var menu = containerScreen.getMenu();
        if (slotIndex < 0 || slotIndex >= menu.slots.size()) {
            throw new LensWebSocketServer.LensRpcException(
                    "INVALID_SLOT",
                    "Slot " + slotIndex + " out of range (0.." + (menu.slots.size() - 1) + ")"
            );
        }

        int mouseButton = 0;
        ClickType clickType = ClickType.PICKUP;
        switch (button) {
            case "right" -> mouseButton = 1;
            case "shift_left" -> { mouseButton = 0; clickType = ClickType.QUICK_MOVE; }
            case "shift_right" -> { mouseButton = 1; clickType = ClickType.QUICK_MOVE; }
            case "middle" -> { mouseButton = 2; clickType = ClickType.CLONE; }
            case "drop" -> { mouseButton = 0; clickType = ClickType.THROW; }
            default -> { mouseButton = 0; clickType = ClickType.PICKUP; }
        }

        client.gameMode.handleInventoryMouseClick(menu.containerId, slotIndex, mouseButton, clickType, client.player);

        JsonObject res = new JsonObject();
        res.addProperty("clicked", true);
        res.addProperty("slot", slotIndex);
        return res;
    }

    private JsonElement handleHoverSlot(Minecraft client, JsonObject params) {
        Screen screen = client.screen;
        if (!(screen instanceof AbstractContainerScreen<?> containerScreen)) {
            throw new LensWebSocketServer.LensRpcException("NO_CONTAINER_SCREEN", "No container GUI is currently open");
        }
        int slotIndex = params.get("slot").getAsInt();
        var menu = containerScreen.getMenu();
        if (slotIndex < 0 || slotIndex >= menu.slots.size()) {
            throw new LensWebSocketServer.LensRpcException(
                    "INVALID_SLOT",
                    "Slot " + slotIndex + " out of range (0.." + (menu.slots.size() - 1) + ")"
            );
        }

        AbstractContainerScreenAccessor acc = (AbstractContainerScreenAccessor) containerScreen;
        Slot slot = menu.slots.get(slotIndex);
        double mouseX = acc.spyglass$getLeftPos() + slot.x + 8.0;
        double mouseY = acc.spyglass$getTopPos() + slot.y + 8.0;
        boolean shift = params.has("shift") && params.get("shift").getAsBoolean();
        boolean ctrl = params.has("ctrl") && params.get("ctrl").getAsBoolean();
        boolean alt = params.has("alt") && params.get("alt").getAsBoolean();
        LensVirtualMouse.set(mouseX, mouseY);
        LensVirtualMouse.setModifiers(shift, ctrl, alt);

        ItemStack stack = slot.getItem();
        JsonObject res = new JsonObject();
        res.addProperty("hovered", true);
        res.addProperty("slot", slotIndex);
        res.addProperty("mouseX", mouseX);
        res.addProperty("mouseY", mouseY);
        if (!stack.isEmpty()) {
            res.addProperty("itemName", stack.getHoverName().getString());
            res.add("lore", extractLoreJson(stack));
        } else {
            res.add("itemName", JsonNull.INSTANCE);
            res.add("lore", new JsonArray());
        }
        return res;
    }

    private JsonElement handleClearHover() {
        LensVirtualMouse.clear();
        JsonObject res = new JsonObject();
        res.addProperty("cleared", true);
        return res;
    }

    private JsonElement handleCloseScreen(Minecraft client) {
        LensVirtualMouse.clear();
        boolean closed = false;
        if (client.player != null && client.screen != null) {
            client.player.closeContainer();
            client.setScreen(null);
            closed = true;
        }
        JsonObject res = new JsonObject();
        res.addProperty("closed", closed);
        return res;
    }

    private JsonElement handleSetCamera(JsonObject params) {
        double x = params.get("x").getAsDouble();
        double y = params.get("y").getAsDouble();
        double z = params.get("z").getAsDouble();
        float yaw = params.get("yaw").getAsFloat();
        float pitch = params.get("pitch").getAsFloat();
        float roll = params.has("roll") && !params.get("roll").isJsonNull()
                ? params.get("roll").getAsFloat()
                : 0.0f;
        Float fov = params.has("fov") && !params.get("fov").isJsonNull()
                ? params.get("fov").getAsFloat()
                : null;
        boolean hideHand = !params.has("hideHand") || params.get("hideHand").getAsBoolean();

        LensCamera.set(x, y, z, yaw, pitch, roll, fov, hideHand);

        JsonObject res = new JsonObject();
        res.addProperty("active", true);
        res.addProperty("x", x);
        res.addProperty("y", y);
        res.addProperty("z", z);
        res.addProperty("yaw", yaw);
        res.addProperty("pitch", pitch);
        res.addProperty("roll", roll);
        if (fov != null) res.addProperty("fov", fov); else res.add("fov", JsonNull.INSTANCE);
        return res;
    }

    private JsonElement handleResetCamera() {
        LensCamera.reset();
        JsonObject res = new JsonObject();
        res.addProperty("active", false);
        return res;
    }

    private JsonElement handleUseItem(Minecraft client, JsonObject params) {
        if (client.player == null || client.gameMode == null) {
            throw new LensWebSocketServer.LensRpcException("NOT_IN_WORLD", "Player is not in a world");
        }
        if (params.has("slot") && !params.get("slot").isJsonNull()) {
            int slot = params.get("slot").getAsInt();
            if (slot >= 0 && slot <= 8) {
                client.player.getInventory().setSelectedSlot(slot);
            }
        }
        String handStr = params.has("hand") ? params.get("hand").getAsString() : "main";
        InteractionHand hand = "off".equalsIgnoreCase(handStr)
                ? InteractionHand.OFF_HAND
                : InteractionHand.MAIN_HAND;
        InteractionResult result = client.gameMode.useItem(client.player, hand);
        JsonObject res = new JsonObject();
        res.addProperty("used", true);
        res.addProperty("result", result.toString());
        return res;
    }

    private JsonElement handleInteractBlock(Minecraft client, JsonObject params) {
        if (client.player == null || client.gameMode == null || client.level == null) {
            throw new LensWebSocketServer.LensRpcException("NOT_IN_WORLD", "Player is not in a world");
        }
        if (params.has("slot") && !params.get("slot").isJsonNull()) {
            int slot = params.get("slot").getAsInt();
            if (slot >= 0 && slot <= 8) {
                client.player.getInventory().setSelectedSlot(slot);
            }
        }
        int x = params.get("x").getAsInt();
        int y = params.get("y").getAsInt();
        int z = params.get("z").getAsInt();
        String faceStr = params.has("face") && !params.get("face").isJsonNull()
                ? params.get("face").getAsString().toLowerCase(Locale.ROOT)
                : "up";
        Direction dir = switch (faceStr) {
            case "down" -> Direction.DOWN;
            case "north" -> Direction.NORTH;
            case "south" -> Direction.SOUTH;
            case "east" -> Direction.EAST;
            case "west" -> Direction.WEST;
            default -> Direction.UP;
        };
        String handStr = params.has("hand") ? params.get("hand").getAsString() : "main";
        InteractionHand hand = "off".equalsIgnoreCase(handStr)
                ? InteractionHand.OFF_HAND
                : InteractionHand.MAIN_HAND;

        BlockPos pos = new BlockPos(x, y, z);
        Vec3 hitLoc = Vec3.atCenterOf(pos).relative(dir, 0.5);
        BlockHitResult hit = new BlockHitResult(hitLoc, dir, pos, false);
        InteractionResult result = client.gameMode.useItemOn(client.player, hand, hit);

        JsonObject res = new JsonObject();
        res.addProperty("interacted", true);
        res.addProperty("result", result.toString());
        Screen open = client.screen;
        if (open != null) res.addProperty("screenClass", open.getClass().getName());
        else res.add("screenClass", JsonNull.INSTANCE);
        return res;
    }

    private static List<AbstractWidget> collectWidgets(Screen screen) {
        List<AbstractWidget> out = new ArrayList<>();
        Set<Object> visited = Collections.newSetFromMap(new IdentityHashMap<>());
        collectWidgetsRecursive(screen, out, visited);
        return out;
    }

    private static void collectWidgetsRecursive(
            ContainerEventHandler container,
            List<AbstractWidget> out,
            Set<Object> visited
    ) {
        if (!visited.add(container)) return;
        for (GuiEventListener child : container.children()) {
            if (child instanceof AbstractWidget w) {
                if (visited.add(w)) {
                    out.add(w);
                }
            }
            if (child instanceof ContainerEventHandler nested) {
                collectWidgetsRecursive(nested, out, visited);
            }
        }
    }

    private JsonElement handleClickWidget(Minecraft client, JsonObject params) {
        Screen screen = client.screen;
        if (screen == null) {
            throw new LensWebSocketServer.LensRpcException("NO_SCREEN", "No screen is currently open");
        }
        String btnStr = params.has("button") && !params.get("button").isJsonNull()
                ? params.get("button").getAsString().toLowerCase(Locale.ROOT)
                : "left";
        int btn = switch (btnStr) {
            case "right" -> 1;
            case "middle" -> 2;
            default -> 0;
        };

        double targetX;
        double targetY;
        String matchedLabel = null;

        if (params.has("x") && !params.get("x").isJsonNull() && params.has("y") && !params.get("y").isJsonNull()) {
            targetX = params.get("x").getAsDouble();
            targetY = params.get("y").getAsDouble();
        } else {
            List<AbstractWidget> widgets = collectWidgets(screen);
            AbstractWidget target = null;
            if (params.has("index") && !params.get("index").isJsonNull()) {
                int idx = params.get("index").getAsInt();
                if (idx < 0 || idx >= widgets.size()) {
                    throw new LensWebSocketServer.LensRpcException(
                            "INVALID_WIDGET",
                            "Widget index " + idx + " out of range (0.." + (widgets.size() - 1) + ")"
                    );
                }
                target = widgets.get(idx);
            } else if (params.has("label") && !params.get("label").isJsonNull()) {
                String needle = params.get("label").getAsString().toLowerCase(Locale.ROOT);
                for (AbstractWidget w : widgets) {
                    if (!w.visible) continue;
                    String msg = w.getMessage() != null ? w.getMessage().getString() : "";
                    if (msg.toLowerCase(Locale.ROOT).contains(needle)) {
                        target = w;
                        break;
                    }
                }
                if (target == null) {
                    throw new LensWebSocketServer.LensRpcException(
                            "WIDGET_NOT_FOUND",
                            "No visible widget found matching label \"" + params.get("label").getAsString() + "\""
                    );
                }
            } else {
                throw new LensWebSocketServer.LensRpcException(
                        "BAD_REQUEST",
                        "click_widget requires index, label, or x/y coordinates"
                );
            }
            targetX = target.getX() + target.getWidth() / 2.0;
            targetY = target.getY() + target.getHeight() / 2.0;
            matchedLabel = target.getMessage() != null ? target.getMessage().getString() : "";
        }

        MouseButtonEvent mouseEvent = new MouseButtonEvent(targetX, targetY, new MouseButtonInfo(btn, 0));
        screen.mouseClicked(mouseEvent, false);
        screen.mouseReleased(mouseEvent);

        JsonObject res = new JsonObject();
        res.addProperty("clicked", true);
        if (matchedLabel != null) res.addProperty("label", matchedLabel);
        else res.add("label", JsonNull.INSTANCE);
        res.addProperty("x", targetX);
        res.addProperty("y", targetY);
        return res;
    }

    private JsonElement handleTypeText(Minecraft client, JsonObject params) {
        Screen screen = client.screen;
        if (screen == null) {
            throw new LensWebSocketServer.LensRpcException("NO_SCREEN", "No screen is currently open");
        }
        String text = params.get("text").getAsString();
        boolean clearFirst = params.has("clearFirst") && params.get("clearFirst").getAsBoolean();
        boolean submit = params.has("submit") && params.get("submit").getAsBoolean();

        List<AbstractWidget> widgets = collectWidgets(screen);
        EditBox targetBox = null;
        if (params.has("widgetIndex") && !params.get("widgetIndex").isJsonNull()) {
            int idx = params.get("widgetIndex").getAsInt();
            if (idx >= 0 && idx < widgets.size() && widgets.get(idx) instanceof EditBox eb) {
                targetBox = eb;
            }
        } else if (params.has("widgetLabel") && !params.get("widgetLabel").isJsonNull()) {
            String needle = params.get("widgetLabel").getAsString().toLowerCase(Locale.ROOT);
            for (AbstractWidget w : widgets) {
                if (w instanceof EditBox eb && w.visible) {
                    String msg = w.getMessage() != null ? w.getMessage().getString() : "";
                    if (msg.toLowerCase(Locale.ROOT).contains(needle)) {
                        targetBox = eb;
                        break;
                    }
                }
            }
        } else if (screen.getFocused() instanceof EditBox focusedBox) {
            targetBox = focusedBox;
        } else {
            for (AbstractWidget w : widgets) {
                if (w instanceof EditBox eb && w.visible && w.active) {
                    targetBox = eb;
                    break;
                }
            }
        }

        if (targetBox != null) {
            screen.setFocused(targetBox);
            targetBox.setFocused(true);
            if (clearFirst) {
                targetBox.setValue("");
            }
        }

        for (int i = 0; i < text.length(); i++) {
            CharacterEvent chEvent = new CharacterEvent(text.charAt(i), 0);
            if (!screen.charTyped(chEvent) && targetBox != null) {
                targetBox.charTyped(chEvent);
            }
        }

        if (submit) {
            screen.keyPressed(new KeyEvent(InputConstants.KEY_RETURN, 0, 0));
        }

        JsonObject res = new JsonObject();
        res.addProperty("typed", true);
        if (targetBox != null) res.addProperty("value", targetBox.getValue());
        else res.add("value", JsonNull.INSTANCE);
        return res;
    }

    private static int resolveKeyCode(String rawKey) {
        String norm = rawKey.trim().toLowerCase(Locale.ROOT);
        if (norm.startsWith("key.keyboard.")) {
            return InputConstants.getKey(norm).getValue();
        }
        String mapped = switch (norm) {
            case "esc", "escape" -> "key.keyboard.escape";
            case "enter", "return" -> "key.keyboard.enter";
            case "tab" -> "key.keyboard.tab";
            case "space", " " -> "key.keyboard.space";
            case "backspace" -> "key.keyboard.backspace";
            case "delete", "del" -> "key.keyboard.delete";
            case "up" -> "key.keyboard.up";
            case "down" -> "key.keyboard.down";
            case "left" -> "key.keyboard.left";
            case "right" -> "key.keyboard.right";
            case "shift", "lshift", "left_shift" -> "key.keyboard.left.shift";
            case "ctrl", "control", "lctrl", "left_control" -> "key.keyboard.left.control";
            case "alt", "lalt", "left_alt" -> "key.keyboard.left.alt";
            default -> "key.keyboard." + norm.replace('_', '.');
        };
        InputConstants.Key key = InputConstants.getKey(mapped);
        if (key == InputConstants.UNKNOWN) {
            throw new LensWebSocketServer.LensRpcException("UNKNOWN_KEY", "Unknown key name: " + rawKey);
        }
        return key.getValue();
    }

    private JsonElement handlePressKey(Minecraft client, JsonObject params) {
        String keyName = params.get("key").getAsString();
        boolean shift = params.has("shift") && params.get("shift").getAsBoolean();
        boolean ctrl = params.has("ctrl") && params.get("ctrl").getAsBoolean();
        boolean alt = params.has("alt") && params.get("alt").getAsBoolean();

        int keyCode = resolveKeyCode(keyName);
        int modifiers = 0;
        if (shift) modifiers |= 1;
        if (ctrl) modifiers |= 2;
        if (alt) modifiers |= 4;

        boolean prevShift = LensVirtualMouse.isShiftHeld();
        boolean prevCtrl = LensVirtualMouse.isCtrlHeld();
        boolean prevAlt = LensVirtualMouse.isAltHeld();
        if (shift || ctrl || alt) {
            LensVirtualMouse.setModifiers(shift, ctrl, alt);
        }
        try {
            long handle = client.getWindow().handle();
            KeyEvent keyEvent = new KeyEvent(keyCode, 0, modifiers);
            KeyboardHandlerAccessor kb = (KeyboardHandlerAccessor) client.keyboardHandler;
            kb.spyglass$keyPress(handle, InputConstants.PRESS, keyEvent);
            kb.spyglass$keyPress(handle, InputConstants.RELEASE, keyEvent);
        } finally {
            if (shift || ctrl || alt) {
                LensVirtualMouse.setModifiers(prevShift, prevCtrl, prevAlt);
            }
        }

        JsonObject res = new JsonObject();
        res.addProperty("pressed", true);
        res.addProperty("keyCode", keyCode);
        return res;
    }

    private JsonElement handleClearChat(Minecraft client) {
        if (client.gui != null && client.gui.getChat() != null) {
            client.gui.getChat().clearMessages(false);
        }
        JsonObject res = new JsonObject();
        res.addProperty("cleared", true);
        return res;
    }

    private CompletableFuture<JsonElement> handleWaitReady(JsonObject params) {
        boolean waitForChunks = !params.has("waitForChunks") || params.get("waitForChunks").getAsBoolean();
        boolean waitForRp = !params.has("waitForResourcePack") || params.get("waitForResourcePack").getAsBoolean();
        int settleFrames = params.has("settleFrames") ? params.get("settleFrames").getAsInt() : 3;
        long timeoutMs = params.has("timeoutMs") ? params.get("timeoutMs").getAsLong() : 20_000L;

        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        waiters.add(new PendingWait(future, System.currentTimeMillis(), timeoutMs, waitForChunks, waitForRp, Math.max(1, settleFrames)));
        return future;
    }

    private CompletableFuture<JsonElement> handleCapture(JsonObject params) {
        boolean hideHud = params.has("hideHud") && params.get("hideHud").getAsBoolean();
        boolean hideHand = params.has("hideHand") && params.get("hideHand").getAsBoolean();
        int settleTicks = params.has("settleTicks") ? Math.max(0, params.get("settleTicks").getAsInt()) : 2;
        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();

        client.execute(() -> {
            boolean toggledHud = false;
            boolean prevHideHand = LensCamera.isHideHand() && !LensCamera.isActive();
            try {
                if (hideHand && !LensCamera.isActive()) {
                    LensCamera.setHideHand(true);
                }
                if (hideHud && !client.options.hideGui) {
                    client.options.hideGui = true;
                    toggledHud = true;
                }
                PendingCapture cap = new PendingCapture(future, toggledHud, hideHand && !prevHideHand && !LensCamera.isActive(), settleTicks);
                if (settleTicks == 0) {
                    executeCaptureNow(client, cap);
                } else {
                    pendingCaptures.add(cap);
                }
            } catch (Exception e) {
                if (toggledHud) {
                    client.options.hideGui = false;
                }
                if (hideHand && !prevHideHand && !LensCamera.isActive()) {
                    LensCamera.setHideHand(false);
                }
                future.completeExceptionally(e);
            }
        });
        return future;
    }

    private void executeCaptureNow(Minecraft client, PendingCapture cap) {
        try {
            JsonObject regions = computeRegions(client);
            JsonElement guiBounds = regions.has("gui") ? regions.get("gui") : JsonNull.INSTANCE;
            int guiScale = (int) Math.max(1, Math.round(client.getWindow().getGuiScale()));

            Screenshot.takeScreenshot(client.getMainRenderTarget(), img -> {
                try (img) {
                    byte[] pngBytes = encodePng(img);
                    JsonObject res = new JsonObject();
                    res.addProperty("mimeType", "image/png");
                    res.addProperty("width", img.getWidth());
                    res.addProperty("height", img.getHeight());
                    res.addProperty("guiScale", guiScale);
                    res.addProperty("base64", Base64.getEncoder().encodeToString(pngBytes));
                    res.add("bounds", guiBounds);
                    res.add("regions", regions);
                    cap.future.complete(res);
                } catch (Exception e) {
                    cap.future.completeExceptionally(e);
                } finally {
                    if (cap.restoreHud) {
                        client.options.hideGui = false;
                    }
                    if (cap.restoreHand && !LensCamera.isActive()) {
                        LensCamera.setHideHand(false);
                    }
                }
            });
        } catch (Exception e) {
            if (cap.restoreHud) {
                client.options.hideGui = false;
            }
            if (cap.restoreHand && !LensCamera.isActive()) {
                LensCamera.setHideHand(false);
            }
            cap.future.completeExceptionally(e);
        }
    }

    private JsonObject computeRegions(Minecraft client) {
        Window w = client.getWindow();
        int fbW = w.getWidth();
        int fbH = w.getHeight();
        int scale = Math.max(1, (int) Math.round(w.getGuiScale()));
        JsonObject regions = new JsonObject();
        regions.add("full", box(0, 0, fbW, fbH));

        Screen screen = client.screen;
        if (screen instanceof AbstractContainerScreen<?> containerScreen) {
            AbstractContainerScreenAccessor acc = (AbstractContainerScreenAccessor) containerScreen;
            regions.add("gui", box(
                    acc.spyglass$getLeftPos() * scale,
                    acc.spyglass$getTopPos() * scale,
                    acc.spyglass$getImageWidth() * scale,
                    acc.spyglass$getImageHeight() * scale
            ));
        }

        int hotbarW = 184 * scale;
        int hotbarH = 26 * scale;
        regions.add("hotbar", box((fbW - hotbarW) / 2, Math.max(0, fbH - hotbarH), hotbarW, hotbarH));

        int chatW = Math.min(fbW, 340 * scale);
        int chatH = Math.min(fbH, 200 * scale);
        int chatBottomMargin = 36 * scale;
        regions.add("chat", box(0, Math.max(0, fbH - chatH - chatBottomMargin), chatW, chatH));

        int sbW = Math.min(fbW, 200 * scale);
        int sbH = Math.min(fbH, 220 * scale);
        regions.add("scoreboard", box(Math.max(0, fbW - sbW), Math.max(0, (fbH - sbH) / 2), sbW, sbH));

        int titleW = Math.min(fbW, 420 * scale);
        int titleH = Math.min(fbH, 120 * scale);
        regions.add("title", box((fbW - titleW) / 2, Math.max(0, fbH / 2 - titleH / 2 - 20 * scale), titleW, titleH));

        int abW = Math.min(fbW, 360 * scale);
        int abH = Math.min(fbH, 32 * scale);
        regions.add("actionbar", box((fbW - abW) / 2, Math.max(0, fbH - 74 * scale), abW, abH));

        return regions;
    }

    private static JsonObject box(int x, int y, int width, int height) {
        JsonObject o = new JsonObject();
        o.addProperty("x", Math.max(0, x));
        o.addProperty("y", Math.max(0, y));
        o.addProperty("width", Math.max(1, width));
        o.addProperty("height", Math.max(1, height));
        return o;
    }

    private static byte[] encodePng(NativeImage img) throws IOException {
        Path tmp = Files.createTempFile("spyglass-cap-", ".png");
        try {
            img.writeToFile(tmp);
            return Files.readAllBytes(tmp);
        } finally {
            Files.deleteIfExists(tmp);
        }
    }

    private JsonElement handleGetState(Minecraft client) {
        JsonObject res = new JsonObject();
        res.addProperty("protocolVersion", LensBootstrap.PROTOCOL_VERSION);
        res.addProperty("mcVersion", SharedConstants.getCurrentVersion().name());
        res.addProperty("modVersion", LensBootstrap.MOD_VERSION);
        res.addProperty("inWorld", client.level != null && client.player != null);
        String addr = currentServerAddress(client);
        if (addr != null) res.addProperty("serverAddress", addr); else res.add("serverAddress", JsonNull.INSTANCE);
        res.addProperty("resourcePackLoading", client.getOverlay() != null);
        res.addProperty("pendingChunkBuilds", client.levelRenderer != null && !client.levelRenderer.hasRenderedAllSections() ? 1 : 0);
        res.addProperty("fps", client.getFps());

        Window w = client.getWindow();
        int guiScale = w != null ? Math.max(1, (int) Math.round(w.getGuiScale())) : 1;
        res.addProperty("windowWidth", w != null ? w.getWidth() : 0);
        res.addProperty("windowHeight", w != null ? w.getHeight() : 0);
        res.addProperty("guiScale", guiScale);

        if (client.player != null && client.level != null) {
            JsonObject p = new JsonObject();
            p.addProperty("name", client.player.getGameProfile().name());
            p.addProperty("uuid", client.player.getStringUUID());
            p.addProperty("x", client.player.getX());
            p.addProperty("y", client.player.getY());
            p.addProperty("z", client.player.getZ());
            p.addProperty("yaw", client.player.getYRot());
            p.addProperty("pitch", client.player.getXRot());
            p.addProperty("dimension", client.level.dimension().identifier().toString());
            p.addProperty("selectedHotbarSlot", client.player.getInventory().getSelectedSlot());
            res.add("player", p);
        } else {
            res.add("player", JsonNull.INSTANCE);
        }

        Screen screen = client.screen;
        if (screen != null) {
            JsonObject sc = new JsonObject();
            sc.addProperty("className", screen.getClass().getSimpleName());
            sc.addProperty("title", screen.getTitle() != null ? screen.getTitle().getString() : "");
            boolean isContainer = screen instanceof AbstractContainerScreen<?>;
            sc.addProperty("isContainer", isContainer);
            JsonArray slotsArr = new JsonArray();
            if (isContainer) {
                AbstractContainerScreen<?> containerScreen = (AbstractContainerScreen<?>) screen;
                AbstractContainerScreenAccessor acc = (AbstractContainerScreenAccessor) containerScreen;
                sc.add("bounds", box(
                        acc.spyglass$getLeftPos() * guiScale,
                        acc.spyglass$getTopPos() * guiScale,
                        acc.spyglass$getImageWidth() * guiScale,
                        acc.spyglass$getImageHeight() * guiScale
                ));
                var menu = containerScreen.getMenu();
                sc.addProperty("slotCount", menu.slots.size());
                for (int i = 0; i < menu.slots.size(); i++) {
                    Slot slot = menu.slots.get(i);
                    ItemStack stack = slot.getItem();
                    if (stack.isEmpty()) continue;
                    JsonObject si = new JsonObject();
                    si.addProperty("slot", i);
                    si.addProperty("itemId", BuiltInRegistries.ITEM.getKey(stack.getItem()).toString());
                    si.addProperty("count", stack.getCount());
                    si.addProperty("displayName", stack.getHoverName().getString());
                    si.add("lore", extractLoreJson(stack));
                    Identifier itemModel = stack.get(DataComponents.ITEM_MODEL);
                    if (itemModel != null) si.addProperty("itemModel", itemModel.toString());
                    CustomModelData cmd = stack.get(DataComponents.CUSTOM_MODEL_DATA);
                    if (cmd != null && !cmd.floats().isEmpty()) {
                        si.addProperty("customModelData", cmd.floats().getFirst());
                    }
                    si.addProperty("x", acc.spyglass$getLeftPos() + slot.x);
                    si.addProperty("y", acc.spyglass$getTopPos() + slot.y);
                    slotsArr.add(si);
                }
            } else {
                sc.addProperty("slotCount", 0);
                sc.add("bounds", JsonNull.INSTANCE);
            }
            sc.add("slots", slotsArr);

            JsonArray widgetsArr = new JsonArray();
            List<AbstractWidget> widgets = collectWidgets(screen);
            for (int i = 0; i < widgets.size(); i++) {
                AbstractWidget widget = widgets.get(i);
                JsonObject wo = new JsonObject();
                wo.addProperty("index", i);
                wo.addProperty("className", widget.getClass().getSimpleName());
                wo.addProperty("label", widget.getMessage() != null ? widget.getMessage().getString() : "");
                wo.addProperty("x", widget.getX());
                wo.addProperty("y", widget.getY());
                wo.addProperty("width", widget.getWidth());
                wo.addProperty("height", widget.getHeight());
                wo.addProperty("active", widget.active);
                wo.addProperty("visible", widget.visible);
                boolean isEdit = widget instanceof EditBox;
                wo.addProperty("isEditBox", isEdit);
                if (isEdit) {
                    wo.addProperty("value", ((EditBox) widget).getValue());
                }
                widgetsArr.add(wo);
            }
            sc.add("widgets", widgetsArr);
            res.add("screen", sc);
        } else {
            res.add("screen", JsonNull.INSTANCE);
        }

        if (client.level != null) {
            Scoreboard sb = client.level.getScoreboard();
            Objective sidebar = sb.getDisplayObjective(DisplaySlot.SIDEBAR);
            if (sidebar != null) {
                JsonObject sbJson = new JsonObject();
                sbJson.addProperty("title", sidebar.getDisplayName().getString());
                JsonArray lines = new JsonArray();
                List<PlayerScoreEntry> entries = new ArrayList<>(sb.listPlayerScores(sidebar));
                entries.sort(Comparator.comparingInt(PlayerScoreEntry::value).reversed());
                for (PlayerScoreEntry entry : entries) {
                    lines.add(entry.ownerName().getString());
                }
                sbJson.add("lines", lines);
                res.add("scoreboard", sbJson);
            } else {
                res.add("scoreboard", JsonNull.INSTANCE);
            }
        } else {
            res.add("scoreboard", JsonNull.INSTANCE);
        }

        JsonArray bossArr = new JsonArray();
        if (client.gui != null && client.gui.getBossOverlay() != null) {
            Map<UUID, LerpingBossEvent> events =
                    ((BossHealthOverlayAccessor) client.gui.getBossOverlay()).spyglass$getEvents();
            if (events != null) {
                for (Map.Entry<UUID, LerpingBossEvent> entry : events.entrySet()) {
                    LerpingBossEvent ev = entry.getValue();
                    JsonObject b = new JsonObject();
                    b.addProperty("id", entry.getKey().toString());
                    b.addProperty("name", ev.getName().getString());
                    b.addProperty("progress", ev.getProgress());
                    b.addProperty("color", ev.getColor().getName());
                    b.addProperty("overlay", ev.getOverlay().getName());
                    bossArr.add(b);
                }
            }
        }
        res.add("bossbars", bossArr);

        String t = LensTelemetry.getLastTitle();
        String sub = LensTelemetry.getLastSubtitle();
        if (t != null || sub != null) {
            JsonObject titleObj = new JsonObject();
            if (t != null) titleObj.addProperty("title", t); else titleObj.add("title", JsonNull.INSTANCE);
            if (sub != null) titleObj.addProperty("subtitle", sub); else titleObj.add("subtitle", JsonNull.INSTANCE);
            res.add("title", titleObj);
        } else {
            res.add("title", JsonNull.INSTANCE);
        }
        String ab = LensTelemetry.getLastActionBar();
        if (ab != null) res.addProperty("actionbar", ab); else res.add("actionbar", JsonNull.INSTANCE);

        JsonArray chatArr = new JsonArray();
        for (String msg : LensTelemetry.getRecentChat()) {
            chatArr.add(msg);
        }
        res.add("recentChat", chatArr);

        JsonArray displaysArr = new JsonArray();
        if (client.level != null && client.player != null) {
            AABB box = client.player.getBoundingBox().inflate(32.0);
            List<Entity> nearby = client.level.getEntities(
                    client.player,
                    box,
                    e -> e instanceof Display || e instanceof ArmorStand
            );
            for (Entity e : nearby) {
                JsonObject d = new JsonObject();
                String type;
                String text = null;
                if (e instanceof Display.TextDisplay td) {
                    type = "text_display";
                    Component c = ((TextDisplayAccessor) td).spyglass$getText();
                    if (c != null) text = c.getString();
                } else if (e instanceof Display.ItemDisplay) {
                    type = "item_display";
                } else if (e instanceof Display.BlockDisplay) {
                    type = "block_display";
                } else {
                    type = "armor_stand";
                    if (e.hasCustomName() && e.getCustomName() != null) {
                        text = e.getCustomName().getString();
                    }
                }
                d.addProperty("type", type);
                d.addProperty("uuid", e.getStringUUID());
                d.addProperty("x", e.getX());
                d.addProperty("y", e.getY());
                d.addProperty("z", e.getZ());
                d.addProperty("distance", e.distanceTo(client.player));
                if (text != null) d.addProperty("text", text); else d.add("text", JsonNull.INSTANCE);
                displaysArr.add(d);
            }
        }
        res.add("nearbyDisplays", displaysArr);

        JsonArray warnArr = new JsonArray();
        for (String warn : warnings) {
            warnArr.add(warn);
        }
        res.add("warnings", warnArr);
        return res;
    }

    private static JsonArray extractLoreJson(ItemStack stack) {
        JsonArray arr = new JsonArray();
        ItemLore lore = stack.get(DataComponents.LORE);
        if (lore != null) {
            for (Component line : lore.lines()) {
                arr.add(line.getString());
            }
        }
        return arr;
    }

    private static String currentServerAddress(Minecraft client) {
        ServerData data = client.getCurrentServer();
        return data != null ? data.ip : null;
    }

    private static final class PendingWait {
        final CompletableFuture<JsonElement> future;
        final long startedAtMs;
        final long timeoutMs;
        final boolean waitForChunks;
        final boolean waitForRp;
        final int settleFrames;
        int settledTicks = 0;

        PendingWait(CompletableFuture<JsonElement> future, long startedAtMs, long timeoutMs, boolean waitForChunks, boolean waitForRp, int settleFrames) {
            this.future = future;
            this.startedAtMs = startedAtMs;
            this.timeoutMs = timeoutMs;
            this.waitForChunks = waitForChunks;
            this.waitForRp = waitForRp;
            this.settleFrames = settleFrames;
        }
    }

    private static final class PendingCapture {
        final CompletableFuture<JsonElement> future;
        final boolean restoreHud;
        final boolean restoreHand;
        int remainingTicks;

        PendingCapture(CompletableFuture<JsonElement> future, boolean restoreHud, boolean restoreHand, int remainingTicks) {
            this.future = future;
            this.restoreHud = restoreHud;
            this.restoreHand = restoreHand;
            this.remainingTicks = remainingTicks;
        }
    }

    // ---- Direct-to-ffmpeg Cinema Recording (render_path + start_video / stop_video) ----

    @FunctionalInterface
    private interface PixelCallback {
        void accept(int[] abgr, int width, int height, Throwable error);
    }

    private boolean isHudHidden(Minecraft client) {
        return client.options.hideGui;
    }

    private void setHudHidden(Minecraft client, boolean hidden) {
        client.options.hideGui = hidden;
    }

    private void grabPixelsAsync(Minecraft client, PixelCallback cb) {
        Screenshot.takeScreenshot(client.getMainRenderTarget(), nativeImage -> {
            try (NativeImage img = nativeImage) {
                cb.accept(img.getPixelsABGR(), img.getWidth(), img.getHeight(), null);
            } catch (Throwable t) {
                cb.accept(null, 0, 0, t);
            }
        });
    }

    private void runQuietCommand(Minecraft client, String cmd) {
        if (client.hasSingleplayerServer() && client.getSingleplayerServer() != null) {
            IntegratedServer server = client.getSingleplayerServer();
            server.execute(() -> server.getCommands().performPrefixedCommand(
                    server.createCommandSourceStack().withSuppressedOutput(),
                    cmd
            ));
        } else if (client.getConnection() != null) {
            client.getConnection().sendCommand(cmd);
        }
    }

    public void onRenderFrame(Minecraft client) {
        ActivePathJob job = this.activePathJob;
        if (job != null) {
            stepPathJob(client, job);
            return;
        }

        ActiveVideoStream stream = this.activeVideoStream;
        if (stream != null) {
            stepVideoStream(client, stream);
        }
    }

    private CompletableFuture<JsonElement> handleRenderPath(JsonObject params) {
        if (this.activePathJob != null || this.activeVideoStream != null) {
            return CompletableFuture.failedFuture(new LensWebSocketServer.LensRpcException(
                    "RECORDING_IN_PROGRESS",
                    "A video recording or path render is already running"
            ));
        }
        String outputPath = params.get("outputPath").getAsString();
        String format = params.has("format") && !params.get("format").isJsonNull()
                ? params.get("format").getAsString()
                : "mp4";
        int fps = params.has("fps") && !params.get("fps").isJsonNull() ? params.get("fps").getAsInt() : 30;
        Integer maxWidth = params.has("maxWidth") && !params.get("maxWidth").isJsonNull()
                ? params.get("maxWidth").getAsInt()
                : null;
        boolean hideHud = !params.has("hideHud") || params.get("hideHud").getAsBoolean();
        boolean hideHand = !params.has("hideHand") || params.get("hideHand").getAsBoolean();
        int settleFrames = params.has("settleFrames") && !params.get("settleFrames").isJsonNull()
                ? Math.max(1, params.get("settleFrames").getAsInt())
                : 1;
        boolean lockSimulation = params.has("lockSimulation") && params.get("lockSimulation").getAsBoolean();
        float simulationSpeed = params.has("simulationSpeed") && !params.get("simulationSpeed").isJsonNull()
                ? Math.max(0.05f, Math.min(10.0f, params.get("simulationSpeed").getAsFloat()))
                : 1.0f;
        String ffmpegPath = params.has("ffmpegPath") && !params.get("ffmpegPath").isJsonNull()
                ? params.get("ffmpegPath").getAsString()
                : null;

        JsonArray rawPoses = params.getAsJsonArray("poses");
        if (rawPoses == null || rawPoses.isEmpty()) {
            return CompletableFuture.failedFuture(new LensWebSocketServer.LensRpcException(
                    "BAD_REQUEST",
                    "render_path requires a non-empty poses array"
            ));
        }

        List<PathPose> poses = new ArrayList<>(rawPoses.size());
        for (JsonElement el : rawPoses) {
            JsonObject o = el.getAsJsonObject();
            poses.add(new PathPose(
                    o.get("x").getAsDouble(),
                    o.get("y").getAsDouble(),
                    o.get("z").getAsDouble(),
                    o.get("yaw").getAsFloat(),
                    o.get("pitch").getAsFloat(),
                    o.has("roll") && !o.get("roll").isJsonNull() ? o.get("roll").getAsFloat() : 0.0f,
                    o.has("fov") && !o.get("fov").isJsonNull() ? o.get("fov").getAsFloat() : 48.0f,
                    o.has("timeTick") && !o.get("timeTick").isJsonNull() ? o.get("timeTick").getAsLong() : null
            ));
        }

        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        ActivePathJob job = new ActivePathJob(
                future,
                Path.of(outputPath),
                format,
                fps,
                maxWidth,
                hideHud,
                hideHand,
                settleFrames,
                lockSimulation,
                simulationSpeed,
                ffmpegPath,
                poses
        );
        Minecraft.getInstance().execute(() -> this.activePathJob = job);
        return future;
    }

    private void applyPathPose(Minecraft client, ActivePathJob job, int idx) {
        PathPose p = job.poses.get(idx);
        LensCamera.set(p.x, p.y, p.z, p.yaw, p.pitch, p.roll, p.fov, job.hideHand);
        if (p.timeTick != null) {
            runQuietCommand(client, "time set " + p.timeTick);
        }
        if (job.lockSimulation && idx > 0) {
            job.tickAccumulator += (20.0f * job.simulationSpeed) / Math.max(1, job.fps);
            if (job.tickAccumulator >= 1.0f) {
                int steps = (int) Math.floor(job.tickAccumulator);
                job.tickAccumulator -= steps;
                runQuietCommand(client, "tick step " + steps);
            }
        }
    }

    private void stepPathJob(Minecraft client, ActivePathJob job) {
        if (job.captureInFlight || job.finished) {
            return;
        }
        try {
            if (!job.initialized) {
                job.prevHudHidden = isHudHidden(client);
                if (job.hideHud) {
                    setHudHidden(client, true);
                }
                if (job.lockSimulation) {
                    runQuietCommand(client, "tick freeze");
                }
                applyPathPose(client, job, 0);
                job.waitFrames = Math.max(2, job.settleFrames);
                job.initialized = true;
                return;
            }
            if (job.waitFrames > 0) {
                job.waitFrames--;
                if (job.waitFrames > 0) {
                    return;
                }
            }

            job.captureInFlight = true;
            grabPixelsAsync(client, (abgr, w, h, err) -> {
                if (err != null) {
                    failPathJob(client, job, err);
                    return;
                }
                try {
                    if (job.recorder == null) {
                        job.recorder = new LensVideoRecorder(
                                job.outputPath,
                                job.format,
                                w,
                                h,
                                job.fps,
                                job.maxWidth,
                                job.ffmpegPath
                        );
                    }
                    job.recorder.submitAbgrPixels(abgr, w, h);
                    job.currentIndex++;

                    if (job.currentIndex < job.poses.size()) {
                        client.execute(() -> {
                            applyPathPose(client, job, job.currentIndex);
                            job.waitFrames = job.settleFrames;
                            job.captureInFlight = false;
                        });
                    } else {
                        job.finished = true;
                        this.activePathJob = null;
                        client.execute(() -> {
                            if (job.hideHud && !job.prevHudHidden) {
                                setHudHidden(client, false);
                            }
                            if (job.lockSimulation) {
                                runQuietCommand(client, "tick unfreeze");
                            }
                        });
                        LensVideoRecorder rec = job.recorder;
                        CompletableFuture.runAsync(() -> {
                            try {
                                LensVideoRecorder.FinishStats stats = rec.finish();
                                job.future.complete(videoStatsToJson(stats));
                            } catch (Throwable t) {
                                job.future.completeExceptionally(t);
                            }
                        });
                    }
                } catch (Throwable t) {
                    failPathJob(client, job, t);
                }
            });
        } catch (Throwable t) {
            failPathJob(client, job, t);
        }
    }

    private void failPathJob(Minecraft client, ActivePathJob job, Throwable err) {
        if (job.finished) return;
        job.finished = true;
        this.activePathJob = null;
        if (job.recorder != null) {
            job.recorder.abort();
        }
        client.execute(() -> {
            if (job.hideHud && !job.prevHudHidden) {
                setHudHidden(client, false);
            }
            if (job.lockSimulation) {
                runQuietCommand(client, "tick unfreeze");
            }
        });
        job.future.completeExceptionally(err);
    }

    private CompletableFuture<JsonElement> handleStartVideo(JsonObject params) {
        if (this.activePathJob != null || this.activeVideoStream != null) {
            return CompletableFuture.failedFuture(new LensWebSocketServer.LensRpcException(
                    "RECORDING_IN_PROGRESS",
                    "A video recording or path render is already running"
            ));
        }
        String outputPath = params.get("outputPath").getAsString();
        String format = params.has("format") && !params.get("format").isJsonNull()
                ? params.get("format").getAsString()
                : "mp4";
        int fps = params.has("fps") && !params.get("fps").isJsonNull()
                ? Math.max(1, Math.min(60, params.get("fps").getAsInt()))
                : 30;
        Integer maxWidth = params.has("maxWidth") && !params.get("maxWidth").isJsonNull()
                ? params.get("maxWidth").getAsInt()
                : null;
        boolean hideHud = params.has("hideHud") && params.get("hideHud").getAsBoolean();
        boolean hideHand = params.has("hideHand") && params.get("hideHand").getAsBoolean();
        String ffmpegPath = params.has("ffmpegPath") && !params.get("ffmpegPath").isJsonNull()
                ? params.get("ffmpegPath").getAsString()
                : null;

        return runOnClient(client -> {
            boolean prevHud = isHudHidden(client);
            boolean prevHand = LensCamera.isHideHand() && !LensCamera.isActive();
            if (hideHud) setHudHidden(client, true);
            if (hideHand && !LensCamera.isActive()) LensCamera.setHideHand(true);

            this.activeVideoStream = new ActiveVideoStream(
                    Path.of(outputPath),
                    format,
                    fps,
                    maxWidth,
                    hideHud,
                    hideHand,
                    prevHud,
                    prevHand,
                    ffmpegPath
            );
            JsonObject res = new JsonObject();
            res.addProperty("recording", true);
            res.addProperty("outputPath", Path.of(outputPath).toAbsolutePath().normalize().toString());
            res.addProperty("fps", fps);
            return res;
        });
    }

    private void stepVideoStream(Minecraft client, ActiveVideoStream stream) {
        if (stream.stopping || stream.captureInFlight) {
            return;
        }
        long nowNs = System.nanoTime();
        if (stream.nextCaptureNs != 0 && nowNs < stream.nextCaptureNs) {
            return;
        }
        stream.nextCaptureNs = (stream.nextCaptureNs == 0)
                ? nowNs + stream.intervalNs
                : Math.max(nowNs, stream.nextCaptureNs + stream.intervalNs);
        stream.captureInFlight = true;

        grabPixelsAsync(client, (abgr, w, h, err) -> {
            try {
                if (err != null) {
                    stream.streamError = err;
                    return;
                }
                if (stream.recorder == null) {
                    stream.recorder = new LensVideoRecorder(
                            stream.outputPath,
                            stream.format,
                            w,
                            h,
                            stream.fps,
                            stream.maxWidth,
                            stream.ffmpegPath
                    );
                }
                stream.recorder.submitAbgrPixels(abgr, w, h);
            } catch (Throwable t) {
                stream.streamError = t;
            } finally {
                stream.captureInFlight = false;
                if (stream.stopFuture != null) {
                    finalizeVideoStream(client, stream);
                }
            }
        });
    }

    private CompletableFuture<JsonElement> handleStopVideo() {
        ActiveVideoStream stream = this.activeVideoStream;
        if (stream == null) {
            return CompletableFuture.failedFuture(new LensWebSocketServer.LensRpcException(
                    "NO_ACTIVE_RECORDING",
                    "No active video recording stream"
            ));
        }
        CompletableFuture<JsonElement> future = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            stream.stopping = true;
            stream.stopFuture = future;
            if (!stream.captureInFlight) {
                finalizeVideoStream(client, stream);
            }
        });
        return future;
    }

    private void finalizeVideoStream(Minecraft client, ActiveVideoStream stream) {
        if (stream.finalized) return;
        stream.finalized = true;
        this.activeVideoStream = null;

        client.execute(() -> {
            if (stream.hideHud && !stream.prevHudHidden) {
                setHudHidden(client, false);
            }
            if (stream.hideHand && !stream.prevHandHidden && !LensCamera.isActive()) {
                LensCamera.setHideHand(false);
            }
        });

        CompletableFuture<JsonElement> future = stream.stopFuture;
        if (stream.streamError != null) {
            if (stream.recorder != null) stream.recorder.abort();
            if (future != null) future.completeExceptionally(stream.streamError);
            return;
        }
        if (stream.recorder == null) {
            if (future != null) {
                future.completeExceptionally(new LensWebSocketServer.LensRpcException(
                        "NO_FRAMES_CAPTURED",
                        "stop_video called before any frame was captured"
                ));
            }
            return;
        }
        LensVideoRecorder rec = stream.recorder;
        CompletableFuture.runAsync(() -> {
            try {
                LensVideoRecorder.FinishStats stats = rec.finish();
                if (future != null) future.complete(videoStatsToJson(stats));
            } catch (Throwable t) {
                if (future != null) future.completeExceptionally(t);
            }
        });
    }


    private JsonObject handleSetSkin(Minecraft client, JsonObject params) {
        String target = getOptionalString(params, "target");
        if (target == null || target.isBlank()) target = "self";
        String pngBase64 = getOptionalString(params, "pngBase64");
        if (pngBase64 == null || pngBase64.isBlank()) {
            throw new IllegalArgumentException("set_skin requires non-empty pngBase64");
        }
        String model = getOptionalString(params, "model");
        if (model == null || model.isBlank()) model = "classic";
        String capeBase64 = getOptionalString(params, "capeBase64");
        String displayName = getOptionalString(params, "displayName");
        Boolean showNameTag = getOptionalBoolean(params, "showNameTag");
        try {
            boolean hasCape = LensSkinManager.setSkin(client, target, pngBase64, model, capeBase64, displayName, showNameTag);
            JsonObject res = new JsonObject();
            res.addProperty("applied", true);
            res.addProperty("target", target);
            res.addProperty("model", "slim".equalsIgnoreCase(model) ? "slim" : "classic");
            res.addProperty("hasCape", hasCape);
            return res;
        } catch (IOException e) {
            throw new RuntimeException("Failed to decode skin PNG: " + e.getMessage(), e);
        }
    }

    private JsonObject handleClearSkin(Minecraft client, JsonObject params) {
        String target = getOptionalString(params, "target");
        int cleared = LensSkinManager.clearSkin(client, target);
        JsonObject res = new JsonObject();
        res.addProperty("cleared", cleared);
        return res;
    }

    private JsonObject handleSetName(JsonObject params) {
        String target = getOptionalString(params, "target");
        if (target == null || target.isBlank()) target = "self";
        String displayName = getOptionalString(params, "displayName");
        Boolean showNameTag = getOptionalBoolean(params, "showNameTag");
        LensSkinManager.setName(target, displayName, showNameTag);
        JsonObject res = new JsonObject();
        res.addProperty("applied", true);
        res.addProperty("target", target);
        return res;
    }

    private JsonObject handleSpawnNpc(Minecraft client, JsonObject params) {
        String id = getOptionalString(params, "id");
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("spawn_npc requires non-empty id");
        }
        String name = getOptionalString(params, "name");
        Boolean showNameOpt = getOptionalBoolean(params, "showNameTag");
        boolean showNameTag = showNameOpt == null || showNameOpt;
        double x = params.get("x").getAsDouble();
        double y = params.get("y").getAsDouble();
        double z = params.get("z").getAsDouble();
        float yaw = params.has("yaw") && !params.get("yaw").isJsonNull() ? params.get("yaw").getAsFloat() : 0.0f;
        float pitch = params.has("pitch") && !params.get("pitch").isJsonNull() ? params.get("pitch").getAsFloat() : 0.0f;
        Float headYaw = params.has("headYaw") && !params.get("headYaw").isJsonNull() ? params.get("headYaw").getAsFloat() : null;
        String pose = getOptionalString(params, "pose");
        String pngBase64 = getOptionalString(params, "pngBase64");
        String model = getOptionalString(params, "model");
        String capeBase64 = getOptionalString(params, "capeBase64");
        JsonObject equipment = params.has("equipment") && params.get("equipment").isJsonObject()
                ? params.getAsJsonObject("equipment") : null;
        JsonObject rig = params.has("rig") && params.get("rig").isJsonObject()
                ? params.getAsJsonObject("rig") : null;

        try {
            LensNpcEntity npc = LensNpcManager.spawnNpc(
                    client, id, name, showNameTag, x, y, z, yaw, pitch, headYaw,
                    pose, pngBase64, model, capeBase64, equipment, rig
            );
            JsonObject res = new JsonObject();
            res.addProperty("id", npc.getNpcId());
            res.addProperty("entityId", npc.getId());
            res.addProperty("x", npc.getX());
            res.addProperty("y", npc.getY());
            res.addProperty("z", npc.getZ());
            return res;
        } catch (IOException e) {
            throw new RuntimeException("Failed to spawn NPC with skin: " + e.getMessage(), e);
        }
    }

    private JsonObject handleUpdateNpc(Minecraft client, JsonObject params) {
        String id = getOptionalString(params, "id");
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("update_npc requires non-empty id");
        }
        Double x = getOptionalDouble(params, "x");
        Double y = getOptionalDouble(params, "y");
        Double z = getOptionalDouble(params, "z");
        Float yaw = getOptionalFloat(params, "yaw");
        Float pitch = getOptionalFloat(params, "pitch");
        Float headYaw = getOptionalFloat(params, "headYaw");
        Vec3 lookAt = null;
        if (params.has("lookAt") && params.get("lookAt").isJsonObject()) {
            JsonObject la = params.getAsJsonObject("lookAt");
            lookAt = new Vec3(la.get("x").getAsDouble(), la.get("y").getAsDouble(), la.get("z").getAsDouble());
        }
        long durationMs = params.has("durationMs") && !params.get("durationMs").isJsonNull()
                ? params.get("durationMs").getAsLong() : 0L;
        String easing = getOptionalString(params, "easing");
        Boolean sprint = getOptionalBoolean(params, "sprint");
        String pose = getOptionalString(params, "pose");
        String name = getOptionalString(params, "name");
        Boolean showNameTag = getOptionalBoolean(params, "showNameTag");
        JsonObject equipment = params.has("equipment") && params.get("equipment").isJsonObject()
                ? params.getAsJsonObject("equipment") : null;
        String swingArm = getOptionalString(params, "swingArm");

        LensNpcEntity npc = LensNpcManager.updateNpc(
                client, id, x, y, z, yaw, pitch, headYaw, lookAt,
                durationMs, easing, sprint, pose, name, showNameTag, equipment, swingArm
        );
        JsonObject res = new JsonObject();
        res.addProperty("id", npc.getNpcId());
        res.addProperty("entityId", npc.getId());
        res.addProperty("x", npc.getX());
        res.addProperty("y", npc.getY());
        res.addProperty("z", npc.getZ());
        return res;
    }

    private JsonObject handleRemoveNpc(Minecraft client, JsonObject params) {
        String id = getOptionalString(params, "id");
        int removed = LensNpcManager.removeNpc(client, id);
        JsonObject res = new JsonObject();
        res.addProperty("removed", removed);
        return res;
    }

    private JsonObject handleSetRig(JsonObject params) {
        String target = getOptionalString(params, "target");
        if (target == null || target.isBlank()) target = "self";
        LensRigManager.setRigFromJson(target, params);
        JsonObject res = new JsonObject();
        res.addProperty("applied", true);
        res.addProperty("target", target);
        String preset = getOptionalString(params, "preset");
        if (preset != null) {
            res.addProperty("preset", preset);
        }
        return res;
    }

    private JsonObject handleClearRig(JsonObject params) {
        String target = getOptionalString(params, "target");
        int cleared = LensRigManager.clearRig(target);
        JsonObject res = new JsonObject();
        res.addProperty("cleared", cleared);
        return res;
    }

    private CompletableFuture<JsonElement> handlePlayerControl(JsonObject params) {
        CompletableFuture<JsonElement> out = new CompletableFuture<>();
        Minecraft client = Minecraft.getInstance();
        client.execute(() -> {
            try {
                LensPlayerController.apply(client, params).whenComplete((res, err) -> {
                    if (err != null) out.completeExceptionally(err);
                    else out.complete(res);
                });
            } catch (Throwable t) {
                out.completeExceptionally(t);
            }
        });
        return out;
    }

    private JsonObject handleFollowCamera(Minecraft client, JsonObject params) {
        String target = getOptionalString(params, "target");
        if (target == null || target.isBlank()) target = "self";
        String mode = getOptionalString(params, "mode");
        if (mode == null || mode.isBlank()) mode = "over_shoulder";
        double offX = 0.0, offY = 2.0, offZ = -4.0;
        if (params.has("offset") && params.get("offset").isJsonObject()) {
            JsonObject off = params.getAsJsonObject("offset");
            if (off.has("x")) offX = off.get("x").getAsDouble();
            if (off.has("y")) offY = off.get("y").getAsDouble();
            if (off.has("z")) offZ = off.get("z").getAsDouble();
        }
        double distance = params.has("distance") && !params.get("distance").isJsonNull()
                ? params.get("distance").getAsDouble() : 4.2;
        double heightOffset = params.has("heightOffset") && !params.get("heightOffset").isJsonNull()
                ? params.get("heightOffset").getAsDouble() : 1.7;
        double shoulderOffset = params.has("shoulderOffset") && !params.get("shoulderOffset").isJsonNull()
                ? params.get("shoulderOffset").getAsDouble() : 0.65;
        double orbitSpeed = params.has("orbitSpeedDegPerSec") && !params.get("orbitSpeedDegPerSec").isJsonNull()
                ? params.get("orbitSpeedDegPerSec").getAsDouble() : 45.0;
        double startAngle = params.has("startAngleDeg") && !params.get("startAngleDeg").isJsonNull()
                ? params.get("startAngleDeg").getAsDouble() : 0.0;
        double lookOffX = 0.0, lookOffY = 1.25, lookOffZ = 0.0;
        if (params.has("lookAtOffset") && params.get("lookAtOffset").isJsonObject()) {
            JsonObject lo = params.getAsJsonObject("lookAtOffset");
            if (lo.has("x")) lookOffX = lo.get("x").getAsDouble();
            if (lo.has("y")) lookOffY = lo.get("y").getAsDouble();
            if (lo.has("z")) lookOffZ = lo.get("z").getAsDouble();
        }
        double smoothing = params.has("smoothing") && !params.get("smoothing").isJsonNull()
                ? params.get("smoothing").getAsDouble() : 0.22;
        float roll = params.has("roll") && !params.get("roll").isJsonNull()
                ? params.get("roll").getAsFloat() : 0.0f;
        Float fov = getOptionalFloat(params, "fov");
        boolean hideHand = !params.has("hideHand") || params.get("hideHand").isJsonNull()
                || params.get("hideHand").getAsBoolean();

        LensCamera.startFollow(
                target, mode, offX, offY, offZ,
                distance, heightOffset, shoulderOffset,
                orbitSpeed, startAngle,
                lookOffX, lookOffY, lookOffZ,
                smoothing, roll, fov, hideHand
        );
        updateFollowCamera(client, 1.0f);

        JsonObject res = new JsonObject();
        res.addProperty("active", true);
        res.addProperty("target", target);
        res.addProperty("mode", mode);
        return res;
    }

    public static void updateFollowCamera(Minecraft client, float partialTick) {
        if (client == null || client.level == null || !LensCamera.isFollowActive()) return;
        Entity targetEntity = resolveActorEntity(client, LensCamera.getFollowTarget());
        if (targetEntity == null) return;
        Vec3 pos = targetEntity.getPosition(partialTick);
        float yaw = targetEntity.getViewYRot(partialTick);
        LensCamera.updateFollowPose(pos.x, pos.y, pos.z, yaw);
    }

    private static Entity resolveActorEntity(Minecraft client, String target) {
        if (target == null || target.isBlank() || "self".equalsIgnoreCase(target)) {
            return client.player;
        }
        String norm = target.trim().toLowerCase(Locale.ROOT);
        if (norm.startsWith("npc:")) {
            return LensNpcManager.getNpc(norm.substring(4));
        }
        LensNpcEntity directNpc = LensNpcManager.getNpc(norm);
        if (directNpc != null) return directNpc;
        if (client.level != null) {
            for (AbstractClientPlayer p : client.level.players()) {
                String pname = p.getGameProfile().name();
                if (pname != null && pname.equalsIgnoreCase(norm)) {
                    return p;
                }
            }
        }
        return client.player;
    }

    private JsonObject handleSpawnParticle(Minecraft client, JsonObject params) {
        if (client.level == null) {
            throw new IllegalStateException("Cannot spawn particles: not in a world");
        }
        String rawId = getOptionalString(params, "particle");
        if (rawId == null || rawId.isBlank()) {
            throw new IllegalArgumentException("spawn_particle requires particle name");
        }
        String normalized = rawId.contains(":") ? rawId.trim().toLowerCase(Locale.ROOT)
                : "minecraft:" + rawId.trim().toLowerCase(Locale.ROOT);
        double x = params.get("x").getAsDouble();
        double y = params.get("y").getAsDouble();
        double z = params.get("z").getAsDouble();
        int count = params.has("count") && !params.get("count").isJsonNull()
                ? Math.max(1, Math.min(500, params.get("count").getAsInt())) : 20;
        double spreadX = params.has("spreadX") && !params.get("spreadX").isJsonNull()
                ? params.get("spreadX").getAsDouble() : 0.4;
        double spreadY = params.has("spreadY") && !params.get("spreadY").isJsonNull()
                ? params.get("spreadY").getAsDouble() : 0.4;
        double spreadZ = params.has("spreadZ") && !params.get("spreadZ").isJsonNull()
                ? params.get("spreadZ").getAsDouble() : 0.4;
        double speed = params.has("speed") && !params.get("speed").isJsonNull()
                ? params.get("speed").getAsDouble() : 0.05;
        String colorHex = getOptionalString(params, "color");
        float scale = params.has("scale") && !params.get("scale").isJsonNull()
                ? params.get("scale").getAsFloat() : 1.0f;

        ParticleOptions options;
        if ("minecraft:dust".equals(normalized)) {
            int rgb = parseHexRgb(colorHex, 0xFF5500);
            options = new DustParticleOptions(rgb, Math.max(0.01f, Math.min(4.0f, scale)));
        } else {
            Identifier loc = Identifier.parse(normalized);
            ParticleType<?> pt = BuiltInRegistries.PARTICLE_TYPE.getValue(loc);
            if (!(pt instanceof SimpleParticleType simple)) {
                throw new IllegalArgumentException("Unsupported or unknown simple particle type: " + normalized);
            }
            options = simple;
        }

        ThreadLocalRandom rng = ThreadLocalRandom.current();
        for (int i = 0; i < count; i++) {
            double px = x + (rng.nextDouble() - 0.5) * 2.0 * spreadX;
            double py = y + (rng.nextDouble() - 0.5) * 2.0 * spreadY;
            double pz = z + (rng.nextDouble() - 0.5) * 2.0 * spreadZ;
            double vx = (rng.nextDouble() - 0.5) * 2.0 * speed;
            double vy = rng.nextDouble() * speed;
            double vz = (rng.nextDouble() - 0.5) * 2.0 * speed;
            client.level.addParticle(options, px, py, pz, vx, vy, vz);
        }

        JsonObject res = new JsonObject();
        res.addProperty("spawned", count);
        res.addProperty("particle", normalized);
        return res;
    }

    private JsonObject handlePlaySound(Minecraft client, JsonObject params) {
        if (client.level == null) {
            throw new IllegalStateException("Cannot play sound: not in a world");
        }
        String rawId = getOptionalString(params, "sound");
        if (rawId == null || rawId.isBlank()) {
            throw new IllegalArgumentException("play_sound requires sound id");
        }
        String normalized = rawId.contains(":") ? rawId.trim().toLowerCase(Locale.ROOT)
                : "minecraft:" + rawId.trim().toLowerCase(Locale.ROOT);
        Identifier loc = Identifier.parse(normalized);
        SoundEvent event = BuiltInRegistries.SOUND_EVENT.getValue(loc);
        if (event == null) {
            event = SoundEvent.createVariableRangeEvent(loc);
        }
        double x = params.has("x") && !params.get("x").isJsonNull()
                ? params.get("x").getAsDouble()
                : (client.player != null ? client.player.getX() : 0.0);
        double y = params.has("y") && !params.get("y").isJsonNull()
                ? params.get("y").getAsDouble()
                : (client.player != null ? client.player.getY() : 64.0);
        double z = params.has("z") && !params.get("z").isJsonNull()
                ? params.get("z").getAsDouble()
                : (client.player != null ? client.player.getZ() : 0.0);
        float volume = params.has("volume") && !params.get("volume").isJsonNull()
                ? params.get("volume").getAsFloat() : 1.0f;
        float pitch = params.has("pitch") && !params.get("pitch").isJsonNull()
                ? params.get("pitch").getAsFloat() : 1.0f;

        client.level.playLocalSound(x, y, z, event, SoundSource.MASTER, volume, pitch, false);

        JsonObject res = new JsonObject();
        res.addProperty("played", true);
        res.addProperty("sound", normalized);
        return res;
    }

    private static int parseHexRgb(String hex, int fallback) {
        if (hex == null || hex.isBlank()) return fallback;
        String clean = hex.trim();
        if (clean.startsWith("#")) clean = clean.substring(1);
        if (clean.startsWith("0x") || clean.startsWith("0X")) clean = clean.substring(2);
        try {
            return Integer.parseInt(clean, 16) & 0xFFFFFF;
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }

    private static String getOptionalString(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsString() : null;
    }

    private static Boolean getOptionalBoolean(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsBoolean() : null;
    }

    private static Double getOptionalDouble(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsDouble() : null;
    }

    private static Float getOptionalFloat(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        return (el != null && !el.isJsonNull()) ? el.getAsFloat() : null;
    }

    private static JsonObject videoStatsToJson(LensVideoRecorder.FinishStats stats) {
        JsonObject res = new JsonObject();
        res.addProperty("outputPath", stats.outputPath());
        res.addProperty("format", stats.format());
        res.addProperty("frameCount", stats.frameCount());
        res.addProperty("fps", stats.fps());
        res.addProperty("width", stats.width());
        res.addProperty("height", stats.height());
        res.addProperty("sizeBytes", stats.sizeBytes());
        res.addProperty("elapsedMs", stats.elapsedMs());
        return res;
    }

    private record PathPose(
            double x,
            double y,
            double z,
            float yaw,
            float pitch,
            float roll,
            float fov,
            Long timeTick
    ) {}

    private static final class ActivePathJob {
        final CompletableFuture<JsonElement> future;
        final Path outputPath;
        final String format;
        final int fps;
        final Integer maxWidth;
        final boolean hideHud;
        final boolean hideHand;
        final int settleFrames;
        final boolean lockSimulation;
        final float simulationSpeed;
        final String ffmpegPath;
        final List<PathPose> poses;
        boolean initialized = false;
        boolean prevHudHidden = false;
        int currentIndex = 0;
        int waitFrames = 0;
        float tickAccumulator = 0.0f;
        volatile boolean captureInFlight = false;
        volatile boolean finished = false;
        LensVideoRecorder recorder;

        ActivePathJob(
                CompletableFuture<JsonElement> future,
                Path outputPath,
                String format,
                int fps,
                Integer maxWidth,
                boolean hideHud,
                boolean hideHand,
                int settleFrames,
                boolean lockSimulation,
                float simulationSpeed,
                String ffmpegPath,
                List<PathPose> poses
        ) {
            this.future = future;
            this.outputPath = outputPath;
            this.format = format;
            this.fps = fps;
            this.maxWidth = maxWidth;
            this.hideHud = hideHud;
            this.hideHand = hideHand;
            this.settleFrames = settleFrames;
            this.lockSimulation = lockSimulation;
            this.simulationSpeed = simulationSpeed;
            this.ffmpegPath = ffmpegPath;
            this.poses = poses;
        }
    }

    private static final class ActiveVideoStream {
        final Path outputPath;
        final String format;
        final int fps;
        final long intervalNs;
        final Integer maxWidth;
        final boolean hideHud;
        final boolean hideHand;
        final boolean prevHudHidden;
        final boolean prevHandHidden;
        final String ffmpegPath;
        long nextCaptureNs = 0L;
        volatile boolean captureInFlight = false;
        volatile boolean stopping = false;
        volatile boolean finalized = false;
        volatile Throwable streamError;
        volatile CompletableFuture<JsonElement> stopFuture;
        LensVideoRecorder recorder;

        ActiveVideoStream(
                Path outputPath,
                String format,
                int fps,
                Integer maxWidth,
                boolean hideHud,
                boolean hideHand,
                boolean prevHudHidden,
                boolean prevHandHidden,
                String ffmpegPath
        ) {
            this.outputPath = outputPath;
            this.format = format;
            this.fps = fps;
            this.intervalNs = Math.max(1_000_000L, 1_000_000_000L / Math.max(1, fps));
            this.maxWidth = maxWidth;
            this.hideHud = hideHud;
            this.hideHand = hideHand;
            this.prevHudHidden = prevHudHidden;
            this.prevHandHidden = prevHandHidden;
            this.ffmpegPath = ffmpegPath;
        }
    }
}

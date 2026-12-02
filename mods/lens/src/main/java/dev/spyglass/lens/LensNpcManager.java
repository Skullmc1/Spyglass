package dev.spyglass.lens;

import com.google.gson.JsonObject;
import com.mojang.authlib.GameProfile;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.resources.Identifier;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.EquipmentSlot;
import net.minecraft.world.entity.Pose;
import net.minecraft.world.item.Item;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.component.SwingAnimation;
import net.minecraft.world.phys.Vec3;

public final class LensNpcManager {
    private static final Map<String, LensNpcEntity> NPCS = new ConcurrentHashMap<>();
    private static final Map<Integer, String> ENTITY_TO_NPC = new ConcurrentHashMap<>();
    private static final AtomicInteger NEXT_ENTITY_ID = new AtomicInteger(-10000);

    private LensNpcManager() {}

    public static String getNpcIdByEntityId(int entityId) {
        return ENTITY_TO_NPC.get(entityId);
    }

    public static LensNpcEntity getNpc(String id) {
        if (id == null) return null;
        return NPCS.get(id.trim().toLowerCase(Locale.ROOT));
    }

    public static LensNpcEntity spawnNpc(
            Minecraft client,
            String id,
            String name,
            boolean showNameTag,
            double x,
            double y,
            double z,
            float yaw,
            float pitch,
            Float headYaw,
            String poseName,
            String pngBase64,
            String model,
            String capeBase64,
            JsonObject equipment,
            JsonObject rig
    ) throws IOException {
        ClientLevel level = client.level;
        if (level == null) {
            throw new IllegalStateException("Cannot spawn NPC: client is not in a world.");
        }
        String key = id.trim().toLowerCase(Locale.ROOT);
        removeNpc(client, key);

        String profileName = (name != null && !name.isBlank()) ? name : id;
        UUID uuid = UUID.nameUUIDFromBytes(("SpyglassNpc:" + key).getBytes(StandardCharsets.UTF_8));
        GameProfile profile = new GameProfile(uuid, profileName);
        LensNpcEntity npc = new LensNpcEntity(level, profile, id);
        int entityId = NEXT_ENTITY_ID.getAndDecrement();
        npc.setId(entityId);
        npc.setCustomDisplayName(name);
        npc.setNameTagVisible(showNameTag);
        npc.snapPose(x, y, z, yaw, pitch, headYaw);
        applyPose(npc, poseName);

        if (equipment != null) {
            applyEquipment(npc, equipment);
        }

        level.addEntity(npc);
        NPCS.put(key, npc);
        ENTITY_TO_NPC.put(entityId, key);

        String targetKey = "npc:" + key;
        if (pngBase64 != null && !pngBase64.isBlank()) {
            LensSkinManager.setSkin(client, targetKey, pngBase64, model, capeBase64, name, showNameTag);
        } else {
            LensSkinManager.setName(targetKey, name, showNameTag);
        }

        if (rig != null) {
            LensRigManager.setRigFromJson(targetKey, rig);
        }

        return npc;
    }

    public static LensNpcEntity updateNpc(
            Minecraft client,
            String id,
            Double x,
            Double y,
            Double z,
            Float yaw,
            Float pitch,
            Float headYaw,
            Vec3 lookAt,
            long durationMs,
            String easing,
            Boolean sprint,
            String poseName,
            String name,
            Boolean showNameTag,
            JsonObject equipment,
            String swingArm
    ) {
        String key = id.trim().toLowerCase(Locale.ROOT);
        LensNpcEntity npc = NPCS.get(key);
        if (npc == null) {
            throw new IllegalArgumentException("NPC not found: " + id);
        }

        if (x != null || y != null || z != null) {
            double tx = x != null ? x : npc.getX();
            double ty = y != null ? y : npc.getY();
            double tz = z != null ? z : npc.getZ();
            if (durationMs > 0) {
                npc.startMove(tx, ty, tz, yaw, pitch, durationMs, easing, Boolean.TRUE.equals(sprint));
            } else {
                npc.snapPose(
                        tx,
                        ty,
                        tz,
                        yaw != null ? yaw : npc.getYRot(),
                        pitch != null ? pitch : npc.getXRot(),
                        headYaw
                );
            }
        } else if (yaw != null || pitch != null || headYaw != null) {
            float ny = yaw != null ? yaw : npc.getYRot();
            float np = pitch != null ? pitch : npc.getXRot();
            float nh = headYaw != null ? headYaw : ny;
            npc.setYRot(ny);
            npc.yBodyRot = ny;
            npc.yHeadRot = nh;
            npc.setXRot(np);
        }

        if (lookAt != null) {
            npc.setLookAtTarget(lookAt);
        }
        if (poseName != null) {
            applyPose(npc, poseName);
        }
        if (name != null) {
            npc.setCustomDisplayName(name);
            LensSkinManager.setName("npc:" + key, name, showNameTag);
        } else if (showNameTag != null) {
            npc.setNameTagVisible(showNameTag);
            LensSkinManager.setName("npc:" + key, null, showNameTag);
        }
        if (equipment != null) {
            applyEquipment(npc, equipment);
        }
        if ("main".equalsIgnoreCase(swingArm)) {
            npc.swing(InteractionHand.MAIN_HAND, SwingAnimation.DEFAULT, false);
        } else if ("off".equalsIgnoreCase(swingArm)) {
            npc.swing(InteractionHand.OFF_HAND, SwingAnimation.DEFAULT, false);
        }
        return npc;
    }

    public static int removeNpc(Minecraft client, String id) {
        if (id == null || id.isBlank()) {
            return clearAll(client);
        }
        String key = id.trim().toLowerCase(Locale.ROOT);
        LensNpcEntity npc = NPCS.remove(key);
        if (npc == null) {
            return 0;
        }
        ENTITY_TO_NPC.remove(npc.getId());
        if (client != null && client.level != null) {
            client.level.removeEntity(npc.getId(), Entity.RemovalReason.DISCARDED);
        }
        LensRigManager.clearRig("npc:" + key);
        if (client != null) {
            LensSkinManager.clearSkin(client, "npc:" + key);
        }
        return 1;
    }

    public static int clearAll(Minecraft client) {
        int count = NPCS.size();
        for (Map.Entry<String, LensNpcEntity> entry : NPCS.entrySet()) {
            LensNpcEntity npc = entry.getValue();
            if (client != null && client.level != null) {
                client.level.removeEntity(npc.getId(), Entity.RemovalReason.DISCARDED);
            }
            LensRigManager.clearRig("npc:" + entry.getKey());
            if (client != null) {
                LensSkinManager.clearSkin(client, "npc:" + entry.getKey());
            }
        }
        NPCS.clear();
        ENTITY_TO_NPC.clear();
        return count;
    }

    public static void tick(Minecraft client) {
        if (client.level == null) {
            if (!NPCS.isEmpty()) {
                NPCS.clear();
                ENTITY_TO_NPC.clear();
            }
            return;
        }
        // ClientLevel ticks added entities automatically; ensure any removed NPCs stay synced
        NPCS.entrySet().removeIf(e -> e.getValue().isRemoved());
    }

    private static void applyPose(LensNpcEntity npc, String poseName) {
        if (poseName == null || poseName.isBlank()) return;
        Pose pose = switch (poseName.toLowerCase(Locale.ROOT)) {
            case "crouching", "sneaking" -> Pose.CROUCHING;
            case "swimming" -> Pose.SWIMMING;
            case "sleeping" -> Pose.SLEEPING;
            case "fall_flying", "elytra" -> Pose.FALL_FLYING;
            default -> Pose.STANDING;
        };
        npc.setPose(pose);
        npc.setShiftKeyDown(pose == Pose.CROUCHING);
    }

    private static void applyEquipment(LensNpcEntity npc, JsonObject eq) {
        setSlotItem(npc, EquipmentSlot.MAINHAND, eq, "mainHand");
        setSlotItem(npc, EquipmentSlot.OFFHAND, eq, "offHand");
        setSlotItem(npc, EquipmentSlot.HEAD, eq, "head");
        setSlotItem(npc, EquipmentSlot.CHEST, eq, "chest");
        setSlotItem(npc, EquipmentSlot.LEGS, eq, "legs");
        setSlotItem(npc, EquipmentSlot.FEET, eq, "feet");
    }

    private static void setSlotItem(LensNpcEntity npc, EquipmentSlot slot, JsonObject eq, String field) {
        if (!eq.has(field) || eq.get(field).isJsonNull()) return;
        String rawId = eq.get(field).getAsString().trim();
        if (rawId.isEmpty() || "air".equalsIgnoreCase(rawId) || "minecraft:air".equalsIgnoreCase(rawId)) {
            npc.setItemSlot(slot, ItemStack.EMPTY);
            return;
        }
        Identifier id = Identifier.tryParse(rawId.contains(":") ? rawId : "minecraft:" + rawId);
        if (id == null) return;
        Item item = BuiltInRegistries.ITEM.getValue(id);
        npc.setItemSlot(slot, new ItemStack(item));
    }
}

package dev.spyglass.lens;

import com.mojang.blaze3d.platform.NativeImage;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import net.minecraft.client.Minecraft;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.core.ClientAsset;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Avatar;
import net.minecraft.world.entity.player.PlayerModelType;
import net.minecraft.world.entity.player.PlayerSkin;

public final class LensSkinManager {
    public record NameOverride(Component displayName, Boolean showNameTag) {}

    private record SkinRecord(PlayerSkin skin, Identifier bodyTextureId, Identifier capeTextureId) {}

    private static final Map<String, SkinRecord> SKINS = new ConcurrentHashMap<>();
    private static final Map<String, NameOverride> NAMES = new ConcurrentHashMap<>();
    private static final AtomicInteger TEXTURE_SEQ = new AtomicInteger(1);

    private LensSkinManager() {}

    public static String normalizeTarget(String target) {
        if (target == null || target.trim().isEmpty()) {
            return "self";
        }
        return target.trim().toLowerCase(Locale.ROOT);
    }

    public static boolean setSkin(
            Minecraft client,
            String target,
            String pngBase64,
            String modelStr,
            String capeBase64,
            String displayName,
            Boolean showNameTag
    ) throws IOException {
        String key = normalizeTarget(target);
        byte[] skinBytes = Base64.getDecoder().decode(pngBase64);
        NativeImage raw = NativeImage.read(skinBytes);
        NativeImage skinImg = ensureModernSkinImage(raw);
        if (skinImg != raw) {
            raw.close();
        }

        int seq = TEXTURE_SEQ.getAndIncrement();
        String safeKey = key.replaceAll("[^a-z0-9_]", "_");
        Identifier bodyId = Identifier.fromNamespaceAndPath("spyglass", "skins/" + safeKey + "_" + seq);
        DynamicTexture bodyTex = new DynamicTexture(() -> "spyglass_skin_" + safeKey + "_" + seq, skinImg);
        client.getTextureManager().register(bodyId, bodyTex);

        Identifier capeId = null;
        ClientAsset.Texture capeAsset = null;
        if (capeBase64 != null && !capeBase64.isBlank()) {
            byte[] capeBytes = Base64.getDecoder().decode(capeBase64);
            NativeImage capeImg = NativeImage.read(capeBytes);
            capeId = Identifier.fromNamespaceAndPath("spyglass", "capes/" + safeKey + "_" + seq);
            DynamicTexture capeTex = new DynamicTexture(() -> "spyglass_cape_" + safeKey + "_" + seq, capeImg);
            client.getTextureManager().register(capeId, capeTex);
            capeAsset = new ClientAsset.ResourceTexture(capeId, capeId);
        }

        PlayerModelType model = "slim".equalsIgnoreCase(modelStr)
                ? PlayerModelType.SLIM
                : PlayerModelType.WIDE;
        PlayerSkin skin = PlayerSkin.insecure(
                new ClientAsset.ResourceTexture(bodyId, bodyId),
                capeAsset,
                null,
                model
        );

        SkinRecord prev = SKINS.put(key, new SkinRecord(skin, bodyId, capeId));
        if (prev != null) {
            releaseTextures(client, prev);
        }

        if (displayName != null || showNameTag != null) {
            setName(key, displayName, showNameTag);
        }
        return capeAsset != null;
    }

    public static void setName(String target, String displayName, Boolean showNameTag) {
        String key = normalizeTarget(target);
        NameOverride prev = NAMES.get(key);
        Component nextName = displayName != null
                ? Component.literal(displayName)
                : (prev != null ? prev.displayName() : null);
        Boolean nextShow = showNameTag != null
                ? showNameTag
                : (prev != null ? prev.showNameTag() : null);
        NAMES.put(key, new NameOverride(nextName, nextShow));
    }

    public static int clearSkin(Minecraft client, String target) {
        if (target == null || target.isBlank()) {
            int count = SKINS.size();
            List<SkinRecord> all = new ArrayList<>(SKINS.values());
            SKINS.clear();
            NAMES.clear();
            for (SkinRecord rec : all) {
                releaseTextures(client, rec);
            }
            return count;
        }
        String key = normalizeTarget(target);
        SkinRecord prev = SKINS.remove(key);
        NAMES.remove(key);
        if (prev != null) {
            releaseTextures(client, prev);
            return 1;
        }
        return 0;
    }

    public static PlayerSkin resolveSkin(AbstractClientPlayer player) {
        if (player == null) {
            return null;
        }
        if (player instanceof LensNpcEntity npc) {
            SkinRecord rec = SKINS.get("npc:" + npc.getNpcId().toLowerCase(Locale.ROOT));
            if (rec != null) {
                return rec.skin();
            }
        }
        Minecraft client = Minecraft.getInstance();
        if (client.player != null && player.getId() == client.player.getId()) {
            SkinRecord self = SKINS.get("self");
            if (self != null) {
                return self.skin();
            }
        }
        String name = player.getGameProfile().name();
        if (name != null) {
            SkinRecord byName = SKINS.get(name.toLowerCase(Locale.ROOT));
            if (byName != null) {
                return byName.skin();
            }
        }
        return null;
    }

    public static NameOverride resolveNameOverride(Avatar entity) {
        if (entity == null) {
            return null;
        }
        if (entity instanceof LensNpcEntity npc) {
            NameOverride explicit = NAMES.get("npc:" + npc.getNpcId().toLowerCase(Locale.ROOT));
            if (explicit != null) {
                return explicit;
            }
            return new NameOverride(npc.getCustomDisplayName(), npc.isNameTagVisible());
        }
        Minecraft client = Minecraft.getInstance();
        if (client.player != null && entity.getId() == client.player.getId()) {
            NameOverride self = NAMES.get("self");
            if (self != null) {
                return self;
            }
        }
        if (entity instanceof AbstractClientPlayer acp) {
            String name = acp.getGameProfile().name();
            if (name != null) {
                NameOverride byName = NAMES.get(name.toLowerCase(Locale.ROOT));
                if (byName != null) {
                    return byName;
                }
            }
        }
        return null;
    }

    private static void releaseTextures(Minecraft client, SkinRecord rec) {
        if (client == null || rec == null) return;
        try {
            if (rec.bodyTextureId() != null) {
                client.getTextureManager().release(rec.bodyTextureId());
            }
            if (rec.capeTextureId() != null) {
                client.getTextureManager().release(rec.capeTextureId());
            }
        } catch (Throwable ignored) {
            // ignore release errors during shutdown
        }
    }

    /**
     * Converts legacy 64x32 Minecraft skins into standard 64x64 layout (including Mojang's
     * legacy opaque-hat transparency fix so classic 2010 skins like Notch render cleanly).
     */
    private static NativeImage ensureModernSkinImage(NativeImage src) {
        if (src.getWidth() != 64 || src.getHeight() != 32) {
            return src;
        }
        NativeImage out = new NativeImage(64, 64, true);
        for (int y = 0; y < 32; y++) {
            for (int x = 0; x < 64; x++) {
                out.setPixel(x, y, src.getPixel(x, y));
            }
        }
        // Mojang legacy hat-layer fix: if every pixel in [32..63, 0..15] is opaque (alpha >= 128),
        // treat the hat layer as unused and clear it to transparent.
        boolean hasTransparentHatPixel = false;
        for (int y = 0; y < 16 && !hasTransparentHatPixel; y++) {
            for (int x = 32; x < 64; x++) {
                int argb = out.getPixel(x, y);
                int alpha = (argb >>> 24) & 0xFF;
                if (alpha < 128) {
                    hasTransparentHatPixel = true;
                    break;
                }
            }
        }
        if (!hasTransparentHatPixel) {
            for (int y = 0; y < 16; y++) {
                for (int x = 32; x < 64; x++) {
                    out.setPixel(x, y, 0);
                }
            }
        }
        // Copy right leg (0..16, 16..32) to left leg (16..32, 48..64)
        copyRect(src, out, 0, 16, 16, 48, 16, 16);
        // Copy right arm (40..56, 16..32) to left arm (32..48, 48..64)
        copyRect(src, out, 40, 16, 32, 48, 16, 16);
        return out;
    }

    private static void copyRect(NativeImage src, NativeImage dst, int sx, int sy, int dx, int dy, int w, int h) {
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                dst.setPixel(dx + x, dy + y, src.getPixel(sx + x, sy + y));
            }
        }
    }
}

package dev.spyglass.lens;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.EnumMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import net.minecraft.client.Minecraft;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.ModelPart;
import net.minecraft.client.player.AbstractClientPlayer;
import net.minecraft.util.Mth;
import net.minecraft.world.entity.Entity;

public final class LensRigManager {
    public enum Bone {
        HEAD, BODY, RIGHT_ARM, LEFT_ARM, RIGHT_LEG, LEFT_LEG
    }

    public record BonePose(
            Float pitchDeg,
            Float yawDeg,
            Float rollDeg,
            Float x,
            Float y,
            Float z
    ) {
        static BonePose rot(float pitch, float yaw, float roll) {
            return new BonePose(pitch, yaw, roll, null, null, null);
        }

        static BonePose rotPos(float pitch, float yaw, float roll, Float x, Float y, Float z) {
            return new BonePose(pitch, yaw, roll, x, y, z);
        }
    }

    private record RigKeyframe(
            long atMs,
            String preset,
            Map<Bone, BonePose> bones,
            String easing
    ) {}

    private static final class RigState {
        String preset;
        boolean additive;
        boolean loop;
        long startNanos;
        long durationNanos;
        String easing;
        Map<Bone, BonePose> fromBones;
        Map<Bone, BonePose> toBones;
        List<RigKeyframe> keyframes;
    }

    private static final Map<String, RigState> RIGS = new ConcurrentHashMap<>();

    private LensRigManager() {}

    public static void setRigFromJson(String target, JsonObject params) {
        String key = LensSkinManager.normalizeTarget(target);
        String preset = getOptString(params, "preset");
        String mode = getOptString(params, "mode");
        boolean additive = "add".equalsIgnoreCase(mode);
        long durationMs = params.has("durationMs") && !params.get("durationMs").isJsonNull()
                ? params.get("durationMs").getAsLong()
                : 0L;
        String easing = getOptString(params, "easing");
        boolean loop = !params.has("loop") || params.get("loop").isJsonNull() || params.get("loop").getAsBoolean();

        Map<Bone, BonePose> targetBones = parseBonesObject(
                params.has("bones") && params.get("bones").isJsonObject() ? params.getAsJsonObject("bones") : null
        );

        List<RigKeyframe> keyframes = null;
        if (params.has("keyframes") && params.get("keyframes").isJsonArray()) {
            JsonArray arr = params.getAsJsonArray("keyframes");
            if (arr.size() >= 2) {
                List<RigKeyframe> parsed = new ArrayList<>(arr.size());
                for (JsonElement el : arr) {
                    if (!el.isJsonObject()) continue;
                    JsonObject kf = el.getAsJsonObject();
                    long atMs = kf.has("atMs") && !kf.get("atMs").isJsonNull() ? Math.max(0L, kf.get("atMs").getAsLong()) : 0L;
                    String kfPreset = getOptString(kf, "preset");
                    String kfEasing = getOptString(kf, "easing");
                    Map<Bone, BonePose> kfBones = parseBonesObject(
                            kf.has("bones") && kf.get("bones").isJsonObject() ? kf.getAsJsonObject("bones") : null
                    );
                    parsed.add(new RigKeyframe(
                            atMs,
                            kfPreset != null ? kfPreset.toLowerCase(Locale.ROOT) : null,
                            kfBones,
                            kfEasing != null ? kfEasing : "ease_in_out"
                    ));
                }
                if (parsed.size() >= 2) {
                    parsed.sort(Comparator.comparingLong(RigKeyframe::atMs));
                    keyframes = parsed;
                }
            }
        }

        RigState prev = RIGS.get(key);
        long now = System.nanoTime();
        Map<Bone, BonePose> fromBones = prev != null ? evaluateBones(prev, now) : new EnumMap<>(Bone.class);

        RigState next = new RigState();
        next.preset = preset != null ? preset.toLowerCase(Locale.ROOT) : null;
        next.additive = additive;
        next.loop = loop;
        next.startNanos = now;
        next.durationNanos = Math.max(0L, durationMs) * 1_000_000L;
        next.easing = easing != null ? easing : "ease_in_out";
        next.fromBones = fromBones;
        next.toBones = targetBones;
        next.keyframes = keyframes;
        RIGS.put(key, next);
    }

    private static Map<Bone, BonePose> parseBonesObject(JsonObject bonesObj) {
        Map<Bone, BonePose> out = new EnumMap<>(Bone.class);
        if (bonesObj == null) return out;
        parseBone(bonesObj, "head", Bone.HEAD, out);
        parseBone(bonesObj, "body", Bone.BODY, out);
        parseBone(bonesObj, "rightArm", Bone.RIGHT_ARM, out);
        parseBone(bonesObj, "leftArm", Bone.LEFT_ARM, out);
        parseBone(bonesObj, "rightLeg", Bone.RIGHT_LEG, out);
        parseBone(bonesObj, "leftLeg", Bone.LEFT_LEG, out);
        return out;
    }

    public static int clearRig(String target) {
        if (target == null || target.isBlank()) {
            int n = RIGS.size();
            RIGS.clear();
            return n;
        }
        return RIGS.remove(LensSkinManager.normalizeTarget(target)) != null ? 1 : 0;
    }

    public static void applyRig(int entityId, HumanoidModel<?> model) {
        if (RIGS.isEmpty()) return;
        RigState state = resolveRigForEntityId(entityId);
        if (state == null) return;

        Map<Bone, BonePose> poses = evaluateBones(state, System.nanoTime());
        applyBone(model.head, poses.get(Bone.HEAD), state.additive);
        applyBone(model.body, poses.get(Bone.BODY), state.additive);
        applyBone(model.rightArm, poses.get(Bone.RIGHT_ARM), state.additive);
        applyBone(model.leftArm, poses.get(Bone.LEFT_ARM), state.additive);
        applyBone(model.rightLeg, poses.get(Bone.RIGHT_LEG), state.additive);
        applyBone(model.leftLeg, poses.get(Bone.LEFT_LEG), state.additive);
    }

    private static RigState resolveRigForEntityId(int entityId) {
        String npcId = LensNpcManager.getNpcIdByEntityId(entityId);
        if (npcId != null) {
            RigState npcRig = RIGS.get("npc:" + npcId);
            if (npcRig != null) return npcRig;
        }
        Minecraft client = Minecraft.getInstance();
        if (client.player != null && client.player.getId() == entityId) {
            RigState self = RIGS.get("self");
            if (self != null) return self;
        }
        if (client.level != null) {
            Entity entity = client.level.getEntity(entityId);
            if (entity instanceof AbstractClientPlayer acp) {
                String name = acp.getGameProfile().getName();
                if (name != null) {
                    return RIGS.get(name.toLowerCase(Locale.ROOT));
                }
            }
        }
        return null;
    }

    private static Map<Bone, BonePose> evaluateBones(RigState state, long nowNanos) {
        double elapsedSec = Math.max(0.0, (nowNanos - state.startNanos) / 1_000_000_000.0);
        if (state.keyframes != null && state.keyframes.size() >= 2) {
            return evaluateKeyframeTimeline(state.keyframes, elapsedSec, state.loop);
        }
        Map<Bone, BonePose> target = new EnumMap<>(Bone.class);
        if (state.preset != null) {
            evaluatePreset(state.preset, elapsedSec, state.loop, target);
        }
        // Explicit bones override preset bones
        target.putAll(state.toBones);

        if (state.durationNanos <= 0L) {
            return target;
        }
        double rawT = (double) (nowNanos - state.startNanos) / (double) state.durationNanos;
        if (rawT >= 1.0) {
            return target;
        }
        float t = (float) applyEasing(Mth.clamp(rawT, 0.0, 1.0), state.easing);
        return blendBoneMaps(state.fromBones, target, t);
    }

    private static Map<Bone, BonePose> evaluateKeyframeTimeline(List<RigKeyframe> kfs, double elapsedSec, boolean loop) {
        double totalMs = kfs.get(kfs.size() - 1).atMs();
        double elapsedMs = elapsedSec * 1000.0;
        if (totalMs <= 0.0) {
            return resolveKeyframePose(kfs.get(kfs.size() - 1), elapsedSec, loop);
        }
        if (loop) {
            elapsedMs = elapsedMs % totalMs;
        } else if (elapsedMs >= totalMs) {
            return resolveKeyframePose(kfs.get(kfs.size() - 1), elapsedSec, false);
        }
        if (elapsedMs <= kfs.get(0).atMs()) {
            return resolveKeyframePose(kfs.get(0), elapsedSec, loop);
        }

        RigKeyframe k0 = kfs.get(0);
        RigKeyframe k1 = kfs.get(kfs.size() - 1);
        for (int i = 0; i < kfs.size() - 1; i++) {
            RigKeyframe a = kfs.get(i);
            RigKeyframe b = kfs.get(i + 1);
            if (elapsedMs >= a.atMs() && elapsedMs <= b.atMs()) {
                k0 = a;
                k1 = b;
                break;
            }
        }
        double span = Math.max(1.0, (double) (k1.atMs() - k0.atMs()));
        double rawT = Mth.clamp((elapsedMs - k0.atMs()) / span, 0.0, 1.0);
        float t = (float) applyEasing(rawT, k1.easing());
        Map<Bone, BonePose> p0 = resolveKeyframePose(k0, elapsedSec, loop);
        Map<Bone, BonePose> p1 = resolveKeyframePose(k1, elapsedSec, loop);
        return blendBoneMaps(p0, p1, t);
    }

    private static Map<Bone, BonePose> resolveKeyframePose(RigKeyframe kf, double elapsedSec, boolean loop) {
        Map<Bone, BonePose> out = new EnumMap<>(Bone.class);
        if (kf.preset() != null) {
            evaluatePreset(kf.preset(), elapsedSec, loop, out);
        }
        if (kf.bones() != null) {
            out.putAll(kf.bones());
        }
        return out;
    }

    private static Map<Bone, BonePose> blendBoneMaps(Map<Bone, BonePose> from, Map<Bone, BonePose> to, float t) {
        Map<Bone, BonePose> blended = new EnumMap<>(Bone.class);
        for (Bone b : Bone.values()) {
            BonePose a = from != null ? from.get(b) : null;
            BonePose c = to != null ? to.get(b) : null;
            if (a == null && c == null) continue;
            blended.put(b, lerpBone(a, c, t));
        }
        return blended;
    }

    private static void evaluatePreset(String preset, double t, boolean loop, Map<Bone, BonePose> out) {
        double phase = loop ? t : Math.min(t, 1.5);
        switch (preset) {
            case "walk" -> {
                float swing = (float) Math.cos(phase * 6.8);
                float bob = (float) Math.abs(Math.sin(phase * 6.8)) * 0.45f;
                out.put(Bone.RIGHT_LEG, BonePose.rot(swing * 40.0f, 0.0f, 0.0f));
                out.put(Bone.LEFT_LEG, BonePose.rot(-swing * 40.0f, 0.0f, 0.0f));
                out.put(Bone.RIGHT_ARM, BonePose.rot(-swing * 32.0f, 0.0f, 3.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(swing * 32.0f, 0.0f, -3.0f));
                out.put(Bone.BODY, BonePose.rotPos(2.0f, 0.0f, 0.0f, null, bob, null));
                out.put(Bone.HEAD, BonePose.rotPos(0.0f, 0.0f, 0.0f, null, bob, null));
            }
            case "run" -> {
                float swing = (float) Math.cos(phase * 10.6);
                float bob = (float) Math.abs(Math.sin(phase * 10.6)) * 0.9f;
                out.put(Bone.RIGHT_LEG, BonePose.rot(swing * 62.0f, 0.0f, 0.0f));
                out.put(Bone.LEFT_LEG, BonePose.rot(-swing * 62.0f, 0.0f, 0.0f));
                out.put(Bone.RIGHT_ARM, BonePose.rot(-swing * 56.0f - 8.0f, 0.0f, 8.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(swing * 56.0f - 8.0f, 0.0f, -8.0f));
                out.put(Bone.BODY, BonePose.rotPos(10.0f, 0.0f, 0.0f, null, bob, null));
                out.put(Bone.HEAD, BonePose.rotPos(-5.0f, 0.0f, 0.0f, null, bob, null));
            }
            case "wave" -> {
                float waveZ = 15.0f + (float) Math.sin(phase * 8.5) * 26.0f;
                out.put(Bone.RIGHT_ARM, BonePose.rot(-155.0f, 0.0f, waveZ));
                out.put(Bone.HEAD, BonePose.rot(-6.0f, -8.0f, (float) Math.sin(phase * 4.25) * 6.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(8.0f, 0.0f, -6.0f));
            }
            case "point" -> {
                out.put(Bone.RIGHT_ARM, BonePose.rot(-88.0f, -8.0f, 4.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(10.0f, 0.0f, -8.0f));
                out.put(Bone.HEAD, BonePose.rot(-4.0f, -8.0f, 0.0f));
            }
            case "salute" -> {
                out.put(Bone.RIGHT_ARM, BonePose.rot(-135.0f, -38.0f, -15.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(6.0f, 0.0f, -4.0f));
                out.put(Bone.HEAD, BonePose.rot(-3.0f, 0.0f, 0.0f));
            }
            case "cheer" -> {
                float bounce = (float) Math.sin(phase * 10.0) * 14.0f;
                out.put(Bone.RIGHT_ARM, BonePose.rot(-162.0f + bounce, 0.0f, 18.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-162.0f - bounce, 0.0f, -18.0f));
                out.put(Bone.HEAD, BonePose.rot(-14.0f, 0.0f, (float) Math.sin(phase * 5.0) * 5.0f));
            }
            case "sit" -> {
                out.put(Bone.RIGHT_LEG, BonePose.rotPos(-80.0f, 12.0f, 0.0f, null, 18.0f, null));
                out.put(Bone.LEFT_LEG, BonePose.rotPos(-80.0f, -12.0f, 0.0f, null, 18.0f, null));
                out.put(Bone.BODY, BonePose.rotPos(4.0f, 0.0f, 0.0f, null, 6.0f, null));
                out.put(Bone.HEAD, BonePose.rotPos(2.0f, 0.0f, 0.0f, null, 6.0f, null));
                out.put(Bone.RIGHT_ARM, BonePose.rotPos(-36.0f, 0.0f, 6.0f, null, 8.0f, null));
                out.put(Bone.LEFT_ARM, BonePose.rotPos(-36.0f, 0.0f, -6.0f, null, 8.0f, null));
            }
            case "combat_stance" -> {
                float sway = (float) Math.sin(phase * 3.0) * 3.5f;
                out.put(Bone.BODY, BonePose.rot(10.0f, -16.0f, 0.0f));
                out.put(Bone.HEAD, BonePose.rot(-4.0f, 12.0f, 0.0f));
                out.put(Bone.RIGHT_ARM, BonePose.rot(-68.0f + sway, -18.0f, 12.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-48.0f - sway, 32.0f, -10.0f));
                out.put(Bone.RIGHT_LEG, BonePose.rot(-18.0f, 8.0f, 6.0f));
                out.put(Bone.LEFT_LEG, BonePose.rot(20.0f, -10.0f, -6.0f));
            }
            case "idle_breathe" -> {
                float breathe = (float) Math.sin(phase * 2.4);
                out.put(Bone.RIGHT_ARM, BonePose.rot(breathe * 3.0f, 0.0f, 4.0f + breathe * 2.5f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-breathe * 3.0f, 0.0f, -4.0f - breathe * 2.5f));
                out.put(Bone.HEAD, BonePose.rot(breathe * 2.0f, (float) Math.sin(phase * 0.9) * 8.0f, 0.0f));
            }
            case "crossed_arms" -> {
                out.put(Bone.RIGHT_ARM, BonePose.rot(-46.0f, -38.0f, -12.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-46.0f, 38.0f, 12.0f));
                out.put(Bone.HEAD, BonePose.rot(2.0f, 0.0f, 0.0f));
            }
            case "bow" -> {
                out.put(Bone.BODY, BonePose.rot(34.0f, 0.0f, 0.0f));
                out.put(Bone.HEAD, BonePose.rotPos(28.0f, 0.0f, 0.0f, null, 2.5f, -3.5f));
                out.put(Bone.RIGHT_ARM, BonePose.rot(-22.0f, -18.0f, 8.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-22.0f, 18.0f, -8.0f));
            }
            case "t_pose" -> {
                out.put(Bone.RIGHT_ARM, BonePose.rot(0.0f, 0.0f, 90.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(0.0f, 0.0f, -90.0f));
                out.put(Bone.RIGHT_LEG, BonePose.rot(0.0f, 0.0f, 0.0f));
                out.put(Bone.LEFT_LEG, BonePose.rot(0.0f, 0.0f, 0.0f));
                out.put(Bone.HEAD, BonePose.rot(0.0f, 0.0f, 0.0f));
                out.put(Bone.BODY, BonePose.rot(0.0f, 0.0f, 0.0f));
            }
            case "dab" -> {
                out.put(Bone.HEAD, BonePose.rot(26.0f, 24.0f, 10.0f));
                out.put(Bone.RIGHT_ARM, BonePose.rot(-110.0f, -45.0f, 10.0f));
                out.put(Bone.LEFT_ARM, BonePose.rot(-120.0f, 18.0f, -72.0f));
            }
            default -> {
                // Unknown preset: leave bones untouched
            }
        }
    }

    private static void applyBone(ModelPart part, BonePose pose, boolean additive) {
        if (part == null || pose == null) return;
        if (pose.pitchDeg() != null) {
            float rad = (float) Math.toRadians(pose.pitchDeg());
            part.xRot = additive ? part.xRot + rad : rad;
        }
        if (pose.yawDeg() != null) {
            float rad = (float) Math.toRadians(pose.yawDeg());
            part.yRot = additive ? part.yRot + rad : rad;
        }
        if (pose.rollDeg() != null) {
            float rad = (float) Math.toRadians(pose.rollDeg());
            part.zRot = additive ? part.zRot + rad : rad;
        }
        if (pose.x() != null) part.x = additive ? part.x + pose.x() : pose.x();
        if (pose.y() != null) part.y = additive ? part.y + pose.y() : pose.y();
        if (pose.z() != null) part.z = additive ? part.z + pose.z() : pose.z();
    }

    private static BonePose lerpBone(BonePose a, BonePose b, float t) {
        Float pitch = lerpOpt(a != null ? a.pitchDeg() : null, b != null ? b.pitchDeg() : null, t);
        Float yaw = lerpOpt(a != null ? a.yawDeg() : null, b != null ? b.yawDeg() : null, t);
        Float roll = lerpOpt(a != null ? a.rollDeg() : null, b != null ? b.rollDeg() : null, t);
        Float x = lerpOpt(a != null ? a.x() : null, b != null ? b.x() : null, t);
        Float y = lerpOpt(a != null ? a.y() : null, b != null ? b.y() : null, t);
        Float z = lerpOpt(a != null ? a.z() : null, b != null ? b.z() : null, t);
        return new BonePose(pitch, yaw, roll, x, y, z);
    }

    private static Float lerpOpt(Float a, Float b, float t) {
        if (a == null && b == null) return null;
        float av = a != null ? a : 0.0f;
        float bv = b != null ? b : 0.0f;
        return Mth.lerp(t, av, bv);
    }

    private static void parseBone(JsonObject parent, String key, Bone bone, Map<Bone, BonePose> out) {
        if (!parent.has(key) || !parent.get(key).isJsonObject()) return;
        JsonObject obj = parent.getAsJsonObject(key);
        out.put(
                bone,
                new BonePose(
                        getOptFloat(obj, "pitch"),
                        getOptFloat(obj, "yaw"),
                        getOptFloat(obj, "roll"),
                        getOptFloat(obj, "x"),
                        getOptFloat(obj, "y"),
                        getOptFloat(obj, "z")
                )
        );
    }

    private static Float getOptFloat(JsonObject obj, String key) {
        if (!obj.has(key) || obj.get(key).isJsonNull()) return null;
        return obj.get(key).getAsFloat();
    }

    private static String getOptString(JsonObject obj, String key) {
        JsonElement el = obj.get(key);
        if (el == null || el.isJsonNull()) return null;
        return el.getAsString();
    }

    private static double applyEasing(double t, String easing) {
        return switch (easing) {
            case "linear" -> t;
            case "ease_out" -> 1.0 - Math.pow(1.0 - t, 3.0);
            default -> t < 0.5 ? 4.0 * t * t * t : 1.0 - Math.pow(-2.0 * t + 2.0, 3.0) / 2.0;
        };
    }
}

import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  composeContactSheet,
  composeVideo,
  computeCameraPath,
  computeFramedPose,
  computeOrbitPath,
  cropRegion,
  detectMissingTexture,
  encodeAnimation,
  findFfmpeg,
  lintClientState,
  LintFinding,
  normalizeCropOrigin,
  renderComparisonCard,
  renderShowcaseCard,
  renderSlotOverlay,
} from "@spyglass/imaging";
import {
  CaptureRegionSchema,
  ClientState,
  FollowCameraParamsSchema,
  NpcEquipmentSchema,
  NpcPoseSchema,
  RigBonesSchema,
  RigKeyframeSchema,
  RigPresetSchema,
  SkinModelSchema,
} from "@spyglass/protocol";
import {
  DEFAULT_MC_VERSION,
  ensureLensJar,
  findCachedLensJar,
  findLocalLensJar,
  getSpyglassPaths,
  ManagedMinecraftClient,
  provisionFabricServer,
  provisionForLoader,
  ProvisionLoaderResult,
  provisionNeoForgeServer,
  provisionShowcaseMods,
  resolveShaderPack,
  resolveSkinSpec,
  SpyglassLoader,
} from "@spyglass/runtime";
import { ManagedGameServer, ManagedModServer, ManagedPaperServer } from "@spyglass/server";

const Vec3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});

const FramingAngleSchema = z.enum([
  "front_iso",
  "back_iso",
  "three_quarter",
  "eye_level",
  "top",
]);

const ShowcaseCardConfigSchema = z.object({
  backdrop: z.enum(["blurred_world", "dark_studio", "gradient_slate", "transparent"]).optional(),
  title: z.string().optional(),
  subtitle: z.string().optional(),
  padding: z.number().int().min(8).max(200).optional(),
});

const CameraKeyframeSchema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
  lookAt: Vec3Schema.optional(),
  yaw: z.number().optional(),
  pitch: z.number().optional(),
  roll: z.number().min(-180).max(180).optional(),
  fov: z.number().min(15).max(120).optional(),
});

const TrailerTransitionSchema = z.enum([
  "fade",
  "fadeblack",
  "dissolve",
  "wipeleft",
  "wiperight",
  "slideleft",
  "smoothleft",
  "circleopen",
  "cut",
]);

const TitleCardSchema = z.object({
  title: z.string().min(1),
  subtitle: z.string().optional(),
  badge: z.string().optional(),
  metaLeft: z.string().optional(),
  metaRight: z.string().optional(),
  durationSec: z.number().min(0.5).max(15).optional(),
  backdrop: z.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
  backgroundImage: z.string().optional(),
});

export const ExtraPlayerConfigSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1).max(16),
  skin: z.string().min(1).optional(),
  skinModel: SkinModelSchema.optional(),
  cape: z.string().min(1).optional(),
  displayName: z.string().optional(),
  showNameTag: z.boolean().optional(),
  op: z.boolean().default(false),
  width: z.number().int().min(320).max(3840).optional(),
  height: z.number().int().min(240).max(2160).optional(),
});
export type ExtraPlayerConfig = z.input<typeof ExtraPlayerConfigSchema>;

const INTERACTIVE_ACTION_SCHEMAS = [
  z.object({ type: z.literal("command"), actor: z.string().optional(), command: z.string().min(1) }),
  z.object({ type: z.literal("console"), command: z.string().min(1) }),
  z.object({ type: z.literal("wait"), ms: z.number().int().min(10).max(30_000) }),
  z.object({
    type: z.literal("wait_ready"),
    actor: z.string().optional(),
    settleFrames: z.number().int().min(1).max(60).optional(),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("wait_for"),
    actor: z.string().optional(),
    event: z.enum(["gui_open", "gui_close", "chat", "title", "actionbar"]),
    contains: z.string().optional(),
    timeoutMs: z.number().int().positive().default(10_000),
  }),
  z.object({
    type: z.literal("click_slot"),
    actor: z.string().optional(),
    slot: z.number().int().nonnegative(),
    button: z
      .enum(["left", "right", "shift_left", "shift_right", "middle", "drop"])
      .default("left"),
  }),
  z.object({
    type: z.literal("hover_slot"),
    actor: z.string().optional(),
    slot: z.number().int().nonnegative(),
    shift: z.boolean().default(false),
    ctrl: z.boolean().default(false),
    alt: z.boolean().default(false),
  }),
  z.object({ type: z.literal("clear_hover"), actor: z.string().optional() }),
  z.object({ type: z.literal("close_screen"), actor: z.string().optional() }),
  z.object({
    type: z.literal("use_item"),
    actor: z.string().optional(),
    hand: z.enum(["main", "off"]).default("main"),
    slot: z.number().int().min(0).max(8).optional(),
  }),
  z.object({
    type: z.literal("interact_block"),
    actor: z.string().optional(),
    x: z.number().int(),
    y: z.number().int(),
    z: z.number().int(),
    face: z.enum(["up", "down", "north", "south", "east", "west"]).default("up"),
    hand: z.enum(["main", "off"]).default("main"),
    slot: z.number().int().min(0).max(8).optional(),
  }),
  z.object({
    type: z.literal("click_widget"),
    actor: z.string().optional(),
    index: z.number().int().nonnegative().optional(),
    label: z.string().min(1).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    button: z.enum(["left", "right", "middle"]).default("left"),
  }),
  z.object({
    type: z.literal("type_text"),
    actor: z.string().optional(),
    text: z.string(),
    widgetIndex: z.number().int().nonnegative().optional(),
    widgetLabel: z.string().min(1).optional(),
    clearFirst: z.boolean().default(false),
    submit: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("press_key"),
    actor: z.string().optional(),
    key: z.string().min(1),
    shift: z.boolean().default(false),
    ctrl: z.boolean().default(false),
    alt: z.boolean().default(false),
  }),
  z.object({ type: z.literal("clear_chat"), actor: z.string().optional() }),
  z.object({
    type: z.literal("camera"),
    actor: z.string().optional(),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number(),
    pitch: z.number(),
    roll: z.number().min(-180).max(180).optional(),
    fov: z.number().min(15).max(120).optional(),
    hideHand: z.boolean().default(true),
  }),
  z.object({
    type: z.literal("follow_camera"),
    actor: z.string().optional(),
    ...FollowCameraParamsSchema.shape,
  }),
  z.object({
    type: z.literal("frame_box"),
    actor: z.string().optional(),
    min: Vec3Schema,
    max: Vec3Schema,
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z.number().min(15).max(120).default(48),
    padding: z.number().min(0).max(2).default(0.35),
  }),
  z.object({
    type: z.literal("frame_display"),
    actor: z.string().optional(),
    contains: z.string().optional(),
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z.number().min(15).max(120).default(48),
    padding: z.number().min(0).max(2).default(0.45),
    boxRadius: z.number().positive().default(1.2),
  }),
  z.object({ type: z.literal("reset_camera"), actor: z.string().optional() }),
  z.object({
    type: z.literal("build_studio"),
    preset: z.enum(["pedestal", "plaza", "dark_void"]).default("pedestal"),
    center: Vec3Schema.default({ x: 0, y: -60, z: 3 }),
  }),
  z.object({
    type: z.literal("set_skin"),
    actor: z.string().optional(),
    target: z.string().min(1).default("self"),
    skin: z.string().min(1),
    model: SkinModelSchema.optional(),
    cape: z.string().min(1).optional(),
    displayName: z.string().optional(),
    showNameTag: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("clear_skin"),
    actor: z.string().optional(),
    target: z.string().optional(),
  }),
  z.object({
    type: z.literal("set_name"),
    actor: z.string().optional(),
    target: z.string().min(1).default("self"),
    displayName: z.string().optional(),
    showNameTag: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("spawn_npc"),
    id: z.string().min(1),
    name: z.string().optional(),
    showNameTag: z.boolean().default(true),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number().default(0),
    pitch: z.number().default(0),
    headYaw: z.number().optional(),
    pose: NpcPoseSchema.default("standing"),
    skin: z.string().min(1).optional(),
    skinModel: SkinModelSchema.optional(),
    cape: z.string().min(1).optional(),
    equipment: NpcEquipmentSchema.optional(),
    rig: z
      .object({
        preset: RigPresetSchema.optional(),
        mode: z.enum(["set", "add"]).default("set"),
        durationMs: z.number().int().min(0).max(60_000).default(0),
        easing: z.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
        loop: z.boolean().default(true),
        bones: RigBonesSchema.optional(),
        keyframes: z.array(RigKeyframeSchema).min(2).optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal("update_npc"),
    id: z.string().min(1),
    x: z.number().optional(),
    y: z.number().optional(),
    z: z.number().optional(),
    yaw: z.number().optional(),
    pitch: z.number().optional(),
    headYaw: z.number().optional(),
    lookAt: Vec3Schema.optional(),
    durationMs: z.number().int().min(0).max(60_000).default(0),
    easing: z.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    sprint: z.boolean().optional(),
    pose: NpcPoseSchema.optional(),
    name: z.string().optional(),
    showNameTag: z.boolean().optional(),
    equipment: NpcEquipmentSchema.optional(),
    swingArm: z.enum(["main", "off"]).optional(),
    wait: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("remove_npc"),
    id: z.string().optional(),
  }),
  z.object({
    type: z.literal("rig"),
    actor: z.string().optional(),
    target: z.string().min(1).default("self"),
    preset: RigPresetSchema.optional(),
    mode: z.enum(["set", "add"]).default("set"),
    durationMs: z.number().int().min(0).max(60_000).default(0),
    easing: z.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    loop: z.boolean().default(true),
    bones: RigBonesSchema.optional(),
    keyframes: z.array(RigKeyframeSchema).min(2).optional(),
  }),
  z.object({
    type: z.literal("clear_rig"),
    actor: z.string().optional(),
    target: z.string().optional(),
  }),
  z.object({
    type: z.literal("move_to"),
    actor: z.string().optional(),
    x: z.number(),
    y: z.number().optional(),
    z: z.number(),
    sprint: z.boolean().default(false),
    sneak: z.boolean().default(false),
    autoJump: z.boolean().default(true),
    lookAt: Vec3Schema.optional(),
    lookAtEntity: z.string().optional(),
    stopDistance: z.number().positive().default(0.45),
    timeoutMs: z.number().int().min(100).max(120_000).default(15_000),
    wait: z.boolean().default(true),
  }),
  z.object({
    type: z.literal("player_input"),
    actor: z.string().optional(),
    forward: z.number().min(-1).max(1).optional(),
    strafe: z.number().min(-1).max(1).optional(),
    sprint: z.boolean().optional(),
    sneak: z.boolean().optional(),
    jump: z.boolean().optional(),
    yaw: z.number().optional(),
    pitch: z.number().optional(),
    lookAt: Vec3Schema.optional(),
    lookAtEntity: z.string().optional(),
    durationMs: z.number().int().min(0).max(60_000).optional(),
    stop: z.boolean().optional(),
    wait: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("look_at"),
    actor: z.string().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    z: z.number().optional(),
    target: z.string().optional(),
  }),
  z.object({
    type: z.literal("swing_hand"),
    actor: z.string().optional(),
    hand: z.enum(["main", "off"]).default("main"),
  }),
  z.object({
    type: z.literal("chat"),
    actor: z.string().optional(),
    message: z.string().min(1),
  }),
  z.object({
    type: z.literal("add_player"),
    ...ExtraPlayerConfigSchema.shape,
  }),
  z.object({
    type: z.literal("remove_player"),
    id: z.string().min(1),
  }),
  z.object({
    type: z.literal("spawn_particle"),
    actor: z.string().optional(),
    particle: z.string().min(1),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    count: z.number().int().min(1).max(500).default(20),
    spreadX: z.number().min(0).default(0.4),
    spreadY: z.number().min(0).default(0.4),
    spreadZ: z.number().min(0).default(0.4),
    speed: z.number().min(0).default(0.05),
    color: z.string().optional(),
    scale: z.number().positive().default(1.0),
  }),
  z.object({
    type: z.literal("play_sound"),
    actor: z.string().optional(),
    sound: z.string().min(1),
    x: z.number().optional(),
    y: z.number().optional(),
    z: z.number().optional(),
    volume: z.number().min(0).max(10).default(1.0),
    pitch: z.number().min(0.1).max(4.0).default(1.0),
  }),
  z.object({
    type: z.literal("load_structure"),
    path: z.string().min(1),
    name: z.string().min(1).optional(),
    x: z.number().int(),
    y: z.number().int(),
    z: z.number().int(),
    rotation: z.enum(["NONE", "CLOCKWISE_90", "CLOCKWISE_180", "COUNTERCLOCKWISE_90"]).default("NONE"),
    mirror: z.enum(["NONE", "LEFT_RIGHT", "FRONT_BACK"]).default("NONE"),
  }),
] as const;

export const ClipStepSchema = z.discriminatedUnion("type", INTERACTIVE_ACTION_SCHEMAS);
export type ClipStep = z.infer<typeof ClipStepSchema>;

const ParallelActionSchema = z.object({
  type: z.literal("parallel"),
  tracks: z
    .array(
      z.object({
        actor: z.string().optional(),
        delayMs: z.number().int().min(0).max(60_000).default(0),
        steps: z.array(ClipStepSchema).min(1),
      }),
    )
    .min(1),
});

const ChoreographyStepSchema = z.union([ClipStepSchema, ParallelActionSchema]);
type ChoreographyStep = z.infer<typeof ChoreographyStepSchema>;

export const RunActionSchema = z.discriminatedUnion("type", [
  ...INTERACTIVE_ACTION_SCHEMAS,
  ParallelActionSchema,
  z.object({
    type: z.literal("record_orbit"),
    actor: z.string().optional(),
    name: z.string().min(1),
    center: Vec3Schema.optional(),
    targetDisplay: z.string().optional(),
    radius: z.number().positive().default(4.2),
    heightOffset: z.number().default(0.6),
    startAngleDeg: z.number().default(-45),
    sweepDeg: z.number().default(180),
    frames: z.number().int().min(4).max(600).default(24),
    fps: z.number().int().min(2).max(60).default(12),
    fov: z.number().min(15).max(120).default(48),
    roll: z.number().min(-180).max(180).default(0),
    lockSimulation: z.boolean().default(false),
    simulationSpeed: z.number().min(0.05).max(10).default(1.0),
    settleFrames: z.number().int().min(1).max(10).default(1),
    hideHud: z.boolean().default(true),
    format: z.enum(["webp", "gif", "mp4"]).default("webp"),
    maxWidth: z.number().int().min(160).max(3840).default(960),
  }),
  z.object({
    type: z.literal("record_path"),
    actor: z.string().optional(),
    name: z.string().min(1),
    keyframes: z.array(CameraKeyframeSchema).min(2),
    lookAt: Vec3Schema.optional(),
    targetDisplay: z.string().optional(),
    frames: z.number().int().min(4).max(1800).default(36),
    fps: z.number().int().min(2).max(60).default(30),
    fov: z.number().min(15).max(120).default(48),
    easing: z.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    interpolation: z.enum(["catmull_rom", "linear"]).default("catmull_rom"),
    closed: z.boolean().default(false),
    timeSweep: z
      .object({
        startTick: z.number().int().min(0),
        endTick: z.number().int().min(0),
      })
      .optional(),
    lockSimulation: z.boolean().default(false),
    simulationSpeed: z.number().min(0.05).max(10).default(1.0),
    settleFrames: z.number().int().min(1).max(10).default(1),
    hideHud: z.boolean().default(true),
    format: z.enum(["webp", "gif", "mp4"]).default("mp4"),
    maxWidth: z.number().int().min(160).max(3840).default(1280),
  }),
  z.object({
    type: z.literal("record_clip"),
    actor: z.string().optional(),
    name: z.string().min(1),
    actions: z.array(ChoreographyStepSchema).min(1),
    fps: z.number().int().min(2).max(60).default(30),
    format: z.enum(["webp", "gif", "mp4"]).default("mp4"),
    maxWidth: z.number().int().min(160).max(3840).default(1280),
    mode: z.enum(["realtime", "step"]).default("realtime"),
    hideHud: z.boolean().default(false),
    hideHand: z.boolean().default(false),
    region: z.enum(["full", "gui"]).default("full"),
    leadInFrames: z.number().int().min(0).max(30).default(2),
    holdEndFrames: z.number().int().min(0).max(60).default(6),
    framesPerStep: z.number().int().min(1).max(15).default(2),
  }),
  z.object({
    type: z.literal("record_multicam"),
    name: z.string().min(1),
    cameras: z
      .array(
        z.object({
          actor: z.string().min(1),
          name: z.string().min(1).optional(),
          hideHud: z.boolean().default(true),
          hideHand: z.boolean().default(true),
          camera: z
            .object({
              x: z.number(),
              y: z.number(),
              z: z.number(),
              yaw: z.number(),
              pitch: z.number(),
              roll: z.number().min(-180).max(180).optional(),
              fov: z.number().min(15).max(120).optional(),
            })
            .optional(),
          followCamera: FollowCameraParamsSchema.optional(),
        }),
      )
      .min(2),
    actions: z.array(ChoreographyStepSchema).min(1),
    fps: z.number().int().min(2).max(60).default(30),
    format: z.enum(["mp4", "webp", "gif"]).default("mp4"),
    maxWidth: z.number().int().min(160).max(3840).default(1280),
    leadInMs: z.number().int().min(0).max(10_000).default(200),
    holdEndMs: z.number().int().min(0).max(10_000).default(300),
    autoCut: z
      .object({
        enabled: z.boolean().default(true),
        switchEverySec: z.number().min(0.4).max(30).default(2.0),
        cuts: z
          .array(
            z.object({
              camera: z.string().min(1),
              startSec: z.number().min(0),
              endSec: z.number().positive(),
              title: z.string().optional(),
              subtitle: z.string().optional(),
              badge: z.string().optional(),
              transition: TrailerTransitionSchema.optional(),
              transitionDurationSec: z.number().min(0.1).max(2.5).optional(),
            }),
          )
          .optional(),
        transition: TrailerTransitionSchema.default("cut"),
        transitionDurationSec: z.number().min(0.1).max(2.5).default(0.35),
        width: z.number().int().min(160).max(3840).optional(),
        height: z.number().int().min(120).max(2160).optional(),
        format: z.enum(["mp4", "webp", "gif"]).optional(),
        intro: TitleCardSchema.optional(),
        outro: TitleCardSchema.optional(),
        audioPath: z.string().optional(),
        audioVolume: z.number().min(0).max(2).optional(),
        audioFadeSec: z.number().min(0.1).max(10).optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal("compose_video"),
    name: z.string().min(1),
    segments: z
      .array(
        z.object({
          clip: z.string().min(1),
          title: z.string().optional(),
          subtitle: z.string().optional(),
          badge: z.string().optional(),
          speed: z.number().min(0.1).max(8).optional(),
          trimStartSec: z.number().min(0).optional(),
          trimEndSec: z.number().min(0).optional(),
          transition: TrailerTransitionSchema.optional(),
          transitionDurationSec: z.number().min(0.1).max(2.5).optional(),
        }),
      )
      .min(1),
    format: z.enum(["mp4", "webp", "gif"]).default("mp4"),
    width: z.number().int().min(160).max(3840).default(1280),
    height: z.number().int().min(120).max(2160).default(720),
    fps: z.number().int().min(2).max(60).default(30),
    transition: TrailerTransitionSchema.default("fade"),
    transitionDurationSec: z.number().min(0.1).max(2.5).default(0.6),
    intro: TitleCardSchema.optional(),
    outro: TitleCardSchema.optional(),
    audioPath: z.string().optional(),
    audioVolume: z.number().min(0).max(2).optional(),
    audioFadeSec: z.number().min(0.1).max(10).optional(),
  }),
  z.object({
    type: z.literal("compare_card"),
    name: z.string().min(1),
    left: z.string().min(1),
    right: z.string().min(1),
    mode: z.enum(["split", "side_by_side"]).default("split"),
    splitRatio: z.number().min(0.1).max(0.9).default(0.5),
    leftLabel: z.string().default("Before"),
    rightLabel: z.string().default("After"),
    title: z.string().optional(),
    subtitle: z.string().optional(),
    backdrop: z.enum(["dark_studio", "gradient_slate", "transparent"]).default("gradient_slate"),
    padding: z.number().int().min(8).max(200).optional(),
    maxWidth: z.number().int().min(320).max(3840).optional(),
  }),
  z.object({
    type: z.literal("capture"),
    actor: z.string().optional(),
    name: z.string().min(1),
    region: CaptureRegionSchema.default("full"),
    padding: z.number().int().min(0).max(400).optional(),
    hideHud: z.boolean().default(false),
    hideHand: z.boolean().default(false),
    hoverSlots: z.array(z.number().int().nonnegative()).optional(),
    hoverShift: z.boolean().default(false),
    overlay: z.enum(["none", "slot_indices"]).default("none"),
    checkMissingTextures: z.boolean().default(true),
    showcaseCard: ShowcaseCardConfigSchema.optional(),
  }),
]);
export type RunAction = z.infer<typeof RunActionSchema>;
export type RunActionInput = z.input<typeof RunActionSchema>;

export interface CapturedArtifact {
  name: string;
  path: string;
  overlayPath?: string;
  cardPath?: string;
  width: number;
  height: number;
  base64: string;
  overlayBase64?: string;
  cardBase64?: string;
  region: string;
  hoverSlots?: number[];
  missingTextureDetected: boolean;
}

export interface RecordedClip {
  name: string;
  path: string;
  format: "webp" | "gif" | "mp4";
  frameCount: number;
  fps: number;
  sizeBytes: number;
}

export interface RunBatchResult {
  captures: CapturedArtifact[];
  clips: RecordedClip[];
  state: ClientState;
  serverErrors: string[];
  lintFindings: LintFinding[];
  stepsExecuted: number;
}

export interface SessionLifecycleResult {
  status: string;
  loader: SpyglassLoader;
  mode?: "singleplayer" | "server";
  mcVersion: string;
  profile: "verify" | "showcase";
  shadersEnabled?: boolean;
  profileWarnings?: string[];
  serverAddress: string | null;
  worldName?: string | null;
  startupSeconds: number | null;
  playerName: string;
  players?: Array<{ id: string; username: string; op: boolean }>;
  pluginJars: string[];
  modJars: string[];
  serverErrors: string[];
}

export interface StartSessionOptions {
  loader?: SpyglassLoader;
  mode?: "auto" | "singleplayer" | "server";
  pluginJars?: string[];
  modJars?: string[];
  mcVersion?: string;
  lensModJar?: string;
  resetWorld?: boolean;
  worldName?: string;
  worldType?: "flat" | "normal";
  worldPath?: string;
  opPlayer?: boolean;
  username?: string;
  skin?: string;
  skinModel?: "classic" | "slim";
  cape?: string;
  displayName?: string;
  showNameTag?: boolean;
  players?: ExtraPlayerConfig[];
  instanceName?: string;
  profile?: "verify" | "showcase";
  shaders?: boolean;
  resourcePacks?: string[];
  shaderPack?: string;
  width?: number;
  height?: number;
  visible?: boolean;
  idleTimeoutMs?: number;
}

export function resolveDefaultLensJar(
  loader: "fabric" | "neoforge" = "fabric",
  mcVersion = DEFAULT_MC_VERSION,
): string {
  const envKey = loader === "neoforge" ? "SPYGLASS_NEOFORGE_LENS_JAR" : "SPYGLASS_LENS_JAR";
  const envPath = process.env[envKey];
  if (envPath && fs.existsSync(envPath)) {
    return path.resolve(envPath);
  }
  const local = findLocalLensJar(loader, mcVersion);
  if (local) return local;
  const cached = findCachedLensJar(getSpyglassPaths(), loader, mcVersion);
  if (cached) return cached.jarPath;

  const isDefaultLine = mcVersion === DEFAULT_MC_VERSION || mcVersion.startsWith("26.");
  const versionSuffix = isDefaultLine ? "" : `-${mcVersion}`;
  const modProject = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}` : `mods/lens${versionSuffix}`;
  const buildHint = `./${modProject}/gradlew -p ${modProject} build`;
  throw new Error(
    `Could not locate Spyglass Lens JAR for ${loader} ${mcVersion}. Build it with "${buildHint}", run "spyglass doctor --provision", or set ${envKey}.`,
  );
}

function buildStudioCommands(preset: "pedestal" | "plaza" | "dark_void", center: { x: number; y: number; z: number }): string[] {
  const cx = Math.floor(center.x);
  const cy = Math.floor(center.y);
  const cz = Math.floor(center.z);
  const cmds: string[] = [
    `fill ${cx - 8} ${cy} ${cz - 8} ${cx + 8} ${cy + 8} ${cz + 8} air`,
  ];

  if (preset === "dark_void") {
    cmds.push(
      `fill ${cx - 6} ${cy - 1} ${cz - 6} ${cx + 6} ${cy - 1} ${cz + 6} black_concrete`,
      `fill ${cx - 1} ${cy} ${cz - 1} ${cx + 1} ${cy} ${cz + 1} polished_blackstone_slab`,
      `setblock ${cx} ${cy} ${cz} gilded_blackstone`,
    );
  } else if (preset === "plaza") {
    cmds.push(
      `fill ${cx - 7} ${cy - 1} ${cz - 7} ${cx + 7} ${cy - 1} ${cz + 7} stone_bricks`,
      `fill ${cx - 3} ${cy - 1} ${cz - 3} ${cx + 3} ${cy - 1} ${cz + 3} smooth_quartz`,
      `setblock ${cx - 4} ${cy} ${cz - 4} oak_fence`,
      `setblock ${cx - 4} ${cy + 1} ${cz - 4} lantern`,
      `setblock ${cx + 4} ${cy} ${cz - 4} oak_fence`,
      `setblock ${cx + 4} ${cy + 1} ${cz - 4} lantern`,
      `setblock ${cx - 4} ${cy} ${cz + 4} oak_fence`,
      `setblock ${cx - 4} ${cy + 1} ${cz + 4} lantern`,
      `setblock ${cx + 4} ${cy} ${cz + 4} oak_fence`,
      `setblock ${cx + 4} ${cy + 1} ${cz + 4} lantern`,
    );
  } else {
    // pedestal (default): polished deepslate platform, quartz inlay, corner lanterns, central chest/pedestal
    cmds.push(
      `fill ${cx - 5} ${cy - 1} ${cz - 5} ${cx + 5} ${cy - 1} ${cz + 5} polished_deepslate`,
      `fill ${cx - 2} ${cy - 1} ${cz - 2} ${cx + 2} ${cy - 1} ${cz + 2} smooth_quartz`,
      `fill ${cx - 1} ${cy} ${cz - 1} ${cx + 1} ${cy} ${cz + 1} polished_deepslate_slab`,
      `setblock ${cx} ${cy} ${cz} chiseled_quartz_block`,
      `setblock ${cx - 3} ${cy} ${cz - 3} deepslate_brick_wall`,
      `setblock ${cx - 3} ${cy + 1} ${cz - 3} soul_lantern`,
      `setblock ${cx + 3} ${cy} ${cz - 3} deepslate_brick_wall`,
      `setblock ${cx + 3} ${cy + 1} ${cz - 3} soul_lantern`,
      `setblock ${cx - 3} ${cy} ${cz + 3} deepslate_brick_wall`,
      `setblock ${cx - 3} ${cy + 1} ${cz + 3} soul_lantern`,
      `setblock ${cx + 3} ${cy} ${cz + 3} deepslate_brick_wall`,
      `setblock ${cx + 3} ${cy + 1} ${cz + 3} soul_lantern`,
    );
  }
  return cmds;
}

const DEFAULT_IDLE_TIMEOUT_MS = 180_000;

function parseDefaultIdleTimeoutMs(): number {
  const raw = process.env.SPYGLASS_IDLE_TIMEOUT_MS;
  if (!raw) return DEFAULT_IDLE_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) return DEFAULT_IDLE_TIMEOUT_MS;
  return Math.floor(parsed);
}

interface ExtraPlayerHandle {
  id: string;
  username: string;
  client: ManagedMinecraftClient;
  op: boolean;
}

interface SyncedSkinEntry {
  pngBase64: string;
  model: "classic" | "slim";
  capeBase64?: string;
  displayName?: string;
  showNameTag?: boolean;
}

interface SyncedNameEntry {
  displayName?: string;
  showNameTag?: boolean;
}

export class SpyglassSessionManager {
  private env: ProvisionLoaderResult | null = null;
  private server: ManagedGameServer | null = null;
  private client: ManagedMinecraftClient | null = null;
  private extraPlayers = new Map<string, ExtraPlayerHandle>();
  private loader: SpyglassLoader = "paper";
  private serverMode: "singleplayer" | "server" = "singleplayer";
  private pluginJars: string[] = [];
  private modJars: string[] = [];
  private mcVersion = DEFAULT_MC_VERSION;
  private username = "SpyglassCam";
  private profile: "verify" | "showcase" = "verify";
  private shadersEnabled = false;
  private resourcePacks: string[] = [];
  private shaderPackSpec?: string;
  private worldName = "spyglass_test";
  private worldType: "flat" | "normal" = "flat";
  private worldPath?: string;
  private lensModJarOverride?: string;
  private instanceNameOverride?: string;
  private windowWidth?: number;
  private windowHeight?: number;
  private windowVisible?: boolean;
  private resolvedLensJarPath?: string;
  private resolvedShowcaseModJars: string[] = [];
  private resolvedShaderPackPath?: string;
  private activeInstancePrefix = "mcp";
  private idleTimeoutMs: number;
  private idleTimer: NodeJS.Timeout | null = null;
  private activeOps = 0;

  // Cross-POV visual state synced to all connected clients (and replayed to newly added players)
  private syncedSkins = new Map<string, SyncedSkinEntry>();
  private syncedNames = new Map<string, SyncedNameEntry>();
  private syncedNpcs = new Map<string, Record<string, unknown>>();
  private syncedRigs = new Map<string, Record<string, unknown>>();

  constructor(opts?: { idleTimeoutMs?: number }) {
    this.idleTimeoutMs = opts?.idleTimeoutMs ?? parseDefaultIdleTimeoutMs();
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private armIdleTimer(): void {
    this.clearIdleTimer();
    if (this.idleTimeoutMs <= 0 || this.activeOps > 0) return;
    if (!this.client?.running && !this.server?.running && this.extraPlayers.size === 0) return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.activeOps === 0 && (this.client?.running || this.server?.running || this.extraPlayers.size > 0)) {
        void this.stop();
      }
    }, this.idleTimeoutMs);
    this.idleTimer.unref();
  }

  private async withActivity<T>(fn: () => Promise<T>): Promise<T> {
    this.activeOps += 1;
    this.clearIdleTimer();
    try {
      return await fn();
    } finally {
      this.activeOps = Math.max(0, this.activeOps - 1);
      this.armIdleTimer();
    }
  }

  get isActive(): boolean {
    if (this.serverMode === "server") {
      return Boolean(this.server?.isReady && this.client?.running && this.client.rpc.connected);
    }
    return Boolean(this.client?.running && this.client.rpc.connected);
  }

  get activeLoader(): SpyglassLoader {
    return this.loader;
  }

  get playerUsername(): string {
    return this.username;
  }

  private getAllClients(): Array<{ id: string; username: string; client: ManagedMinecraftClient }> {
    const out: Array<{ id: string; username: string; client: ManagedMinecraftClient }> = [];
    if (this.client?.running && this.client.rpc.connected) {
      out.push({ id: "main", username: this.username, client: this.client });
    }
    for (const ep of this.extraPlayers.values()) {
      if (ep.client.running && ep.client.rpc.connected) {
        out.push({ id: ep.id, username: ep.username, client: ep.client });
      }
    }
    return out;
  }

  private resolveActorClient(actor?: string): { id: string; username: string; client: ManagedMinecraftClient } {
    this.assertReady();
    if (!actor || actor === "main" || actor === "self" || actor.toLowerCase() === this.username.toLowerCase()) {
      return { id: "main", username: this.username, client: this.client! };
    }
    const lower = actor.trim().toLowerCase();
    for (const ep of this.extraPlayers.values()) {
      if (ep.id.toLowerCase() === lower || ep.username.toLowerCase() === lower) {
        if (!ep.client.running || !ep.client.rpc.connected) {
          throw new Error(`Extra player "${actor}" is no longer connected.`);
        }
        return { id: ep.id, username: ep.username, client: ep.client };
      }
    }
    const known = ["main", ...Array.from(this.extraPlayers.keys())].join(", ");
    throw new Error(`Unknown player actor "${actor}". Active players: ${known}`);
  }

  private resolveCanonicalTarget(target: string | undefined, actor?: string): string {
    const raw = (target ?? "self").trim();
    if (!raw || raw.toLowerCase() === "self") {
      return this.resolveActorClient(actor).username;
    }
    const lower = raw.toLowerCase();
    if (lower === "main") return this.username;
    for (const ep of this.extraPlayers.values()) {
      if (ep.id.toLowerCase() === lower) return ep.username;
    }
    return raw;
  }

  private async broadcastRpc(
    method:
      | "set_skin"
      | "clear_skin"
      | "set_name"
      | "spawn_npc"
      | "update_npc"
      | "remove_npc"
      | "set_rig"
      | "clear_rig"
      | "spawn_particle"
      | "play_sound",
    payload: Record<string, unknown>,
  ): Promise<void> {
    const clients = this.getAllClients();
    await Promise.all(
      clients.map(({ client }) =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (client.rpc.call as any)(method, payload),
      ),
    );
  }

  private getActiveWorldDir(): string {
    if (this.serverMode === "server" && this.server) {
      return path.join(this.server.workDir, "world");
    }
    if (this.client) {
      return path.join(this.client.gameDir, "saves", this.worldName);
    }
    throw new Error("No active world directory: session is not running.");
  }

  private getCapturedErrors(): string[] {
    if (this.serverMode === "server" && this.server) {
      return this.server.capturedErrors;
    }
    return this.client?.capturedErrors ?? [];
  }

  private async sendServerCommand(command: string): Promise<void> {
    if (this.serverMode === "server" && this.server) {
      this.server.sendCommand(command);
      return;
    }
    await this.client!.rpc.call("server_command", { command });
  }

  getStatus() {
    return {
      active: this.isActive,
      loader: this.loader,
      mode: this.serverMode,
      mcVersion: this.mcVersion,
      profile: this.profile,
      shadersEnabled: this.shadersEnabled,
      serverRunning: this.server?.running ?? false,
      serverAddress: this.server?.address ?? null,
      worldName: this.serverMode === "server" ? null : this.worldName,
      clientRunning: this.client?.running ?? false,
      rpcConnected: this.client?.rpc.connected ?? false,
      players: [
        ...(this.client
          ? [{ id: "main", username: this.username, connected: this.client.rpc.connected }]
          : []),
        ...Array.from(this.extraPlayers.values()).map((p) => ({
          id: p.id,
          username: p.username,
          connected: p.client.rpc.connected,
        })),
      ],
      pluginJars: this.pluginJars,
      modJars: this.modJars,
      resourcePacks: this.resourcePacks,
      shaderPack: this.shaderPackSpec ?? null,
      visible: this.windowVisible ?? false,
      idleAutoStopSec: this.idleTimeoutMs > 0 ? Math.round(this.idleTimeoutMs / 1000) : 0,
      serverErrorCount: this.getCapturedErrors().length,
    };
  }

  async start(opts: StartSessionOptions): Promise<SessionLifecycleResult> {
    return this.withActivity(async () => {
      if (opts.idleTimeoutMs !== undefined) {
        this.idleTimeoutMs = Math.max(0, Math.floor(opts.idleTimeoutMs));
      }
      const loader: SpyglassLoader = opts.loader ?? "paper";
      const mcVersion = opts.mcVersion ?? DEFAULT_MC_VERSION;
      const shaderPackSpec = opts.shaderPack?.trim() || undefined;
      const profile = shaderPackSpec ? "showcase" : (opts.profile ?? "verify");
      const shaders = Boolean(shaderPackSpec || (opts.shaders && profile === "showcase"));
      const clientLoader: "fabric" | "neoforge" = loader === "neoforge" ? "neoforge" : "fabric";
      const resolvedLens = await ensureLensJar(getSpyglassPaths(), clientLoader, mcVersion, {
        overridePath: opts.lensModJar,
      });
      const lensJar = resolvedLens.jarPath;

      const resolvedPlugins = (opts.pluginJars ?? []).map((p) => path.resolve(p));
      const resolvedMods = (opts.modJars ?? []).map((m) => path.resolve(m));
      const resolvedResourcePacks = (opts.resourcePacks ?? []).map((r) => path.resolve(r));
      for (const p of [...resolvedPlugins, ...resolvedMods, ...resolvedResourcePacks]) {
        await fsp.access(p);
      }

      const sameResourcePacks =
        this.resourcePacks.length === resolvedResourcePacks.length &&
        this.resourcePacks.every((p, i) => p === resolvedResourcePacks[i]);

      if (
        loader === "paper" &&
        this.loader === "paper" &&
        this.client?.running &&
        this.client.rpc.connected &&
        this.mcVersion === mcVersion &&
        this.profile === profile &&
        this.shadersEnabled === shaders &&
        this.shaderPackSpec === shaderPackSpec &&
        sameResourcePacks &&
        this.windowWidth === opts.width &&
        this.windowHeight === opts.height &&
        this.windowVisible === opts.visible &&
        this.server
      ) {
        return this.deploy({
          pluginJars: resolvedPlugins,
          resetWorld: opts.resetWorld,
          opPlayer: opts.opPlayer,
        });
      }

      await this.stop();
      this.loader = loader;
      this.mcVersion = mcVersion;
      this.pluginJars = resolvedPlugins;
      this.modJars = resolvedMods;
      this.resourcePacks = resolvedResourcePacks;
      this.shaderPackSpec = shaderPackSpec;
      this.username = opts.username ?? "SpyglassCam";
      this.profile = profile;
      this.shadersEnabled = shaders;
      this.worldName = opts.worldName ?? "spyglass_test";
      this.worldType = opts.worldType ?? "flat";
      this.worldPath = opts.worldPath ? path.resolve(opts.worldPath) : undefined;
      if (this.worldPath) {
        await fsp.access(this.worldPath);
      }
      this.lensModJarOverride = opts.lensModJar;
      this.instanceNameOverride = opts.instanceName;
      this.windowWidth = opts.width;
      this.windowHeight = opts.height;
      this.windowVisible = opts.visible;

      this.env = await provisionForLoader(loader, { mcVersion });
      const showcaseModJars: string[] = [];
      const profileWarnings: string[] = [];
      if (shaders) {
        const sm = await provisionShowcaseMods(this.env.paths, mcVersion, clientLoader);
        if (sm.sodiumJar) showcaseModJars.push(sm.sodiumJar);
        if (sm.irisJar) showcaseModJars.push(sm.irisJar);
        profileWarnings.push(...sm.warnings);
      }

      let resolvedShaderPackPath: string | undefined;
      if (shaderPackSpec) {
        const sp = await resolveShaderPack(this.env.paths, shaderPackSpec, mcVersion);
        resolvedShaderPackPath = sp.path;
      }

      const verTag = mcVersion === DEFAULT_MC_VERSION ? "" : `-${mcVersion}`;
      const instancePrefix = `${opts.instanceName ?? (profile === "showcase" ? "showcase" : "mcp")}${verTag}`;
      const background = opts.visible !== undefined ? !opts.visible : undefined;
      const requestedExtraPlayers = (opts.players ?? []).map((p) => ExtraPlayerConfigSchema.parse(p));
      const useDedicatedServer =
        loader === "paper" ||
        opts.mode === "server" ||
        requestedExtraPlayers.length > 0;

      this.serverMode = useDedicatedServer ? "server" : "singleplayer";
      this.resolvedLensJarPath = lensJar;
      this.resolvedShowcaseModJars = showcaseModJars;
      this.resolvedShaderPackPath = resolvedShaderPackPath;
      this.activeInstancePrefix = instancePrefix;

      try {
        if (useDedicatedServer) {
          if (loader === "paper") {
            this.server = await ManagedPaperServer.create({
              java: this.env.java,
              paperJar: this.env.paper!.jarPath,
              workDir: path.join(this.env.paths.instancesDir, `${instancePrefix}-paper`),
              pluginJars: resolvedPlugins,
              resetWorld: opts.resetWorld,
              worldPath: this.worldPath,
            });
          } else if (loader === "fabric") {
            const fabricSrv = await provisionFabricServer(this.env.paths, this.env.fabric!);
            this.server = await ManagedModServer.create({
              java: this.env.java,
              serverRuntime: fabricSrv,
              workDir: path.join(this.env.paths.instancesDir, `${instancePrefix}-fabric-server`),
              modJars: resolvedMods,
              resetWorld: opts.resetWorld,
              worldType: this.worldType,
              worldPath: this.worldPath,
            });
          } else {
            const nfSrv = await provisionNeoForgeServer(this.env.paths, this.env.java, this.env.neoforge!);
            this.server = await ManagedModServer.create({
              java: this.env.java,
              serverRuntime: nfSrv,
              workDir: path.join(this.env.paths.instancesDir, `${instancePrefix}-neoforge-server`),
              modJars: resolvedMods,
              resetWorld: opts.resetWorld,
              worldType: this.worldType,
              worldPath: this.worldPath,
            });
          }

          this.client = await ManagedMinecraftClient.create({
            paths: this.env.paths,
            java: this.env.java,
            minecraft: this.env.minecraft,
            loader: clientLoader,
            fabric: this.env.fabric,
            neoforge: this.env.neoforge,
            lensModJar: lensJar,
            extraModJars: loader === "paper" ? showcaseModJars : [...resolvedMods, ...showcaseModJars],
            resourcePacks: resolvedResourcePacks,
            shaderPack: resolvedShaderPackPath,
            width: opts.width,
            height: opts.height,
            background,
            username: this.username,
            instanceName: `${instancePrefix}-${clientLoader}-client`,
          });

          const [serverStart] = await Promise.all([this.server.start(), this.client.start(90_000)]);
          const conn = await this.client.rpc.call(
            "connect",
            { host: "127.0.0.1", port: this.server.port, timeoutMs: 30_000 },
            35_000,
          );

          if (opts.opPlayer !== false) {
            this.server.sendCommand(`op ${this.username}`);
          }
          await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25_000 }, 30_000);
          await this.applyInitialAppearance(opts);

          // Spawn any initial extra players in parallel so multi-POV sessions boot fast!
          if (requestedExtraPlayers.length > 0) {
            await Promise.all(requestedExtraPlayers.map((p) => this.addPlayerInternal(p)));
          }

          return {
            status: "ready",
            loader,
            mode: "server",
            mcVersion,
            profile,
            shadersEnabled: shaders && showcaseModJars.length > 0,
            profileWarnings,
            serverAddress: this.server.address,
            startupSeconds: serverStart.startupSeconds ?? null,
            playerName: conn.playerName,
            players: [
              { id: "main", username: this.username, op: opts.opPlayer !== false },
              ...Array.from(this.extraPlayers.values()).map((ep) => ({
                id: ep.id,
                username: ep.username,
                op: ep.op,
              })),
            ],
            pluginJars: resolvedPlugins,
            modJars: resolvedMods,
            serverErrors: this.server.capturedErrors,
          };
        }

        // Fabric or NeoForge solo singleplayer mod session
        const tStart = Date.now();
        this.client = await ManagedMinecraftClient.create({
          paths: this.env.paths,
          java: this.env.java,
          minecraft: this.env.minecraft,
          loader: clientLoader,
          fabric: this.env.fabric,
          neoforge: this.env.neoforge,
          lensModJar: lensJar,
          extraModJars: [...resolvedMods, ...showcaseModJars],
          resourcePacks: resolvedResourcePacks,
          shaderPack: resolvedShaderPackPath,
          width: opts.width,
          height: opts.height,
          background,
          username: this.username,
          instanceName: `${instancePrefix}-${clientLoader}`,
        });

        if (this.worldPath) {
          const destSave = path.join(this.client.gameDir, "saves", this.worldName);
          await fsp.mkdir(path.dirname(destSave), { recursive: true });
          await fsp.rm(destSave, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
          await fsp.cp(this.worldPath, destSave, { recursive: true, force: true });
          await fsp.rm(path.join(destSave, "session.lock"), { force: true }).catch(() => {});
        }

        await this.client.start(90_000);
        const sp = await this.client.rpc.call(
          "open_singleplayer",
          {
            worldName: this.worldName,
            flat: this.worldType !== "normal",
            reset: this.worldPath ? false : (opts.resetWorld ?? true),
            timeoutMs: 60_000,
          },
          65_000,
        );
        await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25_000 }, 30_000);
        await this.applyInitialAppearance(opts);

        return {
          status: "ready",
          loader,
          mode: "singleplayer",
          mcVersion,
          profile,
          shadersEnabled: shaders && showcaseModJars.length > 0,
          profileWarnings,
          serverAddress: null,
          worldName: sp.worldName,
          startupSeconds: Number(((Date.now() - tStart) / 1000).toFixed(2)),
          playerName: sp.playerName,
          players: [{ id: "main", username: this.username, op: true }],
          pluginJars: [],
          modJars: resolvedMods,
          serverErrors: this.client.capturedErrors,
        };
      } catch (err) {
        await this.stop();
        throw err;
      }
    });
  }

  async deploy(opts: {
    pluginJars?: string[];
    modJars?: string[];
    resetWorld?: boolean;
    opPlayer?: boolean;
  }): Promise<SessionLifecycleResult> {
    return this.withActivity(async () => {
      if (!this.client || !this.client.running) {
        throw new Error("No active Spyglass session. Call spyglass_session(action='start') first.");
      }

      if (this.loader !== "paper") {
        const nextMods = opts.modJars
          ? opts.modJars.map((m) => path.resolve(m))
          : this.modJars;
        const res = await this.start({
          loader: this.loader,
          modJars: nextMods,
          mcVersion: this.mcVersion,
          lensModJar: this.lensModJarOverride,
          resetWorld: opts.resetWorld ?? true,
          worldName: this.worldName,
          worldType: this.worldType,
          username: this.username,
          instanceName: this.instanceNameOverride,
          profile: this.profile,
          shaders: this.shadersEnabled,
          resourcePacks: this.resourcePacks,
          shaderPack: this.shaderPackSpec,
          width: this.windowWidth,
          height: this.windowHeight,
          visible: this.windowVisible,
        });
        return { ...res, status: "reloaded" };
      }

      if (!this.server) {
        throw new Error("No active Paper server in session. Call spyglass_session(action='start') first.");
      }
      const nextPlugins = opts.pluginJars
        ? opts.pluginJars.map((p) => path.resolve(p))
        : this.pluginJars;
      for (const p of nextPlugins) {
        await fsp.access(p);
      }
      this.pluginJars = nextPlugins;

      await this.client.rpc.call("disconnect", {});
      const restartInfo = await this.server.restart(nextPlugins);
      const conn = await this.client.rpc.call(
        "connect",
        { host: "127.0.0.1", port: this.server.port, timeoutMs: 30_000 },
        35_000,
      );
      if (opts.opPlayer !== false) {
        this.server.sendCommand(`op ${this.username}`);
      }
      await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 20_000 }, 25_000);

      return {
        status: "reloaded",
        loader: this.loader,
        mcVersion: this.mcVersion,
        profile: this.profile,
        serverAddress: this.server.address,
        startupSeconds: restartInfo.startupSeconds ?? null,
        playerName: conn.playerName,
        pluginJars: nextPlugins,
        modJars: [],
        serverErrors: this.server.capturedErrors,
      };
    });
  }

  async inspect(actor?: string): Promise<{ state: ClientState; serverErrors: string[]; lintFindings: LintFinding[] }> {
    return this.withActivity(async () => {
      const { client } = this.resolveActorClient(actor);
      const state = await client.rpc.call("get_state", {});
      const serverErrors = this.getCapturedErrors();
      const lintFindings = lintClientState(state, serverErrors);
      return { state, serverErrors, lintFindings };
    });
  }

  async addPlayer(rawCfg: ExtraPlayerConfig): Promise<{ id: string; username: string; op: boolean }> {
    return this.withActivity(async () => {
      this.assertReady();
      const cfg = ExtraPlayerConfigSchema.parse(rawCfg);
      return this.addPlayerInternal(cfg);
    });
  }

  async removePlayer(id: string): Promise<{ removed: boolean }> {
    return this.withActivity(async () => {
      const key = id.trim().toLowerCase();
      const handle = this.extraPlayers.get(key);
      if (!handle) {
        return { removed: false };
      }
      this.extraPlayers.delete(key);
      await handle.client.stop();
      return { removed: true };
    });
  }

  private async addPlayerInternal(cfg: z.output<typeof ExtraPlayerConfigSchema>): Promise<{ id: string; username: string; op: boolean }> {
    if (this.serverMode !== "server" || !this.server || !this.env || !this.resolvedLensJarPath) {
      throw new Error(
        "Extra multi-POV players require a dedicated server session (loader='paper', or loader='fabric'/'neoforge' with mode='server' or players=[...]).",
      );
    }
    const key = cfg.id.trim().toLowerCase();
    if (key === "main" || key === "self") {
      throw new Error(`Extra player id "${cfg.id}" is reserved for the main client.`);
    }
    const existing = this.extraPlayers.get(key);
    if (existing) {
      await existing.client.stop();
      this.extraPlayers.delete(key);
    }

    const clientLoader: "fabric" | "neoforge" = this.loader === "neoforge" ? "neoforge" : "fabric";
    const safeId = key.replace(/[^a-z0-9._-]/g, "_");
    const background = this.windowVisible !== undefined ? !this.windowVisible : undefined;

    const extraClient = await ManagedMinecraftClient.create({
      paths: this.env.paths,
      java: this.env.java,
      minecraft: this.env.minecraft,
      loader: clientLoader,
      fabric: this.env.fabric,
      neoforge: this.env.neoforge,
      lensModJar: this.resolvedLensJarPath,
      extraModJars:
        this.loader === "paper"
          ? this.resolvedShowcaseModJars
          : [...this.modJars, ...this.resolvedShowcaseModJars],
      resourcePacks: this.resourcePacks,
      shaderPack: this.resolvedShaderPackPath,
      width: cfg.width ?? this.windowWidth,
      height: cfg.height ?? this.windowHeight,
      background,
      username: cfg.username,
      instanceName: `${this.activeInstancePrefix}-player-${safeId}`,
    });

    try {
      await extraClient.start(90_000);
      await extraClient.rpc.call(
        "connect",
        { host: "127.0.0.1", port: this.server.port, timeoutMs: 30_000 },
        35_000,
      );
      if (cfg.op) {
        this.server.sendCommand(`op ${cfg.username}`);
      }
      await extraClient.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25_000 }, 30_000);

      this.extraPlayers.set(key, {
        id: cfg.id,
        username: cfg.username,
        client: extraClient,
        op: cfg.op,
      });

      // Catch the new client up with all existing skins, names, NPCs, and rigs
      await this.replayVisualStateToClient(extraClient);

      // Apply the new player's own skin/name across ALL connected clients
      if (cfg.skin) {
        const resolved = await resolveSkinSpec(cfg.skin, {
          model: cfg.skinModel,
          cape: cfg.cape,
          paths: this.env.paths,
        });
        const entry: SyncedSkinEntry = {
          pngBase64: resolved.pngBase64,
          model: resolved.model,
          capeBase64: resolved.capeBase64,
          displayName: cfg.displayName,
          showNameTag: cfg.showNameTag,
        };
        this.syncedSkins.set(cfg.username.toLowerCase(), entry);
        await this.broadcastRpc("set_skin", {
          target: cfg.username,
          ...entry,
        });
      } else if (cfg.displayName !== undefined || cfg.showNameTag !== undefined) {
        const entry: SyncedNameEntry = {
          displayName: cfg.displayName,
          showNameTag: cfg.showNameTag,
        };
        this.syncedNames.set(cfg.username.toLowerCase(), entry);
        await this.broadcastRpc("set_name", {
          target: cfg.username,
          ...entry,
        });
      }

      return { id: cfg.id, username: cfg.username, op: cfg.op };
    } catch (err) {
      await extraClient.stop();
      this.extraPlayers.delete(key);
      throw err;
    }
  }

  private async replayVisualStateToClient(client: ManagedMinecraftClient): Promise<void> {
    for (const [target, skin] of this.syncedSkins.entries()) {
      await client.rpc.call("set_skin", { target, ...skin });
    }
    for (const [target, name] of this.syncedNames.entries()) {
      await client.rpc.call("set_name", { target, ...name });
    }
    for (const npcPayload of this.syncedNpcs.values()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client.rpc.call as any)("spawn_npc", npcPayload);
    }
    for (const [target, rigPayload] of this.syncedRigs.entries()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (client.rpc.call as any)("set_rig", { target, ...rigPayload });
    }
  }

  async runActions(
    rawActions: RunActionInput[],
    options?: { outputDir?: string; chatStartIndex?: number },
  ): Promise<RunBatchResult> {
    return this.withActivity(() => this.runActionsInner(rawActions, options));
  }

  private async runActionsInner(
    rawActions: RunActionInput[],
    options?: { outputDir?: string; chatStartIndex?: number },
  ): Promise<RunBatchResult> {
    this.assertReady();
    const client = this.client!;
    const outDir = path.resolve(options?.outputDir ?? ".spyglass/output");
    await fsp.mkdir(outDir, { recursive: true });

    const preState = await client.rpc.call("get_state", {});
    const chatStartIndex = options?.chatStartIndex ?? preState.recentChat.length;
    const errorOffset = this.getCapturedErrors().length;
    const captures: CapturedArtifact[] = [];
    const clips: RecordedClip[] = [];
    const extraFindings: LintFinding[] = [];
    let stepsExecuted = 0;

    for (const raw of rawActions) {
      const action = RunActionSchema.parse(raw);
      stepsExecuted++;

      switch (action.type) {
        case "record_orbit": {
          const clip = await this.executeRecordOrbit(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_path": {
          const clip = await this.executeRecordPath(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_clip": {
          const clip = await this.executeRecordClip(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_multicam": {
          const multiClips = await this.executeRecordMulticam(action, outDir);
          clips.push(...multiClips);
          break;
        }
        case "compose_video": {
          const clip = await this.executeComposeVideo(action, clips, outDir);
          clips.push(clip);
          break;
        }
        case "compare_card": {
          const artifact = await this.executeCompareCard(action, captures, outDir);
          captures.push(artifact);
          break;
        }
        case "capture": {
          const artifact = await this.executeCapture(action, outDir);
          captures.push(artifact);
          if (artifact.missingTextureDetected) {
            extraFindings.push({
              code: "MISSING_TEXTURE",
              severity: "error",
              surface: `capture:${artifact.name}`,
              message: `Detected missing-texture (magenta/black checkerboard) pixels in "${artifact.name}"`,
              sample: artifact.path,
            });
          }
          break;
        }
        case "parallel": {
          await this.executeChoreographyStep(action);
          break;
        }
        default:
          await this.executeInteractiveStep(action);
          break;
      }
    }

    const state = await client.rpc.call("get_state", {});
    const serverErrors = this.getCapturedErrors().slice(errorOffset);
    const lintFindings = [
      ...lintClientState(state, serverErrors, { chatStartIndex }),
      ...extraFindings,
    ];
    return { captures, clips, state, serverErrors, lintFindings, stepsExecuted };
  }

  private async executeChoreographyStep(step: ChoreographyStep, defaultActor?: string): Promise<void> {
    if (step.type === "parallel") {
      await Promise.all(
        step.tracks.map(async (track) => {
          if (track.delayMs > 0) {
            await new Promise((r) => setTimeout(r, track.delayMs));
          }
          for (const sub of track.steps) {
            await this.executeInteractiveStep(sub, track.actor ?? defaultActor);
          }
        }),
      );
      return;
    }
    await this.executeInteractiveStep(step, defaultActor);
  }

  private async executeInteractiveStep(action: ClipStep, defaultActor?: string): Promise<void> {
    const stepActor = "actor" in action ? (action.actor ?? defaultActor) : defaultActor;
    const getClient = () => this.resolveActorClient(stepActor).client;
    switch (action.type) {
      case "command":
        await getClient().rpc.call("send_command", { command: action.command });
        break;
      case "console":
        await this.sendServerCommand(action.command);
        break;
      case "wait":
        await new Promise((r) => setTimeout(r, action.ms));
        break;
      case "wait_ready":
        await getClient().rpc.call(
          "wait_ready",
          {
            settleFrames: action.settleFrames ?? 3,
            timeoutMs: action.timeoutMs ?? 20_000,
          },
          (action.timeoutMs ?? 20_000) + 5_000,
        );
        break;
      case "wait_for":
        await getClient().rpc.waitForEvent(action.event, action.timeoutMs, (ev) => {
          if (!action.contains) return true;
          return JSON.stringify(ev.payload).toLowerCase().includes(action.contains.toLowerCase());
        });
        break;
      case "click_slot":
        await getClient().rpc.call("click_slot", { slot: action.slot, button: action.button });
        break;
      case "hover_slot":
        await getClient().rpc.call("hover_slot", {
          slot: action.slot,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt,
        });
        break;
      case "clear_hover":
        await getClient().rpc.call("clear_hover", {});
        break;
      case "close_screen":
        await getClient().rpc.call("close_screen", {});
        break;
      case "use_item":
        await getClient().rpc.call("use_item", { hand: action.hand, slot: action.slot });
        break;
      case "interact_block":
        await getClient().rpc.call("interact_block", {
          x: action.x,
          y: action.y,
          z: action.z,
          face: action.face,
          hand: action.hand,
          slot: action.slot,
        });
        break;
      case "click_widget":
        await getClient().rpc.call("click_widget", {
          index: action.index,
          label: action.label,
          x: action.x,
          y: action.y,
          button: action.button,
        });
        break;
      case "type_text":
        await getClient().rpc.call("type_text", {
          text: action.text,
          widgetIndex: action.widgetIndex,
          widgetLabel: action.widgetLabel,
          clearFirst: action.clearFirst,
          submit: action.submit,
        });
        break;
      case "press_key":
        await getClient().rpc.call("press_key", {
          key: action.key,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt,
        });
        break;
      case "clear_chat":
        await getClient().rpc.call("clear_chat", {});
        break;
      case "camera":
        await getClient().rpc.call("set_camera", {
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          roll: action.roll,
          fov: action.fov,
          hideHand: action.hideHand,
        });
        break;
      case "follow_camera": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        await getClient().rpc.call("follow_camera", {
          target: canonicalTarget,
          mode: action.mode,
          offset: action.offset,
          distance: action.distance,
          heightOffset: action.heightOffset,
          shoulderOffset: action.shoulderOffset,
          orbitSpeedDegPerSec: action.orbitSpeedDegPerSec,
          startAngleDeg: action.startAngleDeg,
          lookAtOffset: action.lookAtOffset,
          smoothing: action.smoothing,
          fov: action.fov,
          roll: action.roll,
          hideHand: action.hideHand,
        });
        break;
      }
      case "frame_box": {
        const pose = computeFramedPose({
          min: action.min,
          max: action.max,
          angle: action.angle,
          fov: action.fov,
          padding: action.padding,
        });
        await getClient().rpc.call("set_camera", { ...pose, hideHand: true });
        break;
      }
      case "frame_display": {
        const client = getClient();
        const st = await client.rpc.call("get_state", {});
        const target = st.nearbyDisplays.find((d) =>
          action.contains
            ? (d.text ?? "").toLowerCase().includes(action.contains.toLowerCase())
            : true,
        );
        if (!target) {
          throw new Error(
            `frame_display: no nearby display entity found${action.contains ? ` matching "${action.contains}"` : ""}`,
          );
        }
        const r = action.boxRadius;
        const pose = computeFramedPose({
          min: { x: target.x - r, y: target.y - r * 0.6, z: target.z - r },
          max: { x: target.x + r, y: target.y + r * 0.9, z: target.z + r },
          angle: action.angle,
          fov: action.fov,
          padding: action.padding,
        });
        await client.rpc.call("set_camera", { ...pose, hideHand: true });
        break;
      }
      case "reset_camera":
        await getClient().rpc.call("reset_camera", {});
        break;
      case "build_studio": {
        for (const cmd of buildStudioCommands(action.preset, action.center)) {
          await this.sendServerCommand(cmd);
        }
        await new Promise((r) => setTimeout(r, 350));
        break;
      }
      case "set_skin": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const resolved = await resolveSkinSpec(action.skin, {
          model: action.model,
          cape: action.cape,
          paths: this.env?.paths ?? getSpyglassPaths(),
        });
        const entry: SyncedSkinEntry = {
          pngBase64: resolved.pngBase64,
          model: resolved.model,
          capeBase64: resolved.capeBase64,
          displayName: action.displayName,
          showNameTag: action.showNameTag,
        };
        this.syncedSkins.set(canonicalTarget.toLowerCase(), entry);
        await this.broadcastRpc("set_skin", { target: canonicalTarget, ...entry });
        break;
      }
      case "clear_skin": {
        const canonicalTarget = action.target
          ? this.resolveCanonicalTarget(action.target, stepActor)
          : undefined;
        if (canonicalTarget) {
          this.syncedSkins.delete(canonicalTarget.toLowerCase());
          this.syncedNames.delete(canonicalTarget.toLowerCase());
        } else {
          this.syncedSkins.clear();
          this.syncedNames.clear();
        }
        await this.broadcastRpc("clear_skin", { target: canonicalTarget });
        break;
      }
      case "set_name": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const entry: SyncedNameEntry = {
          displayName: action.displayName,
          showNameTag: action.showNameTag,
        };
        this.syncedNames.set(canonicalTarget.toLowerCase(), entry);
        await this.broadcastRpc("set_name", { target: canonicalTarget, ...entry });
        break;
      }
      case "spawn_npc": {
        const resolved = action.skin
          ? await resolveSkinSpec(action.skin, {
              model: action.skinModel,
              cape: action.cape,
              paths: this.env?.paths ?? getSpyglassPaths(),
            })
          : undefined;
        const payload: Record<string, unknown> = {
          id: action.id,
          name: action.name,
          showNameTag: action.showNameTag,
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          headYaw: action.headYaw,
          pose: action.pose,
          pngBase64: resolved?.pngBase64,
          model: resolved?.model ?? action.skinModel ?? "classic",
          capeBase64: resolved?.capeBase64,
          equipment: action.equipment,
          rig: action.rig,
        };
        this.syncedNpcs.set(action.id.trim().toLowerCase(), payload);
        await this.broadcastRpc("spawn_npc", payload);
        break;
      }
      case "update_npc": {
        const key = action.id.trim().toLowerCase();
        const existing = this.syncedNpcs.get(key);
        if (existing) {
          if (action.x !== undefined) existing.x = action.x;
          if (action.y !== undefined) existing.y = action.y;
          if (action.z !== undefined) existing.z = action.z;
          if (action.yaw !== undefined) existing.yaw = action.yaw;
          if (action.pitch !== undefined) existing.pitch = action.pitch;
          if (action.pose !== undefined) existing.pose = action.pose;
          if (action.name !== undefined) existing.name = action.name;
          if (action.showNameTag !== undefined) existing.showNameTag = action.showNameTag;
          if (action.equipment !== undefined) existing.equipment = action.equipment;
        }
        await this.broadcastRpc("update_npc", {
          id: action.id,
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          headYaw: action.headYaw,
          lookAt: action.lookAt,
          durationMs: action.durationMs,
          easing: action.easing,
          sprint: action.sprint,
          pose: action.pose,
          name: action.name,
          showNameTag: action.showNameTag,
          equipment: action.equipment,
          swingArm: action.swingArm,
        });
        if (action.wait && action.durationMs > 0) {
          await new Promise((r) => setTimeout(r, action.durationMs));
        }
        break;
      }
      case "remove_npc": {
        if (action.id) {
          this.syncedNpcs.delete(action.id.trim().toLowerCase());
        } else {
          this.syncedNpcs.clear();
        }
        await this.broadcastRpc("remove_npc", { id: action.id });
        break;
      }
      case "rig": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const rigBody = {
          preset: action.preset,
          mode: action.mode,
          durationMs: action.durationMs,
          easing: action.easing,
          loop: action.loop,
          bones: action.bones,
          keyframes: action.keyframes,
        };
        this.syncedRigs.set(canonicalTarget.toLowerCase(), rigBody);
        await this.broadcastRpc("set_rig", { target: canonicalTarget, ...rigBody });
        break;
      }
      case "clear_rig": {
        const canonicalTarget = action.target
          ? this.resolveCanonicalTarget(action.target, stepActor)
          : undefined;
        if (canonicalTarget) {
          this.syncedRigs.delete(canonicalTarget.toLowerCase());
        } else {
          this.syncedRigs.clear();
        }
        await this.broadcastRpc("clear_rig", { target: canonicalTarget });
        break;
      }
      case "move_to": {
        const client = getClient();
        const lookAtEntity = action.lookAtEntity
          ? this.resolveCanonicalTarget(action.lookAtEntity, stepActor)
          : undefined;
        await client.rpc.call(
          "player_control",
          {
            moveTo: { x: action.x, y: action.y, z: action.z },
            sprint: action.sprint,
            sneak: action.sneak,
            autoJump: action.autoJump,
            lookAt: action.lookAt,
            lookAtEntity,
            stopDistance: action.stopDistance,
            timeoutMs: action.timeoutMs,
            wait: action.wait,
          },
          action.wait ? action.timeoutMs + 5_000 : 15_000,
        );
        break;
      }
      case "player_input": {
        const client = getClient();
        const lookAtEntity = action.lookAtEntity
          ? this.resolveCanonicalTarget(action.lookAtEntity, stepActor)
          : undefined;
        await client.rpc.call(
          "player_control",
          {
            forward: action.forward,
            strafe: action.strafe,
            sprint: action.sprint,
            sneak: action.sneak,
            jump: action.jump,
            yaw: action.yaw,
            pitch: action.pitch,
            lookAt: action.lookAt,
            lookAtEntity,
            durationMs: action.durationMs,
            stop: action.stop,
            wait: action.wait,
          },
          action.wait && action.durationMs ? action.durationMs + 5_000 : 15_000,
        );
        break;
      }
      case "look_at": {
        const client = getClient();
        const lookAt =
          action.x !== undefined && action.y !== undefined && action.z !== undefined
            ? { x: action.x, y: action.y, z: action.z }
            : undefined;
        const lookAtEntity = action.target
          ? this.resolveCanonicalTarget(action.target, stepActor)
          : undefined;
        await client.rpc.call("player_control", { lookAt, lookAtEntity });
        break;
      }
      case "swing_hand":
        await getClient().rpc.call("player_control", { swingHand: action.hand });
        break;
      case "chat":
        await getClient().rpc.call("player_control", { chat: action.message });
        break;
      case "add_player": {
        const { type: _t, ...cfg } = action;
        await this.addPlayerInternal(cfg);
        break;
      }
      case "remove_player":
        await this.removePlayer(action.id);
        break;
      case "spawn_particle": {
        const payload = {
          particle: action.particle,
          x: action.x,
          y: action.y,
          z: action.z,
          count: action.count,
          spreadX: action.spreadX,
          spreadY: action.spreadY,
          spreadZ: action.spreadZ,
          speed: action.speed,
          color: action.color,
          scale: action.scale,
        };
        if (stepActor) {
          await getClient().rpc.call("spawn_particle", payload);
        } else {
          await this.broadcastRpc("spawn_particle", payload);
        }
        break;
      }
      case "play_sound": {
        const payload = {
          sound: action.sound,
          x: action.x,
          y: action.y,
          z: action.z,
          volume: action.volume,
          pitch: action.pitch,
        };
        if (stepActor) {
          await getClient().rpc.call("play_sound", payload);
        } else {
          await this.broadcastRpc("play_sound", payload);
        }
        break;
      }
      case "load_structure": {
        const srcPath = path.resolve(action.path);
        await fsp.access(srcPath);
        const rawName = action.name ?? path.basename(srcPath, path.extname(srcPath));
        const safeName = rawName.toLowerCase().replace(/[^a-z0-9_/-]/g, "_");
        const worldDir = this.getActiveWorldDir();
        const destPath = path.join(worldDir, "generated", "spyglass", "structures", `${safeName}.nbt`);
        await fsp.mkdir(path.dirname(destPath), { recursive: true });
        await fsp.copyFile(srcPath, destPath);
        await this.sendServerCommand(
          `place template spyglass:${safeName} ${action.x} ${action.y} ${action.z} ${action.rotation} ${action.mirror}`,
        );
        await new Promise((r) => setTimeout(r, 350));
        break;
      }
    }
  }

  private async applyInitialAppearance(opts: StartSessionOptions): Promise<void> {
    if (!this.client) return;
    if (opts.skin) {
      const resolved = await resolveSkinSpec(opts.skin, {
        model: opts.skinModel,
        cape: opts.cape,
        paths: this.env?.paths ?? getSpyglassPaths(),
      });
      const entry: SyncedSkinEntry = {
        pngBase64: resolved.pngBase64,
        model: resolved.model,
        capeBase64: resolved.capeBase64,
        displayName: opts.displayName,
        showNameTag: opts.showNameTag,
      };
      this.syncedSkins.set(this.username.toLowerCase(), entry);
      await this.broadcastRpc("set_skin", {
        target: this.username,
        ...entry,
      });
    } else if (opts.displayName !== undefined || opts.showNameTag !== undefined) {
      const entry: SyncedNameEntry = {
        displayName: opts.displayName,
        showNameTag: opts.showNameTag,
      };
      this.syncedNames.set(this.username.toLowerCase(), entry);
      await this.broadcastRpc("set_name", {
        target: this.username,
        ...entry,
      });
    }
  }

  private async executeRecordPath(
    action: Extract<RunAction, { type: "record_path" }>,
    outDir: string,
  ): Promise<RecordedClip> {
    const client = this.resolveActorClient(action.actor).client;
    let lookAt = action.lookAt;
    if (!lookAt && action.targetDisplay) {
      const st = await client.rpc.call("get_state", {});
      const disp = st.nearbyDisplays.find((d) =>
        (d.text ?? "").toLowerCase().includes(action.targetDisplay!.toLowerCase()),
      );
      if (disp) {
        lookAt = { x: disp.x, y: disp.y, z: disp.z };
      }
    }

    const poses = computeCameraPath({
      keyframes: action.keyframes,
      lookAt,
      frames: action.frames,
      fov: action.fov,
      easing: action.easing,
      interpolation: action.interpolation,
      closed: action.closed,
    });

    const total = poses.length;
    const rpcPoses = poses.map((pose, i) => {
      let timeTick: number | undefined;
      if (action.timeSweep) {
        const t = total > 1 ? i / (total - 1) : 0;
        timeTick = Math.round(
          action.timeSweep.startTick + (action.timeSweep.endTick - action.timeSweep.startTick) * t,
        );
      }
      return {
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll ?? 0,
        fov: pose.fov,
        ...(timeTick !== undefined ? { timeTick } : {}),
      };
    });

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    const ffmpegPath = (await findFfmpeg()) ?? undefined;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_path).");
    }

    const silenceFeedback =
      this.loader === "paper" && Boolean(action.timeSweep || action.lockSimulation);
    if (silenceFeedback) {
      await this.sendServerCommand("gamerule sendCommandFeedback false");
    }
    try {
      const timeoutMs = Math.max(90_000, total * 800 + 45_000);
      const res = await client.rpc.call(
        "render_path",
        {
          outputPath: outPath,
          format: action.format,
          fps: action.fps,
          maxWidth: action.maxWidth,
          hideHud: action.hideHud,
          hideHand: true,
          settleFrames: action.settleFrames,
          lockSimulation: action.lockSimulation,
          simulationSpeed: action.simulationSpeed,
          ffmpegPath,
          poses: rpcPoses,
        },
        timeoutMs,
      );
      return {
        name: action.name,
        path: res.outputPath,
        format: action.format,
        frameCount: res.frameCount,
        fps: res.fps,
        sizeBytes: res.sizeBytes,
      };
    } finally {
      if (silenceFeedback) {
        await this.sendServerCommand("gamerule sendCommandFeedback true").catch(() => {});
      }
    }
  }

  private async executeRecordClip(
    action: Extract<RunAction, { type: "record_clip" }>,
    outDir: string,
  ): Promise<RecordedClip> {
    const client = this.resolveActorClient(action.actor).client;
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);

    if (action.mode === "realtime" && action.region === "full") {
      const ffmpegPath = (await findFfmpeg()) ?? undefined;
      if (!ffmpegPath) {
        throw new Error("ffmpeg not found on PATH (required for record_clip).");
      }
      await client.rpc.call("start_video", {
        outputPath: outPath,
        format: action.format,
        fps: action.fps,
        maxWidth: action.maxWidth,
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        ffmpegPath,
      });

      const leadInMs = Math.round((action.leadInFrames / Math.max(1, action.fps)) * 1000);
      const holdEndMs = Math.round((action.holdEndFrames / Math.max(1, action.fps)) * 1000);
      try {
        if (leadInMs > 0) {
          await new Promise((r) => setTimeout(r, leadInMs));
        }
        for (const step of action.actions) {
          await this.executeChoreographyStep(step, action.actor);
        }
        if (holdEndMs > 0) {
          await new Promise((r) => setTimeout(r, holdEndMs));
        }
      } finally {
        // Ensure stream always finalizes even if an action throws
      }

      const res = await client.rpc.call("stop_video", {}, 90_000);
      return {
        name: action.name,
        path: res.outputPath,
        format: action.format,
        frameCount: res.frameCount,
        fps: res.fps,
        sizeBytes: res.sizeBytes,
      };
    }

    // Step-frame mode (supports region: "gui" cropping)
    const frames: Buffer[] = [];
    const frameIntervalMs = Math.max(16, Math.round(1000 / action.fps));

    const grabFrame = async () => {
      const shot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        region: action.region,
        settleTicks: 1,
      });
      let buf: Buffer = Buffer.from(shot.base64, "base64");
      if (action.region === "gui" && shot.regions?.gui) {
        buf = (await cropRegion(buf, shot.regions.gui, { padding: 16 })).buffer;
      }
      frames.push(buf);
    };

    for (let i = 0; i < action.leadInFrames; i++) {
      await grabFrame();
    }

    for (const step of action.actions) {
      if (step.type === "wait") {
        const samples = Math.max(1, Math.round((step.ms / 1000) * action.fps));
        for (let i = 0; i < samples; i++) {
          const t0 = Date.now();
          await grabFrame();
          const remain = frameIntervalMs - (Date.now() - t0);
          if (remain > 5) {
            await new Promise((r) => setTimeout(r, remain));
          }
        }
      } else {
        await this.executeChoreographyStep(step, action.actor);
        for (let i = 0; i < action.framesPerStep; i++) {
          await grabFrame();
        }
      }
    }

    for (let i = 0; i < action.holdEndFrames; i++) {
      await grabFrame();
    }

    const encoded = await encodeAnimation(frames, {
      format: action.format,
      fps: action.fps,
      outputPath: outPath,
      maxWidth: action.maxWidth,
    });

    return {
      name: action.name,
      path: encoded.outputPath,
      format: encoded.format,
      frameCount: encoded.frameCount,
      fps: encoded.fps,
      sizeBytes: encoded.sizeBytes,
    };
  }

  private async executeRecordMulticam(
    action: Extract<RunAction, { type: "record_multicam" }>,
    outDir: string,
  ): Promise<RecordedClip[]> {
    const ffmpegPath = (await findFfmpeg()) ?? undefined;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_multicam).");
    }

    const safeBase = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;

    const resolvedCams = action.cameras.map((cam, idx) => {
      const handle = this.resolveActorClient(cam.actor);
      const label = (cam.name ?? cam.actor ?? `cam${idx + 1}`).replace(/[^a-zA-Z0-9._-]/g, "_");
      const outPath = path.join(outDir, `${safeBase}_${label}${ext}`);
      return { cam, handle, label, outPath };
    });

    // Apply any per-camera static or follow camera overrides before rolling cameras
    await Promise.all(
      resolvedCams.map(async ({ cam, handle }) => {
        if (cam.followCamera) {
          const fc = cam.followCamera;
          const canonicalTarget = this.resolveCanonicalTarget(fc.target, cam.actor);
          await handle.client.rpc.call("follow_camera", {
            ...fc,
            target: canonicalTarget,
          });
        } else if (cam.camera) {
          await handle.client.rpc.call("set_camera", {
            x: cam.camera.x,
            y: cam.camera.y,
            z: cam.camera.z,
            yaw: cam.camera.yaw,
            pitch: cam.camera.pitch,
            roll: cam.camera.roll,
            fov: cam.camera.fov,
            hideHand: cam.hideHand,
          });
        }
      }),
    );

    // Start recording simultaneously on every camera client
    await Promise.all(
      resolvedCams.map(({ cam, handle, outPath }) =>
        handle.client.rpc.call("start_video", {
          outputPath: outPath,
          format: action.format,
          fps: action.fps,
          maxWidth: action.maxWidth,
          hideHud: cam.hideHud,
          hideHand: cam.hideHand,
          ffmpegPath,
        }),
      ),
    );

    let runErr: unknown;
    try {
      if (action.leadInMs > 0) {
        await new Promise((r) => setTimeout(r, action.leadInMs));
      }
      for (const step of action.actions) {
        await this.executeChoreographyStep(step);
      }
      if (action.holdEndMs > 0) {
        await new Promise((r) => setTimeout(r, action.holdEndMs));
      }
    } catch (err) {
      runErr = err;
    }

    // Stop all cameras simultaneously even if an action threw
    const stopResults = await Promise.all(
      resolvedCams.map(async ({ handle, label }) => {
        const res = await handle.client.rpc.call("stop_video", {}, 90_000);
        return { label, actor: handle.id, username: handle.username, res };
      }),
    );

    if (runErr) {
      throw runErr;
    }

    const recordedClips: RecordedClip[] = stopResults.map(({ label, res }) => ({
      name: `${action.name}_${label}`,
      path: res.outputPath,
      format: action.format,
      frameCount: res.frameCount,
      fps: res.fps,
      sizeBytes: res.sizeBytes,
    }));

    if (action.autoCut && action.autoCut.enabled !== false) {
      const ac = action.autoCut;
      const findCamClip = (ref: string) => {
        const norm = ref.trim().toLowerCase();
        const found = stopResults.find(
          (r) =>
            r.label.toLowerCase() === norm ||
            r.actor.toLowerCase() === norm ||
            r.username.toLowerCase() === norm,
        );
        if (!found) {
          throw new Error(
            `record_multicam autoCut: unknown camera "${ref}". Available: ${stopResults.map((r) => r.label).join(", ")}`,
          );
        }
        return found;
      };

      const minDurationSec = Math.min(
        ...stopResults.map((r) => Math.max(0.2, r.res.frameCount / Math.max(1, r.res.fps))),
      );

      const segments: Array<{
        inputPath: string;
        title?: string;
        subtitle?: string;
        badge?: string;
        trimStartSec: number;
        trimEndSec: number;
        transition?: typeof ac.transition;
        transitionDurationSec?: number;
      }> = [];

      if (ac.cuts && ac.cuts.length > 0) {
        for (const cut of ac.cuts) {
          const camClip = findCamClip(cut.camera);
          const maxSec = Math.max(0.2, camClip.res.frameCount / Math.max(1, camClip.res.fps));
          const startSec = Math.min(cut.startSec, Math.max(0, maxSec - 0.1));
          const endSec = Math.min(cut.endSec, maxSec);
          if (endSec > startSec + 0.05) {
            segments.push({
              inputPath: camClip.res.outputPath,
              title: cut.title,
              subtitle: cut.subtitle,
              badge: cut.badge,
              trimStartSec: startSec,
              trimEndSec: endSec,
              transition: cut.transition ?? ac.transition,
              transitionDurationSec: cut.transitionDurationSec ?? ac.transitionDurationSec,
            });
          }
        }
      } else {
        let cursor = 0;
        let idx = 0;
        while (cursor < minDurationSec - 0.15) {
          const next = Math.min(minDurationSec, cursor + ac.switchEverySec);
          const camClip = stopResults[idx % stopResults.length]!;
          segments.push({
            inputPath: camClip.res.outputPath,
            trimStartSec: cursor,
            trimEndSec: next,
            transition: ac.transition,
            transitionDurationSec: ac.transitionDurationSec,
          });
          cursor = next;
          idx += 1;
        }
      }

      if (segments.length > 0) {
        const outFormat = ac.format ?? action.format;
        const outExt = `.${outFormat}`;
        const editedPath = path.join(outDir, safeBase.endsWith(outExt) ? safeBase : `${safeBase}${outExt}`);
        const composed = await composeVideo({
          segments,
          outputPath: editedPath,
          format: outFormat,
          width: ac.width ?? action.maxWidth,
          height: ac.height ?? Math.round((action.maxWidth * 9) / 16),
          fps: action.fps,
          transition: ac.transition,
          transitionDurationSec: ac.transitionDurationSec,
          intro: ac.intro,
          outro: ac.outro,
          audioPath: ac.audioPath ? path.resolve(ac.audioPath) : undefined,
          audioVolume: ac.audioVolume,
          audioFadeSec: ac.audioFadeSec,
        });
        recordedClips.push({
          name: action.name,
          path: composed.outputPath,
          format: composed.format,
          frameCount: Math.round(composed.durationSec * composed.fps),
          fps: composed.fps,
          sizeBytes: composed.sizeBytes,
        });
      }
    }

    return recordedClips;
  }

  private async executeComposeVideo(
    action: Extract<RunAction, { type: "compose_video" }>,
    clips: RecordedClip[],
    outDir: string,
  ): Promise<RecordedClip> {
    const resolveClipPath = (ref: string): string => {
      const fromBatch = clips.find((c) => c.name === ref);
      if (fromBatch) return fromBatch.path;
      const candidates = [
        path.resolve(ref),
        path.resolve(outDir, ref),
        path.resolve(outDir, `${ref}.mp4`),
        path.resolve(outDir, `${ref}.webp`),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
      throw new Error(`compose_video: could not locate clip "${ref}"`);
    };

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);

    const res = await composeVideo({
      segments: action.segments.map((s) => ({
        inputPath: resolveClipPath(s.clip),
        title: s.title,
        subtitle: s.subtitle,
        badge: s.badge,
        speed: s.speed,
        trimStartSec: s.trimStartSec,
        trimEndSec: s.trimEndSec,
        transition: s.transition,
        transitionDurationSec: s.transitionDurationSec,
      })),
      outputPath: outPath,
      format: action.format,
      width: action.width,
      height: action.height,
      fps: action.fps,
      transition: action.transition,
      transitionDurationSec: action.transitionDurationSec,
      intro: action.intro,
      outro: action.outro,
      audioPath: action.audioPath ? path.resolve(action.audioPath) : undefined,
      audioVolume: action.audioVolume,
      audioFadeSec: action.audioFadeSec,
    });

    return {
      name: action.name,
      path: res.outputPath,
      format: res.format,
      frameCount: Math.round(res.durationSec * res.fps),
      fps: res.fps,
      sizeBytes: res.sizeBytes,
    };
  }

  private async executeCompareCard(
    action: Extract<RunAction, { type: "compare_card" }>,
    captures: CapturedArtifact[],
    outDir: string,
  ): Promise<CapturedArtifact> {
    const resolveImageBuffer = async (ref: string): Promise<Buffer> => {
      const fromBatch = captures.find((c) => c.name === ref);
      if (fromBatch) {
        return Buffer.from(fromBatch.base64, "base64");
      }
      const candidates = [
        path.resolve(ref),
        path.resolve(outDir, ref),
        path.resolve(outDir, `${ref}.png`),
      ];
      for (const candidate of candidates) {
        if (fs.existsSync(candidate)) {
          return fsp.readFile(candidate);
        }
      }
      throw new Error(`compare_card: could not find capture or file "${ref}"`);
    };

    const [leftBuf, rightBuf] = await Promise.all([
      resolveImageBuffer(action.left),
      resolveImageBuffer(action.right),
    ]);

    const card = await renderComparisonCard(leftBuf, rightBuf, {
      mode: action.mode,
      splitRatio: action.splitRatio,
      leftLabel: action.leftLabel,
      rightLabel: action.rightLabel,
      title: action.title,
      subtitle: action.subtitle,
      backdrop: action.backdrop,
      padding: action.padding,
      maxWidth: action.maxWidth,
    });

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const baseName = safeName.endsWith(".png") ? safeName.slice(0, -4) : safeName;
    const outPath = path.join(outDir, `${baseName}.png`);
    await fsp.writeFile(outPath, card.buffer);

    return {
      name: action.name,
      path: outPath,
      width: card.width,
      height: card.height,
      base64: card.buffer.toString("base64"),
      region: `compare_${card.mode}`,
      missingTextureDetected: false,
    };
  }

  private async executeRecordOrbit(
    action: Extract<RunAction, { type: "record_orbit" }>,
    outDir: string,
  ): Promise<RecordedClip> {
    const client = this.resolveActorClient(action.actor).client;
    let center = action.center;
    if (!center) {
      const st = await client.rpc.call("get_state", {});
      const disp = st.nearbyDisplays.find((d) =>
        action.targetDisplay
          ? (d.text ?? "").toLowerCase().includes(action.targetDisplay.toLowerCase())
          : true,
      );
      if (disp) {
        center = { x: disp.x, y: disp.y, z: disp.z };
      } else if (st.player) {
        center = { x: st.player.x, y: st.player.y + 1.2, z: st.player.z };
      } else {
        center = { x: 0, y: -59, z: 3 };
      }
    }

    const poses = computeOrbitPath({
      center,
      radius: action.radius,
      heightOffset: action.heightOffset,
      startAngleDeg: action.startAngleDeg,
      sweepDeg: action.sweepDeg,
      frames: action.frames,
      fov: action.fov,
    });

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    const ffmpegPath = (await findFfmpeg()) ?? undefined;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_orbit).");
    }

    const timeoutMs = Math.max(90_000, poses.length * 800 + 45_000);
    const res = await client.rpc.call(
      "render_path",
      {
        outputPath: outPath,
        format: action.format,
        fps: action.fps,
        maxWidth: action.maxWidth,
        hideHud: action.hideHud,
        hideHand: true,
        settleFrames: action.settleFrames,
        lockSimulation: action.lockSimulation,
        simulationSpeed: action.simulationSpeed,
        ffmpegPath,
        poses: poses.map((p) => ({
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          pitch: p.pitch,
          roll: action.roll,
          fov: p.fov,
        })),
      },
      timeoutMs,
    );

    return {
      name: action.name,
      path: res.outputPath,
      format: action.format,
      frameCount: res.frameCount,
      fps: res.fps,
      sizeBytes: res.sizeBytes,
    };
  }

  private async executeCapture(
    action: Extract<RunAction, { type: "capture" }>,
    outDir: string,
  ): Promise<CapturedArtifact> {
    const client = this.resolveActorClient(action.actor).client;
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const baseName = safeName.endsWith(".png") ? safeName.slice(0, -4) : safeName;
    const outPath = path.join(outDir, `${baseName}.png`);

    if (action.hoverSlots && action.hoverSlots.length > 0) {
      const tiles: Array<{ label: string; image: Buffer }> = [];

      await client.rpc.call("clear_hover", {});
      const baseShot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        settleTicks: 2,
      });
      const baseBuf = Buffer.from(baseShot.base64, "base64");
      const guiBox = baseShot.regions?.gui;
      const baseImg = guiBox
        ? (await cropRegion(baseBuf, guiBox, { padding: action.padding ?? 24 })).buffer
        : baseBuf;
      tiles.push({ label: "Base GUI", image: baseImg });

      for (const slot of action.hoverSlots) {
        const hover = await client.rpc.call("hover_slot", { slot, shift: action.hoverShift });
        const shot = await client.rpc.call("capture", {
          hideHud: action.hideHud,
          hideHand: action.hideHand,
          settleTicks: 2,
        });
        const rawBuf = Buffer.from(shot.base64, "base64");
        // Keep the full viewport width/height for hover tiles so wide or left-flipped tooltips never clip
        const tileBuf: Buffer = rawBuf;
        const shiftSuffix = action.hoverShift ? " [Shift]" : "";
        const label = hover.itemName
          ? `Slot ${slot}${shiftSuffix} — ${hover.itemName}`
          : `Slot ${slot}${shiftSuffix}`;
        tiles.push({ label, image: tileBuf });
      }
      await client.rpc.call("clear_hover", {});

      const sheet = await composeContactSheet(tiles, { columns: 2, maxTileWidth: 720 });
      await fsp.writeFile(outPath, sheet.buffer);
      const mt = action.checkMissingTextures ? await detectMissingTexture(baseImg) : { detected: false };
      return {
        name: action.name,
        path: outPath,
        width: sheet.width,
        height: sheet.height,
        base64: sheet.buffer.toString("base64"),
        region: "contact_sheet",
        hoverSlots: action.hoverSlots,
        missingTextureDetected: mt.detected,
      };
    }

    const shot = await client.rpc.call("capture", {
      hideHud: action.hideHud,
      hideHand: action.hideHand,
      region: action.region,
      settleTicks: 2,
    });
    const fullFrameBuf = Buffer.from(shot.base64, "base64");
    let pngBuf: Buffer = fullFrameBuf;
    let width = shot.width;
    let height = shot.height;
    let cropBox = undefined;

    if (action.region !== "full" && shot.regions?.[action.region]) {
      const cropped = await cropRegion(pngBuf, shot.regions[action.region]!, {
        padding: action.padding ?? 16,
      });
      pngBuf = cropped.buffer;
      width = cropped.width;
      height = cropped.height;
      cropBox = cropped.box;
    }

    await fsp.writeFile(outPath, pngBuf);
    const mt = action.checkMissingTextures ? await detectMissingTexture(pngBuf) : { detected: false };

    let overlayPath: string | undefined;
    let overlayBase64: string | undefined;
    if (action.overlay === "slot_indices") {
      const state = await client.rpc.call("get_state", {});
      if (state.screen && state.screen.isContainer) {
        const overlayBuf = await renderSlotOverlay(pngBuf, state.screen, {
          guiScale: shot.guiScale ?? state.guiScale ?? 1,
          cropOrigin: normalizeCropOrigin(cropBox),
        });
        overlayPath = path.join(outDir, `${baseName}.overlay.png`);
        await fsp.writeFile(overlayPath, overlayBuf);
        overlayBase64 = overlayBuf.toString("base64");
      }
    }

    let cardPath: string | undefined;
    let cardBase64: string | undefined;
    if (action.showcaseCard) {
      const card = await renderShowcaseCard(pngBuf, {
        backdrop: action.showcaseCard.backdrop,
        worldBackdropPng: action.showcaseCard.backdrop === "blurred_world" ? fullFrameBuf : undefined,
        title: action.showcaseCard.title,
        subtitle: action.showcaseCard.subtitle,
        padding: action.showcaseCard.padding,
      });
      cardPath = path.join(outDir, `${baseName}.card.png`);
      await fsp.writeFile(cardPath, card.buffer);
      cardBase64 = card.buffer.toString("base64");
    }

    return {
      name: action.name,
      path: outPath,
      overlayPath,
      cardPath,
      width,
      height,
      base64: pngBuf.toString("base64"),
      overlayBase64,
      cardBase64,
      region: action.region,
      missingTextureDetected: mt.detected,
    };
  }

  forceKillSync(): void {
    this.clearIdleTimer();
    this.client?.forceKillSync();
    for (const ep of this.extraPlayers.values()) {
      ep.client.forceKillSync();
    }
    this.extraPlayers.clear();
    this.server?.forceKillSync();
    this.client = null;
    this.server = null;
    this.syncedSkins.clear();
    this.syncedNames.clear();
    this.syncedNpcs.clear();
    this.syncedRigs.clear();
  }

  async stop(): Promise<void> {
    this.clearIdleTimer();
    const extraStops = Array.from(this.extraPlayers.values()).map((ep) => ep.client.stop());
    this.extraPlayers.clear();
    await Promise.allSettled([this.client?.stop(), ...extraStops, this.server?.stop()]);
    this.client = null;
    this.server = null;
    this.syncedSkins.clear();
    this.syncedNames.clear();
    this.syncedNpcs.clear();
    this.syncedRigs.clear();
  }

  private assertReady(): void {
    if (!this.isActive) {
      throw new Error("Spyglass session is not active. Call spyglass_session(action='start') first.");
    }
  }
}

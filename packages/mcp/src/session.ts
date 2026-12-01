import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  composeContactSheet,
  computeCameraPath,
  computeFramedPose,
  computeOrbitPath,
  cropRegion,
  detectMissingTexture,
  encodeAnimation,
  lintClientState,
  LintFinding,
  normalizeCropOrigin,
  renderComparisonCard,
  renderShowcaseCard,
  renderSlotOverlay,
} from "@spyglass/imaging";
import { CaptureRegionSchema, ClientState } from "@spyglass/protocol";
import {
  DEFAULT_MC_VERSION,
  ensureLensJar,
  findCachedLensJar,
  findLocalLensJar,
  getSpyglassPaths,
  ManagedMinecraftClient,
  provisionForLoader,
  ProvisionLoaderResult,
  provisionShowcaseMods,
  resolveShaderPack,
  SpyglassLoader,
} from "@spyglass/runtime";
import { ManagedPaperServer } from "@spyglass/server";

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
  fov: z.number().min(15).max(120).optional(),
});

const INTERACTIVE_ACTION_SCHEMAS = [
  z.object({ type: z.literal("command"), command: z.string().min(1) }),
  z.object({ type: z.literal("console"), command: z.string().min(1) }),
  z.object({ type: z.literal("wait"), ms: z.number().int().min(10).max(30_000) }),
  z.object({
    type: z.literal("wait_ready"),
    settleFrames: z.number().int().min(1).max(60).optional(),
    timeoutMs: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal("wait_for"),
    event: z.enum(["gui_open", "gui_close", "chat", "title", "actionbar"]),
    contains: z.string().optional(),
    timeoutMs: z.number().int().positive().default(10_000),
  }),
  z.object({
    type: z.literal("click_slot"),
    slot: z.number().int().nonnegative(),
    button: z
      .enum(["left", "right", "shift_left", "shift_right", "middle", "drop"])
      .default("left"),
  }),
  z.object({
    type: z.literal("hover_slot"),
    slot: z.number().int().nonnegative(),
    shift: z.boolean().default(false),
    ctrl: z.boolean().default(false),
    alt: z.boolean().default(false),
  }),
  z.object({ type: z.literal("clear_hover") }),
  z.object({ type: z.literal("close_screen") }),
  z.object({
    type: z.literal("use_item"),
    hand: z.enum(["main", "off"]).default("main"),
    slot: z.number().int().min(0).max(8).optional(),
  }),
  z.object({
    type: z.literal("interact_block"),
    x: z.number().int(),
    y: z.number().int(),
    z: z.number().int(),
    face: z.enum(["up", "down", "north", "south", "east", "west"]).default("up"),
    hand: z.enum(["main", "off"]).default("main"),
    slot: z.number().int().min(0).max(8).optional(),
  }),
  z.object({
    type: z.literal("click_widget"),
    index: z.number().int().nonnegative().optional(),
    label: z.string().min(1).optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    button: z.enum(["left", "right", "middle"]).default("left"),
  }),
  z.object({
    type: z.literal("type_text"),
    text: z.string(),
    widgetIndex: z.number().int().nonnegative().optional(),
    widgetLabel: z.string().min(1).optional(),
    clearFirst: z.boolean().default(false),
    submit: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("press_key"),
    key: z.string().min(1),
    shift: z.boolean().default(false),
    ctrl: z.boolean().default(false),
    alt: z.boolean().default(false),
  }),
  z.object({ type: z.literal("clear_chat") }),
  z.object({
    type: z.literal("camera"),
    x: z.number(),
    y: z.number(),
    z: z.number(),
    yaw: z.number(),
    pitch: z.number(),
    fov: z.number().min(15).max(120).optional(),
    hideHand: z.boolean().default(true),
  }),
  z.object({
    type: z.literal("frame_box"),
    min: Vec3Schema,
    max: Vec3Schema,
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z.number().min(15).max(120).default(48),
    padding: z.number().min(0).max(2).default(0.35),
  }),
  z.object({
    type: z.literal("frame_display"),
    contains: z.string().optional(),
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z.number().min(15).max(120).default(48),
    padding: z.number().min(0).max(2).default(0.45),
    boxRadius: z.number().positive().default(1.2),
  }),
  z.object({ type: z.literal("reset_camera") }),
  z.object({
    type: z.literal("build_studio"),
    preset: z.enum(["pedestal", "plaza", "dark_void"]).default("pedestal"),
    center: Vec3Schema.default({ x: 0, y: -60, z: 3 }),
  }),
] as const;

export const ClipStepSchema = z.discriminatedUnion("type", INTERACTIVE_ACTION_SCHEMAS);
export type ClipStep = z.infer<typeof ClipStepSchema>;

export const RunActionSchema = z.discriminatedUnion("type", [
  ...INTERACTIVE_ACTION_SCHEMAS,
  z.object({
    type: z.literal("record_orbit"),
    name: z.string().min(1),
    center: Vec3Schema.optional(),
    targetDisplay: z.string().optional(),
    radius: z.number().positive().default(4.2),
    heightOffset: z.number().default(0.6),
    startAngleDeg: z.number().default(-45),
    sweepDeg: z.number().default(180),
    frames: z.number().int().min(4).max(180).default(24),
    fps: z.number().int().min(2).max(30).default(12),
    fov: z.number().min(15).max(120).default(48),
    hideHud: z.boolean().default(true),
    format: z.enum(["webp", "gif", "mp4"]).default("webp"),
    maxWidth: z.number().int().min(160).max(1920).default(960),
  }),
  z.object({
    type: z.literal("record_path"),
    name: z.string().min(1),
    keyframes: z.array(CameraKeyframeSchema).min(2),
    lookAt: Vec3Schema.optional(),
    targetDisplay: z.string().optional(),
    frames: z.number().int().min(4).max(240).default(36),
    fps: z.number().int().min(2).max(60).default(15),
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
    hideHud: z.boolean().default(true),
    format: z.enum(["webp", "gif", "mp4"]).default("webp"),
    maxWidth: z.number().int().min(160).max(1920).default(960),
  }),
  z.object({
    type: z.literal("record_clip"),
    name: z.string().min(1),
    actions: z.array(ClipStepSchema).min(1),
    fps: z.number().int().min(2).max(30).default(12),
    format: z.enum(["webp", "gif", "mp4"]).default("webp"),
    maxWidth: z.number().int().min(160).max(1920).default(960),
    hideHud: z.boolean().default(false),
    hideHand: z.boolean().default(false),
    region: z.enum(["full", "gui"]).default("full"),
    leadInFrames: z.number().int().min(0).max(30).default(2),
    holdEndFrames: z.number().int().min(0).max(60).default(6),
    framesPerStep: z.number().int().min(1).max(15).default(2),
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
  mcVersion: string;
  profile: "verify" | "showcase";
  shadersEnabled?: boolean;
  profileWarnings?: string[];
  serverAddress: string | null;
  worldName?: string | null;
  startupSeconds: number | null;
  playerName: string;
  pluginJars: string[];
  modJars: string[];
  serverErrors: string[];
}

export interface StartSessionOptions {
  loader?: SpyglassLoader;
  pluginJars?: string[];
  modJars?: string[];
  mcVersion?: string;
  lensModJar?: string;
  resetWorld?: boolean;
  worldName?: string;
  worldType?: "flat" | "normal";
  opPlayer?: boolean;
  username?: string;
  instanceName?: string;
  profile?: "verify" | "showcase";
  shaders?: boolean;
  resourcePacks?: string[];
  shaderPack?: string;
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

export class SpyglassSessionManager {
  private env: ProvisionLoaderResult | null = null;
  private server: ManagedPaperServer | null = null;
  private client: ManagedMinecraftClient | null = null;
  private loader: SpyglassLoader = "paper";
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
  private lensModJarOverride?: string;
  private instanceNameOverride?: string;

  get isActive(): boolean {
    if (this.loader === "paper") {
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

  private getCapturedErrors(): string[] {
    if (this.loader === "paper" && this.server) {
      return this.server.capturedErrors;
    }
    return this.client?.capturedErrors ?? [];
  }

  private async sendServerCommand(command: string): Promise<void> {
    if (this.loader === "paper" && this.server) {
      this.server.sendCommand(command);
      return;
    }
    await this.client!.rpc.call("server_command", { command });
  }

  getStatus() {
    return {
      active: this.isActive,
      loader: this.loader,
      mcVersion: this.mcVersion,
      profile: this.profile,
      shadersEnabled: this.shadersEnabled,
      serverRunning: this.server?.running ?? false,
      serverAddress: this.server?.address ?? null,
      worldName: this.loader === "paper" ? null : this.worldName,
      clientRunning: this.client?.running ?? false,
      rpcConnected: this.client?.rpc.connected ?? false,
      pluginJars: this.pluginJars,
      modJars: this.modJars,
      resourcePacks: this.resourcePacks,
      shaderPack: this.shaderPackSpec ?? null,
      serverErrorCount: this.getCapturedErrors().length,
    };
  }

  async start(opts: StartSessionOptions): Promise<SessionLifecycleResult> {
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
    this.lensModJarOverride = opts.lensModJar;
    this.instanceNameOverride = opts.instanceName;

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

    if (loader === "paper") {
      this.server = await ManagedPaperServer.create({
        java: this.env.java,
        paperJar: this.env.paper!.jarPath,
        workDir: path.join(this.env.paths.instancesDir, `${instancePrefix}-paper`),
        pluginJars: resolvedPlugins,
        resetWorld: opts.resetWorld,
      });

      this.client = await ManagedMinecraftClient.create({
        paths: this.env.paths,
        java: this.env.java,
        minecraft: this.env.minecraft,
        loader: "fabric",
        fabric: this.env.fabric!,
        lensModJar: lensJar,
        extraModJars: showcaseModJars,
        resourcePacks: resolvedResourcePacks,
        shaderPack: resolvedShaderPackPath,
        username: this.username,
        instanceName: `${instancePrefix}-client`,
      });

      const [serverStart] = await Promise.all([this.server.start(), this.client.start()]);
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
        status: "ready",
        loader,
        mcVersion,
        profile,
        shadersEnabled: shaders && showcaseModJars.length > 0,
        profileWarnings,
        serverAddress: this.server.address,
        startupSeconds: serverStart.startupSeconds ?? null,
        playerName: conn.playerName,
        pluginJars: resolvedPlugins,
        modJars: [],
        serverErrors: this.server.capturedErrors,
      };
    }

    // Fabric or NeoForge singleplayer mod session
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
      username: this.username,
      instanceName: `${instancePrefix}-${clientLoader}`,
    });

    await this.client.start(90_000);
    const sp = await this.client.rpc.call(
      "open_singleplayer",
      {
        worldName: this.worldName,
        flat: this.worldType !== "normal",
        reset: opts.resetWorld ?? true,
        timeoutMs: 60_000,
      },
      65_000,
    );
    await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25_000 }, 30_000);

    return {
      status: "ready",
      loader,
      mcVersion,
      profile,
      shadersEnabled: shaders && showcaseModJars.length > 0,
      profileWarnings,
      serverAddress: null,
      worldName: sp.worldName,
      startupSeconds: Number(((Date.now() - tStart) / 1000).toFixed(2)),
      playerName: sp.playerName,
      pluginJars: [],
      modJars: resolvedMods,
      serverErrors: this.client.capturedErrors,
    };
  }

  async deploy(opts: {
    pluginJars?: string[];
    modJars?: string[];
    resetWorld?: boolean;
    opPlayer?: boolean;
  }): Promise<SessionLifecycleResult> {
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
  }

  async inspect(): Promise<{ state: ClientState; serverErrors: string[]; lintFindings: LintFinding[] }> {
    this.assertReady();
    const state = await this.client!.rpc.call("get_state", {});
    const serverErrors = this.getCapturedErrors();
    const lintFindings = lintClientState(state, serverErrors);
    return { state, serverErrors, lintFindings };
  }

  async runActions(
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

  private async executeInteractiveStep(action: ClipStep): Promise<void> {
    const client = this.client!;
    switch (action.type) {
      case "command":
        await client.rpc.call("send_command", { command: action.command });
        break;
      case "console":
        await this.sendServerCommand(action.command);
        break;
      case "wait":
        await new Promise((r) => setTimeout(r, action.ms));
        break;
      case "wait_ready":
        await client.rpc.call(
          "wait_ready",
          {
            settleFrames: action.settleFrames ?? 3,
            timeoutMs: action.timeoutMs ?? 20_000,
          },
          (action.timeoutMs ?? 20_000) + 5_000,
        );
        break;
      case "wait_for":
        await client.rpc.waitForEvent(action.event, action.timeoutMs, (ev) => {
          if (!action.contains) return true;
          return JSON.stringify(ev.payload).toLowerCase().includes(action.contains.toLowerCase());
        });
        break;
      case "click_slot":
        await client.rpc.call("click_slot", { slot: action.slot, button: action.button });
        break;
      case "hover_slot":
        await client.rpc.call("hover_slot", {
          slot: action.slot,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt,
        });
        break;
      case "clear_hover":
        await client.rpc.call("clear_hover", {});
        break;
      case "close_screen":
        await client.rpc.call("close_screen", {});
        break;
      case "use_item":
        await client.rpc.call("use_item", { hand: action.hand, slot: action.slot });
        break;
      case "interact_block":
        await client.rpc.call("interact_block", {
          x: action.x,
          y: action.y,
          z: action.z,
          face: action.face,
          hand: action.hand,
          slot: action.slot,
        });
        break;
      case "click_widget":
        await client.rpc.call("click_widget", {
          index: action.index,
          label: action.label,
          x: action.x,
          y: action.y,
          button: action.button,
        });
        break;
      case "type_text":
        await client.rpc.call("type_text", {
          text: action.text,
          widgetIndex: action.widgetIndex,
          widgetLabel: action.widgetLabel,
          clearFirst: action.clearFirst,
          submit: action.submit,
        });
        break;
      case "press_key":
        await client.rpc.call("press_key", {
          key: action.key,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt,
        });
        break;
      case "clear_chat":
        await client.rpc.call("clear_chat", {});
        break;
      case "camera":
        await client.rpc.call("set_camera", {
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          fov: action.fov,
          hideHand: action.hideHand,
        });
        break;
      case "frame_box": {
        const pose = computeFramedPose({
          min: action.min,
          max: action.max,
          angle: action.angle,
          fov: action.fov,
          padding: action.padding,
        });
        await client.rpc.call("set_camera", { ...pose, hideHand: true });
        break;
      }
      case "frame_display": {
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
        await client.rpc.call("reset_camera", {});
        break;
      case "build_studio": {
        for (const cmd of buildStudioCommands(action.preset, action.center)) {
          await this.sendServerCommand(cmd);
        }
        await new Promise((r) => setTimeout(r, 350));
        break;
      }
    }
  }

  private async executeRecordPath(
    action: Extract<RunAction, { type: "record_path" }>,
    outDir: string,
  ): Promise<RecordedClip> {
    const client = this.client!;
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

    const frames: Buffer[] = [];
    const total = poses.length;
    for (let i = 0; i < total; i++) {
      const pose = poses[i]!;
      if (action.timeSweep) {
        const t = total > 1 ? i / (total - 1) : 0;
        const tick = Math.round(
          action.timeSweep.startTick + (action.timeSweep.endTick - action.timeSweep.startTick) * t,
        );
        await this.sendServerCommand(`time set ${tick}`);
      }
      await client.rpc.call("set_camera", { ...pose, hideHand: true });
      const shot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: true,
        settleTicks: 1,
      });
      frames.push(Buffer.from(shot.base64, "base64"));
    }

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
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

  private async executeRecordClip(
    action: Extract<RunAction, { type: "record_clip" }>,
    outDir: string,
  ): Promise<RecordedClip> {
    const client = this.client!;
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
        await this.executeInteractiveStep(step);
        for (let i = 0; i < action.framesPerStep; i++) {
          await grabFrame();
        }
      }
    }

    for (let i = 0; i < action.holdEndFrames; i++) {
      await grabFrame();
    }

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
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
    const client = this.client!;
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

    const frames: Buffer[] = [];
    for (const pose of poses) {
      await client.rpc.call("set_camera", { ...pose, hideHand: true });
      const shot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: true,
        settleTicks: 1,
      });
      frames.push(Buffer.from(shot.base64, "base64"));
    }

    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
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

  private async executeCapture(
    action: Extract<RunAction, { type: "capture" }>,
    outDir: string,
  ): Promise<CapturedArtifact> {
    const client = this.client!;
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

  async stop(): Promise<void> {
    await Promise.allSettled([this.client?.stop(), this.server?.stop()]);
    this.client = null;
    this.server = null;
  }

  private assertReady(): void {
    if (!this.isActive) {
      throw new Error("Spyglass session is not active. Call spyglass_session(action='start') first.");
    }
  }
}

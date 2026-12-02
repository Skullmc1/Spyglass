import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";
import { z } from "zod";
import { diffImages, LintCode, LintFinding } from "@spyglass/imaging";
import { DEFAULT_MC_VERSION } from "@spyglass/runtime";
import {
  CapturedArtifact,
  ExtraPlayerConfigSchema,
  RecordedClip,
  RunAction,
  RunActionSchema,
  SpyglassSessionManager,
} from "./session.js";

export const SceneAssertSchema = z.object({
  noServerErrors: z.boolean().default(true),
  noLeakedMiniMessage: z.boolean().default(true),
  noUnparsedPlaceholders: z.boolean().default(true),
  noMissingTextures: z.boolean().default(true),
  expectLintCodes: z.array(z.string()).optional(),
  baseline: z
    .object({
      maxDiffPercent: z.number().min(0).max(100).default(1.0),
      pixelThreshold: z.number().int().min(0).max(255).default(12),
    })
    .optional(),
});

export type SceneAssertConfig = z.infer<typeof SceneAssertSchema>;

export interface SceneConfig {
  name: string;
  op?: boolean;
  actions: RunAction[];
  assert?: SceneAssertConfig;
}

export const SceneSchema: z.ZodType<SceneConfig, z.ZodTypeDef, unknown> = z.object({
  name: z.string().min(1),
  op: z.boolean().optional(),
  actions: z.array(RunActionSchema).min(1),
  assert: SceneAssertSchema.optional(),
});

export interface ShotfileConfig {
  mcVersion: string;
  loader: "paper" | "fabric" | "neoforge";
  mode?: "auto" | "singleplayer" | "server";
  players?: Array<z.output<typeof ExtraPlayerConfigSchema>>;
  profile: "verify" | "showcase";
  shaders: boolean;
  shaderPack?: string;
  resourcePacks: string[];
  plugin?: string;
  extraPlugins: string[];
  mod?: string;
  mods: string[];
  worldName: string;
  worldType: "flat" | "normal";
  worldPath?: string;
  width?: number;
  height?: number;
  username?: string;
  skin?: string;
  skinModel?: "classic" | "slim";
  cape?: string;
  displayName?: string;
  showNameTag?: boolean;
  visible?: boolean;
  outputDir: string;
  baselinesDir: string;
  resetWorld: boolean;
  scenes: SceneConfig[];
}

export const ShotfileSchema: z.ZodType<ShotfileConfig, z.ZodTypeDef, unknown> = z
  .object({
    mcVersion: z.string().default(DEFAULT_MC_VERSION),
    loader: z.enum(["paper", "fabric", "neoforge"]).default("paper"),
    mode: z.enum(["auto", "singleplayer", "server"]).optional(),
    players: z.array(ExtraPlayerConfigSchema).optional(),
    profile: z.enum(["verify", "showcase"]).default("verify"),
    shaders: z.boolean().default(false),
    shaderPack: z.string().min(1).optional(),
    resourcePacks: z.array(z.string()).default([]),
    plugin: z.string().min(1).optional(),
    extraPlugins: z.array(z.string()).default([]),
    mod: z.string().min(1).optional(),
    mods: z.array(z.string()).default([]),
    worldName: z.string().min(1).default("spyglass_test"),
    worldType: z.enum(["flat", "normal"]).default("flat"),
    worldPath: z.string().min(1).optional(),
    width: z.number().int().min(320).max(3840).optional(),
    height: z.number().int().min(240).max(2160).optional(),
    username: z.string().min(1).max(16).optional(),
    skin: z.string().min(1).optional(),
    skinModel: z.enum(["classic", "slim"]).optional(),
    cape: z.string().min(1).optional(),
    displayName: z.string().optional(),
    showNameTag: z.boolean().optional(),
    visible: z.boolean().optional(),
    outputDir: z.string().default(".spyglass/output"),
    baselinesDir: z.string().default(".spyglass/baselines"),
    resetWorld: z.boolean().default(false),
    scenes: z.array(SceneSchema).min(1),
  })
  .superRefine((cfg, ctx) => {
    if (cfg.loader === "paper" && !cfg.plugin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["plugin"],
        message: 'Shotfile with loader "paper" must specify "plugin".',
      });
    }
  });

export interface CaptureBaselineResult {
  captureName: string;
  status: "updated" | "no_baseline" | "passed" | "failed";
  baselinePath: string;
  diffPercent?: number;
  similarity?: number;
  heatmapPath?: string;
}

export interface SceneRunResult {
  name: string;
  passed: boolean;
  elapsedMs: number;
  captures: Omit<CapturedArtifact, "base64" | "overlayBase64" | "cardBase64">[];
  clips: RecordedClip[];
  lintFindings: LintFinding[];
  baselines: CaptureBaselineResult[];
  failures: string[];
}

export interface ShotfileRunResult {
  shotfilePath: string;
  passed: boolean;
  elapsedMs: number;
  scenes: SceneRunResult[];
}

export async function loadShotfile(shotfilePath: string): Promise<{
  config: ShotfileConfig;
  baseDir: string;
  resolvedPath: string;
}> {
  const resolvedPath = path.resolve(shotfilePath);
  const raw = await fsp.readFile(resolvedPath, "utf8");
  const parsed = YAML.parse(raw);
  const config = ShotfileSchema.parse(parsed);
  return { config, baseDir: path.dirname(resolvedPath), resolvedPath };
}

export async function runShotfile(
  shotfilePath: string,
  options?: {
    manager?: SpyglassSessionManager;
    lensModJar?: string;
    updateBaselines?: boolean;
    keepSessionOpen?: boolean;
    onlyScenes?: string[];
    redeploy?: boolean;
    onSceneComplete?: (scene: SceneRunResult) => void;
  },
): Promise<ShotfileRunResult> {
  const tStart = Date.now();
  const { config, baseDir, resolvedPath } = await loadShotfile(shotfilePath);

  const pluginJars =
    config.loader === "paper"
      ? [
          ...(config.plugin ? [path.resolve(baseDir, config.plugin)] : []),
          ...config.extraPlugins.map((p) => path.resolve(baseDir, p)),
        ]
      : [];
  const modJars =
    config.loader !== "paper"
      ? [
          ...(config.mod ? [path.resolve(baseDir, config.mod)] : []),
          ...config.mods.map((m) => path.resolve(baseDir, m)),
        ]
      : [];
  const resourcePacks = config.resourcePacks.map((rp) => path.resolve(baseDir, rp));
  const shaderPack = config.shaderPack
    ? config.shaderPack.startsWith("modrinth:")
      ? config.shaderPack
      : path.resolve(baseDir, config.shaderPack)
    : undefined;
  const outputDir = path.resolve(baseDir, config.outputDir);
  const baselinesDir = path.resolve(baseDir, config.baselinesDir);

  const ownedManager = !options?.manager;
  const manager = options?.manager ?? new SpyglassSessionManager();

  try {
    if (!manager.isActive || manager.activeLoader !== config.loader) {
      await manager.start({
        loader: config.loader,
        mode: config.mode,
        players: config.players,
        pluginJars,
        modJars,
        mcVersion: config.mcVersion,
        profile: config.profile,
        shaders: config.shaders,
        shaderPack,
        resourcePacks,
        lensModJar: options?.lensModJar,
        resetWorld: config.resetWorld,
        worldName: config.worldName,
        worldType: config.worldType,
        worldPath: config.worldPath ? path.resolve(baseDir, config.worldPath) : undefined,
        width: config.width,
        height: config.height,
        username: config.username,
        skin: config.skin,
        skinModel: config.skinModel,
        cape: config.cape,
        displayName: config.displayName,
        showNameTag: config.showNameTag,
        visible: config.visible,
        instanceName: config.profile === "showcase" || shaderPack ? "showcase-shotfile" : "shotfile",
      });
    } else if (options?.redeploy) {
      await manager.deploy({ pluginJars, modJars, resetWorld: config.resetWorld });
    }

    const filterSet = options?.onlyScenes?.length ? new Set(options.onlyScenes) : null;
    const selectedScenes = filterSet
      ? config.scenes.filter((s) => filterSet.has(s.name))
      : config.scenes;

    const sceneResults: SceneRunResult[] = [];
    for (const scene of selectedScenes) {
      const sStart = Date.now();
      const safeScene = scene.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const sceneOutDir = path.join(outputDir, safeScene);
      const sceneBaselineDir = path.join(baselinesDir, safeScene);

      const prefixActions = [];
      if (config.loader === "paper") {
        if (scene.op === true) {
          prefixActions.push({ type: "console" as const, command: `op ${manager.playerUsername}` });
        } else if (scene.op === false) {
          prefixActions.push({ type: "console" as const, command: `deop ${manager.playerUsername}` });
        }
      }

      const batch = await manager.runActions([...prefixActions, ...scene.actions], {
        outputDir: sceneOutDir,
      });

      const failures: string[] = [];
      const rules = scene.assert ?? SceneAssertSchema.parse({});
      const foundCodes = new Set<LintCode>(batch.lintFindings.map((f) => f.code));

      if (rules.expectLintCodes && rules.expectLintCodes.length > 0) {
        for (const expected of rules.expectLintCodes) {
          if (!foundCodes.has(expected as LintCode)) {
            failures.push(`Expected lint code "${expected}" was not triggered`);
          }
        }
      } else {
        if (rules.noServerErrors && foundCodes.has("SERVER_ERROR")) {
          failures.push(`Server errors detected (${batch.serverErrors.length})`);
        }
        if (rules.noLeakedMiniMessage && foundCodes.has("LEAKED_MINIMESSAGE")) {
          failures.push("Leaked raw MiniMessage tag detected");
        }
        if (rules.noUnparsedPlaceholders && foundCodes.has("UNPARSED_PLACEHOLDER")) {
          failures.push("Unparsed PlaceholderAPI token detected");
        }
        if (rules.noMissingTextures && foundCodes.has("MISSING_TEXTURE")) {
          failures.push("Missing texture (magenta/black checkerboard) detected");
        }
      }

      // Golden baseline handling
      const baselines: CaptureBaselineResult[] = [];
      for (const cap of batch.captures) {
        const baselinePath = path.join(sceneBaselineDir, path.basename(cap.path));
        if (options?.updateBaselines) {
          await fsp.mkdir(sceneBaselineDir, { recursive: true });
          await fsp.copyFile(cap.path, baselinePath);
          baselines.push({
            captureName: cap.name,
            status: "updated",
            baselinePath,
          });
        } else if (fs.existsSync(baselinePath)) {
          const baseBuf = await fsp.readFile(baselinePath);
          const actualBuf = Buffer.from(cap.base64, "base64");
          const diff = await diffImages(baseBuf, actualBuf, {
            maxDiffPercent: rules.baseline?.maxDiffPercent ?? 1.0,
            pixelThreshold: rules.baseline?.pixelThreshold ?? 12,
            generateHeatmap: true,
          });
          let heatmapPath: string | undefined;
          if (!diff.passed && diff.heatmapBuffer) {
            heatmapPath = cap.path.replace(/\.png$/i, ".diff.png");
            await fsp.writeFile(heatmapPath, diff.heatmapBuffer);
            failures.push(
              `Visual regression in "${cap.name}": ${diff.diffPercent.toFixed(2)}% pixels changed (max ${rules.baseline?.maxDiffPercent ?? 1.0}%)`,
            );
          }
          baselines.push({
            captureName: cap.name,
            status: diff.passed ? "passed" : "failed",
            baselinePath,
            diffPercent: diff.diffPercent,
            similarity: diff.similarity,
            heatmapPath,
          });
        } else {
          baselines.push({
            captureName: cap.name,
            status: "no_baseline",
            baselinePath,
          });
        }
      }

      const sceneResult: SceneRunResult = {
        name: scene.name,
        passed: failures.length === 0,
        elapsedMs: Date.now() - sStart,
        captures: batch.captures.map(
          ({ base64: _b, overlayBase64: _ob, cardBase64: _cb, ...meta }) => meta,
        ),
        clips: batch.clips,
        lintFindings: batch.lintFindings,
        baselines,
        failures,
      };
      sceneResults.push(sceneResult);
      options?.onSceneComplete?.(sceneResult);
    }

    return {
      shotfilePath: resolvedPath,
      passed: sceneResults.every((s) => s.passed),
      elapsedMs: Date.now() - tStart,
      scenes: sceneResults,
    };
  } finally {
    const shouldKeep = options?.keepSessionOpen ?? !ownedManager;
    if (!shouldKeep) {
      await manager.stop();
    }
  }
}

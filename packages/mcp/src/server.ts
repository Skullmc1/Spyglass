import fsp from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { composeVideo, diffImages, renderComparisonCard } from "@spyglass/imaging";
import { ExtraPlayerConfigSchema, RunActionSchema, SpyglassSessionManager } from "./session.js";
import { runShotfile } from "./shotfile.js";

export function createSpyglassMcpServer(manager = new SpyglassSessionManager()) {
  const server = new McpServer({
    name: "spyglass",
    version: "0.6.0",
  });

  server.tool(
    "spyglass_session",
    "Start, deploy/reload, check status, or stop a local Minecraft (26.3 or 1.21.x) visual verification session (Paper plugins, Fabric mods, or NeoForge mods). Runs invisibly in the background by default (set visible=true to show the window). Always call action='stop' when done; idle sessions also auto-stop after 3 minutes.",
    {
      action: z.enum(["start", "deploy", "reload", "status", "stop"]),
      loader: z
        .enum(["paper", "fabric", "neoforge"])
        .optional()
        .describe("Target loader: 'paper' (default, Paper server + warm Fabric Lens client), 'fabric' (Fabric mod), or 'neoforge' (NeoForge mod)"),
      mode: z
        .enum(["auto", "singleplayer", "server"])
        .optional()
        .describe("Session topology for Fabric/NeoForge: 'auto' (singleplayer solo, dedicated server when players are added), 'singleplayer', or 'server' (real Fabric/NeoForge dedicated server)"),
      players: z
        .array(ExtraPlayerConfigSchema)
        .optional()
        .describe("Optional extra player clients to spawn & connect as separate multi-POV clients (automatically enables dedicated server mode on Paper/Fabric/NeoForge)"),
      pluginJar: z.string().optional().describe("Path to the primary plugin JAR (when loader='paper')"),
      extraPlugins: z.array(z.string()).optional().describe("Optional dependency plugin JAR paths (when loader='paper')"),
      modJar: z.string().optional().describe("Path to the primary mod JAR (when loader='fabric' or 'neoforge')"),
      extraMods: z.array(z.string()).optional().describe("Optional dependency mod JAR paths (when loader='fabric' or 'neoforge')"),
      mcVersion: z.string().optional().describe("Minecraft version (defaults to 26.3)"),
      profile: z.enum(["verify", "showcase"]).optional().describe("Runtime profile ('verify' vanilla fast, or 'showcase')"),
      shaders: z.boolean().optional().describe("Auto-provision Sodium+Iris 26.3 in showcase profile"),
      shaderPack: z
        .string()
        .optional()
        .describe("Optional Iris shaderpack: local .zip/folder path or 'modrinth:<slug>' (e.g. 'modrinth:bsl-shaders')"),
      resourcePacks: z
        .array(z.string())
        .optional()
        .describe("Optional local resource pack .zip or folder paths to mount and enable"),
      resetWorld: z.boolean().optional().describe("Reset the test world before starting"),
      worldName: z.string().optional().describe("Singleplayer world folder name (when loader='fabric' or 'neoforge')"),
      worldType: z.enum(["flat", "normal"]).optional().describe("Singleplayer world generator ('flat' default or 'normal')"),
      worldPath: z.string().optional().describe("Optional local Minecraft world save folder path to copy and load instead of generating an empty flat world"),
      width: z.number().int().min(320).max(3840).optional().describe("Client window width in pixels (default 1280; e.g. 1920 for 1080p trailers)"),
      height: z.number().int().min(240).max(2160).optional().describe("Client window height in pixels (default 720; e.g. 1080 for 1080p trailers)"),
      username: z.string().min(1).max(16).optional().describe("Main player Minecraft username (default 'SpyglassCam')"),
      skin: z.string().min(1).optional().describe("Main player skin: local .png, 'player:<mojangName>', 'url:...', or 'preset:knight|mage|merchant|cyber|royal|explorer'"),
      skinModel: z.enum(["classic", "slim"]).optional().describe("Skin arm model ('classic' Steve or 'slim' Alex)"),
      cape: z.string().min(1).optional().describe("Optional main player cape: local .png, 'url:...', or 'preset:knight|mage|merchant|cyber|royal|explorer'"),
      displayName: z.string().optional().describe("Optional custom nametag override for the main player"),
      showNameTag: z.boolean().optional().describe("Whether to show the main player's nametag"),
      visible: z.boolean().optional().describe("Show the Minecraft window on screen (default false — runs invisibly in the background)"),
      idleTimeoutSec: z
        .number()
        .int()
        .min(0)
        .max(3600)
        .optional()
        .describe("Auto-stop idle session after N seconds of inactivity (default 180; 0 disables)"),
      opPlayer: z.boolean().optional().describe("Whether to op the SpyglassCam test player on Paper (default true)"),
    },
    async (args) => {
      try {
        switch (args.action) {
          case "status":
            return {
              content: [{ type: "text", text: JSON.stringify(manager.getStatus(), null, 2) }],
            };
          case "stop":
            await manager.stop();
            return {
              content: [{ type: "text", text: JSON.stringify({ stopped: true }, null, 2) }],
            };
          case "start": {
            const pluginJars = [
              ...(args.pluginJar ? [args.pluginJar] : []),
              ...(args.extraPlugins ?? []),
            ];
            const modJars = [
              ...(args.modJar ? [args.modJar] : []),
              ...(args.extraMods ?? []),
            ];
            const res = await manager.start({
              loader: args.loader,
              mode: args.mode,
              players: args.players,
              pluginJars,
              modJars,
              mcVersion: args.mcVersion,
              profile: args.profile,
              shaders: args.shaders,
              shaderPack: args.shaderPack,
              resourcePacks: args.resourcePacks,
              resetWorld: args.resetWorld,
              worldName: args.worldName,
              worldType: args.worldType,
              worldPath: args.worldPath,
              width: args.width,
              height: args.height,
              username: args.username,
              skin: args.skin,
              skinModel: args.skinModel,
              cape: args.cape,
              displayName: args.displayName,
              showNameTag: args.showNameTag,
              visible: args.visible,
              idleTimeoutMs: args.idleTimeoutSec !== undefined ? args.idleTimeoutSec * 1000 : undefined,
              opPlayer: args.opPlayer,
            });
            return {
              content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            };
          }
          case "deploy":
          case "reload": {
            const pluginJars =
              args.pluginJar || args.extraPlugins
                ? [...(args.pluginJar ? [args.pluginJar] : []), ...(args.extraPlugins ?? [])]
                : undefined;
            const modJars =
              args.modJar || args.extraMods
                ? [...(args.modJar ? [args.modJar] : []), ...(args.extraMods ?? [])]
                : undefined;
            const res = await manager.deploy({
              pluginJars,
              modJars,
              resetWorld: args.resetWorld,
              opPlayer: args.opPlayer,
            });
            return {
              content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
            };
          }
        }
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_inspect",
    "Inspect current in-game structured telemetry (open GUI slots & lore, scoreboard, bossbars, title, actionbar, recent chat, nearby display entities, lint findings, and server errors) without taking a screenshot. Pass actor='<id>' to inspect an extra player's POV.",
    {
      actor: z.string().optional().describe("Player actor ID or username to inspect (defaults to 'main')"),
    },
    async (args) => {
      try {
        const res = await manager.inspect(args.actor);
        return {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_run",
    "Execute a batched sequence of commands, waits, GUI slot clicks/hovers, and region, slot-overlay, or tooltip contact-sheet captures in a single round-trip. Returns PNG images alongside automated lint findings, structured telemetry, and server errors.",
    {
      actions: z.array(RunActionSchema).min(1),
      outputDir: z.string().optional().describe("Directory to save PNG artifacts (default .spyglass/output)"),
    },
    async (args) => {
      try {
        const result = await manager.runActions(args.actions, { outputDir: args.outputDir });
        const content: Array<
          | { type: "text"; text: string }
          | { type: "image"; data: string; mimeType: "image/png" }
        > = [];

        for (const cap of result.captures) {
          content.push({
            type: "image",
            data: cap.base64,
            mimeType: "image/png",
          });
          if (cap.overlayBase64) {
            content.push({
              type: "image",
              data: cap.overlayBase64,
              mimeType: "image/png",
            });
          }
          if (cap.cardBase64) {
            content.push({
              type: "image",
              data: cap.cardBase64,
              mimeType: "image/png",
            });
          }
        }

        const summary = {
          stepsExecuted: result.stepsExecuted,
          captures: result.captures.map(
            ({ base64: _b, overlayBase64: _ob, cardBase64: _cb, ...meta }) => meta,
          ),
          clips: result.clips,
          lintFindings: result.lintFindings,
          serverErrors: result.serverErrors,
          state: result.state,
        };
        content.push({
          type: "text",
          text: JSON.stringify(summary, null, 2),
        });

        return { content };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_diff",
    "Compare a baseline PNG against an actual PNG, returning diff percentage, similarity score, and a 3-panel Baseline | Actual | Diff Heatmap image.",
    {
      baselinePath: z.string().min(1),
      actualPath: z.string().min(1),
      maxDiffPercent: z.number().min(0).max(100).optional(),
      pixelThreshold: z.number().int().min(0).max(255).optional(),
      heatmapOutPath: z.string().optional(),
    },
    async (args) => {
      try {
        const [baseBuf, actualBuf] = await Promise.all([
          fsp.readFile(path.resolve(args.baselinePath)),
          fsp.readFile(path.resolve(args.actualPath)),
        ]);
        const diff = await diffImages(baseBuf, actualBuf, {
          maxDiffPercent: args.maxDiffPercent,
          pixelThreshold: args.pixelThreshold,
          generateHeatmap: true,
        });

        if (args.heatmapOutPath && diff.heatmapBuffer) {
          const out = path.resolve(args.heatmapOutPath);
          await fsp.mkdir(path.dirname(out), { recursive: true });
          await fsp.writeFile(out, diff.heatmapBuffer);
        }

        const content: Array<
          | { type: "text"; text: string }
          | { type: "image"; data: string; mimeType: "image/png" }
        > = [];
        if (diff.heatmapBuffer) {
          content.push({
            type: "image",
            data: diff.heatmapBuffer.toString("base64"),
            mimeType: "image/png",
          });
        }
        const { heatmapBuffer: _hb, ...stats } = diff;
        content.push({ type: "text", text: JSON.stringify(stats, null, 2) });
        return { content };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_run_shotfile",
    "Execute a declarative spyglass.yaml shotfile (all scenes, lint assertions, and golden baseline visual diffs). Reuses an active warm session if one is already running, or starts and automatically stops a temporary background session when finished.",
    {
      shotfilePath: z.string().min(1),
      updateBaselines: z.boolean().optional(),
      onlyScenes: z.array(z.string()).optional(),
      redeploy: z.boolean().optional(),
      keepSessionOpen: z
        .boolean()
        .optional()
        .describe("Keep the session running after the shotfile finishes (defaults to true only if a session was already active beforehand)"),
    },
    async (args) => {
      try {
        const hadActiveSession = manager.isActive;
        const res = await runShotfile(args.shotfilePath, {
          manager,
          updateBaselines: args.updateBaselines,
          keepSessionOpen: args.keepSessionOpen ?? hadActiveSession,
          onlyScenes: args.onlyScenes,
          redeploy: args.redeploy,
        });
        return {
          isError: !res.passed,
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_showcase",
    "Generate marketing-ready assets from the active session: a GUI marketing card (with blurred backdrop & title), a framed freecam hero shot on a studio pedestal, or a smooth orbital turntable WebP/GIF/MP4.",
    {
      kind: z.enum(["gui_card", "hero_shot", "orbit_clip"]),
      name: z.string().min(1),
      outputDir: z.string().optional(),
      command: z.string().optional().describe("Optional command to open GUI or spawn showcase feature first"),
      title: z.string().optional(),
      subtitle: z.string().optional(),
      backdrop: z.enum(["blurred_world", "dark_studio", "gradient_slate", "transparent"]).optional(),
      studioPreset: z.enum(["pedestal", "plaza", "dark_void"]).optional(),
      targetDisplay: z.string().optional(),
      fov: z.number().min(15).max(120).optional(),
      format: z.enum(["webp", "gif", "mp4"]).optional(),
      frames: z.number().int().min(4).max(120).optional(),
      fps: z.number().int().min(2).max(30).optional(),
    },
    async (args) => {
      try {
        const actions: z.input<typeof RunActionSchema>[] = [];
        if (args.studioPreset) {
          actions.push({ type: "build_studio", preset: args.studioPreset });
        }
        if (args.command) {
          actions.push({ type: "command", command: args.command });
          actions.push({ type: "wait", ms: 500 });
        }

        if (args.kind === "gui_card") {
          actions.push({
            type: "capture",
            name: args.name,
            region: "gui",
            padding: 0,
            showcaseCard: {
              backdrop: args.backdrop ?? "blurred_world",
              title: args.title,
              subtitle: args.subtitle,
            },
          });
        } else if (args.kind === "hero_shot") {
          actions.push({
            type: "frame_display",
            contains: args.targetDisplay,
            angle: "three_quarter",
            fov: args.fov ?? 48,
          });
          actions.push({
            type: "capture",
            name: args.name,
            region: "full",
            hideHud: true,
            hideHand: true,
          });
          actions.push({ type: "reset_camera" });
        } else {
          actions.push({
            type: "record_orbit",
            name: args.name,
            targetDisplay: args.targetDisplay,
            fov: args.fov ?? 48,
            format: args.format ?? "webp",
            frames: args.frames ?? 24,
            fps: args.fps ?? 12,
            hideHud: true,
          });
          actions.push({ type: "reset_camera" });
        }

        const res = await manager.runActions(actions as never, { outputDir: args.outputDir });
        const content: Array<
          | { type: "text"; text: string }
          | { type: "image"; data: string; mimeType: "image/png" }
        > = [];
        for (const cap of res.captures) {
          const imgB64 = cap.cardBase64 ?? cap.base64;
          content.push({ type: "image", data: imgB64, mimeType: "image/png" });
        }
        content.push({
          type: "text",
          text: JSON.stringify(
            {
              captures: res.captures.map(({ base64: _b, overlayBase64: _o, cardBase64: _c, ...m }) => m),
              clips: res.clips,
              serverErrors: res.serverErrors,
            },
            null,
            2,
          ),
        });
        return { content };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_compare",
    "Render a publication-ready split-screen or side-by-side comparison showcase card from any two PNG files (e.g. Vanilla vs Shaders, Before vs After, Default vs VIP Rank).",
    {
      leftPath: z.string().min(1).describe("Path to the left / 'Before' PNG"),
      rightPath: z.string().min(1).describe("Path to the right / 'After' PNG"),
      outputPath: z.string().min(1).describe("Destination path for the rendered comparison PNG"),
      mode: z.enum(["split", "side_by_side"]).optional().describe("Layout mode ('split' default or 'side_by_side')"),
      splitRatio: z.number().min(0.1).max(0.9).optional().describe("Divider position for split mode (default 0.5)"),
      leftLabel: z.string().optional().describe("Pill badge label for left image (default 'Before')"),
      rightLabel: z.string().optional().describe("Pill badge label for right image (default 'After')"),
      title: z.string().optional(),
      subtitle: z.string().optional(),
      backdrop: z.enum(["dark_studio", "gradient_slate", "transparent"]).optional(),
      maxWidth: z.number().int().min(320).max(3840).optional(),
    },
    async (args) => {
      try {
        const [leftBuf, rightBuf] = await Promise.all([
          fsp.readFile(path.resolve(args.leftPath)),
          fsp.readFile(path.resolve(args.rightPath)),
        ]);
        const card = await renderComparisonCard(leftBuf, rightBuf, {
          mode: args.mode,
          splitRatio: args.splitRatio,
          leftLabel: args.leftLabel,
          rightLabel: args.rightLabel,
          title: args.title,
          subtitle: args.subtitle,
          backdrop: args.backdrop,
          maxWidth: args.maxWidth,
        });
        const out = path.resolve(args.outputPath);
        await fsp.mkdir(path.dirname(out), { recursive: true });
        await fsp.writeFile(out, card.buffer);

        return {
          content: [
            { type: "image", data: card.buffer.toString("base64"), mimeType: "image/png" },
            {
              type: "text",
              text: JSON.stringify(
                { outputPath: out, width: card.width, height: card.height, mode: card.mode },
                null,
                2,
              ),
            },
          ],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  server.tool(
    "spyglass_compose",
    "Stitch multiple Spyglass video clips (MP4/WebP/GIF) into a single polished trailer with crossfades, intro/outro title cards, per-shot lower-third captions, speed ramps, and optional background music.",
    {
      segments: z
        .array(
          z.object({
            inputPath: z.string().min(1),
            title: z.string().optional(),
            subtitle: z.string().optional(),
            badge: z.string().optional(),
            speed: z.number().min(0.1).max(8).optional(),
            trimStartSec: z.number().min(0).optional(),
            trimEndSec: z.number().min(0).optional(),
            transition: z
              .enum(["fade", "fadeblack", "dissolve", "wipeleft", "wiperight", "slideleft", "smoothleft", "circleopen", "cut"])
              .optional(),
            transitionDurationSec: z.number().min(0.1).max(2.5).optional(),
          }),
        )
        .min(1),
      outputPath: z.string().min(1),
      format: z.enum(["mp4", "webp", "gif"]).optional(),
      width: z.number().int().min(160).max(3840).optional(),
      height: z.number().int().min(120).max(2160).optional(),
      fps: z.number().int().min(2).max(60).optional(),
      transition: z
        .enum(["fade", "fadeblack", "dissolve", "wipeleft", "wiperight", "slideleft", "smoothleft", "circleopen", "cut"])
        .optional(),
      transitionDurationSec: z.number().min(0.1).max(2.5).optional(),
      intro: z
        .object({
          title: z.string().min(1),
          subtitle: z.string().optional(),
          badge: z.string().optional(),
          metaLeft: z.string().optional(),
          metaRight: z.string().optional(),
          durationSec: z.number().min(0.5).max(15).optional(),
          backdrop: z.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
          backgroundImage: z.string().optional(),
        })
        .optional(),
      outro: z
        .object({
          title: z.string().min(1),
          subtitle: z.string().optional(),
          badge: z.string().optional(),
          metaLeft: z.string().optional(),
          metaRight: z.string().optional(),
          durationSec: z.number().min(0.5).max(15).optional(),
          backdrop: z.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
          backgroundImage: z.string().optional(),
        })
        .optional(),
      audioPath: z.string().optional(),
      audioVolume: z.number().min(0).max(2).optional(),
      audioFadeSec: z.number().min(0.1).max(10).optional(),
    },
    async (args) => {
      try {
        const res = await composeVideo({
          segments: args.segments,
          outputPath: args.outputPath,
          format: args.format,
          width: args.width,
          height: args.height,
          fps: args.fps,
          transition: args.transition,
          transitionDurationSec: args.transitionDurationSec,
          intro: args.intro,
          outro: args.outro,
          audioPath: args.audioPath,
          audioVolume: args.audioVolume,
          audioFadeSec: args.audioFadeSec,
        });
        return {
          content: [{ type: "text", text: JSON.stringify(res, null, 2) }],
        };
      } catch (err) {
        return {
          isError: true,
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
        };
      }
    },
  );

  return { server, manager };
}

export async function runStdioMcpServer(): Promise<void> {
  const { server, manager } = createSpyglassMcpServer();
  let shuttingDown = false;

  const cleanup = async (exitCode = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const hardExit = setTimeout(() => {
      manager.forceKillSync();
      process.exit(exitCode);
    }, 6_000);
    hardExit.unref();
    try {
      await manager.stop();
    } catch {
      manager.forceKillSync();
    } finally {
      clearTimeout(hardExit);
      process.exit(exitCode);
    }
  };

  process.once("SIGINT", () => void cleanup(0));
  process.once("SIGTERM", () => void cleanup(0));
  process.once("SIGHUP", () => void cleanup(0));
  process.once("beforeExit", () => void cleanup(0));
  process.once("exit", () => {
    manager.forceKillSync();
  });
  process.stdin.once("end", () => void cleanup(0));
  process.stdin.once("close", () => void cleanup(0));

  const transport = new StdioServerTransport();
  transport.onclose = () => {
    void cleanup(0);
  };
  server.server.onclose = () => {
    void cleanup(0);
  };
  await server.connect(transport);
}

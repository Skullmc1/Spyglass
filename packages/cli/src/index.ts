#!/usr/bin/env node
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { diffImages } from "@spyglass/imaging";
import {
  loadShotfile,
  runShotfile,
  runStdioMcpServer,
  SceneRunResult,
  SpyglassSessionManager,
} from "@spyglass/mcp";
import {
  DEFAULT_MC_VERSION,
  ManagedMinecraftClient,
  provisionAll,
  runDoctor,
} from "@spyglass/runtime";
import { ManagedPaperServer } from "@spyglass/server";

function parseFlag(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function getCallerCwd(): string {
  return process.env.INIT_CWD ?? process.cwd();
}

function printSceneSummary(scene: SceneRunResult): void {
  const icon = scene.passed ? "PASS" : "FAIL";
  console.log(`\n[${icon}] ${scene.name} (${(scene.elapsedMs / 1000).toFixed(1)}s)`);
  for (const cap of scene.captures) {
    const extras = [cap.overlayPath ? "overlay" : "", cap.cardPath ? "card" : ""].filter(Boolean).join(" + ");
    console.log(`  capture: ${cap.name} (${cap.width}x${cap.height}, ${cap.region}${extras ? ` + ${extras}` : ""}) -> ${cap.path}`);
    if (cap.cardPath) {
      console.log(`    card:  ${cap.cardPath}`);
    }
  }
  for (const clip of scene.clips) {
    console.log(`  clip:    ${clip.name} (${clip.format}, ${clip.frameCount}f @ ${clip.fps}fps, ${(clip.sizeBytes / 1024).toFixed(1)} KB) -> ${clip.path}`);
  }
  for (const b of scene.baselines) {
    if (b.status === "updated") {
      console.log(`  baseline: ${b.captureName} UPDATED -> ${b.baselinePath}`);
    } else if (b.status === "passed" || b.status === "failed") {
      console.log(
        `  baseline: ${b.captureName} ${b.status.toUpperCase()} (diff=${b.diffPercent?.toFixed(2)}%, sim=${((b.similarity ?? 1) * 100).toFixed(2)}%)${b.heatmapPath ? ` -> ${b.heatmapPath}` : ""}`,
      );
    }
  }
  if (scene.lintFindings.length > 0) {
    console.log(`  lint (${scene.lintFindings.length}):`);
    for (const f of scene.lintFindings) {
      console.log(`    - [${f.code}] ${f.surface}: ${f.message}`);
    }
  }
  if (scene.failures.length > 0) {
    console.error(`  failures:`);
    for (const fail of scene.failures) console.error(`    ! ${fail}`);
  }
}

async function cmdDoctor(args: string[]): Promise<void> {
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const shouldProvision = args.includes("--provision");

  if (shouldProvision) {
    console.log(`Provisioning Spyglass runtime for Minecraft ${mcVersion}...`);
    const res = await provisionAll({
      mcVersion,
      onProgress: (p) => {
        if (p.stage === "assets" || p.stage === "libraries") {
          process.stdout.write(`\r  [${p.stage}] ${p.completed}/${p.total}   `);
          if (p.completed === p.total) process.stdout.write("\n");
        } else if (p.completed === p.total) {
          console.log(`  [${p.stage}] ready`);
        }
      },
    });
    console.log(
      `Provisioned:\n  Java:       ${res.java.rawVersion} (${res.java.executable})\n  Minecraft:  ${res.minecraft.version}\n  Fabric:     loader ${res.fabric.loaderVersion}, api ${res.fabric.fabricApiVersion}\n  Paper:      ${res.paper.mcVersion} build #${res.paper.build}`,
    );
    return;
  }

  const report = await runDoctor({ mcVersion });
  console.log(`Spyglass Doctor (MC ${report.mcVersion})`);
  console.log(`  OS:           ${report.platform}/${report.arch}`);
  console.log(`  Node:         ${report.nodeVersion}`);
  console.log(`  Cache Root:   ${report.cacheRoot}`);
  console.log(
    `  Java 25+:     ${
      report.java
        ? `OK (${report.java.rawVersion} via ${report.java.source}: ${report.java.executable})`
        : "MISSING"
    }`,
  );
  console.log(`  Cached MC:    ${report.cached.minecraftClientJar ? "yes" : "no"}`);
  console.log(`  Cached API:   ${report.cached.fabricApi ? "yes" : "no"}`);
  console.log(`  Cached Paper: ${report.cached.paperServerJar ? "yes" : "no"}`);

  if (report.issues.length > 0) {
    console.error("\nIssues:");
    for (const issue of report.issues) console.error(`  - ${issue}`);
    process.exitCode = 1;
  } else if (
    !report.cached.minecraftClientJar ||
    !report.cached.fabricApi ||
    !report.cached.paperServerJar
  ) {
    console.log("\nTip: run `spyglass doctor --provision` to pre-download MC 26.3, Fabric, and Paper.");
  }
}

async function cmdInit(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const target = path.resolve(cwd, parseFlag(args, "--out") ?? "spyglass.yaml");
  if (fs.existsSync(target) && !args.includes("--force")) {
    throw new Error(`${target} already exists. Pass --force to overwrite.`);
  }

  // Try to detect a Gradle/Maven plugin JAR automatically
  let detectedPlugin = "build/libs/my-plugin-1.0.0.jar";
  for (const dir of ["build/libs", "target"]) {
    const absDir = path.join(cwd, dir);
    if (!fs.existsSync(absDir)) continue;
    const jar = fs
      .readdirSync(absDir)
      .find((f) => f.endsWith(".jar") && !f.endsWith("-sources.jar") && !f.endsWith("-javadoc.jar"));
    if (jar) {
      detectedPlugin = `${dir}/${jar}`;
      break;
    }
  }

  const template = `mcVersion: "26.3"
plugin: "${detectedPlugin}"
outputDir: ".spyglass/output"
baselinesDir: ".spyglass/baselines"

scenes:
  - name: main_menu
    op: true
    actions:
      - type: console
        command: "time set noon"
      - type: command
        command: "/menu"
      - type: wait
        ms: 500
      - type: capture
        name: menu_gui
        region: gui
        overlay: slot_indices
      - type: capture
        name: menu_tooltips
        region: gui
        hoverSlots: [11, 13, 15]
    assert:
      noServerErrors: true
      noLeakedMiniMessage: true
      noUnparsedPlaceholders: true
      noMissingTextures: true
      baseline:
        maxDiffPercent: 1.0
`;

  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, template, "utf8");
  console.log(`Created Spyglass shotfile -> ${target}`);
  console.log(`Run it with: spyglass run ${path.relative(cwd, target)}`);
}

async function cmdRun(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path.resolve(cwd, positional);
  const updateBaselines = args.includes("--update-baselines");
  const sceneFilter = parseFlag(args, "--scene");
  const lensFlag = parseFlag(args, "--lens");

  console.log(`Running Spyglass shotfile: ${shotfilePath}${updateBaselines ? " (updating baselines)" : ""}`);
  const result = await runShotfile(shotfilePath, {
    updateBaselines,
    onlyScenes: sceneFilter ? sceneFilter.split(",").map((s) => s.trim()) : undefined,
    lensModJar: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
    onSceneComplete: printSceneSummary,
  });

  const passedCount = result.scenes.filter((s) => s.passed).length;
  console.log(
    `\nSummary: ${passedCount}/${result.scenes.length} scenes passed in ${(result.elapsedMs / 1000).toFixed(1)}s`,
  );
  if (!result.passed) {
    process.exitCode = 1;
  }
}

async function cmdWatch(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path.resolve(cwd, positional);
  const { config, baseDir } = await loadShotfile(shotfilePath);
  const pluginPath = path.resolve(baseDir, config.plugin);
  const lensFlag = parseFlag(args, "--lens");

  const manager = new SpyglassSessionManager();
  let running = false;
  let queued = false;
  let debounceTimer: NodeJS.Timeout | null = null;

  const execute = async (redeploy: boolean) => {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      console.log(`\n[watch] ${redeploy ? "Plugin rebuilt — redeploying & re-running" : "Starting initial run"}...`);
      const res = await runShotfile(shotfilePath, {
        manager,
        redeploy,
        keepSessionOpen: true,
        lensModJar: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
        onSceneComplete: printSceneSummary,
      });
      console.log(`[watch] ${res.passed ? "ALL PASSED" : "FAILURES DETECTED"} — watching ${pluginPath} (Ctrl+C to stop)`);
    } catch (err) {
      console.error(`[watch] Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
      if (queued) {
        queued = false;
        void execute(true);
      }
    }
  };

  await execute(false);

  const watchDir = path.dirname(pluginPath);
  const targetFile = path.basename(pluginPath);
  const watcher = fs.watch(watchDir, (_ev, filename) => {
    if (filename && filename.toString() !== targetFile) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void execute(true), 600);
  });

  await new Promise<void>((resolve) => {
    const shutdown = async () => {
      watcher.close();
      await manager.stop();
      resolve();
    };
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
  });
}

async function cmdDiff(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional = args.filter((a) => !a.startsWith("-"));
  if (positional.length < 2) {
    throw new Error("Usage: spyglass diff <baseline.png> <actual.png> [--out diff.png] [--max 0.5]");
  }
  const basePath = path.resolve(cwd, positional[0]!);
  const actualPath = path.resolve(cwd, positional[1]!);
  const outFlag = parseFlag(args, "--out");
  const maxFlag = parseFlag(args, "--max");

  const [baseBuf, actualBuf] = await Promise.all([fsp.readFile(basePath), fsp.readFile(actualPath)]);
  const diff = await diffImages(baseBuf, actualBuf, {
    maxDiffPercent: maxFlag ? Number.parseFloat(maxFlag) : 0.5,
    generateHeatmap: Boolean(outFlag),
  });

  if (outFlag && diff.heatmapBuffer) {
    const outPath = path.resolve(cwd, outFlag);
    await fsp.mkdir(path.dirname(outPath), { recursive: true });
    await fsp.writeFile(outPath, diff.heatmapBuffer);
    console.log(`Saved diff heatmap -> ${outPath}`);
  }

  console.log(
    `Diff: ${diff.passed ? "PASS" : "FAIL"} | changed=${diff.diffPercent.toFixed(3)}% (${diff.diffPixels}/${diff.totalPixels} px) | similarity=${(diff.similarity * 100).toFixed(2)}%`,
  );
  if (!diff.passed) {
    process.exitCode = 1;
  }
}

async function cmdSmoke(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensJar = path.resolve(
    cwd,
    parseFlag(args, "--lens") ?? "mods/lens/build/libs/spyglass-lens-0.1.0.jar",
  );
  const pluginJar = path.resolve(
    cwd,
    parseFlag(args, "--plugin") ?? "fixtures/demo-plugin/build/libs/spyglass-demo-plugin-0.1.0.jar",
  );
  const outDir = path.resolve(cwd, parseFlag(args, "--out") ?? ".spyglass/smoke");
  const testReconnect = !args.includes("--no-reconnect");

  await fsp.access(lensJar);
  await fsp.access(pluginJar);
  await fsp.mkdir(outDir, { recursive: true });

  const env = await provisionAll({ mcVersion });
  const server = await ManagedPaperServer.create({
    java: env.java,
    paperJar: env.paper.jarPath,
    workDir: path.join(env.paths.instancesDir, "smoke-paper"),
    pluginJars: [pluginJar],
  });
  const client = await ManagedMinecraftClient.create({
    paths: env.paths,
    java: env.java,
    minecraft: env.minecraft,
    fabric: env.fabric,
    lensModJar: lensJar,
    instanceName: "smoke-client",
  });

  try {
    await Promise.all([server.start(), client.start()]);
    await client.rpc.call("connect", { host: "127.0.0.1", port: server.port, timeoutMs: 30_000 }, 35_000);
    server.sendCommand("op SpyglassCam");
    await client.rpc.call("wait_ready", { settleFrames: 5, timeoutMs: 20_000 }, 25_000);
    await client.rpc.call("send_command", { command: "/spyglassdemo shop" });
    await new Promise((r) => setTimeout(r, 800));
    const shot = await client.rpc.call("capture", {});
    await fsp.writeFile(path.join(outDir, "shop.png"), Buffer.from(shot.base64, "base64"));

    if (testReconnect) {
      await client.rpc.call("disconnect", {});
      await server.restart([pluginJar]);
      await client.rpc.call("connect", { host: "127.0.0.1", port: server.port, timeoutMs: 30_000 }, 35_000);
    }
    console.log(`M0 smoke test PASSED (server errors: ${server.capturedErrors.length})`);
  } finally {
    await Promise.allSettled([client.stop(), server.stop()]);
  }
}

async function cmdSmokeM1(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensJar = path.resolve(
    cwd,
    parseFlag(args, "--lens") ?? "mods/lens/build/libs/spyglass-lens-0.1.0.jar",
  );
  const pluginJar = path.resolve(
    cwd,
    parseFlag(args, "--plugin") ?? "fixtures/demo-plugin/build/libs/spyglass-demo-plugin-0.1.0.jar",
  );
  const outDir = path.resolve(cwd, parseFlag(args, "--out") ?? ".spyglass/smoke-m1");

  const manager = new SpyglassSessionManager();
  try {
    await manager.start({
      pluginJars: [pluginJar],
      mcVersion,
      lensModJar: lensJar,
      instanceName: "smoke-m1",
    });
    const shopBatch = await manager.runActions(
      [
        { type: "console", command: "time set noon" },
        { type: "command", command: "/spyglassdemo shop" },
        { type: "wait", ms: 500 },
        { type: "capture", name: "shop_gui", region: "gui", padding: 16, hideHud: false, overlay: "slot_indices", checkMissingTextures: true },
        { type: "capture", name: "shop_tooltips", region: "gui", hoverSlots: [11, 13, 15], hideHud: false, overlay: "none", checkMissingTextures: true },
      ],
      { outputDir: outDir },
    );
    await manager.runActions(
      [
        { type: "click_slot", slot: 11, button: "left" },
        { type: "wait", ms: 600 },
        { type: "capture", name: "purchase_feedback", region: "full", hideHud: false, overlay: "none", checkMissingTextures: true },
        { type: "console", command: "title SpyglassCam clear" },
        { type: "command", command: "/spyglassdemo scoreboard" },
        { type: "command", command: "/spyglassdemo hologram" },
        { type: "wait", ms: 700 },
        { type: "capture", name: "world_hologram_scoreboard", region: "full", hideHud: false, overlay: "none", checkMissingTextures: true },
      ],
      { outputDir: outDir },
    );
    console.log(`M1 smoke test PASSED (captures=${shopBatch.captures.length + 2}, lint=${shopBatch.lintFindings.length})`);
  } finally {
    await manager.stop();
  }
}

async function main(): Promise<void> {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "doctor":
      await cmdDoctor(args);
      break;
    case "init":
      await cmdInit(args);
      break;
    case "run":
      await cmdRun(args);
      break;
    case "watch":
      await cmdWatch(args);
      break;
    case "diff":
      await cmdDiff(args);
      break;
    case "smoke":
      await cmdSmoke(args);
      break;
    case "smoke-m1":
      await cmdSmokeM1(args);
      break;
    case "mcp":
      await runStdioMcpServer();
      break;
    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(`spyglass <command>

Commands:
  doctor   [--mc 26.3] [--provision]             Check toolchain & provision MC 26.3 / Fabric / Paper
  init     [--out spyglass.yaml] [--force]       Scaffold a starter spyglass.yaml shotfile
  run      <shotfile.yaml> [--update-baselines]  Run declarative scenes, linters, and visual diffs
  watch    <shotfile.yaml>                       Keep warm client alive and re-run on plugin rebuild
  diff     <base.png> <actual.png> [--out p.png] Compare two screenshots and emit a diff heatmap
  mcp                                            Start Spyglass MCP server over stdio
  smoke / smoke-m1                               Run built-in end-to-end verification tests`);
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

#!/usr/bin/env node
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { composeVideo, diffImages, renderComparisonCard, TrailerTransition } from "@spyglass/imaging";
import {
  loadShotfile,
  runShotfile,
  runStdioMcpServer,
  SceneRunResult,
  SpyglassSessionManager,
} from "@spyglass/mcp";
import {
  DEFAULT_MC_VERSION,
  ensureLensJar,
  getRequiredJavaMajor,
  getSpyglassPaths,
  ManagedMinecraftClient,
  provisionAll,
  provisionForLoader,
  runDoctor,
  SpyglassLoader,
  stopAllTrackedProcesses,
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
  const loaderFlag = parseFlag(args, "--loader") ?? "all";

  if (shouldProvision) {
    console.log(`Provisioning Spyglass runtime for Minecraft ${mcVersion} (loader=${loaderFlag})...`);
    const onProgress = (p: { stage: string; completed: number; total: number }) => {
      if (p.stage === "assets" || p.stage === "libraries") {
        process.stdout.write(`\r  [${p.stage}] ${p.completed}/${p.total}   `);
        if (p.completed === p.total) process.stdout.write("\n");
      } else if (p.completed === p.total) {
        console.log(`  [${p.stage}] ready`);
      }
    };

    if (loaderFlag === "paper" || loaderFlag === "fabric" || loaderFlag === "neoforge") {
      const res = await provisionForLoader(loaderFlag, { mcVersion, onProgress });
      const clientLoader = loaderFlag === "neoforge" ? "neoforge" : "fabric";
      let lensStatus = "unavailable";
      try {
        const lens = await ensureLensJar(res.paths, clientLoader, mcVersion);
        lensStatus = `${lens.source}${lens.releaseTag ? ` (${lens.releaseTag})` : ""} -> ${lens.jarPath}`;
      } catch (err) {
        lensStatus = `pending (${err instanceof Error ? err.message : String(err)})`;
      }
      console.log(`Provisioned (${loaderFlag}):`);
      console.log(`  Java:       ${res.java.rawVersion} (${res.java.executable})`);
      console.log(`  Minecraft:  ${res.minecraft.version}`);
      if (res.fabric) console.log(`  Fabric:     loader ${res.fabric.loaderVersion}, api ${res.fabric.fabricApiVersion}`);
      if (res.neoforge) console.log(`  NeoForge:   ${res.neoforge.neoForgeVersion}`);
      if (res.paper) console.log(`  Paper:      ${res.paper.mcVersion} build #${res.paper.build}`);
      console.log(`  Lens Mod:   ${lensStatus}`);
      return;
    }

    const res = await provisionAll({
      mcVersion,
      includeNeoForge: loaderFlag === "all",
      onProgress,
    });
    const lensSummary: string[] = [];
    for (const cl of (loaderFlag === "all" ? (["fabric", "neoforge"] as const) : (["fabric"] as const))) {
      try {
        const lens = await ensureLensJar(res.paths, cl, mcVersion);
        lensSummary.push(`${cl}=${lens.source}${lens.releaseTag ? `(${lens.releaseTag})` : ""}`);
      } catch {
        lensSummary.push(`${cl}=missing`);
      }
    }
    console.log(
      `Provisioned:\n  Java:       ${res.java.rawVersion} (${res.java.executable})\n  Minecraft:  ${res.minecraft.version}\n  Fabric:     loader ${res.fabric.loaderVersion}, api ${res.fabric.fabricApiVersion}${res.neoforge ? `\n  NeoForge:   ${res.neoforge.neoForgeVersion}` : ""}\n  Paper:      ${res.paper.mcVersion} build #${res.paper.build}\n  Lens Mods:  ${lensSummary.join(", ")}`,
    );
    return;
  }

  const report = await runDoctor({ mcVersion });
  console.log(`Spyglass Doctor (MC ${report.mcVersion})`);
  console.log(`  OS:              ${report.platform}/${report.arch}`);
  console.log(`  Node:            ${report.nodeVersion}`);
  console.log(`  Cache Root:      ${report.cacheRoot}`);
  console.log(
    `  Java ${getRequiredJavaMajor(report.mcVersion)}+:        ${
      report.java
        ? `OK (${report.java.rawVersion} via ${report.java.source}: ${report.java.executable})`
        : "MISSING"
    }`,
  );
  console.log(`  Cached MC:       ${report.cached.minecraftClientJar ? "yes" : "no"}`);
  console.log(`  Cached Fabric:   ${report.cached.fabricApi ? "yes" : "no"}`);
  console.log(`  Cached NeoForge: ${report.cached.neoforge ? "yes" : "no"}`);
  console.log(`  Cached Paper:    ${report.cached.paperServerJar ? "yes" : "no"}`);
  console.log(`  Lens (Fabric):   ${report.cached.fabricLens ?? "auto-fetch on first run"}`);
  console.log(`  Lens (NeoForge): ${report.cached.neoforgeLens ?? "auto-fetch on first run"}`);

  if (report.issues.length > 0) {
    console.error("\nIssues:");
    for (const issue of report.issues) console.error(`  - ${issue}`);
    process.exitCode = 1;
  } else if (
    !report.cached.minecraftClientJar ||
    !report.cached.fabricApi ||
    !report.cached.neoforge ||
    !report.cached.paperServerJar
  ) {
    console.log("\nTip: run `spyglass doctor --provision` to pre-download MC 26.3, Fabric, NeoForge, and Paper.");
  }
}

function detectProjectLoader(cwd: string): SpyglassLoader {
  if (fs.existsSync(path.join(cwd, "src/main/resources/META-INF/neoforge.mods.toml"))) {
    return "neoforge";
  }
  if (fs.existsSync(path.join(cwd, "src/main/resources/fabric.mod.json"))) {
    return "fabric";
  }
  return "paper";
}

async function cmdInit(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const target = path.resolve(cwd, parseFlag(args, "--out") ?? "spyglass.yaml");
  if (fs.existsSync(target) && !args.includes("--force")) {
    throw new Error(`${target} already exists. Pass --force to overwrite.`);
  }

  const loaderArg = parseFlag(args, "--loader");
  const loader: SpyglassLoader =
    loaderArg === "paper" || loaderArg === "fabric" || loaderArg === "neoforge"
      ? loaderArg
      : detectProjectLoader(cwd);

  // Try to detect a Gradle/Maven artifact JAR automatically
  let detectedJar =
    loader === "paper" ? "build/libs/my-plugin-1.0.0.jar" : `build/libs/my-${loader}-mod-1.0.0.jar`;
  for (const dir of ["build/libs", "target"]) {
    const absDir = path.join(cwd, dir);
    if (!fs.existsSync(absDir)) continue;
    const jar = fs
      .readdirSync(absDir)
      .find(
        (f) =>
          f.endsWith(".jar") &&
          !f.endsWith("-sources.jar") &&
          !f.endsWith("-javadoc.jar") &&
          !f.endsWith("-dev.jar"),
      );
    if (jar) {
      detectedJar = `${dir}/${jar}`;
      break;
    }
  }

  const template =
    loader === "paper"
      ? `mcVersion: "26.3"
loader: paper
plugin: "${detectedJar}"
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
        padding: 0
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
`
      : `mcVersion: "26.3"
loader: ${loader}
mod: "${detectedJar}"
worldType: flat
resetWorld: true
outputDir: ".spyglass/output"
baselinesDir: ".spyglass/baselines"

scenes:
  - name: mod_showcase
    actions:
      - type: console
        command: "time set noon"
      - type: console
        command: "weather clear"
      - type: build_studio
        preset: pedestal
        center: { x: 0, y: -60, z: 3 }
      - type: clear_chat
      - type: wait
        ms: 500
      - type: frame_box
        min: { x: -3, y: -60, z: 0 }
        max: { x: 3, y: -57, z: 6 }
        angle: three_quarter
        fov: 48
      - type: capture
        name: hero_pedestal
        region: full
        hideHud: true
        hideHand: true
      - type: reset_camera
    assert:
      noServerErrors: true
      noMissingTextures: true
      baseline:
        maxDiffPercent: 1.0
`;

  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, template, "utf8");
  console.log(`Created Spyglass ${loader} shotfile -> ${target}`);
  console.log(`Run it with: spyglass run ${path.relative(cwd, target)}`);
}

async function cmdRun(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path.resolve(cwd, positional);
  const updateBaselines = args.includes("--update-baselines");
  const sceneFilter = parseFlag(args, "--scene");
  const lensFlag = parseFlag(args, "--lens");
  if (args.includes("--visible")) {
    process.env.SPYGLASS_VISIBLE = "1";
  }

  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  const onSignal = () => {
    manager.forceKillSync();
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  process.once("exit", () => manager.forceKillSync());

  console.log(`Running Spyglass shotfile: ${shotfilePath}${updateBaselines ? " (updating baselines)" : ""}`);
  try {
    const result = await runShotfile(shotfilePath, {
      manager,
      keepSessionOpen: false,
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
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    await manager.stop();
  }
}

async function cmdStop(): Promise<void> {
  const stopped = stopAllTrackedProcesses(getSpyglassPaths());
  if (stopped.length === 0) {
    console.log("No running Spyglass client or server processes found.");
    return;
  }
  for (const proc of stopped) {
    console.log(`Stopped Spyglass ${proc.role} (PID ${proc.pid})`);
  }
}

async function cmdWatch(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path.resolve(cwd, positional);
  const { config, baseDir } = await loadShotfile(shotfilePath);
  const artifactRel =
    config.loader === "paper" ? config.plugin : (config.mod ?? config.mods[0]);
  if (!artifactRel) {
    throw new Error("watch requires a primary plugin or mod JAR path in the shotfile.");
  }
  const artifactPath = path.resolve(baseDir, artifactRel);
  const lensFlag = parseFlag(args, "--lens");

  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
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
      console.log(
        `\n[watch] ${redeploy ? `${config.loader === "paper" ? "Plugin" : "Mod"} rebuilt — redeploying & re-running` : "Starting initial run"}...`,
      );
      const res = await runShotfile(shotfilePath, {
        manager,
        redeploy,
        keepSessionOpen: true,
        lensModJar: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
        onSceneComplete: printSceneSummary,
      });
      console.log(`[watch] ${res.passed ? "ALL PASSED" : "FAILURES DETECTED"} — watching ${artifactPath} (Ctrl+C to stop)`);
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

  const watchDir = path.dirname(artifactPath);
  const targetFile = path.basename(artifactPath);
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

async function cmdCompare(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("-")) {
      if (
        a === "--out" ||
        a === "--mode" ||
        a === "--split" ||
        a === "--left-label" ||
        a === "--right-label" ||
        a === "--title" ||
        a === "--subtitle" ||
        a === "--backdrop" ||
        a === "--max-width"
      ) {
        i++;
      }
      continue;
    }
    positional.push(a);
  }
  if (positional.length < 2) {
    throw new Error(
      'Usage: spyglass compare <left.png> <right.png> --out compare.png [--mode split|side_by_side] [--left-label "Before"] [--right-label "After"] [--title "..."]',
    );
  }
  const leftPath = path.resolve(cwd, positional[0]!);
  const rightPath = path.resolve(cwd, positional[1]!);
  const outPath = path.resolve(cwd, parseFlag(args, "--out") ?? "comparison.png");
  const modeArg = parseFlag(args, "--mode");
  const mode = modeArg === "side_by_side" ? "side_by_side" : "split";
  const splitArg = parseFlag(args, "--split");
  const backdropArg = parseFlag(args, "--backdrop");
  const maxWidthArg = parseFlag(args, "--max-width");

  const [leftBuf, rightBuf] = await Promise.all([fsp.readFile(leftPath), fsp.readFile(rightPath)]);
  const card = await renderComparisonCard(leftBuf, rightBuf, {
    mode,
    splitRatio: splitArg ? Number.parseFloat(splitArg) : undefined,
    leftLabel: parseFlag(args, "--left-label"),
    rightLabel: parseFlag(args, "--right-label"),
    title: parseFlag(args, "--title"),
    subtitle: parseFlag(args, "--subtitle"),
    backdrop:
      backdropArg === "dark_studio" || backdropArg === "transparent"
        ? backdropArg
        : "gradient_slate",
    maxWidth: maxWidthArg ? Number.parseInt(maxWidthArg, 10) : undefined,
  });

  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  await fsp.writeFile(outPath, card.buffer);
  console.log(`Saved ${card.mode} comparison card (${card.width}x${card.height}) -> ${outPath}`);
}

async function cmdCompose(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const valueFlags = new Set([
    "--out",
    "--format",
    "--width",
    "--height",
    "--fps",
    "--transition",
    "--transition-sec",
    "--intro-title",
    "--intro-subtitle",
    "--intro-badge",
    "--outro-title",
    "--outro-subtitle",
    "--audio",
    "--audio-volume",
  ]);
  const positional: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a.startsWith("-")) {
      if (valueFlags.has(a)) i++;
      continue;
    }
    positional.push(a);
  }
  if (positional.length === 0) {
    throw new Error(
      'Usage: spyglass compose <clip1.mp4> [clip2.mp4 ...] --out trailer.mp4 [--transition fade] [--fps 30] [--width 1280] [--height 720] [--intro-title "..."] [--audio music.mp3]',
    );
  }

  const outPath = path.resolve(cwd, parseFlag(args, "--out") ?? "trailer.mp4");
  const fmtArg = parseFlag(args, "--format");
  const format =
    fmtArg === "webp" || fmtArg === "gif" || fmtArg === "mp4"
      ? fmtArg
      : outPath.endsWith(".webp")
        ? "webp"
        : outPath.endsWith(".gif")
          ? "gif"
          : "mp4";
  const widthArg = parseFlag(args, "--width");
  const heightArg = parseFlag(args, "--height");
  const fpsArg = parseFlag(args, "--fps");
  const transArg = parseFlag(args, "--transition") as TrailerTransition | undefined;
  const transSecArg = parseFlag(args, "--transition-sec");
  const introTitle = parseFlag(args, "--intro-title");
  const outroTitle = parseFlag(args, "--outro-title");
  const audioArg = parseFlag(args, "--audio");
  const audioVolArg = parseFlag(args, "--audio-volume");

  const res = await composeVideo({
    segments: positional.map((p) => ({ inputPath: path.resolve(cwd, p) })),
    outputPath: outPath,
    format,
    width: widthArg ? Number.parseInt(widthArg, 10) : undefined,
    height: heightArg ? Number.parseInt(heightArg, 10) : undefined,
    fps: fpsArg ? Number.parseInt(fpsArg, 10) : undefined,
    transition: transArg,
    transitionDurationSec: transSecArg ? Number.parseFloat(transSecArg) : undefined,
    intro: introTitle
      ? {
          title: introTitle,
          subtitle: parseFlag(args, "--intro-subtitle"),
          badge: parseFlag(args, "--intro-badge"),
        }
      : undefined,
    outro: outroTitle
      ? {
          title: outroTitle,
          subtitle: parseFlag(args, "--outro-subtitle"),
        }
      : undefined,
    audioPath: audioArg ? path.resolve(cwd, audioArg) : undefined,
    audioVolume: audioVolArg ? Number.parseFloat(audioVolArg) : undefined,
  });

  console.log(
    `Composed trailer (${res.width}x${res.height} @ ${res.fps}fps, ${res.durationSec}s, ${(res.sizeBytes / 1024).toFixed(1)} KB) -> ${res.outputPath}`,
  );
}

async function cmdSmoke(args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensFlag = parseFlag(args, "--lens");
  const lensJar = (
    await ensureLensJar(getSpyglassPaths(), "fabric", mcVersion, {
      overridePath: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
    })
  ).jarPath;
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
  const lensFlag = parseFlag(args, "--lens");
  const lensJar = (
    await ensureLensJar(getSpyglassPaths(), "fabric", mcVersion, {
      overridePath: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
    })
  ).jarPath;
  const pluginJar = path.resolve(
    cwd,
    parseFlag(args, "--plugin") ?? "fixtures/demo-plugin/build/libs/spyglass-demo-plugin-0.1.0.jar",
  );
  const outDir = path.resolve(cwd, parseFlag(args, "--out") ?? ".spyglass/smoke-m1");

  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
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

async function cmdSmokeMod(loader: "fabric" | "neoforge", args: string[]): Promise<void> {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensFlag = parseFlag(args, "--lens");
  const modFlag = parseFlag(args, "--mod");
  const outDir = path.resolve(cwd, parseFlag(args, "--out") ?? `.spyglass/smoke-${loader}`);

  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  try {
    const startRes = await manager.start({
      loader,
      modJars: modFlag ? [path.resolve(cwd, modFlag)] : [],
      mcVersion,
      lensModJar: lensFlag ? path.resolve(cwd, lensFlag) : undefined,
      resetWorld: true,
      worldType: "flat",
      instanceName: `smoke-${loader}`,
    });
    const batch = await manager.runActions(
      [
        { type: "console", command: "time set noon" },
        { type: "console", command: "weather clear" },
        { type: "build_studio", preset: "pedestal", center: { x: 0, y: -60, z: 3 } },
        { type: "console", command: "setblock 0 -59 3 beacon" },
        { type: "clear_chat" },
        { type: "wait", ms: 600 },
        {
          type: "frame_box",
          min: { x: -3, y: -60, z: 0 },
          max: { x: 3, y: -57, z: 6 },
          angle: "three_quarter",
          fov: 48,
        },
        { type: "capture", name: `${loader}_studio_hero`, region: "full", hideHud: true, hideHand: true },
        { type: "reset_camera" },
      ],
      { outputDir: outDir },
    );
    console.log(
      `${loader} smoke test PASSED (world=${startRes.worldName}, startup=${startRes.startupSeconds}s, captures=${batch.captures.length}, errors=${batch.serverErrors.length}, lint=${batch.lintFindings.length})`,
    );
    for (const c of batch.captures) {
      console.log(`  capture -> ${c.path}`);
    }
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
    case "compare":
      await cmdCompare(args);
      break;
    case "compose":
      await cmdCompose(args);
      break;
    case "smoke":
      await cmdSmoke(args);
      break;
    case "smoke-m1":
      await cmdSmokeM1(args);
      break;
    case "smoke-fabric":
      await cmdSmokeMod("fabric", args);
      break;
    case "smoke-neoforge":
      await cmdSmokeMod("neoforge", args);
      break;
    case "mcp":
      await runStdioMcpServer();
      break;
    case "stop":
      await cmdStop();
      break;
    case "help":
    case "--help":
    case "-h":
    case undefined:
      console.log(`spyglass <command>

Commands:
  doctor   [--mc 26.3] [--provision] [--loader paper|fabric|neoforge|all]
                                                 Check toolchain & provision MC 26.3 / Fabric / NeoForge / Paper
  init     [--loader paper|fabric|neoforge] [--out spyglass.yaml] [--force]
                                                 Scaffold a starter spyglass.yaml shotfile
  run      <shotfile.yaml> [--update-baselines] [--visible]
                                                 Run declarative scenes, linters, and visual diffs
  watch    <shotfile.yaml>                       Keep session alive and re-run on plugin/mod rebuild
  stop                                           Terminate any running Spyglass client or server processes
  diff     <base.png> <actual.png> [--out p.png] Compare two screenshots and emit a diff heatmap
  compare  <left.png> <right.png> --out c.png    Render a split-screen or side-by-side showcase card
  compose  <c1.mp4> <c2.mp4> --out trailer.mp4   Stitch clips with crossfades, title cards & soundtrack
  mcp                                            Start Spyglass MCP server over stdio
  smoke / smoke-m1 / smoke-fabric / smoke-neoforge
                                                 Run built-in end-to-end verification tests`);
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

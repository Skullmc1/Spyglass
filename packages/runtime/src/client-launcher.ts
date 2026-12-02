import { ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { ProvisionedFabric } from "./fabric.js";
import { JavaInfo } from "./java.js";
import { LensRpcClient } from "./lens-rpc.js";
import { ProvisionedMinecraft } from "./mojang.js";
import { ProvisionedNeoForge } from "./neoforge.js";
import { SpyglassPaths } from "./paths.js";
import {
  killProcessTreeSync,
  reapOrphanedProcesses,
  registerManagedProcess,
  unregisterManagedProcess,
} from "./process-registry.js";

export type ClientLoader = "fabric" | "neoforge";

export interface ClientLaunchOptions {
  paths: SpyglassPaths;
  java: JavaInfo;
  minecraft: ProvisionedMinecraft;
  loader?: ClientLoader;
  fabric?: ProvisionedFabric;
  neoforge?: ProvisionedNeoForge;
  lensModJar: string;
  extraModJars?: string[];
  resourcePacks?: string[];
  shaderPack?: string;
  instanceName?: string;
  username?: string;
  rpcPort?: number;
  width?: number;
  height?: number;
  background?: boolean;
  quickPlayServer?: string;
  memoryMb?: number;
  onLog?: (line: string, stream: "stdout" | "stderr") => void;
}

export function offlinePlayerUuid(username: string): string {
  const hash = crypto.createHash("md5").update(`OfflinePlayer:${username}`, "utf8").digest();
  hash[6] = (hash[6]! & 0x0f) | 0x30;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Failed to allocate port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}

function libraryArtifactKey(jarPath: string, librariesDir: string): string | null {
  const rel = path.relative(librariesDir, jarPath).replaceAll("\\", "/");
  if (rel.startsWith("..")) return null;
  const parts = rel.split("/");
  if (parts.length < 4) return null;
  // group.../artifact/version/file.jar — distinguish natives by filename suffix
  const file = parts[parts.length - 1]!;
  const version = parts[parts.length - 2]!;
  const artifact = parts[parts.length - 3]!;
  const group = parts.slice(0, -3).join(".");
  const classifierMatch = file.replace(/\.jar$/, "").slice(`${artifact}-${version}`.length);
  return `${group}:${artifact}${classifierMatch}`;
}

export function mergeClasspath(
  librariesDir: string,
  loaderLibs: string[],
  vanillaLibs: string[],
  clientJar?: string,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const jar of [...loaderLibs, ...vanillaLibs]) {
    const key = libraryArtifactKey(jar, librariesDir) ?? jar;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(jar);
  }
  if (clientJar) {
    result.push(clientJar);
  }
  return result;
}

export function patchOptionsTxtResourcePacks(content: string, packNames: string[]): string {
  const entries = ["vanilla", ...packNames.map((n) => `file/${n}`)];
  const line = `resourcePacks:${JSON.stringify(entries)}`;
  const lines = content.split(/\r?\n/);
  let replaced = false;
  const out = lines.map((l) => {
    if (l.startsWith("resourcePacks:")) {
      replaced = true;
      return line;
    }
    return l;
  });
  if (!replaced) {
    // Insert before trailing empty line if present
    if (out.length > 0 && out[out.length - 1] === "") {
      out.splice(out.length - 1, 0, line);
    } else {
      out.push(line);
    }
  }
  return out.join("\n").replace(/\n*$/, "\n");
}

export function buildIrisProperties(shaderPackName: string | null): string {
  if (shaderPackName) {
    return [
      `shaderPack=${shaderPackName}`,
      `enableShaders=true`,
      `disableUpdateMessage=true`,
    ].join("\n") + "\n";
  }
  return [
    `shaderPack=`,
    `enableShaders=false`,
    `disableUpdateMessage=true`,
  ].join("\n") + "\n";
}

async function syncFileOrDir(src: string, dest: string): Promise<void> {
  const srcStat = await fsp.stat(src);
  if (srcStat.isDirectory()) {
    await fsp.rm(dest, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    await fsp.cp(src, dest, { recursive: true, force: true });
    return;
  }
  let needsCopy = true;
  try {
    const destStat = await fsp.stat(dest);
    if (!destStat.isDirectory() && srcStat.size === destStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
      needsCopy = false;
    }
  } catch {
    needsCopy = true;
  }
  if (needsCopy) {
    await fsp.copyFile(src, dest);
  }
}

const DEFAULT_OPTIONS_TXT = [
  "pauseOnLostFocus:false",
  'inactivityFpsLimit:"minimized"',
  "tutorialStep:none",
  "soundCategory_master:0.0",
  "narrator:0",
  "renderDistance:8",
  "simulationDistance:6",
  "maxFps:120",
  "enableVsync:false",
  'renderClouds:"false"',
  "onboardAccessibility:false",
  "skipMultiplayerWarning:true",
  "joinedFirstServer:true",
].join("\n") + "\n";

export class ManagedMinecraftClient {
  public readonly rpcPort: number;
  public readonly rpc: LensRpcClient;
  public readonly gameDir: string;
  public readonly loader: ClientLoader;
  private proc: ChildProcess | null = null;
  private readonly logs: string[] = [];
  private readonly errors: string[] = [];

  private constructor(
    private readonly opts: ClientLaunchOptions,
    loader: ClientLoader,
    rpcPort: number,
    gameDir: string,
  ) {
    this.loader = loader;
    this.rpcPort = rpcPort;
    this.gameDir = gameDir;
    this.rpc = new LensRpcClient(`ws://127.0.0.1:${rpcPort}`);
  }

  static async create(opts: ClientLaunchOptions): Promise<ManagedMinecraftClient> {
    const loader: ClientLoader = opts.loader ?? (opts.neoforge && !opts.fabric ? "neoforge" : "fabric");
    if (loader === "fabric" && !opts.fabric) {
      throw new Error("ManagedMinecraftClient: 'fabric' runtime must be provided when loader='fabric'");
    }
    if (loader === "neoforge" && !opts.neoforge) {
      throw new Error("ManagedMinecraftClient: 'neoforge' runtime must be provided when loader='neoforge'");
    }
    const rpcPort = opts.rpcPort ?? (await findFreePort());
    const instanceName = opts.instanceName ?? `verify-${loader}-${opts.minecraft.version}`;
    const gameDir = path.join(opts.paths.instancesDir, instanceName);
    return new ManagedMinecraftClient(opts, loader, rpcPort, gameDir);
  }

  get recentLogs(): string[] {
    return [...this.logs];
  }

  get capturedErrors(): string[] {
    return [...this.errors];
  }

  get running(): boolean {
    return this.proc !== null && this.proc.exitCode === null;
  }

  async prepareInstance(): Promise<void> {
    const modsDir = path.join(this.gameDir, "mods");
    await fsp.mkdir(modsDir, { recursive: true });

    const modSources: string[] = [];
    if (this.loader === "fabric" && this.opts.fabric) {
      modSources.push(this.opts.fabric.fabricApiJar);
    }
    modSources.push(this.opts.lensModJar, ...(this.opts.extraModJars ?? []));
    const desiredNames = new Set(modSources.map((s) => path.basename(s)));

    // Remove only stale jars not in the current mod set
    for (const entry of await fsp.readdir(modsDir)) {
      if (entry.endsWith(".jar") && !desiredNames.has(entry)) {
        await fsp.rm(path.join(modsDir, entry), { force: true, maxRetries: 20, retryDelay: 250 });
      }
    }

    for (const src of modSources) {
      const dest = path.join(modsDir, path.basename(src));
      let needsCopy = true;
      try {
        const [srcStat, destStat] = await Promise.all([fsp.stat(src), fsp.stat(dest)]);
        if (srcStat.size === destStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
          needsCopy = false;
        }
      } catch {
        needsCopy = true;
      }
      if (needsCopy) {
        await fsp.copyFile(src, dest);
      }
    }

    const optionsPath = path.join(this.gameDir, "options.txt");
    let optionsContent: string;
    try {
      optionsContent = await fsp.readFile(optionsPath, "utf8");
    } catch {
      optionsContent = DEFAULT_OPTIONS_TXT;
    }

    // Sync local resource packs (.zip files or directories) and update options.txt
    const mountedPackNames: string[] = [];
    if (this.opts.resourcePacks && this.opts.resourcePacks.length > 0) {
      const rpDir = path.join(this.gameDir, "resourcepacks");
      await fsp.mkdir(rpDir, { recursive: true });
      for (const rp of this.opts.resourcePacks) {
        const name = path.basename(rp);
        await syncFileOrDir(rp, path.join(rpDir, name));
        mountedPackNames.push(name);
      }
    }
    const updatedOptions = patchOptionsTxtResourcePacks(optionsContent, mountedPackNames);
    await fsp.writeFile(optionsPath, updatedOptions, "utf8");

    // Sync optional Iris shaderpack and write config/iris.properties
    const irisConfigPath = path.join(this.gameDir, "config", "iris.properties");
    if (this.opts.shaderPack) {
      const spDir = path.join(this.gameDir, "shaderpacks");
      await fsp.mkdir(spDir, { recursive: true });
      const spName = path.basename(this.opts.shaderPack);
      await syncFileOrDir(this.opts.shaderPack, path.join(spDir, spName));
      await fsp.mkdir(path.dirname(irisConfigPath), { recursive: true });
      await fsp.writeFile(irisConfigPath, buildIrisProperties(spName), "utf8");
    } else {
      try {
        await fsp.access(irisConfigPath);
        await fsp.writeFile(irisConfigPath, buildIrisProperties(null), "utf8");
      } catch {
        // iris.properties not present
      }
    }
  }

  async start(readyTimeoutMs = 60_000): Promise<void> {
    if (this.running) return;
    reapOrphanedProcesses(this.opts.paths);
    await this.prepareInstance();

    const { paths, java, minecraft, fabric, neoforge } = this.opts;
    const username = this.opts.username ?? "SpyglassCam";
    const uuid = offlinePlayerUuid(username);
    const width = this.opts.width ?? 1280;
    const height = this.opts.height ?? 720;
    const mem = this.opts.memoryMb ?? 2048;
    const envVisible = ["1", "true", "yes"].includes(
      (process.env.SPYGLASS_VISIBLE ?? "").trim().toLowerCase(),
    );
    const background = this.opts.background !== undefined ? this.opts.background : !envVisible;

    const nativesDir = minecraft.nativesDir;
    const jvmArgs: string[] = [
      `-Xms512M`,
      `-Xmx${mem}M`,
      `-Xss1M`,
      `-XX:+UnlockDiagnosticVMOptions`,
      `-XX:-UseBASE64Intrinsics`,
      `-XX:StackShadowPages=32`,
      `--enable-native-access=ALL-UNNAMED`,
      `--add-exports`,
      `java.base/jdk.internal.misc=ALL-UNNAMED`,
      `-Djava.library.path=${path.join(nativesDir, "java")}`,
      `-Djna.tmpdir=${path.join(nativesDir, "jna")}`,
      `-Dorg.lwjgl.system.SharedLibraryExtractPath=${path.join(nativesDir, "lwjgl")}`,
      `-Dio.netty.native.workdir=${path.join(nativesDir, "netty")}`,
      `-Dminecraft.launcher.brand=Spyglass`,
      `-Dminecraft.launcher.version=0.4.0`,
      `-Dspyglass.rpc.port=${this.rpcPort}`,
      `-Dspyglass.background=${background ? "true" : "false"}`,
      `-Dspyglass.parentPid=${process.pid}`,
    ];

    if (process.platform === "darwin") {
      jvmArgs.unshift("-XstartOnFirstThread");
    }

    let classpath: string[];
    let mainClass: string;
    let versionId: string;
    let extraGameArgs: string[] = [];

    if (this.loader === "neoforge" && neoforge) {
      jvmArgs.push(...neoforge.jvmArgs);
      classpath = mergeClasspath(
        paths.librariesDir,
        neoforge.libraryJars,
        minecraft.libraryJars,
      );
      mainClass = neoforge.profile.mainClass;
      versionId = neoforge.profile.id;
      extraGameArgs = [...neoforge.gameArgs];
    } else if (fabric) {
      jvmArgs.push(`-DFabricMcEmu= net.minecraft.client.main.Main `);
      classpath = mergeClasspath(
        paths.librariesDir,
        fabric.libraryJars,
        minecraft.libraryJars,
        minecraft.clientJar,
      );
      mainClass = fabric.profile.mainClass;
      versionId = fabric.profile.id;
    } else {
      throw new Error(`Missing runtime profile for loader "${this.loader}"`);
    }

    const gameArgs: string[] = [
      "--username", username,
      "--version", versionId,
      "--gameDir", this.gameDir,
      "--assetsDir", minecraft.assetsDir,
      "--assetIndex", minecraft.assetIndexId,
      "--uuid", uuid,
      "--accessToken", "0",
      "--userType", "legacy",
      "--versionType", "Spyglass",
      "--width", String(width),
      "--height", String(height),
      ...extraGameArgs,
    ];

    if (this.opts.quickPlayServer) {
      gameArgs.push("--quickPlayMultiplayer", this.opts.quickPlayServer);
    }

    const fullArgs = [
      ...jvmArgs,
      "-cp",
      classpath.join(path.delimiter),
      mainClass,
      ...gameArgs,
    ];

    const proc = spawn(java.executable, fullArgs, {
      cwd: this.gameDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;
    if (proc.pid) {
      registerManagedProcess(
        {
          pid: proc.pid,
          role: "client",
          parentPid: process.pid,
          startedAt: new Date().toISOString(),
          instanceDir: this.gameDir,
        },
        this.opts.paths,
      );
    }

    const pushLog = (chunk: Buffer, stream: "stdout" | "stderr") => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line) continue;
        this.logs.push(line);
        if (this.logs.length > 500) this.logs.shift();
        if (
          /\[[^\]]*\/ERROR\]/.test(line) &&
          !/Failed to fetch|Couldn't connect to Realms|Yggdrasil|authlib|sessionserver|Signature/i.test(line)
        ) {
          this.errors.push(line);
          if (this.errors.length > 200) this.errors.shift();
        }
        this.opts.onLog?.(line, stream);
      }
    };
    proc.stdout?.on("data", (d: Buffer) => pushLog(d, "stdout"));
    proc.stderr?.on("data", (d: Buffer) => pushLog(d, "stderr"));

    const exitPromise = new Promise<never>((_, reject) => {
      proc.once("exit", (code, signal) => {
        if (proc.pid) {
          unregisterManagedProcess(proc.pid, this.opts.paths);
        }
        if (this.proc === proc) {
          this.proc = null;
        }
        reject(
          new Error(
            `Minecraft client exited early (code=${code}, signal=${signal}). Last logs:\n${this.logs.slice(-20).join("\n")}`,
          ),
        );
      });
    });

    try {
      await Promise.race([this.rpc.connect(readyTimeoutMs), exitPromise]);
      await Promise.race([this.rpc.call("ping", {}, 10_000), exitPromise]);
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  forceKillSync(): void {
    this.rpc.close();
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, this.opts.paths);
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }

  async stop(): Promise<void> {
    this.rpc.close();
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    const exitWait = new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 3_000);
      timer.unref();
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, this.opts.paths);
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
    await exitWait;
  }
}

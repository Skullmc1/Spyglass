import { ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  findFreePort,
  getSpyglassPaths,
  JavaInfo,
  killProcessTreeSync,
  ProvisionedModServer,
  reapOrphanedProcesses,
  registerManagedProcess,
  unregisterManagedProcess,
} from "@spyglass/runtime";
import { parseServerLogLine } from "./log-parser.js";

export interface ManagedGameServer {
  readonly port: number;
  readonly workDir: string;
  readonly running: boolean;
  readonly isReady: boolean;
  readonly address: string;
  readonly recentLogs: string[];
  readonly capturedErrors: string[];
  clearCapturedErrors(): void;
  start(timeoutMs?: number): Promise<{ startupSeconds?: number }>;
  sendCommand(command: string): void;
  restart(newJars?: string[], timeoutMs?: number): Promise<{ startupSeconds?: number }>;
  forceKillSync(): void;
  stop(): Promise<void>;
}

export interface ModServerOptions {
  java: JavaInfo;
  serverRuntime: ProvisionedModServer;
  workDir: string;
  port?: number;
  modJars?: string[];
  memoryMb?: number;
  resetWorld?: boolean;
  worldType?: "flat" | "normal";
  worldPath?: string;
  onLog?: (line: string) => void;
}

export class ManagedModServer extends EventEmitter implements ManagedGameServer {
  public readonly port: number;
  public readonly workDir: string;
  private proc: ChildProcess | null = null;
  private readonly logs: string[] = [];
  private readonly errors: string[] = [];
  private ready = false;
  private modJars: string[];

  private constructor(
    private readonly opts: ModServerOptions,
    port: number,
  ) {
    super();
    this.port = port;
    this.workDir = path.resolve(opts.workDir);
    this.modJars = [...(opts.modJars ?? [])];
  }

  static async create(opts: ModServerOptions): Promise<ManagedModServer> {
    const port = opts.port ?? (await findFreePort());
    return new ManagedModServer(opts, port);
  }

  get running(): boolean {
    return this.proc !== null && this.proc.exitCode === null;
  }

  get isReady(): boolean {
    return this.ready && this.running;
  }

  get address(): string {
    return `127.0.0.1:${this.port}`;
  }

  get recentLogs(): string[] {
    return [...this.logs];
  }

  get capturedErrors(): string[] {
    return [...this.errors];
  }

  clearCapturedErrors(): void {
    this.errors.length = 0;
  }

  private async prepareWorkspace(): Promise<{ launchArgs: string[] }> {
    await fsp.mkdir(this.workDir, { recursive: true });
    await fsp.writeFile(path.join(this.workDir, "eula.txt"), "eula=true\n", "utf8");

    const isFlat = this.opts.worldType !== "normal";
    const serverProps = [
      "online-mode=false",
      "enforce-secure-profile=false",
      "white-list=false",
      "enforce-whitelist=false",
      `server-port=${this.port}`,
      "server-ip=127.0.0.1",
      "level-name=world",
      `level-type=${isFlat ? "minecraft\\:flat" : "minecraft\\:normal"}`,
      ...(isFlat
        ? ['generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:dirt","height":2},{"block":"minecraft:grass_block","height":1}],"biome":"minecraft:plains"}']
        : []),
      "allow-nether=false",
      "allow-flight=true",
      "spawn-protection=0",
      "spawn-monsters=false",
      "spawn-animals=false",
      "spawn-npcs=false",
      "view-distance=6",
      "simulation-distance=4",
      "gamemode=creative",
      "difficulty=peaceful",
      "enable-command-block=true",
      "max-players=10",
      `motd=Spyglass Local ${this.opts.serverRuntime.loader === "neoforge" ? "NeoForge" : "Fabric"} Server`,
    ].join("\n") + "\n";
    await fsp.writeFile(path.join(this.workDir, "server.properties"), serverProps, "utf8");

    const worldDir = path.join(this.workDir, "world");
    if (this.opts.worldPath) {
      const srcWorld = path.resolve(this.opts.worldPath);
      await fsp.access(srcWorld);
      await fsp.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
      await fsp.cp(srcWorld, worldDir, { recursive: true, force: true });
      await fsp.rm(path.join(worldDir, "session.lock"), { force: true }).catch(() => {});
    } else if (this.opts.resetWorld) {
      await fsp.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    }

    const modsDir = path.join(this.workDir, "mods");
    await fsp.mkdir(modsDir, { recursive: true });
    const desiredSources: string[] = [];
    if (this.opts.serverRuntime.loader === "fabric") {
      desiredSources.push(this.opts.serverRuntime.fabricApiJar);
    }
    desiredSources.push(...this.modJars);

    const desiredNames = new Set(desiredSources.map((s) => path.basename(s)));
    for (const entry of await fsp.readdir(modsDir)) {
      if (entry.endsWith(".jar") && !desiredNames.has(entry)) {
        await fsp.rm(path.join(modsDir, entry), { force: true, maxRetries: 10, retryDelay: 150 });
      }
    }
    for (const src of desiredSources) {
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

    const mem = this.opts.memoryMb ?? 1536;
    if (this.opts.serverRuntime.loader === "fabric") {
      return {
        launchArgs: [
          "-Xms512M",
          `-Xmx${mem}M`,
          "-jar",
          this.opts.serverRuntime.launcherJar,
          "nogui",
        ],
      };
    }

    // NeoForge: link cached libraries/ directory into workDir (zero-privilege junction on Windows)
    const targetLibDir = path.join(this.opts.serverRuntime.serverRootDir, "libraries");
    const workLibDir = path.join(this.workDir, "libraries");
    try {
      await fsp.lstat(workLibDir);
    } catch {
      await fsp.symlink(targetLibDir, workLibDir, process.platform === "win32" ? "junction" : "dir");
    }

    return {
      launchArgs: [
        "-Xms512M",
        `-Xmx${mem}M`,
        `@${this.opts.serverRuntime.argsFilePath}`,
        "nogui",
      ],
    };
  }

  async start(timeoutMs = 120_000): Promise<{ startupSeconds?: number }> {
    if (this.running) return {};
    const paths = getSpyglassPaths();
    reapOrphanedProcesses(paths);
    const { launchArgs } = await this.prepareWorkspace();
    this.ready = false;
    this.errors.length = 0;

    const proc = spawn(this.opts.java.executable, launchArgs, {
      cwd: this.workDir,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.proc = proc;
    if (proc.pid) {
      registerManagedProcess(
        {
          pid: proc.pid,
          role: "server",
          parentPid: process.pid,
          startedAt: new Date().toISOString(),
          instanceDir: this.workDir,
        },
        paths,
      );
    }

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.forceKillSync();
        reject(
          new Error(
            `${this.opts.serverRuntime.loader} server did not become ready within ${timeoutMs}ms. Last logs:\n${this.logs.slice(-25).join("\n")}`,
          ),
        );
      }, timeoutMs);

      const handleChunk = (chunk: Buffer) => {
        for (const raw of chunk.toString("utf8").split(/\r?\n/)) {
          if (!raw) continue;
          this.logs.push(raw);
          if (this.logs.length > 1000) this.logs.shift();
          this.opts.onLog?.(raw);

          const parsed = parseServerLogLine(raw);
          this.emit("log", parsed);
          if (parsed.isExceptionLine) {
            this.errors.push(raw);
            this.emit("errorLine", raw);
          }
          if (parsed.playerJoined) {
            this.emit("playerJoin", parsed.playerJoined);
          }
          if (parsed.playerLeft) {
            this.emit("playerLeave", parsed.playerLeft);
          }
          if (parsed.isReady && !this.ready) {
            this.ready = true;
            clearTimeout(timer);
            resolve({ startupSeconds: parsed.readySeconds });
          }
        }
      };

      proc.stdout?.on("data", handleChunk);
      proc.stderr?.on("data", handleChunk);
      proc.once("exit", (code, signal) => {
        if (proc.pid) {
          unregisterManagedProcess(proc.pid, paths);
        }
        if (this.proc === proc) {
          this.proc = null;
        }
        const wasReady = this.ready;
        this.ready = false;
        this.emit("exit", code, signal);
        if (!wasReady) {
          clearTimeout(timer);
          reject(
            new Error(
              `${this.opts.serverRuntime.loader} server exited early (code=${code}, signal=${signal}). Last logs:\n${this.logs.slice(-25).join("\n")}`,
            ),
          );
        }
      });
    });
  }

  sendCommand(command: string): void {
    if (!this.proc?.stdin || !this.running) {
      throw new Error("Mod server is not running");
    }
    const clean = command.startsWith("/") ? command.slice(1) : command;
    this.proc.stdin.write(`${clean}\n`);
  }

  async restart(newModJars?: string[], timeoutMs = 120_000): Promise<{ startupSeconds?: number }> {
    await this.stop();
    if (newModJars) {
      this.modJars = [...newModJars];
    }
    return this.start(timeoutMs);
  }

  forceKillSync(): void {
    if (!this.proc) return;
    const proc = this.proc;
    this.proc = null;
    this.ready = false;
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, getSpyglassPaths());
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }

  async stop(): Promise<void> {
    if (!this.proc) return;
    const proc = this.proc;
    const pid = proc.pid;
    try {
      proc.stdin?.write("stop\n");
    } catch {
      // ignore
    }

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (pid) {
          killProcessTreeSync(pid);
        } else {
          try {
            proc.kill("SIGKILL");
          } catch {
            // ignore
          }
        }
        resolve();
      }, 8_000);
      timer.unref();
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (pid) {
      unregisterManagedProcess(pid, getSpyglassPaths());
    }
    if (this.proc === proc) {
      this.proc = null;
    }
    this.ready = false;
  }
}

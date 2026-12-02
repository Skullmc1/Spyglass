import { ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import fsp from "node:fs/promises";
import path from "node:path";
import {
  findFreePort,
  getSpyglassPaths,
  JavaInfo,
  killProcessTreeSync,
  reapOrphanedProcesses,
  registerManagedProcess,
  unregisterManagedProcess,
} from "@spyglass/runtime";
import { parseServerLogLine } from "./log-parser.js";

export interface PaperServerOptions {
  java: JavaInfo;
  paperJar: string;
  workDir: string;
  port?: number;
  pluginJars?: string[];
  memoryMb?: number;
  resetWorld?: boolean;
  worldPath?: string;
  onLog?: (line: string) => void;
}

export class ManagedPaperServer extends EventEmitter {
  public readonly port: number;
  public readonly workDir: string;
  private proc: ChildProcess | null = null;
  private readonly logs: string[] = [];
  private readonly errors: string[] = [];
  private ready = false;
  private pluginJars: string[];

  private constructor(
    private readonly opts: PaperServerOptions,
    port: number,
  ) {
    super();
    this.port = port;
    this.workDir = path.resolve(opts.workDir);
    this.pluginJars = [...(opts.pluginJars ?? [])];
  }

  static async create(opts: PaperServerOptions): Promise<ManagedPaperServer> {
    const port = opts.port ?? (await findFreePort());
    return new ManagedPaperServer(opts, port);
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

  private async prepareWorkspace(): Promise<void> {
    await fsp.mkdir(this.workDir, { recursive: true });
    await fsp.writeFile(path.join(this.workDir, "eula.txt"), "eula=true\n", "utf8");

    const serverProps = [
      "online-mode=false",
      "enforce-secure-profile=false",
      "white-list=false",
      "enforce-whitelist=false",
      `server-port=${this.port}`,
      "server-ip=127.0.0.1",
      "level-name=world",
      "level-type=minecraft\\:flat",
      'generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:smooth_stone","height":3}],"biome":"minecraft:plains"}',
      "allow-nether=false",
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
      "motd=Spyglass Local Paper Server",
    ].join("\n") + "\n";
    await fsp.writeFile(path.join(this.workDir, "server.properties"), serverProps, "utf8");

    const bukkitYml = [
      "settings:",
      "  allow-end: false",
      "spawn-limits:",
      "  monsters: 0",
      "  animals: 0",
      "  water-animals: 0",
      "  water-ambient: 0",
      "  water-underground-creature: 0",
      "  axolotls: 0",
      "  ambient: 0",
    ].join("\n") + "\n";
    await fsp.writeFile(path.join(this.workDir, "bukkit.yml"), bukkitYml, "utf8");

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

    const pluginsDir = path.join(this.workDir, "plugins");
    await fsp.mkdir(pluginsDir, { recursive: true });
    for (const entry of await fsp.readdir(pluginsDir)) {
      if (entry.endsWith(".jar")) {
        await fsp.rm(path.join(pluginsDir, entry), { force: true });
      }
    }
    for (const jar of this.pluginJars) {
      await fsp.copyFile(jar, path.join(pluginsDir, path.basename(jar)));
    }
  }

  async start(timeoutMs = 90_000): Promise<{ startupSeconds?: number }> {
    if (this.running) {
      return {};
    }
    const paths = getSpyglassPaths();
    reapOrphanedProcesses(paths);
    await this.prepareWorkspace();
    this.ready = false;
    this.errors.length = 0;

    const mem = this.opts.memoryMb ?? 1536;
    const args = [
      `-Xms512M`,
      `-Xmx${mem}M`,
      "-Dcom.mojang.eula.agree=true",
      "-jar",
      this.opts.paperJar,
      "--nogui",
    ];

    const proc = spawn(this.opts.java.executable, args, {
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
            `Paper server did not become ready within ${timeoutMs}ms. Last logs:\n${this.logs.slice(-25).join("\n")}`,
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
              `Paper server exited early (code=${code}, signal=${signal}). Last logs:\n${this.logs.slice(-25).join("\n")}`,
            ),
          );
        }
      });
    });
  }

  sendCommand(command: string): void {
    if (!this.proc?.stdin || !this.running) {
      throw new Error("Paper server is not running");
    }
    const clean = command.startsWith("/") ? command.slice(1) : command;
    this.proc.stdin.write(`${clean}\n`);
  }

  async restart(newPluginJars?: string[], timeoutMs = 90_000): Promise<{ startupSeconds?: number }> {
    await this.stop();
    if (newPluginJars) {
      this.pluginJars = [...newPluginJars];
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

import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson } from "./download.js";
import { ProvisionedFabric } from "./fabric.js";
import { JavaInfo } from "./java.js";
import { ProvisionedNeoForge } from "./neoforge.js";
import { SpyglassPaths } from "./paths.js";

const FABRIC_META_BASE = "https://meta.fabricmc.net/v2";
const NEOFORGE_MAVEN_BASE = "https://maven.neoforged.net/releases";

export interface ProvisionedFabricServer {
  loader: "fabric";
  mcVersion: string;
  loaderVersion: string;
  launcherJar: string;
  fabricApiJar: string;
}

export interface ProvisionedNeoForgeServer {
  loader: "neoforge";
  mcVersion: string;
  neoForgeVersion: string;
  serverRootDir: string;
  argsFilePath: string;
}

export type ProvisionedModServer = ProvisionedFabricServer | ProvisionedNeoForgeServer;

export async function provisionFabricServer(
  paths: SpyglassPaths,
  fabric: ProvisionedFabric,
): Promise<ProvisionedFabricServer> {
  const dir = path.join(paths.root, "servers", `fabric-${fabric.mcVersion}-${fabric.loaderVersion}`);
  await fsp.mkdir(dir, { recursive: true });
  const launcherJar = path.join(dir, "fabric-server-launch.jar");

  if (!fs.existsSync(launcherJar) || fs.statSync(launcherJar).size === 0) {
    let installerVersion = "1.1.2";
    try {
      const installers = await fetchJson<Array<{ version: string; stable?: boolean }>>(
        `${FABRIC_META_BASE}/versions/installer`,
        15_000,
      );
      const chosen = installers.find((i) => i.stable) ?? installers[0];
      if (chosen?.version) {
        installerVersion = chosen.version;
      }
    } catch {
      // fall back to known stable installer version
    }

    const url = `${FABRIC_META_BASE}/versions/loader/${encodeURIComponent(fabric.mcVersion)}/${encodeURIComponent(fabric.loaderVersion)}/${encodeURIComponent(installerVersion)}/server/jar`;
    await downloadFile({ url, dest: launcherJar });
  }

  return {
    loader: "fabric",
    mcVersion: fabric.mcVersion,
    loaderVersion: fabric.loaderVersion,
    launcherJar,
    fabricApiJar: fabric.fabricApiJar,
  };
}

export async function provisionNeoForgeServer(
  paths: SpyglassPaths,
  java: JavaInfo,
  neoforge: ProvisionedNeoForge,
): Promise<ProvisionedNeoForgeServer> {
  const serverRootDir = path.join(paths.root, "servers", `neoforge-${neoforge.neoForgeVersion}`);
  await fsp.mkdir(serverRootDir, { recursive: true });

  const argsFileName = process.platform === "win32" ? "win_args.txt" : "unix_args.txt";
  const argsFilePath = path.join(
    serverRootDir,
    "libraries",
    "net",
    "neoforged",
    "neoforge",
    neoforge.neoForgeVersion,
    argsFileName,
  );

  if (!fs.existsSync(argsFilePath)) {
    const installerDir = path.join(paths.root, "neoforge");
    await fsp.mkdir(installerDir, { recursive: true });
    const installerJar = path.join(installerDir, `neoforge-${neoforge.neoForgeVersion}-installer.jar`);
    if (!fs.existsSync(installerJar)) {
      const url = `${NEOFORGE_MAVEN_BASE}/net/neoforged/neoforge/${neoforge.neoForgeVersion}/neoforge-${neoforge.neoForgeVersion}-installer.jar`;
      await downloadFile({ url, dest: installerJar });
    }

    await new Promise<void>((resolve, reject) => {
      const logs: string[] = [];
      const proc = spawn(
        java.executable,
        ["-jar", installerJar, "--install-server", serverRootDir],
        {
          cwd: serverRootDir,
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        },
      );
      proc.stdout?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));
      proc.stderr?.on("data", (d: Buffer) => logs.push(d.toString("utf8")));
      proc.once("error", reject);
      proc.once("exit", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(
            new Error(
              `NeoForge --install-server exited with code ${code}. Output:\n${logs.join("").slice(-1500)}`,
            ),
          );
        }
      });
    });

    if (!fs.existsSync(argsFilePath)) {
      throw new Error(`NeoForge server installation completed but ${argsFilePath} was not found.`);
    }
  }

  return {
    loader: "neoforge",
    mcVersion: neoforge.mcVersion,
    neoForgeVersion: neoforge.neoForgeVersion,
    serverRootDir,
    argsFilePath,
  };
}

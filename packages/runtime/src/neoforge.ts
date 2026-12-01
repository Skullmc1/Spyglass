import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile } from "./download.js";
import { mavenCoordToPath } from "./fabric.js";
import { JavaInfo } from "./java.js";
import { evaluateRules, MojangRule } from "./mojang.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const NEOFORGE_MAVEN_BASE = "https://maven.neoforged.net/releases";

export type ArgEntry = string | { rules?: MojangRule[]; value: string | string[] };

export interface NeoForgeProfile {
  id: string;
  inheritsFrom: string;
  mainClass: string;
  arguments?: {
    game?: ArgEntry[];
    jvm?: ArgEntry[];
  };
  libraries: Array<{
    name: string;
    downloads?: {
      artifact?: {
        path: string;
        url?: string;
        sha1?: string;
        size?: number;
      };
    };
    rules?: MojangRule[];
  }>;
}

export interface ProvisionedNeoForge {
  mcVersion: string;
  neoForgeVersion: string;
  profile: NeoForgeProfile;
  libraryJars: string[];
  jvmArgs: string[];
  gameArgs: string[];
}

export function parseNeoForgeVersionsFromMetadata(xml: string, mcVersion: string): string[] {
  const versions: string[] = [];
  const regex = /<version>([^<]+)<\/version>/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(xml)) !== null) {
    const v = match[1]?.trim();
    if (v) versions.push(v);
  }

  const directPrefix = `${mcVersion}.`;
  const direct = versions.filter((v) => v.startsWith(directPrefix));
  if (direct.length > 0) return direct;

  // Legacy 1.x scheme (e.g. 1.21 -> 21.0.x, 1.21.4 -> 21.4.x)
  const parts = mcVersion.split(".");
  if (parts[0] === "1" && parts.length >= 2) {
    const nfPrefix = parts.length === 2 ? `${parts[1]}.0.` : `${parts[1]}.${parts[2]}.`;
    return versions.filter((v) => v.startsWith(nfPrefix));
  }
  return [];
}

export function resolveNeoForgeArgs(
  entries: ArgEntry[] | undefined,
  vars: Record<string, string>,
): string[] {
  if (!entries) return [];
  const out: string[] = [];
  for (const entry of entries) {
    if (typeof entry === "string") {
      out.push(substituteVars(entry, vars));
    } else if (evaluateRules(entry.rules)) {
      const vals = Array.isArray(entry.value) ? entry.value : [entry.value];
      for (const v of vals) {
        out.push(substituteVars(v, vars));
      }
    }
  }
  return out;
}

function substituteVars(input: string, vars: Record<string, string>): string {
  return input.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (full, key: string) => vars[key] ?? full);
}

async function fetchLatestNeoForgeVersion(mcVersion: string): Promise<string> {
  const url = `${NEOFORGE_MAVEN_BASE}/net/neoforged/neoforge/maven-metadata.xml`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Spyglass/0.2.0" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch NeoForge metadata (${res.status} ${res.statusText})`);
  }
  const xml = await res.text();
  const matching = parseNeoForgeVersionsFromMetadata(xml, mcVersion);
  if (matching.length === 0) {
    throw new Error(`No NeoForge builds found on maven.neoforged.net for Minecraft ${mcVersion}`);
  }
  // maven-metadata.xml lists versions in ascending chronological order
  return matching[matching.length - 1]!;
}

async function runInstaller(
  javaExecutable: string,
  installerJar: string,
  minecraftDir: string,
  workDir: string,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const logs: string[] = [];
    const proc = spawn(
      javaExecutable,
      ["-jar", installerJar, "--install-client", minecraftDir],
      {
        cwd: workDir,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    const onChunk = (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line) continue;
        logs.push(line);
        if (logs.length > 80) logs.shift();
      }
    };
    proc.stdout?.on("data", onChunk);
    proc.stderr?.on("data", onChunk);
    proc.on("error", reject);
    proc.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(
          new Error(
            `NeoForge installer failed (exit=${code}). Last logs:\n${logs.slice(-25).join("\n")}`,
          ),
        );
      }
    });
  });
}

export async function provisionNeoForge(
  paths: SpyglassPaths,
  java: JavaInfo,
  mcVersion = DEFAULT_MC_VERSION,
  preferredVersion?: string,
): Promise<ProvisionedNeoForge> {
  const nfCacheDir = path.join(paths.neoforgeDir, mcVersion);
  await fsp.mkdir(nfCacheDir, { recursive: true });
  const latestMetaPath = path.join(nfCacheDir, "latest.json");

  let neoForgeVersion = preferredVersion;
  if (!neoForgeVersion) {
    try {
      const cached = JSON.parse(await fsp.readFile(latestMetaPath, "utf8")) as {
        version: string;
      };
      const expectedProfile = path.join(
        paths.versionsDir,
        `neoforge-${cached.version}`,
        `neoforge-${cached.version}.json`,
      );
      if (fs.existsSync(expectedProfile)) {
        neoForgeVersion = cached.version;
      }
    } catch {
      // fetch from maven
    }
  }

  if (!neoForgeVersion) {
    neoForgeVersion = await fetchLatestNeoForgeVersion(mcVersion);
  }

  const profileId = `neoforge-${neoForgeVersion}`;
  const profilePath = path.join(paths.versionsDir, profileId, `${profileId}.json`);

  if (!fs.existsSync(profilePath)) {
    const installerJar = path.join(nfCacheDir, `neoforge-${neoForgeVersion}-installer.jar`);
    const installerUrl = `${NEOFORGE_MAVEN_BASE}/net/neoforged/neoforge/${neoForgeVersion}/neoforge-${neoForgeVersion}-installer.jar`;
    await downloadFile({ url: installerUrl, dest: installerJar });

    await fsp.mkdir(paths.minecraftDir, { recursive: true });
    const launcherProfilesPath = path.join(paths.minecraftDir, "launcher_profiles.json");
    if (!fs.existsSync(launcherProfilesPath)) {
      await fsp.writeFile(launcherProfilesPath, JSON.stringify({ profiles: {} }, null, 2), "utf8");
    }

    await runInstaller(java.executable, installerJar, paths.minecraftDir, nfCacheDir);

    if (!fs.existsSync(profilePath)) {
      throw new Error(`NeoForge installer completed but ${profilePath} was not created`);
    }
  }

  await fsp.writeFile(
    latestMetaPath,
    JSON.stringify({ version: neoForgeVersion, profileId }, null, 2),
    "utf8",
  );

  const profile = JSON.parse(await fsp.readFile(profilePath, "utf8")) as NeoForgeProfile;
  const libraryJars: string[] = [];

  for (const lib of profile.libraries) {
    if (!evaluateRules(lib.rules)) continue;
    const relPath = lib.downloads?.artifact?.path ?? mavenCoordToPath(lib.name);
    const dest = path.join(paths.librariesDir, ...relPath.split("/"));
    if (!fs.existsSync(dest) && lib.downloads?.artifact?.url) {
      await downloadFile({
        url: lib.downloads.artifact.url,
        dest,
        sha1: lib.downloads.artifact.sha1,
      });
    }
    if (fs.existsSync(dest)) {
      libraryJars.push(dest);
    }
  }

  const vars: Record<string, string> = {
    library_directory: paths.librariesDir,
    classpath_separator: path.delimiter,
    version_name: profile.id,
  };

  const jvmArgs = resolveNeoForgeArgs(profile.arguments?.jvm, vars);
  const gameArgs = resolveNeoForgeArgs(profile.arguments?.game, vars);

  return {
    mcVersion,
    neoForgeVersion,
    profile,
    libraryJars,
    jvmArgs,
    gameArgs,
  };
}

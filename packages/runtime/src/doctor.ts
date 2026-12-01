import fs from "node:fs";
import path from "node:path";
import { ProvisionedFabric, provisionFabric } from "./fabric.js";
import { findJavaRuntime, JavaInfo } from "./java.js";
import { ProvisionedMinecraft, ProvisionProgress, provisionMinecraftClient } from "./mojang.js";
import { ProvisionedNeoForge, provisionNeoForge } from "./neoforge.js";
import { ProvisionedPaper, provisionPaperServer } from "./paper.js";
import { DEFAULT_MC_VERSION, getSpyglassPaths, MIN_JAVA_MAJOR, SpyglassPaths } from "./paths.js";

export type SpyglassLoader = "paper" | "fabric" | "neoforge";

export interface DoctorReport {
  platform: string;
  arch: string;
  nodeVersion: string;
  cacheRoot: string;
  mcVersion: string;
  java: JavaInfo | null;
  cached: {
    minecraftClientJar: boolean;
    fabricApi: boolean;
    neoforge: boolean;
    paperServerJar: boolean;
  };
  ok: boolean;
  issues: string[];
}

export async function runDoctor(options?: {
  cacheRoot?: string;
  mcVersion?: string;
}): Promise<DoctorReport> {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await findJavaRuntime(paths, MIN_JAVA_MAJOR);

  const mcJar = path.join(paths.versionsDir, mcVersion, `${mcVersion}.jar`);
  const fabricMeta = path.join(paths.modsCacheDir, mcVersion, "fabric-api.meta.json");
  const neoforgeMeta = path.join(paths.neoforgeDir, mcVersion, "latest.json");
  const paperMeta = path.join(paths.paperDir, mcVersion, "latest.json");

  const issues: string[] = [];
  if (!java) {
    issues.push(`Java ${MIN_JAVA_MAJOR}+ not found (required for Minecraft ${mcVersion} & Paper ${mcVersion})`);
  }

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    cacheRoot: paths.root,
    mcVersion,
    java,
    cached: {
      minecraftClientJar: fs.existsSync(mcJar),
      fabricApi: fs.existsSync(fabricMeta),
      neoforge: fs.existsSync(neoforgeMeta),
      paperServerJar: fs.existsSync(paperMeta),
    },
    ok: issues.length === 0,
    issues,
  };
}

export interface ProvisionAllResult {
  paths: SpyglassPaths;
  java: JavaInfo;
  minecraft: ProvisionedMinecraft;
  fabric: ProvisionedFabric;
  neoforge?: ProvisionedNeoForge;
  paper: ProvisionedPaper;
}

export interface ProvisionLoaderResult {
  loader: SpyglassLoader;
  paths: SpyglassPaths;
  java: JavaInfo;
  minecraft: ProvisionedMinecraft;
  fabric?: ProvisionedFabric;
  neoforge?: ProvisionedNeoForge;
  paper?: ProvisionedPaper;
}

export async function provisionForLoader(
  loader: SpyglassLoader,
  options?: {
    cacheRoot?: string;
    mcVersion?: string;
    skipAssets?: boolean;
    onProgress?: (p: ProvisionProgress) => void;
  },
): Promise<ProvisionLoaderResult> {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await findJavaRuntime(paths, MIN_JAVA_MAJOR);
  if (!java) {
    throw new Error(
      `Java ${MIN_JAVA_MAJOR}+ is required for Minecraft ${mcVersion}. Install JDK 25+ or set SPYGLASS_JAVA.`,
    );
  }

  const mcPromise = provisionMinecraftClient(paths, mcVersion, options?.onProgress, {
    skipAssets: options?.skipAssets,
  });

  if (loader === "paper") {
    const [minecraft, fabric, paper] = await Promise.all([
      mcPromise,
      provisionFabric(paths, mcVersion),
      provisionPaperServer(paths, mcVersion),
    ]);
    return { loader, paths, java, minecraft, fabric, paper };
  }

  if (loader === "fabric") {
    const [minecraft, fabric] = await Promise.all([mcPromise, provisionFabric(paths, mcVersion)]);
    return { loader, paths, java, minecraft, fabric };
  }

  // NeoForge installer expects the base MC version / libraries directory to exist cleanly
  const minecraft = await mcPromise;
  const neoforge = await provisionNeoForge(paths, java, mcVersion);
  return { loader, paths, java, minecraft, neoforge };
}

export async function provisionAll(options?: {
  cacheRoot?: string;
  mcVersion?: string;
  skipAssets?: boolean;
  includeNeoForge?: boolean;
  onProgress?: (p: ProvisionProgress) => void;
}): Promise<ProvisionAllResult> {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await findJavaRuntime(paths, MIN_JAVA_MAJOR);
  if (!java) {
    throw new Error(
      `Java ${MIN_JAVA_MAJOR}+ is required for Minecraft ${mcVersion}. Install JDK 25+ or set SPYGLASS_JAVA.`,
    );
  }

  const [minecraft, fabric, paper] = await Promise.all([
    provisionMinecraftClient(paths, mcVersion, options?.onProgress, {
      skipAssets: options?.skipAssets,
    }),
    provisionFabric(paths, mcVersion),
    provisionPaperServer(paths, mcVersion),
  ]);

  const neoforge = options?.includeNeoForge
    ? await provisionNeoForge(paths, java, mcVersion)
    : undefined;

  return { paths, java, minecraft, fabric, neoforge, paper };
}

import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson, runWithConcurrency } from "./download.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const PISTON_MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
const RESOURCES_BASE_URL = "https://resources.download.minecraft.net";

export interface MojangRule {
  action: "allow" | "disallow";
  os?: { name?: string; arch?: string; version?: string };
  features?: Record<string, boolean>;
}

export interface MojangLibrary {
  name: string;
  rules?: MojangRule[];
  downloads?: {
    artifact?: {
      path: string;
      sha1: string;
      size: number;
      url: string;
    };
  };
}

export interface MojangVersionManifest {
  id: string;
  mainClass: string;
  javaVersion?: { component: string; majorVersion: number };
  assetIndex: {
    id: string;
    sha1: string;
    size: number;
    totalSize: number;
    url: string;
  };
  downloads: {
    client: { sha1: string; size: number; url: string };
  };
  libraries: MojangLibrary[];
  arguments?: {
    game?: Array<string | { rules: MojangRule[]; value: string | string[] }>;
    jvm?: Array<string | { rules: MojangRule[]; value: string | string[] }>;
  };
}

export interface ProvisionedMinecraft {
  version: string;
  manifest: MojangVersionManifest;
  clientJar: string;
  libraryJars: string[];
  assetIndexId: string;
  assetsDir: string;
  nativesDir: string;
}

export function currentMojangOs(): "windows" | "osx" | "linux" {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "osx";
  return "linux";
}

export function currentMojangArch(): string {
  if (process.arch === "ia32") return "x86";
  if (process.arch === "arm64") return "arm64";
  return "x64";
}

export function evaluateRules(
  rules?: MojangRule[],
  features: Record<string, boolean> = {},
): boolean {
  if (!rules || rules.length === 0) return true;
  const osName = currentMojangOs();
  const osArch = currentMojangArch();
  let allowed = false;

  for (const rule of rules) {
    let matches = true;
    if (rule.os?.name && rule.os.name !== osName) {
      matches = false;
    }
    if (rule.os?.arch && rule.os.arch !== osArch) {
      matches = false;
    }
    if (rule.features) {
      for (const [k, v] of Object.entries(rule.features)) {
        if (Boolean(features[k]) !== v) {
          matches = false;
          break;
        }
      }
    }
    if (matches) {
      allowed = rule.action === "allow";
    }
  }
  return allowed;
}

export async function fetchVersionManifest(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
): Promise<MojangVersionManifest> {
  const versionDir = path.join(paths.versionsDir, mcVersion);
  const manifestPath = path.join(versionDir, `${mcVersion}.json`);
  try {
    const raw = await fsp.readFile(manifestPath, "utf8");
    return JSON.parse(raw) as MojangVersionManifest;
  } catch {
    // Fetch from Mojang Piston Meta
  }

  const top = await fetchJson<{
    versions: Array<{ id: string; url: string; sha1: string }>;
  }>(PISTON_MANIFEST_URL);
  const entry = top.versions.find((v) => v.id === mcVersion);
  if (!entry) {
    throw new Error(`Minecraft version "${mcVersion}" not found in Mojang manifest`);
  }

  await downloadFile({ url: entry.url, dest: manifestPath, sha1: entry.sha1 });
  return JSON.parse(await fsp.readFile(manifestPath, "utf8")) as MojangVersionManifest;
}

export interface ProvisionProgress {
  stage: "manifest" | "client" | "libraries" | "assets" | "fabric" | "paper";
  completed: number;
  total: number;
  detail?: string;
}

export async function provisionMinecraftClient(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
  onProgress?: (p: ProvisionProgress) => void,
  options?: { skipAssets?: boolean },
): Promise<ProvisionedMinecraft> {
  onProgress?.({ stage: "manifest", completed: 0, total: 1, detail: `Fetching MC ${mcVersion}` });
  const manifest = await fetchVersionManifest(paths, mcVersion);
  onProgress?.({ stage: "manifest", completed: 1, total: 1 });

  const versionDir = path.join(paths.versionsDir, mcVersion);
  const clientJar = path.join(versionDir, `${mcVersion}.jar`);
  onProgress?.({ stage: "client", completed: 0, total: 1, detail: "client.jar" });
  await downloadFile({
    url: manifest.downloads.client.url,
    dest: clientJar,
    sha1: manifest.downloads.client.sha1,
  });
  onProgress?.({ stage: "client", completed: 1, total: 1 });

  // Libraries
  const activeLibs = manifest.libraries.filter(
    (lib) => evaluateRules(lib.rules) && Boolean(lib.downloads?.artifact),
  );
  let libsDone = 0;
  const libraryJars: string[] = [];
  await runWithConcurrency(activeLibs, 12, async (lib) => {
    const art = lib.downloads!.artifact!;
    const dest = path.join(paths.librariesDir, ...art.path.split("/"));
    await downloadFile({ url: art.url, dest, sha1: art.sha1 });
    libraryJars.push(dest);
    libsDone++;
    onProgress?.({ stage: "libraries", completed: libsDone, total: activeLibs.length });
  });

  // Asset index + objects
  const assetIndexPath = path.join(paths.assetsDir, "indexes", `${manifest.assetIndex.id}.json`);
  await downloadFile({
    url: manifest.assetIndex.url,
    dest: assetIndexPath,
    sha1: manifest.assetIndex.sha1,
  });

  if (!options?.skipAssets) {
    const verifiedStampPath = path.join(
      paths.assetsDir,
      "indexes",
      `${manifest.assetIndex.id}.verified`,
    );
    let alreadyVerified = false;
    try {
      const stamp = (await fsp.readFile(verifiedStampPath, "utf8")).trim();
      alreadyVerified = stamp === manifest.assetIndex.sha1;
    } catch {
      alreadyVerified = false;
    }

    if (!alreadyVerified) {
      const assetIndex = JSON.parse(await fsp.readFile(assetIndexPath, "utf8")) as {
        objects: Record<string, { hash: string; size: number }>;
      };
      const uniqueHashes = new Map<string, string>();
      for (const obj of Object.values(assetIndex.objects)) {
        uniqueHashes.set(obj.hash, obj.hash.slice(0, 2));
      }
      const entries = [...uniqueHashes.entries()];
      let assetsDone = 0;
      await runWithConcurrency(entries, 16, async ([hash, prefix]) => {
        const dest = path.join(paths.assetsDir, "objects", prefix, hash);
        await downloadFile({
          url: `${RESOURCES_BASE_URL}/${prefix}/${hash}`,
          dest,
          sha1: hash,
        });
        assetsDone++;
        if (assetsDone % 100 === 0 || assetsDone === entries.length) {
          onProgress?.({ stage: "assets", completed: assetsDone, total: entries.length });
        }
      });
      await fsp.writeFile(verifiedStampPath, `${manifest.assetIndex.sha1}\n`, "utf8");
    }
  }

  const nativesDir = path.join(paths.nativesDir, mcVersion);
  await fsp.mkdir(nativesDir, { recursive: true });

  return {
    version: mcVersion,
    manifest,
    clientJar,
    libraryJars,
    assetIndexId: manifest.assetIndex.id,
    assetsDir: paths.assetsDir,
    nativesDir,
  };
}

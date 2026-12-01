import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson } from "./download.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const MODRINTH_API_BASE = "https://api.modrinth.com/v2";
const SODIUM_PROJECT_ID = "AANobbMI";

export interface ProvisionedShowcaseMods {
  mcVersion: string;
  sodiumJar: string | null;
  irisJar: string | null;
  warnings: string[];
}

interface ModrinthVersion {
  id: string;
  version_number: string;
  version_type: "release" | "beta" | "alpha";
  dependencies?: Array<{
    version_id?: string | null;
    project_id?: string | null;
    dependency_type?: string;
  }>;
  files: Array<{ url: string; filename: string; primary: boolean; hashes?: { sha1?: string } }>;
}

async function downloadModrinthVersion(
  slug: string,
  chosen: ModrinthVersion,
  destDir: string,
): Promise<{ jarPath: string; version: string; versionId: string }> {
  const file = chosen.files.find((f) => f.primary) ?? chosen.files[0]!;
  const jarPath = path.join(destDir, file.filename);
  await downloadFile({ url: file.url, dest: jarPath, sha1: file.hashes?.sha1 });
  const metaPath = path.join(destDir, `${slug}.meta.json`);
  await fsp.writeFile(
    metaPath,
    JSON.stringify(
      { id: chosen.id, version: chosen.version_number, file: file.filename },
      null,
      2,
    ),
    "utf8",
  );
  return { jarPath, version: chosen.version_number, versionId: chosen.id };
}

async function readCachedMod(
  slug: string,
  destDir: string,
  expectedVersionId?: string,
): Promise<{ jarPath: string; version: string; versionId?: string } | null> {
  const metaPath = path.join(destDir, `${slug}.meta.json`);
  try {
    const cached = JSON.parse(await fsp.readFile(metaPath, "utf8")) as {
      id?: string;
      version: string;
      file: string;
    };
    if (expectedVersionId && cached.id !== expectedVersionId) {
      return null;
    }
    const candidate = path.join(destDir, cached.file);
    await fsp.access(candidate);
    return { jarPath: candidate, version: cached.version, versionId: cached.id };
  } catch {
    return null;
  }
}

async function fetchModrinthVersions(
  slug: string,
  mcVersion: string,
  loader: "fabric" | "neoforge",
): Promise<ModrinthVersion[]> {
  return fetchJson<ModrinthVersion[]>(
    `${MODRINTH_API_BASE}/project/${slug}/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}&loaders=${encodeURIComponent(JSON.stringify([loader]))}`,
  );
}

/**
 * Optionally provisions compatible Iris + Sodium for MC 26.3 into an isolated showcase mod cache.
 * Resolves Iris first and pins Sodium to Iris's declared required dependency version_id so
 * beta Sodium releases never conflict with stable Iris releases.
 */
export async function provisionShowcaseMods(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
  loader: "fabric" | "neoforge" = "fabric",
): Promise<ProvisionedShowcaseMods> {
  const destDir = path.join(paths.modsCacheDir, `${mcVersion}-${loader}-showcase`);
  await fsp.mkdir(destDir, { recursive: true });
  const warnings: string[] = [];

  let irisJar: string | null = null;
  let sodiumJar: string | null = null;
  let pinnedSodiumVersionId: string | undefined;

  // 1. Resolve Iris first so we can honor its exact compatible Sodium dependency pin
  try {
    const irisVersions = await fetchModrinthVersions("iris", mcVersion, loader);
    const chosenIris =
      irisVersions.find((v) => v.version_type === "release") ?? irisVersions[0];
    if (chosenIris && chosenIris.files.length > 0) {
      const sodiumDep = chosenIris.dependencies?.find(
        (d) =>
          d.dependency_type === "required" &&
          d.project_id === SODIUM_PROJECT_ID &&
          typeof d.version_id === "string" &&
          d.version_id.length > 0,
      );
      pinnedSodiumVersionId = sodiumDep?.version_id ?? undefined;

      const cachedIris = await readCachedMod("iris", destDir, chosenIris.id);
      if (cachedIris) {
        irisJar = cachedIris.jarPath;
      } else {
        irisJar = (await downloadModrinthVersion("iris", chosenIris, destDir)).jarPath;
      }
    } else {
      warnings.push(`Iris not found on Modrinth for MC ${mcVersion} (${loader})`);
    }
  } catch (err) {
    warnings.push(`Failed to fetch Iris: ${err instanceof Error ? err.message : String(err)}`);
  }

  // 2. Resolve Sodium (pinned to Iris's required version_id when available, else latest release)
  try {
    const cachedSodium = await readCachedMod("sodium", destDir, pinnedSodiumVersionId);
    if (cachedSodium) {
      sodiumJar = cachedSodium.jarPath;
    } else if (pinnedSodiumVersionId) {
      const pinned = await fetchJson<ModrinthVersion>(
        `${MODRINTH_API_BASE}/version/${encodeURIComponent(pinnedSodiumVersionId)}`,
      );
      if (pinned && pinned.files.length > 0) {
        sodiumJar = (await downloadModrinthVersion("sodium", pinned, destDir)).jarPath;
      }
    } else {
      const sodiumVersions = await fetchModrinthVersions("sodium", mcVersion, loader);
      const chosenSodium =
        sodiumVersions.find((v) => v.version_type === "release") ?? sodiumVersions[0];
      if (chosenSodium && chosenSodium.files.length > 0) {
        sodiumJar = (await downloadModrinthVersion("sodium", chosenSodium, destDir)).jarPath;
      } else {
        warnings.push(`Sodium not found on Modrinth for MC ${mcVersion} (${loader})`);
      }
    }
  } catch (err) {
    warnings.push(`Failed to fetch Sodium: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { mcVersion, sodiumJar, irisJar, warnings };
}

export interface ResolvedShaderPack {
  name: string;
  path: string;
  source: "local" | "modrinth";
}

/**
 * Resolves a shaderpack from either a local .zip/folder path or a "modrinth:<slug>" specifier
 * (e.g. "modrinth:bsl-shaders", "modrinth:complementary-reimagined").
 */
export async function resolveShaderPack(
  paths: SpyglassPaths,
  spec: string,
  mcVersion = DEFAULT_MC_VERSION,
  baseDir = process.cwd(),
): Promise<ResolvedShaderPack> {
  if (spec.startsWith("modrinth:")) {
    const slug = spec.slice("modrinth:".length).trim();
    if (!slug) {
      throw new Error(`Invalid shaderPack specifier: "${spec}"`);
    }
    const cacheDir = path.join(paths.modsCacheDir, "shaderpacks");
    await fsp.mkdir(cacheDir, { recursive: true });
    const metaPath = path.join(cacheDir, `${slug}.meta.json`);
    try {
      const cached = JSON.parse(await fsp.readFile(metaPath, "utf8")) as {
        file: string;
      };
      const candidate = path.join(cacheDir, cached.file);
      await fsp.access(candidate);
      return { name: cached.file, path: candidate, source: "modrinth" };
    } catch {
      // fetch from Modrinth
    }

    const versions = await fetchJson<Array<ModrinthVersion & { game_versions?: string[] }>>(
      `${MODRINTH_API_BASE}/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(["iris"]))}`,
    );
    const chosen =
      versions.find((v) => v.game_versions?.includes(mcVersion) && v.version_type === "release") ??
      versions.find((v) => v.version_type === "release") ??
      versions[0];
    if (!chosen || chosen.files.length === 0) {
      throw new Error(`No Iris shaderpack found on Modrinth for slug "${slug}"`);
    }
    const file = chosen.files.find((f) => f.primary) ?? chosen.files[0]!;
    const dest = path.join(cacheDir, file.filename);
    await downloadFile({ url: file.url, dest, sha1: file.hashes?.sha1 });
    await fsp.writeFile(
      metaPath,
      JSON.stringify({ id: chosen.id, version: chosen.version_number, file: file.filename }, null, 2),
      "utf8",
    );
    return { name: file.filename, path: dest, source: "modrinth" };
  }

  const resolved = path.isAbsolute(spec) ? spec : path.resolve(baseDir, spec);
  await fsp.access(resolved);
  return { name: path.basename(resolved), path: resolved, source: "local" };
}

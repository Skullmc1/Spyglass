import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { downloadFile, fetchJson, verifyFile } from "./download.js";
import {
  DEFAULT_LENS_RELEASE_TAG,
  DEFAULT_MC_VERSION,
  resolveLensTargetVersion,
  SPYGLASS_GITHUB_REPO,
  SpyglassPaths,
} from "./paths.js";

export type LensClientLoader = "fabric" | "neoforge";

export interface LensManifest {
  version: string;
  generatedAt: string;
  assets: Record<
    string,
    {
      loader: LensClientLoader;
      mcVersion: string;
      sha256: string;
      size: number;
    }
  >;
}

export interface ResolvedLensJar {
  jarPath: string;
  source: "override" | "env" | "local_build" | "release_cache" | "release_download";
  assetName: string;
  releaseTag?: string;
}

export interface EnsureLensJarOptions {
  overridePath?: string;
  releaseRepo?: string;
  releaseTag?: string;
  preferRelease?: boolean;
  forceRefresh?: boolean;
}

interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GitHubReleaseResponse {
  tag_name: string;
  assets: GitHubReleaseAsset[];
}

interface CachedReleasePointer {
  tag: string;
  repo: string;
  updatedAt: string;
  assets: Record<string, { path: string; sha256?: string }>;
}

export function getCanonicalLensAssetName(loader: LensClientLoader, mcVersion = DEFAULT_MC_VERSION): string {
  const target = resolveLensTargetVersion(mcVersion);
  return `spyglass-lens-${loader}-${target}.jar`;
}

function findNewestBuiltJar(libsDir: string, prefix: string): string | null {
  if (!fs.existsSync(libsDir)) return null;
  const entries = fs
    .readdirSync(libsDir)
    .filter(
      (f) =>
        f.startsWith(prefix) &&
        f.endsWith(".jar") &&
        !f.endsWith("-sources.jar") &&
        !f.endsWith("-javadoc.jar") &&
        !f.endsWith("-dev.jar"),
    )
    .map((f) => {
      const full = path.join(libsDir, f);
      return { full, mtimeMs: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries[0]?.full ?? null;
}

export function findLocalLensJar(loader: LensClientLoader, mcVersion = DEFAULT_MC_VERSION): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const target = resolveLensTargetVersion(mcVersion);
  const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
  const versionSuffix = isDefaultLine ? "" : `-${target}`;
  const modDir =
    loader === "neoforge"
      ? `mods/lens-neoforge${versionSuffix}/build/libs`
      : `mods/lens${versionSuffix}/build/libs`;
  const prefix =
    loader === "neoforge"
      ? `spyglass-lens-neoforge${versionSuffix}-`
      : `spyglass-lens${versionSuffix}-`;

  const candidateDirs = [
    path.resolve(here, `../../../${modDir}`),
    path.resolve(here, `../../${modDir}`),
    path.resolve(here, `../${modDir}`),
    path.resolve(process.cwd(), modDir),
  ];

  const seen = new Set<string>();
  for (const dir of candidateDirs) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    const found = findNewestBuiltJar(dir, prefix);
    if (found) return found;
  }
  return null;
}

export function findCachedLensJar(
  paths: SpyglassPaths,
  loader: LensClientLoader,
  mcVersion = DEFAULT_MC_VERSION,
  releaseTag?: string,
): { jarPath: string; releaseTag?: string; sha256?: string } | null {
  const assetName = getCanonicalLensAssetName(loader, mcVersion);

  if (releaseTag && releaseTag !== "latest") {
    const direct = path.join(paths.lensDir, releaseTag, assetName);
    if (fs.existsSync(direct) && fs.statSync(direct).size > 0) {
      return { jarPath: direct, releaseTag };
    }
    return null;
  }

  const pointerPath = path.join(paths.lensDir, "latest.json");
  if (fs.existsSync(pointerPath)) {
    try {
      const pointer = JSON.parse(fs.readFileSync(pointerPath, "utf8")) as CachedReleasePointer;
      const rec = pointer.assets?.[assetName];
      if (rec?.path && fs.existsSync(rec.path) && fs.statSync(rec.path).size > 0) {
        return { jarPath: rec.path, releaseTag: pointer.tag, sha256: rec.sha256 };
      }
    } catch {
      // ignore corrupted pointer
    }
  }

  if (fs.existsSync(paths.lensDir)) {
    const subdirs = fs
      .readdirSync(paths.lensDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .reverse();
    for (const dir of subdirs) {
      const candidate = path.join(paths.lensDir, dir, assetName);
      if (fs.existsSync(candidate) && fs.statSync(candidate).size > 0) {
        return { jarPath: candidate, releaseTag: dir };
      }
    }
  }

  return null;
}

/**
 * Resolves the Spyglass Lens mod JAR for the given loader and Minecraft version.
 * Priority:
 *  1. Explicit overridePath
 *  2. Environment variable (SPYGLASS_LENS_JAR / SPYGLASS_NEOFORGE_LENS_JAR)
 *  3. Local monorepo build (mods/lens*\/build/libs) unless preferRelease is set
 *  4. Cached release JAR in ~/.spyglass/lens/
 *  5. Auto-download from GitHub Releases (Skullmc1/Spyglass) with SHA-256 verification
 */
export async function ensureLensJar(
  paths: SpyglassPaths,
  loader: LensClientLoader = "fabric",
  mcVersion = DEFAULT_MC_VERSION,
  options?: EnsureLensJarOptions,
): Promise<ResolvedLensJar> {
  const assetName = getCanonicalLensAssetName(loader, mcVersion);

  if (options?.overridePath) {
    const resolved = path.resolve(options.overridePath);
    await fsp.access(resolved);
    return { jarPath: resolved, source: "override", assetName };
  }

  const envKey = loader === "neoforge" ? "SPYGLASS_NEOFORGE_LENS_JAR" : "SPYGLASS_LENS_JAR";
  const envPath = process.env[envKey];
  if (envPath && fs.existsSync(envPath)) {
    return { jarPath: path.resolve(envPath), source: "env", assetName };
  }

  const preferRelease = Boolean(options?.preferRelease || process.env.SPYGLASS_PREFER_RELEASE === "1");
  if (!preferRelease) {
    const local = findLocalLensJar(loader, mcVersion);
    if (local) {
      return { jarPath: local, source: "local_build", assetName };
    }
  }

  const repo = options?.releaseRepo ?? process.env.SPYGLASS_RELEASE_REPO ?? SPYGLASS_GITHUB_REPO;
  const requestedTag = options?.releaseTag ?? process.env.SPYGLASS_LENS_TAG ?? DEFAULT_LENS_RELEASE_TAG;

  if (!options?.forceRefresh) {
    const cached = findCachedLensJar(paths, loader, mcVersion, requestedTag);
    if (cached && (await verifyFile(cached.jarPath, { sha256: cached.sha256 }))) {
      return {
        jarPath: cached.jarPath,
        source: "release_cache",
        assetName,
        releaseTag: cached.releaseTag,
      };
    }
  }

  // Fetch from GitHub Releases (fall back to releases/latest if a pinned tag isn't published yet)
  const apiUrl =
    requestedTag === "latest"
      ? `https://api.github.com/repos/${repo}/releases/latest`
      : `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(requestedTag)}`;

  let release: GitHubReleaseResponse;
  try {
    release = await fetchJson<GitHubReleaseResponse>(apiUrl, 20_000);
  } catch (err) {
    if (requestedTag !== "latest" && !options?.releaseTag && !process.env.SPYGLASS_LENS_TAG) {
      try {
        release = await fetchJson<GitHubReleaseResponse>(
          `https://api.github.com/repos/${repo}/releases/latest`,
          20_000,
        );
      } catch {
        const target = resolveLensTargetVersion(mcVersion);
        const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
        const versionSuffix = isDefaultLine ? "" : `-${target}`;
        const modProject = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}` : `mods/lens${versionSuffix}`;
        throw new Error(
          `Could not find local ${assetName} and failed to fetch GitHub Release from ${apiUrl}: ${err instanceof Error ? err.message : String(err)}. Build locally with "./${modProject}/gradlew -p ${modProject} build" or set ${envKey}.`,
        );
      }
    } else {
      const target = resolveLensTargetVersion(mcVersion);
      const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
      const versionSuffix = isDefaultLine ? "" : `-${target}`;
      const modProject = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}` : `mods/lens${versionSuffix}`;
      throw new Error(
        `Could not find local ${assetName} and failed to fetch GitHub Release from ${apiUrl}: ${err instanceof Error ? err.message : String(err)}. Build locally with "./${modProject}/gradlew -p ${modProject} build" or set ${envKey}.`,
      );
    }
  }

  const jarAsset = release.assets.find((a) => a.name === assetName);
  if (!jarAsset) {
    throw new Error(
      `GitHub Release ${release.tag_name} (${repo}) does not contain asset "${assetName}". Available assets: ${release.assets.map((a) => a.name).join(", ") || "none"}.`,
    );
  }

  let expectedSha256: string | undefined;
  const manifestAsset = release.assets.find((a) => a.name === "lens-manifest.json");
  if (manifestAsset) {
    try {
      const manifest = await fetchJson<LensManifest>(manifestAsset.browser_download_url, 15_000);
      expectedSha256 = manifest.assets?.[assetName]?.sha256;
    } catch {
      // Proceed without sha256 if manifest fetch fails transiently
    }
  }

  const dest = path.join(paths.lensDir, release.tag_name, assetName);
  const dl = await downloadFile({
    url: jarAsset.browser_download_url,
    dest,
    sha256: expectedSha256,
  });

  // Update latest.json cache pointer for instant offline reuse
  const pointerPath = path.join(paths.lensDir, "latest.json");
  let pointer: CachedReleasePointer = {
    tag: release.tag_name,
    repo,
    updatedAt: new Date().toISOString(),
    assets: {},
  };
  if (fs.existsSync(pointerPath)) {
    try {
      const existing = JSON.parse(fs.readFileSync(pointerPath, "utf8")) as CachedReleasePointer;
      if (existing.tag === release.tag_name) {
        pointer = existing;
      }
    } catch {
      // reset pointer
    }
  }
  pointer.assets[assetName] = { path: dest, sha256: expectedSha256 };
  pointer.updatedAt = new Date().toISOString();
  await fsp.mkdir(path.dirname(pointerPath), { recursive: true });
  await fsp.writeFile(pointerPath, JSON.stringify(pointer, null, 2), "utf8");

  return {
    jarPath: dest,
    source: dl.cached ? "release_cache" : "release_download",
    assetName,
    releaseTag: release.tag_name,
  };
}

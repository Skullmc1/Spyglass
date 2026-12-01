import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson, runWithConcurrency } from "./download.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const FABRIC_META_BASE = "https://meta.fabricmc.net/v2";
const MODRINTH_API_BASE = "https://api.modrinth.com/v2";

export interface FabricProfile {
  id: string;
  inheritsFrom: string;
  mainClass: string;
  arguments?: { game?: string[]; jvm?: string[] };
  libraries: Array<{
    name: string;
    url?: string;
    sha1?: string;
    sha256?: string;
  }>;
}

export interface ProvisionedFabric {
  mcVersion: string;
  loaderVersion: string;
  profile: FabricProfile;
  libraryJars: string[];
  fabricApiJar: string;
  fabricApiVersion: string;
}

export function mavenCoordToPath(coord: string): string {
  const parts = coord.split(":");
  const group = parts[0]!.replaceAll(".", "/");
  const artifact = parts[1]!;
  const version = parts[2]!;
  const classifier = parts[3] ? `-${parts[3]}` : "";
  return `${group}/${artifact}/${version}/${artifact}-${version}${classifier}.jar`;
}

export async function provisionFabric(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
  preferredLoaderVersion?: string,
): Promise<ProvisionedFabric> {
  let loaderVersion = preferredLoaderVersion;
  if (!loaderVersion) {
    const loaders = await fetchJson<Array<{ loader: { version: string; stable: boolean } }>>(
      `${FABRIC_META_BASE}/versions/loader/${encodeURIComponent(mcVersion)}`,
    );
    const chosen = loaders.find((l) => l.loader.stable) ?? loaders[0];
    if (!chosen) {
      throw new Error(`No Fabric Loader found for Minecraft ${mcVersion}`);
    }
    loaderVersion = chosen.loader.version;
  }

  const profileDir = path.join(paths.versionsDir, `fabric-${loaderVersion}-${mcVersion}`);
  const profilePath = path.join(profileDir, "profile.json");
  let profile: FabricProfile;
  try {
    profile = JSON.parse(await fsp.readFile(profilePath, "utf8")) as FabricProfile;
  } catch {
    profile = await fetchJson<FabricProfile>(
      `${FABRIC_META_BASE}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`,
    );
    await fsp.mkdir(profileDir, { recursive: true });
    await fsp.writeFile(profilePath, JSON.stringify(profile, null, 2), "utf8");
  }

  const libraryJars: string[] = [];
  await runWithConcurrency(profile.libraries, 8, async (lib) => {
    const relPath = mavenCoordToPath(lib.name);
    const baseUrl = (lib.url ?? "https://maven.fabricmc.net/").replace(/\/?$/, "/");
    const dest = path.join(paths.librariesDir, ...relPath.split("/"));
    await downloadFile({
      url: `${baseUrl}${relPath}`,
      dest,
      sha1: lib.sha1,
      sha256: lib.sha256,
    });
    libraryJars.push(dest);
  });

  // Download latest Fabric API for mcVersion from Modrinth
  const modCacheDir = path.join(paths.modsCacheDir, mcVersion);
  await fsp.mkdir(modCacheDir, { recursive: true });
  const metaPath = path.join(modCacheDir, "fabric-api.meta.json");

  let fabricApiJar: string;
  let fabricApiVersion: string;
  try {
    const cached = JSON.parse(await fsp.readFile(metaPath, "utf8")) as {
      version: string;
      file: string;
      sha1?: string;
    };
    const candidate = path.join(modCacheDir, cached.file);
    await fsp.access(candidate);
    fabricApiJar = candidate;
    fabricApiVersion = cached.version;
  } catch {
    const versions = await fetchJson<
      Array<{
        version_number: string;
        files: Array<{ url: string; filename: string; primary: boolean; hashes?: { sha1?: string; sha512?: string } }>;
      }>
    >(
      `${MODRINTH_API_BASE}/project/fabric-api/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}&loaders=${encodeURIComponent(JSON.stringify(["fabric"]))}`,
    );
    const latest = versions[0];
    if (!latest || latest.files.length === 0) {
      throw new Error(`No Fabric API build found on Modrinth for Minecraft ${mcVersion}`);
    }
    const file = latest.files.find((f) => f.primary) ?? latest.files[0]!;
    fabricApiJar = path.join(modCacheDir, file.filename);
    fabricApiVersion = latest.version_number;
    await downloadFile({
      url: file.url,
      dest: fabricApiJar,
      sha1: file.hashes?.sha1,
    });
    await fsp.writeFile(
      metaPath,
      JSON.stringify({ version: fabricApiVersion, file: file.filename, sha1: file.hashes?.sha1 }, null, 2),
      "utf8",
    );
  }

  return {
    mcVersion,
    loaderVersion,
    profile,
    libraryJars,
    fabricApiJar,
    fabricApiVersion,
  };
}

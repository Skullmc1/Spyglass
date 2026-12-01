import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson } from "./download.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const MODRINTH_API_BASE = "https://api.modrinth.com/v2";

export interface ProvisionedShowcaseMods {
  mcVersion: string;
  sodiumJar: string | null;
  irisJar: string | null;
  warnings: string[];
}

async function fetchModrinthMod(
  slug: string,
  mcVersion: string,
  loader: "fabric" | "neoforge",
  destDir: string,
): Promise<{ jarPath: string; version: string } | null> {
  const metaPath = path.join(destDir, `${slug}.meta.json`);
  try {
    const cached = JSON.parse(await fsp.readFile(metaPath, "utf8")) as {
      version: string;
      file: string;
    };
    const candidate = path.join(destDir, cached.file);
    await fsp.access(candidate);
    return { jarPath: candidate, version: cached.version };
  } catch {
    // fetch from Modrinth
  }

  const versions = await fetchJson<
    Array<{
      version_number: string;
      files: Array<{ url: string; filename: string; primary: boolean; hashes?: { sha1?: string } }>;
    }>
  >(
    `${MODRINTH_API_BASE}/project/${slug}/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}&loaders=${encodeURIComponent(JSON.stringify([loader]))}`,
  );
  const chosen = versions[0];
  if (!chosen || chosen.files.length === 0) {
    return null;
  }
  const file = chosen.files.find((f) => f.primary) ?? chosen.files[0]!;
  const jarPath = path.join(destDir, file.filename);
  await downloadFile({ url: file.url, dest: jarPath, sha1: file.hashes?.sha1 });
  await fsp.writeFile(
    metaPath,
    JSON.stringify({ version: chosen.version_number, file: file.filename }, null, 2),
    "utf8",
  );
  return { jarPath, version: chosen.version_number };
}

/**
 * Optionally provisions Sodium + Iris for MC 26.3 into an isolated showcase mod cache.
 * Gracefully degrades with warnings if either mod isn't available for the target version/loader.
 */
export async function provisionShowcaseMods(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
  loader: "fabric" | "neoforge" = "fabric",
): Promise<ProvisionedShowcaseMods> {
  const destDir = path.join(paths.modsCacheDir, `${mcVersion}-${loader}-showcase`);
  await fsp.mkdir(destDir, { recursive: true });
  const warnings: string[] = [];

  let sodiumJar: string | null = null;
  let irisJar: string | null = null;

  try {
    const s = await fetchModrinthMod("sodium", mcVersion, loader, destDir);
    if (s) sodiumJar = s.jarPath;
    else warnings.push(`Sodium not found on Modrinth for MC ${mcVersion} (${loader})`);
  } catch (err) {
    warnings.push(`Failed to fetch Sodium: ${err instanceof Error ? err.message : String(err)}`);
  }

  try {
    const i = await fetchModrinthMod("iris", mcVersion, loader, destDir);
    if (i) irisJar = i.jarPath;
    else warnings.push(`Iris not found on Modrinth for MC ${mcVersion} (${loader})`);
  } catch (err) {
    warnings.push(`Failed to fetch Iris: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { mcVersion, sodiumJar, irisJar, warnings };
}

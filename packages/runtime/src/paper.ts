import fsp from "node:fs/promises";
import path from "node:path";
import { downloadFile, fetchJson } from "./download.js";
import { DEFAULT_MC_VERSION, SpyglassPaths } from "./paths.js";

const PAPER_FILL_V3 = "https://fill.papermc.io/v3";

interface PaperBuildV3 {
  id: number;
  channel: string;
  time: string;
  downloads: {
    "server:default"?: {
      name: string;
      size: number;
      url: string;
      checksums?: { sha256?: string };
    };
  };
}

export interface ProvisionedPaper {
  mcVersion: string;
  build: number;
  jarPath: string;
  sha256?: string;
}

export async function provisionPaperServer(
  paths: SpyglassPaths,
  mcVersion = DEFAULT_MC_VERSION,
  options?: { forceRefresh?: boolean },
): Promise<ProvisionedPaper> {
  const dir = path.join(paths.paperDir, mcVersion);
  const metaPath = path.join(dir, "latest.json");

  if (!options?.forceRefresh) {
    try {
      const cached = JSON.parse(await fsp.readFile(metaPath, "utf8")) as ProvisionedPaper;
      await fsp.access(cached.jarPath);
      return cached;
    } catch {
      // fetch fresh
    }
  }

  const builds = await fetchJson<PaperBuildV3[]>(
    `${PAPER_FILL_V3}/projects/paper/versions/${encodeURIComponent(mcVersion)}/builds`,
  );
  const chosen =
    builds.find((b) => b.channel === "STABLE" && b.downloads["server:default"]) ??
    builds.find((b) => b.downloads["server:default"]);

  if (!chosen || !chosen.downloads["server:default"]) {
    throw new Error(`No downloadable Paper build found for Minecraft ${mcVersion}`);
  }

  const dl = chosen.downloads["server:default"];
  const jarPath = path.join(dir, dl.name);
  await downloadFile({
    url: dl.url,
    dest: jarPath,
    sha256: dl.checksums?.sha256,
  });

  const result: ProvisionedPaper = {
    mcVersion,
    build: chosen.id,
    jarPath,
    sha256: dl.checksums?.sha256,
  };
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(metaPath, JSON.stringify(result, null, 2), "utf8");
  return result;
}

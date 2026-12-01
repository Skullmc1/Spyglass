import os from "node:os";
import path from "node:path";

export const DEFAULT_MC_VERSION = "26.3";
export const MIN_JAVA_MAJOR = 25;

export interface SpyglassPaths {
  root: string;
  javaDir: string;
  minecraftDir: string;
  versionsDir: string;
  librariesDir: string;
  assetsDir: string;
  nativesDir: string;
  modsCacheDir: string;
  paperDir: string;
  neoforgeDir: string;
  instancesDir: string;
}

export function getSpyglassPaths(customRoot?: string): SpyglassPaths {
  const root = path.resolve(
    customRoot ?? process.env.SPYGLASS_HOME ?? path.join(os.homedir(), ".spyglass"),
  );
  const minecraftDir = path.join(root, "minecraft");
  return {
    root,
    javaDir: path.join(root, "java"),
    minecraftDir,
    versionsDir: path.join(minecraftDir, "versions"),
    librariesDir: path.join(minecraftDir, "libraries"),
    assetsDir: path.join(minecraftDir, "assets"),
    nativesDir: path.join(minecraftDir, "natives"),
    modsCacheDir: path.join(minecraftDir, "mods"),
    paperDir: path.join(root, "paper"),
    neoforgeDir: path.join(root, "neoforge"),
    instancesDir: path.join(root, "instances"),
  };
}

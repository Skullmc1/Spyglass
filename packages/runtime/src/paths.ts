import os from "node:os";
import path from "node:path";

export const DEFAULT_MC_VERSION = "26.3";
export const SUPPORTED_MC_VERSIONS = ["26.3", "1.21.11", "1.21.8", "1.21.4", "1.21.1"] as const;
export const SPYGLASS_GITHUB_REPO = "Skullmc1/Spyglass";
export const DEFAULT_LENS_RELEASE_TAG = "v0.5.0";
export const MIN_JAVA_MAJOR = 25;

/**
 * Maps any Minecraft version (including minor/patch variants like 1.21, 1.21.3, 1.21.6, 1.21.10)
 * to the corresponding Spyglass Lens API family build.
 */
export function resolveLensTargetVersion(mcVersion: string): string {
  const parts = mcVersion.split(".").map((n) => Number.parseInt(n, 10));
  const major = parts[0] ?? 26;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;

  if (major >= 26) {
    return DEFAULT_MC_VERSION;
  }
  if (major === 1 && minor === 21) {
    if (patch <= 1) return "1.21.1";
    if (patch <= 4) return "1.21.4";
    if (patch <= 8) return "1.21.8";
    return "1.21.11";
  }
  return mcVersion;
}

export interface JavaVersionRange {
  minMajor: number;
  maxMajor?: number;
  preferredMajor: number;
}

export function getJavaVersionRange(mcVersion: string): JavaVersionRange {
  const parts = mcVersion.split(".").map((n) => Number.parseInt(n, 10));
  const major = parts[0] ?? 26;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (major >= 26) {
    return { minMajor: 25, preferredMajor: 25 };
  }
  if (major === 1 && (minor >= 21 || (minor === 20 && patch >= 5))) {
    // NeoForge 21.x ASM 9.8 supports up to Java 25 (classfile 69); Java 21 LTS is ideal
    return { minMajor: 21, maxMajor: 25, preferredMajor: 21 };
  }
  return { minMajor: 17, maxMajor: 21, preferredMajor: 17 };
}

export function getRequiredJavaMajor(mcVersion: string): number {
  return getJavaVersionRange(mcVersion).minMajor;
}

export interface SpyglassPaths {
  root: string;
  javaDir: string;
  minecraftDir: string;
  versionsDir: string;
  librariesDir: string;
  assetsDir: string;
  nativesDir: string;
  modsCacheDir: string;
  lensDir: string;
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
    lensDir: path.join(root, "lens"),
    paperDir: path.join(root, "paper"),
    neoforgeDir: path.join(root, "neoforge"),
    instancesDir: path.join(root, "instances"),
  };
}

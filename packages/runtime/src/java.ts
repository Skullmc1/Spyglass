import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { downloadFile } from "./download.js";
import { MIN_JAVA_MAJOR, SpyglassPaths } from "./paths.js";

const execFileAsync = promisify(execFile);

export interface JavaInfo {
  executable: string;
  majorVersion: number;
  rawVersion: string;
  source: "env" | "path" | "system" | "managed";
}

export function parseJavaMajorVersion(output: string): { major: number; raw: string } | null {
  const match = output.match(/version\s+"([^"]+)"/i);
  if (!match) return null;
  const raw = match[1]!;
  const parts = raw.split(/[._+-]/);
  const first = Number.parseInt(parts[0] ?? "", 10);
  if (Number.isNaN(first)) return null;
  if (first === 1 && parts[1]) {
    const second = Number.parseInt(parts[1], 10);
    return Number.isNaN(second) ? null : { major: second, raw };
  }
  return { major: first, raw };
}

export async function probeJava(
  executable: string,
  source: JavaInfo["source"],
): Promise<JavaInfo | null> {
  try {
    const { stdout, stderr } = await execFileAsync(executable, ["-version"], {
      timeout: 5000,
    });
    const combined = `${stdout}\n${stderr}`;
    const parsed = parseJavaMajorVersion(combined);
    if (!parsed) return null;
    return {
      executable,
      majorVersion: parsed.major,
      rawVersion: parsed.raw,
      source,
    };
  } catch {
    return null;
  }
}

function collectManagedJavaCandidates(javaDir: string, exeName: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(javaDir)) return out;
  for (const entry of fs.readdirSync(javaDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const base = path.join(javaDir, entry.name);
    out.push(path.join(base, "bin", exeName));
    out.push(path.join(base, "Contents", "Home", "bin", exeName));
    // One level deeper for extracted Adoptium folders (e.g., temurin-21/jdk-21.0.x+y/bin/java)
    try {
      for (const sub of fs.readdirSync(base, { withFileTypes: true })) {
        if (!sub.isDirectory()) continue;
        const subDir = path.join(base, sub.name);
        out.push(path.join(subDir, "bin", exeName));
        out.push(path.join(subDir, "Contents", "Home", "bin", exeName));
      }
    } catch {
      // ignore
    }
  }
  return out;
}

export async function findJavaRuntime(
  paths: SpyglassPaths,
  minMajor = MIN_JAVA_MAJOR,
  maxMajor?: number,
): Promise<JavaInfo | null> {
  const exeName = process.platform === "win32" ? "java.exe" : "java";
  const candidates: Array<{ exe: string; source: JavaInfo["source"] }> = [];

  if (process.env.SPYGLASS_JAVA) {
    candidates.push({ exe: process.env.SPYGLASS_JAVA, source: "env" });
  }
  if (process.env.JAVA_HOME) {
    candidates.push({ exe: path.join(process.env.JAVA_HOME, "bin", exeName), source: "env" });
  }

  for (const exe of collectManagedJavaCandidates(paths.javaDir, exeName)) {
    candidates.push({ exe, source: "managed" });
  }

  // PATH
  candidates.push({ exe: exeName, source: "path" });

  // Common Windows/macOS/Linux JDK locations
  if (process.platform === "win32") {
    for (const base of [
      "C:\\Program Files\\Java",
      "C:\\Program Files\\Eclipse Adoptium",
      "C:\\Program Files\\Microsoft",
    ]) {
      if (fs.existsSync(base)) {
        for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            candidates.push({ exe: path.join(base, entry.name, "bin", exeName), source: "system" });
          }
        }
      }
    }
  }

  let best: JavaInfo | null = null;
  const seen = new Set<string>();
  for (const c of candidates) {
    const key = c.exe.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const info = await probeJava(c.exe, c.source);
    if (!info) continue;
    if (info.majorVersion < minMajor) continue;
    if (maxMajor !== undefined && info.majorVersion > maxMajor) continue;
    if (!best || info.majorVersion > best.majorVersion) {
      best = info;
    }
  }
  return best;
}

function adoptiumOs(): string {
  if (process.platform === "win32") return "windows";
  if (process.platform === "darwin") return "mac";
  return "linux";
}

function adoptiumArch(): string {
  if (process.arch === "arm64") return "aarch64";
  return "x64";
}

/**
 * Finds a compatible JDK in [minMajor, maxMajor], or automatically downloads and caches
 * Eclipse Adoptium Temurin JDK <preferredMajor> into ~/.spyglass/java/temurin-<major>/.
 */
export async function ensureJavaRuntime(
  paths: SpyglassPaths,
  minMajor = MIN_JAVA_MAJOR,
  maxMajor?: number,
  preferredMajor = minMajor,
): Promise<JavaInfo> {
  const existing = await findJavaRuntime(paths, minMajor, maxMajor);
  if (existing) return existing;

  const osName = adoptiumOs();
  const archName = adoptiumArch();
  const ext = process.platform === "win32" ? "zip" : "tar.gz";
  const targetDir = path.join(paths.javaDir, `temurin-${preferredMajor}`);
  const archivePath = path.join(paths.javaDir, `temurin-${preferredMajor}.${ext}`);

  await fsp.mkdir(targetDir, { recursive: true });
  const url = `https://api.adoptium.net/v3/binary/latest/${preferredMajor}/ga/${osName}/${archName}/jdk/hotspot/normal/eclipse`;
  await downloadFile({ url, dest: archivePath });

  await execFileAsync("tar", ["-xf", archivePath, "-C", targetDir], { timeout: 120_000 });
  await fsp.rm(archivePath, { force: true });

  const provisioned = await findJavaRuntime(paths, minMajor, maxMajor);
  if (!provisioned) {
    throw new Error(
      `Provisioned Temurin JDK ${preferredMajor} into ${targetDir} but failed to locate a compatible java executable.`,
    );
  }
  return provisioned;
}

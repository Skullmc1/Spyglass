import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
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

export async function findJavaRuntime(
  paths: SpyglassPaths,
  minMajor = MIN_JAVA_MAJOR,
): Promise<JavaInfo | null> {
  const exeName = process.platform === "win32" ? "java.exe" : "java";
  const candidates: Array<{ exe: string; source: JavaInfo["source"] }> = [];

  if (process.env.SPYGLASS_JAVA) {
    candidates.push({ exe: process.env.SPYGLASS_JAVA, source: "env" });
  }
  if (process.env.JAVA_HOME) {
    candidates.push({ exe: path.join(process.env.JAVA_HOME, "bin", exeName), source: "env" });
  }

  // Managed cache dir
  if (fs.existsSync(paths.javaDir)) {
    for (const entry of fs.readdirSync(paths.javaDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        candidates.push({
          exe: path.join(paths.javaDir, entry.name, "bin", exeName),
          source: "managed",
        });
      }
    }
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
    if (info && info.majorVersion >= minMajor) {
      if (!best || info.majorVersion > best.majorVersion) {
        best = info;
      }
    }
  }
  return best;
}

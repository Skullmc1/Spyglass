import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getSpyglassPaths, SpyglassPaths } from "./paths.js";

export interface ManagedProcessRecord {
  pid: number;
  role: "client" | "server";
  parentPid: number;
  startedAt: string;
  instanceDir?: string;
}

function getRegistryPath(paths: SpyglassPaths = getSpyglassPaths()): string {
  return path.join(paths.root, "active-pids.json");
}

export function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code === "EPERM";
  }
}

export function killProcessTreeSync(pid: number): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/F", "/T", "/PID", String(pid)], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5_000,
      });
    } catch {
      // fall back below
    }
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      // already exited
    }
    return;
  }

  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // not a process group leader or already gone
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    // already exited
  }
}

function readRegistry(paths: SpyglassPaths): ManagedProcessRecord[] {
  const regPath = getRegistryPath(paths);
  try {
    const raw = fs.readFileSync(regPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is ManagedProcessRecord =>
        Boolean(r) &&
        typeof r === "object" &&
        typeof r.pid === "number" &&
        typeof r.parentPid === "number" &&
        (r.role === "client" || r.role === "server"),
    );
  } catch {
    return [];
  }
}

function writeRegistry(paths: SpyglassPaths, records: ManagedProcessRecord[]): void {
  const regPath = getRegistryPath(paths);
  try {
    fs.mkdirSync(path.dirname(regPath), { recursive: true });
    fs.writeFileSync(regPath, JSON.stringify(records, null, 2) + "\n", "utf8");
  } catch {
    // best-effort registry persistence
  }
}

export function registerManagedProcess(
  record: ManagedProcessRecord,
  paths: SpyglassPaths = getSpyglassPaths(),
): void {
  const existing = readRegistry(paths).filter((r) => r.pid !== record.pid && isPidAlive(r.pid));
  existing.push(record);
  writeRegistry(paths, existing);
}

export function unregisterManagedProcess(
  pid: number,
  paths: SpyglassPaths = getSpyglassPaths(),
): void {
  if (!Number.isInteger(pid) || pid <= 0) return;
  const existing = readRegistry(paths);
  const next = existing.filter((r) => r.pid !== pid && isPidAlive(r.pid));
  if (next.length !== existing.length) {
    writeRegistry(paths, next);
  }
}

/**
 * Kills any Spyglass client/server processes whose parent Node process has already exited.
 */
export function reapOrphanedProcesses(
  paths: SpyglassPaths = getSpyglassPaths(),
): { reapedPids: number[]; remainingActive: number } {
  const records = readRegistry(paths);
  if (records.length === 0) {
    return { reapedPids: [], remainingActive: 0 };
  }

  const reapedPids: number[] = [];
  const stillActive: ManagedProcessRecord[] = [];

  for (const rec of records) {
    if (!isPidAlive(rec.pid)) {
      continue;
    }
    if (rec.parentPid !== process.pid && !isPidAlive(rec.parentPid)) {
      killProcessTreeSync(rec.pid);
      reapedPids.push(rec.pid);
    } else {
      stillActive.push(rec);
    }
  }

  writeRegistry(paths, stillActive);
  return { reapedPids, remainingActive: stillActive.length };
}

/**
 * Terminates all tracked Spyglass processes (used by `spyglass stop`).
 */
export function stopAllTrackedProcesses(
  paths: SpyglassPaths = getSpyglassPaths(),
): ManagedProcessRecord[] {
  const records = readRegistry(paths);
  const stopped: ManagedProcessRecord[] = [];
  for (const rec of records) {
    if (isPidAlive(rec.pid)) {
      killProcessTreeSync(rec.pid);
      stopped.push(rec);
    }
  }
  writeRegistry(paths, []);
  return stopped;
}

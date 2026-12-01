import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const USER_AGENT = "Spyglass/0.1.0 (https://github.com/spyglass)";

export interface DownloadOptions {
  url: string;
  dest: string;
  sha1?: string;
  sha256?: string;
}

export async function fileHash(filePath: string, algo: "sha1" | "sha256"): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algo);
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

export async function verifyFile(
  filePath: string,
  expected?: { sha1?: string; sha256?: string },
): Promise<boolean> {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size === 0) return false;
    if (expected?.sha256) {
      return (await fileHash(filePath, "sha256")) === expected.sha256.toLowerCase();
    }
    if (expected?.sha1) {
      return (await fileHash(filePath, "sha1")) === expected.sha1.toLowerCase();
    }
    return true;
  } catch {
    return false;
  }
}

export async function fetchJson<T>(url: string, timeoutMs = 20_000): Promise<T> {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}: ${await res.text().catch(() => "")}`);
  }
  return (await res.json()) as T;
}

export async function downloadFile(opts: DownloadOptions): Promise<{ cached: boolean }> {
  if (await verifyFile(opts.dest, { sha1: opts.sha1, sha256: opts.sha256 })) {
    return { cached: true };
  }

  await fsp.mkdir(path.dirname(opts.dest), { recursive: true });
  const tmpPath = `${opts.dest}.${process.pid}.${Date.now()}.tmp`;

  try {
    const res = await fetch(opts.url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(120_000),
    });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} downloading ${opts.url}`);
    }

    const nodeStream = Readable.fromWeb(res.body as unknown as import("node:stream/web").ReadableStream);
    await pipeline(nodeStream, fs.createWriteStream(tmpPath));

    if (opts.sha256) {
      const actual = await fileHash(tmpPath, "sha256");
      if (actual !== opts.sha256.toLowerCase()) {
        throw new Error(`SHA256 mismatch for ${opts.url}: expected ${opts.sha256}, got ${actual}`);
      }
    } else if (opts.sha1) {
      const actual = await fileHash(tmpPath, "sha1");
      if (actual !== opts.sha1.toLowerCase()) {
        throw new Error(`SHA1 mismatch for ${opts.url}: expected ${opts.sha1}, got ${actual}`);
      }
    }

    await fsp.rename(tmpPath, opts.dest);
    return { cached: false };
  } catch (err) {
    await fsp.rm(tmpPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) return;
      await worker(items[idx]!, idx);
    }
  });
  await Promise.all(runners);
}

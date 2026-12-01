#!/usr/bin/env node
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(await fsp.readFile(path.join(root, "package.json"), "utf8"));
const outDir = path.resolve(root, process.argv[2] ?? "dist/release-assets");

const TARGETS = [
  { loader: "fabric", mcVersion: "26.3", dir: "mods/lens/build/libs", prefix: "spyglass-lens-" },
  {
    loader: "neoforge",
    mcVersion: "26.3",
    dir: "mods/lens-neoforge/build/libs",
    prefix: "spyglass-lens-neoforge-",
  },
  {
    loader: "fabric",
    mcVersion: "1.21.1",
    dir: "mods/lens-1.21.1/build/libs",
    prefix: "spyglass-lens-1.21.1-",
  },
  {
    loader: "neoforge",
    mcVersion: "1.21.1",
    dir: "mods/lens-neoforge-1.21.1/build/libs",
    prefix: "spyglass-lens-neoforge-1.21.1-",
  },
  {
    loader: "fabric",
    mcVersion: "1.21.4",
    dir: "mods/lens-1.21.4/build/libs",
    prefix: "spyglass-lens-1.21.4-",
  },
  {
    loader: "neoforge",
    mcVersion: "1.21.4",
    dir: "mods/lens-neoforge-1.21.4/build/libs",
    prefix: "spyglass-lens-neoforge-1.21.4-",
  },
  {
    loader: "fabric",
    mcVersion: "1.21.8",
    dir: "mods/lens-1.21.8/build/libs",
    prefix: "spyglass-lens-1.21.8-",
  },
  {
    loader: "neoforge",
    mcVersion: "1.21.8",
    dir: "mods/lens-neoforge-1.21.8/build/libs",
    prefix: "spyglass-lens-neoforge-1.21.8-",
  },
  {
    loader: "fabric",
    mcVersion: "1.21.11",
    dir: "mods/lens-1.21.11/build/libs",
    prefix: "spyglass-lens-1.21.11-",
  },
  {
    loader: "neoforge",
    mcVersion: "1.21.11",
    dir: "mods/lens-neoforge-1.21.11/build/libs",
    prefix: "spyglass-lens-neoforge-1.21.11-",
  },
];

function findNewestJar(libsDir, prefix) {
  if (!fs.existsSync(libsDir)) return null;
  const matches = fs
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
  return matches[0]?.full ?? null;
}

await fsp.rm(outDir, { recursive: true, force: true });
await fsp.mkdir(outDir, { recursive: true });

const manifest = {
  version: process.env.SPYGLASS_RELEASE_VERSION ?? `v${pkg.version}`,
  generatedAt: new Date().toISOString(),
  assets: {},
};

for (const t of TARGETS) {
  const libsDir = path.join(root, t.dir);
  const jar = findNewestJar(libsDir, t.prefix);
  if (!jar) {
    throw new Error(`Missing built Lens JAR in ${libsDir} (prefix ${t.prefix}). Run Gradle build first.`);
  }
  const canonicalName = `spyglass-lens-${t.loader}-${t.mcVersion}.jar`;
  const dest = path.join(outDir, canonicalName);
  await fsp.copyFile(jar, dest);
  const buf = await fsp.readFile(dest);
  const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
  manifest.assets[canonicalName] = {
    loader: t.loader,
    mcVersion: t.mcVersion,
    sha256,
    size: buf.length,
  };
  console.log(`Staged ${canonicalName} (${(buf.length / 1024).toFixed(1)} KB, sha256=${sha256.slice(0, 12)}...)`);
}

const manifestPath = path.join(outDir, "lens-manifest.json");
await fsp.writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log(`Wrote manifest -> ${manifestPath}`);

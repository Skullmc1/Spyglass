#!/usr/bin/env node
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "bin", "spyglass.mjs");

await fsp.mkdir(path.dirname(outFile), { recursive: true });

const res = await build({
  entryPoints: [path.join(root, "packages", "cli", "src", "index.ts")],
  outfile: outFile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  minify: false,
  sourcemap: false,
  external: [
    "@modelcontextprotocol/sdk",
    "@modelcontextprotocol/sdk/*",
    "sharp",
    "ws",
    "yaml",
    "zod",
  ],
  logLevel: "info",
});

// Ensure executable bit on POSIX
await fsp.chmod(outFile, 0o755).catch(() => {});
const stat = await fsp.stat(outFile);
console.log(`Bundled standalone CLI -> ${outFile} (${(stat.size / 1024).toFixed(1)} KB)`);
if (res.warnings.length > 0) {
  console.warn(`Warnings: ${res.warnings.length}`);
}

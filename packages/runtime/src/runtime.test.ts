import { spawn } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildIrisProperties,
  ensureLensJar,
  evaluateRules,
  findCachedLensJar,
  getCanonicalLensAssetName,
  getRequiredJavaMajor,
  getSpyglassPaths,
  isPidAlive,
  mavenCoordToPath,
  mergeClasspath,
  offlinePlayerUuid,
  parseJavaMajorVersion,
  parseNeoForgeVersionsFromMetadata,
  patchOptionsTxtResourcePacks,
  reapOrphanedProcesses,
  registerManagedProcess,
  resolveLensTargetVersion,
  resolveNeoForgeArgs,
  resolveSkinSpec,
  stopAllTrackedProcesses,
} from "./index.js";

describe("@spyglass/runtime", () => {
  it("parses Java 25 and 26 version strings", () => {
    expect(parseJavaMajorVersion('java version "26.0.1" 2026-04-21')).toEqual({
      major: 26,
      raw: "26.0.1",
    });
    expect(parseJavaMajorVersion('openjdk version "25.0.2" 2026-01-20')).toEqual({
      major: 25,
      raw: "25.0.2",
    });
    expect(parseJavaMajorVersion('java version "1.8.0_401"')).toEqual({
      major: 8,
      raw: "1.8.0_401",
    });
  });

  it("converts maven coordinates to paths", () => {
    expect(mavenCoordToPath("net.fabricmc:fabric-loader:0.20.1")).toBe(
      "net/fabricmc/fabric-loader/0.20.1/fabric-loader-0.20.1.jar",
    );
    expect(mavenCoordToPath("org.lwjgl:lwjgl:3.4.3:natives-windows")).toBe(
      "org/lwjgl/lwjgl/3.4.3/lwjgl-3.4.3-natives-windows.jar",
    );
  });

  it("deduplicates classpath giving Fabric libraries precedence", () => {
    const libDir = path.resolve("/cache/libraries");
    const fabricAsm = path.join(libDir, "org", "ow2", "asm", "asm", "9.10.1", "asm-9.10.1.jar");
    const vanillaAsm = path.join(libDir, "org", "ow2", "asm", "asm", "9.6", "asm-9.6.jar");
    const clientJar = path.resolve("/cache/versions/26.3/26.3.jar");

    const merged = mergeClasspath(libDir, [fabricAsm], [vanillaAsm], clientJar);
    expect(merged).toEqual([fabricAsm, clientJar]);
  });

  it("computes deterministic offline UUID", () => {
    const u1 = offlinePlayerUuid("SpyglassCam");
    const u2 = offlinePlayerUuid("SpyglassCam");
    expect(u1).toBe(u2);
    expect(u1).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-3[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("evaluates Mojang OS rules", () => {
    expect(evaluateRules(undefined)).toBe(true);
    expect(evaluateRules([{ action: "allow", os: { name: "nonexistent-os" } }])).toBe(false);
  });

  it("parses NeoForge versions from maven-metadata.xml for MC 26.3 and legacy 1.21.4", () => {
    const xml = `
      <metadata><versioning><versions>
        <version>21.4.120-beta</version>
        <version>21.4.125</version>
        <version>26.3.0.100</version>
        <version>26.3.0.118</version>
      </versions></versioning></metadata>
    `;
    expect(parseNeoForgeVersionsFromMetadata(xml, "26.3")).toEqual(["26.3.0.100", "26.3.0.118"]);
    expect(parseNeoForgeVersionsFromMetadata(xml, "1.21.4")).toEqual(["21.4.120-beta", "21.4.125"]);
  });

  it("resolves NeoForge argument templates and optional classpath clientJar omission", () => {
    const resolved = resolveNeoForgeArgs(
      [
        "-DlibraryDirectory=${library_directory}",
        { rules: [{ action: "allow", os: { name: "nonexistent-os" } }], value: "--skipped" },
        { value: ["--versionName", "${version_name}"] },
      ],
      { library_directory: "/cache/libraries", version_name: "neoforge-26.3.0.118" },
    );
    expect(resolved).toEqual([
      "-DlibraryDirectory=/cache/libraries",
      "--versionName",
      "neoforge-26.3.0.118",
    ]);

    const libDir = path.resolve("/cache/libraries");
    const nfLib = path.join(libDir, "net", "neoforged", "fml", "10.0.1", "fml-10.0.1.jar");
    expect(mergeClasspath(libDir, [nfLib], [])).toEqual([nfLib]);
  });

  it("patches options.txt resourcePacks and generates iris.properties cleanly", () => {
    const base = "maxFps:120\nresourcePacks:[\"vanilla\"]\n";
    const patched = patchOptionsTxtResourcePacks(base, ["custom-ui.zip", "my-pack"]);
    expect(patched).toContain('resourcePacks:["vanilla","file/custom-ui.zip","file/my-pack"]');

    const added = patchOptionsTxtResourcePacks("maxFps:120\n", ["pack.zip"]);
    expect(added).toContain('resourcePacks:["vanilla","file/pack.zip"]');

    expect(buildIrisProperties("BSL_v10.1.8.zip")).toContain("shaderPack=BSL_v10.1.8.zip\nenableShaders=true");
    expect(buildIrisProperties(null)).toContain("enableShaders=false");

    expect(getRequiredJavaMajor("26.3")).toBe(25);
    expect(getRequiredJavaMajor("1.21.4")).toBe(21);
    expect(getRequiredJavaMajor("1.20.4")).toBe(17);
  });

  it("computes canonical Lens asset names and resolves cached/override Lens JARs", async () => {
    expect(resolveLensTargetVersion("26.3")).toBe("26.3");
    expect(resolveLensTargetVersion("1.21")).toBe("1.21.1");
    expect(resolveLensTargetVersion("1.21.1")).toBe("1.21.1");
    expect(resolveLensTargetVersion("1.21.3")).toBe("1.21.4");
    expect(resolveLensTargetVersion("1.21.4")).toBe("1.21.4");
    expect(resolveLensTargetVersion("1.21.5")).toBe("1.21.8");
    expect(resolveLensTargetVersion("1.21.8")).toBe("1.21.8");
    expect(resolveLensTargetVersion("1.21.10")).toBe("1.21.11");
    expect(resolveLensTargetVersion("1.21.11")).toBe("1.21.11");
    expect(getCanonicalLensAssetName("fabric", "26.3")).toBe("spyglass-lens-fabric-26.3.jar");
    expect(getCanonicalLensAssetName("fabric", "1.21")).toBe("spyglass-lens-fabric-1.21.1.jar");
    expect(getCanonicalLensAssetName("neoforge", "1.21.4")).toBe("spyglass-lens-neoforge-1.21.4.jar");
    expect(getCanonicalLensAssetName("neoforge", "1.21.10")).toBe("spyglass-lens-neoforge-1.21.11.jar");

    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-lens-cache-"));
    try {
      const paths = getSpyglassPaths(tmpRoot);
      const fakeJar = path.join(paths.lensDir, "v0.6.0", "spyglass-lens-fabric-26.3.jar");
      await fsp.mkdir(path.dirname(fakeJar), { recursive: true });
      await fsp.writeFile(fakeJar, Buffer.from("PK\x03\x04dummy-jar"));

      const cached = findCachedLensJar(paths, "fabric", "26.3");
      expect(cached?.jarPath).toBe(fakeJar);
      expect(cached?.releaseTag).toBe("v0.6.0");

      const resolvedCached = await ensureLensJar(paths, "fabric", "26.3", { preferRelease: true });
      expect(resolvedCached.source).toBe("release_cache");
      expect(resolvedCached.jarPath).toBe(fakeJar);

      const resolvedOverride = await ensureLensJar(paths, "fabric", "26.3", { overridePath: fakeJar });
      expect(resolvedOverride.source).toBe("override");
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("tracks and reaps orphaned child processes whose parent PID exited", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-pids-"));
    const paths = getSpyglassPaths(tmpRoot);
    const dummy = spawn(process.execPath, ["-e", "setInterval(() => {}, 10000)"], {
      stdio: "ignore",
      windowsHide: true,
    });
    try {
      expect(dummy.pid).toBeGreaterThan(0);
      expect(isPidAlive(dummy.pid!)).toBe(true);

      // Register with a nonexistent parent PID to simulate a crashed parent MCP process
      registerManagedProcess(
        {
          pid: dummy.pid!,
          role: "client",
          parentPid: 999_999_991,
          startedAt: new Date().toISOString(),
        },
        paths,
      );

      const reaped = reapOrphanedProcesses(paths);
      expect(reaped.reapedPids).toContain(dummy.pid!);
      expect(reaped.remainingActive).toBe(0);

      // Wait briefly for OS exit and verify stopAllTrackedProcesses reports clean state
      await new Promise((r) => setTimeout(r, 150));
      expect(isPidAlive(dummy.pid!)).toBe(false);
      expect(stopAllTrackedProcesses(paths)).toEqual([]);
    } finally {
      try {
        dummy.kill("SIGKILL");
      } catch {
        // already reaped
      }
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it("generates and resolves preset skins, capes, and local PNG skin files", async () => {
    const tmpRoot = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-skins-"));
    try {
      const knight = await resolveSkinSpec("preset:knight", { cape: "preset:royal" });
      expect(knight.source).toBe("preset");
      expect(knight.model).toBe("classic");
      const pngBuf = Buffer.from(knight.pngBase64, "base64");
      expect(pngBuf.subarray(0, 4)).toEqual(Buffer.from([137, 80, 78, 71]));
      expect(knight.capeBase64).toBeTruthy();

      const localPath = path.join(tmpRoot, "custom.png");
      await fsp.writeFile(localPath, pngBuf);
      const fromFile = await resolveSkinSpec(localPath, { model: "slim" });
      expect(fromFile.source).toBe("file");
      expect(fromFile.model).toBe("slim");
      expect(fromFile.pngBase64).toBe(knight.pngBase64);
    } finally {
      await fsp.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});

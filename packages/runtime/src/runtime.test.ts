import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateRules,
  mavenCoordToPath,
  mergeClasspath,
  offlinePlayerUuid,
  parseJavaMajorVersion,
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
});

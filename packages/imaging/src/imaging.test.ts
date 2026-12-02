import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ClientState } from "@spyglass/protocol";
import {
  clampBox,
  composeContactSheet,
  composeVideo,
  computeCameraPath,
  computeFramedPose,
  computeOrbitPath,
  cropRegion,
  detectMissingTexture,
  diffImages,
  encodeAnimation,
  findFfmpeg,
  lintClientState,
  lookAtPose,
  renderComparisonCard,
  renderShowcaseCard,
  renderSlotOverlay,
} from "./index.js";

async function solidPng(width: number, height: number, r: number, g: number, b: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 4, background: { r, g, b, alpha: 1 } },
  })
    .png()
    .toBuffer();
}

describe("@spyglass/imaging", () => {
  it("clamps bounding box with padding inside image limits", () => {
    expect(clampBox({ x: 5, y: 10, width: 100, height: 80 }, 100, 80, 12)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
  });

  it("crops a sub-region cleanly", async () => {
    const img = await solidPng(200, 150, 30, 40, 50);
    const cropped = await cropRegion(img, { x: 20, y: 30, width: 60, height: 40 }, { padding: 5 });
    expect(cropped.width).toBe(70);
    expect(cropped.height).toBe(50);
  });

  it("composes a labeled multi-tile contact sheet", async () => {
    const t1 = await solidPng(120, 80, 200, 50, 50);
    const t2 = await solidPng(100, 90, 50, 200, 50);
    const t3 = await solidPng(110, 70, 50, 50, 200);
    const sheet = await composeContactSheet(
      [
        { label: "Base GUI", image: t1 },
        { label: "Slot 11 — Solar Blade", image: t2 },
        { label: "Slot 13 — Elixir", image: t3 },
      ],
      { columns: 2 },
    );
    expect(sheet.tileCount).toBe(3);
    expect(sheet.width).toBeGreaterThan(240);
  });

  it("detects leaked MiniMessage tags, unparsed placeholders, and raw legacy codes", () => {
    const state: ClientState = {
      protocolVersion: "0.1.0",
      mcVersion: "26.3",
      modVersion: "0.1.0",
      inWorld: true,
      serverAddress: "127.0.0.1:25565",
      resourcePackLoading: false,
      pendingChunkBuilds: 0,
      fps: 60,
      windowWidth: 1280,
      windowHeight: 720,
      guiScale: 3,
      player: null,
      screen: {
        className: "ContainerScreen",
        title: "Shop",
        isContainer: true,
        slotCount: 27,
        slots: [
          {
            slot: 11,
            itemId: "minecraft:diamond_sword",
            count: 1,
            displayName: "&aBroken Name",
            lore: ["item.mymod.missing_key"],
          },
        ],
      },
      scoreboard: null,
      bossbars: [],
      title: null,
      actionbar: null,
      recentChat: ["<gradient:red:blue>Welcome %player_name%!</gradient>"],
      nearbyDisplays: [],
      warnings: [],
    };
    const findings = lintClientState(state, []);
    const codes = new Set(findings.map((f) => f.code));
    expect(codes.has("LEAKED_MINIMESSAGE")).toBe(true);
    expect(codes.has("UNPARSED_PLACEHOLDER")).toBe(true);
    expect(codes.has("RAW_LEGACY_COLOR")).toBe(true);
    expect(codes.has("UNTRANSLATED_KEY")).toBe(true);
  });

  it("detects Minecraft missingno magenta-black checkerboard pattern", async () => {
    const w = 32;
    const h = 32;
    const raw = Buffer.alloc(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const magenta = ((x >> 3) + (y >> 3)) % 2 === 0;
        const off = (y * w + x) * 4;
        raw[off] = magenta ? 248 : 0;
        raw[off + 1] = 0;
        raw[off + 2] = magenta ? 248 : 0;
        raw[off + 3] = 255;
      }
    }
    const missingPng = await sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    const cleanPng = await solidPng(32, 32, 60, 120, 180);

    expect((await detectMissingTexture(missingPng)).detected).toBe(true);
    expect((await detectMissingTexture(cleanPng)).detected).toBe(false);
  });

  it("renders slot index debug overlays onto a GUI image", async () => {
    const base = await solidPng(300, 260, 40, 40, 45);
    const out = await renderSlotOverlay(
      base,
      {
        className: "ContainerScreen",
        title: "Test Menu",
        isContainer: true,
        slotCount: 27,
        bounds: { x: 20, y: 20, width: 260, height: 220 },
        slots: [
          { slot: 11, itemId: "minecraft:diamond_sword", count: 1, displayName: "Sword", lore: [], x: 40, y: 40 },
        ],
      },
      { guiScale: 2 },
    );
    const meta = await sharp(out).metadata();
    expect(meta.width).toBe(300);
    expect(meta.height).toBe(260);
  });

  it("computes visual diffs and generates 3-panel heatmaps", async () => {
    const a = await solidPng(64, 64, 50, 100, 150);
    const b = await solidPng(64, 64, 50, 100, 150);
    const c = await solidPng(64, 64, 200, 20, 20);

    const same = await diffImages(a, b);
    expect(same.passed).toBe(true);
    expect(same.diffPercent).toBe(0);
    expect(same.heatmapBuffer).toBeDefined();

    const different = await diffImages(a, c, { maxDiffPercent: 1.0 });
    expect(different.passed).toBe(false);
    expect(different.diffPercent).toBe(100);
  });

  it("computes lookAt, auto-framed box pose, and orbit turntable keyframes", () => {
    const pose = lookAtPose({ x: 0, y: 65, z: -5 }, { x: 0, y: 65, z: 0 }, 50);
    expect(Math.abs(pose.yaw)).toBeLessThan(0.01);
    expect(Math.abs(pose.pitch)).toBeLessThan(0.01);

    const framed = computeFramedPose({
      min: { x: -1, y: 64, z: -1 },
      max: { x: 1, y: 67, z: 1 },
      angle: "front_iso",
      fov: 48,
    });
    expect(framed.fov).toBe(48);
    expect(framed.y).toBeGreaterThan(65.5);

    const orbit = computeOrbitPath({
      center: { x: 0, y: 65, z: 0 },
      radius: 4,
      frames: 12,
      sweepDeg: 360,
    });
    expect(orbit).toHaveLength(12);
    expect(Math.hypot(orbit[0]!.x, orbit[0]!.z)).toBeCloseTo(4, 3);
  });

  it("computes smooth Catmull-Rom keyframe camera paths with FOV blending and yaw unwrapping", () => {
    const pathPoses = computeCameraPath({
      keyframes: [
        { x: -4, y: 66, z: 0, fov: 55, roll: -12 },
        { x: 0, y: 68, z: -4, fov: 46, roll: 0 },
        { x: 4, y: 66, z: 0, fov: 42, roll: 12 },
      ],
      lookAt: { x: 0, y: 65, z: 2 },
      frames: 15,
      easing: "ease_in_out",
      interpolation: "catmull_rom",
    });
    expect(pathPoses).toHaveLength(15);
    expect(pathPoses[0]!.x).toBeCloseTo(-4, 3);
    expect(pathPoses[0]!.fov).toBeCloseTo(55, 2);
    expect(pathPoses[0]!.roll).toBeCloseTo(-12, 2);
    expect(pathPoses[14]!.x).toBeCloseTo(4, 3);
    expect(pathPoses[14]!.fov).toBeCloseTo(42, 2);
    expect(pathPoses[14]!.roll).toBeCloseTo(12, 2);

    // Explicit yaw unwrapping across the 180 / -180 seam should take the short +20 deg arc
    const yawPoses = computeCameraPath({
      keyframes: [
        { x: 0, y: 65, z: 0, yaw: 170, pitch: 5 },
        { x: 0, y: 65, z: 5, yaw: -170, pitch: 15 },
      ],
      frames: 5,
      easing: "linear",
      interpolation: "linear",
    });
    expect(yawPoses[2]!.yaw).toBeCloseTo(180, 2);
    expect(yawPoses[2]!.pitch).toBeCloseTo(10, 2);
  });

  it("renders split-screen and side-by-side comparison showcase cards", async () => {
    const left = await solidPng(320, 180, 40, 90, 170);
    const right = await solidPng(320, 180, 210, 140, 60);

    const split = await renderComparisonCard(left, right, {
      mode: "split",
      splitRatio: 0.5,
      leftLabel: "Vanilla 26.3",
      rightLabel: "BSL Shaders",
      title: "Shader Showcase",
      subtitle: "Side-by-side comparison",
    });
    expect(split.mode).toBe("split");
    expect(split.width).toBeGreaterThan(320);
    expect(split.height).toBeGreaterThan(180);

    const side = await renderComparisonCard(left, right, {
      mode: "side_by_side",
      leftLabel: "Before",
      rightLabel: "After",
      maxWidth: 640,
    });
    expect(side.mode).toBe("side_by_side");
    expect(side.width).toBeLessThanOrEqual(640);
  });

  it("renders a showcase marketing card with blurred backdrop and title", async () => {
    const fg = await solidPng(200, 160, 180, 180, 190);
    const bg = await solidPng(400, 300, 30, 80, 140);
    const card = await renderShowcaseCard(fg, {
      backdrop: "blurred_world",
      worldBackdropPng: bg,
      title: "Arcane Market",
      subtitle: "Custom Paper 26.3 Shop GUI",
    });
    expect(card.width).toBeGreaterThan(200);
    expect(card.height).toBeGreaterThan(200);
  });

  it("encodes animated WebP via ffmpeg when available", async () => {
    const ffmpeg = await findFfmpeg();
    if (!ffmpeg) return;
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-anim-"));
    try {
      const f1 = await solidPng(128, 72, 200, 80, 80);
      const f2 = await solidPng(128, 72, 80, 200, 80);
      const f3 = await solidPng(128, 72, 80, 80, 200);
      const out = await encodeAnimation([f1, f2, f3], {
        format: "webp",
        fps: 6,
        outputPath: path.join(tmpDir, "test.webp"),
      });
      expect(out.frameCount).toBe(3);
      expect(out.sizeBytes).toBeGreaterThan(100);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("composes a multi-scene MP4 trailer with intro/outro cards, lower thirds, and crossfade", async () => {
    const ffmpeg = await findFfmpeg();
    if (!ffmpeg) return;
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-compose-test-"));
    try {
      const blue = await solidPng(320, 180, 30, 80, 180);
      const gold = await solidPng(320, 180, 220, 150, 40);
      const clipA = path.join(tmpDir, "clipA.mp4");
      const clipB = path.join(tmpDir, "clipB.mp4");
      await encodeAnimation(Array(15).fill(blue), { format: "mp4", fps: 15, outputPath: clipA });
      await encodeAnimation(Array(15).fill(gold), { format: "mp4", fps: 15, outputPath: clipB });

      const trailerPath = path.join(tmpDir, "trailer.mp4");
      const composed = await composeVideo({
        segments: [
          { inputPath: clipA, title: "Shot One", subtitle: "Cinematic Flythrough", badge: "60 FPS" },
          { inputPath: clipB, title: "Shot Two", speed: 1.0, transition: "fade" },
        ],
        intro: {
          title: "Spyglass Cinema Engine",
          subtitle: "Automated Trailer",
          badge: "v0.4.0",
          metaLeft: "60 FPS Direct Pipe",
          metaRight: "Paper · Fabric · NeoForge",
          backdrop: "blurred_world",
          durationSec: 1.0,
        },
        outro: {
          title: "Download Now",
          metaLeft: "MIT License",
          backdrop: "dark_studio",
          durationSec: 1.0,
        },
        outputPath: trailerPath,
        format: "mp4",
        width: 320,
        height: 180,
        fps: 15,
        transitionDurationSec: 0.3,
      });
      expect(composed.segmentCount).toBe(2);
      expect(composed.durationSec).toBeGreaterThan(2.5);
      expect(composed.sizeBytes).toBeGreaterThan(1000);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  }, 20_000);
});

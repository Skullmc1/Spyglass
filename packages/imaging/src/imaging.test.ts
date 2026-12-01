import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ClientState } from "@spyglass/protocol";
import {
  clampBox,
  composeContactSheet,
  computeFramedPose,
  computeOrbitPath,
  cropRegion,
  detectMissingTexture,
  diffImages,
  encodeAnimation,
  findFfmpeg,
  lintClientState,
  lookAtPose,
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
});

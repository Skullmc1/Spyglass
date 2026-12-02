#!/usr/bin/env node

// packages/cli/src/index.ts
import fs11 from "node:fs";
import fsp19 from "node:fs/promises";
import path22 from "node:path";

// packages/imaging/dist/crop.js
import sharp from "sharp";
function clampBox(box, imageWidth, imageHeight, padding = 0) {
  const left = Math.max(0, Math.floor(box.x - padding));
  const top = Math.max(0, Math.floor(box.y - padding));
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width + padding));
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height + padding));
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top)
  };
}
async function cropRegion(pngBuffer, box, options) {
  const meta = await sharp(pngBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW <= 0 || imgH <= 0) {
    throw new Error("Invalid input image dimensions");
  }
  const clamped = clampBox(box, imgW, imgH, options?.padding ?? 0);
  const out = await sharp(pngBuffer).extract({
    left: clamped.x,
    top: clamped.y,
    width: clamped.width,
    height: clamped.height
  }).png().toBuffer();
  return {
    buffer: out,
    width: clamped.width,
    height: clamped.height,
    box: clamped
  };
}

// packages/imaging/dist/contact-sheet.js
import sharp2 from "sharp";
function escapeXml(str) {
  return str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
function makeLabelSvg(width, height, label) {
  const safe = escapeXml(label.length > 64 ? `${label.slice(0, 61)}...` : label);
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#1e293b" />
    <text x="10" y="${Math.round(height * 0.68)}" font-family="Consolas, 'Segoe UI', monospace" font-size="14" font-weight="600" fill="#e2e8f0">${safe}</text>
  </svg>`;
  return Buffer.from(svg, "utf8");
}
async function composeContactSheet(tiles, options) {
  if (tiles.length === 0) {
    throw new Error("composeContactSheet requires at least one tile");
  }
  const columns = Math.max(1, Math.min(options?.columns ?? 2, tiles.length));
  const maxTileWidth = options?.maxTileWidth ?? 640;
  const gap = options?.gap ?? 16;
  const padding = options?.padding ?? 16;
  const labelHeight = options?.labelHeight ?? 28;
  const background = options?.background ?? { r: 15, g: 23, b: 42, alpha: 1 };
  const prepared = [];
  for (const t of tiles) {
    const meta = await sharp2(t.image).metadata();
    const rawW = meta.width ?? 1;
    const rawH = meta.height ?? 1;
    if (rawW > maxTileWidth) {
      const resized = await sharp2(t.image).resize({ width: maxTileWidth, kernel: sharp2.kernel.nearest }).png().toBuffer({ resolveWithObject: true });
      prepared.push({
        label: t.label,
        buf: resized.data,
        w: resized.info.width,
        h: resized.info.height
      });
    } else {
      prepared.push({ label: t.label, buf: t.image, w: rawW, h: rawH });
    }
  }
  const rows = Math.ceil(prepared.length / columns);
  const colWidths = new Array(columns).fill(0);
  const rowHeights = new Array(rows).fill(0);
  for (let i = 0; i < prepared.length; i++) {
    const r = Math.floor(i / columns);
    const c = i % columns;
    const item = prepared[i];
    colWidths[c] = Math.max(colWidths[c], item.w);
    rowHeights[r] = Math.max(rowHeights[r], item.h + labelHeight);
  }
  const totalWidth = padding * 2 + colWidths.reduce((a, b) => a + b, 0) + gap * (columns - 1);
  const totalHeight = padding * 2 + rowHeights.reduce((a, b) => a + b, 0) + gap * (rows - 1);
  const composites = [];
  for (let i = 0; i < prepared.length; i++) {
    const r = Math.floor(i / columns);
    const c = i % columns;
    const item = prepared[i];
    const cellW = colWidths[c];
    const left = padding + colWidths.slice(0, c).reduce((a, b) => a + b, 0) + gap * c;
    const top = padding + rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + gap * r;
    composites.push({
      input: makeLabelSvg(cellW, labelHeight, item.label),
      left,
      top
    });
    composites.push({
      input: item.buf,
      left,
      top: top + labelHeight
    });
  }
  const buffer = await sharp2({
    create: {
      width: totalWidth,
      height: totalHeight,
      channels: 4,
      background
    }
  }).composite(composites).png().toBuffer();
  return {
    buffer,
    width: totalWidth,
    height: totalHeight,
    tileCount: tiles.length
  };
}

// packages/imaging/dist/lint.js
import sharp3 from "sharp";
var MINIMESSAGE_TAG_RE = /<\/?(?:gradient(?::[^>]+)?|color(?::[^>]+)?|#[0-9a-fA-F]{6}|red|dark_red|gold|yellow|green|dark_green|aqua|dark_aqua|blue|dark_blue|light_purple|dark_purple|white|gray|dark_gray|black|bold|b|italic|i|em|underlined|u|strikethrough|st|obfuscated|obf|reset|rainbow|transition(?::[^>]+)?|hover(?::[^>]+)?|click(?::[^>]+)?|font(?::[^>]+)?|key(?::[^>]+)?|lang(?::[^>]+)?)>/i;
var PLACEHOLDER_API_RE = /%[a-z][a-z0-9_]{1,32}_[a-z0-9_.-]{1,48}%/i;
var RAW_LEGACY_RE = /(?:^|[\s([{"'])(?:&[0-9a-fk-orx]|§[0-9a-fk-orx])/i;
var UNTRANSLATED_KEY_RE = /\b(?:item|block|entity|gui|menu|message|enchantment|biome)\.[a-z0-9_]+\.[a-z0-9_.-]+\b/;
function scanText(surface, text, out) {
  if (!text || text.trim().length === 0)
    return;
  const mm = text.match(MINIMESSAGE_TAG_RE);
  if (mm) {
    out.push({
      code: "LEAKED_MINIMESSAGE",
      severity: "error",
      surface,
      message: `Unparsed MiniMessage tag "${mm[0]}" rendered literally`,
      sample: text
    });
  }
  const papi = text.match(PLACEHOLDER_API_RE);
  if (papi) {
    out.push({
      code: "UNPARSED_PLACEHOLDER",
      severity: "error",
      surface,
      message: `Unparsed placeholder token "${papi[0]}" rendered literally`,
      sample: text
    });
  }
  const legacy = text.match(RAW_LEGACY_RE);
  if (legacy) {
    out.push({
      code: "RAW_LEGACY_COLOR",
      severity: "warning",
      surface,
      message: `Raw legacy color code "${legacy[0].trim()}" rendered literally`,
      sample: text
    });
  }
  const key = text.match(UNTRANSLATED_KEY_RE);
  if (key) {
    out.push({
      code: "UNTRANSLATED_KEY",
      severity: "warning",
      surface,
      message: `Possible untranslated localization key "${key[0]}"`,
      sample: text
    });
  }
}
function lintClientState(state, serverErrors = [], options) {
  const findings = [];
  if (state.screen) {
    scanText("screen.title", state.screen.title, findings);
    for (const slot of state.screen.slots) {
      scanText(`screen.slot[${slot.slot}].name`, slot.displayName, findings);
      slot.lore.forEach((line, idx) => scanText(`screen.slot[${slot.slot}].lore[${idx}]`, line, findings));
    }
  }
  if (state.scoreboard) {
    scanText("scoreboard.title", state.scoreboard.title, findings);
    state.scoreboard.lines.forEach((line, idx) => scanText(`scoreboard.line[${idx}]`, line, findings));
  }
  state.bossbars.forEach((b, idx) => scanText(`bossbar[${idx}]`, b.name, findings));
  if (state.title) {
    scanText("title.main", state.title.title, findings);
    scanText("title.subtitle", state.title.subtitle, findings);
  }
  scanText("actionbar", state.actionbar, findings);
  const chatSlice = state.recentChat.slice(options?.chatStartIndex ?? 0);
  chatSlice.forEach((line, idx) => scanText(`chat[${idx}]`, line, findings));
  state.nearbyDisplays.forEach((d, idx) => {
    scanText(`display[${idx}](${d.type})`, d.text, findings);
  });
  for (const err of serverErrors) {
    findings.push({
      code: "SERVER_ERROR",
      severity: "error",
      surface: "paper.log",
      message: err,
      sample: err
    });
  }
  return findings;
}
async function detectMissingTexture(pngBuffer) {
  const { data, info } = await sharp3(pngBuffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const isMagenta = (idx) => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    return r >= 230 && g <= 25 && b >= 230;
  };
  const isBlack = (idx) => {
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    return r <= 20 && g <= 20 && b <= 20;
  };
  let magentaPixels = 0;
  let transitions = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (!isMagenta(idx))
        continue;
      magentaPixels++;
      if (x + 1 < w && isBlack(idx + 4))
        transitions++;
      if (y + 1 < h && isBlack(idx + w * 4))
        transitions++;
      if (x > 0 && isBlack(idx - 4))
        transitions++;
      if (y > 0 && isBlack(idx - w * 4))
        transitions++;
    }
  }
  const detected = magentaPixels >= 32 && transitions >= 12;
  return {
    detected,
    magentaBlackTransitions: transitions,
    magentaPixels
  };
}

// packages/imaging/dist/overlay.js
import sharp4 from "sharp";
async function renderSlotOverlay(pngBuffer, screen, options) {
  const meta = await sharp4(pngBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW <= 0 || imgH <= 0) {
    throw new Error("Invalid image for slot overlay");
  }
  const ox = options.cropOrigin?.x ?? 0;
  const oy = options.cropOrigin?.y ?? 0;
  const scale = Math.max(1, options.guiScale);
  const slotPx = 16 * scale;
  const parts = [];
  if (screen.bounds) {
    const gx = screen.bounds.x - ox;
    const gy = screen.bounds.y - oy;
    const gw = screen.bounds.width;
    const gh = screen.bounds.height;
    parts.push(`<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6,4" />`);
    const label = `${screen.title} (${gw}x${gh}px, scale=${scale})`;
    const badgeW = Math.min(imgW, label.length * 7 + 14);
    const bannerY = gy >= 22 ? gy - 20 : Math.max(2, Math.min(imgH - 20, gy + gh - 20));
    const bannerX = gy >= 22 ? Math.max(0, gx) : Math.max(0, Math.min(imgW - badgeW, gx + gw - badgeW - 2));
    parts.push(`<rect x="${bannerX}" y="${bannerY}" width="${badgeW}" height="18" rx="3" fill="rgba(15,23,42,0.88)" />`, `<text x="${bannerX + 6}" y="${bannerY + 13}" font-family="Consolas, monospace" font-size="11" font-weight="700" fill="#fbbf24">${escapeXml2(label)}</text>`);
  }
  const fontSize = Math.max(10, Math.min(14, Math.round(slotPx * 0.3)));
  for (const s of screen.slots) {
    if (s.x === void 0 || s.y === void 0)
      continue;
    const sx = s.x * scale - ox;
    const sy = s.y * scale - oy;
    const isFiller = s.itemId.includes("glass_pane") && (!s.displayName || s.displayName.trim() === "");
    const stroke = isFiller ? "rgba(148,163,184,0.45)" : "#38bdf8";
    const badgeFill = isFiller ? "rgba(15,23,42,0.65)" : "rgba(2,132,199,0.9)";
    const textFill = isFiller ? "#cbd5e1" : "#ffffff";
    parts.push(`<rect x="${sx}" y="${sy}" width="${slotPx}" height="${slotPx}" fill="none" stroke="${stroke}" stroke-width="${isFiller ? 1 : 2}" />`, `<rect x="${sx + 1}" y="${sy + 1}" width="${Math.max(18, String(s.slot).length * 8 + 6)}" height="${fontSize + 4}" rx="2" fill="${badgeFill}" />`, `<text x="${sx + 4}" y="${sy + fontSize + 1}" font-family="Consolas, monospace" font-size="${fontSize}" font-weight="700" fill="${textFill}">${s.slot}</text>`);
  }
  const svg = `<svg width="${imgW}" height="${imgH}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
  return sharp4(pngBuffer).composite([{ input: Buffer.from(svg, "utf8"), left: 0, top: 0 }]).png().toBuffer();
}
function normalizeCropOrigin(box) {
  return box ? { x: box.x, y: box.y } : { x: 0, y: 0 };
}
function escapeXml2(str) {
  return str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}

// packages/imaging/dist/diff.js
import sharp5 from "sharp";
async function diffImages(baselinePng, actualPng, options) {
  const pixelThreshold = options?.pixelThreshold ?? 12;
  const maxDiffPercent = options?.maxDiffPercent ?? 0.5;
  const generateHeatmap = options?.generateHeatmap !== false;
  const baseRaw = await sharp5(baselinePng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const actMeta = await sharp5(actualPng).metadata();
  const w = baseRaw.info.width;
  const h = baseRaw.info.height;
  const sameDimensions = actMeta.width === w && actMeta.height === h;
  const actRaw = sameDimensions ? await sharp5(actualPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true }) : await sharp5(actualPng).resize(w, h, { fit: "contain", background: { r: 255, g: 0, b: 128, alpha: 1 } }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const totalPixels = w * h;
  const heatRaw = Buffer.alloc(totalPixels * 4);
  let diffPixels = 0;
  let totalError = 0;
  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const dr = Math.abs(baseRaw.data[off] - actRaw.data[off]);
    const dg = Math.abs(baseRaw.data[off + 1] - actRaw.data[off + 1]);
    const db = Math.abs(baseRaw.data[off + 2] - actRaw.data[off + 2]);
    const da = Math.abs(baseRaw.data[off + 3] - actRaw.data[off + 3]);
    const maxDelta = Math.max(dr, dg, db, da);
    totalError += (dr + dg + db) / (3 * 255);
    if (maxDelta > pixelThreshold) {
      diffPixels++;
      heatRaw[off] = 244;
      heatRaw[off + 1] = 63;
      heatRaw[off + 2] = 94;
      heatRaw[off + 3] = 255;
    } else {
      const lum = Math.round((actRaw.data[off] * 0.299 + actRaw.data[off + 1] * 0.587 + actRaw.data[off + 2] * 0.114) * 0.32);
      heatRaw[off] = lum;
      heatRaw[off + 1] = lum;
      heatRaw[off + 2] = lum;
      heatRaw[off + 3] = 255;
    }
  }
  const diffPercent = totalPixels > 0 ? diffPixels / totalPixels * 100 : 0;
  const similarity = totalPixels > 0 ? Math.max(0, 1 - totalError / totalPixels) : 1;
  const passed = sameDimensions && diffPercent <= maxDiffPercent;
  let heatmapBuffer;
  if (generateHeatmap) {
    const heatPng = await sharp5(heatRaw, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
    const composite = await composeContactSheet([
      { label: "Baseline", image: baselinePng },
      { label: "Actual", image: actualPng },
      { label: `Diff (${diffPercent.toFixed(2)}% changed)`, image: heatPng }
    ], { columns: 3, maxTileWidth: 640 });
    heatmapBuffer = composite.buffer;
  }
  return {
    passed,
    sameDimensions,
    width: w,
    height: h,
    totalPixels,
    diffPixels,
    diffPercent,
    similarity,
    heatmapBuffer
  };
}

// packages/imaging/dist/framing.js
function lookAtPose(from, to, fov = 50) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dx, dz) * 180 / Math.PI;
  const pitch = -Math.atan2(dy, Math.max(horiz, 1e-6)) * 180 / Math.PI;
  return { x: from.x, y: from.y, z: from.z, yaw, pitch, fov };
}
var ANGLE_PRESETS = {
  front_iso: { azimuthDeg: 35, elevationDeg: 24 },
  back_iso: { azimuthDeg: 215, elevationDeg: 24 },
  three_quarter: { azimuthDeg: 28, elevationDeg: 14 },
  eye_level: { azimuthDeg: 0, elevationDeg: 3 },
  top: { azimuthDeg: 0, elevationDeg: 78 }
};
function computeFramedPose(input) {
  const fov = input.fov ?? 50;
  const padding = input.padding ?? 0.35;
  const angle = input.angle ?? "three_quarter";
  const preset = ANGLE_PRESETS[angle];
  const cx = (input.min.x + input.max.x) / 2;
  const cy = (input.min.y + input.max.y) / 2;
  const cz = (input.min.z + input.max.z) / 2;
  const sx = Math.max(0.5, Math.abs(input.max.x - input.min.x));
  const sy = Math.max(0.5, Math.abs(input.max.y - input.min.y));
  const sz = Math.max(0.5, Math.abs(input.max.z - input.min.z));
  const radius = Math.hypot(sx, sy, sz) * 0.5;
  const halfFovRad = fov * Math.PI / 180 * 0.5;
  const dist = Math.max(2.2, radius * (1 + padding) / Math.tan(halfFovRad));
  const az = preset.azimuthDeg * Math.PI / 180;
  const el = preset.elevationDeg * Math.PI / 180;
  const horiz = dist * Math.cos(el);
  const camPos = {
    x: cx + Math.sin(az) * horiz,
    y: cy + Math.sin(el) * dist,
    z: cz - Math.cos(az) * horiz
  };
  return lookAtPose(camPos, { x: cx, y: cy, z: cz }, fov);
}
function computeOrbitPath(input) {
  const count = Math.max(2, input.frames);
  const start = input.startAngleDeg ?? 0;
  const sweep = input.sweepDeg ?? 360;
  const heightOffset = input.heightOffset ?? 0.8;
  const fov = input.fov ?? 50;
  const fullCircle = Math.abs(sweep) >= 359.5;
  const denom = fullCircle ? count : count - 1;
  const poses = [];
  for (let i = 0; i < count; i++) {
    const deg = start + sweep * i / denom;
    const rad = deg * Math.PI / 180;
    const from = {
      x: input.center.x + Math.sin(rad) * input.radius,
      y: input.center.y + heightOffset,
      z: input.center.z - Math.cos(rad) * input.radius
    };
    poses.push(lookAtPose(from, input.center, fov));
  }
  return poses;
}
function applyEasing(t, easing) {
  const clamped = Math.max(0, Math.min(1, t));
  if (easing === "ease_in_out") {
    return 0.5 - 0.5 * Math.cos(Math.PI * clamped);
  }
  if (easing === "ease_out") {
    return 1 - (1 - clamped) * (1 - clamped);
  }
  return clamped;
}
function catmullRom1D(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function sampleScalarSeries(values, segIndex, localT, interp, closed) {
  const n = values.length;
  const at = (idx) => {
    if (closed) {
      return values[(idx % n + n) % n];
    }
    return values[Math.max(0, Math.min(n - 1, idx))];
  };
  const p1 = at(segIndex);
  const p2 = at(segIndex + 1);
  if (interp === "linear") {
    return p1 + (p2 - p1) * localT;
  }
  const p0 = at(segIndex - 1);
  const p3 = at(segIndex + 2);
  return catmullRom1D(p0, p1, p2, p3, localT);
}
function unwrapAnglesDeg(angles) {
  if (angles.length === 0)
    return [];
  const out = [angles[0]];
  for (let i = 1; i < angles.length; i++) {
    let delta = ((angles[i] - out[i - 1] + 180) % 360 + 360) % 360 - 180;
    if (delta === -180 && angles[i] > out[i - 1])
      delta = 180;
    out.push(out[i - 1] + delta);
  }
  return out;
}
function computeCameraPath(input) {
  if (input.keyframes.length < 2) {
    throw new Error("computeCameraPath requires at least 2 keyframes");
  }
  const count = Math.max(2, input.frames);
  const defaultFov = input.fov ?? 50;
  const easing = input.easing ?? "ease_in_out";
  const interp = input.interpolation ?? "catmull_rom";
  const closed = Boolean(input.closed);
  const kfs = input.keyframes;
  const segments = closed ? kfs.length : kfs.length - 1;
  const xs = kfs.map((k) => k.x);
  const ys = kfs.map((k) => k.y);
  const zs = kfs.map((k) => k.z);
  const fovs = kfs.map((k) => k.fov ?? defaultFov);
  const rolls = kfs.map((k) => k.roll ?? 0);
  const hasAnyRoll = kfs.some((k) => k.roll !== void 0 && Math.abs(k.roll) > 1e-4);
  const anyPerKfLookAt = kfs.some((k) => k.lookAt !== void 0);
  const hasAnyLookAt = anyPerKfLookAt || input.lookAt !== void 0;
  const hasExplicitAngles = !hasAnyLookAt && kfs.some((k) => k.yaw !== void 0 || k.pitch !== void 0);
  const lookXs = anyPerKfLookAt ? kfs.map((k) => k.lookAt?.x ?? input.lookAt?.x ?? kfs[0].lookAt?.x ?? 0) : [];
  const lookYs = anyPerKfLookAt ? kfs.map((k) => k.lookAt?.y ?? input.lookAt?.y ?? kfs[0].lookAt?.y ?? 0) : [];
  const lookZs = anyPerKfLookAt ? kfs.map((k) => k.lookAt?.z ?? input.lookAt?.z ?? kfs[0].lookAt?.z ?? 0) : [];
  const yaws = hasExplicitAngles ? unwrapAnglesDeg(kfs.map((k) => k.yaw ?? 0)) : [];
  const pitches = hasExplicitAngles ? kfs.map((k) => k.pitch ?? 0) : [];
  const denom = closed ? count : count - 1;
  const positions = [];
  const sampledFovs = [];
  const sampledRolls = [];
  const sampledTargets = [];
  const sampledYaws = [];
  const sampledPitches = [];
  for (let i = 0; i < count; i++) {
    const rawT = i / denom;
    const easedT = applyEasing(rawT, easing);
    const scaled = easedT * segments;
    const segIdx = Math.min(segments - 1, Math.floor(scaled));
    const localT = scaled - segIdx;
    const pos = {
      x: sampleScalarSeries(xs, segIdx, localT, interp, closed),
      y: sampleScalarSeries(ys, segIdx, localT, interp, closed),
      z: sampleScalarSeries(zs, segIdx, localT, interp, closed)
    };
    const fov = Math.max(15, Math.min(120, sampleScalarSeries(fovs, segIdx, localT, interp, closed)));
    const roll = hasAnyRoll ? Math.max(-180, Math.min(180, sampleScalarSeries(rolls, segIdx, localT, interp, closed))) : 0;
    positions.push(pos);
    sampledFovs.push(fov);
    sampledRolls.push(roll);
    if (anyPerKfLookAt) {
      sampledTargets.push({
        x: sampleScalarSeries(lookXs, segIdx, localT, interp, closed),
        y: sampleScalarSeries(lookYs, segIdx, localT, interp, closed),
        z: sampleScalarSeries(lookZs, segIdx, localT, interp, closed)
      });
    } else if (input.lookAt) {
      sampledTargets.push(input.lookAt);
    } else if (hasExplicitAngles) {
      sampledYaws.push(sampleScalarSeries(yaws, segIdx, localT, interp, closed));
      sampledPitches.push(sampleScalarSeries(pitches, segIdx, localT, interp, closed));
    }
  }
  const poses = [];
  for (let i = 0; i < count; i++) {
    const pos = positions[i];
    const fov = sampledFovs[i];
    const roll = sampledRolls[i];
    if (hasAnyLookAt) {
      const base = lookAtPose(pos, sampledTargets[i], fov);
      poses.push(hasAnyRoll ? { ...base, roll } : base);
    } else if (hasExplicitAngles) {
      poses.push({
        x: pos.x,
        y: pos.y,
        z: pos.z,
        yaw: sampledYaws[i],
        pitch: sampledPitches[i],
        ...hasAnyRoll ? { roll } : {},
        fov
      });
    } else {
      const next = positions[Math.min(count - 1, i + 1)];
      const prev = positions[Math.max(0, i - 1)];
      const target = {
        x: pos.x + (next.x - prev.x),
        y: pos.y + (next.y - prev.y),
        z: pos.z + (next.z - prev.z)
      };
      const base = lookAtPose(pos, target, fov);
      poses.push(hasAnyRoll ? { ...base, roll } : base);
    }
  }
  return poses;
}

// packages/imaging/dist/showcase.js
import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp6 from "sharp";
var execFileAsync = promisify(execFile);
function escapeXml3(str) {
  return str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
async function renderShowcaseCard(foregroundPng, options) {
  const backdrop = options?.backdrop ?? (options?.worldBackdropPng ? "blurred_world" : "gradient_slate");
  const padding = options?.padding ?? 48;
  const hasHeader = Boolean(options?.title || options?.subtitle);
  const headerH = hasHeader ? options?.subtitle ? 74 : 48 : 0;
  const fgMeta = await sharp6(foregroundPng).metadata();
  const fgW = fgMeta.width ?? 1;
  const fgH = fgMeta.height ?? 1;
  const cardW = fgW + padding * 2;
  const cardH = fgH + padding * 2 + headerH;
  let base;
  if (backdrop === "transparent") {
    base = sharp6({
      create: { width: cardW, height: cardH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
    });
  } else if (backdrop === "blurred_world" && options?.worldBackdropPng) {
    const blurred = await sharp6(options.worldBackdropPng).resize(cardW, cardH, { fit: "cover" }).blur(14).modulate({ brightness: 0.72, saturation: 1.08 }).png().toBuffer();
    base = sharp6(blurred);
  } else if (backdrop === "dark_studio") {
    base = sharp6({
      create: { width: cardW, height: cardH, channels: 4, background: { r: 9, g: 9, b: 11, alpha: 1 } }
    });
  } else {
    const gradSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#09090b"/>
          <stop offset="50%" stop-color="#141417"/>
          <stop offset="100%" stop-color="#0a0a0c"/>
        </linearGradient>
      </defs>
      <rect width="${cardW}" height="${cardH}" fill="url(#bg)"/>
    </svg>`;
    base = sharp6(Buffer.from(gradSvg, "utf8"));
  }
  const fgLeft = padding;
  const fgTop = padding + headerH;
  const shadowPad = 14;
  const headerSvgParts = [];
  if (options?.title) {
    headerSvgParts.push(`<text x="${cardW / 2}" y="${padding + 22}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="24" font-weight="700" letter-spacing="-0.4" fill="#fafafa">${escapeXml3(options.title)}</text>`);
  }
  if (options?.subtitle) {
    headerSvgParts.push(`<text x="${cardW / 2}" y="${padding + 48}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="14" font-weight="400" fill="#a1a1aa">${escapeXml3(options.subtitle)}</text>`);
  }
  const chromeSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="shadow" x="-15%" y="-15%" width="130%" height="130%">
        <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000000" flood-opacity="0.6"/>
      </filter>
    </defs>
    <rect x="${fgLeft - 1}" y="${fgTop - 1}" width="${fgW + 2}" height="${fgH + 2}" rx="10" fill="#09090b" filter="url(#shadow)" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
    ${headerSvgParts.join("\n")}
  </svg>`;
  const buffer = await base.composite([
    { input: Buffer.from(chromeSvg, "utf8"), left: 0, top: 0 },
    { input: foregroundPng, left: fgLeft, top: fgTop }
  ]).png().toBuffer();
  void shadowPad;
  return { buffer, width: cardW, height: cardH };
}
function buildBackdropBuffer(width, height, backdrop) {
  if (backdrop === "transparent") {
    return sharp6({
      create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } }
    });
  }
  if (backdrop === "dark_studio") {
    return sharp6({
      create: { width, height, channels: 4, background: { r: 9, g: 9, b: 11, alpha: 1 } }
    });
  }
  const gradSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#09090b"/>
        <stop offset="50%" stop-color="#141417"/>
        <stop offset="100%" stop-color="#0a0a0c"/>
      </linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="url(#bg)"/>
  </svg>`;
  return sharp6(Buffer.from(gradSvg, "utf8"));
}
function badgeSvg(label, x, y, align, _accentColor) {
  const approxW = Math.max(72, Math.round(label.length * 7.8 + 28));
  const h = 28;
  const rx = align === "right" ? x - approxW : x;
  return `
    <g>
      <rect x="${rx}" y="${y}" width="${approxW}" height="${h}" rx="14" fill="rgba(9,9,11,0.84)" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
      <text x="${rx + approxW / 2}" y="${y + 18.5}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="12.5" font-weight="600" letter-spacing="0.2" fill="#f4f4f5">${escapeXml3(label)}</text>
    </g>`;
}
async function renderComparisonCard(leftPng, rightPng, options) {
  const mode = options?.mode ?? "split";
  const backdrop = options?.backdrop ?? "gradient_slate";
  const padding = options?.padding ?? 36;
  const leftLabel = options?.leftLabel ?? "Before";
  const rightLabel = options?.rightLabel ?? "After";
  const hasHeader = Boolean(options?.title || options?.subtitle);
  const headerH = hasHeader ? options?.subtitle ? 68 : 44 : 0;
  const [lMeta, rMeta] = await Promise.all([sharp6(leftPng).metadata(), sharp6(rightPng).metadata()]);
  let frameW = Math.max(lMeta.width ?? 1, rMeta.width ?? 1);
  let frameH = Math.max(lMeta.height ?? 1, rMeta.height ?? 1);
  if (options?.maxWidth) {
    const targetSingleW = mode === "side_by_side" ? Math.max(160, Math.floor((options.maxWidth - padding * 2 - 20) / 2)) : Math.max(160, options.maxWidth - padding * 2);
    if (frameW > targetSingleW) {
      const scale = targetSingleW / frameW;
      frameW = Math.max(16, Math.round(frameW * scale));
      frameH = Math.max(16, Math.round(frameH * scale));
    }
  }
  const [normLeft, normRight] = await Promise.all([
    sharp6(leftPng).resize(frameW, frameH, { fit: "cover" }).png().toBuffer(),
    sharp6(rightPng).resize(frameW, frameH, { fit: "cover" }).png().toBuffer()
  ]);
  const gap = 20;
  const contentW = mode === "side_by_side" ? frameW * 2 + gap : frameW;
  const cardW = contentW + padding * 2;
  const cardH = frameH + padding * 2 + headerH;
  const headerParts = [];
  if (options?.title) {
    headerParts.push(`<text x="${cardW / 2}" y="${padding + 20}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="24" font-weight="700" letter-spacing="-0.4" fill="#fafafa">${escapeXml3(options.title)}</text>`);
  }
  if (options?.subtitle) {
    headerParts.push(`<text x="${cardW / 2}" y="${padding + 44}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="14" font-weight="400" fill="#a1a1aa">${escapeXml3(options.subtitle)}</text>`);
  }
  const topY = padding + headerH;
  const base = buildBackdropBuffer(cardW, cardH, backdrop);
  if (mode === "side_by_side") {
    const leftX = padding;
    const rightX = padding + frameW + gap;
    const chromeSvg2 = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <filter id="shadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000000" flood-opacity="0.55"/>
        </filter>
      </defs>
      <rect x="${leftX - 1}" y="${topY - 1}" width="${frameW + 2}" height="${frameH + 2}" rx="10" fill="#09090b" filter="url(#shadow)" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
      <rect x="${rightX - 1}" y="${topY - 1}" width="${frameW + 2}" height="${frameH + 2}" rx="10" fill="#09090b" filter="url(#shadow)" stroke="rgba(255,255,255,0.11)" stroke-width="1"/>
      ${headerParts.join("\n")}
    </svg>`;
    const badgesSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
      ${badgeSvg(leftLabel, leftX + 14, topY + 14, "left")}
      ${badgeSvg(rightLabel, rightX + 14, topY + 14, "left")}
    </svg>`;
    const buffer2 = await base.composite([
      { input: Buffer.from(chromeSvg2, "utf8"), left: 0, top: 0 },
      { input: normLeft, left: leftX, top: topY },
      { input: normRight, left: rightX, top: topY },
      { input: Buffer.from(badgesSvg, "utf8"), left: 0, top: 0 }
    ]).png().toBuffer();
    return { buffer: buffer2, width: cardW, height: cardH, mode };
  }
  const ratio = Math.max(0.1, Math.min(0.9, options?.splitRatio ?? 0.5));
  const splitX = Math.max(1, Math.min(frameW - 1, Math.round(frameW * ratio)));
  const rightWidth = frameW - splitX;
  const rightSlice = await sharp6(normRight).extract({ left: splitX, top: 0, width: rightWidth, height: frameH }).png().toBuffer();
  const frameX = padding;
  const dividerX = frameX + splitX;
  const handleY = topY + Math.round(frameH / 2);
  const chromeSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="shadow" x="-15%" y="-15%" width="130%" height="130%">
        <feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000000" flood-opacity="0.6"/>
      </filter>
    </defs>
    <rect x="${frameX - 1}" y="${topY - 1}" width="${frameW + 2}" height="${frameH + 2}" rx="10" fill="#09090b" filter="url(#shadow)" stroke="rgba(255,255,255,0.12)" stroke-width="1"/>
    ${headerParts.join("\n")}
  </svg>`;
  const overlaySvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
    <line x1="${dividerX}" y1="${topY}" x2="${dividerX}" y2="${topY + frameH}" stroke="rgba(255,255,255,0.82)" stroke-width="1.5"/>
    <circle cx="${dividerX}" cy="${handleY}" r="15" fill="rgba(9,9,11,0.9)" stroke="rgba(255,255,255,0.28)" stroke-width="1.2"/>
    <path d="M ${dividerX - 6} ${handleY} L ${dividerX - 2} ${handleY - 3.5} L ${dividerX - 2} ${handleY + 3.5} Z" fill="#f4f4f5"/>
    <path d="M ${dividerX + 6} ${handleY} L ${dividerX + 2} ${handleY - 3.5} L ${dividerX + 2} ${handleY + 3.5} Z" fill="#f4f4f5"/>
    ${badgeSvg(leftLabel, frameX + 14, topY + 14, "left")}
    ${badgeSvg(rightLabel, frameX + frameW - 14, topY + 14, "right")}
  </svg>`;
  const buffer = await base.composite([
    { input: Buffer.from(chromeSvg, "utf8"), left: 0, top: 0 },
    { input: normLeft, left: frameX, top: topY },
    { input: rightSlice, left: dividerX, top: topY },
    { input: Buffer.from(overlaySvg, "utf8"), left: 0, top: 0 }
  ]).png().toBuffer();
  return { buffer, width: cardW, height: cardH, mode };
}
async function findFfmpeg() {
  const candidate = process.env.SPYGLASS_FFMPEG ?? "ffmpeg";
  try {
    await execFileAsync(candidate, ["-version"], { timeout: 5e3 });
    return candidate;
  } catch {
    return null;
  }
}
async function encodeAnimation(framePngs, options) {
  if (framePngs.length === 0) {
    throw new Error("encodeAnimation requires at least one frame");
  }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) {
    throw new Error("ffmpeg not found on PATH (required for showcase WebP/GIF/MP4 encoding). Set SPYGLASS_FFMPEG or install ffmpeg.");
  }
  const fps = Math.max(1, Math.min(60, options.fps ?? 15));
  const outPath = path.resolve(options.outputPath);
  await fsp.mkdir(path.dirname(outPath), { recursive: true });
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-frames-"));
  try {
    for (let i = 0; i < framePngs.length; i++) {
      const fname = `frame_${String(i).padStart(4, "0")}.png`;
      await fsp.writeFile(path.join(tmpDir, fname), framePngs[i]);
    }
    const inputPattern = path.join(tmpDir, "frame_%04d.png");
    const scaleFilter = options.maxWidth ? `scale='min(${options.maxWidth},iw)':-2:flags=lanczos` : "scale=trunc(iw/2)*2:trunc(ih/2)*2";
    let args;
    if (options.format === "webp") {
      args = [
        "-y",
        "-framerate",
        String(fps),
        "-i",
        inputPattern,
        "-vf",
        scaleFilter,
        "-c:v",
        "libwebp",
        "-lossless",
        "0",
        "-quality",
        "85",
        "-loop",
        "0",
        outPath
      ];
    } else if (options.format === "gif") {
      args = [
        "-y",
        "-framerate",
        String(fps),
        "-i",
        inputPattern,
        "-vf",
        `${scaleFilter},split[s0][s1];[s0]palettegen=max_colors=256:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`,
        "-loop",
        "0",
        outPath
      ];
    } else {
      args = [
        "-y",
        "-framerate",
        String(fps),
        "-i",
        inputPattern,
        "-vf",
        scaleFilter,
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "18",
        "-movflags",
        "+faststart",
        outPath
      ];
    }
    await execFileAsync(ffmpeg, args, { timeout: 12e4 });
    const stat = await fsp.stat(outPath);
    return {
      outputPath: outPath,
      format: options.format,
      frameCount: framePngs.length,
      fps,
      sizeBytes: stat.size
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {
    });
  }
}

// packages/imaging/dist/composer.js
import { execFile as execFile2 } from "node:child_process";
import fsp2 from "node:fs/promises";
import os2 from "node:os";
import path2 from "node:path";
import { promisify as promisify2 } from "node:util";
import sharp7 from "sharp";
var execFileAsync2 = promisify2(execFile2);
function escapeXml4(str) {
  return str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
}
async function probeDurationSec(ffmpegExe, filePath) {
  const ffprobe = ffmpegExe.toLowerCase().endsWith("ffmpeg.exe") ? ffmpegExe.slice(0, -10) + "ffprobe.exe" : ffmpegExe.endsWith("ffmpeg") ? ffmpegExe.slice(0, -6) + "ffprobe" : "ffprobe";
  try {
    const { stdout } = await execFileAsync2(ffprobe, [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath
    ], { timeout: 15e3 });
    const val = Number.parseFloat(stdout.trim());
    if (Number.isFinite(val) && val > 0)
      return val;
  } catch {
  }
  try {
    const res = await execFileAsync2(ffmpegExe, ["-i", filePath, "-f", "null", "-"], {
      timeout: 2e4
    }).catch((err) => ({ stderr: err.stderr ?? "" }));
    const stderr = res.stderr ?? "";
    const match = stderr.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
    const last = match?.at(-1);
    if (last) {
      const m = last.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        if (Number.isFinite(secs) && secs > 0)
          return secs;
      }
    }
  } catch {
  }
  return 2;
}
async function extractClipFrame(ffmpegExe, clipPath, outPngPath, fromEnd = false) {
  try {
    const args = fromEnd ? ["-y", "-sseof", "-0.4", "-i", clipPath, "-frames:v", "1", outPngPath] : ["-y", "-i", clipPath, "-frames:v", "1", outPngPath];
    await execFileAsync2(ffmpegExe, args, { timeout: 15e3 });
    return await fsp2.readFile(outPngPath);
  } catch {
    if (fromEnd) {
      return extractClipFrame(ffmpegExe, clipPath, outPngPath, false);
    }
    return null;
  }
}
function splitEditorialTitle(raw) {
  if (raw.includes("\n")) {
    const [a, ...rest] = raw.split("\n");
    return [a.trim(), rest.join(" ").trim() || null];
  }
  const words = raw.trim().split(/\s+/);
  if (words.length >= 2 && raw.trim().length > 14) {
    return [words[0], words.slice(1).join(" ")];
  }
  return [raw.trim(), null];
}
async function renderTitleCardPng(width, height, spec, backdropPng) {
  const font = "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif";
  const inset = Math.max(18, Math.round(Math.min(width, height) * 0.044));
  const leftX = Math.round(width * 0.075);
  const titleSize = Math.max(36, Math.round(height * 0.098));
  const subSize = Math.max(15, Math.round(height * 0.029));
  const eyebrowSize = Math.max(11, Math.round(height * 0.018));
  const metaSize = Math.max(10, Math.round(height * 0.0165));
  const [line1, line2] = splitEditorialTitle(spec.title);
  const lineGap = Math.round(titleSize * 1.08);
  const blockH = (spec.badge ? eyebrowSize + 28 : 0) + titleSize + (line2 ? lineGap : 0) + (spec.subtitle ? subSize + 32 : 0);
  let cursorY = Math.round((height - blockH) / 2) + eyebrowSize;
  const parts = [];
  parts.push(`<rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="12" fill="none" stroke="rgba(255,255,255,0.085)" stroke-width="1"/>`);
  if (spec.badge) {
    parts.push(`<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${eyebrowSize}" font-weight="600" letter-spacing="2.6" fill="#a1a1aa">${escapeXml4(spec.badge.toUpperCase())}</text>`);
    cursorY += Math.round(titleSize * 1.18);
  } else {
    cursorY += Math.round(titleSize * 0.82);
  }
  parts.push(`<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${titleSize}" font-weight="700" letter-spacing="-1.6" fill="#fafafa" filter="url(#txtShadow)">${escapeXml4(line1)}</text>`);
  if (line2) {
    cursorY += lineGap;
    parts.push(`<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${titleSize}" font-weight="300" letter-spacing="-1.2" fill="#e4e4e7" filter="url(#txtShadow)">${escapeXml4(line2)}</text>`);
  }
  if (spec.subtitle) {
    cursorY += Math.round(subSize * 2.5);
    parts.push(`<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${subSize}" font-weight="400" fill="#a1a1aa" filter="url(#txtShadow)">${escapeXml4(spec.subtitle)}</text>`);
  }
  const metaY = height - inset - Math.max(18, Math.round(height * 0.036));
  const metaPadX = inset + Math.max(24, Math.round(width * 0.032));
  if (spec.metaLeft) {
    parts.push(`<text x="${metaPadX}" y="${metaY}" font-family="${font}" font-size="${metaSize}" font-weight="500" letter-spacing="2" fill="#71717a">${escapeXml4(spec.metaLeft.toUpperCase())}</text>`);
  }
  if (spec.metaRight) {
    parts.push(`<text x="${width - metaPadX}" y="${metaY}" text-anchor="end" font-family="${font}" font-size="${metaSize}" font-weight="500" letter-spacing="2" fill="#71717a">${escapeXml4(spec.metaRight.toUpperCase())}</text>`);
  }
  const useBlurredWorld = spec.backdrop !== "dark_studio" && spec.backdrop !== "gradient_slate" && Boolean(backdropPng);
  if (useBlurredWorld && backdropPng) {
    const blurredBg = await sharp7(backdropPng).resize(width, height, { fit: "cover" }).blur(Math.max(12, Math.round(height * 0.028))).modulate({ brightness: 0.44, saturation: 0.56 }).png().toBuffer();
    const overlaySvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="onyxWash" x1="0%" y1="0%" x2="100%" y2="25%">
          <stop offset="0%" stop-color="rgba(9,9,11,0.88)"/>
          <stop offset="58%" stop-color="rgba(9,9,11,0.68)"/>
          <stop offset="100%" stop-color="rgba(9,9,11,0.44)"/>
        </linearGradient>
        <radialGradient id="onyxVignette" cx="62%" cy="46%" r="72%">
          <stop offset="0%" stop-color="rgba(0,0,0,0)"/>
          <stop offset="100%" stop-color="rgba(5,5,7,0.72)"/>
        </radialGradient>
        <filter id="txtShadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow dx="0" dy="6" stdDeviation="14" flood-color="#000000" flood-opacity="0.55"/>
        </filter>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#onyxWash)"/>
      <rect width="${width}" height="${height}" fill="url(#onyxVignette)"/>
      ${parts.join("\n")}
    </svg>`;
    return sharp7(blurredBg).composite([{ input: Buffer.from(overlaySvg, "utf8"), left: 0, top: 0 }]).png().toBuffer();
  }
  const solidBg = spec.backdrop === "dark_studio" ? `<rect width="${width}" height="${height}" fill="#09090b"/>` : `<linearGradient id="onyxBg" x1="0%" y1="0%" x2="100%" y2="100%">
           <stop offset="0%" stop-color="#0d0d10"/>
           <stop offset="55%" stop-color="#09090b"/>
           <stop offset="100%" stop-color="#050507"/>
         </linearGradient>
         <radialGradient id="onyxSpot" cx="22%" cy="32%" r="62%">
           <stop offset="0%" stop-color="rgba(255,255,255,0.065)"/>
           <stop offset="50%" stop-color="rgba(255,255,255,0.015)"/>
           <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
         </radialGradient>`;
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      ${spec.backdrop === "dark_studio" ? "" : solidBg}
      <filter id="txtShadow" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="4" stdDeviation="10" flood-color="#000000" flood-opacity="0.4"/>
      </filter>
    </defs>
    ${spec.backdrop === "dark_studio" ? solidBg : `<rect width="${width}" height="${height}" fill="url(#onyxBg)"/><rect width="${width}" height="${height}" fill="url(#onyxSpot)"/>`}
    ${parts.join("\n")}
  </svg>`;
  return sharp7(Buffer.from(svg, "utf8")).png().toBuffer();
}
async function renderLowerThirdPng(width, height, spec) {
  const padX = Math.round(width * 0.036);
  const padBottom = Math.round(height * 0.052);
  const innerX = Math.max(20, Math.round(width * 0.018));
  const innerY = Math.max(16, Math.round(height * 0.022));
  const badgeSize = Math.max(11, Math.round(height * 0.0155));
  const titleSize = Math.max(20, Math.round(height * 0.032));
  const subSize = Math.max(13, Math.round(height * 0.019));
  const titleW = (spec.title?.length ?? 0) * titleSize * 0.56;
  const subW = (spec.subtitle?.length ?? 0) * subSize * 0.54;
  const badgeW = (spec.badge?.length ?? 0) * badgeSize * 0.72;
  const contentW = Math.max(titleW, subW, badgeW, 180);
  const boxW = Math.min(Math.round(width * 0.64), Math.round(contentW + innerX * 2 + 12));
  let contentH = 0;
  if (spec.badge)
    contentH += badgeSize + 8;
  if (spec.title)
    contentH += titleSize + (spec.subtitle ? 8 : 0);
  if (spec.subtitle)
    contentH += subSize + 2;
  const boxH = Math.round(contentH + innerY * 2);
  const bx = padX;
  const by = height - padBottom - boxH;
  const textX = bx + innerX;
  const lines = [];
  let cursorY = by + innerY;
  if (spec.badge) {
    lines.push(`<text x="${textX}" y="${cursorY + badgeSize - 1}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${badgeSize}" font-weight="600" letter-spacing="1.6" fill="#a1a1aa">${escapeXml4(spec.badge.toUpperCase())}</text>`);
    cursorY += badgeSize + 8;
  }
  if (spec.title) {
    lines.push(`<text x="${textX}" y="${cursorY + titleSize - 3}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${titleSize}" font-weight="600" letter-spacing="-0.3" fill="#fafafa">${escapeXml4(spec.title)}</text>`);
    cursorY += titleSize + 8;
  }
  if (spec.subtitle) {
    lines.push(`<text x="${textX}" y="${cursorY + subSize - 1}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${subSize}" font-weight="400" letter-spacing="0.1" fill="#a1a1aa">${escapeXml4(spec.subtitle)}</text>`);
  }
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="onyxCard" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgba(24,24,27,0.88)"/>
        <stop offset="100%" stop-color="rgba(9,9,11,0.92)"/>
      </linearGradient>
      <filter id="onyxShadow" x="-12%" y="-18%" width="124%" height="145%">
        <feDropShadow dx="0" dy="8" stdDeviation="12" flood-color="#000000" flood-opacity="0.5"/>
      </filter>
    </defs>
    <rect x="${bx}" y="${by}" width="${boxW}" height="${boxH}" rx="12" fill="url(#onyxCard)" stroke="rgba(255,255,255,0.11)" stroke-width="1" filter="url(#onyxShadow)"/>
    ${lines.join("\n")}
  </svg>`;
  return sharp7(Buffer.from(svg, "utf8")).png().toBuffer();
}
async function composeVideo(options) {
  if (!options.segments || options.segments.length === 0) {
    throw new Error("composeVideo requires at least one segment");
  }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) {
    throw new Error("ffmpeg not found on PATH (required for compose_video).");
  }
  const format = options.format ?? "mp4";
  const width = Math.max(160, Math.round((options.width ?? 1280) / 2) * 2);
  const height = Math.max(120, Math.round((options.height ?? 720) / 2) * 2);
  const fps = Math.max(1, Math.min(60, options.fps ?? 30));
  const defaultTransition = options.transition ?? "fade";
  const defaultTransDur = Math.max(0.1, Math.min(2.5, options.transitionDurationSec ?? 0.6));
  const outPath = path2.resolve(options.outputPath);
  await fsp2.mkdir(path2.dirname(outPath), { recursive: true });
  const tmpDir = await fsp2.mkdtemp(path2.join(os2.tmpdir(), "spyglass-compose-"));
  try {
    const prepared = [];
    if (options.intro) {
      const introDur = Math.max(0.5, options.intro.durationSec ?? 2.2);
      let introBg = null;
      if (options.intro.backdrop !== "dark_studio" && options.intro.backdrop !== "gradient_slate") {
        if (options.intro.backgroundImage) {
          introBg = await fsp2.readFile(path2.resolve(options.intro.backgroundImage)).catch(() => null);
        } else {
          introBg = await extractClipFrame(ffmpeg, path2.resolve(options.segments[0].inputPath), path2.join(tmpDir, "intro_bg.png"), false);
        }
      }
      const introPng = await renderTitleCardPng(width, height, options.intro, introBg);
      const introPath = path2.join(tmpDir, "intro.png");
      await fsp2.writeFile(introPath, introPng);
      prepared.push({
        inputArgs: ["-loop", "1", "-t", introDur.toFixed(3), "-framerate", String(fps), "-i", introPath],
        durationSec: introDur,
        speed: 1,
        transition: defaultTransition,
        transitionDurationSec: defaultTransDur
      });
    }
    for (let i = 0; i < options.segments.length; i++) {
      const seg = options.segments[i];
      const absInput = path2.resolve(seg.inputPath);
      await fsp2.access(absInput);
      const rawDur = await probeDurationSec(ffmpeg, absInput);
      const speed = Math.max(0.1, Math.min(8, seg.speed ?? 1));
      const start = Math.max(0, seg.trimStartSec ?? 0);
      const end = seg.trimEndSec !== void 0 ? Math.min(rawDur, Math.max(start + 0.2, seg.trimEndSec)) : rawDur;
      const effectiveDur = Math.max(0.25, (end - start) / speed);
      let overlayPath;
      if (seg.title || seg.subtitle || seg.badge) {
        const ovBuf = await renderLowerThirdPng(width, height, {
          title: seg.title,
          subtitle: seg.subtitle,
          badge: seg.badge
        });
        overlayPath = path2.join(tmpDir, `lower_third_${i}.png`);
        await fsp2.writeFile(overlayPath, ovBuf);
      }
      prepared.push({
        inputArgs: ["-i", absInput],
        durationSec: effectiveDur,
        speed,
        trimStartSec: start > 0 ? start : void 0,
        trimEndSec: seg.trimEndSec !== void 0 ? end : void 0,
        overlayPath,
        transition: seg.transition ?? defaultTransition,
        transitionDurationSec: Math.max(0.1, Math.min(2.5, seg.transitionDurationSec ?? defaultTransDur))
      });
    }
    if (options.outro) {
      const outroDur = Math.max(0.5, options.outro.durationSec ?? 2.4);
      let outroBg = null;
      if (options.outro.backdrop !== "dark_studio" && options.outro.backdrop !== "gradient_slate") {
        if (options.outro.backgroundImage) {
          outroBg = await fsp2.readFile(path2.resolve(options.outro.backgroundImage)).catch(() => null);
        } else {
          outroBg = await extractClipFrame(ffmpeg, path2.resolve(options.segments[options.segments.length - 1].inputPath), path2.join(tmpDir, "outro_bg.png"), true);
        }
      }
      const outroPng = await renderTitleCardPng(width, height, options.outro, outroBg);
      const outroPath = path2.join(tmpDir, "outro.png");
      await fsp2.writeFile(outroPath, outroPng);
      prepared.push({
        inputArgs: ["-loop", "1", "-t", outroDur.toFixed(3), "-framerate", String(fps), "-i", outroPath],
        durationSec: outroDur,
        speed: 1,
        transition: defaultTransition,
        transitionDurationSec: defaultTransDur
      });
    }
    const args = ["-y", "-hide_banner", "-loglevel", "warning"];
    const clipInputIdx = [];
    const overlayInputIdx = [];
    let nextInput = 0;
    for (const p of prepared) {
      clipInputIdx.push(nextInput++);
      args.push(...p.inputArgs);
      if (p.overlayPath) {
        overlayInputIdx.push(nextInput++);
        args.push("-loop", "1", "-t", p.durationSec.toFixed(3), "-i", p.overlayPath);
      } else {
        overlayInputIdx.push(null);
      }
    }
    let audioInputIndex = null;
    if (options.audioPath && format === "mp4") {
      const absAudio = path2.resolve(options.audioPath);
      await fsp2.access(absAudio);
      audioInputIndex = nextInput++;
      args.push("-stream_loop", "-1", "-i", absAudio);
    }
    const filterParts = [];
    const normalizedLabels = [];
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const inIdx = clipInputIdx[i];
      const chain = [];
      if (p.trimStartSec !== void 0 || p.trimEndSec !== void 0) {
        const parts = [];
        if (p.trimStartSec !== void 0)
          parts.push(`start=${p.trimStartSec.toFixed(3)}`);
        if (p.trimEndSec !== void 0)
          parts.push(`end=${p.trimEndSec.toFixed(3)}`);
        chain.push(`trim=${parts.join(":")}`);
      }
      chain.push(p.speed !== 1 ? `setpts=(PTS-STARTPTS)/${p.speed.toFixed(4)}` : "setpts=PTS-STARTPTS");
      chain.push(`fps=${fps}`);
      chain.push(`scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`);
      chain.push(`pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=#09090b`);
      chain.push("setsar=1");
      chain.push("format=yuva420p");
      const baseLabel = `vbase${i}`;
      filterParts.push(`[${inIdx}:v]${chain.join(",")}[${baseLabel}]`);
      const ovIdx = overlayInputIdx[i];
      if (ovIdx !== null && ovIdx !== void 0) {
        const outLabel = `vseg${i}`;
        const showStart = Math.min(0.25, p.durationSec * 0.15).toFixed(3);
        const showEnd = Math.max(0.2, p.durationSec - 0.25).toFixed(3);
        filterParts.push(`[${baseLabel}][${ovIdx}:v]overlay=0:0:shortest=1:enable='between(t,${showStart},${showEnd})',format=yuv420p[${outLabel}]`);
        normalizedLabels.push(outLabel);
      } else {
        const outLabel = `vseg${i}`;
        filterParts.push(`[${baseLabel}]format=yuv420p[${outLabel}]`);
        normalizedLabels.push(outLabel);
      }
    }
    let finalVideoLabel;
    let totalDurationSec = prepared[0].durationSec;
    if (prepared.length === 1) {
      finalVideoLabel = normalizedLabels[0];
    } else {
      let currentLabel = normalizedLabels[0];
      for (let i = 1; i < prepared.length; i++) {
        const nextClip = prepared[i];
        const nextLabel = normalizedLabels[i];
        const outLabel = i === prepared.length - 1 ? "vout" : `vx${i}`;
        const tr = nextClip.transition;
        if (tr === "cut") {
          filterParts.push(`[${currentLabel}][${nextLabel}]concat=n=2:v=1:a=0[${outLabel}]`);
          totalDurationSec += nextClip.durationSec;
        } else {
          const maxSafe = Math.max(0.1, Math.min(totalDurationSec - 0.05, nextClip.durationSec - 0.05) * 0.8);
          const transDur = Math.min(nextClip.transitionDurationSec, maxSafe);
          const offset = Math.max(0.05, totalDurationSec - transDur);
          filterParts.push(`[${currentLabel}][${nextLabel}]xfade=transition=${tr}:duration=${transDur.toFixed(3)}:offset=${offset.toFixed(3)}[${outLabel}]`);
          totalDurationSec = offset + nextClip.durationSec;
        }
        currentLabel = outLabel;
      }
      finalVideoLabel = currentLabel;
    }
    if (audioInputIndex !== null) {
      const vol = Math.max(0, Math.min(2, options.audioVolume ?? 0.7));
      const fadeSec = Math.max(0.1, Math.min(totalDurationSec * 0.3, options.audioFadeSec ?? 1.2));
      const fadeOutStart = Math.max(0, totalDurationSec - fadeSec);
      filterParts.push(`[${audioInputIndex}:a]atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(2)},afade=t=in:st=0:d=${fadeSec.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeSec.toFixed(2)}[aout]`);
    }
    if (format === "gif") {
      filterParts.push(`[${finalVideoLabel}]split[gs0][gs1];[gs0]palettegen=max_colors=256:stats_mode=diff[gp];[gs1][gp]paletteuse=dither=bayer:bayer_scale=3[vfinal]`);
      finalVideoLabel = "vfinal";
    }
    args.push("-filter_complex", filterParts.join(";"), "-map", `[${finalVideoLabel}]`);
    if (audioInputIndex !== null) {
      args.push("-map", "[aout]", "-c:a", "aac", "-b:a", "192k", "-shortest");
    } else {
      args.push("-an");
    }
    if (format === "webp") {
      args.push("-c:v", "libwebp", "-lossless", "0", "-quality", "85", "-loop", "0");
    } else if (format === "gif") {
      args.push("-loop", "0");
    } else {
      args.push("-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p", "-crf", "17", "-movflags", "+faststart");
    }
    args.push(outPath);
    await execFileAsync2(ffmpeg, args, { timeout: 18e4 });
    const stat = await fsp2.stat(outPath);
    return {
      outputPath: outPath,
      format,
      width,
      height,
      fps,
      durationSec: Number(totalDurationSec.toFixed(2)),
      segmentCount: options.segments.length,
      sizeBytes: stat.size
    };
  } finally {
    await fsp2.rm(tmpDir, { recursive: true, force: true }).catch(() => {
    });
  }
}

// packages/mcp/dist/session.js
import fs9 from "node:fs";
import fsp16 from "node:fs/promises";
import path19 from "node:path";
import { z as z3 } from "zod";

// packages/protocol/dist/state.js
import { z } from "zod";
var PROTOCOL_VERSION = "0.1.0";
var CaptureRegionSchema = z.enum([
  "full",
  "gui",
  "chat",
  "scoreboard",
  "tablist",
  "bossbar",
  "actionbar",
  "title",
  "hotbar"
]);
var BoundingBox2DSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative()
});
var SlotItemSchema = z.object({
  slot: z.number().int().nonnegative(),
  itemId: z.string(),
  count: z.number().int().nonnegative(),
  displayName: z.string().nullable(),
  lore: z.array(z.string()),
  customModelData: z.number().nullable().optional(),
  itemModel: z.string().nullable().optional(),
  x: z.number().int().optional(),
  y: z.number().int().optional()
});
var ScreenWidgetSchema = z.object({
  index: z.number().int().nonnegative(),
  className: z.string(),
  label: z.string(),
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().nonnegative(),
  height: z.number().int().nonnegative(),
  active: z.boolean(),
  visible: z.boolean(),
  isEditBox: z.boolean().default(false),
  value: z.string().optional()
});
var ScreenStateSchema = z.object({
  className: z.string(),
  title: z.string(),
  isContainer: z.boolean(),
  slotCount: z.number().int().nonnegative(),
  slots: z.array(SlotItemSchema),
  widgets: z.array(ScreenWidgetSchema).optional(),
  bounds: BoundingBox2DSchema.nullable().optional()
});
var ScoreboardStateSchema = z.object({
  title: z.string(),
  lines: z.array(z.string())
});
var BossbarStateSchema = z.object({
  id: z.string(),
  name: z.string(),
  progress: z.number(),
  color: z.string(),
  overlay: z.string()
});
var TitleStateSchema = z.object({
  title: z.string().nullable(),
  subtitle: z.string().nullable()
});
var DisplayEntitySchema = z.object({
  type: z.enum(["text_display", "item_display", "block_display", "armor_stand"]),
  uuid: z.string(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  distance: z.number(),
  text: z.string().nullable()
});
var PlayerStateSchema = z.object({
  name: z.string(),
  uuid: z.string(),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  yaw: z.number(),
  pitch: z.number(),
  dimension: z.string(),
  selectedHotbarSlot: z.number().int().min(0).max(8)
});
var ClientStateSchema = z.object({
  protocolVersion: z.string(),
  mcVersion: z.string(),
  modVersion: z.string(),
  inWorld: z.boolean(),
  serverAddress: z.string().nullable(),
  resourcePackLoading: z.boolean(),
  pendingChunkBuilds: z.number().int().nonnegative(),
  fps: z.number().int().nonnegative(),
  windowWidth: z.number().int().nonnegative(),
  windowHeight: z.number().int().nonnegative(),
  guiScale: z.number().int().nonnegative().default(1),
  player: PlayerStateSchema.nullable(),
  screen: ScreenStateSchema.nullable(),
  scoreboard: ScoreboardStateSchema.nullable(),
  bossbars: z.array(BossbarStateSchema),
  title: TitleStateSchema.nullable().default(null),
  actionbar: z.string().nullable().default(null),
  recentChat: z.array(z.string()),
  nearbyDisplays: z.array(DisplayEntitySchema).default([]),
  warnings: z.array(z.string())
});

// packages/protocol/dist/rpc.js
import { z as z2 } from "zod";
var PingParamsSchema = z2.object({});
var PingResultSchema = z2.object({
  protocolVersion: z2.string(),
  mcVersion: z2.string(),
  modVersion: z2.string(),
  inWorld: z2.boolean(),
  serverAddress: z2.string().nullable(),
  screenClass: z2.string().nullable()
});
var ConnectParamsSchema = z2.object({
  host: z2.string().min(1),
  port: z2.number().int().min(1).max(65535),
  timeoutMs: z2.number().int().positive().default(3e4)
});
var ConnectResultSchema = z2.object({
  connected: z2.boolean(),
  serverAddress: z2.string(),
  playerName: z2.string()
});
var DisconnectParamsSchema = z2.object({
  reason: z2.string().optional()
});
var DisconnectResultSchema = z2.object({
  disconnected: z2.boolean()
});
var SendCommandParamsSchema = z2.object({
  command: z2.string().min(1)
});
var SendCommandResultSchema = z2.object({
  sent: z2.boolean()
});
var WaitReadyParamsSchema = z2.object({
  waitForChunks: z2.boolean().default(true),
  waitForResourcePack: z2.boolean().default(true),
  settleFrames: z2.number().int().min(0).max(120).default(3),
  timeoutMs: z2.number().int().positive().default(2e4)
});
var WaitReadyResultSchema = z2.object({
  ready: z2.boolean(),
  elapsedMs: z2.number().nonnegative(),
  pendingChunkBuilds: z2.number().int().nonnegative()
});
var CaptureParamsSchema = z2.object({
  width: z2.number().int().min(64).max(7680).optional(),
  height: z2.number().int().min(64).max(4320).optional(),
  hideHud: z2.boolean().default(false),
  hideHand: z2.boolean().default(false),
  guiScale: z2.number().int().min(0).max(6).optional(),
  region: CaptureRegionSchema.default("full"),
  settleTicks: z2.number().int().min(0).max(60).default(2)
});
var CaptureResultSchema = z2.object({
  mimeType: z2.literal("image/png"),
  width: z2.number().int().positive(),
  height: z2.number().int().positive(),
  guiScale: z2.number().int().positive().optional(),
  base64: z2.string().min(1),
  bounds: BoundingBox2DSchema.nullable().optional(),
  regions: z2.record(BoundingBox2DSchema).optional()
});
var ClickSlotParamsSchema = z2.object({
  slot: z2.number().int().nonnegative(),
  button: z2.enum(["left", "right", "shift_left", "shift_right", "middle", "drop"]).default("left")
});
var ClickSlotResultSchema = z2.object({
  clicked: z2.boolean(),
  slot: z2.number().int().nonnegative()
});
var HoverSlotParamsSchema = z2.object({
  slot: z2.number().int().nonnegative(),
  shift: z2.boolean().default(false),
  ctrl: z2.boolean().default(false),
  alt: z2.boolean().default(false)
});
var HoverSlotResultSchema = z2.object({
  hovered: z2.boolean(),
  slot: z2.number().int().nonnegative(),
  mouseX: z2.number(),
  mouseY: z2.number(),
  itemName: z2.string().nullable().optional(),
  lore: z2.array(z2.string()).optional()
});
var ClearHoverParamsSchema = z2.object({});
var ClearHoverResultSchema = z2.object({
  cleared: z2.boolean()
});
var CloseScreenParamsSchema = z2.object({});
var CloseScreenResultSchema = z2.object({
  closed: z2.boolean()
});
var SetCameraParamsSchema = z2.object({
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  yaw: z2.number(),
  pitch: z2.number(),
  roll: z2.number().min(-180).max(180).optional(),
  fov: z2.number().min(15).max(120).optional(),
  hideHand: z2.boolean().default(true)
});
var SetCameraResultSchema = z2.object({
  active: z2.boolean(),
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  yaw: z2.number(),
  pitch: z2.number(),
  roll: z2.number().optional(),
  fov: z2.number().nullable()
});
var ResetCameraParamsSchema = z2.object({});
var ResetCameraResultSchema = z2.object({
  active: z2.boolean()
});
var UseItemParamsSchema = z2.object({
  hand: z2.enum(["main", "off"]).default("main"),
  slot: z2.number().int().min(0).max(8).optional()
});
var UseItemResultSchema = z2.object({
  used: z2.boolean(),
  result: z2.string()
});
var ClearChatParamsSchema = z2.object({});
var ClearChatResultSchema = z2.object({
  cleared: z2.boolean()
});
var OpenSingleplayerParamsSchema = z2.object({
  worldName: z2.string().min(1).default("spyglass_test"),
  flat: z2.boolean().default(true),
  reset: z2.boolean().default(true),
  timeoutMs: z2.number().int().positive().default(6e4)
});
var OpenSingleplayerResultSchema = z2.object({
  joined: z2.boolean(),
  worldName: z2.string(),
  playerName: z2.string()
});
var ServerCommandParamsSchema = z2.object({
  command: z2.string().min(1)
});
var ServerCommandResultSchema = z2.object({
  executed: z2.boolean()
});
var InteractBlockParamsSchema = z2.object({
  x: z2.number().int(),
  y: z2.number().int(),
  z: z2.number().int(),
  face: z2.enum(["up", "down", "north", "south", "east", "west"]).default("up"),
  hand: z2.enum(["main", "off"]).default("main"),
  slot: z2.number().int().min(0).max(8).optional()
});
var InteractBlockResultSchema = z2.object({
  interacted: z2.boolean(),
  result: z2.string(),
  screenClass: z2.string().nullable().optional()
});
var ClickWidgetParamsSchema = z2.object({
  index: z2.number().int().nonnegative().optional(),
  label: z2.string().min(1).optional(),
  x: z2.number().optional(),
  y: z2.number().optional(),
  button: z2.enum(["left", "right", "middle"]).default("left")
});
var ClickWidgetResultSchema = z2.object({
  clicked: z2.boolean(),
  label: z2.string().nullable().optional(),
  x: z2.number(),
  y: z2.number()
});
var TypeTextParamsSchema = z2.object({
  text: z2.string(),
  widgetIndex: z2.number().int().nonnegative().optional(),
  widgetLabel: z2.string().min(1).optional(),
  clearFirst: z2.boolean().default(false),
  submit: z2.boolean().default(false)
});
var TypeTextResultSchema = z2.object({
  typed: z2.boolean(),
  value: z2.string().nullable().optional()
});
var PressKeyParamsSchema = z2.object({
  key: z2.string().min(1),
  shift: z2.boolean().default(false),
  ctrl: z2.boolean().default(false),
  alt: z2.boolean().default(false)
});
var PressKeyResultSchema = z2.object({
  pressed: z2.boolean(),
  keyCode: z2.number().int()
});
var PathPoseSchema = z2.object({
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  yaw: z2.number(),
  pitch: z2.number(),
  roll: z2.number().optional(),
  fov: z2.number().optional(),
  timeTick: z2.number().int().optional()
});
var VideoFinishResultSchema = z2.object({
  outputPath: z2.string(),
  format: z2.string(),
  frameCount: z2.number().int().nonnegative(),
  fps: z2.number().int().positive(),
  width: z2.number().int().positive(),
  height: z2.number().int().positive(),
  sizeBytes: z2.number().int().nonnegative(),
  elapsedMs: z2.number().nonnegative()
});
var RenderPathParamsSchema = z2.object({
  outputPath: z2.string().min(1),
  format: z2.enum(["mp4", "webp", "gif"]).default("mp4"),
  fps: z2.number().int().min(1).max(60).default(30),
  maxWidth: z2.number().int().min(160).max(3840).optional(),
  hideHud: z2.boolean().default(true),
  hideHand: z2.boolean().default(true),
  settleFrames: z2.number().int().min(1).max(10).default(1),
  lockSimulation: z2.boolean().default(false),
  simulationSpeed: z2.number().min(0.05).max(10).default(1),
  ffmpegPath: z2.string().optional(),
  poses: z2.array(PathPoseSchema).min(1)
});
var StartVideoParamsSchema = z2.object({
  outputPath: z2.string().min(1),
  format: z2.enum(["mp4", "webp", "gif"]).default("mp4"),
  fps: z2.number().int().min(1).max(60).default(30),
  maxWidth: z2.number().int().min(160).max(3840).optional(),
  hideHud: z2.boolean().default(false),
  hideHand: z2.boolean().default(false),
  ffmpegPath: z2.string().optional()
});
var StartVideoResultSchema = z2.object({
  recording: z2.boolean(),
  outputPath: z2.string(),
  fps: z2.number().int().positive()
});
var StopVideoParamsSchema = z2.object({});
var SkinModelSchema = z2.enum(["classic", "slim"]);
var NpcPoseSchema = z2.enum([
  "standing",
  "crouching",
  "swimming",
  "sleeping",
  "fall_flying"
]);
var NpcEquipmentSchema = z2.object({
  mainHand: z2.string().optional(),
  offHand: z2.string().optional(),
  head: z2.string().optional(),
  chest: z2.string().optional(),
  legs: z2.string().optional(),
  feet: z2.string().optional()
});
var RigBonePoseSchema = z2.object({
  pitch: z2.number().optional(),
  yaw: z2.number().optional(),
  roll: z2.number().optional(),
  x: z2.number().optional(),
  y: z2.number().optional(),
  z: z2.number().optional()
});
var RigBonesSchema = z2.object({
  head: RigBonePoseSchema.optional(),
  body: RigBonePoseSchema.optional(),
  rightArm: RigBonePoseSchema.optional(),
  leftArm: RigBonePoseSchema.optional(),
  rightLeg: RigBonePoseSchema.optional(),
  leftLeg: RigBonePoseSchema.optional()
});
var RigPresetSchema = z2.enum([
  "walk",
  "run",
  "wave",
  "point",
  "salute",
  "cheer",
  "sit",
  "combat_stance",
  "idle_breathe",
  "crossed_arms",
  "bow",
  "t_pose",
  "dab"
]);
var SetSkinParamsSchema = z2.object({
  target: z2.string().min(1).default("self"),
  pngBase64: z2.string().min(1),
  model: SkinModelSchema.default("classic"),
  capeBase64: z2.string().min(1).optional(),
  displayName: z2.string().optional(),
  showNameTag: z2.boolean().optional()
});
var SetSkinResultSchema = z2.object({
  applied: z2.boolean(),
  target: z2.string(),
  model: SkinModelSchema,
  hasCape: z2.boolean()
});
var ClearSkinParamsSchema = z2.object({
  target: z2.string().optional()
});
var ClearSkinResultSchema = z2.object({
  cleared: z2.number().int().nonnegative()
});
var SetNameParamsSchema = z2.object({
  target: z2.string().min(1).default("self"),
  displayName: z2.string().optional(),
  showNameTag: z2.boolean().optional()
});
var SetNameResultSchema = z2.object({
  applied: z2.boolean(),
  target: z2.string()
});
var RigKeyframeSchema = z2.object({
  atMs: z2.number().int().min(0).max(3e5),
  preset: RigPresetSchema.optional(),
  bones: RigBonesSchema.optional(),
  easing: z2.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out")
});
var SetRigParamsSchema = z2.object({
  target: z2.string().min(1).default("self"),
  preset: RigPresetSchema.optional(),
  mode: z2.enum(["set", "add"]).default("set"),
  durationMs: z2.number().int().min(0).max(6e4).default(0),
  easing: z2.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
  loop: z2.boolean().default(true),
  bones: RigBonesSchema.optional(),
  keyframes: z2.array(RigKeyframeSchema).min(2).optional()
});
var SetRigResultSchema = z2.object({
  applied: z2.boolean(),
  target: z2.string(),
  preset: z2.string().optional()
});
var ClearRigParamsSchema = z2.object({
  target: z2.string().optional()
});
var ClearRigResultSchema = z2.object({
  cleared: z2.number().int().nonnegative()
});
var SpawnNpcParamsSchema = z2.object({
  id: z2.string().min(1),
  name: z2.string().optional(),
  showNameTag: z2.boolean().default(true),
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  yaw: z2.number().default(0),
  pitch: z2.number().default(0),
  headYaw: z2.number().optional(),
  pose: NpcPoseSchema.default("standing"),
  pngBase64: z2.string().min(1).optional(),
  model: SkinModelSchema.default("classic"),
  capeBase64: z2.string().min(1).optional(),
  equipment: NpcEquipmentSchema.optional(),
  rig: SetRigParamsSchema.omit({ target: true }).optional()
});
var SpawnNpcResultSchema = z2.object({
  id: z2.string(),
  entityId: z2.number().int(),
  x: z2.number(),
  y: z2.number(),
  z: z2.number()
});
var UpdateNpcParamsSchema = z2.object({
  id: z2.string().min(1),
  x: z2.number().optional(),
  y: z2.number().optional(),
  z: z2.number().optional(),
  yaw: z2.number().optional(),
  pitch: z2.number().optional(),
  headYaw: z2.number().optional(),
  lookAt: z2.object({ x: z2.number(), y: z2.number(), z: z2.number() }).optional(),
  durationMs: z2.number().int().min(0).max(6e4).default(0),
  easing: z2.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
  sprint: z2.boolean().optional(),
  pose: NpcPoseSchema.optional(),
  name: z2.string().optional(),
  showNameTag: z2.boolean().optional(),
  equipment: NpcEquipmentSchema.optional(),
  swingArm: z2.enum(["main", "off"]).optional()
});
var UpdateNpcResultSchema = z2.object({
  id: z2.string(),
  entityId: z2.number().int(),
  x: z2.number(),
  y: z2.number(),
  z: z2.number()
});
var RemoveNpcParamsSchema = z2.object({
  id: z2.string().optional()
});
var RemoveNpcResultSchema = z2.object({
  removed: z2.number().int().nonnegative()
});
var PlayerControlParamsSchema = z2.object({
  moveTo: z2.object({ x: z2.number(), y: z2.number().optional(), z: z2.number() }).optional(),
  stopDistance: z2.number().positive().default(0.4),
  timeoutMs: z2.number().int().min(100).max(12e4).default(15e3),
  forward: z2.number().min(-1).max(1).optional(),
  strafe: z2.number().min(-1).max(1).optional(),
  sprint: z2.boolean().optional(),
  sneak: z2.boolean().optional(),
  jump: z2.boolean().optional(),
  autoJump: z2.boolean().default(true),
  durationMs: z2.number().int().min(0).max(6e4).optional(),
  yaw: z2.number().optional(),
  pitch: z2.number().optional(),
  lookAt: z2.object({ x: z2.number(), y: z2.number(), z: z2.number() }).optional(),
  lookAtEntity: z2.string().optional(),
  swingHand: z2.enum(["main", "off"]).optional(),
  selectSlot: z2.number().int().min(0).max(8).optional(),
  chat: z2.string().optional(),
  stop: z2.boolean().optional(),
  wait: z2.boolean().default(false)
});
var PlayerControlResultSchema = z2.object({
  ok: z2.boolean(),
  arrived: z2.boolean().optional(),
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  yaw: z2.number(),
  pitch: z2.number()
});
var FollowCameraParamsSchema = z2.object({
  target: z2.string().min(1).default("self"),
  mode: z2.enum(["offset", "over_shoulder", "orbit"]).default("over_shoulder"),
  offset: z2.object({ x: z2.number(), y: z2.number(), z: z2.number() }).optional(),
  distance: z2.number().positive().default(4.2),
  heightOffset: z2.number().default(1.7),
  shoulderOffset: z2.number().default(0.65),
  orbitSpeedDegPerSec: z2.number().default(45),
  startAngleDeg: z2.number().default(0),
  lookAtOffset: z2.object({
    x: z2.number().default(0),
    y: z2.number().default(1.25),
    z: z2.number().default(0)
  }).optional(),
  smoothing: z2.number().min(0).max(1).default(0.22),
  fov: z2.number().min(20).max(110).optional(),
  roll: z2.number().min(-180).max(180).default(0),
  hideHand: z2.boolean().default(true)
});
var FollowCameraResultSchema = z2.object({
  active: z2.boolean(),
  target: z2.string(),
  mode: z2.string()
});
var SpawnParticleParamsSchema = z2.object({
  particle: z2.string().min(1),
  x: z2.number(),
  y: z2.number(),
  z: z2.number(),
  count: z2.number().int().min(1).max(500).default(20),
  spreadX: z2.number().min(0).default(0.4),
  spreadY: z2.number().min(0).default(0.4),
  spreadZ: z2.number().min(0).default(0.4),
  speed: z2.number().min(0).default(0.05),
  color: z2.string().optional(),
  scale: z2.number().positive().default(1)
});
var SpawnParticleResultSchema = z2.object({
  spawned: z2.number().int().nonnegative(),
  particle: z2.string()
});
var PlaySoundParamsSchema = z2.object({
  sound: z2.string().min(1),
  x: z2.number().optional(),
  y: z2.number().optional(),
  z: z2.number().optional(),
  volume: z2.number().min(0).max(10).default(1),
  pitch: z2.number().min(0.1).max(4).default(1)
});
var PlaySoundResultSchema = z2.object({
  played: z2.boolean(),
  sound: z2.string()
});
var LensMethodMap = {
  ping: { params: PingParamsSchema, result: PingResultSchema },
  connect: { params: ConnectParamsSchema, result: ConnectResultSchema },
  disconnect: { params: DisconnectParamsSchema, result: DisconnectResultSchema },
  open_singleplayer: { params: OpenSingleplayerParamsSchema, result: OpenSingleplayerResultSchema },
  server_command: { params: ServerCommandParamsSchema, result: ServerCommandResultSchema },
  get_state: { params: z2.object({}), result: ClientStateSchema },
  send_command: { params: SendCommandParamsSchema, result: SendCommandResultSchema },
  wait_ready: { params: WaitReadyParamsSchema, result: WaitReadyResultSchema },
  capture: { params: CaptureParamsSchema, result: CaptureResultSchema },
  render_path: { params: RenderPathParamsSchema, result: VideoFinishResultSchema },
  start_video: { params: StartVideoParamsSchema, result: StartVideoResultSchema },
  stop_video: { params: StopVideoParamsSchema, result: VideoFinishResultSchema },
  click_slot: { params: ClickSlotParamsSchema, result: ClickSlotResultSchema },
  hover_slot: { params: HoverSlotParamsSchema, result: HoverSlotResultSchema },
  clear_hover: { params: ClearHoverParamsSchema, result: ClearHoverResultSchema },
  close_screen: { params: CloseScreenParamsSchema, result: CloseScreenResultSchema },
  set_camera: { params: SetCameraParamsSchema, result: SetCameraResultSchema },
  follow_camera: { params: FollowCameraParamsSchema, result: FollowCameraResultSchema },
  reset_camera: { params: ResetCameraParamsSchema, result: ResetCameraResultSchema },
  use_item: { params: UseItemParamsSchema, result: UseItemResultSchema },
  interact_block: { params: InteractBlockParamsSchema, result: InteractBlockResultSchema },
  click_widget: { params: ClickWidgetParamsSchema, result: ClickWidgetResultSchema },
  type_text: { params: TypeTextParamsSchema, result: TypeTextResultSchema },
  press_key: { params: PressKeyParamsSchema, result: PressKeyResultSchema },
  clear_chat: { params: ClearChatParamsSchema, result: ClearChatResultSchema },
  set_skin: { params: SetSkinParamsSchema, result: SetSkinResultSchema },
  clear_skin: { params: ClearSkinParamsSchema, result: ClearSkinResultSchema },
  set_name: { params: SetNameParamsSchema, result: SetNameResultSchema },
  spawn_npc: { params: SpawnNpcParamsSchema, result: SpawnNpcResultSchema },
  update_npc: { params: UpdateNpcParamsSchema, result: UpdateNpcResultSchema },
  remove_npc: { params: RemoveNpcParamsSchema, result: RemoveNpcResultSchema },
  set_rig: { params: SetRigParamsSchema, result: SetRigResultSchema },
  clear_rig: { params: ClearRigParamsSchema, result: ClearRigResultSchema },
  player_control: { params: PlayerControlParamsSchema, result: PlayerControlResultSchema },
  spawn_particle: { params: SpawnParticleParamsSchema, result: SpawnParticleResultSchema },
  play_sound: { params: PlaySoundParamsSchema, result: PlaySoundResultSchema }
};
var RpcRequestSchema = z2.object({
  id: z2.string().min(1),
  protocolVersion: z2.string().default(PROTOCOL_VERSION),
  method: z2.string().min(1),
  params: z2.record(z2.unknown()).default({})
});
var RpcErrorPayloadSchema = z2.object({
  code: z2.string().min(1),
  message: z2.string(),
  details: z2.unknown().optional()
});
var RpcResponseSchema = z2.union([
  z2.object({
    id: z2.string().min(1),
    ok: z2.literal(true),
    result: z2.unknown()
  }),
  z2.object({
    id: z2.string().min(1),
    ok: z2.literal(false),
    error: RpcErrorPayloadSchema
  })
]);
var RpcEventSchema = z2.object({
  event: z2.enum([
    "ready",
    "connected",
    "disconnected",
    "chat",
    "title",
    "actionbar",
    "gui_open",
    "gui_close",
    "resource_pack",
    "warning"
  ]),
  timestamp: z2.number(),
  payload: z2.record(z2.unknown()).default({})
});

// packages/runtime/dist/paths.js
import os3 from "node:os";
import path3 from "node:path";
var DEFAULT_MC_VERSION = "26.3";
var SPYGLASS_GITHUB_REPO = "Skullmc1/Spyglass";
var DEFAULT_LENS_RELEASE_TAG = "v0.6.0";
var MIN_JAVA_MAJOR = 25;
function resolveLensTargetVersion(mcVersion) {
  const parts = mcVersion.split(".").map((n) => Number.parseInt(n, 10));
  const major = parts[0] ?? 26;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (major >= 26) {
    return DEFAULT_MC_VERSION;
  }
  if (major === 1 && minor === 21) {
    if (patch <= 1)
      return "1.21.1";
    if (patch <= 4)
      return "1.21.4";
    if (patch <= 8)
      return "1.21.8";
    return "1.21.11";
  }
  return mcVersion;
}
function getJavaVersionRange(mcVersion) {
  const parts = mcVersion.split(".").map((n) => Number.parseInt(n, 10));
  const major = parts[0] ?? 26;
  const minor = parts[1] ?? 0;
  const patch = parts[2] ?? 0;
  if (major >= 26) {
    return { minMajor: 25, preferredMajor: 25 };
  }
  if (major === 1 && (minor >= 21 || minor === 20 && patch >= 5)) {
    return { minMajor: 21, maxMajor: 25, preferredMajor: 21 };
  }
  return { minMajor: 17, maxMajor: 21, preferredMajor: 17 };
}
function getRequiredJavaMajor(mcVersion) {
  return getJavaVersionRange(mcVersion).minMajor;
}
function getSpyglassPaths(customRoot) {
  const root = path3.resolve(customRoot ?? process.env.SPYGLASS_HOME ?? path3.join(os3.homedir(), ".spyglass"));
  const minecraftDir = path3.join(root, "minecraft");
  return {
    root,
    javaDir: path3.join(root, "java"),
    minecraftDir,
    versionsDir: path3.join(minecraftDir, "versions"),
    librariesDir: path3.join(minecraftDir, "libraries"),
    assetsDir: path3.join(minecraftDir, "assets"),
    nativesDir: path3.join(minecraftDir, "natives"),
    modsCacheDir: path3.join(minecraftDir, "mods"),
    lensDir: path3.join(root, "lens"),
    paperDir: path3.join(root, "paper"),
    neoforgeDir: path3.join(root, "neoforge"),
    instancesDir: path3.join(root, "instances")
  };
}

// packages/runtime/dist/download.js
import crypto from "node:crypto";
import fs from "node:fs";
import fsp3 from "node:fs/promises";
import path4 from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
var USER_AGENT = "Spyglass/0.1.0 (https://github.com/spyglass)";
async function fileHash(filePath, algo) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algo);
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}
async function verifyFile(filePath, expected) {
  try {
    const stat = await fsp3.stat(filePath);
    if (!stat.isFile() || stat.size === 0)
      return false;
    if (expected?.sha256) {
      return await fileHash(filePath, "sha256") === expected.sha256.toLowerCase();
    }
    if (expected?.sha1) {
      return await fileHash(filePath, "sha1") === expected.sha1.toLowerCase();
    }
    return true;
  } catch {
    return false;
  }
}
async function fetchJson(url, timeoutMs = 2e4) {
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}: ${await res.text().catch(() => "")}`);
  }
  return await res.json();
}
async function downloadFile(opts) {
  if (await verifyFile(opts.dest, { sha1: opts.sha1, sha256: opts.sha256 })) {
    return { cached: true };
  }
  await fsp3.mkdir(path4.dirname(opts.dest), { recursive: true });
  const tmpPath = `${opts.dest}.${process.pid}.${Date.now()}.tmp`;
  try {
    const res = await fetch(opts.url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(12e4)
    });
    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} downloading ${opts.url}`);
    }
    const nodeStream = Readable.fromWeb(res.body);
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
    await fsp3.rename(tmpPath, opts.dest);
    return { cached: false };
  } catch (err) {
    await fsp3.rm(tmpPath, { force: true }).catch(() => {
    });
    throw err;
  }
}
async function runWithConcurrency(items, concurrency, worker) {
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, Math.max(1, items.length)) }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length)
        return;
      await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
}

// packages/runtime/dist/java.js
import { execFile as execFile3 } from "node:child_process";
import fs2 from "node:fs";
import fsp4 from "node:fs/promises";
import path5 from "node:path";
import { promisify as promisify3 } from "node:util";
var execFileAsync3 = promisify3(execFile3);
function parseJavaMajorVersion(output) {
  const match = output.match(/version\s+"([^"]+)"/i);
  if (!match)
    return null;
  const raw = match[1];
  const parts = raw.split(/[._+-]/);
  const first = Number.parseInt(parts[0] ?? "", 10);
  if (Number.isNaN(first))
    return null;
  if (first === 1 && parts[1]) {
    const second = Number.parseInt(parts[1], 10);
    return Number.isNaN(second) ? null : { major: second, raw };
  }
  return { major: first, raw };
}
async function probeJava(executable, source) {
  try {
    const { stdout, stderr } = await execFileAsync3(executable, ["-version"], {
      timeout: 5e3
    });
    const combined = `${stdout}
${stderr}`;
    const parsed = parseJavaMajorVersion(combined);
    if (!parsed)
      return null;
    return {
      executable,
      majorVersion: parsed.major,
      rawVersion: parsed.raw,
      source
    };
  } catch {
    return null;
  }
}
function collectManagedJavaCandidates(javaDir, exeName) {
  const out = [];
  if (!fs2.existsSync(javaDir))
    return out;
  for (const entry of fs2.readdirSync(javaDir, { withFileTypes: true })) {
    if (!entry.isDirectory())
      continue;
    const base = path5.join(javaDir, entry.name);
    out.push(path5.join(base, "bin", exeName));
    out.push(path5.join(base, "Contents", "Home", "bin", exeName));
    try {
      for (const sub of fs2.readdirSync(base, { withFileTypes: true })) {
        if (!sub.isDirectory())
          continue;
        const subDir = path5.join(base, sub.name);
        out.push(path5.join(subDir, "bin", exeName));
        out.push(path5.join(subDir, "Contents", "Home", "bin", exeName));
      }
    } catch {
    }
  }
  return out;
}
async function findJavaRuntime(paths, minMajor = MIN_JAVA_MAJOR, maxMajor) {
  const exeName = process.platform === "win32" ? "java.exe" : "java";
  const candidates = [];
  if (process.env.SPYGLASS_JAVA) {
    candidates.push({ exe: process.env.SPYGLASS_JAVA, source: "env" });
  }
  if (process.env.JAVA_HOME) {
    candidates.push({ exe: path5.join(process.env.JAVA_HOME, "bin", exeName), source: "env" });
  }
  for (const exe of collectManagedJavaCandidates(paths.javaDir, exeName)) {
    candidates.push({ exe, source: "managed" });
  }
  candidates.push({ exe: exeName, source: "path" });
  if (process.platform === "win32") {
    for (const base of [
      "C:\\Program Files\\Java",
      "C:\\Program Files\\Eclipse Adoptium",
      "C:\\Program Files\\Microsoft"
    ]) {
      if (fs2.existsSync(base)) {
        for (const entry of fs2.readdirSync(base, { withFileTypes: true })) {
          if (entry.isDirectory()) {
            candidates.push({ exe: path5.join(base, entry.name, "bin", exeName), source: "system" });
          }
        }
      }
    }
  }
  let best = null;
  const seen = /* @__PURE__ */ new Set();
  for (const c of candidates) {
    const key = c.exe.toLowerCase();
    if (seen.has(key))
      continue;
    seen.add(key);
    const info = await probeJava(c.exe, c.source);
    if (!info)
      continue;
    if (info.majorVersion < minMajor)
      continue;
    if (maxMajor !== void 0 && info.majorVersion > maxMajor)
      continue;
    if (!best || info.majorVersion > best.majorVersion) {
      best = info;
    }
  }
  return best;
}
function adoptiumOs() {
  if (process.platform === "win32")
    return "windows";
  if (process.platform === "darwin")
    return "mac";
  return "linux";
}
function adoptiumArch() {
  if (process.arch === "arm64")
    return "aarch64";
  return "x64";
}
async function ensureJavaRuntime(paths, minMajor = MIN_JAVA_MAJOR, maxMajor, preferredMajor = minMajor) {
  const existing = await findJavaRuntime(paths, minMajor, maxMajor);
  if (existing)
    return existing;
  const osName = adoptiumOs();
  const archName = adoptiumArch();
  const ext = process.platform === "win32" ? "zip" : "tar.gz";
  const targetDir = path5.join(paths.javaDir, `temurin-${preferredMajor}`);
  const archivePath = path5.join(paths.javaDir, `temurin-${preferredMajor}.${ext}`);
  await fsp4.mkdir(targetDir, { recursive: true });
  const url = `https://api.adoptium.net/v3/binary/latest/${preferredMajor}/ga/${osName}/${archName}/jdk/hotspot/normal/eclipse`;
  await downloadFile({ url, dest: archivePath });
  await execFileAsync3("tar", ["-xf", archivePath, "-C", targetDir], { timeout: 12e4 });
  await fsp4.rm(archivePath, { force: true });
  const provisioned = await findJavaRuntime(paths, minMajor, maxMajor);
  if (!provisioned) {
    throw new Error(`Provisioned Temurin JDK ${preferredMajor} into ${targetDir} but failed to locate a compatible java executable.`);
  }
  return provisioned;
}

// packages/runtime/dist/mojang.js
import fsp5 from "node:fs/promises";
import path6 from "node:path";
var PISTON_MANIFEST_URL = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json";
var RESOURCES_BASE_URL = "https://resources.download.minecraft.net";
function currentMojangOs() {
  if (process.platform === "win32")
    return "windows";
  if (process.platform === "darwin")
    return "osx";
  return "linux";
}
function currentMojangArch() {
  if (process.arch === "ia32")
    return "x86";
  if (process.arch === "arm64")
    return "arm64";
  return "x64";
}
function evaluateRules(rules, features = {}) {
  if (!rules || rules.length === 0)
    return true;
  const osName = currentMojangOs();
  const osArch = currentMojangArch();
  let allowed = false;
  for (const rule of rules) {
    let matches = true;
    if (rule.os?.name && rule.os.name !== osName) {
      matches = false;
    }
    if (rule.os?.arch && rule.os.arch !== osArch) {
      matches = false;
    }
    if (rule.features) {
      for (const [k, v] of Object.entries(rule.features)) {
        if (Boolean(features[k]) !== v) {
          matches = false;
          break;
        }
      }
    }
    if (matches) {
      allowed = rule.action === "allow";
    }
  }
  return allowed;
}
async function fetchVersionManifest(paths, mcVersion = DEFAULT_MC_VERSION) {
  const versionDir = path6.join(paths.versionsDir, mcVersion);
  const manifestPath = path6.join(versionDir, `${mcVersion}.json`);
  try {
    const raw = await fsp5.readFile(manifestPath, "utf8");
    return JSON.parse(raw);
  } catch {
  }
  const top = await fetchJson(PISTON_MANIFEST_URL);
  const entry = top.versions.find((v) => v.id === mcVersion);
  if (!entry) {
    throw new Error(`Minecraft version "${mcVersion}" not found in Mojang manifest`);
  }
  await downloadFile({ url: entry.url, dest: manifestPath, sha1: entry.sha1 });
  return JSON.parse(await fsp5.readFile(manifestPath, "utf8"));
}
async function provisionMinecraftClient(paths, mcVersion = DEFAULT_MC_VERSION, onProgress, options) {
  onProgress?.({ stage: "manifest", completed: 0, total: 1, detail: `Fetching MC ${mcVersion}` });
  const manifest = await fetchVersionManifest(paths, mcVersion);
  onProgress?.({ stage: "manifest", completed: 1, total: 1 });
  const versionDir = path6.join(paths.versionsDir, mcVersion);
  const clientJar = path6.join(versionDir, `${mcVersion}.jar`);
  onProgress?.({ stage: "client", completed: 0, total: 1, detail: "client.jar" });
  await downloadFile({
    url: manifest.downloads.client.url,
    dest: clientJar,
    sha1: manifest.downloads.client.sha1
  });
  onProgress?.({ stage: "client", completed: 1, total: 1 });
  const activeLibs = manifest.libraries.filter((lib) => evaluateRules(lib.rules) && Boolean(lib.downloads?.artifact));
  let libsDone = 0;
  const libraryJars = [];
  await runWithConcurrency(activeLibs, 12, async (lib) => {
    const art = lib.downloads.artifact;
    const dest = path6.join(paths.librariesDir, ...art.path.split("/"));
    await downloadFile({ url: art.url, dest, sha1: art.sha1 });
    libraryJars.push(dest);
    libsDone++;
    onProgress?.({ stage: "libraries", completed: libsDone, total: activeLibs.length });
  });
  const assetIndexPath = path6.join(paths.assetsDir, "indexes", `${manifest.assetIndex.id}.json`);
  await downloadFile({
    url: manifest.assetIndex.url,
    dest: assetIndexPath,
    sha1: manifest.assetIndex.sha1
  });
  if (!options?.skipAssets) {
    const verifiedStampPath = path6.join(paths.assetsDir, "indexes", `${manifest.assetIndex.id}.verified`);
    let alreadyVerified = false;
    try {
      const stamp = (await fsp5.readFile(verifiedStampPath, "utf8")).trim();
      alreadyVerified = stamp === manifest.assetIndex.sha1;
    } catch {
      alreadyVerified = false;
    }
    if (!alreadyVerified) {
      const assetIndex = JSON.parse(await fsp5.readFile(assetIndexPath, "utf8"));
      const uniqueHashes = /* @__PURE__ */ new Map();
      for (const obj of Object.values(assetIndex.objects)) {
        uniqueHashes.set(obj.hash, obj.hash.slice(0, 2));
      }
      const entries = [...uniqueHashes.entries()];
      let assetsDone = 0;
      await runWithConcurrency(entries, 16, async ([hash, prefix]) => {
        const dest = path6.join(paths.assetsDir, "objects", prefix, hash);
        await downloadFile({
          url: `${RESOURCES_BASE_URL}/${prefix}/${hash}`,
          dest,
          sha1: hash
        });
        assetsDone++;
        if (assetsDone % 100 === 0 || assetsDone === entries.length) {
          onProgress?.({ stage: "assets", completed: assetsDone, total: entries.length });
        }
      });
      await fsp5.writeFile(verifiedStampPath, `${manifest.assetIndex.sha1}
`, "utf8");
    }
  }
  const nativesDir = path6.join(paths.nativesDir, mcVersion);
  await fsp5.mkdir(nativesDir, { recursive: true });
  return {
    version: mcVersion,
    manifest,
    clientJar,
    libraryJars,
    assetIndexId: manifest.assetIndex.id,
    assetsDir: paths.assetsDir,
    nativesDir
  };
}

// packages/runtime/dist/fabric.js
import fsp6 from "node:fs/promises";
import path7 from "node:path";
var FABRIC_META_BASE = "https://meta.fabricmc.net/v2";
var MODRINTH_API_BASE = "https://api.modrinth.com/v2";
function mavenCoordToPath(coord) {
  const parts = coord.split(":");
  const group = parts[0].replaceAll(".", "/");
  const artifact = parts[1];
  const version = parts[2];
  const classifier = parts[3] ? `-${parts[3]}` : "";
  return `${group}/${artifact}/${version}/${artifact}-${version}${classifier}.jar`;
}
async function provisionFabric(paths, mcVersion = DEFAULT_MC_VERSION, preferredLoaderVersion) {
  let loaderVersion = preferredLoaderVersion;
  if (!loaderVersion) {
    const loaders = await fetchJson(`${FABRIC_META_BASE}/versions/loader/${encodeURIComponent(mcVersion)}`);
    const chosen = loaders.find((l) => l.loader.stable) ?? loaders[0];
    if (!chosen) {
      throw new Error(`No Fabric Loader found for Minecraft ${mcVersion}`);
    }
    loaderVersion = chosen.loader.version;
  }
  const profileDir = path7.join(paths.versionsDir, `fabric-${loaderVersion}-${mcVersion}`);
  const profilePath = path7.join(profileDir, "profile.json");
  let profile;
  try {
    profile = JSON.parse(await fsp6.readFile(profilePath, "utf8"));
  } catch {
    profile = await fetchJson(`${FABRIC_META_BASE}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`);
    await fsp6.mkdir(profileDir, { recursive: true });
    await fsp6.writeFile(profilePath, JSON.stringify(profile, null, 2), "utf8");
  }
  const libraryJars = [];
  await runWithConcurrency(profile.libraries, 8, async (lib) => {
    const relPath = mavenCoordToPath(lib.name);
    const baseUrl = (lib.url ?? "https://maven.fabricmc.net/").replace(/\/?$/, "/");
    const dest = path7.join(paths.librariesDir, ...relPath.split("/"));
    await downloadFile({
      url: `${baseUrl}${relPath}`,
      dest,
      sha1: lib.sha1,
      sha256: lib.sha256
    });
    libraryJars.push(dest);
  });
  const modCacheDir = path7.join(paths.modsCacheDir, mcVersion);
  await fsp6.mkdir(modCacheDir, { recursive: true });
  const metaPath = path7.join(modCacheDir, "fabric-api.meta.json");
  let fabricApiJar;
  let fabricApiVersion;
  try {
    const cached = JSON.parse(await fsp6.readFile(metaPath, "utf8"));
    const candidate = path7.join(modCacheDir, cached.file);
    await fsp6.access(candidate);
    fabricApiJar = candidate;
    fabricApiVersion = cached.version;
  } catch {
    const versions = await fetchJson(`${MODRINTH_API_BASE}/project/fabric-api/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}&loaders=${encodeURIComponent(JSON.stringify(["fabric"]))}`);
    const latest = versions[0];
    if (!latest || latest.files.length === 0) {
      throw new Error(`No Fabric API build found on Modrinth for Minecraft ${mcVersion}`);
    }
    const file = latest.files.find((f) => f.primary) ?? latest.files[0];
    fabricApiJar = path7.join(modCacheDir, file.filename);
    fabricApiVersion = latest.version_number;
    await downloadFile({
      url: file.url,
      dest: fabricApiJar,
      sha1: file.hashes?.sha1
    });
    await fsp6.writeFile(metaPath, JSON.stringify({ version: fabricApiVersion, file: file.filename, sha1: file.hashes?.sha1 }, null, 2), "utf8");
  }
  return {
    mcVersion,
    loaderVersion,
    profile,
    libraryJars,
    fabricApiJar,
    fabricApiVersion
  };
}

// packages/runtime/dist/neoforge.js
import { spawn } from "node:child_process";
import fs3 from "node:fs";
import fsp7 from "node:fs/promises";
import path8 from "node:path";
var NEOFORGE_MAVEN_BASE = "https://maven.neoforged.net/releases";
function parseNeoForgeVersionsFromMetadata(xml, mcVersion) {
  const versions = [];
  const regex = /<version>([^<]+)<\/version>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const v = match[1]?.trim();
    if (v)
      versions.push(v);
  }
  const directPrefix = `${mcVersion}.`;
  const direct = versions.filter((v) => v.startsWith(directPrefix));
  if (direct.length > 0)
    return direct;
  const parts = mcVersion.split(".");
  if (parts[0] === "1" && parts.length >= 2) {
    const nfPrefix = parts.length === 2 ? `${parts[1]}.0.` : `${parts[1]}.${parts[2]}.`;
    return versions.filter((v) => v.startsWith(nfPrefix));
  }
  return [];
}
function resolveNeoForgeArgs(entries, vars) {
  if (!entries)
    return [];
  const out = [];
  for (const entry of entries) {
    if (typeof entry === "string") {
      out.push(substituteVars(entry, vars));
    } else if (evaluateRules(entry.rules)) {
      const vals = Array.isArray(entry.value) ? entry.value : [entry.value];
      for (const v of vals) {
        out.push(substituteVars(v, vars));
      }
    }
  }
  return out;
}
function substituteVars(input, vars) {
  return input.replace(/\$\{([a-zA-Z0-9_]+)\}/g, (full, key) => vars[key] ?? full);
}
async function fetchLatestNeoForgeVersion(mcVersion) {
  const url = `${NEOFORGE_MAVEN_BASE}/net/neoforged/neoforge/maven-metadata.xml`;
  const res = await fetch(url, {
    headers: { "User-Agent": "Spyglass/0.2.0" },
    signal: AbortSignal.timeout(3e4)
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch NeoForge metadata (${res.status} ${res.statusText})`);
  }
  const xml = await res.text();
  const matching = parseNeoForgeVersionsFromMetadata(xml, mcVersion);
  if (matching.length === 0) {
    throw new Error(`No NeoForge builds found on maven.neoforged.net for Minecraft ${mcVersion}`);
  }
  return matching[matching.length - 1];
}
async function runInstaller(javaExecutable, installerJar, minecraftDir, workDir) {
  await new Promise((resolve, reject) => {
    const logs = [];
    const proc = spawn(javaExecutable, ["-jar", installerJar, "--install-client", minecraftDir], {
      cwd: workDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    const onChunk = (chunk) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line)
          continue;
        logs.push(line);
        if (logs.length > 80)
          logs.shift();
      }
    };
    proc.stdout?.on("data", onChunk);
    proc.stderr?.on("data", onChunk);
    proc.on("error", reject);
    proc.on("exit", (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`NeoForge installer failed (exit=${code}). Last logs:
${logs.slice(-25).join("\n")}`));
      }
    });
  });
}
async function provisionNeoForge(paths, java, mcVersion = DEFAULT_MC_VERSION, preferredVersion) {
  const nfCacheDir = path8.join(paths.neoforgeDir, mcVersion);
  await fsp7.mkdir(nfCacheDir, { recursive: true });
  const latestMetaPath = path8.join(nfCacheDir, "latest.json");
  let neoForgeVersion = preferredVersion;
  if (!neoForgeVersion) {
    try {
      const cached = JSON.parse(await fsp7.readFile(latestMetaPath, "utf8"));
      const expectedProfile = path8.join(paths.versionsDir, `neoforge-${cached.version}`, `neoforge-${cached.version}.json`);
      if (fs3.existsSync(expectedProfile)) {
        neoForgeVersion = cached.version;
      }
    } catch {
    }
  }
  if (!neoForgeVersion) {
    neoForgeVersion = await fetchLatestNeoForgeVersion(mcVersion);
  }
  const profileId = `neoforge-${neoForgeVersion}`;
  const profilePath = path8.join(paths.versionsDir, profileId, `${profileId}.json`);
  if (!fs3.existsSync(profilePath)) {
    const installerJar = path8.join(nfCacheDir, `neoforge-${neoForgeVersion}-installer.jar`);
    const installerUrl = `${NEOFORGE_MAVEN_BASE}/net/neoforged/neoforge/${neoForgeVersion}/neoforge-${neoForgeVersion}-installer.jar`;
    await downloadFile({ url: installerUrl, dest: installerJar });
    await fsp7.mkdir(paths.minecraftDir, { recursive: true });
    const launcherProfilesPath = path8.join(paths.minecraftDir, "launcher_profiles.json");
    if (!fs3.existsSync(launcherProfilesPath)) {
      await fsp7.writeFile(launcherProfilesPath, JSON.stringify({ profiles: {} }, null, 2), "utf8");
    }
    await runInstaller(java.executable, installerJar, paths.minecraftDir, nfCacheDir);
    if (!fs3.existsSync(profilePath)) {
      throw new Error(`NeoForge installer completed but ${profilePath} was not created`);
    }
  }
  await fsp7.writeFile(latestMetaPath, JSON.stringify({ version: neoForgeVersion, profileId }, null, 2), "utf8");
  const profile = JSON.parse(await fsp7.readFile(profilePath, "utf8"));
  const libraryJars = [];
  for (const lib of profile.libraries) {
    if (!evaluateRules(lib.rules))
      continue;
    const relPath = lib.downloads?.artifact?.path ?? mavenCoordToPath(lib.name);
    const dest = path8.join(paths.librariesDir, ...relPath.split("/"));
    if (!fs3.existsSync(dest) && lib.downloads?.artifact?.url) {
      await downloadFile({
        url: lib.downloads.artifact.url,
        dest,
        sha1: lib.downloads.artifact.sha1
      });
    }
    if (fs3.existsSync(dest)) {
      libraryJars.push(dest);
    }
  }
  const vars = {
    library_directory: paths.librariesDir,
    classpath_separator: path8.delimiter,
    version_name: profile.id
  };
  const jvmArgs = resolveNeoForgeArgs(profile.arguments?.jvm, vars);
  const gameArgs = resolveNeoForgeArgs(profile.arguments?.game, vars);
  return {
    mcVersion,
    neoForgeVersion,
    profile,
    libraryJars,
    jvmArgs,
    gameArgs
  };
}

// packages/runtime/dist/mod-server-provision.js
import { spawn as spawn2 } from "node:child_process";
import fs4 from "node:fs";
import fsp8 from "node:fs/promises";
import path9 from "node:path";
var FABRIC_META_BASE2 = "https://meta.fabricmc.net/v2";
var NEOFORGE_MAVEN_BASE2 = "https://maven.neoforged.net/releases";
async function provisionFabricServer(paths, fabric) {
  const dir = path9.join(paths.root, "servers", `fabric-${fabric.mcVersion}-${fabric.loaderVersion}`);
  await fsp8.mkdir(dir, { recursive: true });
  const launcherJar = path9.join(dir, "fabric-server-launch.jar");
  if (!fs4.existsSync(launcherJar) || fs4.statSync(launcherJar).size === 0) {
    let installerVersion = "1.1.2";
    try {
      const installers = await fetchJson(`${FABRIC_META_BASE2}/versions/installer`, 15e3);
      const chosen = installers.find((i) => i.stable) ?? installers[0];
      if (chosen?.version) {
        installerVersion = chosen.version;
      }
    } catch {
    }
    const url = `${FABRIC_META_BASE2}/versions/loader/${encodeURIComponent(fabric.mcVersion)}/${encodeURIComponent(fabric.loaderVersion)}/${encodeURIComponent(installerVersion)}/server/jar`;
    await downloadFile({ url, dest: launcherJar });
  }
  return {
    loader: "fabric",
    mcVersion: fabric.mcVersion,
    loaderVersion: fabric.loaderVersion,
    launcherJar,
    fabricApiJar: fabric.fabricApiJar
  };
}
async function provisionNeoForgeServer(paths, java, neoforge) {
  const serverRootDir = path9.join(paths.root, "servers", `neoforge-${neoforge.neoForgeVersion}`);
  await fsp8.mkdir(serverRootDir, { recursive: true });
  const argsFileName = process.platform === "win32" ? "win_args.txt" : "unix_args.txt";
  const argsFilePath = path9.join(serverRootDir, "libraries", "net", "neoforged", "neoforge", neoforge.neoForgeVersion, argsFileName);
  if (!fs4.existsSync(argsFilePath)) {
    const installerDir = path9.join(paths.root, "neoforge");
    await fsp8.mkdir(installerDir, { recursive: true });
    const installerJar = path9.join(installerDir, `neoforge-${neoforge.neoForgeVersion}-installer.jar`);
    if (!fs4.existsSync(installerJar)) {
      const url = `${NEOFORGE_MAVEN_BASE2}/net/neoforged/neoforge/${neoforge.neoForgeVersion}/neoforge-${neoforge.neoForgeVersion}-installer.jar`;
      await downloadFile({ url, dest: installerJar });
    }
    await new Promise((resolve, reject) => {
      const logs = [];
      const proc = spawn2(java.executable, ["-jar", installerJar, "--install-server", serverRootDir], {
        cwd: serverRootDir,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });
      proc.stdout?.on("data", (d) => logs.push(d.toString("utf8")));
      proc.stderr?.on("data", (d) => logs.push(d.toString("utf8")));
      proc.once("error", reject);
      proc.once("exit", (code) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`NeoForge --install-server exited with code ${code}. Output:
${logs.join("").slice(-1500)}`));
        }
      });
    });
    if (!fs4.existsSync(argsFilePath)) {
      throw new Error(`NeoForge server installation completed but ${argsFilePath} was not found.`);
    }
  }
  return {
    loader: "neoforge",
    mcVersion: neoforge.mcVersion,
    neoForgeVersion: neoforge.neoForgeVersion,
    serverRootDir,
    argsFilePath
  };
}

// packages/runtime/dist/paper.js
import fsp9 from "node:fs/promises";
import path10 from "node:path";
var PAPER_FILL_V3 = "https://fill.papermc.io/v3";
async function provisionPaperServer(paths, mcVersion = DEFAULT_MC_VERSION, options) {
  const dir = path10.join(paths.paperDir, mcVersion);
  const metaPath = path10.join(dir, "latest.json");
  if (!options?.forceRefresh) {
    try {
      const cached = JSON.parse(await fsp9.readFile(metaPath, "utf8"));
      await fsp9.access(cached.jarPath);
      return cached;
    } catch {
    }
  }
  const builds = await fetchJson(`${PAPER_FILL_V3}/projects/paper/versions/${encodeURIComponent(mcVersion)}/builds`);
  const chosen = builds.find((b) => b.channel === "STABLE" && b.downloads["server:default"]) ?? builds.find((b) => b.downloads["server:default"]);
  if (!chosen || !chosen.downloads["server:default"]) {
    throw new Error(`No downloadable Paper build found for Minecraft ${mcVersion}`);
  }
  const dl = chosen.downloads["server:default"];
  const jarPath = path10.join(dir, dl.name);
  await downloadFile({
    url: dl.url,
    dest: jarPath,
    sha256: dl.checksums?.sha256
  });
  const result = {
    mcVersion,
    build: chosen.id,
    jarPath,
    sha256: dl.checksums?.sha256
  };
  await fsp9.mkdir(dir, { recursive: true });
  await fsp9.writeFile(metaPath, JSON.stringify(result, null, 2), "utf8");
  return result;
}

// packages/runtime/dist/lens-rpc.js
import crypto2 from "node:crypto";
import { EventEmitter } from "node:events";
import WebSocket from "ws";
var LensRpcError = class extends Error {
  code;
  details;
  constructor(code, message, details) {
    super(`[${code}] ${message}`);
    this.code = code;
    this.details = details;
    this.name = "LensRpcError";
  }
};
var LensRpcClient = class extends EventEmitter {
  url;
  ws = null;
  pending = /* @__PURE__ */ new Map();
  constructor(url) {
    super();
    this.url = url;
  }
  get connected() {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }
  async connect(timeoutMs = 15e3) {
    if (this.connected)
      return;
    const deadline = Date.now() + timeoutMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        await this.tryOpenOnce(Math.min(2e3, Math.max(250, deadline - Date.now())));
        return;
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
        await new Promise((r) => setTimeout(r, 300));
      }
    }
    throw new Error(`Failed to connect to Spyglass Lens at ${this.url}: ${lastErr?.message ?? "timeout"}`);
  }
  tryOpenOnce(timeoutMs) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.url);
      const timer = setTimeout(() => {
        ws.terminate();
        reject(new Error("WebSocket connect timeout"));
      }, timeoutMs);
      ws.once("open", () => {
        clearTimeout(timer);
        this.ws = ws;
        this.attachHandlers(ws);
        resolve();
      });
      ws.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }
  attachHandlers(ws) {
    ws.on("message", (raw) => {
      let json;
      try {
        json = JSON.parse(raw.toString("utf8"));
      } catch {
        return;
      }
      const evParsed = RpcEventSchema.safeParse(json);
      if (evParsed.success) {
        this.emit("event", evParsed.data);
        this.emit(`event:${evParsed.data.event}`, evParsed.data);
        return;
      }
      const resParsed = RpcResponseSchema.safeParse(json);
      if (!resParsed.success)
        return;
      const msg = resParsed.data;
      const call = this.pending.get(msg.id);
      if (!call)
        return;
      this.pending.delete(msg.id);
      clearTimeout(call.timer);
      if (msg.ok) {
        call.resolve(msg.result);
      } else {
        call.reject(new LensRpcError(msg.error.code, msg.error.message, msg.error.details));
      }
    });
    ws.on("close", () => {
      for (const [id, call] of this.pending) {
        clearTimeout(call.timer);
        call.reject(new Error("Lens WebSocket closed before response"));
        this.pending.delete(id);
      }
      this.ws = null;
      this.emit("close");
    });
  }
  async call(method, params, timeoutMs = 3e4) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("LensRpcClient is not connected");
    }
    const spec = LensMethodMap[method];
    const parsedParams = spec.params.parse(params);
    const id = crypto2.randomUUID();
    const rawResult = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`RPC "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({
        id,
        protocolVersion: PROTOCOL_VERSION,
        method,
        params: parsedParams
      }), (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
    return spec.result.parse(rawResult);
  }
  waitForEvent(eventName, timeoutMs = 15e3, predicate) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.off(`event:${eventName}`, onEvent);
        reject(new Error(`Timed out waiting for Lens event "${eventName}"`));
      }, timeoutMs);
      const onEvent = (ev) => {
        if (!predicate || predicate(ev)) {
          clearTimeout(timer);
          this.off(`event:${eventName}`, onEvent);
          resolve(ev);
        }
      };
      this.on(`event:${eventName}`, onEvent);
    });
  }
  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
};

// packages/runtime/dist/lens-jar.js
import fs5 from "node:fs";
import fsp10 from "node:fs/promises";
import path11 from "node:path";
import { fileURLToPath } from "node:url";
function getCanonicalLensAssetName(loader, mcVersion = DEFAULT_MC_VERSION) {
  const target = resolveLensTargetVersion(mcVersion);
  return `spyglass-lens-${loader}-${target}.jar`;
}
function findNewestBuiltJar(libsDir, prefix) {
  if (!fs5.existsSync(libsDir))
    return null;
  const entries = fs5.readdirSync(libsDir).filter((f) => f.startsWith(prefix) && f.endsWith(".jar") && !f.endsWith("-sources.jar") && !f.endsWith("-javadoc.jar") && !f.endsWith("-dev.jar")).map((f) => {
    const full = path11.join(libsDir, f);
    return { full, mtimeMs: fs5.statSync(full).mtimeMs };
  }).sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries[0]?.full ?? null;
}
function findLocalLensJar(loader, mcVersion = DEFAULT_MC_VERSION) {
  const here = path11.dirname(fileURLToPath(import.meta.url));
  const target = resolveLensTargetVersion(mcVersion);
  const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
  const versionSuffix = isDefaultLine ? "" : `-${target}`;
  const modDir = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}/build/libs` : `mods/lens${versionSuffix}/build/libs`;
  const prefix = loader === "neoforge" ? `spyglass-lens-neoforge${versionSuffix}-` : `spyglass-lens${versionSuffix}-`;
  const candidateDirs = [
    path11.resolve(here, `../../../${modDir}`),
    path11.resolve(here, `../../${modDir}`),
    path11.resolve(here, `../${modDir}`),
    path11.resolve(process.cwd(), modDir)
  ];
  const seen = /* @__PURE__ */ new Set();
  for (const dir of candidateDirs) {
    if (seen.has(dir))
      continue;
    seen.add(dir);
    const found = findNewestBuiltJar(dir, prefix);
    if (found)
      return found;
  }
  return null;
}
function findCachedLensJar(paths, loader, mcVersion = DEFAULT_MC_VERSION, releaseTag) {
  const assetName = getCanonicalLensAssetName(loader, mcVersion);
  if (releaseTag && releaseTag !== "latest") {
    const direct = path11.join(paths.lensDir, releaseTag, assetName);
    if (fs5.existsSync(direct) && fs5.statSync(direct).size > 0) {
      return { jarPath: direct, releaseTag };
    }
    return null;
  }
  const pointerPath = path11.join(paths.lensDir, "latest.json");
  if (fs5.existsSync(pointerPath)) {
    try {
      const pointer = JSON.parse(fs5.readFileSync(pointerPath, "utf8"));
      const rec = pointer.assets?.[assetName];
      if (rec?.path && fs5.existsSync(rec.path) && fs5.statSync(rec.path).size > 0) {
        return { jarPath: rec.path, releaseTag: pointer.tag, sha256: rec.sha256 };
      }
    } catch {
    }
  }
  if (fs5.existsSync(paths.lensDir)) {
    const subdirs = fs5.readdirSync(paths.lensDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort().reverse();
    for (const dir of subdirs) {
      const candidate = path11.join(paths.lensDir, dir, assetName);
      if (fs5.existsSync(candidate) && fs5.statSync(candidate).size > 0) {
        return { jarPath: candidate, releaseTag: dir };
      }
    }
  }
  return null;
}
async function ensureLensJar(paths, loader = "fabric", mcVersion = DEFAULT_MC_VERSION, options) {
  const assetName = getCanonicalLensAssetName(loader, mcVersion);
  if (options?.overridePath) {
    const resolved = path11.resolve(options.overridePath);
    await fsp10.access(resolved);
    return { jarPath: resolved, source: "override", assetName };
  }
  const envKey = loader === "neoforge" ? "SPYGLASS_NEOFORGE_LENS_JAR" : "SPYGLASS_LENS_JAR";
  const envPath = process.env[envKey];
  if (envPath && fs5.existsSync(envPath)) {
    return { jarPath: path11.resolve(envPath), source: "env", assetName };
  }
  const preferRelease = Boolean(options?.preferRelease || process.env.SPYGLASS_PREFER_RELEASE === "1");
  if (!preferRelease) {
    const local = findLocalLensJar(loader, mcVersion);
    if (local) {
      return { jarPath: local, source: "local_build", assetName };
    }
  }
  const repo = options?.releaseRepo ?? process.env.SPYGLASS_RELEASE_REPO ?? SPYGLASS_GITHUB_REPO;
  const requestedTag = options?.releaseTag ?? process.env.SPYGLASS_LENS_TAG ?? DEFAULT_LENS_RELEASE_TAG;
  if (!options?.forceRefresh) {
    const cached = findCachedLensJar(paths, loader, mcVersion, requestedTag);
    if (cached && await verifyFile(cached.jarPath, { sha256: cached.sha256 })) {
      return {
        jarPath: cached.jarPath,
        source: "release_cache",
        assetName,
        releaseTag: cached.releaseTag
      };
    }
  }
  const apiUrl = requestedTag === "latest" ? `https://api.github.com/repos/${repo}/releases/latest` : `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(requestedTag)}`;
  let release;
  try {
    release = await fetchJson(apiUrl, 2e4);
  } catch (err) {
    if (requestedTag !== "latest" && !options?.releaseTag && !process.env.SPYGLASS_LENS_TAG) {
      try {
        release = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`, 2e4);
      } catch {
        const target = resolveLensTargetVersion(mcVersion);
        const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
        const versionSuffix = isDefaultLine ? "" : `-${target}`;
        const modProject = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}` : `mods/lens${versionSuffix}`;
        throw new Error(`Could not find local ${assetName} and failed to fetch GitHub Release from ${apiUrl}: ${err instanceof Error ? err.message : String(err)}. Build locally with "./${modProject}/gradlew -p ${modProject} build" or set ${envKey}.`);
      }
    } else {
      const target = resolveLensTargetVersion(mcVersion);
      const isDefaultLine = target === DEFAULT_MC_VERSION || target.startsWith("26.");
      const versionSuffix = isDefaultLine ? "" : `-${target}`;
      const modProject = loader === "neoforge" ? `mods/lens-neoforge${versionSuffix}` : `mods/lens${versionSuffix}`;
      throw new Error(`Could not find local ${assetName} and failed to fetch GitHub Release from ${apiUrl}: ${err instanceof Error ? err.message : String(err)}. Build locally with "./${modProject}/gradlew -p ${modProject} build" or set ${envKey}.`);
    }
  }
  const jarAsset = release.assets.find((a) => a.name === assetName);
  if (!jarAsset) {
    throw new Error(`GitHub Release ${release.tag_name} (${repo}) does not contain asset "${assetName}". Available assets: ${release.assets.map((a) => a.name).join(", ") || "none"}.`);
  }
  let expectedSha256;
  const manifestAsset = release.assets.find((a) => a.name === "lens-manifest.json");
  if (manifestAsset) {
    try {
      const manifest = await fetchJson(manifestAsset.browser_download_url, 15e3);
      expectedSha256 = manifest.assets?.[assetName]?.sha256;
    } catch {
    }
  }
  const dest = path11.join(paths.lensDir, release.tag_name, assetName);
  const dl = await downloadFile({
    url: jarAsset.browser_download_url,
    dest,
    sha256: expectedSha256
  });
  const pointerPath = path11.join(paths.lensDir, "latest.json");
  let pointer = {
    tag: release.tag_name,
    repo,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString(),
    assets: {}
  };
  if (fs5.existsSync(pointerPath)) {
    try {
      const existing = JSON.parse(fs5.readFileSync(pointerPath, "utf8"));
      if (existing.tag === release.tag_name) {
        pointer = existing;
      }
    } catch {
    }
  }
  pointer.assets[assetName] = { path: dest, sha256: expectedSha256 };
  pointer.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
  await fsp10.mkdir(path11.dirname(pointerPath), { recursive: true });
  await fsp10.writeFile(pointerPath, JSON.stringify(pointer, null, 2), "utf8");
  return {
    jarPath: dest,
    source: dl.cached ? "release_cache" : "release_download",
    assetName,
    releaseTag: release.tag_name
  };
}

// packages/runtime/dist/client-launcher.js
import { spawn as spawn3 } from "node:child_process";
import crypto3 from "node:crypto";
import fsp11 from "node:fs/promises";
import net from "node:net";
import path13 from "node:path";

// packages/runtime/dist/process-registry.js
import { spawnSync } from "node:child_process";
import fs6 from "node:fs";
import path12 from "node:path";
function getRegistryPath(paths = getSpyglassPaths()) {
  return path12.join(paths.root, "active-pids.json");
}
function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0)
    return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = err?.code;
    return code === "EPERM";
  }
}
function killProcessTreeSync(pid) {
  if (!Number.isInteger(pid) || pid <= 0)
    return;
  if (process.platform === "win32") {
    try {
      spawnSync("taskkill", ["/F", "/T", "/PID", String(pid)], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5e3
      });
    } catch {
    }
    try {
      process.kill(pid, "SIGKILL");
    } catch {
    }
    return;
  }
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
  }
}
function readRegistry(paths) {
  const regPath = getRegistryPath(paths);
  try {
    const raw = fs6.readFileSync(regPath, "utf8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed))
      return [];
    return parsed.filter((r) => Boolean(r) && typeof r === "object" && typeof r.pid === "number" && typeof r.parentPid === "number" && (r.role === "client" || r.role === "server"));
  } catch {
    return [];
  }
}
function writeRegistry(paths, records) {
  const regPath = getRegistryPath(paths);
  try {
    fs6.mkdirSync(path12.dirname(regPath), { recursive: true });
    fs6.writeFileSync(regPath, JSON.stringify(records, null, 2) + "\n", "utf8");
  } catch {
  }
}
function registerManagedProcess(record, paths = getSpyglassPaths()) {
  const existing = readRegistry(paths).filter((r) => r.pid !== record.pid && isPidAlive(r.pid));
  existing.push(record);
  writeRegistry(paths, existing);
}
function unregisterManagedProcess(pid, paths = getSpyglassPaths()) {
  if (!Number.isInteger(pid) || pid <= 0)
    return;
  const existing = readRegistry(paths);
  const next = existing.filter((r) => r.pid !== pid && isPidAlive(r.pid));
  if (next.length !== existing.length) {
    writeRegistry(paths, next);
  }
}
function reapOrphanedProcesses(paths = getSpyglassPaths()) {
  const records = readRegistry(paths);
  if (records.length === 0) {
    return { reapedPids: [], remainingActive: 0 };
  }
  const reapedPids = [];
  const stillActive = [];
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
function stopAllTrackedProcesses(paths = getSpyglassPaths()) {
  const records = readRegistry(paths);
  const stopped = [];
  for (const rec of records) {
    if (isPidAlive(rec.pid)) {
      killProcessTreeSync(rec.pid);
      stopped.push(rec);
    }
  }
  writeRegistry(paths, []);
  return stopped;
}

// packages/runtime/dist/client-launcher.js
function offlinePlayerUuid(username) {
  const hash = crypto3.createHash("md5").update(`OfflinePlayer:${username}`, "utf8").digest();
  hash[6] = hash[6] & 15 | 48;
  hash[8] = hash[8] & 63 | 128;
  const hex2 = hash.toString("hex");
  return `${hex2.slice(0, 8)}-${hex2.slice(8, 12)}-${hex2.slice(12, 16)}-${hex2.slice(16, 20)}-${hex2.slice(20, 32)}`;
}
async function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Failed to allocate port"));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
}
function libraryArtifactKey(jarPath, librariesDir) {
  const rel = path13.relative(librariesDir, jarPath).replaceAll("\\", "/");
  if (rel.startsWith(".."))
    return null;
  const parts = rel.split("/");
  if (parts.length < 4)
    return null;
  const file = parts[parts.length - 1];
  const version = parts[parts.length - 2];
  const artifact = parts[parts.length - 3];
  const group = parts.slice(0, -3).join(".");
  const classifierMatch = file.replace(/\.jar$/, "").slice(`${artifact}-${version}`.length);
  return `${group}:${artifact}${classifierMatch}`;
}
function mergeClasspath(librariesDir, loaderLibs, vanillaLibs, clientJar) {
  const seen = /* @__PURE__ */ new Set();
  const result = [];
  for (const jar of [...loaderLibs, ...vanillaLibs]) {
    const key = libraryArtifactKey(jar, librariesDir) ?? jar;
    if (seen.has(key))
      continue;
    seen.add(key);
    result.push(jar);
  }
  if (clientJar) {
    result.push(clientJar);
  }
  return result;
}
function patchOptionsTxtResourcePacks(content, packNames) {
  const entries = ["vanilla", ...packNames.map((n) => `file/${n}`)];
  const line = `resourcePacks:${JSON.stringify(entries)}`;
  const lines = content.split(/\r?\n/);
  let replaced = false;
  const out = lines.map((l) => {
    if (l.startsWith("resourcePacks:")) {
      replaced = true;
      return line;
    }
    return l;
  });
  if (!replaced) {
    if (out.length > 0 && out[out.length - 1] === "") {
      out.splice(out.length - 1, 0, line);
    } else {
      out.push(line);
    }
  }
  return out.join("\n").replace(/\n*$/, "\n");
}
function buildIrisProperties(shaderPackName) {
  if (shaderPackName) {
    return [
      `shaderPack=${shaderPackName}`,
      `enableShaders=true`,
      `disableUpdateMessage=true`
    ].join("\n") + "\n";
  }
  return [
    `shaderPack=`,
    `enableShaders=false`,
    `disableUpdateMessage=true`
  ].join("\n") + "\n";
}
async function syncFileOrDir(src, dest) {
  const srcStat = await fsp11.stat(src);
  if (srcStat.isDirectory()) {
    await fsp11.rm(dest, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    await fsp11.cp(src, dest, { recursive: true, force: true });
    return;
  }
  let needsCopy = true;
  try {
    const destStat = await fsp11.stat(dest);
    if (!destStat.isDirectory() && srcStat.size === destStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
      needsCopy = false;
    }
  } catch {
    needsCopy = true;
  }
  if (needsCopy) {
    await fsp11.copyFile(src, dest);
  }
}
var DEFAULT_OPTIONS_TXT = [
  "pauseOnLostFocus:false",
  'inactivityFpsLimit:"minimized"',
  "tutorialStep:none",
  "soundCategory_master:0.0",
  "narrator:0",
  "renderDistance:8",
  "simulationDistance:6",
  "maxFps:120",
  "enableVsync:false",
  'renderClouds:"false"',
  "onboardAccessibility:false",
  "skipMultiplayerWarning:true",
  "joinedFirstServer:true"
].join("\n") + "\n";
var ManagedMinecraftClient = class _ManagedMinecraftClient {
  opts;
  rpcPort;
  rpc;
  gameDir;
  loader;
  proc = null;
  logs = [];
  errors = [];
  constructor(opts, loader, rpcPort, gameDir) {
    this.opts = opts;
    this.loader = loader;
    this.rpcPort = rpcPort;
    this.gameDir = gameDir;
    this.rpc = new LensRpcClient(`ws://127.0.0.1:${rpcPort}`);
  }
  static async create(opts) {
    const loader = opts.loader ?? (opts.neoforge && !opts.fabric ? "neoforge" : "fabric");
    if (loader === "fabric" && !opts.fabric) {
      throw new Error("ManagedMinecraftClient: 'fabric' runtime must be provided when loader='fabric'");
    }
    if (loader === "neoforge" && !opts.neoforge) {
      throw new Error("ManagedMinecraftClient: 'neoforge' runtime must be provided when loader='neoforge'");
    }
    const rpcPort = opts.rpcPort ?? await findFreePort();
    const instanceName = opts.instanceName ?? `verify-${loader}-${opts.minecraft.version}`;
    const gameDir = path13.join(opts.paths.instancesDir, instanceName);
    return new _ManagedMinecraftClient(opts, loader, rpcPort, gameDir);
  }
  get recentLogs() {
    return [...this.logs];
  }
  get capturedErrors() {
    return [...this.errors];
  }
  get running() {
    return this.proc !== null && this.proc.exitCode === null;
  }
  async prepareInstance() {
    const modsDir = path13.join(this.gameDir, "mods");
    await fsp11.mkdir(modsDir, { recursive: true });
    const modSources = [];
    if (this.loader === "fabric" && this.opts.fabric) {
      modSources.push(this.opts.fabric.fabricApiJar);
    }
    modSources.push(this.opts.lensModJar, ...this.opts.extraModJars ?? []);
    const desiredNames = new Set(modSources.map((s) => path13.basename(s)));
    for (const entry of await fsp11.readdir(modsDir)) {
      if (entry.endsWith(".jar") && !desiredNames.has(entry)) {
        await fsp11.rm(path13.join(modsDir, entry), { force: true, maxRetries: 20, retryDelay: 250 });
      }
    }
    for (const src of modSources) {
      const dest = path13.join(modsDir, path13.basename(src));
      let needsCopy = true;
      try {
        const [srcStat, destStat] = await Promise.all([fsp11.stat(src), fsp11.stat(dest)]);
        if (srcStat.size === destStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
          needsCopy = false;
        }
      } catch {
        needsCopy = true;
      }
      if (needsCopy) {
        await fsp11.copyFile(src, dest);
      }
    }
    const optionsPath = path13.join(this.gameDir, "options.txt");
    let optionsContent;
    try {
      optionsContent = await fsp11.readFile(optionsPath, "utf8");
    } catch {
      optionsContent = DEFAULT_OPTIONS_TXT;
    }
    const mountedPackNames = [];
    if (this.opts.resourcePacks && this.opts.resourcePacks.length > 0) {
      const rpDir = path13.join(this.gameDir, "resourcepacks");
      await fsp11.mkdir(rpDir, { recursive: true });
      for (const rp of this.opts.resourcePacks) {
        const name = path13.basename(rp);
        await syncFileOrDir(rp, path13.join(rpDir, name));
        mountedPackNames.push(name);
      }
    }
    const updatedOptions = patchOptionsTxtResourcePacks(optionsContent, mountedPackNames);
    await fsp11.writeFile(optionsPath, updatedOptions, "utf8");
    const irisConfigPath = path13.join(this.gameDir, "config", "iris.properties");
    if (this.opts.shaderPack) {
      const spDir = path13.join(this.gameDir, "shaderpacks");
      await fsp11.mkdir(spDir, { recursive: true });
      const spName = path13.basename(this.opts.shaderPack);
      await syncFileOrDir(this.opts.shaderPack, path13.join(spDir, spName));
      await fsp11.mkdir(path13.dirname(irisConfigPath), { recursive: true });
      await fsp11.writeFile(irisConfigPath, buildIrisProperties(spName), "utf8");
    } else {
      try {
        await fsp11.access(irisConfigPath);
        await fsp11.writeFile(irisConfigPath, buildIrisProperties(null), "utf8");
      } catch {
      }
    }
  }
  async start(readyTimeoutMs = 6e4) {
    if (this.running)
      return;
    reapOrphanedProcesses(this.opts.paths);
    await this.prepareInstance();
    const { paths, java, minecraft, fabric, neoforge } = this.opts;
    const username = this.opts.username ?? "SpyglassCam";
    const uuid = offlinePlayerUuid(username);
    const width = this.opts.width ?? 1280;
    const height = this.opts.height ?? 720;
    const mem = this.opts.memoryMb ?? 2048;
    const envVisible = ["1", "true", "yes"].includes((process.env.SPYGLASS_VISIBLE ?? "").trim().toLowerCase());
    const background = this.opts.background !== void 0 ? this.opts.background : !envVisible;
    const nativesDir = minecraft.nativesDir;
    const jvmArgs = [
      `-Xms512M`,
      `-Xmx${mem}M`,
      `-Xss1M`,
      `-XX:+UnlockDiagnosticVMOptions`,
      `-XX:-UseBASE64Intrinsics`,
      `-XX:StackShadowPages=32`,
      `--enable-native-access=ALL-UNNAMED`,
      `--add-exports`,
      `java.base/jdk.internal.misc=ALL-UNNAMED`,
      `-Djava.library.path=${path13.join(nativesDir, "java")}`,
      `-Djna.tmpdir=${path13.join(nativesDir, "jna")}`,
      `-Dorg.lwjgl.system.SharedLibraryExtractPath=${path13.join(nativesDir, "lwjgl")}`,
      `-Dio.netty.native.workdir=${path13.join(nativesDir, "netty")}`,
      `-Dminecraft.launcher.brand=Spyglass`,
      `-Dminecraft.launcher.version=0.5.0`,
      `-Dspyglass.rpc.port=${this.rpcPort}`,
      `-Dspyglass.background=${background ? "true" : "false"}`,
      `-Dspyglass.parentPid=${process.pid}`
    ];
    if (process.platform === "darwin") {
      jvmArgs.unshift("-XstartOnFirstThread");
    }
    let classpath;
    let mainClass;
    let versionId;
    let extraGameArgs = [];
    if (this.loader === "neoforge" && neoforge) {
      jvmArgs.push(...neoforge.jvmArgs);
      classpath = mergeClasspath(paths.librariesDir, neoforge.libraryJars, minecraft.libraryJars);
      mainClass = neoforge.profile.mainClass;
      versionId = neoforge.profile.id;
      extraGameArgs = [...neoforge.gameArgs];
    } else if (fabric) {
      jvmArgs.push(`-DFabricMcEmu= net.minecraft.client.main.Main `);
      classpath = mergeClasspath(paths.librariesDir, fabric.libraryJars, minecraft.libraryJars, minecraft.clientJar);
      mainClass = fabric.profile.mainClass;
      versionId = fabric.profile.id;
    } else {
      throw new Error(`Missing runtime profile for loader "${this.loader}"`);
    }
    const gameArgs = [
      "--username",
      username,
      "--version",
      versionId,
      "--gameDir",
      this.gameDir,
      "--assetsDir",
      minecraft.assetsDir,
      "--assetIndex",
      minecraft.assetIndexId,
      "--uuid",
      uuid,
      "--accessToken",
      "0",
      "--userType",
      "legacy",
      "--versionType",
      "Spyglass",
      "--width",
      String(width),
      "--height",
      String(height),
      ...extraGameArgs
    ];
    if (this.opts.quickPlayServer) {
      gameArgs.push("--quickPlayMultiplayer", this.opts.quickPlayServer);
    }
    const fullArgs = [
      ...jvmArgs,
      "-cp",
      classpath.join(path13.delimiter),
      mainClass,
      ...gameArgs
    ];
    const proc = spawn3(java.executable, fullArgs, {
      cwd: this.gameDir,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true
    });
    this.proc = proc;
    if (proc.pid) {
      registerManagedProcess({
        pid: proc.pid,
        role: "client",
        parentPid: process.pid,
        startedAt: (/* @__PURE__ */ new Date()).toISOString(),
        instanceDir: this.gameDir
      }, this.opts.paths);
    }
    const pushLog = (chunk, stream) => {
      for (const line of chunk.toString("utf8").split(/\r?\n/)) {
        if (!line)
          continue;
        this.logs.push(line);
        if (this.logs.length > 500)
          this.logs.shift();
        if (/\[[^\]]*\/ERROR\]/.test(line) && !/Failed to fetch|Couldn't connect to Realms|Yggdrasil|authlib|sessionserver|Signature/i.test(line)) {
          this.errors.push(line);
          if (this.errors.length > 200)
            this.errors.shift();
        }
        this.opts.onLog?.(line, stream);
      }
    };
    proc.stdout?.on("data", (d) => pushLog(d, "stdout"));
    proc.stderr?.on("data", (d) => pushLog(d, "stderr"));
    const exitPromise = new Promise((_, reject) => {
      proc.once("exit", (code, signal) => {
        if (proc.pid) {
          unregisterManagedProcess(proc.pid, this.opts.paths);
        }
        if (this.proc === proc) {
          this.proc = null;
        }
        reject(new Error(`Minecraft client exited early (code=${code}, signal=${signal}). Last logs:
${this.logs.slice(-20).join("\n")}`));
      });
    });
    try {
      await Promise.race([this.rpc.connect(readyTimeoutMs), exitPromise]);
      await Promise.race([this.rpc.call("ping", {}, 1e4), exitPromise]);
    } catch (err) {
      await this.stop();
      throw err;
    }
  }
  forceKillSync() {
    this.rpc.close();
    if (!this.proc)
      return;
    const proc = this.proc;
    this.proc = null;
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, this.opts.paths);
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
      }
    }
  }
  async stop() {
    this.rpc.close();
    if (!this.proc)
      return;
    const proc = this.proc;
    this.proc = null;
    const exitWait = new Promise((resolve) => {
      const timer = setTimeout(resolve, 3e3);
      timer.unref();
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, this.opts.paths);
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
      }
    }
    await exitWait;
  }
};

// packages/runtime/dist/skins.js
import crypto4 from "node:crypto";
import fs7 from "node:fs";
import fsp12 from "node:fs/promises";
import path14 from "node:path";
import zlib from "node:zlib";
var SKIN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1e3;
function crc32(buf) {
  let c = 4294967295;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c >>> 1 ^ 3988292384 & -(c & 1);
    }
  }
  return (c ^ 4294967295) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}
function encodeRgbaPng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}
function hex(h, a = 255) {
  const clean = h.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
    a
  ];
}
function shade(c, delta) {
  return [
    Math.max(0, Math.min(255, c[0] + delta)),
    Math.max(0, Math.min(255, c[1] + delta)),
    Math.max(0, Math.min(255, c[2] + delta)),
    c[3]
  ];
}
var PRESET_PALETTES = {
  knight: {
    skin: hex("#d9b38c"),
    hair: hex("#3b2f2f"),
    eyes: hex("#2c5f8a"),
    primary: hex("#4b5563"),
    secondary: hex("#374151"),
    trim: hex("#d1d5db"),
    pants: hex("#27272a"),
    boots: hex("#18181b"),
    hatOverlay: hex("#52525b"),
    visor: true
  },
  mage: {
    skin: hex("#e4c3a3"),
    hair: hex("#2e1a47"),
    eyes: hex("#38bdf8"),
    primary: hex("#312e81"),
    secondary: hex("#1e1b4b"),
    trim: hex("#eab308"),
    pants: hex("#1e1b4b"),
    boots: hex("#27272a"),
    hatOverlay: hex("#3730a3")
  },
  merchant: {
    skin: hex("#d4a373"),
    hair: hex("#4a2c2a"),
    eyes: hex("#3f6212"),
    primary: hex("#7c2d12"),
    secondary: hex("#9a3412"),
    trim: hex("#10b981"),
    pants: hex("#44403c"),
    boots: hex("#292524"),
    hatOverlay: hex("#57534e")
  },
  cyber: {
    skin: hex("#cfa987"),
    hair: hex("#18181b"),
    eyes: hex("#a1a1aa"),
    primary: hex("#18181b"),
    secondary: hex("#27272a"),
    trim: hex("#e4e4e7"),
    pants: hex("#09090b"),
    boots: hex("#27272a"),
    hatOverlay: hex("#1f1f23"),
    visor: true
  },
  royal: {
    skin: hex("#e6c5a8"),
    hair: hex("#5c3a21"),
    eyes: hex("#1d4ed8"),
    primary: hex("#f4f4f5"),
    secondary: hex("#991b1b"),
    trim: hex("#f59e0b"),
    pants: hex("#18181b"),
    boots: hex("#451a03"),
    hatOverlay: hex("#f59e0b")
  },
  explorer: {
    skin: hex("#d6ab86"),
    hair: hex("#6b4226"),
    eyes: hex("#15803d"),
    primary: hex("#166534"),
    secondary: hex("#78350f"),
    trim: hex("#d97706"),
    pants: hex("#713f12"),
    boots: hex("#3f2718"),
    hatOverlay: hex("#14532d")
  }
};
function generatePresetSkinPng(presetName) {
  const key = presetName.toLowerCase() in PRESET_PALETTES ? presetName.toLowerCase() : "knight";
  const pal = PRESET_PALETTES[key];
  const W = 64;
  const H = 64;
  const rgba = new Uint8Array(W * H * 4);
  const setPx = (x, y, c) => {
    if (x < 0 || y < 0 || x >= W || y >= H)
      return;
    const idx = (y * W + x) * 4;
    rgba[idx] = c[0];
    rgba[idx + 1] = c[1];
    rgba[idx + 2] = c[2];
    rgba[idx + 3] = c[3];
  };
  const fill = (x0, y0, w, h, c, noise = 0) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const d = noise ? ((x * 13 + y * 7) % 5 - 2) * noise : 0;
        setPx(x, y, shade(c, d));
      }
    }
  };
  fill(8, 0, 8, 8, pal.hair, 3);
  fill(16, 0, 8, 8, shade(pal.skin, -12), 2);
  fill(0, 8, 8, 8, pal.hair, 3);
  fill(16, 8, 8, 8, pal.hair, 3);
  fill(24, 8, 8, 8, pal.hair, 3);
  fill(8, 8, 8, 8, pal.skin, 2);
  fill(8, 8, 8, 2, pal.hair, 2);
  setPx(8, 10, pal.hair);
  setPx(15, 10, pal.hair);
  setPx(9, 12, hex("#f8fafc"));
  setPx(10, 12, pal.eyes);
  setPx(13, 12, pal.eyes);
  setPx(14, 12, hex("#f8fafc"));
  fill(10, 14, 4, 1, shade(pal.skin, -28));
  if (pal.hatOverlay) {
    if (key === "royal") {
      fill(32, 8, 32, 2, pal.hatOverlay, 4);
      setPx(41, 7, pal.hatOverlay);
      setPx(43, 7, pal.hatOverlay);
      setPx(44, 7, pal.hatOverlay);
      setPx(46, 7, pal.hatOverlay);
      setPx(43, 8, hex("#dc2626"));
      setPx(44, 8, hex("#dc2626"));
    } else if (pal.visor) {
      fill(40, 0, 8, 8, pal.hatOverlay, 3);
      fill(32, 8, 8, 8, pal.hatOverlay, 3);
      fill(48, 8, 8, 8, pal.hatOverlay, 3);
      fill(56, 8, 8, 8, pal.hatOverlay, 3);
      fill(40, 8, 8, 3, pal.hatOverlay, 3);
      fill(40, 11, 8, 1, pal.trim);
    } else {
      fill(40, 0, 8, 8, pal.hatOverlay, 3);
      fill(32, 8, 8, 5, pal.hatOverlay, 3);
      fill(48, 8, 8, 5, pal.hatOverlay, 3);
      fill(56, 8, 8, 7, pal.hatOverlay, 3);
      fill(40, 8, 8, 2, pal.hatOverlay, 3);
      fill(40, 9, 8, 1, pal.trim);
    }
  }
  fill(16, 16, 24, 16, pal.primary, 3);
  fill(20, 20, 8, 2, pal.secondary, 2);
  fill(23, 22, 2, 7, pal.trim, 2);
  fill(20, 29, 8, 2, pal.secondary, 2);
  fill(23, 29, 2, 2, pal.trim);
  fill(20, 36, 2, 4, pal.secondary, 2);
  fill(26, 36, 2, 4, pal.secondary, 2);
  fill(20, 46, 8, 2, pal.trim);
  const paintArm = (ox, oy) => {
    fill(ox, oy, 16, 16, pal.primary, 3);
    fill(ox, oy + 4, 16, 3, pal.secondary, 2);
    fill(ox, oy + 11, 16, 2, pal.trim);
    fill(ox, oy + 13, 16, 3, pal.skin, 2);
    fill(ox + 8, oy, 4, 4, pal.skin, 2);
  };
  paintArm(40, 16);
  paintArm(32, 48);
  const paintLeg = (ox, oy) => {
    fill(ox, oy, 16, 16, pal.pants, 3);
    fill(ox, oy + 12, 16, 4, pal.boots, 2);
    fill(ox, oy + 11, 16, 1, pal.trim);
    fill(ox + 8, oy, 4, 4, pal.boots, 2);
  };
  paintLeg(0, 16);
  paintLeg(16, 48);
  return encodeRgbaPng(W, H, rgba);
}
function generatePresetCapePng(presetName) {
  const key = presetName.toLowerCase() in PRESET_PALETTES ? presetName.toLowerCase() : "knight";
  const pal = PRESET_PALETTES[key];
  const W = 64;
  const H = 32;
  const rgba = new Uint8Array(W * H * 4);
  const fill = (x0, y0, w, h, c) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const idx = (y * W + x) * 4;
        rgba[idx] = c[0];
        rgba[idx + 1] = c[1];
        rgba[idx + 2] = c[2];
        rgba[idx + 3] = c[3];
      }
    }
  };
  fill(0, 0, 22, 17, pal.secondary);
  fill(1, 1, 10, 16, pal.primary);
  fill(1, 1, 10, 1, pal.trim);
  fill(1, 15, 10, 2, pal.trim);
  fill(4, 6, 4, 4, pal.trim);
  return encodeRgbaPng(W, H, rgba);
}
async function downloadBuffer(url, timeoutMs = 15e3) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Spyglass/0.4" }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}
function assertPng(buf, label) {
  if (buf.length < 8 || buf[0] !== 137 || buf[1] !== 80 || buf[2] !== 78 || buf[3] !== 71) {
    throw new Error(`Invalid PNG data for ${label}`);
  }
}
async function fetchMojangPlayerSkin(username, paths) {
  const skinsDir = path14.join(paths.root, "skins");
  await fsp12.mkdir(skinsDir, { recursive: true });
  const safeName = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!safeName) {
    throw new Error(`Invalid Minecraft username for skin lookup: "${username}"`);
  }
  const metaPath = path14.join(skinsDir, `player-${safeName}.json`);
  const pngPath = path14.join(skinsDir, `player-${safeName}.png`);
  const capePath = path14.join(skinsDir, `player-${safeName}.cape.png`);
  try {
    const meta2 = JSON.parse(await fsp12.readFile(metaPath, "utf8"));
    if (Date.now() - meta2.fetchedAt < SKIN_CACHE_TTL_MS && fs7.existsSync(pngPath)) {
      const png2 = await fsp12.readFile(pngPath);
      const cape2 = meta2.hasCape && fs7.existsSync(capePath) ? await fsp12.readFile(capePath) : void 0;
      return { png: png2, model: meta2.model, cape: cape2 };
    }
  } catch {
  }
  let skinUrl;
  let capeUrl;
  let model = "classic";
  let resolvedExactName = username.trim();
  let uuid;
  for (const lookupUrl of [
    `https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(safeName)}`,
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(safeName)}`
  ]) {
    try {
      const profile = await fetchJson(lookupUrl, 12e3);
      if (profile?.id) {
        uuid = profile.id;
        resolvedExactName = profile.name || resolvedExactName;
        break;
      }
    } catch {
    }
  }
  if (uuid) {
    try {
      const session = await fetchJson(`https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(uuid)}`, 12e3);
      const texProp = session.properties.find((p) => p.name === "textures");
      if (texProp) {
        const decoded = JSON.parse(Buffer.from(texProp.value, "base64").toString("utf8"));
        skinUrl = decoded.textures?.SKIN?.url;
        if (decoded.textures?.SKIN?.metadata?.model === "slim") {
          model = "slim";
        }
        capeUrl = decoded.textures?.CAPE?.url;
      }
    } catch {
    }
  }
  if (!skinUrl) {
    try {
      const ashcon = await fetchJson(`https://api.ashcon.app/mojang/v2/user/${encodeURIComponent(safeName)}`, 12e3);
      skinUrl = ashcon.textures?.skin?.url;
      capeUrl = ashcon.textures?.cape?.url;
      if (ashcon.username)
        resolvedExactName = ashcon.username;
      if (ashcon.textures?.slim) {
        model = "slim";
      }
    } catch {
    }
  }
  if (!skinUrl) {
    throw new Error(`Could not find a Minecraft Java Edition account named "${username}" via Mojang API.`);
  }
  const png = await downloadBuffer(skinUrl);
  assertPng(png, `player:${username}`);
  await fsp12.writeFile(pngPath, png);
  let cape;
  const capeCandidates = [
    ...capeUrl ? [capeUrl] : [],
    `http://s.optifine.net/capes/${encodeURIComponent(resolvedExactName)}.png`
  ];
  for (const candidateUrl of capeCandidates) {
    try {
      const capeBuf = await downloadBuffer(candidateUrl, 8e3);
      assertPng(capeBuf, `player:${username} cape`);
      await fsp12.writeFile(capePath, capeBuf);
      cape = capeBuf;
      break;
    } catch {
    }
  }
  const meta = {
    username: safeName,
    model,
    fetchedAt: Date.now(),
    hasCape: Boolean(cape)
  };
  await fsp12.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf8");
  return { png, model, cape };
}
async function resolveCapePngBase64(capeSpec, options) {
  const trimmed = capeSpec.trim();
  if (trimmed.toLowerCase().startsWith("preset:")) {
    return generatePresetCapePng(trimmed.slice(7)).toString("base64");
  }
  if (trimmed.toLowerCase().startsWith("player:")) {
    const playerName = trimmed.slice(7).trim();
    const res = await fetchMojangPlayerSkin(playerName, options?.paths ?? getSpyglassPaths());
    if (!res.cape) {
      throw new Error(`Player "${playerName}" does not have a Mojang or OptiFine cape.`);
    }
    return res.cape.toString("base64");
  }
  if (trimmed.startsWith("url:") || /^https?:\/\//i.test(trimmed)) {
    const url = trimmed.startsWith("url:") ? trimmed.slice(4) : trimmed;
    const paths = options?.paths ?? getSpyglassPaths();
    const skinsDir = path14.join(paths.root, "skins");
    await fsp12.mkdir(skinsDir, { recursive: true });
    const hash = crypto4.createHash("sha256").update(url).digest("hex").slice(0, 16);
    const cachePath = path14.join(skinsDir, `cape-${hash}.png`);
    if (fs7.existsSync(cachePath)) {
      return (await fsp12.readFile(cachePath)).toString("base64");
    }
    const buf2 = await downloadBuffer(url);
    assertPng(buf2, url);
    await fsp12.writeFile(cachePath, buf2);
    return buf2.toString("base64");
  }
  const filePath = options?.baseDir ? path14.resolve(options.baseDir, trimmed) : path14.resolve(trimmed);
  const buf = await fsp12.readFile(filePath);
  assertPng(buf, filePath);
  return buf.toString("base64");
}
async function resolveSkinSpec(skinSpec, options) {
  const trimmed = skinSpec.trim();
  const paths = options?.paths ?? getSpyglassPaths();
  let explicitCapeBase64 = options?.cape ? await resolveCapePngBase64(options.cape, options) : void 0;
  if (trimmed.toLowerCase().startsWith("preset:")) {
    const png = generatePresetSkinPng(trimmed.slice(7));
    return {
      pngBase64: png.toString("base64"),
      model: options?.model ?? "classic",
      capeBase64: explicitCapeBase64,
      source: "preset"
    };
  }
  if (trimmed.toLowerCase().startsWith("player:")) {
    const playerName = trimmed.slice(7).trim();
    const res = await fetchMojangPlayerSkin(playerName, paths);
    return {
      pngBase64: res.png.toString("base64"),
      model: options?.model ?? res.model,
      capeBase64: explicitCapeBase64 ?? res.cape?.toString("base64"),
      source: "mojang"
    };
  }
  if (trimmed.startsWith("url:") || /^https?:\/\//i.test(trimmed)) {
    const url = trimmed.startsWith("url:") ? trimmed.slice(4) : trimmed;
    const skinsDir = path14.join(paths.root, "skins");
    await fsp12.mkdir(skinsDir, { recursive: true });
    const hash = crypto4.createHash("sha256").update(url).digest("hex").slice(0, 16);
    const cachePath = path14.join(skinsDir, `url-${hash}.png`);
    let buf2;
    if (fs7.existsSync(cachePath)) {
      buf2 = await fsp12.readFile(cachePath);
    } else {
      buf2 = await downloadBuffer(url);
      assertPng(buf2, url);
      await fsp12.writeFile(cachePath, buf2);
    }
    return {
      pngBase64: buf2.toString("base64"),
      model: options?.model ?? "classic",
      capeBase64: explicitCapeBase64,
      source: "url"
    };
  }
  const filePath = options?.baseDir ? path14.resolve(options.baseDir, trimmed) : path14.resolve(trimmed);
  const buf = await fsp12.readFile(filePath);
  assertPng(buf, filePath);
  return {
    pngBase64: buf.toString("base64"),
    model: options?.model ?? "classic",
    capeBase64: explicitCapeBase64,
    source: "file"
  };
}

// packages/runtime/dist/showcase-mods.js
import fsp13 from "node:fs/promises";
import path15 from "node:path";
var MODRINTH_API_BASE2 = "https://api.modrinth.com/v2";
var SODIUM_PROJECT_ID = "AANobbMI";
async function downloadModrinthVersion(slug, chosen, destDir) {
  const file = chosen.files.find((f) => f.primary) ?? chosen.files[0];
  const jarPath = path15.join(destDir, file.filename);
  await downloadFile({ url: file.url, dest: jarPath, sha1: file.hashes?.sha1 });
  const metaPath = path15.join(destDir, `${slug}.meta.json`);
  await fsp13.writeFile(metaPath, JSON.stringify({ id: chosen.id, version: chosen.version_number, file: file.filename }, null, 2), "utf8");
  return { jarPath, version: chosen.version_number, versionId: chosen.id };
}
async function readCachedMod(slug, destDir, expectedVersionId) {
  const metaPath = path15.join(destDir, `${slug}.meta.json`);
  try {
    const cached = JSON.parse(await fsp13.readFile(metaPath, "utf8"));
    if (expectedVersionId && cached.id !== expectedVersionId) {
      return null;
    }
    const candidate = path15.join(destDir, cached.file);
    await fsp13.access(candidate);
    return { jarPath: candidate, version: cached.version, versionId: cached.id };
  } catch {
    return null;
  }
}
async function fetchModrinthVersions(slug, mcVersion, loader) {
  return fetchJson(`${MODRINTH_API_BASE2}/project/${slug}/version?game_versions=${encodeURIComponent(JSON.stringify([mcVersion]))}&loaders=${encodeURIComponent(JSON.stringify([loader]))}`);
}
async function provisionShowcaseMods(paths, mcVersion = DEFAULT_MC_VERSION, loader = "fabric") {
  const destDir = path15.join(paths.modsCacheDir, `${mcVersion}-${loader}-showcase`);
  await fsp13.mkdir(destDir, { recursive: true });
  const warnings = [];
  let irisJar = null;
  let sodiumJar = null;
  let pinnedSodiumVersionId;
  try {
    const irisVersions = await fetchModrinthVersions("iris", mcVersion, loader);
    const chosenIris = irisVersions.find((v) => v.version_type === "release") ?? irisVersions[0];
    if (chosenIris && chosenIris.files.length > 0) {
      const sodiumDep = chosenIris.dependencies?.find((d) => d.dependency_type === "required" && d.project_id === SODIUM_PROJECT_ID && typeof d.version_id === "string" && d.version_id.length > 0);
      pinnedSodiumVersionId = sodiumDep?.version_id ?? void 0;
      const cachedIris = await readCachedMod("iris", destDir, chosenIris.id);
      if (cachedIris) {
        irisJar = cachedIris.jarPath;
      } else {
        irisJar = (await downloadModrinthVersion("iris", chosenIris, destDir)).jarPath;
      }
    } else {
      warnings.push(`Iris not found on Modrinth for MC ${mcVersion} (${loader})`);
    }
  } catch (err) {
    warnings.push(`Failed to fetch Iris: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    const cachedSodium = await readCachedMod("sodium", destDir, pinnedSodiumVersionId);
    if (cachedSodium) {
      sodiumJar = cachedSodium.jarPath;
    } else if (pinnedSodiumVersionId) {
      const pinned = await fetchJson(`${MODRINTH_API_BASE2}/version/${encodeURIComponent(pinnedSodiumVersionId)}`);
      if (pinned && pinned.files.length > 0) {
        sodiumJar = (await downloadModrinthVersion("sodium", pinned, destDir)).jarPath;
      }
    } else {
      const sodiumVersions = await fetchModrinthVersions("sodium", mcVersion, loader);
      const chosenSodium = sodiumVersions.find((v) => v.version_type === "release") ?? sodiumVersions[0];
      if (chosenSodium && chosenSodium.files.length > 0) {
        sodiumJar = (await downloadModrinthVersion("sodium", chosenSodium, destDir)).jarPath;
      } else {
        warnings.push(`Sodium not found on Modrinth for MC ${mcVersion} (${loader})`);
      }
    }
  } catch (err) {
    warnings.push(`Failed to fetch Sodium: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { mcVersion, sodiumJar, irisJar, warnings };
}
async function resolveShaderPack(paths, spec, mcVersion = DEFAULT_MC_VERSION, baseDir = process.cwd()) {
  if (spec.startsWith("modrinth:")) {
    const slug = spec.slice("modrinth:".length).trim();
    if (!slug) {
      throw new Error(`Invalid shaderPack specifier: "${spec}"`);
    }
    const cacheDir = path15.join(paths.modsCacheDir, "shaderpacks");
    await fsp13.mkdir(cacheDir, { recursive: true });
    const metaPath = path15.join(cacheDir, `${slug}.meta.json`);
    try {
      const cached = JSON.parse(await fsp13.readFile(metaPath, "utf8"));
      const candidate = path15.join(cacheDir, cached.file);
      await fsp13.access(candidate);
      return { name: cached.file, path: candidate, source: "modrinth" };
    } catch {
    }
    const versions = await fetchJson(`${MODRINTH_API_BASE2}/project/${encodeURIComponent(slug)}/version?loaders=${encodeURIComponent(JSON.stringify(["iris"]))}`);
    const chosen = versions.find((v) => v.game_versions?.includes(mcVersion) && v.version_type === "release") ?? versions.find((v) => v.version_type === "release") ?? versions[0];
    if (!chosen || chosen.files.length === 0) {
      throw new Error(`No Iris shaderpack found on Modrinth for slug "${slug}"`);
    }
    const file = chosen.files.find((f) => f.primary) ?? chosen.files[0];
    const dest = path15.join(cacheDir, file.filename);
    await downloadFile({ url: file.url, dest, sha1: file.hashes?.sha1 });
    await fsp13.writeFile(metaPath, JSON.stringify({ id: chosen.id, version: chosen.version_number, file: file.filename }, null, 2), "utf8");
    return { name: file.filename, path: dest, source: "modrinth" };
  }
  const resolved = path15.isAbsolute(spec) ? spec : path15.resolve(baseDir, spec);
  await fsp13.access(resolved);
  return { name: path15.basename(resolved), path: resolved, source: "local" };
}

// packages/runtime/dist/doctor.js
import fs8 from "node:fs";
import path16 from "node:path";
async function runDoctor(options) {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const javaRange = getJavaVersionRange(mcVersion);
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await findJavaRuntime(paths, javaRange.minMajor, javaRange.maxMajor);
  const mcJar = path16.join(paths.versionsDir, mcVersion, `${mcVersion}.jar`);
  const fabricMeta = path16.join(paths.modsCacheDir, mcVersion, "fabric-api.meta.json");
  const neoforgeMeta = path16.join(paths.neoforgeDir, mcVersion, "latest.json");
  const paperMeta = path16.join(paths.paperDir, mcVersion, "latest.json");
  const issues = [];
  if (!java) {
    const label = javaRange.maxMajor ? `Java ${javaRange.minMajor}\u2013${javaRange.maxMajor}` : `Java ${javaRange.minMajor}+`;
    issues.push(`${label} not found (required for Minecraft ${mcVersion} \u2014 run 'spyglass doctor --mc ${mcVersion} --provision' to auto-install Temurin ${javaRange.preferredMajor})`);
  }
  const fabricLensLocal = findLocalLensJar("fabric", mcVersion);
  const fabricLensCached = findCachedLensJar(paths, "fabric", mcVersion);
  const neoforgeLensLocal = findLocalLensJar("neoforge", mcVersion);
  const neoforgeLensCached = findCachedLensJar(paths, "neoforge", mcVersion);
  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    cacheRoot: paths.root,
    mcVersion,
    java,
    cached: {
      minecraftClientJar: fs8.existsSync(mcJar),
      fabricApi: fs8.existsSync(fabricMeta),
      neoforge: fs8.existsSync(neoforgeMeta),
      paperServerJar: fs8.existsSync(paperMeta),
      fabricLens: fabricLensLocal ? "local" : fabricLensCached ? `release:${fabricLensCached.releaseTag ?? "cached"}` : null,
      neoforgeLens: neoforgeLensLocal ? "local" : neoforgeLensCached ? `release:${neoforgeLensCached.releaseTag ?? "cached"}` : null
    },
    ok: issues.length === 0,
    issues
  };
}
async function provisionForLoader(loader, options) {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const javaRange = getJavaVersionRange(mcVersion);
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await ensureJavaRuntime(paths, javaRange.minMajor, javaRange.maxMajor, javaRange.preferredMajor);
  const mcPromise = provisionMinecraftClient(paths, mcVersion, options?.onProgress, {
    skipAssets: options?.skipAssets
  });
  if (loader === "paper") {
    const [minecraft2, fabric, paper] = await Promise.all([
      mcPromise,
      provisionFabric(paths, mcVersion),
      provisionPaperServer(paths, mcVersion)
    ]);
    return { loader, paths, java, minecraft: minecraft2, fabric, paper };
  }
  if (loader === "fabric") {
    const [minecraft2, fabric] = await Promise.all([mcPromise, provisionFabric(paths, mcVersion)]);
    return { loader, paths, java, minecraft: minecraft2, fabric };
  }
  const minecraft = await mcPromise;
  const neoforge = await provisionNeoForge(paths, java, mcVersion);
  return { loader, paths, java, minecraft, neoforge };
}
async function provisionAll(options) {
  const mcVersion = options?.mcVersion ?? DEFAULT_MC_VERSION;
  const javaRange = getJavaVersionRange(mcVersion);
  const paths = getSpyglassPaths(options?.cacheRoot);
  const java = await ensureJavaRuntime(paths, javaRange.minMajor, javaRange.maxMajor, javaRange.preferredMajor);
  const [minecraft, fabric, paper] = await Promise.all([
    provisionMinecraftClient(paths, mcVersion, options?.onProgress, {
      skipAssets: options?.skipAssets
    }),
    provisionFabric(paths, mcVersion),
    provisionPaperServer(paths, mcVersion)
  ]);
  const neoforge = options?.includeNeoForge ? await provisionNeoForge(paths, java, mcVersion) : void 0;
  return { paths, java, minecraft, fabric, neoforge, paper };
}

// packages/server/dist/log-parser.js
var DONE_RE = /Done\s+\(([0-9.]+)s\)!\s+For help,\s+type\s+"help"/i;
var LEVEL_RE = /\[[^\]]*\/(INFO|WARN|ERROR)\]/i;
var JOIN_RE = /:\s+([A-Za-z0-9_]{1,16})\s+joined the game\b/;
var LEFT_RE = /:\s+([A-Za-z0-9_]{1,16})\s+left the game\b/;
var EXCEPTION_RE = /(^\s*at\s+[\w.$]+\(|^\s*Caused by:|Exception:|Error:|Could not pass event|Error occurred while enabling)/;
function parseServerLogLine(raw) {
  const doneMatch = raw.match(DONE_RE);
  const levelMatch = raw.match(LEVEL_RE);
  const joinMatch = raw.match(JOIN_RE);
  const leftMatch = raw.match(LEFT_RE);
  const level = levelMatch?.[1]?.toUpperCase() ?? "UNKNOWN";
  return {
    raw,
    level,
    isReady: Boolean(doneMatch),
    readySeconds: doneMatch ? Number.parseFloat(doneMatch[1]) : void 0,
    isExceptionLine: level === "ERROR" || EXCEPTION_RE.test(raw),
    playerJoined: joinMatch?.[1],
    playerLeft: leftMatch?.[1]
  };
}

// packages/server/dist/paper-server.js
import { spawn as spawn4 } from "node:child_process";
import { EventEmitter as EventEmitter2 } from "node:events";
import fsp14 from "node:fs/promises";
import path17 from "node:path";
var ManagedPaperServer = class _ManagedPaperServer extends EventEmitter2 {
  opts;
  port;
  workDir;
  proc = null;
  logs = [];
  errors = [];
  ready = false;
  pluginJars;
  constructor(opts, port) {
    super();
    this.opts = opts;
    this.port = port;
    this.workDir = path17.resolve(opts.workDir);
    this.pluginJars = [...opts.pluginJars ?? []];
  }
  static async create(opts) {
    const port = opts.port ?? await findFreePort();
    return new _ManagedPaperServer(opts, port);
  }
  get running() {
    return this.proc !== null && this.proc.exitCode === null;
  }
  get isReady() {
    return this.ready && this.running;
  }
  get address() {
    return `127.0.0.1:${this.port}`;
  }
  get recentLogs() {
    return [...this.logs];
  }
  get capturedErrors() {
    return [...this.errors];
  }
  clearCapturedErrors() {
    this.errors.length = 0;
  }
  async prepareWorkspace() {
    await fsp14.mkdir(this.workDir, { recursive: true });
    await fsp14.writeFile(path17.join(this.workDir, "eula.txt"), "eula=true\n", "utf8");
    const serverProps = [
      "online-mode=false",
      "enforce-secure-profile=false",
      "white-list=false",
      "enforce-whitelist=false",
      `server-port=${this.port}`,
      "server-ip=127.0.0.1",
      "level-name=world",
      "level-type=minecraft\\:flat",
      'generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:smooth_stone","height":3}],"biome":"minecraft:plains"}',
      "allow-nether=false",
      "spawn-protection=0",
      "spawn-monsters=false",
      "spawn-animals=false",
      "spawn-npcs=false",
      "view-distance=6",
      "simulation-distance=4",
      "gamemode=creative",
      "difficulty=peaceful",
      "enable-command-block=true",
      "max-players=10",
      "motd=Spyglass Local Paper Server"
    ].join("\n") + "\n";
    await fsp14.writeFile(path17.join(this.workDir, "server.properties"), serverProps, "utf8");
    const bukkitYml = [
      "settings:",
      "  allow-end: false",
      "spawn-limits:",
      "  monsters: 0",
      "  animals: 0",
      "  water-animals: 0",
      "  water-ambient: 0",
      "  water-underground-creature: 0",
      "  axolotls: 0",
      "  ambient: 0"
    ].join("\n") + "\n";
    await fsp14.writeFile(path17.join(this.workDir, "bukkit.yml"), bukkitYml, "utf8");
    const worldDir = path17.join(this.workDir, "world");
    if (this.opts.worldPath) {
      const srcWorld = path17.resolve(this.opts.worldPath);
      await fsp14.access(srcWorld);
      await fsp14.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
      await fsp14.cp(srcWorld, worldDir, { recursive: true, force: true });
      await fsp14.rm(path17.join(worldDir, "session.lock"), { force: true }).catch(() => {
      });
    } else if (this.opts.resetWorld) {
      await fsp14.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    }
    const pluginsDir = path17.join(this.workDir, "plugins");
    await fsp14.mkdir(pluginsDir, { recursive: true });
    for (const entry of await fsp14.readdir(pluginsDir)) {
      if (entry.endsWith(".jar")) {
        await fsp14.rm(path17.join(pluginsDir, entry), { force: true });
      }
    }
    for (const jar of this.pluginJars) {
      await fsp14.copyFile(jar, path17.join(pluginsDir, path17.basename(jar)));
    }
  }
  async start(timeoutMs = 9e4) {
    if (this.running) {
      return {};
    }
    const paths = getSpyglassPaths();
    reapOrphanedProcesses(paths);
    await this.prepareWorkspace();
    this.ready = false;
    this.errors.length = 0;
    const mem = this.opts.memoryMb ?? 1536;
    const args = [
      `-Xms512M`,
      `-Xmx${mem}M`,
      "-Dcom.mojang.eula.agree=true",
      "-jar",
      this.opts.paperJar,
      "--nogui"
    ];
    const proc = spawn4(this.opts.java.executable, args, {
      cwd: this.workDir,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    this.proc = proc;
    if (proc.pid) {
      registerManagedProcess({
        pid: proc.pid,
        role: "server",
        parentPid: process.pid,
        startedAt: (/* @__PURE__ */ new Date()).toISOString(),
        instanceDir: this.workDir
      }, paths);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.forceKillSync();
        reject(new Error(`Paper server did not become ready within ${timeoutMs}ms. Last logs:
${this.logs.slice(-25).join("\n")}`));
      }, timeoutMs);
      const handleChunk = (chunk) => {
        for (const raw of chunk.toString("utf8").split(/\r?\n/)) {
          if (!raw)
            continue;
          this.logs.push(raw);
          if (this.logs.length > 1e3)
            this.logs.shift();
          this.opts.onLog?.(raw);
          const parsed = parseServerLogLine(raw);
          this.emit("log", parsed);
          if (parsed.isExceptionLine) {
            this.errors.push(raw);
            this.emit("errorLine", raw);
          }
          if (parsed.playerJoined) {
            this.emit("playerJoin", parsed.playerJoined);
          }
          if (parsed.playerLeft) {
            this.emit("playerLeave", parsed.playerLeft);
          }
          if (parsed.isReady && !this.ready) {
            this.ready = true;
            clearTimeout(timer);
            resolve({ startupSeconds: parsed.readySeconds });
          }
        }
      };
      proc.stdout?.on("data", handleChunk);
      proc.stderr?.on("data", handleChunk);
      proc.once("exit", (code, signal) => {
        if (proc.pid) {
          unregisterManagedProcess(proc.pid, paths);
        }
        if (this.proc === proc) {
          this.proc = null;
        }
        const wasReady = this.ready;
        this.ready = false;
        this.emit("exit", code, signal);
        if (!wasReady) {
          clearTimeout(timer);
          reject(new Error(`Paper server exited early (code=${code}, signal=${signal}). Last logs:
${this.logs.slice(-25).join("\n")}`));
        }
      });
    });
  }
  sendCommand(command) {
    if (!this.proc?.stdin || !this.running) {
      throw new Error("Paper server is not running");
    }
    const clean = command.startsWith("/") ? command.slice(1) : command;
    this.proc.stdin.write(`${clean}
`);
  }
  async restart(newPluginJars, timeoutMs = 9e4) {
    await this.stop();
    if (newPluginJars) {
      this.pluginJars = [...newPluginJars];
    }
    return this.start(timeoutMs);
  }
  forceKillSync() {
    if (!this.proc)
      return;
    const proc = this.proc;
    this.proc = null;
    this.ready = false;
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, getSpyglassPaths());
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
      }
    }
  }
  async stop() {
    if (!this.proc)
      return;
    const proc = this.proc;
    const pid = proc.pid;
    try {
      proc.stdin?.write("stop\n");
    } catch {
    }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pid) {
          killProcessTreeSync(pid);
        } else {
          try {
            proc.kill("SIGKILL");
          } catch {
          }
        }
        resolve();
      }, 8e3);
      timer.unref();
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (pid) {
      unregisterManagedProcess(pid, getSpyglassPaths());
    }
    if (this.proc === proc) {
      this.proc = null;
    }
    this.ready = false;
  }
};

// packages/server/dist/mod-server.js
import { spawn as spawn5 } from "node:child_process";
import { EventEmitter as EventEmitter3 } from "node:events";
import fsp15 from "node:fs/promises";
import path18 from "node:path";
var ManagedModServer = class _ManagedModServer extends EventEmitter3 {
  opts;
  port;
  workDir;
  proc = null;
  logs = [];
  errors = [];
  ready = false;
  modJars;
  constructor(opts, port) {
    super();
    this.opts = opts;
    this.port = port;
    this.workDir = path18.resolve(opts.workDir);
    this.modJars = [...opts.modJars ?? []];
  }
  static async create(opts) {
    const port = opts.port ?? await findFreePort();
    return new _ManagedModServer(opts, port);
  }
  get running() {
    return this.proc !== null && this.proc.exitCode === null;
  }
  get isReady() {
    return this.ready && this.running;
  }
  get address() {
    return `127.0.0.1:${this.port}`;
  }
  get recentLogs() {
    return [...this.logs];
  }
  get capturedErrors() {
    return [...this.errors];
  }
  clearCapturedErrors() {
    this.errors.length = 0;
  }
  async prepareWorkspace() {
    await fsp15.mkdir(this.workDir, { recursive: true });
    await fsp15.writeFile(path18.join(this.workDir, "eula.txt"), "eula=true\n", "utf8");
    const isFlat = this.opts.worldType !== "normal";
    const serverProps = [
      "online-mode=false",
      "enforce-secure-profile=false",
      "white-list=false",
      "enforce-whitelist=false",
      `server-port=${this.port}`,
      "server-ip=127.0.0.1",
      "level-name=world",
      `level-type=${isFlat ? "minecraft\\:flat" : "minecraft\\:normal"}`,
      ...isFlat ? ['generator-settings={"layers":[{"block":"minecraft:bedrock","height":1},{"block":"minecraft:dirt","height":2},{"block":"minecraft:grass_block","height":1}],"biome":"minecraft:plains"}'] : [],
      "allow-nether=false",
      "allow-flight=true",
      "spawn-protection=0",
      "spawn-monsters=false",
      "spawn-animals=false",
      "spawn-npcs=false",
      "view-distance=6",
      "simulation-distance=4",
      "gamemode=creative",
      "difficulty=peaceful",
      "enable-command-block=true",
      "max-players=10",
      `motd=Spyglass Local ${this.opts.serverRuntime.loader === "neoforge" ? "NeoForge" : "Fabric"} Server`
    ].join("\n") + "\n";
    await fsp15.writeFile(path18.join(this.workDir, "server.properties"), serverProps, "utf8");
    const worldDir = path18.join(this.workDir, "world");
    if (this.opts.worldPath) {
      const srcWorld = path18.resolve(this.opts.worldPath);
      await fsp15.access(srcWorld);
      await fsp15.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
      await fsp15.cp(srcWorld, worldDir, { recursive: true, force: true });
      await fsp15.rm(path18.join(worldDir, "session.lock"), { force: true }).catch(() => {
      });
    } else if (this.opts.resetWorld) {
      await fsp15.rm(worldDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    }
    const modsDir = path18.join(this.workDir, "mods");
    await fsp15.mkdir(modsDir, { recursive: true });
    const desiredSources = [];
    if (this.opts.serverRuntime.loader === "fabric") {
      desiredSources.push(this.opts.serverRuntime.fabricApiJar);
    }
    desiredSources.push(...this.modJars);
    const desiredNames = new Set(desiredSources.map((s) => path18.basename(s)));
    for (const entry of await fsp15.readdir(modsDir)) {
      if (entry.endsWith(".jar") && !desiredNames.has(entry)) {
        await fsp15.rm(path18.join(modsDir, entry), { force: true, maxRetries: 10, retryDelay: 150 });
      }
    }
    for (const src of desiredSources) {
      const dest = path18.join(modsDir, path18.basename(src));
      let needsCopy = true;
      try {
        const [srcStat, destStat] = await Promise.all([fsp15.stat(src), fsp15.stat(dest)]);
        if (srcStat.size === destStat.size && destStat.mtimeMs >= srcStat.mtimeMs) {
          needsCopy = false;
        }
      } catch {
        needsCopy = true;
      }
      if (needsCopy) {
        await fsp15.copyFile(src, dest);
      }
    }
    const mem = this.opts.memoryMb ?? 1536;
    if (this.opts.serverRuntime.loader === "fabric") {
      return {
        launchArgs: [
          "-Xms512M",
          `-Xmx${mem}M`,
          "-jar",
          this.opts.serverRuntime.launcherJar,
          "nogui"
        ]
      };
    }
    const targetLibDir = path18.join(this.opts.serverRuntime.serverRootDir, "libraries");
    const workLibDir = path18.join(this.workDir, "libraries");
    try {
      await fsp15.lstat(workLibDir);
    } catch {
      await fsp15.symlink(targetLibDir, workLibDir, process.platform === "win32" ? "junction" : "dir");
    }
    return {
      launchArgs: [
        "-Xms512M",
        `-Xmx${mem}M`,
        `@${this.opts.serverRuntime.argsFilePath}`,
        "nogui"
      ]
    };
  }
  async start(timeoutMs = 12e4) {
    if (this.running)
      return {};
    const paths = getSpyglassPaths();
    reapOrphanedProcesses(paths);
    const { launchArgs } = await this.prepareWorkspace();
    this.ready = false;
    this.errors.length = 0;
    const proc = spawn5(this.opts.java.executable, launchArgs, {
      cwd: this.workDir,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true
    });
    this.proc = proc;
    if (proc.pid) {
      registerManagedProcess({
        pid: proc.pid,
        role: "server",
        parentPid: process.pid,
        startedAt: (/* @__PURE__ */ new Date()).toISOString(),
        instanceDir: this.workDir
      }, paths);
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.forceKillSync();
        reject(new Error(`${this.opts.serverRuntime.loader} server did not become ready within ${timeoutMs}ms. Last logs:
${this.logs.slice(-25).join("\n")}`));
      }, timeoutMs);
      const handleChunk = (chunk) => {
        for (const raw of chunk.toString("utf8").split(/\r?\n/)) {
          if (!raw)
            continue;
          this.logs.push(raw);
          if (this.logs.length > 1e3)
            this.logs.shift();
          this.opts.onLog?.(raw);
          const parsed = parseServerLogLine(raw);
          this.emit("log", parsed);
          if (parsed.isExceptionLine) {
            this.errors.push(raw);
            this.emit("errorLine", raw);
          }
          if (parsed.playerJoined) {
            this.emit("playerJoin", parsed.playerJoined);
          }
          if (parsed.playerLeft) {
            this.emit("playerLeave", parsed.playerLeft);
          }
          if (parsed.isReady && !this.ready) {
            this.ready = true;
            clearTimeout(timer);
            resolve({ startupSeconds: parsed.readySeconds });
          }
        }
      };
      proc.stdout?.on("data", handleChunk);
      proc.stderr?.on("data", handleChunk);
      proc.once("exit", (code, signal) => {
        if (proc.pid) {
          unregisterManagedProcess(proc.pid, paths);
        }
        if (this.proc === proc) {
          this.proc = null;
        }
        const wasReady = this.ready;
        this.ready = false;
        this.emit("exit", code, signal);
        if (!wasReady) {
          clearTimeout(timer);
          reject(new Error(`${this.opts.serverRuntime.loader} server exited early (code=${code}, signal=${signal}). Last logs:
${this.logs.slice(-25).join("\n")}`));
        }
      });
    });
  }
  sendCommand(command) {
    if (!this.proc?.stdin || !this.running) {
      throw new Error("Mod server is not running");
    }
    const clean = command.startsWith("/") ? command.slice(1) : command;
    this.proc.stdin.write(`${clean}
`);
  }
  async restart(newModJars, timeoutMs = 12e4) {
    await this.stop();
    if (newModJars) {
      this.modJars = [...newModJars];
    }
    return this.start(timeoutMs);
  }
  forceKillSync() {
    if (!this.proc)
      return;
    const proc = this.proc;
    this.proc = null;
    this.ready = false;
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (proc.pid) {
      killProcessTreeSync(proc.pid);
      unregisterManagedProcess(proc.pid, getSpyglassPaths());
    } else {
      try {
        proc.kill("SIGKILL");
      } catch {
      }
    }
  }
  async stop() {
    if (!this.proc)
      return;
    const proc = this.proc;
    const pid = proc.pid;
    try {
      proc.stdin?.write("stop\n");
    } catch {
    }
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pid) {
          killProcessTreeSync(pid);
        } else {
          try {
            proc.kill("SIGKILL");
          } catch {
          }
        }
        resolve();
      }, 8e3);
      timer.unref();
      proc.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    proc.stdin?.destroy();
    proc.stdout?.destroy();
    proc.stderr?.destroy();
    if (pid) {
      unregisterManagedProcess(pid, getSpyglassPaths());
    }
    if (this.proc === proc) {
      this.proc = null;
    }
    this.ready = false;
  }
};

// packages/mcp/dist/session.js
var Vec3Schema = z3.object({
  x: z3.number(),
  y: z3.number(),
  z: z3.number()
});
var FramingAngleSchema = z3.enum([
  "front_iso",
  "back_iso",
  "three_quarter",
  "eye_level",
  "top"
]);
var ShowcaseCardConfigSchema = z3.object({
  backdrop: z3.enum(["blurred_world", "dark_studio", "gradient_slate", "transparent"]).optional(),
  title: z3.string().optional(),
  subtitle: z3.string().optional(),
  padding: z3.number().int().min(8).max(200).optional()
});
var CameraKeyframeSchema = z3.object({
  x: z3.number(),
  y: z3.number(),
  z: z3.number(),
  lookAt: Vec3Schema.optional(),
  yaw: z3.number().optional(),
  pitch: z3.number().optional(),
  roll: z3.number().min(-180).max(180).optional(),
  fov: z3.number().min(15).max(120).optional()
});
var TrailerTransitionSchema = z3.enum([
  "fade",
  "fadeblack",
  "dissolve",
  "wipeleft",
  "wiperight",
  "slideleft",
  "smoothleft",
  "circleopen",
  "cut"
]);
var TitleCardSchema = z3.object({
  title: z3.string().min(1),
  subtitle: z3.string().optional(),
  badge: z3.string().optional(),
  metaLeft: z3.string().optional(),
  metaRight: z3.string().optional(),
  durationSec: z3.number().min(0.5).max(15).optional(),
  backdrop: z3.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
  backgroundImage: z3.string().optional()
});
var ExtraPlayerConfigSchema = z3.object({
  id: z3.string().min(1),
  username: z3.string().min(1).max(16),
  skin: z3.string().min(1).optional(),
  skinModel: SkinModelSchema.optional(),
  cape: z3.string().min(1).optional(),
  displayName: z3.string().optional(),
  showNameTag: z3.boolean().optional(),
  op: z3.boolean().default(false),
  width: z3.number().int().min(320).max(3840).optional(),
  height: z3.number().int().min(240).max(2160).optional()
});
var INTERACTIVE_ACTION_SCHEMAS = [
  z3.object({ type: z3.literal("command"), actor: z3.string().optional(), command: z3.string().min(1) }),
  z3.object({ type: z3.literal("console"), command: z3.string().min(1) }),
  z3.object({ type: z3.literal("wait"), ms: z3.number().int().min(10).max(3e4) }),
  z3.object({
    type: z3.literal("wait_ready"),
    actor: z3.string().optional(),
    settleFrames: z3.number().int().min(1).max(60).optional(),
    timeoutMs: z3.number().int().positive().optional()
  }),
  z3.object({
    type: z3.literal("wait_for"),
    actor: z3.string().optional(),
    event: z3.enum(["gui_open", "gui_close", "chat", "title", "actionbar"]),
    contains: z3.string().optional(),
    timeoutMs: z3.number().int().positive().default(1e4)
  }),
  z3.object({
    type: z3.literal("click_slot"),
    actor: z3.string().optional(),
    slot: z3.number().int().nonnegative(),
    button: z3.enum(["left", "right", "shift_left", "shift_right", "middle", "drop"]).default("left")
  }),
  z3.object({
    type: z3.literal("hover_slot"),
    actor: z3.string().optional(),
    slot: z3.number().int().nonnegative(),
    shift: z3.boolean().default(false),
    ctrl: z3.boolean().default(false),
    alt: z3.boolean().default(false)
  }),
  z3.object({ type: z3.literal("clear_hover"), actor: z3.string().optional() }),
  z3.object({ type: z3.literal("close_screen"), actor: z3.string().optional() }),
  z3.object({
    type: z3.literal("use_item"),
    actor: z3.string().optional(),
    hand: z3.enum(["main", "off"]).default("main"),
    slot: z3.number().int().min(0).max(8).optional()
  }),
  z3.object({
    type: z3.literal("interact_block"),
    actor: z3.string().optional(),
    x: z3.number().int(),
    y: z3.number().int(),
    z: z3.number().int(),
    face: z3.enum(["up", "down", "north", "south", "east", "west"]).default("up"),
    hand: z3.enum(["main", "off"]).default("main"),
    slot: z3.number().int().min(0).max(8).optional()
  }),
  z3.object({
    type: z3.literal("click_widget"),
    actor: z3.string().optional(),
    index: z3.number().int().nonnegative().optional(),
    label: z3.string().min(1).optional(),
    x: z3.number().optional(),
    y: z3.number().optional(),
    button: z3.enum(["left", "right", "middle"]).default("left")
  }),
  z3.object({
    type: z3.literal("type_text"),
    actor: z3.string().optional(),
    text: z3.string(),
    widgetIndex: z3.number().int().nonnegative().optional(),
    widgetLabel: z3.string().min(1).optional(),
    clearFirst: z3.boolean().default(false),
    submit: z3.boolean().default(false)
  }),
  z3.object({
    type: z3.literal("press_key"),
    actor: z3.string().optional(),
    key: z3.string().min(1),
    shift: z3.boolean().default(false),
    ctrl: z3.boolean().default(false),
    alt: z3.boolean().default(false)
  }),
  z3.object({ type: z3.literal("clear_chat"), actor: z3.string().optional() }),
  z3.object({
    type: z3.literal("camera"),
    actor: z3.string().optional(),
    x: z3.number(),
    y: z3.number(),
    z: z3.number(),
    yaw: z3.number(),
    pitch: z3.number(),
    roll: z3.number().min(-180).max(180).optional(),
    fov: z3.number().min(15).max(120).optional(),
    hideHand: z3.boolean().default(true)
  }),
  z3.object({
    type: z3.literal("follow_camera"),
    actor: z3.string().optional(),
    ...FollowCameraParamsSchema.shape
  }),
  z3.object({
    type: z3.literal("frame_box"),
    actor: z3.string().optional(),
    min: Vec3Schema,
    max: Vec3Schema,
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z3.number().min(15).max(120).default(48),
    padding: z3.number().min(0).max(2).default(0.35)
  }),
  z3.object({
    type: z3.literal("frame_display"),
    actor: z3.string().optional(),
    contains: z3.string().optional(),
    angle: FramingAngleSchema.default("three_quarter"),
    fov: z3.number().min(15).max(120).default(48),
    padding: z3.number().min(0).max(2).default(0.45),
    boxRadius: z3.number().positive().default(1.2)
  }),
  z3.object({ type: z3.literal("reset_camera"), actor: z3.string().optional() }),
  z3.object({
    type: z3.literal("build_studio"),
    preset: z3.enum(["pedestal", "plaza", "dark_void"]).default("pedestal"),
    center: Vec3Schema.default({ x: 0, y: -60, z: 3 })
  }),
  z3.object({
    type: z3.literal("set_skin"),
    actor: z3.string().optional(),
    target: z3.string().min(1).default("self"),
    skin: z3.string().min(1),
    model: SkinModelSchema.optional(),
    cape: z3.string().min(1).optional(),
    displayName: z3.string().optional(),
    showNameTag: z3.boolean().optional()
  }),
  z3.object({
    type: z3.literal("clear_skin"),
    actor: z3.string().optional(),
    target: z3.string().optional()
  }),
  z3.object({
    type: z3.literal("set_name"),
    actor: z3.string().optional(),
    target: z3.string().min(1).default("self"),
    displayName: z3.string().optional(),
    showNameTag: z3.boolean().optional()
  }),
  z3.object({
    type: z3.literal("spawn_npc"),
    id: z3.string().min(1),
    name: z3.string().optional(),
    showNameTag: z3.boolean().default(true),
    x: z3.number(),
    y: z3.number(),
    z: z3.number(),
    yaw: z3.number().default(0),
    pitch: z3.number().default(0),
    headYaw: z3.number().optional(),
    pose: NpcPoseSchema.default("standing"),
    skin: z3.string().min(1).optional(),
    skinModel: SkinModelSchema.optional(),
    cape: z3.string().min(1).optional(),
    equipment: NpcEquipmentSchema.optional(),
    rig: z3.object({
      preset: RigPresetSchema.optional(),
      mode: z3.enum(["set", "add"]).default("set"),
      durationMs: z3.number().int().min(0).max(6e4).default(0),
      easing: z3.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
      loop: z3.boolean().default(true),
      bones: RigBonesSchema.optional(),
      keyframes: z3.array(RigKeyframeSchema).min(2).optional()
    }).optional()
  }),
  z3.object({
    type: z3.literal("update_npc"),
    id: z3.string().min(1),
    x: z3.number().optional(),
    y: z3.number().optional(),
    z: z3.number().optional(),
    yaw: z3.number().optional(),
    pitch: z3.number().optional(),
    headYaw: z3.number().optional(),
    lookAt: Vec3Schema.optional(),
    durationMs: z3.number().int().min(0).max(6e4).default(0),
    easing: z3.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    sprint: z3.boolean().optional(),
    pose: NpcPoseSchema.optional(),
    name: z3.string().optional(),
    showNameTag: z3.boolean().optional(),
    equipment: NpcEquipmentSchema.optional(),
    swingArm: z3.enum(["main", "off"]).optional(),
    wait: z3.boolean().default(false)
  }),
  z3.object({
    type: z3.literal("remove_npc"),
    id: z3.string().optional()
  }),
  z3.object({
    type: z3.literal("rig"),
    actor: z3.string().optional(),
    target: z3.string().min(1).default("self"),
    preset: RigPresetSchema.optional(),
    mode: z3.enum(["set", "add"]).default("set"),
    durationMs: z3.number().int().min(0).max(6e4).default(0),
    easing: z3.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    loop: z3.boolean().default(true),
    bones: RigBonesSchema.optional(),
    keyframes: z3.array(RigKeyframeSchema).min(2).optional()
  }),
  z3.object({
    type: z3.literal("clear_rig"),
    actor: z3.string().optional(),
    target: z3.string().optional()
  }),
  z3.object({
    type: z3.literal("move_to"),
    actor: z3.string().optional(),
    x: z3.number(),
    y: z3.number().optional(),
    z: z3.number(),
    sprint: z3.boolean().default(false),
    sneak: z3.boolean().default(false),
    autoJump: z3.boolean().default(true),
    lookAt: Vec3Schema.optional(),
    lookAtEntity: z3.string().optional(),
    stopDistance: z3.number().positive().default(0.45),
    timeoutMs: z3.number().int().min(100).max(12e4).default(15e3),
    wait: z3.boolean().default(true)
  }),
  z3.object({
    type: z3.literal("player_input"),
    actor: z3.string().optional(),
    forward: z3.number().min(-1).max(1).optional(),
    strafe: z3.number().min(-1).max(1).optional(),
    sprint: z3.boolean().optional(),
    sneak: z3.boolean().optional(),
    jump: z3.boolean().optional(),
    yaw: z3.number().optional(),
    pitch: z3.number().optional(),
    lookAt: Vec3Schema.optional(),
    lookAtEntity: z3.string().optional(),
    durationMs: z3.number().int().min(0).max(6e4).optional(),
    stop: z3.boolean().optional(),
    wait: z3.boolean().default(false)
  }),
  z3.object({
    type: z3.literal("look_at"),
    actor: z3.string().optional(),
    x: z3.number().optional(),
    y: z3.number().optional(),
    z: z3.number().optional(),
    target: z3.string().optional()
  }),
  z3.object({
    type: z3.literal("swing_hand"),
    actor: z3.string().optional(),
    hand: z3.enum(["main", "off"]).default("main")
  }),
  z3.object({
    type: z3.literal("chat"),
    actor: z3.string().optional(),
    message: z3.string().min(1)
  }),
  z3.object({
    type: z3.literal("add_player"),
    ...ExtraPlayerConfigSchema.shape
  }),
  z3.object({
    type: z3.literal("remove_player"),
    id: z3.string().min(1)
  }),
  z3.object({
    type: z3.literal("spawn_particle"),
    actor: z3.string().optional(),
    particle: z3.string().min(1),
    x: z3.number(),
    y: z3.number(),
    z: z3.number(),
    count: z3.number().int().min(1).max(500).default(20),
    spreadX: z3.number().min(0).default(0.4),
    spreadY: z3.number().min(0).default(0.4),
    spreadZ: z3.number().min(0).default(0.4),
    speed: z3.number().min(0).default(0.05),
    color: z3.string().optional(),
    scale: z3.number().positive().default(1)
  }),
  z3.object({
    type: z3.literal("play_sound"),
    actor: z3.string().optional(),
    sound: z3.string().min(1),
    x: z3.number().optional(),
    y: z3.number().optional(),
    z: z3.number().optional(),
    volume: z3.number().min(0).max(10).default(1),
    pitch: z3.number().min(0.1).max(4).default(1)
  }),
  z3.object({
    type: z3.literal("load_structure"),
    path: z3.string().min(1),
    name: z3.string().min(1).optional(),
    x: z3.number().int(),
    y: z3.number().int(),
    z: z3.number().int(),
    rotation: z3.enum(["NONE", "CLOCKWISE_90", "CLOCKWISE_180", "COUNTERCLOCKWISE_90"]).default("NONE"),
    mirror: z3.enum(["NONE", "LEFT_RIGHT", "FRONT_BACK"]).default("NONE")
  })
];
var ClipStepSchema = z3.discriminatedUnion("type", INTERACTIVE_ACTION_SCHEMAS);
var ParallelActionSchema = z3.object({
  type: z3.literal("parallel"),
  tracks: z3.array(z3.object({
    actor: z3.string().optional(),
    delayMs: z3.number().int().min(0).max(6e4).default(0),
    steps: z3.array(ClipStepSchema).min(1)
  })).min(1)
});
var ChoreographyStepSchema = z3.union([ClipStepSchema, ParallelActionSchema]);
var RunActionSchema = z3.discriminatedUnion("type", [
  ...INTERACTIVE_ACTION_SCHEMAS,
  ParallelActionSchema,
  z3.object({
    type: z3.literal("record_orbit"),
    actor: z3.string().optional(),
    name: z3.string().min(1),
    center: Vec3Schema.optional(),
    targetDisplay: z3.string().optional(),
    radius: z3.number().positive().default(4.2),
    heightOffset: z3.number().default(0.6),
    startAngleDeg: z3.number().default(-45),
    sweepDeg: z3.number().default(180),
    frames: z3.number().int().min(4).max(600).default(24),
    fps: z3.number().int().min(2).max(60).default(12),
    fov: z3.number().min(15).max(120).default(48),
    roll: z3.number().min(-180).max(180).default(0),
    lockSimulation: z3.boolean().default(false),
    simulationSpeed: z3.number().min(0.05).max(10).default(1),
    settleFrames: z3.number().int().min(1).max(10).default(1),
    hideHud: z3.boolean().default(true),
    format: z3.enum(["webp", "gif", "mp4"]).default("webp"),
    maxWidth: z3.number().int().min(160).max(3840).default(960)
  }),
  z3.object({
    type: z3.literal("record_path"),
    actor: z3.string().optional(),
    name: z3.string().min(1),
    keyframes: z3.array(CameraKeyframeSchema).min(2),
    lookAt: Vec3Schema.optional(),
    targetDisplay: z3.string().optional(),
    frames: z3.number().int().min(4).max(1800).default(36),
    fps: z3.number().int().min(2).max(60).default(30),
    fov: z3.number().min(15).max(120).default(48),
    easing: z3.enum(["linear", "ease_in_out", "ease_out"]).default("ease_in_out"),
    interpolation: z3.enum(["catmull_rom", "linear"]).default("catmull_rom"),
    closed: z3.boolean().default(false),
    timeSweep: z3.object({
      startTick: z3.number().int().min(0),
      endTick: z3.number().int().min(0)
    }).optional(),
    lockSimulation: z3.boolean().default(false),
    simulationSpeed: z3.number().min(0.05).max(10).default(1),
    settleFrames: z3.number().int().min(1).max(10).default(1),
    hideHud: z3.boolean().default(true),
    format: z3.enum(["webp", "gif", "mp4"]).default("mp4"),
    maxWidth: z3.number().int().min(160).max(3840).default(1280)
  }),
  z3.object({
    type: z3.literal("record_clip"),
    actor: z3.string().optional(),
    name: z3.string().min(1),
    actions: z3.array(ChoreographyStepSchema).min(1),
    fps: z3.number().int().min(2).max(60).default(30),
    format: z3.enum(["webp", "gif", "mp4"]).default("mp4"),
    maxWidth: z3.number().int().min(160).max(3840).default(1280),
    mode: z3.enum(["realtime", "step"]).default("realtime"),
    hideHud: z3.boolean().default(false),
    hideHand: z3.boolean().default(false),
    region: z3.enum(["full", "gui"]).default("full"),
    leadInFrames: z3.number().int().min(0).max(30).default(2),
    holdEndFrames: z3.number().int().min(0).max(60).default(6),
    framesPerStep: z3.number().int().min(1).max(15).default(2)
  }),
  z3.object({
    type: z3.literal("record_multicam"),
    name: z3.string().min(1),
    cameras: z3.array(z3.object({
      actor: z3.string().min(1),
      name: z3.string().min(1).optional(),
      hideHud: z3.boolean().default(true),
      hideHand: z3.boolean().default(true),
      camera: z3.object({
        x: z3.number(),
        y: z3.number(),
        z: z3.number(),
        yaw: z3.number(),
        pitch: z3.number(),
        roll: z3.number().min(-180).max(180).optional(),
        fov: z3.number().min(15).max(120).optional()
      }).optional(),
      followCamera: FollowCameraParamsSchema.optional()
    })).min(2),
    actions: z3.array(ChoreographyStepSchema).min(1),
    fps: z3.number().int().min(2).max(60).default(30),
    format: z3.enum(["mp4", "webp", "gif"]).default("mp4"),
    maxWidth: z3.number().int().min(160).max(3840).default(1280),
    leadInMs: z3.number().int().min(0).max(1e4).default(200),
    holdEndMs: z3.number().int().min(0).max(1e4).default(300),
    autoCut: z3.object({
      enabled: z3.boolean().default(true),
      switchEverySec: z3.number().min(0.4).max(30).default(2),
      cuts: z3.array(z3.object({
        camera: z3.string().min(1),
        startSec: z3.number().min(0),
        endSec: z3.number().positive(),
        title: z3.string().optional(),
        subtitle: z3.string().optional(),
        badge: z3.string().optional(),
        transition: TrailerTransitionSchema.optional(),
        transitionDurationSec: z3.number().min(0.1).max(2.5).optional()
      })).optional(),
      transition: TrailerTransitionSchema.default("cut"),
      transitionDurationSec: z3.number().min(0.1).max(2.5).default(0.35),
      width: z3.number().int().min(160).max(3840).optional(),
      height: z3.number().int().min(120).max(2160).optional(),
      format: z3.enum(["mp4", "webp", "gif"]).optional(),
      intro: TitleCardSchema.optional(),
      outro: TitleCardSchema.optional(),
      audioPath: z3.string().optional(),
      audioVolume: z3.number().min(0).max(2).optional(),
      audioFadeSec: z3.number().min(0.1).max(10).optional()
    }).optional()
  }),
  z3.object({
    type: z3.literal("compose_video"),
    name: z3.string().min(1),
    segments: z3.array(z3.object({
      clip: z3.string().min(1),
      title: z3.string().optional(),
      subtitle: z3.string().optional(),
      badge: z3.string().optional(),
      speed: z3.number().min(0.1).max(8).optional(),
      trimStartSec: z3.number().min(0).optional(),
      trimEndSec: z3.number().min(0).optional(),
      transition: TrailerTransitionSchema.optional(),
      transitionDurationSec: z3.number().min(0.1).max(2.5).optional()
    })).min(1),
    format: z3.enum(["mp4", "webp", "gif"]).default("mp4"),
    width: z3.number().int().min(160).max(3840).default(1280),
    height: z3.number().int().min(120).max(2160).default(720),
    fps: z3.number().int().min(2).max(60).default(30),
    transition: TrailerTransitionSchema.default("fade"),
    transitionDurationSec: z3.number().min(0.1).max(2.5).default(0.6),
    intro: TitleCardSchema.optional(),
    outro: TitleCardSchema.optional(),
    audioPath: z3.string().optional(),
    audioVolume: z3.number().min(0).max(2).optional(),
    audioFadeSec: z3.number().min(0.1).max(10).optional()
  }),
  z3.object({
    type: z3.literal("compare_card"),
    name: z3.string().min(1),
    left: z3.string().min(1),
    right: z3.string().min(1),
    mode: z3.enum(["split", "side_by_side"]).default("split"),
    splitRatio: z3.number().min(0.1).max(0.9).default(0.5),
    leftLabel: z3.string().default("Before"),
    rightLabel: z3.string().default("After"),
    title: z3.string().optional(),
    subtitle: z3.string().optional(),
    backdrop: z3.enum(["dark_studio", "gradient_slate", "transparent"]).default("gradient_slate"),
    padding: z3.number().int().min(8).max(200).optional(),
    maxWidth: z3.number().int().min(320).max(3840).optional()
  }),
  z3.object({
    type: z3.literal("capture"),
    actor: z3.string().optional(),
    name: z3.string().min(1),
    region: CaptureRegionSchema.default("full"),
    padding: z3.number().int().min(0).max(400).optional(),
    hideHud: z3.boolean().default(false),
    hideHand: z3.boolean().default(false),
    hoverSlots: z3.array(z3.number().int().nonnegative()).optional(),
    hoverShift: z3.boolean().default(false),
    overlay: z3.enum(["none", "slot_indices"]).default("none"),
    checkMissingTextures: z3.boolean().default(true),
    showcaseCard: ShowcaseCardConfigSchema.optional()
  })
]);
function buildStudioCommands(preset, center) {
  const cx = Math.floor(center.x);
  const cy = Math.floor(center.y);
  const cz = Math.floor(center.z);
  const cmds = [
    `fill ${cx - 8} ${cy} ${cz - 8} ${cx + 8} ${cy + 8} ${cz + 8} air`
  ];
  if (preset === "dark_void") {
    cmds.push(`fill ${cx - 6} ${cy - 1} ${cz - 6} ${cx + 6} ${cy - 1} ${cz + 6} black_concrete`, `fill ${cx - 1} ${cy} ${cz - 1} ${cx + 1} ${cy} ${cz + 1} polished_blackstone_slab`, `setblock ${cx} ${cy} ${cz} gilded_blackstone`);
  } else if (preset === "plaza") {
    cmds.push(`fill ${cx - 7} ${cy - 1} ${cz - 7} ${cx + 7} ${cy - 1} ${cz + 7} stone_bricks`, `fill ${cx - 3} ${cy - 1} ${cz - 3} ${cx + 3} ${cy - 1} ${cz + 3} smooth_quartz`, `setblock ${cx - 4} ${cy} ${cz - 4} oak_fence`, `setblock ${cx - 4} ${cy + 1} ${cz - 4} lantern`, `setblock ${cx + 4} ${cy} ${cz - 4} oak_fence`, `setblock ${cx + 4} ${cy + 1} ${cz - 4} lantern`, `setblock ${cx - 4} ${cy} ${cz + 4} oak_fence`, `setblock ${cx - 4} ${cy + 1} ${cz + 4} lantern`, `setblock ${cx + 4} ${cy} ${cz + 4} oak_fence`, `setblock ${cx + 4} ${cy + 1} ${cz + 4} lantern`);
  } else {
    cmds.push(`fill ${cx - 5} ${cy - 1} ${cz - 5} ${cx + 5} ${cy - 1} ${cz + 5} polished_deepslate`, `fill ${cx - 2} ${cy - 1} ${cz - 2} ${cx + 2} ${cy - 1} ${cz + 2} smooth_quartz`, `fill ${cx - 1} ${cy} ${cz - 1} ${cx + 1} ${cy} ${cz + 1} polished_deepslate_slab`, `setblock ${cx} ${cy} ${cz} chiseled_quartz_block`, `setblock ${cx - 3} ${cy} ${cz - 3} deepslate_brick_wall`, `setblock ${cx - 3} ${cy + 1} ${cz - 3} soul_lantern`, `setblock ${cx + 3} ${cy} ${cz - 3} deepslate_brick_wall`, `setblock ${cx + 3} ${cy + 1} ${cz - 3} soul_lantern`, `setblock ${cx - 3} ${cy} ${cz + 3} deepslate_brick_wall`, `setblock ${cx - 3} ${cy + 1} ${cz + 3} soul_lantern`, `setblock ${cx + 3} ${cy} ${cz + 3} deepslate_brick_wall`, `setblock ${cx + 3} ${cy + 1} ${cz + 3} soul_lantern`);
  }
  return cmds;
}
var DEFAULT_IDLE_TIMEOUT_MS = 18e4;
function parseDefaultIdleTimeoutMs() {
  const raw = process.env.SPYGLASS_IDLE_TIMEOUT_MS;
  if (!raw)
    return DEFAULT_IDLE_TIMEOUT_MS;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0)
    return DEFAULT_IDLE_TIMEOUT_MS;
  return Math.floor(parsed);
}
var SpyglassSessionManager = class {
  env = null;
  server = null;
  client = null;
  extraPlayers = /* @__PURE__ */ new Map();
  loader = "paper";
  serverMode = "singleplayer";
  pluginJars = [];
  modJars = [];
  mcVersion = DEFAULT_MC_VERSION;
  username = "SpyglassCam";
  profile = "verify";
  shadersEnabled = false;
  resourcePacks = [];
  shaderPackSpec;
  worldName = "spyglass_test";
  worldType = "flat";
  worldPath;
  lensModJarOverride;
  instanceNameOverride;
  windowWidth;
  windowHeight;
  windowVisible;
  resolvedLensJarPath;
  resolvedShowcaseModJars = [];
  resolvedShaderPackPath;
  activeInstancePrefix = "mcp";
  idleTimeoutMs;
  idleTimer = null;
  activeOps = 0;
  // Cross-POV visual state synced to all connected clients (and replayed to newly added players)
  syncedSkins = /* @__PURE__ */ new Map();
  syncedNames = /* @__PURE__ */ new Map();
  syncedNpcs = /* @__PURE__ */ new Map();
  syncedRigs = /* @__PURE__ */ new Map();
  constructor(opts) {
    this.idleTimeoutMs = opts?.idleTimeoutMs ?? parseDefaultIdleTimeoutMs();
  }
  clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }
  armIdleTimer() {
    this.clearIdleTimer();
    if (this.idleTimeoutMs <= 0 || this.activeOps > 0)
      return;
    if (!this.client?.running && !this.server?.running && this.extraPlayers.size === 0)
      return;
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.activeOps === 0 && (this.client?.running || this.server?.running || this.extraPlayers.size > 0)) {
        void this.stop();
      }
    }, this.idleTimeoutMs);
    this.idleTimer.unref();
  }
  async withActivity(fn) {
    this.activeOps += 1;
    this.clearIdleTimer();
    try {
      return await fn();
    } finally {
      this.activeOps = Math.max(0, this.activeOps - 1);
      this.armIdleTimer();
    }
  }
  get isActive() {
    if (this.serverMode === "server") {
      return Boolean(this.server?.isReady && this.client?.running && this.client.rpc.connected);
    }
    return Boolean(this.client?.running && this.client.rpc.connected);
  }
  get activeLoader() {
    return this.loader;
  }
  get playerUsername() {
    return this.username;
  }
  getAllClients() {
    const out = [];
    if (this.client?.running && this.client.rpc.connected) {
      out.push({ id: "main", username: this.username, client: this.client });
    }
    for (const ep of this.extraPlayers.values()) {
      if (ep.client.running && ep.client.rpc.connected) {
        out.push({ id: ep.id, username: ep.username, client: ep.client });
      }
    }
    return out;
  }
  resolveActorClient(actor) {
    this.assertReady();
    if (!actor || actor === "main" || actor === "self" || actor.toLowerCase() === this.username.toLowerCase()) {
      return { id: "main", username: this.username, client: this.client };
    }
    const lower = actor.trim().toLowerCase();
    for (const ep of this.extraPlayers.values()) {
      if (ep.id.toLowerCase() === lower || ep.username.toLowerCase() === lower) {
        if (!ep.client.running || !ep.client.rpc.connected) {
          throw new Error(`Extra player "${actor}" is no longer connected.`);
        }
        return { id: ep.id, username: ep.username, client: ep.client };
      }
    }
    const known = ["main", ...Array.from(this.extraPlayers.keys())].join(", ");
    throw new Error(`Unknown player actor "${actor}". Active players: ${known}`);
  }
  resolveCanonicalTarget(target, actor) {
    const raw = (target ?? "self").trim();
    if (!raw || raw.toLowerCase() === "self") {
      return this.resolveActorClient(actor).username;
    }
    const lower = raw.toLowerCase();
    if (lower === "main")
      return this.username;
    for (const ep of this.extraPlayers.values()) {
      if (ep.id.toLowerCase() === lower)
        return ep.username;
    }
    return raw;
  }
  async broadcastRpc(method, payload) {
    const clients = this.getAllClients();
    await Promise.all(clients.map(({ client }) => (
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client.rpc.call(method, payload)
    )));
  }
  getActiveWorldDir() {
    if (this.serverMode === "server" && this.server) {
      return path19.join(this.server.workDir, "world");
    }
    if (this.client) {
      return path19.join(this.client.gameDir, "saves", this.worldName);
    }
    throw new Error("No active world directory: session is not running.");
  }
  getCapturedErrors() {
    if (this.serverMode === "server" && this.server) {
      return this.server.capturedErrors;
    }
    return this.client?.capturedErrors ?? [];
  }
  async sendServerCommand(command) {
    if (this.serverMode === "server" && this.server) {
      this.server.sendCommand(command);
      return;
    }
    await this.client.rpc.call("server_command", { command });
  }
  getStatus() {
    return {
      active: this.isActive,
      loader: this.loader,
      mode: this.serverMode,
      mcVersion: this.mcVersion,
      profile: this.profile,
      shadersEnabled: this.shadersEnabled,
      serverRunning: this.server?.running ?? false,
      serverAddress: this.server?.address ?? null,
      worldName: this.serverMode === "server" ? null : this.worldName,
      clientRunning: this.client?.running ?? false,
      rpcConnected: this.client?.rpc.connected ?? false,
      players: [
        ...this.client ? [{ id: "main", username: this.username, connected: this.client.rpc.connected }] : [],
        ...Array.from(this.extraPlayers.values()).map((p) => ({
          id: p.id,
          username: p.username,
          connected: p.client.rpc.connected
        }))
      ],
      pluginJars: this.pluginJars,
      modJars: this.modJars,
      resourcePacks: this.resourcePacks,
      shaderPack: this.shaderPackSpec ?? null,
      visible: this.windowVisible ?? false,
      idleAutoStopSec: this.idleTimeoutMs > 0 ? Math.round(this.idleTimeoutMs / 1e3) : 0,
      serverErrorCount: this.getCapturedErrors().length
    };
  }
  async start(opts) {
    return this.withActivity(async () => {
      if (opts.idleTimeoutMs !== void 0) {
        this.idleTimeoutMs = Math.max(0, Math.floor(opts.idleTimeoutMs));
      }
      const loader = opts.loader ?? "paper";
      const mcVersion = opts.mcVersion ?? DEFAULT_MC_VERSION;
      const shaderPackSpec = opts.shaderPack?.trim() || void 0;
      const profile = shaderPackSpec ? "showcase" : opts.profile ?? "verify";
      const shaders = Boolean(shaderPackSpec || opts.shaders && profile === "showcase");
      const clientLoader = loader === "neoforge" ? "neoforge" : "fabric";
      const resolvedLens = await ensureLensJar(getSpyglassPaths(), clientLoader, mcVersion, {
        overridePath: opts.lensModJar
      });
      const lensJar = resolvedLens.jarPath;
      const resolvedPlugins = (opts.pluginJars ?? []).map((p) => path19.resolve(p));
      const resolvedMods = (opts.modJars ?? []).map((m) => path19.resolve(m));
      const resolvedResourcePacks = (opts.resourcePacks ?? []).map((r) => path19.resolve(r));
      for (const p of [...resolvedPlugins, ...resolvedMods, ...resolvedResourcePacks]) {
        await fsp16.access(p);
      }
      const sameResourcePacks = this.resourcePacks.length === resolvedResourcePacks.length && this.resourcePacks.every((p, i) => p === resolvedResourcePacks[i]);
      if (loader === "paper" && this.loader === "paper" && this.client?.running && this.client.rpc.connected && this.mcVersion === mcVersion && this.profile === profile && this.shadersEnabled === shaders && this.shaderPackSpec === shaderPackSpec && sameResourcePacks && this.windowWidth === opts.width && this.windowHeight === opts.height && this.windowVisible === opts.visible && this.server) {
        return this.deploy({
          pluginJars: resolvedPlugins,
          resetWorld: opts.resetWorld,
          opPlayer: opts.opPlayer
        });
      }
      await this.stop();
      this.loader = loader;
      this.mcVersion = mcVersion;
      this.pluginJars = resolvedPlugins;
      this.modJars = resolvedMods;
      this.resourcePacks = resolvedResourcePacks;
      this.shaderPackSpec = shaderPackSpec;
      this.username = opts.username ?? "SpyglassCam";
      this.profile = profile;
      this.shadersEnabled = shaders;
      this.worldName = opts.worldName ?? "spyglass_test";
      this.worldType = opts.worldType ?? "flat";
      this.worldPath = opts.worldPath ? path19.resolve(opts.worldPath) : void 0;
      if (this.worldPath) {
        await fsp16.access(this.worldPath);
      }
      this.lensModJarOverride = opts.lensModJar;
      this.instanceNameOverride = opts.instanceName;
      this.windowWidth = opts.width;
      this.windowHeight = opts.height;
      this.windowVisible = opts.visible;
      this.env = await provisionForLoader(loader, { mcVersion });
      const showcaseModJars = [];
      const profileWarnings = [];
      if (shaders) {
        const sm = await provisionShowcaseMods(this.env.paths, mcVersion, clientLoader);
        if (sm.sodiumJar)
          showcaseModJars.push(sm.sodiumJar);
        if (sm.irisJar)
          showcaseModJars.push(sm.irisJar);
        profileWarnings.push(...sm.warnings);
      }
      let resolvedShaderPackPath;
      if (shaderPackSpec) {
        const sp = await resolveShaderPack(this.env.paths, shaderPackSpec, mcVersion);
        resolvedShaderPackPath = sp.path;
      }
      const verTag = mcVersion === DEFAULT_MC_VERSION ? "" : `-${mcVersion}`;
      const instancePrefix = `${opts.instanceName ?? (profile === "showcase" ? "showcase" : "mcp")}${verTag}`;
      const background = opts.visible !== void 0 ? !opts.visible : void 0;
      const requestedExtraPlayers = (opts.players ?? []).map((p) => ExtraPlayerConfigSchema.parse(p));
      const useDedicatedServer = loader === "paper" || opts.mode === "server" || requestedExtraPlayers.length > 0;
      this.serverMode = useDedicatedServer ? "server" : "singleplayer";
      this.resolvedLensJarPath = lensJar;
      this.resolvedShowcaseModJars = showcaseModJars;
      this.resolvedShaderPackPath = resolvedShaderPackPath;
      this.activeInstancePrefix = instancePrefix;
      try {
        if (useDedicatedServer) {
          if (loader === "paper") {
            this.server = await ManagedPaperServer.create({
              java: this.env.java,
              paperJar: this.env.paper.jarPath,
              workDir: path19.join(this.env.paths.instancesDir, `${instancePrefix}-paper`),
              pluginJars: resolvedPlugins,
              resetWorld: opts.resetWorld,
              worldPath: this.worldPath
            });
          } else if (loader === "fabric") {
            const fabricSrv = await provisionFabricServer(this.env.paths, this.env.fabric);
            this.server = await ManagedModServer.create({
              java: this.env.java,
              serverRuntime: fabricSrv,
              workDir: path19.join(this.env.paths.instancesDir, `${instancePrefix}-fabric-server`),
              modJars: resolvedMods,
              resetWorld: opts.resetWorld,
              worldType: this.worldType,
              worldPath: this.worldPath
            });
          } else {
            const nfSrv = await provisionNeoForgeServer(this.env.paths, this.env.java, this.env.neoforge);
            this.server = await ManagedModServer.create({
              java: this.env.java,
              serverRuntime: nfSrv,
              workDir: path19.join(this.env.paths.instancesDir, `${instancePrefix}-neoforge-server`),
              modJars: resolvedMods,
              resetWorld: opts.resetWorld,
              worldType: this.worldType,
              worldPath: this.worldPath
            });
          }
          this.client = await ManagedMinecraftClient.create({
            paths: this.env.paths,
            java: this.env.java,
            minecraft: this.env.minecraft,
            loader: clientLoader,
            fabric: this.env.fabric,
            neoforge: this.env.neoforge,
            lensModJar: lensJar,
            extraModJars: loader === "paper" ? showcaseModJars : [...resolvedMods, ...showcaseModJars],
            resourcePacks: resolvedResourcePacks,
            shaderPack: resolvedShaderPackPath,
            width: opts.width,
            height: opts.height,
            background,
            username: this.username,
            instanceName: `${instancePrefix}-${clientLoader}-client`
          });
          const [serverStart] = await Promise.all([this.server.start(), this.client.start(9e4)]);
          const conn = await this.client.rpc.call("connect", { host: "127.0.0.1", port: this.server.port, timeoutMs: 3e4 }, 35e3);
          if (opts.opPlayer !== false) {
            this.server.sendCommand(`op ${this.username}`);
          }
          await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25e3 }, 3e4);
          await this.applyInitialAppearance(opts);
          if (requestedExtraPlayers.length > 0) {
            await Promise.all(requestedExtraPlayers.map((p) => this.addPlayerInternal(p)));
          }
          return {
            status: "ready",
            loader,
            mode: "server",
            mcVersion,
            profile,
            shadersEnabled: shaders && showcaseModJars.length > 0,
            profileWarnings,
            serverAddress: this.server.address,
            startupSeconds: serverStart.startupSeconds ?? null,
            playerName: conn.playerName,
            players: [
              { id: "main", username: this.username, op: opts.opPlayer !== false },
              ...Array.from(this.extraPlayers.values()).map((ep) => ({
                id: ep.id,
                username: ep.username,
                op: ep.op
              }))
            ],
            pluginJars: resolvedPlugins,
            modJars: resolvedMods,
            serverErrors: this.server.capturedErrors
          };
        }
        const tStart = Date.now();
        this.client = await ManagedMinecraftClient.create({
          paths: this.env.paths,
          java: this.env.java,
          minecraft: this.env.minecraft,
          loader: clientLoader,
          fabric: this.env.fabric,
          neoforge: this.env.neoforge,
          lensModJar: lensJar,
          extraModJars: [...resolvedMods, ...showcaseModJars],
          resourcePacks: resolvedResourcePacks,
          shaderPack: resolvedShaderPackPath,
          width: opts.width,
          height: opts.height,
          background,
          username: this.username,
          instanceName: `${instancePrefix}-${clientLoader}`
        });
        if (this.worldPath) {
          const destSave = path19.join(this.client.gameDir, "saves", this.worldName);
          await fsp16.mkdir(path19.dirname(destSave), { recursive: true });
          await fsp16.rm(destSave, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
          await fsp16.cp(this.worldPath, destSave, { recursive: true, force: true });
          await fsp16.rm(path19.join(destSave, "session.lock"), { force: true }).catch(() => {
          });
        }
        await this.client.start(9e4);
        const sp = await this.client.rpc.call("open_singleplayer", {
          worldName: this.worldName,
          flat: this.worldType !== "normal",
          reset: this.worldPath ? false : opts.resetWorld ?? true,
          timeoutMs: 6e4
        }, 65e3);
        await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25e3 }, 3e4);
        await this.applyInitialAppearance(opts);
        return {
          status: "ready",
          loader,
          mode: "singleplayer",
          mcVersion,
          profile,
          shadersEnabled: shaders && showcaseModJars.length > 0,
          profileWarnings,
          serverAddress: null,
          worldName: sp.worldName,
          startupSeconds: Number(((Date.now() - tStart) / 1e3).toFixed(2)),
          playerName: sp.playerName,
          players: [{ id: "main", username: this.username, op: true }],
          pluginJars: [],
          modJars: resolvedMods,
          serverErrors: this.client.capturedErrors
        };
      } catch (err) {
        await this.stop();
        throw err;
      }
    });
  }
  async deploy(opts) {
    return this.withActivity(async () => {
      if (!this.client || !this.client.running) {
        throw new Error("No active Spyglass session. Call spyglass_session(action='start') first.");
      }
      if (this.loader !== "paper") {
        const nextMods = opts.modJars ? opts.modJars.map((m) => path19.resolve(m)) : this.modJars;
        const res = await this.start({
          loader: this.loader,
          modJars: nextMods,
          mcVersion: this.mcVersion,
          lensModJar: this.lensModJarOverride,
          resetWorld: opts.resetWorld ?? true,
          worldName: this.worldName,
          worldType: this.worldType,
          username: this.username,
          instanceName: this.instanceNameOverride,
          profile: this.profile,
          shaders: this.shadersEnabled,
          resourcePacks: this.resourcePacks,
          shaderPack: this.shaderPackSpec,
          width: this.windowWidth,
          height: this.windowHeight,
          visible: this.windowVisible
        });
        return { ...res, status: "reloaded" };
      }
      if (!this.server) {
        throw new Error("No active Paper server in session. Call spyglass_session(action='start') first.");
      }
      const nextPlugins = opts.pluginJars ? opts.pluginJars.map((p) => path19.resolve(p)) : this.pluginJars;
      for (const p of nextPlugins) {
        await fsp16.access(p);
      }
      this.pluginJars = nextPlugins;
      await this.client.rpc.call("disconnect", {});
      const restartInfo = await this.server.restart(nextPlugins);
      const conn = await this.client.rpc.call("connect", { host: "127.0.0.1", port: this.server.port, timeoutMs: 3e4 }, 35e3);
      if (opts.opPlayer !== false) {
        this.server.sendCommand(`op ${this.username}`);
      }
      await this.client.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 2e4 }, 25e3);
      return {
        status: "reloaded",
        loader: this.loader,
        mcVersion: this.mcVersion,
        profile: this.profile,
        serverAddress: this.server.address,
        startupSeconds: restartInfo.startupSeconds ?? null,
        playerName: conn.playerName,
        pluginJars: nextPlugins,
        modJars: [],
        serverErrors: this.server.capturedErrors
      };
    });
  }
  async inspect(actor) {
    return this.withActivity(async () => {
      const { client } = this.resolveActorClient(actor);
      const state = await client.rpc.call("get_state", {});
      const serverErrors = this.getCapturedErrors();
      const lintFindings = lintClientState(state, serverErrors);
      return { state, serverErrors, lintFindings };
    });
  }
  async addPlayer(rawCfg) {
    return this.withActivity(async () => {
      this.assertReady();
      const cfg = ExtraPlayerConfigSchema.parse(rawCfg);
      return this.addPlayerInternal(cfg);
    });
  }
  async removePlayer(id) {
    return this.withActivity(async () => {
      const key = id.trim().toLowerCase();
      const handle = this.extraPlayers.get(key);
      if (!handle) {
        return { removed: false };
      }
      this.extraPlayers.delete(key);
      await handle.client.stop();
      return { removed: true };
    });
  }
  async addPlayerInternal(cfg) {
    if (this.serverMode !== "server" || !this.server || !this.env || !this.resolvedLensJarPath) {
      throw new Error("Extra multi-POV players require a dedicated server session (loader='paper', or loader='fabric'/'neoforge' with mode='server' or players=[...]).");
    }
    const key = cfg.id.trim().toLowerCase();
    if (key === "main" || key === "self") {
      throw new Error(`Extra player id "${cfg.id}" is reserved for the main client.`);
    }
    const existing = this.extraPlayers.get(key);
    if (existing) {
      await existing.client.stop();
      this.extraPlayers.delete(key);
    }
    const clientLoader = this.loader === "neoforge" ? "neoforge" : "fabric";
    const safeId = key.replace(/[^a-z0-9._-]/g, "_");
    const background = this.windowVisible !== void 0 ? !this.windowVisible : void 0;
    const extraClient = await ManagedMinecraftClient.create({
      paths: this.env.paths,
      java: this.env.java,
      minecraft: this.env.minecraft,
      loader: clientLoader,
      fabric: this.env.fabric,
      neoforge: this.env.neoforge,
      lensModJar: this.resolvedLensJarPath,
      extraModJars: this.loader === "paper" ? this.resolvedShowcaseModJars : [...this.modJars, ...this.resolvedShowcaseModJars],
      resourcePacks: this.resourcePacks,
      shaderPack: this.resolvedShaderPackPath,
      width: cfg.width ?? this.windowWidth,
      height: cfg.height ?? this.windowHeight,
      background,
      username: cfg.username,
      instanceName: `${this.activeInstancePrefix}-player-${safeId}`
    });
    try {
      await extraClient.start(9e4);
      await extraClient.rpc.call("connect", { host: "127.0.0.1", port: this.server.port, timeoutMs: 3e4 }, 35e3);
      if (cfg.op) {
        this.server.sendCommand(`op ${cfg.username}`);
      }
      await extraClient.rpc.call("wait_ready", { settleFrames: 4, timeoutMs: 25e3 }, 3e4);
      this.extraPlayers.set(key, {
        id: cfg.id,
        username: cfg.username,
        client: extraClient,
        op: cfg.op
      });
      await this.replayVisualStateToClient(extraClient);
      if (cfg.skin) {
        const resolved = await resolveSkinSpec(cfg.skin, {
          model: cfg.skinModel,
          cape: cfg.cape,
          paths: this.env.paths
        });
        const entry = {
          pngBase64: resolved.pngBase64,
          model: resolved.model,
          capeBase64: resolved.capeBase64,
          displayName: cfg.displayName,
          showNameTag: cfg.showNameTag
        };
        this.syncedSkins.set(cfg.username.toLowerCase(), entry);
        await this.broadcastRpc("set_skin", {
          target: cfg.username,
          ...entry
        });
      } else if (cfg.displayName !== void 0 || cfg.showNameTag !== void 0) {
        const entry = {
          displayName: cfg.displayName,
          showNameTag: cfg.showNameTag
        };
        this.syncedNames.set(cfg.username.toLowerCase(), entry);
        await this.broadcastRpc("set_name", {
          target: cfg.username,
          ...entry
        });
      }
      return { id: cfg.id, username: cfg.username, op: cfg.op };
    } catch (err) {
      await extraClient.stop();
      this.extraPlayers.delete(key);
      throw err;
    }
  }
  async replayVisualStateToClient(client) {
    for (const [target, skin] of this.syncedSkins.entries()) {
      await client.rpc.call("set_skin", { target, ...skin });
    }
    for (const [target, name] of this.syncedNames.entries()) {
      await client.rpc.call("set_name", { target, ...name });
    }
    for (const npcPayload of this.syncedNpcs.values()) {
      await client.rpc.call("spawn_npc", npcPayload);
    }
    for (const [target, rigPayload] of this.syncedRigs.entries()) {
      await client.rpc.call("set_rig", { target, ...rigPayload });
    }
  }
  async runActions(rawActions, options) {
    return this.withActivity(() => this.runActionsInner(rawActions, options));
  }
  async runActionsInner(rawActions, options) {
    this.assertReady();
    const client = this.client;
    const outDir = path19.resolve(options?.outputDir ?? ".spyglass/output");
    await fsp16.mkdir(outDir, { recursive: true });
    const preState = await client.rpc.call("get_state", {});
    const chatStartIndex = options?.chatStartIndex ?? preState.recentChat.length;
    const errorOffset = this.getCapturedErrors().length;
    const captures = [];
    const clips = [];
    const extraFindings = [];
    let stepsExecuted = 0;
    for (const raw of rawActions) {
      const action = RunActionSchema.parse(raw);
      stepsExecuted++;
      switch (action.type) {
        case "record_orbit": {
          const clip = await this.executeRecordOrbit(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_path": {
          const clip = await this.executeRecordPath(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_clip": {
          const clip = await this.executeRecordClip(action, outDir);
          clips.push(clip);
          break;
        }
        case "record_multicam": {
          const multiClips = await this.executeRecordMulticam(action, outDir);
          clips.push(...multiClips);
          break;
        }
        case "compose_video": {
          const clip = await this.executeComposeVideo(action, clips, outDir);
          clips.push(clip);
          break;
        }
        case "compare_card": {
          const artifact = await this.executeCompareCard(action, captures, outDir);
          captures.push(artifact);
          break;
        }
        case "capture": {
          const artifact = await this.executeCapture(action, outDir);
          captures.push(artifact);
          if (artifact.missingTextureDetected) {
            extraFindings.push({
              code: "MISSING_TEXTURE",
              severity: "error",
              surface: `capture:${artifact.name}`,
              message: `Detected missing-texture (magenta/black checkerboard) pixels in "${artifact.name}"`,
              sample: artifact.path
            });
          }
          break;
        }
        case "parallel": {
          await this.executeChoreographyStep(action);
          break;
        }
        default:
          await this.executeInteractiveStep(action);
          break;
      }
    }
    const state = await client.rpc.call("get_state", {});
    const serverErrors = this.getCapturedErrors().slice(errorOffset);
    const lintFindings = [
      ...lintClientState(state, serverErrors, { chatStartIndex }),
      ...extraFindings
    ];
    return { captures, clips, state, serverErrors, lintFindings, stepsExecuted };
  }
  async executeChoreographyStep(step, defaultActor) {
    if (step.type === "parallel") {
      await Promise.all(step.tracks.map(async (track) => {
        if (track.delayMs > 0) {
          await new Promise((r) => setTimeout(r, track.delayMs));
        }
        for (const sub of track.steps) {
          await this.executeInteractiveStep(sub, track.actor ?? defaultActor);
        }
      }));
      return;
    }
    await this.executeInteractiveStep(step, defaultActor);
  }
  async executeInteractiveStep(action, defaultActor) {
    const stepActor = "actor" in action ? action.actor ?? defaultActor : defaultActor;
    const getClient = () => this.resolveActorClient(stepActor).client;
    switch (action.type) {
      case "command":
        await getClient().rpc.call("send_command", { command: action.command });
        break;
      case "console":
        await this.sendServerCommand(action.command);
        break;
      case "wait":
        await new Promise((r) => setTimeout(r, action.ms));
        break;
      case "wait_ready":
        await getClient().rpc.call("wait_ready", {
          settleFrames: action.settleFrames ?? 3,
          timeoutMs: action.timeoutMs ?? 2e4
        }, (action.timeoutMs ?? 2e4) + 5e3);
        break;
      case "wait_for":
        await getClient().rpc.waitForEvent(action.event, action.timeoutMs, (ev) => {
          if (!action.contains)
            return true;
          return JSON.stringify(ev.payload).toLowerCase().includes(action.contains.toLowerCase());
        });
        break;
      case "click_slot":
        await getClient().rpc.call("click_slot", { slot: action.slot, button: action.button });
        break;
      case "hover_slot":
        await getClient().rpc.call("hover_slot", {
          slot: action.slot,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt
        });
        break;
      case "clear_hover":
        await getClient().rpc.call("clear_hover", {});
        break;
      case "close_screen":
        await getClient().rpc.call("close_screen", {});
        break;
      case "use_item":
        await getClient().rpc.call("use_item", { hand: action.hand, slot: action.slot });
        break;
      case "interact_block":
        await getClient().rpc.call("interact_block", {
          x: action.x,
          y: action.y,
          z: action.z,
          face: action.face,
          hand: action.hand,
          slot: action.slot
        });
        break;
      case "click_widget":
        await getClient().rpc.call("click_widget", {
          index: action.index,
          label: action.label,
          x: action.x,
          y: action.y,
          button: action.button
        });
        break;
      case "type_text":
        await getClient().rpc.call("type_text", {
          text: action.text,
          widgetIndex: action.widgetIndex,
          widgetLabel: action.widgetLabel,
          clearFirst: action.clearFirst,
          submit: action.submit
        });
        break;
      case "press_key":
        await getClient().rpc.call("press_key", {
          key: action.key,
          shift: action.shift,
          ctrl: action.ctrl,
          alt: action.alt
        });
        break;
      case "clear_chat":
        await getClient().rpc.call("clear_chat", {});
        break;
      case "camera":
        await getClient().rpc.call("set_camera", {
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          roll: action.roll,
          fov: action.fov,
          hideHand: action.hideHand
        });
        break;
      case "follow_camera": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        await getClient().rpc.call("follow_camera", {
          target: canonicalTarget,
          mode: action.mode,
          offset: action.offset,
          distance: action.distance,
          heightOffset: action.heightOffset,
          shoulderOffset: action.shoulderOffset,
          orbitSpeedDegPerSec: action.orbitSpeedDegPerSec,
          startAngleDeg: action.startAngleDeg,
          lookAtOffset: action.lookAtOffset,
          smoothing: action.smoothing,
          fov: action.fov,
          roll: action.roll,
          hideHand: action.hideHand
        });
        break;
      }
      case "frame_box": {
        const pose = computeFramedPose({
          min: action.min,
          max: action.max,
          angle: action.angle,
          fov: action.fov,
          padding: action.padding
        });
        await getClient().rpc.call("set_camera", { ...pose, hideHand: true });
        break;
      }
      case "frame_display": {
        const client = getClient();
        const st = await client.rpc.call("get_state", {});
        const target = st.nearbyDisplays.find((d) => action.contains ? (d.text ?? "").toLowerCase().includes(action.contains.toLowerCase()) : true);
        if (!target) {
          throw new Error(`frame_display: no nearby display entity found${action.contains ? ` matching "${action.contains}"` : ""}`);
        }
        const r = action.boxRadius;
        const pose = computeFramedPose({
          min: { x: target.x - r, y: target.y - r * 0.6, z: target.z - r },
          max: { x: target.x + r, y: target.y + r * 0.9, z: target.z + r },
          angle: action.angle,
          fov: action.fov,
          padding: action.padding
        });
        await client.rpc.call("set_camera", { ...pose, hideHand: true });
        break;
      }
      case "reset_camera":
        await getClient().rpc.call("reset_camera", {});
        break;
      case "build_studio": {
        for (const cmd of buildStudioCommands(action.preset, action.center)) {
          await this.sendServerCommand(cmd);
        }
        await new Promise((r) => setTimeout(r, 350));
        break;
      }
      case "set_skin": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const resolved = await resolveSkinSpec(action.skin, {
          model: action.model,
          cape: action.cape,
          paths: this.env?.paths ?? getSpyglassPaths()
        });
        const entry = {
          pngBase64: resolved.pngBase64,
          model: resolved.model,
          capeBase64: resolved.capeBase64,
          displayName: action.displayName,
          showNameTag: action.showNameTag
        };
        this.syncedSkins.set(canonicalTarget.toLowerCase(), entry);
        await this.broadcastRpc("set_skin", { target: canonicalTarget, ...entry });
        break;
      }
      case "clear_skin": {
        const canonicalTarget = action.target ? this.resolveCanonicalTarget(action.target, stepActor) : void 0;
        if (canonicalTarget) {
          this.syncedSkins.delete(canonicalTarget.toLowerCase());
          this.syncedNames.delete(canonicalTarget.toLowerCase());
        } else {
          this.syncedSkins.clear();
          this.syncedNames.clear();
        }
        await this.broadcastRpc("clear_skin", { target: canonicalTarget });
        break;
      }
      case "set_name": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const entry = {
          displayName: action.displayName,
          showNameTag: action.showNameTag
        };
        this.syncedNames.set(canonicalTarget.toLowerCase(), entry);
        await this.broadcastRpc("set_name", { target: canonicalTarget, ...entry });
        break;
      }
      case "spawn_npc": {
        const resolved = action.skin ? await resolveSkinSpec(action.skin, {
          model: action.skinModel,
          cape: action.cape,
          paths: this.env?.paths ?? getSpyglassPaths()
        }) : void 0;
        const payload = {
          id: action.id,
          name: action.name,
          showNameTag: action.showNameTag,
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          headYaw: action.headYaw,
          pose: action.pose,
          pngBase64: resolved?.pngBase64,
          model: resolved?.model ?? action.skinModel ?? "classic",
          capeBase64: resolved?.capeBase64,
          equipment: action.equipment,
          rig: action.rig
        };
        this.syncedNpcs.set(action.id.trim().toLowerCase(), payload);
        await this.broadcastRpc("spawn_npc", payload);
        break;
      }
      case "update_npc": {
        const key = action.id.trim().toLowerCase();
        const existing = this.syncedNpcs.get(key);
        if (existing) {
          if (action.x !== void 0)
            existing.x = action.x;
          if (action.y !== void 0)
            existing.y = action.y;
          if (action.z !== void 0)
            existing.z = action.z;
          if (action.yaw !== void 0)
            existing.yaw = action.yaw;
          if (action.pitch !== void 0)
            existing.pitch = action.pitch;
          if (action.pose !== void 0)
            existing.pose = action.pose;
          if (action.name !== void 0)
            existing.name = action.name;
          if (action.showNameTag !== void 0)
            existing.showNameTag = action.showNameTag;
          if (action.equipment !== void 0)
            existing.equipment = action.equipment;
        }
        await this.broadcastRpc("update_npc", {
          id: action.id,
          x: action.x,
          y: action.y,
          z: action.z,
          yaw: action.yaw,
          pitch: action.pitch,
          headYaw: action.headYaw,
          lookAt: action.lookAt,
          durationMs: action.durationMs,
          easing: action.easing,
          sprint: action.sprint,
          pose: action.pose,
          name: action.name,
          showNameTag: action.showNameTag,
          equipment: action.equipment,
          swingArm: action.swingArm
        });
        if (action.wait && action.durationMs > 0) {
          await new Promise((r) => setTimeout(r, action.durationMs));
        }
        break;
      }
      case "remove_npc": {
        if (action.id) {
          this.syncedNpcs.delete(action.id.trim().toLowerCase());
        } else {
          this.syncedNpcs.clear();
        }
        await this.broadcastRpc("remove_npc", { id: action.id });
        break;
      }
      case "rig": {
        const canonicalTarget = this.resolveCanonicalTarget(action.target, stepActor);
        const rigBody = {
          preset: action.preset,
          mode: action.mode,
          durationMs: action.durationMs,
          easing: action.easing,
          loop: action.loop,
          bones: action.bones,
          keyframes: action.keyframes
        };
        this.syncedRigs.set(canonicalTarget.toLowerCase(), rigBody);
        await this.broadcastRpc("set_rig", { target: canonicalTarget, ...rigBody });
        break;
      }
      case "clear_rig": {
        const canonicalTarget = action.target ? this.resolveCanonicalTarget(action.target, stepActor) : void 0;
        if (canonicalTarget) {
          this.syncedRigs.delete(canonicalTarget.toLowerCase());
        } else {
          this.syncedRigs.clear();
        }
        await this.broadcastRpc("clear_rig", { target: canonicalTarget });
        break;
      }
      case "move_to": {
        const client = getClient();
        const lookAtEntity = action.lookAtEntity ? this.resolveCanonicalTarget(action.lookAtEntity, stepActor) : void 0;
        await client.rpc.call("player_control", {
          moveTo: { x: action.x, y: action.y, z: action.z },
          sprint: action.sprint,
          sneak: action.sneak,
          autoJump: action.autoJump,
          lookAt: action.lookAt,
          lookAtEntity,
          stopDistance: action.stopDistance,
          timeoutMs: action.timeoutMs,
          wait: action.wait
        }, action.wait ? action.timeoutMs + 5e3 : 15e3);
        break;
      }
      case "player_input": {
        const client = getClient();
        const lookAtEntity = action.lookAtEntity ? this.resolveCanonicalTarget(action.lookAtEntity, stepActor) : void 0;
        await client.rpc.call("player_control", {
          forward: action.forward,
          strafe: action.strafe,
          sprint: action.sprint,
          sneak: action.sneak,
          jump: action.jump,
          yaw: action.yaw,
          pitch: action.pitch,
          lookAt: action.lookAt,
          lookAtEntity,
          durationMs: action.durationMs,
          stop: action.stop,
          wait: action.wait
        }, action.wait && action.durationMs ? action.durationMs + 5e3 : 15e3);
        break;
      }
      case "look_at": {
        const client = getClient();
        const lookAt = action.x !== void 0 && action.y !== void 0 && action.z !== void 0 ? { x: action.x, y: action.y, z: action.z } : void 0;
        const lookAtEntity = action.target ? this.resolveCanonicalTarget(action.target, stepActor) : void 0;
        await client.rpc.call("player_control", { lookAt, lookAtEntity });
        break;
      }
      case "swing_hand":
        await getClient().rpc.call("player_control", { swingHand: action.hand });
        break;
      case "chat":
        await getClient().rpc.call("player_control", { chat: action.message });
        break;
      case "add_player": {
        const { type: _t, ...cfg } = action;
        await this.addPlayerInternal(cfg);
        break;
      }
      case "remove_player":
        await this.removePlayer(action.id);
        break;
      case "spawn_particle": {
        const payload = {
          particle: action.particle,
          x: action.x,
          y: action.y,
          z: action.z,
          count: action.count,
          spreadX: action.spreadX,
          spreadY: action.spreadY,
          spreadZ: action.spreadZ,
          speed: action.speed,
          color: action.color,
          scale: action.scale
        };
        if (stepActor) {
          await getClient().rpc.call("spawn_particle", payload);
        } else {
          await this.broadcastRpc("spawn_particle", payload);
        }
        break;
      }
      case "play_sound": {
        const payload = {
          sound: action.sound,
          x: action.x,
          y: action.y,
          z: action.z,
          volume: action.volume,
          pitch: action.pitch
        };
        if (stepActor) {
          await getClient().rpc.call("play_sound", payload);
        } else {
          await this.broadcastRpc("play_sound", payload);
        }
        break;
      }
      case "load_structure": {
        const srcPath = path19.resolve(action.path);
        await fsp16.access(srcPath);
        const rawName = action.name ?? path19.basename(srcPath, path19.extname(srcPath));
        const safeName = rawName.toLowerCase().replace(/[^a-z0-9_/-]/g, "_");
        const worldDir = this.getActiveWorldDir();
        const destPath = path19.join(worldDir, "generated", "spyglass", "structures", `${safeName}.nbt`);
        await fsp16.mkdir(path19.dirname(destPath), { recursive: true });
        await fsp16.copyFile(srcPath, destPath);
        await this.sendServerCommand(`place template spyglass:${safeName} ${action.x} ${action.y} ${action.z} ${action.rotation} ${action.mirror}`);
        await new Promise((r) => setTimeout(r, 350));
        break;
      }
    }
  }
  async applyInitialAppearance(opts) {
    if (!this.client)
      return;
    if (opts.skin) {
      const resolved = await resolveSkinSpec(opts.skin, {
        model: opts.skinModel,
        cape: opts.cape,
        paths: this.env?.paths ?? getSpyglassPaths()
      });
      const entry = {
        pngBase64: resolved.pngBase64,
        model: resolved.model,
        capeBase64: resolved.capeBase64,
        displayName: opts.displayName,
        showNameTag: opts.showNameTag
      };
      this.syncedSkins.set(this.username.toLowerCase(), entry);
      await this.broadcastRpc("set_skin", {
        target: this.username,
        ...entry
      });
    } else if (opts.displayName !== void 0 || opts.showNameTag !== void 0) {
      const entry = {
        displayName: opts.displayName,
        showNameTag: opts.showNameTag
      };
      this.syncedNames.set(this.username.toLowerCase(), entry);
      await this.broadcastRpc("set_name", {
        target: this.username,
        ...entry
      });
    }
  }
  async executeRecordPath(action, outDir) {
    const client = this.resolveActorClient(action.actor).client;
    let lookAt = action.lookAt;
    if (!lookAt && action.targetDisplay) {
      const st = await client.rpc.call("get_state", {});
      const disp = st.nearbyDisplays.find((d) => (d.text ?? "").toLowerCase().includes(action.targetDisplay.toLowerCase()));
      if (disp) {
        lookAt = { x: disp.x, y: disp.y, z: disp.z };
      }
    }
    const poses = computeCameraPath({
      keyframes: action.keyframes,
      lookAt,
      frames: action.frames,
      fov: action.fov,
      easing: action.easing,
      interpolation: action.interpolation,
      closed: action.closed
    });
    const total = poses.length;
    const rpcPoses = poses.map((pose, i) => {
      let timeTick;
      if (action.timeSweep) {
        const t = total > 1 ? i / (total - 1) : 0;
        timeTick = Math.round(action.timeSweep.startTick + (action.timeSweep.endTick - action.timeSweep.startTick) * t);
      }
      return {
        x: pose.x,
        y: pose.y,
        z: pose.z,
        yaw: pose.yaw,
        pitch: pose.pitch,
        roll: pose.roll ?? 0,
        fov: pose.fov,
        ...timeTick !== void 0 ? { timeTick } : {}
      };
    });
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path19.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    const ffmpegPath = await findFfmpeg() ?? void 0;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_path).");
    }
    const silenceFeedback = this.loader === "paper" && Boolean(action.timeSweep || action.lockSimulation);
    if (silenceFeedback) {
      await this.sendServerCommand("gamerule sendCommandFeedback false");
    }
    try {
      const timeoutMs = Math.max(9e4, total * 800 + 45e3);
      const res = await client.rpc.call("render_path", {
        outputPath: outPath,
        format: action.format,
        fps: action.fps,
        maxWidth: action.maxWidth,
        hideHud: action.hideHud,
        hideHand: true,
        settleFrames: action.settleFrames,
        lockSimulation: action.lockSimulation,
        simulationSpeed: action.simulationSpeed,
        ffmpegPath,
        poses: rpcPoses
      }, timeoutMs);
      return {
        name: action.name,
        path: res.outputPath,
        format: action.format,
        frameCount: res.frameCount,
        fps: res.fps,
        sizeBytes: res.sizeBytes
      };
    } finally {
      if (silenceFeedback) {
        await this.sendServerCommand("gamerule sendCommandFeedback true").catch(() => {
        });
      }
    }
  }
  async executeRecordClip(action, outDir) {
    const client = this.resolveActorClient(action.actor).client;
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path19.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    if (action.mode === "realtime" && action.region === "full") {
      const ffmpegPath = await findFfmpeg() ?? void 0;
      if (!ffmpegPath) {
        throw new Error("ffmpeg not found on PATH (required for record_clip).");
      }
      await client.rpc.call("start_video", {
        outputPath: outPath,
        format: action.format,
        fps: action.fps,
        maxWidth: action.maxWidth,
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        ffmpegPath
      });
      const leadInMs = Math.round(action.leadInFrames / Math.max(1, action.fps) * 1e3);
      const holdEndMs = Math.round(action.holdEndFrames / Math.max(1, action.fps) * 1e3);
      try {
        if (leadInMs > 0) {
          await new Promise((r) => setTimeout(r, leadInMs));
        }
        for (const step of action.actions) {
          await this.executeChoreographyStep(step, action.actor);
        }
        if (holdEndMs > 0) {
          await new Promise((r) => setTimeout(r, holdEndMs));
        }
      } finally {
      }
      const res = await client.rpc.call("stop_video", {}, 9e4);
      return {
        name: action.name,
        path: res.outputPath,
        format: action.format,
        frameCount: res.frameCount,
        fps: res.fps,
        sizeBytes: res.sizeBytes
      };
    }
    const frames = [];
    const frameIntervalMs = Math.max(16, Math.round(1e3 / action.fps));
    const grabFrame = async () => {
      const shot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        region: action.region,
        settleTicks: 1
      });
      let buf = Buffer.from(shot.base64, "base64");
      if (action.region === "gui" && shot.regions?.gui) {
        buf = (await cropRegion(buf, shot.regions.gui, { padding: 16 })).buffer;
      }
      frames.push(buf);
    };
    for (let i = 0; i < action.leadInFrames; i++) {
      await grabFrame();
    }
    for (const step of action.actions) {
      if (step.type === "wait") {
        const samples = Math.max(1, Math.round(step.ms / 1e3 * action.fps));
        for (let i = 0; i < samples; i++) {
          const t0 = Date.now();
          await grabFrame();
          const remain = frameIntervalMs - (Date.now() - t0);
          if (remain > 5) {
            await new Promise((r) => setTimeout(r, remain));
          }
        }
      } else {
        await this.executeChoreographyStep(step, action.actor);
        for (let i = 0; i < action.framesPerStep; i++) {
          await grabFrame();
        }
      }
    }
    for (let i = 0; i < action.holdEndFrames; i++) {
      await grabFrame();
    }
    const encoded = await encodeAnimation(frames, {
      format: action.format,
      fps: action.fps,
      outputPath: outPath,
      maxWidth: action.maxWidth
    });
    return {
      name: action.name,
      path: encoded.outputPath,
      format: encoded.format,
      frameCount: encoded.frameCount,
      fps: encoded.fps,
      sizeBytes: encoded.sizeBytes
    };
  }
  async executeRecordMulticam(action, outDir) {
    const ffmpegPath = await findFfmpeg() ?? void 0;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_multicam).");
    }
    const safeBase = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const resolvedCams = action.cameras.map((cam, idx) => {
      const handle = this.resolveActorClient(cam.actor);
      const label = (cam.name ?? cam.actor ?? `cam${idx + 1}`).replace(/[^a-zA-Z0-9._-]/g, "_");
      const outPath = path19.join(outDir, `${safeBase}_${label}${ext}`);
      return { cam, handle, label, outPath };
    });
    await Promise.all(resolvedCams.map(async ({ cam, handle }) => {
      if (cam.followCamera) {
        const fc = cam.followCamera;
        const canonicalTarget = this.resolveCanonicalTarget(fc.target, cam.actor);
        await handle.client.rpc.call("follow_camera", {
          ...fc,
          target: canonicalTarget
        });
      } else if (cam.camera) {
        await handle.client.rpc.call("set_camera", {
          x: cam.camera.x,
          y: cam.camera.y,
          z: cam.camera.z,
          yaw: cam.camera.yaw,
          pitch: cam.camera.pitch,
          roll: cam.camera.roll,
          fov: cam.camera.fov,
          hideHand: cam.hideHand
        });
      }
    }));
    await Promise.all(resolvedCams.map(({ cam, handle, outPath }) => handle.client.rpc.call("start_video", {
      outputPath: outPath,
      format: action.format,
      fps: action.fps,
      maxWidth: action.maxWidth,
      hideHud: cam.hideHud,
      hideHand: cam.hideHand,
      ffmpegPath
    })));
    let runErr;
    try {
      if (action.leadInMs > 0) {
        await new Promise((r) => setTimeout(r, action.leadInMs));
      }
      for (const step of action.actions) {
        await this.executeChoreographyStep(step);
      }
      if (action.holdEndMs > 0) {
        await new Promise((r) => setTimeout(r, action.holdEndMs));
      }
    } catch (err) {
      runErr = err;
    }
    const stopResults = await Promise.all(resolvedCams.map(async ({ handle, label }) => {
      const res = await handle.client.rpc.call("stop_video", {}, 9e4);
      return { label, actor: handle.id, username: handle.username, res };
    }));
    if (runErr) {
      throw runErr;
    }
    const recordedClips = stopResults.map(({ label, res }) => ({
      name: `${action.name}_${label}`,
      path: res.outputPath,
      format: action.format,
      frameCount: res.frameCount,
      fps: res.fps,
      sizeBytes: res.sizeBytes
    }));
    if (action.autoCut && action.autoCut.enabled !== false) {
      const ac = action.autoCut;
      const findCamClip = (ref) => {
        const norm = ref.trim().toLowerCase();
        const found = stopResults.find((r) => r.label.toLowerCase() === norm || r.actor.toLowerCase() === norm || r.username.toLowerCase() === norm);
        if (!found) {
          throw new Error(`record_multicam autoCut: unknown camera "${ref}". Available: ${stopResults.map((r) => r.label).join(", ")}`);
        }
        return found;
      };
      const minDurationSec = Math.min(...stopResults.map((r) => Math.max(0.2, r.res.frameCount / Math.max(1, r.res.fps))));
      const segments = [];
      if (ac.cuts && ac.cuts.length > 0) {
        for (const cut of ac.cuts) {
          const camClip = findCamClip(cut.camera);
          const maxSec = Math.max(0.2, camClip.res.frameCount / Math.max(1, camClip.res.fps));
          const startSec = Math.min(cut.startSec, Math.max(0, maxSec - 0.1));
          const endSec = Math.min(cut.endSec, maxSec);
          if (endSec > startSec + 0.05) {
            segments.push({
              inputPath: camClip.res.outputPath,
              title: cut.title,
              subtitle: cut.subtitle,
              badge: cut.badge,
              trimStartSec: startSec,
              trimEndSec: endSec,
              transition: cut.transition ?? ac.transition,
              transitionDurationSec: cut.transitionDurationSec ?? ac.transitionDurationSec
            });
          }
        }
      } else {
        let cursor = 0;
        let idx = 0;
        while (cursor < minDurationSec - 0.15) {
          const next = Math.min(minDurationSec, cursor + ac.switchEverySec);
          const camClip = stopResults[idx % stopResults.length];
          segments.push({
            inputPath: camClip.res.outputPath,
            trimStartSec: cursor,
            trimEndSec: next,
            transition: ac.transition,
            transitionDurationSec: ac.transitionDurationSec
          });
          cursor = next;
          idx += 1;
        }
      }
      if (segments.length > 0) {
        const outFormat = ac.format ?? action.format;
        const outExt = `.${outFormat}`;
        const editedPath = path19.join(outDir, safeBase.endsWith(outExt) ? safeBase : `${safeBase}${outExt}`);
        const composed = await composeVideo({
          segments,
          outputPath: editedPath,
          format: outFormat,
          width: ac.width ?? action.maxWidth,
          height: ac.height ?? Math.round(action.maxWidth * 9 / 16),
          fps: action.fps,
          transition: ac.transition,
          transitionDurationSec: ac.transitionDurationSec,
          intro: ac.intro,
          outro: ac.outro,
          audioPath: ac.audioPath ? path19.resolve(ac.audioPath) : void 0,
          audioVolume: ac.audioVolume,
          audioFadeSec: ac.audioFadeSec
        });
        recordedClips.push({
          name: action.name,
          path: composed.outputPath,
          format: composed.format,
          frameCount: Math.round(composed.durationSec * composed.fps),
          fps: composed.fps,
          sizeBytes: composed.sizeBytes
        });
      }
    }
    return recordedClips;
  }
  async executeComposeVideo(action, clips, outDir) {
    const resolveClipPath = (ref) => {
      const fromBatch = clips.find((c) => c.name === ref);
      if (fromBatch)
        return fromBatch.path;
      const candidates = [
        path19.resolve(ref),
        path19.resolve(outDir, ref),
        path19.resolve(outDir, `${ref}.mp4`),
        path19.resolve(outDir, `${ref}.webp`)
      ];
      for (const c of candidates) {
        if (fs9.existsSync(c))
          return c;
      }
      throw new Error(`compose_video: could not locate clip "${ref}"`);
    };
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path19.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    const res = await composeVideo({
      segments: action.segments.map((s) => ({
        inputPath: resolveClipPath(s.clip),
        title: s.title,
        subtitle: s.subtitle,
        badge: s.badge,
        speed: s.speed,
        trimStartSec: s.trimStartSec,
        trimEndSec: s.trimEndSec,
        transition: s.transition,
        transitionDurationSec: s.transitionDurationSec
      })),
      outputPath: outPath,
      format: action.format,
      width: action.width,
      height: action.height,
      fps: action.fps,
      transition: action.transition,
      transitionDurationSec: action.transitionDurationSec,
      intro: action.intro,
      outro: action.outro,
      audioPath: action.audioPath ? path19.resolve(action.audioPath) : void 0,
      audioVolume: action.audioVolume,
      audioFadeSec: action.audioFadeSec
    });
    return {
      name: action.name,
      path: res.outputPath,
      format: res.format,
      frameCount: Math.round(res.durationSec * res.fps),
      fps: res.fps,
      sizeBytes: res.sizeBytes
    };
  }
  async executeCompareCard(action, captures, outDir) {
    const resolveImageBuffer = async (ref) => {
      const fromBatch = captures.find((c) => c.name === ref);
      if (fromBatch) {
        return Buffer.from(fromBatch.base64, "base64");
      }
      const candidates = [
        path19.resolve(ref),
        path19.resolve(outDir, ref),
        path19.resolve(outDir, `${ref}.png`)
      ];
      for (const candidate of candidates) {
        if (fs9.existsSync(candidate)) {
          return fsp16.readFile(candidate);
        }
      }
      throw new Error(`compare_card: could not find capture or file "${ref}"`);
    };
    const [leftBuf, rightBuf] = await Promise.all([
      resolveImageBuffer(action.left),
      resolveImageBuffer(action.right)
    ]);
    const card = await renderComparisonCard(leftBuf, rightBuf, {
      mode: action.mode,
      splitRatio: action.splitRatio,
      leftLabel: action.leftLabel,
      rightLabel: action.rightLabel,
      title: action.title,
      subtitle: action.subtitle,
      backdrop: action.backdrop,
      padding: action.padding,
      maxWidth: action.maxWidth
    });
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const baseName = safeName.endsWith(".png") ? safeName.slice(0, -4) : safeName;
    const outPath = path19.join(outDir, `${baseName}.png`);
    await fsp16.writeFile(outPath, card.buffer);
    return {
      name: action.name,
      path: outPath,
      width: card.width,
      height: card.height,
      base64: card.buffer.toString("base64"),
      region: `compare_${card.mode}`,
      missingTextureDetected: false
    };
  }
  async executeRecordOrbit(action, outDir) {
    const client = this.resolveActorClient(action.actor).client;
    let center = action.center;
    if (!center) {
      const st = await client.rpc.call("get_state", {});
      const disp = st.nearbyDisplays.find((d) => action.targetDisplay ? (d.text ?? "").toLowerCase().includes(action.targetDisplay.toLowerCase()) : true);
      if (disp) {
        center = { x: disp.x, y: disp.y, z: disp.z };
      } else if (st.player) {
        center = { x: st.player.x, y: st.player.y + 1.2, z: st.player.z };
      } else {
        center = { x: 0, y: -59, z: 3 };
      }
    }
    const poses = computeOrbitPath({
      center,
      radius: action.radius,
      heightOffset: action.heightOffset,
      startAngleDeg: action.startAngleDeg,
      sweepDeg: action.sweepDeg,
      frames: action.frames,
      fov: action.fov
    });
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const ext = `.${action.format}`;
    const outPath = path19.join(outDir, safeName.endsWith(ext) ? safeName : `${safeName}${ext}`);
    const ffmpegPath = await findFfmpeg() ?? void 0;
    if (!ffmpegPath) {
      throw new Error("ffmpeg not found on PATH (required for record_orbit).");
    }
    const timeoutMs = Math.max(9e4, poses.length * 800 + 45e3);
    const res = await client.rpc.call("render_path", {
      outputPath: outPath,
      format: action.format,
      fps: action.fps,
      maxWidth: action.maxWidth,
      hideHud: action.hideHud,
      hideHand: true,
      settleFrames: action.settleFrames,
      lockSimulation: action.lockSimulation,
      simulationSpeed: action.simulationSpeed,
      ffmpegPath,
      poses: poses.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        pitch: p.pitch,
        roll: action.roll,
        fov: p.fov
      }))
    }, timeoutMs);
    return {
      name: action.name,
      path: res.outputPath,
      format: action.format,
      frameCount: res.frameCount,
      fps: res.fps,
      sizeBytes: res.sizeBytes
    };
  }
  async executeCapture(action, outDir) {
    const client = this.resolveActorClient(action.actor).client;
    const safeName = action.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const baseName = safeName.endsWith(".png") ? safeName.slice(0, -4) : safeName;
    const outPath = path19.join(outDir, `${baseName}.png`);
    if (action.hoverSlots && action.hoverSlots.length > 0) {
      const tiles = [];
      await client.rpc.call("clear_hover", {});
      const baseShot = await client.rpc.call("capture", {
        hideHud: action.hideHud,
        hideHand: action.hideHand,
        settleTicks: 2
      });
      const baseBuf = Buffer.from(baseShot.base64, "base64");
      const guiBox = baseShot.regions?.gui;
      const baseImg = guiBox ? (await cropRegion(baseBuf, guiBox, { padding: action.padding ?? 24 })).buffer : baseBuf;
      tiles.push({ label: "Base GUI", image: baseImg });
      for (const slot of action.hoverSlots) {
        const hover = await client.rpc.call("hover_slot", { slot, shift: action.hoverShift });
        const shot2 = await client.rpc.call("capture", {
          hideHud: action.hideHud,
          hideHand: action.hideHand,
          settleTicks: 2
        });
        const rawBuf = Buffer.from(shot2.base64, "base64");
        const tileBuf = rawBuf;
        const shiftSuffix = action.hoverShift ? " [Shift]" : "";
        const label = hover.itemName ? `Slot ${slot}${shiftSuffix} \u2014 ${hover.itemName}` : `Slot ${slot}${shiftSuffix}`;
        tiles.push({ label, image: tileBuf });
      }
      await client.rpc.call("clear_hover", {});
      const sheet = await composeContactSheet(tiles, { columns: 2, maxTileWidth: 720 });
      await fsp16.writeFile(outPath, sheet.buffer);
      const mt2 = action.checkMissingTextures ? await detectMissingTexture(baseImg) : { detected: false };
      return {
        name: action.name,
        path: outPath,
        width: sheet.width,
        height: sheet.height,
        base64: sheet.buffer.toString("base64"),
        region: "contact_sheet",
        hoverSlots: action.hoverSlots,
        missingTextureDetected: mt2.detected
      };
    }
    const shot = await client.rpc.call("capture", {
      hideHud: action.hideHud,
      hideHand: action.hideHand,
      region: action.region,
      settleTicks: 2
    });
    const fullFrameBuf = Buffer.from(shot.base64, "base64");
    let pngBuf = fullFrameBuf;
    let width = shot.width;
    let height = shot.height;
    let cropBox = void 0;
    if (action.region !== "full" && shot.regions?.[action.region]) {
      const cropped = await cropRegion(pngBuf, shot.regions[action.region], {
        padding: action.padding ?? 16
      });
      pngBuf = cropped.buffer;
      width = cropped.width;
      height = cropped.height;
      cropBox = cropped.box;
    }
    await fsp16.writeFile(outPath, pngBuf);
    const mt = action.checkMissingTextures ? await detectMissingTexture(pngBuf) : { detected: false };
    let overlayPath;
    let overlayBase64;
    if (action.overlay === "slot_indices") {
      const state = await client.rpc.call("get_state", {});
      if (state.screen && state.screen.isContainer) {
        const overlayBuf = await renderSlotOverlay(pngBuf, state.screen, {
          guiScale: shot.guiScale ?? state.guiScale ?? 1,
          cropOrigin: normalizeCropOrigin(cropBox)
        });
        overlayPath = path19.join(outDir, `${baseName}.overlay.png`);
        await fsp16.writeFile(overlayPath, overlayBuf);
        overlayBase64 = overlayBuf.toString("base64");
      }
    }
    let cardPath;
    let cardBase64;
    if (action.showcaseCard) {
      const card = await renderShowcaseCard(pngBuf, {
        backdrop: action.showcaseCard.backdrop,
        worldBackdropPng: action.showcaseCard.backdrop === "blurred_world" ? fullFrameBuf : void 0,
        title: action.showcaseCard.title,
        subtitle: action.showcaseCard.subtitle,
        padding: action.showcaseCard.padding
      });
      cardPath = path19.join(outDir, `${baseName}.card.png`);
      await fsp16.writeFile(cardPath, card.buffer);
      cardBase64 = card.buffer.toString("base64");
    }
    return {
      name: action.name,
      path: outPath,
      overlayPath,
      cardPath,
      width,
      height,
      base64: pngBuf.toString("base64"),
      overlayBase64,
      cardBase64,
      region: action.region,
      missingTextureDetected: mt.detected
    };
  }
  forceKillSync() {
    this.clearIdleTimer();
    this.client?.forceKillSync();
    for (const ep of this.extraPlayers.values()) {
      ep.client.forceKillSync();
    }
    this.extraPlayers.clear();
    this.server?.forceKillSync();
    this.client = null;
    this.server = null;
    this.syncedSkins.clear();
    this.syncedNames.clear();
    this.syncedNpcs.clear();
    this.syncedRigs.clear();
  }
  async stop() {
    this.clearIdleTimer();
    const extraStops = Array.from(this.extraPlayers.values()).map((ep) => ep.client.stop());
    this.extraPlayers.clear();
    await Promise.allSettled([this.client?.stop(), ...extraStops, this.server?.stop()]);
    this.client = null;
    this.server = null;
    this.syncedSkins.clear();
    this.syncedNames.clear();
    this.syncedNpcs.clear();
    this.syncedRigs.clear();
  }
  assertReady() {
    if (!this.isActive) {
      throw new Error("Spyglass session is not active. Call spyglass_session(action='start') first.");
    }
  }
};

// packages/mcp/dist/shotfile.js
import fs10 from "node:fs";
import fsp17 from "node:fs/promises";
import path20 from "node:path";
import YAML from "yaml";
import { z as z4 } from "zod";
var SceneAssertSchema = z4.object({
  noServerErrors: z4.boolean().default(true),
  noLeakedMiniMessage: z4.boolean().default(true),
  noUnparsedPlaceholders: z4.boolean().default(true),
  noMissingTextures: z4.boolean().default(true),
  expectLintCodes: z4.array(z4.string()).optional(),
  baseline: z4.object({
    maxDiffPercent: z4.number().min(0).max(100).default(1),
    pixelThreshold: z4.number().int().min(0).max(255).default(12)
  }).optional()
});
var SceneSchema = z4.object({
  name: z4.string().min(1),
  op: z4.boolean().optional(),
  actions: z4.array(RunActionSchema).min(1),
  assert: SceneAssertSchema.optional()
});
var ShotfileSchema = z4.object({
  mcVersion: z4.string().default(DEFAULT_MC_VERSION),
  loader: z4.enum(["paper", "fabric", "neoforge"]).default("paper"),
  mode: z4.enum(["auto", "singleplayer", "server"]).optional(),
  players: z4.array(ExtraPlayerConfigSchema).optional(),
  profile: z4.enum(["verify", "showcase"]).default("verify"),
  shaders: z4.boolean().default(false),
  shaderPack: z4.string().min(1).optional(),
  resourcePacks: z4.array(z4.string()).default([]),
  plugin: z4.string().min(1).optional(),
  extraPlugins: z4.array(z4.string()).default([]),
  mod: z4.string().min(1).optional(),
  mods: z4.array(z4.string()).default([]),
  worldName: z4.string().min(1).default("spyglass_test"),
  worldType: z4.enum(["flat", "normal"]).default("flat"),
  worldPath: z4.string().min(1).optional(),
  width: z4.number().int().min(320).max(3840).optional(),
  height: z4.number().int().min(240).max(2160).optional(),
  username: z4.string().min(1).max(16).optional(),
  skin: z4.string().min(1).optional(),
  skinModel: z4.enum(["classic", "slim"]).optional(),
  cape: z4.string().min(1).optional(),
  displayName: z4.string().optional(),
  showNameTag: z4.boolean().optional(),
  visible: z4.boolean().optional(),
  outputDir: z4.string().default(".spyglass/output"),
  baselinesDir: z4.string().default(".spyglass/baselines"),
  resetWorld: z4.boolean().default(false),
  scenes: z4.array(SceneSchema).min(1)
}).superRefine((cfg, ctx) => {
  if (cfg.loader === "paper" && !cfg.plugin) {
    ctx.addIssue({
      code: z4.ZodIssueCode.custom,
      path: ["plugin"],
      message: 'Shotfile with loader "paper" must specify "plugin".'
    });
  }
});
async function loadShotfile(shotfilePath) {
  const resolvedPath = path20.resolve(shotfilePath);
  const raw = await fsp17.readFile(resolvedPath, "utf8");
  const parsed = YAML.parse(raw);
  const config = ShotfileSchema.parse(parsed);
  return { config, baseDir: path20.dirname(resolvedPath), resolvedPath };
}
async function runShotfile(shotfilePath, options) {
  const tStart = Date.now();
  const { config, baseDir, resolvedPath } = await loadShotfile(shotfilePath);
  const pluginJars = config.loader === "paper" ? [
    ...config.plugin ? [path20.resolve(baseDir, config.plugin)] : [],
    ...config.extraPlugins.map((p) => path20.resolve(baseDir, p))
  ] : [];
  const modJars = config.loader !== "paper" ? [
    ...config.mod ? [path20.resolve(baseDir, config.mod)] : [],
    ...config.mods.map((m) => path20.resolve(baseDir, m))
  ] : [];
  const resourcePacks = config.resourcePacks.map((rp) => path20.resolve(baseDir, rp));
  const shaderPack = config.shaderPack ? config.shaderPack.startsWith("modrinth:") ? config.shaderPack : path20.resolve(baseDir, config.shaderPack) : void 0;
  const outputDir = path20.resolve(baseDir, config.outputDir);
  const baselinesDir = path20.resolve(baseDir, config.baselinesDir);
  const ownedManager = !options?.manager;
  const manager = options?.manager ?? new SpyglassSessionManager();
  try {
    if (!manager.isActive || manager.activeLoader !== config.loader) {
      await manager.start({
        loader: config.loader,
        mode: config.mode,
        players: config.players,
        pluginJars,
        modJars,
        mcVersion: config.mcVersion,
        profile: config.profile,
        shaders: config.shaders,
        shaderPack,
        resourcePacks,
        lensModJar: options?.lensModJar,
        resetWorld: config.resetWorld,
        worldName: config.worldName,
        worldType: config.worldType,
        worldPath: config.worldPath ? path20.resolve(baseDir, config.worldPath) : void 0,
        width: config.width,
        height: config.height,
        username: config.username,
        skin: config.skin,
        skinModel: config.skinModel,
        cape: config.cape,
        displayName: config.displayName,
        showNameTag: config.showNameTag,
        visible: config.visible,
        instanceName: config.profile === "showcase" || shaderPack ? "showcase-shotfile" : "shotfile"
      });
    } else if (options?.redeploy) {
      await manager.deploy({ pluginJars, modJars, resetWorld: config.resetWorld });
    }
    const filterSet = options?.onlyScenes?.length ? new Set(options.onlyScenes) : null;
    const selectedScenes = filterSet ? config.scenes.filter((s) => filterSet.has(s.name)) : config.scenes;
    const sceneResults = [];
    for (const scene of selectedScenes) {
      const sStart = Date.now();
      const safeScene = scene.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const sceneOutDir = path20.join(outputDir, safeScene);
      const sceneBaselineDir = path20.join(baselinesDir, safeScene);
      const prefixActions = [];
      if (config.loader === "paper") {
        if (scene.op === true) {
          prefixActions.push({ type: "console", command: `op ${manager.playerUsername}` });
        } else if (scene.op === false) {
          prefixActions.push({ type: "console", command: `deop ${manager.playerUsername}` });
        }
      }
      const batch = await manager.runActions([...prefixActions, ...scene.actions], {
        outputDir: sceneOutDir
      });
      const failures = [];
      const rules = scene.assert ?? SceneAssertSchema.parse({});
      const foundCodes = new Set(batch.lintFindings.map((f) => f.code));
      if (rules.expectLintCodes && rules.expectLintCodes.length > 0) {
        for (const expected of rules.expectLintCodes) {
          if (!foundCodes.has(expected)) {
            failures.push(`Expected lint code "${expected}" was not triggered`);
          }
        }
      } else {
        if (rules.noServerErrors && foundCodes.has("SERVER_ERROR")) {
          failures.push(`Server errors detected (${batch.serverErrors.length})`);
        }
        if (rules.noLeakedMiniMessage && foundCodes.has("LEAKED_MINIMESSAGE")) {
          failures.push("Leaked raw MiniMessage tag detected");
        }
        if (rules.noUnparsedPlaceholders && foundCodes.has("UNPARSED_PLACEHOLDER")) {
          failures.push("Unparsed PlaceholderAPI token detected");
        }
        if (rules.noMissingTextures && foundCodes.has("MISSING_TEXTURE")) {
          failures.push("Missing texture (magenta/black checkerboard) detected");
        }
      }
      const baselines = [];
      for (const cap of batch.captures) {
        const baselinePath = path20.join(sceneBaselineDir, path20.basename(cap.path));
        if (options?.updateBaselines) {
          await fsp17.mkdir(sceneBaselineDir, { recursive: true });
          await fsp17.copyFile(cap.path, baselinePath);
          baselines.push({
            captureName: cap.name,
            status: "updated",
            baselinePath
          });
        } else if (fs10.existsSync(baselinePath)) {
          const baseBuf = await fsp17.readFile(baselinePath);
          const actualBuf = Buffer.from(cap.base64, "base64");
          const diff = await diffImages(baseBuf, actualBuf, {
            maxDiffPercent: rules.baseline?.maxDiffPercent ?? 1,
            pixelThreshold: rules.baseline?.pixelThreshold ?? 12,
            generateHeatmap: true
          });
          let heatmapPath;
          if (!diff.passed && diff.heatmapBuffer) {
            heatmapPath = cap.path.replace(/\.png$/i, ".diff.png");
            await fsp17.writeFile(heatmapPath, diff.heatmapBuffer);
            failures.push(`Visual regression in "${cap.name}": ${diff.diffPercent.toFixed(2)}% pixels changed (max ${rules.baseline?.maxDiffPercent ?? 1}%)`);
          }
          baselines.push({
            captureName: cap.name,
            status: diff.passed ? "passed" : "failed",
            baselinePath,
            diffPercent: diff.diffPercent,
            similarity: diff.similarity,
            heatmapPath
          });
        } else {
          baselines.push({
            captureName: cap.name,
            status: "no_baseline",
            baselinePath
          });
        }
      }
      const sceneResult = {
        name: scene.name,
        passed: failures.length === 0,
        elapsedMs: Date.now() - sStart,
        captures: batch.captures.map(({ base64: _b, overlayBase64: _ob, cardBase64: _cb, ...meta }) => meta),
        clips: batch.clips,
        lintFindings: batch.lintFindings,
        baselines,
        failures
      };
      sceneResults.push(sceneResult);
      options?.onSceneComplete?.(sceneResult);
    }
    return {
      shotfilePath: resolvedPath,
      passed: sceneResults.every((s) => s.passed),
      elapsedMs: Date.now() - tStart,
      scenes: sceneResults
    };
  } finally {
    const shouldKeep = options?.keepSessionOpen ?? !ownedManager;
    if (!shouldKeep) {
      await manager.stop();
    }
  }
}

// packages/mcp/dist/server.js
import fsp18 from "node:fs/promises";
import path21 from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z as z5 } from "zod";
function createSpyglassMcpServer(manager = new SpyglassSessionManager()) {
  const server = new McpServer({
    name: "spyglass",
    version: "0.6.0"
  });
  server.tool("spyglass_session", "Start, deploy/reload, check status, or stop a local Minecraft (26.3 or 1.21.x) visual verification session (Paper plugins, Fabric mods, or NeoForge mods). Runs invisibly in the background by default (set visible=true to show the window). Always call action='stop' when done; idle sessions also auto-stop after 3 minutes.", {
    action: z5.enum(["start", "deploy", "reload", "status", "stop"]),
    loader: z5.enum(["paper", "fabric", "neoforge"]).optional().describe("Target loader: 'paper' (default, Paper server + warm Fabric Lens client), 'fabric' (Fabric mod), or 'neoforge' (NeoForge mod)"),
    mode: z5.enum(["auto", "singleplayer", "server"]).optional().describe("Session topology for Fabric/NeoForge: 'auto' (singleplayer solo, dedicated server when players are added), 'singleplayer', or 'server' (real Fabric/NeoForge dedicated server)"),
    players: z5.array(ExtraPlayerConfigSchema).optional().describe("Optional extra player clients to spawn & connect as separate multi-POV clients (automatically enables dedicated server mode on Paper/Fabric/NeoForge)"),
    pluginJar: z5.string().optional().describe("Path to the primary plugin JAR (when loader='paper')"),
    extraPlugins: z5.array(z5.string()).optional().describe("Optional dependency plugin JAR paths (when loader='paper')"),
    modJar: z5.string().optional().describe("Path to the primary mod JAR (when loader='fabric' or 'neoforge')"),
    extraMods: z5.array(z5.string()).optional().describe("Optional dependency mod JAR paths (when loader='fabric' or 'neoforge')"),
    mcVersion: z5.string().optional().describe("Minecraft version (defaults to 26.3)"),
    profile: z5.enum(["verify", "showcase"]).optional().describe("Runtime profile ('verify' vanilla fast, or 'showcase')"),
    shaders: z5.boolean().optional().describe("Auto-provision Sodium+Iris 26.3 in showcase profile"),
    shaderPack: z5.string().optional().describe("Optional Iris shaderpack: local .zip/folder path or 'modrinth:<slug>' (e.g. 'modrinth:bsl-shaders')"),
    resourcePacks: z5.array(z5.string()).optional().describe("Optional local resource pack .zip or folder paths to mount and enable"),
    resetWorld: z5.boolean().optional().describe("Reset the test world before starting"),
    worldName: z5.string().optional().describe("Singleplayer world folder name (when loader='fabric' or 'neoforge')"),
    worldType: z5.enum(["flat", "normal"]).optional().describe("Singleplayer world generator ('flat' default or 'normal')"),
    worldPath: z5.string().optional().describe("Optional local Minecraft world save folder path to copy and load instead of generating an empty flat world"),
    width: z5.number().int().min(320).max(3840).optional().describe("Client window width in pixels (default 1280; e.g. 1920 for 1080p trailers)"),
    height: z5.number().int().min(240).max(2160).optional().describe("Client window height in pixels (default 720; e.g. 1080 for 1080p trailers)"),
    username: z5.string().min(1).max(16).optional().describe("Main player Minecraft username (default 'SpyglassCam')"),
    skin: z5.string().min(1).optional().describe("Main player skin: local .png, 'player:<mojangName>', 'url:...', or 'preset:knight|mage|merchant|cyber|royal|explorer'"),
    skinModel: z5.enum(["classic", "slim"]).optional().describe("Skin arm model ('classic' Steve or 'slim' Alex)"),
    cape: z5.string().min(1).optional().describe("Optional main player cape: local .png, 'url:...', or 'preset:knight|mage|merchant|cyber|royal|explorer'"),
    displayName: z5.string().optional().describe("Optional custom nametag override for the main player"),
    showNameTag: z5.boolean().optional().describe("Whether to show the main player's nametag"),
    visible: z5.boolean().optional().describe("Show the Minecraft window on screen (default false \u2014 runs invisibly in the background)"),
    idleTimeoutSec: z5.number().int().min(0).max(3600).optional().describe("Auto-stop idle session after N seconds of inactivity (default 180; 0 disables)"),
    opPlayer: z5.boolean().optional().describe("Whether to op the SpyglassCam test player on Paper (default true)")
  }, async (args) => {
    try {
      switch (args.action) {
        case "status":
          return {
            content: [{ type: "text", text: JSON.stringify(manager.getStatus(), null, 2) }]
          };
        case "stop":
          await manager.stop();
          return {
            content: [{ type: "text", text: JSON.stringify({ stopped: true }, null, 2) }]
          };
        case "start": {
          const pluginJars = [
            ...args.pluginJar ? [args.pluginJar] : [],
            ...args.extraPlugins ?? []
          ];
          const modJars = [
            ...args.modJar ? [args.modJar] : [],
            ...args.extraMods ?? []
          ];
          const res = await manager.start({
            loader: args.loader,
            mode: args.mode,
            players: args.players,
            pluginJars,
            modJars,
            mcVersion: args.mcVersion,
            profile: args.profile,
            shaders: args.shaders,
            shaderPack: args.shaderPack,
            resourcePacks: args.resourcePacks,
            resetWorld: args.resetWorld,
            worldName: args.worldName,
            worldType: args.worldType,
            worldPath: args.worldPath,
            width: args.width,
            height: args.height,
            username: args.username,
            skin: args.skin,
            skinModel: args.skinModel,
            cape: args.cape,
            displayName: args.displayName,
            showNameTag: args.showNameTag,
            visible: args.visible,
            idleTimeoutMs: args.idleTimeoutSec !== void 0 ? args.idleTimeoutSec * 1e3 : void 0,
            opPlayer: args.opPlayer
          });
          return {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
          };
        }
        case "deploy":
        case "reload": {
          const pluginJars = args.pluginJar || args.extraPlugins ? [...args.pluginJar ? [args.pluginJar] : [], ...args.extraPlugins ?? []] : void 0;
          const modJars = args.modJar || args.extraMods ? [...args.modJar ? [args.modJar] : [], ...args.extraMods ?? []] : void 0;
          const res = await manager.deploy({
            pluginJars,
            modJars,
            resetWorld: args.resetWorld,
            opPlayer: args.opPlayer
          });
          return {
            content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
          };
        }
      }
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_inspect", "Inspect current in-game structured telemetry (open GUI slots & lore, scoreboard, bossbars, title, actionbar, recent chat, nearby display entities, lint findings, and server errors) without taking a screenshot. Pass actor='<id>' to inspect an extra player's POV.", {
    actor: z5.string().optional().describe("Player actor ID or username to inspect (defaults to 'main')")
  }, async (args) => {
    try {
      const res = await manager.inspect(args.actor);
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_run", "Execute a batched sequence of commands, waits, GUI slot clicks/hovers, and region, slot-overlay, or tooltip contact-sheet captures in a single round-trip. Returns PNG images alongside automated lint findings, structured telemetry, and server errors.", {
    actions: z5.array(RunActionSchema).min(1),
    outputDir: z5.string().optional().describe("Directory to save PNG artifacts (default .spyglass/output)")
  }, async (args) => {
    try {
      const result = await manager.runActions(args.actions, { outputDir: args.outputDir });
      const content = [];
      for (const cap of result.captures) {
        content.push({
          type: "image",
          data: cap.base64,
          mimeType: "image/png"
        });
        if (cap.overlayBase64) {
          content.push({
            type: "image",
            data: cap.overlayBase64,
            mimeType: "image/png"
          });
        }
        if (cap.cardBase64) {
          content.push({
            type: "image",
            data: cap.cardBase64,
            mimeType: "image/png"
          });
        }
      }
      const summary = {
        stepsExecuted: result.stepsExecuted,
        captures: result.captures.map(({ base64: _b, overlayBase64: _ob, cardBase64: _cb, ...meta }) => meta),
        clips: result.clips,
        lintFindings: result.lintFindings,
        serverErrors: result.serverErrors,
        state: result.state
      };
      content.push({
        type: "text",
        text: JSON.stringify(summary, null, 2)
      });
      return { content };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_diff", "Compare a baseline PNG against an actual PNG, returning diff percentage, similarity score, and a 3-panel Baseline | Actual | Diff Heatmap image.", {
    baselinePath: z5.string().min(1),
    actualPath: z5.string().min(1),
    maxDiffPercent: z5.number().min(0).max(100).optional(),
    pixelThreshold: z5.number().int().min(0).max(255).optional(),
    heatmapOutPath: z5.string().optional()
  }, async (args) => {
    try {
      const [baseBuf, actualBuf] = await Promise.all([
        fsp18.readFile(path21.resolve(args.baselinePath)),
        fsp18.readFile(path21.resolve(args.actualPath))
      ]);
      const diff = await diffImages(baseBuf, actualBuf, {
        maxDiffPercent: args.maxDiffPercent,
        pixelThreshold: args.pixelThreshold,
        generateHeatmap: true
      });
      if (args.heatmapOutPath && diff.heatmapBuffer) {
        const out = path21.resolve(args.heatmapOutPath);
        await fsp18.mkdir(path21.dirname(out), { recursive: true });
        await fsp18.writeFile(out, diff.heatmapBuffer);
      }
      const content = [];
      if (diff.heatmapBuffer) {
        content.push({
          type: "image",
          data: diff.heatmapBuffer.toString("base64"),
          mimeType: "image/png"
        });
      }
      const { heatmapBuffer: _hb, ...stats } = diff;
      content.push({ type: "text", text: JSON.stringify(stats, null, 2) });
      return { content };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_run_shotfile", "Execute a declarative spyglass.yaml shotfile (all scenes, lint assertions, and golden baseline visual diffs). Reuses an active warm session if one is already running, or starts and automatically stops a temporary background session when finished.", {
    shotfilePath: z5.string().min(1),
    updateBaselines: z5.boolean().optional(),
    onlyScenes: z5.array(z5.string()).optional(),
    redeploy: z5.boolean().optional(),
    keepSessionOpen: z5.boolean().optional().describe("Keep the session running after the shotfile finishes (defaults to true only if a session was already active beforehand)")
  }, async (args) => {
    try {
      const hadActiveSession = manager.isActive;
      const res = await runShotfile(args.shotfilePath, {
        manager,
        updateBaselines: args.updateBaselines,
        keepSessionOpen: args.keepSessionOpen ?? hadActiveSession,
        onlyScenes: args.onlyScenes,
        redeploy: args.redeploy
      });
      return {
        isError: !res.passed,
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_showcase", "Generate marketing-ready assets from the active session: a GUI marketing card (with blurred backdrop & title), a framed freecam hero shot on a studio pedestal, or a smooth orbital turntable WebP/GIF/MP4.", {
    kind: z5.enum(["gui_card", "hero_shot", "orbit_clip"]),
    name: z5.string().min(1),
    outputDir: z5.string().optional(),
    command: z5.string().optional().describe("Optional command to open GUI or spawn showcase feature first"),
    title: z5.string().optional(),
    subtitle: z5.string().optional(),
    backdrop: z5.enum(["blurred_world", "dark_studio", "gradient_slate", "transparent"]).optional(),
    studioPreset: z5.enum(["pedestal", "plaza", "dark_void"]).optional(),
    targetDisplay: z5.string().optional(),
    fov: z5.number().min(15).max(120).optional(),
    format: z5.enum(["webp", "gif", "mp4"]).optional(),
    frames: z5.number().int().min(4).max(120).optional(),
    fps: z5.number().int().min(2).max(30).optional()
  }, async (args) => {
    try {
      const actions = [];
      if (args.studioPreset) {
        actions.push({ type: "build_studio", preset: args.studioPreset });
      }
      if (args.command) {
        actions.push({ type: "command", command: args.command });
        actions.push({ type: "wait", ms: 500 });
      }
      if (args.kind === "gui_card") {
        actions.push({
          type: "capture",
          name: args.name,
          region: "gui",
          padding: 0,
          showcaseCard: {
            backdrop: args.backdrop ?? "blurred_world",
            title: args.title,
            subtitle: args.subtitle
          }
        });
      } else if (args.kind === "hero_shot") {
        actions.push({
          type: "frame_display",
          contains: args.targetDisplay,
          angle: "three_quarter",
          fov: args.fov ?? 48
        });
        actions.push({
          type: "capture",
          name: args.name,
          region: "full",
          hideHud: true,
          hideHand: true
        });
        actions.push({ type: "reset_camera" });
      } else {
        actions.push({
          type: "record_orbit",
          name: args.name,
          targetDisplay: args.targetDisplay,
          fov: args.fov ?? 48,
          format: args.format ?? "webp",
          frames: args.frames ?? 24,
          fps: args.fps ?? 12,
          hideHud: true
        });
        actions.push({ type: "reset_camera" });
      }
      const res = await manager.runActions(actions, { outputDir: args.outputDir });
      const content = [];
      for (const cap of res.captures) {
        const imgB64 = cap.cardBase64 ?? cap.base64;
        content.push({ type: "image", data: imgB64, mimeType: "image/png" });
      }
      content.push({
        type: "text",
        text: JSON.stringify({
          captures: res.captures.map(({ base64: _b, overlayBase64: _o, cardBase64: _c, ...m }) => m),
          clips: res.clips,
          serverErrors: res.serverErrors
        }, null, 2)
      });
      return { content };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_compare", "Render a publication-ready split-screen or side-by-side comparison showcase card from any two PNG files (e.g. Vanilla vs Shaders, Before vs After, Default vs VIP Rank).", {
    leftPath: z5.string().min(1).describe("Path to the left / 'Before' PNG"),
    rightPath: z5.string().min(1).describe("Path to the right / 'After' PNG"),
    outputPath: z5.string().min(1).describe("Destination path for the rendered comparison PNG"),
    mode: z5.enum(["split", "side_by_side"]).optional().describe("Layout mode ('split' default or 'side_by_side')"),
    splitRatio: z5.number().min(0.1).max(0.9).optional().describe("Divider position for split mode (default 0.5)"),
    leftLabel: z5.string().optional().describe("Pill badge label for left image (default 'Before')"),
    rightLabel: z5.string().optional().describe("Pill badge label for right image (default 'After')"),
    title: z5.string().optional(),
    subtitle: z5.string().optional(),
    backdrop: z5.enum(["dark_studio", "gradient_slate", "transparent"]).optional(),
    maxWidth: z5.number().int().min(320).max(3840).optional()
  }, async (args) => {
    try {
      const [leftBuf, rightBuf] = await Promise.all([
        fsp18.readFile(path21.resolve(args.leftPath)),
        fsp18.readFile(path21.resolve(args.rightPath))
      ]);
      const card = await renderComparisonCard(leftBuf, rightBuf, {
        mode: args.mode,
        splitRatio: args.splitRatio,
        leftLabel: args.leftLabel,
        rightLabel: args.rightLabel,
        title: args.title,
        subtitle: args.subtitle,
        backdrop: args.backdrop,
        maxWidth: args.maxWidth
      });
      const out = path21.resolve(args.outputPath);
      await fsp18.mkdir(path21.dirname(out), { recursive: true });
      await fsp18.writeFile(out, card.buffer);
      return {
        content: [
          { type: "image", data: card.buffer.toString("base64"), mimeType: "image/png" },
          {
            type: "text",
            text: JSON.stringify({ outputPath: out, width: card.width, height: card.height, mode: card.mode }, null, 2)
          }
        ]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  server.tool("spyglass_compose", "Stitch multiple Spyglass video clips (MP4/WebP/GIF) into a single polished trailer with crossfades, intro/outro title cards, per-shot lower-third captions, speed ramps, and optional background music.", {
    segments: z5.array(z5.object({
      inputPath: z5.string().min(1),
      title: z5.string().optional(),
      subtitle: z5.string().optional(),
      badge: z5.string().optional(),
      speed: z5.number().min(0.1).max(8).optional(),
      trimStartSec: z5.number().min(0).optional(),
      trimEndSec: z5.number().min(0).optional(),
      transition: z5.enum(["fade", "fadeblack", "dissolve", "wipeleft", "wiperight", "slideleft", "smoothleft", "circleopen", "cut"]).optional(),
      transitionDurationSec: z5.number().min(0.1).max(2.5).optional()
    })).min(1),
    outputPath: z5.string().min(1),
    format: z5.enum(["mp4", "webp", "gif"]).optional(),
    width: z5.number().int().min(160).max(3840).optional(),
    height: z5.number().int().min(120).max(2160).optional(),
    fps: z5.number().int().min(2).max(60).optional(),
    transition: z5.enum(["fade", "fadeblack", "dissolve", "wipeleft", "wiperight", "slideleft", "smoothleft", "circleopen", "cut"]).optional(),
    transitionDurationSec: z5.number().min(0.1).max(2.5).optional(),
    intro: z5.object({
      title: z5.string().min(1),
      subtitle: z5.string().optional(),
      badge: z5.string().optional(),
      metaLeft: z5.string().optional(),
      metaRight: z5.string().optional(),
      durationSec: z5.number().min(0.5).max(15).optional(),
      backdrop: z5.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
      backgroundImage: z5.string().optional()
    }).optional(),
    outro: z5.object({
      title: z5.string().min(1),
      subtitle: z5.string().optional(),
      badge: z5.string().optional(),
      metaLeft: z5.string().optional(),
      metaRight: z5.string().optional(),
      durationSec: z5.number().min(0.5).max(15).optional(),
      backdrop: z5.enum(["blurred_world", "gradient_slate", "dark_studio"]).optional(),
      backgroundImage: z5.string().optional()
    }).optional(),
    audioPath: z5.string().optional(),
    audioVolume: z5.number().min(0).max(2).optional(),
    audioFadeSec: z5.number().min(0.1).max(10).optional()
  }, async (args) => {
    try {
      const res = await composeVideo({
        segments: args.segments,
        outputPath: args.outputPath,
        format: args.format,
        width: args.width,
        height: args.height,
        fps: args.fps,
        transition: args.transition,
        transitionDurationSec: args.transitionDurationSec,
        intro: args.intro,
        outro: args.outro,
        audioPath: args.audioPath,
        audioVolume: args.audioVolume,
        audioFadeSec: args.audioFadeSec
      });
      return {
        content: [{ type: "text", text: JSON.stringify(res, null, 2) }]
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }]
      };
    }
  });
  return { server, manager };
}
async function runStdioMcpServer() {
  const { server, manager } = createSpyglassMcpServer();
  let shuttingDown = false;
  const cleanup = async (exitCode = 0) => {
    if (shuttingDown)
      return;
    shuttingDown = true;
    const hardExit = setTimeout(() => {
      manager.forceKillSync();
      process.exit(exitCode);
    }, 6e3);
    hardExit.unref();
    try {
      await manager.stop();
    } catch {
      manager.forceKillSync();
    } finally {
      clearTimeout(hardExit);
      process.exit(exitCode);
    }
  };
  process.once("SIGINT", () => void cleanup(0));
  process.once("SIGTERM", () => void cleanup(0));
  process.once("SIGHUP", () => void cleanup(0));
  process.once("beforeExit", () => void cleanup(0));
  process.once("exit", () => {
    manager.forceKillSync();
  });
  process.stdin.once("end", () => void cleanup(0));
  process.stdin.once("close", () => void cleanup(0));
  const transport = new StdioServerTransport();
  transport.onclose = () => {
    void cleanup(0);
  };
  server.server.onclose = () => {
    void cleanup(0);
  };
  await server.connect(transport);
}

// packages/cli/src/index.ts
function parseFlag(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return void 0;
  return args[idx + 1];
}
function getCallerCwd() {
  return process.env.INIT_CWD ?? process.cwd();
}
function printSceneSummary(scene) {
  const icon = scene.passed ? "PASS" : "FAIL";
  console.log(`
[${icon}] ${scene.name} (${(scene.elapsedMs / 1e3).toFixed(1)}s)`);
  for (const cap of scene.captures) {
    const extras = [cap.overlayPath ? "overlay" : "", cap.cardPath ? "card" : ""].filter(Boolean).join(" + ");
    console.log(`  capture: ${cap.name} (${cap.width}x${cap.height}, ${cap.region}${extras ? ` + ${extras}` : ""}) -> ${cap.path}`);
    if (cap.cardPath) {
      console.log(`    card:  ${cap.cardPath}`);
    }
  }
  for (const clip of scene.clips) {
    console.log(`  clip:    ${clip.name} (${clip.format}, ${clip.frameCount}f @ ${clip.fps}fps, ${(clip.sizeBytes / 1024).toFixed(1)} KB) -> ${clip.path}`);
  }
  for (const b of scene.baselines) {
    if (b.status === "updated") {
      console.log(`  baseline: ${b.captureName} UPDATED -> ${b.baselinePath}`);
    } else if (b.status === "passed" || b.status === "failed") {
      console.log(
        `  baseline: ${b.captureName} ${b.status.toUpperCase()} (diff=${b.diffPercent?.toFixed(2)}%, sim=${((b.similarity ?? 1) * 100).toFixed(2)}%)${b.heatmapPath ? ` -> ${b.heatmapPath}` : ""}`
      );
    }
  }
  if (scene.lintFindings.length > 0) {
    console.log(`  lint (${scene.lintFindings.length}):`);
    for (const f of scene.lintFindings) {
      console.log(`    - [${f.code}] ${f.surface}: ${f.message}`);
    }
  }
  if (scene.failures.length > 0) {
    console.error(`  failures:`);
    for (const fail of scene.failures) console.error(`    ! ${fail}`);
  }
}
async function cmdDoctor(args) {
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const shouldProvision = args.includes("--provision");
  const loaderFlag = parseFlag(args, "--loader") ?? "all";
  if (shouldProvision) {
    console.log(`Provisioning Spyglass runtime for Minecraft ${mcVersion} (loader=${loaderFlag})...`);
    const onProgress = (p) => {
      if (p.stage === "assets" || p.stage === "libraries") {
        process.stdout.write(`\r  [${p.stage}] ${p.completed}/${p.total}   `);
        if (p.completed === p.total) process.stdout.write("\n");
      } else if (p.completed === p.total) {
        console.log(`  [${p.stage}] ready`);
      }
    };
    if (loaderFlag === "paper" || loaderFlag === "fabric" || loaderFlag === "neoforge") {
      const res2 = await provisionForLoader(loaderFlag, { mcVersion, onProgress });
      const clientLoader = loaderFlag === "neoforge" ? "neoforge" : "fabric";
      let lensStatus = "unavailable";
      try {
        const lens = await ensureLensJar(res2.paths, clientLoader, mcVersion);
        lensStatus = `${lens.source}${lens.releaseTag ? ` (${lens.releaseTag})` : ""} -> ${lens.jarPath}`;
      } catch (err) {
        lensStatus = `pending (${err instanceof Error ? err.message : String(err)})`;
      }
      console.log(`Provisioned (${loaderFlag}):`);
      console.log(`  Java:       ${res2.java.rawVersion} (${res2.java.executable})`);
      console.log(`  Minecraft:  ${res2.minecraft.version}`);
      if (res2.fabric) console.log(`  Fabric:     loader ${res2.fabric.loaderVersion}, api ${res2.fabric.fabricApiVersion}`);
      if (res2.neoforge) console.log(`  NeoForge:   ${res2.neoforge.neoForgeVersion}`);
      if (res2.paper) console.log(`  Paper:      ${res2.paper.mcVersion} build #${res2.paper.build}`);
      console.log(`  Lens Mod:   ${lensStatus}`);
      return;
    }
    const res = await provisionAll({
      mcVersion,
      includeNeoForge: loaderFlag === "all",
      onProgress
    });
    const lensSummary = [];
    for (const cl of loaderFlag === "all" ? ["fabric", "neoforge"] : ["fabric"]) {
      try {
        const lens = await ensureLensJar(res.paths, cl, mcVersion);
        lensSummary.push(`${cl}=${lens.source}${lens.releaseTag ? `(${lens.releaseTag})` : ""}`);
      } catch {
        lensSummary.push(`${cl}=missing`);
      }
    }
    console.log(
      `Provisioned:
  Java:       ${res.java.rawVersion} (${res.java.executable})
  Minecraft:  ${res.minecraft.version}
  Fabric:     loader ${res.fabric.loaderVersion}, api ${res.fabric.fabricApiVersion}${res.neoforge ? `
  NeoForge:   ${res.neoforge.neoForgeVersion}` : ""}
  Paper:      ${res.paper.mcVersion} build #${res.paper.build}
  Lens Mods:  ${lensSummary.join(", ")}`
    );
    return;
  }
  const report = await runDoctor({ mcVersion });
  console.log(`Spyglass Doctor (MC ${report.mcVersion})`);
  console.log(`  OS:              ${report.platform}/${report.arch}`);
  console.log(`  Node:            ${report.nodeVersion}`);
  console.log(`  Cache Root:      ${report.cacheRoot}`);
  console.log(
    `  Java ${getRequiredJavaMajor(report.mcVersion)}+:        ${report.java ? `OK (${report.java.rawVersion} via ${report.java.source}: ${report.java.executable})` : "MISSING"}`
  );
  console.log(`  Cached MC:       ${report.cached.minecraftClientJar ? "yes" : "no"}`);
  console.log(`  Cached Fabric:   ${report.cached.fabricApi ? "yes" : "no"}`);
  console.log(`  Cached NeoForge: ${report.cached.neoforge ? "yes" : "no"}`);
  console.log(`  Cached Paper:    ${report.cached.paperServerJar ? "yes" : "no"}`);
  console.log(`  Lens (Fabric):   ${report.cached.fabricLens ?? "auto-fetch on first run"}`);
  console.log(`  Lens (NeoForge): ${report.cached.neoforgeLens ?? "auto-fetch on first run"}`);
  if (report.issues.length > 0) {
    console.error("\nIssues:");
    for (const issue of report.issues) console.error(`  - ${issue}`);
    process.exitCode = 1;
  } else if (!report.cached.minecraftClientJar || !report.cached.fabricApi || !report.cached.neoforge || !report.cached.paperServerJar) {
    console.log("\nTip: run `spyglass doctor --provision` to pre-download MC 26.3, Fabric, NeoForge, and Paper.");
  }
}
function detectProjectLoader(cwd) {
  if (fs11.existsSync(path22.join(cwd, "src/main/resources/META-INF/neoforge.mods.toml"))) {
    return "neoforge";
  }
  if (fs11.existsSync(path22.join(cwd, "src/main/resources/fabric.mod.json"))) {
    return "fabric";
  }
  return "paper";
}
async function cmdInit(args) {
  const cwd = getCallerCwd();
  const target = path22.resolve(cwd, parseFlag(args, "--out") ?? "spyglass.yaml");
  if (fs11.existsSync(target) && !args.includes("--force")) {
    throw new Error(`${target} already exists. Pass --force to overwrite.`);
  }
  const loaderArg = parseFlag(args, "--loader");
  const loader = loaderArg === "paper" || loaderArg === "fabric" || loaderArg === "neoforge" ? loaderArg : detectProjectLoader(cwd);
  let detectedJar = loader === "paper" ? "build/libs/my-plugin-1.0.0.jar" : `build/libs/my-${loader}-mod-1.0.0.jar`;
  for (const dir of ["build/libs", "target"]) {
    const absDir = path22.join(cwd, dir);
    if (!fs11.existsSync(absDir)) continue;
    const jar = fs11.readdirSync(absDir).find(
      (f) => f.endsWith(".jar") && !f.endsWith("-sources.jar") && !f.endsWith("-javadoc.jar") && !f.endsWith("-dev.jar")
    );
    if (jar) {
      detectedJar = `${dir}/${jar}`;
      break;
    }
  }
  const template = loader === "paper" ? `mcVersion: "26.3"
loader: paper
plugin: "${detectedJar}"
outputDir: ".spyglass/output"
baselinesDir: ".spyglass/baselines"

scenes:
  - name: main_menu
    op: true
    actions:
      - type: console
        command: "time set noon"
      - type: command
        command: "/menu"
      - type: wait
        ms: 500
      - type: capture
        name: menu_gui
        region: gui
        padding: 0
        overlay: slot_indices
      - type: capture
        name: menu_tooltips
        region: gui
        hoverSlots: [11, 13, 15]
    assert:
      noServerErrors: true
      noLeakedMiniMessage: true
      noUnparsedPlaceholders: true
      noMissingTextures: true
      baseline:
        maxDiffPercent: 1.0
` : `mcVersion: "26.3"
loader: ${loader}
mod: "${detectedJar}"
worldType: flat
resetWorld: true
outputDir: ".spyglass/output"
baselinesDir: ".spyglass/baselines"

scenes:
  - name: mod_showcase
    actions:
      - type: console
        command: "time set noon"
      - type: console
        command: "weather clear"
      - type: build_studio
        preset: pedestal
        center: { x: 0, y: -60, z: 3 }
      - type: clear_chat
      - type: wait
        ms: 500
      - type: frame_box
        min: { x: -3, y: -60, z: 0 }
        max: { x: 3, y: -57, z: 6 }
        angle: three_quarter
        fov: 48
      - type: capture
        name: hero_pedestal
        region: full
        hideHud: true
        hideHand: true
      - type: reset_camera
    assert:
      noServerErrors: true
      noMissingTextures: true
      baseline:
        maxDiffPercent: 1.0
`;
  await fsp19.mkdir(path22.dirname(target), { recursive: true });
  await fsp19.writeFile(target, template, "utf8");
  console.log(`Created Spyglass ${loader} shotfile -> ${target}`);
  console.log(`Run it with: spyglass run ${path22.relative(cwd, target)}`);
}
async function cmdRun(args) {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path22.resolve(cwd, positional);
  const updateBaselines = args.includes("--update-baselines");
  const sceneFilter = parseFlag(args, "--scene");
  const lensFlag = parseFlag(args, "--lens");
  if (args.includes("--visible")) {
    process.env.SPYGLASS_VISIBLE = "1";
  }
  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  const onSignal = () => {
    manager.forceKillSync();
    process.exit(130);
  };
  process.once("SIGINT", onSignal);
  process.once("SIGTERM", onSignal);
  process.once("exit", () => manager.forceKillSync());
  console.log(`Running Spyglass shotfile: ${shotfilePath}${updateBaselines ? " (updating baselines)" : ""}`);
  try {
    const result = await runShotfile(shotfilePath, {
      manager,
      keepSessionOpen: false,
      updateBaselines,
      onlyScenes: sceneFilter ? sceneFilter.split(",").map((s) => s.trim()) : void 0,
      lensModJar: lensFlag ? path22.resolve(cwd, lensFlag) : void 0,
      onSceneComplete: printSceneSummary
    });
    const passedCount = result.scenes.filter((s) => s.passed).length;
    console.log(
      `
Summary: ${passedCount}/${result.scenes.length} scenes passed in ${(result.elapsedMs / 1e3).toFixed(1)}s`
    );
    if (!result.passed) {
      process.exitCode = 1;
    }
  } finally {
    process.removeListener("SIGINT", onSignal);
    process.removeListener("SIGTERM", onSignal);
    await manager.stop();
  }
}
async function cmdStop() {
  const stopped = stopAllTrackedProcesses(getSpyglassPaths());
  if (stopped.length === 0) {
    console.log("No running Spyglass client or server processes found.");
    return;
  }
  for (const proc of stopped) {
    console.log(`Stopped Spyglass ${proc.role} (PID ${proc.pid})`);
  }
}
async function cmdWatch(args) {
  const cwd = getCallerCwd();
  const positional = args.find((a) => !a.startsWith("-")) ?? "spyglass.yaml";
  const shotfilePath = path22.resolve(cwd, positional);
  const { config, baseDir } = await loadShotfile(shotfilePath);
  const artifactRel = config.loader === "paper" ? config.plugin : config.mod ?? config.mods[0];
  if (!artifactRel) {
    throw new Error("watch requires a primary plugin or mod JAR path in the shotfile.");
  }
  const artifactPath = path22.resolve(baseDir, artifactRel);
  const lensFlag = parseFlag(args, "--lens");
  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  let running = false;
  let queued = false;
  let debounceTimer = null;
  const execute = async (redeploy) => {
    if (running) {
      queued = true;
      return;
    }
    running = true;
    try {
      console.log(
        `
[watch] ${redeploy ? `${config.loader === "paper" ? "Plugin" : "Mod"} rebuilt \u2014 redeploying & re-running` : "Starting initial run"}...`
      );
      const res = await runShotfile(shotfilePath, {
        manager,
        redeploy,
        keepSessionOpen: true,
        lensModJar: lensFlag ? path22.resolve(cwd, lensFlag) : void 0,
        onSceneComplete: printSceneSummary
      });
      console.log(`[watch] ${res.passed ? "ALL PASSED" : "FAILURES DETECTED"} \u2014 watching ${artifactPath} (Ctrl+C to stop)`);
    } catch (err) {
      console.error(`[watch] Error: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      running = false;
      if (queued) {
        queued = false;
        void execute(true);
      }
    }
  };
  await execute(false);
  const watchDir = path22.dirname(artifactPath);
  const targetFile = path22.basename(artifactPath);
  const watcher = fs11.watch(watchDir, (_ev, filename) => {
    if (filename && filename.toString() !== targetFile) return;
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => void execute(true), 600);
  });
  await new Promise((resolve) => {
    const shutdown = async () => {
      watcher.close();
      await manager.stop();
      resolve();
    };
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());
  });
}
async function cmdDiff(args) {
  const cwd = getCallerCwd();
  const positional = args.filter((a) => !a.startsWith("-"));
  if (positional.length < 2) {
    throw new Error("Usage: spyglass diff <baseline.png> <actual.png> [--out diff.png] [--max 0.5]");
  }
  const basePath = path22.resolve(cwd, positional[0]);
  const actualPath = path22.resolve(cwd, positional[1]);
  const outFlag = parseFlag(args, "--out");
  const maxFlag = parseFlag(args, "--max");
  const [baseBuf, actualBuf] = await Promise.all([fsp19.readFile(basePath), fsp19.readFile(actualPath)]);
  const diff = await diffImages(baseBuf, actualBuf, {
    maxDiffPercent: maxFlag ? Number.parseFloat(maxFlag) : 0.5,
    generateHeatmap: Boolean(outFlag)
  });
  if (outFlag && diff.heatmapBuffer) {
    const outPath = path22.resolve(cwd, outFlag);
    await fsp19.mkdir(path22.dirname(outPath), { recursive: true });
    await fsp19.writeFile(outPath, diff.heatmapBuffer);
    console.log(`Saved diff heatmap -> ${outPath}`);
  }
  console.log(
    `Diff: ${diff.passed ? "PASS" : "FAIL"} | changed=${diff.diffPercent.toFixed(3)}% (${diff.diffPixels}/${diff.totalPixels} px) | similarity=${(diff.similarity * 100).toFixed(2)}%`
  );
  if (!diff.passed) {
    process.exitCode = 1;
  }
}
async function cmdCompare(args) {
  const cwd = getCallerCwd();
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("-")) {
      if (a === "--out" || a === "--mode" || a === "--split" || a === "--left-label" || a === "--right-label" || a === "--title" || a === "--subtitle" || a === "--backdrop" || a === "--max-width") {
        i++;
      }
      continue;
    }
    positional.push(a);
  }
  if (positional.length < 2) {
    throw new Error(
      'Usage: spyglass compare <left.png> <right.png> --out compare.png [--mode split|side_by_side] [--left-label "Before"] [--right-label "After"] [--title "..."]'
    );
  }
  const leftPath = path22.resolve(cwd, positional[0]);
  const rightPath = path22.resolve(cwd, positional[1]);
  const outPath = path22.resolve(cwd, parseFlag(args, "--out") ?? "comparison.png");
  const modeArg = parseFlag(args, "--mode");
  const mode = modeArg === "side_by_side" ? "side_by_side" : "split";
  const splitArg = parseFlag(args, "--split");
  const backdropArg = parseFlag(args, "--backdrop");
  const maxWidthArg = parseFlag(args, "--max-width");
  const [leftBuf, rightBuf] = await Promise.all([fsp19.readFile(leftPath), fsp19.readFile(rightPath)]);
  const card = await renderComparisonCard(leftBuf, rightBuf, {
    mode,
    splitRatio: splitArg ? Number.parseFloat(splitArg) : void 0,
    leftLabel: parseFlag(args, "--left-label"),
    rightLabel: parseFlag(args, "--right-label"),
    title: parseFlag(args, "--title"),
    subtitle: parseFlag(args, "--subtitle"),
    backdrop: backdropArg === "dark_studio" || backdropArg === "transparent" ? backdropArg : "gradient_slate",
    maxWidth: maxWidthArg ? Number.parseInt(maxWidthArg, 10) : void 0
  });
  await fsp19.mkdir(path22.dirname(outPath), { recursive: true });
  await fsp19.writeFile(outPath, card.buffer);
  console.log(`Saved ${card.mode} comparison card (${card.width}x${card.height}) -> ${outPath}`);
}
async function cmdCompose(args) {
  const cwd = getCallerCwd();
  const valueFlags = /* @__PURE__ */ new Set([
    "--out",
    "--format",
    "--width",
    "--height",
    "--fps",
    "--transition",
    "--transition-sec",
    "--intro-title",
    "--intro-subtitle",
    "--intro-badge",
    "--outro-title",
    "--outro-subtitle",
    "--audio",
    "--audio-volume"
  ]);
  const positional = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("-")) {
      if (valueFlags.has(a)) i++;
      continue;
    }
    positional.push(a);
  }
  if (positional.length === 0) {
    throw new Error(
      'Usage: spyglass compose <clip1.mp4> [clip2.mp4 ...] --out trailer.mp4 [--transition fade] [--fps 30] [--width 1280] [--height 720] [--intro-title "..."] [--audio music.mp3]'
    );
  }
  const outPath = path22.resolve(cwd, parseFlag(args, "--out") ?? "trailer.mp4");
  const fmtArg = parseFlag(args, "--format");
  const format = fmtArg === "webp" || fmtArg === "gif" || fmtArg === "mp4" ? fmtArg : outPath.endsWith(".webp") ? "webp" : outPath.endsWith(".gif") ? "gif" : "mp4";
  const widthArg = parseFlag(args, "--width");
  const heightArg = parseFlag(args, "--height");
  const fpsArg = parseFlag(args, "--fps");
  const transArg = parseFlag(args, "--transition");
  const transSecArg = parseFlag(args, "--transition-sec");
  const introTitle = parseFlag(args, "--intro-title");
  const outroTitle = parseFlag(args, "--outro-title");
  const audioArg = parseFlag(args, "--audio");
  const audioVolArg = parseFlag(args, "--audio-volume");
  const res = await composeVideo({
    segments: positional.map((p) => ({ inputPath: path22.resolve(cwd, p) })),
    outputPath: outPath,
    format,
    width: widthArg ? Number.parseInt(widthArg, 10) : void 0,
    height: heightArg ? Number.parseInt(heightArg, 10) : void 0,
    fps: fpsArg ? Number.parseInt(fpsArg, 10) : void 0,
    transition: transArg,
    transitionDurationSec: transSecArg ? Number.parseFloat(transSecArg) : void 0,
    intro: introTitle ? {
      title: introTitle,
      subtitle: parseFlag(args, "--intro-subtitle"),
      badge: parseFlag(args, "--intro-badge")
    } : void 0,
    outro: outroTitle ? {
      title: outroTitle,
      subtitle: parseFlag(args, "--outro-subtitle")
    } : void 0,
    audioPath: audioArg ? path22.resolve(cwd, audioArg) : void 0,
    audioVolume: audioVolArg ? Number.parseFloat(audioVolArg) : void 0
  });
  console.log(
    `Composed trailer (${res.width}x${res.height} @ ${res.fps}fps, ${res.durationSec}s, ${(res.sizeBytes / 1024).toFixed(1)} KB) -> ${res.outputPath}`
  );
}
async function cmdSmoke(args) {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensFlag = parseFlag(args, "--lens");
  const lensJar = (await ensureLensJar(getSpyglassPaths(), "fabric", mcVersion, {
    overridePath: lensFlag ? path22.resolve(cwd, lensFlag) : void 0
  })).jarPath;
  const pluginJar = path22.resolve(
    cwd,
    parseFlag(args, "--plugin") ?? "fixtures/demo-plugin/build/libs/spyglass-demo-plugin-0.1.0.jar"
  );
  const outDir = path22.resolve(cwd, parseFlag(args, "--out") ?? ".spyglass/smoke");
  const testReconnect = !args.includes("--no-reconnect");
  await fsp19.access(lensJar);
  await fsp19.access(pluginJar);
  await fsp19.mkdir(outDir, { recursive: true });
  const env = await provisionAll({ mcVersion });
  const server = await ManagedPaperServer.create({
    java: env.java,
    paperJar: env.paper.jarPath,
    workDir: path22.join(env.paths.instancesDir, "smoke-paper"),
    pluginJars: [pluginJar]
  });
  const client = await ManagedMinecraftClient.create({
    paths: env.paths,
    java: env.java,
    minecraft: env.minecraft,
    fabric: env.fabric,
    lensModJar: lensJar,
    instanceName: "smoke-client"
  });
  try {
    await Promise.all([server.start(), client.start()]);
    await client.rpc.call("connect", { host: "127.0.0.1", port: server.port, timeoutMs: 3e4 }, 35e3);
    server.sendCommand("op SpyglassCam");
    await client.rpc.call("wait_ready", { settleFrames: 5, timeoutMs: 2e4 }, 25e3);
    await client.rpc.call("send_command", { command: "/spyglassdemo shop" });
    await new Promise((r) => setTimeout(r, 800));
    const shot = await client.rpc.call("capture", {});
    await fsp19.writeFile(path22.join(outDir, "shop.png"), Buffer.from(shot.base64, "base64"));
    if (testReconnect) {
      await client.rpc.call("disconnect", {});
      await server.restart([pluginJar]);
      await client.rpc.call("connect", { host: "127.0.0.1", port: server.port, timeoutMs: 3e4 }, 35e3);
    }
    console.log(`M0 smoke test PASSED (server errors: ${server.capturedErrors.length})`);
  } finally {
    await Promise.allSettled([client.stop(), server.stop()]);
  }
}
async function cmdSmokeM1(args) {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensFlag = parseFlag(args, "--lens");
  const lensJar = (await ensureLensJar(getSpyglassPaths(), "fabric", mcVersion, {
    overridePath: lensFlag ? path22.resolve(cwd, lensFlag) : void 0
  })).jarPath;
  const pluginJar = path22.resolve(
    cwd,
    parseFlag(args, "--plugin") ?? "fixtures/demo-plugin/build/libs/spyglass-demo-plugin-0.1.0.jar"
  );
  const outDir = path22.resolve(cwd, parseFlag(args, "--out") ?? ".spyglass/smoke-m1");
  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  try {
    await manager.start({
      pluginJars: [pluginJar],
      mcVersion,
      lensModJar: lensJar,
      instanceName: "smoke-m1"
    });
    const shopBatch = await manager.runActions(
      [
        { type: "console", command: "time set noon" },
        { type: "command", command: "/spyglassdemo shop" },
        { type: "wait", ms: 500 },
        { type: "capture", name: "shop_gui", region: "gui", padding: 16, hideHud: false, overlay: "slot_indices", checkMissingTextures: true },
        { type: "capture", name: "shop_tooltips", region: "gui", hoverSlots: [11, 13, 15], hideHud: false, overlay: "none", checkMissingTextures: true }
      ],
      { outputDir: outDir }
    );
    await manager.runActions(
      [
        { type: "click_slot", slot: 11, button: "left" },
        { type: "wait", ms: 600 },
        { type: "capture", name: "purchase_feedback", region: "full", hideHud: false, overlay: "none", checkMissingTextures: true },
        { type: "console", command: "title SpyglassCam clear" },
        { type: "command", command: "/spyglassdemo scoreboard" },
        { type: "command", command: "/spyglassdemo hologram" },
        { type: "wait", ms: 700 },
        { type: "capture", name: "world_hologram_scoreboard", region: "full", hideHud: false, overlay: "none", checkMissingTextures: true }
      ],
      { outputDir: outDir }
    );
    console.log(`M1 smoke test PASSED (captures=${shopBatch.captures.length + 2}, lint=${shopBatch.lintFindings.length})`);
  } finally {
    await manager.stop();
  }
}
async function cmdSmokeMod(loader, args) {
  const cwd = getCallerCwd();
  const mcVersion = parseFlag(args, "--mc") ?? DEFAULT_MC_VERSION;
  const lensFlag = parseFlag(args, "--lens");
  const modFlag = parseFlag(args, "--mod");
  const outDir = path22.resolve(cwd, parseFlag(args, "--out") ?? `.spyglass/smoke-${loader}`);
  const manager = new SpyglassSessionManager({ idleTimeoutMs: 0 });
  try {
    const startRes = await manager.start({
      loader,
      modJars: modFlag ? [path22.resolve(cwd, modFlag)] : [],
      mcVersion,
      lensModJar: lensFlag ? path22.resolve(cwd, lensFlag) : void 0,
      resetWorld: true,
      worldType: "flat",
      instanceName: `smoke-${loader}`
    });
    const batch = await manager.runActions(
      [
        { type: "console", command: "time set noon" },
        { type: "console", command: "weather clear" },
        { type: "build_studio", preset: "pedestal", center: { x: 0, y: -60, z: 3 } },
        { type: "console", command: "setblock 0 -59 3 beacon" },
        { type: "clear_chat" },
        { type: "wait", ms: 600 },
        {
          type: "frame_box",
          min: { x: -3, y: -60, z: 0 },
          max: { x: 3, y: -57, z: 6 },
          angle: "three_quarter",
          fov: 48
        },
        { type: "capture", name: `${loader}_studio_hero`, region: "full", hideHud: true, hideHand: true },
        { type: "reset_camera" }
      ],
      { outputDir: outDir }
    );
    console.log(
      `${loader} smoke test PASSED (world=${startRes.worldName}, startup=${startRes.startupSeconds}s, captures=${batch.captures.length}, errors=${batch.serverErrors.length}, lint=${batch.lintFindings.length})`
    );
    for (const c of batch.captures) {
      console.log(`  capture -> ${c.path}`);
    }
  } finally {
    await manager.stop();
  }
}
async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "doctor":
      await cmdDoctor(args);
      break;
    case "init":
      await cmdInit(args);
      break;
    case "run":
      await cmdRun(args);
      break;
    case "watch":
      await cmdWatch(args);
      break;
    case "diff":
      await cmdDiff(args);
      break;
    case "compare":
      await cmdCompare(args);
      break;
    case "compose":
      await cmdCompose(args);
      break;
    case "smoke":
      await cmdSmoke(args);
      break;
    case "smoke-m1":
      await cmdSmokeM1(args);
      break;
    case "smoke-fabric":
      await cmdSmokeMod("fabric", args);
      break;
    case "smoke-neoforge":
      await cmdSmokeMod("neoforge", args);
      break;
    case "mcp":
      await runStdioMcpServer();
      break;
    case "stop":
      await cmdStop();
      break;
    case "help":
    case "--help":
    case "-h":
    case void 0:
      console.log(`spyglass <command>

Commands:
  doctor   [--mc 26.3] [--provision] [--loader paper|fabric|neoforge|all]
                                                 Check toolchain & provision MC 26.3 / Fabric / NeoForge / Paper
  init     [--loader paper|fabric|neoforge] [--out spyglass.yaml] [--force]
                                                 Scaffold a starter spyglass.yaml shotfile
  run      <shotfile.yaml> [--update-baselines] [--visible]
                                                 Run declarative scenes, linters, and visual diffs
  watch    <shotfile.yaml>                       Keep session alive and re-run on plugin/mod rebuild
  stop                                           Terminate any running Spyglass client or server processes
  diff     <base.png> <actual.png> [--out p.png] Compare two screenshots and emit a diff heatmap
  compare  <left.png> <right.png> --out c.png    Render a split-screen or side-by-side showcase card
  compose  <c1.mp4> <c2.mp4> --out trailer.mp4   Stitch clips with crossfades, title cards & soundtrack
  mcp                                            Start Spyglass MCP server over stdio
  smoke / smoke-m1 / smoke-fabric / smoke-neoforge
                                                 Run built-in end-to-end verification tests`);
      break;
    default:
      console.error(`Unknown command: ${cmd}`);
      process.exitCode = 1;
  }
}
main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

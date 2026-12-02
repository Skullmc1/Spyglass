import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

const execFileAsync = promisify(execFile);

export type ShowcaseBackdrop = "blurred_world" | "dark_studio" | "gradient_slate" | "transparent";

export interface ShowcaseCardOptions {
  backdrop?: ShowcaseBackdrop;
  worldBackdropPng?: Buffer;
  title?: string;
  subtitle?: string;
  padding?: number;
}

export interface ShowcaseCardResult {
  buffer: Buffer;
  width: number;
  height: number;
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

/**
 * Renders a crisp publication-ready marketing card (GUI or feature showcase)
 * with soft drop shadow, optional blurred world or gradient backdrop, and optional title banner.
 */
export async function renderShowcaseCard(
  foregroundPng: Buffer,
  options?: ShowcaseCardOptions,
): Promise<ShowcaseCardResult> {
  const backdrop = options?.backdrop ?? (options?.worldBackdropPng ? "blurred_world" : "gradient_slate");
  const padding = options?.padding ?? 48;
  const hasHeader = Boolean(options?.title || options?.subtitle);
  const headerH = hasHeader ? (options?.subtitle ? 74 : 48) : 0;

  const fgMeta = await sharp(foregroundPng).metadata();
  const fgW = fgMeta.width ?? 1;
  const fgH = fgMeta.height ?? 1;

  const cardW = fgW + padding * 2;
  const cardH = fgH + padding * 2 + headerH;

  let base: sharp.Sharp;
  if (backdrop === "transparent") {
    base = sharp({
      create: { width: cardW, height: cardH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    });
  } else if (backdrop === "blurred_world" && options?.worldBackdropPng) {
    const blurred = await sharp(options.worldBackdropPng)
      .resize(cardW, cardH, { fit: "cover" })
      .blur(14)
      .modulate({ brightness: 0.72, saturation: 1.08 })
      .png()
      .toBuffer();
    base = sharp(blurred);
  } else if (backdrop === "dark_studio") {
    base = sharp({
      create: { width: cardW, height: cardH, channels: 4, background: { r: 9, g: 9, b: 11, alpha: 1 } },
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
    base = sharp(Buffer.from(gradSvg, "utf8"));
  }

  const fgLeft = padding;
  const fgTop = padding + headerH;

  // Soft drop shadow + subtle hairline border + optional title SVG
  const shadowPad = 14;
  const headerSvgParts: string[] = [];
  if (options?.title) {
    headerSvgParts.push(
      `<text x="${cardW / 2}" y="${padding + 22}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="24" font-weight="700" letter-spacing="-0.4" fill="#fafafa">${escapeXml(options.title)}</text>`,
    );
  }
  if (options?.subtitle) {
    headerSvgParts.push(
      `<text x="${cardW / 2}" y="${padding + 48}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="14" font-weight="400" fill="#a1a1aa">${escapeXml(options.subtitle)}</text>`,
    );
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

  const buffer = await base
    .composite([
      { input: Buffer.from(chromeSvg, "utf8"), left: 0, top: 0 },
      { input: foregroundPng, left: fgLeft, top: fgTop },
    ])
    .png()
    .toBuffer();

  void shadowPad;
  return { buffer, width: cardW, height: cardH };
}

export type ComparisonMode = "split" | "side_by_side";

export interface ComparisonCardOptions {
  mode?: ComparisonMode;
  splitRatio?: number;
  leftLabel?: string;
  rightLabel?: string;
  title?: string;
  subtitle?: string;
  backdrop?: Exclude<ShowcaseBackdrop, "blurred_world">;
  padding?: number;
  maxWidth?: number;
}

export interface ComparisonCardResult {
  buffer: Buffer;
  width: number;
  height: number;
  mode: ComparisonMode;
}

function buildBackdropBuffer(
  width: number,
  height: number,
  backdrop: Exclude<ShowcaseBackdrop, "blurred_world">,
): sharp.Sharp {
  if (backdrop === "transparent") {
    return sharp({
      create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    });
  }
  if (backdrop === "dark_studio") {
    return sharp({
      create: { width, height, channels: 4, background: { r: 9, g: 9, b: 11, alpha: 1 } },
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
  return sharp(Buffer.from(gradSvg, "utf8"));
}

function badgeSvg(
  label: string,
  x: number,
  y: number,
  align: "left" | "right",
  _accentColor?: string,
): string {
  const approxW = Math.max(72, Math.round(label.length * 7.8 + 28));
  const h = 28;
  const rx = align === "right" ? x - approxW : x;
  return `
    <g>
      <rect x="${rx}" y="${y}" width="${approxW}" height="${h}" rx="14" fill="rgba(9,9,11,0.84)" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>
      <text x="${rx + approxW / 2}" y="${y + 18.5}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="12.5" font-weight="600" letter-spacing="0.2" fill="#f4f4f5">${escapeXml(label)}</text>
    </g>`;
}

/**
 * Renders a publication-ready side-by-side or split-screen comparison graphic
 * (e.g. Vanilla vs BSL Shaders, Before vs After, Default vs VIP Rank).
 */
export async function renderComparisonCard(
  leftPng: Buffer,
  rightPng: Buffer,
  options?: ComparisonCardOptions,
): Promise<ComparisonCardResult> {
  const mode: ComparisonMode = options?.mode ?? "split";
  const backdrop = options?.backdrop ?? "gradient_slate";
  const padding = options?.padding ?? 36;
  const leftLabel = options?.leftLabel ?? "Before";
  const rightLabel = options?.rightLabel ?? "After";
  const hasHeader = Boolean(options?.title || options?.subtitle);
  const headerH = hasHeader ? (options?.subtitle ? 68 : 44) : 0;

  const [lMeta, rMeta] = await Promise.all([sharp(leftPng).metadata(), sharp(rightPng).metadata()]);
  let frameW = Math.max(lMeta.width ?? 1, rMeta.width ?? 1);
  let frameH = Math.max(lMeta.height ?? 1, rMeta.height ?? 1);

  if (options?.maxWidth) {
    const targetSingleW =
      mode === "side_by_side"
        ? Math.max(160, Math.floor((options.maxWidth - padding * 2 - 20) / 2))
        : Math.max(160, options.maxWidth - padding * 2);
    if (frameW > targetSingleW) {
      const scale = targetSingleW / frameW;
      frameW = Math.max(16, Math.round(frameW * scale));
      frameH = Math.max(16, Math.round(frameH * scale));
    }
  }

  const [normLeft, normRight] = await Promise.all([
    sharp(leftPng).resize(frameW, frameH, { fit: "cover" }).png().toBuffer(),
    sharp(rightPng).resize(frameW, frameH, { fit: "cover" }).png().toBuffer(),
  ]);

  const gap = 20;
  const contentW = mode === "side_by_side" ? frameW * 2 + gap : frameW;
  const cardW = contentW + padding * 2;
  const cardH = frameH + padding * 2 + headerH;

  const headerParts: string[] = [];
  if (options?.title) {
    headerParts.push(
      `<text x="${cardW / 2}" y="${padding + 20}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="24" font-weight="700" letter-spacing="-0.4" fill="#fafafa">${escapeXml(options.title)}</text>`,
    );
  }
  if (options?.subtitle) {
    headerParts.push(
      `<text x="${cardW / 2}" y="${padding + 44}" text-anchor="middle" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="14" font-weight="400" fill="#a1a1aa">${escapeXml(options.subtitle)}</text>`,
    );
  }

  const topY = padding + headerH;
  const base = buildBackdropBuffer(cardW, cardH, backdrop);

  if (mode === "side_by_side") {
    const leftX = padding;
    const rightX = padding + frameW + gap;
    const chromeSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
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

    const buffer = await base
      .composite([
        { input: Buffer.from(chromeSvg, "utf8"), left: 0, top: 0 },
        { input: normLeft, left: leftX, top: topY },
        { input: normRight, left: rightX, top: topY },
        { input: Buffer.from(badgesSvg, "utf8"), left: 0, top: 0 },
      ])
      .png()
      .toBuffer();

    return { buffer, width: cardW, height: cardH, mode };
  }

  // Split-screen mode
  const ratio = Math.max(0.1, Math.min(0.9, options?.splitRatio ?? 0.5));
  const splitX = Math.max(1, Math.min(frameW - 1, Math.round(frameW * ratio)));
  const rightWidth = frameW - splitX;

  const rightSlice = await sharp(normRight)
    .extract({ left: splitX, top: 0, width: rightWidth, height: frameH })
    .png()
    .toBuffer();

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

  const buffer = await base
    .composite([
      { input: Buffer.from(chromeSvg, "utf8"), left: 0, top: 0 },
      { input: normLeft, left: frameX, top: topY },
      { input: rightSlice, left: dividerX, top: topY },
      { input: Buffer.from(overlaySvg, "utf8"), left: 0, top: 0 },
    ])
    .png()
    .toBuffer();

  return { buffer, width: cardW, height: cardH, mode };
}

export type MotionFormat = "webp" | "gif" | "mp4";

export interface EncodeAnimationOptions {
  format: MotionFormat;
  fps?: number;
  outputPath: string;
  maxWidth?: number;
}

export interface EncodeAnimationResult {
  outputPath: string;
  format: MotionFormat;
  frameCount: number;
  fps: number;
  sizeBytes: number;
}

export async function findFfmpeg(): Promise<string | null> {
  const candidate = process.env.SPYGLASS_FFMPEG ?? "ffmpeg";
  try {
    await execFileAsync(candidate, ["-version"], { timeout: 5000 });
    return candidate;
  } catch {
    return null;
  }
}

export async function encodeAnimation(
  framePngs: Buffer[],
  options: EncodeAnimationOptions,
): Promise<EncodeAnimationResult> {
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
      await fsp.writeFile(path.join(tmpDir, fname), framePngs[i]!);
    }

    const inputPattern = path.join(tmpDir, "frame_%04d.png");
    const scaleFilter = options.maxWidth
      ? `scale='min(${options.maxWidth},iw)':-2:flags=lanczos`
      : "scale=trunc(iw/2)*2:trunc(ih/2)*2";

    let args: string[];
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
        outPath,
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
        outPath,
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
        outPath,
      ];
    }

    await execFileAsync(ffmpeg, args, { timeout: 120_000 });
    const stat = await fsp.stat(outPath);
    return {
      outputPath: outPath,
      format: options.format,
      frameCount: framePngs.length,
      fps,
      sizeBytes: stat.size,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

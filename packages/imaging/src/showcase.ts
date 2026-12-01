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
      create: { width: cardW, height: cardH, channels: 4, background: { r: 15, g: 23, b: 42, alpha: 1 } },
    });
  } else {
    const gradSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="50%" stop-color="#1e293b"/>
          <stop offset="100%" stop-color="#1e1b4b"/>
        </linearGradient>
      </defs>
      <rect width="${cardW}" height="${cardH}" fill="url(#bg)"/>
    </svg>`;
    base = sharp(Buffer.from(gradSvg, "utf8"));
  }

  const fgLeft = padding;
  const fgTop = padding + headerH;

  // Soft drop shadow + subtle border + optional title SVG
  const shadowPad = 14;
  const headerSvgParts: string[] = [];
  if (options?.title) {
    headerSvgParts.push(
      `<text x="${cardW / 2}" y="${padding + 22}" text-anchor="middle" font-family="'Segoe UI', system-ui, sans-serif" font-size="24" font-weight="700" fill="#f8fafc">${escapeXml(options.title)}</text>`,
    );
  }
  if (options?.subtitle) {
    headerSvgParts.push(
      `<text x="${cardW / 2}" y="${padding + 48}" text-anchor="middle" font-family="'Segoe UI', system-ui, sans-serif" font-size="14" font-weight="500" fill="#cbd5e1">${escapeXml(options.subtitle)}</text>`,
    );
  }

  const chromeSvg = `<svg width="${cardW}" height="${cardH}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="shadow" x="-15%" y="-15%" width="130%" height="130%">
        <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000000" flood-opacity="0.55"/>
      </filter>
    </defs>
    <rect x="${fgLeft - 2}" y="${fgTop - 2}" width="${fgW + 4}" height="${fgH + 4}" rx="8" fill="#020617" filter="url(#shadow)" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/>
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

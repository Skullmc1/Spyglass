import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { findFfmpeg, MotionFormat } from "./showcase.js";

const execFileAsync = promisify(execFile);

export type TrailerTransition =
  | "fade"
  | "fadeblack"
  | "dissolve"
  | "wipeleft"
  | "wiperight"
  | "slideleft"
  | "smoothleft"
  | "circleopen"
  | "cut";

export interface TitleCardSpec {
  title: string;
  subtitle?: string;
  badge?: string;
  metaLeft?: string;
  metaRight?: string;
  durationSec?: number;
  backdrop?: "blurred_world" | "gradient_slate" | "dark_studio";
  backgroundImage?: string;
}

export interface VideoSegmentSpec {
  inputPath: string;
  title?: string;
  subtitle?: string;
  badge?: string;
  speed?: number;
  trimStartSec?: number;
  trimEndSec?: number;
  transition?: TrailerTransition;
  transitionDurationSec?: number;
}

export interface ComposeVideoOptions {
  segments: VideoSegmentSpec[];
  outputPath: string;
  format?: MotionFormat;
  width?: number;
  height?: number;
  fps?: number;
  transition?: TrailerTransition;
  transitionDurationSec?: number;
  intro?: TitleCardSpec;
  outro?: TitleCardSpec;
  audioPath?: string;
  audioVolume?: number;
  audioFadeSec?: number;
}

export interface ComposeVideoResult {
  outputPath: string;
  format: MotionFormat;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  segmentCount: number;
  sizeBytes: number;
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

async function probeDurationSec(ffmpegExe: string, filePath: string): Promise<number> {
  const ffprobe = ffmpegExe.toLowerCase().endsWith("ffmpeg.exe")
    ? ffmpegExe.slice(0, -10) + "ffprobe.exe"
    : ffmpegExe.endsWith("ffmpeg")
      ? ffmpegExe.slice(0, -6) + "ffprobe"
      : "ffprobe";
  try {
    const { stdout } = await execFileAsync(
      ffprobe,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        filePath,
      ],
      { timeout: 15_000 },
    );
    const val = Number.parseFloat(stdout.trim());
    if (Number.isFinite(val) && val > 0) return val;
  } catch {
    // Fallback: parse Duration from ffmpeg -i stderr (handles WebP/GIF nicely too)
  }

  try {
    const res = await execFileAsync(ffmpegExe, ["-i", filePath, "-f", "null", "-"], {
      timeout: 20_000,
    }).catch((err: { stderr?: string }) => ({ stderr: err.stderr ?? "" }));
    const stderr = res.stderr ?? "";
    const match = stderr.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g);
    const last = match?.at(-1);
    if (last) {
      const m = last.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
      if (m) {
        const secs = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        if (Number.isFinite(secs) && secs > 0) return secs;
      }
    }
  } catch {
    // fallback below
  }
  return 2.0;
}

async function extractClipFrame(
  ffmpegExe: string,
  clipPath: string,
  outPngPath: string,
  fromEnd = false,
): Promise<Buffer | null> {
  try {
    const args = fromEnd
      ? ["-y", "-sseof", "-0.4", "-i", clipPath, "-frames:v", "1", outPngPath]
      : ["-y", "-i", clipPath, "-frames:v", "1", outPngPath];
    await execFileAsync(ffmpegExe, args, { timeout: 15_000 });
    return await fsp.readFile(outPngPath);
  } catch {
    if (fromEnd) {
      return extractClipFrame(ffmpegExe, clipPath, outPngPath, false);
    }
    return null;
  }
}

function splitEditorialTitle(raw: string): [string, string | null] {
  if (raw.includes("\n")) {
    const [a, ...rest] = raw.split("\n");
    return [a!.trim(), rest.join(" ").trim() || null];
  }
  const words = raw.trim().split(/\s+/);
  if (words.length >= 2 && raw.trim().length > 14) {
    return [words[0]!, words.slice(1).join(" ")];
  }
  return [raw.trim(), null];
}

export async function renderTitleCardPng(
  width: number,
  height: number,
  spec: TitleCardSpec,
  backdropPng?: Buffer | null,
): Promise<Buffer> {
  const font = "'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif";
  const inset = Math.max(18, Math.round(Math.min(width, height) * 0.044));
  const leftX = Math.round(width * 0.075);
  const titleSize = Math.max(36, Math.round(height * 0.098));
  const subSize = Math.max(15, Math.round(height * 0.029));
  const eyebrowSize = Math.max(11, Math.round(height * 0.018));
  const metaSize = Math.max(10, Math.round(height * 0.0165));

  const [line1, line2] = splitEditorialTitle(spec.title);
  const lineGap = Math.round(titleSize * 1.08);
  const blockH =
    (spec.badge ? eyebrowSize + 28 : 0) +
    titleSize +
    (line2 ? lineGap : 0) +
    (spec.subtitle ? subSize + 32 : 0);
  let cursorY = Math.round((height - blockH) / 2) + eyebrowSize;

  const parts: string[] = [];
  parts.push(
    `<rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="12" fill="none" stroke="rgba(255,255,255,0.085)" stroke-width="1"/>`,
  );

  if (spec.badge) {
    parts.push(
      `<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${eyebrowSize}" font-weight="600" letter-spacing="2.6" fill="#a1a1aa">${escapeXml(spec.badge.toUpperCase())}</text>`,
    );
    cursorY += Math.round(titleSize * 1.18);
  } else {
    cursorY += Math.round(titleSize * 0.82);
  }

  parts.push(
    `<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${titleSize}" font-weight="700" letter-spacing="-1.6" fill="#fafafa" filter="url(#txtShadow)">${escapeXml(line1)}</text>`,
  );

  if (line2) {
    cursorY += lineGap;
    parts.push(
      `<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${titleSize}" font-weight="300" letter-spacing="-1.2" fill="#e4e4e7" filter="url(#txtShadow)">${escapeXml(line2)}</text>`,
    );
  }

  if (spec.subtitle) {
    cursorY += Math.round(subSize * 2.5);
    parts.push(
      `<text x="${leftX}" y="${cursorY}" font-family="${font}" font-size="${subSize}" font-weight="400" fill="#a1a1aa" filter="url(#txtShadow)">${escapeXml(spec.subtitle)}</text>`,
    );
  }

  const metaY = height - inset - Math.max(18, Math.round(height * 0.036));
  const metaPadX = inset + Math.max(24, Math.round(width * 0.032));
  if (spec.metaLeft) {
    parts.push(
      `<text x="${metaPadX}" y="${metaY}" font-family="${font}" font-size="${metaSize}" font-weight="500" letter-spacing="2" fill="#71717a">${escapeXml(spec.metaLeft.toUpperCase())}</text>`,
    );
  }
  if (spec.metaRight) {
    parts.push(
      `<text x="${width - metaPadX}" y="${metaY}" text-anchor="end" font-family="${font}" font-size="${metaSize}" font-weight="500" letter-spacing="2" fill="#71717a">${escapeXml(spec.metaRight.toUpperCase())}</text>`,
    );
  }

  const useBlurredWorld = spec.backdrop !== "dark_studio" && spec.backdrop !== "gradient_slate" && Boolean(backdropPng);

  if (useBlurredWorld && backdropPng) {
    const blurredBg = await sharp(backdropPng)
      .resize(width, height, { fit: "cover" })
      .blur(Math.max(12, Math.round(height * 0.028)))
      .modulate({ brightness: 0.44, saturation: 0.56 })
      .png()
      .toBuffer();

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

    return sharp(blurredBg)
      .composite([{ input: Buffer.from(overlaySvg, "utf8"), left: 0, top: 0 }])
      .png()
      .toBuffer();
  }

  const solidBg =
    spec.backdrop === "dark_studio"
      ? `<rect width="${width}" height="${height}" fill="#09090b"/>`
      : `<linearGradient id="onyxBg" x1="0%" y1="0%" x2="100%" y2="100%">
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
  return sharp(Buffer.from(svg, "utf8")).png().toBuffer();
}

export async function renderLowerThirdPng(
  width: number,
  height: number,
  spec: { title?: string; subtitle?: string; badge?: string },
): Promise<Buffer> {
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
  if (spec.badge) contentH += badgeSize + 8;
  if (spec.title) contentH += titleSize + (spec.subtitle ? 8 : 0);
  if (spec.subtitle) contentH += subSize + 2;
  const boxH = Math.round(contentH + innerY * 2);

  const bx = padX;
  const by = height - padBottom - boxH;
  const textX = bx + innerX;

  const lines: string[] = [];
  let cursorY = by + innerY;
  if (spec.badge) {
    lines.push(
      `<text x="${textX}" y="${cursorY + badgeSize - 1}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${badgeSize}" font-weight="600" letter-spacing="1.6" fill="#a1a1aa">${escapeXml(spec.badge.toUpperCase())}</text>`,
    );
    cursorY += badgeSize + 8;
  }
  if (spec.title) {
    lines.push(
      `<text x="${textX}" y="${cursorY + titleSize - 3}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${titleSize}" font-weight="600" letter-spacing="-0.3" fill="#fafafa">${escapeXml(spec.title)}</text>`,
    );
    cursorY += titleSize + 8;
  }
  if (spec.subtitle) {
    lines.push(
      `<text x="${textX}" y="${cursorY + subSize - 1}" font-family="'Segoe UI', -apple-system, BlinkMacSystemFont, sans-serif" font-size="${subSize}" font-weight="400" letter-spacing="0.1" fill="#a1a1aa">${escapeXml(spec.subtitle)}</text>`,
    );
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
  return sharp(Buffer.from(svg, "utf8")).png().toBuffer();
}

/**
 * Stitches multiple Spyglass video clips (MP4 / WebP / GIF) into a single polished trailer
 * with optional intro/outro title cards, per-shot lower-third captions, speed ramps,
 * xfade crossfade transitions, and an optional background soundtrack.
 */
export async function composeVideo(options: ComposeVideoOptions): Promise<ComposeVideoResult> {
  if (!options.segments || options.segments.length === 0) {
    throw new Error("composeVideo requires at least one segment");
  }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) {
    throw new Error("ffmpeg not found on PATH (required for compose_video).");
  }

  const format: MotionFormat = options.format ?? "mp4";
  const width = Math.max(160, Math.round((options.width ?? 1280) / 2) * 2);
  const height = Math.max(120, Math.round((options.height ?? 720) / 2) * 2);
  const fps = Math.max(1, Math.min(60, options.fps ?? 30));
  const defaultTransition: TrailerTransition = options.transition ?? "fade";
  const defaultTransDur = Math.max(0.1, Math.min(2.5, options.transitionDurationSec ?? 0.6));
  const outPath = path.resolve(options.outputPath);
  await fsp.mkdir(path.dirname(outPath), { recursive: true });

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-compose-"));
  try {
    interface PreparedClip {
      inputArgs: string[];
      durationSec: number;
      speed: number;
      trimStartSec?: number;
      trimEndSec?: number;
      overlayPath?: string;
      transition: TrailerTransition;
      transitionDurationSec: number;
    }

    const prepared: PreparedClip[] = [];

    if (options.intro) {
      const introDur = Math.max(0.5, options.intro.durationSec ?? 2.2);
      let introBg: Buffer | null = null;
      if (options.intro.backdrop !== "dark_studio" && options.intro.backdrop !== "gradient_slate") {
        if (options.intro.backgroundImage) {
          introBg = await fsp.readFile(path.resolve(options.intro.backgroundImage)).catch(() => null);
        } else {
          introBg = await extractClipFrame(
            ffmpeg,
            path.resolve(options.segments[0]!.inputPath),
            path.join(tmpDir, "intro_bg.png"),
            false,
          );
        }
      }
      const introPng = await renderTitleCardPng(width, height, options.intro, introBg);
      const introPath = path.join(tmpDir, "intro.png");
      await fsp.writeFile(introPath, introPng);
      prepared.push({
        inputArgs: ["-loop", "1", "-t", introDur.toFixed(3), "-framerate", String(fps), "-i", introPath],
        durationSec: introDur,
        speed: 1,
        transition: defaultTransition,
        transitionDurationSec: defaultTransDur,
      });
    }

    for (let i = 0; i < options.segments.length; i++) {
      const seg = options.segments[i]!;
      const absInput = path.resolve(seg.inputPath);
      await fsp.access(absInput);
      const rawDur = await probeDurationSec(ffmpeg, absInput);
      const speed = Math.max(0.1, Math.min(8, seg.speed ?? 1));
      const start = Math.max(0, seg.trimStartSec ?? 0);
      const end = seg.trimEndSec !== undefined ? Math.min(rawDur, Math.max(start + 0.2, seg.trimEndSec)) : rawDur;
      const effectiveDur = Math.max(0.25, (end - start) / speed);

      let overlayPath: string | undefined;
      if (seg.title || seg.subtitle || seg.badge) {
        const ovBuf = await renderLowerThirdPng(width, height, {
          title: seg.title,
          subtitle: seg.subtitle,
          badge: seg.badge,
        });
        overlayPath = path.join(tmpDir, `lower_third_${i}.png`);
        await fsp.writeFile(overlayPath, ovBuf);
      }

      prepared.push({
        inputArgs: ["-i", absInput],
        durationSec: effectiveDur,
        speed,
        trimStartSec: start > 0 ? start : undefined,
        trimEndSec: seg.trimEndSec !== undefined ? end : undefined,
        overlayPath,
        transition: seg.transition ?? defaultTransition,
        transitionDurationSec: Math.max(0.1, Math.min(2.5, seg.transitionDurationSec ?? defaultTransDur)),
      });
    }

    if (options.outro) {
      const outroDur = Math.max(0.5, options.outro.durationSec ?? 2.4);
      let outroBg: Buffer | null = null;
      if (options.outro.backdrop !== "dark_studio" && options.outro.backdrop !== "gradient_slate") {
        if (options.outro.backgroundImage) {
          outroBg = await fsp.readFile(path.resolve(options.outro.backgroundImage)).catch(() => null);
        } else {
          outroBg = await extractClipFrame(
            ffmpeg,
            path.resolve(options.segments[options.segments.length - 1]!.inputPath),
            path.join(tmpDir, "outro_bg.png"),
            true,
          );
        }
      }
      const outroPng = await renderTitleCardPng(width, height, options.outro, outroBg);
      const outroPath = path.join(tmpDir, "outro.png");
      await fsp.writeFile(outroPath, outroPng);
      prepared.push({
        inputArgs: ["-loop", "1", "-t", outroDur.toFixed(3), "-framerate", String(fps), "-i", outroPath],
        durationSec: outroDur,
        speed: 1,
        transition: defaultTransition,
        transitionDurationSec: defaultTransDur,
      });
    }

    const args: string[] = ["-y", "-hide_banner", "-loglevel", "warning"];
    const clipInputIdx: number[] = [];
    const overlayInputIdx: Array<number | null> = [];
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

    let audioInputIndex: number | null = null;
    if (options.audioPath && format === "mp4") {
      const absAudio = path.resolve(options.audioPath);
      await fsp.access(absAudio);
      audioInputIndex = nextInput++;
      args.push("-stream_loop", "-1", "-i", absAudio);
    }

    const filterParts: string[] = [];
    const normalizedLabels: string[] = [];

    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i]!;
      const inIdx = clipInputIdx[i]!;
      const chain: string[] = [];
      if (p.trimStartSec !== undefined || p.trimEndSec !== undefined) {
        const parts: string[] = [];
        if (p.trimStartSec !== undefined) parts.push(`start=${p.trimStartSec.toFixed(3)}`);
        if (p.trimEndSec !== undefined) parts.push(`end=${p.trimEndSec.toFixed(3)}`);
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
      if (ovIdx !== null && ovIdx !== undefined) {
        const outLabel = `vseg${i}`;
        const showStart = Math.min(0.25, p.durationSec * 0.15).toFixed(3);
        const showEnd = Math.max(0.2, p.durationSec - 0.25).toFixed(3);
        filterParts.push(
          `[${baseLabel}][${ovIdx}:v]overlay=0:0:shortest=1:enable='between(t,${showStart},${showEnd})',format=yuv420p[${outLabel}]`,
        );
        normalizedLabels.push(outLabel);
      } else {
        const outLabel = `vseg${i}`;
        filterParts.push(`[${baseLabel}]format=yuv420p[${outLabel}]`);
        normalizedLabels.push(outLabel);
      }
    }

    let finalVideoLabel: string;
    let totalDurationSec = prepared[0]!.durationSec;

    if (prepared.length === 1) {
      finalVideoLabel = normalizedLabels[0]!;
    } else {
      let currentLabel = normalizedLabels[0]!;
      for (let i = 1; i < prepared.length; i++) {
        const nextClip = prepared[i]!;
        const nextLabel = normalizedLabels[i]!;
        const outLabel = i === prepared.length - 1 ? "vout" : `vx${i}`;
        const tr = nextClip.transition;

        if (tr === "cut") {
          filterParts.push(`[${currentLabel}][${nextLabel}]concat=n=2:v=1:a=0[${outLabel}]`);
          totalDurationSec += nextClip.durationSec;
        } else {
          const maxSafe = Math.max(0.1, Math.min(totalDurationSec - 0.05, nextClip.durationSec - 0.05) * 0.8);
          const transDur = Math.min(nextClip.transitionDurationSec, maxSafe);
          const offset = Math.max(0.05, totalDurationSec - transDur);
          filterParts.push(
            `[${currentLabel}][${nextLabel}]xfade=transition=${tr}:duration=${transDur.toFixed(3)}:offset=${offset.toFixed(3)}[${outLabel}]`,
          );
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
      filterParts.push(
        `[${audioInputIndex}:a]atrim=0:${totalDurationSec.toFixed(3)},asetpts=PTS-STARTPTS,volume=${vol.toFixed(2)},afade=t=in:st=0:d=${fadeSec.toFixed(2)},afade=t=out:st=${fadeOutStart.toFixed(2)}:d=${fadeSec.toFixed(2)}[aout]`,
      );
    }

    if (format === "gif") {
      filterParts.push(
        `[${finalVideoLabel}]split[gs0][gs1];[gs0]palettegen=max_colors=256:stats_mode=diff[gp];[gs1][gp]paletteuse=dither=bayer:bayer_scale=3[vfinal]`,
      );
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

    await execFileAsync(ffmpeg, args, { timeout: 180_000 });
    const stat = await fsp.stat(outPath);

    return {
      outputPath: outPath,
      format,
      width,
      height,
      fps,
      durationSec: Number(totalDurationSec.toFixed(2)),
      segmentCount: options.segments.length,
      sizeBytes: stat.size,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

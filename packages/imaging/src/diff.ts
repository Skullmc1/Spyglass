import sharp from "sharp";
import { composeContactSheet } from "./contact-sheet.js";

export interface DiffOptions {
  /** Per-channel delta (0..255) above which a pixel counts as changed. Default 12. */
  pixelThreshold?: number;
  /** Maximum percentage (0..100) of changed pixels allowed to pass. Default 0.5. */
  maxDiffPercent?: number;
  /** Whether to generate a 3-panel side-by-side Baseline | Actual | Heatmap PNG. Default true. */
  generateHeatmap?: boolean;
}

export interface DiffResult {
  passed: boolean;
  sameDimensions: boolean;
  width: number;
  height: number;
  totalPixels: number;
  diffPixels: number;
  diffPercent: number;
  similarity: number;
  heatmapBuffer?: Buffer;
}

export async function diffImages(
  baselinePng: Buffer,
  actualPng: Buffer,
  options?: DiffOptions,
): Promise<DiffResult> {
  const pixelThreshold = options?.pixelThreshold ?? 12;
  const maxDiffPercent = options?.maxDiffPercent ?? 0.5;
  const generateHeatmap = options?.generateHeatmap !== false;

  const baseRaw = await sharp(baselinePng).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const actMeta = await sharp(actualPng).metadata();

  const w = baseRaw.info.width;
  const h = baseRaw.info.height;
  const sameDimensions = actMeta.width === w && actMeta.height === h;

  const actRaw = sameDimensions
    ? await sharp(actualPng).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    : await sharp(actualPng)
        .resize(w, h, { fit: "contain", background: { r: 255, g: 0, b: 128, alpha: 1 } })
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

  const totalPixels = w * h;
  const heatRaw = Buffer.alloc(totalPixels * 4);

  let diffPixels = 0;
  let totalError = 0;

  for (let i = 0; i < totalPixels; i++) {
    const off = i * 4;
    const dr = Math.abs(baseRaw.data[off]! - actRaw.data[off]!);
    const dg = Math.abs(baseRaw.data[off + 1]! - actRaw.data[off + 1]!);
    const db = Math.abs(baseRaw.data[off + 2]! - actRaw.data[off + 2]!);
    const da = Math.abs(baseRaw.data[off + 3]! - actRaw.data[off + 3]!);
    const maxDelta = Math.max(dr, dg, db, da);
    totalError += (dr + dg + db) / (3 * 255);

    if (maxDelta > pixelThreshold) {
      diffPixels++;
      // Vivid magenta/red highlight for changed pixels
      heatRaw[off] = 244;
      heatRaw[off + 1] = 63;
      heatRaw[off + 2] = 94;
      heatRaw[off + 3] = 255;
    } else {
      // Dimmed grayscale context so diff stands out
      const lum = Math.round(
        (actRaw.data[off]! * 0.299 + actRaw.data[off + 1]! * 0.587 + actRaw.data[off + 2]! * 0.114) *
          0.32,
      );
      heatRaw[off] = lum;
      heatRaw[off + 1] = lum;
      heatRaw[off + 2] = lum;
      heatRaw[off + 3] = 255;
    }
  }

  const diffPercent = totalPixels > 0 ? (diffPixels / totalPixels) * 100 : 0;
  const similarity = totalPixels > 0 ? Math.max(0, 1 - totalError / totalPixels) : 1;
  const passed = sameDimensions && diffPercent <= maxDiffPercent;

  let heatmapBuffer: Buffer | undefined;
  if (generateHeatmap) {
    const heatPng = await sharp(heatRaw, { raw: { width: w, height: h, channels: 4 } })
      .png()
      .toBuffer();
    const composite = await composeContactSheet(
      [
        { label: "Baseline", image: baselinePng },
        { label: "Actual", image: actualPng },
        { label: `Diff (${diffPercent.toFixed(2)}% changed)`, image: heatPng },
      ],
      { columns: 3, maxTileWidth: 640 },
    );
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
    heatmapBuffer,
  };
}

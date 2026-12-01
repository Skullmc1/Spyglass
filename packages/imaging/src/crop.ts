import sharp from "sharp";
import { BoundingBox2D } from "@spyglass/protocol";

export function clampBox(
  box: BoundingBox2D,
  imageWidth: number,
  imageHeight: number,
  padding = 0,
): BoundingBox2D {
  const left = Math.max(0, Math.floor(box.x - padding));
  const top = Math.max(0, Math.floor(box.y - padding));
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width + padding));
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height + padding));
  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

export interface CropResult {
  buffer: Buffer;
  width: number;
  height: number;
  box: BoundingBox2D;
}

export async function cropRegion(
  pngBuffer: Buffer,
  box: BoundingBox2D,
  options?: { padding?: number },
): Promise<CropResult> {
  const meta = await sharp(pngBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW <= 0 || imgH <= 0) {
    throw new Error("Invalid input image dimensions");
  }

  const clamped = clampBox(box, imgW, imgH, options?.padding ?? 0);
  const out = await sharp(pngBuffer)
    .extract({
      left: clamped.x,
      top: clamped.y,
      width: clamped.width,
      height: clamped.height,
    })
    .png()
    .toBuffer();

  return {
    buffer: out,
    width: clamped.width,
    height: clamped.height,
    box: clamped,
  };
}

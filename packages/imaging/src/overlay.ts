import sharp from "sharp";
import { BoundingBox2D, ScreenState } from "@spyglass/protocol";

export interface SlotOverlayOptions {
  /** Offset of the cropped image relative to full framebuffer (0,0 for full frame). */
  cropOrigin?: { x: number; y: number };
  guiScale: number;
}

/**
 * Draws high-contrast slot index labels and bounding boxes onto a GUI screenshot
 * so AI agents can immediately see exact slot indices and pixel geometry.
 */
export async function renderSlotOverlay(
  pngBuffer: Buffer,
  screen: ScreenState,
  options: SlotOverlayOptions,
): Promise<Buffer> {
  const meta = await sharp(pngBuffer).metadata();
  const imgW = meta.width ?? 0;
  const imgH = meta.height ?? 0;
  if (imgW <= 0 || imgH <= 0) {
    throw new Error("Invalid image for slot overlay");
  }

  const ox = options.cropOrigin?.x ?? 0;
  const oy = options.cropOrigin?.y ?? 0;
  const scale = Math.max(1, options.guiScale);
  const slotPx = 16 * scale;

  const parts: string[] = [];

  if (screen.bounds) {
    const gx = screen.bounds.x - ox;
    const gy = screen.bounds.y - oy;
    const gw = screen.bounds.width;
    const gh = screen.bounds.height;
    parts.push(
      `<rect x="${gx}" y="${gy}" width="${gw}" height="${gh}" fill="none" stroke="#f59e0b" stroke-width="2" stroke-dasharray="6,4" />`,
    );
    const label = `${screen.title} (${gw}x${gh}px, scale=${scale})`;
    const badgeW = Math.min(imgW, label.length * 7 + 14);
    const bannerY = gy >= 22 ? gy - 20 : Math.max(2, Math.min(imgH - 20, gy + gh - 20));
    const bannerX = gy >= 22 ? Math.max(0, gx) : Math.max(0, Math.min(imgW - badgeW, gx + gw - badgeW - 2));
    parts.push(
      `<rect x="${bannerX}" y="${bannerY}" width="${badgeW}" height="18" rx="3" fill="rgba(15,23,42,0.88)" />`,
      `<text x="${bannerX + 6}" y="${bannerY + 13}" font-family="Consolas, monospace" font-size="11" font-weight="700" fill="#fbbf24">${escapeXml(label)}</text>`,
    );
  }

  const fontSize = Math.max(10, Math.min(14, Math.round(slotPx * 0.3)));
  for (const s of screen.slots) {
    if (s.x === undefined || s.y === undefined) continue;
    const sx = s.x * scale - ox;
    const sy = s.y * scale - oy;
    const isFiller = s.itemId.includes("glass_pane") && (!s.displayName || s.displayName.trim() === "");
    const stroke = isFiller ? "rgba(148,163,184,0.45)" : "#38bdf8";
    const badgeFill = isFiller ? "rgba(15,23,42,0.65)" : "rgba(2,132,199,0.9)";
    const textFill = isFiller ? "#cbd5e1" : "#ffffff";

    parts.push(
      `<rect x="${sx}" y="${sy}" width="${slotPx}" height="${slotPx}" fill="none" stroke="${stroke}" stroke-width="${isFiller ? 1 : 2}" />`,
      `<rect x="${sx + 1}" y="${sy + 1}" width="${Math.max(18, String(s.slot).length * 8 + 6)}" height="${fontSize + 4}" rx="2" fill="${badgeFill}" />`,
      `<text x="${sx + 4}" y="${sy + fontSize + 1}" font-family="Consolas, monospace" font-size="${fontSize}" font-weight="700" fill="${textFill}">${s.slot}</text>`,
    );
  }

  const svg = `<svg width="${imgW}" height="${imgH}" xmlns="http://www.w3.org/2000/svg">${parts.join("")}</svg>`;
  return sharp(pngBuffer)
    .composite([{ input: Buffer.from(svg, "utf8"), left: 0, top: 0 }])
    .png()
    .toBuffer();
}

export function normalizeCropOrigin(box?: BoundingBox2D): { x: number; y: number } {
  return box ? { x: box.x, y: box.y } : { x: 0, y: 0 };
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

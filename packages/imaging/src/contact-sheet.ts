import sharp from "sharp";

export interface ContactSheetTile {
  label: string;
  image: Buffer;
}

export interface ContactSheetOptions {
  columns?: number;
  maxTileWidth?: number;
  gap?: number;
  padding?: number;
  labelHeight?: number;
  background?: { r: number; g: number; b: number; alpha: number };
}

export interface ContactSheetResult {
  buffer: Buffer;
  width: number;
  height: number;
  tileCount: number;
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function makeLabelSvg(width: number, height: number, label: string): Buffer {
  const safe = escapeXml(label.length > 64 ? `${label.slice(0, 61)}...` : label);
  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <rect x="0" y="0" width="${width}" height="${height}" fill="#1e293b" />
    <text x="10" y="${Math.round(height * 0.68)}" font-family="Consolas, 'Segoe UI', monospace" font-size="14" font-weight="600" fill="#e2e8f0">${safe}</text>
  </svg>`;
  return Buffer.from(svg, "utf8");
}

export async function composeContactSheet(
  tiles: ContactSheetTile[],
  options?: ContactSheetOptions,
): Promise<ContactSheetResult> {
  if (tiles.length === 0) {
    throw new Error("composeContactSheet requires at least one tile");
  }

  const columns = Math.max(1, Math.min(options?.columns ?? 2, tiles.length));
  const maxTileWidth = options?.maxTileWidth ?? 640;
  const gap = options?.gap ?? 16;
  const padding = options?.padding ?? 16;
  const labelHeight = options?.labelHeight ?? 28;
  const background = options?.background ?? { r: 15, g: 23, b: 42, alpha: 1 };

  const prepared: Array<{ label: string; buf: Buffer; w: number; h: number }> = [];
  for (const t of tiles) {
    const meta = await sharp(t.image).metadata();
    const rawW = meta.width ?? 1;
    const rawH = meta.height ?? 1;
    if (rawW > maxTileWidth) {
      const resized = await sharp(t.image)
        .resize({ width: maxTileWidth, kernel: sharp.kernel.nearest })
        .png()
        .toBuffer({ resolveWithObject: true });
      prepared.push({
        label: t.label,
        buf: resized.data,
        w: resized.info.width,
        h: resized.info.height,
      });
    } else {
      prepared.push({ label: t.label, buf: t.image, w: rawW, h: rawH });
    }
  }

  const rows = Math.ceil(prepared.length / columns);
  const colWidths = new Array<number>(columns).fill(0);
  const rowHeights = new Array<number>(rows).fill(0);

  for (let i = 0; i < prepared.length; i++) {
    const r = Math.floor(i / columns);
    const c = i % columns;
    const item = prepared[i]!;
    colWidths[c] = Math.max(colWidths[c]!, item.w);
    rowHeights[r] = Math.max(rowHeights[r]!, item.h + labelHeight);
  }

  const totalWidth =
    padding * 2 + colWidths.reduce((a, b) => a + b, 0) + gap * (columns - 1);
  const totalHeight =
    padding * 2 + rowHeights.reduce((a, b) => a + b, 0) + gap * (rows - 1);

  const composites: sharp.OverlayOptions[] = [];
  for (let i = 0; i < prepared.length; i++) {
    const r = Math.floor(i / columns);
    const c = i % columns;
    const item = prepared[i]!;
    const cellW = colWidths[c]!;

    const left =
      padding + colWidths.slice(0, c).reduce((a, b) => a + b, 0) + gap * c;
    const top =
      padding + rowHeights.slice(0, r).reduce((a, b) => a + b, 0) + gap * r;

    composites.push({
      input: makeLabelSvg(cellW, labelHeight, item.label),
      left,
      top,
    });
    composites.push({
      input: item.buf,
      left,
      top: top + labelHeight,
    });
  }

  const buffer = await sharp({
    create: {
      width: totalWidth,
      height: totalHeight,
      channels: 4,
      background,
    },
  })
    .composite(composites)
    .png()
    .toBuffer();

  return {
    buffer,
    width: totalWidth,
    height: totalHeight,
    tileCount: tiles.length,
  };
}

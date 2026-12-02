import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import zlib from "node:zlib";
import { SkinModel } from "@spyglass/protocol";
import { fetchJson } from "./download.js";
import { getSpyglassPaths, SpyglassPaths } from "./paths.js";

export interface ResolvedSkin {
  pngBase64: string;
  model: SkinModel;
  capeBase64?: string;
  source: "preset" | "mojang" | "url" | "file";
}

export type SkinPresetName = "knight" | "mage" | "merchant" | "cyber" | "royal" | "explorer";

interface CachedPlayerSkinMeta {
  username: string;
  model: SkinModel;
  fetchedAt: number;
  hasCape: boolean;
}

const SKIN_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, "ascii");
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width: number, height: number, rgba: Uint8Array): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([
    sig,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

type Rgba = [number, number, number, number];

function hex(h: string, a = 255): Rgba {
  const clean = h.replace("#", "");
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
    a,
  ];
}

function shade(c: Rgba, delta: number): Rgba {
  return [
    Math.max(0, Math.min(255, c[0] + delta)),
    Math.max(0, Math.min(255, c[1] + delta)),
    Math.max(0, Math.min(255, c[2] + delta)),
    c[3],
  ];
}

interface PresetPalette {
  skin: Rgba;
  hair: Rgba;
  eyes: Rgba;
  primary: Rgba;
  secondary: Rgba;
  trim: Rgba;
  pants: Rgba;
  boots: Rgba;
  hatOverlay?: Rgba;
  visor?: boolean;
}

const PRESET_PALETTES: Record<SkinPresetName, PresetPalette> = {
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
    visor: true,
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
    hatOverlay: hex("#3730a3"),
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
    hatOverlay: hex("#57534e"),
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
    visor: true,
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
    hatOverlay: hex("#f59e0b"),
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
    hatOverlay: hex("#14532d"),
  },
};

export function generatePresetSkinPng(presetName: string): Buffer {
  const key = (presetName.toLowerCase() in PRESET_PALETTES
    ? presetName.toLowerCase()
    : "knight") as SkinPresetName;
  const pal = PRESET_PALETTES[key];
  const W = 64;
  const H = 64;
  const rgba = new Uint8Array(W * H * 4);

  const setPx = (x: number, y: number, c: Rgba) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const idx = (y * W + x) * 4;
    rgba[idx] = c[0];
    rgba[idx + 1] = c[1];
    rgba[idx + 2] = c[2];
    rgba[idx + 3] = c[3];
  };

  const fill = (x0: number, y0: number, w: number, h: number, c: Rgba, noise = 0) => {
    for (let y = y0; y < y0 + h; y++) {
      for (let x = x0; x < x0 + w; x++) {
        const d = noise ? (((x * 13 + y * 7) % 5) - 2) * noise : 0;
        setPx(x, y, shade(c, d));
      }
    }
  };

  // Head base (0..31, 0..15)
  fill(8, 0, 8, 8, pal.hair, 3); // top
  fill(16, 0, 8, 8, shade(pal.skin, -12), 2); // bottom
  fill(0, 8, 8, 8, pal.hair, 3); // right side
  fill(16, 8, 8, 8, pal.hair, 3); // left side
  fill(24, 8, 8, 8, pal.hair, 3); // back
  fill(8, 8, 8, 8, pal.skin, 2); // face
  // Hairline on forehead & temples
  fill(8, 8, 8, 2, pal.hair, 2);
  setPx(8, 10, pal.hair);
  setPx(15, 10, pal.hair);
  // Eyes & mouth
  setPx(9, 12, hex("#f8fafc"));
  setPx(10, 12, pal.eyes);
  setPx(13, 12, pal.eyes);
  setPx(14, 12, hex("#f8fafc"));
  fill(10, 14, 4, 1, shade(pal.skin, -28));

  // Optional helmet / hood / crown overlay (32..63, 0..15)
  if (pal.hatOverlay) {
    if (key === "royal") {
      // Golden crown band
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

  // Torso (16..39, 16..31)
  fill(16, 16, 24, 16, pal.primary, 3);
  // Chest trim / collar / belt
  fill(20, 20, 8, 2, pal.secondary, 2);
  fill(23, 22, 2, 7, pal.trim, 2);
  fill(20, 29, 8, 2, pal.secondary, 2);
  fill(23, 29, 2, 2, pal.trim);

  // Jacket overlay (16..39, 32..47) — subtle pauldrons & hem
  fill(20, 36, 2, 4, pal.secondary, 2);
  fill(26, 36, 2, 4, pal.secondary, 2);
  fill(20, 46, 8, 2, pal.trim);

  // Right Arm (40..55, 16..31) & Left Arm (32..47, 48..63)
  const paintArm = (ox: number, oy: number) => {
    fill(ox, oy, 16, 16, pal.primary, 3);
    fill(ox, oy + 4, 16, 3, pal.secondary, 2); // shoulder
    fill(ox, oy + 11, 16, 2, pal.trim); // cuff
    fill(ox, oy + 13, 16, 3, pal.skin, 2); // hand
    fill(ox + 8, oy, 4, 4, pal.skin, 2); // hand bottom
  };
  paintArm(40, 16);
  paintArm(32, 48);

  // Right Leg (0..15, 16..31) & Left Leg (16..31, 48..63)
  const paintLeg = (ox: number, oy: number) => {
    fill(ox, oy, 16, 16, pal.pants, 3);
    fill(ox, oy + 12, 16, 4, pal.boots, 2);
    fill(ox, oy + 11, 16, 1, pal.trim);
    fill(ox + 8, oy, 4, 4, pal.boots, 2);
  };
  paintLeg(0, 16);
  paintLeg(16, 48);

  return encodeRgbaPng(W, H, rgba);
}

export function generatePresetCapePng(presetName: string): Buffer {
  const key = (presetName.toLowerCase() in PRESET_PALETTES
    ? presetName.toLowerCase()
    : "knight") as SkinPresetName;
  const pal = PRESET_PALETTES[key];
  const W = 64;
  const H = 32;
  const rgba = new Uint8Array(W * H * 4);
  const fill = (x0: number, y0: number, w: number, h: number, c: Rgba) => {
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
  // Front & back of cape (0..22, 0..17)
  fill(0, 0, 22, 17, pal.secondary);
  fill(1, 1, 10, 16, pal.primary);
  fill(1, 1, 10, 1, pal.trim);
  fill(1, 15, 10, 2, pal.trim);
  fill(4, 6, 4, 4, pal.trim);
  return encodeRgbaPng(W, H, rgba);
}

async function downloadBuffer(url: string, timeoutMs = 15_000): Promise<Buffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "Spyglass/0.4" },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching ${url}`);
    }
    return Buffer.from(await res.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

function assertPng(buf: Buffer, label: string): void {
  if (
    buf.length < 8 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    throw new Error(`Invalid PNG data for ${label}`);
  }
}

async function fetchMojangPlayerSkin(
  username: string,
  paths: SpyglassPaths,
): Promise<{ png: Buffer; model: SkinModel; cape?: Buffer }> {
  const skinsDir = path.join(paths.root, "skins");
  await fsp.mkdir(skinsDir, { recursive: true });
  const safeName = username.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
  if (!safeName) {
    throw new Error(`Invalid Minecraft username for skin lookup: "${username}"`);
  }

  const metaPath = path.join(skinsDir, `player-${safeName}.json`);
  const pngPath = path.join(skinsDir, `player-${safeName}.png`);
  const capePath = path.join(skinsDir, `player-${safeName}.cape.png`);

  try {
    const meta = JSON.parse(await fsp.readFile(metaPath, "utf8")) as CachedPlayerSkinMeta;
    if (Date.now() - meta.fetchedAt < SKIN_CACHE_TTL_MS && fs.existsSync(pngPath)) {
      const png = await fsp.readFile(pngPath);
      const cape = meta.hasCape && fs.existsSync(capePath) ? await fsp.readFile(capePath) : undefined;
      return { png, model: meta.model, cape };
    }
  } catch {
    // cache miss
  }

  let skinUrl: string | undefined;
  let capeUrl: string | undefined;
  let model: SkinModel = "classic";
  let resolvedExactName = username.trim();

  // 1. Primary: Official Mojang Minecraft Services API (with legacy api.mojang.com fallback)
  let uuid: string | undefined;
  for (const lookupUrl of [
    `https://api.minecraftservices.com/minecraft/profile/lookup/name/${encodeURIComponent(safeName)}`,
    `https://api.mojang.com/users/profiles/minecraft/${encodeURIComponent(safeName)}`,
  ]) {
    try {
      const profile = await fetchJson<{ id: string; name: string }>(lookupUrl, 12_000);
      if (profile?.id) {
        uuid = profile.id;
        resolvedExactName = profile.name || resolvedExactName;
        break;
      }
    } catch {
      // try next endpoint
    }
  }

  if (uuid) {
    try {
      const session = await fetchJson<{
        properties: Array<{ name: string; value: string }>;
      }>(
        `https://sessionserver.mojang.com/session/minecraft/profile/${encodeURIComponent(uuid)}`,
        12_000,
      );
      const texProp = session.properties.find((p) => p.name === "textures");
      if (texProp) {
        const decoded = JSON.parse(Buffer.from(texProp.value, "base64").toString("utf8")) as {
          textures?: {
            SKIN?: { url?: string; metadata?: { model?: string } };
            CAPE?: { url?: string };
          };
        };
        skinUrl = decoded.textures?.SKIN?.url;
        if (decoded.textures?.SKIN?.metadata?.model === "slim") {
          model = "slim";
        }
        capeUrl = decoded.textures?.CAPE?.url;
      }
    } catch {
      // fall through to Ashcon fallback
    }
  }

  if (!skinUrl) {
    // 2. Fallback: Ashcon Mojang proxy API
    try {
      const ashcon = await fetchJson<{
        username?: string;
        textures?: {
          slim?: boolean;
          skin?: { url?: string };
          cape?: { url?: string };
        };
      }>(`https://api.ashcon.app/mojang/v2/user/${encodeURIComponent(safeName)}`, 12_000);
      skinUrl = ashcon.textures?.skin?.url;
      capeUrl = ashcon.textures?.cape?.url;
      if (ashcon.username) resolvedExactName = ashcon.username;
      if (ashcon.textures?.slim) {
        model = "slim";
      }
    } catch {
      // handled below
    }
  }

  if (!skinUrl) {
    throw new Error(
      `Could not find a Minecraft Java Edition account named "${username}" via Mojang API.`,
    );
  }

  const png = await downloadBuffer(skinUrl);
  assertPng(png, `player:${username}`);
  await fsp.writeFile(pngPath, png);

  let cape: Buffer | undefined;
  const capeCandidates = [
    ...(capeUrl ? [capeUrl] : []),
    `http://s.optifine.net/capes/${encodeURIComponent(resolvedExactName)}.png`,
  ];
  for (const candidateUrl of capeCandidates) {
    try {
      const capeBuf = await downloadBuffer(candidateUrl, 8_000);
      assertPng(capeBuf, `player:${username} cape`);
      await fsp.writeFile(capePath, capeBuf);
      cape = capeBuf;
      break;
    } catch {
      // optional cape failure or no OptiFine cape
    }
  }

  const meta: CachedPlayerSkinMeta = {
    username: safeName,
    model,
    fetchedAt: Date.now(),
    hasCape: Boolean(cape),
  };
  await fsp.writeFile(metaPath, JSON.stringify(meta, null, 2), "utf8");
  return { png, model, cape };
}

export async function resolveCapePngBase64(
  capeSpec: string,
  options?: { baseDir?: string; paths?: SpyglassPaths },
): Promise<string> {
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
    const skinsDir = path.join(paths.root, "skins");
    await fsp.mkdir(skinsDir, { recursive: true });
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    const cachePath = path.join(skinsDir, `cape-${hash}.png`);
    if (fs.existsSync(cachePath)) {
      return (await fsp.readFile(cachePath)).toString("base64");
    }
    const buf = await downloadBuffer(url);
    assertPng(buf, url);
    await fsp.writeFile(cachePath, buf);
    return buf.toString("base64");
  }
  const filePath = options?.baseDir ? path.resolve(options.baseDir, trimmed) : path.resolve(trimmed);
  const buf = await fsp.readFile(filePath);
  assertPng(buf, filePath);
  return buf.toString("base64");
}

export async function resolveSkinSpec(
  skinSpec: string,
  options?: {
    model?: SkinModel;
    cape?: string;
    baseDir?: string;
    paths?: SpyglassPaths;
  },
): Promise<ResolvedSkin> {
  const trimmed = skinSpec.trim();
  const paths = options?.paths ?? getSpyglassPaths();
  let explicitCapeBase64 = options?.cape
    ? await resolveCapePngBase64(options.cape, options)
    : undefined;

  if (trimmed.toLowerCase().startsWith("preset:")) {
    const png = generatePresetSkinPng(trimmed.slice(7));
    return {
      pngBase64: png.toString("base64"),
      model: options?.model ?? "classic",
      capeBase64: explicitCapeBase64,
      source: "preset",
    };
  }

  if (trimmed.toLowerCase().startsWith("player:")) {
    const playerName = trimmed.slice(7).trim();
    const res = await fetchMojangPlayerSkin(playerName, paths);
    return {
      pngBase64: res.png.toString("base64"),
      model: options?.model ?? res.model,
      capeBase64: explicitCapeBase64 ?? res.cape?.toString("base64"),
      source: "mojang",
    };
  }

  if (trimmed.startsWith("url:") || /^https?:\/\//i.test(trimmed)) {
    const url = trimmed.startsWith("url:") ? trimmed.slice(4) : trimmed;
    const skinsDir = path.join(paths.root, "skins");
    await fsp.mkdir(skinsDir, { recursive: true });
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    const cachePath = path.join(skinsDir, `url-${hash}.png`);
    let buf: Buffer;
    if (fs.existsSync(cachePath)) {
      buf = await fsp.readFile(cachePath);
    } else {
      buf = await downloadBuffer(url);
      assertPng(buf, url);
      await fsp.writeFile(cachePath, buf);
    }
    return {
      pngBase64: buf.toString("base64"),
      model: options?.model ?? "classic",
      capeBase64: explicitCapeBase64,
      source: "url",
    };
  }

  const filePath = options?.baseDir ? path.resolve(options.baseDir, trimmed) : path.resolve(trimmed);
  const buf = await fsp.readFile(filePath);
  assertPng(buf, filePath);
  return {
    pngBase64: buf.toString("base64"),
    model: options?.model ?? "classic",
    capeBase64: explicitCapeBase64,
    source: "file",
  };
}

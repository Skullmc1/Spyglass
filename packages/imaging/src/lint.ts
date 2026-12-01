import sharp from "sharp";
import { ClientState } from "@spyglass/protocol";

export type LintSeverity = "error" | "warning";

export type LintCode =
  | "LEAKED_MINIMESSAGE"
  | "UNPARSED_PLACEHOLDER"
  | "RAW_LEGACY_COLOR"
  | "UNTRANSLATED_KEY"
  | "MISSING_TEXTURE"
  | "SERVER_ERROR";

export interface LintFinding {
  code: LintCode;
  severity: LintSeverity;
  surface: string;
  message: string;
  sample: string;
}

const MINIMESSAGE_TAG_RE =
  /<\/?(?:gradient(?::[^>]+)?|color(?::[^>]+)?|#[0-9a-fA-F]{6}|red|dark_red|gold|yellow|green|dark_green|aqua|dark_aqua|blue|dark_blue|light_purple|dark_purple|white|gray|dark_gray|black|bold|b|italic|i|em|underlined|u|strikethrough|st|obfuscated|obf|reset|rainbow|transition(?::[^>]+)?|hover(?::[^>]+)?|click(?::[^>]+)?|font(?::[^>]+)?|key(?::[^>]+)?|lang(?::[^>]+)?)>/i;

const PLACEHOLDER_API_RE = /%[a-z][a-z0-9_]{1,32}_[a-z0-9_.-]{1,48}%/i;
const RAW_LEGACY_RE = /(?:^|[\s([{"'])(?:&[0-9a-fk-orx]|§[0-9a-fk-orx])/i;
const UNTRANSLATED_KEY_RE = /\b(?:item|block|entity|gui|menu|message|enchantment|biome)\.[a-z0-9_]+\.[a-z0-9_.-]+\b/;

function scanText(surface: string, text: string | null | undefined, out: LintFinding[]): void {
  if (!text || text.trim().length === 0) return;

  const mm = text.match(MINIMESSAGE_TAG_RE);
  if (mm) {
    out.push({
      code: "LEAKED_MINIMESSAGE",
      severity: "error",
      surface,
      message: `Unparsed MiniMessage tag "${mm[0]}" rendered literally`,
      sample: text,
    });
  }

  const papi = text.match(PLACEHOLDER_API_RE);
  if (papi) {
    out.push({
      code: "UNPARSED_PLACEHOLDER",
      severity: "error",
      surface,
      message: `Unparsed placeholder token "${papi[0]}" rendered literally`,
      sample: text,
    });
  }

  const legacy = text.match(RAW_LEGACY_RE);
  if (legacy) {
    out.push({
      code: "RAW_LEGACY_COLOR",
      severity: "warning",
      surface,
      message: `Raw legacy color code "${legacy[0].trim()}" rendered literally`,
      sample: text,
    });
  }

  const key = text.match(UNTRANSLATED_KEY_RE);
  if (key) {
    out.push({
      code: "UNTRANSLATED_KEY",
      severity: "warning",
      surface,
      message: `Possible untranslated localization key "${key[0]}"`,
      sample: text,
    });
  }
}

export function lintClientState(
  state: ClientState,
  serverErrors: string[] = [],
  options?: { chatStartIndex?: number },
): LintFinding[] {
  const findings: LintFinding[] = [];

  if (state.screen) {
    scanText("screen.title", state.screen.title, findings);
    for (const slot of state.screen.slots) {
      scanText(`screen.slot[${slot.slot}].name`, slot.displayName, findings);
      slot.lore.forEach((line, idx) =>
        scanText(`screen.slot[${slot.slot}].lore[${idx}]`, line, findings),
      );
    }
  }

  if (state.scoreboard) {
    scanText("scoreboard.title", state.scoreboard.title, findings);
    state.scoreboard.lines.forEach((line, idx) =>
      scanText(`scoreboard.line[${idx}]`, line, findings),
    );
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
      sample: err,
    });
  }

  return findings;
}

export interface MissingTextureResult {
  detected: boolean;
  magentaBlackTransitions: number;
  magentaPixels: number;
}

/**
 * Detects Minecraft's signature missing-texture ("missingno") magenta (#F800F8)
 * and black (#000000) checkerboard pattern in a rendered PNG buffer.
 */
export async function detectMissingTexture(pngBuffer: Buffer): Promise<MissingTextureResult> {
  const { data, info } = await sharp(pngBuffer)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const isMagenta = (idx: number): boolean => {
    const r = data[idx]!;
    const g = data[idx + 1]!;
    const b = data[idx + 2]!;
    return r >= 230 && g <= 25 && b >= 230;
  };
  const isBlack = (idx: number): boolean => {
    const r = data[idx]!;
    const g = data[idx + 1]!;
    const b = data[idx + 2]!;
    return r <= 20 && g <= 20 && b <= 20;
  };

  let magentaPixels = 0;
  let transitions = 0;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (!isMagenta(idx)) continue;
      magentaPixels++;

      if (x + 1 < w && isBlack(idx + 4)) transitions++;
      if (y + 1 < h && isBlack(idx + w * 4)) transitions++;
      if (x > 0 && isBlack(idx - 4)) transitions++;
      if (y > 0 && isBlack(idx - w * 4)) transitions++;
    }
  }

  // A genuine missingno checkerboard produces dense magenta pixels directly bordering pure black
  const detected = magentaPixels >= 32 && transitions >= 12;
  return {
    detected,
    magentaBlackTransitions: transitions,
    magentaPixels,
  };
}

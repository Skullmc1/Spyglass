export interface ParsedLogLine {
  raw: string;
  level: "INFO" | "WARN" | "ERROR" | "UNKNOWN";
  isReady: boolean;
  readySeconds?: number;
  isExceptionLine: boolean;
  playerJoined?: string;
  playerLeft?: string;
}

const DONE_RE = /Done\s+\(([0-9.]+)s\)!\s+For help,\s+type\s+"help"/i;
const LEVEL_RE = /\[[^\]]*\/(INFO|WARN|ERROR)\]/i;
const JOIN_RE = /:\s+([A-Za-z0-9_]{1,16})\s+joined the game\b/;
const LEFT_RE = /:\s+([A-Za-z0-9_]{1,16})\s+left the game\b/;
const EXCEPTION_RE =
  /(^\s*at\s+[\w.$]+\(|^\s*Caused by:|Exception:|Error:|Could not pass event|Error occurred while enabling)/;

export function parseServerLogLine(raw: string): ParsedLogLine {
  const doneMatch = raw.match(DONE_RE);
  const levelMatch = raw.match(LEVEL_RE);
  const joinMatch = raw.match(JOIN_RE);
  const leftMatch = raw.match(LEFT_RE);

  const level = (levelMatch?.[1]?.toUpperCase() as ParsedLogLine["level"]) ?? "UNKNOWN";
  return {
    raw,
    level,
    isReady: Boolean(doneMatch),
    readySeconds: doneMatch ? Number.parseFloat(doneMatch[1]!) : undefined,
    isExceptionLine: level === "ERROR" || EXCEPTION_RE.test(raw),
    playerJoined: joinMatch?.[1],
    playerLeft: leftMatch?.[1],
  };
}

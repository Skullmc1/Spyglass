import { describe, expect, it } from "vitest";
import { parseServerLogLine } from "./log-parser.js";

describe("@spyglass/server log-parser", () => {
  it("detects Paper Done startup line", () => {
    const parsed = parseServerLogLine('[12:00:01 INFO]: Done (4.215s)! For help, type "help"');
    expect(parsed.isReady).toBe(true);
    expect(parsed.readySeconds).toBeCloseTo(4.215);
  });

  it("detects player join and leave", () => {
    expect(parseServerLogLine("[12:00:05 INFO]: SpyglassCam joined the game").playerJoined).toBe(
      "SpyglassCam",
    );
    expect(parseServerLogLine("[12:01:05 INFO]: SpyglassCam left the game").playerLeft).toBe(
      "SpyglassCam",
    );
  });

  it("detects error and stacktrace lines", () => {
    expect(
      parseServerLogLine("[12:00:10 ERROR]: Could not pass event InventoryClickEvent").isExceptionLine,
    ).toBe(true);
    expect(parseServerLogLine("    at com.example.Shop.onClick(Shop.java:42)").isExceptionLine).toBe(
      true,
    );
  });
});

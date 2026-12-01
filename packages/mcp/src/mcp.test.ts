import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSpyglassMcpServer, loadShotfile, RunActionSchema } from "./index.js";

describe("@spyglass/mcp", () => {
  it("validates batched action sequences including overlays and hoverSlots", () => {
    const actions = [
      { type: "command", command: "/spyglassdemo shop" },
      { type: "wait_for", event: "gui_open" },
      { type: "capture", name: "shop_gui", region: "gui", overlay: "slot_indices" },
      { type: "capture", name: "shop_sheet", region: "gui", hoverSlots: [11, 13, 15] },
      { type: "click_slot", slot: 11 },
      { type: "wait_for", event: "title", contains: "PURCHASED" },
    ];
    for (const a of actions) {
      expect(() => RunActionSchema.parse(a)).not.toThrow();
    }
  });

  it("loads and validates a declarative spyglass.yaml shotfile", async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-shotfile-"));
    const yamlPath = path.join(tmpDir, "spyglass.yaml");
    await fsp.writeFile(
      yamlPath,
      `mcVersion: "26.3"
plugin: "build/libs/demo.jar"
scenes:
  - name: shop_test
    op: true
    actions:
      - type: command
        command: "/shop"
      - type: capture
        name: shop_gui
        region: gui
        overlay: slot_indices
    assert:
      noLeakedMiniMessage: true
      baseline:
        maxDiffPercent: 0.5
`,
      "utf8",
    );

    const { config } = await loadShotfile(yamlPath);
    expect(config.mcVersion).toBe("26.3");
    expect(config.scenes).toHaveLength(1);
    expect(config.scenes[0]?.assert?.baseline?.maxDiffPercent).toBe(0.5);
    await fsp.rm(tmpDir, { recursive: true, force: true });
  });

  it("constructs MCP server cleanly with inactive default session", () => {
    const { manager } = createSpyglassMcpServer();
    const status = manager.getStatus();
    expect(status.active).toBe(false);
    expect(status.mcVersion).toBe("26.3");
  });
});

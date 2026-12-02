import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createSpyglassMcpServer, loadShotfile, RunActionSchema } from "./index.js";

describe("@spyglass/mcp", () => {
  it("validates batched action sequences including overlays, hoverSlots, and rich mod interactions", () => {
    const actions = [
      { type: "command", command: "/spyglassdemo shop" },
      { type: "wait_for", event: "gui_open" },
      { type: "capture", name: "shop_gui", region: "gui", overlay: "slot_indices" },
      { type: "capture", name: "shop_sheet", region: "gui", hoverSlots: [11, 13, 15], hoverShift: true },
      { type: "click_slot", slot: 11 },
      { type: "interact_block", x: 0, y: -59, z: 2, face: "north" },
      { type: "type_text", text: "cherry", clearFirst: true, submit: false },
      { type: "click_widget", label: "Search" },
      { type: "press_key", key: "escape" },
      { type: "wait_for", event: "title", contains: "PURCHASED" },
      {
        type: "record_path",
        name: "cinematic_flythrough",
        keyframes: [
          { x: -4, y: -58, z: -2, fov: 56, roll: -8 },
          { x: 0, y: -56, z: -4, fov: 46, roll: 0 },
          { x: 4, y: -58, z: 0, fov: 42, roll: 8 },
        ],
        lookAt: { x: 0, y: -59, z: 3 },
        timeSweep: { startTick: 500, endTick: 12500 },
        lockSimulation: true,
        simulationSpeed: 0.5,
        frames: 60,
        fps: 60,
        format: "mp4",
      },
      {
        type: "record_clip",
        name: "shop_interaction_clip",
        fps: 30,
        mode: "realtime",
        format: "mp4",
        actions: [
          { type: "command", command: "/spyglassdemo shop" },
          { type: "wait", ms: 400 },
          { type: "hover_slot", slot: 11 },
          { type: "click_slot", slot: 11 },
        ],
      },
      {
        type: "compose_video",
        name: "release_trailer",
        segments: [
          { clip: "cinematic_flythrough", title: "Dynamic Lighting", badge: "60 FPS" },
          { clip: "shop_interaction_clip", title: "Interactive Shop", transition: "fadeblack" },
        ],
        intro: { title: "Demo Plugin", subtitle: "Built with Spyglass Cinema" },
        outro: { title: "Available on Modrinth" },
        fps: 30,
        format: "mp4",
      },
      {
        type: "compare_card",
        name: "vanilla_vs_shaders",
        left: "vanilla_hero",
        right: "shader_hero",
        mode: "split",
        leftLabel: "Vanilla",
        rightLabel: "BSL Shaders",
      },
      {
        type: "set_skin",
        target: "self",
        skin: "preset:knight",
        cape: "preset:royal",
        displayName: "Sir Aldric",
        showNameTag: true,
      },
      {
        type: "spawn_npc",
        id: "guard_1",
        name: "Royal Guard",
        x: 2,
        y: -60,
        z: 3,
        yaw: 180,
        skin: "preset:mage",
        equipment: { mainHand: "minecraft:diamond_sword", offHand: "minecraft:shield" },
        rig: { preset: "combat_stance", loop: true },
      },
      {
        type: "update_npc",
        id: "guard_1",
        x: 0,
        y: -60,
        z: 5,
        durationMs: 1200,
        swingArm: "main",
      },
      {
        type: "rig",
        target: "self",
        preset: "wave",
        bones: { head: { pitch: -10, yaw: 15 } },
        durationMs: 300,
      },
      { type: "clear_rig", target: "self" },
      { type: "remove_npc", id: "guard_1" },
      {
        type: "add_player",
        id: "bob",
        username: "KnightBob",
        skin: "preset:knight",
        op: false,
      },
      {
        type: "parallel",
        tracks: [
          {
            actor: "main",
            steps: [
              { type: "move_to", x: 0, z: 5, sprint: true },
              { type: "swing_hand", hand: "main" },
            ],
          },
          {
            actor: "bob",
            delayMs: 100,
            steps: [
              { type: "look_at", target: "main" },
              { type: "chat", message: "Ready!" },
            ],
          },
        ],
      },
      { type: "capture", actor: "bob", name: "bob_pov", region: "full" },
      { type: "remove_player", id: "bob" },
      {
        type: "follow_camera",
        actor: "bob",
        target: "main",
        mode: "over_shoulder",
        distance: 4.5,
        heightOffset: 1.8,
        shoulderOffset: 0.7,
        smoothing: 0.2,
        fov: 52,
      },
      {
        type: "rig",
        target: "npc:guard_1",
        loop: true,
        keyframes: [
          { atMs: 0, preset: "salute" },
          { atMs: 600, preset: "combat_stance", easing: "ease_in_out" },
          { atMs: 1200, preset: "cheer", bones: { head: { pitch: -15 } } },
        ],
      },
      {
        type: "spawn_particle",
        particle: "dust",
        x: 0,
        y: -58,
        z: 2,
        count: 40,
        color: "#ff6600",
        scale: 1.5,
      },
      {
        type: "play_sound",
        sound: "minecraft:entity.player.levelup",
        volume: 0.8,
        pitch: 1.2,
      },
      {
        type: "load_structure",
        path: "structures/arena.nbt",
        x: 0,
        y: -60,
        z: 0,
        rotation: "CLOCKWISE_90",
      },
      {
        type: "record_multicam",
        name: "boss_battle_multicam",
        fps: 30,
        format: "mp4",
        cameras: [
          { actor: "main", name: "hero_pov", hideHud: true },
          {
            actor: "bob",
            name: "drone_cam",
            hideHud: true,
            followCamera: { target: "main", mode: "orbit", distance: 5.0, orbitSpeedDegPerSec: 60 },
          },
        ],
        actions: [
          {
            type: "parallel",
            tracks: [
              { actor: "main", steps: [{ type: "move_to", x: 0, z: 4, sprint: true }] },
            ],
          },
          { type: "spawn_particle", particle: "flame", x: 0, y: -58, z: 4, count: 30 },
        ],
        autoCut: {
          enabled: true,
          switchEverySec: 1.5,
          transition: "fade",
          intro: { title: "Director 2.0", subtitle: "Multi-Camera Cut" },
        },
      },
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

  it("validates Fabric and NeoForge singleplayer mod shotfiles and enforces plugin on Paper", async () => {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), "spyglass-mod-shotfile-"));
    try {
      const fabricYaml = path.join(tmpDir, "fabric.yaml");
      await fsp.writeFile(
        fabricYaml,
        `loader: fabric
mod: "build/libs/my-fabric-mod.jar"
worldType: flat
scenes:
  - name: mod_test
    actions:
      - type: capture
        name: hero
`,
        "utf8",
      );
      const fabricLoaded = await loadShotfile(fabricYaml);
      expect(fabricLoaded.config.loader).toBe("fabric");
      expect(fabricLoaded.config.mod).toBe("build/libs/my-fabric-mod.jar");
      expect(fabricLoaded.config.worldType).toBe("flat");

      const neoforgeYaml = path.join(tmpDir, "neoforge.yaml");
      await fsp.writeFile(
        neoforgeYaml,
        `loader: neoforge
mods:
  - "build/libs/my-neoforge-mod.jar"
scenes:
  - name: nf_test
    actions:
      - type: capture
        name: nf_hero
`,
        "utf8",
      );
      const nfLoaded = await loadShotfile(neoforgeYaml);
      expect(nfLoaded.config.loader).toBe("neoforge");
      expect(nfLoaded.config.mods).toEqual(["build/libs/my-neoforge-mod.jar"]);

      const invalidPaper = path.join(tmpDir, "invalid.yaml");
      await fsp.writeFile(
        invalidPaper,
        `loader: paper
scenes:
  - name: bad
    actions:
      - type: capture
        name: bad
`,
        "utf8",
      );
      await expect(loadShotfile(invalidPaper)).rejects.toThrow(/plugin/i);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("constructs MCP server cleanly with inactive default session", () => {
    const { manager } = createSpyglassMcpServer();
    const status = manager.getStatus();
    expect(status.active).toBe(false);
    expect(status.loader).toBe("paper");
    expect(status.mcVersion).toBe("26.3");
    expect(status.visible).toBe(false);
    expect(status.idleAutoStopSec).toBe(180);
  });
});

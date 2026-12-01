import { describe, expect, it } from "vitest";
import {
  ClientStateSchema,
  LensMethodMap,
  PROTOCOL_VERSION,
  RpcEventSchema,
  RpcRequestSchema,
  RpcResponseSchema,
} from "./index.js";

describe("@spyglass/protocol", () => {
  it("parses a valid RPC request with defaults", () => {
    const parsed = RpcRequestSchema.parse({
      id: "req-1",
      method: "ping",
    });
    expect(parsed.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(parsed.params).toEqual({});
  });

  it("validates connect, hover_slot, click_slot, open_singleplayer, and server_command params", () => {
    expect(LensMethodMap.connect.params.parse({ host: "127.0.0.1", port: 25565 }).timeoutMs).toBe(
      30_000,
    );
    expect(LensMethodMap.click_slot.params.parse({ slot: 11 }).button).toBe("left");
    expect(LensMethodMap.hover_slot.params.parse({ slot: 13 }).slot).toBe(13);

    const sp = LensMethodMap.open_singleplayer.params.parse({});
    expect(sp.worldName).toBe("spyglass_test");
    expect(sp.flat).toBe(true);
    expect(sp.reset).toBe(true);
    expect(sp.timeoutMs).toBe(60_000);

    expect(LensMethodMap.server_command.params.parse({ command: "time set noon" }).command).toBe(
      "time set noon",
    );

    expect(LensMethodMap.hover_slot.params.parse({ slot: 59, shift: true }).shift).toBe(true);
    expect(LensMethodMap.interact_block.params.parse({ x: 0, y: -59, z: 3 }).face).toBe("up");
    expect(LensMethodMap.click_widget.params.parse({ label: "Search" }).button).toBe("left");
    expect(LensMethodMap.type_text.params.parse({ text: "jungle" }).submit).toBe(false);
    expect(LensMethodMap.press_key.params.parse({ key: "e" }).shift).toBe(false);
  });

  it("validates enriched ClientState with lore, title, actionbar, and nearbyDisplays", () => {
    const state = ClientStateSchema.parse({
      protocolVersion: PROTOCOL_VERSION,
      mcVersion: "26.3",
      modVersion: "0.1.0",
      inWorld: true,
      serverAddress: "127.0.0.1:25565",
      resourcePackLoading: false,
      pendingChunkBuilds: 0,
      fps: 60,
      windowWidth: 1280,
      windowHeight: 720,
      guiScale: 3,
      player: null,
      screen: {
        className: "ContainerScreen",
        title: "Arcane Market",
        isContainer: true,
        slotCount: 63,
        bounds: { x: 376, y: 111, width: 528, height: 498 },
        slots: [
          {
            slot: 11,
            itemId: "minecraft:diamond_sword",
            count: 1,
            displayName: "Solar Blade",
            lore: ["Forged in golden fire.", "Price: 500 Coins"],
            itemModel: "minecraft:diamond_sword",
          },
        ],
      },
      scoreboard: null,
      bossbars: [],
      title: { title: "PURCHASED!", subtitle: "Solar Blade added" },
      actionbar: "-500 Coins | Solar Blade received",
      recentChat: ["Purchased Solar Blade for 500 Coins!"],
      nearbyDisplays: [
        {
          type: "text_display",
          uuid: "00000000-0000-0000-0000-000000000001",
          x: 0,
          y: 66,
          z: 3,
          distance: 3.0,
          text: "★ MYTHIC CRATE ★",
        },
      ],
      warnings: [],
    });
    expect(state.screen?.slots[0]?.lore).toHaveLength(2);
    expect(state.nearbyDisplays[0]?.text).toContain("MYTHIC CRATE");
  });

  it("validates success, error responses, and Lens events", () => {
    expect(
      RpcResponseSchema.parse({ id: "req-1", ok: true, result: { disconnected: true } }).ok,
    ).toBe(true);
    expect(
      RpcResponseSchema.parse({
        id: "req-2",
        ok: false,
        error: { code: "NOT_IN_WORLD", message: "Client is not connected" },
      }).ok,
    ).toBe(false);
    expect(
      RpcEventSchema.parse({
        event: "title",
        timestamp: Date.now(),
        payload: { title: "Welcome!", subtitle: "Shop" },
      }).event,
    ).toBe("title");
  });
});

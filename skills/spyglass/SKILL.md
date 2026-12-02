---
name: spyglass
description: Visually verify, test, direct multi-POV scenes, and record 60 FPS showcase trailers for Minecraft 26.3 and 1.21.x (1.21.0–1.21.11) Paper plugins, Fabric mods, and NeoForge mods using the Spyglass MCP server and CLI. Use whenever editing Minecraft GUIs, tooltips, MiniMessage/chat formatting, scoreboards, HUDs, custom items/blocks, holograms, multiplayer interactions, or producing Modrinth/Hangar/README screenshots and trailers.
---

# Spyglass — Minecraft Visual Verification & Showcase Studio

Use Spyglass to visually verify what players actually see inside real, hidden background Minecraft **`26.3`** and **`1.21.x`** (`1.21.1`, `1.21.4`, `1.21.8`, `1.21.11`) clients—without manual gameplay, Microsoft login, or popping windows on screen.

## Setup (Zero-Config)

Register the Spyglass MCP server (auto-downloads SHA-256-verified Lens JARs into `~/.spyglass/lens/`):

```json
{
  "mcpServers": {
    "spyglass": {
      "command": "npx",
      "args": ["-y", "spyglass-mc", "mcp"]
    }
  }
}
```

Or run declaratively via CLI from any plugin/mod repository:

```bash
npx -y spyglass-mc doctor --provision
npx -y spyglass-mc init
npx -y spyglass-mc run spyglass.yaml
```

---

## Core Visual Verification Loop

Follow this tight loop after every UI, rendering, chat, or gameplay change:

1. **Build the JAR** (`./gradlew build` or `mvn package`).
2. **Start or hot-deploy the session** with `spyglass_session`:
   - **Paper plugin (`loader: "paper"`, default):**
     - Start once: `spyglass_session({ action: "start", mcVersion: "26.3", pluginJar: "build/libs/MyPlugin.jar", resetWorld: true })`
     - After edits: `spyglass_session({ action: "deploy", pluginJar: "build/libs/MyPlugin.jar" })` — keeps the Minecraft client warm and only restarts Paper (~10–15s).
   - **Fabric mod (`loader: "fabric"`, Fabric API auto-mounted):**
     - `spyglass_session({ action: "start", loader: "fabric", mcVersion: "26.3", modJar: "build/libs/my-mod.jar", resetWorld: true })`
     - Pass `mode: "server"` (or `players: [...]`) to test against a real local Fabric dedicated server!
   - **NeoForge mod (`loader: "neoforge"`):**
     - `spyglass_session({ action: "start", loader: "neoforge", mcVersion: "26.3", modJar: "build/libs/my-mod.jar", resetWorld: true })`
     - Pass `mode: "server"` (or `players: [...]`) to test against a real local NeoForge dedicated server!
   - **1.21.x mods/plugins:** Set `mcVersion: "1.21.1"`, `"1.21.4"`, `"1.21.8"`, or `"1.21.11"` (Temurin JDK 21 is auto-provisioned).
3. **Batch actions in one `spyglass_run` call** — combine setup (`console`, `build_studio`, `clear_chat`), trigger (`command`, `use_item`, `interact_block`), wait (`wait` / `wait_for`), and `capture`.
4. **Never guess GUI slot indices:**
   - Capture with `region: "gui", padding: 0, overlay: "slot_indices"`.
   - Inspect the `.overlay.png` + `state.screen.slots` JSON to verify exact slot numbers, item IDs, names, and lore.
5. **Inspect tooltips in one token-efficient batch:**
   - Pass `hoverSlots: [10, 12, 14]` (and optionally `hoverShift: true` for Shift-expanded mod tooltips) to stitch a single labeled contact sheet without clipping wide tooltips.
6. **Always inspect telemetry & lints:**
   - Check `serverErrors` and `lintFindings`: `LEAKED_MINIMESSAGE`, `UNPARSED_PLACEHOLDER`, `RAW_LEGACY_COLOR`, `UNTRANSLATED_KEY`, `MISSING_TEXTURE`, `SERVER_ERROR`.
7. **Always stop the session** (`spyglass_session({ action: "stop" })`) when finished so background Java processes exit immediately. (Clients run hidden by default and also have a 3-minute idle timeout + parent-PID watchdog; `spyglass stop` cleans up any stray process.)

---

## Multi-POV Players, Skins/Capes & Rigged NPCs

- **Extra real player POVs:** Pass `players: [{ id: "bob", username: "jeb_", skin: "player:jeb_" }]` to `spyglass_session({ action: "start", ... })` (or add mid-session via `add_player`). Each extra player connects as an independent hidden client on the same Paper/Fabric/NeoForge server. Target any action or `capture` to a specific POV with `actor: "main"` or `actor: "bob"`.
- **Offline skins, capes & nametags:** Use `skin` on `start`/`add_player` or `set_skin` (`target: "self" | "<username>" | "npc:<id>"`):
  - `player:<MojangIGN>` — fetches live Mojang skin + slim/classic model + Mojang cape (or OptiFine cape fallback), cached locally.
  - `preset:knight | mage | merchant | cyber | royal | explorer` — built-in 64×64 skins.
  - Local `.png` file path or `url:https://...`.
  - Override nametags with `set_name` (`displayName`, `showNameTag: false` to hide).
- **Lightweight rigged NPCs (zero extra JVM overhead):** `spawn_npc` (`id`, `x`, `y`, `z`, `skin`, `cape`, `equipment`, `rig`), `update_npc` (smooth walking interpolation with `durationMs`, `lookAt`, `swingArm`, `pose`), `remove_npc`. Automatically synced across all connected POVs.
- **Skeletal limb rigging & keyframe timelines:** `rig` (`target`, `preset: "walk" | "run" | "wave" | "point" | "salute" | "cheer" | "sit" | "combat_stance" | "idle_breathe" | "crossed_arms" | "bow" | "t_pose" | "dab"`, `loop`, `durationMs`, explicit `bones: { head, body, rightArm, leftArm, rightLeg, leftLeg }`, OR chained `keyframes: [{ atMs, preset?, bones?, easing? }]`). Clear with `clear_rig`.
- **Real-player choreography & concurrency:** Drive real player clients with `move_to`, `player_input`, `look_at`, `swing_hand`, `chat`, and execute multi-actor scenes simultaneously via `parallel: { tracks: [{ actor, delayMs?, steps: [...] }] }`.
- **Director 2.0 (Tracking Cameras, Multi-Cam, Worlds, Structures & FX):**
  - `follow_camera`: smoothly track any player or NPC at 60 FPS (`mode: "over_shoulder" | "offset" | "orbit"`, `distance`, `heightOffset`, `shoulderOffset`, `orbitSpeedDegPerSec`, `smoothing`, `fov`, `roll`).
  - `record_multicam`: record 2+ POVs simultaneously during a single choreographed scene (each camera supports its own static `camera` or live `followCamera`), returning every angle clip AND optionally auto-cutting them into a single multi-angle trailer (`autoCut: { switchEverySec?, cuts?, transition?, intro?, outro?, audioPath? }`).
  - `worldPath` & `load_structure`: load any existing local Minecraft save folder (`worldPath` on `spyglass_session` / shotfile) or place `.nbt` structures in-world (`load_structure` with `x, y, z, rotation, mirror`) on Paper, Fabric, and NeoForge.
  - `spawn_particle` & `play_sound`: trigger synchronized in-game particles (all vanilla `SimpleParticleType`s plus `dust` with hex `color` & `scale`) and sound effects across all connected POVs.

---

## Showcase & 60 FPS Cinema Studio

- **GUI Marketing Cards:** Add `showcaseCard: { backdrop: "blurred_world", title, subtitle }` to any `region: "gui"` `capture`.
- **Clean 3D Hero Shots:** Run `build_studio` (`pedestal` | `plaza` | `dark_void`) → `clear_chat` → `frame_display` or `frame_box` (`fov: 46–48`) → `capture` with `hideHud: true, hideHand: true`.
- **Shaders & Resource Packs:** Pass `shaderPack: "modrinth:bsl-shaders"` (or local `.zip`) and `resourcePacks: ["./pack.zip"]` on session start; Sodium + Iris auto-provision for the active loader.
- **60 FPS Motion & Trailers:**
  - `record_orbit`: smooth orbital turntable (`mp4` / `webp` / `gif`).
  - `record_path`: Catmull-Rom spline flythrough with camera `roll` (banking/Dutch tilt), `timeSweep` (sunrise-to-sunset), and optional `lockSimulation` + `simulationSpeed` slow-mo.
  - `record_clip`: live 30–60 FPS real-time (`mode: "realtime"`) or step-frame GUI action capture.
  - `compose_video` / `spyglass_compose`: stitch clips with `xfade` crossfades, Onyx Editorial blurred-world intro/outro title cards, lower-third captions, speed ramps, and optional soundtrack.
  - `compare_card` / `spyglass_compare`: split-screen or side-by-side before/after banners.

---

## Best Practices & Common Pitfalls

- **Always call `clear_chat`** after `build_studio` or `console` setup commands so `[Server: ...]` lines don't pollute HUD screenshots.
- **Use `padding: 0`** on `region: "gui"` captures used for golden baseline diffing (`spyglass_diff`) so sky/world movement never triggers false diffs.
- **Use `resetWorld: true`** when spawning entities, blocks, or holograms so previous runs don't contaminate the scene.
- **Never guess camera coordinates/angles** — prefer `frame_display` or `frame_box` over raw `camera` yaw/pitch.
- **Right-click items need `use_item`**, placed interactive blocks need `interact_block`, and non-container custom screens need `click_widget` / `type_text` / `press_key`.
- **Set `visible: true`** only when the user explicitly asks to watch the Minecraft window live on screen.

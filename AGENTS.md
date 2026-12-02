# AGENTS.md — Using & Developing Spyglass

This guide is for AI coding agents (Antigravity, Claude Code, Cursor, Codex, OpenCode, etc.) that either:
1. **Use Spyglass** to visually verify and take showcase screenshots while building Minecraft **26.3** Paper plugins, Fabric mods, or NeoForge mods, or
2. **Contribute to Spyglass** itself.

---

## Part 1: Using Spyglass to Verify & Showcase a 26.3 Plugin or Mod

### 1. Registering the Spyglass MCP Server

Zero-config via npm (`spyglass-mc` auto-fetches prebuilt Lens JARs with SHA-256 verification from GitHub Releases into `~/.spyglass/lens/`):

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

Or from a local clone (`pnpm install && pnpm build`):

```json
{
  "mcpServers": {
    "spyglass": {
      "command": "node",
      "args": ["<PATH_TO_SPYGLASS>/bin/spyglass.mjs", "mcp"]
    }
  }
}
```

Alternatively, invoke the CLI directly from any plugin or mod repository:

```bash
npx -y spyglass-mc run spyglass.yaml
```

### 2. Recommended AI Visual Verification Loop

Follow this tight loop whenever you edit a plugin's GUI, lore, tooltips, chat/MiniMessage formatting, scoreboard, ActionBar, Title, custom items, or holograms:

1. **Build the plugin or mod JAR** (e.g. `./gradlew build` or `mvn package`).
2. **Start or redeploy the session** via `spyglass_session`:
   - **Paper 26.3 plugin** (`loader: "paper"`, default):
     - First run: `spyglass_session({ action: "start", pluginJar: "build/libs/MyPlugin.jar", resetWorld: true })`
     - Subsequent edits: `spyglass_session({ action: "deploy", pluginJar: "build/libs/MyPlugin.jar" })` — keeps the Minecraft 26.3 client **warm** and only restarts the lightweight local Paper server (~10–15s total).
   - **Fabric 26.3 mod** (`loader: "fabric"`, Fabric API auto-mounted):
     - `spyglass_session({ action: "start", loader: "fabric", modJar: "build/libs/my-fabric-mod.jar", resetWorld: true })`
     - Subsequent edits: `spyglass_session({ action: "deploy", modJar: "build/libs/my-fabric-mod.jar" })` — restarts the singleplayer client cleanly with the rebuilt mod JAR.
   - **NeoForge 26.3 mod** (`loader: "neoforge"`):
     - `spyglass_session({ action: "start", loader: "neoforge", modJar: "build/libs/my-neoforge-mod.jar", resetWorld: true })`
     - Subsequent edits: `spyglass_session({ action: "deploy", modJar: "build/libs/my-neoforge-mod.jar" })`
3. **Discover unknown GUIs with `overlay: "slot_indices"`:**
   - Never guess slot indices! Open the GUI and capture with `region: "gui", padding: 0, overlay: "slot_indices"`.
   - Inspect the returned `.overlay.png` image + `state.screen.slots` JSON to learn every exact slot number, item ID, display name, and lore line.
4. **Inspect tooltips in one token-efficient batch (`hoverSlots`):**
   - Pass `hoverSlots: [10, 12, 14]` to `capture` to stitch a single labeled **GUI + Multi-Slot Tooltip Contact Sheet** (keeps full viewport frames so wide/left-flipped tooltips are never clipped).
5. **Test interactive flows & check telemetry:**
   - Use `click_slot` (`left`, `right`, `shift_left`, `shift_right`, `middle`, `drop`) for menus/previews/claims.
   - Use `use_item` (`slot: 0..8, hand: "main" | "off"`) for right-click custom items (Codex books, wands, gadgets).
   - Always check `lintFindings` and `serverErrors` returned by `spyglass_run` / `spyglass_inspect`!
6. **Generate showcase assets when done:**
   - Use `showcaseCard` (`backdrop: "blurred_world"`) for crisp Modrinth/Hangar/README GUI cards.
   - Use `build_studio` + `frame_display` or `frame_box` + `hideHud: true, hideHand: true` for clean 3D hero shots.
   - Use `record_orbit` (`format: "webp" | "gif" | "mp4"`) for looping showcase turntables.
7. **Always stop the session** (`spyglass_session({ action: "stop" })`) when finished so background Java processes exit cleanly.

---

### 3. Complete MCP Tool & Action Reference

#### `spyglass_session`
Manage the local Paper 26.3 + warm Fabric Lens session, OR a singleplayer Fabric 26.3 / NeoForge 26.3 mod session.
- `action`: `"start" | "deploy" | "reload" | "status" | "stop"`
- `loader`: `"paper"` (default), `"fabric"`, or `"neoforge"`
- `mode`: `"auto"` (default: singleplayer solo, dedicated server when `players` are provided), `"singleplayer"`, or `"server"` (real Fabric/NeoForge dedicated server)
- `players`: optional array of extra multi-POV player clients (`[{ id, username, skin?, skinModel?, cape?, displayName?, showNameTag?, op?, width?, height? }]`) — each runs as a separate hidden client connected to the same Paper/Fabric/NeoForge server
- `username`, `skin`, `skinModel`, `cape`, `displayName`, `showNameTag`: main player identity & appearance (`skin` supports local `.png`, `player:<mojangIGN>` auto-fetching both skin & Mojang/OptiFine cape, `url:...`, or `preset:knight|mage|merchant|cyber|royal|explorer`)
- `pluginJar`: path to primary Paper plugin `.jar` (when `loader: "paper"`)
- `extraPlugins`: optional array of Paper dependency plugin `.jar` paths
- `modJar`: path to primary Fabric/NeoForge mod `.jar` (when `loader: "fabric" | "neoforge"`)
- `extraMods`: optional array of dependency mod `.jar` paths (Fabric API is auto-mounted for Fabric)
- `mcVersion`: `"26.3"` (default) or any **`1.21.x`** version (`"1.21.1"`, `"1.21.4"`, `"1.21.8"`, `"1.21.11"`, or compatible patch variants like `"1.21"`, `"1.21.10"`) — auto-maps to the matching Lens family and auto-provisions Adoptium Temurin JDK 21 into `~/.spyglass/java/` when needed
- `profile`: `"verify"` (default, fast vanilla) or `"showcase"`
- `shaders`: boolean (in `"showcase"` profile, auto-provisions Sodium + Iris 26.3 for the active loader)
- `shaderPack`: optional local `.zip`/folder shaderpack path OR `"modrinth:<slug>"` (e.g. `"modrinth:bsl-shaders"`, `"modrinth:complementary-reimagined"`) — automatically enables Sodium + Iris and writes `config/iris.properties`
- `resourcePacks`: optional array of local `.zip` or folder resource pack paths to mount and enable in `options.txt`
- `resetWorld`: boolean (recommended `true` for deterministic visual regression tests)
- `worldName`: singleplayer world folder name (`"spyglass_test"` default)
- `worldType`: `"flat"` (default classic superflat at Y=-60) or `"normal"`
- `worldPath`: optional local Minecraft world save folder path to copy and load on Paper, Fabric, or NeoForge (singleplayer & dedicated server)
- `width`, `height`: optional client window resolution in pixels (default `1280×720`; e.g. `1920×1080` for Full HD trailers)
- `visible`: boolean (default `false` — runs invisibly in the background via `SDL_WINDOW_HIDDEN` on 26.3 / `GLFW_VISIBLE=FALSE` on 1.21.x; set `true` or `SPYGLASS_VISIBLE=1` to show the window on screen)
- `idleTimeoutSec`: integer seconds (default `180`; auto-stops idle client & server after inactivity, plus parent-PID watchdog & MCP disconnect cleanup prevent orphaned processes; `0` disables)
- `opPlayer`: boolean (Paper only, default `true`; set `false` to test non-OP permissions)

#### `spyglass_run`
Execute a batched sequence of actions in **one** MCP round-trip. Always batch setup + wait + capture together instead of making 10 separate calls.

Supported `actions` entries:

| `type` | Parameters | Purpose |
| :--- | :--- | :--- |
| `command` | `command: string` | Run an in-game player command (e.g. `"/shop"`, `"/codex"`) |
| `console` | `command: string` | Run a Paper server console command (`"time set noon"`, `"give ..."`, `"tp ..."`) |
| `wait` | `ms: number` | Wait `10..30000` ms for server ticks/animations |
| `wait_ready` | `settleFrames?, timeoutMs?` | Wait for chunks, resource pack reloads, and settle frames |
| `wait_for` | `event: "gui_open"\|"gui_close"\|"chat"\|"title"\|"actionbar"`, `contains?, timeoutMs?` | Wait deterministically for a specific client event |
| `click_slot` | `slot: number`, `button?: "left"\|"right"\|"shift_left"\|"shift_right"\|"middle"\|"drop"` | Click a container slot |
| `hover_slot` | `slot: number, shift?, ctrl?, alt?` | Move virtual cursor over a slot (optionally holding Shift/Ctrl/Alt for expanded mod tooltips) |
| `clear_hover` | — | Release virtual cursor and virtual modifier overrides |
| `close_screen` | — | Close active container/screen |
| `use_item` | `hand?: "main"\|"off"`, `slot?: 0..8` | Select hotbar slot and right-click held item |
| `interact_block` | `x, y, z, face?: "up"\|"down"\|"north"\|"south"\|"east"\|"west", hand?, slot?` | Right-click a placed block in-world (chests, Cooking Pots, Waystones, etc.) |
| `click_widget` | `index? \| label? \| x+y, button?: "left"\|"right"\|"middle"` | Click a button/widget on any open custom/non-container screen |
| `type_text` | `text: string, widgetIndex?, widgetLabel?, clearFirst?, submit?` | Type into a focused or matching `EditBox` (search bars, config fields) |
| `press_key` | `key: string, shift?, ctrl?, alt?` | Dispatch a keyboard press/release (`"escape"`, `"enter"`, `"e"`, `"f3"`, mod keybinds) |
| `clear_chat` | — | Clear client chat history (call after setup commands for clean screenshots!) |
| `camera` | `x, y, z, yaw, pitch, roll?, fov?, hideHand?` | Set detached freecam to an exact pose (supports Dutch tilt / banking `roll`) |
| `follow_camera` | `actor?, target?: "self"\|"<user>"\|"npc:<id>", mode?: "over_shoulder"\|"offset"\|"orbit", offset?, distance?, heightOffset?, shoulderOffset?, orbitSpeedDegPerSec?, startAngleDeg?, lookAtOffset?, smoothing?, fov?, roll?, hideHand?` | Smoothly track a moving player or NPC at 60 FPS (`over_shoulder`, world `offset`, or continuous `orbit`) |
| `frame_box` | `min: {x,y,z}`, `max: {x,y,z}`, `angle?, fov?, padding?` | Auto-frame a 3D bounding box (`front_iso`, `back_iso`, `three_quarter`, `eye_level`, `top`) |
| `frame_display` | `contains?, angle?, fov?, padding?, boxRadius?` | Auto-frame the nearest matching `Display` / `ArmorStand` hologram |
| `reset_camera` | — | Return camera to normal first-person player view |
| `build_studio` | `preset?: "pedestal"\|"plaza"\|"dark_void"`, `center?: {x,y,z}` | Build an instant scenic showcase stage via server blocks |
| `record_orbit` | `name, center?, targetDisplay?, radius?, heightOffset?, startAngleDeg?, sweepDeg?, roll?, frames?, fps?, fov?, lockSimulation?, simulationSpeed?, hideHud?, format: "webp"\|"gif"\|"mp4", maxWidth?` | Capture an orbital freecam animation directly via Lens raw RGBA `ffmpeg` pipe (up to 60fps / 4K) |
| `record_path` | `name, keyframes: [{x,y,z,lookAt?,yaw?,pitch?,roll?,fov?}], lookAt?, targetDisplay?, frames?, fps?, fov?, easing?, interpolation?, closed?, timeSweep?: {startTick, endTick}, lockSimulation?, simulationSpeed?, hideHud?, format, maxWidth?` | Capture a smooth 60 FPS Catmull-Rom/linear keyframe flythrough with banking roll, sunrise-to-sunset `timeSweep`, and optional deterministic slow-mo |
| `record_clip` | `name, actions: [...], mode?: "realtime"\|"step", fps?, format?, maxWidth?, hideHud?, hideHand?, region?: "full"\|"gui", leadInFrames?, framesPerStep?, holdEndFrames?` | Record a live real-time 30–60 FPS action stream (`mode: "realtime"`) or step-frame GUI clip into MP4/WebP/GIF (supports `parallel` steps) |
| `record_multicam` | `name, cameras: [{actor, name?, hideHud?, hideHand?, camera?, followCamera?}], actions: [...], fps?, format?, maxWidth?, leadInMs?, holdEndMs?, autoCut?: {enabled?, switchEverySec?, cuts?, transition?, intro?, outro?, audioPath?}` | Record 2+ POVs simultaneously during a single choreographed scene and optionally auto-cut them into one multi-angle trailer |
| `load_structure` | `path (.nbt), name?, x, y, z, rotation?, mirror?` | Copy a local `.nbt` structure into the active world and place it via `/place template` |
| `spawn_particle` | `actor?, particle, x, y, z, count?, spreadX?, spreadY?, spreadZ?, speed?, color? (#hex for dust), scale?` | Spawn synchronized in-game particles across all POVs (or one `actor`) |
| `play_sound` | `actor?, sound, x?, y?, z?, volume?, pitch?` | Play a synchronized in-game sound effect across all POVs (or one `actor`) |
| `compose_video` | `name, segments: [{clip, title?, subtitle?, badge?, speed?, trimStartSec?, trimEndSec?, transition?}], intro?, outro?, audioPath?, audioVolume?, width?, height?, fps?, transition?, format?` | Stitch multiple clips into a polished multi-scene trailer with `xfade` crossfades, title cards, lower-third captions, speed ramps & optional soundtrack |
| `compare_card` | `name, left, right, mode?: "split"\|"side_by_side", splitRatio?, leftLabel?, rightLabel?, title?, subtitle?, backdrop?, maxWidth?` | Render a split-screen or side-by-side comparison showcase card from two captures or PNG file paths |
| `set_skin` | `target?: "self"\|"<name>"\|"npc:<id>", skin: "<path>\|player:<user>\|url:...\|preset:knight\|mage\|merchant\|cyber\|royal\|explorer", model?: "classic"\|"slim", cape?, displayName?, showNameTag?` | Apply a custom skin, cape, and/or nametag offline to the main player, another player, or an NPC |
| `clear_skin` | `target?` | Remove skin/name override(s) |
| `set_name` | `target?, displayName?, showNameTag?` | Rename or hide/show the nametag on any player or NPC |
| `spawn_npc` | `id, name?, showNameTag?, x, y, z, yaw?, pitch?, headYaw?, pose?, skin?, skinModel?, cape?, equipment?: {mainHand,offHand,head,chest,legs,feet}, rig?` | Spawn a lightweight client-side rigged NPC actor (zero extra JVM overhead) |
| `update_npc` | `id, x?, y?, z?, yaw?, pitch?, headYaw?, lookAt?, durationMs?, easing?, pose?, name?, showNameTag?, equipment?, swingArm?: "main"\|"off", wait?` | Move (with smooth walk cycle), re-equip, re-pose, or animate an existing NPC |
| `remove_npc` | `id?` | Remove a specific NPC or all NPCs |
| `rig` | `target?: "self"\|"<name>"\|"npc:<id>", preset?: "walk"\|"run"\|"wave"\|"point"\|"salute"\|"cheer"\|"sit"\|"combat_stance"\|"idle_breathe"\|"crossed_arms"\|"bow"\|"t_pose"\|"dab", mode?: "set"\|"add", durationMs?, easing?, loop?, bones?: {head,body,rightArm,leftArm,rightLeg,leftLeg}, keyframes?: [{atMs, preset?, bones?, easing?}]` | Pose or smoothly animate skeletal limbs or multi-keyframe timelines on any player or NPC (armor & held items follow automatically) |
| `clear_rig` | `actor?, target?` | Clear skeletal rig override(s) and return to vanilla animation |
| `move_to` | `actor?, x, y?, z, sprint?, sneak?, autoJump?, lookAt?, lookAtEntity?, stopDistance?, timeoutMs?, wait?` | Steer a real player client (`main` or extra player) smoothly to `(x, z)` using native Minecraft movement |
| `player_input` | `actor?, forward?, strafe?, sprint?, sneak?, jump?, yaw?, pitch?, lookAt?, lookAtEntity?, durationMs?, stop?, wait?` | Hold direct WASD/sprint/sneak/jump/look inputs on a real player client |
| `look_at` | `actor?, x?, y?, z?, target?: "<player>\|npc:<id>"` | Aim a real player client at coordinates, another player, or an NPC |
| `swing_hand` | `actor?, hand?: "main"\|"off"` | Swing a real player's main/off hand (synced to all other clients) |
| `chat` | `actor?, message: string` | Send a chat message as a real player client |
| `add_player` | `id, username, skin?, skinModel?, cape?, displayName?, showNameTag?, op?, width?, height?` | Dynamically spawn & connect an additional hidden multi-POV player client mid-session (auto-syncs all skins, NPCs & rigs) |
| `remove_player` | `id: string` | Disconnect & stop an extra multi-POV player client |
| `parallel` | `tracks: [{ actor?, delayMs?, steps: [...] }]` | Run multiple player/NPC script tracks concurrently in parallel |
| `capture` | `actor?, name, region?, padding?, hideHud?, hideHand?, hoverSlots?, hoverShift?, overlay?: "none"\|"slot_indices", checkMissingTextures?, showcaseCard?` | Capture a PNG from `main` or any extra player's POV (`actor`), with optional `slot_indices` overlay, `hoverSlots` contact sheet, and/or `showcaseCard` |

#### `spyglass_inspect`
Returns live `ClientState` (`player`, `screen` with slots/lore/model data, `scoreboard`, `bossbars`, `title`, `actionbar`, `recentChat`, `nearbyDisplays`), `serverErrors`, and `lintFindings` without capturing pixels.

#### `spyglass_diff`
Compares `baselinePath` vs `actualPath`, returning `passed`, `diffPercent`, `similarity`, and a 3-panel `Baseline | Actual | Diff Heatmap` image.

#### `spyglass_compare`
Renders a publication-ready `split` or `side_by_side` comparison card from any two PNG files (`leftPath`, `rightPath`, `outputPath`, `leftLabel`, `rightLabel`, `title`, `subtitle`).

#### `spyglass_compose`
Stitches multiple MP4/WebP/GIF clips into a single polished trailer with `xfade` crossfades, intro/outro title cards, per-shot lower-third captions, speed ramps, and optional background music.

#### `spyglass_run_shotfile`
Executes a declarative `spyglass.yaml` file (reusing an active warm session if one is already open, or starting and automatically closing a temporary background session when done). Pass `keepSessionOpen: true` to leave a newly started session open.

#### `spyglass_showcase`
One-call helper for `kind: "gui_card" | "hero_shot" | "orbit_clip"`.

---

### 4. Agent Best Practices & Pitfalls

- **Call `clear_chat` after `build_studio` or `console` setup commands** so `[Server: Changed the block at ...]` doesn't clutter chat or HUD captures.
- **Use `padding: 0` on `region: "gui"` captures** when doing golden baseline diffing so background sky/world changes never cause false diffs.
- **Use `resetWorld: true`** in shotfiles that spawn entities, holograms, or blocks so previous runs don't bleed into later baselines.
- **Never guess camera yaw/pitch**—use `frame_display` (for holograms/NPCs) or `frame_box` (for pedestals/builds/players) with `fov: 48` and `hideHud: true`.
- **Right-click items need `use_item`**: if a command gives a menu item (like `/codex`), follow it with `{ type: "use_item", hand: "main", slot: 0 }`.
- **Automatic Lint Codes**: `LEAKED_MINIMESSAGE`, `UNPARSED_PLACEHOLDER`, `RAW_LEGACY_COLOR`, `UNTRANSLATED_KEY`, `MISSING_TEXTURE`, `SERVER_ERROR`.

---

## Part 2: Developing Spyglass Itself

### Build & Test Commands

```bash
# TypeScript monorepo (packages/*)
pnpm install
pnpm build
pnpm test

# Fabric & NeoForge Lens Mods — MC 26.3 (Java 25, unobfuscated) & MC 1.21.4 (Java 21, Mojang mappings)
./mods/lens/gradlew -p mods/lens build --no-daemon
./mods/lens-neoforge/gradlew -p mods/lens-neoforge build --no-daemon
./mods/lens-1.21.4/gradlew -p mods/lens-1.21.4 build --no-daemon
./mods/lens-neoforge-1.21.4/gradlew -p mods/lens-neoforge-1.21.4 build --no-daemon

# Fixture Paper 26.3 demo plugin
./fixtures/demo-plugin/gradlew -p fixtures/demo-plugin build --no-daemon

# End-to-end live verification suites
pnpm spyglass smoke
pnpm spyglass smoke-m1
pnpm spyglass smoke-fabric
pnpm spyglass smoke-neoforge
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml
pnpm spyglass run fixtures/demo-plugin/showcase.yaml
```

### Adding a New In-Game RPC Method

1. Add request/result Zod schemas and register the method in `packages/protocol/src/rpc.ts`.
2. Implement the handler on the Minecraft render thread in `mods/lens/src/main/java/dev/spyglass/lens/LensRpcRouter.java` (and any Mixins in `mods/lens/src/main/java/dev/spyglass/lens/mixin/` + `spyglass-lens.mixins.json`). Keep `LensRpcRouter.java` loader-agnostic (zero Fabric/NeoForge imports) so `mods/lens-neoforge` inherits it automatically!
3. Expose the action in `RunActionSchema` and `runActions()` inside `packages/mcp/src/session.ts`.
4. Rebuild `pnpm build`, `./mods/lens/gradlew -p mods/lens build --no-daemon`, and `./mods/lens-neoforge/gradlew -p mods/lens-neoforge build --no-daemon`, then add unit tests + live shotfile verification.

### Key Architectural Notes (Minecraft 26.3)

- **Minecraft 26.3 is natively unobfuscated** and requires **Java 25+**. `mods/lens` uses `net.fabricmc.fabric-loom` (`1.19.6`) with `implementation` directly—no Yarn/Intermediary remapping needed.
- Minecraft 26.3 refactored GUI/rendering surfaces: `client.gui.screen()`, `client.gui.setScreen(...)`, `client.gui.overlay()`, `client.gui.hud`, `client.gameRenderer.mainRenderTarget()`, and `Camera.alignWithEntity` / `Camera.calculateFov`.
- Always bind the Lens WebSocket server strictly to `127.0.0.1` (localhost only).
- On Windows, keep `prepareInstance()` idempotent (avoid unlinking unchanged mod JARs) and destroy stdio handles cleanly on `stop()` to prevent `EBUSY` file locks across consecutive runs.

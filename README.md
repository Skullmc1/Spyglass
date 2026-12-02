# Spyglass

**Visual verification, multi-POV director, and automated showcase studio for AI agents developing Minecraft `26.3` and `1.21.x` (`1.21.0–1.21.11`) Paper plugins, Fabric mods, and NeoForge mods.**

AI coding agents can compile Java plugins and mods and run unit tests, but they are blind to what players actually see—missing textures, clipped tooltips, leaked MiniMessage tags, misaligned chest GUIs, broken block models/holograms, and multiplayer desyncs. **Spyglass** closes that loop locally and silently in the background: it manages its own hidden **Minecraft `26.3` & `1.21.x`** clients, **Fabric**, **NeoForge**, **Paper**, and **Adoptium Temurin JDK** runtimes, renders directly from Minecraft's framebuffer, extracts structured UI telemetry, runs automated visual/text linters, directs multi-POV real players + custom skins/capes + rigged NPCs, diffs against golden baselines, and composes 60 FPS showcase trailers.

### Highlights (`v0.6.0`)

- **Director & Machinima 2.0:** Sub-tick 60 FPS **Follow / Tracking Camera** (`follow_camera`: `over_shoulder`, `offset`, `orbit`), **Simultaneous Multi-Camera Recording** (`record_multicam` with automatic multi-angle trailer editing via `autoCut`), **Multi-Keyframe Rig Timelines** (`rig` `keyframes` with easing & looping), **Custom World & Structure Loading** (`worldPath` + `.nbt` `load_structure`), and synchronized **In-Game Particles & Sounds** (`spawn_particle` including hex RGB dust + `play_sound`).
- **Invisible Background Clients + Zero-Orphan Lifecycle:** Clients launch hidden (`SDL_WINDOW_HIDDEN` / `GLFW_VISIBLE=FALSE`) by default so agents never pop windows in your face, with 4-layer automatic cleanup (parent-PID watchdog, 3-minute idle auto-stop, MCP disconnect teardown, and `spyglass stop`).
- **Full `26.3` & `1.21.x` Loader Matrix:** Supports **Paper**, **Fabric** (singleplayer + real dedicated server), and **NeoForge** (singleplayer + real dedicated server) across `26.3`, `1.21.9–1.21.11`, `1.21.5–1.21.8`, `1.21.2–1.21.4`, and `1.21–1.21.1` with automatic Temurin JDK 21 provisioning.
- **Multi-POV Players, Skins/Capes & Rigged NPCs:** Spawn multiple independent player clients on one local Paper/Fabric/NeoForge server (`players: [...]`), capture any player's POV (`actor`), apply live Mojang/OptiFine skins & capes offline (`player:<IGN>`, `preset:*`, local `.png`), choreograph real players (`move_to`, `player_input`, `look_at`, `swing_hand`, `parallel`), and animate lightweight rigged NPCs (`walk`, `run`, + 11 presets + explicit bone poses + keyframe timelines).
- **60 FPS Cinema & Showcase Studio:** Direct-to-`ffmpeg` raw RGBA framebuffer pipe, Catmull-Rom spline flythroughs (`record_path` + `timeSweep`), camera roll, deterministic slow-mo, live action clips (`record_clip`), multi-scene trailer editing (`compose_video` with Onyx Editorial blurred-world title cards & `xfade` crossfades), and split/side-by-side comparison cards.

### Supported Matrix

| Minecraft Version | Paper | Fabric *(SP + Server)* | NeoForge *(SP + Server)* | Java Runtime |
| :--- | :---: | :---: | :---: | :--- |
| **`26.3`** *(default)* | Supported | Supported | Supported | Java 25+ |
| **`1.21.9 – 1.21.11`** *(Lens `1.21.11`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21.5 – 1.21.8`** *(Lens `1.21.8`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21.2 – 1.21.4`** *(Lens `1.21.4`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21 – 1.21.1`** *(Lens `1.21.1` LTS)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |

---

## Showcase Gallery (Real-World Mods, Plugins & Multi-POV Directing)

All images and clips below were captured automatically by Spyglass in hidden background clients—with zero manual gameplay, zero OS cursor hijacking, and zero manual cropping.

### 1. Director & Machinima 2.0 — Multi-Camera Auto-Cut, Follow Camera, Skins/Capes & Keyframe Rigs

Spin up real multi-client **Paper**, **Fabric**, or **NeoForge** dedicated servers (`mode: "server"`, `players: [...]`), load custom builds (`worldPath` / `load_structure`), lock smooth 60 FPS tracking cameras onto moving actors (`follow_camera`: `over_shoulder`, `offset`, `orbit`), fetch authentic skins & Mojang/OptiFine capes offline (`player:<IGN>`), animate multi-keyframe skeletal rigs, trigger synchronized particles & sounds (`spawn_particle`, `play_sound`), and record multiple cameras simultaneously into an auto-cut trailer (`record_multicam`):

| Simultaneous 2-Camera Tracking (`follow_camera`: Over-Shoulder + Orbit Drone) | Dual-POV Fabric 26.3 Dedicated Server (`Qceee` + `jeb_` + Synced NPC) |
| :---: | :---: |
| ![Director 2.0 Multi-Cam Tracking](docs/showcase/director2-multicam-card.png) | ![Multi-POV Fabric Dedicated Server](docs/showcase/multipov-fabric-server.png) |

**Automated Multi-Camera Auto-Cut Preview (`record_multicam` — 2 live tracking cameras + keyframe rig + particles):**

![Director 2.0 Multi-Cam Auto-Cut Preview](docs/showcase/director2-multicam-preview.webp)

![Actors & Skeletal Rigging Lineup](docs/showcase/actors-rigging-lineup.png)

### 2. 60 FPS Cinema Engine & Onyx Editorial Trailers (`record_path`, `record_clip`, `compose_video`)

| Onyx Editorial Blurred-World Title Card (`compose_video`) | Camera Roll Dutch Tilt (`roll: -10°` + BSL Shaders) |
| :---: | :---: |
| ![Onyx Editorial Start Screen](docs/showcase/cinema-start-screen.png) | ![Dutch Tilt Cinema Hero](docs/showcase/cinema-dutch-tilt-hero.png) |

| Split-Screen Lighting Comparison (`compare_card: split`) | Side-by-Side Vanilla vs Shaders (`spyglass compare`) |
| :---: | :---: |
| ![Noon vs Golden Hour Split Card](docs/showcase/studio2-noon-vs-sunset-split.png) | ![Vanilla vs BSL Shaders Side-by-Side](docs/showcase/vanilla-vs-bsl-side-by-side.png) |

| Multi-Scene Lower Third Caption (`compose_video`) | Catmull-Rom Spline Flythrough + `timeSweep` (`record_path`) |
| :---: | :---: |
| ![Composed Trailer Lower Third](docs/showcase/cinema-lower-third-shot.png) | ![Sunrise to Sunset Flythrough](docs/showcase/studio2-flythrough.webp) |

**Automated Multi-Scene Composed Trailer Preview (`record_path` 60 FPS + `record_clip` 30 FPS + `compose_video`):**

![Spyglass Cinema Engine Trailer Preview](docs/showcase/cinema-trailer-preview.webp)

### 3. Fabric 26.3 & NeoForge 26.3 Mods — [Waystones](https://modrinth.com/mod/waystones) + [Jade](https://modrinth.com/mod/jade) + [Xaero's Minimap](https://modrinth.com/mod/xaeros-minimap)

Spyglass boots full singleplayer mod sessions (`loader: fabric` and `loader: neoforge`) with automated flat test worlds, integrated-server `console` commands, HUD/overlay verification, detached freecam framing, and orbital recordings:

| Fabric 26.3 — Live HUD (Jade + Xaero's Minimap + Waystones) | Fabric 26.3 — Detached Freecam Hero (`build_studio: pedestal`) |
| :---: | :---: |
| ![Fabric 26.3 Mods HUD](docs/showcase/fabric-mods-hud.png) | ![Fabric 26.3 Mods Hero](docs/showcase/fabric-mods-hero.png) |

| NeoForge 26.3 — Live HUD (Jade `Deepslate Waystone` + Xaero's Minimap) | NeoForge 26.3 — Detached Freecam Hero (`build_studio: plaza`) |
| :---: | :---: |
| ![NeoForge 26.3 Mods HUD](docs/showcase/neoforge-mods-hud.png) | ![NeoForge 26.3 Mods Hero](docs/showcase/neoforge-mods-hero.png) |

**Automated 20-Frame NeoForge 26.3 Orbital Turntable (`record_orbit` -> WebP):**

![NeoForge Waystones Orbit](docs/showcase/neoforge-mods-orbit.webp)

#### Popular Mod Suites Verified Across Fabric & NeoForge 26.3

Tested across **Farmer's Delight Refabricated**, **AppleSkin**, **Traveler's Backpack**, **Shulker Box Tooltip**, **Nature's Compass**, **Biomes O' Plenty**, and **Sodium + Iris**:

| Fabric 26.3 — Farmer's Delight + AppleSkin + Jade HUD | Fabric 26.3 — Rustic Kitchen Freecam Hero |
| :---: | :---: |
| ![Farmer's Delight HUD](docs/showcase/farmers-delight-hud.png) | ![Farmer's Delight Hero](docs/showcase/farmers-delight-hero.png) |

| NeoForge 26.3 — Traveler's Backpack Card (`padding: 96`) | NeoForge 26.3 — Shulker Box Tooltip & Backpack Sheet |
| :---: | :---: |
| ![Traveler's Backpack Card](docs/showcase/travelers-backpack-card.png) | ![Traveler's Backpack Tooltips](docs/showcase/travelers-backpack-tooltips.png) |

| NeoForge 26.3 — Nature's Compass (`use_item`) | NeoForge 26.3 — Biomes O' Plenty (`worldType: normal`) |
| :---: | :---: |
| ![Nature's Compass GUI](docs/showcase/natures-compass-gui.png) | ![Biomes O' Plenty Aerial](docs/showcase/biomes-o-plenty-aerial.png) |

#### Rich Interactions & Shaderpack + Resource Pack Studio

| `interact_block` — Farmer's Delight Cooking Pot Card | `hoverShift: true` — Expanded Mod Ability Tooltips |
| :---: | :---: |
| ![Cooking Pot Block Interaction](docs/showcase/cooking-pot-interact-card.png) | ![Shift-Expanded Tooltips](docs/showcase/shift-tooltips-expanded.png) |

| `type_text` + `click_widget` — Nature's Compass Filter | `shaderPack: "modrinth:bsl-shaders"` + Custom Resource Pack |
| :---: | :---: |
| ![Nature's Compass Filtered](docs/showcase/natures-compass-filtered.png) | ![BSL Shaders + Resource Pack Hero](docs/showcase/bsl-shaders-resourcepack-hero.png) |

**Automated BSL Shaders + Custom Resource Pack Orbital Turntable (`record_orbit` -> WebP):**

![BSL Shaders Studio Orbit](docs/showcase/bsl-shaders-orbit.webp)

#### Multi-Version Matrix Verified (`1.21.1–1.21.11` alongside `26.3`)

| Paper 1.21.4 — AuraSkills Marketing Card | NeoForge 1.21.4 — Traveler's Backpack + Jade (Auto Temurin 21) |
| :---: | :---: |
| ![Paper 1.21.4 AuraSkills Card](docs/showcase/paper-1214-auraskills-card.png) | ![NeoForge 1.21.4 Backpacks HUD](docs/showcase/neoforge-1214-backpacks-hud.png) |

---

### 4. [Arcanum v1.12.5](https://github.com/Skullmc1/Arcanum) (Paper 26.3) — Codex GUIs, Live HUD, Particle Trails & `/hat`

| GUI Marketing Card (`showcaseCard`) | Detached Freecam Hero Shot (`/hat` Beacon + Particle Trail) |
| :---: | :---: |
| ![Arcanum Codex Card](docs/showcase/arcanum-codex-card.png) | ![Arcanum Freecam Hero](docs/showcase/arcanum-freecam-hero.png) |

| Multi-Slot Tooltip Contact Sheet (`hoverSlots`) | Live Navigation HUD + Clickable Chat (`clear_chat`) |
| :---: | :---: |
| ![Arcanum Arcane Tooltips](docs/showcase/arcanum-arcane-tooltips.png) | ![Arcanum Live HUD](docs/showcase/arcanum-hud.png) |

**Automated 16-Frame Orbital Turntable (`record_orbit` -> WebP):**

![Arcanum Pedestal Orbit](docs/showcase/arcanum-orbit.webp)

---

### 5. [AuraSkills 2.4.0](https://modrinth.com/plugin/auraskills) (Paper 26.3) — Wide RPG Tooltips, Slot Discovery & Live Level-Up HUD

| Unclipped Wide Tooltip Contact Sheet (`hoverSlots`) | Pixel-Aligned `slot_indices` Debug Overlay (`Fighting Levels`) |
| :---: | :---: |
| ![AuraSkills Tooltips](docs/showcase/auraskills-tooltips.png) | ![AuraSkills Overlay](docs/showcase/auraskills-overlay.png) |

![AuraSkills Survival HUD — Level-Up Title, Mana ActionBar & Bordered Chat](docs/showcase/auraskills-hud.png)

---

### 6. [FancyHolograms 3.0](https://modrinth.com/plugin/fancyholograms) & [PlayerKits 2](https://modrinth.com/plugin/playerkits-2) (Paper 26.3) — 3D Display Entities & Right-Click Preview Cards

| FancyHolograms 3.0 — Auto-Framed Freecam Hero (`48°` FOV, `hideHud`) | PlayerKits 2 — Right-Click `Kit Preview` Marketing Card |
| :---: | :---: |
| ![FancyHolograms Hero](docs/showcase/fancyholograms-hero.png) | ![PlayerKits 2 Preview Card](docs/showcase/playerkits-preview-card.png) |

---

### 7. Automated Visual Regression Diffing (`spyglass diff` / `baseline`)

When a capture drifts from its golden baseline, Spyglass generates a 3-panel **Baseline | Actual | Diff Heatmap** highlighting changed pixels in magenta so agents and developers can pinpoint regressions in seconds:

![3-Panel Visual Regression Diff Heatmap](docs/showcase/demo-diff-heatmap.png)

---

## How It Works

```mermaid
flowchart LR
    Agent["AI Agent (MCP / CLI)"] --> Host["Spyglass Host (TypeScript)"]
    Host -->|"Paper mode: Fill v3 / stdin / logs"| Paper["Local Paper 26.3 Server"]
    Host -->|"Localhost WebSocket RPC"| Lens["MC 26.3 Client + Spyglass Lens (Fabric or NeoForge)"]
    Lens <-->|"Paper mode: Offline 127.0.0.1 / Mod mode: Integrated Server"| Paper
    Lens -->|"Direct FBO PNG + Structured Telemetry"| Host
    Host -->|"sharp / ffmpeg"| Media["Crops, Tooltips, Overlays, Diffs, Cards, WebP/GIF/MP4"]
```

1. **Self-Managed Local Runtime (`~/.spyglass/`):** Automatically detects Java 25+ (and auto-provisions Adoptium Temurin JDK 21 for `1.21.1–1.21.11`) and caches Minecraft **`26.3` & `1.21.x`**, **Fabric Loader + Fabric API**, **NeoForge** (client + dedicated server), **Paper**, and optional **Sodium + Iris**—without ever touching your real `.minecraft` directory or requiring Microsoft login.
2. **Hidden Multi-Version Lens Harness (10 Prebuilt JARs across `26.3` & `1.21.1–1.21.11`):** Lightweight Fabric and NeoForge mods sharing a loader-agnostic RPC core and Mixin suite. Clients launch **hidden in the background** by default (`SDL_WINDOW_HIDDEN` on 26.3 / `GLFW_VISIBLE=FALSE` on 1.21.x) and expose a localhost-only WebSocket RPC bridge supporting:
   - **Direct Framebuffer Capture & 60 FPS Pipe:** Grabs PNGs or streams raw RGBA frames directly to `ffmpeg` straight from `GameRenderer.mainRenderTarget()` with automatic vanilla toast suppression and frame-synced settle ticks.
   - **Singleplayer & Real Dedicated Servers (`mode: "auto" | "singleplayer" | "server"`):** Runs Paper, Fabric, or NeoForge dedicated servers for true multi-POV testing, or clean flat/normal singleplayer worlds for solo mod runs.
   - **Multi-POV Players, Offline Skins/Capes & Rigged NPCs:** Spawn extra independent player clients (`players: [...]`, `add_player`), drive them concurrently (`move_to`, `player_input`, `look_at`, `swing_hand`, `chat`, `parallel`), apply live Mojang/OptiFine skins & capes offline (`player:<IGN>`, `preset:*`, local `.png`), and spawn/animate lightweight skeletal-rigged NPCs (`spawn_npc`, `update_npc`, `rig` with `walk`, `run`, `salute`, `wave`, `combat_stance`, or explicit bone angles).
   - **Virtual Cursor, Modifiers & Full Input Automation:** Injects virtual GUI coordinates (`hover_slot` with `shift`/`ctrl`/`alt`), `send_command`, `click_slot`, `use_item`, `interact_block`, `click_widget`, `type_text`, `press_key`, `close_screen`, and `clear_chat` without touching your OS mouse or keyboard.
   - **Resource Pack & Shaderpack Studio (`resourcePacks` + `shaderPack`):** Mount local `.zip`/folder resource packs automatically and auto-provision local or Modrinth Iris shaderpacks (e.g. `shaderPack: "modrinth:bsl-shaders"`).
   - **Detached Freecam, Camera Roll & Telephoto FOV:** Overrides camera pose, banking roll, and FOV plus hides first-person hands for unobstructed showcase photography and smooth orbital/spline camera paths.
   - **"Minecraft DevTools" State Dump:** Extracts open container slots, `DataComponents.LORE`, `ITEM_MODEL`, `CUSTOM_MODEL_DATA`, pixel bounds, active bossbars, scoreboards, Titles/Subtitles, ActionBars, chat history, and nearby `Display`/`ArmorStand` entities.
3. **Imaging, Linters & Cinema Studio (`@spyglass/imaging` + `@spyglass/mcp`):**
   - **Automated Linters:** Flags `LEAKED_MINIMESSAGE` (`<gradient:...>`), `UNPARSED_PLACEHOLDER` (`%player_name%`), `RAW_LEGACY_COLOR` (`&a`/`§`), `UNTRANSLATED_KEY`, `MISSING_TEXTURE` (`missingno` magenta-black checkerboard pixel scan), and correlated `SERVER_ERROR` stack traces.
   - **Contact Sheets & Overlays:** Stitches multi-slot tooltip contact sheets to save agent vision tokens, and draws `slot_indices` debug overlays for zero-knowledge GUI mapping.
   - **60 FPS Cinema Engine:** Direct-to-`ffmpeg` raw RGBA framebuffer pipe inside Lens (15× faster, true **30–60 FPS** up to 4K), **camera roll**, **deterministic simulation stepping** (`lockSimulation` + `simulationSpeed` slow-mo), Catmull-Rom spline flythroughs (`record_path` + `timeSweep`), orbital turntables (`record_orbit`), live real-time action streams (`record_clip`), **multi-scene Onyx Editorial trailer composition** (`compose_video` / `spyglass compose`), blurred-backdrop GUI cards (`showcaseCard`), and split/side-by-side comparison banners (`compare_card` / `spyglass compare`).
4. **Zero-Config Distribution & Zero-Orphan Cleanup:** Ships a standalone CLI bundle (`bin/spyglass.mjs`), auto-downloads SHA-256-verified Lens JARs from GitHub Releases into `~/.spyglass/lens/`, and guarantees clean process teardown via parent-PID watchdogs, idle auto-stop, MCP disconnect handlers, and `spyglass stop`.

---

## Requirements

- **Node.js 20+** *(no pnpm or Gradle required when using `npx -y spyglass-mc`)*
- **Java 25+** for Minecraft `26.3` *(Java 21 for `1.21.1–1.21.11` is auto-provisioned via Adoptium Temurin if needed)*
- **GPU / OpenGL** (local Windows/macOS/Linux desktop environment; windows run hidden in the background by default)
- **ffmpeg** on `PATH` *(optional — required only for `record_orbit` / `record_path` / `record_clip` / `compose_video` WebP/GIF/MP4 animations)*

---

## Quick Start

### Option A — Zero-Config One-Command Usage (No Clone or Gradle Needed)

Runs straight from npm (`spyglass-mc`) and auto-fetches prebuilt Lens JARs with SHA-256 verification into `~/.spyglass/lens/`:

```bash
# Check environment and pre-download MC 26.3 + Fabric/NeoForge/Paper + prebuilt Lens JARs
npx -y spyglass-mc doctor --provision

# Scaffold & run a shotfile inside any Paper plugin, Fabric mod, or NeoForge mod repo
npx -y spyglass-mc init
npx -y spyglass-mc run spyglass.yaml
```

> **Tip:** Or install globally once (`npm i -g spyglass-mc`) to use plain `spyglass doctor`, `spyglass run`, `spyglass compare`, and `spyglass mcp` anywhere.

### Option B — From Source (Contributors)

```bash
# 1. Install dependencies, build packages + standalone bundle, and run unit tests
pnpm install
pnpm build
pnpm test

# 2. Check your environment and pre-download MC, Fabric, NeoForge, and Paper into ~/.spyglass/
pnpm spyglass doctor --provision                # MC 26.3 (default)
pnpm spyglass doctor --mc 1.21.4 --provision    # MC 1.21.4 + auto Temurin JDK 21 if needed

# 3. Optional: build the in-game Lens mods locally (otherwise auto-fetched from GitHub Releases)
./mods/lens/gradlew -p mods/lens build
./mods/lens-neoforge/gradlew -p mods/lens-neoforge build
./mods/lens-1.21.4/gradlew -p mods/lens-1.21.4 build
./mods/lens-neoforge-1.21.4/gradlew -p mods/lens-neoforge-1.21.4 build
./fixtures/demo-plugin/gradlew -p fixtures/demo-plugin build

# 4. Run the built-in Paper, Fabric, and NeoForge verification suites
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml --update-baselines
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml
pnpm spyglass run fixtures/demo-plugin/showcase.yaml
pnpm spyglass smoke-fabric
pnpm spyglass smoke-neoforge
```

> On Windows PowerShell, use `.\mods\lens\gradlew.bat -p mods/lens build`, `.\mods\lens-neoforge\gradlew.bat -p mods/lens-neoforge build`, and `.\fixtures\demo-plugin\gradlew.bat -p fixtures/demo-plugin build`.

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `spyglass doctor [--mc 26.3] [--provision] [--loader paper\|fabric\|neoforge\|all]` | Verify local Java/Node/cache state and optionally pre-download MC `26.3` or `1.21.x` + loaders |
| `spyglass init [--loader paper\|fabric\|neoforge] [--out spyglass.yaml]` | Scaffold a starter `spyglass.yaml` shotfile (auto-detects Paper/Fabric/NeoForge & built JARs) |
| `spyglass run <shotfile.yaml> [--update-baselines] [--scene a,b] [--visible]` | Execute declarative scenes, linters, overlays, cards, clips, and golden baseline diffs |
| `spyglass watch <shotfile.yaml>` | Keep session alive and re-run whenever your plugin or mod JAR rebuilds |
| `spyglass stop` | Cleanly terminate any stray or lingering Spyglass client/server processes |
| `spyglass diff <base.png> <actual.png> [--out diff.png] [--max 0.5]` | Compare two screenshots and emit a 3-panel diff heatmap |
| `spyglass compare <left.png> <right.png> --out c.png [--mode split\|side_by_side]` | Render a split-screen or side-by-side showcase comparison card |
| `spyglass compose <c1.mp4> <c2.mp4> --out trailer.mp4 [--intro-title "..."] [--audio m.mp3]` | Stitch multiple clips into an Onyx Editorial trailer with crossfades, title cards & music |
| `spyglass mcp` | Start the Spyglass stdio MCP server for AI coding agents |
| `spyglass smoke` / `smoke-m1` / `smoke-fabric` / `smoke-neoforge` | Run built-in end-to-end smoke checks across Paper, Fabric, and NeoForge |

---

## Declarative Shotfile (`spyglass.yaml`)

Commit repeatable visual verification and showcase specs directly inside your Paper plugin, Fabric mod, or NeoForge mod repository.

### Paper 26.3 Plugin Example (`loader: paper`, default)

```yaml
mcVersion: "26.3"
loader: paper               # "paper" (default), "fabric", or "neoforge"
profile: "showcase"         # "verify" (fast vanilla) or "showcase"
shaders: false              # set true to auto-provision Sodium + Iris 26.3
plugin: "build/libs/MyPlugin-1.0.0.jar"
outputDir: ".spyglass/output"
baselinesDir: ".spyglass/baselines"
resetWorld: true

scenes:
  - name: shop_verification
    op: true
    actions:
      - type: console
        command: "time set noon"
      - type: build_studio
        preset: pedestal
        center: { x: 0, y: -60, z: 4 }
      - type: clear_chat
      - type: command
        command: "/shop"
      - type: wait
        ms: 500
      - type: capture
        name: shop_gui
        region: gui
        padding: 0
        overlay: slot_indices
        showcaseCard:
          backdrop: blurred_world
          title: "Arcane Market"
          subtitle: "Paper 26.3 Shop GUI"
      - type: capture
        name: shop_tooltips
        region: gui
        hoverSlots: [11, 13, 15]
      - type: click_slot
        slot: 11
        button: left
      - type: wait
        ms: 500
      - type: capture
        name: purchase_feedback
        region: full
    assert:
      noServerErrors: true
      noLeakedMiniMessage: true
      noUnparsedPlaceholders: true
      noMissingTextures: true
      baseline:
        maxDiffPercent: 1.0
```

### Fabric / NeoForge 26.3 Mod Example (`loader: fabric` or `loader: neoforge`)

```yaml
mcVersion: "26.3"
loader: neoforge            # or "fabric" (Fabric API is mounted automatically)
mod: "build/libs/my-mod-26.3.jar"
mods:                       # optional dependency mod JARs
  - "libs/my-library-mod.jar"
worldType: flat             # "flat" (classic superflat at Y=-60) or "normal"
resetWorld: true

scenes:
  - name: custom_block_showcase
    actions:
      - type: console
        command: "time set noon"
      - type: build_studio
        preset: plaza
        center: { x: 0, y: -60, z: 3 }
      - type: console
        command: "setblock 0 -60 3 mymod:arcane_altar"
      - type: clear_chat
      - type: frame_box
        min: { x: -3, y: -60, z: 0 }
        max: { x: 3, y: -57, z: 6 }
        angle: three_quarter
        fov: 46
      - type: capture
        name: altar_hero
        region: full
        hideHud: true
        hideHand: true
      - type: reset_camera
    assert:
      noServerErrors: true
      noMissingTextures: true
```

### Multi-POV + Skins/Capes + Rigged NPC Example (Paper, Fabric, or NeoForge Server)

```yaml
mcVersion: "26.3"           # or "1.21.1", "1.21.4", "1.21.8", "1.21.11"
loader: fabric              # works identically on "paper", "fabric", and "neoforge"
mode: server                # spawns a real local Fabric/NeoForge dedicated server
username: Qceee
skin: "player:Qceee"        # live Mojang skin + Mojang/OptiFine cape, cached offline
players:
  - id: partner
    username: jeb_
    skin: "player:jeb_"
resetWorld: true

scenes:
  - name: dual_pov_scene
    actions:
      - type: build_studio
        preset: plaza
        center: { x: 0, y: -60, z: 0 }
      - type: spawn_npc
        id: guard
        name: "Royal Guard"
        x: 0
        y: -59
        z: 2.5
        skin: "preset:royal"
        equipment: { mainHand: "minecraft:netherite_sword", chest: "minecraft:diamond_chestplate" }
        rig: { preset: salute }
      - type: parallel
        tracks:
          - actor: main
            steps:
              - { type: move_to, x: -2.2, z: -1.5, sprint: true }
              - { type: look_at, target: "jeb_" }
              - { type: rig, target: "self", preset: wave, loop: true }
          - actor: partner
            steps:
              - { type: move_to, x: 2.2, z: -1.5 }
              - { type: look_at, target: "Qceee" }
              - { type: swing_hand, hand: main }
      - type: capture
        actor: main
        name: qceee_pov
      - type: capture
        actor: partner
        name: partner_pov
```

---

## AI Agent Skill & MCP Integration

### 1. Install the Agent Skill (`skills/spyglass/SKILL.md`)

Give your AI coding agent (Antigravity, Claude Code, Codex, Cursor, OpenCode, etc.) the built-in Spyglass operational playbook in one command:

```bash
npx skills add Skullmc1/Spyglass
```

*(Also bundled at [`skills/spyglass/SKILL.md`](skills/spyglass/SKILL.md), alongside [`AGENTS.md`](AGENTS.md) and [`CLAUDE.md`](CLAUDE.md).)*

### 2. Add the Spyglass MCP Server

Add Spyglass to your MCP client config — **zero local build required**:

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

*(Or point `"command": "node", "args": ["/path/to/Spyglass/bin/spyglass.mjs", "mcp"]` when running from a local clone.)*

### Exposed MCP Tools
- **`spyglass_session`** — `start`, `deploy`/`reload` (keeps client warm!), `status`, `stop` across Paper, Fabric, and NeoForge (`singleplayer` or multi-POV `server` mode, hidden by default).
- **`spyglass_run`** — Execute a batched sequence of commands, waits, GUI clicks/hovers, `use_item`, `interact_block`, `click_widget`, `type_text`, `press_key`, custom skins/capes (`set_skin`, `set_name`), rigged NPCs (`spawn_npc`, `update_npc`, `remove_npc`, `rig`), multi-POV player controls (`move_to`, `player_input`, `look_at`, `swing_hand`, `chat`, `add_player`, `parallel`), freecam framing, `record_orbit`, `record_path`, `record_clip`, `compose_video`, `compare_card`, and multi-actor captures in one round-trip.
- **`spyglass_inspect`** — Fast zero-screenshot inspection of open GUI slots/lore/widgets, scoreboard, bossbars, title, actionbar, recent chat, nearby `Display`/`ArmorStand` entities, lint findings, and server errors (for `main` or any extra `actor`).
- **`spyglass_diff`** — Compare two PNGs and return diff percentage, similarity, and a 3-panel diff heatmap.
- **`spyglass_compare`** — Render a publication-ready split-screen or side-by-side showcase comparison card from any two PNG files.
- **`spyglass_compose`** — Stitch multiple MP4/WebP/GIF clips into a single Onyx Editorial trailer with `xfade` transitions, blurred-world intro/outro title cards, lower-third captions, speed ramps, and optional soundtrack.
- **`spyglass_run_shotfile`** — Run any declarative `spyglass.yaml` suite reusing the active warm session.
- **`spyglass_showcase`** — One-call generator for GUI marketing cards (`gui_card`), auto-framed freecam hero shots (`hero_shot`), and orbital turntable clips (`orbit_clip`).

---

## Repository Structure

```text
Spyglass/
├── packages/
│   ├── protocol/          # Shared Zod schemas for Lens WebSocket JSON-RPC & ClientState
│   ├── runtime/           # Self-managed ~/.spyglass/ cache (JDK 21/25, MC 26.3 & 1.21.x, skins, loaders, PID registry)
│   ├── server/            # Ephemeral local Paper, Fabric, and NeoForge dedicated server managers & log parsers
│   ├── imaging/           # sharp crops, tooltip sheets, slot overlays, linters, diffs, Onyx Editorial cards, ffmpeg
│   ├── mcp/               # Persistent SpyglassSessionManager (multi-POV Paper/Fabric/NeoForge), YAML runner & MCP server
│   └── cli/               # `spyglass` CLI entry point
├── mods/
│   ├── lens/                     # Java 25 Fabric 26.3 Lens mod + shared loader-agnostic core & Mixins
│   ├── lens-neoforge/            # Java 25 NeoForge 26.3 Lens mod (shares core & Mixins from mods/lens)
│   ├── lens-1.21.{1,4,8,11}/     # Java 21 Fabric 1.21.x Lens mods (Mojang mappings, remapped)
│   └── lens-neoforge-1.21.{1,4,8,11}/ # Java 21 NeoForge 1.21.x Lens mods (shares 1.21.x core)
├── skills/
│   └── spyglass/SKILL.md  # Installable Agent Skill (`npx skills add Skullmc1/Spyglass`)
├── fixtures/
│   └── demo-plugin/       # Sample Paper 26.3 plugin + spyglass.yaml & showcase.yaml test suites
├── docs/
│   └── showcase/          # Curated real-world verification & showcase captures
├── AGENTS.md              # Operational & developer guide for AI coding agents
└── CLAUDE.md              # Quick-start instructions for Claude Code
```

## License

MIT

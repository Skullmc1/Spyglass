# Spyglass

**Visual verification and automated showcase studio for AI agents developing Minecraft `26.3` and `1.21.x` (`1.21.0–1.21.11`) Paper plugins, Fabric mods, and NeoForge mods.**

AI coding agents can compile Java plugins and mods and run unit tests, but they are blind to what players actually see—missing textures, clipped tooltips, leaked MiniMessage tags, misaligned chest GUIs, broken block models/holograms, and messy chat/HUD overlays. **Spyglass** closes that loop locally: it manages its own **Minecraft `26.3` & `1.21.x`** clients, **Fabric**, **NeoForge**, **Paper**, and **Adoptium Temurin JDK** runtimes, renders directly from Minecraft's framebuffer, extracts structured UI telemetry, runs automated visual/text linters, diffs against golden baselines, and produces showcase-ready marketing cards and orbital/spline WebP/GIF/MP4 clips.

### Supported Matrix

| Minecraft Version | Paper | Fabric | NeoForge | Java Runtime |
| :--- | :---: | :---: | :---: | :--- |
| **`26.3`** *(default)* | Supported | Supported | Supported | Java 25+ |
| **`1.21.9 – 1.21.11`** *(Lens `1.21.11`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21.5 – 1.21.8`** *(Lens `1.21.8`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21.2 – 1.21.4`** *(Lens `1.21.4`)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |
| **`1.21 – 1.21.1`** *(Lens `1.21.1` LTS)* | Supported | Supported | Supported | Java 21–25 *(auto-provisions Temurin 21)* |

---

## Showcase Gallery (Real-World Mods & Plugins Verified on Minecraft 26.3)

All images below were captured automatically by Spyglass against real release JARs—with zero manual gameplay, zero OS cursor hijacking, and zero manual cropping.

### 1. Fabric 26.3 & NeoForge 26.3 Mods — [Waystones](https://modrinth.com/mod/waystones) + [Jade](https://modrinth.com/mod/jade) + [Xaero's Minimap](https://modrinth.com/mod/xaeros-minimap)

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

#### Multi-Version Matrix Verified (`1.21.4` alongside `26.3`)

| Paper 1.21.4 — AuraSkills Marketing Card | NeoForge 1.21.4 — Traveler's Backpack + Jade (Auto Temurin 21) |
| :---: | :---: |
| ![Paper 1.21.4 AuraSkills Card](docs/showcase/paper-1214-auraskills-card.png) | ![NeoForge 1.21.4 Backpacks HUD](docs/showcase/neoforge-1214-backpacks-hud.png) |

#### Cinematic Showcase Studio 2.0 (`record_path`, `record_clip`, `compare_card`)

| Split-Screen Lighting Comparison (`compare_card: split`) | Side-by-Side Vanilla vs Shaders (`spyglass compare`) |
| :---: | :---: |
| ![Noon vs Golden Hour Split Card](docs/showcase/studio2-noon-vs-sunset-split.png) | ![Vanilla vs BSL Shaders Side-by-Side](docs/showcase/vanilla-vs-bsl-side-by-side.png) |

| Catmull-Rom Spline Flythrough + `timeSweep` (`record_path`) | Live Interactive GUI Purchase Flow (`record_clip`) |
| :---: | :---: |
| ![Sunrise to Sunset Flythrough](docs/showcase/studio2-flythrough.webp) | ![Interactive Shop Clip](docs/showcase/studio2-shop-clip.webp) |

#### 60 FPS Cinema Engine (`render_path` Direct RGBA Pipe, Camera Roll, Slow-Mo & `compose_video`)

| Camera Roll Dutch Tilt (`roll: -10°` + BSL Shaders) | Multi-Scene Composed Trailer Frame (`compose_video` Lower Third) |
| :---: | :---: |
| ![Dutch Tilt Cinema Hero](docs/showcase/cinema-dutch-tilt-hero.png) | ![Composed Trailer Lower Third](docs/showcase/cinema-lower-third-shot.png) |

**Automated Multi-Scene Composed Trailer Preview (`record_path` 60 FPS + `record_clip` 30 FPS + `compose_video`):**

![Spyglass Cinema Engine Trailer Preview](docs/showcase/cinema-trailer-preview.webp)

---

### 2. [Arcanum v1.12.5](https://github.com/Skullmc1/Arcanum) (Paper 26.3) — Codex GUIs, Live HUD, Particle Trails & `/hat`

| GUI Marketing Card (`showcaseCard`) | Detached Freecam Hero Shot (`/hat` Beacon + Particle Trail) |
| :---: | :---: |
| ![Arcanum Codex Card](docs/showcase/arcanum-codex-card.png) | ![Arcanum Freecam Hero](docs/showcase/arcanum-freecam-hero.png) |

| Multi-Slot Tooltip Contact Sheet (`hoverSlots`) | Live Navigation HUD + Clickable Chat (`clear_chat`) |
| :---: | :---: |
| ![Arcanum Arcane Tooltips](docs/showcase/arcanum-arcane-tooltips.png) | ![Arcanum Live HUD](docs/showcase/arcanum-hud.png) |

**Automated 16-Frame Orbital Turntable (`record_orbit` -> WebP):**

![Arcanum Pedestal Orbit](docs/showcase/arcanum-orbit.webp)

---

### 3. [AuraSkills 2.4.0](https://modrinth.com/plugin/auraskills) (Paper 26.3) — Wide RPG Tooltips, Slot Discovery & Live Level-Up HUD

| Unclipped Wide Tooltip Contact Sheet (`hoverSlots`) | Pixel-Aligned `slot_indices` Debug Overlay (`Fighting Levels`) |
| :---: | :---: |
| ![AuraSkills Tooltips](docs/showcase/auraskills-tooltips.png) | ![AuraSkills Overlay](docs/showcase/auraskills-overlay.png) |

![AuraSkills Survival HUD — Level-Up Title, Mana ActionBar & Bordered Chat](docs/showcase/auraskills-hud.png)

---

### 4. [FancyHolograms 3.0](https://modrinth.com/plugin/fancyholograms) & [PlayerKits 2](https://modrinth.com/plugin/playerkits-2) (Paper 26.3) — 3D Display Entities & Right-Click Preview Cards

| FancyHolograms 3.0 — Auto-Framed Freecam Hero (`48°` FOV, `hideHud`) | PlayerKits 2 — Right-Click `Kit Preview` Marketing Card |
| :---: | :---: |
| ![FancyHolograms Hero](docs/showcase/fancyholograms-hero.png) | ![PlayerKits 2 Preview Card](docs/showcase/playerkits-preview-card.png) |

---

### 5. Automated Visual Regression Diffing (`spyglass diff` / `baseline`)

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

1. **Self-Managed Local Runtime (`~/.spyglass/`):** Automatically detects Java 25+ and caches Minecraft **26.3** (client JAR, 74 libraries, 5,149 assets with fast verified-stamp skipping), **Fabric Loader 0.20.1 + Fabric API**, **NeoForge 26.3** (via headless installer), **Paper 26.3**, and optional **Sodium + Iris 26.3** (Fabric or NeoForge) for showcase profiles—without ever touching your real `.minecraft` directory or requiring Microsoft login.
2. **Dual-Loader In-Game Harness (`mods/lens` + `mods/lens-neoforge`):** Lightweight Java 25 Fabric 26.3 and NeoForge 26.3 mods sharing a single loader-agnostic RPC core and Mixin suite. Exposes a localhost-only WebSocket RPC bridge supporting:
   - **Direct Framebuffer Capture:** Grabs PNGs straight from `GameRenderer.mainRenderTarget()` with automatic vanilla toast suppression and frame-synced settle ticks.
   - **Singleplayer Mod Worlds (`open_singleplayer` + `server_command`):** Automatically creates/resets clean classic superflat (`WorldPresets.FLAT`) or normal singleplayer worlds for Fabric & NeoForge mods and runs integrated-server commands (`build_studio`, `setblock`, `give`, `tp`, `time set`).
   - **Virtual Cursor & Modifiers (`hover_slot` with `shift`/`ctrl`/`alt`):** Injects virtual GUI coordinates into `MouseHandler` and virtual modifier keys into `InputConstants` so Minecraft and mods render real multi-line and Shift-expanded tooltips without touching your OS mouse or keyboard.
   - **Full Input & Custom-Screen Automation:** `send_command`, `click_slot`, `use_item` (right-click held items), `interact_block` (right-click placed blocks like Cooking Pots or chests), `click_widget` (by label or index), `type_text` (search boxes & `EditBox` inputs), `press_key` (`escape`, `e`, `f3`, mod keybinds), `close_screen`, `clear_chat`.
   - **Resource Pack & Shaderpack Studio (`resourcePacks` + `shaderPack`):** Mount local `.zip`/folder resource packs automatically in `options.txt` and auto-provision local or Modrinth Iris shaderpacks (e.g. `shaderPack: "modrinth:bsl-shaders"`) via `config/iris.properties`.
   - **Detached Freecam & Telephoto FOV:** Overrides `Camera.alignWithEntity` and `Camera.calculateFov` plus `GameRenderer.renderItemInHand` for unobstructed showcase photography and smooth orbital camera splines.
   - **"Minecraft DevTools" State Dump:** Extracts open container slots, `DataComponents.LORE`, `ITEM_MODEL`, `CUSTOM_MODEL_DATA`, pixel bounds, active bossbars, scoreboards, Titles/Subtitles, ActionBars, chat history, and nearby `Display`/`ArmorStand` entities.
3. **Imaging, Linters & Showcase Studio (`@spyglass/imaging` + `@spyglass/mcp`):**
   - **Automated Linters:** Flags `LEAKED_MINIMESSAGE` (`<gradient:...>`), `UNPARSED_PLACEHOLDER` (`%player_name%`), `RAW_LEGACY_COLOR` (`&a`/`§`), `UNTRANSLATED_KEY`, `MISSING_TEXTURE` (`missingno` magenta-black checkerboard pixel scan), and correlated Paper `SERVER_ERROR` stack traces.
   - **Contact Sheets & Overlays:** Stitches multi-slot tooltip contact sheets to save agent vision tokens, and draws `slot_indices` debug overlays for zero-knowledge GUI mapping.
   - **Cinema & Showcase Studio (`v0.4.0`):** Direct-to-`ffmpeg` raw RGBA framebuffer pipe inside Lens (15× faster, true **30–60 FPS** up to 4K), **camera roll** (Dutch tilt / banking), **deterministic simulation stepping** (`lockSimulation` + `simulationSpeed` slow-mo via `/tick`), Catmull-Rom spline flythroughs (`record_path` + `timeSweep`), orbital turntables (`record_orbit`), live real-time action streams (`record_clip`), **multi-scene trailer composition** (`compose_video` / `spyglass compose` with `xfade` crossfades, intro/outro title cards, lower-third captions, speed ramps, and optional soundtrack), blurred-backdrop GUI cards (`showcaseCard`), and split/side-by-side comparison banners (`compare_card` / `spyglass compare`).
4. **Zero-Config Distribution:** Ships a standalone CLI bundle (`bin/spyglass.mjs`) and automatically downloads & SHA-256-verifies prebuilt Lens mod JARs from GitHub Releases into `~/.spyglass/lens/` when not building from source.

---

## Requirements

- **Node.js 20+** *(no pnpm or Gradle required when using `npx -y spyglass-mc`)*
- **Java 25+** for Minecraft `26.3` *(Java 21 for `1.21.4` is auto-provisioned via Adoptium Temurin if needed)*
- **GPU / OpenGL** (local Windows/macOS desktop environment)
- **ffmpeg** on `PATH` *(optional — required only for `record_orbit` / `record_path` / `record_clip` WebP/GIF/MP4 animations)*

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
| `spyglass doctor [--mc 26.3] [--provision] [--loader paper\|fabric\|neoforge\|all]` | Verify local Java 25+, Node, cache state, and optionally download MC 26.3 / Fabric / NeoForge / Paper |
| `spyglass init [--loader paper\|fabric\|neoforge] [--out spyglass.yaml]` | Scaffold a starter `spyglass.yaml` shotfile (auto-detects Paper/Fabric/NeoForge & built JARs) |
| `spyglass run <shotfile.yaml> [--update-baselines] [--scene a,b]` | Execute declarative scenes, linters, overlays, cards, clips, and golden baseline diffs |
| `spyglass watch <shotfile.yaml>` | Keep session alive and re-run whenever your plugin or mod JAR rebuilds |
| `spyglass diff <base.png> <actual.png> [--out diff.png] [--max 0.5]` | Compare two screenshots and emit a 3-panel diff heatmap |
| `spyglass compare <left.png> <right.png> --out c.png [--mode split\|side_by_side]` | Render a split-screen or side-by-side showcase comparison card |
| `spyglass compose <c1.mp4> <c2.mp4> --out trailer.mp4 [--intro-title "..."] [--audio m.mp3]` | Stitch multiple clips into a polished trailer with crossfades, title cards & music |
| `spyglass mcp` | Start the Spyglass stdio MCP server for AI coding agents |
| `spyglass smoke` / `smoke-m1` / `smoke-fabric` / `smoke-neoforge` | Run built-in end-to-end smoke checks across Paper, Fabric, and NeoForge 26.3 |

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

---

## AI Agent & MCP Integration

Spyglass ships with a first-class stdio **MCP Server** (`spyglass mcp`) plus dedicated agent instructions in **[AGENTS.md](AGENTS.md)** and **[CLAUDE.md](CLAUDE.md)**.

Add Spyglass to your MCP client config (Antigravity, Claude Code, Cursor, Codex, etc.) — **zero local build required**:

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
- **`spyglass_session`** — `start`, `deploy`/`reload` (keeps client warm!), `status`, `stop`.
- **`spyglass_run`** — Execute a batched sequence of commands, waits, GUI clicks/hovers, `use_item`, `interact_block`, `click_widget`, `type_text`, `press_key`, freecam framing, studio building, `record_orbit`, `record_path` (Catmull-Rom flythrough + `timeSweep`), `record_clip` (live action clip), `compare_card`, and captures in one round-trip.
- **`spyglass_inspect`** — Fast zero-screenshot inspection of open GUI slots/lore/widgets, scoreboard, bossbars, title, actionbar, recent chat, nearby `Display`/`ArmorStand` entities, lint findings, and server errors.
- **`spyglass_diff`** — Compare two PNGs and return diff percentage, similarity, and a 3-panel diff heatmap.
- **`spyglass_compare`** — Render a publication-ready split-screen or side-by-side showcase comparison card from any two PNG files.
- **`spyglass_compose`** — Stitch multiple MP4/WebP/GIF clips into a single trailer with `xfade` transitions, intro/outro title cards, lower-third captions, speed ramps, and optional soundtrack.
- **`spyglass_run_shotfile`** — Run any declarative `spyglass.yaml` suite reusing the active warm session.
- **`spyglass_showcase`** — One-call generator for GUI marketing cards (`gui_card`), auto-framed freecam hero shots (`hero_shot`), and orbital turntable clips (`orbit_clip`).

---

## Repository Structure

```text
Spyglass/
├── packages/
│   ├── protocol/          # Shared Zod schemas for Lens WebSocket JSON-RPC & ClientState
│   ├── runtime/           # Self-managed ~/.spyglass/ cache (Java 25, MC 26.3, Fabric, NeoForge, Sodium/Iris, Paper)
│   ├── server/            # Ephemeral local Paper 26.3 process manager & log/error parser
│   ├── imaging/           # sharp crops, tooltip sheets, slot overlays, linters, diffs, framing, cards, ffmpeg
│   ├── mcp/               # Persistent SpyglassSessionManager (Paper/Fabric/NeoForge), YAML runner & stdio MCP server
│   └── cli/               # `spyglass` CLI entry point
├── mods/
│   ├── lens/                  # Java 25 Fabric 26.3 Lens mod + shared loader-agnostic core & Mixins
│   ├── lens-neoforge/         # Java 25 NeoForge 26.3 Lens mod (shares core & Mixins from mods/lens)
│   ├── lens-1.21.4/           # Java 21 Fabric 1.21.4 Lens mod (Mojang mappings, remapped)
│   └── lens-neoforge-1.21.4/  # Java 21 NeoForge 1.21.4 Lens mod (shares 1.21.4 router & core)
├── fixtures/
│   └── demo-plugin/       # Sample Paper 26.3 plugin + spyglass.yaml & showcase.yaml test suites
├── docs/
│   └── showcase/          # Curated real-world verification & showcase captures
├── AGENTS.md              # Operational & developer guide for AI coding agents
└── CLAUDE.md              # Quick-start instructions for Claude Code
```

## License

MIT

# Spyglass

**Visual verification and automated showcase studio for AI agents developing Minecraft 26.3 Paper plugins.**

AI coding agents can compile Java plugins and run unit tests, but they are blind to what players actually see—missing textures, clipped tooltips, leaked MiniMessage tags, misaligned chest GUIs, broken holograms, and messy chat/HUD formatting. **Spyglass** closes that loop locally: it manages its own **Minecraft 26.3** client and **Paper 26.3** server, renders your plugin directly from Minecraft's framebuffer, extracts structured UI telemetry, runs automated visual/text linters, diffs against golden baselines, and produces showcase-ready marketing cards and orbital WebP/GIF/MP4 turntables.

---

## Showcase Gallery (Real-World Plugins Verified on Paper 26.3)

All images below were captured automatically by Spyglass against real release JARs—with zero manual gameplay, zero OS cursor hijacking, and zero manual cropping.

### 1. [Arcanum v1.12.5](https://github.com/Skullmc1/Arcanum) — Codex GUIs, Live HUD, Particle Trails & `/hat`

| GUI Marketing Card (`showcaseCard`) | Detached Freecam Hero Shot (`/hat` Beacon + Particle Trail) |
| :---: | :---: |
| ![Arcanum Codex Card](docs/showcase/arcanum-codex-card.png) | ![Arcanum Freecam Hero](docs/showcase/arcanum-freecam-hero.png) |

| Multi-Slot Tooltip Contact Sheet (`hoverSlots`) | Live Navigation HUD + Clickable Chat (`clear_chat`) |
| :---: | :---: |
| ![Arcanum Arcane Tooltips](docs/showcase/arcanum-arcane-tooltips.png) | ![Arcanum Live HUD](docs/showcase/arcanum-hud.png) |

**Automated 16-Frame Orbital Turntable (`record_orbit` -> WebP):**

![Arcanum Pedestal Orbit](docs/showcase/arcanum-orbit.webp)

---

### 2. [AuraSkills 2.4.0](https://modrinth.com/plugin/auraskills) — Wide RPG Tooltips, Slot Discovery & Live Level-Up HUD

| Unclipped Wide Tooltip Contact Sheet (`hoverSlots`) | Pixel-Aligned `slot_indices` Debug Overlay (`Fighting Levels`) |
| :---: | :---: |
| ![AuraSkills Tooltips](docs/showcase/auraskills-tooltips.png) | ![AuraSkills Overlay](docs/showcase/auraskills-overlay.png) |

![AuraSkills Survival HUD — Level-Up Title, Mana ActionBar & Bordered Chat](docs/showcase/auraskills-hud.png)

---

### 3. [FancyHolograms 3.0](https://modrinth.com/plugin/fancyholograms) & [PlayerKits 2](https://modrinth.com/plugin/playerkits-2) — 3D Display Entities & Right-Click Preview Cards

| FancyHolograms 3.0 — Auto-Framed Freecam Hero (`48°` FOV, `hideHud`) | PlayerKits 2 — Right-Click `Kit Preview` Marketing Card |
| :---: | :---: |
| ![FancyHolograms Hero](docs/showcase/fancyholograms-hero.png) | ![PlayerKits 2 Preview Card](docs/showcase/playerkits-preview-card.png) |

---

### 4. Automated Visual Regression Diffing (`spyglass diff` / `baseline`)

When a capture drifts from its golden baseline, Spyglass generates a 3-panel **Baseline | Actual | Diff Heatmap** highlighting changed pixels in magenta so agents and developers can pinpoint regressions in seconds:

![3-Panel Visual Regression Diff Heatmap](docs/showcase/demo-diff-heatmap.png)

---

## How It Works

```mermaid
flowchart LR
    Agent["AI Agent (MCP / CLI)"] --> Host["Spyglass Host (TypeScript)"]
    Host -->|"Fill v3 API / stdin / logs"| Paper["Local Paper 26.3 Server"]
    Host -->|"Localhost WebSocket RPC"| Lens["Warm MC 26.3 Fabric Client + Spyglass Lens"]
    Lens <-->|"Offline MC Protocol (127.0.0.1)"| Paper
    Lens -->|"Direct FBO PNG + Structured Telemetry"| Host
    Host -->|"sharp / ffmpeg"| Media["Crops, Tooltips, Overlays, Diffs, Cards, WebP/GIF/MP4"]
```

1. **Self-Managed Local Runtime (`~/.spyglass/`):** Automatically detects Java 25+ and caches Minecraft **26.3** (client JAR, 74 libraries, 5,149 assets with fast verified-stamp skipping), **Fabric Loader 0.20.1 + Fabric API**, **Paper 26.3**, and optional **Sodium + Iris 26.3** for showcase profiles—without ever touching your real `.minecraft` directory or requiring Microsoft login (`online-mode=false`).
2. **In-Game Harness (`mods/lens`):** A lightweight Java 25 Fabric 26.3 mod running inside the warm client. Exposes a localhost-only WebSocket RPC bridge supporting:
   - **Direct Framebuffer Capture:** Grabs PNGs straight from `GameRenderer.mainRenderTarget()` with automatic vanilla toast suppression and frame-synced settle ticks.
   - **Virtual Cursor Hover (`hover_slot`):** Injects virtual GUI coordinates into `MouseHandler` so Minecraft renders real multi-line item tooltips on any slot without moving your real OS mouse.
   - **Full Input Automation:** `send_command`, `click_slot` (`left`, `right`, `shift_left`, `shift_right`, `middle`, `drop`), `use_item` (right-click held custom items like Codex books or wands), `close_screen`, `clear_chat`.
   - **Detached Freecam & Telephoto FOV:** Overrides `Camera.alignWithEntity` and `Camera.calculateFov` plus `GameRenderer.renderItemInHand` for unobstructed showcase photography and smooth orbital camera splines.
   - **"Minecraft DevTools" State Dump:** Extracts open container slots, `DataComponents.LORE`, `ITEM_MODEL`, `CUSTOM_MODEL_DATA`, pixel bounds, active bossbars, scoreboards, Titles/Subtitles, ActionBars, chat history, and nearby `Display`/`ArmorStand` entities.
3. **Imaging, Linters & Showcase Studio (`@spyglass/imaging` + `@spyglass/mcp`):**
   - **Automated Linters:** Flags `LEAKED_MINIMESSAGE` (`<gradient:...>`), `UNPARSED_PLACEHOLDER` (`%player_name%`), `RAW_LEGACY_COLOR` (`&a`/`§`), `UNTRANSLATED_KEY`, `MISSING_TEXTURE` (`missingno` magenta-black checkerboard pixel scan), and correlated Paper `SERVER_ERROR` stack traces.
   - **Contact Sheets & Overlays:** Stitches multi-slot tooltip contact sheets to save agent vision tokens, and draws `slot_indices` debug overlays for zero-knowledge GUI mapping.
   - **Showcase Studio:** Generates blurred-backdrop/gradient GUI marketing cards (`showcaseCard`), instant studio pedestals (`build_studio`), auto-framed shots (`frame_box`, `frame_display`), and animated **WebP / GIF / MP4** turntables (`record_orbit` via `ffmpeg`).

---

## Requirements

- **Node.js 22+** and **pnpm**
- **Java 25+** (required by Minecraft 26.3 & Paper 26.3)
- **GPU / OpenGL** (local Windows/macOS desktop environment)
- **ffmpeg** on `PATH` *(optional — required only for `record_orbit` WebP/GIF/MP4 animations)*

---

## Quick Start

```bash
# 1. Install dependencies, build TypeScript packages, and run unit tests
pnpm install
pnpm build
pnpm test

# 2. Check your environment and pre-download MC 26.3, Fabric, and Paper 26.3 into ~/.spyglass/
pnpm spyglass doctor --provision

# 3. Build the in-game Fabric 26.3 Lens mod (and optional demo plugin fixture)
./mods/lens/gradlew -p mods/lens build
./fixtures/demo-plugin/gradlew -p fixtures/demo-plugin build

# 4. Run the built-in verification & showcase suites
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml --update-baselines
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml
pnpm spyglass run fixtures/demo-plugin/showcase.yaml
```

> On Windows PowerShell, use `.\mods\lens\gradlew.bat -p mods/lens build` and `.\fixtures\demo-plugin\gradlew.bat -p fixtures/demo-plugin build`.

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `spyglass doctor [--mc 26.3] [--provision]` | Verify local Java 25+, Node, cache state, and optionally download MC 26.3 / Fabric / Paper |
| `spyglass init [--out spyglass.yaml]` | Scaffold a starter `spyglass.yaml` shotfile (auto-detects Gradle/Maven plugin JARs) |
| `spyglass run <shotfile.yaml> [--update-baselines] [--scene a,b]` | Execute declarative scenes, linters, overlays, cards, clips, and golden baseline diffs |
| `spyglass watch <shotfile.yaml>` | Keep the warm MC 26.3 client alive and auto-redeploy Paper whenever your plugin JAR rebuilds |
| `spyglass diff <base.png> <actual.png> [--out diff.png] [--max 0.5]` | Compare two screenshots and emit a 3-panel diff heatmap |
| `spyglass mcp` | Start the Spyglass stdio MCP server for AI coding agents |
| `spyglass smoke` / `spyglass smoke-m1` | Run built-in end-to-end smoke checks against `fixtures/demo-plugin` |

---

## Declarative Shotfile (`spyglass.yaml`)

Commit repeatable visual verification and showcase specs directly inside your plugin repository:

```yaml
mcVersion: "26.3"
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

---

## AI Agent & MCP Integration

Spyglass ships with a first-class stdio **MCP Server** (`spyglass mcp`) plus dedicated agent instructions in **[AGENTS.md](AGENTS.md)** and **[CLAUDE.md](CLAUDE.md)**.

Add Spyglass to your MCP client config (Antigravity, Claude Code, Cursor, Codex, etc.):

```json
{
  "mcpServers": {
    "spyglass": {
      "command": "node",
      "args": ["/absolute/path/to/Spyglass/packages/cli/dist/index.js", "mcp"]
    }
  }
}
```

### Exposed MCP Tools
- **`spyglass_session`** — `start`, `deploy`/`reload` (keeps client warm!), `status`, `stop`.
- **`spyglass_run`** — Execute a batched sequence of commands, waits, GUI clicks/hovers, `use_item`, freecam framing, studio building, orbital recording, and captures in one round-trip. Returns MCP PNG image blocks + saved file paths + lint findings + structured `ClientState` + correlated server errors.
- **`spyglass_inspect`** — Fast zero-screenshot inspection of open GUI slots/lore, scoreboard, bossbars, title, actionbar, recent chat, nearby `Display`/`ArmorStand` entities, lint findings, and server errors.
- **`spyglass_diff`** — Compare two PNGs and return diff percentage, similarity, and a 3-panel diff heatmap.
- **`spyglass_run_shotfile`** — Run any declarative `spyglass.yaml` suite reusing the active warm session.
- **`spyglass_showcase`** — One-call generator for GUI marketing cards (`gui_card`), auto-framed freecam hero shots (`hero_shot`), and orbital turntable clips (`orbit_clip`).

---

## Repository Structure

```text
Spyglass/
├── packages/
│   ├── protocol/          # Shared Zod schemas for Lens WebSocket JSON-RPC & ClientState
│   ├── runtime/           # Self-managed ~/.spyglass/ cache (Java 25, MC 26.3, Fabric, Sodium/Iris, Paper)
│   ├── server/            # Ephemeral local Paper 26.3 process manager & log/error parser
│   ├── imaging/           # sharp crops, tooltip sheets, slot overlays, linters, diffs, framing, cards, ffmpeg
│   ├── mcp/               # Persistent warm SpyglassSessionManager, YAML shotfile runner & stdio MCP server
│   └── cli/               # `spyglass` CLI entry point
├── mods/
│   └── lens/              # Java 25 Fabric 26.3 in-game harness mod (FBO capture, virtual hover, freecam, telemetry)
├── fixtures/
│   └── demo-plugin/       # Sample Paper 26.3 plugin + spyglass.yaml & showcase.yaml test suites
├── docs/
│   └── showcase/          # Curated real-world verification & showcase captures
├── AGENTS.md              # Operational & developer guide for AI coding agents
└── CLAUDE.md              # Quick-start instructions for Claude Code
```

## License

MIT

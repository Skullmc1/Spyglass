# CLAUDE.md

This repository is **Spyglass** — a local visual verification and showcase studio for AI agents developing **Minecraft 26.3 and 1.21.4** Paper plugins, Fabric mods, and NeoForge mods.

Read **[AGENTS.md](AGENTS.md)** for the full MCP tool schema reference, recommended visual verification loop, shotfile conventions, and architecture notes.

## Quick Reference

### Build & Test
```bash
pnpm install
pnpm build
pnpm test
./mods/lens/gradlew -p mods/lens build --no-daemon
./mods/lens-neoforge/gradlew -p mods/lens-neoforge build --no-daemon
./fixtures/demo-plugin/gradlew -p fixtures/demo-plugin build --no-daemon
```

### Live Verification Commands
```bash
pnpm spyglass doctor --provision
pnpm spyglass run fixtures/demo-plugin/spyglass.yaml
pnpm spyglass run fixtures/demo-plugin/showcase.yaml
pnpm spyglass smoke-fabric
pnpm spyglass smoke-neoforge
```

### Register Spyglass as an MCP Server in Claude Code
```bash
# Zero-config (downloads 60 KB spyglass.tgz & auto-fetches prebuilt Lens JARs from GitHub Releases)
claude mcp add spyglass -- npx --yes --allow-remote=root https://github.com/Skullmc1/Spyglass/releases/latest/download/spyglass.tgz mcp

# Or from a local clone
claude mcp add spyglass -- node /absolute/path/to/Spyglass/bin/spyglass.mjs mcp
```

### Rules When Using Spyglass on a Plugin or Mod
- Specify `loader: "paper"` (default), `"fabric"`, or `"neoforge"` in `spyglass_session` / `spyglass.yaml`.
- For Paper plugins, reuse the warm client via `spyglass_session(action="deploy")` after rebuilds instead of restarting from scratch.
- Map unfamiliar GUIs first with `region: "gui", padding: 0, overlay: "slot_indices"` instead of guessing slot numbers.
- Batch related commands, waits, clicks, and `hoverSlots` captures into a single `spyglass_run` call.
- Call `clear_chat` after `build_studio` or `console` setup commands before capturing chat/HUD screenshots.
- Always call `spyglass_session(action="stop")` when done so background Paper/Minecraft processes exit cleanly.

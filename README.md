# opencode-mcp-toggle

> Seamlessly toggle OpenCode MCP servers on the fly and save context tokens directly from [Paseo](https://paseo.sh).

[![Paseo](https://img.shields.io/badge/Paseo-Plugin-blue)](https://paseo.sh)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

---

## The Problem: MCP Token Bloating

Every active Model Context Protocol (MCP) server injects its full tool schema (names, descriptions, parameters, validation JSON) into **every single LLM request's system prompt**. 

Large MCP servers (like Jira, Playwright, Database inspectors, or Figma) easily consume **3,000 to 10,000+ tokens per turn**. When these tools aren't actively needed for the current task, they waste money, degrade prompt attention, and shrink your useful context window.

While OpenCode's native terminal UI provides `/mcps` to enable/disable servers dynamically, **Paseo currently has no native UI to manage or toggle third-party MCP servers**.

**`opencode-mcp-toggle` bridges this gap.**

---

## Features

- ⚡ **1-Click Dynamic Toggling**: Enable or disable any MCP server in real time via OpenCode's internal server API. Disabling a server instantly purges its tool schemas from subsequent prompt requests.
- 💾 **Auto-Save as Default (`opencode.json`)**:
  - Keep **"Save as default"** checked (default) to persist the toggle state across restarts.
  - Uncheck it to toggle at runtime only — the override lives on this workspace's location inside `opencode serve` (shared by every session in that location, including subagents the agent spawns) and is never written to config. It lasts until the server restarts.
- 📱 **Mobile & Desktop First**:
  - **Desktop**: Compact, anchored inspector popover directly above the composer.
  - **Mobile**: Native adaptive bottom sheet with gesture support.
- 🔒 **Security Hardened**:
  - Resolves target working directories server-side using trusted daemon agent state (prevents path traversal / CWE-22).
  - No secrets or credentials ever cross the client RPC boundary.
- 🚀 **Zero Configuration**:
  - Automatically discovers running `opencode serve` daemon instances and their ports, including v2 ephemeral ports.
  - Works on both OpenCode v1 (`/mcp`, `mcp.*.enabled`) and v2 (`/api/mcp`, `mcp.servers.*.disabled`, Basic auth).
  - Automatically activates in the composer bar only when interacting with OpenCode agents.

---

## Installation

Ensure plugins are enabled in your Paseo daemon (`pluginsEnabled: true` in `~/.paseo/config.json`).

### From Git (Recommended)

```bash
paseo plugin add Davnn1/opencode-mcp-toggle
```

### From Local Checkout

```bash
git clone https://github.com/Davnn1/opencode-mcp-toggle.git
cd ~
paseo plugin install ./opencode-mcp-toggle
```

> **Note**: If installing from a local path on Linux AppImage, always provide a relative path (e.g. `./folder`) from your working directory.

To verify the installation:

```bash
paseo plugin ls
```

---

## Usage

1. Open any **OpenCode agent session** in Paseo (desktop or mobile).
2. Look at the composer bar at the bottom: an **`[ • MCP ]`** pill will appear.

<p align="center">
  <img src="images/composer-pill.png" alt="OpenCode Composer MCP Pill" width="600" />
</p>

3. Tap the pill to open the server manager:

<p align="center">
  <img src="images/mcp-manager.png" alt="MCP Servers Manager Popover" width="360" />
</p>

   - **Flip the switch**: Instantly disconnects or reconnects the MCP server for this workspace's runtime location (shared by every session there, subagents included).
   - **Save as default**: When checked, your choices are automatically saved to your workspace or global `opencode.json(c)`.
   - If a runtime toggle differs from the saved config, it is marked with a `runtime only` badge.

### Mobile Experience

On mobile devices, the manager seamlessly adapts into a native bottom sheet:

<p align="center">
  <img src="images/mobile-sheet.jpeg" alt="Mobile Bottom Sheet" width="300" />
</p>

---

## How It Works

1. **Daemon Service**: Scans running `opencode serve` processes (Linux `/proc` socket lookup, `pgrep` fallback on other hosts) and talks to whichever instance owns the agent's session:
   - OpenCode v2: `GET /api/mcp?location[directory]=…`, `POST /api/experimental/mcp/{name}/connect|disconnect?location[directory]=…`, Basic auth from the process's `OPENCODE_PASSWORD` (Paseo's ephemeral `opencode serve --port 0` instances) or from `$XDG_STATE_HOME/opencode/service.json` (the shared `opencode serve --service` daemon, which keeps its password there instead of in its environment). The nested `location[directory]` param is required — v2 ignores a plain `directory`.
   - OpenCode v1: `GET /mcp`, `POST /mcp/{name}/connect|disconnect`, no auth.
2. **Persistence**: Parses and applies surgical edits to `opencode.json` / `opencode.jsonc` using `jsonc-parser`, preserving comments and formatting. v1 writes `mcp.<name>.enabled`; v2 writes the inverted `mcp.servers.<name>.disabled` flag.
3. **Client UI**: Built with React Native and Paseo's `@getpaseo/plugin` primitives (`ComposerPill`, `ScrollView`, `theme.colors`/`theme.fontSize`), automatically adjusting between desktop popovers and mobile bottom sheets. Requires Paseo 0.22.4 or newer.

---

## License

[MIT](LICENSE) © 2026 Davnn

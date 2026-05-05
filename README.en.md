| Field | Value |
|---|---|
| Author | Evan |
| Date | 2026-05-05 |
| Subject | v0.3.0 major architecture upgrade. Sound playback moves from HTTP-server-relay to direct `afplay` via hooks; no more silence after app/computer restart. LaunchAgent removed; Clash Verge direct-rules requirement gone. v0.2.x users get auto-migrated on first launch |
| Version | v1.4 |

> English · [中文](./README.md)

# 🔊 Claude Sound

A macOS menu-bar app that adds **sound notifications** to [Claude Code](https://claude.com/claude-code) and **the Claude Desktop client** — so you actually hear when permission is needed, when a long task finishes, or when something fails.

**Just drag the .dmg to Applications, no terminal needed**, toggle from the menu bar.

## The Problem

Claude Code / Claude Desktop is **silent by default** at these moments:

- 🔐 Permission request popup (Allow / Deny) — easy to miss while you're doing other things
- 🔔 Idle, waiting for your input
- ✅ Main task reply finished — did it work?
- 🤖 Subagent done
- ❌ Task errored or interrupted

This tool wires those events to macOS system sounds (or your custom sounds) via Claude Code's **hooks** mechanism. **Works for both the desktop client and the terminal `claude` command.**

## What v0.3.0 changes

Older versions (v0.2.x) routed sound through HTTP: hook fires → request to local server → server spawns `afplay`. That chain has two failure windows:

- After app restart, the server takes 2-5s to come up; hooks fired during that gap silently fail
- After a Mac reboot, hooks fired before the server starts also silently fail

v0.3.0 switches hooks to **command mode** — it writes `afplay /path/to/sound.aiff` directly into `~/.claude/settings.json`, **bypassing the server entirely**. `afplay` is a macOS built-in that's always available, so app exit / Mac reboot can no longer silence you.

The app's role changes too: from "runtime" to "pure config tool". Open it to change sounds / volume / master toggle, then quit — the sound keeps working regardless of whether the app is running.

If you're upgrading from v0.2.x, the first v0.3.0 launch will automatically:

- Uninstall the old LaunchAgent (no longer needed)
- Rewrite http-mode hooks in your settings.json to command-mode

## Screenshot

![Claude Sound UI](docs/screenshot.png)

## Features

| Module | Description |
|---|---|
| 🍎 **Menu-bar utility** | No Dock icon; one icon in the top bar — toggle sound / open config |
| 🚀 **Drop-in install** | DMG drag-and-drop, no Node.js required |
| 💪 **Zero-dependency runtime** | Hooks call `afplay` directly. Quit the app, reboot the Mac — sound still plays |
| 🎯 **6 events** | `PermissionRequest` / `Notification` / `Stop` / `StopFailure` / `SubagentStop` / `SessionStart` |
| 🍎 **System sounds** | Auto-scans `/System/Library/Sounds/`, dropdown + preview |
| 📁 **Custom sounds** | Drag-and-drop upload of `aiff/wav/mp3/m4a/caf` to `~/.claude/sounds/` |
| 🔊 **Per-event volume** | 0–100% slider |
| 🌗 **Light / dark theme + EN/中文** | Follows system, manually toggleable |
| 💾 **Auto-persist** | Writes to `~/.claude/settings.json`, persists across sessions |

## Install

### Requirements
- **macOS 10.12+** (uses built-in `afplay`)
- [Claude Code](https://claude.com/claude-code) or [Claude Desktop](https://claude.ai/download) installed

### Steps

1. Grab the latest `.dmg` from [Releases](https://github.com/vanci444-hue/claude-sound/releases)
   - **Apple Silicon (M1/M2/M3/M4)**: `Claude Sound-x.x.x-arm64.dmg`
   - **Intel Mac**: `Claude Sound-x.x.x.dmg`
2. Open it, drag **Claude Sound** into **Applications**
3. First launch (**unsigned** — needs Gatekeeper bypass):

   ```bash
   xattr -dr com.apple.quarantine /Applications/Claude\ Sound.app
   open /Applications/Claude\ Sound.app
   ```

   Or manually: **Applications** → **right-click** Claude Sound.app → **Open** → click **Open** in the dialog

4. See the 🔊 icon in the menu bar + the config window pops up = you're done

> Not paying $99/year for Apple developer signing yet, hence the bypass step. May reconsider once we get more stars.

## Usage

### Menu-bar menu
Click the menu-bar icon →

| Item | Action |
|---|---|
| 🔊 / 🔇 **Sound: On / Off** | One-tap toggle. Off = removes hooks from settings.json (truly silent) |
| **Open Config Panel…** | Opens the web UI to pick sounds / volumes per event |
| **Quit** | Closes the menu-bar icon. Sound hooks keep firing regardless |

### Quit anytime, sound keeps working

In v0.3.0 hooks call `afplay` directly via command mode — the app is just a config tool. Once you've picked sounds / volumes, hit Quit. Sound will keep playing whether or not the app is running.

### Apply config

⚠️ Hook changes **don't take effect in already-running Claude sessions** (hooks are loaded at session start).

- **Terminal `claude`**: `Ctrl+C` × 2 to quit, restart
- **Desktop client**: ⌘+Q to fully quit, reopen

## Data locations

| Path | Purpose |
|---|---|
| `~/.claude/settings.json` | Hook config (**merged**, won't overwrite your other settings) |
| `~/.claude/sounds/` | Your uploaded custom sounds |
| `~/.claude/sounds/.claude-sound-stash.json` | Backup of hook config when master toggle is off |

> v0.3.0 no longer needs `~/Library/LaunchAgents/com.evan.claude-sound.plist` or `/tmp/claude-sound.log`. They get cleaned up automatically when you upgrade from v0.2.x.

### Full uninstall

1. Menu-bar icon → **Quit**
2. Drag **Claude Sound.app** from Applications to Trash
3. Optional clean-up:
   ```bash
   rm -rf ~/.claude/sounds
   # Manually remove the relevant event keys under "hooks" in ~/.claude/settings.json
   ```

## FAQ

**Q: Installed, but no sound?**
A: Three quick checks:
1. Is the menu-bar "Sound" toggle on?
2. Click "Preview" in the config panel — any sound? No → check system volume / output device
3. Run `afplay /System/Library/Sounds/Glass.aiff` in a terminal. Plays = the hook isn't firing; doesn't play = system-level issue

**Q: I'm upgrading from v0.2.x — anything I need to do?**
A: Nothing. The first v0.3.0 launch automatically uninstalls the old LaunchAgent and rewrites http hooks to command hooks. Open the app, see the menu-bar icon, see your config preserved — done.

**Q: Will rebooting the Mac / restarting the app silence me again?**
A: No. v0.3.0 hooks call `afplay` (a macOS built-in) directly with no background-process dependency. That's the whole point of this release.

**Q: Does the desktop client actually fire the hook?**
A: Yes. Stop / PermissionRequest both verified. If you don't hear sound, ⌘+Q the desktop client and reopen (hooks only load at session start).

**Q: "Unsigned developer" Gatekeeper warning?**
A: Run `xattr -dr com.apple.quarantine /Applications/Claude\ Sound.app`, or right-click .app → Open → Open. First time only.

**Q: Windows or Linux?**
A: Not yet — relies on macOS `afplay`. Linux could use `paplay`/`aplay`. PRs welcome.

**Q: Will this break my existing settings.json?**
A: No. We only read/write the 6 specific event keys under `hooks`; everything else stays untouched.

**Q: Port 3737 already in use?**
A: First check whether another Claude Sound instance is running (`lsof -i:3737`); if so, quit it. Otherwise set `PORT=3838` env var and reopen. Note that v0.3.0's server only powers the config UI; a port collision only blocks opening the config panel — sound playback is unaffected.

**Q: I use Clash Verge / a system proxy. Do I still need direct-rules?**
A: Not in v0.3.0. The Clash Verge required-reading section in v0.2.x is gone — hooks no longer use HTTP, so there's no localhost request for the proxy to intercept.

## Build from source

```bash
git clone https://github.com/vanci444-hue/claude-sound.git
cd claude-sound
npm install
npm run dev:electron        # dev mode (Tray + config window)
npm run dist:mac            # builds .dmg and .zip into dist/
```

## Roadmap

- [x] macOS menu-bar app with DMG one-click install (v0.2.0)
- [x] LaunchAgent background daemon + launch-at-login (v0.2.0)
- [x] Master toggle: turn sound on/off in one click (v0.2.0)
- [x] Command-mode hooks call afplay directly, no server dependency (v0.3.0)
- [x] Auto-migration for v0.2.x users (v0.3.0)
- [ ] Apple developer signing + notarization (kill Gatekeeper warning)
- [ ] Linux support (`paplay`)
- [ ] Auto-pick free port if 3737 is taken
- [ ] Homebrew tap: `brew install vanci444-hue/tap/claude-sound`
- [ ] Config export / import (sync across machines)
- [ ] Presets ("Quiet" / "Lively" / "Focus")

## License

MIT © 2026 Evan

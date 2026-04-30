| Field | Value |
|---|---|
| Author | Evan |
| Date | 2026-04-30 |
| Subject | Shipped as a macOS menu-bar app (.dmg); supports both terminal `claude` and the Claude Desktop client; LaunchAgent keeps the background server alive even after you quit the app; FAQ adds post-reboot troubleshooting |
| Version | v1.3 |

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

## Screenshot

![Claude Sound UI](docs/screenshot.png)

## Features

| Module | Description |
|---|---|
| 🍎 **Menu-bar utility** | No Dock icon; one icon in the top bar — toggle sound / open config |
| 🚀 **Drop-in install** | DMG drag-and-drop, no Node.js required |
| 🛡️ **Background daemon** | Built-in LaunchAgent keeps the server running even after you quit the app or restart the Mac |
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
| ☑ **Launch at login (background service)** | Checked by default; uncheck = remove LaunchAgent |
| **Quit (full shutdown)** | Also unloads LaunchAgent so it won't auto-launch on next boot |

### Apply config

⚠️ Hook changes **don't take effect in already-running Claude sessions** (hooks are loaded at session start).

- **Terminal `claude`**: `Ctrl+C` × 2 to quit, restart
- **Desktop client**: ⌘+Q to fully quit, reopen

## Required reading: Clash Verge / system proxy users

If you have **Clash Verge / Surge / system proxy** turned on, the desktop client's hook HTTP requests get routed through the proxy → **localhost gets forwarded out → 502** → no sound.

### Fix: add localhost-direct rules to your proxy

For **Clash Verge**, add to your profile's merge template:

```yaml
prepend-rules:
  - DOMAIN,localhost,DIRECT
  - DOMAIN-SUFFIX,localhost,DIRECT
  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR6,::1/128,DIRECT,no-resolve
```

Save → re-activate the profile → verify:

```bash
# Should return 200
curl -x 127.0.0.1:7897 -X POST 'http://127.0.0.1:3737/api/play-hook?type=system&name=Glass.aiff'
```

**Surge / ClashX / other proxies**: same idea — add `127.0.0.1` and `localhost` to direct-rules.

## Data locations

| Path | Purpose |
|---|---|
| `~/.claude/settings.json` | Hook config (**merged**, won't overwrite your other settings) |
| `~/.claude/sounds/` | Your uploaded custom sounds |
| `~/Library/LaunchAgents/com.evan.claude-sound.plist` | Background daemon plist |
| `/tmp/claude-sound.log` / `.err.log` | Background server logs |

### Full uninstall

1. Menu-bar icon → **Quit (full shutdown)** (auto-unloads LaunchAgent)
2. Drag **Claude Sound.app** from Applications to Trash
3. Optional clean-up:
   ```bash
   rm -rf ~/.claude/sounds
   rm -f ~/Library/LaunchAgents/com.evan.claude-sound.plist
   rm -f /tmp/claude-sound.log /tmp/claude-sound.err.log
   # Manually remove the relevant event keys under "hooks" in ~/.claude/settings.json
   ```

## FAQ

**Q: Installed, but no sound?**
A: Three quick checks:
1. Is the menu-bar "Sound" toggle on?
2. Click "Preview" in the config panel — any sound? No → check system volume / output device
3. Using Clash-style proxy? See "Clash Verge users" section above

**Q: No sound after restarting the Mac?**
A: Most likely the "Sound" master switch was off before the reboot — it doesn't auto-reset on boot. Hooks are sitting in the stash file, waiting for you to flip the switch back on so they get written back into `~/.claude/settings.json`.

1. Run `curl -s http://127.0.0.1:3737/api/sound/status` and check the `enabled` field
2. If `false` → click the menu-bar icon's "🔇 Sound: Off" to turn it on, or `curl -X POST http://127.0.0.1:3737/api/sound/enable`
3. **Restart Claude Code / the desktop client** so hooks reload (hooks only load at session start)

If `enabled: true` but still no sound, fall back to the three checks in the question above.

**Q: Will the desktop client actually fire the hook?**
A: Yes. Stop / PermissionRequest both verified. If you don't hear sound, ⌘+Q the desktop client and reopen (hooks only load at session start).

**Q: "Unsigned developer" Gatekeeper warning?**
A: Run `xattr -dr com.apple.quarantine /Applications/Claude\ Sound.app`, or right-click .app → Open → Open. First time only.

**Q: Windows or Linux?**
A: Not yet — relies on macOS `afplay`. Linux could use `paplay`/`aplay`. PRs welcome.

**Q: Will this break my existing settings.json?**
A: No. We only read/write the 6 specific event keys under `hooks`; everything else stays untouched.

**Q: Port 3737 already in use?**
A: Uninstall LaunchAgent + set `PORT=3838` env var, then reopen the app. Auto-port-pick is on the roadmap.

## Build from source

```bash
git clone https://github.com/vanci444-hue/claude-sound.git
cd claude-sound
npm install
npm run dev:electron        # dev mode (Tray + config window)
npm run dist:mac            # builds .dmg and .zip into dist/
```

## Roadmap

- [x] macOS menu-bar app with DMG one-click install (v1.2)
- [x] LaunchAgent background daemon + launch-at-login (v1.2)
- [x] Master toggle: turn sound on/off in one click (v1.2)
- [ ] Apple developer signing + notarization (kill Gatekeeper warning)
- [ ] Linux support (`paplay`)
- [ ] Auto-pick free port if 3737 is taken
- [ ] Homebrew tap: `brew install vanci444-hue/tap/claude-sound`
- [ ] Config export / import (sync across machines)
- [ ] Presets ("Quiet" / "Lively" / "Focus")

## License

MIT © 2026 Evan

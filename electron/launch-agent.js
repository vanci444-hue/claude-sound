// LaunchAgent 安装/卸载工具
//
// macOS 在 ~/Library/LaunchAgents 下放 plist，launchd 守护进程，开机自启 + 崩溃重启。
// KeepAlive: { SuccessfulExit: false } → 用户 app.exit(0) 不重启；崩溃才重启。

import { execSync } from 'node:child_process'
import { writeFileSync, existsSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const LABEL = 'com.evan.claude-sound'
export const PLIST_PATH = join(homedir(), 'Library/LaunchAgents', `${LABEL}.plist`)
const STDOUT_LOG = '/tmp/claude-sound.log'
const STDERR_LOG = '/tmp/claude-sound.err.log'

export function isLaunchAgentInstalled() {
  return existsSync(PLIST_PATH)
}

export function installLaunchAgent({ exePath }) {
  if (!exePath) throw new Error('installLaunchAgent: exePath required')
  writeFileSync(PLIST_PATH, buildPlist(exePath))

  const uid = process.getuid()
  // 已加载则先 bootout，避免「Service is already loaded」
  try {
    execSync(`launchctl bootout gui/${uid} ${shellQuote(PLIST_PATH)}`, { stdio: 'ignore' })
  } catch {}
  execSync(`launchctl bootstrap gui/${uid} ${shellQuote(PLIST_PATH)}`, { stdio: 'pipe' })
  return PLIST_PATH
}

export function uninstallLaunchAgent() {
  if (!existsSync(PLIST_PATH)) return
  const uid = process.getuid()
  try {
    execSync(`launchctl bootout gui/${uid} ${shellQuote(PLIST_PATH)}`, { stdio: 'ignore' })
  } catch {}
  unlinkSync(PLIST_PATH)
}

function buildPlist(exePath) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${escapeXml(exePath)}</string>
    <string>--background</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>StandardOutPath</key>
  <string>${STDOUT_LOG}</string>
  <key>StandardErrorPath</key>
  <string>${STDERR_LOG}</string>
  <key>ProcessType</key>
  <string>Interactive</string>
</dict>
</plist>
`
}

function escapeXml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function shellQuote(p) {
  return `'${String(p).replace(/'/g, `'\\''`)}'`
}

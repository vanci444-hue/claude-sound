// Claude Sound — Electron 菜单栏小工具入口
//
// v0.3.0 架构变更：
//  - hooks 改用 command 模式（直接 afplay <path>），不再走 HTTP server 中转
//  - 移除 LaunchAgent：sound 播放与 App / 后台进程完全解耦，App 可随时退出
//  - 升级时自动卸载老版本 LaunchAgent + 把老 http hooks 迁移到 command
//  - Hono server 仅服务 GUI（试听 / 上传 / 配置），App 关闭即结束
//
// 启动行为：
//  1. 单实例锁：第二次启动 → 第一次启动收到 second-instance 事件 → 打开配置窗口
//  2. LSUIElement=1 → 不显示 Dock 图标，纯菜单栏 App
//  3. 启动 Hono server（端口 3737）
//  4. 升级清理：卸老 LaunchAgent + 迁移老 http hooks 到 command
//  5. argv 含 --background 时（兼容老 LaunchAgent 调用残留）：不弹配置窗口

import { app, Tray, Menu, BrowserWindow, nativeImage, dialog, shell } from 'electron'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import * as net from 'node:net'

import { uninstallLaunchAgent, isLaunchAgentInstalled } from './launch-agent.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const PROJECT_ROOT = join(__dirname, '..')
const SERVER_PORT = Number(process.env.PORT) || 3737
const SERVER_URL = `http://127.0.0.1:${SERVER_PORT}`

const isBackground = process.argv.includes('--background')

// ---------- 单实例锁 ----------
const gotLock = app.requestSingleInstanceLock({ openConfigWindow: !isBackground })
if (!gotLock) {
  // 已经有一个实例在跑，退出本进程；那个实例会收到 second-instance 事件
  app.quit()
  process.exit(0)
}

// ---------- 状态 ----------
let tray = null
let configWindow = null

// ---------- 启动流程 ----------
app.whenReady().then(async () => {
  // 1. 启动内置 server（端口被占则跳过 —— 兼容多实例边界情况）
  const portInUse = await isPortInUse(SERVER_PORT)
  if (!portInUse) {
    await import(join(PROJECT_ROOT, 'server.js')) // 顶层 await 自启
  }

  // 2. 等 server ready
  await waitForServer(SERVER_URL, 5000)

  // 3. v0.3.0 升级清理（仅 packaged 版本）
  if (app.isPackaged) {
    await runUpgradeMigration()
  }

  // 4. 建 Tray
  buildTray()

  // 5. 非后台启动 → 自动开配置窗口
  if (!isBackground) openConfigWindow()
})

// v0.3.0：升级时一次性清理 + 迁移
async function runUpgradeMigration() {
  // 4a. 老版本 LaunchAgent 不再需要，主动卸载
  try {
    if (isLaunchAgentInstalled()) {
      uninstallLaunchAgent()
      console.log('[claude-sound] uninstalled legacy LaunchAgent (v0.3.0 no longer needs it)')
    }
  } catch (e) {
    console.error('[claude-sound] uninstall legacy LaunchAgent failed:', e)
  }

  // 4b. 把老 http hooks 改写成 command hooks
  try {
    const r = await fetch(`${SERVER_URL}/api/migrate-to-command`, { method: 'POST' })
    const j = await r.json()
    if (j.migrated) {
      console.log('[claude-sound] migrated http hooks to command mode')
    }
  } catch (e) {
    console.error('[claude-sound] migrate hooks failed:', e)
  }
}

// ---------- 第二次启动 → 弹窗 ----------
app.on('second-instance', (_event, _argv, _cwd, additionalData) => {
  if (additionalData?.openConfigWindow !== false) openConfigWindow()
})

// 全程不退出：菜单栏 App 没有窗口也得活着（直到用户主动 quit）
app.on('window-all-closed', (e) => {
  e.preventDefault()
})

// ---------- Tray ----------
function buildTray() {
  const trayIconPath = resolveTrayIconPath()
  const image = nativeImage.createFromPath(trayIconPath).resize({ width: 18, height: 18 })
  tray = new Tray(image)
  tray.setToolTip('Claude Sound')
  refreshTrayMenu()
}

async function refreshTrayMenu() {
  const enabled = await fetchSoundStatus()

  const menu = Menu.buildFromTemplate([
    {
      label: enabled ? '🔊  声音：开启' : '🔇  声音：关闭',
      click: async () => {
        await toggleSound(!enabled)
        refreshTrayMenu()
      },
    },
    { type: 'separator' },
    { label: '打开配置面板…', click: openConfigWindow },
    { type: 'separator' },
    { label: '关于 Claude Sound', click: () => shell.openExternal('https://github.com/vanci444-hue/claude-sound') },
    { label: '退出', click: () => quitApp() },
  ])
  tray.setContextMenu(menu)
}

async function toggleSound(turnOn) {
  const url = `${SERVER_URL}/api/sound/${turnOn ? 'enable' : 'disable'}`
  try {
    await fetch(url, { method: 'POST' })
  } catch (e) {
    console.error('[claude-sound] toggle failed:', e)
  }
}

async function fetchSoundStatus() {
  try {
    const r = await fetch(`${SERVER_URL}/api/sound/status`)
    const j = await r.json()
    return !!j.enabled
  } catch {
    return false
  }
}

// ---------- 配置窗口 ----------
function openConfigWindow() {
  if (configWindow && !configWindow.isDestroyed()) {
    configWindow.show()
    configWindow.focus()
    return
  }
  configWindow = new BrowserWindow({
    width: 920,
    height: 740,
    minWidth: 720,
    minHeight: 560,
    title: 'Claude Sound',
    backgroundColor: '#fafafa',
    titleBarStyle: 'hiddenInset',
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
    },
  })
  configWindow.loadURL(SERVER_URL)
  configWindow.once('ready-to-show', () => configWindow.show())
  configWindow.on('closed', () => {
    configWindow = null
  })
}

// ---------- 退出 ----------
function quitApp() {
  // v0.3.0：声音 hooks 跟 App 完全解耦，退出 App 不影响声音
  if (tray) tray.destroy()
  app.exit(0)
}

// ---------- 工具 ----------
function resolveTrayIconPath() {
  const candidates = [
    join(process.resourcesPath || '', 'tray-icon.png'),
    join(PROJECT_ROOT, 'assets', 'tray-icon.png'),
  ]
  for (const p of candidates) {
    if (p && existsSync(p)) return p
  }
  return candidates[1]
}

function isPortInUse(port) {
  return new Promise((resolve) => {
    const tester = net
      .createServer()
      .once('error', (err) => resolve(err.code === 'EADDRINUSE'))
      .once('listening', () => tester.close(() => resolve(false)))
      .listen(port, '127.0.0.1')
  })
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const r = await fetch(`${url}/api/events`, { signal: AbortSignal.timeout(500) })
      if (r.ok) return true
    } catch {}
    await new Promise((res) => setTimeout(res, 150))
  }
  return false
}

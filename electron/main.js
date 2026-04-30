// Claude Sound — Electron 菜单栏小工具入口
//
// 设计要点：
//  1. 单实例锁：第二次启动 → 第一次启动收到 second-instance 事件 → 打开配置窗口
//  2. LSUIElement=1（在 build.mac.extendInfo 里设）→ 不显示 Dock 图标，纯菜单栏 App
//  3. 启动时尝试启动内置 Hono server（端口 3737）；端口已被占（LaunchAgent 已经在跑）则跳过
//  4. 第一次启动自动安装 LaunchAgent（开机自启 + 崩溃重启）；用户可在菜单里手动卸载
//  5. argv 含 --background 时（LaunchAgent 调起）：不弹配置窗口
//  6. 关 App ≠ 关 server：LaunchAgent 守着 server 进程，重启电脑也响

import { app, Tray, Menu, BrowserWindow, nativeImage, dialog, shell } from 'electron'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { existsSync } from 'node:fs'
import * as net from 'node:net'

import { installLaunchAgent, uninstallLaunchAgent, isLaunchAgentInstalled } from './launch-agent.js'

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
let serverStarted = false

// ---------- 启动流程 ----------
app.whenReady().then(async () => {
  // 1. 端口若空则启动内置 server；被占则当作已有 server 在跑
  const portInUse = await isPortInUse(SERVER_PORT)
  if (!portInUse) {
    await import(join(PROJECT_ROOT, 'server.js')) // 顶层 await 自启
    serverStarted = true
  }

  // 2. 等 server ready
  await waitForServer(SERVER_URL, 5000)

  // 3. 第一次启动自动装 LaunchAgent（仅 packaged 版本，开发模式不装）
  if (app.isPackaged && !isLaunchAgentInstalled()) {
    try {
      installLaunchAgent({ exePath: app.getPath('exe') })
    } catch (e) {
      console.error('[claude-sound] install launch agent failed:', e)
    }
  }

  // 4. 建 Tray
  buildTray()

  // 5. 非后台启动 → 自动开配置窗口
  if (!isBackground) openConfigWindow()
})

// ---------- 第二次启动 → 弹窗 ----------
app.on('second-instance', (_event, _argv, _cwd, additionalData) => {
  if (additionalData?.openConfigWindow !== false) openConfigWindow()
})

// 全程不退出：菜单栏 App 没有窗口也得活着
app.on('window-all-closed', (e) => {
  e.preventDefault()
})

// ---------- Tray ----------
function buildTray() {
  // electron-builder 把 tray-icon.png 放进 process.resourcesPath
  const trayIconPath = resolveTrayIconPath()
  const image = nativeImage.createFromPath(trayIconPath).resize({ width: 18, height: 18 })
  // template image：让 macOS 自动适配 dark/light（彩色图标用这个会变灰，先关掉）
  // image.setTemplateImage(true)
  tray = new Tray(image)
  tray.setToolTip('Claude Sound')
  refreshTrayMenu()
}

async function refreshTrayMenu() {
  const enabled = await fetchSoundStatus()
  const launchAgentOn = isLaunchAgentInstalled()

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
    {
      label: app.isPackaged ? '开机自启（后台服务）' : '开机自启（仅打包版可用）',
      type: 'checkbox',
      checked: launchAgentOn,
      enabled: app.isPackaged,
      click: async (item) => {
        try {
          if (item.checked) {
            installLaunchAgent({ exePath: app.getPath('exe') })
          } else {
            uninstallLaunchAgent()
          }
        } catch (e) {
          dialog.showErrorBox('Claude Sound', `操作失败：${e.message}`)
        }
        refreshTrayMenu()
      },
    },
    { type: 'separator' },
    { label: '关于 Claude Sound', click: () => shell.openExternal('https://github.com/vanci444/claude-sound') },
    { label: '退出（彻底关闭）', click: () => quitEverything() },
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
function quitEverything() {
  // 用户主动退出 = 同时卸 LaunchAgent，否则马上又被拉起
  if (app.isPackaged) {
    try {
      if (isLaunchAgentInstalled()) uninstallLaunchAgent()
    } catch (e) {
      console.error('[claude-sound] uninstall on quit failed:', e)
    }
  }
  if (tray) tray.destroy()
  app.exit(0)
}

// ---------- 工具 ----------
function resolveTrayIconPath() {
  // 打包后 → process.resourcesPath/tray-icon.png
  // 开发时 → assets/tray-icon.png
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

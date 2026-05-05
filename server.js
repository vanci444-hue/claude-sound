import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import { logger } from 'hono/logger'
import { readdir, mkdir, unlink, readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, basename, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'

const HOME = homedir()
const __dirname = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(__dirname, 'public')
const SYSTEM_SOUNDS_DIR = '/System/Library/Sounds'
const CUSTOM_SOUNDS_DIR = join(HOME, '.claude/sounds')
const SETTINGS_FILE = join(HOME, '.claude/settings.json')
const STASH_FILE = join(HOME, '.claude/sounds/.claude-sound-stash.json')
const SOUND_EXT = /\.(aiff|wav|mp3|m4a|caf)$/i

const SERVER_PORT = Number(process.env.PORT) || 3737
const SERVER_HOST = '127.0.0.1'

const SUPPORTED_EVENTS = [
  { key: 'PermissionRequest', icon: '🔐', label: '权限请求弹窗', description: 'Claude 请求工具/文件权限时（最高频）' },
  { key: 'Notification', icon: '🔔', label: '等待你输入', description: 'idle 60 秒等待回复时' },
  { key: 'Stop', icon: '✅', label: '回复完成', description: '主任务每次回复结束时' },
  { key: 'StopFailure', icon: '❌', label: '任务失败', description: '回复出错或被打断时' },
  { key: 'SubagentStop', icon: '🤖', label: '子任务完成', description: '子 Agent 跑完时' },
  { key: 'SessionStart', icon: '🚀', label: '会话启动', description: '新会话开始时（调试用）' },
]
const SUPPORTED_KEYS = new Set(SUPPORTED_EVENTS.map((e) => e.key))

// 首次启用声音时的默认配置：只开「权限请求弹窗」和「回复完成」
// 其它事件用户可在配置面板里手动开启
const DEFAULT_SOUNDS = {
  PermissionRequest: { type: 'system', name: 'Glass.aiff' },
  Stop: { type: 'system', name: 'Blow.aiff' },
}

await mkdir(CUSTOM_SOUNDS_DIR, { recursive: true })

const app = new Hono()
app.use('*', logger())

app.get('/api/events', (c) => c.json(SUPPORTED_EVENTS))

app.get('/api/sounds/system', async (c) => {
  const files = await readdir(SYSTEM_SOUNDS_DIR)
  return c.json(files.filter((f) => SOUND_EXT.test(f)).sort())
})

app.get('/api/sounds/custom', async (c) => {
  const files = await readdir(CUSTOM_SOUNDS_DIR)
  return c.json(files.filter((f) => SOUND_EXT.test(f)).sort())
})

app.post('/api/preview', async (c) => {
  const { type, name, volume } = await c.req.json()
  try {
    await playSound(type, name, volume)
    return c.json({ ok: true })
  } catch (e) {
    return c.json({ error: e.message }, 404)
  }
})

// HTTP-hook 入口：Claude Code 在 http 模式下会向这里发请求
async function playHookHandler(c) {
  const type = c.req.query('type')
  const name = c.req.query('name')
  const volume = parseFloat(c.req.query('volume') || '1')
  try {
    await playSound(type, name, volume)
    return c.json({ ok: true })
  } catch (e) {
    return c.json({ error: e.message }, 404)
  }
}
app.get('/api/play-hook', playHookHandler)
app.post('/api/play-hook', playHookHandler)

async function playSound(type, name, volume) {
  const path = resolveSoundPath(type, name)
  if (!path || !existsSync(path)) throw new Error('sound not found')
  const args = []
  const v = clampVolume(volume)
  if (v < 1) args.push('-v', v.toFixed(2))
  args.push(path)
  spawn('afplay', args, { detached: true, stdio: 'ignore' }).unref()
}

app.post('/api/upload', async (c) => {
  const body = await c.req.parseBody()
  const file = body.file
  if (!file || typeof file === 'string') return c.json({ error: 'no file' }, 400)
  const safeName = sanitizeFilename(file.name)
  if (!SOUND_EXT.test(safeName)) {
    return c.json({ error: '仅支持 aiff/wav/mp3/m4a/caf' }, 400)
  }
  const path = join(CUSTOM_SOUNDS_DIR, safeName)
  await writeFile(path, Buffer.from(await file.arrayBuffer()))
  return c.json({ name: safeName })
})

app.delete('/api/sounds/custom/:name', async (c) => {
  const name = basename(decodeURIComponent(c.req.param('name')))
  const path = join(CUSTOM_SOUNDS_DIR, name)
  if (existsSync(path)) await unlink(path)
  return c.json({ ok: true })
})

app.get('/api/mode', async (c) => {
  const settings = await readSettings()
  return c.json({ mode: detectMode(settings), port: SERVER_PORT })
})

app.post('/api/mode', async (c) => {
  const { mode } = await c.req.json()
  if (mode !== 'command' && mode !== 'http') {
    return c.json({ error: 'mode must be command or http' }, 400)
  }
  const settings = await readSettings()
  const sounds = {}
  for (const ev of SUPPORTED_EVENTS) {
    sounds[ev.key] = extractHookSound(settings, ev.key)
  }
  settings.hooks = settings.hooks || {}
  for (const ev of SUPPORTED_EVENTS) {
    const s = sounds[ev.key]
    if (s) settings.hooks[ev.key] = [{ hooks: [buildHookEntry(s, mode)] }]
  }
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  return c.json({ ok: true, mode })
})

app.get('/api/config', async (c) => {
  const settings = await readSettings()
  const result = {}
  for (const ev of SUPPORTED_EVENTS) {
    result[ev.key] = extractHookSound(settings, ev.key)
  }
  return c.json(result)
})

app.post('/api/config', async (c) => {
  const updates = await c.req.json()
  const settings = await readSettings()
  const currentMode = detectMode(settings)
  settings.hooks = settings.hooks || {}
  for (const [event, sound] of Object.entries(updates)) {
    if (!SUPPORTED_KEYS.has(event)) continue
    if (!sound) {
      delete settings.hooks[event]
    } else {
      settings.hooks[event] = [{ hooks: [buildHookEntry(sound, currentMode)] }]
    }
  }
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  return c.json({ ok: true })
})

// ===== 总开关：开 / 关声音 =====

app.get('/api/sound/status', async (c) => {
  const settings = await readSettings()
  return c.json({ enabled: isSoundEnabled(settings) })
})

app.post('/api/sound/enable', async (c) => {
  const settings = await readSettings()
  if (isSoundEnabled(settings)) return c.json({ ok: true, enabled: true, alreadyOn: true })

  // 优先从 stash 恢复
  const stash = await readStash()
  const sounds = {}
  if (stash && stash.sounds) {
    for (const ev of SUPPORTED_EVENTS) {
      if (stash.sounds[ev.key]) sounds[ev.key] = stash.sounds[ev.key]
    }
  }
  // stash 空 → 用默认
  if (Object.keys(sounds).length === 0) Object.assign(sounds, DEFAULT_SOUNDS)

  // v0.3.0：默认 command 模式（直连 afplay，不依赖 server）
  const mode = stash?.mode || 'command'
  settings.hooks = settings.hooks || {}
  for (const [event, sound] of Object.entries(sounds)) {
    settings.hooks[event] = [{ hooks: [buildHookEntry(sound, mode)] }]
  }
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  return c.json({ ok: true, enabled: true })
})

// v0.3.0：迁移端点。把 http 模式 hooks 改写成 command 模式
app.post('/api/migrate-to-command', async (c) => {
  const migrated = await migrateHttpToCommand()
  return c.json({ ok: true, migrated })
})

app.post('/api/sound/disable', async (c) => {
  const settings = await readSettings()
  if (!isSoundEnabled(settings)) return c.json({ ok: true, enabled: false, alreadyOff: true })

  // 备份当前 hooks 到 stash
  const sounds = {}
  for (const ev of SUPPORTED_EVENTS) {
    const s = extractHookSound(settings, ev.key)
    if (s) sounds[ev.key] = s
  }
  await writeStash({ mode: detectMode(settings), sounds, savedAt: new Date().toISOString() })

  // 从 settings 删
  if (settings.hooks) {
    for (const ev of SUPPORTED_EVENTS) delete settings.hooks[ev.key]
    if (Object.keys(settings.hooks).length === 0) delete settings.hooks
  }
  await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  return c.json({ ok: true, enabled: false })
})

function isSoundEnabled(settings) {
  if (!settings?.hooks) return false
  for (const ev of SUPPORTED_EVENTS) {
    if (settings.hooks[ev.key]) return true
  }
  return false
}

async function readStash() {
  if (!existsSync(STASH_FILE)) return null
  try {
    return JSON.parse(await readFile(STASH_FILE, 'utf-8'))
  } catch {
    return null
  }
}

async function writeStash(data) {
  await writeFile(STASH_FILE, JSON.stringify(data, null, 2) + '\n')
}

// ===== 内部工具 =====

function buildHookEntry(sound, mode) {
  if (mode === 'http') {
    const u = new URL(`http://localhost:${SERVER_PORT}/api/play-hook`)
    u.searchParams.set('type', sound.type)
    u.searchParams.set('name', sound.name)
    if (typeof sound.volume === 'number' && sound.volume < 1) {
      u.searchParams.set('volume', sound.volume.toFixed(2))
    }
    // 显式 method:POST 兼容旧版本 Claude Code
    return { type: 'http', method: 'POST', url: u.toString() }
  }
  return { type: 'command', command: buildAfplayCommand(sound) }
}

function buildAfplayCommand(sound) {
  const path = resolveSoundPath(sound.type, sound.name)
  const v = clampVolume(sound.volume)
  if (v < 1) return `afplay -v ${v.toFixed(2)} "${path}"`
  return `afplay "${path}"`
}

function clampVolume(v) {
  if (typeof v !== 'number' || Number.isNaN(v)) return 1
  return Math.max(0, Math.min(1, v))
}

function resolveSoundPath(type, name) {
  const safeName = basename(name || '')
  if (!safeName) return null
  if (type === 'system') return join(SYSTEM_SOUNDS_DIR, safeName)
  if (type === 'custom') return join(CUSTOM_SOUNDS_DIR, safeName)
  return null
}

function detectMode(settings) {
  for (const ev of SUPPORTED_EVENTS) {
    const t = settings?.hooks?.[ev.key]?.[0]?.hooks?.[0]?.type
    if (t === 'http') return 'http'
    if (t === 'command') return 'command'
  }
  // v0.3.0：未配置时默认 command 模式
  return 'command'
}

// v0.3.0：把现有 http 模式 hooks 改写成 command 模式
// 用于升级时迁移 v0.2.0 用户。返回是否改写过。
async function migrateHttpToCommand() {
  const settings = await readSettings()
  if (!settings.hooks) return false
  let migrated = false
  for (const ev of SUPPORTED_EVENTS) {
    const entry = settings.hooks[ev.key]?.[0]?.hooks?.[0]
    if (entry?.type === 'http') {
      const sound = extractHookSound(settings, ev.key)
      if (sound) {
        settings.hooks[ev.key] = [{ hooks: [buildHookEntry(sound, 'command')] }]
        migrated = true
      }
    }
  }
  if (migrated) {
    await writeFile(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  }
  return migrated
}

// 暴露给 Electron 主进程调用
export { migrateHttpToCommand }

function extractHookSound(settings, event) {
  const entry = settings?.hooks?.[event]?.[0]?.hooks?.[0]
  if (!entry) return null

  if (entry.type === 'command' && typeof entry.command === 'string') {
    const m = entry.command.match(/^afplay(?:\s+-v\s+([\d.]+))?\s+"?([^"]+?)"?$/)
    if (!m) return null
    return parseSoundFromPath(m[2], m[1] ? parseFloat(m[1]) : 1)
  }

  if (entry.type === 'http' && typeof entry.url === 'string') {
    try {
      const u = new URL(entry.url)
      if (!u.pathname.startsWith('/api/play-hook')) return null
      const type = u.searchParams.get('type')
      const name = u.searchParams.get('name')
      const volume = parseFloat(u.searchParams.get('volume') || '1')
      if (!type || !name) return null
      const r = { type, name }
      if (volume < 1) r.volume = volume
      return r
    } catch {
      return null
    }
  }
  return null
}

function parseSoundFromPath(p, volume) {
  let r
  if (p.startsWith(SYSTEM_SOUNDS_DIR + '/')) r = { type: 'system', name: basename(p) }
  else if (p.startsWith(CUSTOM_SOUNDS_DIR + '/')) r = { type: 'custom', name: basename(p) }
  else r = { type: 'unknown', name: p }
  if (volume < 1) r.volume = volume
  return r
}

async function readSettings() {
  if (!existsSync(SETTINGS_FILE)) return {}
  try {
    return JSON.parse(await readFile(SETTINGS_FILE, 'utf-8'))
  } catch {
    return {}
  }
}

function sanitizeFilename(name) {
  return basename(name).replace(/[^a-zA-Z0-9._\-一-龥]/g, '_')
}

app.use('/*', serveStatic({ root: PUBLIC_DIR }))

serve({ fetch: app.fetch, port: SERVER_PORT, hostname: SERVER_HOST })
console.log(`🔊 Claude Sound listening on http://${SERVER_HOST}:${SERVER_PORT}`)

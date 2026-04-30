| 字段 | 内容 |
|---|---|
| 作者 | Evan |
| 日期 | 2026-04-30 |
| 事项 | 升级为 macOS 菜单栏 App（.dmg）；同时支持终端 `claude` 和 Claude 桌面客户端；LaunchAgent 守护后台服务，App 关掉也响；FAQ 增补重启后无声音排查 |
| 版本 | v1.3 |

> [English](./README.en.md) · 中文

# 🔊 Claude Sound

为 [Claude Code](https://claude.com/claude-code) 和 **Claude 桌面客户端**配置**事件提示音**的 macOS 菜单栏小工具。让你在长任务跑完、需要权限确认时**听得到**。

**双击 .dmg 拖到 Applications 就能用**，菜单栏一键开关，零终端门槛。

## 痛点

Claude Code / Claude 桌面客户端默认在以下时刻**没有声音**：

- 🔐 弹出权限请求弹窗（Allow / Deny）—— 切走干别的事最容易错过
- 🔔 idle 等待你输入
- ✅ 主任务回复完成 —— 不知道好了没
- 🤖 子 Agent 跑完
- ❌ 任务出错或被打断

本工具通过 Claude Code 的 **hooks 机制**，把这些事件接上 macOS 系统声音或自定义声音。**桌面客户端、终端 `claude` 命令双端通杀**。

## 截图

![Claude Sound 界面](docs/screenshot.png)

## 特性

| 模块 | 描述 |
|---|---|
| 🍎 **菜单栏小工具** | 不占 Dock，顶部菜单栏一个图标，点开关声音 / 配置 |
| 🚀 **解压即用** | DMG 拖拽安装，无需 Node.js / 不动终端 |
| 🛡️ **后台守护** | 自带 LaunchAgent，关 App / 重启电脑 server 都活着 |
| 🎯 **6 个事件** | `PermissionRequest` / `Notification` / `Stop` / `StopFailure` / `SubagentStop` / `SessionStart` |
| 🍎 **系统声音** | 自动扫描 `/System/Library/Sounds/`，下拉选 + 试听 |
| 📁 **自定义声音** | 拖拽上传 `aiff/wav/mp3/m4a/caf`，存到 `~/.claude/sounds/` |
| 🔊 **每事件独立音量** | 0–100% 滑杆 |
| 🌗 **亮/暗主题 + 中/英双语** | 跟随系统，可切换 |
| 💾 **自动持久化** | 改动直接写 `~/.claude/settings.json`，跨会话永久生效 |

## 安装

### 系统要求
- **macOS 10.12+**（依赖系统自带的 `afplay`）
- 已安装 [Claude Code](https://claude.com/claude-code) 或 [Claude 桌面客户端](https://claude.ai/download)

### 步骤

1. 去 [Releases](https://github.com/vanci444-hue/claude-sound/releases) 下最新 `.dmg`
   - **Apple Silicon（M1/M2/M3/M4）**：`Claude Sound-x.x.x-arm64.dmg`
   - **Intel Mac**：`Claude Sound-x.x.x.dmg`
2. 双击打开，把 **Claude Sound** 拖到 **Applications** 文件夹
3. 第一次打开（**未签名**，需要绕过 Gatekeeper）：

   ```bash
   xattr -dr com.apple.quarantine /Applications/Claude\ Sound.app
   open /Applications/Claude\ Sound.app
   ```

   或者手动：**应用程序** 文件夹 → **右键** Claude Sound.app → **打开** → 点弹出对话框的「打开」

4. 菜单栏右上角看到 🔊 图标 + 配置面板自动弹出 = 完工

> 没花苹果开发者 99 美元做签名，这一步绕一下。star 多了再补。

## 使用

### 菜单栏菜单
点击菜单栏图标 →

| 菜单项 | 作用 |
|---|---|
| 🔊 / 🔇 **声音：开启 / 关闭** | 一键切换。关闭 = 从 settings.json 摘除 hooks，安静到底 |
| **打开配置面板…** | 弹出 web UI，调每个事件的声音 / 音量 |
| ☑ **开机自启（后台服务）** | 默认勾选；取消勾选 = 卸载 LaunchAgent |
| **退出（彻底关闭）** | 同时卸 LaunchAgent，下次开机不会自启 |

### 让配置生效

⚠️ 修改 hooks 后**当前正在运行的 Claude Code 不会立刻生效**（hooks 在会话启动时加载）。

- **终端 `claude`**：`Ctrl+C` × 2 退出，重新跑
- **桌面客户端**：⌘+Q 完全退出，重新打开

## 桌面客户端 + Clash Verge / 系统代理用户必读

如果你开着 **Clash Verge / Surge / 系统代理**，桌面客户端的 hook HTTP 请求会经过代理 → **localhost 被代理转发出去 → 502** → 没声音。

### 解决：在代理软件里加 localhost 直连规则

**Clash Verge** 的 profile merge 模板里加：

```yaml
prepend-rules:
  - DOMAIN,localhost,DIRECT
  - DOMAIN-SUFFIX,localhost,DIRECT
  - IP-CIDR,127.0.0.0/8,DIRECT,no-resolve
  - IP-CIDR6,::1/128,DIRECT,no-resolve
```

保存 → 重新激活 profile → 验证：

```bash
# 经代理打 server，应该 200
curl -x 127.0.0.1:7897 -X POST 'http://127.0.0.1:3737/api/play-hook?type=system&name=Glass.aiff'
```

**Surge / ClashX / 别的代理**：思路一样，把 `127.0.0.1` 和 `localhost` 加进直连规则。

## 数据存储

| 路径 | 用途 |
|---|---|
| `~/.claude/settings.json` | hooks 配置（**合并写入**，不覆盖你的其他设置） |
| `~/.claude/sounds/` | 你上传的自定义声音文件 |
| `~/Library/LaunchAgents/com.evan.claude-sound.plist` | 后台服务守护 plist |
| `/tmp/claude-sound.log` / `.err.log` | 后台服务日志 |

### 完全卸载

1. 菜单栏图标 → **退出（彻底关闭）**（自动卸 LaunchAgent）
2. 把 **Claude Sound.app** 从 Applications 拖到废纸篓
3. 选删干净 ↓
   ```bash
   rm -rf ~/.claude/sounds
   rm -f ~/Library/LaunchAgents/com.evan.claude-sound.plist
   rm -f /tmp/claude-sound.log /tmp/claude-sound.err.log
   # 手动从 ~/.claude/settings.json 删除 hooks 下相关事件键
   ```

## FAQ

**Q: 装好了没声音？**
A: 三步排查：
1. 菜单栏「声音」是不是已开启？
2. 配置面板里点试听有没有声？没声 → 系统音量 / 输出设备问题
3. 用了 Clash 类代理？看上面 「Clash Verge 用户必读」

**Q: 重启电脑后没声音了？**
A: 多半是「声音」总开关之前被关了，重启不会自动开回来——hooks 在 stash 文件里躺着，等你打开开关再写回 `~/.claude/settings.json`。

1. 终端跑 `curl -s http://127.0.0.1:3737/api/sound/status` 看 `enabled` 字段
2. 是 `false` → 菜单栏图标点「🔇 声音：关闭」切到开启，或 `curl -X POST http://127.0.0.1:3737/api/sound/enable`
3. **重启 Claude Code / 桌面客户端**让 hooks 重新加载（hooks 只在会话启动时读）

如果 `enabled: true` 但还没声音，回到上一题三步排查。

**Q: 桌面客户端发条消息后，hook 真的会触发吗？**
A: 会。Stop / PermissionRequest 都验证过。如果没响，先 ⌘+Q 完全退出桌面客户端再重新开（hooks 只在新会话生效）。

**Q: 「未签名应用」对话框怎么办？**
A: 跑一行 `xattr -dr com.apple.quarantine /Applications/Claude\ Sound.app`，或右键 .app → 打开 → 打开。仅首次需要。

**Q: Windows 或 Linux 能用吗？**
A: 当前不行，依赖 macOS 的 `afplay`。Linux 可改用 `paplay`/`aplay`，欢迎 PR。

**Q: 会影响我已有的 settings.json 吗？**
A: 不会。本工具只读写 hooks 下 6 个特定事件键，其他设置原样保留。

**Q: 端口 3737 被占用怎么办？**
A: 卸 LaunchAgent + 设环境变量 `PORT=3838` 重新打开 App。下个版本会自动避让。

## 从源码构建（开发者）

```bash
git clone https://github.com/vanci444-hue/claude-sound.git
cd claude-sound
npm install
npm run dev:electron        # dev 模式（Tray + 配置窗口）
npm run dist:mac            # 出 .dmg 和 .zip 到 dist/
```

## 路线图

- [x] macOS 菜单栏 App，DMG 一键安装（v1.2）
- [x] LaunchAgent 后台守护 + 开机自启（v1.2）
- [x] 总开关：一键开 / 关声音（v1.2）
- [ ] 苹果开发者签名 + 公证（解决 Gatekeeper 警告）
- [ ] Linux 支持（`paplay`）
- [ ] 自动避让被占用端口
- [ ] 发布到 Homebrew tap：`brew install vanci444-hue/tap/claude-sound`
- [ ] 配置导出/导入（跨机器同步）
- [ ] 预设方案（"安静"/"活泼"/"专注"）

## License

MIT © 2026 Evan

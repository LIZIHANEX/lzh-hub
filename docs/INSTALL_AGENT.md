# LZH-hub 0.0.1 一键安装与 Agent 代装指南（四端通用）

> 无论你用 **Windows 11、鸿蒙 PC（HarmonyOS aarch64）、macOS/Linux** 还是 **清言网页版**，1 分钟即可装好。默认不碰你的个人卡库与历史聊天，改 `mcp.json` 与全局提示词前必冷备。

---

## 一、懒人必看：复制这 100 字交给任意 Agent 自动装好

把下面这段话直接发给你的 AI 助手（WorkBuddy / Antigravity / Codex / Claude Code）：

> 请把当前目录下的 LZH-hub 0.0.1 装到我本机：先用 `node scripts/installer.mjs --action status --json` 看探测结果，再执行安装（Windows 跑 `powershell -ExecutionPolicy Bypass -File .\install.ps1`，鸿蒙 PC / macOS / Linux 跑 `sh ./install.sh`）；如我要连个人 GitHub 私有仓则追加 `--github-repo <用户名>/<仓库名>`。严禁强杀或重启客户端，装完报探测回执与各目标路径。

---

## 二、命令行一键安装 / 卸载（分平台）

### 1. Windows 11（PowerShell 5.1）
```powershell
# 查看当前探测到的宿主与挂载状态
node .\scripts\installer.mjs --action status --json

# 一键安装（自动探测 Antigravity / WorkBuddy / Codex / Claude / Gemini CLI）
powershell -ExecutionPolicy Bypass -File .\install.ps1

# 如需同时配置个人 GitHub 私有仓（仅在 ~/.lzh-hub/mount.json 不存在时写入）
powershell -ExecutionPolicy Bypass -File .\install.ps1 --github-repo YOUR_USER/YOUR_PRIVATE_REPO

# 卸载（默认保留个人卡库 ~/.lzh-hub/vault 与 mount.json；加 --restore-prompts 还原原提示词）
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 --restore-prompts
```

### 2. 鸿蒙 PC（HarmonyOS `aarch64`）/ macOS / Linux（严格 POSIX `/bin/sh`）
> 鸿蒙 PC 默认自带内置 Node（通常位于 `/data/storage/el1/bundle/libs/arm64/node/bin/node`），无需手工配 `gh` 或 `git`；`install.sh` 会自动探测该路径并写入 WorkBuddy `mcp.json`。
```sh
# 1. 一键安装（toybox sh 直接跑，无需 chmod）
sh ./install.sh

# 2. 若在鸿蒙 PC / 无 gh 环境需要直连 GitHub 私有仓，先在环境变量设置只读/读写 Token（勿写入任何文件）
export LZH_HUB_GITHUB_TOKEN="YOUR_FINE_GRAINED_PAT"

# 3. 卸载（保留个人卡库，需还原系统提示词时加 --restore-prompts）
sh ./uninstall.sh --restore-prompts
```

#### 鸿蒙 PC 专属排雷 2 件事
1. **GitHub 报 404**：打开 GitHub 授权设置 → `Repository access` 勾选你的私有仓（如 `1`）并确认 `Contents` 权限；无 `gh` 时 `lzh-hub-mcp.mjs` 会自动降级用 Node 原生 `fetch()` 读取 `LZH_HUB_GITHUB_TOKEN`（或 `GITHUB_TOKEN`）直连云仓，且**绝不把令牌写入磁盘或日志**。
2. **自定义工作路径 / 仅装指定宿主**：可用 `--hosts workbuddy`、`--vault <自定义路径>`、`--node-path <node路径>` 精准控制。

---

## 三、智谱清言网页版（纯云端 1 页直通，零脚本安装）

网页端没有本地文件系统与终端，无需运行任何 `.ps1` / `.sh` / `.mjs`：
1. **连接个人私有仓**：在清言开启 GitHub 连接器，授权并勾选你的私有仓（如 `1`）；仓库内自带镜像副本 `skill/`（含纯文字兜底默认卡 `skill/assets/starter-disc/`）。
2. **冷备并粘贴协同提示词（可选但推荐）**：手动复制你原系统提示词保存一份本地冷备，再按长度限制粘贴 `skill/assets/prompts/prompt_compact_1490.md`（≤1,490 字）或 `prompt_standard_full.md`。
3. **验证挂盘**：新对话输入 `/lzh-hub` 或问「我的雷区是什么？顺便报读盘回执」，确认首行输出 `[LZH-hub 已挂盘] 通道=github@<sha> ...`。

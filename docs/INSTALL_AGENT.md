# LZH-hub 0.0.2 零手动下载安装与多端接入指南

> 无论你用 **Windows 11、鸿蒙 PC（HarmonyOS aarch64）、macOS/Linux** 还是 **清言网页版**，无需手动打开浏览器下载压缩包，把下方指令发给你的 AI 助手即可全自动拉包、校验 SHA-256 并安装就绪。改配置前必冷备，绝不强杀正在运行的客户端。

---

## 一、零手动下载：复制下面这段话交给任意 Agent 自动装好

将下面整段提示词复制发给你的 AI 助手（把 `<RELEASE_OWNER>` 替换为发布源用户名）：

> 请帮我从 GitHub Release 自动下载并安装 **LZH-hub `v0.0.2`** 到本机（严禁强杀或重启任何桌面客户端）：
> 1. 先检查本机目录与 Node 版本（需 Node ≥22；鸿蒙 PC 探测 `/data/storage/el1/bundle/libs/arm64/node/bin/node`）。
> 2. 从 `https://github.com/<RELEASE_OWNER>/lzh-hub/releases/tag/v0.0.2` 拉取 `01_lzh-hub-player-full-0.0.2.zip` 与 `RELEASE_SHA256SUMS.txt`，先核对 zip 的 **SHA-256 完全一致**后再解压到临时目录（装完清理临时文件）。
> 3. 解压后先跑 `node scripts/installer.mjs --action status --json` 看探测结果，再执行对应系统安装命令：Windows 跑 `powershell -ExecutionPolicy Bypass -File .\install.ps1`，鸿蒙 PC / macOS / Linux 跑 `sh ./install.sh`（若我要连个人 GitHub 私有仓，追加 `--github-repo <我的用户名>/<我的私有仓>`）。
> 4. 安装完成后输出探测回执、各宿主落盘路径与冷备路径，再在当前目录测试 `card_read` 确认版本为 `0.0.2`。

---

## 二、已有本地工程包时的命令行一键安装 / 卸载

### 1. Windows 11（PowerShell 5.1）
```powershell
# 查看探测状态
node .\scripts\installer.mjs --action status --json

# 一键安装（自动探测 Antigravity / WorkBuddy / Codex / Claude / Gemini CLI）
powershell -ExecutionPolicy Bypass -File .\install.ps1

# 如需配置个人 GitHub 私有仓（仅在 ~/.lzh-hub/mount.json 不存在时写入）
powershell -ExecutionPolicy Bypass -File .\install.ps1 --github-repo YOUR_USER/YOUR_PRIVATE_REPO

# 卸载（保留个人卡库 ~/.lzh-hub/vault 与 mount.json；加 --restore-prompts 还原原提示词）
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 --restore-prompts
```

### 2. 鸿蒙 PC（HarmonyOS `aarch64`）/ macOS / Linux（严格 POSIX `/bin/sh`）
> 鸿蒙 PC 自带内置 Node（`/data/storage/el1/bundle/libs/arm64/node/bin/node`），无需安装 `gh` 或 `git`；`install.sh` 自动探测路径并写入 WorkBuddy `mcp.json`。
```sh
# 1. 一键安装（toybox sh 直接运行）
sh ./install.sh

# 2. 若无 gh 需要双向同步 GitHub 私有仓，在环境变量设置 Token（绝不写入任何文件）
export LZH_HUB_GITHUB_TOKEN="YOUR_FINE_GRAINED_PAT"

# 3. 卸载（保留个人卡库）
sh ./uninstall.sh --restore-prompts
```

#### 鸿蒙 PC 排雷 2 件事
1. **GitHub 报 404**：打开 GitHub Fine-grained PAT 设置 → `Repository access` 勾选目标私有仓并授予 `Contents` 权限（只读拉取选 Read，双向推回 `card_sync(push)` 选 Read and write）。
2. **自定义路径或指定宿主**：支持 `--hosts workbuddy`、`--vault <路径>`、`--node-path <node路径>`。

---

## 三、智谱清言网页版（纯云端 1 页直通，零脚本安装）
1. 在清言开启 GitHub 连接器并勾选你的个人私有仓（仓内自带 `skill/` 镜像与 `INDEX.md`）。
2. 手动复制原有系统提示词存好本地冷备，再按长度限制粘贴 `skill/assets/prompts/prompt_compact_1490.md`（≤1,490 字）或 `prompt_standard_full.md`。
3. 新对话输入 `/lzh-hub` 或问「我的雷区是什么？顺便报读盘回执」，确认首行输出 `[LZH-hub 已挂盘] 通道=github@<sha> ...`。

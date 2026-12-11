# LZH-hub 0.0.3 零手动下载安装、双轨 10→20→30 继承与全 OS 接入指南

> 无论你用 **Windows 11、macOS（`darwin`）、Linux、鸿蒙 PC（HarmonyOS `aarch64`）、Android（`DSH Go` 免 Root Ubuntu+Node / Termux）** 还是 **清言网页版**，无需手动打开浏览器下载压缩包，把下方指令发给你的 AI 助手即可全自动拉包、校验 SHA-256 并安装就绪。改配置前必冷备，绝不强杀正在运行的客户端。

---

## 一、双轨 10→20→30 跨设备活继承（先看懂怎么漫游）

1. **纯本地卡包轨（U 盘 / 网盘同步盘）**：换机时必须**整包拷贝整个卡包目录**（含 `hub.index.json`、`cardpack.manifest.json`、主卡 `cards/` 与全能副卡 `subcards/`），并严格保持单机写入；升级副卡 `methods/` 时绝不会覆盖 `state/`。
2. **个人 GitHub 私有仓轨（推荐多机漫游）**：在任意新机配置一次 Fine-grained PAT（仅放环境变量，绝不写盘），装好播放器即自动 `pull` 继承 `10→20→30`、收口 `push` 交棒；加传 `--install-subcards` 可一键把副卡里的纯文字技能安全装进当前宿主（安装前自动跑白名单与隐私安检，绝不覆盖已有 `state/`）。

---

## 二、零手动下载：复制下面这段话交给任意 Agent 自动装好

将下面整段提示词复制发给你的 AI 助手（把 `<RELEASE_OWNER>` 替换为发布源用户名）：

> 请帮我从 GitHub Release 自动下载并安装 **LZH-hub `v0.0.3`** 到本机（严禁强杀或重启任何桌面客户端）：
> 1. 先检查本机目录与 Node 版本（需 Node ≥22；鸿蒙 PC 探测 `/data/storage/el1/bundle/libs/arm64/node/bin/node`，Android Termux/DSH Go 探测 `$PREFIX/bin/node`）。
> 2. 从 `https://github.com/<RELEASE_OWNER>/lzh-hub/releases/tag/v0.0.3` 拉取 `01_lzh-hub-player-full-0.0.3.zip` 与 `RELEASE_SHA256SUMS.txt`，先核对 zip 的 **SHA-256 完全一致**后再解压到临时目录（装完清理临时文件）。
> 3. 解压后先跑 `node scripts/installer.mjs --action status --json` 看探测结果，再执行对应系统安装命令：Windows 跑 `powershell -ExecutionPolicy Bypass -File .\install.ps1`，macOS / Linux / 鸿蒙 PC / Android `DSH Go` & Termux 跑 `sh ./install.sh`（若我要连个人 GitHub 私有仓，追加 `--github-repo <我的用户名>/<我的私有仓>`；若要同时把副卡技能装入宿主，追加 `--install-subcards`）。
> 4. 安装完成后输出探测回执、各宿主落盘路径、冷备路径与本地高定迎宾页 `~/.lzh-hub/runtime/ui/welcome.html`（按需加 `--open-welcome` 打开），再在当前目录测试 `card_read` 确认版本为 `0.0.3` 与双副卡就绪。

---

## 三、已有本地工程包时的命令行一键安装 / 卸载

### 1. Windows 11（PowerShell 5.1）
```powershell
# 查看探测状态
node .\scripts\installer.mjs --action status --json

# 一键安装（自动探测 Antigravity / WorkBuddy / Codex / Claude / Cursor / Gemini）
powershell -ExecutionPolicy Bypass -File .\install.ps1

# 连个人 GitHub 私有仓 + 一键安装副卡技能（仅在 ~/.lzh-hub/mount.json 不存在时写入）
powershell -ExecutionPolicy Bypass -File .\install.ps1 --github-repo YOUR_USER/YOUR_PRIVATE_REPO --install-subcards

# 卸载（保留个人卡包 ~/.lzh-hub/vault 与 state/；自动回滚 --install-subcards 装入的技能；加 --restore-prompts 还原提示词）
powershell -ExecutionPolicy Bypass -File .\uninstall.ps1 --restore-prompts
```

### 2. macOS（`darwin`）/ Linux / 鸿蒙 PC / Android（`DSH Go` & Termux，严格 POSIX `/bin/sh`）
> 鸿蒙 PC 自动探测内置 Node，macOS 自动适配 Homebrew `/opt/homebrew/bin/node` 与 `zsh`，Android `DSH Go`（免 Root Ubuntu+Node）与 Termux 自动识别 `$HOME` 与 `$PREFIX/bin/node`。
```sh
# 1. 一键安装（toybox sh / zsh / dash / bash 均可直接运行）
sh ./install.sh

# 2. 指定多宿主或安装副卡技能（支持 antigravity,workbuddy,claude,codex,cursor,dsh-go,termux）
sh ./install.sh --hosts antigravity,claude,codex,cursor --install-subcards

# 3. 无 gh 时双向同步 GitHub 私有仓，在环境变量设置 Token（绝不写入任何文件）
export LZH_HUB_GITHUB_TOKEN="YOUR_FINE_GRAINED_PAT"

# 4. 卸载（保留个人卡包与 state/，干净回滚副卡技能）
sh ./uninstall.sh --restore-prompts
```

#### 跨端排雷 3 件事
1. **GitHub 报 404**：打开 GitHub Fine-grained PAT 设置 → `Repository access` 勾选目标私有仓并授予 `Contents` 权限（只读拉取选 Read，双向推回 `card_sync(push)` 选 Read and write）。
2. **手机 / 低带宽省流**：调用 `card_sync({ action: "pull", skip_subcard_methods: true })` 可跳过 `methods/` 静态技能包，只快速同步主卡与 `state/`（10→20→30 沉淀）。
3. **自定义路径或平台覆盖**：支持 `--platform darwin|android|harmonyos|win32|linux`、`--vault <路径>`、`--node-path <node路径>`。

---

## 四、智谱清言网页版（纯云端 1 页直通，零脚本安装）
1. 在清言开启 GitHub 连接器并勾选你的个人私有仓（仓内自带 `skill/` 镜像、`cardpack.manifest.json`、`subcards/weapons-pack/methods/router_15.md` 与 `INDEX.md`）。
2. 手动复制原有系统提示词存好本地冷备，再按长度限制粘贴 `skill/assets/prompts/prompt_compact_1490.md`（≤1,490 字）或 `prompt_standard_full.md`。
3. 新对话输入 `/lzh-hub` 或问「我的雷区是什么？顺便报读盘回执」，确认首行输出 `[LZH-hub 已挂盘] 通道=github@<sha> ...`；未装本地技能时自动按需读取副卡文字并跳过不可用工具。

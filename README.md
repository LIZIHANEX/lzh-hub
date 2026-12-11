# LZH-hub 无盘一体化随身适配主机（v0.0.3 · 随身卡包＋全 OS 版）

**30 秒看懂**：`lzh-hub` 是一台**零私人数据、零云托管、零常驻后台**的随身 AI 适配主机——像 DVD 播放机与可插拔卡包解耦，让你的工作规矩、风格样张、工程地图、全能副卡技能与 10→20→30 成长沉淀随你跨模型、跨设备无缝漫游。

## 双轨 10→20→30 活继承（首屏必看）
- **纯本地卡包轨（U 盘 / 同步盘）**：换机须**整包拷贝整个卡包目录**（主卡＋全部副卡）且保持单机写入；副卡内 `methods/` 升级绝不覆盖 `state/`。
- **个人 GitHub 私有仓轨**：配一次环境变量 PAT，新机装播放器即自动 `pull` 继承 `10→20→30`、收口 `push` 交棒，并支持 `--install-subcards` 一键插副卡装全套技能。

## 随身卡包 ＋ 双 7 甜点架构（0.0.3）
- **1 主卡＋2 副卡**：`cardpack.manifest.json` 统管主卡 `lzh-work`（7 顶级分区：`profile / timeline / boxes / models / evals / world / dossier`）、第一副卡 `subcards/weapons-pack`（`< 2.5 MB`）与第二副卡 `subcards/prompt-engine`（`< 500 KB`，5 宿主系统提示词模板＋原路径 `.lzh-bak_*` 双冷备一键回滚＋4 锁防打扰慢演进）。
- **三档高定开箱大引导**：Antigravity 原生 `hooks.json` `SessionStart`（0 定时）＋ MCP App `ui://lzh-hub/welcome.html`；Claude/Codex 首轮礼貌引导；WorkBuddy/其他端本地离线高定迎宾页 `~/.lzh-hub/runtime/ui/welcome.html`。
- **15 行按需技能路由（三阶段渐进式披露）**：先中文分类触发 → 再读 `SKILL.md` → 按需单读 `references/`；未装对应技能的跨端宿主自动优雅跳过零报错。
- **7 个甜点 MCP 工具（仅 `card_read` 常驻）**：`card_read`（热载 `≤9,600 B` + 按需模块含 `subcards/` + MCP App 元数据）、`card_search`、`card_manage`（含 `prompt_*` 6 动作）、`card_log`、`card_sync`、`card_distill`、`card_exam`。（100% 向下兼容 `0.0.1` / `0.0.2` 老卡与旧 11 别名。）
- **四级隐私防线（Tier-0~3）＋ 纯文字零代码内芯**：严格拦截密钥令牌、个人证件手机号、Tier-2 自定义词及 Tier-3 硬件 UUID/序列号/MAC/云桶号/凭据文件名；`skills/lzh-hub/` 100% 纯 Markdown。

## 全 OS 实测与兼容矩阵

| 端 / 宿主 | 接入形态 | 同步与检索 | 实测状态 |
|---|---|---|---|
| **Windows 11 · Antigravity / WorkBuddy** | 完整插件 / 技能＋`~/.lzh-hub/runtime/` | `gh api` / `fetch()` ＋ BM25 | 本地与云端已通 |
| **macOS（`darwin`）· Antigravity / Claude / Codex / Cursor** | `sh ./install.sh`（Homebrew/zsh 适配） | 标准 stdio MCP ＋ `--install-subcards` | 沙箱过、待真机 |
| **Android（`DSH Go` / Termux）** | `sh ./install.sh --hosts dsh-go,termux` | 免 Root Ubuntu+Node ＋ `skip_subcard_methods` | 沙箱过、待真机 |
| **鸿蒙 PC · WorkBuddy** | `sh ./install.sh`（严格 POSIX `/bin/sh`） | 内置 ARM64 Node ＋ 原生 `fetch()` 双向同步 | 兼容待复测 |
| **云端网页（清言等）** | 纯文字 `skill/` ＋ GitHub 连接器 | 读 `INDEX.md`（≤60 行）与 `router_15.md` | 已真机过 |

## 1 分钟上手与演示
- **Agent 一键拉包安装（零手动下载）**：见 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)
- **3 分钟克隆真素材 ＋ 5 秒双卡盲测脚本**：见 [docs/DEMO_5S_SWAP.md](docs/DEMO_5S_SWAP.md)
- **手动命令行安装**：Windows 运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1`；macOS / Linux / 鸿蒙 PC / Android `DSH Go` & Termux 运行 `sh ./install.sh`（可追加 `--install-subcards`）。
- **开源协议**：[LICENSE](LICENSE)（MIT）

# LZH-hub 无盘一体化随身适配主机（v0.0.2 · 双 7 甜点终版）

**30 秒看懂**：`lzh-hub` 是一台**零私人数据、零云托管、零常驻后台**的随身 AI 适配主机——像 DVD 播放机与可插拔光碟解耦，让你的工作规矩、风格样张、工程地图与成长日记随你跨模型、跨设备无缝漫游。

## 双 7 甜点架构（0.0.2）
- **7 个顶级分区（个人卡光碟）**：`profile/`（宪章/身份/样张/术语）、`timeline/`（只增不改日记 + ≤60 行交接单）、`boxes/`（按需四盒工作流）、`models/`（路由与探针定档）、`evals/`（100 分活尺子 + 20 题盲测）、`world/`（工程地图/本机环境/故障台账）、`dossier/`（演化史/编号总账/只读外库边界）。
- **7 个甜点 MCP 工具（仅 1 个常驻）**：
  - 常驻入口：`card_read`（热载 `≤9,600 B` ＋ 按需读 `world/`/`dossier/` 单模块 `≤6,000 B`）
  - 按需工具：`card_search`（零依赖中英双模 BM25 `≤4,000 B`）、`card_manage`（`list/switch/create/migrate`）、`card_log`（`timeline/handoff/module` 并刷新 `INDEX.md`）、`card_sync`（`pull/push` 双向乐观锁）、`card_distill`（`stage/promote/prune`）、`card_exam`（`exam_100/recall_20`）。（同时静默兼容 `0.0.1` 旧 11 工具名别名。）
- **四级隐私防线（Tier-0~3）＋ 纯文字零代码内芯**：严格拦截密钥令牌、个人证件手机号、Tier-2 自定义敏感词及 Tier-3 硬件 UUID/序列号/MAC/云桶号/凭据文件名（自动豁免 32/40/64 位纯十六进制哈希）；`skills/lzh-hub/` 100% 纯 Markdown，无脚本也能在云端网页直读 `INDEX.md` 运行。

## 四端实测矩阵

| 端 / 宿主 | 接入形态 | 同步与检索 | 实测状态 |
|---|---|---|---|
| **Windows 11 · Antigravity** | 完整插件目录（`skills/` + `mcp/` + `rules/`） | 本地 `gh api` / `fetch()` ＋ BM25 | 本地与云端已通 |
| **Windows 11 · WorkBuddy** | 技能包 ＋ 纯英文 `~/.lzh-hub/runtime/` | 标准 stdio MCP ＋ 冷备回滚 | 已实测接入 |
| **鸿蒙 PC · WorkBuddy** | `sh ./install.sh`（严格 POSIX `/bin/sh`） | 内置 ARM64 Node ＋ 原生 `fetch()` 双向同步 | 兼容待复测 |
| **云端网页（清言等）** | 纯文字 `skill/` ＋ GitHub 连接器 | 读 `INDEX.md`（≤60 行）零脚本定位 | 已真机过 |

## 1 分钟上手与演示
- **Agent 一键拉包安装（零手动下载）**：见 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md)
- **3 分钟克隆真素材 ＋ 5 秒双卡盲测脚本**：见 [docs/DEMO_5S_SWAP.md](docs/DEMO_5S_SWAP.md)
- **手动命令行安装**：Windows 运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1`；鸿蒙 PC / macOS / Linux 运行 `sh ./install.sh`。
- **开源协议**：[LICENSE](LICENSE)（MIT）

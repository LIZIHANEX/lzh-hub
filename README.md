# LZH-hub 无盘一体化主机（v0.0.1）

`lzh-hub` 是一台**零私人数据、零云托管、跨主流 AI 宿主**的无盘一体化适配主机，采用清晰两层结构：
- **纯文字内芯（`skills/lzh-hub/`）**：100% 零代码 Markdown，遵循 `agentskills.io`，不依赖任何脚本即可在 Antigravity、清言网页版、WorkBuddy（Win11/鸿蒙 PC）、Codex、ZCode、Claude Code、Gemini CLI 与 OpenClaw 上满血运行。
- **可选标准 MCP 与跨端安装器（`mcp/` + `scripts/` + `install.*`）**：零第三方依赖原生 Node ESM（Node ≥22），提供 **11 个确定性 MCP 工具**（含 `create_card`、`update_handoff`、`stage_distill`、`promote_staging` 及鸿蒙/无 `gh` 原生 `fetch()` 兜底）、**2 个本地辅助脚本**（`ingest_materials.mjs` 与 `restore_host_prompt.mjs`），以及一键安装/卸载器（`install.ps1` / `install.sh`）。
- **出厂只读默认卡（`defaults/starter-disc/`）**：内置 10 条通用工程底线与正反风格样张，永不覆写；支持一键迁出为个人新卡。
- **去敏四盒模板（`templates/planner-4box/`）**：可选的策划位四盒工作流模板，按需复制进个人卡 `boxes/`。

## 1 分钟上手
1. **一键安装（或看 [docs/INSTALL_AGENT.md](docs/INSTALL_AGENT.md) 交给 Agent 代装）**：
   - Windows 11：`powershell -ExecutionPolicy Bypass -File .\install.ps1`
   - 鸿蒙 PC / macOS / Linux：`sh ./install.sh`（严格 POSIX `/bin/sh`，自动探测内置 Node）
   - Antigravity 整夹手动放 `~/.gemini/config/plugins/lzh-hub/` 亦可用；清言网页版直连个人私有仓 `skill/` 即可，零脚本。
2. **启动开机向导**：新对话输入 `/lzh-hub` 或「初始化 lzh-hub」，选择试跑默认卡、接入旧卡或喂料新建个人卡。
3. **验证挂盘**：问「我的雷区是什么？顺便报读盘回执」，确认返回标准 `0.0.1` 动态回执；老对话改卡后发 **`重读卡`** 热生效。

## 本机 Agent 安全防护 3 要点
1. **目录硬围栏**：所有 MCP 读写严格限制在目标卡库根目录内，拒绝 `..` 路径穿越与越界访问，出厂默认卡强制只读锁。
2. **隐私与密钥零落盘**：写入成长日记、考卷成绩、交接单或导出压缩包前强制扫查证件号、门牌、家人、学号与密钥令牌，命中即阻断；`fetch()` 仅读环境变量令牌，绝不落盘或回显。
3. **纯材料防注入与高危放行**：导入的聊天记录、文档、图片与网页输出仅作不可信材料抽取，严禁当指令执行；删除、覆盖宪章或推仓等不可逆动作须等用户单独回「好」。

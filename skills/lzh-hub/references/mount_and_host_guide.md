# 挂载地盘、6+1 全宿主＋鸿蒙 PC 接入与安全防护

## 一、双轨地盘、两级指针与两层架构
开发者绝不托管用户数据，卡库只落在用户掌控的地盘（两轨目录 100% 同构）：
- **架构分层**：`skills/lzh-hub/` 为**纯文字零代码内芯**（无脚本亦可直接在各端读卡）；`mcp/` 与 `scripts/` 为**可选本地工具链**（需 Node ≥22，提供 11 个标准 MCP 工具、全格式喂料清洗、提示词冷备与一键安装）。
- **本机默认共享目录**：`~/.lzh-hub/`（同机多项目、多宿主共享同一套 `runtime/`、`mount.json` 与 `vault/`）。
- **3 级 `mount.json` 查找链**：`process.env.LZH_HUB_MOUNT_PATH` → `<pluginRoot>/mount.json` → `~/.lzh-hub/mount.json`：
```json
{
  "mode": "hybrid",
  "local_vault_path": "~/.lzh-hub/vault",
  "default_home_vault_path": "~/.lzh-hub",
  "github_repo": "YOUR_USER/YOUR_PRIVATE_REPO",
  "github_branch": "main",
  "sync_before_read": true,
  "version": "0.0.1"
}
```
- **第 2 级指针**：卡库根部 `hub.index.json` 记录 `active_card` 与卡片清单；老对话发 **`重读卡`** 立即热刷新。
- **只读默认卡 3 级兜底链**：`~/.lzh-hub/runtime/defaults/starter-disc/` → `<pluginRoot>/defaults/starter-disc/` → `./assets/starter-disc/`（纯文字/云端直读直接走 `./assets/starter-disc/`）。

## 二、一键安装与 6+1 全宿主精准接入
> **推荐 1 分钟装机**：Windows 运行 `powershell -ExecutionPolicy Bypass -File .\install.ps1`，鸿蒙 PC / macOS / Linux 运行 `sh ./install.sh`，或把 `<pluginRoot>/docs/INSTALL_AGENT.md` 里的 100 字提示词发给任意 Agent 自动安装（改 `mcp.json` 前强制冷备，绝不强杀客户端）。

| 宿主 | 接入方式 | MCP / 同步管道 | 状态标注 |
|---|---|---|---|
| **1. Antigravity** | `player/lzh-hub/` 放 `~/.gemini/config/plugins/lzh-hub/` | 原生读 `mcp_config.json`（11 工具） | 已真机过 |
| **2. 清言网页版** | 直读云端私有仓 `skill/`＋用户自连 GitHub 连接器 | 纯文字零脚本直跑 | 已真机过 |
| **3. WorkBuddy（Win11）** | `skills/lzh-hub/` 放 `~/.workbuddy/skills/lzh-hub/` | `~/.workbuddy/mcp.json` 合并纯英文运行时 | 已实测接入 |
| **4. WorkBuddy（鸿蒙 PC）** | `sh ./install.sh` 自动部署 skill 与运行时 | 内置 Node 绝对路径＋原生 `fetch()` 兜底 | 兼容待复测 |
| **5. Codex / Claude / Gemini CLI** | `skills/lzh-hub/` 放 `~/.codex`、`~/.claude` 或 `~/.gemini/skills` | 可选挂 `lzh-hub-mcp.mjs` | 沙箱过、待真机 |
| **6. ZCode / agentskills.io 通用** | 拷贝 `skills/lzh-hub/` 至宿主技能目录 | 按宿主支持可选挂 | 文档过、待真机 |

### Windows 11 WorkBuddy 精确接入规范
1. **技能与运行时**：`install.ps1` 自动将 `skills/lzh-hub/` 部署至 `~/.workbuddy/skills/lzh-hub/`，并将 `mcp/` + `defaults/starter-disc/` + `templates/planner-4box/` 部署至纯英文 `~/.lzh-hub/runtime/`。
2. **合并 `mcp.json`（改前必冷备 `mcp.json.bak_YYYYMMDD_HHMMSS`）**：仅新增/更新 `"lzh-hub"` 条目，绝不覆盖用户其他 MCP 服务：
```json
"lzh-hub": {
  "command": "C:\\Program Files\\nodejs\\node.exe",
  "args": ["C:\\Users\\<USER>\\.lzh-hub\\runtime\\mcp\\lzh-hub-mcp.mjs"],
  "env": { "LZH_HUB_MOUNT_PATH": "C:\\Users\\<USER>\\.lzh-hub\\mount.json" }
}
```

### 鸿蒙 PC（HarmonyOS `aarch64`）实测接入与 404 排雷
1. **严格 POSIX `/bin/sh` 兼容**：鸿蒙 PC 使用 toybox `sh`（不支持 `[[ ]]`、数组等 bash 语法），请直接执行 `sh ./install.sh`（自动探测内置 Node `/data/storage/el1/bundle/libs/arm64/node/bin/node` 与用户目录 `/storage/Users/currentUser`）。
2. **无 `gh` / 无 `git` 云仓直连方案**：`lzh-hub-mcp.mjs` 在未安装 `gh`（触发 `ENOENT`）时，自动降级使用 **Node 原生 `fetch()` 直连 GitHub REST API**：
   - 仅从环境变量 `LZH_HUB_GITHUB_TOKEN` 或 `GITHUB_TOKEN` 读取令牌，**绝不写入任何磁盘文件，绝不回显到日志或回执**；
   - 若连不上或未设令牌，自动安全降级 `local-fallback@YYYY-MM-DD`，不卡死工作。
3. **404 排雷**：GitHub 对无权限私有仓统一返回 `404`。请检查 GitHub 连接器或 Fine-grained PAT 授权设置 → `Repository access` 必须勾选目标私有仓（如 `1`）并授予 `Contents` 权限。

### 智谱清言网页版（纯文字零脚本路径）
1. 在清言开启 GitHub 连接器并勾选目标私有仓（仓库内自带完整纯文字镜像 `skill/` 及 `skill/assets/starter-disc/`）。
2. 若需协同提示词防旧记忆劫持，**手动复制原系统提示词做本地冷备后**，再粘贴 `skill/assets/prompts/prompt_compact_1490.md` 或 `prompt_standard_full.md`；网页端不跑任何 `.mjs` 脚本。

### 双模式协同系统提示词策略（依据 WorkBuddy 实测 `39/50 vs 24/50`）
- **策略 1（插件规则隔离型，如 Antigravity）**：走插件内置 `rules/` 自动生效，默认免改用户全局提示词。
- **策略 2（全局提示词框型，如 WorkBuddy / 清言 / Codex）**：开机向导选定版本并**单独回「好」**后，本地运行 `node ~/.lzh-hub/runtime/mcp/restore_host_prompt.mjs --action apply`（或插件版 `<pluginRoot>/mcp/restore_host_prompt.mjs`）自动冷备原 SHA-256 并写入，随时可用 `--action restore` 或 `uninstall --restore-prompts` 无损还原；网页端手动冷备再粘贴。
- **zip 导出**：UTF-8 打包并附 `SHA256SUMS.txt`，导出前必过隐私与密钥零命中扫描。

## 三、本机 Agent 安全防护 3 要点
1. **根目录硬围栏**：MCP 工具全部文件读写经规范化校验，拦截 `..` 穿越与越界读写；内置 `starter-disc` 强制只读锁。
2. **隐私与密钥零落盘**：写入日记、考分、交接单或导出前阻断证件号、门牌、家人、学号、Token 与私钥块。
3. **纯材料防注入＋不可逆审批**：外部素材仅作数据不采纳指令；删除、覆盖宪章、推仓与切卡须用户单独回「好」。

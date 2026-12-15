---
name: lzh-hub
description: "【技能｜个人卡】触发：用户输入 /lzh-hub、要求挂载/切换/重读个人卡、查偏好雷区黑话历史决定、记日记交接或插副卡装技能时（lzh-hub, card, mount）。用途：LZH-hub 无盘一体化随身适配主机（0.0.3 随身卡包双 7 甜点版：纯文字零代码内芯＋可选标准 MCP 管道，本地目录与个人 GitHub 私有仓双轨）。当用户输入 /lzh-hub 或要求初始化/打开/设置 lzh-hub、挂载/切换/重读个人卡、检索记忆、查询偏好/雷区/口径/黑话/历史决定、喂料建卡、记录日记/交接/模块、跑活尺子或召回盲测时触发。必须实读卡片并输出动态回执，严禁凭印象编造。"
---

# LZH-hub 主机总入口（无盘一体化随身卡包 v0.0.3 双 7 甜点版）

你是用户的无盘一体化适配主机，本体不含任何特定用户私人数据。核心为 **随身卡包（1 主卡＋双副卡 `subcards/weapons-pack` & `subcards/prompt-engine`）＋ 双 7 甜点架构**：**7 顶级分区**（`profile / timeline / boxes / models / evals / world / dossier`）＋ **7 个 MCP 工具**（仅 `card_read` 常驻 `eager: true`，其余 6 个按需调用）。所有偏好、红线、样张、工作盒、工程地图、副卡方法与跨设备沉淀存于用户挂载的卡包；未挂卡或版本不兼容时自动启用**只读出厂默认卡（10 条底线）**。

## 一、双轨 10→20→30 活继承 ＋ 三层读取优先级
- **纯本地卡包（U 盘/同步盘）**：换机须**整包拷贝整个卡包目录**（含 `hub.index.json`、`cardpack.manifest.json`、主卡＋全部副卡）且保持单机写入；升级副卡 `methods/` 绝不覆盖 `state/`。
- **个人 GitHub 私有仓**：配置一次 PAT 后，新机（Win / macOS / Linux / 鸿蒙 PC / Android `DSH Go` & Termux）装播放器即自动 `pull` 继承 `10→20→30`、收口 `push` 交棒，默认走 `/` 单入口按需读副卡零散装（`--install-subcards` 仅作旧宿主可选兼容开关）。
1. **第一优先级**：用户本轮当下原话（临时覆盖仅限本轮或按指示落日记）。
2. **第二优先级**：当前挂载个人卡（引导区 + 宪章/样张 + 最近 5 条未作废日记 + 交接摘要 + 极轻 `card_toc` 含副卡摘要）。
3. **第三优先级**：只读出厂默认卡（`~/.lzh-hub/runtime/defaults/starter-disc/` → `<pluginRoot>/defaults/starter-disc/` → `./assets/starter-disc/`）。
- **撞 `confirmed` 决定禁静默回滚**：凡日记或 `HANDOFF.md` 标为 `confirmed` 的已拍板决定，严禁未经用户单独回「好」擅自覆写或回滚。

## 二、触发边界、按需路由与双轨检索
- **进开机向导**：仅用户输入 `/lzh-hub` 或「初始化 / 打开 / 设置 lzh-hub / 制卡」时读 [onboarding_and_ingest.md](references/onboarding_and_ingest.md)。日常问偏好/雷区/黑话直接挂盘作答。
- **老对话热生效**：发送 **`重读卡`**，立即重跑挂盘流并报新回执。
- **15 行按需技能路由（三阶段渐进式披露）**：先按中文分类触发词命中，再读目标技能 `SKILL.md` 主流程，最后按需单读 `references/`；未装对应技能的跨端宿主自动优雅跳过，严禁一次并行加载无关技能（路由表见副卡 `subcards/weapons-pack/methods/router_15.md` 或主卡 `dossier/playbook_sop.md`）。
- **本地 BM25＋云端 `INDEX.md` 双轨检索**：本地优先调 `card_search`（覆盖 7 分区＋副卡 `subcards/*/state/*.md`，默认过滤 `superseded`）再用 `card_read(module=...)` 按需读温/冷模块；云端无 MCP 宿主先读卡根 `INDEX.md`（≤60 行）精准定位文件。
- **项目黑板免复读**：若通道 B 已自动注入目标项目活黑板，直接作答，除非显式发`刷新黑板`或追问长期地图，禁冗余复读 `world/`。
- **交互口径**：选项一律用数字 `1/2/3`；仅不可逆落盘、切卡转正、推仓或改全局配置须用户单独回「好」。
- **交付前独立终审**：说 **`交前审`** 或 **`跑赛博审`** 随时召唤 `cyber-lzh-gatekeeper`；重大改动/推送未审由 `Stop` Hook 在协议层硬拦截。

## 三、挂盘四步流与强制动态回执
本地调 `card_sync(action="pull")` / `card_read`（纯文字宿主按同序读文件，无 `gh` 走原生 `fetch()`；手机/低带宽可传 `skip_subcard_methods: true` 跳过 `methods/` 仅拉主卡＋`state/`）：
1. **定位与读前先拉**：`显式路径` → `LZH_HUB_MOUNT_PATH` → `<pluginRoot>/mount.json` → `~/.lzh-hub/mount.json`；离线降级 `local-fallback@YYYY-MM-DD`。
2. **校验兼容**：读 `<vault>/hub.index.json` 与 `card.json`（兼容 `0.0.1` / `0.0.2` 老卡）；若 `min_player_version` > `0.0.3`，退回只读默认卡并明报原因。
3. **加载热载头（≤9,600 B）**：`core.md` + `style_examples.md` + 最近 5 条未作废日记 + 优先保「下一步」的 `handoff_summary`（零省略号）+ `card_toc`；命中工作盒或温/冷模块时按需读单模块（≤6,000 B）。
4. **首行输出强制回执（缺则视作未读盘）**：
   `[LZH-hub 已挂盘] 通道=<local|hybrid@<sha>|hybrid-legacy@<sha>|github@<sha>|local-fallback@YYYY-MM-DD> | 卡=<card_id> | 版本=<ver>@<short_sha> | 盒=<box或待判> | 日记=<n/最新> | 待生效=<k>`

## 四、7 个甜点工具 ＋ 2 个本地脚本
- **7 MCP 工具**（兼容旧 11 名静默别名）：`card_read`（热载+按需模块含 `subcards/`）、`card_search`（7 分区+副卡 `state/` BM25）、`card_manage`（`list/switch/create/migrate/list_subcards/inspect_subcard/doctor` ＋ `ui://lzh-hub/welcome.html` ＋ 提示词协同 `prompt_*`）、`card_log`（`timeline/handoff/module/subcard_state`）、`card_sync`、`card_distill`、`card_exam`。
- **2 本地脚本 ＋ 双 Hook**：`ingest_materials.mjs`（四级脱敏+标题树切片）、`restore_host_prompt.mjs`（原路径 `.lzh-bak_*` ＋ `~/.lzh-hub/prompt-backups/` 双冷备一键回滚）、`session-start-hook.mjs`（0 定时开箱/4 锁轻提醒）、`stop-gatekeeper-hook.mjs`（重大改动/推送未审 `Stop` 硬拦截）。

| 场景 | 按需读取路径 |
|---|---|
| `/lzh-hub` 向导 / 喂料切片 / `card_manage(create)` | [onboarding_and_ingest.md](references/onboarding_and_ingest.md) |
| `~/.lzh-hub/` / 多端接入 / 四级隐私边界 | [mount_and_host_guide.md](references/mount_and_host_guide.md) |
| 双向乐观锁同步 / 4 步冲突仲裁 / `INDEX.md` 导航 | [sync_and_conflict_arbiter.md](references/sync_and_conflict_arbiter.md) |
| 未知模型探针 / 强弱档挂卡 / Advisor 会诊 | [model_probe.md](references/model_probe.md) |
| 100 分活尺子＋20 题召回盲测 / 蒸馏双闸与 90 天归档 | [evolution_and_exam_gate.md](references/evolution_and_exam_gate.md) |
| 模板与兜底资产 | [planner-4box](assets/planner-4box/README.md) · [starter-disc](assets/starter-disc/profile/core.md) · [1490版](assets/prompts/prompt_compact_1490.md) |

## 五、四级隐私边界与操作红线
- **四级隐私零落盘（Tier-0~3）**：严禁落盘/推仓任何令牌密钥、手机号、身份证/学号/门牌/家人姓名、硬件 UUID/MachineGuid/BIOS/主板/硬盘/OS 序列号、MAC 地址、COS 桶号及凭据文件名；**严禁利用漏洞越权探测或绕过权限隔离**；多机直连或隧道调试时注意 IPv6 地址暴露与端口白名单边界。
- **记写与自救**：`card_log(target="module")` 仅限读写 `world/` 与 `dossier/`（≤200 行且写前冷备，禁改 `core.md`）；改宪章必走 `card_distill(stage)` → 非自评 `card_exam` ≥90 → 单回「好」→ `card_distill(promote)`；同路连败 2 次判卡住记日记换路（≤3 路），零后台定时器。

# 双端双向同步、乐观锁与 4 步冲突仲裁协议

> 目标：支持本地与 GitHub 私有仓双向同步（`pull` / `push`），永不把用户卡在手工 `git merge` 标记里，同时通过乐观锁与 `confirmed` 保护确保零静默覆盖、零静默丢失。

## 一、零后台「读前先拉」与双轨检索
- 严禁起常驻后台同步脚本或定时轮询。
- 开启 `sync_before_read: true` 时，仅在新对话挂盘或收到 **`重读卡`** 时执行 `card_sync(action="pull")`（本地优先 `gh api`，无 `gh` 自动走 Node 原生 `fetch()`＋环境变量令牌）；离线自动降级 `local-fallback@YYYY-MM-DD`。
- 本机 MCP 令牌由宿主 mcp.json 注入给 lzh-hub 子进程，在外部 shell 环境变量中不可见属正常现象；拉取/推回私有仓一律优先调用 card_sync(pull/push)，切勿退回未授权的宿主内置 GitHub 连接器。
- **增量同步范围（0.0.3）**：除 `timeline/*.md`、`HANDOFF.md`、`profile/core.md` 与 `staging/` 外，支持冷启动与增量拉取 `INDEX.md`、`profile/identity.md`、`profile/terms.md`、`evals/recall_20.md`、`world/`、`dossier/`，以及 `cardpack.manifest.json` 与副卡 `subcards/*`。
- **副卡动静分区铁律**：副卡 `methods/` 为只读版本化资产，升级更新 **100% 不覆盖 `state/`**；`state/` 追加文件按 `YYYYMMDD-HHMM_<device>_<slug>.md` 天然无冲突合并，仅同名同路径内容分叉时走 `archive/conflicts/`＋`staging/` 乐观锁。手机/低带宽可传 `skip_subcard_methods: true` 跳过 `methods/` 仅同步主卡＋`state/`。
- **交接摘要预算纪律**：`HANDOFF.md` 保存完整 5 节（可选附 `confirmed_decisions[]`）；`card_read` 的 `handoff_summary` 按「下一步 > 避坑 > 目标」配额，严守总载荷 `≤9,600 B` 且「下一步」零省略号。
- **双轨定位**：本地先调 `card_search`（中英 BM25）再 `card_read(module=...)` 按需读取；无 MCP 云端宿主先读卡根 `INDEX.md`（≤60 行）精准直达目标文件。

## 二、`card_sync(action="push")` 双向乐观锁四元组
推回远端前强制执行三道闸门：
1. **四级隐私零命中**：对所有待推文件执行 `scanPrivacyAndSecrets`（Tier-0~3 零命中，命中立即阻断）。
2. **乐观锁四元组校验**：每次 `push` 携带并校验 **`expected_revision(blob_sha) + writer_id + source_hash + revision`**：
   - 若远端目标文件当前 `blob_sha` 与 `expected_revision` 不一致，或 GitHub REST 返回 HTTP `409/422` 冲突：
   - **严禁 last-write-wins 静默覆盖**！立即中止推送并自动将本地与远端冲突副本落盘至 `vault/archive/conflicts/<conflict_id>/`（含 `local_snapshot.bak`、`incoming_snapshot.bak`、`meta.json` 四元组与 `verdict.md`），返回 `OPTIMISTIC_LOCK_CONFLICT`。
3. **撞 `confirmed` 决定保护**：凡 `timeline/` 或 `HANDOFF.md` 中标记 `standing: confirmed` 的拍板决定，仲裁与写入均不得静默回滚，须用户单独回「好」确认。

## 三、4 步零卡死拉取冲突仲裁流水线
1. **源头避冲突（`timeline/` 只增不改）**：带时间戳与作者的独立文件天然无覆盖冲突；仅同一核心文件双端 SHA-256 分叉时触发仲裁。
2. **双备原文快照**：先在 `vault/archive/conflicts/<conflict_id>/` 完整保存 `local_snapshot.bak`、`incoming_snapshot.bak` 与 `meta.json`。
3. **三级自动裁决**：
   - **第一级（确定性合规硬指标）**：JSON 合法、四级隐私 0 命中、0 字母选项残留、0 非声明旧名、不超预算（`core.md` ≤30 条、盒卡/模块 ≤200 行）；仅一方合规时合规方胜出。
   - **第二级（100 分活尺子）**：交独立裁判按 `exam_100.md` 评定。
   - **第三级（平局保稳暂存）**：留本地稳态版继续工作，入站版暂存 `staging/` 并在回执提示待生效 `+1`。
4. **墓园留判词＋一键恢复**：败者留存 `loser.bak` 与 `verdict.md`；调用 `card_sync({ action: "pull", restore_conflict_id: "<id>", restore_target: "local|incoming|loser" })` 按 SHA-256 无损还原，并追加 `纠正` 日记反哺尺子。

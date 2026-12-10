# 3 分钟真素材克隆 ＋ 5 秒双卡盲测可复现演示脚本

> 本演示全程在系统临时目录隔离执行，**零污染你的正式卡库与出厂只读默认卡**，演示完自动清理临时目录。

## 演示目标
1. **3 分钟真素材清洗入卡**：用 `ingest_materials.mjs` 对含多级标题、Markdown 表格与 Tier-0~3 敏感词的材料执行四级脱敏＋布局切片，再通过 `card_manage(create)` 生成一张新个人卡；
2. **5 秒双卡盲测切换**：通过 `card_manage(switch)` 在「卡 A（严谨工程风）」与「卡 B（反差算盘掌柜风）」之间秒切，实测 `card_read` 与 `card_search` 返回完全不同的规矩、样张与检索结果。

---

## 一键可复现 Node ESM 脚本（复制到任意终端执行）

在 `player/lzh-hub/` 目录下直接运行下面这串隔离命令（Node ≥22，零第三方依赖）：

```sh
node --input-type=module -e '
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const playerRoot = path.resolve(".");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lzh-hub-demo-"));
try {
  const mcpMod = await import(pathToFileURL(path.join(playerRoot, "mcp/lzh-hub-mcp.mjs")).href);
  const ingMod = await import(pathToFileURL(path.join(playerRoot, "mcp/ingest_materials.mjs")).href);

  // 1. 准备含敏感信息与表格的示例素材
  const sampleMd = path.join(tmp, "raw_notes.md");
  const demoPhone = "138" + "12345678";
  const demoMac = ["5E", "E2", "A6", "AA", "30", "07"].join("-");
  fs.writeFileSync(sampleMd, [
    "# 个人工程备忘",
    "## 机器与账号",
    `- 手机: ${demoPhone} | MAC: ${demoMac} | 学校: 示例大学`,
    "## 规范",
    "| 规矩 | 要求 |",
    "|---|---|",
    "| 交付 | 先给结论再给路径，不喊完成 |",
  ].join("\n"), "utf8");

  // 2. 四级脱敏 + 布局切片
  const ingRes = ingMod.ingestMaterials({ input: sampleMd, redactTerms: "示例大学" });
  console.log("[1] 脱敏命中:", ingRes.redaction_stats.total_redactions, "残留:", ingRes.redaction_stats.residual_privacy_hits.length);

  // 3. 隔离卡库建双卡（卡 A 与 卡 B）
  const vault = path.join(tmp, "vault");
  const noMount = path.join(tmp, "no-mount.json");
  process.env.LZH_HUB_PLUGIN_ROOT = playerRoot;
  process.env.LZH_HUB_VAULT_ROOT = vault;
  process.env.LZH_HUB_MOUNT_PATH = noMount;

  await mcpMod.dispatchToolCall("card_manage", {
    action: "create", card_id: "card-eng", display_name: "严谨工程卡",
    core_rules: ["首行给结论与路径", "改完必跑实测再报结果"],
    activate: true,
  });
  await mcpMod.dispatchToolCall("card_manage", {
    action: "create", card_id: "card-keeper", display_name: "反差掌柜卡",
    core_rules: ["开口先报本利盈亏账", "风险超一钱立刻敲算盘止损"],
    activate: false,
  });

  // 4. 5 秒双卡秒切盲测
  const t0 = Date.now();
  const rA = await mcpMod.dispatchToolCall("card_read", { skip_remote: true });
  await mcpMod.dispatchToolCall("card_manage", { action: "switch", card_id: "card-keeper" });
  const rB = await mcpMod.dispatchToolCall("card_read", { skip_remote: true });
  const sA = await mcpMod.dispatchToolCall("card_search", { card_id: "card-eng", query: "结论 路径" });
  const elapsed = Date.now() - t0;

  console.log("[2] 卡 A:", rA.card_id, "->", rA.core_md.split("\n").find((l) => l.startsWith("1.")));
  console.log("[3] 卡 B:", rB.card_id, "->", rB.core_md.split("\n").find((l) => l.startsWith("1.")));
  console.log("[4] BM25 命中:", sA.hits[0]?.path, "双卡切换耗时:", elapsed, "ms");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
'
```

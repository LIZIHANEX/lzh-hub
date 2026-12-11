# signals（系统提示词摩擦信号台账）

- 用途：记录跨设备（Win11 / 鸿蒙 PC / macOS / Linux / Android）出现的系统提示词摩擦信号，按 `YYYYMMDD-HHMM_<device>_<slug>.md` 命名。
- 固定 ID 计数规则：每条摩擦使用固定 ID（如 `FRIC-001`、`FRIC-002`）与 `count: <n>`（或 `累计：<n>`），同 ID 累计 `≥3` 次才触发慢演进锁 2。

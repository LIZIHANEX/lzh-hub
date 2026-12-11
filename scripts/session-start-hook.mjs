#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 SessionStart Hook (zero timers, <10ms, fail-open).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function run() {
  const home = process.env.LZH_HUB_HOME
    ? path.resolve(process.env.LZH_HUB_HOME)
    : path.join(os.homedir(), '.lzh-hub');
  const statePath = path.join(home, 'onboarding-state.json');

  let state = { onboarded: false, snooze_until: null, pending_evolution_notice: false };
  if (fs.existsSync(statePath)) {
    const raw = fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      state = { ...state, ...parsed };
    }
  }

  const snoozeMs = state.snooze_until ? Date.parse(state.snooze_until) : 0;
  const snoozed = Number.isFinite(snoozeMs) && snoozeMs > Date.now();

  if (!state.onboarded && !snoozed) {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext:
            '[LZH-hub 0.0.3 首次开箱] 尚未完成宿主系统提示词适配引导，可打开 LZH-hub 迎宾面板或调用 card_manage(action="prompt_onboarding_status") 查看 Diff 与原路径双冷备方案。',
        },
      })
    );
    return;
  }

  if (state.pending_evolution_notice === true || process.env.LZH_HUB_EVOLUTION_READY === '1') {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext:
            '[LZH-hub 慢演进轻提醒] 第二副卡 prompt-engine 已有满足 4 锁门控的提示词微调提案，空闲时可调用 card_manage(action="prompt_evolution_check") 审阅。',
        },
      })
    );
    return;
  }

  process.stdout.write('{}');
}

try {
  run();
} catch {
  process.stdout.write('{}');
}

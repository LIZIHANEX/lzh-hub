#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 SessionStart Hook (Antigravity injectSteps + Claude fallback, zero timers, <100ms, fail-open).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

function readStdinSafe(timeoutMs = 20) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) {
      resolve('');
      return;
    }
    const chunks = [];
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeListener('data', onData);
      process.stdin.removeListener('end', onEnd);
      process.stdin.removeListener('error', onError);
      try {
        process.stdin.pause();
      } catch {
        // Ignore pause errors on closed stream.
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const onData = (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
    };
    const onEnd = () => finish();
    const onError = () => finish();
    const timer = setTimeout(finish, timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    process.stdin.on('data', onData);
    process.stdin.on('end', onEnd);
    process.stdin.on('error', onError);
    process.stdin.resume();
  });
}

function parseStdinObject(rawText) {
  const trimmed = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Fail-open on truncated or malformed JSON stdin.
  }
  return null;
}

function detectHookProtocol(stdinObj) {
  const forced = String(process.env.LZH_HUB_HOOK_PROTOCOL || '').trim().toLowerCase();
  if (forced === 'claude') return 'claude';
  if (forced === 'antigravity') return 'antigravity';

  const hasAgyFields = Boolean(
    stdinObj &&
      (typeof stdinObj.conversationId === 'string' ||
        Array.isArray(stdinObj.workspacePaths) ||
        typeof stdinObj.transcriptPath === 'string' ||
        typeof stdinObj.artifactDirectoryPath === 'string' ||
        typeof stdinObj.hookEventName === 'string')
  );
  const hasClaudeFields = Boolean(
    stdinObj &&
      (typeof stdinObj.hook_event_name === 'string' ||
        typeof stdinObj.transcript_path === 'string' ||
        typeof stdinObj.session_id === 'string' ||
        typeof stdinObj.permission_mode === 'string')
  );

  if (process.env.CLAUDE_PROJECT_DIR || (hasClaudeFields && !hasAgyFields)) {
    return 'claude';
  }
  return 'antigravity';
}

function formatHookOutput(message, protocol) {
  if (protocol === 'claude') {
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'SessionStart',
        additionalContext: message,
      },
    });
  }
  return JSON.stringify({
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
  });
}

function hasHostPromptConfigured(protocol) {
  const userHome = os.homedir();
  if (!userHome) return false;
  const candidates =
    protocol === 'claude'
      ? [path.join(userHome, '.claude', 'CLAUDE.md')]
      : [path.join(userHome, '.gemini', 'AGENTS.md'), path.join(userHome, '.gemini', 'GEMINI.md')];
  return candidates.some((p) => {
    try {
      return fs.existsSync(p);
    } catch {
      return false;
    }
  });
}

async function run() {
  const stdinRaw = await readStdinSafe(12);
  const stdinObj = parseStdinObject(stdinRaw);
  const protocol = detectHookProtocol(stdinObj);

  const home = process.env.LZH_HUB_HOME
    ? path.resolve(process.env.LZH_HUB_HOME)
    : path.join(os.homedir(), '.lzh-hub');
  const statePath = path.join(home, 'onboarding-state.json');

  let state = { onboarded: false, snooze_until: null, pending_evolution_notice: false };
  if (fs.existsSync(statePath)) {
    const raw = fs.readFileSync(statePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      state = { ...state, ...parsed };
    }
  }

  const snoozeMs = state.snooze_until ? Date.parse(state.snooze_until) : 0;
  const snoozed = Number.isFinite(snoozeMs) && snoozeMs > Date.now();

  if (state.onboarded !== true && !snoozed && !hasHostPromptConfigured(protocol)) {
    const msg =
      '[LZH-hub 0.0.3 首次开箱] 尚未完成宿主系统提示词适配引导，可打开 LZH-hub 迎宾面板或调用 card_manage(action="prompt_onboarding_status") 查看 Diff 与原路径双冷备方案。';
    process.stdout.write(formatHookOutput(msg, protocol));
    return;
  }

  if (!snoozed && (state.pending_evolution_notice === true || process.env.LZH_HUB_EVOLUTION_READY === '1')) {
    const msg =
      '[LZH-hub 慢演进轻提醒] 第二副卡 prompt-engine 已有满足 4 锁门控的提示词微调提案，空闲时可调用 card_manage(action="prompt_evolution_check") 审阅。';
    process.stdout.write(formatHookOutput(msg, protocol));
    return;
  }

  process.stdout.write('{}');
}

run().catch(() => {
  process.stdout.write('{}');
});

#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 SessionStart Hook (Antigravity injectSteps + Claude fallback, zero timers, <100ms, fail-open).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_ACTIVE_BYTES = 2000;
const MAX_TOTAL_INJECT_BYTES = 3500;
const MAX_CACHE_SESSIONS = 50;
const MAX_PROJECTS_PER_TURN = 2;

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

function expandHome(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function resolveVaultRoot(homeDir) {
  if (process.env.LZH_HUB_VAULT_ROOT && String(process.env.LZH_HUB_VAULT_ROOT).trim()) {
    return path.resolve(expandHome(String(process.env.LZH_HUB_VAULT_ROOT).trim()));
  }
  const pluginRoot = process.env.LZH_HUB_PLUGIN_ROOT
    ? path.resolve(expandHome(process.env.LZH_HUB_PLUGIN_ROOT))
    : path.resolve(__dirname, '..');
  const mountCandidates = [];
  if (process.env.LZH_HUB_MOUNT_PATH && String(process.env.LZH_HUB_MOUNT_PATH).trim()) {
    mountCandidates.push(path.resolve(expandHome(String(process.env.LZH_HUB_MOUNT_PATH).trim())));
  }
  mountCandidates.push(path.join(pluginRoot, 'mount.json'));
  mountCandidates.push(path.join(homeDir, 'mount.json'));
  for (const mp of mountCandidates) {
    try {
      if (!fs.existsSync(mp)) continue;
      const m = JSON.parse(fs.readFileSync(mp, 'utf8').replace(/^\uFEFF/, ''));
      const candidate = m?.local_vault_path || m?.default_home_vault_path;
      if (typeof candidate === 'string' && candidate.trim()) {
        const resolved = path.resolve(expandHome(candidate.trim()));
        if (fs.existsSync(resolved)) return resolved;
      }
    } catch {
      // Ignore malformed mount candidate.
    }
  }
  const defaultVault = path.join(homeDir, 'vault');
  return fs.existsSync(defaultVault) ? defaultVault : null;
}

function normalizePathStr(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
    .toLowerCase();
}

function readSessionCache(cachePath) {
  try {
    if (!fs.existsSync(cachePath)) return { sessions: {} };
    const parsed = JSON.parse(fs.readFileSync(cachePath, 'utf8').replace(/^\uFEFF/, ''));
    if (parsed && typeof parsed === 'object' && parsed.sessions && typeof parsed.sessions === 'object') {
      return { sessions: { ...parsed.sessions } };
    }
  } catch {
    // Ignore cache read error.
  }
  return { sessions: {} };
}

function writeSessionCache(cachePath, cacheObj) {
  try {
    const entries = Object.entries(cacheObj.sessions || {});
    if (entries.length > MAX_CACHE_SESSIONS) {
      entries.sort((a, b) => {
        const ta = Date.parse(a[1]?.updated_at || '') || 0;
        const tb = Date.parse(b[1]?.updated_at || '') || 0;
        return tb - ta;
      });
      cacheObj.sessions = Object.fromEntries(entries.slice(0, MAX_CACHE_SESSIONS));
    }
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    fs.writeFileSync(cachePath, JSON.stringify(cacheObj, null, 2) + '\n', 'utf8');
  } catch {
    // Fail-open on cache write error.
  }
}

function truncateUtf8(str, maxBytes) {
  const buf = Buffer.from(String(str || ''), 'utf8');
  if (buf.length <= maxBytes) return String(str || '');
  let sliced = buf.subarray(0, Math.max(0, maxBytes)).toString('utf8');
  while (Buffer.byteLength(sliced, 'utf8') > maxBytes) {
    sliced = sliced.slice(0, -1);
  }
  return sliced.replace(/\uFFFD+$/g, '');
}

function collectWorkspaceBlackboardInjection(stdinObj, homeDir) {
  if (!stdinObj || process.env.LZH_HUB_BLACKBOARD_HOOK === '0') return '';
  const wsList = [];
  if (Array.isArray(stdinObj.workspacePaths)) {
    for (const w of stdinObj.workspacePaths) {
      if (typeof w === 'string' && w.trim()) wsList.push(w);
    }
  }
  if (typeof stdinObj.cwd === 'string' && stdinObj.cwd.trim()) {
    wsList.push(stdinObj.cwd);
  }
  if (wsList.length === 0) return '';

  const vaultRoot = resolveVaultRoot(homeDir);
  if (!vaultRoot) return '';
  const bbRoot = path.join(vaultRoot, 'subcards', 'project-blackboard');
  const routesPath = path.join(bbRoot, 'methods', 'project_routes.json');
  if (!fs.existsSync(routesPath)) return '';

  let routesData = null;
  try {
    routesData = JSON.parse(fs.readFileSync(routesPath, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return '';
  }
  const projects = Array.isArray(routesData?.projects) ? routesData.projects : [];
  if (projects.length === 0) return '';

  const convId = String(stdinObj.conversationId || stdinObj.session_id || stdinObj.conversation_id || '').trim();
  const cachePath = path.join(homeDir, 'bb-session-cache.json');
  const cache = readSessionCache(cachePath);
  const prevRec = convId && cache.sessions[convId] ? cache.sessions[convId] : null;
  const alreadyInjected = new Set(Array.isArray(prevRec?.injected) ? prevRec.injected : []);

  const matched = [];
  for (const proj of projects) {
    const slot = proj?.slot;
    if (typeof slot !== 'string' || !/^[a-z0-9][a-z0-9_-]{1,31}$/.test(slot)) continue;
    if (alreadyInjected.has(slot)) continue;
    const projPaths = Array.isArray(proj?.workspace_paths) ? proj.workspace_paths : [];
    const hit = wsList.some((ws) => {
      const nWs = normalizePathStr(ws);
      return nWs && projPaths.some((rp) => {
        const nRp = normalizePathStr(rp);
        return nRp && (nWs === nRp || nWs.startsWith(nRp + '/'));
      });
    });
    if (hit) matched.push(proj);
    if (matched.length >= MAX_PROJECTS_PER_TURN) break;
  }
  if (matched.length === 0) return '';

  const blocks = [];
  const injectedNow = [];
  let usedBytes = 0;
  for (const proj of matched) {
    const activePath = path.join(bbRoot, 'state', proj.slot, 'ACTIVE.md');
    if (!fs.existsSync(activePath)) continue;
    const rawActive = fs.readFileSync(activePath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!rawActive) continue;
    const clipped = truncateUtf8(rawActive, MAX_ACTIVE_BYTES);
    const label = proj.display_name ? `${proj.slot} (${proj.display_name})` : proj.slot;
    const block = `[LZH-hub 项目黑板(${label}) | 通道A目录直注]\n${clipped}`;
    const remaining = MAX_TOTAL_INJECT_BYTES - usedBytes - (blocks.length > 0 ? 2 : 0);
    if (remaining <= 64) break;
    const fitted = Buffer.byteLength(block, 'utf8') > remaining ? truncateUtf8(block, remaining) : block;
    blocks.push(fitted);
    usedBytes += Buffer.byteLength(fitted, 'utf8') + (blocks.length > 1 ? 2 : 0);
    injectedNow.push(proj.slot);
  }
  if (blocks.length === 0) return '';

  if (convId) {
    for (const s of injectedNow) alreadyInjected.add(s);
    cache.sessions[convId] = {
      injected: [...alreadyInjected],
      updated_at: new Date().toISOString(),
    };
    writeSessionCache(cachePath, cache);
  }
  return truncateUtf8(blocks.join('\n\n'), MAX_TOTAL_INJECT_BYTES);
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
  const messages = [];

  if (state.onboarded !== true && !snoozed && !hasHostPromptConfigured(protocol)) {
    messages.push(
      '[LZH-hub 0.0.3 首次开箱] 尚未完成宿主系统提示词适配引导，可打开 LZH-hub 迎宾面板或调用 card_manage(action="prompt_onboarding_status") 查看 Diff 与原路径双冷备方案。'
    );
  } else if (!snoozed && (state.pending_evolution_notice === true || process.env.LZH_HUB_EVOLUTION_READY === '1')) {
    messages.push(
      '[LZH-hub 慢演进轻提醒] 第二副卡 prompt-engine 已有满足 4 锁门控的提示词微调提案，空闲时可调用 card_manage(action="prompt_evolution_check") 审阅。'
    );
  }

  const bbMsg = collectWorkspaceBlackboardInjection(stdinObj, home);
  if (bbMsg) {
    messages.push(bbMsg);
  }

  if (messages.length > 0) {
    process.stdout.write(formatHookOutput(messages.join('\n\n'), protocol));
    return;
  }

  process.stdout.write('{}');
}

run().catch(() => {
  process.stdout.write('{}');
});

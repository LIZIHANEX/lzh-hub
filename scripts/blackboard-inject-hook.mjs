#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 PreInvocation / UserPromptSubmit Blackboard Auto-Inject Hook
 * Channel B: keyword first-hit injection with per-session dedup, zero timers, <100ms, fail-open.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_ACTIVE_BYTES = 2000;
const MAX_TOTAL_INJECT_BYTES = 3500;
const MAX_CACHE_SESSIONS = 50;
const MAX_PROJECTS_PER_TURN = 2;

function readStdinSafe(timeoutMs = 12) {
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
    // Fail-open on malformed JSON.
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
        typeof stdinObj.lastUserInput === 'string' ||
        Array.isArray(stdinObj.workspacePaths) ||
        typeof stdinObj.transcriptPath === 'string' ||
        typeof stdinObj.artifactDirectoryPath === 'string' ||
        typeof stdinObj.hookEventName === 'string')
  );
  const hasClaudeFields = Boolean(
    stdinObj &&
      (typeof stdinObj.hook_event_name === 'string' ||
        typeof stdinObj.prompt === 'string' ||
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
        hookEventName: 'UserPromptSubmit',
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

function expandHome(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function getHomeDir() {
  return process.env.LZH_HUB_HOME
    ? path.resolve(expandHome(process.env.LZH_HUB_HOME))
    : path.join(os.homedir(), '.lzh-hub');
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

function isSafeSlot(slot) {
  return typeof slot === 'string' && /^[a-z0-9][a-z0-9_-]{1,31}$/.test(slot);
}

function matchKeywords(userInputLower, keywords) {
  if (!Array.isArray(keywords)) return false;
  for (const kw of keywords) {
    const k = String(kw || '').trim().toLowerCase();
    if (!k) continue;
    if (userInputLower.includes(k)) return true;
  }
  return false;
}

function matchWorkspace(wsList, projectPaths) {
  if (!Array.isArray(projectPaths) || projectPaths.length === 0 || wsList.length === 0) return false;
  for (const ws of wsList) {
    const nWs = normalizePathStr(ws);
    if (!nWs) continue;
    for (const rp of projectPaths) {
      const nRp = normalizePathStr(rp);
      if (nRp && (nWs === nRp || nWs.startsWith(nRp + '/'))) return true;
    }
  }
  return false;
}

async function run() {
  if (process.env.LZH_HUB_BLACKBOARD_HOOK === '0') {
    process.stdout.write('{}');
    return;
  }

  const stdinRaw = await readStdinSafe(12);
  const stdinObj = parseStdinObject(stdinRaw);
  if (!stdinObj) {
    process.stdout.write('{}');
    return;
  }

  const protocol = detectHookProtocol(stdinObj);
  const userInput = String(stdinObj.lastUserInput ?? stdinObj.prompt ?? '').trim();
  if (!userInput) {
    process.stdout.write('{}');
    return;
  }

  const homeDir = getHomeDir();
  const vaultRoot = resolveVaultRoot(homeDir);
  if (!vaultRoot) {
    process.stdout.write('{}');
    return;
  }

  const bbRoot = path.join(vaultRoot, 'subcards', 'project-blackboard');
  const routesPath = path.join(bbRoot, 'methods', 'project_routes.json');
  if (!fs.existsSync(routesPath)) {
    process.stdout.write('{}');
    return;
  }

  const routesData = JSON.parse(fs.readFileSync(routesPath, 'utf8').replace(/^\uFEFF/, ''));
  const projects = Array.isArray(routesData?.projects) ? routesData.projects : [];
  if (projects.length === 0) {
    process.stdout.write('{}');
    return;
  }

  const convId = String(stdinObj.conversationId || stdinObj.session_id || stdinObj.conversation_id || '').trim();
  const inputHash = crypto.createHash('sha256').update(userInput).digest('hex').slice(0, 16);
  const cachePath = path.join(homeDir, 'bb-session-cache.json');
  const cache = readSessionCache(cachePath);
  const prevRec = convId && cache.sessions[convId] ? cache.sessions[convId] : null;
  if (convId && prevRec && prevRec.last_input_hash === inputHash) {
    process.stdout.write('{}');
    return;
  }
  const alreadyInjected = new Set(Array.isArray(prevRec?.injected) ? prevRec.injected : []);

  const userLower = userInput.toLowerCase();
  const forceRefresh = /刷新黑板|重读黑板/.test(userInput);

  let matched = projects.filter((p) => isSafeSlot(p?.slot) && matchKeywords(userLower, p?.keywords));
  if (forceRefresh && matched.length === 0) {
    const wsList = [];
    if (Array.isArray(stdinObj.workspacePaths)) wsList.push(...stdinObj.workspacePaths);
    if (typeof stdinObj.cwd === 'string' && stdinObj.cwd.trim()) wsList.push(stdinObj.cwd);
    const byWs = projects.filter((p) => isSafeSlot(p?.slot) && matchWorkspace(wsList, p?.workspace_paths));
    if (byWs.length > 0) {
      matched = byWs;
    } else if (alreadyInjected.size > 0) {
      matched = projects.filter((p) => isSafeSlot(p?.slot) && alreadyInjected.has(p.slot));
    }
  }

  const candidates = matched
    .filter((p) => forceRefresh || !alreadyInjected.has(p.slot))
    .slice(0, MAX_PROJECTS_PER_TURN);

  if (candidates.length === 0) {
    if (convId && prevRec && prevRec.last_input_hash !== inputHash) {
      cache.sessions[convId] = {
        ...prevRec,
        injected: [...alreadyInjected],
        last_input_hash: inputHash,
        updated_at: new Date().toISOString(),
      };
      writeSessionCache(cachePath, cache);
    }
    process.stdout.write('{}');
    return;
  }

  const blocks = [];
  const injectedNow = [];
  let usedBytes = 0;

  for (const proj of candidates) {
    const activePath = path.join(bbRoot, 'state', proj.slot, 'ACTIVE.md');
    if (!fs.existsSync(activePath)) continue;
    const rawActive = fs.readFileSync(activePath, 'utf8').replace(/^\uFEFF/, '').trim();
    if (!rawActive) continue;
    const clippedActive = truncateUtf8(rawActive, MAX_ACTIVE_BYTES);
    const label = proj.display_name ? `${proj.slot} (${proj.display_name})` : proj.slot;
    const header = `[LZH-hub 项目黑板(${label}) | 通道B] `;
    const block = `${header}\n${clippedActive}`;
    const remaining = MAX_TOTAL_INJECT_BYTES - usedBytes - (blocks.length > 0 ? 2 : 0);
    if (remaining <= 64) break;
    const fitted = Buffer.byteLength(block, 'utf8') > remaining ? truncateUtf8(block, remaining) : block;
    blocks.push(fitted);
    usedBytes += Buffer.byteLength(fitted, 'utf8') + (blocks.length > 1 ? 2 : 0);
    injectedNow.push(proj.slot);
  }

  if (blocks.length === 0) {
    if (convId && prevRec && prevRec.last_input_hash !== inputHash) {
      cache.sessions[convId] = {
        ...prevRec,
        injected: [...alreadyInjected],
        last_input_hash: inputHash,
        updated_at: new Date().toISOString(),
      };
      writeSessionCache(cachePath, cache);
    }
    process.stdout.write('{}');
    return;
  }

  if (convId) {
    for (const slot of injectedNow) alreadyInjected.add(slot);
    cache.sessions[convId] = {
      injected: [...alreadyInjected],
      last_input_hash: inputHash,
      updated_at: new Date().toISOString(),
    };
    writeSessionCache(cachePath, cache);
  }

  const finalMsg = truncateUtf8(blocks.join('\n\n'), MAX_TOTAL_INJECT_BYTES);
  process.stdout.write(formatHookOutput(finalMsg, protocol));
}

run().catch(() => {
  process.stdout.write('{}');
});

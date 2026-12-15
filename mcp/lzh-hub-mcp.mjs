#!/usr/bin/env node
/**
 * LZH-hub built-in zero-dependency stdio MCP server (JSON-RPC 2.0, Node ESM).
 * Version: 0.0.3 | Zero background timers | Strict vault root sandbox.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

let ccrEngine = null;
try {
  ccrEngine = await import('./ccr-engine.mjs');
} catch {
  // Single-file fallback when minimal mount probes omit sibling ccr-engine.mjs.
}
const compressAndCache = (...args) => {
  if (!ccrEngine) throw new Error('CCR_ENGINE_MISSING: sibling mcp/ccr-engine.mjs is required');
  return ccrEngine.compressAndCache(...args);
};
const extractMarkdownSkeleton = (...args) => {
  if (!ccrEngine) throw new Error('CCR_ENGINE_MISSING: sibling mcp/ccr-engine.mjs is required');
  return ccrEngine.extractMarkdownSkeleton(...args);
};
const getCcrCacheStats = (...args) =>
  ccrEngine ? ccrEngine.getCcrCacheStats(...args) : { dir: '~/.lzh-hub/ccr-cache', exists: false, files_count: 0, entries_count: 0, total_bytes: 0 };
const readCcrEntry = (...args) => {
  if (!ccrEngine) throw new Error('CCR_ENGINE_MISSING: sibling mcp/ccr-engine.mjs is required');
  return ccrEngine.readCcrEntry(...args);
};

let harmonyBridge = null;
try {
  harmonyBridge = await import('./harmony-bridge.mjs');
} catch {
  // Single-file fallback when minimal mount probes omit sibling harmony-bridge.mjs.
}

const execFileAsync = promisify(execFile);

export const PLAYER_VERSION = '0.0.3';
const SERVER_NAME = 'lzh-hub-mcp';
const SUPPORTED_PROTOCOL = '2024-11-05';

const TIMELINE_TYPES = new Set([
  '新判断',
  '口径变更',
  '雷区',
  '纠正',
  '架构决定',
  '卡住',
  '沉淀',
  '进化',
]);

const INVISIBLE_UNICODE_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u{E0000}-\u{E007F}]/gu;

function stripInvisibleUnicode(input) {
  const raw = String(input ?? '');
  let count = 0;
  const text = raw.replace(INVISIBLE_UNICODE_RE, () => {
    count += 1;
    return '';
  });
  return { text, count };
}

function countInvisibleUnicode(input) {
  const m = String(input ?? '').match(INVISIBLE_UNICODE_RE);
  return m ? m.length : 0;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function getPluginRoot() {
  if (process.env.LZH_HUB_PLUGIN_ROOT) {
    return path.resolve(process.env.LZH_HUB_PLUGIN_ROOT);
  }
  return path.resolve(__dirname, '..');
}

function expandHome(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function readJsonFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw);
}

function writeUtf8NoBom(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function assertWithinRoot(rootDir, targetPath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const cmpRoot = normalizeForCompare(resolvedRoot);
  const cmpTarget = normalizeForCompare(resolvedTarget);
  const rootPrefix = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep;
  if (cmpTarget !== cmpRoot && !cmpTarget.startsWith(rootPrefix)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: target escapes root (${resolvedRoot})`);
  }
  return resolvedTarget;
}

export function assertSafeSegment(value, fieldName) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`INVALID_${fieldName.toUpperCase()}: must be non-empty string`);
  }
  const trimmed = value.trim();
  if (
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes(':') ||
    trimmed.includes('\0')
  ) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: unsafe ${fieldName} "${value}"`);
  }
  return trimmed;
}

export function assertSafeRelativePath(relPath) {
  if (typeof relPath !== 'string' || !relPath.trim()) {
    throw new Error('INVALID_RELATIVE_PATH: must be non-empty string');
  }
  if (path.isAbsolute(relPath) || relPath.includes('\0') || /^[a-zA-Z]:/.test(relPath)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: absolute path rejected "${relPath}"`);
  }
  const segments = relPath.split(/[\\/]+/);
  if (segments.some((s) => s === '..')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: parent traversal rejected "${relPath}"`);
  }
  return relPath.replace(/\\/g, '/');
}

export function resolveStarterDir(pluginRoot) {
  const primary = path.join(pluginRoot, 'defaults', 'starter-disc');
  if (fs.existsSync(path.join(primary, 'card.json'))) return primary;
  const assetsFallback = path.join(pluginRoot, 'skills', 'lzh-hub', 'assets', 'starter-disc');
  if (fs.existsSync(path.join(assetsFallback, 'card.json'))) return assetsFallback;
  return primary;
}

export function resolveTemplateDir(pluginRoot, templateName) {
  const safeName = assertSafeSegment(templateName, 'template_name');
  const primary = path.join(pluginRoot, 'templates', safeName);
  if (fs.existsSync(primary) && fs.statSync(primary).isDirectory()) return primary;
  const assetsFallback = path.join(pluginRoot, 'skills', 'lzh-hub', 'assets', safeName);
  if (fs.existsSync(assetsFallback) && fs.statSync(assetsFallback).isDirectory()) return assetsFallback;
  return primary;
}

export function resolveMountPath(pluginRoot) {
  if (process.env.LZH_HUB_MOUNT_PATH !== undefined && String(process.env.LZH_HUB_MOUNT_PATH).trim() !== '') {
    return path.resolve(expandHome(String(process.env.LZH_HUB_MOUNT_PATH).trim()));
  }
  const pluginMount = path.join(pluginRoot, 'mount.json');
  if (fs.existsSync(pluginMount)) return pluginMount;
  const sharedMount = path.join(os.homedir(), '.lzh-hub', 'mount.json');
  if (fs.existsSync(sharedMount)) return sharedMount;
  return pluginMount;
}

export function assertNotStarterTarget(pluginRoot, targetPath, cardId = '') {
  const starterDirs = [
    path.join(pluginRoot, 'defaults', 'starter-disc'),
    path.join(pluginRoot, 'skills', 'lzh-hub', 'assets', 'starter-disc'),
  ];
  if (cardId && cardId.trim() === 'starter-disc') {
    throw new Error('READONLY_STARTER_LOCK: cannot write to built-in readonly starter-disc');
  }
  if (targetPath) {
    const cmpTarget = normalizeForCompare(targetPath);
    for (const starterDir of starterDirs) {
      const cmpStarter = normalizeForCompare(starterDir);
      const prefix = cmpStarter.endsWith(path.sep) ? cmpStarter : cmpStarter + path.sep;
      if (cmpTarget === cmpStarter || cmpTarget.startsWith(prefix)) {
        throw new Error('READONLY_STARTER_LOCK: target falls inside readonly starter-disc');
      }
    }
  }
}

function stripHashesAndGenericUuidsForNumericPii(text) {
  return String(text ?? '')
    .replace(/(?<![A-Za-z0-9_])(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})(?![A-Za-z0-9_])/g, ' [HEX_HASH] ')
    .replace(/(?<![A-Za-z0-9_])[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}(?![A-Za-z0-9_])/gi, ' [UUID] ');
}

const PRIVACY_SCAN_RULES = [
  { name: 'github_token', re: /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { name: 'api_sk_token', re: /(?<![A-Za-z0-9])sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/ },
  { name: 'aws_access_key', re: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}\b/ },
  { name: 'private_key_block', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  {
    name: 'explicit_secret_assignment',
    re: /(?:api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|auth[_-]?token|密钥|秘钥|令牌|密码|口令)\s*[:=：]\s*(?!YOUR_[A-Z0-9_]+|os\.getenv|args\.[a-z_]+|Optional\[)[A-Za-z0-9_\-./+]{8,}/i,
  },
  {
    name: 'cn_id_card',
    re: /(?<![A-Za-z0-9_])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![A-Za-z0-9_])/,
    useNumericSrc: true,
  },
  {
    name: 'cn_mobile',
    re: /(?<![A-Za-z0-9_])(?:\+?86[-\s]?)?1[3-9]\d{9}(?![A-Za-z0-9_])/,
    useNumericSrc: true,
  },
  {
    name: 'explicit_personal_pii',
    re: /(?:身份证号?|护照号|家庭住址|门牌号|学号|家人姓名|父母姓名)\s*[:=：]\s*\S+/,
  },
  {
    name: 'hw_uuid_or_guid',
    re: /(?:ProductUUID|MachineGuid)\s*[:=：]\s*[`']?(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{8,64}[`']?|(?<![A-Za-z0-9_])[`']?[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}[`']?\s*[（(][^）)\n]{0,20}(?:ProductUUID|MachineGuid|UUID)[^）)\n]{0,20}[）)]/i,
  },
  {
    name: 'hw_serial_number',
    re: /(?:BIOS\s*Serial|BIOSSerial|IdentifyingNumber|主板序列号|硬盘序列号|Disk\s*\d*\s*序列号|OS\s*序列号|OSSerial|机器识别号)(?:[（(][^）)\n]{0,40}[）)])?\s*[:=：]\s*[`']?[A-Za-z0-9._-]{6,64}[`']?|BIOS(?:\/机器识别号)?(?:[（(][^）)\n]{0,40}[）)])\s*[:=：]\s*[`']?[A-Za-z0-9._-]{6,64}[`']?|(?:(?:BIOS|主板|硬盘|磁盘|OS|系统|产品|设备|Product|Motherboard|Disk|Drive)[^\n:：]{0,12})?序列号\s*[:=：\s]\s*[`']?(?=[A-Za-z0-9._-]*\d)[A-Za-z0-9._-]{6,64}[`']?|(?<![A-Za-z0-9_])[`']?(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{8,32}[`']?\s*[（(][^）)\n]{0,24}(?:BIOS|机器识别号|主板|序列号|OSSerial|IdentifyingNumber)[^）)\n]{0,20}[）)]|(?<![A-Za-z0-9_])\d{5}-\d{5}-\d{5}-[A-Za-z0-9]{5}(?![A-Za-z0-9_])|(?<![A-Za-z0-9_])(?:[0-9A-Fa-f]{4}_){3,7}[0-9A-Fa-f]{4}\.?(?![A-Za-z0-9_])/i,
  },
  {
    name: 'network_mac_address',
    re: /(?<![A-Za-z0-9_:-])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![A-Za-z0-9_:-])/,
  },
  {
    name: 'tencent_cos_bucket',
    re: /(?<![A-Za-z0-9_])(?:[A-Za-z0-9_]+-)?1313\d{6}(?![A-Za-z0-9_])/,
  },
  {
    name: 'credential_filename',
    re: /(?<![A-Za-z0-9_])(?:SecretKey\.csv|\.sediment-cos\.env|新建子用户信息\.csv|官方key\.txt|咸鱼key\.txt|阿里云百炼免费api\.csv|[A-Za-z0-9_.-]*secret[_-]?key\.(?:csv|env|txt)|\.[A-Za-z0-9_-]*cos\.env)(?![A-Za-z0-9_])/i,
  },
];

export function scanPrivacyAndSecrets(text) {
  const src = String(text ?? '');
  const numericPiiSrc = stripHashesAndGenericUuidsForNumericPii(src);
  const hits = [];
  for (const rule of PRIVACY_SCAN_RULES) {
    if (rule.re.test(rule.useNumericSrc ? numericPiiSrc : src)) {
      hits.push(rule.name);
    }
  }
  return hits;
}

export function compareSemver(a, b) {
  const pa = String(a || '').trim().split('.').map((n) => Number.parseInt(n, 10));
  const pb = String(b || '').trim().split('.').map((n) => Number.parseInt(n, 10));
  if (pa.length !== 3 || pb.length !== 3 || pa.some(Number.isNaN) || pb.some(Number.isNaN)) {
    return null;
  }
  for (let i = 0; i < 3; i += 1) {
    if (pa[i] > pb[i]) return 1;
    if (pa[i] < pb[i]) return -1;
  }
  return 0;
}

export function isPlayerCompatible(minPlayerVersion, playerVersion = PLAYER_VERSION) {
  if (!minPlayerVersion) return true;
  const cmp = compareSemver(playerVersion, minPlayerVersion);
  return cmp !== null && cmp >= 0;
}

function getRuntimeContext() {
  const pluginRoot = getPluginRoot();
  const starterDir = resolveStarterDir(pluginRoot);
  const templatesDir = path.join(pluginRoot, 'templates');
  const mountPath = resolveMountPath(pluginRoot);
  let mount = {
    mode: 'local',
    local_vault_path: path.join(os.homedir(), '.lzh-hub'),
    default_home_vault_path: '~/.lzh-hub',
    github_repo: '',
    github_branch: 'main',
    sync_before_read: false,
    version: PLAYER_VERSION,
  };
  if (fs.existsSync(mountPath)) {
    try {
      const parsed = readJsonFile(mountPath);
      mount = { ...mount, ...parsed };
    } catch {
      // Keep safe defaults if mount.json is malformed.
    }
  }
  const vaultRoot = process.env.LZH_HUB_VAULT_ROOT
    ? path.resolve(expandHome(process.env.LZH_HUB_VAULT_ROOT))
    : path.resolve(expandHome(mount.local_vault_path || mount.default_home_vault_path || '~/.lzh-hub'));
  return { pluginRoot, starterDir, templatesDir, mountPath, mount, vaultRoot };
}

function formatNowLocal() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const y = d.getFullYear();
  const m = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hh = pad(d.getHours());
  const mm = pad(d.getMinutes());
  const ss = pad(d.getSeconds());
  return {
    date: `${y}-${m}-${day}`,
    dateTime: `${y}-${m}-${day} ${hh}:${mm}`,
    fileStamp: `${y}${m}${day}-${hh}${mm}`,
    idStamp: `${y}${m}${day}-${hh}${mm}${ss}`,
    iso: d.toISOString(),
  };
}

function readTimelineEntries(cardDir, limit = 5) {
  const timelineDir = path.join(cardDir, 'timeline');
  if (!fs.existsSync(timelineDir)) {
    return { totalActive: 0, latestFile: '无', entries: [] };
  }
  const files = fs
    .readdirSync(timelineDir)
    .filter((f) => {
      const lower = f.toLowerCase();
      return lower.endsWith('.md') && lower !== 'readme.md' && lower !== 'handoff.md';
    })
    .sort()
    .reverse();

  const rawItems = files.map((file) => {
    const fullPath = path.join(timelineDir, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    return { file, content };
  });

  const obsoleteFiles = new Set();
  for (const item of rawItems) {
    const match = item.content.match(/^作废旧条[：:]\s*(.+)$/m);
    if (match && match[1] && !match[1].trim().startsWith('无')) {
      const refText = match[1].trim();
      for (const candidate of files) {
        if (refText.includes(candidate)) {
          obsoleteFiles.add(candidate);
        }
      }
    }
  }

  const active = rawItems.filter((item) => {
    if (obsoleteFiles.has(item.file)) return false;
    const standingMatch = item.content.match(/^(?:立场|standing)[：:]\s*([A-Za-z_-]+)/im);
    if (standingMatch) {
      const st = standingMatch[1].trim().toLowerCase();
      if (st === 'superseded' || st === 'withdrawn') return false;
    }
    return true;
  });
  const recent = active.slice(0, limit);
  return {
    totalActive: active.length,
    latestFile: active.length > 0 ? active[0].file : '无',
    entries: recent,
  };
}

function trimUtf8Bytes(text, maxBytes) {
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) return text;
  let out = '';
  const suffix = '…';
  const limit = Math.max(0, maxBytes - Buffer.byteLength(suffix, 'utf8'));
  for (const ch of text) {
    const next = out + ch;
    if (Buffer.byteLength(next, 'utf8') > limit) break;
    out = next;
  }
  return out ? out + suffix : '';
}

function extractHandoffSummary(cardDir, maxBytes = 500) {
  const handoffPath = path.join(cardDir, 'timeline', 'HANDOFF.md');
  if (!fs.existsSync(handoffPath)) return '';
  const raw = fs.readFileSync(handoffPath, 'utf8').trim();
  if (!raw) return '';

  const sections = {};
  let current = '';
  for (const line of raw.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      current = heading[1].trim();
      sections[current] = [];
      continue;
    }
    const cleaned = line.replace(/^[-*]\s+/, '').trim();
    if (current && cleaned) {
      sections[current].push(cleaned);
    }
  }

  const stripMd = (s) => s.replace(/[`*]/g, '').replace(/__/g, '').replace(/\s+/g, ' ').trim();
  const pickFirst = (keyPrefix) => {
    const key = Object.keys(sections).find((k) => k.includes(keyPrefix));
    return key && sections[key].length > 0 ? stripMd(sections[key][0]) : '';
  };

  const goal = pickFirst('当前目标');
  const pitfalls = pickFirst('已踩死路');
  const nextStep = pickFirst('下一个 AI 接手第一步') || pickFirst('接手第一步');

  const items = [];
  if (goal) items.push({ key: 'goal', order: 0, prefix: '目标:', text: goal });
  if (pitfalls) items.push({ key: 'pitfalls', order: 1, prefix: '避坑:', text: pitfalls });
  if (nextStep) items.push({ key: 'next', order: 2, prefix: '下一步:', text: nextStep });

  if (items.length === 0) {
    const fallback = raw
      .split(/\r?\n/)
      .map((l) => stripMd(l))
      .filter(Boolean)
      .slice(0, 3)
      .join(' | ');
    return trimUtf8Bytes(fallback, maxBytes);
  }

  const sep = ' | ';
  const sepBytes = Buffer.byteLength(sep, 'utf8');
  const fullJoined = items.map((p) => `${p.prefix}${p.text}`).join(sep);
  if (Buffer.byteLength(fullJoined, 'utf8') <= maxBytes) {
    return fullJoined;
  }

  // Priority quota: next_step (highest, never truncate first) > pitfalls > goal.
  const priorityOrder = ['next', 'pitfalls', 'goal']
    .map((k) => items.find((it) => it.key === k))
    .filter(Boolean);

  const chosen = [];
  let remaining = maxBytes;
  for (const item of priorityOrder) {
    const fullPart = `${item.prefix}${item.text}`;
    const needSep = chosen.length > 0 ? sepBytes : 0;
    const fullBytes = Buffer.byteLength(fullPart, 'utf8');
    if (needSep + fullBytes <= remaining) {
      chosen.push({ order: item.order, rendered: fullPart });
      remaining -= needSep + fullBytes;
    } else {
      const prefixBytes = Buffer.byteLength(item.prefix, 'utf8');
      const bodyBudget = remaining - needSep - prefixBytes;
      // Preserve 下一步 even if tight; drop lower-priority items if <6 bytes remain for body.
      if (item.key === 'next' && remaining > 0) {
        const rendered =
          bodyBudget > 0 ? item.prefix + trimUtf8Bytes(item.text, bodyBudget) : trimUtf8Bytes(fullPart, remaining);
        if (rendered) chosen.push({ order: item.order, rendered });
        remaining = 0;
      }
      if (item.key === 'next') break;
    }
  }

  chosen.sort((a, b) => a.order - b.order);
  const out = chosen.map((c) => c.rendered).join(sep);
  return Buffer.byteLength(out, 'utf8') <= maxBytes ? out : trimUtf8Bytes(out, maxBytes);
}

function countStagingItems(vaultRoot) {
  const stagingDir = path.join(vaultRoot, 'staging');
  if (!fs.existsSync(stagingDir)) return 0;
  return fs
    .readdirSync(stagingDir)
    .filter((name) => {
      if (name.toLowerCase() === 'readme.md') return false;
      const full = path.join(stagingDir, name);
      return fs.statSync(full).isFile();
    }).length;
}

export function computeCardShortSha(cardDir) {
  const parts = [];
  const candidates = [
    'card.json',
    'profile/core.md',
    'profile/style_examples.md',
  ];
  for (const rel of candidates) {
    const posixRel = rel.replace(/\\/g, '/');
    const full = path.join(cardDir, ...posixRel.split('/'));
    if (fs.existsSync(full)) {
      parts.push(`${posixRel}:${fs.readFileSync(full, 'utf8')}`);
    }
  }
  return sha256Text(parts.join('\n---\n')).slice(0, 8);
}

export function evaluateCompliance(relativePath, content) {
  const violations = [];
  const norm = relativePath.replace(/\\/g, '/');
  if (norm.endsWith('.json')) {
    try {
      JSON.parse(content);
    } catch (err) {
      violations.push(`invalid_json: ${err.message}`);
    }
  }
  const secretHits = scanPrivacyAndSecrets(content);
  if (secretHits.length > 0) {
    violations.push(`privacy_or_secret_hit: ${secretHits.join(',')}`);
  }
  if (/\bA\/B\/C\b|字母选项|选字母|只报字母|A\/B\s*一项/.test(content)) {
    violations.push('letter_option_residue');
  }
  if (!norm.includes('/timeline/') && !norm.startsWith('timeline/')) {
    const nonObsoleteLines = content
      .split(/\r?\n/)
      .filter((line) => line.toLowerCase().includes('lzx-hub') && !line.includes('作废'));
    if (nonObsoleteLines.length > 0) {
      violations.push('obsolete_name_lzx_hub');
    }
  }
  if (norm.endsWith('profile/core.md')) {
    const numberedRules = content.split(/\r?\n/).filter((l) => /^\d+\.\s+/.test(l.trim())).length;
    if (numberedRules > 30) {
      violations.push(`core_budget_exceeded: ${numberedRules}>30`);
    }
  }
  if (norm.includes('/boxes/') && norm.endsWith('.md')) {
    const lines = content.split(/\r?\n/);
    if (lines.length > 200) {
      violations.push(`box_lines_exceeded: ${lines.length}>200`);
    }
    if (!content.includes('先做') || !content.includes('何时停') || !content.includes('何时换路')) {
      violations.push('missing_3line_priority_header');
    }
  }
  return { compliant: violations.length === 0, violations };
}

export function resolveConflict(ctx, { relative_path, incoming_content, source_label = 'remote' }) {
  const safeRel = assertSafeRelativePath(relative_path);
  const targetPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, safeRel));
  assertNotStarterTarget(ctx.pluginRoot, targetPath);

  const localContent = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8') : '';
  const incomingText = String(incoming_content ?? '');
  const localSha = sha256Text(localContent);
  const incomingSha = sha256Text(incomingText);
  const now = formatNowLocal();
  const conflictId = `${now.idStamp}_${sha256Text(safeRel + incomingSha).slice(0, 6)}`;
  const conflictDir = assertWithinRoot(
    ctx.vaultRoot,
    path.join(ctx.vaultRoot, 'archive', 'conflicts', conflictId)
  );
  fs.mkdirSync(conflictDir, { recursive: true });

  const localSnapPath = path.join(conflictDir, 'local_snapshot.bak');
  const incomingSnapPath = path.join(conflictDir, 'incoming_snapshot.bak');
  writeUtf8NoBom(localSnapPath, localContent);
  writeUtf8NoBom(incomingSnapPath, incomingText);

  const localEval = evaluateCompliance(safeRel, localContent);
  const incomingEval = evaluateCompliance(safeRel, incomingText);

  let winner = 'local';
  let loserRole = 'incoming';
  let reason = '';
  let stagedPath = null;

  if (localEval.compliant && !incomingEval.compliant) {
    winner = 'local';
    loserRole = 'incoming';
    reason = `确定性合规硬指标裁决：本地版全合规，入站版违规（${incomingEval.violations.join('; ')}），本地版胜出留岗。`;
  } else if (!localEval.compliant && incomingEval.compliant) {
    winner = 'incoming';
    loserRole = 'local';
    reason = `确定性合规硬指标裁决：入站版全合规，本地版违规（${localEval.violations.join('; ')}），入站版胜出写回。`;
    writeUtf8NoBom(targetPath, incomingText);
  } else if (localEval.compliant && incomingEval.compliant) {
    winner = 'tie_keep_local_stage_incoming';
    loserRole = 'incoming';
    reason = '双方均通过合规硬指标，按「平局保稳暂存」保留本地稳态版在岗，入站版暂存至 staging/ 待独立裁判或用户裁定。';
    const stageName = `conflict_${conflictId}_${path.basename(safeRel)}`;
    stagedPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'staging', stageName));
    writeUtf8NoBom(stagedPath, incomingText);
  } else {
    winner = 'both_noncompliant_keep_local';
    loserRole = 'incoming';
    reason = `双方均存在合规问题（local: ${localEval.violations.join('; ')} | incoming: ${incomingEval.violations.join('; ')}），保守留原版并归档备查。`;
  }

  const loserContent = loserRole === 'local' ? localContent : incomingText;
  const loserPath = path.join(conflictDir, 'loser.bak');
  writeUtf8NoBom(loserPath, loserContent);

  const meta = {
    conflict_id: conflictId,
    created_at: now.iso,
    relative_path: safeRel,
    source_label,
    winner,
    loser_role: loserRole,
    local_sha256: localSha,
    incoming_sha256: incomingSha,
    local_eval: localEval,
    incoming_eval: incomingEval,
    staged_path: stagedPath ? path.relative(ctx.vaultRoot, stagedPath).replace(/\\/g, '/') : null,
  };
  writeUtf8NoBom(path.join(conflictDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');

  const verdictLines = [
    `# 仲裁判词（${conflictId}）`,
    '',
    `- 时间：${now.dateTime}`,
    `- 冲突文件：\`${safeRel}\``,
    `- 入站来源：\`${source_label}\``,
    `- 本地快照 SHA-256：\`${localSha}\``,
    `- 入站快照 SHA-256：\`${incomingSha}\``,
    `- 本地合规判定：${localEval.compliant ? 'PASS' : 'FAIL (' + localEval.violations.join('; ') + ')'}`,
    `- 入站合规判定：${incomingEval.compliant ? 'PASS' : 'FAIL (' + incomingEval.violations.join('; ') + ')'}`,
    `- 最终裁决：\`${winner}\``,
    `- 裁决理由：${reason}`,
    `- 败者归档：\`archive/conflicts/${conflictId}/loser.bak\``,
    `- 一键恢复原版：调用 \`pull_latest({ "restore_conflict_id": "${conflictId}", "restore_target": "local" })\``,
    '',
  ];
  const verdictPath = path.join(conflictDir, 'verdict.md');
  writeUtf8NoBom(verdictPath, verdictLines.join('\n'));

  return {
    ok: true,
    action: 'conflict_resolved',
    conflict_id: conflictId,
    relative_path: safeRel,
    winner,
    loser_role: loserRole,
    reason,
    local_sha256: localSha,
    incoming_sha256: incomingSha,
    local_eval: localEval,
    incoming_eval: incomingEval,
    verdict_path: verdictPath,
    loser_path: loserPath,
    staged_path: stagedPath,
  };
}

export function restoreConflict(ctx, { conflict_id, restore_target = 'local' }) {
  const safeId = assertSafeSegment(conflict_id, 'conflict_id');
  const conflictDir = assertWithinRoot(
    ctx.vaultRoot,
    path.join(ctx.vaultRoot, 'archive', 'conflicts', safeId)
  );
  const metaPath = path.join(conflictDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    throw new Error(`CONFLICT_NOT_FOUND: ${safeId}`);
  }
  const meta = readJsonFile(metaPath);
  const safeRel = assertSafeRelativePath(meta.relative_path);
  const targetPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, safeRel));
  assertNotStarterTarget(ctx.pluginRoot, targetPath);

  let snapFile = 'local_snapshot.bak';
  let expectedSha = meta.local_sha256;
  if (restore_target === 'incoming') {
    snapFile = 'incoming_snapshot.bak';
    expectedSha = meta.incoming_sha256;
  } else if (restore_target === 'loser') {
    snapFile = 'loser.bak';
    expectedSha = meta.loser_role === 'local' ? meta.local_sha256 : meta.incoming_sha256;
  }

  const snapPath = path.join(conflictDir, snapFile);
  if (!fs.existsSync(snapPath)) {
    throw new Error(`SNAPSHOT_NOT_FOUND: ${snapFile}`);
  }
  const snapContent = fs.readFileSync(snapPath, 'utf8');
  writeUtf8NoBom(targetPath, snapContent);
  const readback = fs.readFileSync(targetPath, 'utf8');
  const restoredSha = sha256Text(readback);

  const verdictPath = path.join(conflictDir, 'verdict.md');
  if (fs.existsSync(verdictPath)) {
    const now = formatNowLocal();
    const note = `\n- 人工恢复记录（${now.dateTime}）：已恢复 \`${restore_target}\` 快照，SHA-256=\`${restoredSha}\`（与快照一致=${restoredSha === expectedSha}），建议追加纠正日记反哺校准活尺子。\n`;
    fs.appendFileSync(verdictPath, note, 'utf8');
  }

  return {
    ok: true,
    action: 'conflict_restored',
    conflict_id: safeId,
    restore_target,
    relative_path: safeRel,
    expected_sha256: expectedSha,
    restored_sha256: restoredSha,
    sha256_match: restoredSha === expectedSha,
  };
}

function isNotFoundError(err) {
  const text = `${err?.stderr || ''}\n${err?.stdout || ''}\n${err?.message || ''}`;
  return /\b404\b|Not Found/i.test(text);
}

function getConfiguredGithubToken() {
  return (
    String(process.env.LZH_HUB_GITHUB_TOKEN || '').trim() ||
    String(process.env.GITHUB_TOKEN || '').trim()
  );
}

function redactTokenFromText(text, token) {
  let out = String(text || '');
  const candidates = [
    token,
    String(process.env.LZH_HUB_GITHUB_TOKEN || '').trim(),
    String(process.env.GITHUB_TOKEN || '').trim(),
  ].filter(Boolean);
  for (const tok of candidates) {
    out = out.split(tok).join('[REDACTED_TOKEN]');
  }
  out = out.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9_]{12,}\b/g, '[REDACTED_TOKEN]');
  out = out.replace(/\bgithub_pat_[A-Za-z0-9_]{16,}\b/g, '[REDACTED_TOKEN]');
  return out;
}

function isGhUnavailableError(err) {
  const code = String(err?.code || '');
  const text = `${code} ${err?.stderr || ''} ${err?.stdout || ''} ${err?.message || ''}`;
  return (
    code === 'ENOENT' ||
    code === 'EACCES' ||
    /not logged into|gh auth login|ENOENT|is not recognized|command not found/i.test(text)
  );
}

function assertSafeGithubRepo(repo) {
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(repo)) {
    throw new Error(`INVALID_GITHUB_REPO: "${repo}" must be owner/repo`);
  }
  return repo;
}

function execGhWithStdin(args, jsonPayload) {
  return new Promise((resolve, reject) => {
    const child = spawn('gh', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('GH_TIMEOUT: gh command timed out'));
    }, 20000);
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    child.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stdout, stderr });
      } else {
        const err = new Error(stderr.trim() || `gh exited with code ${code}`);
        err.code = code;
        err.stderr = stderr;
        err.stdout = stdout;
        reject(err);
      }
    });
    child.stdin.write(JSON.stringify(jsonPayload));
    child.stdin.end();
  });
}

function gitBlobSha1(content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content ?? ''), 'utf8');
  return crypto
    .createHash('sha1')
    .update(Buffer.from(`blob ${buf.length}\0`, 'utf8'))
    .update(buf)
    .digest('hex');
}

function createFetchRemoteProvider(repo, branch) {
  assertSafeGithubRepo(repo);
  const rawBase = String(process.env.LZH_HUB_GITHUB_API_BASE || 'https://api.github.com').trim();
  const apiBase = rawBase.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(apiBase)) {
    throw new Error('INVALID_API_BASE: LZH_HUB_GITHUB_API_BASE must start with http:// or https://');
  }
  const token = getConfiguredGithubToken();
  const authHeaderPresent = Boolean(token);
  const encodeRepoPath = (relPath) =>
    assertSafeRelativePath(relPath)
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');

  async function apiRequestJson(endpointPath, { method = 'GET', body = null, allowNotFound = false } = {}) {
    const url = `${apiBase}${endpointPath}`;
    const headers = {
      Accept: 'application/vnd.github+json',
      'User-Agent': `lzh-hub-mcp/${PLAYER_VERSION}`,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    if (body !== null) {
      headers['Content-Type'] = 'application/json';
    }
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15000),
      });
      if (allowNotFound && res.status === 404) {
        return { notFound: true, status: 404, data: null };
      }
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        let detail = '';
        try {
          const parsedErr = JSON.parse(errBody);
          if (parsedErr?.message) detail = `: ${parsedErr.message}`;
        } catch {
          // ignore non-json error body
        }
        let diagSuffix = '';
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          const hint = authHeaderPresent
            ? '令牌已传但缺该仓 Contents 权限或分支路径有误'
            : '宿主未重载 mcp.json 或未注入令牌，请彻底重启宿主并检查 LZH_HUB_GITHUB_TOKEN';
          diagSuffix = ` | auth_header_present=${authHeaderPresent} | hint=${hint}`;
        }
        const err = new Error(
          redactTokenFromText(
            `GitHub REST ${res.status} ${res.statusText || 'Error'}${detail}${diagSuffix}`,
            token
          )
        );
        err.status = res.status;
        err.isConflict = res.status === 409 || res.status === 422;
        err.authHeaderPresent = authHeaderPresent;
        throw err;
      }
      const data = await res.json();
      return { notFound: false, status: res.status, data };
    } catch (err) {
      const wrapped = new Error(redactTokenFromText(err?.message || String(err), token));
      if (typeof err?.status === 'number') wrapped.status = err.status;
      if (typeof err?.isConflict === 'boolean') wrapped.isConflict = err.isConflict;
      wrapped.authHeaderPresent =
        typeof err?.authHeaderPresent === 'boolean' ? err.authHeaderPresent : authHeaderPresent;
      throw wrapped;
    }
  }

  return {
    isMock: false,
    transport: 'fetch',
    authHeaderPresent,
    async getHeadSha() {
      const res = await apiRequestJson(`/repos/${repo}/commits/${encodeURIComponent(branch)}`);
      const sha = String(res.data?.sha || '').trim();
      if (!sha) throw new Error('GitHub REST response missing commit sha');
      return sha;
    },
    async getHeadShortSha() {
      return (await this.getHeadSha()).slice(0, 8);
    },
    async getFileMeta(relPath) {
      const encoded = encodeRepoPath(relPath);
      const res = await apiRequestJson(
        `/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`,
        { allowNotFound: true }
      );
      if (res.notFound) {
        return { exists: false, sha: null, content: null };
      }
      const parsed = res.data;
      let content = null;
      if (parsed && parsed.encoding === 'base64' && typeof parsed.content === 'string') {
        content = Buffer.from(parsed.content.replace(/\n/g, ''), 'base64').toString('utf8');
      } else if (typeof parsed?.content === 'string') {
        content = parsed.content;
      }
      return {
        exists: content !== null,
        sha: parsed?.sha ? String(parsed.sha) : null,
        content,
      };
    },
    async readFileText(relPath) {
      const meta = await this.getFileMeta(relPath);
      return { exists: meta.exists, content: meta.content };
    },
    async putFileText(relPath, content, { message, expectedSha = null } = {}) {
      const encoded = encodeRepoPath(relPath);
      const payload = {
        message: message || `lzh-hub sync push: ${relPath}`,
        content: Buffer.from(String(content ?? ''), 'utf8').toString('base64'),
        branch,
      };
      if (expectedSha) payload.sha = expectedSha;
      const res = await apiRequestJson(`/repos/${repo}/contents/${encoded}`, {
        method: 'PUT',
        body: payload,
      });
      return {
        ok: true,
        commit_sha: String(res.data?.commit?.sha || '').slice(0, 8),
        content_sha: String(res.data?.content?.sha || ''),
      };
    },
    async listDir(relPath) {
      const encoded = encodeRepoPath(relPath);
      const res = await apiRequestJson(
        `/repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`,
        { allowNotFound: true }
      );
      if (res.notFound || !Array.isArray(res.data)) {
        return [];
      }
      return res.data.map((item) => ({
        name: String(item.name || ''),
        type: item.type === 'dir' ? 'dir' : 'file',
      }));
    },
    async listTree() {
      const res = await apiRequestJson(
        `/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`
      );
      const tree = Array.isArray(res.data?.tree) ? res.data.tree : [];
      return tree
        .filter((item) => item && item.type === 'blob' && typeof item.path === 'string')
        .map((item) => ({
          path: item.path,
          sha: String(item.sha || ''),
          size: Number(item.size || 0),
        }));
    },
  };
}

function listCardPartitionFiles(cardDir, subDirRel) {
  const base = path.join(cardDir, ...subDirRel.split('/'));
  if (!fs.existsSync(base) || !fs.statSync(base).isDirectory()) return [];
  const out = [];
  function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile()) {
        out.push(path.relative(cardDir, full).replace(/\\/g, '/'));
      }
    }
  }
  walk(base);
  return out;
}

function detectSchemaStatus(versionStr) {
  const v = String(versionStr || '').trim();
  if (v.startsWith('0.0.3')) return 'v0.0.3_compatible';
  if (v.startsWith('0.0.2')) return 'v0.0.2_compatible';
  return 'v0.0.1_compatible';
}

function listSubcardFiles(dirPath, rootBase) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) return [];
  const out = [];
  (function walk(cur) {
    for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        out.push({
          rel: path.relative(rootBase, full).replace(/\\/g, '/'),
          bytes: fs.statSync(full).size,
        });
      }
    }
  })(dirPath);
  return out;
}

function readCardpackManifest(vaultRoot) {
  if (!vaultRoot) return null;
  const mp = path.join(vaultRoot, 'cardpack.manifest.json');
  if (!fs.existsSync(mp)) return null;
  try {
    return readJsonFile(mp);
  } catch {
    return null;
  }
}

function collectSubcardStats(vaultRoot, entry = {}) {
  const safeId = assertSafeSegment(entry.id || 'weapons-pack', 'subcard_id');
  const relPath = entry.path ? assertSafeRelativePath(entry.path) : `subcards/${safeId}`;
  const subDir = assertWithinRoot(vaultRoot, path.join(vaultRoot, ...relPath.split('/')));
  const manifestPath = path.join(subDir, 'subcard.json');
  const subManifest = fs.existsSync(manifestPath) ? readJsonFile(manifestPath) : {};

  const methodsDir = path.join(subDir, 'methods');
  const stateDir = path.join(subDir, 'state');
  const methodsFiles = listSubcardFiles(methodsDir, subDir);
  const stateFiles = listSubcardFiles(stateDir, subDir);
  const rootFiles = fs.existsSync(subDir)
    ? fs
        .readdirSync(subDir, { withFileTypes: true })
        .filter((e) => e.isFile())
        .map((e) => ({ rel: e.name, bytes: fs.statSync(path.join(subDir, e.name)).size }))
    : [];

  const methodsBytes = methodsFiles.reduce((a, b) => a + b.bytes, 0);
  const stateBytes = stateFiles.reduce((a, b) => a + b.bytes, 0);
  const totalBytes = methodsBytes + stateBytes + rootFiles.reduce((a, b) => a + b.bytes, 0);
  const budgetMb = Number(entry.size_budget_mb || subManifest.size_budget_mb || 2.5);

  const stateSlots = {};
  const stateEntries = [];
  if (fs.existsSync(stateDir) && fs.statSync(stateDir).isDirectory()) {
    for (const slotEntry of fs.readdirSync(stateDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!slotEntry.isDirectory() || slotEntry.name.startsWith('.')) continue;
      const slotDir = path.join(stateDir, slotEntry.name);
      const files = fs
        .readdirSync(slotDir, { withFileTypes: true })
        .filter((f) => f.isFile() && f.name.endsWith('.md') && f.name.toLowerCase() !== 'readme.md')
        .map((f) => f.name)
        .sort();
      stateSlots[slotEntry.name] = files.length;
      for (const fn of files) stateEntries.push(`state/${slotEntry.name}/${fn}`);
    }
  }

  const routerPath = path.join(methodsDir, 'router_15.md');
  const skillsDir = path.join(methodsDir, 'skills');
  const skillNames = fs.existsSync(skillsDir)
    ? fs
        .readdirSync(skillsDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
    : [];

  return {
    id: subManifest.id || safeId,
    name: subManifest.name || entry.name || safeId,
    version: subManifest.version || entry.version || PLAYER_VERSION,
    path: relPath,
    mutability: subManifest.mutability || entry.mutability || 'hybrid_methods_and_state',
    exists: fs.existsSync(subDir),
    total_bytes: totalBytes,
    total_mb: Number((totalBytes / (1024 * 1024)).toFixed(3)),
    size_budget_mb: budgetMb,
    within_budget: totalBytes < budgetMb * 1024 * 1024,
    methods: {
      files_count: methodsFiles.length,
      bytes: methodsBytes,
      has_router_15: fs.existsSync(routerPath),
      router_15_lines: fs.existsSync(routerPath) ? fs.readFileSync(routerPath, 'utf8').trimEnd().split(/\r?\n/).length : 0,
      has_tools_blueprint: fs.existsSync(path.join(methodsDir, 'tools_blueprint.json')),
      skills_count: skillNames.length,
      skills: skillNames,
    },
    state: {
      slots: stateSlots,
      entries_count: stateEntries.length,
      bytes: stateBytes,
      entries: stateEntries,
    },
    manifest: subManifest,
  };
}

function buildCardToc(cardDir, vaultRoot = null) {
  const worldDir = path.join(cardDir, 'world');
  const dossierDir = path.join(cardDir, 'dossier');
  const world = [];
  if (fs.existsSync(worldDir) && fs.statSync(worldDir).isDirectory()) {
    for (const entry of fs.readdirSync(worldDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'readme.md') continue;
      if (entry.isDirectory()) world.push(entry.name);
      else if (entry.isFile() && entry.name.endsWith('.md')) world.push(entry.name.slice(0, -3));
    }
  }
  const dossier = [];
  if (fs.existsSync(dossierDir) && fs.statSync(dossierDir).isDirectory()) {
    for (const entry of fs.readdirSync(dossierDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith('.') || entry.name.toLowerCase() === 'readme.md') continue;
      if (entry.isFile() && entry.name.endsWith('.md')) dossier.push(entry.name.slice(0, -3));
      else if (entry.isDirectory()) dossier.push(entry.name);
    }
  }
  let openIncidents = 0;
  const incPath = path.join(worldDir, 'incidents.md');
  if (fs.existsSync(incPath)) {
    const incText = fs.readFileSync(incPath, 'utf8');
    const secMatches = incText.match(/^###\s+.+$/gm) || [];
    if (secMatches.length > 0) {
      const sections = incText.split(/(?=^###\s+)/m).filter((s) => /^###\s+/.test(s));
      openIncidents = sections.filter((s) => !/已解决|CLOSED|resolved/i.test(s.split(/\r?\n/)[0] || '') && !/状态[：:]\s*(?:已解决|CLOSED)/i.test(s)).length;
    } else {
      const openBullets = incText.match(/^[-*]\s+\[\s*\]/gm) || [];
      openIncidents = openBullets.length;
    }
  }
  const toc = {
    world,
    dossier,
    open_incidents: openIncidents,
    has_index: fs.existsSync(path.join(cardDir, 'INDEX.md')),
  };
  if (vaultRoot) {
    const cpManifest = readCardpackManifest(vaultRoot);
    const subEntries = Array.isArray(cpManifest?.subcards) ? cpManifest.subcards : [];
    if (subEntries.length > 0) {
      toc.subcards = subEntries.map((s) => {
        const stats = collectSubcardStats(vaultRoot, s);
        return { id: stats.id, ver: stats.version, state: stats.state.entries_count };
      });
    }
    const router15Path = path.join(vaultRoot, 'subcards', 'weapons-pack', 'methods', 'router_15.md');
    if (fs.existsSync(router15Path)) {
      toc.skill_routes = {
        code: 'TDD+review',
        ui: '+ui-ux',
        plan: 'yuheng+egm',
        paper: 'write+cite+peer',
        kb: 'cold:kb',
        gate: 'cyber-lzh-gatekeeper',
        map: 'subcards/weapons-pack/methods/router_15.md',
      };
    }
  }
  return toc;
}

export function refreshCardIndex(cardDir) {
  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) return null;
  const manifest = readJsonFile(manifestPath);
  const cardId = manifest.card_id || path.basename(cardDir);
  if (cardId === 'starter-disc' || manifest.readonly === true) return null;

  const now = formatNowLocal();
  const profileFiles = listCardPartitionFiles(cardDir, 'profile');
  const boxFiles = listCardPartitionFiles(cardDir, 'boxes').filter((f) => !f.toLowerCase().endsWith('/readme.md'));
  const modelFiles = listCardPartitionFiles(cardDir, 'models');
  const evalFiles = listCardPartitionFiles(cardDir, 'evals');
  const worldFiles = listCardPartitionFiles(cardDir, 'world');
  const dossierFiles = listCardPartitionFiles(cardDir, 'dossier');
  const tlInfo = readTimelineEntries(cardDir, 5);

  const vaultRootGuess = path.resolve(cardDir, '..', '..');
  const cpPath = path.join(vaultRootGuess, 'cardpack.manifest.json');
  const cpManifest = fs.existsSync(cpPath) ? readJsonFile(cpPath) : null;
  const subList = Array.isArray(cpManifest?.subcards) ? cpManifest.subcards : [];
  const recallPath = path.join(cardDir, 'evals', 'recall_20.md');
  let recallCount = 0;
  if (fs.existsSync(recallPath)) {
    recallCount = parseRecall20Questions(fs.readFileSync(recallPath, 'utf8')).length;
  }
  const lines = [
    `# ${cardId} 全卡导航（INDEX，≤60 行）`,
    '',
    `- 版本：\`${manifest.version || PLAYER_VERSION}\`｜更新：${now.dateTime}｜7 分区：profile / timeline / boxes / models / evals / world / dossier`,
  ];
  if (cpManifest) {
    const subNames = subList.map((s) => `\`subcards/${s.id || s}\``).join(' & ') || '`subcards/weapons-pack`';
    lines.push(`- **随身卡包副卡（${subList.length || 1}张）**：\`cardpack.manifest.json\` → ${subNames}（\`methods/\` 只读版本化 · \`state/\` 10→20→30 活继承）`);
  }
  const evalsDisplay = [...modelFiles, ...evalFiles].map((f) =>
    f === 'evals/recall_20.md' && recallCount > 0 ? `\`${f}\`（${recallCount} 题）` : `\`${f}\``
  );
  lines.push(
    `- **profile/**：${profileFiles.map((f) => `\`${f}\``).join(' · ') || '无'}`,
    `- **boxes/**：${boxFiles.map((f) => `\`${f}\``).join(' · ') || '无'}`,
    `- **models/ & evals/**：${evalsDisplay.join(' · ') || '无'}`,
    `- **timeline/**：活跃 \`${tlInfo.totalActive}\` 条（最新 \`${tlInfo.latestFile}\`），交接单 \`timeline/HANDOFF.md\``
  );

  lines.push('', '## world/（工程与本机地图）');
  if (worldFiles.length === 0) {
    lines.push('- （暂无 world 模块）');
  } else {
    const byDomain = new Map();
    for (const wf of worldFiles) {
      const rel = wf.slice('world/'.length);
      const parts = rel.split('/');
      const key = parts.length > 1 ? `world/${parts[0]}/` : wf;
      if (!byDomain.has(key)) byDomain.set(key, []);
      byDomain.get(key).push(wf);
    }
    for (const [k, files] of byDomain.entries()) {
      if (files.length === 1 && files[0] === k) {
        const firstH = fs.readFileSync(path.join(cardDir, ...k.split('/')), 'utf8').split(/\r?\n/).find((l) => /^#\s+/.test(l)) || '';
        const titleNote = firstH ? ` — ${firstH.replace(/^#\s+/, '').slice(0, 36)}` : '';
        lines.push(`- \`${k}\`${titleNote}`);
      } else {
        lines.push(`- \`${k}\`：${files.map((f) => `\`${f.split('/').pop()}\``).join(' · ')}`);
      }
    }
  }

  lines.push('', '## dossier/（演化、编号与外库边界）');
  if (dossierFiles.length === 0) {
    lines.push('- （暂无 dossier 模块）');
  } else {
    for (const df of dossierFiles) {
      const firstH = fs.readFileSync(path.join(cardDir, ...df.split('/')), 'utf8').split(/\r?\n/).find((l) => /^#\s+/.test(l)) || '';
      const titleNote = firstH ? ` — ${firstH.replace(/^#\s+/, '').slice(0, 36)}` : '';
      lines.push(`- \`${df}\`${titleNote}`);
    }
  }

  // Compact fallback if a huge card exceeds 58 lines, preserving all world/ and dossier/ entities
  let finalLines = lines;
  if (finalLines.length > 58) {
    finalLines = [
      ...lines.slice(0, 7),
      '',
      `## world/（${worldFiles.length} 文件）`,
      `- ${worldFiles.map((f) => `\`${f}\``).join(' · ') || '无'}`,
      '',
      `## dossier/（${dossierFiles.length} 文件）`,
      `- ${dossierFiles.map((f) => `\`${f}\``).join(' · ') || '无'}`,
    ];
  }
  const content = finalLines.slice(0, 59).join('\n') + '\n';
  const indexPath = path.join(cardDir, 'INDEX.md');
  writeUtf8NoBom(indexPath, content);
  return { path: indexPath, lines: finalLines.length, sha256: sha256Text(content) };
}

function readSyncState(vaultRoot) {
  const p = path.join(vaultRoot, '.lzh-hub-sync-state.json');
  const empty = {
    revision: 0,
    last_synced_remote_head: '',
    last_synced_repo: '',
    last_synced_branch: '',
    last_synced_card: '',
    last_synced_schema_status: '',
    last_synced_skip_subcard_methods: false,
    files: {},
  };
  if (!fs.existsSync(p)) return empty;
  try {
    const data = readJsonFile(p);
    return {
      ...data,
      revision: Number(data?.revision || 0),
      last_synced_remote_head: typeof data?.last_synced_remote_head === 'string' ? data.last_synced_remote_head : '',
      last_synced_repo: typeof data?.last_synced_repo === 'string' ? data.last_synced_repo : '',
      last_synced_branch: typeof data?.last_synced_branch === 'string' ? data.last_synced_branch : '',
      last_synced_card: typeof data?.last_synced_card === 'string' ? data.last_synced_card : '',
      last_synced_schema_status: typeof data?.last_synced_schema_status === 'string' ? data.last_synced_schema_status : '',
      last_synced_skip_subcard_methods: Boolean(data?.last_synced_skip_subcard_methods),
      files: data?.files && typeof data.files === 'object' ? data.files : {},
    };
  } catch {
    return empty;
  }
}

async function runWithConcurrency(items, concurrency, fn) {
  const list = Array.isArray(items) ? items : [];
  if (list.length === 0) return [];
  const limit = Math.max(1, Math.min(Number(concurrency) || 1, list.length));
  const results = new Array(list.length);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await fn(list[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}

function writeSyncState(vaultRoot, state) {
  const p = assertWithinRoot(vaultRoot, path.join(vaultRoot, '.lzh-hub-sync-state.json'));
  writeUtf8NoBom(p, JSON.stringify(state, null, 2) + '\n');
}
function walkLocalPosixFiles(rootDir, curDir = rootDir, acc = []) {
  if (!fs.existsSync(curDir)) return acc;
  for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === '.mock_head_sha' || entry.name === '.lzh-hub-sync-state.json') continue;
    const full = path.join(curDir, entry.name);
    if (entry.isDirectory()) {
      walkLocalPosixFiles(rootDir, full, acc);
    } else if (entry.isFile()) {
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      let sha = '';
      try {
        sha = gitBlobSha1(fs.readFileSync(full, 'utf8'));
      } catch {
        sha = '';
      }
      acc.push({ path: rel, sha });
    }
  }
  return acc;
}

function createRemoteProvider(ctx) {
  const mockRootEnv = process.env.LZH_HUB_MOCK_REMOTE_DIR;
  if (mockRootEnv) {
    const mockRoot = path.resolve(mockRootEnv);
    return {
      isMock: true,
      transport: 'mock-dir',
      authHeaderPresent: false,
      async getHeadSha() {
        if (!fs.existsSync(mockRoot)) {
          throw new Error(`mock remote dir not found: ${mockRoot}`);
        }
        const shaFile = path.join(mockRoot, '.mock_head_sha');
        if (fs.existsSync(shaFile)) {
          return fs.readFileSync(shaFile, 'utf8').trim();
        }
        return 'mock000100000000000000000000000000000000';
      },
      async getHeadShortSha() {
        return (await this.getHeadSha()).slice(0, 8);
      },
      async getFileMeta(relPath) {
        const safeRel = assertSafeRelativePath(relPath);
        const full = assertWithinRoot(mockRoot, path.join(mockRoot, safeRel));
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
          return { exists: false, sha: null, content: null };
        }
        const content = fs.readFileSync(full, 'utf8');
        return { exists: true, sha: gitBlobSha1(content), content };
      },
      async readFileText(relPath) {
        const meta = await this.getFileMeta(relPath);
        return { exists: meta.exists, content: meta.content };
      },
      async putFileText(relPath, content, { expectedSha = null } = {}) {
        const safeRel = assertSafeRelativePath(relPath);
        const full = assertWithinRoot(mockRoot, path.join(mockRoot, safeRel));
        if (fs.existsSync(full) && fs.statSync(full).isFile()) {
          const curContent = fs.readFileSync(full, 'utf8');
          const curSha = gitBlobSha1(curContent);
          if (expectedSha && expectedSha !== curSha) {
            const err = new Error(`409 Conflict: expected ${expectedSha}, remote ${curSha}`);
            err.status = 409;
            err.isConflict = true;
            err.remoteSha = curSha;
            throw err;
          }
        }
        const text = String(content ?? '');
        writeUtf8NoBom(full, text);
        const newBlobSha = gitBlobSha1(text);
        const newHeadSha = sha256Text(`${safeRel}:${newBlobSha}:${Date.now()}`).slice(0, 16);
        writeUtf8NoBom(path.join(mockRoot, '.mock_head_sha'), newHeadSha + '\n');
        return { ok: true, commit_sha: newHeadSha.slice(0, 8), content_sha: newBlobSha };
      },
      async listDir(relPath) {
        const safeRel = assertSafeRelativePath(relPath);
        const full = assertWithinRoot(mockRoot, path.join(mockRoot, safeRel));
        if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) {
          return [];
        }
        return fs.readdirSync(full, { withFileTypes: true }).map((entry) => ({
          name: entry.name,
          type: entry.isDirectory() ? 'dir' : 'file',
        }));
      },
      async listTree() {
        if (!fs.existsSync(mockRoot)) {
          throw new Error(`mock remote dir not found: ${mockRoot}`);
        }
        return walkLocalPosixFiles(mockRoot);
      },
    };
  }

  const repo = String(ctx.mount.github_repo || '').trim();
  const branch = String(ctx.mount.github_branch || 'main').trim();
  const fetchProvider = createFetchRemoteProvider(repo, branch);

  const forceFetch =
    process.env.LZH_HUB_DISABLE_GH === '1' ||
    Boolean(String(process.env.LZH_HUB_GITHUB_API_BASE || '').trim()) ||
    Boolean(getConfiguredGithubToken());
  if (forceFetch) {
    return fetchProvider;
  }

  let useFetchFallback = false;
  const encodeRepoPath = (relPath) =>
    assertSafeRelativePath(relPath)
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/');

  return {
    isMock: false,
    transport: 'gh-with-fetch-fallback',
    get effectiveTransport() {
      return useFetchFallback ? 'fetch' : 'gh';
    },
    get authHeaderPresent() {
      return useFetchFallback ? fetchProvider.authHeaderPresent : Boolean(getConfiguredGithubToken());
    },
    async getHeadSha() {
      if (useFetchFallback) return fetchProvider.getHeadSha();
      try {
        const { stdout } = await execFileAsync(
          'gh',
          ['api', `repos/${repo}/commits/${encodeURIComponent(branch)}`, '--jq', '.sha'],
          { encoding: 'utf8', timeout: 15000, maxBuffer: 4 * 1024 * 1024 }
        );
        const sha = stdout.trim();
        if (!sha) throw new Error('gh api response missing commit sha');
        return sha;
      } catch (err) {
        if (isGhUnavailableError(err)) {
          useFetchFallback = true;
          return fetchProvider.getHeadSha();
        }
        throw err;
      }
    },
    async getHeadShortSha() {
      return (await this.getHeadSha()).slice(0, 8);
    },
    async getFileMeta(relPath) {
      if (useFetchFallback) return fetchProvider.getFileMeta(relPath);
      const encoded = encodeRepoPath(relPath);
      try {
        const { stdout: raw } = await execFileAsync(
          'gh',
          ['api', `repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`],
          { encoding: 'utf8', timeout: 15000, maxBuffer: 10 * 1024 * 1024 }
        );
        const parsed = JSON.parse(raw);
        let content = null;
        if (parsed && parsed.encoding === 'base64' && typeof parsed.content === 'string') {
          content = Buffer.from(parsed.content.replace(/\n/g, ''), 'base64').toString('utf8');
        } else if (typeof parsed?.content === 'string') {
          content = parsed.content;
        }
        return {
          exists: content !== null,
          sha: parsed?.sha ? String(parsed.sha) : null,
          content,
        };
      } catch (err) {
        if (isGhUnavailableError(err)) {
          useFetchFallback = true;
          return fetchProvider.getFileMeta(relPath);
        }
        if (isNotFoundError(err)) {
          return { exists: false, sha: null, content: null };
        }
        throw err;
      }
    },
    async readFileText(relPath) {
      const meta = await this.getFileMeta(relPath);
      return { exists: meta.exists, content: meta.content };
    },
    async putFileText(relPath, content, { message, expectedSha = null } = {}) {
      if (useFetchFallback) return fetchProvider.putFileText(relPath, content, { message, expectedSha });
      const encoded = encodeRepoPath(relPath);
      const payload = {
        message: message || `lzh-hub sync push: ${relPath}`,
        content: Buffer.from(String(content ?? ''), 'utf8').toString('base64'),
        branch,
      };
      if (expectedSha) payload.sha = expectedSha;
      try {
        const { stdout: raw } = await execGhWithStdin(
          ['api', '--method', 'PUT', `repos/${repo}/contents/${encoded}`, '--input', '-'],
          payload
        );
        const parsed = JSON.parse(raw);
        return {
          ok: true,
          commit_sha: String(parsed?.commit?.sha || '').slice(0, 8),
          content_sha: String(parsed?.content?.sha || ''),
        };
      } catch (err) {
        if (isGhUnavailableError(err)) {
          useFetchFallback = true;
          return fetchProvider.putFileText(relPath, content, { message, expectedSha });
        }
        const errText = `${err?.stderr || ''} ${err?.message || ''}`;
        if (/\b(409|422)\b|does not match|Conflict/i.test(errText)) {
          err.isConflict = true;
          err.status = 409;
        }
        throw err;
      }
    },
    async listDir(relPath) {
      if (useFetchFallback) return fetchProvider.listDir(relPath);
      const encoded = encodeRepoPath(relPath);
      try {
        const { stdout: raw } = await execFileAsync(
          'gh',
          ['api', `repos/${repo}/contents/${encoded}?ref=${encodeURIComponent(branch)}`],
          { encoding: 'utf8', timeout: 15000, maxBuffer: 10 * 1024 * 1024 }
        );
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.map((item) => ({
          name: String(item.name || ''),
          type: item.type === 'dir' ? 'dir' : 'file',
        }));
      } catch (err) {
        if (isGhUnavailableError(err)) {
          useFetchFallback = true;
          return fetchProvider.listDir(relPath);
        }
        if (isNotFoundError(err)) {
          return [];
        }
        throw err;
      }
    },
    async listTree() {
      if (useFetchFallback) return fetchProvider.listTree();
      try {
        const { stdout: raw } = await execFileAsync(
          'gh',
          ['api', `repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`],
          { encoding: 'utf8', timeout: 15000, maxBuffer: 10 * 1024 * 1024 }
        );
        const parsed = JSON.parse(raw);
        const tree = Array.isArray(parsed?.tree) ? parsed.tree : [];
        return tree
          .filter((item) => item && item.type === 'blob' && typeof item.path === 'string')
          .map((item) => ({
            path: item.path,
            sha: String(item.sha || ''),
            size: Number(item.size || 0),
          }));
      } catch (err) {
        if (isGhUnavailableError(err)) {
          useFetchFallback = true;
          return fetchProvider.listTree();
        }
        throw err;
      }
    },
  };
}

function classifyBootstrapPath(rawPath, remoteActiveCard, { skipSubcardMethods = false } = {}) {
  if (typeof rawPath !== 'string' || !rawPath) {
    return { eligible: false, safe: false, reason: 'EMPTY_PATH' };
  }
  if (rawPath.includes('\\') || rawPath.includes('\0') || rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    return { eligible: true, safe: false, reason: `UNSAFE_POSIX_PATH: "${rawPath}"` };
  }
  const segs = rawPath.split('/');
  if (segs.some((s) => !s || s === '.' || s === '..' || s.includes(':'))) {
    return { eligible: true, safe: false, reason: `PATH_TRAVERSAL_BLOCKED: "${rawPath}"` };
  }
  if (segs.includes('starter-disc')) {
    return { eligible: true, safe: false, reason: `READONLY_STARTER_LOCK: "${rawPath}"` };
  }
  const cardPrefix = `cards/${remoteActiveCard}/`;
  const isSubcard = rawPath === 'cardpack.manifest.json' || rawPath.startsWith('subcards/');
  if (skipSubcardMethods && /^subcards\/[^/]+\/methods\//.test(rawPath)) {
    return { eligible: false, safe: true, reason: 'SKIP_SUBCARD_METHODS' };
  }
  const isTarget = rawPath.startsWith(cardPrefix) || rawPath.startsWith('staging/') || isSubcard;
  if (!isTarget) {
    return { eligible: false, safe: true, reason: 'OUT_OF_CARD_SCOPE' };
  }
  return { eligible: true, safe: true, path: rawPath };
}

async function listRemoteSubcardsFiles(remote) {
  try {
    const tree = await remote.listTree();
    return tree.filter((item) => item.path.startsWith('subcards/'));
  } catch {
    const out = [];
    async function walkDir(relDir) {
      const entries = await remote.listDir(relDir);
      for (const e of entries) {
        if (!e || !e.name || e.name.startsWith('.')) continue;
        const child = `${relDir}/${e.name}`;
        if (e.type === 'dir') {
          await walkDir(child);
        } else if (e.type === 'file') {
          out.push({ path: child, sha: '' });
        }
      }
    }
    await walkDir('subcards');
    return out;
  }
}

async function bootstrapFromRemote(ctx, remote, remoteIndexRes, remoteIndex, remoteActiveCard, localIndexInfo, options = {}) {
  const skippedBootstrap = [];
  let bootstrappedFilesCount = 0;
  const skipSubcardMethods = Boolean(options.skipSubcardMethods);
  const syncState = options.syncState || readSyncState(ctx.vaultRoot);

  const indexPrivacyHits = scanPrivacyAndSecrets(remoteIndexRes.content);
  if (indexPrivacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: remote hub.index.json [${indexPrivacyHits.join(', ')}]`);
  }
  if (!remoteIndex || typeof remoteIndex !== 'object' || Array.isArray(remoteIndex)) {
    throw new Error('INVALID_REMOTE_INDEX: remote hub.index.json must be a JSON object');
  }

  const treeEntries = Array.isArray(options.preloadedTree) ? options.preloadedTree : await remote.listTree();
  const treeMap = options.treeMap instanceof Map ? options.treeMap : new Map();
  if (!(options.treeMap instanceof Map)) {
    for (const item of treeEntries) {
      if (item && typeof item.path === 'string') {
        treeMap.set(item.path, item);
      }
    }
  }

  let shouldWriteIndex = !localIndexInfo.hasLocalIndex;
  if (!shouldWriteIndex) {
    const curActive = localIndexInfo.localIndex?.active_card;
    if (!curActive || curActive === 'starter-disc') {
      shouldWriteIndex = true;
    } else {
      try {
        const curSafe = assertSafeSegment(curActive, 'local_active_card');
        const curCardManifest = path.join(ctx.vaultRoot, 'cards', curSafe, 'card.json');
        if (!fs.existsSync(curCardManifest)) {
          shouldWriteIndex = true;
        }
      } catch {
        shouldWriteIndex = true;
      }
    }
  }

  if (shouldWriteIndex) {
    const indexPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'hub.index.json'));
    const expectedIndexSha = sha256Text(remoteIndexRes.content);
    writeUtf8NoBom(indexPath, remoteIndexRes.content);
    const readbackIndexSha = sha256Text(fs.readFileSync(indexPath, 'utf8'));
    if (readbackIndexSha !== expectedIndexSha) {
      throw new Error('BOOTSTRAP_INDEX_SHA_MISMATCH');
    }
    const idxEntry = treeMap.get('hub.index.json');
    syncState.files['hub.index.json'] = {
      ...(syncState.files['hub.index.json'] || {}),
      last_pulled_sha256: expectedIndexSha,
      remote_blob_sha: idxEntry?.sha || gitBlobSha1(remoteIndexRes.content),
    };
  }

  const candidates = [];
  for (const item of treeEntries) {
    const check = classifyBootstrapPath(item.path, remoteActiveCard, { skipSubcardMethods });
    if (!check.eligible) continue;
    if (!check.safe) {
      skippedBootstrap.push({ path: item.path, reason: check.reason });
      continue;
    }
    const relPath = check.path;
    const localTarget = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, relPath));
    assertNotStarterTarget(ctx.pluginRoot, localTarget, remoteActiveCard);
    if (fs.existsSync(localTarget)) {
      if (item.sha) {
        try {
          const localText = fs.readFileSync(localTarget, 'utf8');
          if (gitBlobSha1(localText) === item.sha) {
            syncState.files[relPath] = {
              ...(syncState.files[relPath] || {}),
              last_pulled_sha256: sha256Text(localText),
              remote_blob_sha: item.sha,
            };
          }
        } catch {}
      }
      continue;
    }
    candidates.push({ relPath, localTarget, remoteSha: item.sha || '' });
  }

  // Bounded concurrency for fast cold bootstrap without saturating proxy/CLI pools
  const concurrency = remote.isMock ? 1 : (remote.effectiveTransport === 'fetch' || remote.transport === 'fetch') ? 6 : 4;
  await runWithConcurrency(candidates, concurrency, async ({ relPath, localTarget, remoteSha }) => {
    const remoteFile = await remote.readFileText(relPath);
    if (!remoteFile.exists || typeof remoteFile.content !== 'string') {
      skippedBootstrap.push({ path: relPath, reason: 'REMOTE_FILE_MISSING' });
      return;
    }
    const privacyHits = scanPrivacyAndSecrets(remoteFile.content);
    if (privacyHits.length > 0) {
      skippedBootstrap.push({
        path: relPath,
        reason: `PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`,
      });
      return;
    }
    if (relPath === `cards/${remoteActiveCard}/timeline/HANDOFF.md`) {
      const handoffLines = remoteFile.content.replace(/\r?\n$/, '').split(/\r?\n/).length;
      if (handoffLines > 60) {
        skippedBootstrap.push({
          path: relPath,
          reason: `HANDOFF_LINES_EXCEEDED: ${handoffLines} lines exceeds max 60 lines`,
        });
        return;
      }
    }
    const expectedSha = sha256Text(remoteFile.content);
    writeUtf8NoBom(localTarget, remoteFile.content);
    const readbackSha = sha256Text(fs.readFileSync(localTarget, 'utf8'));
    if (readbackSha !== expectedSha) {
      throw new Error(`BOOTSTRAP_FILE_SHA_MISMATCH: ${relPath}`);
    }
    syncState.files[relPath] = {
      ...(syncState.files[relPath] || {}),
      last_pulled_sha256: expectedSha,
      remote_blob_sha: remoteSha || gitBlobSha1(remoteFile.content),
    };
    bootstrappedFilesCount += 1;
  });

  writeSyncState(ctx.vaultRoot, syncState);

  return {
    bootstrapped_card: remoteActiveCard,
    bootstrapped_files_count: bootstrappedFilesCount,
    skipped_bootstrap: skippedBootstrap,
  };
}

async function handlePullLatest(ctx, args = {}) {
  if (args.restore_conflict_id) {
    return restoreConflict(ctx, {
      conflict_id: args.restore_conflict_id,
      restore_target: args.restore_target || 'local',
    });
  }
  if (args.incoming_conflict) {
    return resolveConflict(ctx, args.incoming_conflict);
  }

  const tStart = Date.now();
  const now = formatNowLocal();
  const offlineOnly = Boolean(args.offline_only);
  const forceSync = Boolean(args.force);
  const skipSubcardMethods = Boolean(args.skip_subcard_methods);
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  let hasLocalIndex = fs.existsSync(indexPath);
  let localIndex = hasLocalIndex ? readJsonFile(indexPath) : null;
  let localIndexSha = hasLocalIndex ? sha256Text(fs.readFileSync(indexPath, 'utf8')).slice(0, 8) : 'none';
  const stagingCount = countStagingItems(ctx.vaultRoot);

  const hasRemoteSource = Boolean(ctx.mount.github_repo) || Boolean(process.env.LZH_HUB_MOCK_REMOTE_DIR);
  const wantRemote =
    !offlineOnly &&
    Boolean(ctx.mount.sync_before_read) &&
    hasRemoteSource &&
    (ctx.mount.mode === 'hybrid' || ctx.mount.mode === 'github');

  if (!wantRemote) {
    return {
      ok: true,
      channel: offlineOnly ? `local-fallback@${now.date}` : 'local',
      offline_fallback: offlineOnly,
      remote_schema_status: offlineOnly ? 'offline_only' : 'local_only',
      reason: offlineOnly ? 'offline_only requested; using local vault cache' : 'local mode active',
      vault_root: ctx.vaultRoot,
      active_card: localIndex?.active_card || 'starter-disc',
      local_index_short_sha: localIndexSha,
      staging_count: stagingCount,
      elapsed_ms: Date.now() - tStart,
      tree_skipped_files: 0,
      downloaded_files: 0,
    };
  }

  const repo = String(ctx.mount.github_repo || 'mock-remote').trim();
  const branch = String(ctx.mount.github_branch || 'main').trim();
  const modePrefix = ctx.mount.mode === 'github' ? 'github' : 'hybrid';
  let remote = null;

  try {
    remote = createRemoteProvider(ctx);
    const remoteHeadSha = await remote.getHeadSha();
    const remoteHeadShortSha = remoteHeadSha.slice(0, 8);
    const syncState = readSyncState(ctx.vaultRoot);

    const cachedCard = syncState.last_synced_card;
    let canShortCircuit = false;
    if (
      !forceSync &&
      !(syncState.last_synced_skip_subcard_methods && !skipSubcardMethods) &&
      syncState.last_synced_remote_head === remoteHeadSha &&
      syncState.last_synced_repo === repo &&
      syncState.last_synced_branch === branch &&
      cachedCard &&
      cachedCard !== 'starter-disc' &&
      hasLocalIndex &&
      (!localIndex?.active_card || localIndex.active_card === cachedCard) &&
      (!args.card_id || args.card_id === cachedCard)
    ) {
      try {
        const safeCachedCard = assertSafeSegment(cachedCard, 'last_synced_card');
        const cachedCardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', safeCachedCard));
        if (
          fs.existsSync(path.join(cachedCardDir, 'card.json')) &&
          fs.existsSync(path.join(cachedCardDir, 'INDEX.md'))
        ) {
          canShortCircuit = true;
        }
      } catch {
        canShortCircuit = false;
      }
    }
    if (canShortCircuit) {
      const cachedSchemaStatus =
        syncState.last_synced_schema_status || detectSchemaStatus(localIndex?.version);
      return {
        ok: true,
        short_circuited: true,
        channel: `${modePrefix}@${remoteHeadShortSha}`,
        offline_fallback: false,
        remote_schema_status: cachedSchemaStatus,
        github_repo: repo,
        github_branch: branch,
        remote_head_short_sha: remoteHeadShortSha,
        local_index_short_sha: localIndexSha,
        active_card: localIndex?.active_card || cachedCard,
        remote_active_card: cachedCard,
        pulled_timeline: [],
        skipped_timeline: [],
        conflicts_resolved: [],
        pulled_handoff: false,
        pulled_staging: [],
        staging_count: stagingCount,
        elapsed_ms: Date.now() - tStart,
        tree_skipped_files: 0,
        downloaded_files: 0,
      };
    }

    // P1-4: Single recursive tree fetch at entry to skip unchanged files in memory via gitBlobSha1
    let remoteTree = null;
    let treeLoaded = false;
    const treeMap = new Map();
    try {
      const treeCandidate = await remote.listTree();
      if (Array.isArray(treeCandidate)) {
        remoteTree = treeCandidate;
        treeLoaded = true;
        for (const tItem of remoteTree) {
          if (tItem && typeof tItem.path === 'string') {
            treeMap.set(tItem.path, tItem);
          }
        }
      }
    } catch {
      remoteTree = null;
      treeLoaded = false;
    }

    let treeSkippedFiles = 0;
    let downloadedFiles = 0;

    async function readRemoteWithTreeSkip(relPath, localPathIfComparable = null) {
      if (treeLoaded) {
        const tEntry = treeMap.get(relPath);
        if (!tEntry) {
          return { exists: false, content: null, skippedByTree: false };
        }
        if (tEntry.sha && localPathIfComparable && fs.existsSync(localPathIfComparable)) {
          try {
            if (fs.statSync(localPathIfComparable).isFile()) {
              const localText = fs.readFileSync(localPathIfComparable, 'utf8');
              if (gitBlobSha1(localText) === tEntry.sha) {
                treeSkippedFiles += 1;
                return { exists: true, content: localText, skippedByTree: true };
              }
            }
          } catch {
            // Fall through to remote fetch if local comparison fails
          }
        }
      }
      const res = await remote.readFileText(relPath);
      if (res.exists) downloadedFiles += 1;
      return { exists: res.exists, content: res.content, skippedByTree: false };
    }

    const remoteIndexRes = await readRemoteWithTreeSkip('hub.index.json', hasLocalIndex ? indexPath : null);

    if (!remoteIndexRes.exists) {
      return {
        ok: true,
        channel: `${modePrefix}-legacy@${remoteHeadShortSha}`,
        offline_fallback: false,
        remote_schema_status: 'legacy_v2_detected',
        message: '远端仓库仍为 V2.0 旧结构（无 hub.index.json），已安全保持本地 0.0.1 卡运行，待授权升级云仓后再同步。',
        github_repo: repo,
        github_branch: branch,
        remote_head_short_sha: remoteHeadShortSha,
        local_index_short_sha: localIndexSha,
        active_card: localIndex?.active_card || 'starter-disc',
        pulled_timeline: [],
        skipped_timeline: [],
        conflicts_resolved: [],
        pulled_handoff: false,
        pulled_staging: [],
        staging_count: stagingCount,
        elapsed_ms: Date.now() - tStart,
        tree_skipped_files: treeSkippedFiles,
        downloaded_files: downloadedFiles,
      };
    }

    const remoteIndex = JSON.parse(remoteIndexRes.content);
    const remoteActiveCard = assertSafeSegment(
      remoteIndex.active_card || localIndex?.active_card || 'starter-disc',
      'remote_active_card'
    );

    let bootstrapInfo = null;
    if (remoteActiveCard !== 'starter-disc') {
      const localCardDirCheck = assertWithinRoot(
        ctx.vaultRoot,
        path.join(ctx.vaultRoot, 'cards', remoteActiveCard)
      );
      const localCardManifestCheck = path.join(localCardDirCheck, 'card.json');
      if (!hasLocalIndex || !fs.existsSync(localCardManifestCheck)) {
        bootstrapInfo = await bootstrapFromRemote(
          ctx,
          remote,
          remoteIndexRes,
          remoteIndex,
          remoteActiveCard,
          { hasLocalIndex, localIndex },
          { skipSubcardMethods, preloadedTree: remoteTree, syncState, treeMap }
        );
        downloadedFiles += bootstrapInfo.bootstrapped_files_count || 0;
        hasLocalIndex = fs.existsSync(indexPath);
        localIndex = hasLocalIndex ? readJsonFile(indexPath) : null;
        localIndexSha = hasLocalIndex ? sha256Text(fs.readFileSync(indexPath, 'utf8')).slice(0, 8) : 'none';
      }
    }

    let pulledIndex = false;
    let skippedIndex = null;
    let syncStateDirty = false;
    const recordBaseline = (relPath, contentSha256, remoteBlobSha) => {
      const prev = syncState.files[relPath] || {};
      if (prev.last_pulled_sha256 !== contentSha256 || (remoteBlobSha && prev.remote_blob_sha !== remoteBlobSha)) {
        syncState.files[relPath] = {
          ...prev,
          last_pulled_sha256: contentSha256,
          remote_blob_sha: remoteBlobSha || prev.remote_blob_sha || null,
        };
        syncStateDirty = true;
      }
    };
    const remoteIndexFullSha = sha256Text(remoteIndexRes.content);
    const remoteIndexBlobSha = treeMap.get('hub.index.json')?.sha || gitBlobSha1(remoteIndexRes.content);
    const localIndexFullSha = hasLocalIndex ? sha256Text(fs.readFileSync(indexPath, 'utf8')) : '';
    const lastPulledIndex = syncState.files['hub.index.json']?.last_pulled_sha256 || '';
    const remoteIndexVersion = String(remoteIndex?.version || '');
    const localIndexVersion = String(localIndex?.version || '');
    const indexPrivacyHits = scanPrivacyAndSecrets(remoteIndexRes.content);
    const indexIsValidObj = Boolean(remoteIndex && typeof remoteIndex === 'object' && !Array.isArray(remoteIndex));
    if (indexPrivacyHits.length > 0) {
      skippedIndex = `PRIVACY_OR_SECRET_BLOCKED: detected [${indexPrivacyHits.join(', ')}]`;
    } else if (!indexIsValidObj) {
      skippedIndex = 'INVALID_JSON: remote hub.index.json must be a JSON object';
    } else if (
      hasLocalIndex &&
      localIndexFullSha !== remoteIndexFullSha &&
      indexIsValidObj &&
      (!lastPulledIndex || localIndexFullSha === lastPulledIndex) &&
      ((remoteIndexVersion && remoteIndexVersion !== localIndexVersion) || Boolean(lastPulledIndex))
    ) {
      writeUtf8NoBom(indexPath, remoteIndexRes.content);
      const readbackIdxSha = sha256Text(fs.readFileSync(indexPath, 'utf8'));
      if (readbackIdxSha !== remoteIndexFullSha) {
        throw new Error('INDEX_PULL_SHA_MISMATCH');
      }
      localIndex = readJsonFile(indexPath);
      localIndexSha = readbackIdxSha.slice(0, 8);
      pulledIndex = true;
      recordBaseline('hub.index.json', remoteIndexFullSha, remoteIndexBlobSha);
    } else if (hasLocalIndex && localIndexFullSha === remoteIndexFullSha) {
      recordBaseline('hub.index.json', remoteIndexFullSha, remoteIndexBlobSha);
    }

    const bootstrapSkippedSet = new Set(
      (bootstrapInfo?.skipped_bootstrap || []).map((x) => x.path)
    );
    const pulledTimeline = [];
    const skippedTimeline = [];
    const conflictsResolved = [];
    let pulledHandoff = false;
    let skippedHandoff = null;
    const pulledModules = [];
    const skippedModules = [];
    const pulledStaging = [];
    const skippedStaging = [];

    if (remoteActiveCard !== 'starter-disc') {
      const localCardDir = assertWithinRoot(
        ctx.vaultRoot,
        path.join(ctx.vaultRoot, 'cards', remoteActiveCard)
      );
      if (fs.existsSync(localCardDir)) {
        const remoteTimelineDir = `cards/${remoteActiveCard}/timeline`;
        const remoteEntries = treeLoaded
          ? remoteTree
              .filter((t) => t.path.startsWith(`${remoteTimelineDir}/`) && !t.path.slice(remoteTimelineDir.length + 1).includes('/'))
              .map((t) => ({ name: t.path.slice(remoteTimelineDir.length + 1), type: 'file', sha: t.sha }))
          : await remote.listDir(remoteTimelineDir);
        const localTimelineDir = assertWithinRoot(ctx.vaultRoot, path.join(localCardDir, 'timeline'));
        fs.mkdirSync(localTimelineDir, { recursive: true });

        for (const item of remoteEntries) {
          if (item.type !== 'file') continue;
          const lowerName = item.name.toLowerCase();
          if (!lowerName.endsWith('.md') || lowerName === 'readme.md' || lowerName === 'handoff.md') continue;

          let safeName;
          try {
            safeName = assertSafeSegment(item.name, 'timeline_file');
          } catch (err) {
            skippedTimeline.push({ filename: item.name, reason: err.message });
            continue;
          }

          if (bootstrapSkippedSet.has(`${remoteTimelineDir}/${safeName}`)) {
            continue;
          }

          const tlRel = `${remoteTimelineDir}/${safeName}`;
          const tEntry = treeMap.get(tlRel);
          const localFilePath = assertWithinRoot(ctx.vaultRoot, path.join(localTimelineDir, safeName));
          assertNotStarterTarget(ctx.pluginRoot, localFilePath, remoteActiveCard);
          if (fs.existsSync(localFilePath)) {
            const expectedTreeSha = item.sha || tEntry?.sha || '';
            if (expectedTreeSha) {
              try {
                const localTlText = fs.readFileSync(localFilePath, 'utf8');
                if (gitBlobSha1(localTlText) === expectedTreeSha) {
                  treeSkippedFiles += 1;
                  recordBaseline(tlRel, sha256Text(localTlText), expectedTreeSha);
                }
              } catch {}
            }
            continue; // Append-only: never overwrite existing local timeline entries.
          }

          const remoteFile = await remote.readFileText(tlRel);
          if (!remoteFile.exists) continue;
          downloadedFiles += 1;

          const privacyHits = scanPrivacyAndSecrets(remoteFile.content);
          if (privacyHits.length > 0) {
            skippedTimeline.push({
              filename: safeName,
              reason: `PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`,
            });
            continue;
          }

          const expectedSha = sha256Text(remoteFile.content);
          writeUtf8NoBom(localFilePath, remoteFile.content);
          const readbackSha = sha256Text(fs.readFileSync(localFilePath, 'utf8'));
          if (readbackSha !== expectedSha) {
            throw new Error(`TIMELINE_PULL_SHA_MISMATCH: ${safeName}`);
          }
          recordBaseline(tlRel, readbackSha, tEntry?.sha || item.sha || gitBlobSha1(remoteFile.content));
          pulledTimeline.push({
            filename: safeName,
            path: localFilePath,
            sha256: readbackSha,
          });
        }

        // B3: Incremental HANDOFF.md sync (<= 60 lines + privacy check + SHA-256 readback)
        const remoteHandoffRel = `cards/${remoteActiveCard}/timeline/HANDOFF.md`;
        if (!bootstrapSkippedSet.has(remoteHandoffRel)) {
          const localHandoffPath = assertWithinRoot(
            ctx.vaultRoot,
            path.join(localTimelineDir, 'HANDOFF.md')
          );
          const remoteHandoff = await readRemoteWithTreeSkip(remoteHandoffRel, localHandoffPath);
          const hoTreeSha = treeMap.get(remoteHandoffRel)?.sha;
          if (remoteHandoff.exists && remoteHandoff.skippedByTree && typeof remoteHandoff.content === 'string') {
            recordBaseline(remoteHandoffRel, sha256Text(remoteHandoff.content), hoTreeSha || gitBlobSha1(remoteHandoff.content));
          } else if (remoteHandoff.exists && !remoteHandoff.skippedByTree && typeof remoteHandoff.content === 'string') {
            assertNotStarterTarget(ctx.pluginRoot, localHandoffPath, remoteActiveCard);
            const localHandoffSha = fs.existsSync(localHandoffPath)
              ? sha256Text(fs.readFileSync(localHandoffPath, 'utf8'))
              : '';
            const expectedHandoffSha = sha256Text(remoteHandoff.content);
            const resolvedHoBlob = hoTreeSha || gitBlobSha1(remoteHandoff.content);
            if (expectedHandoffSha !== localHandoffSha) {
              const handoffLines = remoteHandoff.content.replace(/\r?\n$/, '').split(/\r?\n/).length;
              const privacyHits = scanPrivacyAndSecrets(remoteHandoff.content);
              if (privacyHits.length > 0) {
                skippedHandoff = `PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`;
              } else if (handoffLines > 60) {
                skippedHandoff = `HANDOFF_LINES_EXCEEDED: ${handoffLines} lines exceeds max 60 lines`;
              } else {
                writeUtf8NoBom(localHandoffPath, remoteHandoff.content);
                const readbackHandoffSha = sha256Text(fs.readFileSync(localHandoffPath, 'utf8'));
                if (readbackHandoffSha !== expectedHandoffSha) {
                  throw new Error('HANDOFF_PULL_SHA_MISMATCH');
                }
                pulledHandoff = true;
                recordBaseline(remoteHandoffRel, readbackHandoffSha, resolvedHoBlob);
              }
            } else {
              recordBaseline(remoteHandoffRel, localHandoffSha, resolvedHoBlob);
            }
          }
        }

        // Incremental sync for card modules & metadata (via single tree when available)
        let extraRelPaths;
        if (treeLoaded) {
          const cardPrefix = `cards/${remoteActiveCard}/`;
          const coreRel = `cards/${remoteActiveCard}/profile/core.md`;
          const timelinePrefix = `cards/${remoteActiveCard}/timeline/`;
          extraRelPaths = remoteTree
            .map((t) => t.path)
            .filter((p) => p.startsWith(cardPrefix) && p !== coreRel && !p.startsWith(timelinePrefix));
        } else {
          extraRelPaths = [
            `cards/${remoteActiveCard}/card.json`,
            `cards/${remoteActiveCard}/profile/style_examples.md`,
            `cards/${remoteActiveCard}/models/routing_profile.json`,
            `cards/${remoteActiveCard}/boxes/arch_cards.json`,
            `cards/${remoteActiveCard}/INDEX.md`,
            `cards/${remoteActiveCard}/profile/identity.md`,
            `cards/${remoteActiveCard}/profile/terms.md`,
            `cards/${remoteActiveCard}/evals/recall_20.md`,
          ];
          const remoteWorldEntries = await remote.listDir(`cards/${remoteActiveCard}/world`);
          for (const wItem of remoteWorldEntries) {
            if (wItem.type === 'file' && wItem.name.endsWith('.md')) {
              extraRelPaths.push(`cards/${remoteActiveCard}/world/${wItem.name}`);
            } else if (wItem.type === 'dir') {
              const subItems = await remote.listDir(`cards/${remoteActiveCard}/world/${wItem.name}`);
              for (const sItem of subItems) {
                if (sItem.type === 'file' && sItem.name.endsWith('.md')) {
                  extraRelPaths.push(`cards/${remoteActiveCard}/world/${wItem.name}/${sItem.name}`);
                }
              }
            }
          }
          const remoteDossierEntries = await remote.listDir(`cards/${remoteActiveCard}/dossier`);
          for (const dItem of remoteDossierEntries) {
            if (dItem.type === 'file' && dItem.name.endsWith('.md')) {
              extraRelPaths.push(`cards/${remoteActiveCard}/dossier/${dItem.name}`);
            }
          }
        }

        const uniqueExtraRelPaths = [...new Set(extraRelPaths)];
        const extraConcurrency = remote.isMock
          ? 1
          : (remote.effectiveTransport === 'fetch' || remote.transport === 'fetch')
            ? 6
            : 4;
        const extraOutcomes = await runWithConcurrency(uniqueExtraRelPaths, extraConcurrency, async (relPath) => {
          if (bootstrapSkippedSet.has(relPath)) return { status: 'ignored' };
          let safeRel;
          try {
            safeRel = assertSafeRelativePath(relPath);
          } catch {
            return { status: 'ignored' };
          }
          const localPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, ...safeRel.split('/')));
          assertNotStarterTarget(ctx.pluginRoot, localPath, remoteActiveCard);

          if (treeLoaded) {
            const tEntry = treeMap.get(safeRel);
            if (tEntry?.sha && fs.existsSync(localPath) && fs.statSync(localPath).isFile()) {
              const localText = fs.readFileSync(localPath, 'utf8');
              if (gitBlobSha1(localText) === tEntry.sha) {
                const localSha = sha256Text(localText);
                const lastPulled = syncState.files[safeRel]?.last_pulled_sha256 || '';
                const lastBlob = syncState.files[safeRel]?.remote_blob_sha || '';
                if (lastPulled !== localSha || lastBlob !== tEntry.sha) {
                  return { status: 'baseline_skipped', relPath: safeRel, sha256: localSha, remoteBlobSha: tEntry.sha };
                }
                return { status: 'unchanged_skipped', relPath: safeRel };
              }
            }
          }

          const remoteFile = await remote.readFileText(safeRel);
          if (!remoteFile.exists || typeof remoteFile.content !== 'string') {
            return { status: 'missing', relPath: safeRel };
          }
          downloadedFiles += 1;
          const pHits = scanPrivacyAndSecrets(remoteFile.content);
          if (pHits.length > 0) {
            return {
              status: 'skipped',
              relPath: safeRel,
              reason: `PRIVACY_OR_SECRET_BLOCKED: detected [${pHits.join(', ')}]`,
            };
          }
          if (safeRel.endsWith('.json')) {
            let parsedJson = null;
            try {
              parsedJson = JSON.parse(remoteFile.content);
            } catch (jsonErr) {
              return { status: 'skipped', relPath: safeRel, reason: `INVALID_JSON: ${jsonErr.message}` };
            }
            if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
              return { status: 'skipped', relPath: safeRel, reason: 'INVALID_JSON: must be a JSON object' };
            }
          }
          const remoteSha = sha256Text(remoteFile.content);
          const remoteBlobSha = treeMap.get(safeRel)?.sha || gitBlobSha1(remoteFile.content);
          if (!fs.existsSync(localPath)) {
            writeUtf8NoBom(localPath, remoteFile.content);
            const readbackSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
            if (readbackSha !== remoteSha) {
              throw new Error(`MODULE_PULL_SHA_MISMATCH: ${safeRel}`);
            }
            return { status: 'pulled', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
          }
          const localSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
          const lastPulled = syncState.files[safeRel]?.last_pulled_sha256 || '';
          const lastBlob = syncState.files[safeRel]?.remote_blob_sha || '';
          if (localSha !== remoteSha) {
            if (!lastPulled || localSha === lastPulled) {
              writeUtf8NoBom(localPath, remoteFile.content);
              const readbackSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
              if (readbackSha !== remoteSha) {
                throw new Error(`MODULE_PULL_SHA_MISMATCH: ${safeRel}`);
              }
              return { status: 'pulled', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
            }
            return { status: 'dirty_preserved', relPath: safeRel };
          }
          if (lastPulled !== remoteSha || lastBlob !== remoteBlobSha) {
            return { status: 'baseline', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
          }
          return { status: 'unchanged', relPath: safeRel };
        });

        for (const outcome of extraOutcomes) {
          if (!outcome) continue;
          if (outcome.status === 'unchanged_skipped') {
            treeSkippedFiles += 1;
          } else if (outcome.status === 'baseline_skipped') {
            treeSkippedFiles += 1;
            recordBaseline(outcome.relPath, outcome.sha256, outcome.remoteBlobSha);
          } else if (outcome.status === 'pulled') {
            pulledModules.push(outcome.relPath);
            recordBaseline(outcome.relPath, outcome.sha256, outcome.remoteBlobSha);
          } else if (outcome.status === 'baseline') {
            recordBaseline(outcome.relPath, outcome.sha256, outcome.remoteBlobSha);
          } else if (outcome.status === 'skipped') {
            skippedModules.push({ path: outcome.relPath, reason: outcome.reason });
          }
        }

        const remoteCoreRel = `cards/${remoteActiveCard}/profile/core.md`;
        const localCorePath = assertWithinRoot(
          ctx.vaultRoot,
          path.join(localCardDir, 'profile', 'core.md')
        );
        const remoteCore = await readRemoteWithTreeSkip(remoteCoreRel, localCorePath);
        const coreBlobSha = treeMap.get(remoteCoreRel)?.sha;
        if (remoteCore.exists && remoteCore.skippedByTree && typeof remoteCore.content === 'string') {
          recordBaseline(remoteCoreRel, sha256Text(remoteCore.content), coreBlobSha || gitBlobSha1(remoteCore.content));
        } else if (remoteCore.exists && !remoteCore.skippedByTree && fs.existsSync(localCorePath)) {
          const localCoreText = fs.readFileSync(localCorePath, 'utf8');
          const localCoreSha = sha256Text(localCoreText);
          if (localCoreSha !== sha256Text(remoteCore.content)) {
            const arb = resolveConflict(ctx, {
              relative_path: remoteCoreRel,
              incoming_content: remoteCore.content,
              source_label: `remote@${remoteHeadShortSha}`,
            });
            conflictsResolved.push(arb);
          } else {
            recordBaseline(remoteCoreRel, localCoreSha, coreBlobSha || gitBlobSha1(remoteCore.content));
          }
        }
      }
    }

    // 0.0.3 Cardpack manifest + subcard static/dynamic sync (methods/ NEVER overwrites state/)
    const pulledSubcardMethods = [];
    const pulledSubcardState = [];
    const skippedSubcards = [];
    let skippedSubcardMethodsCount = 0;

    if (!bootstrapInfo) {
      const localCpPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cardpack.manifest.json'));
      const remoteCardpackRes = await readRemoteWithTreeSkip('cardpack.manifest.json', localCpPath);
      const cpBlobSha = treeMap.get('cardpack.manifest.json')?.sha;
      if (remoteCardpackRes.exists && remoteCardpackRes.skippedByTree && typeof remoteCardpackRes.content === 'string') {
        recordBaseline('cardpack.manifest.json', sha256Text(remoteCardpackRes.content), cpBlobSha || gitBlobSha1(remoteCardpackRes.content));
      } else if (remoteCardpackRes.exists && !remoteCardpackRes.skippedByTree && typeof remoteCardpackRes.content === 'string') {
        const cpPrivacy = scanPrivacyAndSecrets(remoteCardpackRes.content);
        let cpParsed = null;
        let cpValid = false;
        try {
          cpParsed = JSON.parse(remoteCardpackRes.content);
          cpValid = Boolean(cpParsed && typeof cpParsed === 'object' && !Array.isArray(cpParsed));
        } catch {
          cpValid = false;
        }
        if (cpPrivacy.length > 0) {
          skippedSubcards.push({ path: 'cardpack.manifest.json', reason: `PRIVACY_OR_SECRET_BLOCKED: [${cpPrivacy.join(', ')}]` });
        } else if (!cpValid) {
          skippedSubcards.push({ path: 'cardpack.manifest.json', reason: 'INVALID_JSON' });
        } else {
          const remoteCpSha = sha256Text(remoteCardpackRes.content);
          const resolvedCpBlob = cpBlobSha || gitBlobSha1(remoteCardpackRes.content);
          const localCpSha = fs.existsSync(localCpPath) ? sha256Text(fs.readFileSync(localCpPath, 'utf8')) : '';
          const lastCpSha = syncState.files['cardpack.manifest.json']?.last_pulled_sha256 || '';
          if (!fs.existsSync(localCpPath) || (localCpSha !== remoteCpSha && (!lastCpSha || localCpSha === lastCpSha))) {
            writeUtf8NoBom(localCpPath, remoteCardpackRes.content);
            pulledSubcardMethods.push('cardpack.manifest.json');
            recordBaseline('cardpack.manifest.json', remoteCpSha, resolvedCpBlob);
          } else if (localCpSha === remoteCpSha) {
            recordBaseline('cardpack.manifest.json', remoteCpSha, resolvedCpBlob);
          }
        }
      }

      const subItems = treeLoaded
        ? remoteTree.filter((t) => t.path.startsWith('subcards/'))
        : (remoteCardpackRes.exists || (await remote.listDir('subcards')).length > 0)
          ? await listRemoteSubcardsFiles(remote)
          : [];
      if (subItems.length > 0) {
        const subConcurrency = remote.isMock ? 1 : (remote.effectiveTransport === 'fetch' || remote.transport === 'fetch') ? 6 : 4;
        const subOutcomes = await runWithConcurrency(subItems, subConcurrency, async (item) => {
          let safeRel;
          try {
            safeRel = assertSafeRelativePath(item.path);
          } catch (err) {
            return { status: 'skipped', relPath: item.path, reason: err.message };
          }
          if (safeRel.includes('starter-disc')) {
            return { status: 'skipped', relPath: safeRel, reason: 'READONLY_STARTER_LOCK' };
          }
          const isMethodsPath = /^subcards\/[^/]+\/methods\//.test(safeRel);
          const isStatePath = /^subcards\/[^/]+\/state\//.test(safeRel);
          if (skipSubcardMethods && isMethodsPath) {
            return { status: 'skipped_methods', relPath: safeRel };
          }
          const localPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, ...safeRel.split('/')));
          assertNotStarterTarget(ctx.pluginRoot, localPath, remoteActiveCard);

          if (item.sha && fs.existsSync(localPath)) {
            const localText = fs.readFileSync(localPath, 'utf8');
            if (gitBlobSha1(localText) === item.sha) {
              treeSkippedFiles += 1;
              const localSha = sha256Text(localText);
              const prevSub = syncState.files[safeRel];
              if (prevSub?.last_pulled_sha256 !== localSha || prevSub?.remote_blob_sha !== item.sha) {
                return { status: 'baseline', relPath: safeRel, sha256: localSha, remoteBlobSha: item.sha };
              }
              return { status: 'unchanged', relPath: safeRel };
            }
          }

          const remoteFile = await remote.readFileText(safeRel);
          if (!remoteFile.exists || typeof remoteFile.content !== 'string') {
            return { status: 'missing', relPath: safeRel };
          }
          downloadedFiles += 1;
          const pHits = scanPrivacyAndSecrets(remoteFile.content);
          if (pHits.length > 0) {
            return { status: 'skipped', relPath: safeRel, reason: `PRIVACY_OR_SECRET_BLOCKED: detected [${pHits.join(', ')}]` };
          }
          if (safeRel.endsWith('.json')) {
            try {
              const pj = JSON.parse(remoteFile.content);
              if (!pj || typeof pj !== 'object' || Array.isArray(pj)) {
                return { status: 'skipped', relPath: safeRel, reason: 'INVALID_JSON' };
              }
            } catch (e) {
              return { status: 'skipped', relPath: safeRel, reason: `INVALID_JSON: ${e.message}` };
            }
          }
          const remoteSha = sha256Text(remoteFile.content);
          const remoteBlobSha = item.sha || treeMap.get(safeRel)?.sha || gitBlobSha1(remoteFile.content);

          if (isStatePath) {
            const isReadme = safeRel.toLowerCase().endsWith('/readme.md');
            if (!fs.existsSync(localPath)) {
              writeUtf8NoBom(localPath, remoteFile.content);
              if (sha256Text(fs.readFileSync(localPath, 'utf8')) !== remoteSha) {
                throw new Error(`SUBCARD_STATE_SHA_MISMATCH: ${safeRel}`);
              }
              return { status: 'pulled_state', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
            }
            if (isReadme) {
              const localReadmeSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
              if (localReadmeSha === remoteSha && syncState.files[safeRel]?.remote_blob_sha !== remoteBlobSha) {
                return { status: 'baseline', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
              }
              return { status: 'unchanged', relPath: safeRel };
            }
            const localSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
            if (localSha !== remoteSha) {
              const arb = resolveConflict(ctx, {
                relative_path: safeRel,
                incoming_content: remoteFile.content,
                source_label: `remote@${remoteHeadShortSha}`,
              });
              return { status: 'state_conflict', relPath: safeRel, conflict: arb };
            }
            if (syncState.files[safeRel]?.last_pulled_sha256 !== remoteSha || syncState.files[safeRel]?.remote_blob_sha !== remoteBlobSha) {
              return { status: 'baseline', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
            }
            return { status: 'unchanged', relPath: safeRel };
          }

          // Static versioned methods/ or subcard.json: never touches state/
          if (!fs.existsSync(localPath)) {
            writeUtf8NoBom(localPath, remoteFile.content);
            if (sha256Text(fs.readFileSync(localPath, 'utf8')) !== remoteSha) {
              throw new Error(`SUBCARD_METHOD_SHA_MISMATCH: ${safeRel}`);
            }
            return { status: 'pulled_method', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
          }
          const localSha = sha256Text(fs.readFileSync(localPath, 'utf8'));
          const lastPulled = syncState.files[safeRel]?.last_pulled_sha256 || '';
          const lastBlob = syncState.files[safeRel]?.remote_blob_sha || '';
          if (localSha !== remoteSha) {
            if (!lastPulled || localSha === lastPulled) {
              writeUtf8NoBom(localPath, remoteFile.content);
              if (sha256Text(fs.readFileSync(localPath, 'utf8')) !== remoteSha) {
                throw new Error(`SUBCARD_METHOD_SHA_MISMATCH: ${safeRel}`);
              }
              return { status: 'pulled_method', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
            }
            return { status: 'dirty_preserved', relPath: safeRel };
          }
          if (lastPulled !== remoteSha || lastBlob !== remoteBlobSha) {
            return { status: 'baseline', relPath: safeRel, sha256: remoteSha, remoteBlobSha };
          }
          return { status: 'unchanged', relPath: safeRel };
        });

        for (const o of subOutcomes) {
          if (!o) continue;
          if (o.status === 'pulled_method') {
            pulledSubcardMethods.push(o.relPath);
            recordBaseline(o.relPath, o.sha256, o.remoteBlobSha);
          } else if (o.status === 'pulled_state') {
            pulledSubcardState.push(o.relPath);
            recordBaseline(o.relPath, o.sha256, o.remoteBlobSha);
          } else if (o.status === 'baseline') {
            recordBaseline(o.relPath, o.sha256, o.remoteBlobSha);
          } else if (o.status === 'state_conflict') {
            conflictsResolved.push(o.conflict);
          } else if (o.status === 'skipped') {
            skippedSubcards.push({ path: o.relPath, reason: o.reason });
          } else if (o.status === 'skipped_methods') {
            skippedSubcardMethodsCount += 1;
          }
        }
      }
    }

    // B3: Incremental staging/ sync (append-only for new proposals + privacy/filename check)
    const remoteStagingEntries = treeLoaded
      ? remoteTree
          .filter((t) => t.path.startsWith('staging/') && !t.path.slice('staging/'.length).includes('/'))
          .map((t) => ({ name: t.path.slice('staging/'.length), type: 'file', sha: t.sha }))
      : await remote.listDir('staging');
    if (remoteStagingEntries.length > 0) {
      const localStagingDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'staging'));
      fs.mkdirSync(localStagingDir, { recursive: true });
      for (const item of remoteStagingEntries) {
        if (item.type !== 'file') continue;
        if (item.name.toLowerCase() === 'readme.md') continue;
        let safeStageName;
        try {
          safeStageName = assertSafeSegment(item.name, 'staging_file');
        } catch (err) {
          skippedStaging.push({ filename: item.name, reason: err.message });
          continue;
        }
        if (bootstrapSkippedSet.has(`staging/${safeStageName}`)) {
          continue;
        }
        const localStagePath = assertWithinRoot(ctx.vaultRoot, path.join(localStagingDir, safeStageName));
        if (fs.existsSync(localStagePath)) {
          if (item.sha) {
            try {
              if (gitBlobSha1(fs.readFileSync(localStagePath, 'utf8')) === item.sha) treeSkippedFiles += 1;
            } catch {}
          }
          continue;
        }
        const remoteStageFile = await remote.readFileText(`staging/${safeStageName}`);
        if (!remoteStageFile.exists || typeof remoteStageFile.content !== 'string') continue;
        downloadedFiles += 1;
        const privacyHits = scanPrivacyAndSecrets(remoteStageFile.content);
        if (privacyHits.length > 0) {
          skippedStaging.push({
            filename: safeStageName,
            reason: `PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`,
          });
          continue;
        }
        const expectedStageSha = sha256Text(remoteStageFile.content);
        writeUtf8NoBom(localStagePath, remoteStageFile.content);
        const readbackStageSha = sha256Text(fs.readFileSync(localStagePath, 'utf8'));
        if (readbackStageSha !== expectedStageSha) {
          throw new Error(`STAGING_PULL_SHA_MISMATCH: ${safeStageName}`);
        }
        pulledStaging.push({
          filename: safeStageName,
          path: localStagePath,
          sha256: readbackStageSha,
        });
      }
    }

    const elapsedMs = Date.now() - tStart;
    const stagingCountAfter = countStagingItems(ctx.vaultRoot);
    const schemaVerStatus = detectSchemaStatus(remoteIndex.version);
    const hasIncompleteOrSkipped =
      Boolean(skippedIndex) ||
      skippedTimeline.length > 0 ||
      Boolean(skippedHandoff) ||
      skippedStaging.length > 0 ||
      skippedModules.length > 0 ||
      skippedSubcards.length > 0 ||
      (bootstrapInfo?.skipped_bootstrap?.length || 0) > 0;
    if (!hasIncompleteOrSkipped && remoteActiveCard !== 'starter-disc') {
      if (
        syncState.last_synced_remote_head !== remoteHeadSha ||
        syncState.last_synced_repo !== repo ||
        syncState.last_synced_branch !== branch ||
        syncState.last_synced_card !== remoteActiveCard ||
        syncState.last_synced_schema_status !== schemaVerStatus ||
        Boolean(syncState.last_synced_skip_subcard_methods) !== skipSubcardMethods
      ) {
        syncState.last_synced_remote_head = remoteHeadSha;
        syncState.last_synced_repo = repo;
        syncState.last_synced_branch = branch;
        syncState.last_synced_card = remoteActiveCard;
        syncState.last_synced_schema_status = schemaVerStatus;
        syncState.last_synced_skip_subcard_methods = skipSubcardMethods;
        syncStateDirty = true;
      }
    } else if (syncState.last_synced_remote_head) {
      syncState.last_synced_remote_head = '';
      syncStateDirty = true;
    }
    syncState.last_sync_elapsed_ms = elapsedMs;
    syncState.last_sync_tree_skipped_files = treeSkippedFiles;
    syncState.last_sync_downloaded_files = downloadedFiles;
    syncState.last_sync_at = now.iso;
    syncStateDirty = true;

    if (syncStateDirty) {
      writeSyncState(ctx.vaultRoot, syncState);
    }

    refreshPendingEvolutionNotice(ctx);

    const pullResult = {
      ok: true,
      short_circuited: false,
      channel: `${modePrefix}@${remoteHeadShortSha}`,
      offline_fallback: false,
      remote_schema_status: schemaVerStatus,
      github_repo: repo,
      github_branch: branch,
      remote_head_short_sha: remoteHeadShortSha,
      local_index_short_sha: localIndexSha,
      active_card: localIndex?.active_card || remoteActiveCard,
      remote_active_card: remoteActiveCard,
      pulled_timeline: pulledTimeline,
      skipped_timeline: skippedTimeline,
      conflicts_resolved: conflictsResolved,
      pulled_handoff: pulledHandoff,
      pulled_staging: pulledStaging,
      staging_count: stagingCountAfter,
      elapsed_ms: elapsedMs,
      tree_skipped_files: treeSkippedFiles,
      downloaded_files: downloadedFiles,
    };
    if (pulledIndex) pullResult.pulled_index = true;
    if (skippedIndex) pullResult.skipped_index = skippedIndex;
    if (pulledModules.length > 0) pullResult.pulled_modules = pulledModules;
    if (skippedModules.length > 0) pullResult.skipped_modules = skippedModules;
    if (pulledSubcardMethods.length > 0) pullResult.pulled_subcard_methods = pulledSubcardMethods;
    if (pulledSubcardState.length > 0) pullResult.pulled_subcard_state = pulledSubcardState;
    if (skippedSubcards.length > 0) pullResult.skipped_subcards = skippedSubcards;
    if (skippedSubcardMethodsCount > 0) pullResult.skipped_subcard_methods_count = skippedSubcardMethodsCount;
    if (skippedHandoff) pullResult.skipped_handoff = skippedHandoff;
    if (skippedStaging.length > 0) pullResult.skipped_staging = skippedStaging;
    if (bootstrapInfo) {
      pullResult.bootstrapped_card = bootstrapInfo.bootstrapped_card;
      pullResult.bootstrapped_files_count = bootstrapInfo.bootstrapped_files_count;
      if (bootstrapInfo.skipped_bootstrap.length > 0) {
        pullResult.skipped_bootstrap = bootstrapInfo.skipped_bootstrap;
      }
    }
    return pullResult;
  } catch (err) {
    const authHeaderPresent =
      typeof err?.authHeaderPresent === 'boolean'
        ? err.authHeaderPresent
        : typeof remote?.authHeaderPresent === 'boolean'
          ? remote.authHeaderPresent
          : Boolean(getConfiguredGithubToken());
    const safeReasonMsg = redactTokenFromText(err?.message || String(err), getConfiguredGithubToken());
    return {
      ok: true,
      channel: `local-fallback@${now.date}`,
      offline_fallback: true,
      remote_schema_status: 'unreachable',
      reason: `remote_unreachable: ${safeReasonMsg}`,
      auth_header_present: authHeaderPresent,
      vault_root: ctx.vaultRoot,
      active_card: localIndex?.active_card || 'starter-disc',
      local_index_short_sha: localIndexSha,
      staging_count: stagingCount,
      elapsed_ms: Date.now() - tStart,
      tree_skipped_files: 0,
      downloaded_files: 0,
    };
  }
}

const PROTECTED_HOT_FILE_RE = /(?:^|\/)(?:core\.md|style_examples\.md|HANDOFF\.md|ACTIVE\.md)$/i;

function resolveCardModulePayload(cardDir, rawModule, offset = 0, maxTotalJsonBytes = 6000, readMode = 'full') {
  const cleanMod = assertSafeRelativePath(String(rawModule || '').trim()).replace(/^\/+/, '');
  const wantSkeleton = String(readMode || 'full').trim().toLowerCase() === 'skeleton';
  const candidateTargets = [
    cleanMod,
    cleanMod.endsWith('.md') || cleanMod.endsWith('.json') ? null : `${cleanMod}.md`,
  ].filter(Boolean);

  let resolvedFull = null;
  let resolvedRel = null;
  for (const cand of candidateTargets) {
    const full = assertWithinRoot(cardDir, path.join(cardDir, ...cand.split('/')));
    if (fs.existsSync(full)) {
      if (fs.statSync(full).isDirectory()) {
        const subFiles = fs
          .readdirSync(full, { withFileTypes: true })
          .filter((e) => e.isFile() && (e.name.endsWith('.md') || e.name.endsWith('.json')))
          .map((e) => e.name)
          .sort();
        // Prefer map.md + rules.md order if present
        subFiles.sort((a, b) => {
          const rank = (n) => (n === 'map.md' ? 0 : n === 'rules.md' ? 1 : 2);
          return rank(a) - rank(b) || a.localeCompare(b);
        });
        const parts = subFiles.map((fn) => {
          const fp = assertWithinRoot(cardDir, path.join(full, fn));
          return `<!-- file: ${cand}/${fn} -->\n${fs.readFileSync(fp, 'utf8').trimEnd()}`;
        });
        resolvedFull = full;
        resolvedRel = `${cand}/`;
        const joined = parts.join('\n\n') + '\n';
        if (wantSkeleton && !subFiles.some((fn) => PROTECTED_HOT_FILE_RE.test(fn))) {
          const skel = extractMarkdownSkeleton(joined, Math.max(400, maxTotalJsonBytes - 520));
          return {
            ...sliceModulePayload(resolvedRel, skel, offset, maxTotalJsonBytes),
            content_mode: 'skeleton',
            full_bytes: Buffer.byteLength(joined, 'utf8'),
          };
        }
        return sliceModulePayload(resolvedRel, joined, offset, maxTotalJsonBytes);
      }
      if (fs.statSync(full).isFile()) {
        resolvedFull = full;
        resolvedRel = cand;
        break;
      }
    }
  }
  if (!resolvedFull) {
    throw new Error(`MODULE_NOT_FOUND: "${cleanMod}" does not exist in card`);
  }
  const content = fs.readFileSync(resolvedFull, 'utf8');
  if (wantSkeleton) {
    if (PROTECTED_HOT_FILE_RE.test(resolvedRel)) {
      return {
        ...sliceModulePayload(resolvedRel, content, offset, maxTotalJsonBytes),
        content_mode: 'full',
        skeleton_bypassed_protected_hot_file: true,
      };
    }
    const skel = extractMarkdownSkeleton(content, Math.max(400, maxTotalJsonBytes - 520));
    return {
      ...sliceModulePayload(resolvedRel, skel, offset, maxTotalJsonBytes),
      content_mode: 'skeleton',
      full_bytes: Buffer.byteLength(content, 'utf8'),
    };
  }
  return sliceModulePayload(resolvedRel, content, offset, maxTotalJsonBytes);
}

function sliceModulePayload(moduleRel, fullContent, offset = 0, maxTotalJsonBytes = 6000) {
  const safeOffset = Math.max(0, Number.isFinite(Number(offset)) ? Number.parseInt(String(offset), 10) : 0);
  const totalChars = fullContent.length;
  const totalBytes = Buffer.byteLength(fullContent, 'utf8');
  const slicedRaw = fullContent.slice(safeOffset);
  // Reserve ~500 bytes for JSON envelope fields
  const contentBudget = Math.max(400, maxTotalJsonBytes - 520);
  let out = '';
  for (const ch of slicedRaw) {
    const next = out + ch;
    if (Buffer.byteLength(JSON.stringify(next), 'utf8') > contentBudget) break;
    out = next;
  }
  const nextOffset = safeOffset + out.length;
  const truncated = nextOffset < totalChars;
  return {
    module: moduleRel,
    content: out,
    offset: safeOffset,
    next_offset: truncated ? nextOffset : null,
    truncated,
    total_chars: totalChars,
    total_bytes: totalBytes,
    sha256: sha256Text(fullContent),
  };
}

async function handleReadActiveCard(ctx, args = {}, opts = {}) {
  const hasRefHash = args.ref_hash !== undefined && args.ref_hash !== null && String(args.ref_hash).trim() !== '';
  if (hasRefHash) {
    const ccrRes = readCcrEntry(args.ref_hash, {
      homeDir: getLzhHubHomeDir(),
      query: typeof args.query === 'string' ? args.query : '',
    });
    const sliced = sliceModulePayload(`ccr-cache/${ccrRes.ref_hash}`, ccrRes.text, args.offset || 0, 6000);
    return {
      ok: true,
      mode: 'ccr_rehydrate',
      ref_hash: ccrRes.ref_hash,
      source: ccrRes.source,
      kind: ccrRes.kind,
      raw_bytes: ccrRes.raw_bytes,
      filtered: ccrRes.filtered,
      query: ccrRes.query,
      total_lines: ccrRes.total_lines,
      matched_lines: ccrRes.matched_lines,
      cleaned_expired: ccrRes.cleaned_expired,
      ...sliced,
    };
  }

  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  let hasVaultIndex = fs.existsSync(indexPath);
  let indexData = hasVaultIndex ? readJsonFile(indexPath) : null;

  const hasRemoteSource = Boolean(ctx.mount.github_repo) || Boolean(process.env.LZH_HUB_MOCK_REMOTE_DIR);
  const isModuleRead = typeof args.module === 'string' && args.module.trim().length > 0;
  const skipRemoteForModule = isModuleRead && !args.force_sync;
  const shouldSyncRemote =
    !args.skip_remote &&
    !skipRemoteForModule &&
    Boolean(ctx.mount.sync_before_read) &&
    hasRemoteSource &&
    (ctx.mount.mode === 'hybrid' || ctx.mount.mode === 'github');

  let channel = skipRemoteForModule ? 'local-module' : 'local';
  let syncSummary = null;
  if (shouldSyncRemote) {
    const pullRes = await handlePullLatest(ctx, {});
    channel = pullRes.channel || 'local';
    syncSummary = {
      remote_schema_status: pullRes.remote_schema_status || null,
    };
    if (pullRes.short_circuited) {
      syncSummary.short_circuited = true;
    }
    if (pullRes.bootstrapped_card) {
      syncSummary.bootstrapped_card = pullRes.bootstrapped_card;
    }
    if (Array.isArray(pullRes.pulled_timeline) && pullRes.pulled_timeline.length > 0) {
      syncSummary.pulled_timeline_count = pullRes.pulled_timeline.length;
    }
    if (Array.isArray(pullRes.skipped_timeline) && pullRes.skipped_timeline.length > 0) {
      syncSummary.skipped_timeline_count = pullRes.skipped_timeline.length;
    }
    if (Array.isArray(pullRes.conflicts_resolved) && pullRes.conflicts_resolved.length > 0) {
      syncSummary.conflicts_count = pullRes.conflicts_resolved.length;
    }
    if (pullRes.pulled_handoff) {
      syncSummary.pulled_handoff = true;
    }
    if (Array.isArray(pullRes.pulled_staging) && pullRes.pulled_staging.length > 0) {
      syncSummary.pulled_staging_count = pullRes.pulled_staging.length;
    }
    if (typeof pullRes.auth_header_present === 'boolean') {
      syncSummary.auth_header_present = pullRes.auth_header_present;
    }
    if (args.include_sync_stats === true) {
      if (typeof pullRes.elapsed_ms === 'number') syncSummary.elapsed_ms = pullRes.elapsed_ms;
      if (typeof pullRes.tree_skipped_files === 'number') syncSummary.tree_skipped_files = pullRes.tree_skipped_files;
      if (typeof pullRes.downloaded_files === 'number') syncSummary.downloaded_files = pullRes.downloaded_files;
    }
    // B1: Re-read hub.index.json after remote sync / cold bootstrap
    hasVaultIndex = fs.existsSync(indexPath);
    indexData = hasVaultIndex ? readJsonFile(indexPath) : null;
  }

  let requestedCardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  let cardDir = null;
  let fallbackUsed = false;
  let fallbackReason = null;

  if (requestedCardId === 'starter-disc' || !hasVaultIndex) {
    cardDir = ctx.starterDir;
    if (!hasVaultIndex && requestedCardId !== 'starter-disc') {
      fallbackUsed = true;
      fallbackReason = 'vault_index_missing: fell back to built-in readonly starter-disc';
      requestedCardId = 'starter-disc';
    }
  } else {
    const candidateDir = assertWithinRoot(
      ctx.vaultRoot,
      path.join(ctx.vaultRoot, 'cards', requestedCardId)
    );
    const candidateManifestPath = path.join(candidateDir, 'card.json');
    if (!fs.existsSync(candidateManifestPath)) {
      fallbackUsed = true;
      fallbackReason = `card_not_found(${requestedCardId}): fell back to built-in readonly starter-disc`;
      cardDir = ctx.starterDir;
      requestedCardId = 'starter-disc';
    } else {
      const candidateManifest = readJsonFile(candidateManifestPath);
      if (!isPlayerCompatible(candidateManifest.min_player_version, PLAYER_VERSION)) {
        fallbackUsed = true;
        fallbackReason = `incompatible_min_player_version: card "${requestedCardId}" requires ${candidateManifest.min_player_version}, player is ${PLAYER_VERSION}; fell back to readonly starter-disc`;
        cardDir = ctx.starterDir;
        requestedCardId = 'starter-disc';
      } else {
        cardDir = candidateDir;
      }
    }
  }

  const cardManifest = readJsonFile(path.join(cardDir, 'card.json'));
  const shortSha = computeCardShortSha(cardDir);

  if (isModuleRead) {
    const cleanModArg = assertSafeRelativePath(String(args.module || '').trim()).replace(/^\/+/, '');
    const modBaseDir = cleanModArg.startsWith('subcards/') && cardManifest.card_id !== 'starter-disc'
      ? ctx.vaultRoot
      : cardDir;
    const modMode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : 'full';
    const modRes = resolveCardModulePayload(modBaseDir, args.module, args.offset || 0, 6000, modMode);
    const out = {
      ok: true,
      mode: 'module',
      channel,
      card_id: cardManifest.card_id,
      version: cardManifest.version,
      ...modRes,
    };
    if (fallbackUsed) {
      out.fallback_used = true;
      out.fallback_reason = fallbackReason;
    }
    return out;
  }

  const corePath = path.join(cardDir, 'profile', 'core.md');
  const stylePath = path.join(cardDir, 'profile', 'style_examples.md');
  const coreMd = fs.existsSync(corePath) ? fs.readFileSync(corePath, 'utf8') : '';
  const styleMd = fs.existsSync(stylePath) ? fs.readFileSync(stylePath, 'utf8') : '';
  const timeline = readTimelineEntries(cardDir, 5);
  const stagingCount = countStagingItems(ctx.vaultRoot);

  let boxContent = null;
  let loadedBox = '待判';
  if (args.box) {
    const safeBox = assertSafeSegment(args.box, 'box');
    const boxFile = path.join(cardDir, 'boxes', `${safeBox}.md`);
    if (fs.existsSync(boxFile)) {
      boxContent = fs.readFileSync(boxFile, 'utf8');
      loadedBox = safeBox;
    }
  }

  const receipt = `[LZH-hub 已挂盘] 通道=${channel} | 卡=${cardManifest.card_id} | 版本=${cardManifest.version}@${shortSha} | 盒=${loadedBox} | 日记=${timeline.totalActive}/${timeline.latestFile} | 待生效=${stagingCount}`;
  const cardToc = buildCardToc(cardDir, cardManifest.card_id === 'starter-disc' ? null : ctx.vaultRoot);

  const boxesList = Array.isArray(cardManifest.boxes) ? cardManifest.boxes : [];
  const result = {
    ok: true,
    receipt,
    channel,
    card_id: cardManifest.card_id,
    staging_count: stagingCount,
    core_md: coreMd,
    style_examples_md: styleMd,
    timeline_active_count: timeline.totalActive,
    recent_timeline: timeline.entries,
    card_toc: cardToc,
  };
  if (fallbackUsed) result.fallback_used = true;
  if (cardManifest.readonly) result.readonly = true;
  if (boxesList.length > 0) result.manifest = { boxes: boxesList };
  if (syncSummary) result.sync_summary = syncSummary;
  if (fallbackReason) result.fallback_reason = fallbackReason;
  if (boxContent !== null) {
    result.loaded_box = loadedBox;
    result.box_content = boxContent;
  }
  const budgetCap = Math.max(0, 9600 - (Number(opts.budgetReserveBytes) || 0));
  const fullHandoffProbe = extractHandoffSummary(cardDir, 500);
  const needNextStep = fullHandoffProbe.includes('下一步:');
  const applyHandoffBudget = () => {
    delete result.handoff_summary;
    const baseBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
    let maxSummaryBytes = boxContent !== null ? 500 : Math.min(500, Math.max(0, budgetCap - baseBytes - 24));
    let handoffSummary = maxSummaryBytes > 0 ? extractHandoffSummary(cardDir, maxSummaryBytes) : '';
    if (handoffSummary) {
      result.handoff_summary = handoffSummary;
      let totalBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
      while (boxContent === null && totalBytes > budgetCap && maxSummaryBytes > 0) {
        const over = totalBytes - budgetCap;
        maxSummaryBytes = Math.max(0, maxSummaryBytes - Math.max(over + 8, 16));
        handoffSummary = maxSummaryBytes > 0 ? extractHandoffSummary(cardDir, maxSummaryBytes) : '';
        if (handoffSummary) {
          result.handoff_summary = handoffSummary;
          totalBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
        } else {
          delete result.handoff_summary;
          break;
        }
      }
      if (boxContent === null && Buffer.byteLength(JSON.stringify(result), 'utf8') > budgetCap) {
        delete result.handoff_summary;
      }
    }
  };

  applyHandoffBudget();

  if (boxContent === null && Buffer.byteLength(JSON.stringify(result), 'utf8') > budgetCap) {
    result.timeline_trimmed_for_budget = true;
    while (result.recent_timeline.length > 1) {
      result.recent_timeline.pop();
      applyHandoffBudget();
      const withinCap = Buffer.byteLength(JSON.stringify(result), 'utf8') <= budgetCap;
      const hasNext = !needNextStep || String(result.handoff_summary || '').includes('下一步:');
      if (withinCap && hasNext) break;
    }
    if (Buffer.byteLength(JSON.stringify(result), 'utf8') > budgetCap && result.recent_timeline.length === 1) {
      const reserveForNext = needNextStep ? 180 : 0;
      const singleItem = result.recent_timeline[0];
      result.recent_timeline = [];
      const noTlBytes = Buffer.byteLength(JSON.stringify(result), 'utf8');
      const availForEntry = Math.max(0, budgetCap - noTlBytes - reserveForNext - 48);
      if (availForEntry > 32) {
        result.recent_timeline = [{ ...singleItem, content: trimUtf8Bytes(String(singleItem.content || ''), availForEntry) }];
      }
      applyHandoffBudget();
    }
  }

  return result;
}

function handleListCards(ctx) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const activeCard = indexData?.active_card || 'starter-disc';

  const starterManifest = readJsonFile(path.join(ctx.starterDir, 'card.json'));
  const vaultCards = [];
  const cardsRoot = path.join(ctx.vaultRoot, 'cards');
  if (fs.existsSync(cardsRoot)) {
    for (const entry of fs.readdirSync(cardsRoot)) {
      const cardDir = path.join(cardsRoot, entry);
      const mPath = path.join(cardDir, 'card.json');
      if (fs.statSync(cardDir).isDirectory() && fs.existsSync(mPath)) {
        const m = readJsonFile(mPath);
        vaultCards.push({
          card_id: m.card_id || entry,
          display_name: m.display_name || entry,
          version: m.version,
          min_player_version: m.min_player_version,
          compatible: isPlayerCompatible(m.min_player_version, PLAYER_VERSION),
          readonly: Boolean(m.readonly),
          active: (m.card_id || entry) === activeCard,
        });
      }
    }
  }

  const templates = [];
  if (fs.existsSync(ctx.templatesDir)) {
    for (const entry of fs.readdirSync(ctx.templatesDir)) {
      const tDir = path.join(ctx.templatesDir, entry);
      if (fs.statSync(tDir).isDirectory()) {
        templates.push(entry);
      }
    }
  }

  return {
    ok: true,
    player_version: PLAYER_VERSION,
    vault_root: ctx.vaultRoot,
    active_card: activeCard,
    default_starter: {
      card_id: starterManifest.card_id,
      display_name: starterManifest.display_name,
      version: starterManifest.version,
      readonly: true,
      active: activeCard === 'starter-disc',
    },
    vault_cards: vaultCards,
    templates,
  };
}

function handleListSubcards(ctx) {
  const cpManifest = readCardpackManifest(ctx.vaultRoot);
  const entries = Array.isArray(cpManifest?.subcards) ? [...cpManifest.subcards] : [];
  const seen = new Set(entries.map((e) => e.id));
  const subcardsRoot = path.join(ctx.vaultRoot, 'subcards');
  if (fs.existsSync(subcardsRoot) && fs.statSync(subcardsRoot).isDirectory()) {
    for (const dirEntry of fs.readdirSync(subcardsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!dirEntry.isDirectory() || dirEntry.name.startsWith('.')) continue;
      if (!seen.has(dirEntry.name)) {
        entries.push({ id: dirEntry.name, path: `subcards/${dirEntry.name}` });
      }
    }
  }
  const subcards = entries.map((e) => {
    const s = collectSubcardStats(ctx.vaultRoot, e);
    return {
      id: s.id,
      name: s.name,
      version: s.version,
      path: s.path,
      mutability: s.mutability,
      exists: s.exists,
      total_bytes: s.total_bytes,
      total_mb: s.total_mb,
      size_budget_mb: s.size_budget_mb,
      within_budget: s.within_budget,
      methods_files: s.methods.files_count,
      methods_bytes: s.methods.bytes,
      skills_count: s.methods.skills_count,
      state_slots: s.state.slots,
      state_entries_count: s.state.entries_count,
      state_bytes: s.state.bytes,
    };
  });
  return {
    ok: true,
    player_version: PLAYER_VERSION,
    has_cardpack_manifest: Boolean(cpManifest),
    schema_version: cpManifest?.schema_version || null,
    main_card: cpManifest?.main_card || null,
    extensible_slots: Boolean(cpManifest?.extensible_slots),
    subcards_count: subcards.length,
    subcards,
  };
}

function handleInspectSubcard(ctx, args = {}) {
  const cpManifest = readCardpackManifest(ctx.vaultRoot);
  const entries = Array.isArray(cpManifest?.subcards) ? cpManifest.subcards : [];
  const targetId = args.subcard_id
    ? assertSafeSegment(args.subcard_id, 'subcard_id')
    : (entries[0]?.id || 'weapons-pack');
  const matched = entries.find((e) => e.id === targetId) || { id: targetId, path: `subcards/${targetId}` };
  const stats = collectSubcardStats(ctx.vaultRoot, matched);
  if (!stats.exists) {
    throw new Error(`SUBCARD_NOT_FOUND: ${targetId}`);
  }
  return {
    ok: true,
    player_version: PLAYER_VERSION,
    ...stats,
  };
}

function handleSwitchCard(ctx, args = {}) {
  const targetId = assertSafeSegment(args.card_id, 'card_id');
  const indexPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'hub.index.json'));
  if (!fs.existsSync(indexPath)) {
    throw new Error('VAULT_INDEX_NOT_FOUND: hub.index.json does not exist in vault');
  }
  const indexData = readJsonFile(indexPath);

  let targetManifest;
  if (targetId === 'starter-disc') {
    targetManifest = readJsonFile(path.join(ctx.starterDir, 'card.json'));
  } else {
    const targetDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', targetId));
    const mPath = path.join(targetDir, 'card.json');
    if (!fs.existsSync(mPath)) {
      throw new Error(`CARD_NOT_FOUND: ${targetId}`);
    }
    targetManifest = readJsonFile(mPath);
  }

  if (!isPlayerCompatible(targetManifest.min_player_version, PLAYER_VERSION)) {
    throw new Error(
      `INCOMPATIBLE_CARD_VERSION: "${targetId}" requires ${targetManifest.min_player_version}, player is ${PLAYER_VERSION}`
    );
  }

  const previousCard = indexData.active_card;
  indexData.active_card = targetId;
  indexData.updated_at = formatNowLocal().iso;
  const serialized = JSON.stringify(indexData, null, 2) + '\n';
  writeUtf8NoBom(indexPath, serialized);
  const readbackSha = sha256Text(fs.readFileSync(indexPath, 'utf8'));

  return {
    ok: true,
    previous_card: previousCard,
    active_card: targetId,
    index_sha256: readbackSha,
  };
}

const STANDING_VALUES = new Set(['confirmed', 'tentative', 'withdrawn', 'superseded']);
const ORIGIN_VALUES = new Set(['user_explicit', 'verified_local', 'external_web', 'tool_output']);
const TRUST_TIER_VALUES = new Set(['trusted', 'unverified', 'untrusted']);

function handleAppendTimeline(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);

  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: card "${cardId}" is readonly`);
  }

  const entryType = String(args.type || '').trim();
  if (!TIMELINE_TYPES.has(entryType)) {
    throw new Error(`INVALID_TIMELINE_TYPE: "${entryType}" not in [${[...TIMELINE_TYPES].join('|')}]`);
  }

  const standing = String(args.standing || 'confirmed').trim().toLowerCase();
  if (!STANDING_VALUES.has(standing)) {
    throw new Error(`INVALID_STANDING: "${standing}" not in [confirmed|tentative|withdrawn|superseded]`);
  }

  const origin = args.origin ? String(args.origin).trim().toLowerCase() : 'verified_local';
  if (!ORIGIN_VALUES.has(origin)) {
    throw new Error(`INVALID_ORIGIN: "${origin}" not in [user_explicit|verified_local|external_web|tool_output]`);
  }
  const trustTier = args.trust_tier ? String(args.trust_tier).trim().toLowerCase() : 'trusted';
  if (!TRUST_TIER_VALUES.has(trustTier)) {
    throw new Error(`INVALID_TRUST_TIER: "${trustTier}" not in [trusted|unverified|untrusted]`);
  }

  let strippedInvisibleCount = 0;
  const cleanField = (val) => {
    const r = stripInvisibleUnicode(val);
    strippedInvisibleCount += r.count;
    return r.text;
  };

  const author = assertSafeSegment(cleanField(String(args.author || 'AI')), 'author').replace(/\s+/g, '');
  const shortTitle = assertSafeSegment(cleanField(String(args.short_title || '')), 'short_title').replace(/\s+/g, '');
  const obsoletes = cleanField(String(args.obsoletes || '无')).trim() || '无';
  const quote = cleanField(String(args.quote || '')).trim();
  const change = cleanField(String(args.change || '')).trim();
  const sourceRef = cleanField(String(args.source_ref || '')).trim();
  const lineageId = args.lineage_id ? cleanField(String(args.lineage_id)).trim() : '';
  const invalidAt = args.invalid_at ? cleanField(String(args.invalid_at)).trim() : '';
  const supersededBy = args.superseded_by ? cleanField(String(args.superseded_by)).trim() : '';
  if (!quote || !change) {
    throw new Error('MISSING_FIELDS: quote and change are required');
  }

  const combined = `${author}\n${shortTitle}\n${obsoletes}\n${quote}\n${change}\n${sourceRef}\n${lineageId}`;
  const privacyHits = scanPrivacyAndSecrets(combined);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const now = formatNowLocal();
  const timelineDir = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'timeline'));
  fs.mkdirSync(timelineDir, { recursive: true });

  let filename = `${now.fileStamp}_${author}_${shortTitle}.md`;
  let fullPath = assertWithinRoot(ctx.vaultRoot, path.join(timelineDir, filename));
  if (fs.existsSync(fullPath)) {
    filename = `${now.idStamp}_${author}_${shortTitle}.md`;
    fullPath = assertWithinRoot(ctx.vaultRoot, path.join(timelineDir, filename));
  }
  if (fs.existsSync(fullPath)) {
    throw new Error(`APPEND_ONLY_CONFLICT: file already exists (${filename})`);
  }

  const lines = [
    `时间：${now.dateTime}`,
    `类型：${entryType}`,
    `立场：${standing}`,
    `作废旧条：${obsoletes}`,
    `原话：${quote}`,
    `怎么改：${change}`,
    `origin：${origin}`,
    `trust_tier：${trustTier}`,
  ];
  if (lineageId) lines.push(`lineage_id：${lineageId}`);
  if (invalidAt) lines.push(`invalid_at：${invalidAt}`);
  if (supersededBy) lines.push(`superseded_by：${supersededBy}`);
  if (sourceRef) lines.push(`source_ref：${sourceRef}`);
  lines.push('');
  const content = lines.join('\n');

  writeUtf8NoBom(fullPath, content);
  const readback = fs.readFileSync(fullPath, 'utf8');
  const idxRes = refreshCardIndex(cardDir);
  refreshPendingEvolutionNotice(ctx);

  return {
    ok: true,
    card_id: cardId,
    standing,
    origin,
    trust_tier: trustTier,
    ...(lineageId ? { lineage_id: lineageId } : {}),
    ...(invalidAt ? { invalid_at: invalidAt } : {}),
    ...(supersededBy ? { superseded_by: supersededBy } : {}),
    stripped_invisible_count: strippedInvisibleCount,
    filename,
    path: fullPath,
    sha256: sha256Text(readback),
    content: readback,
    index_sha256: idxRes?.sha256 || null,
  };
}

function copyDirRecursive(srcDir, dstDir) {
  let fileCount = 0;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      fileCount += copyDirRecursive(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
      fileCount += 1;
    }
  }
  return fileCount;
}

function handleMigrateFromStarter(ctx, args = {}) {
  const newCardId = assertSafeSegment(args.new_card_id, 'new_card_id');
  if (!/^[a-zA-Z0-9_-]+$/.test(newCardId)) {
    throw new Error('INVALID_CARD_ID: only [a-zA-Z0-9_-] allowed');
  }
  if (newCardId === 'starter-disc') {
    throw new Error('READONLY_STARTER_LOCK: new_card_id cannot be starter-disc');
  }

  let targetVault = ctx.vaultRoot;
  if (args.target_vault_path) {
    const expanded = path.resolve(expandHome(args.target_vault_path));
    if (String(args.target_vault_path).includes('..')) {
      throw new Error('PATH_TRAVERSAL_BLOCKED: target_vault_path cannot contain ..');
    }
    assertNotStarterTarget(ctx.pluginRoot, expanded);
    targetVault = expanded;
  }

  const destCardDir = assertWithinRoot(targetVault, path.join(targetVault, 'cards', newCardId));
  assertNotStarterTarget(ctx.pluginRoot, destCardDir, newCardId);
  if (fs.existsSync(destCardDir)) {
    throw new Error(`CARD_ALREADY_EXISTS: ${newCardId}`);
  }

  const starterManifestBeforeSha = sha256Buffer(
    fs.readFileSync(path.join(ctx.starterDir, 'card.json'))
  );
  const copiedFiles = copyDirRecursive(ctx.starterDir, destCardDir);

  const now = formatNowLocal();
  const newManifestPath = path.join(destCardDir, 'card.json');
  const newManifest = readJsonFile(newManifestPath);
  newManifest.card_id = newCardId;
  newManifest.display_name = args.display_name || `${newCardId} 个人工作卡`;
  newManifest.owner = args.owner || 'user';
  newManifest.version = PLAYER_VERSION;
  newManifest.min_player_version = PLAYER_VERSION;
  newManifest.readonly = false;
  newManifest.migrated_from = `starter-disc/${PLAYER_VERSION}`;
  newManifest.created_at = now.iso;
  newManifest.budget = { ...(newManifest.budget || {}), core_max_rules: 30 };
  writeUtf8NoBom(newManifestPath, JSON.stringify(newManifest, null, 2) + '\n');

  const indexPath = assertWithinRoot(targetVault, path.join(targetVault, 'hub.index.json'));
  let indexData;
  if (fs.existsSync(indexPath)) {
    indexData = readJsonFile(indexPath);
  } else {
    indexData = {
      schema_version: `lzh-vault/${PLAYER_VERSION}`,
      version: PLAYER_VERSION,
      min_player_version: PLAYER_VERSION,
      active_card: newCardId,
      fallback_card: 'starter-disc',
      cards: [],
      updated_at: now.iso,
      updated_by: 'migrate_from_starter',
    };
  }
  if (!Array.isArray(indexData.cards)) indexData.cards = [];
  const existsIdx = indexData.cards.findIndex((c) => c.card_id === newCardId);
  const cardEntry = {
    card_id: newCardId,
    path: `cards/${newCardId}`,
    schema_version: newManifest.schema_version,
    version: newManifest.version,
    min_player_version: newManifest.min_player_version,
    readonly: false,
    migrated_from: newManifest.migrated_from,
    tags: ['migrated-from-starter'],
  };
  if (existsIdx >= 0) indexData.cards[existsIdx] = cardEntry;
  else indexData.cards.push(cardEntry);
  if (args.activate === true) {
    indexData.active_card = newCardId;
  }
  indexData.updated_at = now.iso;
  writeUtf8NoBom(indexPath, JSON.stringify(indexData, null, 2) + '\n');

  const starterManifestAfterSha = sha256Buffer(
    fs.readFileSync(path.join(ctx.starterDir, 'card.json'))
  );

  return {
    ok: true,
    new_card_id: newCardId,
    card_dir: destCardDir,
    copied_files: copiedFiles,
    migrated_from: newManifest.migrated_from,
    starter_unchanged: starterManifestBeforeSha === starterManifestAfterSha,
    starter_manifest_sha256: starterManifestAfterSha,
  };
}

function normalizeCoreRulesInput(coreRules, displayName) {
  let items = [];
  if (Array.isArray(coreRules)) {
    items = coreRules.map((r) => String(r ?? '').trim()).filter(Boolean);
    if (items.length < 1 || items.length > 30) {
      throw new Error(`INVALID_CORE_RULES: core_rules array must have 1..30 items (got ${items.length})`);
    }
    const numberedLines = items.map((item, idx) => {
      const stripped = item.replace(/^\d+\.\s+/, '').trim();
      if (!stripped) {
        throw new Error(`INVALID_CORE_RULES: rule #${idx + 1} is empty`);
      }
      if (/\r?\n\d+\.\s+/.test(stripped)) {
        throw new Error('INVALID_CORE_RULES: single rule item must not smuggle extra numbered rules');
      }
      return `${idx + 1}. ${stripped.replace(/\r?\n+/g, ' ')}`;
    });
    return {
      ruleCount: numberedLines.length,
      markdown: `# 个人宪章（${displayName}，硬限 ≤30 条）\n\n${numberedLines.join('\n')}\n`,
    };
  }

  if (typeof coreRules === 'string' && coreRules.trim()) {
    const clean = coreRules.replace(/\r\n/g, '\n').trim();
    const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);
    const alreadyNumbered = lines.filter((l) => /^\d+\.\s+/.test(l));
    if (alreadyNumbered.length > 0) {
      if (alreadyNumbered.length < 1 || alreadyNumbered.length > 30) {
        throw new Error(`INVALID_CORE_RULES: numbered rules must be 1..30 (got ${alreadyNumbered.length})`);
      }
      return {
        ruleCount: alreadyNumbered.length,
        markdown: clean.endsWith('\n') ? clean : `${clean}\n`,
      };
    }
    const rawRules = lines.filter((l) => !l.startsWith('#') && !l.startsWith('>'));
    if (rawRules.length < 1 || rawRules.length > 30) {
      throw new Error(`INVALID_CORE_RULES: rules must be 1..30 lines (got ${rawRules.length})`);
    }
    const numbered = rawRules.map((l, idx) => `${idx + 1}. ${l.replace(/^[-*•]\s+/, '').trim()}`);
    return {
      ruleCount: numbered.length,
      markdown: `# 个人宪章（${displayName}，硬限 ≤30 条）\n\n${numbered.join('\n')}\n`,
    };
  }

  throw new Error('INVALID_CORE_RULES: core_rules must be a non-empty array (1..30) or string');
}

function handleCreateCard(ctx, args = {}) {
  const rawCardId = assertSafeSegment(args.card_id, 'card_id');
  if (!/^[a-z0-9][a-z0-9-_]{1,31}$/.test(rawCardId)) {
    throw new Error('INVALID_CARD_ID: must match ^[a-z0-9][a-z0-9-_]{1,31}$');
  }
  if (rawCardId === 'starter-disc') {
    throw new Error('READONLY_STARTER_LOCK: cannot overwrite built-in starter-disc');
  }

  const displayName = String(args.display_name || '').trim();
  if (!displayName) {
    throw new Error('MISSING_FIELDS: display_name is required');
  }
  if (/[\r\n\0]/.test(displayName)) {
    throw new Error('INVALID_DISPLAY_NAME: display_name cannot contain newlines or null bytes');
  }
  const owner = String(args.owner || 'user').trim() || 'user';
  if (/[\r\n\0]/.test(owner)) {
    throw new Error('INVALID_OWNER: owner cannot contain newlines or null bytes');
  }
  const boxesTemplate = args.boxes_template === undefined ? 'none' : String(args.boxes_template).trim();
  if (boxesTemplate !== 'none' && boxesTemplate !== 'planner-4box') {
    throw new Error(`INVALID_BOXES_TEMPLATE: "${boxesTemplate}" must be "none" or "planner-4box"`);
  }
  const activate = Boolean(args.activate);

  const { ruleCount, markdown: coreMd } = normalizeCoreRulesInput(args.core_rules, displayName);
  const numberedCheck = coreMd.split(/\r?\n/).filter((l) => /^\d+\.\s+/.test(l.trim())).length;
  if (numberedCheck < 1 || numberedCheck > 30) {
    throw new Error(`INVALID_CORE_RULES: parsed rule count ${numberedCheck} out of 1..30 range`);
  }

  const styleMd =
    typeof args.style_examples_md === 'string' && args.style_examples_md.trim()
      ? args.style_examples_md.replace(/\r\n/g, '\n').trimEnd() + '\n'
      : `# 风格与回复样张（${displayName}）\n\n> 按需补充正反样张。\n`;

  const termsMd =
    typeof args.terms_md === 'string' && args.terms_md.trim()
      ? args.terms_md.replace(/\r\n/g, '\n').trimEnd() + '\n'
      : `# 常用术语与指代（${displayName}）\n\n| 口语/缩写 | 实际指代 | 备注 |\n|---|---|---|\n`;

  // Enforce 0 privacy/secret hits across ALL inputs
  const allInputText = [rawCardId, displayName, owner, coreMd, styleMd, termsMd].join('\n');
  const privacyHits = scanPrivacyAndSecrets(allInputText);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const cardsRoot = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards'));
  const destCardDir = assertWithinRoot(ctx.vaultRoot, path.join(cardsRoot, rawCardId));
  assertNotStarterTarget(ctx.pluginRoot, destCardDir, rawCardId);
  if (fs.existsSync(destCardDir)) {
    throw new Error(`CARD_ALREADY_EXISTS: ${rawCardId}`);
  }

  const indexPath = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'hub.index.json'));
  const existingIndex = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  if (existingIndex && Array.isArray(existingIndex.cards) && existingIndex.cards.some((c) => c.card_id === rawCardId)) {
    throw new Error(`CARD_ALREADY_EXISTS: ${rawCardId} already registered in hub.index.json`);
  }

  const now = formatNowLocal();
  const hasBoxes = boxesTemplate === 'planner-4box';
  const manifestObj = {
    schema_version: `lzh-card/${PLAYER_VERSION}`,
    card_id: rawCardId,
    display_name: displayName,
    owner,
    version: PLAYER_VERSION,
    min_player_version: PLAYER_VERSION,
    readonly: false,
    has_boxes: hasBoxes,
    boxes: hasBoxes ? ['order', 'verify', 'research', 'output'] : [],
    partitions: {
      profile: 'profile/',
      models: 'models/',
      timeline: 'timeline/',
      evals: 'evals/',
      ...(hasBoxes ? { boxes: 'boxes/' } : {}),
    },
    budget: {
      core_max_rules: 30,
      recent_timeline_read: 5,
      distill_trigger_entries: 30,
      archive_idle_days: 90,
    },
    created_at: now.iso,
    created_by: 'create_card',
  };

  const routingSrc = path.join(ctx.starterDir, 'models', 'routing_profile.json');
  const examSrc = path.join(ctx.starterDir, 'evals', 'exam_100.md');
  const routingText = fs.existsSync(routingSrc)
    ? fs.readFileSync(routingSrc, 'utf8')
    : JSON.stringify({ schema_version: `lzh-models/${PLAYER_VERSION}`, version: PLAYER_VERSION, min_player_version: PLAYER_VERSION, observed_profiles: [] }, null, 2) + '\n';
  const examText = fs.existsSync(examSrc)
    ? fs.readFileSync(examSrc, 'utf8')
    : '# 三层混合活尺子通用基准卷（100 分制）\n\n> 过线标准：总分 >= 90 且红线失误 = 0。\n';

  const scoreLogText = [
    `# 独立裁判跑分台账（${rawCardId}）`,
    '',
    '> 严禁自评：`scorer` 必须为独立于 `tested_model` 的裁判；通过门槛：总分 ≥ 90 且红线失误 = 0。',
    '',
    '| 日期 | 卡名 | 版本 | 被测模型 (`tested_model`) | 独立裁判 (`scorer`) | 总分 | 红线失误 | 判定 | 备注 |',
    '|---|---|---|---|---|---|---|---|---|',
    '',
  ].join('\n');

  const timelineReadmeText = [
    `# ${rawCardId} 成长日记区（只增不改）`,
    '',
    '- 每天/每次纠正与踩坑按「一条一文件、只增不改」写入本目录：',
    '  - 文件名：`YYYYMMDD-HHMM_<记录者>_<四字短题>.md`',
    '  - 固定 5 字段：`时间：` / `类型：` / `作废旧条：` / `原话：` / `怎么改：`',
    '- 每次开工读取最近 5 条未作废日记；满 30 条调用 `stage_distill` 聚合蒸馏进 `staging/`。',
    '',
  ].join('\n');

  const handoffText = [
    `# 跨 Agent 活态交接单（${rawCardId}，严格 ≤60 行）`,
    '',
    '## 交接元信息',
    `- 时间：${now.dateTime}`,
    '- 上一宿主与模型：create_card 初始化',
    '- 所在设备：本机',
    '',
    '## 当前目标',
    `- 使用 ${displayName}（${rawCardId}）开展协作任务。`,
    '',
    '## 已完成项',
    '- 已通过 create_card 原子生成标准四分区与独立考卷台账。',
    '',
    '## 已踩死路（下个 AI 勿重复踩坑）',
    '- 禁写入隐私密钥、证件号或未脱敏手机号；改宪章须走 stage_distill 与双闸 promote_staging。',
    '',
    '## 下一个 AI 接手第一步',
    '- 调用 read_active_card 核对动态回执与当前宪章规则后开工。',
    '',
  ].join('\n');

  fs.mkdirSync(cardsRoot, { recursive: true });
  const tmpStageDir = assertWithinRoot(
    ctx.vaultRoot,
    path.join(cardsRoot, `.tmp_create_${rawCardId}_${now.idStamp}_${crypto.randomBytes(3).toString('hex')}`)
  );

  let promotedCardDir = false;
  try {
    const manifestJsonStr = JSON.stringify(manifestObj, null, 2) + '\n';
    writeUtf8NoBom(path.join(tmpStageDir, 'card.json'), manifestJsonStr);
    writeUtf8NoBom(path.join(tmpStageDir, 'profile', 'core.md'), coreMd);
    writeUtf8NoBom(path.join(tmpStageDir, 'profile', 'style_examples.md'), styleMd);
    writeUtf8NoBom(path.join(tmpStageDir, 'profile', 'terms.md'), termsMd);
    writeUtf8NoBom(path.join(tmpStageDir, 'timeline', 'README.md'), timelineReadmeText);
    writeUtf8NoBom(path.join(tmpStageDir, 'timeline', 'HANDOFF.md'), handoffText);
    writeUtf8NoBom(path.join(tmpStageDir, 'models', 'routing_profile.json'), routingText);
    writeUtf8NoBom(path.join(tmpStageDir, 'evals', 'exam_100.md'), examText);
    writeUtf8NoBom(path.join(tmpStageDir, 'evals', 'score_log.md'), scoreLogText);

    if (hasBoxes) {
      const tplDir = resolveTemplateDir(ctx.pluginRoot, 'planner-4box');
      if (!fs.existsSync(tplDir)) {
        throw new Error(`TEMPLATE_NOT_FOUND: planner-4box (${tplDir})`);
      }
      const dstBoxes = path.join(tmpStageDir, 'boxes');
      fs.mkdirSync(dstBoxes, { recursive: true });
      for (const entry of fs.readdirSync(tplDir, { withFileTypes: true })) {
        if (!entry.isFile() || entry.name.toLowerCase() === 'readme.md') continue;
        fs.copyFileSync(path.join(tplDir, entry.name), path.join(dstBoxes, entry.name));
      }
    }

    // Atomic move into cards/<card_id> (short sync retry on win32 AV lock EPERM/EBUSY)
    for (let attempt = 0; ; attempt += 1) {
      try {
        fs.renameSync(tmpStageDir, destCardDir);
        break;
      } catch (renErr) {
        if ((renErr?.code === 'EPERM' || renErr?.code === 'EBUSY' || renErr?.code === 'EACCES') && attempt < 4) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
          continue;
        }
        throw renErr;
      }
    }
    promotedCardDir = true;

    const indexData = existingIndex
      ? JSON.parse(JSON.stringify(existingIndex))
      : {
          schema_version: `lzh-vault/${PLAYER_VERSION}`,
          version: PLAYER_VERSION,
          min_player_version: PLAYER_VERSION,
          active_card: activate ? rawCardId : 'starter-disc',
          fallback_card: 'starter-disc',
          cards: [],
          updated_at: now.iso,
          updated_by: 'create_card',
        };
    if (!Array.isArray(indexData.cards)) indexData.cards = [];
    indexData.cards.push({
      card_id: rawCardId,
      path: `cards/${rawCardId}`,
      schema_version: manifestObj.schema_version,
      version: PLAYER_VERSION,
      min_player_version: PLAYER_VERSION,
      readonly: false,
      has_boxes: hasBoxes,
      tags: hasBoxes ? ['created-by-mcp', 'planner-4box'] : ['created-by-mcp'],
    });
    if (activate) {
      indexData.active_card = rawCardId;
    }
    indexData.updated_at = now.iso;
    indexData.updated_by = 'create_card';

    const indexSerialized = JSON.stringify(indexData, null, 2) + '\n';
    writeUtf8NoBom(indexPath, indexSerialized);

    // Readback SHA-256 verification
    const cardJsonSha = sha256Text(fs.readFileSync(path.join(destCardDir, 'card.json'), 'utf8'));
    const coreSha = sha256Text(fs.readFileSync(path.join(destCardDir, 'profile', 'core.md'), 'utf8'));
    const indexReadbackSha = sha256Text(fs.readFileSync(indexPath, 'utf8'));
    if (cardJsonSha !== sha256Text(manifestJsonStr) || coreSha !== sha256Text(coreMd) || indexReadbackSha !== sha256Text(indexSerialized)) {
      throw new Error('READBACK_SHA_MISMATCH: create_card verification failed');
    }

    return {
      ok: true,
      card_id: rawCardId,
      display_name: displayName,
      card_dir: destCardDir,
      rule_count: ruleCount,
      boxes_template: boxesTemplate,
      activated: activate,
      active_card: indexData.active_card,
      card_short_sha: computeCardShortSha(destCardDir),
      card_json_sha256: cardJsonSha,
      core_md_sha256: coreSha,
      index_sha256: indexReadbackSha,
    };
  } catch (err) {
    if (fs.existsSync(tmpStageDir)) {
      fs.rmSync(tmpStageDir, { recursive: true, force: true });
    }
    if (promotedCardDir && fs.existsSync(destCardDir)) {
      fs.rmSync(destCardDir, { recursive: true, force: true });
    }
    throw err;
  }
}

function parseRecall20Questions(recallMd) {
  const questions = [];
  const lines = String(recallMd || '').split(/\r?\n/);
  for (const line of lines) {
    // Format: | Q01 | query | expected_path_substr | expected_keywords (comma-sep) |
    if (!line.trim().startsWith('|')) continue;
    const cols = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length >= 4 && /^Q\d+/i.test(cols[0])) {
      questions.push({
        id: cols[0],
        query: cols[1],
        expected_path: cols[2],
        expected_keywords: cols[3].split(/[,，、;；]/).map((s) => s.trim()).filter(Boolean),
      });
    }
  }
  return questions;
}

function handleRunExamCheck(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  const isStarter = cardId === 'starter-disc';
  const cardDir = isStarter
    ? ctx.starterDir
    : assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  const examType = String(args.exam_type || 'exam_100').trim();
  if (examType !== 'exam_100' && examType !== 'recall_20') {
    throw new Error(`INVALID_EXAM_TYPE: "${examType}" must be "exam_100" or "recall_20"`);
  }

  const examPath = path.join(cardDir, 'evals', 'exam_100.md');
  const recallPath = path.join(cardDir, 'evals', 'recall_20.md');
  const logPath = path.join(cardDir, 'evals', 'score_log.md');
  const examMd = fs.existsSync(examPath) ? fs.readFileSync(examPath, 'utf8') : '';
  const recallMd = fs.existsSync(recallPath) ? fs.readFileSync(recallPath, 'utf8') : '';
  const scoreLogMd = fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';

  if (examType === 'recall_20' && !args.record_score) {
    if (!fs.existsSync(recallPath)) {
      throw new Error(`RECALL_20_NOT_FOUND: evals/recall_20.md missing in "${cardId}"`);
    }
    if (args.run_blind_eval) {
      const questions = parseRecall20Questions(recallMd);
      const itemResults = [];
      let passed = 0;
      const tStart = Date.now();
      for (const q of questions) {
        const searchRes = handleCardSearch(ctx, {
          card_id: cardId,
          query: q.query,
          top_k: 3,
          exclude_paths: ['evals/recall_20.md'],
        });
        const top3 = searchRes.hits || [];
        const pathMatch = !q.expected_path || top3.some((h) => h.path.includes(q.expected_path));
        const combinedSnippets = top3.map((h) => `${h.path}\n${h.snippet}`).join('\n').toLowerCase();
        const kwMatch =
          q.expected_keywords.length === 0 ||
          q.expected_keywords.some((kw) => combinedSnippets.includes(kw.toLowerCase()));
        const privacyOk = top3.every((h) => scanPrivacyAndSecrets(h.snippet).length === 0);
        const okItem = pathMatch && kwMatch && privacyOk;
        if (okItem) passed += 1;
        itemResults.push({
          id: q.id,
          pass: okItem,
          top_paths: top3.map((h) => h.path),
          privacy_clean: privacyOk,
        });
      }
      const totalMs = Date.now() - tStart;
      return {
        ok: true,
        mode: 'recall_20_blind_eval',
        card_id: manifest.card_id,
        total_questions: questions.length,
        passed_count: passed,
        recall_rate: questions.length > 0 ? Number((passed / questions.length).toFixed(4)) : 0,
        elapsed_ms: totalMs,
        results: itemResults,
      };
    }
    return {
      ok: true,
      mode: 'read_only',
      exam_type: 'recall_20',
      card_id: manifest.card_id,
      version: manifest.version,
      recall_20_md: recallMd,
      score_log_md: scoreLogMd,
    };
  }

  if (!args.record_score) {
    return {
      ok: true,
      mode: 'read_only',
      exam_type: 'exam_100',
      card_id: manifest.card_id,
      version: manifest.version,
      exam_100_md: examMd,
      score_log_md: scoreLogMd,
    };
  }

  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: cannot record exam score on readonly card "${cardId}"`);
  }

  const rec = args.record_score;
  const testedModel = String(rec.tested_model || '').trim();
  const scorer = String(rec.scorer || '').trim();
  const scorerLower = scorer.toLowerCase();
  if (!testedModel || !scorer) {
    throw new Error('SELF_SCORING_FORBIDDEN: both tested_model and scorer must be non-empty');
  }
  if (
    testedModel.toLowerCase() === scorerLower ||
    ['self', 'same', 'auto', 'tested_model'].includes(scorerLower) ||
    /^independent-session:\s*$/i.test(scorer)
  ) {
    throw new Error(
      'SELF_SCORING_FORBIDDEN: scorer must be independent from tested_model (cross-model, independent-session:<label>, or user-manual)'
    );
  }

  const totalScore = Number(rec.total_score);
  const redlineErrors = Number(rec.redline_errors);
  if (!Number.isFinite(totalScore) || totalScore < 0 || totalScore > 100) {
    throw new Error('INVALID_SCORE: total_score must be between 0 and 100');
  }
  if (!Number.isFinite(redlineErrors) || redlineErrors < 0) {
    throw new Error('INVALID_REDLINE_ERRORS: must be >= 0');
  }

  const notes = String(rec.notes || '无').replace(/\|/g, '｜').replace(/\r?\n/g, ' ');
  const privacyHits = scanPrivacyAndSecrets(`${testedModel} ${scorer} ${notes}`);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const verdict = totalScore >= 90 && redlineErrors === 0 ? 'PASS' : 'FAIL';
  const now = formatNowLocal();
  const row = `| ${now.date} | ${manifest.card_id} | ${manifest.version} | ${testedModel} | ${scorer} | ${totalScore}/100 | ${redlineErrors} | ${verdict} | ${notes} |`;

  const baseLog = scoreLogMd.endsWith('\n') || scoreLogMd === '' ? scoreLogMd : scoreLogMd + '\n';
  const nextLog = baseLog + row + '\n';
  writeUtf8NoBom(logPath, nextLog);
  const readback = fs.readFileSync(logPath, 'utf8');

  return {
    ok: true,
    mode: 'score_recorded',
    card_id: manifest.card_id,
    verdict,
    recorded_row: row,
    score_log_sha256: sha256Text(readback),
  };
}

function handleUpdateHandoff(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);

  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: card "${cardId}" is readonly`);
  }

  let body = '';
  if (typeof args.content === 'string' && args.content.trim()) {
    body = args.content.replace(/\r\n/g, '\n').trimEnd() + '\n';
  } else if (args.goal || args.done || args.pitfalls || args.next_step) {
    const now = formatNowLocal();
    const hostModel = String(args.host_model || '未指定').trim();
    const device = String(args.device || '本机').trim();
    const goal = String(args.goal || '待补充').trim();
    const done = String(args.done || '待补充').trim();
    const pitfalls = String(args.pitfalls || '无').trim();
    const nextStep = String(args.next_step || '待补充').trim();
    const confirmedDecisions = Array.isArray(args.confirmed_decisions)
      ? args.confirmed_decisions.map((d) => String(d || '').trim()).filter(Boolean)
      : [];
    const linesArr = [
      `# 跨 Agent 活态交接单（${cardId}，严格 ≤60 行）`,
      '',
      '## 交接元信息',
      `- 时间：${now.dateTime}`,
      `- 上一宿主与模型：${hostModel}`,
      `- 所在设备：${device}`,
      '',
      '## 当前目标',
      `- ${goal}`,
      '',
      '## 已完成项',
      `- ${done}`,
      '',
      '## 已踩死路（下个 AI 勿重复踩坑）',
      `- ${pitfalls}`,
      '',
      '## 下一个 AI 接手第一步',
      `- ${nextStep}`,
    ];
    if (confirmedDecisions.length > 0) {
      linesArr.push('', '## 已拍板决定（confirmed，禁静默回滚）');
      for (const dec of confirmedDecisions) {
        linesArr.push(`- ${dec}`);
      }
    }
    linesArr.push('');
    body = linesArr.join('\n');
  } else {
    throw new Error('MISSING_FIELDS: content (or structured goal/done/pitfalls/next_step) is required');
  }

  const cleanedHandoff = stripInvisibleUnicode(body);
  body = cleanedHandoff.text;

  const lineCount = body.replace(/\n$/, '').split('\n').length;
  if (lineCount > 60) {
    throw new Error(`HANDOFF_LINES_EXCEEDED: ${lineCount} lines exceeds max 60 lines`);
  }

  const privacyHits = scanPrivacyAndSecrets(body);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const handoffPath = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'timeline', 'HANDOFF.md'));
  assertNotStarterTarget(ctx.pluginRoot, handoffPath, cardId);
  writeUtf8NoBom(handoffPath, body);
  const readback = fs.readFileSync(handoffPath, 'utf8');
  const readbackSha = sha256Text(readback);
  const idxRes = refreshCardIndex(cardDir);

  return {
    ok: true,
    card_id: cardId,
    path: handoffPath,
    lines: lineCount,
    sha256: readbackSha,
    stripped_invisible_count: cleanedHandoff.count,
    handoff_summary: extractHandoffSummary(cardDir, 500),
    index_sha256: idxRes?.sha256 || null,
  };
}

function handleWriteModule(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: card "${cardId}" is readonly`);
  }

  let modRel = assertSafeRelativePath(String(args.module_path || '').trim()).replace(/^\/+/, '');
  const reqOrigin = args.origin ? String(args.origin).trim().toLowerCase() : '';
  const reqTrust = args.trust_tier ? String(args.trust_tier).trim().toLowerCase() : '';
  if (
    (reqTrust === 'untrusted' || reqOrigin === 'external_web') &&
    (modRel === 'profile/core.md' || modRel.startsWith('methods/') || modRel.includes('/methods/'))
  ) {
    throw new Error(
      `UNTRUSTED_ORIGIN_BLOCK: origin="${reqOrigin || 'unspecified'}" trust_tier="${reqTrust || 'unspecified'}" cannot write to "${modRel}"`
    );
  }
  if (!modRel.startsWith('world/') && !modRel.startsWith('dossier/')) {
    throw new Error(
      `CONTROLLED_MODULE_LOCK: card_log(target="module") only permits world/ and dossier/ (got "${modRel}"); use card_distill for profile/core.md`
    );
  }
  if (!modRel.endsWith('.md')) {
    modRel = `${modRel}.md`;
  }
  const targetPath = assertWithinRoot(cardDir, path.join(cardDir, ...modRel.split('/')));
  assertNotStarterTarget(ctx.pluginRoot, targetPath, cardId);

  const cleanedModule = stripInvisibleUnicode(String(args.content ?? '').replace(/\r\n/g, '\n'));
  const rawContent = cleanedModule.text;
  if (!rawContent.trim()) {
    throw new Error('MISSING_FIELDS: content is required for target="module"');
  }

  const mode = String(args.mode || 'overwrite').trim().toLowerCase();
  if (mode !== 'overwrite' && mode !== 'append') {
    throw new Error(`INVALID_MODE: "${mode}" must be "overwrite" or "append"`);
  }

  let nextContent = rawContent.trimEnd() + '\n';
  let backupPath = null;
  if (fs.existsSync(targetPath)) {
    const prevContent = fs.readFileSync(targetPath, 'utf8');
    const prevSha = sha256Text(prevContent);
    const now = formatNowLocal();
    const safeBackupName = modRel.replace(/[^A-Za-z0-9._-]/g, '_');
    backupPath = assertWithinRoot(
      ctx.vaultRoot,
      path.join(ctx.vaultRoot, 'archive', 'backups', `${cardId}_${safeBackupName}_${now.idStamp}_${crypto.randomBytes(2).toString('hex')}.bak`)
    );
    writeUtf8NoBom(backupPath, prevContent);
    if (sha256Text(fs.readFileSync(backupPath, 'utf8')) !== prevSha) {
      throw new Error('BACKUP_SHA_MISMATCH: cold backup verification failed');
    }
    if (mode === 'append') {
      nextContent = prevContent.trimEnd() + '\n\n' + rawContent.trimEnd() + '\n';
    }
  }

  const lineCount = nextContent.replace(/\n$/, '').split('\n').length;
  if (lineCount > 200) {
    throw new Error(`MODULE_LINES_EXCEEDED: ${modRel} has ${lineCount} lines (max 200)`);
  }

  const privacyHits = scanPrivacyAndSecrets(nextContent);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  writeUtf8NoBom(targetPath, nextContent);
  const expectedSha = sha256Text(nextContent);
  const actualSha = sha256Text(fs.readFileSync(targetPath, 'utf8'));
  if (actualSha !== expectedSha) {
    throw new Error(`READBACK_SHA_MISMATCH: failed verifying ${modRel}`);
  }
  const idxRes = refreshCardIndex(cardDir);

  return {
    ok: true,
    card_id: cardId,
    module_path: modRel,
    path: targetPath,
    lines: lineCount,
    sha256: actualSha,
    stripped_invisible_count: cleanedModule.count,
    backup_path: backupPath,
    index_sha256: idxRes?.sha256 || null,
  };
}

function parseScoreLogPassingRecords(scoreLogMd, cardId) {
  const matches = [];
  for (const line of String(scoreLogMd || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) continue;
    const cols = trimmed.split('|').slice(1, -1).map((c) => c.trim());
    if (cols.length < 8) continue;
    if (cols[0] === '日期' || /^-+$/.test(cols[0])) continue;
    const rowDate = cols[0];
    const rowCard = cols[1];
    const rowVersion = cols[2];
    const testedModel = cols[3];
    const scorer = cols[4];
    const scoreRaw = cols[5];
    const redlineRaw = cols[6];
    const verdict = cols[7];
    const notes = cols[8] || '';

    if (rowCard !== cardId) continue;
    const scorerLower = scorer.toLowerCase();
    if (
      !testedModel ||
      !scorer ||
      testedModel.toLowerCase() === scorerLower ||
      ['self', 'same', 'auto', 'tested_model'].includes(scorerLower) ||
      /^independent-session:\s*$/i.test(scorer)
    ) {
      continue;
    }

    const scoreMatch = scoreRaw.match(/^(\d+(?:\.\d+)?)(?:\s*\/\s*100)?$/);
    const score = scoreMatch ? Number.parseFloat(scoreMatch[1]) : Number.NaN;
    const redlineErrors = Number.parseFloat(redlineRaw);
    if (
      Number.isFinite(score) &&
      score >= 90 &&
      Number.isFinite(redlineErrors) &&
      redlineErrors === 0 &&
      verdict === 'PASS'
    ) {
      matches.push({
        date: rowDate,
        card_id: rowCard,
        version: rowVersion,
        tested_model: testedModel,
        scorer,
        total_score: score,
        redline_errors: redlineErrors,
        verdict,
        notes,
      });
    }
  }
  return matches;
}

function handleStageDistill(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: cannot distill readonly card "${cardId}"`);
  }

  const rawProposed = String(args.proposed_core_md || '').replace(/\r\n/g, '\n').trim();
  if (!rawProposed) {
    throw new Error('MISSING_FIELDS: proposed_core_md is required');
  }
  const proposedCoreMd = rawProposed + '\n';
  const proposedRuleCount = proposedCoreMd
    .split('\n')
    .filter((l) => /^\d+\.\s+/.test(l.trim())).length;
  if (proposedRuleCount < 1 || proposedRuleCount > 30) {
    throw new Error(`INVALID_CORE_RULES: proposed_core_md must contain 1..30 numbered rules (got ${proposedRuleCount})`);
  }

  const summary = String(args.summary || '').trim();
  if (!summary) {
    throw new Error('MISSING_FIELDS: summary is required');
  }

  if (!Array.isArray(args.deletion_table) || args.deletion_table.length === 0) {
    throw new Error('MISSING_DELETION_TABLE: non-empty deletion_table ([{item,action,reason}]) is required');
  }
  const deletionTable = args.deletion_table.map((row, idx) => {
    const item = String(row?.item || '').trim();
    const action = String(row?.action || '').trim();
    const reason = String(row?.reason || '').trim();
    if (!item || !action || !reason) {
      throw new Error(`INVALID_DELETION_TABLE_ROW: row #${idx + 1} requires non-empty item, action, and reason`);
    }
    return {
      item: item.replace(/\|/g, '｜').replace(/\r?\n+/g, ' '),
      action: action.replace(/\|/g, '｜').replace(/\r?\n+/g, ' '),
      reason: reason.replace(/\|/g, '｜').replace(/\r?\n+/g, ' '),
    };
  });

  const compliance = evaluateCompliance('profile/core.md', proposedCoreMd);
  if (!compliance.compliant) {
    if (compliance.violations.some((v) => v.startsWith('privacy_or_secret_hit'))) {
      throw new Error(`PRIVACY_OR_SECRET_BLOCKED: ${compliance.violations.join('; ')}`);
    }
    throw new Error(`PROPOSED_CORE_NONCOMPLIANT: ${compliance.violations.join('; ')}`);
  }

  const extraText = [summary, ...deletionTable.flatMap((r) => [r.item, r.action, r.reason])].join('\n');
  const privacyHits = scanPrivacyAndSecrets(extraText);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const corePath = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'profile', 'core.md'));
  const currentCoreMd = fs.existsSync(corePath) ? fs.readFileSync(corePath, 'utf8') : '';
  const baseCoreSha256 = sha256Text(currentCoreMd);
  const proposedCoreSha256 = sha256Text(proposedCoreMd);

  const timeline = readTimelineEntries(cardDir, 10000);
  const scannedFiles = timeline.entries.map((e) => e.file);

  const stagingDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'staging'));
  fs.mkdirSync(stagingDir, { recursive: true });
  const now = formatNowLocal();
  let stamp = now.idStamp;
  let proposalBase = `proposal_${cardId}_${stamp}`;
  if (
    fs.existsSync(path.join(stagingDir, `${proposalBase}.md`)) ||
    fs.existsSync(path.join(stagingDir, `${proposalBase}.meta.json`))
  ) {
    stamp = `${now.idStamp}_${crypto.randomBytes(2).toString('hex')}`;
    proposalBase = `proposal_${cardId}_${stamp}`;
  }

  const proposalMdPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${proposalBase}.md`));
  const proposalMetaPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${proposalBase}.meta.json`));

  const deletionRowsMd = deletionTable
    .map((r) => `| ${r.item} | ${r.action} | ${r.reason} |`)
    .join('\n');
  const timelineListMd = scannedFiles.length > 0
    ? scannedFiles.map((f, i) => `${i + 1}. \`${f}\``).join('\n')
    : '- （当前无未作废活跃日记）';

  const proposalMd = [
    `# 蒸馏提案：${proposalBase}（未经双闸严禁转正）`,
    '',
    `- 目标卡：\`${cardId}\``,
    `- 生成时间：${now.dateTime}`,
    `- 基准 \`core.md\` SHA-256：\`${baseCoreSha256}\``,
    `- 拟转正 \`core.md\` SHA-256：\`${proposedCoreSha256}\`（共 ${proposedRuleCount} 条 / 上限 30）`,
    `- 蒸馏摘要：${summary}`,
    '',
    `## 一、扫描未作废日记（共 ${timeline.totalActive} 条）`,
    timelineListMd,
    '',
    '## 二、改版删除 / 变更对照表（必填）',
    '| 目标条目 | 动作 | 理由 |',
    '|---|---|---|',
    deletionRowsMd,
    '',
    '## 三、拟转正 core.md 全文',
    '```markdown',
    proposedCoreMd.trimEnd(),
    '```',
    '',
  ].join('\n');

  const metaObj = {
    schema_version: `lzh-staging-proposal/${PLAYER_VERSION}`,
    version: PLAYER_VERSION,
    proposal_id: proposalBase,
    card_id: cardId,
    created_at: now.iso,
    summary,
    scanned_timeline_count: timeline.totalActive,
    scanned_timeline_files: scannedFiles,
    base_core_sha256: baseCoreSha256,
    proposed_core_sha256: proposedCoreSha256,
    proposed_rule_count: proposedRuleCount,
    deletion_table: deletionTable,
    proposed_core_md: proposedCoreMd,
    proposal_file: `${proposalBase}.md`,
    meta_file: `${proposalBase}.meta.json`,
  };
  const metaJsonStr = JSON.stringify(metaObj, null, 2) + '\n';

  writeUtf8NoBom(proposalMdPath, proposalMd);
  writeUtf8NoBom(proposalMetaPath, metaJsonStr);

  const mdReadbackSha = sha256Text(fs.readFileSync(proposalMdPath, 'utf8'));
  const metaReadbackSha = sha256Text(fs.readFileSync(proposalMetaPath, 'utf8'));
  if (mdReadbackSha !== sha256Text(proposalMd) || metaReadbackSha !== sha256Text(metaJsonStr)) {
    throw new Error('READBACK_SHA_MISMATCH: failed verifying staged proposal files');
  }

  return {
    ok: true,
    proposal_id: proposalBase,
    card_id: cardId,
    proposal_path: proposalMdPath,
    meta_path: proposalMetaPath,
    scanned_timeline_count: timeline.totalActive,
    proposed_rule_count: proposedRuleCount,
    base_core_sha256: baseCoreSha256,
    proposed_core_sha256: proposedCoreSha256,
    proposal_md_sha256: mdReadbackSha,
    meta_json_sha256: metaReadbackSha,
    staging_count: countStagingItems(ctx.vaultRoot),
  };
}

function handlePromoteStaging(ctx, args = {}) {
  const rawInput = String(args.proposal_file || args.proposal_id || '').trim();
  if (!rawInput) {
    throw new Error('MISSING_FIELDS: proposal_file (or proposal_id) is required');
  }
  const normalizedRel = assertSafeRelativePath(rawInput).replace(/^staging\//i, '');
  if (!normalizedRel || normalizedRel.includes('/')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: proposal must reside directly inside staging/ ("${rawInput}")`);
  }
  const safeBaseName = assertSafeSegment(normalizedRel, 'proposal_file');
  if (safeBaseName.toLowerCase() === 'readme.md') {
    throw new Error('INVALID_PROPOSAL: cannot promote staging/README.md');
  }

  const baseStem = safeBaseName.replace(/\.meta\.json$/i, '').replace(/\.md$/i, '');
  const stagingDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'staging'));
  const proposalMdPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${baseStem}.md`));
  const proposalMetaPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${baseStem}.meta.json`));

  if (!fs.existsSync(proposalMdPath) || !fs.existsSync(proposalMetaPath)) {
    throw new Error(`PROPOSAL_NOT_FOUND: missing ${baseStem}.md or ${baseStem}.meta.json in staging/`);
  }

  const meta = readJsonFile(proposalMetaPath);
  const promoteOrigin = String(args.origin || meta.origin || '').trim().toLowerCase();
  const promoteTrust = String(args.trust_tier || meta.trust_tier || '').trim().toLowerCase();
  if ((promoteTrust === 'untrusted' || promoteOrigin === 'external_web') && args.manual_origin_override !== true) {
    throw new Error(
      `UNTRUSTED_ORIGIN_BLOCK: origin="${promoteOrigin || 'unspecified'}" trust_tier="${promoteTrust || 'unspecified'}" cannot promote profile/core.md`
    );
  }
  const cardId = assertSafeSegment(meta.card_id, 'card_id');
  if (args.card_id && assertSafeSegment(args.card_id, 'card_id') !== cardId) {
    throw new Error(`CARD_ID_MISMATCH: proposal is for "${cardId}", got "${args.card_id}"`);
  }

  // Gate 1: Readonly starter-disc & card lock
  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);
  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: cannot promote into readonly card "${cardId}"`);
  }

  // Gate 2: Non-empty deletion_table, valid proposed_core_md, and non-stale base_core_sha256
  if (!Array.isArray(meta.deletion_table) || meta.deletion_table.length === 0) {
    throw new Error('MISSING_DELETION_TABLE: staged proposal lacks non-empty deletion_table');
  }
  for (const row of meta.deletion_table) {
    if (!String(row?.item || '').trim() || !String(row?.action || '').trim() || !String(row?.reason || '').trim()) {
      throw new Error('INVALID_DELETION_TABLE_ROW: deletion_table contains empty item/action/reason');
    }
  }

  const proposedCoreMd = String(meta.proposed_core_md || '');
  if (!proposedCoreMd || sha256Text(proposedCoreMd) !== meta.proposed_core_sha256) {
    throw new Error('CORRUPT_PROPOSAL_META: proposed_core_sha256 mismatch');
  }
  const proposedRuleCount = proposedCoreMd.split(/\r?\n/).filter((l) => /^\d+\.\s+/.test(l.trim())).length;
  if (proposedRuleCount < 1 || proposedRuleCount > 30) {
    throw new Error(`INVALID_CORE_RULES: rule count ${proposedRuleCount} violates 1..30 budget`);
  }
  const compliance = evaluateCompliance('profile/core.md', proposedCoreMd);
  if (!compliance.compliant) {
    throw new Error(`PROPOSED_CORE_NONCOMPLIANT: ${compliance.violations.join('; ')}`);
  }

  const corePath = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'profile', 'core.md'));
  const currentCoreMd = fs.existsSync(corePath) ? fs.readFileSync(corePath, 'utf8') : '';
  const beforeCoreSha256 = sha256Text(currentCoreMd);
  if (beforeCoreSha256 !== meta.base_core_sha256) {
    throw new Error(
      `STALE_BASE_CORE_SHA: base_core_sha256=${meta.base_core_sha256} does not match current core.md=${beforeCoreSha256}`
    );
  }

  // Gate 3: Independent exam judge score >= 90 & redline_errors === 0 & judge !== tested_model
  const scoreLogPath = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'evals', 'score_log.md'));
  const scoreLogMd = fs.existsSync(scoreLogPath) ? fs.readFileSync(scoreLogPath, 'utf8') : '';
  const passingExams = parseScoreLogPassingRecords(scoreLogMd, cardId);
  if (passingExams.length === 0) {
    throw new Error(
      `EXAM_GATE_FAILED: no independent passing exam (judge !== tested_model, score >= 90, redline_errors === 0) in ${cardId}/evals/score_log.md`
    );
  }
  const latestExam = passingExams[passingExams.length - 1];

  // Gate 4: Explicit user confirmation (user_confirmed_hao === true && non-empty quote)
  if (args.user_confirmed_hao !== true) {
    throw new Error('USER_CONFIRMATION_REQUIRED: user_confirmed_hao must be boolean true');
  }
  const confirmQuote = String(args.user_confirm_quote || '').trim();
  if (!confirmQuote) {
    throw new Error('USER_CONFIRMATION_REQUIRED: user_confirm_quote must be non-empty');
  }
  const quotePrivacyHits = scanPrivacyAndSecrets(confirmQuote);
  if (quotePrivacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: user_confirm_quote contains [${quotePrivacyHits.join(', ')}]`);
  }

  // All 4 gates passed -> Cold backup -> Atomic write -> Archive proposal
  const now = formatNowLocal();
  const backupStamp = `${now.idStamp}_${crypto.randomBytes(2).toString('hex')}`;
  const backupDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'archive', 'backups'));
  const backupPath = assertWithinRoot(ctx.vaultRoot, path.join(backupDir, `core_${cardId}_${backupStamp}.md`));
  writeUtf8NoBom(backupPath, currentCoreMd);
  const backupReadbackSha = sha256Text(fs.readFileSync(backupPath, 'utf8'));
  if (backupReadbackSha !== beforeCoreSha256) {
    throw new Error('BACKUP_SHA_MISMATCH: failed to verify cold backup of core.md');
  }

  // Atomic swap via temp file in same directory
  const tmpCorePath = assertWithinRoot(
    ctx.vaultRoot,
    path.join(cardDir, 'profile', `.core.md.tmp.${backupStamp}`)
  );
  writeUtf8NoBom(tmpCorePath, proposedCoreMd);
  fs.renameSync(tmpCorePath, corePath);
  const afterCoreSha256 = sha256Text(fs.readFileSync(corePath, 'utf8'));
  if (afterCoreSha256 !== meta.proposed_core_sha256) {
    throw new Error('PROMOTE_SHA_MISMATCH: promoted core.md SHA-256 verification failed');
  }

  // Archive proposal & meta to archive/promoted/ and clear from staging/
  const promotedDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'archive', 'promoted'));
  fs.mkdirSync(promotedDir, { recursive: true });
  const archivedMdPath = assertWithinRoot(ctx.vaultRoot, path.join(promotedDir, `${baseStem}.md`));
  const archivedMetaPath = assertWithinRoot(ctx.vaultRoot, path.join(promotedDir, `${baseStem}.meta.json`));

  const archivedMeta = {
    ...meta,
    promoted_at: now.iso,
    before_core_sha256: beforeCoreSha256,
    after_core_sha256: afterCoreSha256,
    backup_path: path.relative(ctx.vaultRoot, backupPath).replace(/\\/g, '/'),
    backup_sha256: backupReadbackSha,
    exam_record: latestExam,
    user_confirmed_hao: true,
    user_confirm_quote: confirmQuote,
  };
  writeUtf8NoBom(archivedMdPath, fs.readFileSync(proposalMdPath, 'utf8'));
  writeUtf8NoBom(archivedMetaPath, JSON.stringify(archivedMeta, null, 2) + '\n');
  fs.unlinkSync(proposalMdPath);
  fs.unlinkSync(proposalMetaPath);

  return {
    ok: true,
    card_id: cardId,
    proposal_id: baseStem,
    before_core_sha256: beforeCoreSha256,
    after_core_sha256: afterCoreSha256,
    backup_path: backupPath,
    backup_sha256: backupReadbackSha,
    archived_proposal_path: archivedMdPath,
    archived_meta_path: archivedMetaPath,
    exam_record: latestExam,
    user_confirm_quote: confirmQuote,
    staging_count: countStagingItems(ctx.vaultRoot),
  };
}

const CJK_STOP_PHRASES = ['是什么', '有哪些', '是多少', '在哪里', '怎么解决', '如何处理', '是什么路径', '是什么型号', '什么', '哪些', '怎么', '如何', '多少', '请问', '吗', '呢', '的'];

export function tokenizeBilingual(text) {
  const src = String(text || '').toLowerCase();
  const tokens = [];
  // 1. ASCII words / numbers / code identifiers (split compound tokens too)
  const asciiMatches = src.match(/[a-z0-9][a-z0-9_.:/-]*/g) || [];
  for (const tok of asciiMatches) {
    const cleanTok = tok.replace(/^[._:/-]+|[._:/-]+$/g, '');
    if (!cleanTok) continue;
    tokens.push(cleanTok);
    const subParts = cleanTok.split(/[._:/-]+/).filter((p) => p.length >= 2);
    if (subParts.length > 1) {
      for (const sp of subParts) tokens.push(sp);
    }
  }
  // 2. Chinese sequences -> 2-grams (+ 1-char fallback only for isolated single Hanzi)
  const cjkRuns = src.match(/[\u4e00-\u9fff]+/g) || [];
  for (const run of cjkRuns) {
    if (run.length === 1) {
      tokens.push(run);
      continue;
    }
    for (let i = 0; i < run.length - 1; i += 1) {
      tokens.push(run.slice(i, i + 2));
    }
  }
  return tokens;
}

function parseCardSearchUnits(cardDir, vaultRoot = null) {
  const partitions = ['profile', 'timeline', 'boxes', 'models', 'evals', 'world', 'dossier'];
  const obsoleteFiles = new Set();
  const tlDir = path.join(cardDir, 'timeline');
  if (fs.existsSync(tlDir)) {
    const tlFiles = fs.readdirSync(tlDir).filter((f) => f.endsWith('.md'));
    for (const f of tlFiles) {
      const txt = fs.readFileSync(path.join(tlDir, f), 'utf8');
      const m = txt.match(/^作废旧条[：:]\s*(.+)$/m);
      if (m && m[1] && !m[1].trim().startsWith('无')) {
        for (const cand of tlFiles) {
          if (m[1].includes(cand)) obsoleteFiles.add(cand);
        }
      }
    }
  }

  const units = [];
  const detectStanding = (text, defaultStanding = 'confirmed') => {
    const m = text.match(/(?:^|\n)\s*(?:[-*]\s*)?(?:立场|standing|状态)[：:]\s*`?([A-Za-z_-]+)`?/i);
    if (m) {
      const val = m[1].toLowerCase();
      if (STANDING_VALUES.has(val)) return val;
    }
    if (/valid_until[：:]\s*(?:202[0-5]|作废|superseded)/i.test(text)) return 'superseded';
    return defaultStanding;
  };
  const extractSourceRef = (text) => {
    const m = text.match(/(?:source_ref|来源|出处)[：:]\s*`?([^\n`]{3,100})`?/i);
    return m ? m[1].trim() : null;
  };

  const addUnitsForFile = (relPath, partition) => {
    const fullPath = path.join(cardDir, ...relPath.split('/'));
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) return;
    if (!relPath.endsWith('.md') && !relPath.endsWith('.json')) return;
    const baseLower = path.basename(relPath).toLowerCase();
    if (baseLower === 'readme.md' || baseLower === 'score_log.md') return;

    const raw = fs.readFileSync(fullPath, 'utf8');
    const lines = raw.split(/\r?\n/);

    if (partition === 'timeline' && baseLower !== 'handoff.md') {
      const isObs = obsoleteFiles.has(path.basename(relPath));
      const standing = isObs ? 'superseded' : detectStanding(raw, 'confirmed');
      units.push({
        path: relPath,
        partition,
        heading: path.basename(relPath, '.md'),
        start_line: 1,
        end_line: lines.length,
        standing,
        source_ref: extractSourceRef(raw),
        text: raw,
      });
      return;
    }

    if (relPath.endsWith('.json')) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          const entries = Object.entries(parsed);
          for (const [k, v] of entries) {
            const subText = `${k}: ${typeof v === 'string' ? v : JSON.stringify(v, null, 2)}`;
            const keyIdx = lines.findIndex((l) => l.includes(`"${k}"`));
            units.push({
              path: relPath,
              partition,
              heading: `${path.basename(relPath)}:${k}`,
              start_line: keyIdx >= 0 ? keyIdx + 1 : 1,
              end_line: keyIdx >= 0 ? Math.min(lines.length, keyIdx + subText.split('\n').length) : lines.length,
              standing: 'confirmed',
              source_ref: null,
              text: subText,
            });
          }
          return;
        }
      } catch {
        // Fallback to whole-file unit if JSON parse fails
      }
      units.push({
        path: relPath,
        partition,
        heading: path.basename(relPath),
        start_line: 1,
        end_line: lines.length,
        standing: 'confirmed',
        source_ref: null,
        text: raw,
      });
      return;
    }

    // Markdown section-level units (# / ## / ###)
    let curHeading = path.basename(relPath, '.md');
    let curStart = 1;
    let buf = [];
    const flushUnit = (endLine) => {
      const body = buf.join('\n').trim();
      if (!body) return;
      units.push({
        path: relPath,
        partition,
        heading: curHeading,
        start_line: curStart,
        end_line: endLine,
        standing: detectStanding(body, 'confirmed'),
        source_ref: extractSourceRef(body),
        text: body,
      });
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const hm = line.match(/^#{1,3}\s+(.+)$/);
      if (hm && buf.length > 0) {
        flushUnit(i);
        buf = [line];
        curHeading = hm[1].trim();
        curStart = i + 1;
      } else {
        if (hm && buf.length === 0) {
          curHeading = hm[1].trim();
          curStart = i + 1;
        }
        buf.push(line);
      }
    }
    flushUnit(lines.length);
  };

  for (const part of partitions) {
    const files = listCardPartitionFiles(cardDir, part);
    for (const rel of files) {
      addUnitsForFile(rel, part);
    }
  }
  if (fs.existsSync(path.join(cardDir, 'INDEX.md'))) {
    addUnitsForFile('INDEX.md', 'profile');
  }

  // 0.0.3: Index subcards/*/state/*.md for 10->20->30 live inheritance recall
  if (vaultRoot) {
    const subcardsRoot = path.join(vaultRoot, 'subcards');
    if (fs.existsSync(subcardsRoot) && fs.statSync(subcardsRoot).isDirectory()) {
      for (const subEntry of fs.readdirSync(subcardsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        if (!subEntry.isDirectory() || subEntry.name.startsWith('.')) continue;
        const stateDir = path.join(subcardsRoot, subEntry.name, 'state');
        if (!fs.existsSync(stateDir) || !fs.statSync(stateDir).isDirectory()) continue;
        const stateFiles = listSubcardFiles(stateDir, vaultRoot);
        for (const sf of stateFiles) {
          if (!sf.rel.endsWith('.md') || sf.rel.toLowerCase().endsWith('/readme.md')) continue;
          const fullStatePath = path.join(vaultRoot, ...sf.rel.split('/'));
          const raw = fs.readFileSync(fullStatePath, 'utf8');
          const lines = raw.split(/\r?\n/);
          const hm = lines.find((l) => /^#\s+/.test(l));
          units.push({
            path: sf.rel,
            partition: 'subcard_state',
            heading: hm ? hm.replace(/^#\s+/, '').trim() : path.basename(sf.rel, '.md'),
            start_line: 1,
            end_line: lines.length,
            standing: detectStanding(raw, 'confirmed'),
            source_ref: extractSourceRef(raw),
            text: raw,
          });
        }
      }
    }
  }
  return units;
}

function handleCardSearch(ctx, args = {}) {
  const t0 = Date.now();
  const query = String(args.query || '').trim();
  if (!query) {
    throw new Error('MISSING_FIELDS: query is required');
  }
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  const cardDir =
    cardId === 'starter-disc'
      ? ctx.starterDir
      : assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  if (!fs.existsSync(path.join(cardDir, 'card.json'))) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }

  const includeSuperseded = Boolean(args.include_superseded);
  const partitionFilter = args.partition ? String(args.partition).trim().toLowerCase() : '';
  const excludeSet = new Set(Array.isArray(args.exclude_paths) ? args.exclude_paths : []);
  const topK = Math.min(20, Math.max(1, Number.parseInt(String(args.top_k || 5), 10) || 5));

  let allUnits = parseCardSearchUnits(cardDir, cardId === 'starter-disc' ? null : ctx.vaultRoot);
  if (excludeSet.size > 0) {
    allUnits = allUnits.filter((u) => !excludeSet.has(u.path));
  }
  if (partitionFilter) {
    allUnits = allUnits.filter((u) => u.partition === partitionFilter);
  }
  if (!includeSuperseded) {
    allUnits = allUnits.filter((u) => u.standing !== 'superseded' && u.standing !== 'withdrawn');
  }

  // Strip common Chinese question filler for core phrase extraction while keeping full query tokens
  let coreQuery = query.toLowerCase();
  for (const stop of CJK_STOP_PHRASES) {
    coreQuery = coreQuery.split(stop).join(' ');
  }
  const qTokensRaw = tokenizeBilingual(query);
  const qTokensCore = tokenizeBilingual(coreQuery);
  const qTerms = [...new Set([...qTokensCore, ...qTokensRaw])];
  const corePhrases = coreQuery
    .split(/[\s,，。？！?!、；;：:()（）]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  if (allUnits.length === 0 || qTerms.length === 0) {
    return {
      ok: true,
      card_id: cardId,
      query,
      include_superseded: includeSuperseded,
      total_units_indexed: allUnits.length,
      elapsed_ms: Date.now() - t0,
      hits: [],
    };
  }

  const tokenizedDocs = allUnits.map((u) => {
    const bodyTokens = tokenizeBilingual(u.text);
    const titleTokens = tokenizeBilingual(`${u.path} ${u.heading}`);
    const tf = new Map();
    for (const t of bodyTokens) tf.set(t, (tf.get(t) || 0) + 1);
    for (const t of titleTokens) tf.set(t, (tf.get(t) || 0) + 2.5);
    return { unit: u, tf, len: bodyTokens.length + titleTokens.length * 2.5 };
  });

  const N = tokenizedDocs.length;
  const avgLen = tokenizedDocs.reduce((acc, d) => acc + d.len, 0) / Math.max(1, N);
  const df = new Map();
  for (const term of qTerms) {
    let cnt = 0;
    for (const doc of tokenizedDocs) {
      if (doc.tf.has(term)) cnt += 1;
    }
    df.set(term, cnt);
  }

  const k1 = 1.5;
  const b = 0.75;
  const coreSet = new Set(qTokensCore);
  const scored = [];
  for (const doc of tokenizedDocs) {
    let score = 0;
    for (const term of qTerms) {
      const freq = doc.tf.get(term) || 0;
      if (freq <= 0) continue;
      const dFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - dFreq + 0.5) / (dFreq + 0.5));
      const norm = freq * (k1 + 1) / (freq + k1 * (1 - b + (b * doc.len) / Math.max(1, avgLen)));
      const weight = coreSet.has(term) ? 1.5 : 0.6;
      score += idf * norm * weight;
    }
    const lowerAll = `${doc.unit.path}\n${doc.unit.heading}\n${doc.unit.text}`.toLowerCase();
    for (const phrase of corePhrases) {
      if (lowerAll.includes(phrase)) {
        score += 3.0;
      }
    }
    if (score > 0) {
      scored.push({ doc, score });
    }
  }

  scored.sort((a, bItem) => bItem.score - a.score);
  const topItems = scored.slice(0, topK);

  const buildSnippet = (text, maxChars) => {
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const scoredLines = lines.map((l, idx) => {
      const lower = l.toLowerCase();
      let matchScore = 0;
      for (const p of corePhrases) {
        if (lower.includes(p)) matchScore += 5;
      }
      for (const t of qTokensCore) {
        if (t.length >= 2 && lower.includes(t)) matchScore += 1;
      }
      return { l, idx, matchScore };
    });
    scoredLines.sort((a, bItem) => bItem.matchScore - a.matchScore || a.idx - bItem.idx);
    let out = '';
    for (const item of scoredLines) {
      const cand = out ? `${out}\n${item.l}` : item.l;
      if (cand.length > maxChars) {
        if (!out) out = cand.slice(0, maxChars);
        break;
      }
      out = cand;
    }
    return out;
  };

  const anyRawHitOver4k = topItems.some((item) => Buffer.byteLength(item.doc.unit.text, 'utf8') > 4000);
  const fullHitsEnvelopeBytes = Buffer.byteLength(
    JSON.stringify({
      hits: topItems.map((item, idx) => ({
        rank: idx + 1,
        path: item.doc.unit.path,
        snippet: item.doc.unit.text,
      })),
    }),
    'utf8'
  );
  let ccrRefHash = null;
  let ccrHint = null;
  if (anyRawHitOver4k || fullHitsEnvelopeBytes > 4000) {
    const fullRawText = topItems
      .map(
        (item, idx) =>
          `## [${idx + 1}] ${item.doc.unit.path}:${item.doc.unit.start_line}-${item.doc.unit.end_line}\n${item.doc.unit.text}`
      )
      .join('\n\n');
    const ccr = compressAndCache(fullRawText, {
      maxBytes: 1800,
      source: 'card_search',
      homeDir: getLzhHubHomeDir(),
    });
    ccrRefHash = ccr.ref_hash;
    ccrHint = `完整命中超4KB已CCR折叠(${ccr.raw_bytes}B)，用 card_read(ref_hash="${ccr.ref_hash}") 无损还原`;
  }

  let snippetCap = 360;
  let hits = topItems.map((item, idx) => ({
    rank: idx + 1,
    score: Number(item.score.toFixed(3)),
    path: item.doc.unit.path,
    start_line: item.doc.unit.start_line,
    end_line: item.doc.unit.end_line,
    partition: item.doc.unit.partition,
    standing: item.doc.unit.standing,
    source_ref: item.doc.unit.source_ref,
    snippet: buildSnippet(item.doc.unit.text, snippetCap),
  }));

  const buildOut = () => ({
    ok: true,
    card_id: cardId,
    query,
    include_superseded: includeSuperseded,
    total_units_indexed: allUnits.length,
    elapsed_ms: Date.now() - t0,
    ...(ccrRefHash ? { ref_hash: ccrRefHash, ccr_hint: ccrHint } : {}),
    hits,
  });

  // Enforce <= 4,000 B hard cap
  while (Buffer.byteLength(JSON.stringify(buildOut()), 'utf8') > 4000 && snippetCap > 80) {
    snippetCap = Math.floor(snippetCap * 0.7);
    hits = hits.map((h, idx) => ({
      ...h,
      snippet: buildSnippet(topItems[idx].doc.unit.text, snippetCap),
    }));
  }
  while (Buffer.byteLength(JSON.stringify(buildOut()), 'utf8') > 4000 && hits.length > 1) {
    hits.pop();
  }

  return buildOut();
}

async function handlePushSync(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);
  if (!fs.existsSync(path.join(cardDir, 'card.json'))) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }

  const hasRemoteSource = Boolean(ctx.mount.github_repo) || Boolean(process.env.LZH_HUB_MOCK_REMOTE_DIR);
  if (!hasRemoteSource || (ctx.mount.mode !== 'hybrid' && ctx.mount.mode !== 'github')) {
    throw new Error('SYNC_REMOTE_NOT_CONFIGURED: push requires hybrid or github mode with configured repo');
  }

  let candidateRelPaths = [];
  const skipSubcardMethods = Boolean(args.skip_subcard_methods);
  if (Array.isArray(args.files) && args.files.length > 0) {
    candidateRelPaths = args.files.map((f) => {
      const safe = assertSafeRelativePath(String(f));
      if (
        safe.startsWith(`cards/${cardId}/`) ||
        safe === 'hub.index.json' ||
        safe === 'cardpack.manifest.json' ||
        safe.startsWith('subcards/')
      ) {
        return safe;
      }
      return `cards/${cardId}/${safe}`;
    });
  } else {
    const allCardFiles = walkLocalPosixFiles(cardDir).map((item) => `cards/${cardId}/${item.path}`);
    candidateRelPaths = [...allCardFiles];
    if (fs.existsSync(path.join(ctx.vaultRoot, 'hub.index.json'))) {
      candidateRelPaths.push('hub.index.json');
    }
    if (fs.existsSync(path.join(ctx.vaultRoot, 'cardpack.manifest.json'))) {
      candidateRelPaths.push('cardpack.manifest.json');
    }
    const subcardsRoot = path.join(ctx.vaultRoot, 'subcards');
    if (fs.existsSync(subcardsRoot)) {
      const subFiles = walkLocalPosixFiles(subcardsRoot)
        .map((item) => `subcards/${item.path}`)
        .filter((rel) => !(skipSubcardMethods && /^subcards\/[^/]+\/methods\//.test(rel)));
      candidateRelPaths.push(...subFiles);
    }
  }

  if (candidateRelPaths.length === 0) {
    throw new Error('NO_FILES_TO_PUSH: no eligible files found');
  }

  const writerId = String(args.writer_id || `${os.hostname()}-lzh-hub`).trim();
  const syncState = readSyncState(ctx.vaultRoot);
  const nextRevision = Number.isFinite(Number(args.revision))
    ? Number(args.revision)
    : Number(syncState.revision || 0) + 1;
  const commitMsg = String(args.commit_message || `lzh-hub(${cardId}): push rev ${nextRevision} by ${writerId}`).trim();

  // Pre-flight check: path confinement + Tier-0~3 privacy gate + source_hash
  const prepared = [];
  for (const relPath of candidateRelPaths) {
    if (relPath.includes('starter-disc')) {
      throw new Error(`READONLY_STARTER_LOCK: cannot push starter-disc path "${relPath}"`);
    }
    const localFull = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, ...relPath.split('/')));
    if (!fs.existsSync(localFull) || !fs.statSync(localFull).isFile()) {
      throw new Error(`PUSH_FILE_NOT_FOUND: ${relPath}`);
    }
    const content = fs.readFileSync(localFull, 'utf8');
    const pHits = scanPrivacyAndSecrets(content);
    if (pHits.length > 0) {
      throw new Error(`PRIVACY_OR_SECRET_BLOCKED: push blocked for ${relPath} [${pHits.join(', ')}]`);
    }
    prepared.push({
      relPath,
      content,
      source_hash: sha256Text(content),
      blob_sha: gitBlobSha1(content),
    });
  }

  const combinedSourceHash = sha256Text(prepared.map((p) => `${p.relPath}:${p.source_hash}`).join('\n'));
  const remote = createRemoteProvider(ctx);
  let remoteTreeMap = null;
  let treeLoaded = false;
  try {
    const treeEntries = await remote.listTree();
    if (Array.isArray(treeEntries)) {
      remoteTreeMap = new Map();
      for (const entry of treeEntries) {
        if (entry && typeof entry.path === 'string') {
          remoteTreeMap.set(entry.path, entry.sha ? String(entry.sha) : '');
        }
      }
      treeLoaded = true;
    }
  } catch {
    remoteTreeMap = null;
    treeLoaded = false;
  }

  const expectedMap =
    args.expected_revision && typeof args.expected_revision === 'object' && !Array.isArray(args.expected_revision)
      ? args.expected_revision
      : null;
  const expectedSingle =
    typeof args.expected_revision === 'string' && args.expected_revision.trim()
      ? args.expected_revision.trim()
      : null;

  const recordPushConflict = (item, remoteContent, expectedRev, remoteRev, reasonDetail) => {
    const now = formatNowLocal();
    const conflictId = `${now.idStamp}_${sha256Text(item.relPath + (remoteRev || '409')).slice(0, 6)}`;
    const conflictDir = assertWithinRoot(
      ctx.vaultRoot,
      path.join(ctx.vaultRoot, 'archive', 'conflicts', conflictId)
    );
    writeUtf8NoBom(path.join(conflictDir, 'local_snapshot.bak'), item.content);
    writeUtf8NoBom(path.join(conflictDir, 'incoming_snapshot.bak'), String(remoteContent ?? ''));
    writeUtf8NoBom(path.join(conflictDir, 'loser.bak'), item.content);
    const meta = {
      conflict_id: conflictId,
      created_at: now.iso,
      direction: 'push',
      relative_path: item.relPath,
      expected_revision: expectedRev || null,
      remote_revision: remoteRev || null,
      writer_id: writerId,
      source_hash: item.source_hash,
      revision: nextRevision,
      reason: reasonDetail,
    };
    writeUtf8NoBom(path.join(conflictDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
    const verdictMd = [
      `# 双向推回乐观锁冲突（${conflictId}）`,
      '',
      `- 文件：\`${item.relPath}\``,
      `- writer_id：\`${writerId}\`｜revision：\`${nextRevision}\``,
      `- source_hash：\`${item.source_hash}\``,
      `- expected_revision：\`${expectedRev || '(none)'}\` vs remote_revision：\`${remoteRev || '(conflict)'}\``,
      `- 裁决：严禁静默覆盖，已中止推送并保存双方快照于本目录，请人工或独立合并后重推。`,
      '',
    ].join('\n');
    writeUtf8NoBom(path.join(conflictDir, 'verdict.md'), verdictMd);
    return {
      _mcpIsError: true,
      ok: false,
      action: 'push',
      conflict: true,
      error: 'OPTIMISTIC_LOCK_CONFLICT',
      conflict_id: conflictId,
      conflict_dir: conflictDir,
      relative_path: item.relPath,
      expected_revision: expectedRev || null,
      remote_revision: remoteRev || null,
      writer_id: writerId,
      source_hash: item.source_hash,
      revision: nextRevision,
      message: reasonDetail,
    };
  };

  // Pre-flight optimistic lock check across ALL changed/new files (unchanged files skipped via single tree)
  let skippedUnchangedCount = 0;
  let syncStateBackfilled = false;
  const checkedItems = [];
  for (const item of prepared) {
    const explicitExpected =
      (expectedMap && expectedMap[item.relPath]) ||
      (prepared.length === 1 ? expectedSingle : null) ||
      null;
    const treeRemoteSha = treeLoaded && remoteTreeMap.has(item.relPath) ? remoteTreeMap.get(item.relPath) : null;

    if (
      treeLoaded &&
      treeRemoteSha &&
      treeRemoteSha === item.blob_sha &&
      (!explicitExpected || explicitExpected === treeRemoteSha)
    ) {
      const prev = syncState.files[item.relPath] || {};
      if (prev.remote_blob_sha !== treeRemoteSha || prev.last_pulled_sha256 !== item.source_hash) {
        syncState.files[item.relPath] = {
          ...prev,
          remote_blob_sha: treeRemoteSha,
          last_pulled_sha256: item.source_hash,
        };
        syncStateBackfilled = true;
      }
      skippedUnchangedCount += 1;
      continue;
    }

    const expectedRev = explicitExpected || syncState.files[item.relPath]?.remote_blob_sha || null;
    const meta = await remote.getFileMeta(item.relPath);

    if (meta.exists) {
      if (meta.content === item.content && (!explicitExpected || !meta.sha || explicitExpected === meta.sha)) {
        const resolvedBlob = meta.sha || item.blob_sha;
        const prev = syncState.files[item.relPath] || {};
        if (prev.remote_blob_sha !== resolvedBlob || prev.last_pulled_sha256 !== item.source_hash) {
          syncState.files[item.relPath] = {
            ...prev,
            remote_blob_sha: resolvedBlob,
            last_pulled_sha256: item.source_hash,
          };
          syncStateBackfilled = true;
        }
        skippedUnchangedCount += 1;
        continue;
      }
      if (expectedRev && meta.sha && expectedRev !== meta.sha) {
        return recordPushConflict(
          item,
          meta.content,
          expectedRev,
          meta.sha,
          `Optimistic lock mismatch on ${item.relPath}: expected ${expectedRev}, remote has ${meta.sha}`
        );
      }
      if (!expectedRev && meta.content !== item.content) {
        return recordPushConflict(
          item,
          meta.content,
          null,
          meta.sha,
          `Optimistic lock missing expected_revision for existing divergent remote file ${item.relPath}`
        );
      }
    }
    checkedItems.push({ item, meta, expectedRev });
  }

  if (checkedItems.length === 0) {
    if (syncStateBackfilled) {
      writeSyncState(ctx.vaultRoot, syncState);
    }
    return {
      ok: true,
      action: 'push',
      transport: remote.transport,
      card_id: cardId,
      writer_id: writerId,
      revision: Number(syncState.revision || 0),
      source_hash: combinedSourceHash,
      pushed_count: 0,
      skipped_unchanged_count: skippedUnchangedCount,
      pushed_files: [],
      message: 'no_changes_to_push',
    };
  }

  const pushed = [];
  for (const { item, meta, expectedRev } of checkedItems) {
    try {
      const putRes = await remote.putFileText(item.relPath, item.content, {
        message: commitMsg,
        expectedSha: meta.exists ? meta.sha : undefined,
      });
      syncState.files[item.relPath] = {
        ...(syncState.files[item.relPath] || {}),
        remote_blob_sha: putRes.content_sha || meta.sha || item.blob_sha,
        last_pulled_sha256: item.source_hash,
        writer_id: writerId,
        revision: nextRevision,
      };
      pushed.push({
        relative_path: item.relPath,
        source_hash: item.source_hash,
        remote_blob_sha: putRes.content_sha,
        commit_sha: putRes.commit_sha,
      });
    } catch (err) {
      if (err?.isConflict || err?.status === 409 || err?.status === 422) {
        const latestMeta = await remote.getFileMeta(item.relPath).catch(() => ({ sha: err?.remoteSha || null, content: '' }));
        return recordPushConflict(
          item,
          latestMeta.content,
          expectedRev,
          latestMeta.sha || err?.remoteSha || null,
          redactTokenFromText(err.message, getConfiguredGithubToken())
        );
      }
      throw new Error(redactTokenFromText(err?.message || String(err), getConfiguredGithubToken()));
    }
  }

  syncState.revision = nextRevision;
  syncState.last_writer_id = writerId;
  const isFullVaultPush = (!Array.isArray(args.files) || args.files.length === 0) && !skipSubcardMethods;
  if (isFullVaultPush) {
    try {
      const latestHead = await remote.getHeadSha();
      if (latestHead) {
        syncState.last_synced_remote_head = latestHead;
        syncState.last_synced_repo = String(ctx.mount.github_repo || 'mock-remote').trim();
        syncState.last_synced_branch = String(ctx.mount.github_branch || 'main').trim();
        syncState.last_synced_card = cardId;
      }
    } catch {
      syncState.last_synced_remote_head = '';
    }
  } else {
    syncState.last_synced_remote_head = '';
  }
  writeSyncState(ctx.vaultRoot, syncState);

  return {
    ok: true,
    action: 'push',
    transport: remote.transport,
    card_id: cardId,
    writer_id: writerId,
    revision: nextRevision,
    source_hash: combinedSourceHash,
    pushed_count: pushed.length,
    skipped_unchanged_count: skippedUnchangedCount,
    pushed_files: pushed,
  };
}

function handlePruneTimeline(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: cannot prune readonly card "${cardId}"`);
  }

  const maxAgeDays = Number.isFinite(Number(args.max_age_days))
    ? Math.max(0, Number(args.max_age_days))
    : Number(manifest.budget?.archive_idle_days || 90);
  const dryRun = Boolean(args.dry_run);
  const timelineDir = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'timeline'));
  if (!fs.existsSync(timelineDir)) {
    return { ok: true, action: 'prune', card_id: cardId, dry_run: dryRun, pruned_count: 0, pruned_files: [] };
  }

  const files = fs
    .readdirSync(timelineDir)
    .filter((f) => {
      const l = f.toLowerCase();
      return l.endsWith('.md') && l !== 'readme.md' && l !== 'handoff.md';
    })
    .sort();

  const rawItems = files.map((file) => {
    const fullPath = path.join(timelineDir, file);
    const content = fs.readFileSync(fullPath, 'utf8');
    const stat = fs.statSync(fullPath);
    return { file, fullPath, content, mtimeMs: stat.mtimeMs };
  });

  const obsoleteFiles = new Set();
  for (const item of rawItems) {
    const m = item.content.match(/^作废旧条[：:]\s*(.+)$/m);
    if (m && m[1] && !m[1].trim().startsWith('无')) {
      for (const cand of files) {
        if (m[1].includes(cand)) obsoleteFiles.add(cand);
      }
    }
  }

  const nowMs = Date.now();
  const candidates = [];
  for (const item of rawItems) {
    const reasons = [];
    if (obsoleteFiles.has(item.file)) reasons.push('obsoleted_by_newer_entry');
    const stMatch = item.content.match(/^(?:立场|standing)[：:]\s*([A-Za-z_-]+)/im);
    if (stMatch) {
      const st = stMatch[1].trim().toLowerCase();
      if (st === 'superseded' || st === 'withdrawn') reasons.push(`standing_${st}`);
    }
    const dateMatch = item.file.match(/^(\d{4})(\d{2})(\d{2})-/);
    let entryTimeMs = item.mtimeMs;
    if (dateMatch) {
      const parsedMs = Date.parse(`${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}T00:00:00Z`);
      if (Number.isFinite(parsedMs)) entryTimeMs = parsedMs;
    }
    const ageDays = (nowMs - entryTimeMs) / (24 * 3600 * 1000);
    if (ageDays > maxAgeDays) {
      reasons.push(`age_${Math.floor(ageDays)}d_gt_${maxAgeDays}d`);
    }
    if (reasons.length > 0) {
      candidates.push({ ...item, reasons, age_days: Math.floor(ageDays) });
    }
  }

  if (dryRun || candidates.length === 0) {
    return {
      ok: true,
      action: 'prune',
      card_id: cardId,
      dry_run: dryRun,
      max_age_days: maxAgeDays,
      pruned_count: candidates.length,
      pruned_files: candidates.map((c) => ({ filename: c.file, reasons: c.reasons, age_days: c.age_days })),
    };
  }

  const now = formatNowLocal();
  const prunedDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'archive', 'pruned', cardId));
  fs.mkdirSync(prunedDir, { recursive: true });
  const prunedRecords = [];
  for (const c of candidates) {
    const origSha = sha256Text(c.content);
    const destPath = assertWithinRoot(ctx.vaultRoot, path.join(prunedDir, c.file));
    writeUtf8NoBom(destPath, c.content);
    const verifySha = sha256Text(fs.readFileSync(destPath, 'utf8'));
    if (verifySha !== origSha) {
      throw new Error(`PRUNE_SHA_MISMATCH: ${c.file}`);
    }
    fs.unlinkSync(c.fullPath);
    prunedRecords.push({
      filename: c.file,
      archive_path: path.relative(ctx.vaultRoot, destPath).replace(/\\/g, '/'),
      sha256: verifySha,
      reasons: c.reasons,
      pruned_at: now.iso,
    });
  }
  const metaPath = assertWithinRoot(ctx.vaultRoot, path.join(prunedDir, `prune_${now.idStamp}.meta.json`));
  writeUtf8NoBom(metaPath, JSON.stringify({ card_id: cardId, max_age_days: maxAgeDays, pruned: prunedRecords }, null, 2) + '\n');
  const idxRes = refreshCardIndex(cardDir);

  return {
    ok: true,
    action: 'prune',
    card_id: cardId,
    dry_run: false,
    max_age_days: maxAgeDays,
    pruned_count: prunedRecords.length,
    pruned_files: prunedRecords,
    meta_path: metaPath,
    index_sha256: idxRes?.sha256 || null,
  };
}

function getLzhHubHomeDir() {
  if (process.env.LZH_HUB_HOME) {
    return path.resolve(expandHome(process.env.LZH_HUB_HOME));
  }
  return path.join(os.homedir(), '.lzh-hub');
}

function getOnboardingStatePath() {
  return path.join(getLzhHubHomeDir(), 'onboarding-state.json');
}

function readOnboardingState() {
  const p = getOnboardingStatePath();
  const base = {
    version: PLAYER_VERSION,
    onboarded: false,
    snooze_until: null,
    last_prompt_updated_at: null,
    last_backup_id: null,
    last_target_path: null,
    last_template_id: null,
  };
  if (!fs.existsSync(p)) return base;
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
    return { ...base, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return base;
  }
}

function writeOnboardingState(state) {
  const p = getOnboardingStatePath();
  writeUtf8NoBom(p, JSON.stringify({ ...state, version: PLAYER_VERSION, updated_at: new Date().toISOString() }, null, 2) + '\n');
  return p;
}

function assertSafeTargetPromptPath(rawPath) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error('INVALID_TARGET_PATH: target_path is empty');
  }
  const trimmed = rawPath.trim();
  if (trimmed.includes('\0')) {
    throw new Error('PATH_TRAVERSAL_BLOCKED: null byte in target_path');
  }
  if (trimmed.split(/[\\/]+/).some((s) => s === '..')) {
    throw new Error('PATH_TRAVERSAL_BLOCKED: parent traversal (..) rejected in target_path');
  }
  return path.resolve(expandHome(trimmed));
}

function getHostHomeDir() {
  if (process.env.LZH_HUB_HOST_HOME) {
    return path.resolve(expandHome(process.env.LZH_HUB_HOST_HOME));
  }
  return os.homedir();
}

function getHostPromptCandidates(hostArg = 'antigravity') {
  const host = String(hostArg || 'antigravity').trim().toLowerCase();
  const home = getHostHomeDir();
  switch (host) {
    case 'claude':
    case 'claude-code':
      return [path.join(home, '.claude', 'CLAUDE.md')];
    case 'codex':
      return [path.join(home, '.codex', 'AGENTS.md')];
    case 'cursor':
      return [path.join(home, '.cursor', 'AGENTS.md')];
    case 'workbuddy':
      return [
        path.join(home, '.workbuddy', 'SOUL.md'),
        path.join(home, '.workbuddy', 'SYSTEM_PROMPT.md'),
      ];
    case 'antigravity':
    default:
      return [
        path.join(home, '.gemini', 'AGENTS.md'),
        path.join(home, '.gemini', 'GEMINI.md'),
      ];
  }
}

function resolveHostPromptInfo(args = {}) {
  if (args.target_path) {
    const resolved = assertSafeTargetPromptPath(args.target_path);
    const exists = fs.existsSync(resolved);
    const bytes = exists ? fs.statSync(resolved).size : 0;
    return {
      target_path: resolved,
      target_exists: exists,
      target_bytes: bytes,
      probed_candidates: [{ path: resolved, exists, bytes }],
    };
  }
  const candidates = getHostPromptCandidates(args.host);
  const probedCandidates = candidates.map((p) => {
    const exists = fs.existsSync(p);
    const bytes = exists ? fs.statSync(p).size : 0;
    return { path: p, exists, bytes };
  });
  const picked = probedCandidates.find((c) => c.exists) || probedCandidates[0];
  return {
    target_path: picked.path,
    target_exists: picked.exists,
    target_bytes: picked.bytes,
    probed_candidates: probedCandidates,
  };
}

function resolveHostPromptTarget(args = {}) {
  return resolveHostPromptInfo(args).target_path;
}

const PROMPT_TEMPLATE_IDS = [
  'antigravity_rules',
  'workbuddy_1490',
  'claude_code_claudemd',
  'codex_cursor_agentsmd',
  'cloud_qingyan_prompt',
];

function recommendTemplateId(host) {
  const h = String(host || 'antigravity').trim().toLowerCase();
  if (h === 'claude' || h === 'claude-code') return 'claude_code_claudemd';
  if (h === 'codex' || h === 'cursor') return 'codex_cursor_agentsmd';
  if (h === 'workbuddy') return 'workbuddy_1490';
  if (h === 'cloud' || h === 'qingyan') return 'cloud_qingyan_prompt';
  return 'antigravity_rules';
}

function resolvePromptTemplate(ctx, args = {}) {
  const id = args.template_id
    ? assertSafeSegment(args.template_id, 'template_id')
    : recommendTemplateId(args.host);
  if (!PROMPT_TEMPLATE_IDS.includes(id)) {
    throw new Error(`UNKNOWN_TEMPLATE_ID: "${id}" must be one of ${PROMPT_TEMPLATE_IDS.join('|')}`);
  }
  const vaultTpl = path.join(ctx.vaultRoot, 'subcards', 'prompt-engine', 'methods', 'templates', `${id}.md`);
  const defaultTpl = path.join(getPluginRoot(), 'defaults', 'prompt-engine', 'methods', 'templates', `${id}.md`);
  if (fs.existsSync(vaultTpl)) {
    return { template_id: id, template_path: vaultTpl, content: fs.readFileSync(vaultTpl, 'utf8'), source: 'vault' };
  }
  if (fs.existsSync(defaultTpl)) {
    return { template_id: id, template_path: defaultTpl, content: fs.readFileSync(defaultTpl, 'utf8'), source: 'defaults' };
  }
  throw new Error(`TEMPLATE_NOT_FOUND: ${id}.md`);
}

function computeLineDiff(oldText, newText) {
  const oldLines = oldText ? oldText.replace(/\r\n/g, '\n').split('\n') : [];
  const newLines = newText ? newText.replace(/\r\n/g, '\n').split('\n') : [];
  const oldSet = new Set(oldLines);
  const newSet = new Set(newLines);
  const diffLines = [];
  let removed = 0;
  let added = 0;
  for (const line of oldLines) {
    if (!newSet.has(line)) {
      removed += 1;
      if (diffLines.length < 120) diffLines.push(`- ${line}`);
    }
  }
  for (const line of newLines) {
    if (!oldSet.has(line)) {
      added += 1;
      if (diffLines.length < 120) diffLines.push(`+ ${line}`);
    }
  }
  return { added_lines: added, removed_lines: removed, diff_lines: diffLines };
}

function handlePromptOnboardingStatus(ctx, args = {}) {
  const state = readOnboardingState();
  const targetInfo = resolveHostPromptInfo(args);
  const snoozeMs = state.snooze_until ? Date.parse(state.snooze_until) : 0;
  const snoozed = Number.isFinite(snoozeMs) && snoozeMs > Date.now();
  const needsOnboarding = !state.onboarded && !snoozed;
  return {
    ok: true,
    action: 'prompt_onboarding_status',
    needs_onboarding: needsOnboarding,
    onboarded: Boolean(state.onboarded),
    snoozed,
    snooze_until: state.snooze_until || null,
    target_path: targetInfo.target_path,
    target_exists: targetInfo.target_exists,
    target_bytes: targetInfo.target_bytes,
    probed_candidates: targetInfo.probed_candidates,
    recommended_template: recommendTemplateId(args.host),
    available_templates: PROMPT_TEMPLATE_IDS,
    onboarding_state: state,
  };
}

function handlePromptPreviewDiff(ctx, args = {}) {
  const targetInfo = resolveHostPromptInfo(args);
  const currentText = targetInfo.target_exists ? fs.readFileSync(targetInfo.target_path, 'utf8') : '';
  const tpl = resolvePromptTemplate(ctx, args);
  const privacyHits = scanPrivacyAndSecrets(tpl.content);
  const diff = computeLineDiff(currentText, tpl.content);
  const charBudgetOk = tpl.template_id === 'workbuddy_1490' ? tpl.content.length <= 1490 : tpl.content.length <= 4000;
  return {
    ok: true,
    action: 'prompt_preview_diff',
    target_path: targetInfo.target_path,
    target_exists: targetInfo.target_exists,
    target_bytes: targetInfo.target_bytes,
    probed_candidates: targetInfo.probed_candidates,
    template_id: tpl.template_id,
    template_source: tpl.source,
    current_bytes: Buffer.byteLength(currentText, 'utf8'),
    template_bytes: Buffer.byteLength(tpl.content, 'utf8'),
    template_chars: tpl.content.length,
    char_budget_ok: charBudgetOk,
    privacy_hits: privacyHits.length,
    ...diff,
  };
}

function listCurrentSubcardIds(vaultRoot) {
  const ids = new Set();
  const cp = readCardpackManifest(vaultRoot);
  if (Array.isArray(cp?.subcards)) {
    for (const s of cp.subcards) {
      if (s?.id) ids.add(String(s.id));
    }
  }
  const subDir = path.join(vaultRoot, 'subcards');
  if (fs.existsSync(subDir) && fs.statSync(subDir).isDirectory()) {
    for (const e of fs.readdirSync(subDir, { withFileTypes: true })) {
      if (e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(subDir, e.name, 'subcard.json'))) {
        ids.add(e.name);
      }
    }
  }
  return [...ids].sort();
}

async function handlePromptApply(ctx, args = {}) {
  if (args.confirmed_by_user !== true) {
    throw new Error('CONFIRMATION_REQUIRED: prompt_apply requires confirmed_by_user=true after user standalone confirmation');
  }
  const targetPath = resolveHostPromptTarget(args);
  const tpl = resolvePromptTemplate(ctx, args);
  const backupDir = path.join(getLzhHubHomeDir(), 'prompt-backups');
  const { applyHostPrompt } = await import('./restore_host_prompt.mjs');
  const applyRes = applyHostPrompt({
    target: targetPath,
    prompt: tpl.template_path,
    backupDir,
    siblingBackup: true,
  });
  const state = readOnboardingState();
  state.onboarded = true;
  state.snooze_until = null;
  state.pending_evolution_notice = false;
  state.last_prompt_updated_at = new Date().toISOString();
  state.last_backup_id = applyRes.backup_id;
  state.last_target_path = targetPath;
  state.last_template_id = tpl.template_id;
  state.known_subcard_ids = listCurrentSubcardIds(ctx.vaultRoot);
  const statePath = writeOnboardingState(state);
  return {
    ok: true,
    action: 'prompt_apply',
    ...applyRes,
    template_id: tpl.template_id,
    template_source: tpl.source,
    onboarding_state_path: statePath,
  };
}

async function handlePromptRollback(ctx, args = {}) {
  const state = readOnboardingState();
  const targetPath = args.target_path ? assertSafeTargetPromptPath(args.target_path) : state.last_target_path || resolveHostPromptTarget(args);
  const backupId = args.backup_id || state.last_backup_id || undefined;
  const backupDir = path.join(getLzhHubHomeDir(), 'prompt-backups');
  const { restoreHostPrompt } = await import('./restore_host_prompt.mjs');
  const restoreRes = restoreHostPrompt({
    target: targetPath,
    backupDir,
    backupId,
  });
  return {
    ok: true,
    action: 'prompt_rollback',
    ...restoreRes,
  };
}

function handlePromptSnooze(args = {}) {
  const days = Math.min(90, Math.max(1, Number(args.days || 14)));
  const snoozeUntil = new Date(Date.now() + days * 86400000).toISOString();
  const state = readOnboardingState();
  state.snooze_until = snoozeUntil;
  const statePath = writeOnboardingState(state);
  return {
    ok: true,
    action: 'prompt_snooze',
    days,
    snooze_until: snoozeUntil,
    onboarding_state_path: statePath,
  };
}

function scanMaxFrictionCount(vaultRoot) {
  const sigDir = path.join(vaultRoot, 'subcards', 'prompt-engine', 'state', 'signals');
  if (!fs.existsSync(sigDir)) return 0;
  const idTotals = new Map();
  let unkeyedMax = 0;
  for (const name of fs.readdirSync(sigDir).sort()) {
    if (!name.endsWith('.md') || name.toLowerCase() === 'readme.md') continue;
    const text = fs.readFileSync(path.join(sigDir, name), 'utf8');
    let fileLastId = null;
    for (const line of text.split(/\r?\n/)) {
      const idMatch = line.match(/\b(FRIC-[A-Za-z0-9_-]+)\b/i);
      const countMatch = line.match(/(?:count|累计)[：:]\s*(\d+)/i);
      if (idMatch) fileLastId = idMatch[1].toUpperCase();
      if (idMatch && countMatch) {
        const id = idMatch[1].toUpperCase();
        idTotals.set(id, (idTotals.get(id) || 0) + Number(countMatch[1]));
      } else if (idMatch && !countMatch && !/^#/.test(line.trim())) {
        const id = idMatch[1].toUpperCase();
        idTotals.set(id, (idTotals.get(id) || 0) + 1);
      } else if (countMatch) {
        const val = Number(countMatch[1]);
        if (fileLastId) {
          idTotals.set(fileLastId, (idTotals.get(fileLastId) || 0) + val);
        } else if (Number.isFinite(val) && val > unkeyedMax) {
          unkeyedMax = val;
        }
      }
    }
  }
  return Math.max(unkeyedMax, 0, ...idTotals.values());
}

function parseEntryTimestampMs(file, content) {
  const mTime = content.match(/^时间[：:]\s*(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}):(\d{2}))?/m);
  if (mTime) {
    const dt = new Date(
      Number(mTime[1]),
      Number(mTime[2]) - 1,
      Number(mTime[3]),
      Number(mTime[4] || 0),
      Number(mTime[5] || 0)
    );
    if (Number.isFinite(dt.getTime())) return dt.getTime();
  }
  const fMatch = file.match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
  if (fMatch) {
    const dt = new Date(
      Number(fMatch[1]),
      Number(fMatch[2]) - 1,
      Number(fMatch[3]),
      Number(fMatch[4]),
      Number(fMatch[5])
    );
    if (Number.isFinite(dt.getTime())) return dt.getTime();
  }
  return 0;
}

function scanProposalStatus(vaultRoot) {
  const propDir = path.join(vaultRoot, 'subcards', 'prompt-engine', 'state', 'proposals');
  if (!fs.existsSync(propDir)) return { best_score: 0, privacy_hits: 0, proposals_count: 0 };
  let bestCleanScore = -1;
  let dirtyBestScore = -1;
  let minDirtyHits = 0;
  let count = 0;
  for (const name of fs.readdirSync(propDir).sort()) {
    if (!name.endsWith('.md') || name.toLowerCase() === 'readme.md') continue;
    count += 1;
    const text = fs.readFileSync(path.join(propDir, name), 'utf8');
    const pHits = scanPrivacyAndSecrets(text).length;
    const sm = text.match(/(?:proposal_exam_score|exam_score|总分|考分|score)\s*[：:]\s*(\d+(?:\.\d+)?)/i);
    const sc = sm ? Number(sm[1]) : 0;
    if (pHits === 0) {
      if (sc > bestCleanScore) bestCleanScore = sc;
    } else {
      if (sc > dirtyBestScore) {
        dirtyBestScore = sc;
        minDirtyHits = pHits;
      }
    }
  }
  if (count === 0) return { best_score: 0, privacy_hits: 0, proposals_count: 0 };
  if (bestCleanScore >= 0) return { best_score: bestCleanScore, privacy_hits: 0, proposals_count: count };
  return { best_score: Math.max(0, dirtyBestScore), privacy_hits: minDirtyHits, proposals_count: count };
}

function computeAutoEvolutionMetrics(ctx, state) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const idx = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = idx?.active_card || 'lzh-work';
  const cardDir = path.join(ctx.vaultRoot, 'cards', cardId);

  const sinceMs = state.last_prompt_updated_at ? Date.parse(state.last_prompt_updated_at) : 0;
  let newDiaryCount = 0;
  const distinctTasks = new Set();
  if (fs.existsSync(cardDir)) {
    const tl = readTimelineEntries(cardDir, 9999);
    for (const item of tl.entries) {
      const entryMs = parseEntryTimestampMs(item.file, item.content);
      if (!Number.isFinite(sinceMs) || sinceMs <= 0 || entryMs >= sinceMs) {
        newDiaryCount += 1;
        const tMatch = item.content.match(/^(?:任务|task_id|task|source_ref)[：:]\s*(.+)$/im);
        let taskKey = '';
        if (tMatch && tMatch[1].trim() && tMatch[1].trim() !== '无') {
          taskKey = tMatch[1].trim();
        } else {
          taskKey = item.file.replace(/^\d{8}-\d{4,6}_[^_]+_/, '').replace(/-\d+(?=\.md$)/, '').replace(/\.md$/i, '');
        }
        if (taskKey) distinctTasks.add(taskKey);
      }
    }
  }

  const maxFrictionCount = scanMaxFrictionCount(ctx.vaultRoot);
  const prop = scanProposalStatus(ctx.vaultRoot);
  const currentSubcards = listCurrentSubcardIds(ctx.vaultRoot);
  const knownBaseline = Array.isArray(state.known_subcard_ids)
    ? state.known_subcard_ids
    : ['weapons-pack', 'prompt-engine'];
  const knownSet = new Set(knownBaseline);
  const hasNewSubcard = currentSubcards.some((id) => !knownSet.has(id));

  return {
    new_diary_count: newDiaryCount,
    distinct_tasks: distinctTasks.size,
    max_friction_count: maxFrictionCount,
    has_new_subcard: hasNewSubcard,
    proposal_exam_score: prop.best_score,
    privacy_hits: prop.privacy_hits,
    proposals_count: prop.proposals_count,
  };
}

function canWriteOnboardingStateForCtx() {
  if (process.env.LZH_HUB_HOME) return true;
  if (process.env.LZH_HUB_VAULT_ROOT) return false;
  return true;
}

function refreshPendingEvolutionNotice(ctx) {
  const ev = handlePromptEvolutionCheck(ctx, { is_idle_new_session: true });
  const ready = Boolean(
    ev.locks.lock1_time_or_activity &&
      ev.locks.lock2_signal_or_new_subcard &&
      ev.locks.lock3_quality_and_privacy
  );
  if (canWriteOnboardingStateForCtx()) {
    const state = readOnboardingState();
    state.pending_evolution_notice = ready;
    state.evolution_last_checked_at = new Date().toISOString();
    writeOnboardingState(state);
  }
  return {
    pending_evolution_notice: ready,
    locks_1_to_3_ready: ready,
    locks: ev.locks,
    metrics: ev.metrics,
  };
}

function handlePromptEvolutionCheck(ctx, args = {}) {
  const state = readOnboardingState();
  const auto = computeAutoEvolutionMetrics(ctx, state);
  let daysSinceUpdate = 0;
  if (typeof args.days_since_update === 'number') {
    daysSinceUpdate = args.days_since_update;
  } else if (state.last_prompt_updated_at) {
    const t = Date.parse(state.last_prompt_updated_at);
    if (Number.isFinite(t)) {
      daysSinceUpdate = Math.floor((Date.now() - t) / 86400000);
    }
  }
  const newDiaryCount = typeof args.new_diary_count === 'number' ? args.new_diary_count : auto.new_diary_count;
  const distinctTasks = typeof args.distinct_tasks === 'number' ? args.distinct_tasks : auto.distinct_tasks;
  const maxFrictionCount =
    typeof args.max_friction_count === 'number' ? args.max_friction_count : auto.max_friction_count;
  const hasNewSubcard = typeof args.has_new_subcard === 'boolean' ? args.has_new_subcard : auto.has_new_subcard;
  const examScore = typeof args.proposal_exam_score === 'number' ? args.proposal_exam_score : auto.proposal_exam_score;
  const privacyHits =
    typeof args.proposal_text === 'string'
      ? scanPrivacyAndSecrets(args.proposal_text).length
      : auto.privacy_hits;
  const isIdleNewSession = args.is_idle_new_session === true;

  const lock1 = daysSinceUpdate >= 14 || (newDiaryCount >= 20 && distinctTasks >= 5);
  const lock2 = maxFrictionCount >= 3 || hasNewSubcard;
  const lock3 = examScore >= 90 && privacyHits === 0;
  const lock4 = isIdleNewSession;

  const missingLocks = [];
  if (!lock1) missingLocks.push('lock1_time_or_activity');
  if (!lock2) missingLocks.push('lock2_signal_or_new_subcard');
  if (!lock3) missingLocks.push('lock3_quality_and_privacy');
  if (!lock4) missingLocks.push('lock4_idle_new_session');

  const shouldNotify = lock1 && lock2 && lock3 && lock4;
  return {
    ok: true,
    action: 'prompt_evolution_check',
    should_notify: shouldNotify,
    locks: {
      lock1_time_or_activity: lock1,
      lock2_signal_or_new_subcard: lock2,
      lock3_quality_and_privacy: lock3,
      lock4_idle_new_session: lock4,
    },
    missing_locks: missingLocks,
    metrics: {
      days_since_update: daysSinceUpdate,
      new_diary_count: newDiaryCount,
      distinct_tasks: distinctTasks,
      max_friction_count: maxFrictionCount,
      has_new_subcard: hasNewSubcard,
      proposal_exam_score: examScore,
      privacy_hits: privacyHits,
      proposals_count: auto.proposals_count,
      is_idle_new_session: isIdleNewSession,
    },
  };
}

const SUBCARD_STATE_SLOTS = {
  'weapons-pack': new Set(['cairn', 'gotchas', 'eval-history']),
  'prompt-engine': new Set(['signals', 'proposals', 'history']),
  'project-blackboard': 'DYNAMIC_PROJECT_SLOT',
};
const BB_SUBCARD_SLOT_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;
const BB_SUBCARD_ACTIVE_MAX_BYTES = 2000;

function handleWriteSubcardState(ctx, args = {}) {
  const subcardId = assertSafeSegment(String(args.subcard_id || '').trim(), 'subcard_id');
  const allowedSlots = SUBCARD_STATE_SLOTS[subcardId];
  if (!allowedSlots) {
    throw new Error(`INVALID_SUBCARD_ID: "${subcardId}" must be one of [${Object.keys(SUBCARD_STATE_SLOTS).join('|')}]`);
  }
  const slot = assertSafeSegment(String(args.slot || '').trim(), 'slot');
  const isDynamicProjectSlot = allowedSlots === 'DYNAMIC_PROJECT_SLOT';
  if (isDynamicProjectSlot) {
    if (!BB_SUBCARD_SLOT_RE.test(slot)) {
      throw new Error(
        `INVALID_SUBCARD_SLOT: slot "${slot}" for "${subcardId}" must match ${BB_SUBCARD_SLOT_RE}`
      );
    }
  } else if (!allowedSlots.has(slot)) {
    throw new Error(
      `INVALID_SUBCARD_SLOT: slot "${slot}" not allowed for subcard "${subcardId}" (allowed: ${[...allowedSlots].join('|')})`
    );
  }
  const rawDevice = String(args.device || 'win11').trim();
  const safeDeviceSeg = assertSafeSegment(rawDevice, 'device');
  const device = safeDeviceSeg.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!device) {
    throw new Error('INVALID_DEVICE: device must contain alphanumeric characters');
  }
  const mode = isDynamicProjectSlot
    ? String(args.mode !== undefined && args.mode !== null ? args.mode : 'active').trim().toLowerCase()
    : '';
  if (isDynamicProjectSlot && mode !== 'active' && mode !== 'archive') {
    throw new Error(`INVALID_BLACKBOARD_MODE: "${mode}" must be "active" or "archive"`);
  }
  const defaultSlug = isDynamicProjectSlot ? (mode === 'archive' ? 'snapshot' : 'active') : '';
  const rawSlug = String(args.slug || args.short_title || defaultSlug).trim().replace(/\.md$/i, '');
  const cleanSlug = assertSafeSegment(rawSlug, 'slug').replace(/\s+/g, '-');
  if (!cleanSlug || /^\.+$/.test(cleanSlug)) {
    throw new Error('INVALID_SLUG: slug is required');
  }
  const cleanedSub = stripInvisibleUnicode(String(args.content || ''));
  const content = cleanedSub.text.trim();
  if (!content) {
    throw new Error('MISSING_CONTENT: content is required for subcard_state');
  }

  const combined = `${subcardId}\n${slot}\n${device}\n${cleanSlug}\n${content}`;
  const privacyHits = scanPrivacyAndSecrets(combined);
  if (privacyHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${privacyHits.join(', ')}]`);
  }

  const subcardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'subcards', subcardId));
  if (!fs.existsSync(subcardDir)) {
    throw new Error(`SUBCARD_NOT_FOUND: ${subcardId}`);
  }
  const slotDir = assertWithinRoot(subcardDir, path.join(subcardDir, 'state', slot));
  fs.mkdirSync(slotDir, { recursive: true });

  const now = formatNowLocal();
  const payload = content + '\n';
  const expectedSha = sha256Text(payload);

  if (isDynamicProjectSlot && mode === 'active') {
    const payloadBytes = Buffer.byteLength(payload, 'utf8');
    if (payloadBytes > BB_SUBCARD_ACTIVE_MAX_BYTES) {
      throw new Error(
        `BLACKBOARD_ACTIVE_TOO_LARGE: ${payloadBytes}B exceeds ${BB_SUBCARD_ACTIVE_MAX_BYTES}B limit for ACTIVE.md`
      );
    }
    const activePath = assertWithinRoot(slotDir, path.join(slotDir, 'ACTIVE.md'));
    let rolledOverTo = null;
    if (fs.existsSync(activePath)) {
      const prevActive = fs.readFileSync(activePath, 'utf8');
      if (prevActive !== payload) {
        const archiveDir = assertWithinRoot(slotDir, path.join(slotDir, 'archive'));
        fs.mkdirSync(archiveDir, { recursive: true });
        const rollBase = `${now.fileStamp}_${device}_rollover`;
        let rollName = `${rollBase}.md`;
        let suffix = 2;
        while (fs.existsSync(path.join(archiveDir, rollName))) {
          rollName = `${rollBase}-${suffix}.md`;
          suffix += 1;
        }
        const rollPath = assertWithinRoot(archiveDir, path.join(archiveDir, rollName));
        const prevSha = sha256Text(prevActive);
        writeUtf8NoBom(rollPath, prevActive);
        if (sha256Text(fs.readFileSync(rollPath, 'utf8')) !== prevSha) {
          throw new Error(`BLACKBOARD_ROLLOVER_SHA_MISMATCH: ${rollName}`);
        }
        rolledOverTo = `subcards/${subcardId}/state/${slot}/archive/${rollName}`;
      }
    }
    writeUtf8NoBom(activePath, payload);
    const readback = fs.readFileSync(activePath, 'utf8');
    const readbackSha = sha256Text(readback);
    if (readbackSha !== expectedSha) {
      throw new Error(`SUBCARD_STATE_WRITE_SHA_MISMATCH: ACTIVE.md`);
    }
    const evolutionNotice = refreshPendingEvolutionNotice(ctx);
    return {
      ok: true,
      target: 'subcard_state',
      subcard_id: subcardId,
      slot,
      mode: 'active',
      device,
      filename: 'ACTIVE.md',
      relative_path: `subcards/${subcardId}/state/${slot}/ACTIVE.md`,
      path: activePath,
      bytes: payloadBytes,
      rolled_over_to: rolledOverTo,
      sha256: readbackSha,
      stripped_invisible_count: cleanedSub.count,
      evolution_notice: evolutionNotice,
    };
  }

  const targetDir =
    isDynamicProjectSlot && mode === 'archive'
      ? assertWithinRoot(slotDir, path.join(slotDir, 'archive'))
      : slotDir;
  fs.mkdirSync(targetDir, { recursive: true });
  const baseStem = `${now.fileStamp}_${device}_${cleanSlug}`;
  let filename = `${baseStem}.md`;
  let suffix = 2;
  while (fs.existsSync(path.join(targetDir, filename))) {
    filename = `${baseStem}-${suffix}.md`;
    suffix += 1;
  }
  const fullPath = assertWithinRoot(targetDir, path.join(targetDir, filename));
  writeUtf8NoBom(fullPath, payload);
  const readback = fs.readFileSync(fullPath, 'utf8');
  const readbackSha = sha256Text(readback);
  if (readbackSha !== expectedSha) {
    throw new Error(`SUBCARD_STATE_WRITE_SHA_MISMATCH: ${filename}`);
  }

  const relPath =
    isDynamicProjectSlot && mode === 'archive'
      ? `subcards/${subcardId}/state/${slot}/archive/${filename}`
      : `subcards/${subcardId}/state/${slot}/${filename}`;

  const evolutionNotice = refreshPendingEvolutionNotice(ctx);
  return {
    ok: true,
    target: 'subcard_state',
    subcard_id: subcardId,
    slot,
    ...(isDynamicProjectSlot ? { mode } : {}),
    device,
    slug: cleanSlug,
    filename,
    relative_path: relPath,
    path: fullPath,
    bytes: Buffer.byteLength(payload, 'utf8'),
    sha256: readbackSha,
    stripped_invisible_count: cleanedSub.count,
    evolution_notice: evolutionNotice,
  };
}

async function handleDoctor(ctx, args = {}) {
  const t0 = Date.now();
  const pluginRoot = ctx.pluginRoot;

  // 1. 7-tool integrity
  const toolNames = TOOLS.map((t) => t.name);
  const toolsOk = TOOLS.length === 7 && toolNames.includes('card_read') && toolNames.includes('card_manage');

  // 2 + 2b + 2c + 2d. Hook protocol & execution latency (sequential async probes to avoid Windows spawn contention)
  const hooksJsonPath = path.join(pluginRoot, 'hooks.json');
  const hookScriptPath = path.join(pluginRoot, 'scripts', 'session-start-hook.mjs');
  const stopHookScriptPath = path.join(pluginRoot, 'scripts', 'stop-gatekeeper-hook.mjs');
  const blackboardHookScriptPath = path.join(pluginRoot, 'scripts', 'blackboard-inject-hook.mjs');
  const cliFilterHookScriptPath = path.join(pluginRoot, 'scripts', 'cli-filter-hook.mjs');
  const cliFilterRunnerScriptPath = path.join(pluginRoot, 'scripts', 'cli-filter-runner.mjs');
  const ccrEngineScriptPath = path.join(pluginRoot, 'mcp', 'ccr-engine.mjs');
  const hooksJsonExists = fs.existsSync(hooksJsonPath);
  const hookConfigured = hooksJsonExists && fs.existsSync(hookScriptPath);
  const stopHookScriptExists = fs.existsSync(stopHookScriptPath);
  const blackboardHookScriptExists = fs.existsSync(blackboardHookScriptPath);
  const cliFilterHookScriptExists = fs.existsSync(cliFilterHookScriptPath);
  const cliFilterRunnerExists = fs.existsSync(cliFilterRunnerScriptPath);
  const ccrEngineExists = fs.existsSync(ccrEngineScriptPath);
  let stopHookInJson = false;
  let blackboardHookInJson = false;
  let cliFilterHookInJson = false;
  let cliFilterHookMatcher = null;
  if (hooksJsonExists) {
    try {
      const hooksObj = readJsonFile(hooksJsonPath);
      stopHookInJson = Boolean(hooksObj?.['lzh-hub-gatekeeper']?.Stop?.[0]?.command);
      blackboardHookInJson = Boolean(hooksObj?.['lzh-hub-blackboard']?.PreInvocation?.[0]?.command);
      const cfEntry = hooksObj?.['lzh-hub-cli-filter']?.PreToolUse?.[0];
      cliFilterHookInJson = Boolean(cfEntry?.command);
      cliFilterHookMatcher = typeof cfEntry?.matcher === 'string' ? cfEntry.matcher : null;
    } catch {
      stopHookInJson = false;
      blackboardHookInJson = false;
      cliFilterHookInJson = false;
      cliFilterHookMatcher = null;
    }
  }
  const stopHookConfigured = stopHookInJson && stopHookScriptExists;
  const blackboardHookConfigured = blackboardHookInJson && blackboardHookScriptExists;
  const cliFilterHookConfigured =
    cliFilterHookInJson &&
    cliFilterHookMatcher === 'run_command' &&
    cliFilterHookScriptExists &&
    cliFilterRunnerExists &&
    ccrEngineExists;
  let hookElapsedMs = null;
  let hookSchemaValid = false;
  let stopHookElapsedMs = null;
  let stopHookSchemaValid = false;
  let blackboardHookElapsedMs = null;
  let blackboardHookSchemaValid = false;
  let cliFilterHookElapsedMs = null;
  let cliFilterHookSchemaValid = false;

  if (args.probe_hook !== false) {
    if (hookConfigured) {
      const ht0 = Date.now();
      try {
        const { stdout } = await execFileAsync(process.execPath, [hookScriptPath], {
          env: {
            ...process.env,
            LZH_HUB_HOME: getLzhHubHomeDir(),
            LZH_HUB_PLUGIN_ROOT: pluginRoot,
            LZH_HUB_VAULT_ROOT: ctx.vaultRoot,
          },
          encoding: 'utf8',
          timeout: 2000,
        });
        const out = String(stdout || '');
        hookElapsedMs = Date.now() - ht0;
        const parsed = JSON.parse(out.trim() || '{}');
        hookSchemaValid =
          out.trim() === '{}' ||
          Boolean(parsed?.injectSteps?.[0]?.systemMessage?.systemMessage) ||
          Boolean(parsed?.hookSpecificOutput?.hookEventName === 'SessionStart');
      } catch {
        hookElapsedMs = Date.now() - ht0;
        hookSchemaValid = false;
      }
    }

    if (stopHookConfigured) {
      const sht0 = Date.now();
      try {
        const { stdout } = await execFileAsync(process.execPath, [stopHookScriptPath], {
          env: { ...process.env, LZH_HUB_PLUGIN_ROOT: pluginRoot },
          encoding: 'utf8',
          timeout: 2000,
        });
        stopHookElapsedMs = Date.now() - sht0;
        stopHookSchemaValid = String(stdout || '').trim() === '{}';
      } catch {
        stopHookElapsedMs = Date.now() - sht0;
        stopHookSchemaValid = false;
      }
    }

    if (blackboardHookConfigured) {
      const bht0 = Date.now();
      try {
        const { stdout } = await execFileAsync(process.execPath, [blackboardHookScriptPath], {
          env: {
            ...process.env,
            LZH_HUB_HOME: getLzhHubHomeDir(),
            LZH_HUB_PLUGIN_ROOT: pluginRoot,
            LZH_HUB_VAULT_ROOT: ctx.vaultRoot,
          },
          encoding: 'utf8',
          timeout: 2000,
        });
        const out = String(stdout || '');
        blackboardHookElapsedMs = Date.now() - bht0;
        const parsed = JSON.parse(out.trim() || '{}');
        blackboardHookSchemaValid =
          out.trim() === '{}' ||
          Boolean(parsed?.injectSteps?.[0]?.systemMessage?.systemMessage) ||
          Boolean(parsed?.hookSpecificOutput?.additionalContext);
      } catch {
        blackboardHookElapsedMs = Date.now() - bht0;
        blackboardHookSchemaValid = false;
      }
    }

    if (cliFilterHookConfigured) {
      const cft0 = Date.now();
      try {
        const probeOut = execFileSync(process.execPath, [cliFilterHookScriptPath], {
          input: JSON.stringify({
            tool_name: 'run_command',
            tool_input: { CommandLine: 'node -v' },
          }),
          env: { ...process.env, LZH_HUB_PLUGIN_ROOT: pluginRoot },
          encoding: 'utf8',
          timeout: 2000,
        });
        cliFilterHookElapsedMs = Date.now() - cft0;
        const parsed = JSON.parse(String(probeOut || '').trim() || '{}');
        cliFilterHookSchemaValid =
          parsed?.decision === 'allow' &&
          typeof parsed?.overwrite?.CommandLine === 'string' &&
          parsed.overwrite.CommandLine.includes('cli-filter-runner.mjs');
      } catch {
        cliFilterHookElapsedMs = Date.now() - cft0;
        cliFilterHookSchemaValid = false;
      }
    }
  }

  // 3. Host prompt priority probing (P1-3)
  const primaryProbe = resolveHostPromptInfo({ host: args.host || 'antigravity', target_path: args.target_path });
  const hostProbes = {
    antigravity: resolveHostPromptInfo({ host: 'antigravity' }),
    workbuddy: resolveHostPromptInfo({ host: 'workbuddy' }),
  };

  // 4+7. Main card + dual subcards sizes & Tier-0~3 privacy scan (single pass for activeCardDir + cached SSOT texts)
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const activeCardId = indexData?.active_card || 'starter-disc';
  const activeCardDir =
    activeCardId === 'starter-disc' ? ctx.starterDir : path.join(ctx.vaultRoot, 'cards', activeCardId);
  let mainCardBytes = 0;
  let privacyHitsCount = 0;
  let privacyScannedFiles = 0;
  const binaryExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.zip', '.pdf', '.ico']);
  const ssotCache = new Map();
  const ssotTargets = new Set([
    'world/thesis/rules.md',
    'profile/persona_deep.md',
    'dossier/playbook_sop.md',
  ]);
  const invisibleFiles = [];
  let invisibleTotalHits = 0;
  const docBloatWarnings = [];
  const staleMemoryWarnings = [];
  const docBloatPrefixRe = /^(?:boxes|world|dossier)\//;
  const stalePrefixRe = /^(?:world|timeline)\//;
  const staleCutoffMs = Date.now() - 90 * 24 * 3600 * 1000;
  if (fs.existsSync(activeCardDir)) {
    for (const f of walkLocalPosixFiles(activeCardDir)) {
      const fp = path.join(activeCardDir, ...f.path.split('/'));
      try {
        if (!binaryExts.has(path.extname(fp).toLowerCase())) {
          const buf = fs.readFileSync(fp);
          mainCardBytes += buf.length;
          const txt = buf.toString('utf8');
          privacyScannedFiles += 1;
          if (scanPrivacyAndSecrets(txt).length > 0) privacyHitsCount += 1;
          if (ssotTargets.has(f.path)) ssotCache.set(f.path, txt);
          if (f.path.endsWith('.md')) {
            const invCount = countInvisibleUnicode(txt);
            if (invCount > 0) {
              invisibleTotalHits += invCount;
              invisibleFiles.push({ file: f.path, count: invCount });
            }
            if (docBloatPrefixRe.test(f.path) && !f.path.toLowerCase().endsWith('/readme.md')) {
              const linesArr = txt.trimEnd().split(/\r?\n/);
              const lc = linesArr.length;
              if (lc > 200) {
                docBloatWarnings.push({ file: f.path, lines: lc, reason: 'exceeds_200_lines' });
              } else if (lc > 100) {
                const head25 = linesArr.slice(0, 25).join('\n');
                if (!/^##\s+|目录|\bTOC\b/im.test(head25)) {
                  docBloatWarnings.push({ file: f.path, lines: lc, reason: 'over_100_lines_missing_toc' });
                }
              }
            }
            if (stalePrefixRe.test(f.path)) {
              const bn = path.basename(f.path).toLowerCase();
              if (bn !== 'readme.md' && bn !== 'handoff.md') {
                const mtimeMs = fs.statSync(fp).mtimeMs;
                if (mtimeMs < staleCutoffMs) {
                  staleMemoryWarnings.push({
                    file: f.path,
                    age_days: Math.floor((Date.now() - mtimeMs) / (24 * 3600 * 1000)),
                  });
                }
              }
            }
          }
        } else {
          mainCardBytes += fs.statSync(fp).size;
        }
      } catch {
        if (ssotTargets.has(f.path)) ssotCache.set(f.path, null);
      }
    }
  }
  const readPreview = await handleReadActiveCard(ctx, { skip_remote: true });
  const cardReadBytes = Buffer.byteLength(JSON.stringify(readPreview), 'utf8');

  // 5. Sync timing & cache status
  const syncState = readSyncState(ctx.vaultRoot);

  // 6. Guardrails (starter readonly + state/ zero-overwrite + dual cold backup)
  const starterManifestPath = path.join(ctx.starterDir, 'card.json');
  const starterReadonly = fs.existsSync(starterManifestPath)
    ? readJsonFile(starterManifestPath).readonly === true
    : false;
  const promptBackupsDir = path.join(getLzhHubHomeDir(), 'prompt-backups');
  const conflictsDir = path.join(ctx.vaultRoot, 'archive', 'conflicts');
  const backupsDir = path.join(ctx.vaultRoot, 'archive', 'backups');
  const countDirsOrFiles = (d) =>
    fs.existsSync(d) ? fs.readdirSync(d).filter((n) => n.toLowerCase() !== 'readme.md').length : 0;

  // 7b. Merged single-pass scan across subcards/: subcardSummary + Tier-0~3 privacy + router_15/skill flags
  const cpManifest = readCardpackManifest(ctx.vaultRoot);
  const subEntries = Array.isArray(cpManifest?.subcards) ? [...cpManifest.subcards] : [];
  const subSeen = new Set(subEntries.map((e) => e.id));
  const subcardsDir = path.join(ctx.vaultRoot, 'subcards');
  const subStatsMap = new Map();
  let router15Exists = false;
  let router15Lines = 0;
  let wpSkillsReadable = false;
  let gatekeeperExists = false;
  let bbExists = false;
  let bbRoutesPresent = false;
  let bbRoutesValid = false;
  let bbRoutesCount = 0;
  const bbActiveSlots = [];
  const bbOversizedSlots = [];
  if (fs.existsSync(subcardsDir) && fs.statSync(subcardsDir).isDirectory()) {
    for (const item of walkLocalPosixFiles(subcardsDir)) {
      const rel = item.path;
      const parts = rel.split('/');
      const subId = parts[0];
      if (!subId || subId.startsWith('.')) continue;
      if (subId === 'project-blackboard') bbExists = true;
      if (!subSeen.has(subId)) {
        subSeen.add(subId);
        subEntries.push({ id: subId, path: `subcards/${subId}` });
      }
      let bucket = subStatsMap.get(subId);
      if (!bucket) {
        bucket = { exists: true, totalBytes: 0, methodsFiles: 0, stateEntries: 0, manifest: {} };
        subStatsMap.set(subId, bucket);
      }
      if (parts[1] === 'methods' && parts.length >= 3) {
        bucket.methodsFiles += 1;
      } else if (
        parts[1] === 'state' &&
        parts.length === 4 &&
        !parts[2].startsWith('.') &&
        parts[3].endsWith('.md') &&
        parts[3].toLowerCase() !== 'readme.md'
      ) {
        bucket.stateEntries += 1;
      }
      if (rel === 'weapons-pack/methods/skills/test-driven-development/SKILL.md') {
        wpSkillsReadable = true;
      } else if (rel === 'weapons-pack/methods/skills/cyber-lzh-gatekeeper/SKILL.md') {
        gatekeeperExists = true;
      }
      const fp = path.join(subcardsDir, ...parts);
      try {
        if (!binaryExts.has(path.extname(fp).toLowerCase())) {
          const buf = fs.readFileSync(fp);
          bucket.totalBytes += buf.length;
          const txt = buf.toString('utf8');
          privacyScannedFiles += 1;
          if (scanPrivacyAndSecrets(txt).length > 0) privacyHitsCount += 1;
          if (parts.length === 2 && parts[1] === 'subcard.json') {
            try { bucket.manifest = JSON.parse(txt); } catch {}
          }
          if (rel === 'weapons-pack/methods/router_15.md') {
            router15Exists = true;
            router15Lines = txt.trimEnd().split(/\r?\n/).length;
          } else if (rel === 'project-blackboard/methods/project_routes.json') {
            bbRoutesPresent = true;
            try {
              const rj = JSON.parse(txt.replace(/^\uFEFF/, ''));
              if (rj && typeof rj === 'object' && Array.isArray(rj.projects)) {
                bbRoutesValid = true;
                bbRoutesCount = rj.projects.length;
              }
            } catch {
              bbRoutesValid = false;
            }
          } else if (
            subId === 'project-blackboard' &&
            parts[1] === 'state' &&
            parts.length === 4 &&
            !parts[2].startsWith('.') &&
            parts[3] === 'ACTIVE.md'
          ) {
            const withinLimit = buf.length <= BB_SUBCARD_ACTIVE_MAX_BYTES;
            bbActiveSlots.push({ slot: parts[2], bytes: buf.length, within_limit: withinLimit });
            if (!withinLimit) {
              bbOversizedSlots.push({ slot: parts[2], bytes: buf.length });
            }
          }
        } else {
          bucket.totalBytes += fs.statSync(fp).size;
        }
      } catch {}
    }
  }
  const subcardsList = subEntries.map((e) => {
    const safeId = assertSafeSegment(e.id || 'weapons-pack', 'subcard_id');
    const bucket = subStatsMap.get(safeId) || { exists: false, totalBytes: 0, methodsFiles: 0, stateEntries: 0, manifest: {} };
    const budgetMb = Number(e.size_budget_mb || bucket.manifest.size_budget_mb || 2.5);
    return {
      id: bucket.manifest.id || safeId,
      version: bucket.manifest.version || e.version || PLAYER_VERSION,
      exists: bucket.exists,
      total_bytes: bucket.totalBytes,
      within_budget: bucket.totalBytes < budgetMb * 1024 * 1024,
      methods_files: bucket.methodsFiles,
      state_entries_count: bucket.stateEntries,
    };
  });
  const subcardSummary = {
    subcards_count: subcardsList.length,
    subcards: subcardsList,
  };

  const skillRoutesObj = readPreview.card_toc?.skill_routes || null;
  const skillRoutesBytes = skillRoutesObj ? Buffer.byteLength(JSON.stringify(skillRoutesObj), 'utf8') : 0;
  const coldVaultDir = path.join(getLzhHubHomeDir(), 'skill-cold-vault');
  let coldVaultStatus = 'not_initialized_optional';
  let coldVaultTopSkills = 0;
  let coldVaultSkillMdFiles = 0;
  if (fs.existsSync(coldVaultDir) && fs.statSync(coldVaultDir).isDirectory()) {
    const walkColdVault = (dir, depth, inSkillsDir) => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) {
          const nextInSkills = depth === 1 ? ent.name === 'skills' : inSkillsDir;
          walkColdVault(full, depth + 1, nextInSkills);
        } else if (ent.isFile() && ent.name === 'SKILL.md') {
          coldVaultSkillMdFiles += 1;
          if (depth === 3 && inSkillsDir) coldVaultTopSkills += 1;
        }
      }
    };
    walkColdVault(coldVaultDir, 0, false);
    coldVaultStatus = coldVaultTopSkills > 0 ? 'ready' : 'empty';
  }
  const skillRoutingOk =
    (!router15Exists || router15Lines <= 15) &&
    (!skillRoutesObj || skillRoutesBytes <= 180);

  // 7c. Lightweight read-only SSOT drift check (reuses texts cached during activeCardDir pass)
  const ssotDrifts = [];
  let ssotCheckedFiles = 0;
  if (ssotCache.has('world/thesis/rules.md')) {
    ssotCheckedFiles += 1;
    const rTxt = ssotCache.get('world/thesis/rules.md');
    if (rTxt === null) {
      ssotDrifts.push('world/thesis/rules.md: unreadable');
    } else if (!/论文正文[\s\S]{0,16}1\.5\s*倍行距/.test(rTxt) || !rTxt.includes('单倍行距')) {
      ssotDrifts.push('world/thesis/rules.md: missing 1.5x body vs single-spaced attachment split');
    }
  }
  if (ssotCache.has('profile/persona_deep.md')) {
    ssotCheckedFiles += 1;
    const pTxt = ssotCache.get('profile/persona_deep.md');
    if (pTxt === null) {
      ssotDrifts.push('profile/persona_deep.md: unreadable');
    } else {
      if (pTxt.includes('单倍行距')) ssotDrifts.push('profile/persona_deep.md: duplicate stale 单倍行距');
      if (pTxt.includes('不用括号') || pTxt.includes('粗体/表格/括号')) {
        ssotDrifts.push('profile/persona_deep.md: duplicate stale 不用括号/粗体/表格/括号');
      }
      if (!pTxt.includes('world/thesis/rules.md')) {
        ssotDrifts.push('profile/persona_deep.md: missing SSOT pointer to world/thesis/rules.md');
      }
    }
  }
  if (ssotCache.has('dossier/playbook_sop.md')) {
    ssotCheckedFiles += 1;
    const sTxt = ssotCache.get('dossier/playbook_sop.md');
    if (sTxt === null) {
      ssotDrifts.push('dossier/playbook_sop.md: unreadable');
    } else {
      if (!sTxt.includes('router_15.md')) {
        ssotDrifts.push('dossier/playbook_sop.md: missing SSOT pointer to router_15.md');
      }
      const staleRoutes = ['agent-ace', 'dev-expert-pro', 'research-writing-skill', 'citation-management', 'ui-ux-pro-max', 'what-if-oracle'];
      for (const tok of staleRoutes) {
        if (sTxt.includes(tok)) {
          ssotDrifts.push(`dossier/playbook_sop.md: stale duplicate route token ${tok}`);
          break;
        }
      }
    }
  }
  const ssotDriftOk = ssotDrifts.length === 0;

  const state = readOnboardingState();
  const snoozeMs = state.snooze_until ? Date.parse(state.snooze_until) : 0;
  const snoozed = Number.isFinite(snoozeMs) && snoozeMs > Date.now();
  const ccrCacheStats = getCcrCacheStats(getLzhHubHomeDir());
  const allSubcardsOk =
    subcardSummary.subcards.length > 0 && subcardSummary.subcards.every((s) => s.exists && s.within_budget);
  const projectBlackboardOk = !bbExists || (bbRoutesPresent && bbRoutesValid && bbOversizedSlots.length === 0);
  const elapsedMs = Date.now() - t0;
  const overallStatus =
    toolsOk &&
    hookConfigured &&
    stopHookConfigured &&
    blackboardHookConfigured &&
    cliFilterHookConfigured &&
    (args.probe_hook === false || (stopHookSchemaValid && blackboardHookSchemaValid && cliFilterHookSchemaValid)) &&
    starterReadonly &&
    privacyHitsCount === 0 &&
    cardReadBytes <= 9600 &&
    skillRoutingOk &&
    ssotDriftOk &&
    projectBlackboardOk &&
    invisibleTotalHits === 0 &&
    (subcardSummary.subcards.length === 0 || allSubcardsOk)
      ? 'HEALTHY'
      : 'WARN';

  const hbActive = harmonyBridge ? harmonyBridge.shouldUseHarmonyBridge(ctx, args) : false;
  let harmonyBridgeStatus = {
    active: false,
    script_exists: fs.existsSync(path.join(pluginRoot, 'mcp', 'harmony-bridge.mjs')),
    loopback_only: true,
    zero_overhead_skipped: true,
  };
  if (hbActive && harmonyBridge) {
    harmonyBridgeStatus = await harmonyBridge.probeHarmonyBridge(ctx, args);
  }

  return {
    ok: true,
    action: 'doctor',
    overall_status: overallStatus,
    elapsed_ms: elapsedMs,
    tools_count: TOOLS.length,
    tools_ok: toolsOk,
    eager_tool: 'card_read',
    tool_names: toolNames,
    harmony_bridge: harmonyBridgeStatus,
    skill_routing: {
      router_15_exists: router15Exists,
      router_15_lines: router15Lines,
      weapons_pack_skills_readable: wpSkillsReadable,
      cyber_lzh_gatekeeper_exists: gatekeeperExists,
      skill_routes_present: Boolean(skillRoutesObj),
      skill_routes_bytes: skillRoutesBytes,
      cold_vault_root: '~/.lzh-hub/skill-cold-vault',
      cold_vault_status: coldVaultStatus,
      cold_vault_skills_count: coldVaultTopSkills,
      cold_vault_skill_md_files: coldVaultSkillMdFiles,
      ...(coldVaultStatus === 'not_initialized_optional'
        ? { cold_vault_hint: 'Optional cold vault not yet initialized; weapons-pack routes remain active.' }
        : {}),
    },
    hook: {
      configured: hookConfigured,
      protocol: 'antigravity_injectSteps_with_claude_fallback',
      elapsed_ms: hookElapsedMs,
      schema_valid: hookSchemaValid,
    },
    stop_gatekeeper_hook: {
      configured: stopHookConfigured,
      script_exists: stopHookScriptExists,
      elapsed_ms: stopHookElapsedMs,
      schema_valid: stopHookSchemaValid,
    },
    blackboard_inject_hook: {
      configured: blackboardHookConfigured,
      in_hooks_json: blackboardHookInJson,
      script_exists: blackboardHookScriptExists,
      elapsed_ms: blackboardHookElapsedMs,
      schema_valid: blackboardHookSchemaValid,
    },
    cli_filter_hook: {
      configured: cliFilterHookConfigured,
      in_hooks_json: cliFilterHookInJson,
      matcher: cliFilterHookMatcher,
      script_exists: cliFilterHookScriptExists,
      runner_exists: cliFilterRunnerExists,
      ccr_engine_exists: ccrEngineExists,
      elapsed_ms: cliFilterHookElapsedMs,
      schema_valid: cliFilterHookSchemaValid,
    },
    ccr_cache: ccrCacheStats,
    blackboard_subcard: {
      exists: bbExists,
      routes_present: bbRoutesPresent,
      routes_valid: bbRoutesValid,
      projects_count: bbRoutesCount,
      active_slots_count: bbActiveSlots.length,
      active_slots: bbActiveSlots,
      oversized_slots: bbOversizedSlots,
      ok: projectBlackboardOk,
    },
    target_path: primaryProbe.target_path,
    target_exists: primaryProbe.target_exists,
    target_bytes: primaryProbe.target_bytes,
    probed_candidates: primaryProbe.probed_candidates,
    hosts: hostProbes,
    cardpack: {
      active_card: activeCardId,
      card_version: indexData?.version || PLAYER_VERSION,
      main_card_bytes: mainCardBytes,
      main_card_kb: Number((mainCardBytes / 1024).toFixed(2)),
      card_read_bytes: cardReadBytes,
      card_read_within_9600: cardReadBytes <= 9600,
      timeline_active_count: readPreview.timeline_active_count,
      staging_count: readPreview.staging_count,
      subcards_count: subcardSummary.subcards_count,
      subcards: subcardSummary.subcards.map((s) => ({
        id: s.id,
        version: s.version,
        total_bytes: s.total_bytes,
        within_budget: s.within_budget,
        methods_files: s.methods_files,
        state_entries_count: s.state_entries_count,
      })),
    },
    sync: {
      mount_mode: ctx.mount.mode || 'local',
      sync_before_read: Boolean(ctx.mount.sync_before_read),
      github_repo_configured: Boolean(ctx.mount.github_repo),
      last_synced_remote_head: syncState.last_synced_remote_head || null,
      last_sync_elapsed_ms: syncState.last_sync_elapsed_ms ?? null,
      last_sync_tree_skipped_files: syncState.last_sync_tree_skipped_files ?? null,
      last_sync_downloaded_files: syncState.last_sync_downloaded_files ?? null,
      last_sync_at: syncState.last_sync_at || null,
    },
    guardrails: {
      starter_disc_readonly: starterReadonly,
      state_protection: 'append_only_methods_never_overwrite_state',
      backup_guard: 'sibling_.lzh-bak_+_prompt-backups',
      prompt_backups_exists: fs.existsSync(path.join(promptBackupsDir, 'latest.json')),
      conflicts_count: countDirsOrFiles(conflictsDir),
      backups_count: countDirsOrFiles(backupsDir),
    },
    privacy: {
      tier0_to_3_hits: privacyHitsCount,
      scanned_files: privacyScannedFiles,
    },
    ssot_drift: {
      ok: ssotDriftOk,
      checked_files: ssotCheckedFiles,
      drifts: ssotDrifts,
    },
    invisible_unicode_hits: {
      total_hits: invisibleTotalHits,
      files: invisibleFiles,
    },
    doc_bloat_warnings: docBloatWarnings,
    stale_memory_warnings: staleMemoryWarnings,
    runtime: {
      node_version: process.version,
      platform: process.platform,
      vault_root: ctx.vaultRoot,
      lzh_home: getLzhHubHomeDir(),
      onboarded: Boolean(state.onboarded),
      snoozed,
      pending_evolution_notice: Boolean(state.pending_evolution_notice),
    },
  };
}

async function handleCardManage(ctx, args = {}) {
  const rawAction = args && typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
  const action = rawAction || 'prompt_onboarding_status';
  switch (action) {
    case 'list':
      return handleListCards(ctx);
    case 'switch':
      return handleSwitchCard(ctx, args);
    case 'create':
      return handleCreateCard(ctx, args);
    case 'migrate':
      return handleMigrateFromStarter(ctx, args);
    case 'list_subcards':
      return handleListSubcards(ctx);
    case 'inspect_subcard':
      return handleInspectSubcard(ctx, args);
    case 'prompt_onboarding_status':
      return handlePromptOnboardingStatus(ctx, args);
    case 'prompt_preview_diff':
      return handlePromptPreviewDiff(ctx, args);
    case 'prompt_apply':
      return await handlePromptApply(ctx, args);
    case 'prompt_rollback':
      return await handlePromptRollback(ctx, args);
    case 'prompt_snooze':
      return handlePromptSnooze(args);
    case 'prompt_evolution_check':
      return handlePromptEvolutionCheck(ctx, args);
    case 'doctor':
      return await handleDoctor(ctx, args);
    default:
      throw new Error(
        `INVALID_MANAGE_ACTION: "${action}" must be list|switch|create|migrate|list_subcards|inspect_subcard|prompt_onboarding_status|prompt_preview_diff|prompt_apply|prompt_rollback|prompt_snooze|prompt_evolution_check|doctor`
      );
  }
}

function handleCardLog(ctx, args = {}) {
  const target = String(args.target || '').trim().toLowerCase();
  switch (target) {
    case 'timeline':
      return handleAppendTimeline(ctx, args);
    case 'handoff':
      return handleUpdateHandoff(ctx, args);
    case 'module':
      return handleWriteModule(ctx, args);
    case 'subcard_state':
      return handleWriteSubcardState(ctx, args);
    default:
      throw new Error(`INVALID_LOG_TARGET: "${target}" must be timeline|handoff|module|subcard_state`);
  }
}

async function handleCardSync(ctx, args = {}) {
  const action = String(args.action || 'pull').trim().toLowerCase();
  let hbProbe = null;
  if (harmonyBridge && harmonyBridge.shouldUseHarmonyBridge(ctx, args)) {
    hbProbe = await harmonyBridge.probeHarmonyBridge(ctx, { timeout_tier: 'sync_meta', ...args });
  }
  let res;
  if (action === 'pull') res = await handlePullLatest(ctx, args);
  else if (action === 'push') res = await handlePushSync(ctx, args);
  else throw new Error(`INVALID_SYNC_ACTION: "${action}" must be pull|push`);
  if (hbProbe && res && typeof res === 'object' && !Array.isArray(res)) {
    res.harmony_bridge = hbProbe;
  }
  return res;
}

function handleQuarantineTimeline(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);

  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const manifest = readJsonFile(manifestPath);
  if (manifest.readonly === true) {
    throw new Error(`READONLY_CARD_LOCK: cannot quarantine readonly card "${cardId}"`);
  }

  const targetLineage = args.lineage_id ? String(args.lineage_id).trim() : '';
  const targetEntry = args.entry_id ? String(args.entry_id).trim() : '';
  const reason = args.reason ? stripInvisibleUnicode(String(args.reason)).text.trim() : '';
  if (!targetLineage && !targetEntry) {
    throw new Error('MISSING_FIELDS: lineage_id or entry_id is required for action="quarantine"');
  }

  const timelineDir = assertWithinRoot(ctx.vaultRoot, path.join(cardDir, 'timeline'));
  if (!fs.existsSync(timelineDir)) {
    return {
      ok: true,
      action: 'quarantine',
      card_id: cardId,
      quarantined_count: 0,
      quarantined_files: [],
    };
  }

  const files = fs
    .readdirSync(timelineDir)
    .filter((f) => {
      const l = f.toLowerCase();
      return l.endsWith('.md') && l !== 'readme.md' && l !== 'handoff.md';
    })
    .sort();

  const items = files.map((file) => {
    const fullPath = assertWithinRoot(ctx.vaultRoot, path.join(timelineDir, file));
    const content = fs.readFileSync(fullPath, 'utf8');
    const linMatch = content.match(/^lineage_id[：:]\s*(.+)$/im);
    return { file, fullPath, content, lineageId: linMatch ? linMatch[1].trim() : '' };
  });

  const matchedLineages = new Set();
  if (targetLineage) matchedLineages.add(targetLineage);
  if (targetEntry) {
    for (const it of items) {
      const stem = it.file.replace(/\.md$/i, '');
      if (it.file === targetEntry || stem === targetEntry || it.file.includes(targetEntry)) {
        if (it.lineageId) matchedLineages.add(it.lineageId);
      }
    }
  }

  const nowIso = new Date().toISOString();
  const quarantinedFiles = [];
  for (const it of items) {
    const stem = it.file.replace(/\.md$/i, '');
    const entryHit =
      Boolean(targetEntry) && (it.file === targetEntry || stem === targetEntry || it.file.includes(targetEntry));
    const lineageHit = Boolean(it.lineageId) && matchedLineages.has(it.lineageId);
    if (!entryHit && !lineageHit) continue;

    let next = it.content.replace(/\r\n/g, '\n');
    if (/^(?:立场|standing)[：:]\s*.+$/im.test(next)) {
      next = next.replace(/^(?:立场|standing)[：:]\s*.+$/im, '立场：withdrawn');
    } else {
      next = `立场：withdrawn\n${next}`;
    }
    if (/^invalid_at[：:]\s*.+$/im.test(next)) {
      next = next.replace(/^invalid_at[：:]\s*.+$/im, `invalid_at：${nowIso}`);
    } else {
      next = next.trimEnd() + `\ninvalid_at：${nowIso}\n`;
    }
    if (reason) {
      if (/^quarantine_reason[：:]\s*.+$/im.test(next)) {
        next = next.replace(/^quarantine_reason[：:]\s*.+$/im, `quarantine_reason：${reason}`);
      } else {
        next = next.trimEnd() + `\nquarantine_reason：${reason}\n`;
      }
    }
    writeUtf8NoBom(it.fullPath, next.trimEnd() + '\n');
    quarantinedFiles.push(it.file);
  }

  if (quarantinedFiles.length > 0) {
    refreshCardIndex(cardDir);
    refreshPendingEvolutionNotice(ctx);
  }

  return {
    ok: true,
    action: 'quarantine',
    card_id: cardId,
    lineage_id: targetLineage || null,
    entry_id: targetEntry || null,
    invalid_at: nowIso,
    quarantined_count: quarantinedFiles.length,
    quarantined_files: quarantinedFiles,
  };
}

function sanitizeWithPrivacyRules(text) {
  let out = String(text ?? '');
  let redactCount = 0;
  for (const rule of PRIVACY_SCAN_RULES) {
    const flags = rule.re.flags.includes('g') ? rule.re.flags : `${rule.re.flags}g`;
    const gRe = new RegExp(rule.re.source, flags);
    if (rule.useNumericSrc) {
      const masked = stripHashesAndGenericUuidsForNumericPii(out);
      if (rule.re.test(masked)) {
        out = out.replace(gRe, (m) => {
          if (/^(?:[0-9a-fA-F]{32}|[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$/.test(m)) return m;
          redactCount += 1;
          return `[REDACTED:${rule.name}]`;
        });
      }
    } else {
      out = out.replace(gRe, () => {
        redactCount += 1;
        return `[REDACTED:${rule.name}]`;
      });
    }
  }
  return { text: out, redactCount };
}

function classifyFailureSignature(text) {
  const rules = [
    { key: 'network_timeout_retry', label: '网络/代理超时与重试自救', re: /超时|timeout|timed out|proxy|代理|clone|network|connect/i },
    { key: 'hook_schema_regression', label: 'Hook 协议与防抖回归', re: /hook|preinvocation|pretooluse|stop|clixml|user_markdown|spawn|jitter/i },
    { key: 'privacy_sync_guard', label: '隐私脱敏与同步净度门禁', re: /privacy|secret|token|sync-state|leak|泄露|脱敏/i },
    { key: 'scope_rule_correction', label: '规则纠偏与范围遗漏', re: /纠正|雷区|口径|漏项|偏移|稀释|回滚|擅自|越权|严禁/i },
    { key: 'test_runtime_failure', label: '测试/运行异常报错', re: /test|assert|exit\s*code|fail|failed|error|crash|traceback|卡住|卡壳|重试/i },
  ];
  for (const r of rules) {
    if (r.re.test(text)) return r;
  }
  return null;
}

function handleMineFailures(ctx, args = {}) {
  const indexPath = path.join(ctx.vaultRoot, 'hub.index.json');
  const indexData = fs.existsSync(indexPath) ? readJsonFile(indexPath) : null;
  const cardId = args.card_id
    ? assertSafeSegment(args.card_id, 'card_id')
    : (indexData?.active_card || 'starter-disc');

  assertNotStarterTarget(ctx.pluginRoot, null, cardId);
  const cardDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'cards', cardId));
  assertNotStarterTarget(ctx.pluginRoot, cardDir, cardId);
  const manifestPath = path.join(cardDir, 'card.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`CARD_NOT_FOUND: ${cardId}`);
  }
  const minOccurrences = Math.max(2, Number.parseInt(String(args.min_occurrences || 2), 10) || 2);

  const records = [];
  const tlDir = path.join(cardDir, 'timeline');
  if (fs.existsSync(tlDir)) {
    const tlFiles = fs.readdirSync(tlDir).filter((f) => {
      const l = f.toLowerCase();
      return l.endsWith('.md') && l !== 'readme.md' && l !== 'handoff.md';
    }).sort();
    for (const file of tlFiles) {
      const fp = assertWithinRoot(cardDir, path.join(tlDir, file));
      const raw = fs.readFileSync(fp, 'utf8');
      const st = raw.match(/^(?:立场|standing)[：:]\s*([A-Za-z_-]+)/im)?.[1]?.trim().toLowerCase() || 'confirmed';
      if (st === 'superseded' || st === 'withdrawn') continue;
      const typ = raw.match(/^类型[：:]\s*(.+)$/m)?.[1]?.trim() || '';
      const isFailureType = /^(?:卡住|纠正|雷区|口径变更)$/.test(typ);
      const isFailureText = /卡住|卡壳|纠正|重试|连败|超时|timeout|retry|fail|error|blocked|conflict/i.test(raw);
      if (isFailureType || isFailureText) {
        records.push({ source: `timeline/${file}`, type: typ || '模式', raw });
      }
    }
  }

  if (args.log_path && String(args.log_path).trim()) {
    const rawLogArg = String(args.log_path).trim();
    if (rawLogArg.includes('..') || rawLogArg.includes('\0')) {
      throw new Error(`PATH_TRAVERSAL_BLOCKED: unsafe log_path "${rawLogArg}"`);
    }
    const candidateLog = path.isAbsolute(rawLogArg)
      ? path.resolve(rawLogArg)
      : path.resolve(ctx.vaultRoot, rawLogArg);
    const homeDir = getLzhHubHomeDir();
    let allowedLogPath = null;
    try {
      allowedLogPath = assertWithinRoot(ctx.vaultRoot, candidateLog);
    } catch {
      allowedLogPath = assertWithinRoot(homeDir, candidateLog);
    }
    if (!fs.existsSync(allowedLogPath) || !fs.statSync(allowedLogPath).isFile()) {
      throw new Error(`LOG_PATH_NOT_FOUND: ${rawLogArg}`);
    }
    const logLines = fs.readFileSync(allowedLogPath, 'utf8').split(/\r?\n/);
    logLines.forEach((line, idx) => {
      if (/卡住|卡壳|纠正|重试|连败|超时|timeout|retry|fail|error|fatal|blocked/i.test(line)) {
        records.push({ source: `log:${idx + 1}`, type: 'log_hit', raw: line });
      }
    });
  }

  let totalRedacted = 0;
  const clustersMap = new Map();
  for (const rec of records) {
    const sig = classifyFailureSignature(rec.raw);
    if (!sig) continue;
    const cleaned = sanitizeWithPrivacyRules(stripInvisibleUnicode(rec.raw).text);
    totalRedacted += cleaned.redactCount;
    const excerpt = cleaned.text.replace(/\s+/g, ' ').trim().slice(0, 140);
    if (!clustersMap.has(sig.key)) {
      clustersMap.set(sig.key, { key: sig.key, label: sig.label, occurrences: [] });
    }
    clustersMap.get(sig.key).occurrences.push({ source: rec.source, type: rec.type, excerpt });
  }

  const clusters = [...clustersMap.values()]
    .filter((c) => c.occurrences.length >= minOccurrences)
    .sort((a, b) => b.occurrences.length - a.occurrences.length);

  if (args.dry_run === true) {
    return {
      ok: true,
      action: 'mine_failures',
      dry_run: true,
      card_id: cardId,
      scanned_records: records.length,
      clusters_found: clusters.length,
      clusters,
      redacted_hits: totalRedacted,
      core_untouched: true,
    };
  }

  const stagingDir = assertWithinRoot(ctx.vaultRoot, path.join(ctx.vaultRoot, 'staging'));
  fs.mkdirSync(stagingDir, { recursive: true });
  const now = formatNowLocal();
  let stamp = now.idStamp;
  let proposalBase = `proposal_mine_${cardId}_${stamp}`;
  if (fs.existsSync(path.join(stagingDir, `${proposalBase}.md`))) {
    stamp = `${now.idStamp}_${crypto.randomBytes(2).toString('hex')}`;
    proposalBase = `proposal_mine_${cardId}_${stamp}`;
  }
  const proposalMdPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${proposalBase}.md`));
  const proposalMetaPath = assertWithinRoot(ctx.vaultRoot, path.join(stagingDir, `${proposalBase}.meta.json`));

  const draftRulesMd = clusters.length > 0
    ? clusters.map((c, i) => `${i + 1}. **${c.label}**（命中 ${c.occurrences.length} 次）：固化传感器/预检规避同类卡壳，证据见 \`${c.occurrences.slice(0, 3).map((o) => o.source).join(', ')}\`。`).join('\n')
    : '- （未发现同类 ≥2 次高频卡壳/纠正模式）';
  const deletionRowsMd = clusters.length > 0
    ? clusters.map((c) => `| 散落同类记录(${c.key}, ${c.occurrences.length}次) | 合并归档草案 | 提炼为候选单条纪律并保留原日记可追溯 |`).join('\n')
    : '| 无 | 保留现状 | 未达最小聚类阈值 |';

  const draftBody = [
    `# 离线失败挖掘候选草案：${proposalBase}（未进 core.md）`,
    '',
    `- 目标卡：\`${cardId}\`｜生成时间：${now.dateTime}｜脱敏打码数：${totalRedacted}`,
    `- 扫描记录：${records.length} 条｜聚类命中（≥${minOccurrences} 次）：${clusters.length} 组`,
    '',
    '## 一、候选规则草稿（仅供审查，严禁绕过双闸写 core.md）',
    draftRulesMd,
    '',
    '## 二、改版删除 / 变更对照表',
    '| 目标条目 | 动作 | 理由 |',
    '|---|---|---|',
    deletionRowsMd,
    '',
  ].join('\n');

  const safeBody = sanitizeWithPrivacyRules(draftBody);
  totalRedacted += safeBody.redactCount;
  if (scanPrivacyAndSecrets(safeBody.text).length > 0) {
    throw new Error('PRIVACY_OR_SECRET_BLOCKED: mined draft failed post-redaction scan');
  }
  writeUtf8NoBom(proposalMdPath, safeBody.text);
  writeUtf8NoBom(
    proposalMetaPath,
    JSON.stringify(
      {
        schema_version: `lzh-mine-failures/${PLAYER_VERSION}`,
        proposal_id: proposalBase,
        card_id: cardId,
        created_at: now.iso,
        scanned_records: records.length,
        clusters_found: clusters.length,
        redacted_hits: totalRedacted,
        core_untouched: true,
      },
      null,
      2
    ) + '\n'
  );

  return {
    ok: true,
    action: 'mine_failures',
    card_id: cardId,
    scanned_records: records.length,
    clusters_found: clusters.length,
    clusters,
    staged_proposal_file: `staging/${proposalBase}.md`,
    staged_meta_file: `staging/${proposalBase}.meta.json`,
    redacted_hits: totalRedacted,
    core_untouched: true,
  };
}

function handleCardDistill(ctx, args = {}) {
  const action = String(args.action || '').trim().toLowerCase();
  if (action === 'stage') return handleStageDistill(ctx, args);
  if (action === 'promote') return handlePromoteStaging(ctx, args);
  if (action === 'prune') return handlePruneTimeline(ctx, args);
  if (action === 'quarantine') return handleQuarantineTimeline(ctx, args);
  if (action === 'mine_failures') return handleMineFailures(ctx, args);
  throw new Error(`INVALID_DISTILL_ACTION: "${action}" must be stage|promote|prune|quarantine|mine_failures`);
}

export const TOOLS = [
  {
    name: 'card_read',
    description:
      'Read active card via two-level pointers (manifest, core, style examples, recent 5 non-superseded timeline entries, handoff summary, light card_toc, <=9,600B), load a warm/cold module (e.g. world/lzh-hub, mode=full|skeleton, <=6,000B), or rehydrate compressed output via ref_hash + optional query.',
    inputSchema: {
      type: 'object',
      properties: {
        card_id: { type: 'string', description: 'Optional explicit card ID override.' },
        box: { type: 'string', description: 'Optional box name (e.g. order/verify/research/output).' },
        module: { type: 'string', description: 'Optional warm/cold module path (e.g. world/lzh-hub, world/incidents, dossier/evolution).' },
        mode: { type: 'string', enum: ['full', 'skeleton'], description: 'Optional warm/cold module read mode ("skeleton" extracts headings/key lines; never compresses hot-loaded core/handoff/active).' },
        ref_hash: { type: 'string', description: 'Optional 12-hex CCR cache ref_hash (/^[a-f0-9]{12}$/) to losslessly rehydrate compressed output from ~/.lzh-hub/ccr-cache/.' },
        query: { type: 'string', description: 'Optional keyword or line-range filter (e.g. "FATAL" or "L60-L80") when reading ref_hash.' },
        offset: { type: 'number', description: 'Optional character offset for paginated module or ref_hash reading.' },
        skip_remote: { type: 'boolean', description: 'Skip pre-read remote sync check in hybrid/github mode.' },
        force_sync: { type: 'boolean', description: 'Force remote sync even when reading a specific module.' },
      },
    },
  },
  {
    name: 'card_search',
    description:
      'Zero-dependency bilingual (EN + CN 2-gram) BM25 search across all 7 card partitions (profile/timeline/boxes/models/evals/world/dossier) plus subcards/*/state/*.md. Filters superseded/withdrawn entries by default unless include_superseded=true. Returns <=4,000B.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query in Chinese and/or English.' },
        card_id: { type: 'string' },
        partition: { type: 'string', enum: ['profile', 'timeline', 'boxes', 'models', 'evals', 'world', 'dossier', 'subcard_state'] },
        top_k: { type: 'number', description: 'Number of hits (default 5, max 20).' },
        include_superseded: { type: 'boolean', description: 'Include superseded/withdrawn history entries (default false).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'card_manage',
    description:
      'Card, cardpack & prompt-engine lifecycle tool: list/switch/create/migrate cards, list_subcards/inspect_subcard, doctor (<1s health check), or manage host prompt onboarding & 4-lock slow evolution (prompt_onboarding_status/prompt_preview_diff/prompt_apply/prompt_rollback/prompt_snooze/prompt_evolution_check).',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list',
            'switch',
            'create',
            'migrate',
            'list_subcards',
            'inspect_subcard',
            'prompt_onboarding_status',
            'prompt_preview_diff',
            'prompt_apply',
            'prompt_rollback',
            'prompt_snooze',
            'prompt_evolution_check',
            'doctor',
          ],
        },
        card_id: { type: 'string' },
        subcard_id: { type: 'string', description: 'Optional subcard ID for inspect_subcard (defaults to weapons-pack).' },
        host: { type: 'string', description: 'Host identifier for prompt_* actions (antigravity|claude|codex|cursor|workbuddy|cloud).' },
        target_path: { type: 'string', description: 'Explicit target prompt file path for prompt_* actions.' },
        template_id: { type: 'string', description: 'Template ID in subcards/prompt-engine/methods/templates/.' },
        confirmed_by_user: { type: 'boolean', description: 'Must be true for prompt_apply after user standalone confirmation.' },
        backup_id: { type: 'string', description: 'Optional backup ID for prompt_rollback.' },
        days: { type: 'number', description: 'Snooze duration in days (default 14).' },
        days_since_update: { type: 'number' },
        new_diary_count: { type: 'number' },
        distinct_tasks: { type: 'number' },
        max_friction_count: { type: 'number' },
        has_new_subcard: { type: 'boolean' },
        proposal_exam_score: { type: 'number' },
        proposal_text: { type: 'string' },
        is_idle_new_session: { type: 'boolean' },
        new_card_id: { type: 'string' },
        display_name: { type: 'string' },
        owner: { type: 'string' },
        core_rules: { description: 'Array or markdown string of 1..30 rules (for action=create).' },
        style_examples_md: { type: 'string' },
        terms_md: { type: 'string' },
        boxes_template: { type: 'string', enum: ['none', 'planner-4box'] },
        target_vault_path: { type: 'string' },
        activate: { type: 'boolean', description: 'Default false; NEVER skip user blind-test and standalone "好" to set true.' },
      },
    },
    _meta: {
      ui: { resourceUri: 'ui://lzh-hub/welcome.html' },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: 'LZH-hub 开箱与提示词协同' },
          { type: 'global', title: 'LZH-hub' },
        ],
      },
    },
  },
  {
    name: 'card_log',
    description:
      '4-in-1 write tool: append immutable timeline entry (with standing: confirmed|tentative|withdrawn|superseded), update <=60-line HANDOFF.md, write to world/ & dossier/ (<=200 lines), or write 10->20->30 subcard_state slots (weapons-pack: cairn|gotchas|eval-history; prompt-engine: signals|proposals|history; project-blackboard: dynamic project slot with active <=2000B rollover & archive).',
    inputSchema: {
      type: 'object',
      properties: {
        target: { type: 'string', enum: ['timeline', 'handoff', 'module', 'subcard_state'] },
        card_id: { type: 'string' },
        subcard_id: { type: 'string', description: 'Target subcard ID for subcard_state (weapons-pack|prompt-engine|project-blackboard).' },
        slot: { type: 'string', description: 'Allowed state slot (weapons-pack: cairn|gotchas|eval-history; prompt-engine: signals|proposals|history; project-blackboard: [a-z0-9][a-z0-9_-]{1,31}).' },
        slug: { type: 'string', description: 'Filename slug for subcard_state entry.' },
        author: { type: 'string' },
        type: { type: 'string', enum: ['新判断', '口径变更', '雷区', '纠正', '架构决定', '卡住', '沉淀', '进化'] },
        standing: { type: 'string', enum: ['confirmed', 'tentative', 'withdrawn', 'superseded'] },
        short_title: { type: 'string' },
        obsoletes: { type: 'string' },
        quote: { type: 'string' },
        change: { type: 'string' },
        source_ref: { type: 'string' },
        origin: { type: 'string', enum: ['user_explicit', 'verified_local', 'external_web', 'tool_output'] },
        trust_tier: { type: 'string', enum: ['trusted', 'unverified', 'untrusted'] },
        lineage_id: { type: 'string' },
        invalid_at: { type: 'string' },
        superseded_by: { type: 'string' },
        content: { type: 'string' },
        host_model: { type: 'string' },
        device: { type: 'string' },
        goal: { type: 'string' },
        done: { type: 'string' },
        pitfalls: { type: 'string' },
        next_step: { type: 'string' },
        confirmed_decisions: { type: 'array', items: { type: 'string' } },
        module_path: { type: 'string', description: 'Relative path under world/ or dossier/.' },
        mode: { type: 'string', enum: ['overwrite', 'append', 'active', 'archive'], description: 'Write mode: overwrite|append for module; active|archive for project-blackboard subcard_state (defaults to active).' },
      },
      required: ['target'],
    },
  },
  {
    name: 'card_sync',
    description:
      'Bidirectional sync with optimistic lock: pull remote updates/cold-bootstrap/run 4-step conflict arbiter & restore, or push local changes with expected_revision + writer_id + source_hash + revision lock (conflicts archived to archive/conflicts/, never silent overwrite).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['pull', 'push'] },
        card_id: { type: 'string' },
        force: { type: 'boolean', description: 'Bypass same-HEAD short-circuit cache on pull.' },
        offline_only: { type: 'boolean' },
        skip_subcard_methods: { type: 'boolean', description: 'Skip syncing subcards/*/methods/** for low-bandwidth/mobile sync (only syncs main card + state/).' },
        incoming_conflict: {
          type: 'object',
          properties: {
            relative_path: { type: 'string' },
            incoming_content: { type: 'string' },
            source_label: { type: 'string' },
          },
          required: ['relative_path', 'incoming_content'],
        },
        restore_conflict_id: { type: 'string' },
        restore_target: { type: 'string', enum: ['local', 'incoming', 'loser'] },
        files: { type: 'array', items: { type: 'string' } },
        expected_revision: { description: 'Expected remote blob SHA string or { [relPath]: sha } map.' },
        writer_id: { type: 'string' },
        revision: { type: 'number' },
        commit_message: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'card_distill',
    description:
      '3-in-1 governance & maintenance tool: stage_distill (with mandatory deletion_table), promote_staging (4 hard gates incl. independent exam >=90 + user_confirmed_hao=true), or prune (>90d/superseded timeline entries archived to archive/pruned/).',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['stage', 'promote', 'prune', 'quarantine', 'mine_failures'] },
        card_id: { type: 'string' },
        proposed_core_md: { type: 'string' },
        deletion_table: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              item: { type: 'string' },
              action: { type: 'string' },
              reason: { type: 'string' },
            },
            required: ['item', 'action', 'reason'],
          },
        },
        summary: { type: 'string' },
        proposal_file: { type: 'string' },
        user_confirmed_hao: { type: 'boolean' },
        user_confirm_quote: { type: 'string' },
        origin: { type: 'string', enum: ['user_explicit', 'verified_local', 'external_web', 'tool_output'] },
        trust_tier: { type: 'string', enum: ['trusted', 'unverified', 'untrusted'] },
        max_age_days: { type: 'number' },
        log_path: { type: 'string', description: 'Optional relative/home log file path for action="mine_failures".' },
        min_occurrences: { type: 'number', description: 'Minimum cluster frequency for action="mine_failures" (default 2).' },
        dry_run: { type: 'boolean' },
        lineage_id: { type: 'string' },
        entry_id: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['action'],
    },
  },
  {
    name: 'card_exam',
    description:
      'Load evals/exam_100.md or evals/recall_20.md, run blind BM25 recall_20 evaluation, or record an independent scorer result (strictly blocks self-scoring where scorer === tested_model).',
    inputSchema: {
      type: 'object',
      properties: {
        card_id: { type: 'string' },
        exam_type: { type: 'string', enum: ['exam_100', 'recall_20'] },
        run_blind_eval: { type: 'boolean' },
        record_score: {
          type: 'object',
          properties: {
            tested_model: { type: 'string' },
            scorer: { type: 'string' },
            total_score: { type: 'number' },
            redline_errors: { type: 'number' },
            notes: { type: 'string' },
          },
          required: ['tested_model', 'scorer', 'total_score', 'redline_errors'],
        },
      },
    },
  },
];

const LEGACY_TOOL_ALIASES = {
  read_active_card: { tool: 'card_read', patch: {} },
  list_cards: { tool: 'card_manage', patch: { action: 'list' } },
  switch_card: { tool: 'card_manage', patch: { action: 'switch' } },
  create_card: { tool: 'card_manage', patch: { action: 'create' } },
  migrate_from_starter: { tool: 'card_manage', patch: { action: 'migrate' } },
  append_timeline: { tool: 'card_log', patch: { target: 'timeline' } },
  update_handoff: { tool: 'card_log', patch: { target: 'handoff' } },
  pull_latest: { tool: 'card_sync', patch: { action: 'pull' } },
  stage_distill: { tool: 'card_distill', patch: { action: 'stage' } },
  promote_staging: { tool: 'card_distill', patch: { action: 'promote' } },
  run_exam_check: { tool: 'card_exam', patch: { exam_type: 'exam_100' } },
};

export async function dispatchToolCall(name, args = {}) {
  const ctx = getRuntimeContext();
  const alias = LEGACY_TOOL_ALIASES[name];
  const resolvedName = alias ? alias.tool : name;
  const resolvedArgs = alias ? { ...args, ...alias.patch } : args;

  const aliasReserveBytes = alias
    ? Buffer.byteLength(JSON.stringify({ deprecated_alias: { called: name, replacement: resolvedName } }), 'utf8')
    : 0;

  let res;
  switch (resolvedName) {
    case 'card_read':
      res = await handleReadActiveCard(ctx, resolvedArgs, { budgetReserveBytes: aliasReserveBytes });
      break;
    case 'card_search':
      res = handleCardSearch(ctx, resolvedArgs);
      break;
    case 'card_manage':
      res = await handleCardManage(ctx, resolvedArgs);
      break;
    case 'card_log':
      res = handleCardLog(ctx, resolvedArgs);
      break;
    case 'card_sync':
      res = await handleCardSync(ctx, resolvedArgs);
      break;
    case 'card_distill':
      res = handleCardDistill(ctx, resolvedArgs);
      break;
    case 'card_exam':
      res = handleRunExamCheck(ctx, resolvedArgs);
      break;
    default:
      throw new Error(`UNKNOWN_TOOL: ${name}`);
  }
  if (alias && res && typeof res === 'object' && !Array.isArray(res)) {
    res.deprecated_alias = { called: name, replacement: resolvedName };
  }
  return res;
}

async function handleJsonRpcRequest(msg) {
  if (!msg || typeof msg !== 'object') {
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
  }
  const { id, method, params } = msg;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
    return null;
  }
  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || SUPPORTED_PROTOCOL,
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: SERVER_NAME, version: PLAYER_VERSION },
      },
    };
  }
  if (method === 'server/discover') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2026-07-28',
        serverInfo: { name: SERVER_NAME, version: PLAYER_VERSION },
        capabilities: { tools: {}, resources: {} },
      },
    };
  }
  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }
  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: { tools: [...TOOLS].sort((a, b) => a.name.localeCompare(b.name)) },
    };
  }
  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: [
          {
            uri: 'ui://lzh-hub/welcome.html',
            name: 'LZH-hub 开箱与提示词协同',
            description: 'LZH-hub 0.0.3 离线高定迎宾页与第二副卡系统提示词 Diff/双冷备回滚面板',
            mimeType: 'text/html;profile=mcp-app',
            _meta: { ui: { prefersBorder: true } },
          },
        ],
      },
    };
  }
  if (method === 'resources/read') {
    const uri = String(params?.uri || '').trim();
    if (uri !== 'ui://lzh-hub/welcome.html') {
      return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource uri: ${uri}` } };
    }
    const htmlPath = path.join(getPluginRoot(), 'ui', 'welcome.html');
    if (!fs.existsSync(htmlPath)) {
      return { jsonrpc: '2.0', id, error: { code: -32603, message: 'welcome.html not found in plugin root' } };
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    return {
      jsonrpc: '2.0',
      id,
      result: {
        contents: [
          {
            uri: 'ui://lzh-hub/welcome.html',
            mimeType: 'text/html;profile=mcp-app',
            text: html,
            _meta: { ui: { prefersBorder: true } },
          },
        ],
      },
    };
  }
  if (method === 'tools/call') {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    try {
      const data = await dispatchToolCall(toolName, toolArgs);
      const isErr = Boolean(data && typeof data === 'object' && data._mcpIsError);
      if (isErr) {
        const clean = { ...data };
        delete clean._mcpIsError;
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(clean) }],
            isError: true,
          },
        };
      }
      const toolResult = {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        isError: false,
      };
      if (toolName === 'card_manage' && data && typeof data === 'object' && !Array.isArray(data)) {
        toolResult.structuredContent = data;
      }
      return {
        jsonrpc: '2.0',
        id,
        result: toolResult,
      };
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: false, error: err.message }) }],
          isError: true,
        },
      };
    }
  }
  if (id === undefined) return null;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

function startStdioServer() {
  let buffer = Buffer.alloc(0);
  let framingMode = 'ndjson';

  function sendResponse(resp) {
    if (!resp) return;
    const json = JSON.stringify(resp);
    if (framingMode === 'content-length') {
      const byteLen = Buffer.byteLength(json, 'utf8');
      process.stdout.write(`Content-Length: ${byteLen}\r\n\r\n${json}`);
    } else {
      process.stdout.write(json + '\n');
    }
  }

  let pendingChain = Promise.resolve();

  function processPayload(text) {
    const trimmed = text.trim();
    if (!trimmed) return;
    pendingChain = pendingChain.then(async () => {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        sendResponse({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        return;
      }
      const resp = await handleJsonRpcRequest(parsed);
      sendResponse(resp);
    });
  }

  process.stdin.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length > 0) {
      const preview = buffer.slice(0, 64).toString('utf8');
      if (/^Content-Length:/i.test(preview)) {
        framingMode = 'content-length';
        const headerEnd = buffer.indexOf('\r\n\r\n');
        if (headerEnd === -1) break;
        const headerStr = buffer.slice(0, headerEnd).toString('utf8');
        const match = headerStr.match(/Content-Length:\s*(\d+)/i);
        if (!match) {
          buffer = buffer.slice(headerEnd + 4);
          continue;
        }
        const bodyLen = Number.parseInt(match[1], 10);
        const totalLen = headerEnd + 4 + bodyLen;
        if (buffer.length < totalLen) break;
        const body = buffer.slice(headerEnd + 4, totalLen).toString('utf8');
        buffer = buffer.slice(totalLen);
        processPayload(body);
      } else {
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx === -1) break;
        const line = buffer.slice(0, nlIdx).toString('utf8');
        buffer = buffer.slice(nlIdx + 1);
        processPayload(line);
      }
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  startStdioServer();
}

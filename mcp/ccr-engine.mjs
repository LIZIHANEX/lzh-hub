/**
 * LZH-hub 0.0.3 CCR (Context Compression & Rehydration) Engine.
 * Zero external dependencies | Zero background timers | Node ESM (>=22).
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CCR_DEFAULT_MAX_AGE_MS = 3600 * 1000;
export const CCR_REF_HASH_RE = /^[a-f0-9]{12}$/;

const CRITICAL_TEXT_RE =
  /\b(?:ERROR|FATAL|PANIC|FAIL(?:ED|URE)?|WARN(?:ING)?|Exception|Traceback|SyntaxError|TypeError|ReferenceError|AssertionError|CRITICAL)\b|ERR!|fatal:|exit\s*code\s*[:=]?\s*[1-9]\d*/i;

const LOG_ANCHOR_RE =
  /\b(?:ERROR|FATAL|PANIC|FAIL(?:ED|URE)?|Exception|Traceback|SyntaxError|TypeError|ReferenceError|AssertionError|CRITICAL)\b|ERR!|fatal:|exit\s*code\s*[:=]?\s*[1-9]\d*|Exited with code [1-9]|(?:致命|报错|失败|异常)[：:]/i;

const CLIXML_TAG_RE = /^#< CLIXML\r?\n?/gm;
const CLIXML_OBJS_RE = /<Objs\s+Version="[^"]*"[^>]*>[\s\S]*?<\/Objs>\r?\n?/g;

const REDACT_RULES = [
  { name: 'github_token', re: /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { name: 'api_sk_token', re: /(?<![A-Za-z0-9])sk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g },
  { name: 'aws_access_key', re: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}\b/g },
  { name: 'private_key_block', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g },
  {
    name: 'explicit_secret_assignment',
    re: /((?:api[_-]?key|secret[_-]?key|access[_-]?token|client[_-]?secret|password|passwd|auth[_-]?token|密钥|秘钥|令牌|密码|口令)\s*[:=：]\s*)(?!YOUR_[A-Z0-9_]+|os\.getenv|args\.[a-z_]+|Optional\[)[A-Za-z0-9_\-./+]{8,}/gi,
    preserveGroup1: true,
  },
  {
    name: 'cn_id_card',
    re: /(?<![A-Za-z0-9_])[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx](?![A-Za-z0-9_])/g,
  },
  {
    name: 'cn_mobile',
    re: /(?<![A-Za-z0-9_])(?:\+?86[-\s]?)?1[3-9]\d{9}(?![A-Za-z0-9_])/g,
  },
  {
    name: 'explicit_personal_pii',
    re: /((?:身份证号?|护照号|家庭住址|门牌号|学号|家人姓名|父母姓名)\s*[:=：]\s*)\S+/g,
    preserveGroup1: true,
  },
  {
    name: 'hw_uuid_or_guid',
    re: /((?:ProductUUID|MachineGuid)\s*[:=：]\s*[`']?)(?=[A-Za-z0-9-]*\d)[A-Za-z0-9-]{8,64}[`']?/gi,
    preserveGroup1: true,
  },
  {
    name: 'network_mac_address',
    re: /(?<![A-Za-z0-9_:-])(?:[0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}(?![A-Za-z0-9_:-])/g,
  },
  {
    name: 'tencent_cos_bucket',
    re: /(?<![A-Za-z0-9_])(?:[A-Za-z0-9_]+-)?1313\d{6}(?![A-Za-z0-9_])/g,
  },
  {
    name: 'credential_filename',
    re: /(?<![A-Za-z0-9_])(?:SecretKey\.csv|\.sediment-cos\.env|新建子用户信息\.csv|官方key\.txt|咸鱼key\.txt|阿里云百炼免费api\.csv|[A-Za-z0-9_.-]*secret[_-]?key\.(?:csv|env|txt)|\.[A-Za-z0-9_-]*cos\.env)(?![A-Za-z0-9_])/gi,
  },
];

function expandHomePath(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return inputPath;
  if (inputPath === '~') return os.homedir();
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function resolveCcrHomeDir(homeDirOverride = null) {
  if (homeDirOverride && String(homeDirOverride).trim()) {
    return path.resolve(expandHomePath(String(homeDirOverride).trim()));
  }
  if (process.env.LZH_HUB_HOME && String(process.env.LZH_HUB_HOME).trim()) {
    return path.resolve(expandHomePath(String(process.env.LZH_HUB_HOME).trim()));
  }
  return path.join(os.homedir(), '.lzh-hub');
}

export function resolveCcrCacheDir(homeDirOverride = null) {
  if (process.env.LZH_HUB_CCR_CACHE_DIR && String(process.env.LZH_HUB_CCR_CACHE_DIR).trim()) {
    return path.resolve(expandHomePath(String(process.env.LZH_HUB_CCR_CACHE_DIR).trim()));
  }
  return path.join(resolveCcrHomeDir(homeDirOverride), 'ccr-cache');
}

export function trimUtf8ToBytes(str, maxBytes, suffix = '') {
  const s = String(str ?? '');
  if (maxBytes <= 0) return '';
  if (Buffer.byteLength(s, 'utf8') <= maxBytes) return s;
  const sufBytes = suffix ? Buffer.byteLength(suffix, 'utf8') : 0;
  const limit = Math.max(0, maxBytes - sufBytes);
  if (limit === 0) return sufBytes <= maxBytes ? suffix : '';
  const buf = Buffer.from(s, 'utf8');
  let sliced = buf.subarray(0, limit).toString('utf8');
  while (Buffer.byteLength(sliced, 'utf8') > limit) {
    sliced = sliced.slice(0, -1);
  }
  sliced = sliced.replace(/\uFFFD+$/g, '');
  return sliced + suffix;
}

export function stripClixmlNoise(text) {
  const raw = String(text ?? '');
  if (!raw.includes('#< CLIXML') && !raw.includes('<Objs ')) return raw;
  return raw.replace(CLIXML_TAG_RE, '').replace(CLIXML_OBJS_RE, '').replace(/^\r?\n+/, '');
}

export function redactCcrText(text) {
  let out = String(text ?? '');
  for (const rule of REDACT_RULES) {
    if (rule.preserveGroup1) {
      out = out.replace(rule.re, (_m, g1) => `${g1}[REDACTED:${rule.name}]`);
    } else {
      out = out.replace(rule.re, `[REDACTED:${rule.name}]`);
    }
  }
  return out;
}

export function cleanupExpiredCcrCache(cacheDir, maxAgeMs = CCR_DEFAULT_MAX_AGE_MS, nowMs = Date.now()) {
  if (!cacheDir || !fs.existsSync(cacheDir)) return { cleaned: 0 };
  let cleaned = 0;
  let entries = [];
  try {
    entries = fs.readdirSync(cacheDir, { withFileTypes: true });
  } catch {
    return { cleaned: 0 };
  }
  const byHash = new Map();
  for (const ent of entries) {
    if (!ent.isFile()) continue;
    const m = ent.name.match(/^([a-f0-9]{12})\.(txt|meta\.json)$/);
    if (!m) continue;
    const hash = m[1];
    if (!byHash.has(hash)) byHash.set(hash, {});
    byHash.get(hash)[m[2]] = path.join(cacheDir, ent.name);
  }
  for (const [, files] of byHash.entries()) {
    let createdAtMs = null;
    if (files['meta.json']) {
      try {
        const meta = JSON.parse(fs.readFileSync(files['meta.json'], 'utf8'));
        if (Number.isFinite(Number(meta?.created_at_ms))) {
          createdAtMs = Number(meta.created_at_ms);
        }
      } catch {
        createdAtMs = null;
      }
    }
    if (createdAtMs === null) {
      const refPath = files.txt || files['meta.json'];
      try {
        createdAtMs = fs.statSync(refPath).mtimeMs;
      } catch {
        createdAtMs = nowMs;
      }
    }
    if (nowMs - createdAtMs > maxAgeMs) {
      for (const fp of Object.values(files)) {
        try {
          fs.unlinkSync(fp);
          cleaned += 1;
        } catch {
          // Ignore unlink race errors.
        }
      }
    }
  }
  return { cleaned };
}

function summarizeArraySmart(arr) {
  const len = arr.length;
  if (len <= 4) return { folded: false, value: arr };

  const criticalIdx = new Set();
  const anomalyIdx = new Set();
  const numericCols = new Map();
  const enumCounts = new Map();
  const sampleKeys = new Set();

  for (let i = 0; i < len; i += 1) {
    const item = arr[i];
    const str = typeof item === 'string' ? item : JSON.stringify(item);
    if (CRITICAL_TEXT_RE.test(str)) {
      criticalIdx.add(i);
    }
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      for (const [k, v] of Object.entries(item)) {
        if (sampleKeys.size < 20) sampleKeys.add(k);
        if (typeof v === 'number' && Number.isFinite(v)) {
          if (!numericCols.has(k)) numericCols.set(k, []);
          numericCols.get(k).push({ i, v });
        } else if ((typeof v === 'string' || typeof v === 'boolean') && k.length <= 24) {
          if (!enumCounts.has(k)) enumCounts.set(k, new Map());
          const m = enumCounts.get(k);
          const sv = String(v);
          m.set(sv, (m.get(sv) || 0) + 1);
        }
      }
    }
  }

  for (const [, vals] of numericCols.entries()) {
    if (vals.length < Math.max(5, Math.floor(len * 0.5))) continue;
    const mean = vals.reduce((acc, x) => acc + x.v, 0) / vals.length;
    const variance = vals.reduce((acc, x) => acc + (x.v - mean) ** 2, 0) / vals.length;
    const std = Math.sqrt(variance);
    if (std <= 1e-9) continue;
    for (const x of vals) {
      if (Math.abs(x.v - mean) > 2.5 * std && anomalyIdx.size < 12) {
        anomalyIdx.add(x.i);
      }
    }
  }

  for (const [, m] of enumCounts.entries()) {
    if (m.size <= 1 || m.size > Math.max(6, Math.floor(len * 0.25))) continue;
    const rareVals = new Set();
    for (const [val, cnt] of m.entries()) {
      if (cnt <= Math.max(1, Math.floor(len * 0.05))) {
        rareVals.add(val);
      }
    }
    if (rareVals.size > 0) {
      for (let i = 0; i < len; i += 1) {
        const item = arr[i];
        if (!item || typeof item !== 'object') continue;
        for (const v of Object.values(item)) {
          if ((typeof v === 'string' || typeof v === 'boolean') && rareVals.has(String(v))) {
            if (anomalyIdx.size < 12) anomalyIdx.add(i);
            break;
          }
        }
      }
    }
  }

  const keepSet = new Set([0, len - 1, ...criticalIdx, ...anomalyIdx]);
  const sortedIdx = [...keepSet].sort((a, b) => a - b);
  return {
    folded: true,
    total_items: len,
    kept_indices: sortedIdx,
    critical_indices: criticalIdx,
    value: {
      _ccr_array_summary: {
        total_items: len,
        kept_count: sortedIdx.length,
        folded_items: len - sortedIdx.length,
        keys: [...sampleKeys],
        critical_indices: [...criticalIdx].sort((a, b) => a - b),
        items: sortedIdx.map((idx) => arr[idx]),
      },
    },
  };
}

function shrinkJsonForBudget(parsed, maxBytes) {
  const transform = (node, depth = 0) => {
    if (Array.isArray(node)) {
      if (node.length > 4) {
        return summarizeArraySmart(node).value;
      }
      return node.map((x) => transform(x, depth + 1));
    }
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) {
        out[k] = transform(v, depth + 1);
      }
      return out;
    }
    if (typeof node === 'string' && Buffer.byteLength(node, 'utf8') > 1000 && !CRITICAL_TEXT_RE.test(node)) {
      return trimUtf8ToBytes(node, 400, '...[trimmed]');
    }
    return node;
  };

  const summarized = transform(parsed);
  let text = JSON.stringify(summarized, null, 2);
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }
  text = JSON.stringify(summarized);
  if (Buffer.byteLength(text, 'utf8') <= maxBytes) {
    return text;
  }

  // Tighten: preserve critical error/fatal/warn items while capping total kept items
  const tighten = (node) => {
    if (node && typeof node === 'object' && node._ccr_array_summary) {
      const s = node._ccr_array_summary;
      const critSet = new Set(s.critical_indices || []);
      const items = s.items || [];
      const critOnly = items.filter((it) => CRITICAL_TEXT_RE.test(JSON.stringify(it)));
      const head = items[0];
      const tail = items[items.length - 1];
      const reduced = [];
      if (head && !CRITICAL_TEXT_RE.test(JSON.stringify(head))) reduced.push(head);
      for (const c of critOnly) {
        if (reduced.length < 20) reduced.push(c);
      }
      if (tail && tail !== head && !CRITICAL_TEXT_RE.test(JSON.stringify(tail))) reduced.push(tail);
      return {
        _ccr_array_summary: {
          ...s,
          kept_count: reduced.length,
          folded_items: s.total_items - reduced.length,
          critical_retained: critSet.size,
          items: reduced,
        },
      };
    }
    if (Array.isArray(node)) return node.map(tighten);
    if (node && typeof node === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(node)) out[k] = tighten(v);
      return out;
    }
    return node;
  };
  const tightened = tighten(summarized);
  const compact = JSON.stringify(tightened);
  if (Buffer.byteLength(compact, 'utf8') <= maxBytes) {
    return compact;
  }
  return trimUtf8ToBytes(compact, maxBytes, '\n...[truncated]');
}

export function compressJsonSmart(text, maxBytes = 4096) {
  const raw = String(text ?? '').trim();
  const parsed = JSON.parse(raw);
  return shrinkJsonForBudget(parsed, Math.max(256, maxBytes));
}

function buildAnchoredLines(lines, contextRadius, includeHeadTail) {
  const keep = new Set();
  const anchorIndices = new Set();

  for (let i = 0; i < lines.length; i += 1) {
    if (LOG_ANCHOR_RE.test(lines[i])) {
      anchorIndices.add(i);
      const start = Math.max(0, i - contextRadius);
      const end = Math.min(lines.length - 1, i + contextRadius);
      for (let j = start; j <= end; j += 1) {
        keep.add(j);
      }
    }
  }

  if (includeHeadTail) {
    const headCount = Math.min(4, lines.length);
    for (let i = 0; i < headCount; i += 1) keep.add(i);
    const tailStart = Math.max(0, lines.length - 5);
    for (let i = tailStart; i < lines.length; i += 1) keep.add(i);
  }

  const out = [];
  let gapStart = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (keep.has(i)) {
      if (gapStart !== -1) {
        const gapLen = i - gapStart;
        if (gapLen === 1) {
          out.push(lines[gapStart]);
        } else {
          out.push(`... [CCR folded ${gapLen} lines (L${gapStart + 1}-L${i})] ...`);
        }
        gapStart = -1;
      }
      out.push(lines[i]);
    } else if (gapStart === -1) {
      gapStart = i;
    }
  }
  if (gapStart !== -1) {
    const gapLen = lines.length - gapStart;
    if (gapLen === 1) {
      out.push(lines[gapStart]);
    } else {
      out.push(`... [CCR folded ${gapLen} lines (L${gapStart + 1}-L${lines.length})] ...`);
    }
  }
  return { text: out.join('\n'), anchorCount: anchorIndices.size, anchorIndices };
}

export function compressLogAnchored(text, maxBytes = 4096) {
  const raw = String(text ?? '');
  if (Buffer.byteLength(raw, 'utf8') <= maxBytes) return raw;
  const lines = raw.split(/\r?\n/);
  const budget = Math.max(256, maxBytes);

  // Attempt 1: head/tail + anchor +/-2 context
  let res = buildAnchoredLines(lines, 2, true);
  if (Buffer.byteLength(res.text, 'utf8') <= budget) return res.text;

  // Attempt 2: drop extra head/tail padding if anchors are big, keep +/-2 context
  res = buildAnchoredLines(lines, 2, false);
  if (res.text && Buffer.byteLength(res.text, 'utf8') <= budget) return res.text;

  // Attempt 3: narrow anchor context to +/-1 then 0 while preserving anchor lines 100%
  for (const radius of [1, 0]) {
    res = buildAnchoredLines(lines, radius, false);
    if (res.text && Buffer.byteLength(res.text, 'utf8') <= budget) return res.text;
  }

  // Attempt 4: keep head line + as many anchor lines as fit + tail line
  const picked = [];
  const seen = new Set();
  if (lines.length > 0) {
    picked.push(lines[0]);
    seen.add(0);
  }
  for (const idx of res.anchorIndices) {
    if (!seen.has(idx)) {
      picked.push(lines[idx]);
      seen.add(idx);
    }
  }
  if (lines.length > 1 && !seen.has(lines.length - 1)) {
    picked.push(lines[lines.length - 1]);
  }
  let joined = picked.join('\n');
  if (Buffer.byteLength(joined, 'utf8') <= budget) return joined;
  return trimUtf8ToBytes(joined, budget, '\n...[CCR truncated]');
}

export function formatCcrFooter(refHash, rawBytes, compressedBytes) {
  return `[CCR ref_hash=${refHash} | raw=${rawBytes}B -> ${compressedBytes}B | 用 card_read(ref_hash="${refHash}") 无损还原]`;
}

export function compressAndCache(text, options = {}) {
  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const maxAgeMs = Number.isFinite(Number(options.maxAgeMs)) ? Number(options.maxAgeMs) : CCR_DEFAULT_MAX_AGE_MS;
  const maxBytes = Math.max(384, Number.isFinite(Number(options.maxBytes)) ? Number(options.maxBytes) : 4096);
  const source = String(options.source || 'cli').trim() || 'cli';
  const sessionId = options.sessionId ? String(options.sessionId).trim() : '';
  const cacheDir = resolveCcrCacheDir(options.homeDir || null);

  const cleanedRes = cleanupExpiredCcrCache(cacheDir, maxAgeMs, nowMs);

  const cleanedNoise = options.stripClixml === false ? String(text ?? '') : stripClixmlNoise(text);
  const sanitized = redactCcrText(cleanedNoise);
  const rawBytes = Buffer.byteLength(sanitized, 'utf8');
  const fullSha256 = crypto.createHash('sha256').update(sanitized, 'utf8').digest('hex');
  const refHash = fullSha256.slice(0, 12);

  fs.mkdirSync(cacheDir, { recursive: true });
  const txtPath = path.join(cacheDir, `${refHash}.txt`);
  const metaPath = path.join(cacheDir, `${refHash}.meta.json`);

  let existingMeta = null;
  if (fs.existsSync(metaPath)) {
    try {
      existingMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      existingMeta = null;
    }
  }
  const seenSessions = Array.isArray(existingMeta?.seen_sessions) ? [...existingMeta.seen_sessions] : [];
  const dedupRepeat = Boolean(sessionId && seenSessions.includes(sessionId) && fs.existsSync(txtPath));
  if (sessionId && !seenSessions.includes(sessionId)) {
    seenSessions.push(sessionId);
    if (seenSessions.length > 20) seenSessions.shift();
  }

  let kind = 'log';
  let compressedBody = '';
  if (dedupRepeat) {
    compressedBody = `[CCR dedup repeat | 与本会话先前的输出 SHA-256 完全一致 (${fullSha256.slice(0, 16)})]`;
  } else {
    const trimmed = sanitized.trim();
    const looksJson =
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'));
    if (looksJson) {
      try {
        // Reserve footer space (~110B)
        compressedBody = compressJsonSmart(trimmed, Math.max(256, maxBytes - 130));
        kind = 'json';
      } catch {
        compressedBody = compressLogAnchored(sanitized, Math.max(256, maxBytes - 130));
        kind = 'log';
      }
    } else {
      compressedBody = compressLogAnchored(sanitized, Math.max(256, maxBytes - 130));
      kind = 'log';
    }
  }

  const draftFooter = formatCcrFooter(refHash, rawBytes, Buffer.byteLength(compressedBody, 'utf8') + 115);
  const maxBodyBytes = Math.max(128, maxBytes - Buffer.byteLength(draftFooter, 'utf8') - 4);
  if (Buffer.byteLength(compressedBody, 'utf8') > maxBodyBytes) {
    compressedBody = trimUtf8ToBytes(compressedBody, maxBodyBytes, '\n...[truncated]');
  }
  const bodyBytes = Buffer.byteLength(compressedBody, 'utf8');
  const prelimOutBytes = bodyBytes + Buffer.byteLength(formatCcrFooter(refHash, rawBytes, bodyBytes + 96), 'utf8') + 1;
  const footer = formatCcrFooter(refHash, rawBytes, prelimOutBytes);
  const output = `${compressedBody}\n${footer}`;
  const compressedBytes = Buffer.byteLength(output, 'utf8');

  if (!fs.existsSync(txtPath)) {
    fs.writeFileSync(txtPath, sanitized, 'utf8');
  }
  const metaObj = {
    ref_hash: refHash,
    sha256: fullSha256,
    created_at_ms: existingMeta?.created_at_ms || nowMs,
    updated_at_ms: nowMs,
    created_at: existingMeta?.created_at || new Date(nowMs).toISOString(),
    raw_bytes: rawBytes,
    compressed_bytes: compressedBytes,
    kind,
    source,
    seen_sessions: seenSessions,
  };
  fs.writeFileSync(metaPath, JSON.stringify(metaObj, null, 2) + '\n', 'utf8');

  return {
    compressed: true,
    ref_hash: refHash,
    sha256: fullSha256,
    raw_bytes: rawBytes,
    compressed_bytes: compressedBytes,
    dedup_repeat: dedupRepeat,
    cleaned_expired: cleanedRes.cleaned,
    kind,
    summary: compressedBody,
    footer,
    output,
  };
}

export function readCcrEntry(refHashRaw, options = {}) {
  const refStr = String(refHashRaw ?? '').trim();
  if (
    refStr.includes('..') ||
    refStr.includes('/') ||
    refStr.includes('\\') ||
    refStr.includes('\0')
  ) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: unsafe ref_hash "${refStr}"`);
  }
  if (!CCR_REF_HASH_RE.test(refStr)) {
    throw new Error(`INVALID_REF_HASH: "${refStr}" must match /^[a-f0-9]{12}$/`);
  }

  const nowMs = Number.isFinite(Number(options.nowMs)) ? Number(options.nowMs) : Date.now();
  const maxAgeMs = Number.isFinite(Number(options.maxAgeMs)) ? Number(options.maxAgeMs) : CCR_DEFAULT_MAX_AGE_MS;
  const cacheDir = resolveCcrCacheDir(options.homeDir || null);
  const cleanedRes = cleanupExpiredCcrCache(cacheDir, maxAgeMs, nowMs);

  const txtPath = path.resolve(cacheDir, `${refStr}.txt`);
  const metaPath = path.resolve(cacheDir, `${refStr}.meta.json`);
  const relCheck = path.relative(path.resolve(cacheDir), txtPath);
  if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: ref_hash escapes cache root`);
  }
  if (!fs.existsSync(txtPath)) {
    throw new Error(`CCR_REF_NOT_FOUND: ref_hash "${refStr}" not found or expired`);
  }

  const fullText = fs.readFileSync(txtPath, 'utf8');
  let meta = null;
  if (fs.existsSync(metaPath)) {
    try {
      meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    } catch {
      meta = null;
    }
  }

  const lines = fullText.split(/\r?\n/);
  const queryRaw = typeof options.query === 'string' ? options.query.trim() : '';
  let text = fullText;
  let filtered = false;
  let matchedLines = lines.length;

  if (queryRaw) {
    filtered = true;
    const rangeMatch = queryRaw.match(/^L?(\d+)\s*[-:]\s*L?(\d+)$/i);
    if (rangeMatch) {
      const startLine = Math.max(1, Number.parseInt(rangeMatch[1], 10));
      const endLine = Math.min(lines.length, Math.max(startLine, Number.parseInt(rangeMatch[2], 10)));
      const sliced = [];
      for (let i = startLine; i <= endLine; i += 1) {
        sliced.push(`L${i}: ${lines[i - 1]}`);
      }
      matchedLines = sliced.length;
      text = sliced.join('\n');
    } else {
      const qLower = queryRaw.toLowerCase();
      const matched = [];
      for (let i = 0; i < lines.length; i += 1) {
        if (lines[i].toLowerCase().includes(qLower)) {
          matched.push(`L${i + 1}: ${lines[i]}`);
        }
      }
      matchedLines = matched.length;
      text = matched.join('\n');
    }
  }

  return {
    ok: true,
    ref_hash: refStr,
    source: meta?.source || 'cli',
    kind: meta?.kind || 'log',
    raw_bytes: meta?.raw_bytes || Buffer.byteLength(fullText, 'utf8'),
    sha256: meta?.sha256 || crypto.createHash('sha256').update(fullText, 'utf8').digest('hex'),
    created_at: meta?.created_at || null,
    cleaned_expired: cleanedRes.cleaned,
    filtered,
    query: queryRaw || null,
    total_lines: lines.length,
    matched_lines: matchedLines,
    text,
  };
}

export function getCcrCacheStats(homeDirOverride = null, maxAgeMs = CCR_DEFAULT_MAX_AGE_MS, nowMs = Date.now()) {
  const cacheDir = resolveCcrCacheDir(homeDirOverride);
  const exists = fs.existsSync(cacheDir);
  if (!exists) {
    return { dir: '~/.lzh-hub/ccr-cache', exists: false, files_count: 0, entries_count: 0, total_bytes: 0, cleaned_expired: 0 };
  }
  const cleanedRes = cleanupExpiredCcrCache(cacheDir, maxAgeMs, nowMs);
  let filesCount = 0;
  let entriesCount = 0;
  let totalBytes = 0;
  try {
    for (const ent of fs.readdirSync(cacheDir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      filesCount += 1;
      if (ent.name.endsWith('.txt')) entriesCount += 1;
      try {
        totalBytes += fs.statSync(path.join(cacheDir, ent.name)).size;
      } catch {}
    }
  } catch {}
  return {
    dir: '~/.lzh-hub/ccr-cache',
    exists: true,
    files_count: filesCount,
    entries_count: entriesCount,
    total_bytes: totalBytes,
    cleaned_expired: cleanedRes.cleaned,
  };
}

export function extractMarkdownSkeleton(text, maxBytes = 5400) {
  const raw = String(text ?? '');
  const trimmed = raw.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        const outline = Array.isArray(parsed)
          ? { _skeleton: 'json_array', length: parsed.length, first_keys: parsed[0] && typeof parsed[0] === 'object' ? Object.keys(parsed[0]) : typeof parsed[0] }
          : Object.fromEntries(
              Object.entries(parsed).map(([k, v]) => [
                k,
                Array.isArray(v)
                  ? `[Array(${v.length})]`
                  : v && typeof v === 'object'
                    ? `{Object keys: ${Object.keys(v).slice(0, 8).join(', ')}}`
                    : v,
              ])
            );
        return trimUtf8ToBytes(JSON.stringify(outline, null, 2), maxBytes, '\n...');
      }
    } catch {
      // Fallback to line-based skeleton extraction.
    }
  }

  const lines = raw.split(/\r?\n/);
  const picked = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (
      /^#{1,3}\s+/.test(line) ||
      /^<!--\s*file:\s*.+-->$/.test(line.trim()) ||
      /^(?:export\s+(?:async\s+)?(?:function|class|const)|function\s+|class\s+)/.test(line.trim()) ||
      /^(?:[-*]|\d+\.)\s+\*\*[^*]{1,64}\*\*/.test(line.trim())
    ) {
      picked.push(line);
    }
  }
  if (picked.length === 0) {
    return trimUtf8ToBytes(lines.slice(0, 20).join('\n'), maxBytes, '\n...');
  }
  return trimUtf8ToBytes(picked.join('\n'), maxBytes, '\n...');
}

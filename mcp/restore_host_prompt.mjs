#!/usr/bin/env node
/**
 * LZH-hub host system prompt backup / apply / one-click restore utility.
 * Zero third-party dependencies | Node ESM | No background timers | SHA-256 verified.
 *
 * Usage:
 *   node restore_host_prompt.mjs --action backup|apply|restore --target <file> [--prompt <file>] --backup-dir <dir> [--backup-id <id>]
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { scanPrivacyAndSecrets } from './lzh-hub-mcp.mjs';

const __filename = fileURLToPath(import.meta.url);

function expandHome(p) {
  if (!p || typeof p !== 'string') return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function assertSafePathArg(rawPath, name) {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new Error(`MISSING_ARG: --${name} is required`);
  }
  const trimmed = rawPath.trim();
  if (trimmed.includes('\0')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: null byte in --${name}`);
  }
  const segments = trimmed.split(/[\\/]+/);
  if (segments.some((s) => s === '..')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: parent traversal (..) rejected in --${name}`);
  }
  return path.resolve(expandHome(trimmed));
}

function assertSafeId(id) {
  if (typeof id !== 'string' || !id.trim()) {
    throw new Error('INVALID_BACKUP_ID: empty backup_id');
  }
  const s = id.trim();
  if (s.includes('..') || s.includes('/') || s.includes('\\') || s.includes(':') || s.includes('\0')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: unsafe backup_id "${id}"`);
  }
  return s;
}

function assertWithinRoot(rootDir, targetPath) {
  const resRoot = path.resolve(rootDir);
  const resTarget = path.resolve(targetPath);
  const cmpRoot = process.platform === 'win32' ? resRoot.toLowerCase() : resRoot;
  const cmpTarget = process.platform === 'win32' ? resTarget.toLowerCase() : resTarget;
  const prefix = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep;
  if (cmpTarget !== cmpRoot && !cmpTarget.startsWith(prefix)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: target escapes backup dir (${resRoot})`);
  }
  return resTarget;
}

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function writeUtf8NoBom(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function makeTimestamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

function makeBackupId() {
  const stamp = makeTimestamp();
  const rand = crypto.randomBytes(3).toString('hex');
  return `prompt_bak_${stamp}_${rand}`;
}

export function backupHostPrompt({ target, backupDir, siblingBackup = true }) {
  const targetPath = assertSafePathArg(target, 'target');
  const rootBackupDir = assertSafePathArg(backupDir, 'backup-dir');
  fs.mkdirSync(rootBackupDir, { recursive: true });

  const backupId = makeBackupId();
  const entryDir = assertWithinRoot(rootBackupDir, path.join(rootBackupDir, backupId));
  fs.mkdirSync(entryDir, { recursive: true });

  const existed = fs.existsSync(targetPath);
  let originalSha256 = null;
  let originalBytes = 0;
  let siblingBackupPath = null;
  if (existed) {
    const rawBuf = fs.readFileSync(targetPath);
    originalSha256 = sha256Buffer(rawBuf);
    originalBytes = rawBuf.length;
    fs.writeFileSync(path.join(entryDir, 'original.bak'), rawBuf);
    if (siblingBackup !== false) {
      const stamp = makeTimestamp();
      let candidate = `${targetPath}.lzh-bak_${stamp}`;
      if (fs.existsSync(candidate)) {
        candidate = `${targetPath}.lzh-bak_${stamp}_${crypto.randomBytes(2).toString('hex')}`;
      }
      fs.writeFileSync(candidate, rawBuf);
      siblingBackupPath = candidate;
    }
  }

  const meta = {
    version: '0.0.3',
    backup_id: backupId,
    created_at: new Date().toISOString(),
    original_path: targetPath,
    existed,
    original_sha256: originalSha256,
    original_bytes: originalBytes,
    sibling_backup_path: siblingBackupPath,
  };
  writeUtf8NoBom(path.join(entryDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  writeUtf8NoBom(path.join(rootBackupDir, 'latest.json'), JSON.stringify({ backup_id: backupId }, null, 2) + '\n');

  return { ok: true, action: 'backup', ...meta, backup_entry_dir: entryDir };
}

export function applyHostPrompt({ target, prompt, backupDir, siblingBackup = true }) {
  const targetPath = assertSafePathArg(target, 'target');
  const promptPath = assertSafePathArg(prompt, 'prompt');
  const rootBackupDir = assertSafePathArg(backupDir, 'backup-dir');

  if (!fs.existsSync(promptPath)) {
    throw new Error(`PROMPT_FILE_NOT_FOUND: ${promptPath}`);
  }
  const promptText = fs.readFileSync(promptPath, 'utf8');
  const secretHits = scanPrivacyAndSecrets(promptText);
  if (secretHits.length > 0) {
    throw new Error(`PRIVACY_OR_SECRET_BLOCKED: detected [${secretHits.join(', ')}]`);
  }

  const backupRes = backupHostPrompt({ target: targetPath, backupDir: rootBackupDir, siblingBackup });
  writeUtf8NoBom(targetPath, promptText);
  const readbackBuf = fs.readFileSync(targetPath);
  const appliedSha256 = sha256Buffer(readbackBuf);
  const expectedSha256 = sha256Buffer(Buffer.from(promptText, 'utf8'));

  if (appliedSha256 !== expectedSha256) {
    throw new Error(`APPLY_SHA_MISMATCH: expected=${expectedSha256}, actual=${appliedSha256}`);
  }

  return {
    ok: true,
    action: 'apply',
    target_path: targetPath,
    prompt_path: promptPath,
    backup_id: backupRes.backup_id,
    sibling_backup_path: backupRes.sibling_backup_path,
    original_sha256: backupRes.original_sha256,
    applied_sha256: appliedSha256,
    sha256_match: true,
  };
}

export function restoreHostPrompt({ target, backupDir, backupId }) {
  const rootBackupDir = assertSafePathArg(backupDir, 'backup-dir');
  let resolvedId = backupId ? assertSafeId(backupId) : null;
  if (!resolvedId) {
    const latestPath = path.join(rootBackupDir, 'latest.json');
    if (!fs.existsSync(latestPath)) {
      throw new Error(`NO_BACKUP_FOUND: latest.json missing in ${rootBackupDir}`);
    }
    const latest = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
    resolvedId = assertSafeId(latest.backup_id);
  }

  const entryDir = assertWithinRoot(rootBackupDir, path.join(rootBackupDir, resolvedId));
  const metaPath = path.join(entryDir, 'meta.json');
  if (!fs.existsSync(metaPath)) {
    throw new Error(`BACKUP_META_NOT_FOUND: ${resolvedId}`);
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const targetPath = target ? assertSafePathArg(target, 'target') : assertSafePathArg(meta.original_path, 'original_path');

  if (!meta.existed) {
    if (fs.existsSync(targetPath)) {
      fs.unlinkSync(targetPath);
    }
    return {
      ok: true,
      action: 'restore',
      backup_id: resolvedId,
      target_path: targetPath,
      existed_before: false,
      restored_removed: !fs.existsSync(targetPath),
      sha256_match: true,
    };
  }

  const bakFile = path.join(entryDir, 'original.bak');
  if (!fs.existsSync(bakFile)) {
    throw new Error(`BACKUP_SNAPSHOT_MISSING: ${bakFile}`);
  }
  const bakBuf = fs.readFileSync(bakFile);
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, bakBuf);
  const readbackBuf = fs.readFileSync(targetPath);
  const restoredSha256 = sha256Buffer(readbackBuf);
  const shaMatch = restoredSha256 === meta.original_sha256;
  if (!shaMatch) {
    throw new Error(`RESTORE_SHA_MISMATCH: expected=${meta.original_sha256}, actual=${restoredSha256}`);
  }

  return {
    ok: true,
    action: 'restore',
    backup_id: resolvedId,
    target_path: targetPath,
    sibling_backup_path: meta.sibling_backup_path || null,
    expected_sha256: meta.original_sha256,
    restored_sha256: restoredSha256,
    sha256_match: shaMatch,
  };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key.startsWith('--')) {
      const name = key.slice(2);
      const val = argv[i + 1];
      if (!val || val.startsWith('--')) {
        out[name] = true;
      } else {
        out[name] = val;
        i += 1;
      }
    }
  }
  return out;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const action = String(args.action || '').trim();
  const backupDir = args['backup-dir'] || path.join(os.homedir(), '.lzh-hub', 'prompt-backups');
  const siblingBackup = !args['no-sibling-backup'];
  let res;
  if (action === 'backup') {
    res = backupHostPrompt({ target: args.target, backupDir, siblingBackup });
  } else if (action === 'apply') {
    res = applyHostPrompt({ target: args.target, prompt: args.prompt, backupDir, siblingBackup });
  } else if (action === 'restore') {
    res = restoreHostPrompt({ target: args.target, backupDir, backupId: args['backup-id'] });
  } else {
    throw new Error(`INVALID_ACTION: expected backup|apply|restore, got "${action}"`);
  }
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename)) {
  try {
    main();
  } catch (err) {
    process.stderr.write(JSON.stringify({ ok: false, error: err.message }) + '\n');
    process.exit(1);
  }
}

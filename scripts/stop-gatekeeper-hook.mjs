#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 Stop Gatekeeper Hook (Antigravity Stop protocol, zero deps, zero timers, <100ms, fail-open).
 */

import fs from 'node:fs';

const MAX_TAIL_BYTES = 196 * 1024;
const BLOCK_REASON =
  '[LZH-hub 赛博盘主硬门禁] 本轮涉及重大改动/推送且尚未完成 cyber-lzh-gatekeeper 独立终审。请立即按 subcards/weapons-pack/methods/skills/cyber-lzh-gatekeeper/SKILL.md 冻结改动与实跑证据执行终审（无授权启子代理时走冷眼清零复核），拿到 VERDICT: PASS（或诚实标 UNRESOLVED）后再交付。';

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
    // Fail-open on malformed JSON stdin.
  }
  return null;
}

function readCurrentTurnSlice(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return '';
  let fd = null;
  try {
    if (!fs.existsSync(transcriptPath)) return '';
    fd = fs.openSync(transcriptPath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0) return '';
    const readSize = Math.min(stat.size, MAX_TAIL_BYTES);
    const offset = Math.max(0, stat.size - readSize);
    const buf = Buffer.allocUnsafe(readSize);
    const bytesRead = fs.readSync(fd, buf, 0, readSize, offset);
    const tailText = buf.slice(0, bytesRead).toString('utf8');
    const lines = tailText.split(/\r?\n/);
    let lastUserIdx = -1;
    const userMarkerRe = /["'](?:role|type|sender)["']\s*:\s*["']user["']/i;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (userMarkerRe.test(lines[i])) {
        lastUserIdx = i;
        break;
      }
    }
    return (lastUserIdx >= 0 ? lines.slice(lastUserIdx) : lines).join('\n');
  } catch {
    return '';
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close errors.
      }
    }
  }
}

async function run() {
  const stdinRaw = await readStdinSafe(20);
  const stdinObj = parseStdinObject(stdinRaw);

  if (!stdinObj || process.env.LZH_HUB_STOP_GATEKEEPER === '0') {
    process.stdout.write('{}');
    return;
  }

  if (stdinObj.terminationReason && stdinObj.terminationReason !== 'NO_TOOL_CALL') {
    process.stdout.write('{}');
    return;
  }

  if (
    stdinObj.continuationActive === true ||
    (typeof stdinObj.executionNum === 'number' && stdinObj.executionNum > 0) ||
    stdinObj.fullyIdle === false
  ) {
    process.stdout.write('{}');
    return;
  }

  const lastUserInput = typeof stdinObj.lastUserInput === 'string' ? stdinObj.lastUserInput : '';
  const turnSlice = readCurrentTurnSlice(stdinObj.transcriptPath);

  if (/\bVERDICT:\s*(?:PASS|UNRESOLVED)\b/.test(turnSlice)) {
    process.stdout.write('{}');
    return;
  }

  const triggerByUser = /(?:^|\s)\/goal(?:\s|$)|交前审|跑赛博审|赛博盘主/.test(lastUserInput);

  let writeToolCount = 0;
  const writeToolRe = /\b(?:write_file|edit_file|apply_edits|fast_apply_edits|replace_file_content|multi_replace_file_content)\b/;
  if (turnSlice) {
    for (const line of turnSlice.split(/\r?\n/)) {
      if (writeToolRe.test(line)) {
        writeToolCount += 1;
        if (writeToolCount >= 3) break;
      }
    }
  }

  const triggerByPush =
    /\bgit\s+push\b|\bgh\s+release\b|\bpush_dual_repos\b|card_sync[^\r\n]*["']push["']|["']action["']\s*:\s*["']push["']/i.test(
      turnSlice
    );

  if (triggerByUser || writeToolCount >= 3 || triggerByPush) {
    process.stdout.write(JSON.stringify({ decision: 'continue', reason: BLOCK_REASON }));
    return;
  }

  process.stdout.write('{}');
}

run().catch(() => {
  process.stdout.write('{}');
});

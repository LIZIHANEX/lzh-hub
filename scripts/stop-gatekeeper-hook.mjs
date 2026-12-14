#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 Stop Gatekeeper Hook (Antigravity Stop protocol, zero deps, zero timers, <100ms, fail-open).
 */

import fs from 'node:fs';

const MAX_TAIL_BYTES = 196 * 1024;
const CONTEXT_WARN_BYTES = Number(process.env.LZH_HUB_CONTEXT_WARN_BYTES) || 600 * 1024;
const BLOCK_REASON =
  '[LZH-hub 赛博盘主硬门禁] 本轮涉及重大改动/推送且尚未完成 cyber-lzh-gatekeeper 独立终审。请立即按 subcards/weapons-pack/methods/skills/cyber-lzh-gatekeeper/SKILL.md 冻结改动与实跑证据执行终审（无授权启子代理时走冷眼清零复核），拿到 VERDICT: PASS（或诚实标 UNRESOLVED）后再交付。';
const HIGH_WATER_NOTICE =
  '[LZH-hub 高水位断路器] 当前转录已达 >=600 KB 且本轮未写入项目黑板/HANDOFF.md，请优先调用 card_log(target="subcard_state", subcard_id="project-blackboard", slot="<project>", mode="active") 或 target="handoff" 落盘未完状态，勿靠摘要压缩续命（设 LZH_HUB_CONTEXT_GUARD=0 可关闭）。';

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

const WRITE_TOOL_RE =
  /^(?:write_file|edit_file|apply_edits|mcp_agy-fast_fast_apply_edits|fast_apply_edits|replace_file_content|multi_replace_file_content)$/;
const PUSH_CMD_RE = /\bgit\s+push\b|\bgh\s+release\b|\bpush_dual_repos\b/i;
const LINE_VERDICT_RE = /^\s*VERDICT:\s*(?:PASS|UNRESOLVED)\b/m;
const SUBAGENT_VERDICT_RE = /(?:^|\n|\bcontent=)\s*VERDICT:\s*(?:PASS|UNRESOLVED)\b/m;
const ACTION_PUSH_RE = /"action"\s*:\s*"push"|'action'\s*:\s*'push'|\baction\s*[:=]\s*["']?push["']?/i;

function isUserEvent(obj) {
  return (
    obj.type === 'USER_INPUT' ||
    obj.source === 'USER_EXPLICIT' ||
    obj.role === 'user' ||
    obj.type === 'user' ||
    obj.sender === 'user'
  );
}

function isAssistantEvent(obj) {
  return obj.type === 'PLANNER_RESPONSE' || obj.role === 'assistant';
}

function readCurrentTurnEvents(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string') return { events: [], transcriptBytes: 0 };
  let fd = null;
  try {
    if (!fs.existsSync(transcriptPath)) return { events: [], transcriptBytes: 0 };
    fd = fs.openSync(transcriptPath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size <= 0) return { events: [], transcriptBytes: 0 };
    const readSize = Math.min(stat.size, MAX_TAIL_BYTES);
    const offset = Math.max(0, stat.size - readSize);
    const buf = Buffer.allocUnsafe(readSize);
    const bytesRead = fs.readSync(fd, buf, 0, readSize, offset);
    const tailText = buf.slice(0, bytesRead).toString('utf8');
    const lines = tailText.split(/\r?\n/);
    if (offset > 0 && lines.length > 0) {
      lines.shift();
    }
    const events = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          events.push(parsed);
        }
      } catch {
        continue;
      }
    }
    let lastUserIdx = -1;
    for (let i = events.length - 1; i >= 0; i--) {
      if (isUserEvent(events[i])) {
        lastUserIdx = i;
        break;
      }
    }
    return {
      events: lastUserIdx >= 0 ? events.slice(lastUserIdx) : events,
      transcriptBytes: stat.size,
    };
  } catch {
    return { events: [], transcriptBytes: 0 };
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

function isValidVerdictEvent(obj) {
  if (!obj || obj.type === 'GENERIC' || isUserEvent(obj)) return false;
  const content = typeof obj.content === 'string' ? obj.content : '';
  if (!content) return false;
  if (isAssistantEvent(obj)) {
    return LINE_VERDICT_RE.test(content);
  }
  if (obj.type === 'SYSTEM_MESSAGE') {
    const senderMatch = content.match(/\bsender=([^\s\r\n]+)/i);
    if (senderMatch && senderMatch[1].toLowerCase() !== 'system') {
      return SUBAGENT_VERDICT_RE.test(content);
    }
  }
  return false;
}

function findLastVerdictIndex(currentTurnEvents) {
  let lastIdx = -1;
  for (let i = 0; i < currentTurnEvents.length; i += 1) {
    if (isValidVerdictEvent(currentTurnEvents[i])) {
      lastIdx = i;
    }
  }
  return lastIdx;
}

function stringifyArgs(raw) {
  if (typeof raw === 'string') return raw;
  try {
    return JSON.stringify(raw ?? '');
  } catch {
    return '';
  }
}

const BATCH_APPLY_EDITS_RE = /^(?:apply_edits|mcp_agy-fast_fast_apply_edits|fast_apply_edits)$/;
const DOC_EXT_RE = /\.(?:md|markdown|txt|tex|rst)$/i;
const LARGE_DOC_BYTES_THRESHOLD = 1800;
const LARGE_DOC_CJK_THRESHOLD = 600;

function parseMaybeJson(val) {
  if (typeof val !== 'string') return val;
  try {
    return JSON.parse(val);
  } catch {
    return null;
  }
}

function countCjkChars(str) {
  if (typeof str !== 'string' || !str) return 0;
  const m = str.match(/[\u4e00-\u9fff]/g);
  return m ? m.length : 0;
}

function analyzeWriteToolCall(name, rawArgs) {
  const parsed = parseMaybeJson(rawArgs);
  const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;

  if (!BATCH_APPLY_EDITS_RE.test(name)) {
    let docBytes = 0;
    let docCjk = 0;
    const targetPath = String(obj?.Path || obj?.path || obj?.TargetFile || '');
    if (DOC_EXT_RE.test(targetPath)) {
      const texts = [];
      if (typeof obj?.Content === 'string') texts.push(obj.Content);
      if (typeof obj?.Replacement === 'string') texts.push(obj.Replacement);
      if (typeof obj?.ReplacementContent === 'string') texts.push(obj.ReplacementContent);
      if (Array.isArray(obj?.Edits)) {
        for (const e of obj.Edits) {
          if (typeof e?.Replacement === 'string') texts.push(e.Replacement);
        }
      }
      for (const t of texts) {
        docBytes += Buffer.byteLength(t, 'utf8');
        docCjk += countCjkChars(t);
      }
    }
    return { delta: 1, docBytes, docCjk };
  }

  let edits = parseMaybeJson(obj?.edits);
  if (Array.isArray(edits) && edits.length > 0) {
    let docBytes = 0;
    let docCjk = 0;
    for (const edit of edits) {
      const ep = String(edit?.path || edit?.Path || '');
      if (!DOC_EXT_RE.test(ep)) continue;
      if (typeof edit?.create === 'string') {
        docBytes += Buffer.byteLength(edit.create, 'utf8');
        docCjk += countCjkChars(edit.create);
      }
      if (Array.isArray(edit?.hunks)) {
        for (const h of edit.hunks) {
          if (typeof h?.replacement === 'string') {
            docBytes += Buffer.byteLength(h.replacement, 'utf8');
            docCjk += countCjkChars(h.replacement);
          }
        }
      }
    }
    return { delta: edits.length, docBytes, docCjk };
  }
  return { delta: 1, docBytes: 0, docCjk: 0 };
}

function inspectTurnActions(currentTurnEvents) {
  let writeToolCount = 0;
  let docWriteBytes = 0;
  let docWriteCjk = 0;
  let triggerByPush = false;
  let hasHandoffLog = false;

  const inspectToolCall = (tc) => {
    if (!tc || typeof tc !== 'object') return;
    const name = String(tc.name || tc.tool || tc.toolName || '');
    const rawArgs = tc.args ?? tc.arguments ?? tc.input ?? tc.command ?? '';
    const argsStr = stringifyArgs(rawArgs).replace(/\\"/g, '"');
    if (WRITE_TOOL_RE.test(name)) {
      const { delta, docBytes, docCjk } = analyzeWriteToolCall(name, rawArgs);
      writeToolCount += delta;
      docWriteBytes += docBytes;
      docWriteCjk += docCjk;
    }
    if (
      /update_handoff/i.test(name) ||
      ((/card_log/i.test(name) || name === 'call_mcp_tool') &&
        /card_log|handoff|project-blackboard/i.test(`${name} ${argsStr}`) &&
        (/"target"\s*:\s*"handoff"|'target'\s*:\s*'handoff'|\btarget\s*[:=]\s*["']?handoff["']?/i.test(argsStr) ||
          (/(?:"target"\s*:\s*"subcard_state"|'target'\s*:\s*'subcard_state'|\btarget\s*[:=]\s*["']?subcard_state["']?)/i.test(argsStr) &&
            /project-blackboard/i.test(argsStr))))
    ) {
      hasHandoffLog = true;
    }
    if (name === 'run_command' || name === 'mcp_agy-fast_fast_run_checks') {
      if (PUSH_CMD_RE.test(argsStr)) triggerByPush = true;
    } else if (/card_sync/i.test(name) || name === 'call_mcp_tool') {
      if (/card_sync/i.test(`${name} ${argsStr}`) && ACTION_PUSH_RE.test(argsStr)) {
        triggerByPush = true;
      }
    }
  };

  for (const obj of currentTurnEvents) {
    if (!isAssistantEvent(obj)) continue;
    if (Array.isArray(obj.tool_calls)) {
      for (const tc of obj.tool_calls) inspectToolCall(tc);
    }
    if (obj.tool_call && typeof obj.tool_call === 'object') {
      inspectToolCall(obj.tool_call);
    }
    const compatName = String(obj.tool || obj.toolName || '');
    if (compatName) {
      inspectToolCall({ name: compatName, args: obj.args ?? obj.arguments ?? obj.command ?? '' });
    } else if (typeof obj.command === 'string' && PUSH_CMD_RE.test(obj.command)) {
      triggerByPush = true;
    }
  }

  const triggerByLargeDoc =
    docWriteBytes >= LARGE_DOC_BYTES_THRESHOLD || docWriteCjk >= LARGE_DOC_CJK_THRESHOLD;
  return { writeToolCount, triggerByPush, triggerByLargeDoc, hasHandoffLog };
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
  const { events: currentTurnEvents, transcriptBytes } = readCurrentTurnEvents(stdinObj.transcriptPath);
  const lastVerdictIdx = findLastVerdictIndex(currentTurnEvents);

  if (lastVerdictIdx >= 0) {
    const { writeToolCount: postWriteCount, triggerByPush: postPush, hasHandoffLog: postHandoff } =
      inspectTurnActions(currentTurnEvents.slice(lastVerdictIdx + 1));
    if (postWriteCount > 0 || postPush) {
      const needHw =
        process.env.LZH_HUB_CONTEXT_GUARD !== '0' && transcriptBytes >= CONTEXT_WARN_BYTES && !postHandoff;
      const reason = needHw ? `${BLOCK_REASON}\n${HIGH_WATER_NOTICE}` : BLOCK_REASON;
      process.stdout.write(JSON.stringify({ decision: 'continue', reason }));
      return;
    }
    process.stdout.write('{}');
    return;
  }

  const triggerByUser = /(?:^|\s)\/goal(?:\s|$)|交前审|跑赛博审|赛博盘主/.test(lastUserInput);
  const { writeToolCount, triggerByPush, triggerByLargeDoc, hasHandoffLog } =
    inspectTurnActions(currentTurnEvents);
  const needHighWaterNotice =
    process.env.LZH_HUB_CONTEXT_GUARD !== '0' &&
    transcriptBytes >= CONTEXT_WARN_BYTES &&
    !hasHandoffLog &&
    (writeToolCount > 0 ||
      triggerByPush ||
      triggerByUser ||
      triggerByLargeDoc ||
      /(?:收尾|收口|封箱|交接|总结|完成)/i.test(lastUserInput) ||
      currentTurnEvents.length > 0);

  if (triggerByUser || writeToolCount >= 3 || triggerByPush || triggerByLargeDoc) {
    const reason = needHighWaterNotice ? `${BLOCK_REASON}\n${HIGH_WATER_NOTICE}` : BLOCK_REASON;
    process.stdout.write(JSON.stringify({ decision: 'continue', reason }));
    return;
  }

  if (needHighWaterNotice) {
    process.stdout.write(JSON.stringify({ decision: 'continue', reason: HIGH_WATER_NOTICE }));
    return;
  }

  process.stdout.write('{}');
}

run().catch(() => {
  process.stdout.write('{}');
});

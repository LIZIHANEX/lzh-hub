#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 PreToolUse CLI Filter Hook
 * Zero deps | Zero timers | <50ms | Fail-open {"decision":"allow"} | Matches run_command only.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOW_ONLY = '{"decision":"allow"}';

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

function parseJsonObject(raw) {
  const trimmed = String(raw || '').replace(/^\uFEFF/, '').trim();
  if (!trimmed) return null;
  try {
    const obj = JSON.parse(trimmed);
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function isTrivialReadonlyCommand(cmd) {
  const trimmed = cmd.trim();
  if (!trimmed || trimmed.length > 100) return false;
  if (/[|;&><`\r\n]|\$\(/.test(trimmed)) return false;
  return /^(?:pwd|whoami|hostname|id|ver|chcp(?:\s+\d+)?|echo\s+[^\r\n]{0,80}|git\s+status(?:\s+--short|\s+-s)?|Get-Location|Get-Date(?:\s+[^\r\n]{0,40})?)$/i.test(
    trimmed
  );
}

async function main() {
  if (process.env.LZH_HUB_CLI_FILTER === '0') {
    process.stdout.write(ALLOW_ONLY);
    return;
  }

  const stdinRaw = await readStdinSafe(12);
  const stdinObj = parseJsonObject(stdinRaw);
  if (!stdinObj) {
    process.stdout.write(ALLOW_ONLY);
    return;
  }

  const toolName = String(stdinObj.tool_name || stdinObj.toolName || stdinObj.tool || '').trim();
  if (toolName !== 'run_command') {
    process.stdout.write(ALLOW_ONLY);
    return;
  }

  let toolInput = stdinObj.tool_input ?? stdinObj.toolInput ?? stdinObj.arguments ?? stdinObj.input ?? {};
  if (typeof toolInput === 'string') {
    toolInput = parseJsonObject(toolInput) || {};
  }
  const cmd =
    typeof toolInput?.CommandLine === 'string'
      ? toolInput.CommandLine
      : typeof toolInput?.commandLine === 'string'
        ? toolInput.commandLine
        : typeof toolInput?.command === 'string'
          ? toolInput.command
          : '';

  if (!cmd.trim() || cmd.length > 8192 || cmd.includes('cli-filter-runner.mjs') || isTrivialReadonlyCommand(cmd)) {
    process.stdout.write(ALLOW_ONLY);
    return;
  }

  const runnerPath = path.resolve(__dirname, 'cli-filter-runner.mjs');
  const b64 = Buffer.from(cmd, 'utf8').toString('base64');
  const rawConv = String(stdinObj.conversationId || stdinObj.session_id || stdinObj.conversation_id || '').trim();
  const safeConv = /^[A-Za-z0-9_-]{1,80}$/.test(rawConv) ? rawConv : '';
  const wrappedCmd = safeConv
    ? `node "${runnerPath}" --cmd-b64 ${b64} --session ${safeConv}`
    : `node "${runnerPath}" --cmd-b64 ${b64}`;

  process.stdout.write(
    JSON.stringify({
      decision: 'allow',
      overwrite: {
        CommandLine: wrappedCmd,
      },
    })
  );
}

main().catch(() => {
  process.stdout.write(ALLOW_ONLY);
});

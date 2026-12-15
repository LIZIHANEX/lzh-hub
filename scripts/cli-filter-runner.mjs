#!/usr/bin/env node
/**
 * LZH-hub 0.0.3 Cross-Platform CLI Filter Runner
 * Executes base64 command via PowerShell -EncodedCommand (Windows UTF-8 safe) or /bin/sh (POSIX),
 * strips CLIXML noise, preserves exit code, and applies CCR compression when output > 6,144 B.
 */

import { spawnSync } from 'node:child_process';
import { compressAndCache, stripClixmlNoise } from '../mcp/ccr-engine.mjs';

const RAW_PASSTHROUGH_LIMIT = 6144;
const CCR_RUNNER_TARGET_BYTES = 5800;

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--cmd-b64' && argv[i + 1]) {
      out.cmdB64 = argv[i + 1];
      i += 1;
    } else if (a.startsWith('--cmd-b64=')) {
      out.cmdB64 = a.slice('--cmd-b64='.length);
    } else if (a === '--session' && argv[i + 1]) {
      out.session = argv[i + 1];
      i += 1;
    } else if (a.startsWith('--session=')) {
      out.session = a.slice('--session='.length);
    } else if (a === '--home' && argv[i + 1]) {
      out.home = argv[i + 1];
      i += 1;
    } else if (a.startsWith('--home=')) {
      out.home = a.slice('--home='.length);
    }
  }
  return out;
}

function buildWindowsEncodedPsCommand(rawCmd) {
  const psScript = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$OutputEncoding = [System.Text.Encoding]::UTF8',
    '$global:LASTEXITCODE = 0',
    rawCmd,
    'if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { exit $LASTEXITCODE }',
  ].join('\n');
  return Buffer.from(psScript, 'utf16le').toString('base64');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.cmdB64) {
    process.stderr.write('CLI_FILTER_RUNNER_ERROR: missing --cmd-b64\n');
    process.exit(2);
  }
  const rawCmd = Buffer.from(args.cmdB64, 'base64').toString('utf8');
  const childEnv = { ...process.env, LZH_HUB_CLI_FILTER: '0' };
  const spawnOpts = {
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024,
    env: childEnv,
    windowsHide: true,
  };

  let res;
  if (process.platform === 'win32') {
    const encoded = buildWindowsEncodedPsCommand(rawCmd);
    res = spawnSync(
      'powershell.exe',
      ['-NoProfile', '-OutputFormat', 'Text', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      spawnOpts
    );
  } else {
    res = spawnSync('/bin/sh', ['-c', rawCmd], spawnOpts);
  }

  const exitCode = typeof res.status === 'number' ? res.status : res.error ? 1 : 0;
  const cleanOut = stripClixmlNoise(res.stdout || '');
  const cleanErr = stripClixmlNoise(res.stderr || '');
  const totalBytes = Buffer.byteLength(cleanOut, 'utf8') + Buffer.byteLength(cleanErr, 'utf8');

  if (totalBytes <= RAW_PASSTHROUGH_LIMIT) {
    if (cleanOut) process.stdout.write(cleanOut);
    if (cleanErr) process.stderr.write(cleanErr);
    process.exit(exitCode);
  }

  const combined =
    cleanOut && cleanErr
      ? `${cleanOut.replace(/\r?\n$/, '')}\n[stderr]\n${cleanErr}`
      : cleanOut || cleanErr;

  const ccr = compressAndCache(combined, {
    maxBytes: CCR_RUNNER_TARGET_BYTES,
    source: 'cli-runner',
    sessionId: args.session || process.env.LZH_HUB_SESSION_ID || '',
    homeDir: args.home || null,
    stripClixml: false,
  });

  process.stdout.write(ccr.output + '\n');
  process.exit(exitCode);
}

main();

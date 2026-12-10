#!/usr/bin/env node
/**
 * LZH-hub 0.0.2 Cross-Platform Zero-Friction Installer / Uninstaller / Status Probe.
 * Zero third-party dependencies | Node ESM (>=22) | Windows / HarmonyOS / macOS / Linux.
 * Never kills or restarts running host clients; never overwrites existing mount.json or user vault.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { restoreHostPrompt } from '../mcp/restore_host_prompt.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLAYER_ROOT = path.resolve(__dirname, '..');
const PLAYER_VERSION = '0.0.2';

const HARMONY_DEFAULT_NODE = '/data/storage/el1/bundle/libs/arm64/node/bin/node';
const HARMONY_DEFAULT_HOME = '/storage/Users/currentUser';

function writeUtf8NoBom(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

function copyDirRecursive(src, dst, { skipFiles = new Set() } = {}) {
  if (!fs.existsSync(src)) {
    throw new Error(`SOURCE_DIR_MISSING: ${src}`);
  }
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (skipFiles.has(entry.name)) continue;
    const sp = path.join(src, entry.name);
    const dp = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(sp, dp, { skipFiles });
    } else if (entry.isFile()) {
      fs.copyFileSync(sp, dp);
    }
  }
}

function assertSafePathInput(raw, label) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error(`INVALID_${label.toUpperCase()}: must be non-empty string`);
  }
  if (raw.includes('\0')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: null byte in ${label}`);
  }
  const segs = raw.split(/[\\/]+/);
  if (segs.some((s) => s === '..')) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED: parent traversal (..) in ${label}`);
  }
  return path.resolve(raw.trim());
}

function resolveHomeDir(homeOverride, platformMode) {
  if (homeOverride) {
    return assertSafePathInput(homeOverride, 'home');
  }
  const osHome = os.homedir();
  if (process.platform !== 'win32') {
    const hasHostInOsHome =
      fs.existsSync(path.join(osHome, '.workbuddy')) ||
      fs.existsSync(path.join(osHome, '.gemini')) ||
      fs.existsSync(path.join(osHome, '.codex')) ||
      fs.existsSync(path.join(osHome, '.claude'));
    if ((platformMode === 'harmonyos' || !hasHostInOsHome) && fs.existsSync(HARMONY_DEFAULT_HOME)) {
      return HARMONY_DEFAULT_HOME;
    }
  }
  return osHome;
}

function detectPlatformMode(platformArg, homeDir) {
  if (platformArg) return String(platformArg).trim().toLowerCase();
  if (
    process.platform === 'openharmony' ||
    String(homeDir).replace(/\\/g, '/').startsWith('/storage/Users') ||
    fs.existsSync(HARMONY_DEFAULT_NODE)
  ) {
    return 'harmonyos';
  }
  return process.platform;
}

function resolveNodeExecutable(nodePathArg, platformMode) {
  if (nodePathArg && String(nodePathArg).trim()) {
    return String(nodePathArg).trim();
  }
  if (platformMode === 'harmonyos') {
    if (fs.existsSync(HARMONY_DEFAULT_NODE)) return HARMONY_DEFAULT_NODE;
    if (process.platform !== 'win32' && process.execPath) return process.execPath;
    return HARMONY_DEFAULT_NODE;
  }
  return process.execPath || 'node';
}

function makeBackupStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function getHostDefinitions(homeDir) {
  return {
    antigravity: {
      id: 'antigravity',
      detect: () =>
        fs.existsSync(path.join(homeDir, '.gemini', 'antigravity')) ||
        fs.existsSync(path.join(homeDir, '.gemini', 'config')),
      targetDir: path.join(homeDir, '.gemini', 'config', 'plugins', 'lzh-hub'),
      mode: 'full-plugin',
    },
    workbuddy: {
      id: 'workbuddy',
      detect: () => fs.existsSync(path.join(homeDir, '.workbuddy')),
      targetDir: path.join(homeDir, '.workbuddy', 'skills', 'lzh-hub'),
      mcpJsonPath: path.join(homeDir, '.workbuddy', 'mcp.json'),
      mode: 'skill-plus-mcp',
    },
    codex: {
      id: 'codex',
      detect: () => fs.existsSync(path.join(homeDir, '.codex')),
      targetDir: path.join(homeDir, '.codex', 'skills', 'lzh-hub'),
      mode: 'skill-only',
    },
    claude: {
      id: 'claude',
      detect: () => fs.existsSync(path.join(homeDir, '.claude')),
      targetDir: path.join(homeDir, '.claude', 'skills', 'lzh-hub'),
      mode: 'skill-only',
    },
    gemini: {
      id: 'gemini',
      detect: () => fs.existsSync(path.join(homeDir, '.gemini', 'skills')),
      targetDir: path.join(homeDir, '.gemini', 'skills', 'lzh-hub'),
      mode: 'skill-only',
    },
  };
}

function selectHosts(hostDefs, hostsArg) {
  const raw = String(hostsArg || 'auto').trim().toLowerCase();
  if (!raw || raw === 'auto') {
    return Object.values(hostDefs).filter((h) => h.detect());
  }
  const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const selected = [];
  for (const name of names) {
    if (!hostDefs[name]) {
      throw new Error(`UNKNOWN_HOST: "${name}" (supported: auto, ${Object.keys(hostDefs).join(', ')})`);
    }
    selected.push(hostDefs[name]);
  }
  return selected;
}

function stripBom(s) {
  return String(s || '').replace(/^\uFEFF/, '');
}

function deployPluginToAntigravity(targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const rootFiles = ['plugin.json', 'mcp_config.json', 'README.md', 'LICENSE', 'install.ps1', 'uninstall.ps1', 'install.sh', 'uninstall.sh'];
  for (const rf of rootFiles) {
    const sp = path.join(PLAYER_ROOT, rf);
    if (fs.existsSync(sp)) fs.copyFileSync(sp, path.join(targetDir, rf));
  }
  for (const sub of ['skills', 'mcp', 'defaults', 'templates', 'scripts', 'docs']) {
    const sp = path.join(PLAYER_ROOT, sub);
    const dp = path.join(targetDir, sub);
    if (fs.existsSync(dp)) fs.rmSync(dp, { recursive: true, force: true });
    if (fs.existsSync(sp)) {
      copyDirRecursive(sp, dp);
    }
  }
}

function mergeWorkbuddyMcp({ mcpJsonPath, nodeExec, runtimeMcpPath, sharedMountPath, usePosixPath }) {
  let backupPath = null;
  let doc = {};
  if (fs.existsSync(mcpJsonPath)) {
    const rawText = stripBom(fs.readFileSync(mcpJsonPath, 'utf8'));
    doc = JSON.parse(rawText);
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
      throw new Error(`INVALID_MCP_JSON: ${mcpJsonPath} must be a JSON object`);
    }
    backupPath = `${mcpJsonPath}.bak_${makeBackupStamp()}`;
    fs.copyFileSync(mcpJsonPath, backupPath);
  }
  if (!doc.mcpServers || typeof doc.mcpServers !== 'object' || Array.isArray(doc.mcpServers)) {
    doc.mcpServers = {};
  }
  const fmt = (p) => (usePosixPath ? String(p).replace(/\\/g, '/') : p);
  const prevEntry = doc.mcpServers['lzh-hub'];
  const prevEntryObj =
    prevEntry && typeof prevEntry === 'object' && !Array.isArray(prevEntry) ? prevEntry : {};
  const prevEnv =
    prevEntryObj.env && typeof prevEntryObj.env === 'object' && !Array.isArray(prevEntryObj.env)
      ? prevEntryObj.env
      : {};
  doc.mcpServers['lzh-hub'] = {
    ...prevEntryObj,
    command: fmt(nodeExec),
    args: [fmt(runtimeMcpPath)],
    env: {
      ...prevEnv,
      LZH_HUB_MOUNT_PATH: fmt(sharedMountPath),
    },
  };
  writeUtf8NoBom(mcpJsonPath, JSON.stringify(doc, null, 2) + '\n');
  return { mcpJsonPath, backupPath };
}

function removeWorkbuddyMcpEntry(mcpJsonPath) {
  if (!fs.existsSync(mcpJsonPath)) {
    return { updated: false, backupPath: null };
  }
  const rawText = stripBom(fs.readFileSync(mcpJsonPath, 'utf8'));
  const doc = JSON.parse(rawText);
  if (!doc?.mcpServers || !Object.prototype.hasOwnProperty.call(doc.mcpServers, 'lzh-hub')) {
    return { updated: false, backupPath: null };
  }
  const backupPath = `${mcpJsonPath}.bak_${makeBackupStamp()}`;
  fs.copyFileSync(mcpJsonPath, backupPath);
  delete doc.mcpServers['lzh-hub'];
  writeUtf8NoBom(mcpJsonPath, JSON.stringify(doc, null, 2) + '\n');
  return { updated: true, backupPath };
}

export function runInstall(options = {}) {
  const platformMode = detectPlatformMode(options.platform, options.home || '');
  const homeDir = resolveHomeDir(options.home, platformMode);
  const effectivePlatform = detectPlatformMode(options.platform, homeDir);
  const usePosixPath = effectivePlatform === 'harmonyos' || process.platform !== 'win32';
  const fmtPath = (p) => (usePosixPath ? String(p).replace(/\\/g, '/') : p);

  const lzhRoot = path.join(homeDir, '.lzh-hub');
  const runtimeDir = path.join(lzhRoot, 'runtime');
  const sharedMountPath = path.join(lzhRoot, 'mount.json');
  const defaultVaultPath = options.vault
    ? assertSafePathInput(options.vault, 'vault')
    : path.join(lzhRoot, 'vault');

  // 1. Deploy runtime (mcp + defaults/starter-disc + templates/planner-4box)
  if (fs.existsSync(runtimeDir)) {
    fs.rmSync(runtimeDir, { recursive: true, force: true });
  }
  copyDirRecursive(path.join(PLAYER_ROOT, 'mcp'), path.join(runtimeDir, 'mcp'));
  copyDirRecursive(
    path.join(PLAYER_ROOT, 'defaults', 'starter-disc'),
    path.join(runtimeDir, 'defaults', 'starter-disc')
  );
  copyDirRecursive(
    path.join(PLAYER_ROOT, 'templates', 'planner-4box'),
    path.join(runtimeDir, 'templates', 'planner-4box')
  );

  // 2. Create ~/.lzh-hub/mount.json only if absent (never overwrite user config)
  let mountCreated = false;
  if (!fs.existsSync(sharedMountPath)) {
    const githubRepo = String(options.githubRepo || '').trim();
    const githubBranch = String(options.githubBranch || 'main').trim() || 'main';
    const mountObj = {
      mode: githubRepo ? 'hybrid' : 'local',
      local_vault_path: fmtPath(defaultVaultPath),
      default_home_vault_path: fmtPath(lzhRoot),
      github_repo: githubRepo,
      github_branch: githubBranch,
      sync_before_read: Boolean(githubRepo),
      version: PLAYER_VERSION,
    };
    writeUtf8NoBom(sharedMountPath, JSON.stringify(mountObj, null, 2) + '\n');
    mountCreated = true;
  }

  // 3. Deploy to detected / requested hosts
  const hostDefs = getHostDefinitions(homeDir);
  const selected = selectHosts(hostDefs, options.hosts || 'auto');
  const nodeExec = resolveNodeExecutable(options.nodePath, effectivePlatform);
  const deployedHosts = [];

  for (const host of selected) {
    if (host.mode === 'full-plugin') {
      deployPluginToAntigravity(host.targetDir);
      deployedHosts.push({ host: host.id, target: host.targetDir, mode: host.mode });
    } else {
      if (fs.existsSync(host.targetDir)) {
        fs.rmSync(host.targetDir, { recursive: true, force: true });
      }
      copyDirRecursive(path.join(PLAYER_ROOT, 'skills', 'lzh-hub'), host.targetDir);
      const entry = { host: host.id, target: host.targetDir, mode: host.mode };
      if (host.mcpJsonPath) {
        const mcpRes = mergeWorkbuddyMcp({
          mcpJsonPath: host.mcpJsonPath,
          nodeExec,
          runtimeMcpPath: path.join(runtimeDir, 'mcp', 'lzh-hub-mcp.mjs'),
          sharedMountPath,
          usePosixPath,
        });
        entry.mcp_json = mcpRes.mcpJsonPath;
        entry.mcp_backup = mcpRes.backupPath;
      }
      deployedHosts.push(entry);
    }
  }

  return {
    ok: true,
    action: 'install',
    version: PLAYER_VERSION,
    platform: effectivePlatform,
    home_dir: homeDir,
    node_executable: nodeExec,
    runtime_dir: runtimeDir,
    mount_path: sharedMountPath,
    mount_created: mountCreated,
    mount_preserved: !mountCreated,
    deployed_hosts: deployedHosts,
  };
}

export function runUninstall(options = {}) {
  const platformMode = detectPlatformMode(options.platform, options.home || '');
  const homeDir = resolveHomeDir(options.home, platformMode);
  const lzhRoot = path.join(homeDir, '.lzh-hub');
  const runtimeDir = path.join(lzhRoot, 'runtime');
  const sharedMountPath = path.join(lzhRoot, 'mount.json');
  const backupDir = path.join(lzhRoot, 'prompt-backups');

  const hostDefs = getHostDefinitions(homeDir);
  const hostsArg = options.hosts || 'auto';
  const targets =
    String(hostsArg).toLowerCase() === 'auto'
      ? Object.values(hostDefs)
      : selectHosts(hostDefs, hostsArg);

  const removedHosts = [];
  for (const host of targets) {
    const info = { host: host.id, skill_removed: false, mcp_removed: false };
    if (host.mode === 'full-plugin') {
      // Preserve mount.json inside Antigravity plugin dir if user had a custom local mount there
      const pluginMount = path.join(host.targetDir, 'mount.json');
      let savedMount = null;
      if (fs.existsSync(pluginMount)) {
        savedMount = fs.readFileSync(pluginMount);
      }
      if (fs.existsSync(host.targetDir)) {
        fs.rmSync(host.targetDir, { recursive: true, force: true });
        info.skill_removed = true;
      }
      if (savedMount) {
        fs.mkdirSync(host.targetDir, { recursive: true });
        fs.writeFileSync(pluginMount, savedMount);
        info.plugin_mount_preserved = true;
      }
    } else {
      if (fs.existsSync(host.targetDir)) {
        fs.rmSync(host.targetDir, { recursive: true, force: true });
        info.skill_removed = true;
      }
      if (host.mcpJsonPath) {
        const res = removeWorkbuddyMcpEntry(host.mcpJsonPath);
        info.mcp_removed = res.updated;
        if (res.backupPath) info.mcp_backup = res.backupPath;
      }
    }
    if (info.skill_removed || info.mcp_removed) {
      removedHosts.push(info);
    }
  }

  let runtimeRemoved = false;
  if (fs.existsSync(runtimeDir)) {
    fs.rmSync(runtimeDir, { recursive: true, force: true });
    runtimeRemoved = true;
  }

  let promptRestored = null;
  if (options.restorePrompts) {
    const latestFile = path.join(backupDir, 'latest.json');
    if (fs.existsSync(latestFile)) {
      promptRestored = restoreHostPrompt({ backupDir });
    } else {
      promptRestored = { ok: true, skipped: true, reason: 'no_prompt_backup_found' };
    }
  }

  return {
    ok: true,
    action: 'uninstall',
    version: PLAYER_VERSION,
    home_dir: homeDir,
    runtime_removed: runtimeRemoved,
    vault_preserved: true,
    mount_preserved: fs.existsSync(sharedMountPath),
    removed_hosts: removedHosts,
    prompt_restored: promptRestored,
  };
}

export function runStatus(options = {}) {
  const platformMode = detectPlatformMode(options.platform, options.home || '');
  const homeDir = resolveHomeDir(options.home, platformMode);
  const effectivePlatform = detectPlatformMode(options.platform, homeDir);
  const lzhRoot = path.join(homeDir, '.lzh-hub');
  const runtimeDir = path.join(lzhRoot, 'runtime');
  const sharedMountPath = path.join(lzhRoot, 'mount.json');
  const backupLatest = path.join(lzhRoot, 'prompt-backups', 'latest.json');

  const hostDefs = getHostDefinitions(homeDir);
  const hosts = {};
  for (const host of Object.values(hostDefs)) {
    const status = {
      detected: host.detect(),
      installed: fs.existsSync(
        host.mode === 'full-plugin'
          ? path.join(host.targetDir, 'skills', 'lzh-hub', 'SKILL.md')
          : path.join(host.targetDir, 'SKILL.md')
      ),
      target_dir: host.targetDir,
    };
    if (host.mcpJsonPath) {
      let mcpConfigured = false;
      if (fs.existsSync(host.mcpJsonPath)) {
        try {
          const parsed = JSON.parse(stripBom(fs.readFileSync(host.mcpJsonPath, 'utf8')));
          mcpConfigured = Boolean(parsed?.mcpServers?.['lzh-hub']);
        } catch {
          mcpConfigured = false;
        }
      }
      status.mcp_configured = mcpConfigured;
    }
    hosts[host.id] = status;
  }

  return {
    ok: true,
    action: 'status',
    version: PLAYER_VERSION,
    platform: effectivePlatform,
    home_dir: homeDir,
    runtime_installed: fs.existsSync(path.join(runtimeDir, 'mcp', 'lzh-hub-mcp.mjs')),
    mount_exists: fs.existsSync(sharedMountPath),
    prompt_backup_exists: fs.existsSync(backupLatest),
    hosts,
  };
}

function parseCliArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      out[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i += 1;
    }
  }
  return out;
}

function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const action = String(args.action || 'status').trim().toLowerCase();
  const options = {
    home: typeof args.home === 'string' ? args.home : undefined,
    hosts: typeof args.hosts === 'string' ? args.hosts : 'auto',
    vault: typeof args.vault === 'string' ? args.vault : undefined,
    githubRepo: typeof args['github-repo'] === 'string' ? args['github-repo'] : undefined,
    githubBranch: typeof args['github-branch'] === 'string' ? args['github-branch'] : undefined,
    nodePath: typeof args['node-path'] === 'string' ? args['node-path'] : undefined,
    platform: typeof args.platform === 'string' ? args.platform : undefined,
    restorePrompts: Boolean(args['restore-prompts']),
  };

  let res;
  if (action === 'install') {
    res = runInstall(options);
  } else if (action === 'uninstall') {
    res = runUninstall(options);
  } else if (action === 'status') {
    res = runStatus(options);
  } else {
    throw new Error(`INVALID_ACTION: expected install|uninstall|status, got "${action}"`);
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

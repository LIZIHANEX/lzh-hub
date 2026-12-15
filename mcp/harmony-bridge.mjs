/**
 * LZH-hub 0.0.3 HarmonyOS Localhost Bridge (StarPivot lightweight adapter)
 * Zero external deps | Zero background timers | Strictly loopback (127.0.0.1 / localhost / ::1)
 * 16KB UTF-8 safe chunking, byte-level StringDecoder parsing, tiered inactivity timeout reset().
 */

import http from 'node:http';
import os from 'node:os';
import { StringDecoder } from 'node:string_decoder';

export const HARMONY_DEFAULT_HOST = '127.0.0.1';
export const HARMONY_DEFAULT_PORT = 18790;
export const HARMONY_CHUNK_BYTES = 16 * 1024;
export const HARMONY_TIMEOUT_TIERS = {
  probe: 800,
  sync_meta: 3000,
  sync_payload: 8000,
};

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function assertLoopbackHost(hostRaw) {
  const host = String(hostRaw || HARMONY_DEFAULT_HOST).trim().toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new Error(`HARMONY_BRIDGE_NON_LOOPBACK_BLOCKED: host "${host}" must be 127.0.0.1|localhost|::1`);
  }
  return host === '[::1]' ? '::1' : host;
}

export function resolveHarmonyBridgeConfig(ctx = {}, args = {}) {
  const mountHb = ctx?.mount?.harmony_bridge && typeof ctx.mount.harmony_bridge === 'object'
    ? ctx.mount.harmony_bridge
    : {};
  const envUrl = String(process.env.LZH_HUB_HARMONY_BRIDGE_URL || '').trim();
  let urlHost = null;
  let urlPort = null;
  if (envUrl) {
    const u = new URL(envUrl);
    urlHost = assertLoopbackHost(u.hostname);
    urlPort = u.port ? Number.parseInt(u.port, 10) : HARMONY_DEFAULT_PORT;
  }
  const host = assertLoopbackHost(args.harmony_host || urlHost || mountHb.host || HARMONY_DEFAULT_HOST);
  const rawPort = args.harmony_port || urlPort || mountHb.port || HARMONY_DEFAULT_PORT;
  const port = Number.parseInt(String(rawPort), 10);
  if (!Number.isFinite(port) || port <= 0 || port > 65535) {
    throw new Error(`INVALID_HARMONY_PORT: ${rawPort}`);
  }
  const timeoutTier = String(args.timeout_tier || 'probe');
  const timeoutMs = Number.isFinite(Number(args.timeout_ms))
    ? Math.max(50, Number(args.timeout_ms))
    : (HARMONY_TIMEOUT_TIERS[timeoutTier] || HARMONY_TIMEOUT_TIERS.probe);
  return { host, port, timeoutTier, timeoutMs };
}

export function shouldUseHarmonyBridge(ctx = {}, args = {}) {
  if (process.env.LZH_HUB_HARMONY_BRIDGE === '0') return false;
  if (args?.use_harmony_bridge === true || args?.probe_harmony === true) return true;
  if (process.env.LZH_HUB_HARMONY_BRIDGE === '1') return true;
  if (String(process.env.LZH_HUB_HARMONY_BRIDGE_URL || '').trim()) return true;
  if (ctx?.mount?.harmony_bridge?.enabled === true) return true;
  const isHarmonyEnv =
    process.platform === 'openharmony' ||
    String(os.homedir() || '').replace(/\\/g, '/').startsWith('/storage/Users');
  return Boolean(isHarmonyEnv && (ctx?.mount?.harmony_bridge?.host || ctx?.mount?.harmony_bridge?.port));
}

export function splitUtf8Chunks(input, maxChunkBytes = HARMONY_CHUNK_BYTES) {
  const limit = Math.max(4, Math.min(HARMONY_CHUNK_BYTES, Number(maxChunkBytes) || HARMONY_CHUNK_BYTES));
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input ?? ''), 'utf8');
  if (buf.length === 0) return [];
  const chunks = [];
  for (let off = 0; off < buf.length; off += limit) {
    chunks.push(buf.subarray(off, Math.min(buf.length, off + limit)));
  }
  return chunks;
}

export class ByteUtf8StreamParser {
  constructor() {
    this.decoder = new StringDecoder('utf8');
    this.text = '';
    this.totalBytes = 0;
  }

  push(chunk) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    this.totalBytes += buf.length;
    this.text += this.decoder.write(buf);
  }

  end() {
    this.text += this.decoder.end();
    return { text: this.text, total_bytes: this.totalBytes };
  }
}

export function requestHarmonyBridge({ path: reqPath = '/health', method = 'GET', body = null, host, port, timeoutMs = HARMONY_TIMEOUT_TIERS.probe }) {
  const safeHost = assertLoopbackHost(host || HARMONY_DEFAULT_HOST);
  const safePort = Number.parseInt(String(port || HARMONY_DEFAULT_PORT), 10);
  const t0 = Date.now();
  const payloadChunks = body !== null && body !== undefined
    ? splitUtf8Chunks(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body), HARMONY_CHUNK_BYTES)
    : [];
  const contentLength = payloadChunks.reduce((acc, c) => acc + c.length, 0);

  return new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;
    const parser = new ByteUtf8StreamParser();

    const clearWatchdog = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      clearWatchdog();
      reject(err);
    };

    const headers = contentLength > 0
      ? { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(contentLength) }
      : {};

    const req = http.request(
      {
        hostname: safeHost,
        port: safePort,
        path: reqPath,
        method,
        headers,
      },
      (res) => {
        resetWatchdog();
        res.on('data', (chunk) => {
          resetWatchdog();
          parser.push(chunk);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearWatchdog();
          const final = parser.end();
          let json = null;
          try {
            json = final.text.trim() ? JSON.parse(final.text) : null;
          } catch {
            json = null;
          }
          resolve({
            ok: res.statusCode >= 200 && res.statusCode < 300,
            status_code: res.statusCode,
            endpoint: `http://${safeHost}:${safePort}${reqPath}`,
            elapsed_ms: Date.now() - t0,
            bytes: final.total_bytes,
            chunks_sent: payloadChunks.length,
            text: final.text,
            json,
          });
        });
        res.on('error', fail);
      }
    );

    const resetWatchdog = () => {
      clearWatchdog();
      timer = setTimeout(() => {
        req.destroy(new Error(`HARMONY_BRIDGE_TIMEOUT: exceeded ${timeoutMs}ms (${reqPath})`));
      }, timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
    };

    req.on('error', fail);
    resetWatchdog();

    for (const chunk of payloadChunks) {
      req.write(chunk);
    }
    req.end();
  });
}

export async function probeHarmonyBridge(ctx = {}, args = {}) {
  const cfg = resolveHarmonyBridgeConfig(ctx, { timeout_tier: 'probe', ...args });
  try {
    const res = await requestHarmonyBridge({
      path: args.path || '/health',
      method: args.method || 'GET',
      body: args.body ?? null,
      host: cfg.host,
      port: cfg.port,
      timeoutMs: cfg.timeoutMs,
    });
    return {
      active: true,
      reachable: res.ok,
      endpoint: `http://${cfg.host}:${cfg.port}`,
      status_code: res.status_code,
      elapsed_ms: res.elapsed_ms,
      bytes: res.bytes,
      chunk_limit_bytes: HARMONY_CHUNK_BYTES,
      json: res.json,
    };
  } catch (err) {
    return {
      active: true,
      reachable: false,
      endpoint: `http://${cfg.host}:${cfg.port}`,
      chunk_limit_bytes: HARMONY_CHUNK_BYTES,
      error: err?.message || String(err),
    };
  }
}

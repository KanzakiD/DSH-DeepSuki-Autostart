import http from 'node:http';
import { randomBytes } from 'node:crypto';

const GRANT_TTL_MS = 2 * 60_000;
const NONCE_PATH = /^\/launch\/([a-f0-9]{48})$/;

export function launchPage(location) {
  const target = JSON.stringify(location).replace(/</g, '\\u003c');
  const href = location.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
    + `<meta http-equiv="refresh" content="0;url=${href}">`
    + '<title>正在打开 DeepSuki 控制台</title>'
    + `<body style="font:16px system-ui,sans-serif;padding:24px"><p><a href="${href}">进入 DeepSuki 控制台</a></p>`
    + `<script>location.replace(${target})</script></body></html>`;
}

/**
 * The Electron renderer runs on dsh-app://, while its external browser has no
 * DSH session. Give that browser a one-time HTTP page on loopback instead of
 * handing it to DSH's authenticated port. The Set-Cookie response and the
 * following navigation share the 127.0.0.1 site, so the WebUI's SameSite=Strict
 * session cookie is stored and sent normally on port 6099.
 */
export function createWebUiEntry(stack) {
  const grants = new Map();
  let server = null;
  let starting = null;
  let disposed = false;

  function purge() {
    const now = Date.now();
    for (const [nonce, grant] of grants) if (grant.expiresAt <= now) grants.delete(nonce);
  }

  function handle(req, res) {
    const safePath = String(req.url || '').replace(/\/launch\/[a-f0-9]+(?=$|\?)/, '/launch/<nonce>');
    let nonce = '';
    let grant = null;
    try {
      const path = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      nonce = NONCE_PATH.exec(path)?.[1] || '';
      if (req.method === 'GET' && nonce) grant = grants.get(nonce) || null;
    } catch (_) { /* malformed URL */ }
    if (grant && grant.expiresAt <= Date.now()) {
      grants.delete(nonce);
      grant = null;
    }
    if (!grant) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('链接已失效，请回到 DSH 重新打开 DeepSuki 控制台');
      return;
    }
    grants.delete(nonce);
    stack._log(`[webui-entry] 收到有效的一次性桌面登录入口: ${req.method} ${safePath}`);
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
      'Set-Cookie': grant.cookies,
      'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; base-uri 'none'",
    });
    res.end(launchPage(grant.location));
  }

  async function ensureServer() {
    if (disposed) throw new Error('DeepSuki 启动器正在关闭');
    if (server) return;
    if (!starting) {
      starting = new Promise((resolve, reject) => {
        const candidate = http.createServer(handle);
        const fail = (error) => { starting = null; reject(error); };
        candidate.once('error', fail);
        candidate.listen(0, '127.0.0.1', () => {
          candidate.off('error', fail);
          if (disposed) {
            candidate.close();
            starting = null;
            reject(new Error('DeepSuki 启动器正在关闭'));
            return;
          }
          server = candidate;
          starting = null;
          stack._log(`[webui-entry] 桌面一次性登录入口已监听 127.0.0.1:${candidate.address().port}`);
          resolve();
        });
      });
    }
    await starting;
  }

  async function createLaunchUrl() {
    await ensureServer();
    const session = await stack.openWebuiSession('127.0.0.1');
    purge();
    const nonce = randomBytes(24).toString('hex');
    grants.set(nonce, { cookies: session.cookies, location: session.location, expiresAt: Date.now() + GRANT_TTL_MS });
    return `http://127.0.0.1:${server.address().port}/launch/${nonce}`;
  }

  function close() {
    disposed = true;
    grants.clear();
    const active = server;
    server = null;
    if (active) {
      active.closeAllConnections?.();
      active.close();
    }
  }

  return { createLaunchUrl, close };
}

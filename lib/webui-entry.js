import http from 'node:http';
import { randomBytes } from 'node:crypto';

const GRANT_TTL_MS = 5 * 60_000;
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
 * WebUI's session cookie is SameSite=Strict. A redirect that starts at DSH's
 * dsh-app:// link cannot store that cookie, so hand the browser a short-lived
 * one-time HTTP URL on loopback first. The HTML page then navigates within the
 * same 127.0.0.1 site and the strict cookie is sent normally.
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
    let nonce = '';
    let grant = null;
    stack._log(`[webui-entry] 收到登录入口请求: ${req.method} ${String(req.url || '').replace(/\/launch\/[a-f0-9]+$/, '/launch/<nonce>')}`);
    try {
      const path = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      const match = NONCE_PATH.exec(path);
      nonce = match?.[1] || '';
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
    stack._log('[webui-entry] 登录入口有效，正在下发会话 Cookie 并跳转');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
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
          server = candidate;
          starting = null;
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

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeepSukiStack } from '../lib/stack.js';
import { createApiHandler } from '../lib/http-api.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}
async function dummyTcp() {
  const server = net.createServer((socket) => socket.end());
  const port = await listen(server);
  return { port, close: () => new Promise((resolve) => server.close(resolve)) };
}
async function closeServer(server) {
  if (!server?.listening) return;
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}
async function json(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-deepsuki-login-'));
  mkdirSync(join(dir, 'data'), { recursive: true });
  writeFileSync(join(dir, 'data', 'trial-secrets.json'), JSON.stringify({
    onebot_token: 'onebot-test', management_token: 'management-test', webui_password: 'webui-test-password',
  }));
  const qsign = await dummyTcp();
  const onebot = await dummyTcp();
  const state = { qq: 'idle', loginCalls: 0, lastPassword: '' };
  const management = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.headers.authorization !== 'Bearer management-test') { res.statusCode = 401; return res.end('{}'); }
    if (req.url === '/management/status') {
      return res.end(JSON.stringify({ status: 'ok', retcode: 0, data: { online: state.qq === 'online', state: state.qq, reconnecting: false } }));
    }
    if (req.url === '/management/login/start' && req.method === 'POST') {
      state.loginCalls += 1;
      if (['idle', 'expired', 'cancelled', 'failed'].includes(state.qq)) {
        state.qq = 'waiting_for_scan';
        return res.end(JSON.stringify({ status: 'ok', retcode: 0, data: { started: true } }));
      }
      res.statusCode = 409;
      return res.end(JSON.stringify({ status: 'failed', retcode: 400, message: 'login is already active' }));
    }
    if (req.url === '/management/qr') {
      if (state.qq !== 'waiting_for_scan') return res.end(JSON.stringify({ status: 'failed', retcode: 10003, message: 'QR code is not available' }));
      return res.end(JSON.stringify({ status: 'ok', retcode: 0, data: { png_base64: PNG.toString('base64') } }));
    }
    if (req.url === '/management/config') return res.end(JSON.stringify({ status: 'ok', retcode: 0, data: { endpoints: [] } }));
    res.statusCode = 404;
    return res.end('{}');
  });
  const webui = http.createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/login' && req.method === 'POST') {
      const body = await json(req);
      state.lastPassword = body.password;
      if (body.password !== 'webui-test-password') { res.statusCode = 401; return res.end(JSON.stringify({ error: 'wrong password' })); }
      res.setHeader('Set-Cookie', 'ds_session=test-session-token; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600');
      return res.end(JSON.stringify({ authenticated: true, csrf: 'csrf-test' }));
    }
    if (req.url === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end('<!doctype html><script src="/assets/app.js"></script>');
    }
    if (req.url === '/assets/app.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      return res.end('fetch("/api/session")');
    }
    res.statusCode = 404;
    return res.end('{}');
  });
  const managementPort = await listen(management);
  const webuiPort = await listen(webui);
  const stack = new DeepSukiStack({
    deepsukiRoot: dir, qsignPort: qsign.port, onebotPort: onebot.port, managementPort, webuiPort,
  }, { settingsPath: join(dir, 'settings.json'), logPath: join(dir, 'runtime.log') });
  let api = null;
  let apiHandler = null;
  const cleanup = async () => {
    await closeServer(api);
    apiHandler?.dispose?.();
    await closeServer(management);
    await closeServer(webui);
    await qsign.close();
    await onebot.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return {
    dir, stack, state, managementPort, webuiPort,
    async startApi() {
      apiHandler = createApiHandler(stack);
      api = http.createServer(apiHandler);
      const port = await listen(api);
      return `http://127.0.0.1:${port}/nyako-deepsuki-v2/api`;
    },
    cleanup,
  };
}

test('idle QQ requests a QR automatically and exposes login state and image', async () => {
  const f = await fixture();
  try {
    let status = await f.stack.refresh();
    assert.equal(status.phase, 'running');
    assert.equal(f.state.loginCalls, 1);
    assert.equal(status.login.state, 'waiting_for_scan');
    assert.equal(status.services.qqnt.online, false);
    assert.deepEqual(await f.stack.getLoginQr(), PNG);

    await f.stack.refresh();
    assert.equal(f.state.loginCalls, 1);
    f.state.qq = 'expired';
    status = await f.stack.refresh();
    assert.equal(status.login.state, 'expired');
    assert.equal(f.state.loginCalls, 1);

    const retry = await f.stack.retryLogin();
    assert.equal(retry.ok, true);
    assert.equal(f.state.loginCalls, 2);
    assert.equal(f.stack.status().login.state, 'waiting_for_scan');
    f.state.qq = 'online';
    status = await f.stack.refresh();
    assert.equal(status.services.qqnt.online, true);
    assert.equal(status.login.state, 'online');
  } finally { await f.cleanup(); }
});

test('WebUI auto-login exchanges the local password for only the session cookie', async () => {
  const f = await fixture();
  try {
    const session = await f.stack.openWebuiSession('127.0.0.1');
    assert.equal(f.state.lastPassword, 'webui-test-password');
    assert.equal(session.location, `http://127.0.0.1:${f.webuiPort}/`);
    assert.deepEqual(session.cookies, ['ds_session=test-session-token; HttpOnly; SameSite=Strict; Path=/; Max-Age=3600']);
    assert.doesNotMatch(JSON.stringify(session), /webui-test-password|csrf-test/);
    assert.match((await f.stack.openWebuiSession('localhost')).location, /^http:\/\/localhost:/);
  } finally { await f.cleanup(); }
});

test('HTTP API serves the QR PNG, retry action, and a one-time WebUI auto-login entry', async () => {
  const f = await fixture();
  try {
    const api = await f.startApi();
    await f.stack.refresh();
    let res = await fetch(`${api}/qr`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('cache-control'), 'no-store, max-age=0');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);

    f.state.qq = 'expired';
    await f.stack.refresh();
    res = await fetch(`${api}/action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'retryLogin' }),
    });
    let body = await res.json();
    assert.equal(body.ok, true);
    assert.equal(body.status.login.state, 'waiting_for_scan');

    res = await fetch(`${api}/open-webui/launch`, { redirect: 'manual' });
    body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.match(body.url, /^\/nyako-deepsuki-v2\/api\/open-webui\?t=\d+$/);
    assert.equal(new URL(body.url, api).origin, new URL(api).origin);
    assert.doesNotMatch(body.url, /\/launch\//);
    const desktop = await (await fetch(`${api}/open-webui/launch?desktop=1`)).json();
    assert.equal(desktop.ok, true);
    assert.match(desktop.url, /^http:\/\/127\.0\.0\.1:\d+\/launch\/[a-f0-9]{48}$/);
    assert.notEqual(new URL(desktop.url).port, new URL(api).port);
    const desktopEntry = await fetch(desktop.url, { redirect: 'manual' });
    assert.equal(desktopEntry.status, 200);
    assert.match(desktopEntry.headers.get('content-type') || '', /^text\/html;/);
    assert.match(desktopEntry.headers.get('set-cookie') || '', /^ds_session=test-session-token;/);
    assert.match(desktopEntry.headers.get('set-cookie') || '', /SameSite=Strict/i);
    const desktopPage = await desktopEntry.text();
    assert.match(desktopPage, new RegExp(`location\\.replace\\("http://127\\.0\\.0\\.1:${f.webuiPort}/"\\)`));
    assert.doesNotMatch(desktopPage, /webui-test-password|csrf-test/);
    const replay = await fetch(desktop.url, { redirect: 'manual' });
    assert.equal(replay.status, 404);
    res = await fetch(new URL(body.url, api).href, { redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /^text\/html;/);
    assert.match(res.headers.get('set-cookie') || '', /^ds_session=test-session-token;/);
    assert.match(res.headers.get('set-cookie') || '', /SameSite=Strict/i);
    const launched = await res.text();
    assert.match(launched, /location\.replace\("\/nyako-deepsuki-v2\/api\/webui\/"\)/);
    assert.match(launched, /content="0;url=\/nyako-deepsuki-v2\/api\/webui\/"/);
    assert.doesNotMatch(launched, /webui-test-password|csrf-test/);

    res = await fetch(new URL(body.url, api).href, { redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('set-cookie') || '', /^ds_session=test-session-token;/);

    // The direct route is reusable and always issues a fresh session plus the
    // navigation page on the already reachable DSH port.
    res = await fetch(`${api}/open-webui`, { redirect: 'manual' });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /^text\/html;/);
    assert.match(res.headers.get('set-cookie') || '', /^ds_session=test-session-token;/);
    assert.match(res.headers.get('set-cookie') || '', /SameSite=Strict/i);
    const html = await res.text();
    assert.match(html, /location\.replace\("\/nyako-deepsuki-v2\/api\/webui\/"\)/);
    assert.doesNotMatch(html, /webui-test-password|csrf-test/);

    res = await fetch(`${api}/webui/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /<script src="\/nyako-deepsuki-v2\/api\/webui\/assets\/app\.js">/);
    res = await fetch(`${api}/webui/assets/app.js`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /fetch\("\/nyako-deepsuki-v2\/api\/webui\/api\/session"\)/);
  } finally { await f.cleanup(); }
});

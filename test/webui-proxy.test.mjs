import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createWebuiProxy, rewriteWebuiText } from '../lib/webui-proxy.js';

const MOUNT = '/nyako-deepsuki-v2/api/webui';
const BINARY = Buffer.from([0, 1, 2, 127, 128, 254, 255]);

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}
function close(server) {
  server.closeAllConnections?.();
  return new Promise((resolve) => server.close(resolve));
}

test('rewriteWebuiText only prefixes WebUI API and asset paths', () => {
  assert.equal(
    rewriteWebuiText('fetch("/api/session"); img="/assets/a.png"; keep="https://example.test/api/session"', MOUNT),
    `fetch("${MOUNT}/api/session"); img="${MOUNT}/assets/a.png"; keep="https://example.test/api/session"`,
  );
});

test('WebUI proxy is relative, rewrites HTML/JS, forwards authenticated API calls, and keeps binary bytes intact', async () => {
  const seen = [];
  const upstream = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname === '/') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end('<!doctype html><link href="/assets/app.css"><script src="/assets/app.js"></script>');
      return;
    }
    if (url.pathname === '/assets/app.js') {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.end('fetch("/api/session"); const icon="/assets/icon.png";');
      return;
    }
    if (url.pathname === '/assets/app.css') {
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      res.end('body{background:url("/assets/icon.png")}');
      return;
    }
    if (url.pathname === '/assets/icon.png') {
      res.setHeader('Content-Type', 'image/png');
      res.end(BINARY);
      return;
    }
    if (url.pathname === '/api/session') {
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ authenticated: true, csrf: 'csrf-1', note: '/api/session stays untouched' }));
      return;
    }
    if (url.pathname === '/api/cookie') {
      seen.push({ headers: req.headers });
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Set-Cookie', 'ds_session=next-token; Path=/; HttpOnly; SameSite=Strict');
      res.end('{"ok":true}');
      return;
    }
    if (url.pathname === '/api/echo' && req.method === 'POST') {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      seen.push({ headers: req.headers, body: Buffer.concat(chunks).toString('utf8'), url: req.url });
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (url.pathname === '/redirect') {
      res.writeHead(302, { Location: '/api/session' });
      res.end();
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('missing');
  });
  const upstreamPort = await listen(upstream);
  const proxy = createWebuiProxy({ prefix: MOUNT, upstreamPort });
  const gateway = http.createServer(proxy);
  const gatewayPort = await listen(gateway);
  const base = `http://127.0.0.1:${gatewayPort}${MOUNT}`;
  try {
    let response = await fetch(`http://127.0.0.1:${gatewayPort}${MOUNT}`, { redirect: 'manual' });
    assert.equal(response.status, 308);
    assert.equal(response.headers.get('location'), `${MOUNT}/`);

    let text = await (await fetch(`${base}/`)).text();
    assert.match(text, new RegExp(`href="${MOUNT}/assets/app.css"`));
    assert.match(text, new RegExp(`src="${MOUNT}/assets/app.js"`));
    assert.doesNotMatch(text, /["']\/assets\//);

    text = await (await fetch(`${base}/assets/app.js`)).text();
    assert.equal(text, `fetch("${MOUNT}/api/session"); const icon="${MOUNT}/assets/icon.png";`);

    text = await (await fetch(`${base}/assets/app.css`)).text();
    assert.equal(text, `body{background:url("${MOUNT}/assets/icon.png")}`);

    const session = await (await fetch(`${base}/api/session`)).json();
    assert.equal(session.note, '/api/session stays untouched');

    response = await fetch(`${base}/api/cookie`, { headers: { cookie: 'dsh_pocket_token=secret; ds_session=old; other=1' } });
    assert.match(response.headers.get('set-cookie') || '', /^ds_session=next-token;/);

    const payload = JSON.stringify({ message: '你好' });
    response = await fetch(`${base}/api/echo?x=1`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json', cookie: 'dsh_pocket_token=secret; ds_session=old; other=1',
        'x-csrf-token': 'csrf-1', 'x-forwarded-for': '203.0.113.9',
      },
      body: payload,
    });
    assert.equal(response.status, 200);
    assert.equal(seen.length, 2);
    assert.equal(seen[0].headers.cookie, 'ds_session=old');
    assert.equal(seen[1].body, payload);
    assert.equal(seen[1].url, '/api/echo?x=1');
    assert.equal(seen[1].headers.cookie, 'ds_session=old');
    assert.equal(seen[1].headers['x-csrf-token'], 'csrf-1');
    assert.equal(seen[1].headers.host, `127.0.0.1:${upstreamPort}`);
    assert.equal(seen[1].headers.origin, `http://127.0.0.1:${upstreamPort}`);
    assert.equal(seen[1].headers['x-forwarded-for'], undefined);

    response = await fetch(`${base}/assets/icon.png`);
    assert.equal(response.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), BINARY);

    response = await fetch(`${base}/redirect`, { redirect: 'manual' });
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), `${MOUNT}/api/session`);
  } finally {
    proxy.dispose();
    await close(gateway);
    await close(upstream);
  }
});

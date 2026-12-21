import http from 'node:http';

// Reverse-proxy the bundled DeepSuki WebUI below DSH's own origin. dsh-pocket
// rewrites Host/Origin to loopback before requests reach DSH, so generating an
// absolute LAN URL from those headers is unreliable. A relative same-origin
// mount works for desktop DSH, localhost, and LAN access through dsh-pocket.
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
]);
const REWRITE_TYPES = /^(?:text\/html|text\/javascript|application\/javascript|application\/x-javascript|text\/css)\b/i;
const MAX_REWRITE_BYTES = 16 * 1024 * 1024;

export function rewriteWebuiText(text, prefix) {
  return String(text)
    // Only root-relative literals: do not touch https://host/api/... or
    // protocol-relative URLs that merely happen to contain the same segment.
    .replace(/(?<![:A-Za-z0-9_.-])\/api\//g, `${prefix}/api/`)
    .replace(/(?<![:A-Za-z0-9_.-])\/assets\//g, `${prefix}/assets/`);
}

function plain(res, status, message) {
  if (res.headersSent) { res.destroy(); return; }
  const data = Buffer.from(message, 'utf8');
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function upstreamRequestHeaders(req, port) {
  const headers = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || HOP_BY_HOP.has(name)) continue;
    if (['host', 'origin', 'referer', 'cookie', 'accept-encoding'].includes(name)) continue;
    if (name === 'forwarded' || name.startsWith('x-forwarded-')) continue;
    headers[name] = value;
  }
  headers.host = `127.0.0.1:${port}`;
  headers.origin = `http://127.0.0.1:${port}`;
  headers.referer = `http://127.0.0.1:${port}/`;
  headers['accept-encoding'] = 'identity';
  // Never hand DSH's own auth cookies to the bundled WebUI. Only the DeepSuki
  // session cookie is meaningful upstream.
  const cookies = String(req.headers.cookie || '').split(';')
    .map((item) => item.trim())
    .filter((item) => item.startsWith('ds_session='));
  if (cookies.length) headers.cookie = cookies.join('; ');
  return headers;
}

export function createWebuiProxy({ prefix, upstreamPort }) {
  const active = new Set();

  function handler(req, res) {
    let url;
    try { url = new URL(req.url || '/', 'http://127.0.0.1'); }
    catch (_) { plain(res, 400, 'Bad request'); return; }
    if (url.pathname === prefix) {
      res.writeHead(308, { Location: `${prefix}/${url.search}`, 'Cache-Control': 'no-store' });
      res.end();
      return;
    }
    if (!url.pathname.startsWith(`${prefix}/`)) { plain(res, 404, 'Not found'); return; }

    const port = typeof upstreamPort === 'function' ? upstreamPort() : upstreamPort;
    if (!Number.isInteger(port) || port < 1 || port > 65535) { plain(res, 502, 'DeepSuki WebUI 端口未就绪'); return; }
    const upstreamPath = `${url.pathname.slice(prefix.length)}${url.search}`;
    const proxyReq = http.request({
      hostname: '127.0.0.1',
      port,
      path: upstreamPath,
      method: req.method,
      headers: upstreamRequestHeaders(req, port),
    }, (proxyRes) => {
      const status = proxyRes.statusCode || 502;
      const contentType = String(proxyRes.headers['content-type'] || '');
      const rewrite = REWRITE_TYPES.test(contentType) && req.method !== 'HEAD' && ![204, 304].includes(status);
      const headers = { ...proxyRes.headers };
      for (const name of HOP_BY_HOP) delete headers[name];
      if (typeof headers.location === 'string' && headers.location.startsWith('/') && !headers.location.startsWith('//')) {
        headers.location = `${prefix}${headers.location}`;
      }

      if (!rewrite) {
        res.writeHead(status, headers);
        proxyRes.pipe(res);
        return;
      }

      const chunks = [];
      let size = 0;
      let failed = false;
      proxyRes.on('data', (chunk) => {
        if (failed) return;
        size += chunk.length;
        if (size > MAX_REWRITE_BYTES) {
          failed = true;
          proxyRes.destroy();
          plain(res, 502, 'DeepSuki WebUI 资源过大，无法安全改写');
          return;
        }
        chunks.push(chunk);
      });
      proxyRes.on('end', () => {
        if (failed) return;
        const body = Buffer.from(rewriteWebuiText(Buffer.concat(chunks).toString('utf8'), prefix), 'utf8');
        delete headers['content-encoding'];
        delete headers.etag;
        delete headers['last-modified'];
        headers['content-length'] = String(body.length);
        headers['cache-control'] = 'no-store';
        res.writeHead(status, headers);
        res.end(body);
      });
      proxyRes.on('error', () => plain(res, 502, 'DeepSuki WebUI 响应中断'));
    });

    active.add(proxyReq);
    proxyReq.on('close', () => active.delete(proxyReq));
    proxyReq.on('error', (error) => plain(res, 502, `无法连接 DeepSuki WebUI：${error.code || error.message}`));
    res.on('close', () => { if (!res.writableEnded) proxyReq.destroy(); });
    req.on('aborted', () => proxyReq.destroy());
    req.pipe(proxyReq);
  }

  handler.dispose = () => {
    for (const request of active) { try { request.destroy(); } catch (_) {} }
    active.clear();
  };
  return handler;
}

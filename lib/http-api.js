import { createWebUiEntry, launchPage } from './webui-entry.js';
import { createWebuiProxy } from './webui-proxy.js';

export const API_PREFIX = '/nyako-deepsuki-v2/api';
const PREFIX = API_PREFIX;
const WEBUI_MOUNT = `${PREFIX}/webui`;
const MAX_BODY = 16 * 1024;

function send(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(data);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_) { reject(new Error('请求 JSON 格式不正确')); }
    });
    req.on('error', reject);
  });
}

export function createApiHandler(stack) {
  const proxyWebui = createWebuiProxy({
    prefix: WEBUI_MOUNT,
    upstreamPort: () => stack.ports.webui,
  });
  const webuiEntry = createWebUiEntry(stack);
  const handler = async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', 'http://127.0.0.1');
      const path = requestUrl.pathname.replace(/\/+$/, '');
      if (path === `${PREFIX}/qr`) {
        if (req.method !== 'GET') return send(res, 405, { ok: false, error: '只支持 GET' });
        const png = await stack.getLoginQr();
        if (!png) return send(res, 404, { ok: false, error: '二维码尚未生成，请稍后重试' });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/png');
        res.setHeader('Cache-Control', 'no-store, max-age=0');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(png);
        return;
      }
      if (path === `${PREFIX}/open-webui/launch`) {
        if (req.method !== 'GET') return send(res, 405, { ok: false, error: '只支持 GET' });
        // HTTP(S) browsers can use a relative mount on the DSH origin they
        // already authenticated against (including dsh-pocket on LAN). The
        // Electron renderer lives on dsh-app://, and its external browser has
        // no DSH session, so desktop gets a one-time loopback HTTP bridge.
        const relative = `${PREFIX}/open-webui?t=${Date.now()}`;
        let url = relative;
        if (requestUrl.searchParams.get('desktop') === '1') {
          url = await webuiEntry.createLaunchUrl();
          stack._log(`[api] 已生成桌面 WebUI 一次性回环入口: ${url.replace(/\/launch\/[a-f0-9]+$/, '/launch/<nonce>')}`);
        } else {
          stack._log(`[api] 已生成 WebUI 同源登录入口: ${url}`);
        }
        return send(res, 200, { ok: true, url });
      }
      if (path === `${PREFIX}/open-webui`) {
        if (req.method !== 'GET') return send(res, 405, { ok: false, error: '只支持 GET' });
        const session = await stack.openWebuiSession('127.0.0.1');
        stack._log('[api] 正在 DSH 端口下发 WebUI 会话 Cookie 并进入同源反向代理');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Set-Cookie', session.cookies);
        res.end(launchPage(`${WEBUI_MOUNT}/`));
        return;
      }
      if (path === WEBUI_MOUNT || path.startsWith(`${WEBUI_MOUNT}/`)) {
        return proxyWebui(req, res);
      }
      if (path === `${PREFIX}/status`) {
        if (req.method !== 'GET') return send(res, 405, { ok: false, error: '只支持 GET' });
        return send(res, 200, { ok: true, status: await stack.refresh() });
      }
      if (path === `${PREFIX}/action`) {
        if (req.method !== 'POST') return send(res, 405, { ok: false, error: '只支持 POST' });
        if (!String(req.headers['content-type'] || '').toLowerCase().includes('application/json')) {
          return send(res, 415, { ok: false, error: '需要 application/json' });
        }
        const body = await readJson(req);
        let result;
        switch (body.action) {
          case 'start': result = await stack.start(); break;
          case 'stop': result = await stack.stop(); break;
          case 'restart': result = await stack.restart(); break;
          case 'setAutoStart':
            if (typeof body.autoStart !== 'boolean') return send(res, 400, { ok: false, error: 'autoStart 必须是布尔值' });
            result = await stack.setAutoStart(body.autoStart);
            break;
          case 'setAutoUpdate':
            if (typeof body.autoUpdate !== 'boolean') return send(res, 400, { ok: false, error: 'autoUpdate 必须是布尔值' });
            result = await stack.setAutoUpdate(body.autoUpdate);
            break;
          case 'setUpdateChannel':
            if (!['stable', 'prerelease'].includes(body.channel)) return send(res, 400, { ok: false, error: 'channel 必须是 stable 或 prerelease' });
            result = await stack.setUpdateChannel(body.channel);
            break;
          case 'checkUpdate': {
            const info = await stack.checkUpdate();
            result = { ok: true, message: info.available ? `发现新版本 ${info.latestTag}（当前 ${info.currentVersion}）` : info.currentVersion ? `当前 ${info.currentVersion} 已是最新（${info.channel === 'prerelease' ? '含预发布' : '稳定版'}通道）` : `最新版本 ${info.latestTag}，暂时无法读取本地版本` };
            break;
          }
          case 'checkPluginUpdate': {
            const info = await stack.checkPluginUpdate();
            result = { ok: true, message: info.available
              ? `发现插件仓库有新提交 ${info.latestShort}（本地 ${info.currentShort}）`
              : info.comparable ? `插件已是最新（${info.currentShort}）`
              : `已获取仓库最新提交 ${info.latestShort}，无法读取本地 Git 提交` };
            break;
          }
          case 'applyUpdate':
            result = await stack.applyUpdate({ tag: typeof body.tag === 'string' && body.tag ? body.tag : undefined, force: Boolean(body.force) });
            break;
          case 'retryLogin': result = await stack.retryLogin(); break;
          case 'refresh': await stack.refresh(); result = { ok: true, message: '状态已刷新' }; break;
          default: return send(res, 400, { ok: false, error: '未知操作' });
        }
        await stack.refresh();
        return send(res, 200, { ok: true, message: result?.message || '完成', status: stack.status() });
      }
      return send(res, 404, { ok: false, error: 'Not found' });
    } catch (error) {
      return send(res, 500, { ok: false, error: stack._sanitize(error?.message || String(error)), status: stack.status() });
    }
  };
  handler.dispose = () => {
    webuiEntry.close();
    proxyWebui.dispose();
  };
  return handler;
}

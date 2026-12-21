import test from 'node:test';
import assert from 'node:assert/strict';

let definition;
globalThis.window = { __ModuleLoader__: { load(value) { definition = value; } } };
await import('../client.js');

let hookState = [];
let hookIndex = 0;
let refs = [];
const React = {
  createElement(type, props, ...children) {
    return { type, props: props || {}, children };
  },
  useState(initial) {
    const index = hookIndex++;
    return [index < hookState.length ? hookState[index] : initial, () => {}];
  },
  useRef(initial) {
    const index = hookIndex++;
    if (!(index in refs)) refs[index] = { current: initial };
    return refs[index];
  },
  useEffect() {},
};

const registrations = [];
let dicts;
const slots = {
  inject(name, callback) { callback(); },
  register(meta, component) { registrations.push({ meta, component }); },
};
const ctx = {
  effect(callback) { return callback(); },
  locale: {
    register(namespace, values) { dicts = values; },
    bind() { return (key) => dicts.zh[key] || key; },
  },
  get(name) { return name === 'slots' ? slots : null; },
};
definition.factory((name) => {
  assert.equal(name, 'react');
  return React;
}).apply(ctx);

const Page = registrations.find((item) => item.meta.name === 'main').component;

function render(status) {
  return text(renderTree(status));
}

function renderTree(status) {
  hookState = [status, null, null, null, 'http://127.0.0.1:60507/nyako-deepsuki-v2/api/open-webui?t=123'];
  hookIndex = 0;
  refs = [];
  return Page({ t: (key) => dicts.zh[key] || key });
}

function text(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join(' ');
  return (node.children || []).map(text).join(' ');
}

function findAll(node, predicate, found = []) {
  if (!node || typeof node !== 'object') return found;
  if (predicate(node)) found.push(node);
  if (Array.isArray(node.children)) for (const child of node.children.flat(Infinity)) findAll(child, predicate, found);
  return found;
}

function baseStatus(overrides = {}) {
  const now = new Date().toISOString();
  return {
    phase: 'running', autoStart: true, startedAt: now, lastCheck: now, lastError: null,
    ports: { qsign: true, management: true, webui: true, onebot: true },
    install: null, services: { qsign: { running: true, pid: 1 }, qqnt: { running: true, online: true }, webui: { running: true } },
    endpoints: [], logs: [],
    update: { autoUpdate: false, channel: 'stable', currentVersion: '0.2.77' },
    login: { state: 'online', reconnecting: false },
    watchdog: {
      enabled: true, state: 'healthy', retryCount: 0, maxRetries: 3,
      nextRetryAt: null, lastRestartAt: null, lastFailure: null,
    },
    ...overrides,
  };
}

test('renders self-heal countdown and the live failure reason', () => {
  const detectedAt = new Date().toISOString();
  const status = baseStatus({
    phase: 'degraded',
    lastError: 'WebUI 已退出（code=1）',
    watchdog: {
      enabled: true, state: 'cooldown', retryCount: 1, maxRetries: 3,
      nextRetryAt: new Date(Date.now() + 5000).toISOString(), lastRestartAt: null,
      lastFailure: { reason: 'WebUI 已退出（code=1）', detectedAt },
    },
  });
  const output = render(status);
  assert.match(output, /自愈监控 · 等待自愈重启/);
  assert.match(output, /重试 1\/3/);
  assert.match(output, /下次自愈/);
  assert.match(output, /异常原因（\d{2}:\d{2}:\d{2}）：\s*WebUI 已退出/);
});

test('marks a recovered failure as historical and keeps its reason visible', () => {
  const status = baseStatus({
    watchdog: {
      enabled: true, state: 'recovering', retryCount: 1, maxRetries: 3,
      nextRetryAt: null, lastRestartAt: new Date().toISOString(),
      lastFailure: { reason: '核心服务无响应：WebUI(:6099)', detectedAt: new Date().toISOString() },
    },
  });
  const output = render(status);
  assert.match(output, /自愈监控 · 自愈后观察中/);
  assert.match(output, /最近异常 · 已恢复/);
  assert.match(output, /WebUI\(:6099\)/);
});

test('shows the login QR, retry action and one-click WebUI while QQ waits for scan', () => {
  const tree = renderTree(baseStatus({
    services: { qsign: { running: true, pid: 12345 }, qqnt: { running: true, online: false }, webui: { running: true } },
    login: { state: 'waiting_for_scan', reconnecting: false },
  }));
  const output = text(tree);
  assert.match(output, /QQ 扫码登录/);
  assert.match(output, /用手机 QQ 扫描下方二维码/);
  assert.match(output, /二维码只在本机显示/);
  assert.match(output, /刷新二维码/);
  assert.match(output, /打开 WebUI 控制台/);
  assert.match(output, /等待登录 \/ 扫码/);
  const images = findAll(tree, (node) => node.type === 'img');
  assert.equal(images.length, 1);
  assert.match(images[0].props.src, /^\/nyako-deepsuki-v2\/api\/qr\?ts=/);
  assert.equal(images[0].props.alt, 'QQ 登录二维码');
  const links = findAll(tree, (node) => node.type === 'a' && /\/nyako-deepsuki-v2\/api\/open-webui\?t=\d+$/.test(node.props.href || ''));
  assert.equal(links.length, 1);
  assert.equal(links[0].props.href, 'http://127.0.0.1:60507/nyako-deepsuki-v2/api/open-webui?t=123');
  assert.equal(links[0].props.target, '_blank');
});

test('service rows share one fixed column grid and hide the QR after the phone confirms', () => {
  const tree = renderTree(baseStatus({
    services: { qsign: { running: true, pid: 12345 }, qqnt: { running: true, online: false }, webui: { running: true } },
    login: { state: 'waiting_for_confirmation', reconnecting: false },
  }));
  const output = text(tree);
  assert.match(output, /已扫码，请在手机 QQ 上确认登录/);
  assert.equal(findAll(tree, (node) => node.type === 'img').length, 0);
  assert.equal(findAll(tree, (node) => node.type === 'button' && text(node) === '刷新二维码').length, 0);
  const rows = findAll(tree, (node) => node.props?.style?.columnGap === 16 && typeof node.props.style.gridTemplateColumns === 'string');
  assert.equal(rows.length, 4);
  assert.equal(new Set(rows.map((node) => node.props.style.gridTemplateColumns)).size, 1);
  assert.ok(rows.every((node) => node.props.style.textAlign === undefined || node.props.style.textAlign === 'left'));
});

test('uses a full-height scroll container so versions and updates stay reachable', () => {
  const tree = renderTree(baseStatus());
  const root = tree;
  assert.equal(root.props.style.overflowY, 'auto');
  assert.equal(root.props.style.overflowX, 'hidden');
  assert.equal(root.props.style.height, '100%');
  assert.equal(root.props.style.minHeight, 0);
  assert.equal(root.props.style.scrollbarGutter, 'stable');
  const content = root.children[0];
  assert.equal(content.props.style.maxWidth, 1040);
  assert.match(text(content), /当前版本/);
  assert.match(text(content), /检查更新/);
});

test('shows plugin self-update status against the GitHub repository main branch', () => {
  const now = new Date().toISOString();
  const tree = renderTree(baseStatus({
    pluginUpdate: {
      checking: false, currentVersion: '2.0.0', currentCommit: 'a682fc79434cce99f063b9af718c83064a8b0118', currentShort: 'a682fc7',
      latestCommit: '1234567890abcdef1234567890abcdef12345678', latestShort: '1234567', latestMessage: 'feat: 插件更新检查',
      latestDate: '2026-12-21T12:00:00Z', latestUrl: 'https://github.com/KanzakiD/dsh-deepsuki-autostart/commit/1234567890abcdef1234567890abcdef12345678',
      available: true, comparable: true, checkedAt: now, error: null,
      repo: 'KanzakiD/dsh-deepsuki-autostart', repoUrl: 'https://github.com/KanzakiD/dsh-deepsuki-autostart',
    },
  }));
  const output = text(tree);
  assert.match(output, /插件自身更新/);
  assert.match(output, /KanzakiD\/dsh-deepsuki-autostart/);
  assert.match(output, /v2\.0\.0 · a682fc7/);
  assert.match(output, /1234567/);
  assert.match(output, /有新提交/);
  assert.match(output, /feat: 插件更新检查/);
  const buttons = findAll(tree, (node) => node.type === 'button' && text(node) === '检查插件更新');
  assert.equal(buttons.length, 1);
  const repoLink = findAll(tree, (node) => node.type === 'a' && node.props.href === 'https://github.com/KanzakiD/dsh-deepsuki-autostart');
  assert.equal(repoLink.length, 1);
});

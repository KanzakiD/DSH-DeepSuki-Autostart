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
  hookState = [status, null, null, null];
  hookIndex = 0;
  refs = [];
  return text(Page({ t: (key) => dicts.zh[key] || key }));
}

function text(node) {
  if (node === null || node === undefined || node === false) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(text).join(' ');
  return (node.children || []).map(text).join(' ');
}

function baseStatus(overrides = {}) {
  const now = new Date().toISOString();
  return {
    phase: 'running', autoStart: true, startedAt: now, lastCheck: now, lastError: null,
    ports: { qsign: true, management: true, webui: true, onebot: true },
    install: null, services: { qsign: { running: true, pid: 1 }, qqnt: { running: true, online: true }, webui: { running: true } },
    endpoints: [], logs: [],
    update: { autoUpdate: false, channel: 'stable', currentVersion: '0.2.77' },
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

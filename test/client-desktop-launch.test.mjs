import test from 'node:test';
import assert from 'node:assert/strict';

let definition;
globalThis.window = {
  __ModuleLoader__: { load(value) { definition = value; } },
  location: { protocol: 'dsh-app:' },
};
await import('../client.js');

const React = {
  createElement(type, props, ...children) { return { type, props: props || {}, children }; },
  useState(initial) { return [hookState[hookIndex++] ?? initial, () => {}]; },
  useRef(initial) { return refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }); },
  useEffect(callback) { effects.push(callback); },
};
let hookState = [];
let hookIndex = 0;
let refs = [];
let refIndex = 0;
const effects = [];
const registrations = [];
const ctx = {
  effect(callback) { return callback(); },
  locale: { register() {}, bind() { return (key) => key; } },
  get(name) {
    return name === 'slots' ? { inject(_name, callback) { callback(); }, register(meta, component) { registrations.push({ meta, component }); } } : null;
  },
};
definition.factory((name) => {
  assert.equal(name, 'react');
  return React;
}).apply(ctx);
const Page = registrations.find((item) => item.meta.name === 'main').component;

test('DSH desktop asks the host for a loopback HTTP launch URL instead of a dsh-app relative link', async () => {
  const now = new Date().toISOString();
  const status = {
    phase: 'running', startedAt: now, lastCheck: now,
    ports: { qsign: true, management: true, webui: true, onebot: true },
    services: { qsign: { running: true }, qqnt: { running: true, online: true }, webui: { running: true } },
    endpoints: [], logs: [], login: { state: 'online' }, watchdog: { enabled: true, state: 'healthy' },
  };
  hookState = [status, null, null, null, null];
  hookIndex = 0;
  refs = [];
  refIndex = 0;
  effects.length = 0;
  const calls = [];
  const originalFetch = globalThis.fetch;
  const originalSetInterval = globalThis.setInterval;
  const originalClearInterval = globalThis.clearInterval;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('/open-webui/launch')) {
      return { ok: true, json: async () => ({ ok: true, url: 'http://127.0.0.1:54321/launch/0123456789abcdef0123456789abcdef0123456789abcdef' }) };
    }
    return { ok: true, json: async () => ({ ok: true, status }) };
  };
  globalThis.setInterval = () => 0;
  globalThis.clearInterval = () => {};
  try {
    Page({ t: (key) => key });
    for (const effect of effects) effect();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(calls.includes('/nyako-deepsuki-v2/api/open-webui/launch?desktop=1'));
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setInterval = originalSetInterval;
    globalThis.clearInterval = originalClearInterval;
  }
});

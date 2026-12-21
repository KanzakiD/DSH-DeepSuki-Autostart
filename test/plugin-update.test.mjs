import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginUpdateChecker } from '../lib/plugin-update.js';

const LOCAL = 'a682fc79434cce99f063b9af718c83064a8b0118';
const REMOTE = '1234567890abcdef1234567890abcdef12345678';

function fixture({ commit = LOCAL, fetchImpl, execFileImpl } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-deepsuki-plugin-update-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '2.0.0' }));
  const calls = [];
  const checker = new PluginUpdateChecker({
    root: dir,
    execFileImpl: execFileImpl || (async () => ({ stdout: `${commit}\n` })),
    fetchImpl: fetchImpl || (async (url, options) => {
      calls.push({ url, options });
      return { ok: true, status: 200, json: async () => ({
        sha: REMOTE,
        html_url: 'https://github.com/ignored',
        commit: { message: 'feat: 插件更新检查\n\nmore detail', author: { date: '2026-12-21T12:00:00Z' } },
      }) };
    }),
  });
  return { dir, checker, calls, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('plugin update check reports a newer commit on GitHub main', async () => {
  const f = fixture();
  try {
    const info = await f.checker.check();
    assert.equal(info.currentVersion, '2.0.0');
    assert.equal(info.currentCommit, LOCAL);
    assert.equal(info.currentShort, 'a682fc7');
    assert.equal(info.latestCommit, REMOTE);
    assert.equal(info.latestShort, '1234567');
    assert.equal(info.latestMessage, 'feat: 插件更新检查');
    assert.equal(info.latestUrl, `https://github.com/KanzakiD/dsh-deepsuki-autostart/commit/${REMOTE}`);
    assert.equal(info.available, true);
    assert.equal(info.comparable, true);
    assert.equal(info.error, null);
    assert.ok(info.checkedAt);
    assert.equal(info.checking, false);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, 'https://api.github.com/repos/KanzakiD/dsh-deepsuki-autostart/commits/main');
    assert.equal(f.calls[0].options.headers.Accept, 'application/vnd.github+json');
  } finally { f.cleanup(); }
});

test('plugin update check marks matching commits as up to date', async () => {
  const f = fixture({ commit: REMOTE });
  try {
    const info = await f.checker.check();
    assert.equal(info.comparable, true);
    assert.equal(info.available, false);
    assert.equal(info.currentShort, info.latestShort);
  } finally { f.cleanup(); }
});

test('plugin update check still shows the remote commit without local Git metadata', async () => {
  const f = fixture({ execFileImpl: async () => { throw new Error('not a git repository'); } });
  try {
    const info = await f.checker.check();
    assert.equal(info.currentCommit, null);
    assert.equal(info.comparable, false);
    assert.equal(info.available, false);
    assert.equal(info.latestShort, '1234567');
    assert.equal(info.currentVersion, '2.0.0');
  } finally { f.cleanup(); }
});

test('plugin update check reports GitHub rate limits and preserves the error in status', async () => {
  const f = fixture({ fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ message: 'API rate limit exceeded for 127.0.0.1' }) }) });
  try {
    await assert.rejects(() => f.checker.check(), /请求次数受限/);
    const info = f.checker.snapshot();
    assert.match(info.error, /请求次数受限/);
    assert.equal(info.checking, false);
    assert.ok(info.checkedAt);
  } finally { f.cleanup(); }
});

test('plugin update check shares one in-flight request', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let fetches = 0;
  const f = fixture({ fetchImpl: async () => {
    fetches += 1;
    await gate;
    return { ok: true, status: 200, json: async () => ({ sha: REMOTE, commit: { message: 'update', author: { date: '2026-12-21T12:00:00Z' } } }) };
  } });
  try {
    const first = f.checker.check();
    const second = f.checker.check();
    assert.equal(first, second);
    assert.equal(f.checker.snapshot().checking, true);
    release();
    const [a, b] = await Promise.all([first, second]);
    assert.equal(fetches, 1);
    assert.equal(a.available, true);
    assert.equal(b.latestShort, '1234567');
    assert.equal(f.checker.snapshot().checking, false);
  } finally { f.cleanup(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeepSukiStack } from '../lib/stack.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, timeoutMs = 1500) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await sleep(5);
  }
  throw new Error('timed out waiting for watchdog state');
}

function createStack() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-deepsuki-watchdog-'));
  const stack = new DeepSukiStack({ deepsukiRoot: dir }, {
    settingsPath: join(dir, 'settings.json'),
    logPath: join(dir, 'runtime.log'),
  });
  stack.watchdogCooldownMs = 25;
  stack.watchdogStableMs = 60;
  stack.watchdogMaxRetries = 2;
  stack.watchdog.cooldownMs = 25;
  stack.watchdog.stableMs = 60;
  stack.watchdog.maxRetries = 2;
  return {
    stack,
    cleanup() {
      stack._resetWatchdog();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('watchdog backs off, stops at the retry limit, and keeps the failure reason', async () => {
  const { stack, cleanup } = createStack();
  try {
    let attempts = 0;
    stack._stop = async () => { stack.phase = 'stopped'; stack.lastError = null; };
    stack._start = async () => { attempts += 1; throw new Error(`boom-${attempts}`); };
    stack._isFullHealthy = () => false;
    stack._watchdogDesired = true;
    stack.phase = 'degraded';
    stack.lastError = 'QSign 已退出（code=1）';

    stack._evaluateWatchdog();
    assert.equal(stack.watchdog.state, 'cooldown');
    assert.equal(stack.watchdog.retryCount, 1);
    assert.match(stack.watchdog.lastFailure.reason, /QSign 已退出/);
    assert.ok(Date.parse(stack.watchdog.nextRetryAt) > Date.now());

    await waitFor(() => stack.watchdog.state === 'exhausted');
    assert.equal(attempts, 2);
    assert.equal(stack.watchdog.retryCount, 2);
    assert.equal(stack.watchdog.nextRetryAt, null);
    assert.match(stack.lastError, /自愈重启失败：boom-2/);
    assert.match(stack.watchdog.lastFailure.reason, /boom-2/);

    const settledAttempts = attempts;
    await sleep(90);
    assert.equal(attempts, settledAttempts);
  } finally {
    cleanup();
  }
});

test('watchdog enters observation after recovery and resets retries only after stability', async () => {
  const { stack, cleanup } = createStack();
  try {
    let attempts = 0;
    let healthy = false;
    stack._stop = async () => { stack.phase = 'stopped'; stack.lastError = null; };
    stack._start = async () => {
      attempts += 1;
      healthy = true;
      stack.phase = 'running';
      return { ok: true, message: 'started' };
    };
    stack._isFullHealthy = () => healthy;
    stack._watchdogDesired = true;
    stack.phase = 'degraded';
    stack.lastError = 'WebUI 无响应';

    stack._evaluateWatchdog();
    await waitFor(() => stack.watchdog.state === 'recovering' && Boolean(stack.watchdog.lastRestartAt));
    assert.equal(attempts, 1);
    assert.equal(stack.watchdog.retryCount, 1);
    assert.match(stack.watchdog.lastFailure.reason, /WebUI 无响应/);

    await waitFor(() => stack.watchdog.state === 'healthy' && stack.watchdog.retryCount === 0);
    assert.match(stack.watchdog.lastFailure.reason, /WebUI 无响应/);
    assert.match(stack.logs.join('\n'), /自愈重启成功/);
    assert.match(stack.logs.join('\n'), /重试计数已重置/);
  } finally {
    cleanup();
  }
});

test('manual stop cancels a pending watchdog retry and clears the last failure', async () => {
  const { stack, cleanup } = createStack();
  try {
    let attempts = 0;
    stack._stop = async () => { stack.phase = 'stopped'; stack.lastError = null; };
    stack._start = async () => { attempts += 1; return { ok: true }; };
    stack._watchdogDesired = true;
    stack.phase = 'degraded';
    stack.lastError = 'QQNT 管理接口(:6098) 无监听';

    stack._evaluateWatchdog();
    assert.equal(stack.watchdog.state, 'cooldown');
    await stack.stop();
    await sleep(90);

    assert.equal(attempts, 0);
    assert.equal(stack.phase, 'stopped');
    assert.equal(stack.watchdog.state, 'idle');
    assert.equal(stack.watchdog.retryCount, 0);
    assert.equal(stack.watchdog.nextRetryAt, null);
    assert.equal(stack.watchdog.lastFailure, null);
  } finally {
    cleanup();
  }
});

test('status returns a watchdog snapshot including the structured failure', () => {
  const { stack, cleanup } = createStack();
  try {
    stack.watchdog.lastFailure = { reason: '核心服务无响应', detectedAt: new Date().toISOString() };
    const snapshot = stack.status();
    assert.equal(snapshot.watchdog.enabled, true);
    assert.equal(snapshot.watchdog.lastFailure.reason, '核心服务无响应');
    snapshot.watchdog.lastFailure.reason = 'mutated';
    assert.equal(stack.watchdog.lastFailure.reason, '核心服务无响应');
  } finally {
    cleanup();
  }
});

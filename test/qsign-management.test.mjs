import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ensureQsignManagementToken, qsignEnvironment } from '../lib/stack.js';

function withRoot(fn) {
  const root = mkdtempSync(join(tmpdir(), 'deepsuki-qsign-token-'));
  try { return fn(root); } finally { rmSync(root, { recursive: true, force: true }); }
}

test('fresh installation creates a shared QSign management token and passes it to QSign', () => withRoot((root) => {
  const env = qsignEnvironment(root, { PATH: 'kept', DEEPSUKI_QSIGN_MANAGEMENT_TOKEN: 'stale-inherited-token' });
  const file = join(root, 'data', 'webui', 'qsign-management.token');
  const token = readFileSync(file, 'ascii');
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(env.DEEPSUKI_QSIGN_MANAGEMENT_TOKEN, token);
  assert.equal(env.PATH, 'kept');
  assert.equal(ensureQsignManagementToken(root), token);
}));

test('existing official token file is reused unchanged', () => withRoot((root) => {
  const dir = join(root, 'data', 'webui');
  const file = join(dir, 'qsign-management.token');
  mkdirSync(dir, { recursive: true });
  const official = 'official-token-0123456789-abcdefghijklmnopqrstuvwxyz';
  writeFileSync(file, official, 'ascii');
  assert.equal(qsignEnvironment(root, {}).DEEPSUKI_QSIGN_MANAGEMENT_TOKEN, official);
  assert.equal(readFileSync(file, 'ascii'), official);
}));

test('empty or invalid token file is replaced with a valid shared token', () => withRoot((root) => {
  const dir = join(root, 'data', 'webui');
  const file = join(dir, 'qsign-management.token');
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, '', 'ascii');
  const token = ensureQsignManagementToken(root);
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(readFileSync(file, 'ascii'), token);
}));

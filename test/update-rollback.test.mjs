import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DeepSukiInstaller } from '../lib/installer.js';
import { DeepSukiStack } from '../lib/stack.js';

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-deepsuki-rollback-'));
  const root = join(dir, 'app');
  mkdirSync(join(root, 'data'), { recursive: true });
  mkdirSync(join(root, 'webui'), { recursive: true });
  writeFileSync(join(root, 'data', 'config.json'), 'keep-me');
  writeFileSync(join(root, 'new.exe'), 'broken-new-version');
  writeFileSync(join(root, 'webui', 'server.py'), 'new-server');
  const backupDir = join(dir, 'backup');
  mkdirSync(join(backupDir, 'webui'), { recursive: true });
  mkdirSync(join(backupDir, 'data'), { recursive: true });
  mkdirSync(join(backupDir, 'data.broken-20261220'), { recursive: true });
  writeFileSync(join(backupDir, 'old.exe'), 'working-old-version');
  writeFileSync(join(backupDir, 'webui', 'server.py'), 'old-server');
  writeFileSync(join(backupDir, 'data', 'config.json'), 'must-not-overwrite');
  writeFileSync(join(backupDir, 'data.broken-20261220', 'junk'), 'must-not-restore');
  return { dir, root, backupDir };
}

test('restoreBackup puts old program files back without touching runtime data', () => {
  const { dir, root, backupDir } = makeWorkspace();
  try {
    const installer = new DeepSukiInstaller({ root, cacheDir: join(dir, 'cache') });
    installer.restoreBackup(backupDir);
    assert.equal(readFileSync(join(root, 'data', 'config.json'), 'utf8'), 'keep-me');
    assert.equal(readFileSync(join(root, 'old.exe'), 'utf8'), 'working-old-version');
    assert.equal(readFileSync(join(root, 'webui', 'server.py'), 'utf8'), 'old-server');
    assert.equal(existsSync(join(root, 'new.exe')), false);
    assert.equal(existsSync(join(root, 'data.broken-20261220')), false);
    assert.equal(existsSync(join(backupDir, 'old.exe')), true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('failed new version restores backup, starts old version, and reports the rollback', async () => {
  const { dir } = makeWorkspace();
  const stack = new DeepSukiStack({ deepsukiRoot: join(dir, 'app') }, { settingsPath: join(dir, 'settings.json'), logPath: join(dir, 'runtime.log') });
  try {
    let restoredPath = '';
    let starts = 0;
    stack.installer = { restoreBackup(path) { restoredPath = path; } };
    stack._start = async () => { starts += 1; return { ok: true }; };
    const failure = await stack._recoverUpdateFailure(new Error('DeepSuki 启动器已退出（1）'), { stopped: true, installResult: { backupDir: 'C:\\fake-backup' }, current: '0.2.77' });
    assert.equal(restoredPath, 'C:\\fake-backup');
    assert.equal(starts, 1);
    assert.equal(stack._currentVersion, '0.2.77');
    assert.equal(stack.update.currentVersion, '0.2.77');
    assert.equal(stack.update.available, true);
    assert.equal(stack._watchdogDesired, true);
    assert.match(failure, /DeepSuki 启动器已退出（1）/);
    assert.match(failure, /已回滚到 0\.2\.77 并恢复运行/);
  } finally { stack._resetWatchdog(); rmSync(dir, { recursive: true, force: true }); }
});

test('rollback failure is surfaced and does not try to start a half-restored install', async () => {
  const { dir } = makeWorkspace();
  const stack = new DeepSukiStack({ deepsukiRoot: join(dir, 'app') }, { settingsPath: join(dir, 'settings.json'), logPath: join(dir, 'runtime.log') });
  try {
    let starts = 0;
    stack.installer = { restoreBackup() { throw new Error('EPERM: file is locked'); } };
    stack._start = async () => { starts += 1; return { ok: true }; };
    const failure = await stack._recoverUpdateFailure(new Error('新版本启动失败'), { stopped: true, installResult: { backupDir: 'C:\\fake-backup' }, current: '0.2.77' });
    assert.equal(starts, 0);
    assert.match(failure, /新版本启动失败/);
    assert.match(failure, /回滚旧版本文件失败：EPERM: file is locked/);
  } finally { stack._resetWatchdog(); rmSync(dir, { recursive: true, force: true }); }
});

test('restored old version that still cannot start keeps both errors in the failure message', async () => {
  const { dir } = makeWorkspace();
  const stack = new DeepSukiStack({ deepsukiRoot: join(dir, 'app') }, { settingsPath: join(dir, 'settings.json'), logPath: join(dir, 'runtime.log') });
  try {
    stack.installer = { restoreBackup() {} };
    stack._start = async () => { throw new Error('old version still down'); };
    const failure = await stack._recoverUpdateFailure(new Error('new version down'), { stopped: true, installResult: { backupDir: 'C:\\fake-backup' }, current: '0.2.77' });
    assert.match(failure, /new version down/);
    assert.match(failure, /旧版本恢复启动失败：old version still down/);
  } finally { stack._resetWatchdog(); rmSync(dir, { recursive: true, force: true }); }
});

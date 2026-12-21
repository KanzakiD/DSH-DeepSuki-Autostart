import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { downloadVerifiedRelease, extractZipSafe } from './release.js';

export const VERSION_MARKER = '.deepsuki-version.json';

function stamp() {
  return new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
}

function removeEmpty(path) {
  try { if (existsSync(path) && readdirSync(path).length === 0) rmSync(path, { recursive: true, force: true }); } catch (_) {}
}

export function readVersionMarker(root) {
  try {
    const data = JSON.parse(readFileSync(join(root, VERSION_MARKER), 'utf8'));
    return data && typeof data.version === 'string' ? data : null;
  } catch (_) { return null; }
}

export function programFilesReady(root) {
  return Boolean(root) && ['qqnt_onebot.exe', join('python', 'python.exe'), 'run_trial.py']
    .every((relative) => existsSync(join(root, relative)));
}

export class DeepSukiInstaller {
  constructor({ root, cacheDir, log }) {
    this.root = resolve(root);
    this.cacheDir = cacheDir;
    this.log = log || (() => {});
  }

  async prepare(release, onProgress) {
    const download = await downloadVerifiedRelease(release, this.cacheDir, onProgress);
    const stageBase = join(this.cacheDir, 'staging', `${release.tag}-${Date.now()}`);
    onProgress?.({ phase: 'extract', percent: null });
    const stagingRoot = await extractZipSafe(download.archive, stageBase);
    return { ...download, stageBase, stagingRoot, release };
  }

  cleanup(prepared) {
    try { rmSync(prepared.stageBase, { recursive: true, force: true }); } catch (_) {}
    try { removeEmpty(dirname(prepared.stageBase)); } catch (_) {}
  }

  async installPrepared(prepared) {
    const { stagingRoot, release, sha256 } = prepared;
    const root = this.root;
    const marker = { version: release.version, tag: release.tag, sha256, installedAt: new Date().toISOString() };
    if (!existsSync(root)) {
      mkdirSync(dirname(root), { recursive: true });
      try {
        cpSync(stagingRoot, root, { recursive: true, errorOnExist: false });
        writeFileSync(join(root, VERSION_MARKER), `${JSON.stringify(marker, null, 2)}\n`, 'utf8');
      } catch (error) {
        try { rmSync(root, { recursive: true, force: true }); } catch (_) {}
        throw error;
      }
      return { ...marker, backupDir: null, fresh: true };
    }
    const entries = readdirSync(root);
    const backupDir = `${root}-backup-${stamp()}`;
    mkdirSync(backupDir, { recursive: true });
    const moved = [];
    const copied = [];
    try {
      for (const entry of entries) {
        if (entry === 'data') continue;
        renameSync(join(root, entry), join(backupDir, entry));
        moved.push(entry);
      }
      for (const entry of readdirSync(stagingRoot)) {
        if (entry === 'data' || entry === VERSION_MARKER) continue;
        cpSync(join(stagingRoot, entry), join(root, entry), { recursive: true, errorOnExist: false, force: true });
        copied.push(entry);
      }
      writeFileSync(join(root, VERSION_MARKER), `${JSON.stringify(marker, null, 2)}\n`, 'utf8');
      return { ...marker, backupDir, fresh: false };
    } catch (error) {
      for (const entry of copied) {
        try { rmSync(join(root, entry), { recursive: true, force: true }); } catch (_) {}
      }
      try { rmSync(join(root, VERSION_MARKER), { force: true }); } catch (_) {}
      for (const entry of moved) {
        try { renameSync(join(backupDir, entry), join(root, entry)); } catch (_) {}
      }
      removeEmpty(backupDir);
      throw new Error(`替换程序文件失败，已回滚旧版本：${error.message}`);
    }
  }

  async downloadAndInstall(release, onProgress) {
    const prepared = await this.prepare(release, onProgress);
    try { return await this.installPrepared(prepared); } finally { this.cleanup(prepared); }
  }
}

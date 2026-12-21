import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SHA = /^[0-9a-f]{40}$/i;

export const PLUGIN_REPO = 'KanzakiD/DSH-DeepSuki-Autostart';
export const PLUGIN_REPO_URL = `https://github.com/${PLUGIN_REPO}`;

const firstLine = (value, max = 160) => String(value ?? '').split(/\r?\n/, 1)[0].trim().slice(0, max);
const shortSha = (value) => SHA.test(String(value || '')) ? String(value).slice(0, 7) : '';

export class PluginUpdateChecker {
  constructor({ root, repo = PLUGIN_REPO, fetchImpl = globalThis.fetch, execFileImpl = execFileAsync, timeoutMs = 15000 } = {}) {
    if (!root) throw new Error('缺少插件目录');
    this.root = root;
    this.repo = repo;
    this.fetchImpl = fetchImpl;
    this.execFileImpl = execFileImpl;
    this.timeoutMs = timeoutMs;
    this.pending = null;
    this.info = {
      checking: false, currentVersion: null, currentCommit: null, currentShort: '',
      latestCommit: null, latestShort: '', latestMessage: '', latestDate: null, latestUrl: '',
      available: false, comparable: false, checkedAt: null, error: null,
      repo, repoUrl: `https://github.com/${repo}`,
    };
  }

  snapshot() {
    return { ...this.info };
  }

  async _readLocal() {
    let version = null;
    try {
      const pkg = JSON.parse(readFileSync(join(this.root, 'package.json'), 'utf8'));
      if (typeof pkg.version === 'string' && pkg.version.trim()) version = pkg.version.trim();
    } catch (_) { /* 版本号仅用于展示，提交号才是更新比较依据 */ }
    let commit = null;
    try {
      const { stdout } = await this.execFileImpl('git', ['-C', this.root, 'rev-parse', 'HEAD'], { timeout: 5000, windowsHide: true });
      const value = String(stdout || '').trim().toLowerCase();
      if (SHA.test(value)) commit = value;
    } catch (_) { /* 非 Git 安装时回退为只显示远端提交 */ }
    return { version, commit };
  }

  async _fetchLatest() {
    const url = `https://api.github.com/repos/${this.repo}/commits/main`;
    let response;
    try {
      response = await this.fetchImpl(url, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'DSH-DeepSuki-Autostart-update-check', 'X-GitHub-Api-Version': '2022-11-28' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw new Error('连接 GitHub 超时');
      throw new Error(`无法连接 GitHub：${error?.message || error}`);
    }
    let raw;
    try { raw = await response.json(); } catch (_) { throw new Error('GitHub 返回了无效 JSON'); }
    if (!response.ok) {
      const detail = firstLine(raw?.message, 100);
      if ([403, 429].includes(response.status) && /rate limit/i.test(detail)) throw new Error('GitHub API 请求次数受限，请稍后再试');
      if (response.status === 404) throw new Error('GitHub 仓库或 main 分支不存在');
      throw new Error(detail ? `GitHub API 请求失败（HTTP ${response.status}）：${detail}` : `GitHub API 请求失败（HTTP ${response.status}）`);
    }
    const sha = String(raw?.sha || '').toLowerCase();
    if (!SHA.test(sha)) throw new Error('GitHub 返回的提交信息格式不正确');
    const date = raw?.commit?.author?.date || raw?.commit?.committer?.date || null;
    return {
      sha, message: firstLine(raw?.commit?.message) || '（无提交说明）',
      date: typeof date === 'string' ? date : null,
      url: `https://github.com/${this.repo}/commit/${sha}`,
    };
  }

  async _check() {
    this.info.checking = true;
    this.info.error = null;
    try {
      const local = await this._readLocal();
      this.info.currentVersion = local.version;
      this.info.currentCommit = local.commit;
      this.info.currentShort = shortSha(local.commit);
      const remote = await this._fetchLatest();
      Object.assign(this.info, {
        latestCommit: remote.sha, latestShort: remote.sha.slice(0, 7), latestMessage: remote.message,
        latestDate: remote.date, latestUrl: remote.url,
        comparable: Boolean(local.commit), available: Boolean(local.commit && local.commit !== remote.sha),
        checkedAt: new Date().toISOString(),
      });
    } catch (error) {
      this.info.error = String(error?.message || error);
      this.info.checkedAt = new Date().toISOString();
      throw error;
    } finally {
      this.info.checking = false;
    }
    return this.snapshot();
  }

  check() {
    if (!this.pending) this.pending = this._check().finally(() => { this.pending = null; });
    return this.pending;
  }
}

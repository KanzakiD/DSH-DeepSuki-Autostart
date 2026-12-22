import https from 'node:https';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const UA = 'DSH-DeepSuki-Autostart/2.1 (+https://github.com/xiaojiang233/DeepSukiQQNT)';
const RELEASES_URL = 'https://api.github.com/repos/xiaojiang233/DeepSukiQQNT/releases?per_page=30';
export const WINDOWS_ASSET = 'DeepSukiQQNT-Windows-x64.zip';

function parseVersion(value) {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(value || '').trim());
  if (!match) return null;
  return { nums: [Number(match[1]), Number(match[2]), Number(match[3])], pre: match[4] ? match[4].split('.') : [] };
}

export function compareVersions(left, right) {
  const a = parseVersion(left); const b = parseVersion(right);
  if (!a || !b) return 0;
  for (let i = 0; i < 3; i++) if (a.nums[i] !== b.nums[i]) return a.nums[i] > b.nums[i] ? 1 : -1;
  if (!a.pre.length && !b.pre.length) return 0;
  if (!a.pre.length) return 1;
  if (!b.pre.length) return -1;
  for (let i = 0; i < Math.max(a.pre.length, b.pre.length); i++) {
    if (a.pre[i] === undefined) return -1;
    if (b.pre[i] === undefined) return 1;
    const x = a.pre[i]; const y = b.pre[i];
    if (x === y) continue;
    const xn = /^\d+$/.test(x); const yn = /^\d+$/.test(y);
    if (xn && yn) return Number(x) > Number(y) ? 1 : -1;
    if (xn !== yn) return xn ? -1 : 1;
    return x > y ? 1 : -1;
  }
  return 0;
}

function requestBuffer(url, headers, timeoutMs, redirects = 5) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const lib = target.protocol === 'https:' ? https : http;
    const req = lib.get(target, { headers: { 'User-Agent': UA, ...headers } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (!redirects) { reject(new Error('重定向次数过多')); return; }
        resolve(requestBuffer(new URL(res.headers.location, target).href, headers, timeoutMs, redirects - 1));
        return;
      }
      if (res.statusCode < 200 || res.statusCode >= 300) {
        res.resume(); reject(new Error(`HTTP ${res.statusCode}`)); return;
      }
      const chunks = []; let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) { req.destroy(new Error('响应过大')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('请求超时')));
    req.on('error', reject);
  });
}

function normalizeRelease(raw) {
  const assets = new Map((raw.assets || []).map((asset) => [asset.name, asset]));
  const zip = assets.get(WINDOWS_ASSET); const sums = assets.get('SHA256SUMS.txt');
  const version = String(raw.tag_name || '').replace(/^v/, '');
  if (!zip || !sums || !parseVersion(version)) return null;
  return {
    tag: raw.tag_name, version, prerelease: Boolean(raw.prerelease), publishedAt: raw.published_at,
    name: raw.name || raw.tag_name, zipUrl: zip.browser_download_url, zipSize: zip.size || 0,
    sumsUrl: sums.browser_download_url, notesUrl: raw.html_url || '',
  };
}

export function pickRelease(releases, channel = 'stable') {
  let list = (releases || []).map(normalizeRelease).filter(Boolean);
  if (channel !== 'prerelease') list = list.filter((release) => !release.prerelease);
  list.sort((a, b) => compareVersions(b.version, a.version));
  return list[0] || null;
}

export async function fetchReleases() {
  const raw = await requestBuffer(RELEASES_URL, { Accept: 'application/vnd.github+json' }, 20000);
  let data;
  try { data = JSON.parse(raw.toString('utf8')); } catch (_) { throw new Error('GitHub Releases 返回了无效 JSON'); }
  if (!Array.isArray(data)) throw new Error(data?.message || 'GitHub Releases 返回格式不正确');
  return data;
}

export async function resolveRelease(channel = 'stable') {
  const release = pickRelease(await fetchReleases(), channel);
  if (!release) throw new Error(channel === 'prerelease' ? '没有找到可用的 Windows x64 发布包' : '没有找到可用的 Windows x64 稳定版');
  return release;
}

export async function fetchReleaseByTag(tag) {
  const releases = await fetchReleases();
  return pickRelease(releases.filter((release) => release.tag_name === tag), 'prerelease');
}

const RETRYABLE_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'EPIPE', 'ETIMEDOUT', 'ESOCKETTIMEDOUT',
  'EAI_AGAIN', 'ENOTFOUND', 'ENETUNREACH', 'EHOSTUNREACH', 'ERR_STREAM_PREMATURE_CLOSE',
]);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryableError(error, code) {
  if (code && !error.code) error.code = code;
  error.retryable = true;
  return error;
}

function isRetryable(error) {
  return error?.retryable === true || RETRYABLE_CODES.has(error?.code);
}

function downloadAttempt({ url, temp, before, totalHint, expectedSize, idleTimeoutMs, onProgress }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => { if (!settled) { settled = true; reject(error); } };
    const go = (target, redirects, offset) => {
      let parsed;
      try { parsed = new URL(target); } catch (error) { fail(error); return; }
      const lib = parsed.protocol === 'https:' ? https : http;
      const headers = { 'User-Agent': UA, Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' };
      if (offset > 0) headers.Range = `bytes=${offset}-`;
      const req = lib.get(parsed, { headers }, (res) => {
        const status = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
          res.resume();
          if (!redirects) { fail(new Error('下载重定向次数过多')); return; }
          go(new URL(res.headers.location, parsed).href, redirects - 1, offset); return;
        }
        if (status === 416) {
          res.resume();
          const error = retryableError(new Error('下载续传位置已失效'), 'ERESUME');
          error.reset = true; fail(error); return;
        }
        if (status !== 200 && status !== 206) {
          res.resume();
          const error = new Error(`下载失败 HTTP ${status}`);
          if (status >= 500 || [403, 408, 429].includes(status)) error.retryable = true;
          fail(error); return;
        }
        let start = 0;
        let total = totalHint || 0;
        if (status === 206) {
          const match = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(String(res.headers['content-range'] || '').trim());
          if (!match || offset === 0 || Number(match[1]) !== offset) {
            res.resume(); fail(retryableError(new Error('下载续传响应不匹配'), 'ERESUME')); return;
          }
          start = Number(match[1]);
          if (match[3] !== '*') total = Number(match[3]);
        } else {
          const length = Number(res.headers['content-length']);
          if (Number.isFinite(length) && length > 0) total = length;
        }
        if (expectedSize && total && total !== expectedSize) {
          res.resume(); fail(new Error(`下载大小不一致（期望 ${expectedSize}，服务器返回 ${total}）`)); return;
        }
        const output = createWriteStream(temp, { flags: start > 0 ? 'a' : 'w' });
        let received = start; let lastTick = 0; let finished = false;
        res.on('data', (chunk) => {
          received += chunk.length;
          const now = Date.now();
          if (now - lastTick > 120 || (total && received === total)) {
            lastTick = now; try { onProgress?.({ received, total }); } catch (_) {}
          }
        });
        res.on('aborted', () => output.destroy(retryableError(new Error('下载连接中断'), 'ECONNRESET')));
        res.on('error', (error) => output.destroy(retryableError(error, error.code || 'ECONNRESET')));
        output.on('error', (error) => { req.destroy(); fail(retryableError(error, error.code)); });
        output.on('finish', () => {
          finished = true;
          if (total && received !== total) {
            output.destroy(retryableError(new Error(`下载不完整：${received}/${total}`), 'EINCOMPLETE'));
          }
        });
        output.on('close', () => {
          if (settled) return;
          if (!finished) { fail(retryableError(new Error('下载连接中断'), 'ECONNRESET')); return; }
          resolve({ received, total });
        });
        res.pipe(output);
      });
      req.setTimeout(idleTimeoutMs, () => req.destroy(retryableError(new Error('下载超时'), 'ETIMEDOUT')));
      req.on('error', (error) => fail(retryableError(error, error.code)));
    };
    go(url, 5, before);
  });
}

export async function downloadTo(url, dest, onProgress, options = {}) {
  mkdirSync(dirname(dest), { recursive: true });
  const temp = `${dest}.part`;
  const maxStalls = Math.max(1, Number(options.maxAttempts) || 8);
  const maxAttempts = Math.max(maxStalls, Number(options.maxTotalAttempts) || 40);
  const idleTimeoutMs = Number(options.idleTimeoutMs) || 45000;
  const retryDelayMs = Number.isFinite(options.retryDelayMs) ? Math.max(0, options.retryDelayMs) : 800;
  const expectedSize = Number(options.expectedSize) || 0;
  let total = expectedSize || 0;
  let stalled = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let before = existsSync(temp) ? statSync(temp).size : 0;
    if (total && before > total) { rmSync(temp, { force: true }); before = 0; }
    if (total && before === total) {
      rmSync(dest, { force: true });
      renameSync(temp, dest);
      try { onProgress?.({ received: total, total }); } catch (_) {}
      return { received: total, total };
    }
    try {
      const result = await downloadAttempt({ url, temp, before, totalHint: total, expectedSize, idleTimeoutMs, onProgress });
      if (result.total) total = result.total;
      if (total && result.received !== total) {
        throw retryableError(new Error(`下载不完整：${result.received}/${total}`), 'EINCOMPLETE');
      }
      rmSync(dest, { force: true });
      renameSync(temp, dest);
      return { received: result.received, total: result.total || result.received };
    } catch (error) {
      if (!isRetryable(error)) throw error;
      let after = existsSync(temp) ? statSync(temp).size : 0;
      if (error.reset && after > 0) { rmSync(temp, { force: true }); after = 0; }
      stalled = after > before ? 0 : stalled + 1;
      if (stalled >= maxStalls || attempt >= maxAttempts) {
        const wrapped = new Error(`${error.message}${attempt > 1 ? `（已自动尝试 ${attempt} 次）` : ''}`);
        wrapped.code = error.code; wrapped.cause = error;
        throw wrapped;
      }
      await sleep(Math.min(5000, retryDelayMs * (stalled + 1)));
    }
  }
  throw new Error('下载失败');
}

export function sha256File(path) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const input = createReadStream(path);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', () => resolve(hash.digest('hex')));
    input.on('error', reject);
  });
}

export function parseChecksum(text, filename) {
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line.trim());
    if (match && match[2].replace(/^\.\//, '') === filename) return match[1].toLowerCase();
  }
  return '';
}

export async function downloadVerifiedRelease(release, cacheDir, onProgress) {
  mkdirSync(cacheDir, { recursive: true });
  const archive = join(cacheDir, `DeepSukiQQNT-${release.tag}-Windows-x64.zip`);
  const sumsFile = join(cacheDir, `SHA256SUMS-${release.tag}.txt`);
  let sums = existsSync(sumsFile) ? readFileSync(sumsFile, 'utf8') : '';
  const cachedExpected = parseChecksum(sums, WINDOWS_ASSET);
  if (!cachedExpected) {
    sums = (await requestBuffer(release.sumsUrl, {}, 20000)).toString('utf8');
    writeFileSync(sumsFile, sums, 'utf8');
  }
  const expected = parseChecksum(sums, WINDOWS_ASSET);
  if (!expected) throw new Error(`SHA256SUMS.txt 里没有 ${WINDOWS_ASSET}`);
  if (existsSync(archive) && statSync(archive).isFile()) {
    onProgress?.({ phase: 'verify-cache', received: archive.length, total: release.zipSize || 0, percent: 100 });
    if (await sha256File(archive) === expected) return { archive, sha256: expected };
    rmSync(archive, { force: true });
  }
  onProgress?.({ phase: 'download', received: 0, total: release.zipSize || 0, percent: 0 });
  await downloadTo(release.zipUrl, archive, ({ received, total }) => {
    const size = total || release.zipSize || 0;
    onProgress?.({ phase: 'download', received, total: size, percent: size ? Math.min(100, Math.round(received / size * 100)) : null });
  }, { expectedSize: release.zipSize || 0 });
  onProgress?.({ phase: 'checksum', percent: 100 });
  const actual = await sha256File(archive);
  if (actual !== expected) {
    rmSync(archive, { force: true });
    throw new Error(`更新包 SHA-256 校验失败（期望 ${expected.slice(0, 12)}…，实际 ${actual.slice(0, 12)}…）`);
  }
  return { archive, sha256: expected };
}

export async function extractZipSafe(archive, destination) {
  const tar = process.env.SystemRoot ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar.exe';
  const listed = await execFileAsync(tar, ['-tf', archive], { maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const entries = String(listed.stdout || '').split(/\r?\n/).filter(Boolean);
  if (!entries.length || entries.length > 30000) throw new Error('更新包目录异常');
  for (const name of entries) {
    const normalized = name.replace(/\\/g, '/');
    if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized) || normalized.split('/').includes('..')) {
      throw new Error(`更新包含有不安全路径：${name}`);
    }
  }
  rmSync(destination, { recursive: true, force: true });
  mkdirSync(destination, { recursive: true });
  await execFileAsync(tar, ['-xf', archive, '-C', destination], { maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  const roots = readdirSync(destination, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(destination, entry.name, 'qqnt_onebot.exe'))
      && existsSync(join(destination, entry.name, 'run_trial.py')));
  if (roots.length !== 1) throw new Error('更新包里没有找到唯一的 DeepSukiQQNT 目录');
  return join(destination, roots[0].name);
}

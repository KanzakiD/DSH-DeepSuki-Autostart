import { spawn, execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, renameSync, readdirSync } from 'node:fs';
import { dirname, resolve, join, isAbsolute } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import net from 'node:net';
import { randomBytes } from 'node:crypto';
import { localRequest } from './local-http.js';
import { compareVersions, fetchReleases, fetchReleaseByTag, pickRelease, resolveRelease } from './release.js';
import { DeepSukiInstaller, readVersionMarker, programFilesReady } from './installer.js';
import { PluginUpdateChecker } from './plugin-update.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = resolve(HERE, '..', 'stack_runner.py');
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const FORWARD_TYPES = new Set(['http', 'ws', 'http_ws']);
const numberOr = (value, fallback) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback;
};
const positiveInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
};
const nonNegativeInt = (value, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
};

function validManagementToken(value) {
  return value.length >= 16 && value.length <= 512 && /^[\x21-\x7e]+$/.test(value);
}

export function ensureQsignManagementToken(root) {
  const file = join(root, 'data', 'webui', 'qsign-management.token');
  const existed = existsSync(file);
  let existing = '';
  try { existing = readFileSync(file, 'ascii').trim(); } catch (_) {}
  if (validManagementToken(existing)) return existing;
  mkdirSync(dirname(file), { recursive: true });
  const token = randomBytes(32).toString('base64url');
  try {
    writeFileSync(file, token, { encoding: 'ascii', flag: existed ? 'w' : 'wx', mode: 0o600 });
    return token;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const raced = readFileSync(file, 'ascii').trim();
    if (validManagementToken(raced)) return raced;
    throw error;
  }
}

export function qsignEnvironment(root, baseEnv = process.env) {
  return { ...baseEnv, DEEPSUKI_QSIGN_MANAGEMENT_TOKEN: ensureQsignManagementToken(root) };
}

function tcpOpen(port, timeout = 450, host = '127.0.0.1') {
  return new Promise((ok) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const finish = (value) => { if (settled) return; settled = true; socket.destroy(); ok(value); };
    socket.setTimeout(timeout, () => finish(false));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export class DeepSukiStack {
  constructor(config = {}, options = {}) {
    this.config = config;
    this.ctxlog = options.log || (() => {});
    this.settingsPath = options.settingsPath || join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'plugins-data', 'deepsuki-autostart', 'settings.json');
    this.dataDir = dirname(this.settingsPath);
    this.logPath = options.logPath || join(this.dataDir, 'runtime.log');
    this.installDir = config.installDir ? resolve(String(config.installDir)) : join(this.dataDir, 'deepsuki');
    this.root = config.deepsukiRoot ? resolve(String(config.deepsukiRoot)) : this.installDir;
    this._refreshPaths();
    this.ports = {
      qsign: numberOr(config.qsignPort, 18080), management: numberOr(config.managementPort, 6098),
      webui: numberOr(config.webuiPort, 6099), onebot: numberOr(config.onebotPort, 5700),
    };
    this.qsignTimeoutMs = Math.max(numberOr(config.qsignTimeoutMs, 25000), 3000);
    this.qsignInstallTimeoutMs = Math.max(numberOr(config.qsignInstallTimeoutMs, 900000), 30000);
    this.startTimeoutMs = Math.max(numberOr(config.startTimeoutMs, 30000), 3000);
    this.checkIntervalMs = Math.max(numberOr(config.checkIntervalMs, 2000), 1000);
    this.watchdogEnabled = config.watchdogEnabled !== false;
    this.watchdogMaxRetries = Math.min(nonNegativeInt(config.watchdogMaxRetries, 3), 20);
    this.watchdogCooldownMs = Math.max(positiveInt(config.watchdogCooldownMs, 5000), 1000);
    this.watchdogStableMs = Math.max(positiveInt(config.watchdogStableMs, 120000), 10000);
    this.procs = { qsign: null, stack: null };
    this.phase = 'stopped'; this.startedAt = null; this.lastCheck = null; this.lastError = null;
    this.logs = []; this._stopping = false; this._disposed = false; this._refreshing = null; this._op = Promise.resolve();
    this._ports = { qsign: false, management: false, webui: false, onebot: false };
    this.endpoints = []; this._endpointPorts = new Set(); this._qqOnline = null; this._onebotOnline = null;
    this._qqState = null; this._qqReconnecting = false; this._qrRequest = null; this._lastQrStartAt = 0; this._lastQrErrorAt = 0;
    this._secrets = []; this._onebotToken = ''; this._managementToken = ''; this._webuiPassword = '';
    this._reloadSecrets();
    this._currentVersion = null; this._checkingUpdate = false; this._lastAutoUpdateCheck = 0; this.installProgress = null;
    this.update = {
      checking: false, applying: false, currentVersion: null, latestVersion: null, latestTag: null, available: false,
      checkedAt: null, publishedAt: null, prerelease: false, notesUrl: '', downloadPercent: null, message: '', error: null,
    };
    this.watchdog = {
      enabled: this.watchdogEnabled, state: this.watchdogEnabled ? 'idle' : 'disabled', retryCount: 0,
      maxRetries: this.watchdogMaxRetries, cooldownMs: this.watchdogCooldownMs, stableMs: this.watchdogStableMs,
      nextRetryAt: null, lastRestartAt: null, lastFailure: null,
    };
    this._watchdogTimer = null; this._watchdogStableTimer = null; this._watchdogGeneration = 0;
    this._watchdogDesired = false; this._watchdogBusy = false;
    this._loadSettings();
    this.installer = new DeepSukiInstaller({ root: this.root, cacheDir: join(this.dataDir, 'cache'), log: (message) => this._log(message) });
    this._pluginUpdateChecker = new PluginUpdateChecker({ root: resolve(HERE, '..') });
  }

  _refreshPaths() {
    if (!this.root) { this.qsignPath = ''; this.qqntPath = ''; this.pythonPath = ''; return; }
    const rel = (value, fallback) => resolve(this.root, String(value || fallback));
    this.qqntPath = rel(this.config.qqntExe, 'qqnt_onebot.exe');
    this.pythonPath = this.config.pythonExe && isAbsolute(String(this.config.pythonExe)) ? String(this.config.pythonExe) : rel(this.config.pythonExe, 'python\\python.exe');
    this.qsignPath = rel(this.config.qsignExe, 'data\\webui\\qsign-app\\v0.1.4\\DeepSuki-QSign.exe');
    if (!existsSync(this.qsignPath)) {
      try {
        const base = join(this.root, 'data', 'webui', 'qsign-app');
        const dirs = readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort((a, b) => compareVersions(b, a));
        for (const dir of dirs) {
          const candidate = join(base, dir, 'DeepSuki-QSign.exe');
          if (existsSync(candidate)) { this.qsignPath = candidate; break; }
        }
      } catch (_) { /* 未安装时保留默认路径用于报错 */ }
    }
  }

  _reloadSecrets() {
    try {
      const secrets = JSON.parse(readFileSync(join(this.root, 'data', 'trial-secrets.json'), 'utf8'));
      this._secrets = Object.values(secrets).filter((v) => typeof v === 'string' && v.length >= 4);
      this._onebotToken = typeof secrets.onebot_token === 'string' ? secrets.onebot_token : '';
      this._managementToken = typeof secrets.management_token === 'string' ? secrets.management_token : '';
      this._webuiPassword = typeof secrets.webui_password === 'string' ? secrets.webui_password : '';
    } catch (_) { /* 首次启动前文件还不存在 */ }
  }

  _loadSettings() {
    let saved = {};
    try { saved = JSON.parse(readFileSync(this.settingsPath, 'utf8')); } catch (error) {
      if (error?.code !== 'ENOENT') this._log(`读取 UI 设置失败: ${error.message}`);
    }
    this.settings = saved && typeof saved === 'object' ? saved : {};
    this.autoStart = typeof this.settings.autoStart === 'boolean' ? this.settings.autoStart : this.config.autoStart !== false;
    this.autoUpdate = typeof this.settings.autoUpdate === 'boolean' ? this.settings.autoUpdate : this.config.autoUpdate === true;
    const channel = this.settings.updateChannel || this.config.updateChannel;
    this.updateChannel = channel === 'prerelease' ? 'prerelease' : 'stable';
  }

  _saveSettings(patch) {
    const next = { ...this.settings, ...patch };
    mkdirSync(dirname(this.settingsPath), { recursive: true });
    const temp = `${this.settingsPath}.${process.pid}.tmp`;
    writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
    renameSync(temp, this.settingsPath);
    this.settings = next;
  }

  _sanitize(text) {
    let out = String(text ?? '');
    for (const secret of this._secrets) out = out.split(secret).join('***');
    return out.replace(/(Bearer\s+)[^\s"']+/gi, '$1***').replace(/((?:password|passwd|token|secret|api[_-]?key)\s*[:=]\s*)[^\s,;]+/gi, '$1***');
  }

  _log(message) {
    const line = this._sanitize(message);
    this.logs.push(line); if (this.logs.length > 80) this.logs.shift();
    try { this.ctxlog('[deepsuki-autostart]', line); } catch (_) {}
    try { mkdirSync(dirname(this.logPath), { recursive: true }); appendFileSync(this.logPath, `${new Date().toISOString()} ${line}\n`, 'utf8'); } catch (_) {}
  }

  _enqueue(operation) {
    const next = this._op.then(operation, operation);
    this._op = next.catch(() => {});
    return next;
  }

  _alive(child) { return Boolean(child && child.exitCode === null && child.signalCode === null); }
  _allPorts() { return [...new Set([...Object.values(this.ports), ...this._endpointPorts])]; }
  _isFullHealthy() { const p = this._ports; return p.qsign && p.management && p.webui; }
  _missingCoreServices() {
    return [
      ['qsign', `QSign(:${this.ports.qsign})`],
      ['management', `QQNT 管理接口(:${this.ports.management})`],
      ['webui', `WebUI(:${this.ports.webui})`],
    ].filter(([key]) => !this._ports[key]).map(([, label]) => label);
  }

  _resetWatchdog(clearFailure = true) {
    this._watchdogGeneration += 1;
    if (this._watchdogTimer) { clearTimeout(this._watchdogTimer); this._watchdogTimer = null; }
    if (this._watchdogStableTimer) { clearTimeout(this._watchdogStableTimer); this._watchdogStableTimer = null; }
    this.watchdog.retryCount = 0; this.watchdog.nextRetryAt = null;
    if (clearFailure) this.watchdog.lastFailure = null;
    this.watchdog.state = this.watchdogEnabled ? 'idle' : 'disabled';
  }

  _armWatchdogStable() {
    if (this._watchdogStableTimer || this._disposed || !this.watchdogEnabled) return;
    this._watchdogStableTimer = setTimeout(() => {
      this._watchdogStableTimer = null;
      if (this._disposed || !this._watchdogDesired || this.phase !== 'running' || !this._isFullHealthy()) return;
      this.watchdog.retryCount = 0;
      if (this.watchdog.state === 'recovering') this.watchdog.state = 'healthy';
      this._log(`DeepSuki 已稳定运行 ${Math.round(this.watchdogStableMs / 1000)} 秒，自愈重试计数已重置`);
    }, this.watchdogStableMs);
    this._watchdogStableTimer.unref?.();
  }

  _scheduleWatchdogRestart(reason) {
    if (!this.watchdogEnabled || this._disposed) return;
    const text = this._sanitize(reason || '未知异常');
    this.watchdog.lastFailure = { reason: text, detectedAt: new Date().toISOString() };
    if (this.watchdog.state === 'cooldown' || this.watchdog.state === 'restarting') return;
    if (this._watchdogStableTimer) { clearTimeout(this._watchdogStableTimer); this._watchdogStableTimer = null; }
    if (this.watchdog.retryCount >= this.watchdogMaxRetries) {
      this.watchdog.state = 'exhausted'; this.watchdog.nextRetryAt = null;
      this._log(`自检发现异常：${text}；自愈重试已达上限（${this.watchdogMaxRetries} 次），停止自动重启`);
      return;
    }
    this.watchdog.retryCount += 1;
    const delay = Math.min(this.watchdogCooldownMs * (2 ** (this.watchdog.retryCount - 1)), 300000);
    this.watchdog.state = 'cooldown';
    this.watchdog.nextRetryAt = new Date(Date.now() + delay).toISOString();
    this._log(`自检发现异常：${text}；${Math.round(delay / 1000)} 秒后进行第 ${this.watchdog.retryCount}/${this.watchdogMaxRetries} 次自愈重启`);
    const generation = this._watchdogGeneration;
    this._watchdogTimer = setTimeout(() => {
      this._watchdogTimer = null;
      if (generation !== this._watchdogGeneration || this._disposed || !this.watchdogEnabled) return;
      this._watchdogRestart(generation).catch((error) => this._log(`自愈重启调度异常: ${error.message}`));
    }, delay);
    this._watchdogTimer.unref?.();
  }

  async _watchdogRestart(generation) {
    if (generation !== this._watchdogGeneration || this._disposed || !this.watchdogEnabled) return;
    this.watchdog.state = 'restarting'; this.watchdog.nextRetryAt = null; this._watchdogBusy = true;
    try {
      await this._enqueue(async () => {
        if (generation !== this._watchdogGeneration || this._disposed) return;
        this._watchdogDesired = true;
        await this._stop();
        if (generation !== this._watchdogGeneration || this._disposed) return;
        await this._start();
      });
      if (generation !== this._watchdogGeneration || this._disposed) return;
      this.watchdog.lastRestartAt = new Date().toISOString();
      if (this.phase === 'running' && this._isFullHealthy()) {
        this._watchdogDesired = true; this.watchdog.state = 'recovering';
        this._log(`第 ${this.watchdog.retryCount} 次自愈重启成功，进入稳定观察期`);
        this._armWatchdogStable();
      } else {
        this._watchdogDesired = true; this.watchdog.state = 'recovering';
        const reason = this.lastError || `自愈重启后核心服务仍未恢复：${this._missingCoreServices().join('、') || '未知原因'}`;
        this.lastError = reason;
        this._scheduleWatchdogRestart(reason);
      }
    } catch (error) {
      if (generation !== this._watchdogGeneration || this._disposed) return;
      const reason = `自愈重启失败：${error.message}`;
      this.lastError = reason; this._watchdogDesired = true; this.watchdog.state = 'recovering';
      this._log(reason);
      this._scheduleWatchdogRestart(reason);
    } finally { this._watchdogBusy = false; }
  }

  _evaluateWatchdog() {
    if (!this.watchdogEnabled) { this.watchdog.state = 'disabled'; return; }
    if (this._disposed || !this._watchdogDesired || this._watchdogBusy) return;
    const state = this.watchdog.state;
    if (state === 'cooldown' || state === 'restarting' || state === 'exhausted') return;
    if (this.phase === 'running' && this._isFullHealthy()) {
      if (this.watchdog.retryCount > 0) { this.watchdog.state = 'recovering'; this._armWatchdogStable(); }
      else this.watchdog.state = 'healthy';
      return;
    }
    if (this.phase === 'degraded') {
      const reason = this.lastError || `核心服务无响应：${this._missingCoreServices().join('、') || '未知原因'}`;
      this.lastError = reason;
      this._scheduleWatchdogRestart(reason);
    }
  }

  _capture(kind, child) {
    for (const stream of [child.stdout, child.stderr]) {
      if (!stream) continue;
      createInterface({ input: stream, crlfDelay: Infinity }).on('line', (line) => { const text = line.trim(); if (text) this._log(`[${kind}] ${text}`); });
    }
    child.on('error', (error) => {
      this._log(`${kind} 启动错误: ${error.message}`);
      if (this.procs[kind] === child) this.procs[kind] = null;
      if (!this._stopping) this.lastError = `${kind === 'qsign' ? 'QSign' : 'DeepSuki'} 启动失败: ${error.message}`;
    });
    child.on('exit', (code, signal) => {
      this._log(`${kind} 已退出 code=${code ?? 'null'} signal=${signal ?? 'null'}`);
      if (this.procs[kind] === child) this.procs[kind] = null;
      if (!this._stopping && this.phase !== 'stopped' && this.phase !== 'installing') {
        this.phase = 'degraded'; this.lastError = `${kind === 'qsign' ? 'QSign' : 'DeepSuki 启动器'}已退出（${code ?? signal ?? '未知'}）`;
      }
    });
  }

  _spawnQsign() {
    const child = spawn(this.qsignPath, [], {
      cwd: dirname(this.qsignPath), detached: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: qsignEnvironment(this.root),
    });
    this.procs.qsign = child; this._capture('qsign', child);
  }

  _spawnStack() {
    const child = spawn(this.pythonPath, [RUNNER, this.root], {
      cwd: this.root, detached: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
    });
    this.procs.stack = child; this._capture('stack', child);
  }

  _killTree(pid) {
    return new Promise((done) => {
      if (!pid) return done();
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      let settled = false; const finish = () => { if (!settled) { settled = true; done(); } };
      killer.once('error', () => { try { process.kill(pid); } catch (_) {} finish(); });
      killer.once('exit', finish);
    });
  }

  async _terminate(kind) {
    const child = this.procs[kind]; if (!child) return;
    if (this._alive(child) && child.pid) await this._killTree(child.pid);
    for (let i = 0; i < 20 && this._alive(child); i++) await sleep(100);
    if (this.procs[kind] === child) this.procs[kind] = null;
  }

  _findOwnedPids() {
    if (process.platform !== 'win32' || !this.root) return Promise.resolve([]);
    const ports = this._allPorts().join(','); const escapedRoot = this.root.replace(/'/g, "''");
    const script = [
      "$ErrorActionPreference='SilentlyContinue'", `$ports=@(${ports})`,
      "$ids=@(Get-NetTCPConnection -State Listen | Where-Object { $ports -contains $_.LocalPort } | Select-Object -ExpandProperty OwningProcess -Unique)", '$rows=@()',
      `foreach($id in $ids){ $p=Get-CimInstance Win32_Process -Filter "ProcessId=$id"; if($p){ $path=[string]$p.ExecutablePath; $cmd=[string]$p.CommandLine; if($path.StartsWith('${escapedRoot}',[StringComparison]::OrdinalIgnoreCase) -or $cmd.IndexOf('${escapedRoot}',[StringComparison]::OrdinalIgnoreCase) -ge 0){ $rows += [pscustomobject]@{pid=[int]$p.ProcessId;name=$p.Name} } } }`,
      '$rows | ConvertTo-Json -Compress',
    ].join('\n');
    return new Promise((done) => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout: 8000, windowsHide: true }, (error, stdout) => {
        if (error) { this._log(`检查残留进程失败: ${error.message}`); return done([]); }
        try { const parsed = JSON.parse(String(stdout).trim() || '[]'); done((Array.isArray(parsed) ? parsed : [parsed]).map((row) => Number(row.pid)).filter(Boolean)); } catch (_) { done([]); }
      });
    });
  }

  async _killLeftovers() {
    for (const pid of await this._findOwnedPids()) { this._log(`清理 DeepSuki 残留进程 PID=${pid}`); await this._killTree(pid); }
  }

  async _waitClosed(timeout = 6000) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      const values = await Promise.all(this._allPorts().map((port) => tcpOpen(port)));
      if (!values.some(Boolean)) return true;
      await sleep(200);
    }
    return false;
  }

  async _cleanup() {
    this._stopping = true;
    try { await this._terminate('stack'); await this._terminate('qsign'); await this._killLeftovers(); await this._waitClosed(); }
    finally { this._stopping = false; }
  }

  async _waitFor(predicate, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) { if (await predicate()) return true; await sleep(250); }
    return false;
  }

  async _ensureProgram() {
    if (programFilesReady(this.root)) return false;
    if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('自动安装目前只支持 Windows x64');
    this.phase = 'installing';
    this.installProgress = { step: 'package', phase: 'resolving', percent: null, message: '正在获取官方发布信息…' };
    this._log(`未找到完整 DeepSuki，开始自动安装官方 Windows x64 一键包（${this.updateChannel === 'prerelease' ? '预发布通道' : '稳定版通道'}）`);
    try {
      const release = await resolveRelease(this.updateChannel);
      this.installProgress = { step: 'package', release: release.tag, phase: 'download', percent: 0, message: `正在下载 ${release.tag}…` };
      const result = await this.installer.downloadAndInstall(release, (progress) => {
        this.installProgress = { step: 'package', release: release.tag, ...progress, message: progress.phase === 'extract' ? '校验通过，正在解压…' : '正在下载并校验官方包…' };
        if (progress.phase === 'extract') this._log(`更新包已通过 SHA-256 校验，正在解压 ${release.tag}`);
      });
      this._currentVersion = release.version; this._refreshPaths(); this.installProgress = null;
      this._log(`DeepSuki ${release.tag} 已安装到 ${this.root}${result.backupDir ? `，旧版备份: ${result.backupDir}` : ''}`);
      return true;
    } catch (error) {
      this.installProgress = { step: 'package', phase: 'failed', message: error.message };
      throw new Error(`自动安装 DeepSuki 失败: ${error.message}`);
    }
  }

  async _installQsignViaWebui() {
    this._log('QSign 尚未安装，改由官方 WebUI 自动部署（首次会下载 QSign 和官方 QQ 运行时）');
    this.installProgress = { step: 'qsign', phase: 'login', message: '正在登录本机 WebUI 调用官方签名安装器…' };
    this._reloadSecrets();
    if (!this._webuiPassword) throw new Error('未找到 WebUI 管理员密码，无法调用官方 QSign 安装器');
    const login = await localRequest({ port: this.ports.webui, path: '/api/login', method: 'POST', body: { password: this._webuiPassword }, timeout: 5000 });
    if (login.status !== 200 || !login.json?.csrf) throw new Error(`登录本机 WebUI 失败（HTTP ${login.status}）`);
    const cookie = (login.headers['set-cookie'] || []).map((value) => value.split(';')[0]).join('; ');
    const headers = { Cookie: cookie, 'X-CSRF-Token': login.json.csrf };
    const begin = await localRequest({ port: this.ports.webui, path: '/api/qsign/install', method: 'POST', headers, body: {}, timeout: 5000 });
    if (begin.status >= 400) throw new Error(`官方 QSign 安装器拒绝启动（HTTP ${begin.status}）`);
    const deadline = Date.now() + this.qsignInstallTimeoutMs; let snapshot = begin.json || {}; let lastKey = '';
    while (Date.now() < deadline) {
      const key = `${snapshot.state}:${snapshot.phase}:${snapshot.message || ''}`;
      if (key !== lastKey) { lastKey = key; this._log(`[官方安装器] ${snapshot.message || snapshot.phase || snapshot.state || '处理中'}`); }
      const total = Number(snapshot.total_bytes) || 0; const received = Number(snapshot.downloaded_bytes) || 0;
      this.installProgress = {
        step: 'qsign', phase: snapshot.phase || snapshot.state || 'installing', state: snapshot.state || '',
        percent: total ? Math.min(100, Math.round(received / total * 100)) : null, received, total,
        message: snapshot.message || '正在通过官方 WebUI 部署 QSign…', source: snapshot.source || '',
      };
      if (snapshot.state === 'failed') throw new Error(snapshot.message || '官方 QSign 安装器报告失败');
      if (snapshot.state === 'ready' && await tcpOpen(this.ports.qsign)) {
        this._refreshPaths(); this.installProgress = null; this._log('官方 WebUI 已完成 QSign 部署，签名端口已就绪'); return;
      }
      await sleep(1000);
      const poll = await localRequest({ port: this.ports.webui, path: '/api/qsign/install', headers: { Cookie: cookie }, timeout: 5000 });
      if (poll.status === 200 && poll.json) snapshot = poll.json;
    }
    throw new Error(`等待官方 QSign 部署超时（${Math.round(this.qsignInstallTimeoutMs / 1000)}s）`);
  }

  async _start() {
    if (this._disposed) throw new Error('插件正在卸载，无法启动');
    await this.refresh();
    if (this._isFullHealthy() && existsSync(this.qsignPath)) return { ok: true, message: 'DeepSuki 整套已经在运行' };
    this.lastError = null; this.phase = 'starting'; this.startedAt = new Date().toISOString();
    try {
      await this._ensureProgram();
      await this.refresh();
      for (const [label, file] of [['QQNT', this.qqntPath], ['Python', this.pythonPath], ['启动包装器', RUNNER]]) {
        if (!file || !existsSync(file)) throw new Error(`${label} 不存在: ${file || '(未配置安装目录)'}`);
      }
      this.phase = 'starting';
      this._log('正在拉起整套 DeepSuki（QSign → QQNT + WebUI）');
      await this._cleanup();
      const qsignInstalled = existsSync(this.qsignPath);
      if (qsignInstalled) {
        this._spawnQsign();
        const qsignReady = await this._waitFor(async () => this._alive(this.procs.qsign) && await tcpOpen(this.ports.qsign), this.qsignTimeoutMs);
        if (!qsignReady || !this._alive(this.procs.qsign)) throw new Error(this.lastError || `QSign 在 ${this.qsignTimeoutMs}ms 内未就绪`);
        this._log(`QSign 已就绪 :${this.ports.qsign}，正在启动 QQNT 与 WebUI`);
      }
      const firstRun = !existsSync(join(this.root, 'data', 'trial-secrets.json'));
      this._spawnStack();
      const startupTimeout = firstRun ? Math.max(this.startTimeoutMs, 180000) : this.startTimeoutMs;
      const fullReady = await this._waitFor(async () => {
        if (!this._alive(this.procs.stack)) return true;
        return (await Promise.all([this.ports.management, this.ports.webui].map((port) => tcpOpen(port)))).every(Boolean);
      }, startupTimeout);
      await sleep(350);
      if (!this._alive(this.procs.stack)) throw new Error(this.lastError || 'DeepSuki 启动器提前退出');
      if (!fullReady) throw new Error(`QQNT / WebUI 在 ${startupTimeout}ms 内未就绪`);
      if (!qsignInstalled) await this._installQsignViaWebui();
      this._refreshPaths(); this.phase = 'running';
      this._log(`DeepSuki 整套已启动（QSign PID ${this.procs.qsign?.pid ?? '由官方 WebUI 托管'}，启动器 PID ${this.procs.stack?.pid ?? '?'}）`);
      await this.refresh();
      this.checkUpdate().catch(() => {});
      return { ok: true, message: 'DeepSuki 整套已启动' };
    } catch (error) {
      this.lastError = error.message; this.installProgress = null; this._log(`整套启动失败: ${error.message}`);
      await this._cleanup(); this.phase = 'error'; await this.refresh(); throw error;
    }
  }

  async _stop() {
    this._log('正在停止整套 DeepSuki'); this.phase = 'stopping'; await this._cleanup();
    const left = await this._findOwnedPids();
    this.phase = 'stopped'; this.startedAt = null; this.lastError = null; await this.refresh();
    if (left.length) this.lastError = `仍有进程占用 DeepSuki 端口: PID ${left.join(', ')}`;
    else this._log('DeepSuki 已全部停止');
    return { ok: true, message: 'DeepSuki 已全部停止' };
  }

  start() {
    this._resetWatchdog(); this._watchdogDesired = false;
    return this._enqueue(async () => { const result = await this._start(); this._watchdogDesired = true; return result; });
  }

  stop() {
    this._resetWatchdog(); this._watchdogDesired = false;
    return this._enqueue(() => this._stop());
  }

  restart() {
    this._resetWatchdog(); this._watchdogDesired = false;
    return this._enqueue(async () => { await this._stop(); const result = await this._start(); this._watchdogDesired = true; return result; });
  }

  setAutoStart(enabled) {
    return this._enqueue(async () => {
      const next = Boolean(enabled); const previous = this.autoStart;
      try { this._saveSettings({ autoStart: next }); this.autoStart = next; this._log(`随 DSH 自动启动已${next ? '开启' : '关闭'}`); return { ok: true, message: next ? '已开启：以后 DSH 启动时会自动拉起整套' : '已关闭：以后 DSH 启动时不再自动拉起（手动启动不受影响）' }; }
      catch (error) { this.autoStart = previous; throw new Error(`保存自启动开关失败: ${error.message}`); }
    });
  }

  setAutoUpdate(enabled) {
    return this._enqueue(async () => {
      const next = Boolean(enabled); this._saveSettings({ autoUpdate: next }); this.autoUpdate = next;
      this._log(`自动更新已${next ? '开启' : '关闭'}`);
      if (next) { this._lastAutoUpdateCheck = Date.now(); this._autoUpdateTick().catch((error) => this._log(`自动更新失败: ${error.message}`)); }
      return { ok: true, message: next ? '已开启自动更新：发现所选通道的新版本会校验、备份并自动更新' : '已关闭自动更新：仍可手动检查和更新' };
    });
  }

  setUpdateChannel(channel) {
    return this._enqueue(async () => {
      if (!['stable', 'prerelease'].includes(channel)) throw new Error('更新通道只能是 stable 或 prerelease');
      this._saveSettings({ updateChannel: channel }); this.updateChannel = channel;
      this.update.latestVersion = null; this.update.latestTag = null; this.update.available = false; this.update.checkedAt = null; this.update.error = null;
      this._log(`更新通道已切换为${channel === 'prerelease' ? '预发布' : '稳定版'}`);
      try { await this.checkUpdate(); } catch (error) { this._log(`切换通道后检查更新失败: ${error.message}`); }
      return { ok: true, message: channel === 'prerelease' ? '已切换为预发布通道（含 rc / prerelease）' : '已切换为稳定版通道' };
    });
  }

  async _detectVersion() {
    const marker = readVersionMarker(this.root);
    if (marker) { this._currentVersion = marker.version; return marker.version; }
    if (this._ports.management && this._managementToken) {
      try {
        const res = await localRequest({ port: this.ports.management, path: '/management/capabilities', token: this._managementToken, timeout: 1500 });
        const version = res.status === 200 && res.json?.retcode === 0 ? res.json.data?.app_version : null;
        if (typeof version === 'string' && version) { this._currentVersion = version; return version; }
      } catch (_) {}
    }
    return this._currentVersion;
  }

  async checkUpdate() {
    if (this._checkingUpdate) return { ...this.update, autoUpdate: this.autoUpdate, channel: this.updateChannel };
    this._checkingUpdate = true; this.update.checking = true; this.update.error = null;
    try {
      await this.refresh();
      const current = await this._detectVersion();
      const release = pickRelease(await fetchReleases(), this.updateChannel);
      if (!release) throw new Error('没有找到适用于 Windows x64 的发布包');
      const available = Boolean(current && compareVersions(release.version, current) > 0);
      Object.assign(this.update, {
        currentVersion: current || null, latestVersion: release.version, latestTag: release.tag, available,
        checkedAt: new Date().toISOString(), publishedAt: release.publishedAt || null, prerelease: release.prerelease,
        notesUrl: release.notesUrl || '', downloadPercent: null,
      });
      if (!current) this._log(`发现最新版本 ${release.tag}，但暂时无法读取本地版本`);
      return { ...this.update, autoUpdate: this.autoUpdate, channel: this.updateChannel };
    } catch (error) {
      this.update.error = error.message; this.update.checkedAt = new Date().toISOString(); this._log(`检查更新失败: ${error.message}`); throw error;
    } finally { this._checkingUpdate = false; this.update.checking = false; }
  }

  async checkPluginUpdate() {
    try {
      const info = await this._pluginUpdateChecker.check();
      if (info.available) this._log(`插件仓库有新提交 ${info.latestShort}（本地 ${info.currentShort}）`);
      return info;
    } catch (error) {
      this._log(`检查插件更新失败: ${error.message}`);
      throw error;
    }
  }

  applyUpdate(options = {}) {
    const watchdogWasDesired = this._watchdogDesired;
    this._resetWatchdog(); this._watchdogDesired = false;
    return this._enqueue(async () => {
      if (this.update.applying) {
        if (watchdogWasDesired) { this._watchdogDesired = true; this._evaluateWatchdog(); }
        throw new Error('更新正在进行');
      }
      if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('自动更新目前只支持 Windows x64');
      this.update.applying = true; this.update.error = null;
      let prepared = null; let stopped = false; let installResult = null; let current = null;
      try {
        await this.refresh();
        current = await this._detectVersion();
        let release;
        if (options.tag) {
          release = await fetchReleaseByTag(String(options.tag));
          if (!release) throw new Error(`找不到发布 ${options.tag} 的 Windows x64 包`);
        } else {
          release = pickRelease(await fetchReleases(), this.updateChannel);
          if (!release) throw new Error('没有找到可用的发布包');
        }
        if (!options.force && current && compareVersions(release.version, current) <= 0) {
          this.update.message = `当前 ${current} 已是最新版本`; return { ok: true, message: this.update.message };
        }
        this.update.message = `正在下载并校验 ${release.tag}…`; this.update.latestVersion = release.version; this.update.latestTag = release.tag; this.update.available = true;
        this._log(`开始更新 DeepSuki：${current || '未知'} → ${release.tag}`);
        prepared = await this.installer.prepare(release, (progress) => {
          this.installProgress = { step: 'update', release: release.tag, ...progress, message: progress.phase === 'download' ? `正在下载 ${release.tag}…` : '正在校验 / 解压更新包…' };
          this.update.downloadPercent = progress.percent ?? null; this.update.message = this.installProgress.message;
        });
        this._log('更新包 SHA-256 校验通过，正在停止旧版本');
        await this._stop(); stopped = true; this.phase = 'installing'; this.update.message = '正在备份旧版并替换程序文件…';
        installResult = await this.installer.installPrepared(prepared);
        this._log(`DeepSuki ${release.tag} 安装完成，旧版备份: ${installResult.backupDir}`);
        this._currentVersion = release.version; this._refreshPaths();
        Object.assign(this.update, { currentVersion: release.version, latestVersion: release.version, available: false, downloadPercent: null, message: '更新完成，正在重新拉起整套…' });
        await this._start();
        this._watchdogDesired = true;
        this.update.message = `已更新到 ${release.tag} 并重新启动`;
        return { ok: true, message: `DeepSuki 已更新到 ${release.tag}，旧版备份在 ${installResult.backupDir}` };
      } catch (error) {
        this.update.message = ''; this.update.downloadPercent = null;
        const failure = await this._recoverUpdateFailure(error, { stopped, installResult, current });
        this.update.error = failure; this._log(`更新失败: ${failure}`);
        throw new Error(`更新失败: ${failure}`);
      } finally {
        if (!stopped && watchdogWasDesired) { this._watchdogDesired = true; this._evaluateWatchdog(); }
        if (prepared) this.installer.cleanup(prepared); this.installProgress = null; this.update.applying = false;
      }
    });
  }

  async _recoverUpdateFailure(error, { stopped, installResult, current }) {
    let failure = error.message;
    if (!stopped) return failure;
    let restored = false;
    if (installResult?.backupDir) {
      try {
        this._log(`新版本启动失败，正在回滚旧版本：${error.message}`);
        this.installer.restoreBackup(installResult.backupDir);
        this._currentVersion = current || null; this._refreshPaths();
        this.update.currentVersion = current || null; this.update.available = true;
        restored = true;
      } catch (rollbackError) {
        failure = `${error.message}；回滚旧版本文件失败：${rollbackError.message}`;
        this._log(`回滚旧版本文件失败: ${rollbackError.message}`);
      }
    }
    if (!installResult?.backupDir || restored) {
      try {
        this._log(restored ? '正在重新拉起回滚后的旧版本' : '更新失败，正在尝试重新拉起旧版本');
        await this._start(); this._watchdogDesired = true;
        if (restored) {
          failure = `${error.message}；已回滚到 ${current || '旧版本'} 并恢复运行`;
          this._log(`已回滚并恢复 DeepSuki ${current || '旧版本'}`);
        }
      } catch (restartError) {
        failure = `${failure}；旧版本恢复启动失败：${restartError.message}`;
        this._log(`旧版本恢复启动失败: ${restartError.message}`);
      }
    }
    return failure;
  }

  async _autoUpdateTick() {
    if (this._disposed || !this.autoUpdate) return;
    if (Date.now() - this._lastAutoUpdateCheck < 30 * 60 * 1000) return;
    this._lastAutoUpdateCheck = Date.now();
    try {
      const info = await this.checkUpdate();
      if (info.available && this.autoUpdate && !info.applying) { this._log(`自动更新：发现 ${info.latestTag}，开始更新`); await this.applyUpdate(); }
    } catch (error) { this._log(`自动更新检查失败: ${error.message}`); }
  }

  async _probeManagementStatus() {
    if (!this._managementToken) return null;
    try {
      const res = await localRequest({ port: this.ports.management, path: '/management/status', token: this._managementToken, timeout: 1200 });
      if (res.status !== 200 || res.json?.retcode !== 0 || typeof res.json.data?.online !== 'boolean') return null;
      const data = res.json.data;
      return {
        online: data.online,
        state: typeof data.state === 'string' && data.state ? data.state : (data.online ? 'online' : 'unknown'),
        reconnecting: data.reconnecting === true,
      };
    } catch (_) { return null; }
  }

  async _requestQrLogin() {
    if (this._qrRequest) return this._qrRequest;
    const request = (async () => {
      try {
        const res = await localRequest({
          port: this.ports.management, path: '/management/login/start', method: 'POST',
          token: this._managementToken, body: {}, timeout: 2500,
        });
        if (res.status === 200 && res.json?.retcode === 0) {
          this._qqState = 'waiting_for_scan'; this._qqReconnecting = false; this._lastQrStartAt = Date.now();
          this._log('QQ 等待扫码登录，已请求登录二维码');
          return true;
        }
        if (Date.now() - this._lastQrErrorAt > 30000) {
          this._lastQrErrorAt = Date.now();
          this._log(`请求 QQ 登录二维码失败: ${res.json?.message || `HTTP ${res.status}`}`);
        }
      } catch (error) {
        if (Date.now() - this._lastQrErrorAt > 30000) {
          this._lastQrErrorAt = Date.now(); this._log(`请求 QQ 登录二维码失败: ${error.message}`);
        }
      }
      return false;
    })();
    this._qrRequest = request;
    try { return await request; } finally { if (this._qrRequest === request) this._qrRequest = null; }
  }

  async getLoginQr() {
    if (!this._managementToken) return null;
    try {
      const res = await localRequest({
        port: this.ports.management, path: '/management/qr', token: this._managementToken, timeout: 2500, maxBytes: 4 * 1024 * 1024,
      });
      const encoded = res.status === 200 && res.json?.retcode === 0 ? res.json.data?.png_base64 : null;
      if (typeof encoded !== 'string' || !encoded) return null;
      const png = Buffer.from(encoded, 'base64');
      return png.length ? png : null;
    } catch (_) { return null; }
  }

  retryLogin() {
    return this._enqueue(async () => {
      await this.refresh();
      if (this._qqOnline === true) return { ok: true, message: 'QQ 已登录，无需重新扫码' };
      if (['waiting_for_scan', 'waiting_for_confirmation'].includes(this._qqState)) {
        return { ok: true, message: '登录二维码已准备好，请用手机 QQ 扫码' };
      }
      if (!await this._requestQrLogin()) throw new Error('获取二维码失败，请确认 QQNT、WebUI 与签名服务正在运行');
      await this.refresh();
      return { ok: true, message: '已重新获取登录二维码' };
    });
  }

  async openWebuiSession(hostname = '127.0.0.1') {
    this._reloadSecrets();
    if (!this._webuiPassword) throw new Error('未找到 WebUI 管理员密码，请先启动一次 DeepSuki');
    let login;
    try {
      login = await localRequest({
        port: this.ports.webui, path: '/api/login', method: 'POST', body: { password: this._webuiPassword }, timeout: 4000,
      });
    } catch (error) {
      if (error?.code === 'ECONNREFUSED') throw new Error('DeepSuki WebUI 尚未运行，请先整套启动');
      throw error;
    }
    if (login.status !== 200 || !login.json?.csrf) {
      throw new Error(`自动登录 WebUI 失败：${login.json?.error || login.json?.message || `HTTP ${login.status}`}`);
    }
    const cookies = (login.headers['set-cookie'] || []).filter((value) => /^ds_session=/i.test(String(value)));
    if (!cookies.length) throw new Error('WebUI 登录成功，但没有返回登录会话');
    const host = hostname === 'localhost' ? 'localhost' : '127.0.0.1';
    return { location: `http://${host}:${this.ports.webui}/`, cookies };
  }

  async _fetchEndpoints() {
    if (!this._managementToken) return;
    try {
      const res = await localRequest({ port: this.ports.management, path: '/management/config', token: this._managementToken, timeout: 1200 });
      if (res.status !== 200 || res.json?.retcode !== 0 || !Array.isArray(res.json.data?.endpoints)) return;
      const list = [];
      for (const [index, ep] of res.json.data.endpoints.entries()) {
        const type = String(ep.type || 'unknown'); const enabled = ep.enabled !== false;
        const name = String(ep.name || `服务 ${index + 1}`); const host = typeof ep.host === 'string' ? ep.host : '';
        const port = Number.isInteger(ep.port) ? ep.port : null;
        let remote = '';
        if (typeof ep.url === 'string' && ep.url) { try { const u = new URL(ep.url); remote = `${u.protocol}//${u.host}${u.pathname}`; } catch (_) {} }
        let running = null;
        if (enabled && port && FORWARD_TYPES.has(type)) {
          const target = !host || host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
          running = await tcpOpen(port, 450, target);
        }
        list.push({ key: `${index}:${type}:${name}`, name, type, enabled, host, port, remote, running });
      }
      this.endpoints = list;
      this._endpointPorts = new Set(list.filter((ep) => FORWARD_TYPES.has(ep.type) && ep.port).map((ep) => ep.port));
    } catch (_) { this.endpoints = this.endpoints.map((ep) => ({ ...ep, running: false })); }
  }

  async refresh() {
    if (this._refreshing) return this._refreshing;
    this._refreshing = (async () => {
      this._reloadSecrets();
      const [qsign, management, webui, onebot] = await Promise.all(Object.values(this.ports).map((port) => tcpOpen(port)));
      this._ports = { qsign, management, webui, onebot };
      const login = management ? await this._probeManagementStatus() : null;
      this._qqOnline = login ? login.online : null;
      this._qqState = login ? login.state : null;
      this._qqReconnecting = login ? login.reconnecting : false;
      if (management) await this._fetchEndpoints();
      else this.endpoints = this.endpoints.map((ep) => ({ ...ep, running: false }));
      this.lastCheck = new Date().toISOString();
      if (!['starting', 'installing', 'stopping'].includes(this.phase)) {
        if (this._isFullHealthy()) {
          this.phase = 'running';
        } else {
          const hadRunning = this.phase === 'running' || this.phase === 'degraded';
          const leftover = this.phase === 'stopped' && [qsign, management, webui, onebot].some(Boolean);
          if (hadRunning || leftover) this.phase = 'degraded';
          if (hadRunning && !this.lastError) this.lastError = `核心服务无响应：${this._missingCoreServices().join('、') || '未知服务'}`;
        }
      }
      if (management && login && !login.online && login.state === 'idle' && this.phase === 'running' && !this._disposed) {
        if (Date.now() - this._lastQrStartAt >= 5000) await this._requestQrLogin();
      }
      return this.status();
    })();
    try { return await this._refreshing; } finally { this._refreshing = null; }
  }

  status() {
    const p = this._ports;
    return {
      phase: this.phase, autoStart: this.autoStart, startedAt: this.startedAt, lastCheck: this.lastCheck, lastError: this.lastError,
      ports: { ...this.ports }, install: this.installProgress ? { ...this.installProgress } : null,
      update: { ...this.update, autoUpdate: this.autoUpdate, channel: this.updateChannel, currentVersion: this._currentVersion },
      pluginUpdate: this._pluginUpdateChecker.snapshot(),
      watchdog: { ...this.watchdog, lastFailure: this.watchdog.lastFailure ? { ...this.watchdog.lastFailure } : null },
      services: {
        qsign: { running: p.qsign, managed: this._alive(this.procs.qsign), pid: this.procs.qsign?.pid ?? null },
        qqnt: { running: p.management || p.webui, online: this._qqOnline === true, pid: null },
        webui: { running: p.webui },
      },
      login: { state: this._qqState || 'unknown', reconnecting: this._qqReconnecting === true },
      endpoints: this.endpoints.map((ep) => ({ ...ep })),
      logs: this.logs.slice(-14),
    };
  }

  startWatch() {
    this._watch = setInterval(async () => {
      if (this._disposed) return;
      try { await this.refresh(); this._evaluateWatchdog(); }
      catch (error) { this._log(`状态自检失败: ${error.message}`); }
    }, this.checkIntervalMs);
    this._watch.unref?.();
    this._initialUpdateTimer = setTimeout(() => { if (!this._disposed) { if (this.autoUpdate) this._autoUpdateTick().catch((error) => this._log(`自动更新失败: ${error.message}`)); else this.checkUpdate().catch(() => {}); } }, 1500);
    this._initialUpdateTimer.unref?.();
    this._updateWatch = setInterval(() => { this._autoUpdateTick().catch((error) => this._log(`自动更新失败: ${error.message}`)); }, 30 * 60 * 1000);
    this._updateWatch.unref?.();
    this._initialPluginUpdateTimer = setTimeout(() => { if (!this._disposed) this.checkPluginUpdate().catch(() => {}); }, 2500);
    this._initialPluginUpdateTimer.unref?.();
    this._pluginUpdateWatch = setInterval(() => { if (!this._disposed) this.checkPluginUpdate().catch(() => {}); }, 6 * 60 * 60 * 1000);
    this._pluginUpdateWatch.unref?.();
    this.refresh().catch(() => {});
    if (this.autoStart) this.start().catch((error) => this._log(`自动启动失败: ${error.message}`));
  }

  async dispose() {
    this._disposed = true;
    this._resetWatchdog(); this._watchdogDesired = false;
    if (this._watch) clearInterval(this._watch);
    if (this._initialUpdateTimer) clearTimeout(this._initialUpdateTimer);
    if (this._updateWatch) clearInterval(this._updateWatch);
    if (this._initialPluginUpdateTimer) clearTimeout(this._initialPluginUpdateTimer);
    if (this._pluginUpdateWatch) clearInterval(this._pluginUpdateWatch);
    return this._enqueue(async () => { try { await this._cleanup(); } catch (error) { this._log(`卸载清理失败: ${error.message}`); } this.phase = 'stopped'; });
  }
}

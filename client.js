window.__ModuleLoader__.load({
  id: '@local/dsh-deepsuki-autostart',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;
    const NS = 'deepsukiAutostart';
    const API = '/nyako-deepsuki-v2/api';
    const PANEL_ID = 'deepsuki';
    const DESKTOP_LAUNCH = typeof window !== 'undefined' && Boolean(window.location?.protocol) && !/^https?:$/.test(window.location.protocol);

    const ZH = {
      section: 'DeepSuki 启动器', title: 'DeepSuki 启动器', subtitle: '整套管理 QSign、QQNT、WebUI 和 OneBot 服务；首次启动可自动下载官方包',
      autoStart: '随 DSH 启动自动拉起整套', start: '整套启动', restart: '全部重启', stop: '全部停止', refresh: '刷新',
      phase_stopped: '已停止', phase_starting: '启动中', phase_running: '运行中', phase_degraded: '部分运行 / 异常',
      phase_stopping: '停止中', phase_error: '启动失败', phase_installing: '安装 / 更新中', waitingLogin: '整套已就绪，QQ 等待登录',
      services: '服务状态', servicesHint: '实时同步 DeepSuki WebUI 里的端点，删除后这里会自动消失', qsign: 'QSign 签名服务',
      qqnt: 'QQNT 核心', webui: 'WebUI 控制台', normal: '正常', notRunning: '未运行', online: 'QQ 已登录', loginPending: '等待登录 / 扫码',
      loginTitle: 'QQ 扫码登录', loginOpen: '打开 WebUI 控制台', loginOpenHint: '在新标签页打开 DeepSuki WebUI 并自动登录',
      loginHint: '用手机 QQ 扫描下方二维码，并在手机上确认登录', loginWaitingConfirm: '已扫码，请在手机 QQ 上确认登录',
      loginConfirmed: '已确认，正在完成登录…', loginAuthenticated: '身份验证通过，正在同步登录状态…', loginReady: 'QQ 已登录，会话在线',
      loginIdle: '正在请求登录二维码，马上就好…', loginExpired: '二维码已过期，点击刷新重新获取',
      loginFailed: '获取登录二维码失败，请确认签名服务正常后重试', loginCancelled: '已取消扫码登录，可重新获取二维码',
      loginUnknown: '暂时无法读取登录状态，稍后会自动重试', loginStopped: '启动整套后，如需要登录会在这里显示二维码',
      loginStarting: 'DeepSuki 启动中，就绪后会在这里显示二维码', loginUnavailable: '核心服务异常，恢复后会在这里显示登录二维码',
      loginRequesting: '正在获取二维码…', loginRetry: '刷新二维码', loginRefresh: '重新获取二维码', loginScanning: '等待手机 QQ 扫码',
      qrAlt: 'QQ 登录二维码', qrHint: '二维码只在本机显示；如已过期，点击刷新重新获取',
      colService: '服务', colStatus: '状态', colDetail: '详情',
      notListening: '未监听', configured: '已配置', disabled: '已禁用', noEndpoints: '暂无已启用的 OneBot 端点（在 DeepSuki WebUI 添加后会自动出现在这里）',
      lastCheck: '上次检查', logs: '最近事件', noLogs: '暂无事件', autoOn: '已开启：下次 DSH 启动时自动拉起整套',
      autoOff: '已关闭：下次 DSH 启动不再自动拉起，仍可手动启动', httpError: '请求失败', refreshed: '状态已刷新', startedAt: '本次启动',
      update: '版本与更新', currentVersion: '当前版本', latestVersion: '最新版本', channel: '更新通道', stable: '稳定版', prerelease: '预发布',
      autoUpdate: '自动更新', autoUpdateHint: '每 30 分钟检查一次；发现新版本会先校验 SHA-256，再停止、备份旧版并重启', checkUpdate: '检查更新',
      updateNow: '更新到', upToDate: '已是最新版本', checking: '检查中…', updating: '正在更新…', notChecked: '尚未检查', published: '发布于',
      autoUpdateOn: '已开启自动更新', autoUpdateOff: '已关闭自动更新，仍可手动检查', installPackage: '正在准备 DeepSuki 官方包',
      installQsign: '正在部署 QSign 与官方 QQ 运行时', installUpdate: '正在更新 DeepSuki', installingHint: '首次部署或更新可能下载较多文件，请稍候…',
      step_package: '官方包', step_qsign: 'QSign', step_update: '更新', managedByWebui: '由官方 WebUI 托管',
      watchdog: '自愈监控', watchdogIdle: '待机', watchdogHealthy: '正常监控中', watchdogRecovering: '自愈后观察中',
      watchdogCooldown: '等待自愈重启', watchdogRestarting: '正在自愈重启', watchdogExhausted: '重试已用尽', watchdogDisabled: '已关闭',
      watchdogRetries: '重试', watchdogNext: '下次自愈', watchdogLast: '最近自愈', abnormalReason: '异常原因', recentAbnormal: '最近异常', recovered: '已恢复',
      pluginUpdate: '插件自身更新', pluginHint: '检查 GitHub 仓库 KanzakiD/DSH-DeepSuki-Autostart 的 main 分支最新提交',
      pluginCurrent: '本地版本', pluginLatest: '仓库最新', pluginCheck: '检查插件更新', pluginAvailable: '有新提交', pluginUpToDate: '已是最新', pluginIncomparable: '无法比较', pluginNoLocalGit: '本地没有 Git 提交记录，只能显示仓库最新提交', pluginOpenRepo: '打开仓库',
    };
    const EN = {
      section: 'DeepSuki Launcher', title: 'DeepSuki Launcher', subtitle: 'Manage QSign, QQNT, WebUI and OneBot services as one stack; first run can install the official package',
      autoStart: 'Start the full stack with DSH', start: 'Start stack', restart: 'Restart all', stop: 'Stop all', refresh: 'Refresh',
      phase_stopped: 'Stopped', phase_starting: 'Starting', phase_running: 'Running', phase_degraded: 'Partial / degraded',
      phase_stopping: 'Stopping', phase_error: 'Start failed', phase_installing: 'Installing / updating', waitingLogin: 'Stack is up; QQ is waiting for login',
      services: 'Services', servicesHint: 'Synced live from DeepSuki WebUI; deleted endpoints disappear here automatically', qsign: 'QSign signer',
      qqnt: 'QQNT core', webui: 'WebUI console', normal: 'Healthy', notRunning: 'Stopped', online: 'QQ logged in', loginPending: 'Waiting for login / QR',
      loginTitle: 'QQ QR login', loginOpen: 'Open WebUI console', loginOpenHint: 'Open DeepSuki WebUI in a new tab and sign in automatically',
      loginHint: 'Scan the QR code below with mobile QQ, then confirm the login on your phone', loginWaitingConfirm: 'Code scanned; confirm the login on mobile QQ',
      loginConfirmed: 'Confirmed; finishing login…', loginAuthenticated: 'Authenticated; syncing login state…', loginReady: 'QQ is logged in and the session is online',
      loginIdle: 'Requesting a login QR code…', loginExpired: 'The QR code expired; refresh to get a new one',
      loginFailed: 'Could not get a login QR code; check the signer and try again', loginCancelled: 'QR login was cancelled; request a new code',
      loginUnknown: 'Login state is temporarily unavailable; retrying automatically', loginStopped: 'Start the stack and the login QR code will appear here when needed',
      loginStarting: 'DeepSuki is starting; the login QR code will appear here when ready', loginUnavailable: 'A core service is unhealthy; the login QR code will return after recovery',
      loginRequesting: 'Requesting QR code…', loginRetry: 'Refresh QR code', loginRefresh: 'Get a new QR code', loginScanning: 'Waiting for mobile QQ to scan',
      qrAlt: 'QQ login QR code', qrHint: 'The QR code is shown locally only; refresh it here if it expires',
      colService: 'Service', colStatus: 'Status', colDetail: 'Details',
      notListening: 'Not listening', configured: 'Configured', disabled: 'Disabled', noEndpoints: 'No enabled OneBot endpoints (add one in DeepSuki WebUI and it will appear here)',
      lastCheck: 'Last check', logs: 'Recent events', noLogs: 'No events yet', autoOn: 'On: the full stack will start with DSH',
      autoOff: 'Off: manual starts still work', httpError: 'Request failed', refreshed: 'Status refreshed', startedAt: 'Started',
      update: 'Version & updates', currentVersion: 'Current', latestVersion: 'Latest', channel: 'Update channel', stable: 'Stable', prerelease: 'Pre-release',
      autoUpdate: 'Auto update', autoUpdateHint: 'Checks every 30 minutes; verifies SHA-256, stops, backs up and restarts when a newer version is found', checkUpdate: 'Check for updates',
      updateNow: 'Update to', upToDate: 'Up to date', checking: 'Checking…', updating: 'Updating…', notChecked: 'Not checked yet', published: 'Published',
      autoUpdateOn: 'Auto update enabled', autoUpdateOff: 'Auto update disabled; manual checks still work', installPackage: 'Preparing the official DeepSuki package',
      installQsign: 'Installing QSign and the official QQ runtime', installUpdate: 'Updating DeepSuki', installingHint: 'First install or an update may download a lot of files, please wait…',
      step_package: 'Package', step_qsign: 'QSign', step_update: 'Update', managedByWebui: 'Managed by official WebUI',
      watchdog: 'Self-heal', watchdogIdle: 'Idle', watchdogHealthy: 'Monitoring', watchdogRecovering: 'Observing after recovery',
      watchdogCooldown: 'Waiting to restart', watchdogRestarting: 'Self-healing', watchdogExhausted: 'Retries exhausted', watchdogDisabled: 'Disabled',
      watchdogRetries: 'Retries', watchdogNext: 'Next retry', watchdogLast: 'Last recovery', abnormalReason: 'Failure reason', recentAbnormal: 'Recent failure', recovered: 'recovered',
      pluginUpdate: 'Plugin updates', pluginHint: 'Check the latest commit on main at GitHub KanzakiD/DSH-DeepSuki-Autostart',
      pluginCurrent: 'Local version', pluginLatest: 'Latest on GitHub', pluginCheck: 'Check plugin updates', pluginAvailable: 'New commit available', pluginUpToDate: 'Up to date', pluginIncomparable: 'Cannot compare', pluginNoLocalGit: 'No local Git metadata; only the latest repository commit can be shown', pluginOpenRepo: 'Open repository',
    };

    const C = {
      ok: 'var(--dsw-alias-state-success-primary, #22c55e)', warn: 'var(--dsw-alias-state-warn-primary, #f59e0b)',
      bad: 'var(--dsw-alias-state-error-primary, #ef4444)', muted: 'var(--dsw-alias-label-tertiary)',
      text: 'var(--dsw-alias-label-primary)', sub: 'var(--dsw-alias-label-secondary)', border: 'var(--dsw-alias-border-l2)',
      borderStrong: 'var(--dsw-alias-border-l3)', bg: 'var(--dsw-alias-bg-layer-1)', bg2: 'var(--dsw-alias-bg-layer-2)',
      brand: 'var(--dsw-alias-brand-primary)', onBrand: 'var(--dsw-alias-label-primary-foreground, #fff)',
    };
    const STATUS_COLUMNS = 'minmax(0, 1.35fr) minmax(120px, 0.95fr) minmax(90px, 220px)';
    const S = {
      root: { width: '100%', height: '100%', maxHeight: '100%', minHeight: 0, overflowY: 'auto', overflowX: 'hidden', overscrollBehavior: 'contain', scrollbarGutter: 'stable' },
      content: { maxWidth: 1040, margin: '0 auto', padding: '24px 28px 44px', color: C.text, fontSize: 14, lineHeight: 1.55, boxSizing: 'border-box' },
      header: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' },
      title: { margin: 0, fontSize: 21, fontWeight: 650, letterSpacing: '-0.01em' },
      subtitle: { margin: '4px 0 0', color: C.sub, fontSize: 13 },
      auto: { display: 'inline-flex', alignItems: 'center', gap: 8, color: C.sub, fontSize: 13, cursor: 'pointer', userSelect: 'none' },
      card: { marginTop: 16, padding: 16, border: `1px solid ${C.border}`, borderRadius: 12, background: C.bg },
      summaryTop: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      chip: (tone) => ({ display: 'inline-flex', alignItems: 'center', gap: 7, padding: '3px 10px', borderRadius: 999, fontSize: 13, fontWeight: 600,
        color: tone === 'muted' ? C.sub : tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : C.bad,
        background: C.bg2, border: `1px solid ${C.border}` }),
      dot: (tone) => ({ width: 8, height: 8, borderRadius: '50%', display: 'inline-block', flex: '0 0 auto',
        background: tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : tone === 'bad' ? C.bad : C.muted }),
      actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 16 },
      btn: (kind, disabled) => ({ appearance: 'none', border: kind === 'stop' ? `1px solid ${C.bad}` : kind === 'primary' ? '1px solid transparent' : `1px solid ${C.borderStrong}`,
        borderRadius: 8, padding: '7px 14px', fontSize: 13, fontWeight: 550, lineHeight: 1.35, cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.45 : 1, background: kind === 'primary' ? C.brand : kind === 'stop' ? 'transparent' : C.bg2,
        color: kind === 'primary' ? C.onBrand : kind === 'stop' ? C.bad : C.text }),
      note: (tone) => ({ marginTop: 12, padding: '8px 10px', borderRadius: 8, fontSize: 12.5, color: tone === 'bad' ? C.bad : tone === 'ok' ? C.ok : tone === 'warn' ? C.warn : C.sub,
        background: C.bg2, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }),
      watchdogRow: { display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', marginTop: 12, paddingTop: 10, borderTop: `1px dashed ${C.border}`, fontSize: 12.5, color: C.sub },
      watchdogItem: { display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' },
      sectionHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, marginBottom: 4 },
      sectionTitle: { fontSize: 13, fontWeight: 650, color: C.sub },
      sectionHint: { fontSize: 12, color: C.muted, marginBottom: 4 },
      timestamp: { fontSize: 12, color: C.muted },
      rowHead: { display: 'grid', gridTemplateColumns: STATUS_COLUMNS, alignItems: 'center', columnGap: 16, padding: '9px 0 7px', borderTop: `1px solid ${C.border}`, fontSize: 11.5, fontWeight: 600, color: C.muted },
      row: { display: 'grid', gridTemplateColumns: STATUS_COLUMNS, alignItems: 'center', columnGap: 16, padding: '11px 0', borderTop: `1px solid ${C.border}` },
      rowName: { fontWeight: 550, minWidth: 0, overflowWrap: 'anywhere' },
      rowPort: { marginLeft: 7, fontSize: 11.5, color: C.muted, fontVariantNumeric: 'tabular-nums' },
      rowState: { display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, lineHeight: 1.45, color: C.sub, minWidth: 0, overflowWrap: 'anywhere' },
      rowMeta: { fontSize: 11.5, lineHeight: 1.45, color: C.muted, textAlign: 'left', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere', minWidth: 0 },
      loginBody: { display: 'flex', alignItems: 'center', gap: 20, flexWrap: 'wrap', marginTop: 10 },
      loginCopy: { flex: '1 1 260px', minWidth: 0 },
      loginText: { margin: 0, fontSize: 13.5, color: C.sub },
      loginNote: { marginTop: 6, fontSize: 11.5, color: C.muted },
      loginActions: { marginTop: 11 },
      qrBox: { flex: '0 0 auto', width: 190, height: 190, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 7, boxSizing: 'border-box', borderRadius: 10, background: '#fff', border: `1px solid ${C.border}` },
      qrImg: { display: 'block', width: 174, height: 174, imageRendering: 'pixelated' },
      details: { marginTop: 16, fontSize: 12.5, color: C.sub },
      summary: { cursor: 'pointer', fontWeight: 550, userSelect: 'none' },
      logBox: { marginTop: 8, padding: 10, borderRadius: 8, background: C.bg2, border: `1px solid ${C.border}`, color: C.sub,
        fontFamily: 'ui-monospace, SFMono-Regular, Consolas, monospace', fontSize: 11.5, lineHeight: 1.55, maxHeight: 190, overflow: 'auto' },
      logLine: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10, marginTop: 12 },
      metric: { padding: '9px 11px', borderRadius: 8, background: C.bg2, border: `1px solid ${C.border}`, minWidth: 0 },
      metricLabel: { fontSize: 11.5, color: C.muted },
      metricValue: { fontSize: 15, fontWeight: 650, marginTop: 2, fontVariantNumeric: 'tabular-nums' },
      toggleRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 },
      seg: (active, disabled) => ({ appearance: 'none', border: `1px solid ${active ? C.brand : C.borderStrong}`, borderRadius: 7, padding: '5px 11px', fontSize: 12.5,
        fontWeight: active ? 650 : 500, background: active ? C.bg2 : 'transparent', color: active ? C.text : C.sub, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1 }),
      barOuter: { height: 6, borderRadius: 999, background: C.bg2, overflow: 'hidden', marginTop: 8, border: `1px solid ${C.border}` },
      barInner: (percent) => ({ width: `${percent}%`, height: '100%', background: C.brand, transition: 'width 180ms linear' }),
    };

    function toneOf(phase, online) {
      if (phase === 'running') return online === false ? 'warn' : 'ok';
      if (phase === 'degraded' || phase === 'error') return 'bad';
      if (phase === 'starting' || phase === 'stopping' || phase === 'installing') return 'warn';
      return 'muted';
    }
    function errorText(error, t) {
      const raw = String(error?.message || error || '');
      return raw.startsWith('HTTP ') ? `${t('httpError')}（${raw.slice(5)}）` : raw;
    }
    const ver = (value) => value ? `v${value}` : '—';
    const clock = (value) => value ? new Date(value).toLocaleTimeString([], { hour12: false }) : '—';

    function DeepSukiIcon({ size }) {
      const s = size || 16;
      return h('svg', { width: s, height: s, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 3, y: 4, width: 18, height: 6, rx: 2 }), h('rect', { x: 3, y: 14, width: 18, height: 6, rx: 2 }), h('path', { d: 'M7 7h.01M7 17h.01' }));
    }

    function DeepSukiPage({ t }) {
      const [status, setStatus] = useState(null);
      const [error, setError] = useState(null);
      const [note, setNote] = useState(null);
      const [busy, setBusy] = useState(null);
      const [webuiLaunch, setWebuiLaunch] = useState(null);
      const alive = useRef(true);

      async function readResponse(response) {
        let body = null;
        try { body = await response.json(); } catch (_) {}
        if (!response.ok || !body?.ok) throw new Error(body?.error || `HTTP ${response.status}`);
        return body;
      }
      async function load(silent) {
        try {
          const body = await readResponse(await fetch(`${API}/status`, { credentials: 'same-origin', cache: 'no-store' }));
          if (alive.current) { setStatus(body.status); setError(null); }
        } catch (err) { if (alive.current && !silent) setError(errorText(err, t)); }
      }
      useEffect(() => {
        alive.current = true; load(false);
        const timer = setInterval(() => load(true), 2000);
        return () => { alive.current = false; clearInterval(timer); };
      }, []);
      async function act(action, extra = {}) {
        if (busy) return;
        setBusy(action); setError(null); setNote(null);
        try {
          const response = await fetch(`${API}/action`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...extra }) });
          const body = await readResponse(response);
          if (alive.current) { if (body.status) setStatus(body.status); setNote({ tone: 'ok', text: body.message || t('refreshed') }); }
        } catch (err) {
          if (alive.current) setError(errorText(err, t));
          load(true);
        } finally { if (alive.current) setBusy(null); }
      }

      const s = status;
      const phase = s?.phase || 'stopped';
      const sv = s?.services || {};
      const update = s?.update || {};
      const pu = s?.pluginUpdate || {};
      const pluginChecked = Boolean(pu.checkedAt);
      const pluginTone = pu.available ? 'warn' : pluginChecked && pu.comparable ? 'ok' : 'muted';
      const pluginStateText = pu.available ? t('pluginAvailable') : pluginChecked && pu.comparable ? t('pluginUpToDate') : pluginChecked ? t('pluginIncomparable') : t('notChecked');
      const pluginDate = pu.latestDate ? new Date(pu.latestDate) : null;
      const pluginDateText = pluginDate && !Number.isNaN(pluginDate.getTime()) ? pluginDate.toLocaleString([], { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
      const installing = Boolean(s?.install) || Boolean(update.applying) || phase === 'installing' || phase === 'starting';
      const working = Boolean(busy) || installing || phase === 'stopping';
      const anyUp = Object.values(sv).some((item) => item.running);
      const qqOnline = sv.qqnt?.online;
      const tone = toneOf(phase, qqOnline);
      const phaseLabel = phase === 'running' && qqOnline === false ? `${t('phase_running')} · ${t('waitingLogin')}` : t(`phase_${phase}`);
      const busyText = busy === 'restart' ? 'restarting' : busy === 'stop' ? 'stopping' : busy === 'start' ? 'starting' : busy === 'checkUpdate' ? 'checking' : busy === 'applyUpdate' ? 'updating' : busy === 'retryLogin' ? 'loginRequesting' : null;
      const install = s?.install && s.install.step !== 'update' ? s.install : null;
      const updateInstall = s?.install?.step === 'update' ? s.install : null;
      const wd = s?.watchdog;
      const wdState = wd?.state || 'idle';
      const wdKeys = { idle: 'watchdogIdle', healthy: 'watchdogHealthy', recovering: 'watchdogRecovering', cooldown: 'watchdogCooldown',
        restarting: 'watchdogRestarting', exhausted: 'watchdogExhausted', disabled: 'watchdogDisabled' };
      const wdTone = wdState === 'exhausted' ? 'bad' : ['cooldown', 'restarting'].includes(wdState) ? 'warn' : ['healthy', 'recovering'].includes(wdState) ? 'ok' : 'muted';
      const activeError = Boolean(s?.lastError) && ['degraded', 'error'].includes(phase);
      const reasonText = activeError ? s.lastError : (s?.lastError || wd?.lastFailure?.reason || '');
      const reasonRecovered = Boolean(reasonText) && !activeError && (phase === 'running' || ['healthy', 'recovering'].includes(wdState));
      const reasonTitle = activeError ? t('abnormalReason') : `${t('recentAbnormal')}${reasonRecovered ? ` · ${t('recovered')}` : ''}`;
      const failureClock = wd?.lastFailure?.detectedAt ? clock(wd.lastFailure.detectedAt) : '';
      const login = s?.login || {};
      const loginState = login.state || 'unknown';
      const managementUp = Boolean(s?.ports?.management);
      const webuiReady = Boolean(sv.webui?.running);
      const canLogin = phase === 'running' && managementUp && qqOnline !== true;
      const showQr = canLogin && loginState === 'waiting_for_scan';
      const canRetryLogin = canLogin && ['idle', 'waiting_for_scan', 'expired', 'cancelled', 'failed'].includes(loginState);
      const webuiLaunchReady = Boolean(s?.startedAt);
      useEffect(() => {
        let stopped = false;
        let timer = null;
        async function mintLaunch() {
          try {
            const response = await fetch(`${API}/open-webui/launch${DESKTOP_LAUNCH ? '?desktop=1' : ''}`, { credentials: 'same-origin', cache: 'no-store' });
            const body = await response.json();
            if (!stopped && response.ok && body?.ok && body.url) setWebuiLaunch(body.url);
          } catch (_) { /* the normal status polling/retry will refresh it */ }
        }
        if (webuiReady) {
          mintLaunch();
          timer = setInterval(mintLaunch, 45000);
        } else {
          setWebuiLaunch(null);
        }
        return () => { stopped = true; clearInterval(timer); };
      }, [webuiReady, webuiLaunchReady]);
      let loginTone = 'muted';
      if (qqOnline === true) loginTone = 'ok';
      else if (showQr || ['waiting_for_confirmation', 'confirmed', 'authenticated'].includes(loginState)) loginTone = 'warn';
      else if (canLogin && ['failed', 'expired'].includes(loginState)) loginTone = 'bad';
      let loginKey = 'loginUnknown';
      if (qqOnline === true) loginKey = 'loginReady';
      else if (['starting', 'installing'].includes(phase)) loginKey = 'loginStarting';
      else if (phase === 'degraded' || phase === 'error' || (phase === 'running' && !managementUp)) loginKey = 'loginUnavailable';
      else if (phase !== 'running') loginKey = 'loginStopped';
      else if (loginState === 'waiting_for_scan') loginKey = 'loginHint';
      else if (loginState === 'waiting_for_confirmation') loginKey = 'loginWaitingConfirm';
      else if (loginState === 'confirmed') loginKey = 'loginConfirmed';
      else if (loginState === 'authenticated') loginKey = 'loginAuthenticated';
      else if (loginState === 'idle') loginKey = 'loginIdle';
      else if (loginState === 'expired') loginKey = 'loginExpired';
      else if (loginState === 'failed') loginKey = 'loginFailed';
      else if (loginState === 'cancelled') loginKey = 'loginCancelled';

      const rows = [];
      if (s) {
        const add = (key, label, port, toneValue, stateText, meta) => rows.push({ key, label, port, toneValue, stateText, meta });
        add('qsign', t('qsign'), s.ports.qsign, sv.qsign?.running ? 'ok' : 'muted', sv.qsign?.running ? t('normal') : t('notRunning'), sv.qsign?.pid ? `PID ${sv.qsign.pid}` : sv.qsign?.running ? t('managedByWebui') : '');
        add('qqnt', t('qqnt'), s.ports.management, sv.qqnt?.running ? (qqOnline === true ? 'ok' : 'warn') : 'muted',
          sv.qqnt?.running ? (qqOnline === true ? t('normal') : t('loginPending')) : t('notRunning'),
          sv.qqnt?.running && qqOnline === true ? t('online') : '');
        add('webui', t('webui'), s.ports.webui, sv.webui?.running ? 'ok' : 'muted', sv.webui?.running ? t('normal') : t('notRunning'), '');
        for (const ep of s.endpoints || []) {
          let epTone = 'muted'; let epState = t('configured');
          if (!ep.enabled) epState = t('disabled');
          else if (ep.running === true) { epTone = 'ok'; epState = t('normal'); }
          else if (ep.running === false) { epTone = 'bad'; epState = t('notListening'); }
          const detail = ep.remote || (ep.port ? `${ep.host || '0.0.0.0'}:${ep.port}` : '');
          const suffix = `${ep.type}${ep.port ? ` · :${ep.port}` : ''}`;
          rows.push({ key: ep.key, label: ep.name, port: suffix, toneValue: epTone, stateText: epState, meta: detail });
        }
      }
      const timeText = clock(s?.lastCheck);
      const updateProgress = updateInstall?.percent;

      return h('div', { style: S.root },
        h('div', { style: S.content },
        h('div', { style: S.header },
          h('div', { style: { minWidth: 0 } }, h('h2', { style: S.title }, t('title')), h('p', { style: S.subtitle }, t('subtitle'))),
          h('label', { style: S.auto, title: s?.autoStart ? t('autoOn') : t('autoOff') },
            h('input', { type: 'checkbox', checked: Boolean(s?.autoStart), disabled: working,
              onChange: (event) => act('setAutoStart', { autoStart: event.target.checked }),
              style: { accentColor: C.brand, width: 16, height: 16, margin: 0, cursor: working ? 'default' : 'pointer' } }),
            h('span', null, t('autoStart')))),
        h('div', { style: S.card },
          h('div', { style: S.summaryTop },
            h('span', { style: S.chip(tone) }, h('span', { style: S.dot(tone) }), phaseLabel),
            s?.startedAt && (phase === 'running' || phase === 'degraded') ? h('span', { style: S.timestamp }, `${t('startedAt')} ${clock(s.startedAt)}`) : null),
          h('div', { style: S.actions },
            h('button', { type: 'button', disabled: working || !s || phase === 'running', style: S.btn('primary', working || !s || phase === 'running'), onClick: () => act('start') }, t('start')),
            h('button', { type: 'button', disabled: working || !s, style: S.btn('secondary', working || !s), onClick: () => act('restart') }, t('restart')),
            h('button', { type: 'button', disabled: working || !s || (!anyUp && phase === 'stopped'), style: S.btn('stop', working || !s || (!anyUp && phase === 'stopped')), onClick: () => act('stop') }, t('stop')),
            h('button', { type: 'button', disabled: Boolean(busy) || phase === 'stopping', style: S.btn('secondary', Boolean(busy) || phase === 'stopping'), onClick: () => act('refresh') }, t('refresh')),
            h('a', { href: webuiReady && webuiLaunch ? webuiLaunch : undefined, target: '_blank', rel: 'noopener noreferrer',
              title: webuiReady ? t('loginOpenHint') : t('loginUnavailable'), 'aria-disabled': webuiReady ? undefined : 'true',
              style: { ...S.btn('primary', !webuiReady || !webuiLaunch), textDecoration: 'none', display: 'inline-flex', alignItems: 'center', pointerEvents: webuiReady && webuiLaunch ? 'auto' : 'none' } }, t('loginOpen'))),
          busyText ? h('div', { style: S.note('info') }, t(busyText)) : null,
          error ? h('div', { style: S.note('bad') }, error) : null,
          wd ? h('div', { style: S.watchdogRow },
            h('span', { style: S.watchdogItem }, h('span', { style: S.dot(wdTone) }), `${t('watchdog')} · ${t(wdKeys[wdState] || 'watchdogIdle')}`),
            wd.enabled ? h('span', { style: S.watchdogItem }, `${t('watchdogRetries')} ${wd.retryCount}/${wd.maxRetries}`) : null,
            wd.nextRetryAt ? h('span', { style: S.watchdogItem }, `${t('watchdogNext')} ${clock(wd.nextRetryAt)}`) : null,
            wd.lastRestartAt ? h('span', { style: S.watchdogItem }, `${t('watchdogLast')} ${clock(wd.lastRestartAt)}`) : null) : null,
          !error && reasonText ? h('div', { style: S.note(activeError ? 'bad' : reasonRecovered ? 'warn' : 'info') },
            h('span', { style: { fontWeight: 600 } }, `${reasonTitle}${failureClock ? `（${failureClock}）` : ''}：`), reasonText) : null,
          note ? h('div', { style: S.note('ok') }, note.text) : null,
          install ? h('div', { style: S.note('info') },
            h('div', { style: { fontWeight: 600 } }, `${t(`step_${install.step}`)} · ${install.message || ''}`),
            h('div', { style: { marginTop: 3 } }, t('installingHint')),
            typeof install.percent === 'number' ? h('div', { style: S.barOuter }, h('div', { style: S.barInner(Math.max(0, Math.min(100, install.percent))) })) : null) : null),
        h('div', { style: S.card },
          h('div', { style: S.sectionHead },
            h('span', { style: { ...S.sectionTitle, display: 'inline-flex', alignItems: 'center', gap: 8 } }, h('span', { style: S.dot(loginTone) }), t('loginTitle'))),
          h('div', { style: S.loginBody },
            h('div', { style: S.loginCopy },
              h('div', { style: { ...S.loginText, color: loginTone === 'bad' ? C.bad : C.sub } }, t(loginKey)),
              showQr ? h('div', { style: S.loginNote }, t('qrHint')) : null,
              canRetryLogin ? h('div', { style: S.loginActions },
                h('button', { type: 'button', disabled: Boolean(busy), style: S.btn('secondary', Boolean(busy)), onClick: () => act('retryLogin') },
                  busy === 'retryLogin' ? t('loginRequesting') : loginState === 'idle' ? t('loginRefresh') : t('loginRetry'))) : null),
            showQr ? h('div', { style: S.qrBox },
              h('img', { src: `${API}/qr?ts=${encodeURIComponent(s?.lastCheck || String(Date.now()))}`, alt: t('qrAlt'), width: 174, height: 174, draggable: false, style: S.qrImg,
                onLoad: (event) => { event.currentTarget.style.visibility = 'visible'; },
                onError: (event) => { event.currentTarget.style.visibility = 'hidden'; } })) : null)),
        h('div', { style: S.card },
          h('div', { style: S.sectionHead }, h('span', { style: S.sectionTitle }, t('services')), h('span', { style: S.timestamp }, `${t('lastCheck')} ${timeText}`)),
          h('div', { style: S.sectionHint }, t('servicesHint')),
          s ? (rows.length ? [
            h('div', { key: '__head', style: S.rowHead }, h('span', null, t('colService')), h('span', null, t('colStatus')), h('span', null, t('colDetail'))),
            ...rows.map((row) => h('div', { key: row.key, style: S.row },
              h('div', { style: S.rowName }, row.label, h('span', { style: S.rowPort }, row.port)),
              h('div', { style: S.rowState }, h('span', { style: S.dot(row.toneValue) }), h('span', null, row.stateText)),
              h('div', { style: S.rowMeta }, row.meta))),
          ] : h('div', { style: S.note('info') }, t('noEndpoints'))) : h('div', { style: S.note('info') }, '…')),
        h('div', { style: S.card },
          h('div', { style: S.sectionHead }, h('span', { style: S.sectionTitle }, t('update')),
            update.checkedAt ? h('span', { style: S.timestamp }, `${t('lastCheck')} ${clock(update.checkedAt)}`) : h('span', { style: S.timestamp }, t('notChecked'))),
          h('div', { style: S.grid },
            h('div', { style: S.metric }, h('div', { style: S.metricLabel }, t('currentVersion')), h('div', { style: S.metricValue }, ver(update.currentVersion || s?.currentVersion))),
            h('div', { style: S.metric }, h('div', { style: S.metricLabel }, t('latestVersion')),
              h('div', { style: S.metricValue }, ver(update.latestVersion || update.latestTag), update.available ? h('span', { style: { marginLeft: 8, fontSize: 12, fontWeight: 600, color: C.warn } }, t('updateNow')) : null))),
          h('div', { style: S.toggleRow },
            h('span', { style: { fontSize: 12.5, color: C.sub } }, `${t('channel')}:`),
            h('button', { type: 'button', disabled: working || Boolean(busy), style: S.seg(update.channel !== 'prerelease', working || Boolean(busy)), onClick: () => { if (update.channel !== 'stable') act('setUpdateChannel', { channel: 'stable' }); } }, t('stable')),
            h('button', { type: 'button', disabled: working || Boolean(busy), style: S.seg(update.channel === 'prerelease', working || Boolean(busy)), onClick: () => { if (update.channel !== 'prerelease') act('setUpdateChannel', { channel: 'prerelease' }); } }, t('prerelease'))),
          h('div', { style: { marginTop: 10 } },
            h('label', { style: { ...S.auto, color: C.sub }, title: t('autoUpdateHint') },
              h('input', { type: 'checkbox', checked: Boolean(update.autoUpdate), disabled: working || Boolean(busy),
                onChange: (event) => act('setAutoUpdate', { autoUpdate: event.target.checked }),
                style: { accentColor: C.brand, width: 16, height: 16, margin: 0, cursor: working || busy ? 'default' : 'pointer' } }),
              h('span', { style: { fontWeight: 550, color: C.text } }, t('autoUpdate')))),
          h('div', { style: S.sectionHint }, t('autoUpdateHint')),
          h('div', { style: S.actions },
            h('button', { type: 'button', disabled: working || Boolean(busy), style: S.btn('secondary', working || Boolean(busy)), onClick: () => act('checkUpdate') }, update.checking ? t('checking') : t('checkUpdate')),
            update.available ? h('button', { type: 'button', disabled: working || Boolean(busy), style: S.btn('primary', working || Boolean(busy)), onClick: () => act('applyUpdate', {}) }, `${update.applying ? t('updating') : t('updateNow')} ${update.latestTag || ver(update.latestVersion)}`) : null),
          update.applying || update.message ? h('div', { style: S.note('info') },
            h('div', { style: { fontWeight: 600 } }, `${t('step_update')} · ${update.message || t('updating')}`),
            typeof updateProgress === 'number' ? h('div', { style: S.barOuter }, h('div', { style: S.barInner(Math.max(0, Math.min(100, updateProgress))) })) : null) : null,
          update.error ? h('div', { style: S.note('bad') }, update.error) : null),
        h('div', { style: S.card },
          h('div', { style: S.sectionHead },
            h('span', { style: { ...S.sectionTitle, display: 'inline-flex', alignItems: 'center', gap: 8 } }, h('span', { style: S.dot(pluginTone) }), t('pluginUpdate')),
            h('span', { style: S.timestamp }, pluginChecked ? `${t('lastCheck')} ${clock(pu.checkedAt)}` : t('notChecked'))),
          h('div', { style: S.sectionHint }, t('pluginHint')),
          h('div', { style: S.grid },
            h('div', { style: S.metric }, h('div', { style: S.metricLabel }, t('pluginCurrent')),
              h('div', { style: S.metricValue }, `${pu.currentVersion ? ver(pu.currentVersion) : '—'}${pu.currentShort ? ` · ${pu.currentShort}` : ''}`)),
            h('div', { style: S.metric }, h('div', { style: S.metricLabel }, t('pluginLatest')),
              h('div', { style: S.metricValue }, pu.latestShort || '—', pluginChecked ? h('span', { style: { marginLeft: 8, fontSize: 12, fontWeight: 600, color: pluginTone === 'warn' ? C.warn : pluginTone === 'ok' ? C.ok : C.muted } }, pluginStateText) : null))),
          pluginChecked && !pu.comparable && !pu.error ? h('div', { style: S.note('warn') }, t('pluginNoLocalGit')) : null,
          pu.latestMessage ? h('div', { style: S.note('info') },
            h('span', { style: { fontWeight: 600 } }, `${pu.latestShort}${pluginDateText ? ` · ${pluginDateText}` : ''} `), pu.latestMessage) : null,
          pu.error ? h('div', { style: S.note('bad') }, pu.error) : null,
          h('div', { style: S.actions },
            h('button', { type: 'button', disabled: Boolean(busy) || Boolean(pu.checking), style: S.btn('secondary', Boolean(busy) || Boolean(pu.checking)), onClick: () => act('checkPluginUpdate') },
              busy === 'checkPluginUpdate' || pu.checking ? t('checking') : t('pluginCheck')),
            h('a', { href: pu.repoUrl || 'https://github.com/KanzakiD/DSH-DeepSuki-Autostart', target: '_blank', rel: 'noopener noreferrer',
              style: { ...S.btn('secondary', false), textDecoration: 'none', display: 'inline-flex', alignItems: 'center' } }, t('pluginOpenRepo')))),
        h('details', { style: S.details }, h('summary', { style: S.summary }, t('logs')),
          h('div', { style: S.logBox }, s?.logs?.length ? s.logs.slice().reverse().map((line, index) => h('div', { key: index, style: S.logLine }, line)) : h('div', null, t('noLogs')))))
      );
    }

    function apply(ctx) {
      const t = ctx.locale.bind(NS);
      const slots = ctx.get('slots') || ctx.slots;
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'deepsuki-autostart: locale');
      slots.inject('main', () => slots.register({ name: 'main', key: PANEL_ID, inject: () => ({ t }) }, DeepSukiPage));
      slots.inject('sidebar.panellist', () => slots.register({ name: 'sidebar.panellist', id: PANEL_ID, order: 30, label: () => t('section') }, DeepSukiIcon));
    }
    return { name: 'deepsuki-autostart', inject: ['slots', 'locale'], apply };
  },
});

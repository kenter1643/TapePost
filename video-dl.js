/* TapeOut 多站视频下载面板：只读本机 daemon 的公开状态与公开页面地址。
 * 1.5.44 默认免令牌：token 仅作可选增强，存 storage.local、只作为
 * X-TVD-Token 请求头发给 127.0.0.1，不进日志；空令牌不发该请求头。 */
(function () {
  'use strict';
  const C = (typeof VdlCore !== 'undefined') ? VdlCore : null;
  if (!C) return;

  const $ = (id) => document.getElementById(id);
  let cfg = { port: C.DEFAULT_PORT, token: '' };
  let svc = null;
  let target = null;
  let history = [];
  let pending = [];
  let timer = 0;

  function version() {
    try { return chrome.runtime.getManifest().version; } catch (e) { return '1.5.75'; }
  }
  function say(id, text) { const el = $(id); if (el) el.textContent = text || ''; }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function base() { return C.apiBase(cfg.port); }
  function headers() { return Object.assign({ 'Content-Type': 'application/json' }, C.authHeaders(cfg.token)); }

  async function loadCfg() {
    try {
      const s = await chrome.storage.local.get('vdlConfig');
      if (s && s.vdlConfig) {
        cfg.port = C.portOf(s.vdlConfig.port);
        cfg.token = String(s.vdlConfig.token || '');
      }
    } catch (e) {}
    $('port').value = String(cfg.port);
    $('token').value = cfg.token;
    say('installHint', C.installHint(cfg.port));
  }
  async function saveCfg() {
    cfg.port = C.portOf($('port').value);
    cfg.token = String($('token').value || '').trim();
    try { await chrome.storage.local.set({ vdlConfig: cfg }); } catch (e) {}
    say('installHint', C.installHint(cfg.port));
  }

  async function grantPermission() {
    try {
      const origin = C.needOrigin(cfg.port);
      const ok = await chrome.permissions.request({ origins: [origin] });
      say('svcMsg', ok ? ('已授权 ' + origin + '，现在可以检测服务。') : ('未授权 ' + origin + '，本机下载不可用。'));
    } catch (e) { say('svcMsg', '授权失败：' + String(e && e.message || e)); }
  }

  async function checkSvc() {
    await saveCfg();
    say('svcMsg', '正在检测本机服务…');
    try {
      const r = await fetch(base() + '/health', { cache: 'no-store' });
      const j = await r.json();
      const h = C.healthOf(j);
      svc = h.ok ? h : null;
      $('svcTag').className = 'tag ' + (h.ok ? 'on' : 'off');
      $('svcTag').textContent = h.ok ? ('在线 v' + (h.version || '?')) : '未连接';
      say('svcMsg', h.ok
        ? ('服务在线｜最高 ' + h.maxHeight + 'p｜下载目录 ' + h.downloads + (h.needToken ? '（需令牌）' : '（免令牌直连）'))
        : '连不上本机服务。请确认已运行 daemon/install.sh，且端口一致。');
      if (h.needToken && !cfg.token) say('svcMsg', '此服务要求令牌：请点开下方「可选令牌」并填入你设置过的令牌。');
    } catch (e) {
      svc = null;
      $('svcTag').className = 'tag off';
      $('svcTag').textContent = '未连接';
      say('svcMsg', '连不上 ' + base() + '。请确认本机服务已启动，并点「授权本机地址」。');
    }
    if (svc) await refreshHistory();
  }

  async function readTab() {
    target = null;
    $('targetBox').style.display = 'none';
    $('grabBtn').disabled = true;
    let tabs = [];
    try { tabs = await chrome.tabs.query({ active: true, currentWindow: true }); } catch (e) {}
    const tab = tabs && tabs[0];
    if (!tab || !/^https?:/.test(tab.url || '')) {
      say('tabMsg', '当前标签不是网页，请打开 B站 / YouTube / X / 抖音的视频页再试。');
      return;
    }
    const plan = C.targetPlan(tab.url);
    // 1.5.47：tab.title 常是站点通用名（小红书_沪ICP备…），必须先清洗。
    target = { url: tab.url, tabId: tab.id, title: C.cleanTitle(tab.title, 80), plan: plan, resolved: null };
    say('tabMsg', '已读取：' + C.siteLabel(tab.url) + '｜' + plan.mode);
    $('grabBtn').disabled = false;
  }

  async function grab() {
    if (!target) return;
    if (!svc) { say('tabMsg', '请先检测本机服务。'); return; }
    say('tabMsg', '正在读取页面视频信息…');
    let resolved = { url: target.url, title: target.title };

    if (target.plan.mode === 'feed' && /\/status\/\d+/i.test(target.url) === false) {
      try {
        const inj = await chrome.scripting.executeScript({
          target: { tabId: target.tabId },
          func: (typeof VdlCapture !== 'undefined')
            ? VdlCapture.findXPostWithVideo
            : function () { return null; }
        });
        const r = inj && inj[0] && inj[0].result;
        if (r && r.url) resolved = { url: r.url, title: r.title || target.title };
        else { say('tabMsg', '当前 X 页面没找到正在播放的帖子。请打开单条推文页，或让视频露出后再抓取。'); return; }
      } catch (e) { say('tabMsg', '页面读取失败：' + String(e && e.message || e)); return; }
    } else if (/\/douyin\.com/i.test(target.url)) {
      try {
        // 1.5.46：同步采集函数由这里逐次注入重试，不依赖浏览器等待注入函数的 Promise。
        let r = null;
        const fn = (typeof VdlCapture !== 'undefined') ? VdlCapture.grabDouyinStream : null;
        for (let i = 0; i < 8 && !(r && r.url); i++) {
          const inj = await chrome.scripting.executeScript({
            target: { tabId: target.tabId }, world: 'MAIN',
            func: fn || function () { return { url: '', title: '' }; }
          });
          r = inj && inj[0] && inj[0].result;
          if (!(r && r.url) && i < 7) await new Promise((res) => setTimeout(res, 400));
        }
        if (r && r.url) resolved = { url: r.url, title: r.title || target.title, direct: true };
        else { say('tabMsg', '没读到抖音无签名视频地址。请先点播放，等一两秒再抓取。'); return; }
      } catch (e) { say('tabMsg', '抖音页面读取失败：' + String(e && e.message || e)); return; }
    } else if (/\/xiaohongshu\.com/i.test(target.url)) {
      try {
        let r = null;
        const fn = (typeof VdlCapture !== 'undefined') ? VdlCapture.grabXhsStream : null;
        for (let i = 0; i < 8 && !(r && r.url); i++) {
          const inj = await chrome.scripting.executeScript({
            target: { tabId: target.tabId }, world: 'MAIN',
            func: fn || function () { return { url: '', title: '' }; }
          });
          r = inj && inj[0] && inj[0].result;
          if (!(r && r.url) && i < 7) await new Promise((res) => setTimeout(res, 400));
        }
        if (r && r.url) resolved = { url: r.url, title: r.title || target.title, direct: true };
        else { say('tabMsg', '没读到小红书视频地址。请先打开笔记并播放，再抓取。'); return; }
      } catch (e) { say('tabMsg', '小红书页面读取失败：' + String(e && e.message || e)); return; }
    }

    if (!C.isPublicHttpUrl(resolved.url) && !resolved.direct) {
      say('tabMsg', '视频地址不是公网 http(s)，出于安全考虑不交给本机服务。'); return;
    }
    // 1.5.47：标题仍无效时向 MAIN world 注入自包含读取函数，拿真实笔记标题再命名。
    resolved.title = C.cleanTitle(resolved.title, 80);
    if (!resolved.title) {
      try {
        const inj = await chrome.scripting.executeScript({
          target: { tabId: target.tabId }, world: 'MAIN',
          func: (typeof VdlCapture !== 'undefined')
            ? VdlCapture.grabPageTitle
            : function () { return ''; }
        });
        resolved.title = C.cleanTitle(inj && inj[0] && inj[0].result, 80);
      } catch (e) {}
    }
    target.resolved = resolved;
    $('targetBox').style.display = '';
    $('siteTag').textContent = C.siteLabel(target.url);
    $('targetTitle').textContent = resolved.title || '（未取到页面标题，本机服务将按平台名 + 时间命名）';
    $('targetUrl').textContent = C.text(resolved.url, 220);
    $('targetNote').textContent = resolved.direct
      ? '已从页面读到真实流地址，将带 Referer 交给本机服务下载。'
      : target.plan.note;
    say('tabMsg', '已定位视频，选一种保存方式。');
  }

  async function startDownload(dest) {
    if (!target || !target.resolved || !svc) return;
    const r = target.resolved;
    const isDirect = !!r.direct;
    const t = C.cleanTitle(r.title, 80);
    const payload = isDirect
      ? { url: r.url, pageUrl: target.url, referer: target.plan.referer,
          filename: C.safeName((t || 'video') + '.mp4'), dest: dest }
      : { url: r.url, title: t, dest: dest };
    const path = isDirect ? '/download-direct' : '/download';
    $(dest === 'tapepost' ? 'tmpBtn' : 'saveBtn').disabled = true;
    try {
      const resp = await fetch(base() + path, {
        method: 'POST', headers: headers(), body: JSON.stringify(payload)
      });
      const j = await resp.json();
      if (resp.status !== 202 || !j.queued) throw new Error(j.error || ('HTTP ' + resp.status));
      pushPending(payload);
      say('tabMsg', '已进入本机下载队列（' + (dest === 'tapepost' ? '临时目录' : '下载目录') + '）。可继续浏览，记录会自动刷新。');
      await refreshHistory();
      startTimer();
    } catch (e) {
      say('tabMsg', '提交失败：' + String(e && e.message || e));
    } finally {
      $('saveBtn').disabled = false; $('tmpBtn').disabled = false;
    }
  }

  function pushPending(payload) {
    pending.unshift({
      id: '', url: payload.pageUrl || payload.url, title: payload.title || payload.filename || '',
      dest: payload.dest, status: 'queued', timestamp: new Date().toISOString()
    });
    pending = pending.slice(0, 20);
    try { chrome.storage.local.set({ vdlPending: pending }).catch(() => {}); } catch (e) {}
  }
  async function loadPending() {
    try {
      const s = await chrome.storage.local.get('vdlPending');
      if (s && Array.isArray(s.vdlPending)) pending = s.vdlPending;
    } catch (e) {}
  }

  async function refreshHistory() {
    if (!svc) return;
    try {
      const r = await fetch(base() + '/history', { headers: C.authHeaders(cfg.token), cache: 'no-store' });
      const j = await r.json();
      history = Array.isArray(j) ? j : [];
    } catch (e) { return; }
    renderHistory();
  }

  function renderHistory() {
    const list = C.mergeHistory(history, pending);
    const s = C.summary(list);
    $('histCount').textContent = s.total + ' 条';
    $('histBrief').textContent = '完成 ' + s.done + ' · 失败 ' + s.failed + ' · 进行中 ' + s.active;
    const box = $('histList');
    box.textContent = '';
    if (!list.length) { box.textContent = '暂无下载记录。'; return; }
    list.forEach((e) => {
      const item = document.createElement('div');
      item.className = 'item';
      const top = document.createElement('div');
      top.className = 'top';
      const st = document.createElement('span');
      const phase = C.phaseOf(e, pending);
      st.className = 'tag ' + (phase === 'done' ? 'on' : phase === 'failed' ? 'off' : '');
      st.textContent = C.statusText(phase);
      const site = document.createElement('span');
      site.className = 'tag';
      site.textContent = C.siteLabel(e.url);
      const ttl = document.createElement('span');
      ttl.className = 'ttl';
      ttl.textContent = C.text(e.title || e.filename || e.url, 80);
      top.appendChild(st); top.appendChild(site); top.appendChild(ttl);
      item.appendChild(top);
      const meta = document.createElement('div');
      meta.className = 'meta';
      meta.textContent = (e.dest === 'tapepost' ? '临时目录' : '下载目录') + ' · ' +
        C.formatSize(e.filesize) + ' · ' + C.text(e.timestamp, 19).replace('T', ' ') +
        (e.error ? ' · ' + C.text(e.error, 60) : '');
      item.appendChild(meta);
      const acts = document.createElement('div');
      acts.className = 'acts';
      const mk = (label, fn) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.addEventListener('click', fn);
        acts.appendChild(b);
      };
      if (e.status === 'done' && e.filename) {
        if (C.canSendToInpaint(e)) mk('送去掉水印', () => sendToStudio(e));
        mk('打开所在文件夹', async () => {
          try {
            await fetch(base() + '/reveal', { method: 'POST', headers: headers(),
              body: JSON.stringify({ path: e.filepath }) });
          } catch (err) {}
        });
      }
      if (phase === 'queued' || phase === 'downloading') {
        mk('取消', async () => {
          try {
            await fetch(base() + '/cancel', { method: 'POST', headers: headers(),
              body: JSON.stringify({ url: e.url }) });
          } catch (err) {}
          pending = pending.filter((p) => p.url !== e.url);
          try { chrome.storage.local.set({ vdlPending: pending }).catch(() => {}); } catch (err2) {}
          await refreshHistory();
        });
      }
      item.appendChild(acts);
      box.appendChild(item);
    });
  }

  /* 送进去水印动线：只让当前 X 标签打开工作台，视频源指向本机 daemon 的
   * /file（本机回环，扩展读公开文件，不经过任何远程服务）。 */
  async function sendToStudio(e) {
    if (!e || !e.filename) return;
    const u = C.fileUrl(cfg.port, e.filename);
    try {
      const tabs = await chrome.tabs.query({ url: ['https://x.com/*', 'https://*.x.com/*', 'https://twitter.com/*'] });
      if (!tabs || !tabs.length) {
        say('tabMsg', '请先打开一个 X 标签页，再把下载记录送去掉水印。'); return;
      }
      await chrome.tabs.sendMessage(tabs[0].id, {
        type: 'VDL_OPEN_STUDIO',
        payload: {
          videoUrls: [u], url: e.url, source: '本机下载',
          text: C.text(e.title || e.filename, 180), bid: '', preferHD: false,
          daemonFile: { name: e.filename, token: cfg.token }
        }
      });
      say('tabMsg', '已把视频送入 X 页面的工作台，切到该标签即可剪接 / 去水印。');
      try { await chrome.tabs.update(tabs[0].id, { active: true }); } catch (err) {}
    } catch (err) {
      say('tabMsg', '送入工作台失败：' + String(err && err.message || err));
    }
  }

  function startTimer() {
    if (timer) return;
    timer = setInterval(async () => {
      if (!svc) { clearInterval(timer); timer = 0; return; }
      const active = C.summary(C.mergeHistory(history, pending)).active;
      if (active === 0) { clearInterval(timer); timer = 0; }
      await refreshHistory();
    }, 4000);
  }

  async function clearAll() {
    if (!window.confirm('确定清空本机下载记录吗？已保存到下载目录 / 临时目录的视频不会被删除。')) return;
    try {
      await fetch(base() + '/history-delete', { method: 'POST', headers: headers(),
        body: JSON.stringify({ clear: 'all' }) });
    } catch (e) {}
    pending = [];
    try { await chrome.storage.local.set({ vdlPending: [] }); } catch (e) {}
    await refreshHistory();
  }

  async function loadHover() {
    let on = true;
    try {
      const s = await chrome.storage.local.get('vdlHoverEnabled');
      if (s && typeof s.vdlHoverEnabled === 'boolean') on = s.vdlHoverEnabled;
    } catch (e) {}
    $('hoverEnabled').checked = on;
    $('hoverTag').className = 'tag ' + (on ? 'on' : 'off');
    $('hoverTag').textContent = on ? '已开启' : '已关闭';
  }
  async function saveHover() {
    const on = !!$('hoverEnabled').checked;
    try { await chrome.storage.local.set({ vdlHoverEnabled: on }); } catch (e) {}
    $('hoverTag').className = 'tag ' + (on ? 'on' : 'off');
    $('hoverTag').textContent = on ? '已开启' : '已关闭';
  }

  $('ver').textContent = 'v' + version();
  $('hoverEnabled').addEventListener('change', saveHover);
  $('permBtn').addEventListener('click', grantPermission);
  $('checkBtn').addEventListener('click', checkSvc);
  $('port').addEventListener('change', saveCfg);
  $('token').addEventListener('change', saveCfg);
  $('tabBtn').addEventListener('click', readTab);
  $('grabBtn').addEventListener('click', grab);
  $('saveBtn').addEventListener('click', () => startDownload('downloads'));
  $('tmpBtn').addEventListener('click', () => startDownload('tapepost'));
  $('refreshBtn').addEventListener('click', async () => { await loadPending(); await refreshHistory(); });
  $('clearBtn').addEventListener('click', clearAll);

  (async () => {
    await loadCfg();
    await loadHover();
    await loadPending();
    renderHistory();
  })();
})();

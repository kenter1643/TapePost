/* TapeOut 多站视频下载 · 页面内悬停下载按钮（1.5.48）
 * ------------------------------------------------------------------
 * 只在扩展已获固定授权的站点（第一段 content_scripts，ISOLATED world）
 * 常驻注入：鼠标移到 <video> 上时浮出一个「⬇ 下载视频」按钮。
 *
 * 安全不变量（任何改动都不能破）：
 *   - 不 fetch、不发 XHR、不重放请求、不读 cookie / 凭证 / 请求头；
 *   - 不点击页面原生按钮、不滚动、不改页面 DOM 结构，只在 body 下挂自己的
 *     浮层（class 全带 tpd-vdl-hover- 前缀）；渲染一律 textContent；
 *   - 点击按钮只做一件事：把页面公开地址 + 标题经 runtime 消息交给后台，
 *     由后台代发本机 daemon 请求（页面 HTTPS 直连 localhost 会被混合内容拦截）；
 *   - daemon 未配置 / 未连接 / 功能关闭时按钮给提示，绝不影响页面与其他功能；
 *   - 发布永远由用户手动完成，本脚本不自动发帖、不自动评论。
 *
 * window.VdlHoverCore 是纯逻辑层（UMD，可被 Node 离线自检 require）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.VdlHoverCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PREFIX = 'tpd-vdl-hover';
  var STORE_KEY = 'vdlHoverEnabled';

  /* ---------- 纯逻辑：不碰 DOM / chrome / 网络，供离线自检 ---------- */
  function enabledOf(v) { return v !== false; }   // 默认开启

  function isVideo(el) {
    return !!el && String(el.tagName || '').toLowerCase() === 'video';
  }

  function safeTitle(s, max) {
    var t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return max && t.length > max ? t.slice(0, max) : t;
  }

  /* 1.5.47：站点通用标题不能当文件名。与 video-dl-core.js 的 cleanTitle 同规则，
   * 这里保留副本，让悬停脚本只依赖自身 UMD，不新增 content_scripts 注入顺序。 */
  function cleanTitle(raw, max) {
    var s = String(raw == null ? '' : raw).replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
    s = s.replace(/[\s_\-—|·]*(沪ICP备|京ICP备|粤ICP备|ICP备|版权所有|©)[\s\S]*$/i, '').trim();
    s = s.replace(/[\s_\-—|·]+(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|西瓜视频|快手|YouTube|Twitter|X|今日头条)([\s_\-—|·]*(你的生活指南|网页版|官网|视频|精选|电脑版)?)?\s*$/i, '').trim();
    s = s.replace(/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣)[\s_\-—|·:：]+/i, '').trim();
    s = s.replace(/^[\s_\-—|·]+|[\s_\-—|·]+$/g, '').trim();
    if (!s || s.length < 2) return '';
    if (/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|首页|发现|推荐|登录|主页|你的生活指南|抖音旗下优质视频平台|优质视频平台|video|NA|未知|无标题)$/i.test(s)) return '';
    if (/^(xpost_|dl_|https?:\/\/)/i.test(s)) return '';
    return max && s.length > max ? s.slice(0, max) : s;
  }

  /* 只读页面标题：站点 meta / 笔记标题元素 / h1 / X 推文正文 / document.title。
   * 返回清洗后的标题；全是站点通用名时返回空串，由后台再向 MAIN world 兜底。
   * 不写 DOM、不发请求、不读凭证。root 可传入模拟对象做离线自检。 */
  function titleFromDom(root) {
    var doc = root || (typeof document !== 'undefined' ? document : null);
    if (!doc) return '';
    var sels = [
      'meta[property="og:title"]', 'meta[name="twitter:title"]', 'meta[name="title"]',
      '#detail-title', '[data-testid="note-title"]', '.note-content .title',
      '[data-e2e="video-desc"]', 'h1.video-title', 'h1.title', 'h1',
      'article [data-testid="tweetText"]'
    ];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = doc.querySelector ? doc.querySelector(sels[i]) : null;
        if (!el) continue;
        var raw = (typeof el.getAttribute === 'function' && el.getAttribute('content')) ||
          el.textContent || el.innerText || '';
        var t = cleanTitle(raw, 80);
        if (t) return t;
      } catch (e) {}
    }
    try { return cleanTitle(doc.title, 80); } catch (e2) { return ''; }
  }

  /* X 信息流：从 video 回溯所在 article 的单帖链接；找不到用页面地址。
   * 只做只读字符串处理，不发请求、不点链接。 */
  /* 1.5.48：从链接里取小红书笔记 id，用来精确定位「当前这一条」视频。 */
  function noteIdOf(href) {
    var m = String(href || '')
      .match(/\/(?:explore|discovery\/item|item)\/([0-9a-fA-F]{16,32})/);
    return m ? m[1] : '';
  }

  function cleanId(v) {
    var s = String(v == null ? '' : v).replace(/[^0-9a-zA-Z]/g, '');
    return /^[0-9a-zA-Z]{16,32}$/.test(s) ? s : '';
  }

  /* 1.5.48：YouTube 信息流里 hover 到某个视频时，必须把单条视频地址交给
   * 本机 yt-dlp，而不是把整页（首页 / 订阅页）地址送过去。 */
  function youtubeUrlOf(href, pageUrl) {
    var h = String(href || '');
    var m = h.match(/[?&]v=([A-Za-z0-9_-]{11})/) ||
      h.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})/) ||
      h.match(/youtu\.be\/([A-Za-z0-9_-]{11})/);
    if (m) return 'https://www.youtube.com/watch?v=' + m[1];
    var cur = String(pageUrl || '');
    if (/[?&]v=[A-Za-z0-9_-]{11}/.test(cur) || /\/(?:shorts|embed)\/[A-Za-z0-9_-]{11}/.test(cur)) return cur;
    return '';
  }

  function postUrlOf(href, pageUrl) {
    var h = String(href || '');
    var m = h.match(/\/([A-Za-z0-9_]{1,20})\/status\/(\d+)/);
    if (m) return 'https://x.com/' + m[1] + '/status/' + m[2];
    return String(pageUrl || '');
  }

  /* 纯逻辑：给定页面地址与提示，返回给后台的消息载荷形状。
   * direct 站点（小红书/抖音）由后台注入 MAIN world 采集函数抠真链；
   * 其余站点把页面地址交给本机 yt-dlp。 */
  function payloadOf(pageUrl, title, hint, noteId) {
    var url = String(pageUrl || '');
    var direct = !!(hint && /xiaohongshu|douyin/.test(hint));
    return {
      pageUrl: url,
      title: cleanTitle(title, 80),
      direct: direct,
      host: direct ? (hint.indexOf('xiaohongshu') >= 0 ? 'xiaohongshu' : 'douyin') : '',
      noteId: cleanId(noteId)
    };
  }

  function labelOf(direct) {
    return direct ? '⬇ 下载视频（原片）' : '⬇ 下载视频';
  }

  /* 1.5.43 修复：鼠标从 video 移到浮层按钮必然先触发 video 的 mouseout，
   * 若把 hovered 当点击目标会导致 onClick 静默 return。点击目标优先取
   * 独立保留的 activeVideo，hovered 只用于浮层显隐。 */
  function pickTarget(active, hovered) {
    return active || hovered || null;
  }

  /* 1.5.46：把后台结果转成「用户看得见」的文字。旧版只 flash 2.6 秒，
   * 且按钮随鼠标移开隐藏，失败原因一闪而过，表现成「提交中→没反应」。 */
  function resultTextOf(res) {
    if (res && res.ok) {
      var fn = cleanTitle(res && res.filename, 80) || '';
      var fnLine = fn ? '\n文件名：' + fn : '';
      return res.fallback
        ? { kind: 'warn', text: '已提交到本机服务（页面模式）\n' +
            (res.note || '没读到原片直链，已改用页面地址；若显示失败，请在「视频下载」页手动抓取。') + fnLine }
        : { kind: 'ok', text: '已进入下载队列，文件保存到「下载」目录' + fnLine +
            '\n可在「视频下载」页查看进度与历史记录' };
    }
    if (res && res.error) return { kind: 'err', text: '下载未提交：' + String(res.error) };
    return { kind: 'err', text: '后台没有响应：请在 chrome://extensions 重新加载扩展，' +
      '或打开「视频下载」页点一次「检测服务」' };
  }

  function timeoutTextOf() {
    return { kind: 'err', text: '后台 15 秒未响应：请在 chrome://extensions 重新加载扩展' +
      '（源码更新后必须重载），或打开「视频下载」页点「检测服务」' };
  }

  return {
    PREFIX: PREFIX, STORE_KEY: STORE_KEY,
    enabledOf: enabledOf, isVideo: isVideo, safeTitle: safeTitle,
    cleanTitle: cleanTitle, titleFromDom: titleFromDom,
    noteIdOf: noteIdOf, cleanId: cleanId, youtubeUrlOf: youtubeUrlOf,
    postUrlOf: postUrlOf, payloadOf: payloadOf, labelOf: labelOf,
    pickTarget: pickTarget, resultTextOf: resultTextOf, timeoutTextOf: timeoutTextOf
  };
});

/* ---------- DOM 层：只在真实 content script 环境启动 ---------- */
(function () {
  'use strict';
  if (typeof document === 'undefined' || typeof chrome === 'undefined' || !chrome.runtime) return;
  var Core = (typeof window !== 'undefined' && window.VdlHoverCore) ? window.VdlHoverCore : null;
  if (!Core) return;
  var PREFIX = Core.PREFIX;

  var enabled = true;
  var hovered = null;      // 当前视觉聚焦的 video，只控制浮层显隐
  var activeVideo = null;  // 点击目标：移出 video 时不清空，避免按钮点不动
  var hideTimer = 0;
  var scanScheduled = false;
  var btn = null;
  var attempts = 0;
  var statusEl = null;     // 1.5.46：独立结果条，不随 hover 隐藏
  var pending = false;
  var pendingTimer = 0;

  function readCfg() {
    try {
      var s = chrome.storage && chrome.storage.local;
      if (!s) return;
      s.get(Core.STORE_KEY, function (o) {
        enabled = Core.enabledOf(o && o[Core.STORE_KEY]);
        if (!enabled) hide();
      });
    } catch (e) {}
  }

  function ensureBtn() {
    if (btn && btn.isConnected) return btn;
    btn = document.createElement('div');
    btn.className = PREFIX + '-btn';
    btn.title = 'TapePost · 视频下载';
    btn.setAttribute('role', 'button');
    btn.setAttribute('tabindex', '0');
    btn.style.display = 'none';
    var inner = document.createElement('span');
    inner.className = PREFIX + '-label';
    inner.textContent = Core.labelOf(false);
    btn.appendChild(inner);
    btn.addEventListener('mouseenter', cancelHide, false);
    btn.addEventListener('mouseleave', scheduleHide, false);
    btn.addEventListener('click', onClick, false);
    btn.addEventListener('keydown', function (e) {
      if (e && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick(); }
    }, false);
    try { document.body.appendChild(btn); } catch (e) { btn = null; }
    return btn;
  }

  function cancelHide() { if (hideTimer) { clearTimeout(hideTimer); hideTimer = 0; } }
  function scheduleHide() {
    cancelHide();
    hideTimer = setTimeout(function () {
      hideTimer = 0;
      if (!hovered) hide();
    }, 260);
  }
  function hide() {
    if (btn) btn.style.display = 'none';
    hovered = null;
    activeVideo = null;
  }

  function place(video) {
    if (!btn || !video) return;
    var r;
    try { r = video.getBoundingClientRect(); } catch (e) { return; }
    if (!r || r.width < 80 || r.height < 60) { hide(); return; }
    // fixed 定位，跟随视频右上角；不修改页面 DOM 结构。
    btn.style.display = 'block';
    var width = btn.offsetWidth || 116;
    btn.style.left = Math.max(8, Math.min(r.right, window.innerWidth) - width - 8) + 'px';
    btn.style.top = Math.max(8, r.top + 8) + 'px';
  }

  /* 1.5.48：找到「用户鼠标所在这个 video」对应的单条内容地址，而不是整页地址。
   * 只读 DOM 属性与链接，不点击、不发请求、不改 DOM。
   * 小红书：取笔记 id，后台注入时只在该笔记对象里找真链，避免拿到上一条视频；
   * YouTube：把 watch / shorts / 短链归一化，避免把首页整页交给 yt-dlp。 */
  function videoContext(v) {
    var host = String(location.hostname || '').toLowerCase();
    var res = { noteId: '', noteUrl: '' };
    var pathId = Core.noteIdOf(location.pathname);
    var n = v, d = 0;
    while (n && d < 10) {
      try {
        if (n.getAttribute) {
          var href = (n.tagName === 'A') ? (n.getAttribute('href') || '') : '';
          if (!href) {
            var a = n.querySelector ? n.querySelector(
              'a[href*="/explore/"], a[href*="/discovery/item/"], a[href*="/item/"], ' +
              'a[href*="watch?v="], a[href*="/shorts/"], a[href*="youtu.be/"]') : null;
            href = a ? (a.getAttribute('href') || '') : '';
          }
          if (/xiaohongshu/.test(host)) {
            var id = Core.noteIdOf(href);
            if (id) {
              res.noteId = id;
              if (id !== pathId) {
                try { res.noteUrl = new URL(href, location.href).href; } catch (e) {}
              }
              break;
            }
          } else if (/youtube|youtu\.be/.test(host)) {
            var yu = Core.youtubeUrlOf(href, location.href);
            if (yu) { res.noteUrl = yu; break; }
          }
          var did = n.getAttribute('data-note-id') || n.getAttribute('note-id');
          if (did) res.noteId = Core.cleanId(did) || res.noteId;
        }
      } catch (e) {}
      n = n.parentElement; d++;
    }
    if (!res.noteId) res.noteId = pathId;
    if (!res.noteUrl) {
      res.noteUrl = (/youtube|youtu\.be/.test(host))
        ? (Core.youtubeUrlOf(location.href, location.href) || location.href)
        : location.href;
    }
    return res;
  }

  function hostHint(video) {
    var h = String(location.hostname || '').toLowerCase();
    return /xiaohongshu/.test(h) ? 'xiaohongshu'
      : /douyin/.test(h) ? 'douyin' : '';
  }

  /* 1.5.46：独立结果条。它不参与 hover 显隐，成功 / 失败 / 超时都留在屏幕上，
   * 用户不会再遇到「提交中之后什么都不显示」。只挂自己的前缀元素，渲染用 textContent。 */
  function ensureStatus() {
    if (statusEl && statusEl.isConnected) return statusEl;
    var el = document.createElement('div');
    el.className = PREFIX + '-status';
    el.style.display = 'none';
    var t = document.createElement('div');
    t.className = PREFIX + '-status-text';
    var x = document.createElement('span');
    x.className = PREFIX + '-status-close';
    x.setAttribute('role', 'button');
    x.textContent = '×';
    x.addEventListener('click', function () {
      el.style.display = 'none';
      if (showStatus.timer) { clearTimeout(showStatus.timer); showStatus.timer = 0; }
    }, false);
    el.appendChild(t);
    el.appendChild(x);
    try { document.body.appendChild(el); } catch (e) { return null; }
    statusEl = el;
    return el;
  }

  function showStatus(r, ms) {
    var el = ensureStatus();
    if (!el) return;
    el.className = PREFIX + '-status ' + (r.kind || 'wait');
    var body = el.querySelector('.' + PREFIX + '-status-text');
    if (body) body.textContent = String(r.text || '');
    el.style.display = 'block';
    if (showStatus.timer) { clearTimeout(showStatus.timer); showStatus.timer = 0; }
    // ms 为 0 表示等待态，直到结果或超时兜底再收起。
    if (ms) showStatus.timer = setTimeout(function () { el.style.display = 'none'; }, ms);
  }

  function onClick() {
    if (pending) return;   // 防重复提交
    var v = Core.pickTarget(activeVideo, hovered);
    if (!v) { showStatus({ kind: 'err', text: '请把鼠标移到视频上，再点下载按钮' }, 8000); return; }
    var ctx = videoContext(v);
    var href = ctx.noteUrl || location.href;
    var pageUrl = /^https?:\/\//i.test(href) ? href : '';
    if (!pageUrl) { showStatus({ kind: 'err', text: '当前页面地址不可用' }, 8000); return; }
    var hint = hostHint(v);
    if (!hint) {
      // X 信息流：回溯单帖，让后台走 page 模式（yt-dlp 解析单帖）。
      var article = null;
      try { article = v.closest ? v.closest('article') : null; } catch (e) {}
      var link = article ? article.querySelector('a[href*="/status/"]') : null;
      if (link) pageUrl = Core.postUrlOf(link.getAttribute('href'), pageUrl);
    }
    // 1.5.47：优先读页面真实笔记标题（meta / #detail-title / h1），
    // 不再把「小红书_沪ICP备…」这类站点通用 title 当文件名。
    var payload = Core.payloadOf(pageUrl, Core.titleFromDom(document), hint, ctx.noteId);
    pending = true;
    flash('提交中…');
    showStatus({ kind: 'wait', text: '正在提交到本机下载服务…' }, 0);
    pendingTimer = setTimeout(function () {
      if (!pending) return;
      pending = false;
      pendingTimer = 0;
      flash('未响应');
      showStatus(Core.timeoutTextOf(), 20000);
    }, 15000);
    try {
      chrome.runtime.sendMessage({ type: 'VDL_HOVER_DOWNLOAD', payload: payload }, function (res) {
        var lastErr = chrome.runtime && chrome.runtime.lastError;
        void lastErr; // 读取并吞掉端口关闭错误，避免 Unchecked lastError
        if (!pending) return;  // 超时兜底已经处理
        pending = false;
        if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = 0; }
        var r = Core.resultTextOf(res);
        if (lastErr && r.kind === 'err') r.text += '\n（' + String(lastErr.message || lastErr) + '）';
        flash(res && res.ok ? '已提交' : '提交失败');
        showStatus(r, r.kind === 'ok' ? 9000 : 18000);
      });
    } catch (e) {
      pending = false;
      if (pendingTimer) { clearTimeout(pendingTimer); pendingTimer = 0; }
      flash('提交失败');
      showStatus({ kind: 'err', text: '无法联系后台：' + String(e && e.message || e) }, 18000);
    }
  }

  function flash(text) {
    var label = btn && btn.querySelector('.' + PREFIX + '-label');
    if (!label) return;
    label.textContent = text;
    if (flash.timer) clearTimeout(flash.timer);
    flash.timer = setTimeout(function () {
      label.textContent = Core.labelOf(false);
    }, 2600);
  }

  function onMove(e) {
    if (!enabled || !e || !e.target) return;
    var v = e.target.nodeType === 1 && Core.isVideo(e.target) ? e.target : null;
    if (!v) return;
    cancelHide();
    hovered = v;
    activeVideo = v;
    var hint = hostHint(v);
    var label = btn && btn.querySelector('.' + PREFIX + '-label');
    if (label) label.textContent = Core.labelOf(!!hint);
    place(v);
  }
  function onOut(e) {
    // 只清视觉状态；activeVideo 必须保留，否则鼠标移到浮层按钮上时
    // 点击目标就没了（1.5.43 修复：按钮点了没反应）。
    if (!e || e.target === hovered) { hovered = null; scheduleHide(); }
  }
  function onScroll() {
    var v = Core.pickTarget(activeVideo, hovered);
    if (v && btn && btn.style.display !== 'none') place(v);
  }

  function scan() {
    scanScheduled = false;
    if (!enabled) return;
    var vs = [];
    try { vs = document.querySelectorAll('video'); } catch (e) { return; }
    if (vs.length) {
      ensureBtn();
      // 尝试给页面里尚未播放/无控制的 video 补画中画前的可见性判断由 place 完成。
    }
  }
  function scheduleScan() {
    if (scanScheduled) return;
    scanScheduled = true;
    if (window.requestAnimationFrame) window.requestAnimationFrame(scan);
    else setTimeout(scan, 50);
  }

  function start() {
    readCfg();
    ensureBtn();
    scan();
    if (chrome.storage && chrome.storage.onChanged) {
      try {
        chrome.storage.onChanged.addListener(function (changes, area) {
          if (area === 'local' && changes[Core.STORE_KEY]) {
            enabled = Core.enabledOf(changes[Core.STORE_KEY].newValue);
            if (!enabled) hide();
          }
        });
      } catch (e) {}
    }
    document.addEventListener('mouseover', onMove, true);
    document.addEventListener('mouseout', onOut, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll, false);
    if (typeof MutationObserver !== 'undefined') {
      try {
        var mo = new MutationObserver(function () {
          attempts++;
          if (attempts <= 40) scheduleScan();
        });
        mo.observe(document.documentElement || document.body, { childList: true, subtree: true });
      } catch (e) {}
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();

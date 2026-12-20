/*
 * TapePost · 今日热点桥接 / 页面扫描（ISOLATED world，1.5.38）
 * ---------------------------------------------------------------
 * 1) 把 MAIN world hot-capture.js 旁听到的公开帖子转交给后台；
 * 2) 后台 alarm 或面板点「立即检索」发来 HOT_SCAN 时，只读当前 X 页面上
 *    已经渲染出来的帖子卡片（正文 / 作者 / 时间 / 公开互动数），补进榜单；
 * 3) 页面可见时每 20 秒轻量扫一次、滚动时节流补扫，保证虚拟列表不漏。
 *
 * 不注入任何 DOM、不改 X 官方布局、不主动发请求、不模拟点击、不读凭证；
 * 数据只通过扩展内部消息发到本机 background.js。
 */
(function () {
  'use strict';
  function attach(session) {
  const chrome = session ? session.api : globalThis.chrome;
  const listen = session ? session.on : (el, ...args) => el.addEventListener(...args);
  const repeat = session ? session.interval : (...args) => setInterval(...args);

  if (window.__tapeHotWatch) return;
  window.__tapeHotWatch = true;
  if (session) session.dispose(() => { delete window.__tapeHotWatch; });

  var Core = window.HotCore;
  if (!Core) return;
  var TAG = '__tapeHot';
  var SCAN_CAP = 60;
  var pending = [];
  var flushTimer = 0;
  var dead = false;

  /* 1.5.60：本页只读的「帖子 id → 浏览量」映射，供 content.js 的 x-enhance.js
   * （帖子访问量徽标）读取。X 2026 时间线 DOM 不再渲染浏览数，但 X 自己的
   * GraphQL 响应里仍带 views.count：被动旁听到的会进 noteViews；页面加载时
   * 先从本机快照回填，刷新后不用等接口返回。 */
  var viewsMap = Object.create(null);
  window.__tapeViews = viewsMap;
  function notifyViews() {
    try { window.dispatchEvent(new CustomEvent('tp-views-updated')); } catch (e) {}
  }
  function noteViews(items) {
    if (!items || !items.length) return;
    var changed = false;
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      var id = String(it.id || '').replace(/[^0-9]/g, '');
      var v = Number(it.views) || 0;
      if (id && v > 0 && v > (viewsMap[id] || 0)) { viewsMap[id] = v; changed = true; }
    }
    if (changed) notifyViews();
  }
  if (session) {
    session.dispose(function () {
      if (window.__tapeViews === viewsMap) window.__tapeViews = null;
      notifyViews();
    });
  }
  try {
    chrome.storage.local.get(['tapeHotStateV1'], function (r) {
      void (chrome.runtime && chrome.runtime.lastError);
      var st = r && r.tapeHotStateV1;
      if (!st || !st.items) return;
      var list = [];
      for (var k in st.items) { if (Object.prototype.hasOwnProperty.call(st.items, k)) list.push(st.items[k]); }
      noteViews(list);
    });
  } catch (e) {}

  function swallow(e) {
    dead = /Extension context invalidated|Receiving end does not exist/i.test(String((e && e.message) || e || '')) || dead;
  }
  function toBg(msg, cb) {
    try {
      chrome.runtime.sendMessage(msg, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        if (cb) { try { cb(); } catch (e) {} }
      });
    } catch (e) { swallow(e); }
  }
  function flushPending() {
    flushTimer = 0;
    var batch = pending;
    pending = [];
    if (!batch.length || dead) return;
    toBg({ type: 'HOT_INGEST', items: batch, source: 'mixed' });
  }
  function sendIngest(items) {
    if (!items || !items.length || dead) return;
    noteViews(items);
    for (var i = 0; i < items.length; i++) pending.push(items[i]);
    if (pending.length > 400) pending.splice(0, pending.length - 400);
    if (!flushTimer) flushTimer = setTimeout(flushPending, 250);
  }

  /* ---------- DOM 扫描：只读 X 自己渲染出来的 article ---------- */
  function firstNum(s) {
    var m = String(s || '').match(/([\d][\d,.]*)\s*(万|亿|[KMB])?/i);
    return m ? Core.toCount(m[1] + (m[2] || '')) : 0;
  }
  function metrics(el) {
    var out = { replies: 0, reposts: 0, likes: 0, views: 0 };
    var labels = el.querySelectorAll('[aria-label]');
    var re = /([\d][\d,.]*)\s*(万|亿|[KMB])?\s*(Replies|Reposts|Likes|Views|回复|转推|喜欢|浏览|查看|点赞)/gi;
    for (var i = 0; i < labels.length; i++) {
      var s = '';
      try { s = labels[i].getAttribute('aria-label') || ''; } catch (e) {}
      var m;
      re.lastIndex = 0;
      while ((m = re.exec(s))) {
        var n = Core.toCount(m[1] + (m[2] || ''));
        var k = String(m[3] || '').toLowerCase();
        if (/repl|回复/.test(k)) out.replies = Math.max(out.replies, n);
        else if (/repost|retweet|转推/.test(k)) out.reposts = Math.max(out.reposts, n);
        else if (/like|喜欢|点赞/.test(k)) out.likes = Math.max(out.likes, n);
        else if (/view|浏览|查看/.test(k)) out.views = Math.max(out.views, n);
      }
    }
    // X 改版后数字可能只在按钮内文本里，aria-label 只有动作名
    ['reply', 'retweet', 'like'].forEach(function (t) {
      var key = t === 'reply' ? 'replies' : (t === 'retweet' ? 'reposts' : 'likes');
      var n = el.querySelector('[data-testid="' + t + '"]');
      if (!n) return;
      var btn = n.closest ? n.closest('[role="button"]') : null;
      var raw = '';
      try { raw = (btn || n.parentElement || n).innerText || ''; } catch (e) {}
      out[key] = Math.max(out[key], firstNum(raw));
    });
    var an = el.querySelector('a[href*="/analytics"]');
    if (an) {
      var av = '';
      try { av = an.getAttribute('aria-label') || an.innerText || ''; } catch (e) {}
      out.views = Math.max(out.views, firstNum(av));
    }
    return out;
  }
  function statusLink(el) {
    var links = el.querySelectorAll('a[href*="/status/"]');
    for (var i = 0; i < links.length; i++) {
      var href = '';
      try { href = links[i].getAttribute('href') || ''; } catch (e) {}
      var m = href.match(/^\/([A-Za-z0-9_]{1,20})\/status\/(\d{5,30})/);
      if (m) return { author: m[1], id: m[2], url: 'https://x.com' + href.split('?')[0] };
    }
    return null;
  }
  function scanDom() {
    var out = [];
    var arts = document.querySelectorAll('article[data-testid="tweet"], article');
    for (var i = 0; i < arts.length && out.length < SCAN_CAP; i++) {
      var el = arts[i];
      var link = statusLink(el);
      if (!link) continue;
      var bodyEl = el.querySelector('[data-testid="tweetText"]') || el.querySelector('[lang]');
      var body = '';
      try { body = bodyEl ? (bodyEl.innerText || bodyEl.textContent || '') : ''; } catch (e) {}
      if (!body || body.length < 4) continue;
      var name = '';
      var un = el.querySelector('[data-testid="User-Name"]');
      if (un) {
        try { name = String(un.innerText || '').split('\n')[0].trim().slice(0, 60); } catch (e) {}
      }
      var created = 0;
      var tm = el.querySelector('time');
      if (tm) {
        try { created = tm.getAttribute('datetime') || tm.dateTime || 0; } catch (e) {}
      }
      var mt = metrics(el);
      out.push({
        id: link.id, url: link.url, author: link.author, name: name,
        text: body.slice(0, 1200), createdAt: created,
        likes: mt.likes, replies: mt.replies, reposts: mt.reposts, views: mt.views,
        source: 'dom'
      });
    }
    return out;
  }
  /* ---------- 1.5.40 / 1.5.59：X 榜单趋势词只读采集 ----------
   * 读 X 页面自己渲染出来的 [data-testid="trend"]：首页右栏 What's happening、
   * 探索页各 tab 都算；不滚动、不点击、不发请求。拿不到的字段一律留空，
   * 绝不猜数字或估算热度；推广 / 广告位跳过。 */
  function scanTrends() {
    var nodes = document.querySelectorAll('[data-testid="trend"]');
    var out = [], seen = Object.create(null);
    for (var i = 0; i < nodes.length && out.length < 50; i++) {
      var el = nodes[i];
      var texts = [];
      var labels = el.querySelectorAll('[dir="ltr"]');
      for (var j = 0; j < labels.length; j++) {
        var raw = '';
        try { raw = String(labels[j].textContent || '').replace(/\s+/g, ' ').trim(); } catch (e) {}
        if (raw && texts.indexOf(raw) === -1) texts.push(raw);
      }
      if (!texts.length) {
        try {
          texts = String(el.innerText || '').split('\n').map(function (x) {
            return x.replace(/\s+/g, ' ').trim();
          }).filter(Boolean);
        } catch (e) { texts = []; }
      }
      if (!texts.length) continue;
      if (/Promoted|推广|赞助|广告/i.test(texts.join(' '))) continue;
      var name = '', category = '', count = 0;
      for (var k = 0; k < texts.length; k++) {
        var t = texts[k];
        if (/^[\d\s.,+%·—-]+$/.test(t)) continue;
        if (/posts?\b|条帖子|条推文/i.test(t) && /\d/.test(t)) {
          count = Math.max(count, Core.toCount(t));
          continue;
        }
        if (/^(Trending|Sports|Entertainment|News|Only on X|Politics|Technology|Business|Science|Health|趋势|正在流行|体育|娱乐|新闻|政治|科技|商业|热点|推荐)/i.test(t) ||
            /\s·\s/.test(t)) {
          if (!category) category = t.slice(0, 40);
          continue;
        }
        if (!name) name = t;
      }
      if (!name) name = texts[0];
      name = String(name || '').slice(0, 80);
      if (!name || /^[\d\s.,+%·—-]+$/.test(name) || seen[name]) continue;
      seen[name] = 1;
      var url = '';
      var a = el.querySelector('a[href*="/search?q="]');
      if (a) { try { url = String(a.getAttribute('href') || ''); } catch (e) {} }
      out.push({ name: name, rank: out.length + 1, category: category, count: count, url: url });
    }
    return out;
  }
  function sendTrends(items) {
    if (!items || !items.length || dead) return;
    toBg({ type: 'HOT_TRENDS', items: items });
  }
  var diagLog = [];
  function sendDiag(items) {
    if (!items || !items.length || dead) return;
    for (var i = 0; i < items.length; i++) diagLog.push(items[i]);
    if (diagLog.length > 40) diagLog.splice(0, diagLog.length - 40);
    try {
      chrome.storage.local.set({ tapeHotDebugV1: { at: Date.now(), items: diagLog.slice(-40) } }, function () {
        void (chrome.runtime && chrome.runtime.lastError);
      });
    } catch (e) {}
  }

  function scanAndSend() {
    if (dead || document.hidden) return;
    var items = [];
    try { items = scanDom(); } catch (e) { items = []; }
    if (items.length) sendIngest(items);
    try { sendTrends(scanTrends()); } catch (e) {}
  }

  /* ---------- 1) MAIN world 的被动旁听数据 ---------- */
  listen(window, 'message', function (event) {
    if (event.source !== window) return;
    var d = event.data;
    if (!d || d[TAG] !== true) return;
    if (d.type === 'TAPEHOT_DATA') sendIngest(d.items);
    else if (d.type === 'TAPEHOT_TRENDS') sendTrends(d.items);
    else if (d.type === 'TAPEHOT_VIEWS') noteViews(d.items);
    else if (d.type === 'TAPEHOT_DIAG') sendDiag(d.items);
  });

  /* ---------- 2) 后台定时检索 / 面板「立即检索」 ---------- */
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'HOT_SCAN') return false;
      var items = [], trends = [];
      try { items = scanDom(); sendIngest(items); } catch (e) {}
      try { trends = scanTrends(); sendTrends(trends); } catch (e) {}
      try { sendResponse({ ok: true, scanned: items.length, trends: trends.length }); } catch (e) {}
      try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) {}
      return true;
    });
  } catch (e) {}

  /* ---------- 3) 页面可见时的轻量自动补扫 ---------- */
  try {
    setTimeout(scanAndSend, 2500);
    repeat(function () { if (!dead) scanAndSend(); }, 20000);
    var scrollTimer = 0;
    listen(window, 'scroll', function () {
      if (dead || scrollTimer) return;
      scrollTimer = setTimeout(function () { scrollTimer = 0; scanAndSend(); }, 1200);
    }, { passive: true });
  } catch (e) {}
  }
  if (typeof TapeCreator !== 'undefined') TapeCreator.bind(attach);
  else attach(null);
})();

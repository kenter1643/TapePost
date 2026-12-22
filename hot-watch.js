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
  const {scanDom,scanTrends} = globalThis.TapeHotReader(session?.account);
  if (!scanDom) return;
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

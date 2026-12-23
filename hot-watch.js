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
  /* 1.5.72：浏览流速采样。window.__tapeFlow[id].s = [[时间, 浏览量], ...] 交给
   * x-enhance 算每小时流速；同一账号的样本存本机 tapeViewFlowV1，刷新后续接。
   * 只记页面已读到的公开浏览量，不主动发请求；最多 200 帖 × 12 个时间点。 */
  var FLOW_KEY = 'tapeViewFlowV1';
  var FLOW_GAP = 2 * 60000;
  var FLOW_MAX_POINTS = 12;
  var FLOW_KEEP_ITEMS = 200;
  var flowMap = Object.create(null);
  window.__tapeFlow = flowMap;
  var dirtyFlow = Object.create(null);
  var flowTimer = 0;
  function flowMerge(a, b) {
    var A = Array.isArray(a) ? a : [], B = Array.isArray(b) ? b : [];
    var out = [], i = 0, j = 0;
    while (i < A.length || j < B.length) {
      var x = i < A.length ? A[i] : null, y = j < B.length ? B[j] : null, p;
      if (x && y) {
        if (x[0] < y[0]) { p = [x[0], x[1]]; i++; }
        else if (y[0] < x[0]) { p = [y[0], y[1]]; j++; }
        else { p = [x[0], Math.max(x[1], y[1])]; i++; j++; }
      } else if (x) { p = [x[0], x[1]]; i++; }
      else { p = [y[0], y[1]]; j++; }
      out.push(p);
    }
    return out.slice(-FLOW_MAX_POINTS);
  }
  function flushFlow() {
    var ids = Object.keys(dirtyFlow);
    dirtyFlow = Object.create(null);
    if (!ids.length || dead) return;
    var snap = {};
    for (var i = 0; i < ids.length; i++) {
      var ent = flowMap[ids[i]];
      if (ent && ent.s && ent.s.length) snap[ids[i]] = ent.s.slice(-FLOW_MAX_POINTS);
    }
    if (!Object.keys(snap).length) return;
    try {
      chrome.storage.local.get([FLOW_KEY], function (r) {
        void (chrome.runtime && chrome.runtime.lastError);
        var cur = r && r[FLOW_KEY];
        var items = (cur && cur.items && typeof cur.items === 'object') ? cur.items : {};
        for (var id in snap) {
          if (!Object.prototype.hasOwnProperty.call(snap, id)) continue;
          var old = items[id];
          items[id] = { s: flowMerge(old && old.s, snap[id]) };
        }
        var keys = Object.keys(items);
        if (keys.length > FLOW_KEEP_ITEMS) {
          keys.sort(function (a, b) {
            var sa = items[a] && items[a].s, sb = items[b] && items[b].s;
            var ta = (sa && sa.length && sa[sa.length - 1][0]) || 0;
            var tb = (sb && sb.length && sb[sb.length - 1][0]) || 0;
            return ta - tb;
          });
          for (var n = 0; n < keys.length - FLOW_KEEP_ITEMS; n++) delete items[keys[n]];
        }
        var payload = {};
        payload[FLOW_KEY] = { version: 1, updatedAt: Date.now(), items: items };
        try {
          chrome.storage.local.set(payload, function () {
            void (chrome.runtime && chrome.runtime.lastError);
          });
        } catch (e) {}
      });
    } catch (e) {}
  }
  function persistFlowSoon() {
    if (flowTimer || dead) return;
    flowTimer = setTimeout(function () { flowTimer = 0; flushFlow(); }, 2500);
  }
  function noteFlow(id, v, t) {
    var ent = flowMap[id];
    if (!ent) {
      flowMap[id] = { s: [[t, v]] };
      dirtyFlow[id] = 1; persistFlowSoon();
      return;
    }
    var s = ent.s || (ent.s = []);
    var last = s[s.length - 1];
    if (!last) { s.push([t, v]); dirtyFlow[id] = 1; persistFlowSoon(); return; }
    if (v <= last[1]) return;
    if (t - last[0] < FLOW_GAP) { last[1] = v; dirtyFlow[id] = 1; persistFlowSoon(); return; }
    if (t < last[0]) t = last[0] + FLOW_GAP;
    s.push([t, v]);
    if (s.length > FLOW_MAX_POINTS) s.splice(0, s.length - FLOW_MAX_POINTS);
    dirtyFlow[id] = 1; persistFlowSoon();
  }
  function notifyViews() {
    try { window.dispatchEvent(new CustomEvent('tp-views-updated')); } catch (e) {}
  }
  function noteViews(items) {
    if (!items || !items.length) return;
    var changed = false;
    var t = Date.now();
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it) continue;
      var id = String(it.id || '').replace(/[^0-9]/g, '');
      var v = Number(it.views) || 0;
      if (id && v > 0 && v > (viewsMap[id] || 0)) {
        viewsMap[id] = v;
        noteFlow(id, v, t);
        changed = true;
      }
    }
    if (changed) notifyViews();
  }
  if (session) {
    session.dispose(function () {
      if (window.__tapeViews === viewsMap) window.__tapeViews = null;
      if (window.__tapeFlow === flowMap) window.__tapeFlow = null;
      if (flowTimer) { clearTimeout(flowTimer); flowTimer = 0; }
      notifyViews();
    });
  }
  try {
    chrome.storage.local.get(['tapeHotStateV1', FLOW_KEY], function (r) {
      void (chrome.runtime && chrome.runtime.lastError);
      var fs = r && r[FLOW_KEY];
      if (fs && fs.items && typeof fs.items === 'object') {
        for (var id in fs.items) {
          if (!Object.prototype.hasOwnProperty.call(fs.items, id)) continue;
          var raw = fs.items[id] && fs.items[id].s;
          if (!Array.isArray(raw) || !raw.length) continue;
          var clean = [];
          for (var q = 0; q < raw.length; q++) {
            var a = raw[q];
            if (a && isFinite(a[0]) && isFinite(a[1]) && Number(a[0]) > 0 && Number(a[1]) > 0) {
              clean.push([Number(a[0]), Number(a[1])]);
            }
          }
          if (!clean.length) continue;
          clean.sort(function (x, y) { return x[0] - y[0]; });
          clean = clean.slice(-FLOW_MAX_POINTS);
          flowMap[id] = { s: clean };
          var lv = clean[clean.length - 1][1];
          if (lv > (viewsMap[id] || 0)) viewsMap[id] = lv;
        }
      }
      var st = r && r.tapeHotStateV1;
      if (st && st.items) {
        var list = [];
        var hotMerged = false;
        for (var k in st.items) {
          if (!Object.prototype.hasOwnProperty.call(st.items, k)) continue;
          var hotItem = st.items[k];
          if (!hotItem) continue;
          list.push(hotItem);
          /* 1.5.73：把本机热点快照里同一条帖的多点浏览样本并入本机流速采样，
           * 这样首页刚加载、只有一次旁听的新帖也能用以前看到过的点算实时流速；
           * 只有单点或非法样本跳过（不猜、不补）。 */
          var hv = hotItem.viewSamples;
          if (!Array.isArray(hv) || hv.length < 2) continue;
          var hp = [];
          for (var h = 0; h < hv.length; h++) {
            var hpv = hv[h];
            if (!hpv) continue;
            var ht = Number(hpv.t), hval = Number(hpv.v);
            if (isFinite(ht) && isFinite(hval) && ht > 0 && hval > 0) hp.push([ht, hval]);
          }
          if (hp.length < 2) continue;
          hp.sort(function (a, b) { return a[0] - b[0]; });
          var hid = String(hotItem.id || k).replace(/[^0-9]/g, '') || String(k);
          var oldS = flowMap[hid] && flowMap[hid].s;
          flowMap[hid] = { s: flowMerge(oldS, hp) };
          dirtyFlow[hid] = 1;
          var lastHv = flowMap[hid].s[flowMap[hid].s.length - 1][1];
          if (lastHv > (viewsMap[hid] || 0)) viewsMap[hid] = lastHv;
          hotMerged = true;
        }
        noteViews(list);
        if (hotMerged) persistFlowSoon();
      }
      notifyViews();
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

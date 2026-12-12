/*
 * TapePost · 今日热点被动采集器（MAIN world，1.5.38）
 * ---------------------------------------------------------------
 * 只读观察 X 网页客户端「自己已经发出并收到」的 GraphQL 响应，把其中已经
 * 渲染给用户的公开帖子（正文 / 作者 / 发布时间 / 公开互动数）摘出来，
 * 用 window.postMessage 交给 ISOLATED world 的 hot-watch.js。
 *
 * 与 follow-capture.js 一致的硬边界：
 *   - 不发任何请求、不重放、不改参数、不读取 Authorization / ct0 / Cookie /
 *     transaction-id / 任何请求头或凭证；
 *   - 只看 X 自己的 /i/api/graphql、/graphql/ 响应体，用 clone() 读，不影响页面；
 *   - 不上传、不外发，数据只经扩展内部消息落到本机 chrome.storage.local；
 *   - 默认是「被动旁听」，不需要用户先点采集；定时检索由后台 alarm 驱动。
 */
(function () {
  'use strict';
  if (window.__tapeHotCapture) return;
  window.__tapeHotCapture = true;

  var TAG = '__tapeHot';
  var Core = window.HotCore;
  if (!Core) return;
  var MAX_ITEMS = 60;          // 单个响应最多摘 60 条
  var QUEUE_CAP = 300;
  var queue = [];
  var timer = 0;
  var lastAt = 0;

  function apiUrl(u) {
    var s = String(u || '');
    return s.indexOf('/i/api/graphql/') !== -1 || s.indexOf('/graphql/') !== -1;
  }
  function flush() {
    timer = 0;
    var batch = queue;
    queue = [];
    if (!batch.length) return;
    try {
      window.postMessage({ [TAG]: true, type: 'TAPEHOT_DATA', items: batch, source: 'api', at: Date.now() }, '*');
    } catch (e) {}
  }
  function flushNow() {
    try { if (timer) { clearTimeout(timer); timer = 0; } } catch (e) {}
    flush();
  }
  try {
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', function () { if (document.hidden) flushNow(); });
  } catch (e) {}

  /* 从 tweet / tweet_results 节点里取公开字段。X 改版时靠通用结构识别，
   * 不写死 GraphQL 端点名，也不依赖任何私有接口。 */
  function pickHandle(node, legacy) {
    var h = legacy && legacy.user && legacy.user.screen_name;
    if (!h) {
      try { h = node.core.user_results.result.legacy.screen_name; } catch (e) {}
    }
    if (!h) {
      try { h = node.author.user_results.result.legacy.screen_name; } catch (e) {}
    }
    return String(h || '').replace(/^@/, '');
  }
  function pickName(node, legacy) {
    try { return node.core.user_results.result.legacy.name || ''; } catch (e) {}
    try { return legacy.user.name || ''; } catch (e) { return ''; }
  }
  function pickViews(node) {
    try { if (node.views.count) return Core.toCount(node.views.count); } catch (e) {}
    try { if (node.ext_views.count) return Core.toCount(node.ext_views.count); } catch (e) {}
    return 0;
  }
  function extract(node) {
    var legacy = node && node.legacy;
    if (!legacy || typeof legacy !== 'object') return null;
    var body = String(legacy.full_text || legacy.text || '');
    try {
      var long = node.note_tweet.note_tweet_results.result.text;
      if (String(long || '').length > body.length) body = long;
    } catch (e) {}
    if (body.length < 4) return null;
    var id = String(legacy.id_str || node.rest_id || node.conversation_id_str || '').replace(/[^0-9]/g, '');
    if (!id) return null;
    return {
      id: id,
      text: Core.text(body, 1200),
      author: pickHandle(node, legacy),
      name: pickName(node, legacy),
      createdAt: legacy.created_at || 0,
      likes: legacy.favorite_count || 0,
      replies: legacy.reply_count || 0,
      reposts: legacy.retweet_count || 0,
      views: pickViews(node),
      source: 'api'
    };
  }
  function walk(node, out, depth, seen) {
    if (!node || depth > 14 || out.length >= MAX_ITEMS) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length && out.length < MAX_ITEMS; i++) walk(node[i], out, depth + 1, seen);
      return;
    }
    if (typeof node !== 'object') return;
    if (seen.has && seen.has(node)) return;
    if (seen.add) { try { seen.add(node); } catch (e) {} }
    var item = extract(node);
    if (item) out.push(item);
    var keys = Object.keys(node);
    for (var k = 0; k < keys.length && out.length < MAX_ITEMS; k++) {
      var v = node[keys[k]];
      if (v && typeof v === 'object') walk(v, out, depth + 1, seen);
    }
  }
  function handleText(raw, url) {
    if (!raw || raw.length < 40 || raw.length > 8 * 1024 * 1024 || !apiUrl(url)) return;
    var data;
    try { data = JSON.parse(raw); } catch (e) { return; }
    var out = [];
    var seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
    try { walk(data, out, 0, seen); } catch (e) { return; }
    if (!out.length) return;
    for (var i = 0; i < out.length; i++) {
      queue.push(out[i]);
      if (queue.length > QUEUE_CAP) queue.shift();
    }
    lastAt = Date.now();
    if (!timer) timer = setTimeout(flush, 500);
  }

  // ---- fetch：只观察 response，用 clone 读取，绝不影响页面拿到的原响应 ----
  var origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;
  if (origFetch) {
    try {
      window.fetch = function (input, init) {
        var p = origFetch(input, init);
        try {
          var u = typeof input === 'string' ? input : (input && input.url);
          if (apiUrl(u) && p && typeof p.then === 'function') {
            p.then(function (res) {
              try {
                if (!res || typeof res.clone !== 'function') return;
                var ct = '';
                try { ct = String(res.headers && res.headers.get && res.headers.get('content-type') || ''); } catch (e) {}
                if (ct && ct.indexOf('json') === -1 && ct.indexOf('text') === -1) return;
                res.clone().text().then(function (t) { handleText(t, u); }).catch(function () {});
              } catch (e) {}
            }).catch(function () {});
          }
        } catch (e) {}
        return p;
      };
    } catch (e) {
      try { window.fetch = origFetch; } catch (e2) {}
    }
  }

  // ---- XHR：少数接口仍走 XMLHttpRequest，用原型级只读观察兜底 ----
  try {
    var P = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
    if (P && !window.__tapeHotXhrHooked) {
      window.__tapeHotXhrHooked = true;
      var origOpen = P.open, origSend = P.send;
      P.open = function (method, url) {
        try { this.__tapeHotUrl = String(url || ''); } catch (e) {}
        return origOpen.apply(this, arguments);
      };
      P.send = function () {
        try {
          var self = this;
          this.addEventListener('load', function () {
            try {
              if (self.responseType === '' || self.responseType === 'text') {
                handleText(String(self.responseText || ''), self.__tapeHotUrl);
              }
            } catch (e) {}
          });
        } catch (e) {}
        return origSend.apply(this, arguments);
      };
    }
  } catch (e) {}

  // ISOLATED 桥可查询本页旁听状态（面板诊断用，不含响应内容）
  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    var d = event.data;
    if (!d || d[TAG] !== true || d.type !== 'TAPEHOT_CMD' || d.action !== 'ping') return;
    try {
      window.postMessage({ [TAG]: true, type: 'TAPEHOT_PONG', lastAt: lastAt, queued: queue.length }, '*');
    } catch (e) {}
  });
})();

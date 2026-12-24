/*
 * TapePost · X 公开粉丝数被动采集（1.5.85）
 * ---------------------------------------------------------------
 * 从 1.5.85 起「互F管理 / F注F系分析」整体下线，但头像下方显示的
 * 「几万粉」小胶囊仍需要公开粉丝数。本文件是原来采集器里唯一保留下来的
 * 最小能力：只读 X 页面自己已经加载出来的公开响应里的
 * screen_name → followers_count，用 window.postMessage 交给 avatar-fire.js。
 *
 * 硬边界：不主动发请求、不重放请求、不改请求参数、不读任何凭证
 * （Authorization / ct0 / cookie）；不落盘、不外发、不建名单，
 * 数据只在当前标签页内存里存在，关页即丢。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
    return;
  }
  if (root && !root.AvatarCounts) root.AvatarCounts = api;
  // 1.5.86：runCapture 定义在 factory 内部，之前外层直接调用会 ReferenceError，
  // 导致 fetch/XHR 没被接管、粉丝数收不到、头像火圈整圈消失。这里通过 api 调用。
  if (api && typeof api.runCapture === 'function') api.runCapture(api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var HANDLE_RE = /^[A-Za-z0-9_]{1,20}$/;
  var MAX_NODES = 20000;
  var MAX_DEPTH = 24;
  var BANNED_KEYS = /token|secret|cookie|auth|bearer|password|email|phone|ct0|session|key/i;

  function str(v) { return typeof v === 'string' ? v : (v == null ? '' : String(v)); }
  function lowerHandle(v) { return str(v).replace(/^@/, '').trim().toLowerCase(); }
  function validHandle(h) { return HANDLE_RE.test(h); }
  function legacyOf(node) {
    return (node && typeof node.legacy === 'object' && node.legacy) || null;
  }

  /* 递归遍历整棵响应 JSON，仅挑出「公开账号名 + 公开粉丝数」这一对；
   * 兼容 X 新旧两种资料结构（legacy.followers_count / public_metrics.followers），
   * 不认识的字段一律不碰，也不保留其它资料。 */
  function pickCounts(payload, onCount) {
    var data = payload;
    if (typeof data === 'string') {
      try { data = JSON.parse(data); } catch (e) { return []; }
    }
    if (!data || typeof data !== 'object') return [];
    var found = Object.create(null);
    var count = 0;
    var stack = [{ v: data, d: 0 }];
    while (stack.length) {
      var cur = stack.pop();
      if (!cur || cur.d > MAX_DEPTH) continue;
      var v = cur.v;
      if (!v || typeof v !== 'object') continue;
      if (++count > MAX_NODES) break;
      if (!v.__typename || v.__typename === 'User' || v.__typename === 'UserUnion') {
        var profile = legacyOf(v) || v;
        var username = lowerHandle((v.core && v.core.screen_name) || profile.screen_name || v.screen_name);
        var total = profile.followers_count ?? v.followers_count ?? profile.followers ?? v.followers;
        if (total == null && validHandle(username)) {
          // Current X places public metrics in a sibling of core, without legacy.
          for (var field of Object.keys(v)) {
            if (BANNED_KEYS.test(field)) continue;
            var metrics = v[field];
            if (metrics && typeof metrics === 'object' && !Array.isArray(metrics) &&
                !metrics.screen_name && !metrics.core && metrics.followers != null) {
              total = metrics.followers;
              break;
            }
          }
        }
        if (typeof total === 'string' && /^\d+$/.test(total)) total = Number(total);
        if (Number.isSafeInteger(total) && total >= 0 && validHandle(username)) {
          found[username] = total;
          if (typeof onCount === 'function') onCount(username, total);
        }
      }
      if (Array.isArray(v)) {
        for (var i = v.length - 1; i >= 0; i--) stack.push({ v: v[i], d: cur.d + 1 });
      } else {
        var keys = Object.keys(v);
        for (var j = keys.length - 1; j >= 0; j--) stack.push({ v: v[keys[j]], d: cur.d + 1 });
      }
    }
    return Object.keys(found).map(function (h) { return [h, found[h]]; });
  }

  function apiUrl(u) {
    var s = String(u || '');
    return s.indexOf('/i/api/') !== -1 || s.indexOf('/graphql/') !== -1;
  }

  function runCapture(api) {
    if (typeof window === 'undefined' || window.__tapeAvatarCounts) return;
    window.__tapeAvatarCounts = true;
    var ready = false;
    var audience = new Map();
    var timer = 0;
    var TAG = '__tapeAvatar';

    function flush() {
      timer = 0;
      if (!ready || !audience.size) return;
      var entries = Array.from(audience);
      audience.clear();
      try {
        window.postMessage({ __tapeAvatar: true, type: 'TAPE_AVATAR_COUNTS', entries: entries }, location.origin);
      } catch (e) {}
    }
    function queue() {
      if (!ready || timer || !audience.size) return;
      timer = setTimeout(flush, 300);
    }
    function handleText(text, url) {
      if (!apiUrl(url) || !text || text.length < 40 || text.length > 8 * 1024 * 1024) return;
      try {
        api.pickCounts(text, function (handle, total) {
          audience.set(handle, total);
          if (audience.size > 800) audience.delete(audience.keys().next().value);
        });
      } catch (e) { return; }
      queue();
    }

    // fetch：只读 response 的 clone，不影响页面拿到的原响应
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

    // XHR：X 少数接口仍走 XMLHttpRequest，用原型级只读观察兜底
    try {
      var P = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
      if (P && !window.__tapeAvatarXhrHooked) {
        window.__tapeAvatarXhrHooked = true;
        var origOpen = P.open, origSend = P.send;
        P.open = function (method, url) {
          try { this.__tapeAvatarUrl = String(url || ''); } catch (e) {}
          return origOpen.apply(this, arguments);
        };
        P.send = function () {
          try {
            var self = this;
            this.addEventListener('load', function () {
              try {
                if (self.responseType === '' || self.responseType === 'text') {
                  handleText(String(self.responseText || ''), self.__tapeAvatarUrl);
                }
              } catch (e) {}
            });
          } catch (e) {}
          return origSend.apply(this, arguments);
        };
      }
    } catch (e) {}

    // 等 avatar-fire.js 就绪后再送出缓冲的粉丝数（避免 document_start 早于监听器丢失）
    window.addEventListener('message', function (event) {
      if (event.source !== window) return;
      var d = event.data;
      if (!d || d[TAG] !== true || d.type !== 'TAPE_AVATAR_READY' || ready) return;
      ready = true;
      queue();
    });
  }

  return { pickCounts: pickCounts, apiUrl: apiUrl, runCapture: runCapture };
});

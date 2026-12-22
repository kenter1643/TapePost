/*
 * TapePost · X F注F系被动采集器（MAIN world，1.5.23）
 * ---------------------------------------------------------------
 * 名单采集：观察 X 网页客户端「自己已经发出并收到的」F注中 / 粉丝列表
 * 响应，把里面的公开主页资料摘出来，用 window.postMessage 交给 ISOLATED
 * world 的 follow-bridge.js。
 *
 * 明确的边界（与商店隐私政策、Dashboard 权限理由一致）：
 *   - 不主动发任何请求、不重放请求、不改请求参数；
 *   - 不读取 Authorization / ct0 / cookie / transaction-id 等任何凭证；
 *   - 关系信号与头像圈独立于名单采集。公开粉丝数只用于当前页面显示。
 *   - 名单只在用户点了面板「开始采集」后才向扩展传数据（默认 disabled）；
 *     1.5.28 起本页已解析的公开资料会暂存在页面内存，开始采集时补发一次；
 *   - 只在 X 自己的 /i/api/ 响应且当前路径是 following / followers 时处理；
 *   - 不上传、不外发，数据只落到本机 chrome.storage.local。
 *
 * 用「递归 + 通用用户节点识别」（见 follow-core.js）而不是写死 GraphQL
 * 端点名和字段路径，X 前端改版时不需要同步改这里。
 */
(function () {
  'use strict';
  if (window.__tapeFollowCapture) return;
  window.__tapeFollowCapture = true;

  var Core = window.FollowCore;
  if (!Core) return;
  var TAG = '__tapeFollow';
  var RESERVED = /^(i|home|explore|settings|messages|notifications|search|compose|intent|share|login|signup|account|tos|privacy)$/i;
  var stats = { enabled: false, responses: 0, users: 0, lastAt: 0, source: '' };
  var postTimer = 0;
  var pulseTimer = 0;
  var queue = [];

  /* 1.5.32 静默关系旁听：与「开始采集」完全独立，全站 X 页面常开。
   * 只读 X 自己响应里已带的关系标志，不主动发请求、不读凭证、不落名单。
   * 独立消息类型 TAPEFOLLOW_SIGNAL，绝不混进 TAPEFOLLOW_DATA 快照。 */
  var avatarReady = false; // Buffer early timeline responses until document_idle.
  var audience = new Map();
  var signalTimer = 0;
  var signalQueue = [];
  var SIGNAL_BATCH_CAP = 200;
  function flushSignals() {
    signalTimer = 0;
    if (avatarReady && audience.size) {
      window.postMessage({ __tapeFollow: true, type: 'TAPE_AVATAR_COUNTS', entries: Array.from(audience) }, location.origin);
      audience.clear();
    }
    var batch = signalQueue;
    signalQueue = [];
    if (!batch.length) return;
    try {
      window.postMessage({ __tapeFollow: true, type: 'TAPEFOLLOW_SIGNAL', signals: batch }, '*');
    } catch (e) {}
  }
  function observeSignals(text, url) {
    if (!apiUrl(url)) return;
    var signals;
    try { signals = Core.pickRelationSignals(text, function(handle, total) {
      audience.set(handle, total);
      if (audience.size > 800) audience.delete(audience.keys().next().value);
    }); } catch (e) { return; }
    if (!signals.length && !audience.size) return;
    for (var i = 0; i < signals.length; i++) signalQueue.push(signals[i]);
    if (signalQueue.length > SIGNAL_BATCH_CAP * 4) signalQueue.splice(0, signalQueue.length - SIGNAL_BATCH_CAP * 4);
    if (!signalTimer) signalTimer = setTimeout(flushSignals, 400);
  }

  function apiUrl(u) {
    var s = String(u || '');
    return s.indexOf('/i/api/') !== -1 || s.indexOf('/graphql/') !== -1;
  }

  function pageInfo() {
    var p = String(location.pathname || '');
    var low = p.toLowerCase();
    // 兼容 /verified_followers、/followers_you_follow 等变体路径
    var source = low.indexOf('followers') !== -1 ? 'followers'
      : (low.indexOf('following') !== -1 ? 'following' : '');
    if (!source) return { source: '', me: '' };
    var m = p.match(/^\/([A-Za-z0-9_]{1,20})\//);
    var me = m && !RESERVED.test(m[1]) ? Core.lowerHandle(m[1]) : '';
    if (!me) {
      try {
        var a = document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
          document.querySelector('a[href^="/"][data-testid*="Profile"]');
        var h = a && a.getAttribute('href');
        if (h) me = Core.lowerHandle(h.split('?')[0].split('/')[1]);
      } catch (e) {}
    }
    return { source: source, me: me };
  }

  /* 1.5.22：X 有响应但这次没解析出用户（分页里全是已存账号、或响应结构
   * 暂时对不上）时，也要告诉桥接层「X 还在翻页」，否则会被误判成扫描结束。
   * 心跳只带计数与时间戳，不含响应内容、不含任何凭证，500ms 合并一次。 */
  function pulse() {
    if (pulseTimer) return;
    pulseTimer = setTimeout(function () {
      pulseTimer = 0;
      try {
        window.postMessage({ __tapeFollow: true, type: 'TAPEFOLLOW_PULSE',
          stats: Object.assign({}, stats) }, '*');
      } catch (e) {}
    }, 500);
  }

  function emit(users, info) {
    stats.lastAt = Date.now();
    if (!users.length) { pulse(); return; }
    stats.users += users.length;
    queue.push({ source: info.source, me: info.me, users: users });
    if (postTimer) return;
    // 60ms 合并一次，避免同一屏分页产生大量小消息
    postTimer = setTimeout(flush, 60);
  }

  function flush() {
    postTimer = 0;
    var batch = queue;
    queue = [];
    if (!batch.length) return;
    try {
      window.postMessage({ __tapeFollow: true, type: 'TAPEFOLLOW_DATA',
        batches: batch, stats: Object.assign({}, stats) }, '*');
    } catch (e) {}
  }

  // 页面被关闭 / 切到后台前把还没合并发出的尾批立即送出，避免卸载时丢最后一批
  function flushNow() {
    try { if (postTimer) { clearTimeout(postTimer); postTimer = 0; } } catch (e) {}
    try { if (signalTimer) { clearTimeout(signalTimer); signalTimer = 0; } } catch (e) {}
    try { flushSignals(); } catch (e) {}
    flush();
  }
  try {
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) flushNow();
    });
  } catch (e) {}

  /* 1.5.28：本页已解析过的用户只留在页面内存里（不落盘、不外发，关页即丢）。
   * 原因：X 对已加载过的分页不会再请求，全量扫描回到顶部重新滚时，开始扫描
   * 之前就已加载的那批人（列表最上面、也就是最新的F注 / 粉丝）不会再出现在
   * 响应里，会被「全量清理」误判成取F了你。用户点开始后把这份缓存补发一次，
   * 这批人就有了本轮的 seenAt。未开始采集时仍然不向扩展传任何数据。 */
  var MAX_SEEN = 20000;
  var seenCache = Object.create(null);   // key = me|source → { handle: user }
  var seenCount = Object.create(null);
  var live = false;
  function cacheKey(info) { return (info.me || '') + '|' + info.source; }
  function remember(users, info) {
    var k = cacheKey(info);
    var box = seenCache[k] || (seenCache[k] = Object.create(null));
    for (var i = 0; i < users.length; i++) {
      var u = users[i];
      if (!u || !u.handle) continue;
      if (!box[u.handle]) {
        if ((seenCount[k] || 0) >= MAX_SEEN) continue;
        seenCount[k] = (seenCount[k] || 0) + 1;
      }
      box[u.handle] = u;
    }
  }
  function replaySeen() {
    var info = pageInfo();
    if (!info.source) return;
    var box = seenCache[cacheKey(info)];
    if (!box) return;
    var users = Object.keys(box).map(function (h) { return box[h]; });
    if (users.length) emit(users, info);
  }

  function handleText(text, url) {
    if (!text || text.length < 40 || text.length > 8 * 1024 * 1024) return;
    // 1.5.32：静默旁听在页面/开关判断之前，全站所有 X API 响应都看一眼
    try { observeSignals(text, url); } catch (e) {}
    var info = pageInfo();
    if (!info.source || !apiUrl(url)) return;
    var users;
    try { users = Core.pickUsers(text); } catch (e) { if (stats.enabled) pulse(); return; }
    remember(users, info);
    if (!stats.enabled) return;
    stats.responses++;
    stats.source = info.source;
    emit(users, info);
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

  // ---- XHR：X 少数接口仍走 XMLHttpRequest，用原型级只读观察兜底 ----
  try {
    var P = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
    if (P && !window.__tapeFollowXhrHooked) {
      window.__tapeFollowXhrHooked = true;
      var origOpen = P.open, origSend = P.send;
      P.open = function (method, url) {
        try { this.__tapeFollowUrl = String(url || ''); } catch (e) {}
        return origOpen.apply(this, arguments);
      };
      P.send = function () {
        try {
          var self = this;
          this.addEventListener('load', function () {
            try {
              if (self.responseType === '' || self.responseType === 'text') {
                handleText(String(self.responseText || ''), self.__tapeFollowUrl);
              }
            } catch (e) {}
          });
        } catch (e) {}
        return origSend.apply(this, arguments);
      };
    }
  } catch (e) {}

  // ---- 接收 ISOLATED 桥的开关 / 状态查询 ----
  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    var d = event.data;
    if (!d || d[TAG] !== true || d.type !== 'TAPEFOLLOW_CMD') return;
    if (d.action === 'avatarReady' && !avatarReady) {
      avatarReady = true;
      if (audience.size && !signalTimer) signalTimer = setTimeout(flushSignals, 0);
    }
    if (d.action === 'start') { stats.enabled = true; stats.source = pageInfo().source;
      // 只在「关 → 开」时补发一次，桥接层每 1.5 秒的重复 start 不触发
      if (!live) { live = true; replaySeen(); }
    }
    else if (d.action === 'stop') { stats.enabled = false; live = false; flush(); }
    else if (d.action === 'ping') {
      try {
        window.postMessage({ __tapeFollow: true, type: 'TAPEFOLLOW_PONG',
          stats: Object.assign({}, stats), page: pageInfo() }, '*');
      } catch (e) {}
    }
  });
})();

/*
 * TapePost · 今日热点被动采集器（MAIN world，1.5.38）
 * ---------------------------------------------------------------
 * 只读观察 X 网页客户端「自己已经发出并收到」的 GraphQL 响应，把其中已经
 * 渲染给用户的公开帖子（正文 / 作者 / 发布时间 / 公开互动数）摘出来，
 * 用 window.postMessage 交给 ISOLATED world 的 hot-watch.js。
 * 1.5.66：同一个观察点也确认用户自己发帖 / 回复是否成功（CreateTweet 响应里
 * 带回新帖 rest_id 才算成功，只从请求体取 in_reply_to_tweet_id 区分类型），
 * 以 TAPEHOT_SENT 交给 growth-watch.js 计入增长计划。
 *
 * 与 context-capture.js 一致的硬边界：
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
  var MAX_ITEMS = 160;         // 1.5.60：单响应上限放宽（首页时间线一屏 + 预取可能 >60 条）
  var MAX_BYTES = 32 * 1024 * 1024;   // 1.5.60：首页时间线响应可能较大，放宽体积保护但仍拒绝异常响应
  var MAX_DEPTH = 24;
  var QUEUE_CAP = 600;
  var queue = [];
  var trendQueue = [];
  var viewQueue = [];
  var viewSeen = Object.create(null);
  var viewSeenCount = 0;
  /* 1.5.66：增长计划「发送成功」旁听——用户自己点 X 发布 / 回复后，X 会发一条
   * CreateTweet（长文为 CreateNoteTweet）GraphQL 请求；响应里带回新帖 rest_id
   * 才说明真的发出去了。只读请求体里的 in_reply_to_tweet_id 区分发帖 / 评论，
   * 不保存正文、不读凭证、不改请求。 */
  var sentQueue = [];
  var sentSeen = Object.create(null);
  var timer = 0;
  var lastAt = 0;

  /* 1.5.61：借鉴 Refreshing 的做法——不依赖帖子正文解析，把任意 X GraphQL 响应
   * 中带 rest_id + views.count 的对象直接记成「帖子 id → 浏览量」。首页时间线
   * 改版后正文节点形状变了、但浏览量字段仍在；按 id 收集最稳。 */
  function pushView(id, count) {
    if (id === undefined || id === null) return false;
    var k = String(id);
    if (!k) return false;
    var n = Number(count);
    if (!isFinite(n) || n <= 0) return false;
    n = Math.round(n);
    if (viewSeen[k] !== undefined && viewSeen[k] >= n) return false;
    if (viewSeen[k] === undefined) viewSeenCount++;
    viewSeen[k] = n;
    viewQueue.push({ id: k, views: n });
    if (viewQueue.length > QUEUE_CAP) viewQueue.shift();
    if (viewSeenCount > 6000) { viewSeen = Object.create(null); viewSeenCount = 0; }
    return true;
  }
  function collectViews(root) {
    if (!root || typeof root !== 'object') return 0;
    var stack = [root], seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
    var added = 0, steps = 0;
    while (stack.length && steps < 250000) {
      var v = stack.pop(); steps++;
      if (!v || typeof v !== 'object') continue;
      if (Array.isArray(v)) {
        for (var i = v.length - 1; i >= 0; i--) stack.push(v[i]);
        continue;
      }
      if (seen.has(v)) continue;
      if (seen.add) { try { seen.add(v); } catch (e) {} }
      var id = v.rest_id;
      if (typeof id === 'string' || typeof id === 'number') {
        var c = null;
        if (v.views && typeof v.views === 'object' && v.views.count != null) c = v.views.count;
        else if (v.ext_views && typeof v.ext_views === 'object' && v.ext_views.count != null) c = v.ext_views.count;
        if (c != null && c !== '' && pushView(id, c)) added++;
      }
      for (var k in v) {
        if (Object.prototype.hasOwnProperty.call(v, k)) {
          var child = v[k];
          if (child && typeof child === 'object') stack.push(child);
        }
      }
    }
    return added;
  }
  /* 1.5.60：临时诊断（只在本机 chrome.storage.local，随采集一起清理）——记录最近
   * GraphQL 响应的 URL 路径 / 长度 / 摘到的帖子数，用于确认浏览量来源为什么缺。 */
  var diag = [];
  function pushDiag(o) {
    try {
      diag.push(o);
      if (diag.length > 16) diag.shift();
    } catch (e) {}
  }
  function shortPath(u) {
    var s = String(u || '').replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    var m = s.match(/\/graphql\/[^/]+\/([^/]+)/);
    return m ? m[1] : s.slice(0, 80);
  }

  function apiUrl(u) {
    var s = String(u || '');
    return s.indexOf('/i/api/graphql/') !== -1 || s.indexOf('/graphql/') !== -1;
  }
  function isCreateTweetUrl(u) {
    // 1.5.70：新版可能给操作名加后缀（CreateTweetV2 / CreateNoteTweet 等）一并识别
    return /\/(Create(?:Note)?Tweet[A-Za-z0-9_]*)(?:[/?#]|$)/i.test(String(u || ''));
  }
  /* 1.5.70：回复对象从请求体 variables 里任意层级找 in_reply_to_tweet_id（新版可能包在
   * reply / noteTweet / note_tweet 等对象内），只取纯数字 id，不读正文、不读凭证。 */
  function replyIdFromBody(body) {
    try {
      if (!body) return '';
      var b = typeof body === 'string' ? JSON.parse(body) : body;
      if (!b || typeof b !== 'object') return '';
      var v = b.variables && typeof b.variables === 'object' ? b.variables : b;
      var stack = [v], seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
      var steps = 0;
      while (stack.length && steps < 2000) {
        var n = stack.pop(); steps++;
        if (!n || typeof n !== 'object') continue;
        if (seen.has(n)) continue;
        if (seen.add) { try { seen.add(n); } catch (e) {} }
        if (Array.isArray(n)) { for (var i = 0; i < n.length; i++) stack.push(n[i]); continue; }
        var keys = ['in_reply_to_tweet_id', 'reply_to_tweet_id', 'in_reply_to_status_id', 'reply_to_status_id'];
        for (var k = 0; k < keys.length; k++) {
          var id = n[keys[k]];
          if (/^\d{1,25}$/.test(String(id == null ? '' : id))) return String(id);
        }
        for (var key in n) {
          if (!Object.prototype.hasOwnProperty.call(n, key)) continue;
          var child = n[key];
          if (child && typeof child === 'object') stack.push(child);
        }
      }
      return '';
    } catch (e) { return ''; }
  }
  /* 1.5.70：普通帖返回 data.create_tweet，长文（CreateNoteTweet）返回 data.notetweet_create /
   * data.create_note_tweet，结构都是 *create*.tweet_results.result.rest_id；这里不再写死键名，
   * 在 data.data 里按层找第一个带 tweet_results.result.rest_id 的对象。 */
  function createdTweetId(data) {
    try {
      var root = data && data.data;
      if (!root || typeof root !== 'object') return '';
      function idOf(node) {
        if (!node || typeof node !== 'object') return '';
        var tr = node.tweet_results;
        if (tr && typeof tr === 'object' && tr.result) {
          var r = tr.result.tweet && tr.result.tweet.rest_id != null ? tr.result.tweet : tr.result;
          var v = r && r.rest_id != null ? String(r.rest_id) : '';
          if (/^\d{1,25}$/.test(v)) return v;
        }
        return '';
      }
      var pref = ['create_tweet', 'notetweet_create', 'create_note_tweet', 'create_long_tweet'];
      for (var i = 0; i < pref.length; i++) {
        var hit = root[pref[i]] ? idOf(root[pref[i]]) : '';
        if (hit) return hit;
      }
      var stack = [root], seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
      var steps = 0;
      while (stack.length && steps < 3000) {
        var n = stack.pop(); steps++;
        if (!n || typeof n !== 'object') continue;
        if (seen.has(n)) continue;
        if (seen.add) { try { seen.add(n); } catch (e) {} }
        if (Array.isArray(n)) { for (var j = 0; j < n.length; j++) stack.push(n[j]); continue; }
        var got = idOf(n);
        if (got) return got;
        var keys = Object.keys(n);
        for (var ki = 0; ki < keys.length; ki++) {
          var c = n[keys[ki]];
          if (c && typeof c === 'object') stack.push(c);
        }
      }
      return '';
    } catch (e) { return ''; }
  }
  function pushSent(tweet, reply) {
    var t = String(tweet || '');
    if (!/^\d{1,25}$/.test(t)) return false;
    if (sentSeen[t]) return false;
    sentSeen[t] = 1;
    sentQueue.push({ tweet: t, reply: String(reply || '') });
    if (sentQueue.length > 80) sentQueue.shift();
    return true;
  }
  function flush() {
    timer = 0;
    var batch = queue, tbatch = trendQueue, vbatch = viewQueue, sbatch = sentQueue, dbatch = diag;
    queue = []; trendQueue = []; viewQueue = []; sentQueue = []; diag = [];
    if (batch.length) {
      try {
        window.postMessage({ [TAG]: true, type: 'TAPEHOT_DATA', items: batch, source: 'api', at: Date.now() }, '*');
      } catch (e) {}
    }
    if (tbatch.length) {
      try {
        window.postMessage({ [TAG]: true, type: 'TAPEHOT_TRENDS', items: tbatch, source: 'api', at: Date.now() }, '*');
      } catch (e) {}
    }
    if (vbatch.length) {
      try {
        window.postMessage({ [TAG]: true, type: 'TAPEHOT_VIEWS', items: vbatch, source: 'api', at: Date.now() }, '*');
      } catch (e) {}
    }
    if (sbatch.length) {
      try {
        window.postMessage({ [TAG]: true, type: 'TAPEHOT_SENT', items: sbatch, source: 'api', at: Date.now() }, '*');
      } catch (e) {}
    }
    if (dbatch.length) {
      try {
        window.postMessage({ [TAG]: true, type: 'TAPEHOT_DIAG', items: dbatch }, '*');
      } catch (e) {}
    }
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
      try { h = node.core.user_results.result.core.screen_name; } catch (e) {}
    }
    if (!h) {
      try { h = node.author.user_results.result.legacy.screen_name; } catch (e) {}
    }
    return String(h || '').replace(/^@/, '');
  }
  function pickName(node, legacy) {
    try { return node.core.user_results.result.legacy.name || ''; } catch (e) {}
    try { return node.core.user_results.result.core.name || ''; } catch (e) {}
    try { return legacy.user.name || ''; } catch (e) { return ''; }
  }
  function pickViews(node, legacy) {
    try { if (node.views.count) return Core.toCount(node.views.count); } catch (e) {}
    try { if (node.ext_views.count) return Core.toCount(node.ext_views.count); } catch (e) {}
    try { if (legacy && legacy.ext_views && legacy.ext_views.count) return Core.toCount(legacy.ext_views.count); } catch (e) {}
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
      views: pickViews(node, legacy),
      source: 'api'
    };
  }
  /* 1.5.59：X 榜单趋势节点（Explore / 首页右栏 What's happening 的响应里自带）。
   * 只认趋势结构：trend_url / tweet_count / trend_metadata / query 或 __typename 含
   * Trend，且 URL 必须是站内搜索或 hashtag 路径；普通带 url 的用户 / 媒体对象不会被
   * 误收。推广位跳过。1.5.89 起兼容 trend_url 为对象与 name 为栏目说明行的脏数据。 */
  function extractTrendNode(node) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
    var raw = node.trend && typeof node.trend === 'object' ? node.trend : node;
    if (!raw || typeof raw !== 'object') return null;
    var name = String(raw.name == null ? '' : raw.name).replace(/\u200b|\u200c|\u200d|\ufeff/g, '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) return null;
    var kind = String(raw.__typename || raw.typename || '');
    var countRaw = raw.tweet_count != null ? raw.tweet_count : (raw.posts_count != null ? raw.posts_count : raw.trend_count);
    var url = '';
    if (typeof raw.trend_url === 'string') url = raw.trend_url;
    else if (raw.trend_url && typeof raw.trend_url === 'object') url = String(raw.trend_url.url || raw.trend_url.path || '');
    if (!url && typeof raw.url === 'string') url = raw.url;
    var kindHit = /Trend/i.test(kind);
    var urlHit = /^\/(search|hashtag)/.test(url);
    var isTrend = !!(urlHit || raw.trend_url || countRaw != null || raw.trend_metadata || raw.query || (kindHit && name));
    if (!isTrend) return null;
    if (raw.promoted_content || raw.promoted || /promoted/i.test(url)) return null;
    if (Core.trendContextLabel && Core.trendContextLabel(name)) return null;
    if (!urlHit && raw.query) url = '/search?q=' + encodeURIComponent(String(raw.query));
    return {
      name: name,
      category: String(raw.context || raw.category || '').replace(/\s+/g, ' ').trim().slice(0, 40),
      count: countRaw != null ? countRaw : '',
      url: url
    };
  }
  function walk(node, out, depth, seen, trends) {
    if (!node || depth > MAX_DEPTH) return;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i++) {
        if (out.length >= MAX_ITEMS && (!trends || trends.length >= MAX_ITEMS)) break;
        walk(node[i], out, depth + 1, seen, trends);
      }
      return;
    }
    if (typeof node !== 'object') return;
    if (seen.has && seen.has(node)) return;
    if (seen.add) { try { seen.add(node); } catch (e) {} }
    if (trends && trends.length < MAX_ITEMS) {
      var tr = extractTrendNode(node);
      if (tr) trends.push(tr);
    }
    if (out.length < MAX_ITEMS) {
      var item = extract(node);
      if (item) out.push(item);
    }
    var keys = Object.keys(node);
    for (var k = 0; k < keys.length; k++) {
      if (out.length >= MAX_ITEMS && (!trends || trends.length >= MAX_ITEMS)) break;
      var v = node[keys[k]];
      if (v && typeof v === 'object') walk(v, out, depth + 1, seen, trends);
    }
  }
  /* 1.5.60 临时诊断：只统计结构特征，不保存正文/作者/凭证，用于确认家页时间线
   * 响应里到底有没有 legacy.full_text / views.count / 节点形状。 */
  function probe(data) {
    var st = { lt: 0, li: 0, vn: 0, vt: 0, tp: {} };
    var seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
    (function scan(n, d) {
      if (!n || typeof n !== 'object' || d > MAX_DEPTH) return;
      if (seen.has(n)) return;
      try { seen.add(n); } catch (e) {}
      if (Array.isArray(n)) {
        for (var i = 0; i < n.length && i < 300; i++) scan(n[i], d + 1);
        return;
      }
      if (n.legacy && typeof n.legacy === 'object') {
        var b = n.legacy.full_text || n.legacy.text || '';
        if (String(b).length >= 4) {
          st.lt++;
          if (n.legacy.id_str || n.rest_id) st.li++;
          var tn = String(n.__typename || '');
          if (tn) { st.tp[tn] = (st.tp[tn] || 0) + 1; if (Object.keys(st.tp).length > 5) delete st.tp[Object.keys(st.tp).pop()]; }
          if (st.lt === 1) st.lk = Object.keys(n).slice(0, 12).join(',') + ' | ' + Object.keys(n.legacy).slice(0, 16).join(',');
        }
      }
      if (n.views && typeof n.views === 'object' && n.views.count != null) st.vn++;
      if (n.legacy && n.legacy.ext_views && n.legacy.ext_views.count != null) st.vt++;
      for (var k in n) { var v = n[k]; if (v && typeof v === 'object') scan(v, d + 1); }
    })(data, 0);
    return st;
  }
  function handleText(raw, url, body) {
    if (!raw || raw.length < 40 || !apiUrl(url)) return;
    if (raw.length > MAX_BYTES) { pushDiag({ p: shortPath(url), len: raw.length, skip: 'size' }); if (!timer) timer = setTimeout(flush, 500); return; }
    var data;
    try { data = JSON.parse(raw); } catch (e) { pushDiag({ p: shortPath(url), len: raw.length, skip: 'json' }); if (!timer) timer = setTimeout(flush, 500); return; }
    var sentAdded = 0;
    try {
      if (isCreateTweetUrl(url)) {
        var twId = createdTweetId(data);
        if (twId && pushSent(twId, replyIdFromBody(body))) sentAdded = 1;
      }
    } catch (e) {}
    var out = [], trends = [];
    var vadded = 0;
    try { vadded = collectViews(data); } catch (e) {}
    var seen = (typeof WeakSet === 'function') ? new WeakSet() : { has: function () { return false; }, add: function () {} };
    try { walk(data, out, 0, seen, trends); } catch (e) { pushDiag({ p: shortPath(url), len: raw.length, skip: 'walk', vw: vadded }); if (!timer) timer = setTimeout(flush, 500); return; }
    var dg = { p: shortPath(url), len: raw.length, items: out.length, trends: trends.length, vw: vadded };
    try { var pr = probe(data); dg.lt = pr.lt; dg.li = pr.li; dg.vn = pr.vn; dg.vt = pr.vt; dg.tp = pr.tp; if (pr.lk) dg.lk = String(pr.lk).slice(0, 220); } catch (e) {}
    pushDiag(dg);
    if (!out.length && !trends.length && !vadded && !sentAdded) { if (!timer) timer = setTimeout(flush, 500); return; }
    for (var i = 0; i < out.length; i++) {
      queue.push(out[i]);
      if (queue.length > QUEUE_CAP) queue.shift();
    }
    for (var ti = 0; ti < trends.length; ti++) {
      var dup = false;
      for (var qj = 0; qj < trendQueue.length; qj++) {
        if (trendQueue[qj].name === trends[ti].name) { dup = true; break; }
      }
      if (dup) continue;
      trendQueue.push(trends[ti]);
      if (trendQueue.length > QUEUE_CAP) trendQueue.shift();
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
            /* 只取发送请求体用于区分「发帖 / 回复哪条帖子」（in_reply_to_tweet_id），
             * 不读取任何请求头、Cookie 或凭证，也不保存正文。 */
            var bodyP = Promise.resolve('');
            try {
              if (init && typeof init.body === 'string') bodyP = Promise.resolve(init.body);
              else if (init && init.body && typeof init.body.clone === 'function' && typeof init.body.text === 'function') bodyP = init.body.clone().text().catch(function () { return ''; });
              else if (!init && input && typeof input === 'object' && typeof input.clone === 'function' && typeof input.text === 'function') bodyP = input.clone().text().catch(function () { return ''; });
            } catch (e) {}
            p.then(function (res) {
              try {
                if (!res || typeof res.clone !== 'function') return;
                var ct = '';
                try { ct = String(res.headers && res.headers.get && res.headers.get('content-type') || ''); } catch (e) {}
                if (ct && ct.indexOf('json') === -1 && ct.indexOf('text') === -1) return;
                var textP = res.clone().text().catch(function () { return ''; });
                Promise.all([bodyP, textP]).then(function (pair) { handleText(pair[1], u, pair[0]); }).catch(function () {});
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
          var self = this, body = arguments[0];
          var bodyText = typeof body === 'string' ? body : '';
          this.addEventListener('load', function () {
            try {
              if (self.responseType === '' || self.responseType === 'text') {
                handleText(String(self.responseText || ''), self.__tapeHotUrl, bodyText);
              }
            } catch (e) {}
          });
        } catch (e) {}
        return origSend.apply(this, arguments);
      };
    }
  } catch (e) {}

  /* 1.5.61：X 新版首屏 / 详情页有时直接服务端渲染（SSR），没有 GraphQL 响应。
   * 首屏 HTML 的 Relay 数据本来就嵌在页面内联 script 的 value:"{...}" 字符串里，
   * 这里只读已加载的 inline script 文本提取同款 rest_id + views.count（不发请求）。 */
  function extractSsrHtml(html) {
    var src = String(html || ''), marker = 'value:"', idx = 0, added = 0;
    while ((idx = src.indexOf(marker, idx)) !== -1) {
      var start = idx + marker.length, end = start;
      while (end < src.length) {
        if (src.charAt(end) === '\\') { end += 2; continue; }
        if (src.charAt(end) === '"') break;
        end++;
      }
      if (end >= src.length) break;
      try {
        var str = JSON.parse('"' + src.slice(start, end) + '"');
        var data = JSON.parse(str);
        if (data) added += collectViews(data);
      } catch (e) {}
      idx = end + 1;
    }
    return added;
  }
  function scanSsrViews() {
    try {
      var scripts = document.querySelectorAll('script'), added = 0;
      for (var i = 0; i < scripts.length; i++) {
        var t = scripts[i].textContent || '';
        if (t.length > 100 && t.indexOf('value:"') !== -1) added += extractSsrHtml(t);
      }
      if (added) { lastAt = Date.now(); if (!timer) timer = setTimeout(flush, 500); }
    } catch (e) {}
  }
  try {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scanSsrViews);
    else scanSsrViews();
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

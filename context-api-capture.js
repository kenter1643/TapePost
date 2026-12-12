/*
 * TapePost · X 智能互动助手 V2.0 功能集 / 插件 1.5.41
 * context-api-capture.js —— MAIN world 被动旁听（只读，1.5.41）
 * ---------------------------------------------------------------
 * 与 hot-capture.js / follow-capture.js 完全相同的硬边界：
 *   - 只读 X 网页客户端「自己已经发出并收到」的 GraphQL 响应体；
 *   - 不发请求、不重放、不改参数、不读 Authorization / ct0 / Cookie /
 *     transaction-id / 任何请求头或登录凭证；
 *   - 用 clone().text() 读，不影响页面自身；
 *   - 只摘公开字段（正文 / 昵称 / @handle / 简介 / 引用推文 / 公开互动数），
 *     用 window.postMessage 交给 ISOLATED world 的 context-capture.js 合并。
 *
 * 目的：DOM 里读不到的作者简介、引用推文正文、被折叠的评论与长帖上下文，
 * 由 X 自己已经加载的数据补齐；读不到就留空，绝不主动补发请求。
 */
(function () {
  'use strict';
  if (window.__tapeCtxApiCapture) return;
  window.__tapeCtxApiCapture = true;

  var TAG = '__tapeCtx';
  var MAX_ITEMS = 40;
  var queue = [];
  var timer = 0;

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
      window.postMessage({ [TAG]: true, type: 'TAPEOUT_CTX_API', items: batch, at: Date.now() }, '*');
    } catch (e) {}
  }
  function push(x) {
    if (!x) return;
    queue.push(x);
    if (queue.length > 120) queue.splice(0, queue.length - 120);
    if (!timer) timer = setTimeout(flush, 220);
  }
  try {
    window.addEventListener('pagehide', function () { if (timer) { clearTimeout(timer); timer = 0; } flush(); });
    document.addEventListener('visibilitychange', function () { if (document.hidden) { if (timer) { clearTimeout(timer); timer = 0; } flush(); } });
  } catch (e) {}

  function str(v, cap) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, cap || 600);
  }
  function legacyOf(node) {
    try { return node.legacy || (node.tweet_results && node.tweet_results.result && node.tweet_results.result.legacy) || null; } catch (e) { return null; }
  }
  function resultOf(node) {
    try {
      if (node.tweet_results && node.tweet_results.result) return node.tweet_results.result;
      if (node.result) return node.result;
      return node;
    } catch (e) { return node; }
  }
  function handleOf(node, legacy) {
    var h = '';
    try { h = legacy.user && legacy.user.screen_name; } catch (e) {}
    if (!h) try { h = node.core.user_results.result.legacy.screen_name; } catch (e) {}
    if (!h) try { h = node.author.user_results.result.legacy.screen_name; } catch (e) {}
    return String(h || '').replace(/^@/, '');
  }
  function nameOf(node, legacy) {
    var n = '';
    try { n = node.core.user_results.result.legacy.name; } catch (e) {}
    if (!n) try { n = legacy.user && legacy.user.name; } catch (e) {}
    return str(n, 60);
  }
  function bioOf(node) {
    var b = '';
    try { b = node.legacy.description; } catch (e) {}
    if (!b) try { b = node.legacy && node.legacy.description; } catch (e) {}
    if (!b) try { b = node.profile_bio && node.profile_bio.description; } catch (e) {}
    return str(b, 300);
  }
  function tweetNode(node) {
    if (!node || typeof node !== 'object') return null;
    var r = resultOf(node);
    if (!r || r.__typename === 'TweetUnavailable') return null;
    var legacy = legacyOf(r);
    if (!legacy) return null;
    var body = str(legacy.full_text || legacy.text, 900);
    if (!body) return null;
    try {
      var long = r.note_tweet.note_tweet_results.result.text;
      if (str(long, 900).length > body.length) body = str(long, 900);
    } catch (e) {}
    var out = {
      id: String(legacy.id_str || r.rest_id || '').replace(/[^0-9]/g, ''),
      text: body,
      author: nameOf(r, legacy),
      handle: handleOf(r, legacy),
      createdAt: legacy.created_at || 0,
      likes: Number(legacy.favorite_count) || 0,
      replies: Number(legacy.reply_count) || 0,
      reposts: Number(legacy.retweet_count) || 0,
      conversationId: String(legacy.conversation_id_str || ''),
      inReplyTo: String(legacy.in_reply_to_status_id_str || ''),
      isAuthor: false
    };
    try {
      var q = r.quoted_status_result && r.quoted_status_result.result;
      var ql = q && (q.legacy || (q.tweet_results && q.tweet_results.result && q.tweet_results.result.legacy));
      if (ql && (ql.full_text || ql.text)) out.quotedPost = str(ql.full_text || ql.text, 600);
    } catch (e) {}
    try {
      var u = r.core && r.core.user_results && r.core.user_results.result;
      if (u && u.legacy && u.legacy.description) out.bio = str(u.legacy.description, 300);
    } catch (e) {}
    if (!out.bio && r.user && r.user.legacy) out.bio = bioOf(r.user);
    return out;
  }
  /* 递归扫 GraphQL 响应里的 tweet_results / user_results，不写死端点名。 */
  function walk(node, out, depth) {
    if (!node || typeof node !== 'object' || depth > 9 || out.length >= MAX_ITEMS) return;
    if (node.legacy && (node.legacy.full_text || node.legacy.text) && node.rest_id !== undefined ||
        (node.tweet_results && node.tweet_results.result)) {
      var t = tweetNode(node);
      if (t) out.push(t);
    }
    if (node.user_results && node.user_results.result && node.user_results.result.legacy &&
        node.user_results.result.legacy.description) {
      try {
        out.push({
          __user: true,
          handle: str(node.user_results.result.legacy.screen_name, 20),
          name: str(node.user_results.result.legacy.name, 60),
          bio: bioOf(node.user_results.result)
        });
      } catch (e) {}
    }
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length && out.length < MAX_ITEMS; i++) walk(node[i], out, depth + 1);
      return;
    }
    var keys = Object.keys(node);
    for (var j = 0; j < keys.length && out.length < MAX_ITEMS; j++) {
      var v = node[keys[j]];
      if (v && typeof v === 'object') walk(v, out, depth + 1);
    }
  }

  var origFetch = window.fetch;
  if (typeof origFetch !== 'function') return;
  window.fetch = function () {
    var res = origFetch.apply(this, arguments);
    try {
      var u = arguments[0];
      var url = typeof u === 'string' ? u : (u && u.url) || '';
      if (!apiUrl(url)) return res;
      res.then(function (r) {
        try {
          if (!r || !r.ok || typeof r.clone !== 'function') return;
          var ct = '';
          try { ct = r.headers && r.headers.get ? String(r.headers.get('content-type') || '') : ''; } catch (e) {}
          if (ct && ct.indexOf('json') === -1 && ct.indexOf('javascript') === -1 && ct.indexOf('text') === -1) return;
          r.clone().text().then(function (body) {
            try {
              if (!body || body.length > 3000000) return;
              var data = JSON.parse(body);
              var found = [];
              walk(data, found, 0);
              if (found.length) push({ tweets: found.filter(function (x) { return !x.__user; }),
                users: found.filter(function (x) { return x.__user; }) });
            } catch (e) {}
          }).catch(function () {});
        } catch (e) {}
      }).catch(function () {});
    } catch (e) {}
    return res;
  };
  try { Object.defineProperty(window.fetch, '__tapeCtxPassive', { value: true, configurable: true }); } catch (e) {}
})();

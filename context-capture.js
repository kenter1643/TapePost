/*
 * TapePost · X 智能互动助手 V2.0 功能集 / 插件 1.5.41
 * context-capture.js —— X 页面上下文采集（ISOLATED world）
 * ---------------------------------------------------------------
 * 只读取 X 自己已经渲染出来的公开内容：推文正文、评论区、作者昵称/账号/简介、
 * 作者在评论区的回复、引用推文、长帖上下文、图片 alt 与视频标题/字幕。
 * 同时合并 MAIN world context-api-capture.js 被动旁听到的公开字段。
 *
 * 硬边界：不注入任何 DOM、不改 X 官方布局、不模拟点击、不滚动、不主动发请求、
 * 不重放、不改参数、不读取任何登录凭证；数据只经扩展内部事件交给 content.js，
 * 由 content.js 随 GROK_COMMENTS 一起发到本机后台，不上报、不落盘。
 *
 * 通信：监听 window 上的 TAPEOUT_CTX_REQUEST（带 requestId），
 * 回 TAPEOUT_CTX_RESULT；任一环节失败都返回空上下文，由调用方降级为纯 {POST}。
 * 同一 isolated world 里也可直接同步调 window.__tapeCtxCollect(req)。
 */
(function () {
  'use strict';
  if (window.__tapeCtxCapture) return;
  window.__tapeCtxCapture = true;

  var Core = window.CtxCore || null;
  var REQ = 'TAPEOUT_CTX_REQUEST';
  var RES = 'TAPEOUT_CTX_RESULT';
  var TAG = '__tapeCtx';
  var CACHE_TTL = 30000;
  var apiTweets = {};      // id -> tweet
  var apiUsers = {};       // handle -> {bio,name}
  var apiAt = 0;

  function t(v, cap) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, cap || 600);
  }
  function nodeText(n) {
    if (!n) return '';
    try { return n.innerText || n.textContent || ''; } catch (e) { return ''; }
  }
  function toCount(s) {
    var m = String(s || '').match(/([\d][\d,.]*)\s*(万|亿|[KMB])?/i);
    if (!m) return 0;
    var n = parseFloat(String(m[1]).replace(/,/g, ''));
    if (!isFinite(n)) return 0;
    var u = String(m[2] || '').toLowerCase();
    if (u === '万' || u === 'k') n *= 1e4;
    else if (u === '亿') n *= 1e8;
    else if (u === 'm') n *= 1e6;
    else if (u === 'b') n *= 1e9;
    return Math.floor(n);
  }
  function safeHandle(s) {
    return String(s || '').replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 20);
  }
  function now() { return Date.now(); }

  /* ---------- MAIN world 旁听缓存（只读公开字段，30 秒过期） ---------- */
  try {
    window.addEventListener('message', function (e) {
      var d = e && e.data;
      if (!d || d[TAG] !== true || d.type !== 'TAPEOUT_CTX_API') return;
      if (e.source !== window) return;
      var items = Array.isArray(d.items) ? d.items : [];
      for (var i = 0; i < items.length; i++) {
        var tweets = items[i] && items[i].tweets || [];
        var users = items[i] && items[i].users || [];
        for (var j = 0; j < tweets.length; j++) {
          var tw = tweets[j];
          if (tw && tw.id) apiTweets[tw.id] = tw;
        }
        for (var k = 0; k < users.length; k++) {
          var u = users[k];
          if (u && u.handle) apiUsers[safeHandle(u.handle).toLowerCase()] = u;
        }
      }
      apiAt = now();
    });
  } catch (e) {}

  function apiFresh() { return now() - apiAt < CACHE_TTL; }
  function apiById(id) { return apiFresh() && id ? apiTweets[String(id)] || null : null; }
  function apiBio(handle) {
    if (!apiFresh() || !handle) return null;
    return apiUsers[safeHandle(handle).toLowerCase()] || null;
  }

  /* ---------- DOM 读取小工具 ---------- */
  function tweetTextOf(article) {
    var n = article && article.querySelector ? article.querySelector('[data-testid="tweetText"]') : null;
    return t(nodeText(n), 900);
  }
  function userOf(article) {
    var n = article && article.querySelector ? article.querySelector('[data-testid="User-Name"]') : null;
    var s = nodeText(n);
    var m = /@([A-Za-z0-9_]{1,15})/.exec(s);
    var first = s.split(/\n/)[0] || '';
    return { name: t(first, 60), handle: m ? m[1] : '' };
  }
  function metricsOf(article) {
    var out = { likes: 0, replies: 0, reposts: 0 };
    if (!article || !article.querySelector) return out;
    var map = { reply: 'replies', retweet: 'reposts', like: 'likes' };
    Object.keys(map).forEach(function (k) {
      var n = article.querySelector('[data-testid="' + k + '"]');
      if (!n) return;
      var btn = n.closest ? n.closest('[role="button"]') : n.parentElement;
      var raw = (btn && (btn.getAttribute('aria-label') || '') + ' ' + nodeText(btn)) ||
        n.getAttribute('aria-label') || '';
      out[map[k]] = Math.max(out[map[k]], toCount(raw));
    });
    try {
      var labels = article.querySelectorAll('[aria-label]');
      var re = /([\d][\d,.]*)\s*(万|亿|[KMB])?\s*(Replies|Reposts|Likes|Views|回复|转推|喜欢|点赞)/gi;
      for (var i = 0; i < labels.length; i++) {
        var s = labels[i].getAttribute('aria-label') || '', m;
        re.lastIndex = 0;
        while ((m = re.exec(s))) {
          var v = toCount(m[1] + (m[2] || ''));
          var k2 = String(m[3] || '').toLowerCase();
          if (/repl|回复/.test(k2)) out.replies = Math.max(out.replies, v);
          else if (/repost|retweet|转推/.test(k2)) out.reposts = Math.max(out.reposts, v);
          else if (/like|喜欢|点赞/.test(k2)) out.likes = Math.max(out.likes, v);
        }
      }
    } catch (e) {}
    return out;
  }
  function permalinkId(article) {
    try {
      var a = article.querySelector('a[href*="/status/"]');
      var m = /\/status\/(\d+)/.exec(a ? a.getAttribute('href') : '');
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }
  function looksAuthorReply(article, authorHandle) {
    try {
      var sc = article.querySelector('[data-testid="socialContext"]');
      if (sc && /作者|Author|作者本人/i.test(nodeText(sc))) return true;
    } catch (e) {}
    return false;
  }

  function findMain(req) {
    var detail = null;
    try { detail = document.querySelector('[data-testid="tweetDetail"]'); } catch (e) {}
    if (detail) return detail;
    if (req && req.statusId) {
      try {
        var a = document.querySelector('a[href*="/status/' + String(req.statusId).replace(/\D/g, '') + '"]');
        var art = a && a.closest ? a.closest('article') : null;
        if (art) return art;
      } catch (e) {}
    }
    try { return document.querySelector('article[data-testid="tweet"]'); } catch (e) { return null; }
  }

  function collectMedia(main) {
    var out = [];
    if (!main || !main.querySelectorAll) return out;
    try {
      var imgs = main.querySelectorAll('img[alt]');
      for (var i = 0; i < imgs.length && out.length < 6; i++) {
        var alt = t(imgs[i].getAttribute('alt'), 160);
        var src = String(imgs[i].getAttribute('src') || '');
        if (!alt || /profile_images|avatar|Profile photo|个人资料图片/i.test(alt + ' ' + src)) continue;
        out.push('图片：' + alt);
      }
    } catch (e) {}
    try {
      var vids = main.querySelectorAll('video, [data-testid="videoPlayer"], [aria-label*="video" i]');
      for (var j = 0; j < vids.length && out.length < 6; j++) {
        var label = t(vids[j].getAttribute('aria-label') || vids[j].getAttribute('title'), 160);
        if (label) out.push('视频：' + label);
      }
    } catch (e) {}
    try {
      var tracks = main.querySelectorAll('track');
      for (var k = 0; k < tracks.length && out.length < 6; k++) {
        var l = t(tracks[k].getAttribute('label'), 160);
        if (l) out.push('字幕：' + l);
      }
    } catch (e) {}
    return out;
  }

  function collectQuoted(main) {
    if (!main || !main.querySelector) return '';
    try {
      var q = main.querySelector('[data-testid="quoteTweet"] [data-testid="tweetText"]') ||
        main.querySelector('div[role="link"] [data-testid="tweetText"]');
      if (q) return t(nodeText(q), 600);
      // 引用卡片里可能有多个 tweetText，取不是主帖正文的那一条
      var all = main.querySelectorAll('[data-testid="tweetText"]');
      if (all.length > 1) return t(nodeText(all[all.length - 1]), 600);
    } catch (e) {}
    return '';
  }

  function collectThread(main, authorHandle) {
    var out = [];
    if (!/\/status\//.test(location.href) || !authorHandle) return out;
    try {
      var arts = Array.prototype.slice.call(document.querySelectorAll('article[data-testid="tweet"]'));
      for (var i = 0; i < arts.length && out.length < 5; i++) {
        var u = userOf(arts[i]);
        if (!u.handle || u.handle.toLowerCase() !== authorHandle.toLowerCase()) continue;
        var s = tweetTextOf(arts[i]);
        if (!s || s === mainTextCache) continue;
        if (out.indexOf(s) === -1) out.push(s);
      }
    } catch (e) {}
    return out;
  }
  var mainTextCache = '';

  /* ---------- 主采集 ---------- */
  function collect(req) {
    req = req && typeof req === 'object' ? req : {};
    var out = {
      ok: false, source: 'dom', at: now(),
      post: '', author: { name: '', handle: '', bio: '' },
      comments: [], authorReplies: [], quotedPost: '', thread: [], media: [],
      topic: '', targetComment: '', url: t(req.url || location.href, 200), statusId: t(req.statusId, 30)
    };
    try {
      var main = findMain(req);
      if (!main) return out;
      var post = tweetTextOf(main);
      mainTextCache = post;
      var u = userOf(main);
      var byApi = apiById(permalinkId(main) || out.statusId);
      if (byApi) {
        if (!post) post = t(byApi.text, 900);
        if (!u.handle) u.handle = safeHandle(byApi.handle);
        if (!u.name) u.name = t(byApi.author, 60);
        if (byApi.bio) out.author.bio = t(byApi.bio, 300);
        if (byApi.quotedPost) out.quotedPost = t(byApi.quotedPost, 600);
      }
      var bioNode = null;
      try { bioNode = document.querySelector('[data-testid="UserDescription"], [data-testid="UserProfileHeader_Items"] [data-testid="UserDescription"]'); } catch (e) {}
      if (bioNode) out.author.bio = t(nodeText(bioNode), 300);
      if (!out.author.bio) {
        var bioApi = apiBio(u.handle);
        if (bioApi && bioApi.bio) out.author.bio = t(bioApi.bio, 300);
      }
      out.post = post;
      out.author.name = u.name;
      out.author.handle = u.handle;

      /* 评论区：只在推文详情页读，避免把时间线上无关推文当成评论。 */
      var isDetail = /\/status\//.test(location.href) || !!document.querySelector('[data-testid="tweetDetail"]');
      if (isDetail) {
        var arts = Array.prototype.slice.call(document.querySelectorAll('article[data-testid="tweet"]'));
        var seen = {};
        for (var i = 0; i < arts.length && out.comments.length < 60; i++) {
          var art = arts[i];
          var body = tweetTextOf(art);
          if (!body || body === post) continue;
          var uid = permalinkId(art) || String(i);
          if (seen[uid]) continue;
          seen[uid] = 1;
          var cu = userOf(art);
          var mt = metricsOf(art);
          var apiRow = apiById(uid);
          if (apiRow) {
            if (!cu.handle) cu.handle = safeHandle(apiRow.handle);
            if (!cu.name) cu.name = t(apiRow.author, 60);
            mt.likes = Math.max(mt.likes, apiRow.likes || 0);
            mt.replies = Math.max(mt.replies, apiRow.replies || 0);
            mt.reposts = Math.max(mt.reposts, apiRow.reposts || 0);
          }
          var isAuthor = !!(u.handle && cu.handle && cu.handle.toLowerCase() === u.handle.toLowerCase()) ||
            looksAuthorReply(art, u.handle);
          out.comments.push({
            id: uid, text: body, author: cu.name, handle: cu.handle,
            likes: mt.likes, replies: mt.replies, reposts: mt.reposts,
            isAuthor: isAuthor, createdAt: 0
          });
        }
        out.authorReplies = out.comments.filter(function (c) { return c.isAuthor; }).slice(0, 8);
      }

      if (!out.quotedPost) out.quotedPost = collectQuoted(main);
      out.thread = collectThread(main, u.handle);
      out.media = collectMedia(main);
      out.targetComment = t(req.targetText, 600);
      out.topic = '';
      out.ok = true;
    } catch (e) {
      out.ok = false;
      out.error = String(e && e.message || e).slice(0, 120);
    }
    return out;
  }

  /* 同步入口：同一 isolated world 的 content.js 可直接调用，省一次事件往返。 */
  try { window.__tapeCtxCollect = collect; } catch (e) {}

  /* 异步入口：事件 + requestId 匹配；采集失败也回一个空结果，方便调用方超时兜底。 */
  try {
    window.addEventListener(REQ, function (e) {
      var d = e && e.detail;
      if (!d || !d.requestId) return;
      var ctx = collect(d);
      try {
        window.dispatchEvent(new CustomEvent(RES, { detail: { requestId: d.requestId, ctx: ctx } }));
      } catch (e2) {}
    });
  } catch (e) {}

  /* 供扩展页/调试读取采集摘要，不含任何凭证。 */
  try {
    window.__tapeCtxDigest = function () {
      var c = collect({});
      return Core && Core.captureDigest ? Core.captureDigest(c, {}) : {
        comments: c.comments.length, authorReplies: c.authorReplies.length, ok: c.ok
      };
    };
  } catch (e) {}
})();

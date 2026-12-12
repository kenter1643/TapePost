/* TapeOut 多站视频下载 · 页面采集函数（按需注入，不常驻）
 * 这些函数必须自包含：通过 chrome.scripting.executeScript({func}) 注入，
 * 不能引用外部变量。只读页面已渲染内容，不点击、不滚动、不发请求、不改 DOM。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.VdlCapture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* X 信息流页：找正在播放 / 露出最多的视频，回溯它所在 article 的单帖链接。
   * 引用推文嵌套在外层 article 里，取视频之前最后一条带 <time> 的 status 链接。 */
  function findXPostWithVideo() {
    var vh = window.innerHeight;
    function onScreen(el) {
      var r = el.getBoundingClientRect();
      return Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    }
    var videos = [];
    try {
      var all = document.querySelectorAll('article video');
      for (var i = 0; i < all.length; i++) {
        var v = all[i];
        var seen = onScreen(v);
        if (seen > 0) videos.push({ v: v, score: seen + (v.paused ? 0 : 1000000) });
      }
    } catch (e) { return null; }
    videos.sort(function (a, b) { return b.score - a.score; });
    for (var j = 0; j < videos.length; j++) {
      var vv = videos[j].v;
      var article = vv.closest ? vv.closest('article') : null;
      if (!article) continue;
      var links = article.querySelectorAll('a[href*="/status/"]');
      var best = null;
      for (var k = 0; k < links.length; k++) {
        var a = links[k];
        if (!a.querySelector('time')) continue;
        try {
          if (a.compareDocumentPosition(vv) & Node.DOCUMENT_POSITION_FOLLOWING) best = a;
        } catch (e2) { best = a; }
      }
      var href = best ? best.getAttribute('href') : '';
      var m = href && href.match(/^\/([^/]+)\/status\/(\d+)/);
      if (!m) continue;
      var textEl = article.querySelector('[data-testid="tweetText"]');
      var title = ((textEl && textEl.innerText) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      return { url: 'https://x.com/' + m[1] + '/status/' + m[2], title: title || m[1] + '_' + m[2] };
    }
    return null;
  }

  /* 抖音：yt-dlp 常被 a_bogus 签名挡住；从 React fiber 里挖 aweme 的无签名
   * playAddr。带 tk=webid / signature / policy 的链接绑定登录态，给 daemon
   * 的 cookieless curl 会 403，所以只挑干净链接。异步水合，重试约 6 秒。 */
  function grabDouyinStream() {
    function isSigned(u) { return /tk=webid|[?&]signature=|[?&]policy=/.test(u || ''); }
    var href = location.href;
    var modalId = (href.match(/modal_id=(\d+)/) || href.match(/\/video\/(\d+)/) || [])[1] || '';
    function findOnce() {
      var candidates = [], title = '', root = null;
      try {
        var els = document.querySelectorAll('body *');
        for (var i = 0; i < els.length; i++) {
          var keys = Object.keys(els[i]);
          for (var k = 0; k < keys.length; k++) {
            if (/^__reactContainer\$|^__reactFiber\$/.test(keys[k])) { root = els[i][keys[k]]; break; }
          }
          if (root) break;
        }
      } catch (e) { return { clean: '', title: '' }; }
      if (root && modalId) {
        var done = false, scanned = 0;
        function pushList(pa) {
          if (!pa) return;
          if (Array.isArray(pa)) {
            for (var i = 0; i < pa.length; i++) { var u = pa[i] && (pa[i].src || pa[i].url); if (u) candidates.push(u); }
          } else if (pa.urlList) {
            for (var j = 0; j < pa.urlList.length; j++) if (pa.urlList[j]) candidates.push(pa.urlList[j]);
          }
        }
        function dig(o, d) {
          if (done || !o || typeof o !== 'object' || d > 3) return;
          try {
            if ((String(o.awemeId) === modalId || String(o.aweme_id) === modalId) && o.video) {
              var v = o.video;
              pushList(v.playAddr); pushList(v.play_addr);
              if (v.bitRateList) for (var b = 0; b < v.bitRateList.length; b++) pushList(v.bitRateList[b].playAddr);
              title = (o.desc || '').slice(0, 80);
              done = true;
              return;
            }
          } catch (e2) {}
          for (var key in o) {
            try { if (o[key] && typeof o[key] === 'object') dig(o[key], d + 1); } catch (e3) {}
          }
        }
        var stack = [[root, 0]];
        while (stack.length && !done && scanned < 80000) {
          var cur = stack.pop(), node = cur[0], depth = cur[1];
          if (!node || depth > 200) continue;
          scanned++;
          if (node.memoizedProps) dig(node.memoizedProps, 0);
          if (node.child) stack.push([node.child, depth + 1]);
          if (node.sibling) stack.push([node.sibling, depth]);
        }
      }
      var clean = '';
      for (var n = 0; n < candidates.length; n++) {
        if (!isSigned(candidates[n])) { clean = candidates[n]; break; }
      }
      return { clean: clean, title: title };
    }
    var r = findOnce();
    var t = r.title || (document.title || '').replace(/[-—|]\s*抖音.*$/, '').trim();
    return { url: r.clean, title: t };
  }

  /* 带异步重试的版本：用 Promise 在页面里等 React 水合，最多 6 秒。 */
  async function grabDouyinStreamAsync() {
    function isSigned(u) { return /tk=webid|[?&]signature=|[?&]policy=/.test(u || ''); }
    var href = location.href;
    var modalId = (href.match(/modal_id=(\d+)/) || href.match(/\/video\/(\d+)/) || [])[1] || '';
    function findOnce() {
      var candidates = [], title = '', root = null;
      try {
        var els = document.querySelectorAll('body *');
        for (var i = 0; i < els.length; i++) {
          var keys = Object.keys(els[i]);
          for (var k = 0; k < keys.length; k++) {
            if (/^__reactContainer\$|^__reactFiber\$/.test(keys[k])) { root = els[i][keys[k]]; break; }
          }
          if (root) break;
        }
      } catch (e) { return { clean: '', title: '' }; }
      if (root && modalId) {
        var done = false, scanned = 0;
        function pushList(pa) {
          if (!pa) return;
          if (Array.isArray(pa)) {
            for (var i = 0; i < pa.length; i++) { var u = pa[i] && (pa[i].src || pa[i].url); if (u) candidates.push(u); }
          } else if (pa.urlList) {
            for (var j = 0; j < pa.urlList.length; j++) if (pa.urlList[j]) candidates.push(pa.urlList[j]);
          }
        }
        function dig(o, d) {
          if (done || !o || typeof o !== 'object' || d > 3) return;
          try {
            if ((String(o.awemeId) === modalId || String(o.aweme_id) === modalId) && o.video) {
              var v = o.video;
              pushList(v.playAddr); pushList(v.play_addr);
              if (v.bitRateList) for (var b = 0; b < v.bitRateList.length; b++) pushList(v.bitRateList[b].playAddr);
              title = (o.desc || '').slice(0, 80);
              done = true;
              return;
            }
          } catch (e2) {}
          for (var key in o) {
            try { if (o[key] && typeof o[key] === 'object') dig(o[key], d + 1); } catch (e3) {}
          }
        }
        var stack = [[root, 0]];
        while (stack.length && !done && scanned < 80000) {
          var cur = stack.pop(), node = cur[0], depth = cur[1];
          if (!node || depth > 200) continue;
          scanned++;
          if (node.memoizedProps) dig(node.memoizedProps, 0);
          if (node.child) stack.push([node.child, depth + 1]);
          if (node.sibling) stack.push([node.sibling, depth]);
        }
      }
      var clean = '';
      for (var n = 0; n < candidates.length; n++) {
        if (!isSigned(candidates[n])) { clean = candidates[n]; break; }
      }
      return { clean: clean, title: title };
    }
    var r = findOnce();
    for (var retry = 0; retry < 12 && !r.clean; retry++) {
      await new Promise(function (res) { setTimeout(res, 500); });
      r = findOnce();
    }
    var t = r.title || (document.title || '').replace(/[-—|]\s*抖音.*$/, '').trim();
    return { url: r.clean, title: t };
  }

  /* 小红书：1.5.46 多路径只读兜底。
   * 旧版只认 __INITIAL_STATE__.note.noteDetailMap[id].video.media.stream.h264[0].masterUrl，
   * 页面结构一变（或视频在信息流里、状态尚未水合）就返回空地址，后台直接抛错、
   * 请求根本到不了本机服务，页面只显示一瞬「提交中」，表现为「点了没反应」。
   * 现在按 ①页面状态树递归 ②内联 script 文本 ③<video>/<source> ④已加载资源
   * 四条只读路径找真链；不发请求、不点击、不滚动、不改 DOM、不读凭证。
   * 返回 { url, title, source, diag }，diag 只含计数与命中路径，不含任何页面正文。 */
  /* 1.5.48：连着下载第二条笔记时拿到「上一条视频」的真因。
   * 旧版 dig() 从整棵 __INITIAL_STATE__ 递归，而 noteDetailMap 是 SPA 会话里
   * 累积的所有看过的笔记，第一个命中的 stream 往往是最旧那条；标题也会取到
   * 任意对象的 title 字段（例如页脚固定文案），于是文件名全一样、内容还是上一条。
   * 现在：① 悬停层把「当前视频所属笔记 id」由后台 args 传进来，只在那一棵
   * 笔记对象内找流与标题；② 没传时从当前 URL / 当前活跃 video 的祖先链接推断；
   * ③ 所有兜底都优先「当前活跃 video」与「最近一次已加载资源」；
   * ④ 绝不再遍历整棵状态树取第一个匹配。
   * 仍然只读：不发请求、不点击、不滚动、不改 DOM、不读凭证。 */
  function grabXhsStream(noteId) {
    /* 注入函数必须自包含，标题清洗写在本函数内部，不引用模块里的其他符号。 */
    function cleanT(s, max) {
      var t = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ').trim();
      t = t.replace(/[\s_\-—|·]*(沪ICP备|京ICP备|粤ICP备|ICP备|版权所有|©)[\s\S]*$/i, '').trim();
      t = t.replace(/[\s_\-—|·]+(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|西瓜视频|快手|YouTube|Twitter|X|今日头条)([\s_\-—|·]*(你的生活指南|网页版|官网|视频|精选|电脑版)?)?\s*$/i, '').trim();
      t = t.replace(/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣)[\s_\-—|·:：]+/i, '').trim();
      t = t.replace(/^[\s_\-—|·]+|[\s_\-—|·]+$/g, '').trim();
      if (!t || t.length < 2) return '';
      if (/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|首页|发现|推荐|登录|主页|你的生活指南|抖音旗下优质视频平台|优质视频平台|video|NA|未知|无标题)$/i.test(t)) return '';
      return max && t.length > max ? t.slice(0, max) : t;
    }
    function isStream(u) {
      if (typeof u !== 'string' || u.length < 20) return false;
      if (!/^https?:\/\//i.test(u)) return false;
      if (/\.(m3u8|ts|jpg|jpeg|png|webp|gif|svg|json|js|css)(\?|$)/i.test(u)) return false;
      return true;
    }
    function streamLike(u) {
      if (!isStream(u)) return false;
      return /\.mp4(\?|$)/i.test(u) || /\/stream\//i.test(u) || /\/video\//i.test(u) ||
        (/xhscdn\.com/i.test(u) && /media|stream|video|mp4/i.test(u));
    }
    function pickVal(v) {
      if (Array.isArray(v)) {
        for (var a = 0; a < v.length; a++) {
          var item = v[a];
          var cand = typeof item === 'string' ? item
            : (item && (item.url || item.src || item.masterUrl || item.playUrl));
          if (streamLike(cand)) return cand;
        }
      } else if (streamLike(v)) return v;
      return '';
    }
    var STREAM_KEYS = ['masterUrl', 'master_url', 'backupUrls', 'backup_urls',
                       'playAddr', 'play_addr', 'url', 'src'];
    function hintId() {
      return String(noteId == null ? '' : noteId).replace(/[^0-9a-zA-Z]/g, '').slice(0, 40);
    }
    function urlId() {
      try {
        var m = String(location.pathname || '')
          .match(/\/(?:explore|discovery\/item|item)\/([0-9a-fA-F]{16,32})/);
        return m ? m[1] : '';
      } catch (e) { return ''; }
    }
    /* 当前正在看的那一个 video：播放中 > 有进度 > 可见面积，避免拿到列表里缓存的旧元素。 */
    function activeVideo() {
      try {
        var vs = document.querySelectorAll('video'), best = null, score = -1;
        for (var i = 0; i < vs.length; i++) {
          var v = vs[i], sc = 0, r = null;
          try { r = v.getBoundingClientRect(); } catch (e0) {}
          if (!v.paused) sc += 8;
          if (v.currentTime > 0) sc += 4;
          if (r && r.width > 0 && r.height > 0) sc += 2 + Math.min(4, (r.width * r.height) / 200000);
          if (sc > score) { score = sc; best = v; }
        }
        return best;
      } catch (e) { return null; }
    }
    /* 从当前 video 往上找它所属笔记的链接 / 属性，只用来定位，不点击。 */
    function domId(v) {
      if (!v) return '';
      var n = v, d = 0;
      while (n && d < 10) {
        try {
          var a = (n.tagName === 'A') ? n :
            (n.querySelector ? n.querySelector('a[href*="/explore/"], a[href*="/discovery/item/"], a[href*="/item/"]') : null);
          if (a && a.getAttribute) {
            var m = String(a.getAttribute('href') || '')
              .match(/\/(?:explore|discovery\/item|item)\/([0-9a-fA-F]{16,32})/);
            if (m) return m[1];
          }
          if (n.getAttribute) {
            var did = n.getAttribute('data-note-id') || n.getAttribute('note-id');
            if (did && /^[0-9a-fA-F]{16,32}$/.test(String(did))) return String(did);
          }
        } catch (e) {}
        n = n.parentElement; d++;
      }
      return '';
    }
    function noteMap() {
      var names = ['__INITIAL_STATE__', '__NUXT__', '__NEXT_DATA__', '__INITIAL_SSR_STATE__'];
      for (var i = 0; i < names.length; i++) {
        try {
          var r = window[names[i]];
          var nd = r && ((r.note && r.note.noteDetailMap) || r.noteDetailMap);
          if (nd && typeof nd === 'object') return nd;
        } catch (e) {}
      }
      return null;
    }
    function hasStream(o, d) {
      if (!o || typeof o !== 'object' || d > 8) return false;
      for (var k = 0; k < STREAM_KEYS.length; k++) if (pickVal(o[STREAM_KEYS[k]])) return true;
      var ks = Object.keys(o);
      for (var j = 0; j < ks.length && j < 40; j++) {
        var c = o[ks[j]];
        if (c && typeof c === 'object' && hasStream(c, d + 1)) return true;
      }
      return false;
    }
    /* 只返回「当前笔记」对象。没给 id 时取 noteDetailMap 里最后一个含流地址的，
     * 因为 SPA 是按浏览顺序追加，最后一条才是刚打开/正在看的那条。 */
    function pickNote(wanted) {
      var nd = noteMap();
      if (!nd) return null;
      if (wanted) return nd[wanted] || null;
      var keys = Object.keys(nd);
      for (var i = keys.length - 1; i >= 0; i--) {
        if (nd[keys[i]] && hasStream(nd[keys[i]], 0)) return nd[keys[i]];
      }
      return null;
    }
    /* 只在这一棵笔记对象里递归找流；标题只取该笔记自己的 title / desc。 */
    function scanNote(note) {
      var out = { url: '', title: '' }, nodes = 0, seen = null;
      try { seen = new WeakSet(); } catch (e) { seen = null; }
      var body = note && (note.note || note);
      if (body) out.title = cleanT(body.title || body.displayTitle || body.desc, 80);
      function dig(o, d) {
        if (!o || typeof o !== 'object' || d > 9 || nodes > 12000 || out.url) return;
        nodes++;
        if (seen) { if (seen.has(o)) return; seen.add(o); }
        try {
          for (var k = 0; k < STREAM_KEYS.length; k++) {
            var hit = pickVal(o[STREAM_KEYS[k]]);
            if (hit) { out.url = hit; return; }
          }
          var ks = Object.keys(o);
          for (var j = 0; j < ks.length && j < 60 && !out.url; j++) {
            var c = o[ks[j]];
            if (c && typeof c === 'object') dig(c, d + 1);
          }
        } catch (e2) {}
      }
      try { dig(note, 0); } catch (e3) {}
      return out;
    }
    /* 内联 script：优先含当前笔记 id 的那段，否则取最后一段（最新 SSR 数据）。 */
    function fromScripts(wanted) {
      try {
        var ss = document.querySelectorAll('script'), last = '';
        for (var i = 0; i < ss.length && i < 100; i++) {
          var t = ss[i].textContent || '';
          if (!t || t.indexOf('masterUrl') < 0) continue;
          var m = t.match(/masterUrl["']?\s*[:=]\s*["']?(https?:\/\/[^"'\s\\]+)/);
          var u = m && m[1].replace(/\\\//g, '/');
          if (!streamLike(u)) continue;
          if (wanted && t.indexOf(wanted) >= 0) return u;
          last = u;
        }
        return last;
      } catch (e) { return ''; }
    }
    function fromDom(active) {
      try {
        var vs = document.querySelectorAll('video');
        for (var pass = 0; pass < 2; pass++) {
          for (var i = 0; i < vs.length; i++) {
            if (pass === 0 && active && vs[i] !== active) continue;
            var v = vs[i];
            var a = v.getAttribute && v.getAttribute('src'), b = v.currentSrc;
            if (streamLike(a)) return a;
            if (streamLike(b)) return b;
            var srcs = v.querySelectorAll ? v.querySelectorAll('source[src]') : [];
            for (var k = 0; k < srcs.length; k++) {
              var s = srcs[k].getAttribute('src');
              if (streamLike(s)) return s;
            }
          }
        }
      } catch (e) {}
      return '';
    }
    /* 浏览器已加载资源名，倒序取最近一次，纯读 performance 不发请求。 */
    function fromPerf() {
      try {
        var es = performance.getEntriesByType ? performance.getEntriesByType('resource') : [];
        for (var i = es.length - 1; i >= 0; i--) {
          var n = es[i].name || '';
          if (streamLike(n)) return n;
        }
      } catch (e) {}
      return '';
    }
    /* 标题只取当前笔记容器内的标题元素 / meta / document.title，
     * 不再取全局 h1（小红书页脚固定文案会被当成所有笔记的标题）。 */
    function domTitle(active) {
      try {
        var boxes = [], n = active;
        for (var d = 0; n && d < 6; d++) { boxes.push(n); n = n.parentElement; }
        var sels = ['#detail-title', '[data-testid="note-title"]',
                    '.note-content .title', '[data-e2e="video-desc"]'];
        for (var b = 0; b < boxes.length; b++) {
          if (!boxes[b].querySelector) continue;
          for (var i = 0; i < sels.length; i++) {
            var el = boxes[b].querySelector(sels[i]);
            if (el) { var ct = cleanT(el.textContent || el.innerText, 80); if (ct) return ct; }
          }
        }
        var metas = ['meta[property="og:title"]', 'meta[name="twitter:title"]', 'meta[name="title"]'];
        for (var m2 = 0; m2 < metas.length; m2++) {
          var me = document.querySelector && document.querySelector(metas[m2]);
          if (me) { var mt = cleanT(me.getAttribute && me.getAttribute('content'), 80); if (mt) return mt; }
        }
        return cleanT(document.title, 80);
      } catch (e) { return ''; }
    }
    var active = activeVideo();
    var wanted = hintId() || domId(active) || urlId();
    var note = pickNote(wanted);
    var st = note ? scanNote(note) : { url: '', title: '' };
    var r;
    if (st.url) {
      r = { url: st.url, title: st.title, source: 'note', diag: { noteId: wanted, noteFound: true } };
    } else {
      var s = fromScripts(wanted);
      if (s) r = { url: s, title: '', source: 'script', diag: { noteId: wanted, noteFound: !!note } };
      else {
        var dd = fromDom(active);
        if (dd) r = { url: dd, title: '', source: 'dom', diag: { noteId: wanted, noteFound: !!note } };
        else {
          var pp = fromPerf();
          if (pp) r = { url: pp, title: '', source: 'performance', diag: { noteId: wanted, noteFound: !!note } };
          else r = { url: '', title: '', source: '', diag: { noteId: wanted, noteFound: !!note } };
        }
      }
    }
    r.title = cleanT(r.title, 80) || domTitle(active);
    try {
      r.diag = r.diag || {};
      r.diag.videos = document.querySelectorAll('video').length;
    } catch (e) {}
    return r;
  }

  /* 同步版是唯一用于 executeScript 注入的版本：逐次注入由后台控制重试，
   * 不依赖浏览器是否等待注入函数返回的 Promise，结果一定可序列化。 */
  async function grabXhsStreamAsync() {
    var r = grabXhsStream();
    for (var retry = 0; retry < 8 && !r.url; retry++) {
      await new Promise(function (res) { setTimeout(res, 400); });
      r = grabXhsStream();
    }
    return r;
  }

  /* 1.5.47：后台在传入标题无效时注入本函数，向 MAIN world 取真实笔记标题。
   * 完全自包含（executeScript 只序列化函数体，不能引用本模块其他符号）：
   * 只读已渲染 meta / 标题元素 / 页面状态树 / document.title，不发请求、不改 DOM。 */
  /* 1.5.48：同样只取「当前笔记」的标题。旧版在 noteDetailMap 上从头遍历，
   * 会拿到会话里最旧那条笔记的标题；全局 h1 还可能抓到页脚固定文案。 */
  function grabPageTitle(noteId) {
    function clean(s) {
      var t = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ').trim();
      t = t.replace(/[\s_\-—|·]*(沪ICP备|京ICP备|粤ICP备|ICP备|版权所有|©)[\s\S]*$/i, '').trim();
      t = t.replace(/[\s_\-—|·]+(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|西瓜视频|快手|YouTube|Twitter|X|今日头条)([\s_\-—|·]*(你的生活指南|网页版|官网|视频|精选|电脑版)?)?\s*$/i, '').trim();
      t = t.replace(/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣)[\s_\-—|·:：]+/i, '').trim();
      t = t.replace(/^[\s_\-—|·]+|[\s_\-—|·]+$/g, '').trim();
      if (!t || t.length < 2) return '';
      if (/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|首页|发现|推荐|登录|主页|你的生活指南|抖音旗下优质视频平台|优质视频平台|video|NA|未知|无标题)$/i.test(t)) return '';
      return t.length > 80 ? t.slice(0, 80) : t;
    }
    function read(el) {
      if (!el) return '';
      return (el.getAttribute && el.getAttribute('content')) || el.textContent || el.innerText || '';
    }
    var doc = (typeof document !== 'undefined') ? document : null;
    var wanted = String(noteId == null ? '' : noteId).replace(/[^0-9a-zA-Z]/g, '').slice(0, 40);
    if (!wanted) {
      try {
        var mm = String((typeof location !== 'undefined' && location.pathname) || '')
          .match(/\/(?:explore|discovery\/item|item)\/([0-9a-fA-F]{16,32})/);
        if (mm) wanted = mm[1];
      } catch (e0) {}
    }
    /* ① 只看当前笔记对象 */
    try {
      var st = (typeof window !== 'undefined') ? window.__INITIAL_STATE__ : null;
      var nd = st && ((st.note && st.note.noteDetailMap) || st.noteDetailMap);
      if (nd && wanted && nd[wanted]) {
        var n = nd[wanted] && nd[wanted].note;
        var t0 = clean(n && (n.title || n.displayTitle || n.desc));
        if (t0) return t0;
      }
    } catch (e) {}
    /* ② 已渲染的标题元素与 meta（不含全局 h1） */
    var sels = ['meta[property="og:title"]', 'meta[name="twitter:title"]',
      'meta[name="title"]', '#detail-title', '[data-testid="note-title"]',
      '.note-content .title', '[data-e2e="video-desc"]', 'h1.video-title',
      'h1.title', 'article [data-testid="tweetText"]'];
    for (var i = 0; i < sels.length; i++) {
      try {
        var el = (doc && doc.querySelector) ? doc.querySelector(sels[i]) : null;
        var t = clean(read(el));
        if (t) return t;
      } catch (e2) {}
    }
    try { return clean(doc && doc.title); } catch (e3) { return ''; }
  }

  return {
    findXPostWithVideo: findXPostWithVideo,
    grabDouyinStream: grabDouyinStream,
    grabDouyinStreamAsync: grabDouyinStreamAsync,
    grabXhsStream: grabXhsStream,
    grabXhsStreamAsync: grabXhsStreamAsync,
    grabPageTitle: grabPageTitle
  };
});

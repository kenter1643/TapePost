// Shared by the normal X bridge and the one-shot recovery reader.
globalThis.TapeHotReader = function (account) {
  const actual = CreatorKeys.detect(document);
  if (!actual) return {reason:'unknown'};
  if (!account || actual !== account) return {reason:'other'};
  const Core = globalThis.HotCore;
  const SCAN_CAP = 60;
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
      var lines = [];
      var addLine = function (s) {
        s = String(s == null ? '' : s).replace(/\u200b|\u200c|\u200d|\ufeff/g, '').replace(/\s+/g, ' ').trim();
        if (s && lines.indexOf(s) === -1) lines.push(s);
      };
      // 1.5.89：逐个 [dir="ltr"] 节点按换行拆开（容器节点的 textContent 会拼成整块），
      // 再丢掉包含其他行的容器文本，避免把 "Trending #AI 12K posts" 整块当趋势名。
      var labels = el.querySelectorAll('[dir="ltr"]');
      for (var j = 0; j < labels.length; j++) {
        var raw = '';
        try { raw = String(labels[j].textContent || ''); } catch (e) {}
        raw.split(/\n+/).forEach(addLine);
      }
      if (!lines.length) {
        try { String(el.innerText || '').split(/\n+/).forEach(addLine); } catch (e) {}
      }
      if (!lines.length) continue;
      var kept = [];
      for (var a = 0; a < lines.length; a++) {
        var isContainer = false;
        for (var b = 0; b < lines.length; b++) {
          if (a !== b && lines[a].length > lines[b].length && lines[a].indexOf(lines[b]) !== -1) { isContainer = true; break; }
        }
        if (!isContainer) kept.push(lines[a]);
      }
      var texts = kept.length ? kept : lines;
      if (/Promoted|推广|赞助|广告/i.test(texts.join(' '))) continue;
      var name = '', category = '', count = 0;
      for (var k = 0; k < texts.length; k++) {
        var t = texts[k];
        if (/^[\d\s.,+%·•—-]+$/.test(t)) continue;
        if (/posts?\b|条帖子|条推文|篇帖子/i.test(t) && /\d/.test(t)) {
          count = Math.max(count, Core.trendCount ? Core.trendCount(t) : Core.toCount(t));
          continue;
        }
        // 1.5.89：Trending in China / 中国趋势 / 体育 · 趋势 等栏目说明只当分类，不当趋势名
        if (Core.trendContextLabel && Core.trendContextLabel(t)) {
          if (!category) category = t.slice(0, 40);
          continue;
        }
        if (/^(?:Show more|See more|显示更多|查看更多|查看全部|更多)$/i.test(t)) continue;
        if (!name) name = t;
      }
      if (!name) name = texts[0];
      name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!name || /^[\d\s.,+%·•—-]+$/.test(name)) continue;
      var seenKey = name.toLowerCase();
      if (seen[seenKey]) continue;
      seen[seenKey] = 1;
      var url = '';
      var a2 = el.querySelector('a[href*="/search?q="]');
      if (a2) { try { url = String(a2.getAttribute('href') || ''); } catch (e) {} }
      out.push({ name: name, rank: out.length + 1, category: category, count: count, url: url });
    }
    return out;
  }
  return {scanDom,scanTrends};
};

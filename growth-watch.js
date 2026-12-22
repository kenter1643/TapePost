/*
 * TapePost · X 增长计划「真实发送」旁听器（1.5.28）
 * ---------------------------------------------------------------
 * 旧版只统计「用 TapePost 准备好内容」的动作（打开发推预填 / 写入回复框），
 * 你自己手写、直接点 X 发送的不计数，也分不清「准备了但最后没发」。
 *
 * 这里只做一件事：在 x.com 页面上旁听你点 X 自己的「发布 / 回复」按钮
 * （以及 Ctrl/⌘+Enter 快捷发送），判断这一下是发推还是评论、评论的是谁的哪条帖子，
 * 记下这一刻输入框里的文字，然后**等 X 给出结果**再发 GROWTH_SENT 给后台：
 *   - 成功（X 的「已发送」提示 / 输入框清空 / 弹窗关闭）→ status ok，才 +1；
 *     刚用 TapePost 准备过同一条 → 只确认那条，不重复 +1；
 *   - X 报错（出错了 / 重复内容 / 超出限制…）→ status fail，只进发送日志；
 *   - 15 秒没有任何结果 → status unknown，只进发送日志。
 *
 * 1.5.66：X 改版后按钮 / 输入框标识常换，改为双通道确认——除本文件的点击 +
 * 提示判定外，hot-capture 在 MAIN world 旁听 X 自己的 CreateTweet / CreateNoteTweet
 * 成功响应（只取新帖 id 与被回复帖 id），两条线索 8 秒内去重，只计数一次。
 * 边界：捕获阶段只读、不 preventDefault、不代点任何按钮、不发网络请求、不读凭证；
 * 读到的发送文字最多 280 字，只存在本机的发送日志里（IndexedDB，保留 90 天）；
 * 按钮处于禁用状态（没写内容）时不计数。
 */
(function (root) {
  'use strict';

  var RESERVED = ['i', 'home', 'search', 'explore', 'intent', 'compose', 'notifications', 'messages', 'settings'];

  function statusFrom(href) {
    var m = /(?:^|\/\/[^/]+)?\/([A-Za-z0-9_]{1,20})\/status\/(\d{1,25})/.exec(String(href || ''));
    if (!m) return null;
    var h = m[1].toLowerCase();
    return { author: RESERVED.indexOf(h) >= 0 ? '' : h, id: m[2] };
  }

  /* 纯函数：根据页面上下文判断这次发送是发推还是评论。
   * ctx = { path, search, testid, inDialog, dialogHasTweet, dialogStatusHref } */
  function classify(ctx) {
    ctx = ctx || {};
    var path = String(ctx.path || '');
    if (/^\/intent\/(tweet|post)/i.test(path)) {
      var q = String(ctx.search || '');
      var m = /[?&]in_reply_to=(\d{1,25})/.exec(q);
      return m ? { kind: 'comment', target: '', post: m[1] } : { kind: 'post', target: '', post: '' };
    }
    if (ctx.inDialog) {
      // X 的回复弹窗会把被回复的原帖（article[data-testid="tweet"]）放在输入框上方；
      // 1.5.66：新版弹窗如果没有 article / data-testid=tweet，只要弹窗里有原帖链接
      // 或「Replying to / 回复」文案也按评论算，避免把回复误记成发帖。
      // 1.5.70：新版弹窗常不渲染原帖链接，但 X 会把地址栏改成 /<作者>/status/<id>，
      // 用页面路径兜底取回被回复帖 id（DOM 与网络两路去重才对得上）。
      var hasOrig = ctx.dialogHasTweet || ctx.dialogHasStatusLink ||
        /Replying to|Post your reply|Reply to|回复给|发布回复|撰写回复|正在回复|回复/i.test(String(ctx.dialogText || ''));
      var st = statusFrom(ctx.dialogStatusHref) || statusFrom(ctx.path);
      if (hasOrig || st) {
        return { kind: 'comment', target: st ? st.author : '', post: st ? st.id : '' };
      }
      return { kind: 'post', target: '', post: '' };
    }
    // 帖子详情页下方的内联回复框
    if (ctx.testid === 'tweetButtonInline') {
      var sp = statusFrom(path);
      if (sp) return { kind: 'comment', target: sp.author, post: sp.id };
    }
    return { kind: 'post', target: '', post: '' };
  }

  /* 纯函数：X 弹出的提示是成功还是失败（先认失败，避免「发送失败」被当成功）。 */
  var FAIL_RE = /(wrong|error|failed|try again|already said|over the daily limit|limit|unable|couldn|出错|错误|失败|重试|已经说过|上限|限制|无法|不能)/i;
  var OK_RE = /(was sent|been sent|posted|sent|已发送|已发布|发送成功|发布成功|已回复)/i;
  function toastVerdict(text) {
    var t = String(text || '');
    if (FAIL_RE.test(t)) return 'fail';
    if (OK_RE.test(t)) return 'ok';
    return '';
  }

  /* 纯函数：从增长计划状态里取今天的进度（跨天但还没写过状态时按 0 算） */
  function pad2(n) { return ('0' + n).slice(-2); }
  function beijingDay(t) {
    var d = new Date(Number(t) + 480 * 60000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function progressOf(st, now) {
    st = st && typeof st === 'object' ? st : {};
    var c = st.config || {}, td = st.today || {};
    var same = td.day === beijingDay(now == null ? Date.now() : now);
    return {
      post: same ? Math.max(0, Number(td.post) || 0) : 0,
      comment: same ? Math.max(0, Number(td.comment) || 0) : 0,
      postGoal: Math.max(1, Number(c.postGoal) || 40),
      commentGoal: Math.max(1, Number(c.commentGoal) || 1000),
      on: c.xHints !== false
    };
  }
  /* 纯函数：按钮角标文字。kind = post / comment */
  function hintText(kind, pg) {
    var n = kind === 'comment' ? pg.comment : pg.post;
    var goal = kind === 'comment' ? pg.commentGoal : pg.postGoal;
    var left = Math.max(0, goal - n);
    return left ? { text: '还差 ' + left, left: left, done: false } : { text: '✓ 达标', left: 0, done: true };
  }
  /* 纯函数：发送结果的动态提示文字 */
  function popText(kind, status, res) {
    var label = kind === 'comment' ? '评论' : '发推';
    if (status === 'fail') return { main: '✕', sub: 'X 报错，这条' + label + '不计数', tone: 'fail' };
    if (status !== 'ok') return { main: '?', sub: '没确认到发送结果，这条不计数', tone: 'unknown' };
    var sm = res && res.summary;
    if (res && res.counted === false) return { main: '✓', sub: '已记录（这条之前算过，不重复计数）', tone: 'ok' };
    if (!sm) return { main: '+1', sub: label + ' +1', tone: 'ok' };
    var n = kind === 'comment' ? sm.comment : sm.post;
    var goal = kind === 'comment' ? sm.commentGoal : sm.postGoal;
    var left = Math.max(0, goal - n);
    if (left === 0 && n === goal) return { main: '🎉', sub: '今日' + label + '目标 ' + goal + ' 条达成！', tone: 'goal' };
    if (left === 0) return { main: '+1', sub: label + ' ' + n + ' 条，已超额完成', tone: 'ok' };
    return { main: '+1', sub: label + ' ' + n + '/' + goal + ' · 还差 ' + left, tone: 'ok' };
  }

  /* 纯函数：点完 X 的发送按钮后，综合证据判断这次到底有没有发出去。
   * 只读证据，不碰页面。信号优先级：
   *   toast fail  → 失败；toast ok → 成功（X 自己的提示，最强）；
   *   userEdited  → 点完后人又按了删除/剪切，说明是人在改框，不判成功；
   *   unloading   → 关标签/跳转本身不是成功证据；
   *   文字被清空 或 编辑器被移除 + 过了冷静期 → 成功；
   *   超过等待窗口 → 未确认。
   * 冷静期给失败提示留时间，避免把 X 的短暂重绘当成功。''
   * 表示证据不足、继续观察。 */
  var SETTLE_MS = 600, WAIT_TX_MS = 15000;
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function verdictOf(ev) {
    ev = ev || {};
    var toast = ev.toast === 'ok' || ev.toast === 'fail' ? ev.toast : '';
    if (toast === 'fail') return { status: 'fail', reason: 'toast' };
    if (toast === 'ok') return { status: 'ok', reason: 'toast' };
    if (ev.userEdited) return '';
    if (ev.unloading) return { status: 'unknown', reason: 'unload' };
    var elapsed = Math.max(0, num(ev.elapsed, 0));
    var had = ev.hadText !== false;
    var disabled = ev.sendDisabled === undefined ? true : !!ev.sendDisabled;
    if (had && ev.textCleared && disabled && elapsed >= SETTLE_MS)
      return { status: 'ok', reason: 'cleared' };
    if (had && ev.editorGone && elapsed >= SETTLE_MS)
      return { status: 'ok', reason: 'closed' };
    if (elapsed > WAIT_TX_MS) return { status: 'unknown', reason: 'timeout' };
    return '';
  }

  var api = { classify: classify, statusFrom: statusFrom, toastVerdict: toastVerdict,
    progressOf: progressOf, hintText: hintText, popText: popText, verdictOf: verdictOf };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TapeGrowthWatch = api;

  // ------------------------------------------------------------ 浏览器侧接线
  if (typeof document === 'undefined' || typeof location === 'undefined') return;

  function attach(session) {
  const chrome = session ? session.api : globalThis.chrome;
  const listen = session ? session.on : (el, ...args) => el.addEventListener(...args);
  const repeat = session ? session.interval : (...args) => setInterval(...args);
  if (root.__tapeGrowthWatchOn) return;
  root.__tapeGrowthWatchOn = true;
  if (session) session.dispose(() => { delete root.__tapeGrowthWatchOn; });
  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;

  // 1.5.31：保留精确 testid（旧版 X），追加前缀变体兼容 X 新版给 testid 加后缀的改版；
  // 角标按按钮实际位置绘制，追加的选择器只在真有该按钮时才命中，不新增固定元素。
  // 1.5.66：X 2026 改版后发送按钮改挂 data-engagement-action、文字 / aria-label 更稳定
  // （与 reply-composer 1.5.49 的适配一致），这里把输入框与发送按钮的识别一并放宽。
  var SEND_SEL = '[data-testid="tweetButton"],[data-testid="tweetButtonInline"],[data-testid^="tweetButton"]';
  // 兜底：X 改了 data-testid 时，按「输入区里文字 / aria-label 是 回复 / 发帖 的按钮」识别
  var SEND_TEXT_RE = /^(回复|回覆|回复帖子|发帖|發帖|发布|發佈|发送|全部发布|reply|post|post all|tweet)(?:$|\s|\b)/i;
  var EDITOR_SEL = '[data-testid^="tweetTextarea"],[data-testid^="composer"][role="textbox"],[aria-label="Post text"][role="textbox"],div[role="textbox"][contenteditable="true"],textarea[aria-label*="Post" i],textarea[aria-label*="回复"],textarea[aria-label*="reply" i]';
  function log(msg, extra) {
    try { console.info('[TapePost 增长计划] ' + msg, extra || ''); } catch (e) {}
  }
  function isEditorNode(n) {
    if (!n || !n.getAttribute) return false;
    if (n.closest && n.closest('#wbx-comments')) return false;
    var tid = String(n.getAttribute('data-testid') || '');
    if (/^(tweetTextarea|composer)/i.test(tid)) return true;
    var tag = String(n.tagName || '').toLowerCase();
    var ce = String(n.getAttribute('contenteditable') || '');
    if (tag !== 'textarea' && ce !== 'true' && ce !== '') return false;
    var al = String(n.getAttribute('aria-label') || '');
    if (/reply|回复|回覆|post text|tweet text|发布|发帖/i.test(al)) return true;
    // 其余可编辑 textbox：位于弹窗或主列输入区才算（避免私信 / 搜索输入框）
    if (n.closest && n.closest('[role="dialog"],[aria-modal="true"],[data-testid="primaryColumn"]')) return true;
    return false;
  }
  function isSendControl(b) {
    if (!b || !b.getAttribute) return false;
    if (b.closest && b.closest('[data-engagement-action]')) return false;
    var tid = String(b.getAttribute('data-testid') || '');
    if (/^tweetButton/i.test(tid)) return true;
    var tx = String(b.innerText || b.textContent || '').trim();
    var aria = String(b.getAttribute('aria-label') || '').trim();
    return SEND_TEXT_RE.test(tx) || SEND_TEXT_RE.test(aria);
  }
  function findSendButton(t) {
    if (!t || !t.closest) return null;
    var b = t.closest(SEND_SEL);
    if (b && !(b.closest && b.closest('[data-engagement-action]'))) return b;
    b = t.closest('button,[role="button"]');
    if (!b || !isSendControl(b)) return null;
    var scope = composeScope(b);
    return scope && editorsIn(scope).length ? b : null;
  }
  var TOAST_SEL = '[data-testid="toast"],[role="alert"]';
  var POLL_MS = 300, TEXT_MAX = 280;
  var lastAt = 0;
  var pending = [];

  function disabled(btn) {
    return !btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true';
  }

  function contextOf(btn) {
    var dialog = btn.closest && btn.closest('[role="dialog"],[aria-modal="true"]');
    var tweet = dialog && dialog.querySelector('article[data-testid="tweet"]');
    var link = tweet && tweet.querySelector('a[href*="/status/"]');
    if (!link && dialog) link = dialog.querySelector('a[href*="/status/"]');
    var dialogText = '';
    if (dialog) { try { dialogText = String(dialog.innerText || dialog.textContent || '').slice(0, 600); } catch (e) {} }
    return {
      path: location.pathname, search: location.search,
      // 不在弹窗里的发送按钮都按「内联输入框」处理（兜底识别出的按钮可能没有 testid）
      testid: dialog ? (btn.getAttribute('data-testid') || '') : 'tweetButtonInline',
      inDialog: !!dialog, dialogHasTweet: !!tweet, dialogHasStatusLink: !!link,
      dialogText: dialogText,
      dialogStatusHref: link ? (link.getAttribute('href') || '') : ''
    };
  }

  // 这个发送按钮所在的输入区：弹窗，或者往上找到包含输入框的最近容器
  function composeScope(btn) {
    var dialog = btn.closest && btn.closest('[role="dialog"],[aria-modal="true"]');
    if (dialog) return dialog;
    var el = btn;
    for (var i = 0; i < 15 && el; i++, el = el.parentElement) {
      var tag = String(el.tagName || '').toLowerCase();
      if (tag === 'body' || tag === 'html') break;
      if (el.querySelector && el.querySelector(EDITOR_SEL)) return el;
    }
    return null;
  }
  function editorsIn(scope) {
    if (!scope || !scope.querySelectorAll) return [];
    return Array.prototype.filter.call(scope.querySelectorAll(EDITOR_SEL), isEditorNode);
  }
  function textOf(editors) {
    return editors.map(function (n) { return String(n.innerText || n.textContent || '').trim(); })
      .filter(Boolean).join('\n---\n');
  }
  function toastNodes() {
    return Array.prototype.slice.call(document.querySelectorAll(TOAST_SEL));
  }

  function send(p, status, reason) {
    try {
      if (!chrome.runtime || !chrome.runtime.id) return;  // 扩展刚重载：静默放弃
      var r = chrome.runtime.sendMessage({ type: 'GROWTH_SENT', kind: p.kind, target: p.target, post: p.post,
        status: status, reason: reason, text: p.text, at: p.at },
        function (res) {
          void (chrome.runtime && chrome.runtime.lastError);
          celebrate(p, status, res);
        });
      if (r && typeof r.catch === 'function') r.catch(function () {});
    } catch (e) {}
  }

  // ------------------------------------------------------------ 按钮角标 + 发送动画（1.5.28）
  // 只在页面最外层加一个固定定位的图层，不改 X 自己的按钮 DOM；pointer-events:none，不挡点击。
  var hintRoot = null, badges = [], hintData = null, layoutQueued = false, mutTimer = 0;
  function ensureRoot() {
    if (!hintRoot || !hintRoot.isConnected) {
      hintRoot = document.createElement('div');
      hintRoot.id = 'tpgHints';
      (document.body || document.documentElement).appendChild(hintRoot);
      badges = [];
    }
    return hintRoot;
  }
  function visibleRect(el) {
    var r = el.getBoundingClientRect && el.getBoundingClientRect();
    if (!r || r.width < 2 || r.height < 2) return null;
    if (r.bottom < 0 || r.top > (root.innerHeight || 9999)) return null;
    return r;
  }
  function layout() {
    if (session && !session.live()) return;
    layoutQueued = false;
    try {
      if (!hintData || !hintData.on) {
        if (hintRoot) { badges.forEach(function (b) { b.remove(); }); badges = []; }
        return;
      }
      var list = [];
      Array.prototype.forEach.call(document.querySelectorAll(SEND_SEL), function (btn) {
        var r = visibleRect(btn);
        if (r && list.length < 6) list.push({ btn: btn, r: r });
      });
      ensureRoot();
      while (badges.length < list.length) {
        var b = document.createElement('div');
        hintRoot.appendChild(b);
        badges.push(b);
      }
      while (badges.length > list.length) badges.pop().remove();
      list.forEach(function (x, i) {
        var kind = classify(contextOf(x.btn)).kind;
        var h = hintText(kind, hintData);
        var el = badges[i];
        var cls = 'tpg-badge tpg-' + kind + (h.done ? ' tpg-done' : '');
        if (el.className !== cls) el.className = cls;
        if (el.textContent !== h.text) el.textContent = h.text;
        el.style.left = Math.round(x.r.right) + 'px';
        el.style.top = Math.round(x.r.top) + 'px';
      });
    } catch (e) {}
  }
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    // 1.5.35：旧写法把 requestAnimationFrame 当成裸函数调，this 丢失会抛
    // "Illegal invocation"，content script 的异常直接进扩展错误面板。
    try {
      if (root.requestAnimationFrame) root.requestAnimationFrame.call(root, layout);
      else setTimeout(layout, 16);
    } catch (e) {
      layoutQueued = false;
      try { setTimeout(layout, 16); } catch (e2) {}
    }
  }
  function setProgress(st) { stateCache = st || stateCache; hintData = progressOf(stateCache); queueLayout(); }

  function celebrate(p, status, res) {
    try {
      if (res && res.summary && hintData) {
        hintData.post = res.summary.post; hintData.comment = res.summary.comment;
        hintData.postGoal = res.summary.postGoal; hintData.commentGoal = res.summary.commentGoal;
        queueLayout();
      }
      if (hintData && !hintData.on) return;
      var t = popText(p.kind, status, res);
      var r = p.rect || {};
      var x = r.width ? r.left + r.width / 2 : (root.innerWidth || 800) / 2;
      var y = r.height ? r.top - 18 : (root.innerHeight || 600) - 120;   // 起点在角标上方，不和角标重叠
      var pop = document.createElement('div');
      pop.className = 'tpg-pop tpg-' + t.tone;
      var big = document.createElement('b'); big.textContent = t.main;
      var small = document.createElement('span'); small.textContent = t.sub;
      pop.appendChild(big); pop.appendChild(small);
      pop.style.left = Math.round(x) + 'px';
      pop.style.top = Math.round(y) + 'px';
      ensureRoot().appendChild(pop);
      if (t.tone === 'ok' || t.tone === 'goal') {
        var colors = ['#ff8a3d', '#22d3ee', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
        var n = t.tone === 'goal' ? 28 : 10;
        for (var i = 0; i < n; i++) {
          var c = document.createElement('i');
          c.className = 'tpg-spark';
          var ang = (Math.PI * 2 * i) / n + Math.random() * 0.4;
          var dist = (t.tone === 'goal' ? 90 : 46) + Math.random() * 40;
          c.style.left = Math.round(x) + 'px';
          c.style.top = Math.round(y) + 'px';
          c.style.background = colors[i % colors.length];
          c.style.setProperty('--dx', Math.round(Math.cos(ang) * dist) + 'px');
          c.style.setProperty('--dy', Math.round(Math.sin(ang) * dist - 20) + 'px');
          hintRoot.appendChild(c);
          setTimeout(function (el) { return function () { el.remove(); }; }(c), 1100);
        }
      }
      setTimeout(function () { pop.remove(); }, t.tone === 'goal' ? 3600 : 2200);
    } catch (e) {}
  }

  try {
    chrome.storage.local.get(['tapeGrowthStateV1'], function (o) {
      void (chrome.runtime && chrome.runtime.lastError);
      setProgress(o && o.tapeGrowthStateV1);
    });
    chrome.storage.onChanged.addListener(function (ch, area) {
      if (area === 'local' && ch.tapeGrowthStateV1) setProgress(ch.tapeGrowthStateV1.newValue);
    });
  } catch (e) {}
  // X 是单页应用，按钮随时出现 / 消失：DOM 变化时最多每 250ms 重排一次，滚动和缩放时按帧跟随
  try {
    const observer = new MutationObserver(function () {
      if (mutTimer) return;
      mutTimer = setTimeout(function () { mutTimer = 0; queueLayout(); }, 250);
    });
    if (session) session.dispose(() => { observer.disconnect(); if (hintRoot) hintRoot.remove(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) {}
  listen(root, 'scroll', queueLayout, { capture: true, passive: true });
  listen(root, 'resize', queueLayout, { passive: true });
  repeat(function () { if (hintData) setProgress(lastState()); }, 60000);   // 过了零点角标归零
  var stateCache = null;
  function lastState() { return stateCache; }
  /* 1.5.66：同一笔发送现在有两条只读线索——点击 / 提示（DOM）与 X 自己
   * CreateTweet 响应（网络旁听）。用 8 秒的 recentDone 窗口对齐，只上报一次、只弹一次 +1。 */
  var recentDone = Object.create(null);
  function doneKey(kind, post) { return kind === 'comment' ? 'comment:' + (post || '') : 'post'; }
  function finish(p, status, reason) {
    if (p.done) return;
    p.done = true;
    clearInterval(p.timer);
    var i = pending.indexOf(p);
    if (i >= 0) pending.splice(i, 1);
    var k = p.netKey || doneKey(p.kind, p.post);
    if (status === 'ok') {
      if (recentDone[k] && Date.now() - recentDone[k] < 8000 && !p.fromNet) {
        log('结果：另一路（网络旁听）已确认，跳过重复上报（' + reason + '）');
        return;
      }
      recentDone[k] = Date.now();
    }
    log('结果：' + ({ ok: '发送成功，已计数', fail: '发送失败，不计数', unknown: '未确认，不计数' }[status] || status) +
      '（' + reason + '）');
    send(p, status, reason);
  }

  /* 1.5.66：X 自己发出 CreateTweet / CreateNoteTweet 并成功返回新帖 rest_id 时，
   * hot-capture 会在 window 上广播 TAPEHOT_SENT。这里是最可靠的成功证据：
   * 不管 X 的按钮 / 提示怎么改版，只要帖子真的发出去了就计数。 */
  function targetOfPost(id) {
    if (!id || typeof document.querySelectorAll !== 'function') return '';
    try {
      var links = document.querySelectorAll('a[href*="/status/' + id + '"]');
      for (var i = 0; i < links.length; i++) {
        var art = links[i].closest && links[i].closest('article');
        var a = art && art.querySelector('[data-testid="User-Name"] a[href], a[href^="/"][role="link"]');
        var m = /^\/([A-Za-z0-9_]{1,15})\/?$/.exec((a && a.getAttribute('href')) || '');
        if (m) return m[1].toLowerCase();
      }
    } catch (e) {}
    return '';
  }
  function onNetSent(items) {
    if (!items || !items.length) return;
    for (var n = 0; n < items.length; n++) {
      var it = items[n] || {};
      var tweet = String(it.tweet || '');
      if (!/^\d{1,25}$/.test(tweet)) continue;
      var reply = /^\d{1,25}$/.test(String(it.reply || '')) ? String(it.reply) : '';
      var kind = reply ? 'comment' : 'post';
      // 对号入座：正在等结果的 DOM 点击记录（评论按帖子 id 匹配）
      var hit = null;
      for (var i = 0; i < pending.length; i++) {
        var q = pending[i];
        if (q.done || q.kind !== kind) continue;
        if (kind === 'comment' && q.post && q.post !== reply) continue;
        hit = q; break;
      }
      var key = doneKey(kind, reply || (hit && hit.post) || '');
      if (hit) {
        hit.done = true; clearInterval(hit.timer);
        var idx = pending.indexOf(hit); if (idx >= 0) pending.splice(idx, 1);
        key = doneKey(kind, reply || hit.post || '');
        if (recentDone[key] && Date.now() - recentDone[key] < 8000) continue;
      } else if (recentDone[key] && Date.now() - recentDone[key] < 8000) {
        continue;
      }
      recentDone[key] = Date.now();
      var p = { kind: kind, target: (hit && hit.target) || targetOfPost(reply), post: reply || (hit && hit.post) || '',
        at: (hit && hit.at) || Date.now(), rect: hit && hit.rect || null,
        text: (hit && hit.text) || '', done: true, fromNet: true, tweetId: tweet };
      log('网络旁听确认发送成功：' + (kind === 'comment' ? '评论' : '发帖') + (p.target ? ' @' + p.target : '') +
        '，新帖 id ' + tweet);
      send(p, 'ok', 'network');
    }
  }

  // 点了发送之后看 X 的反应，统一交给 verdictOf 判定：
  // 失败提示优先 → 成功提示 / 输入框清空 / 弹窗关闭（需过冷静期）→ 成功；
  // 用户手动删字不算；15 秒没动静或页面卸载 → 未确认（不计数，只进日志）。
  function watch(p) {
    p.timer = repeat(function () {
      try {
        // 新出现的提示里，失败优先于成功，先找一遍失败
        var toasts = toastNodes().filter(function (n) { return p.before.indexOf(n) < 0; });
        var toast = '';
        for (var i = 0; i < toasts.length; i++) {
          var tx = String(toasts[i].innerText || toasts[i].textContent || '').trim();
          if (!tx) continue;
          if (toastVerdict(tx) === 'fail') { toast = 'fail'; p.toastText = tx.slice(0, 80); break; }
          if (toastVerdict(tx) === 'ok') toast = 'ok';
        }
        var alive = p.editors.filter(function (n) { return n.isConnected; });
        var editorGone = !!(p.editors.length && !alive.length);
        var textCleared = !!(p.text && alive.length && !textOf(alive));
        var v = verdictOf({ toast: toast, userEdited: p.userEdited, hadText: !!p.text,
          textCleared: textCleared, editorGone: editorGone,
          elapsed: Date.now() - p.at });
        if (v) finish(p, v.status, v.status === 'fail' && p.toastText ? p.toastText : v.reason);
      } catch (e) { finish(p, 'unknown', 'error'); }
    }, POLL_MS);
  }

  function report(btn) {
    try {
      if (disabled(btn)) { log('发送按钮当时是禁用状态（没写内容），这次不记录'); return; }
      var now = Date.now();
      if (now - lastAt < 800) return;   // 一次点击同时触发 click + keydown 时只报一次
      lastAt = now;
      if (!chrome.runtime || !chrome.runtime.id) {
        // 扩展刚重载后本页旧脚本已失效，无法回传，静默跳过即可。
        // 1.5.30：不再 console.warn——content script 的 warn 会被 Chrome
        // 记进 chrome://extensions 错误面板，变成一条假 ERROR。
        return;
      }
      var r = classify(contextOf(btn));
      var editors = editorsIn(composeScope(btn));
      var br = btn.getBoundingClientRect ? btn.getBoundingClientRect() : null;
      var p = { kind: r.kind, target: r.target, post: r.post, at: now,
        rect: br ? { left: br.left, top: br.top, width: br.width, height: br.height } : null,
        text: textOf(editors).slice(0, TEXT_MAX), editors: editors, before: toastNodes(),
        userEdited: false, done: false, timer: 0, netKey: '', fromNet: false };
      pending.push(p);
      log('检测到点击发送：' + (r.kind === 'comment' ? '评论' : '发推') + (r.target ? ' @' + r.target : '') +
        '，按钮 ' + (btn.getAttribute('data-testid') || '(无 testid)') + '，页面 ' + location.pathname + '，等待 X 的结果…');
      watch(p);
    } catch (e) {}
  }
  function sendButtonIn(scope) {
    if (!scope || !scope.querySelectorAll) return null;
    var list = scope.querySelectorAll('button,[role="button"]');
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!isSendControl(b)) continue;
      var sc = composeScope(b);
      if (sc && editorsIn(sc).length) return b;
    }
    return null;
  }

  // 页面卸载（关标签 / intent 窗发出后跳转）时：之前已确认成功的才算成功，
  // 否则一律记「未确认」——关标签本身不是发送成功的证据，绝不当成 +1。
  listen(root, 'pagehide', function () {
    pending.slice().forEach(function (p) {
      finish(p, 'unknown', 'unload');
    });
  });

  // 点击发送后，如果用户自己继续在输入框里按 Backspace/Delete 删字或输入，
  // 说明是人在手动改内容，这时输入框被清空不能当作「X 发送成功」。
  listen(document, 'keydown', function (e) {
    if (!pending.length || !e.key) return;
    if (e.key === 'Backspace' || e.key === 'Delete' || e.key.length === 1) {
      var a = document.activeElement;
      if (!a) return;
      var isEditor = false;
      try { isEditor = isEditorNode(a) || !!(a.closest && a.closest(EDITOR_SEL)); } catch (err) {}
      if (isEditor) {
        pending.forEach(function (p) { p.userEdited = true; });
      }
    }
  }, true);

  listen(document, 'click', function (e) {
    var btn = findSendButton(e.target);
    if (btn) report(btn);
  }, true);

  // Ctrl / ⌘ + Enter 快捷发送：找同一个输入区里的发送按钮
  listen(document, 'keydown', function (e) {
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return;
    var a = document.activeElement;
    if (!a || !a.closest || !a.closest(EDITOR_SEL) || !isEditorNode(a)) return;
    var scope = a.closest('[role="dialog"],[aria-modal="true"]') || a.closest('[data-testid="primaryColumn"]') || document;
    var btn = null, el = a;
    for (var i = 0; i < 12 && el && !btn; i++, el = el.parentElement) {
      btn = sendButtonIn(el);
    }
    if (!btn) btn = sendButtonIn(scope);
    if (btn) report(btn);
    else log('按了 Ctrl/⌘+Enter，但没找到这个输入框对应的发送按钮');
  }, true);

  // 1.5.66：MAIN world 的 hot-capture 旁听到 X 自己 CreateTweet 成功响应后
  // 通过 window.postMessage 广播 TAPEHOT_SENT（只含新帖 id 与被回复帖 id）。
  listen(root, 'message', function (ev) {
    try {
      if (typeof window === 'undefined' || !ev || ev.source !== window) return;
      var d = ev.data;
      if (!d || d.__tapeHot !== true || d.type !== 'TAPEHOT_SENT' || !d.items || !d.items.length) return;
      onNetSent(d.items);
    } catch (e) {}
  });
  }
  if (typeof TapeCreator !== 'undefined') TapeCreator.bind(attach);
  else attach(null);
})(typeof globalThis !== 'undefined' ? globalThis : this);

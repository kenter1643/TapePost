/*
 * TapePost · 今日热点面板（1.5.38）
 * ---------------------------------------------------------------
 * 只与本机 background 的 HOT_* 消息打交道：读榜单、设定时、按题材改写。
 * 不碰 X 页面、不主动发请求、不读凭证、不自动发帖 / 评论。
 * 所有按钮用事件委托绑定在 document 上，重绘不会重复绑定。
 */
(function () {
  'use strict';
  function attach(session) {
  const chrome = session ? session.api : globalThis.chrome;
  var Core = window.HotCore;
  if (!Core) return;

  var state = {
    summary: null, items: [], history: {}, rewrites: [],
    trends: [], trendSummary: null,
    topic: 'all', sort: 'hot', search: '', selected: null,
    variants: [], provider: '', hasPrompt: false, busy: false, cfgLoaded: false
  };
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function swallow() {}
  function safe(fn) {
    return function () {
      try { var p = fn.apply(this, arguments); if (p && typeof p.catch === 'function') p.catch(swallow); }
      catch (e) {}
    };
  }
  function version() {
    try { return chrome.runtime.getManifest().version; } catch (e) { return '1.5.78'; }
  }
  function send(msg) {
    return new Promise(function (resolve) {
      try { chrome.runtime.sendMessage(msg, function (r) {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(r || {});
      }); } catch (e) { resolve({}); }
    });
  }
  function openPage(url) {
    try { chrome.tabs.create({ url: url, active: true }, function () {
      void (chrome.runtime && chrome.runtime.lastError);
    }); } catch (e) {}
  }
  function say(text, warn) {
    var el = $('statusLine');
    if (!el) return;
    el.textContent = text;
    el.className = 'status' + (warn ? ' warn' : '');
  }
  function clock(ts) {
    if (!ts) return '—';
    try { return new Date(ts).toLocaleString('zh-CN', { hour12: false }); } catch (e) { return '—'; }
  }
  function ago(ts) {
    if (!ts) return '还没检索';
    var m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return '刚刚';
    if (m < 60) return m + ' 分钟前';
    if (m < 1440) return Math.floor(m / 60) + ' 小时前';
    return Math.floor(m / 1440) + ' 天前';
  }
  function fmtCount(n) {
    var v = Number(n || 0);
    if (!isFinite(v) || v <= 0) return '0';
    if (v >= 100000000) return (v / 100000000).toFixed(1) + '亿';
    if (v >= 10000) return (v / 10000).toFixed(1) + '万';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'k';
    return String(Math.round(v));
  }
  function copyText(t) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { say('已复制到剪贴板 ✓'); }, function () { fallbackCopy(t); });
        return;
      }
    } catch (e) {}
    fallbackCopy(t);
  }
  function fallbackCopy(t) {
    try {
      var ta = document.createElement('textarea');
      ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(ta);
      say(ok ? '已复制到剪贴板 ✓' : '复制失败，请手动选中文本复制', !ok);
    } catch (e) { say('复制失败，请手动选中文本复制', true); }
  }

  // ---------------------------------------------------------------- 渲染
  function renderStyles() {
    var sel = $('rwStyle');
    if (!sel) return;
    sel.innerHTML = Core.STYLES.map(function (s) {
      return '<option value="' + esc(s.id) + '" title="' + esc(s.desc) + '">' + esc(s.label) + ' · ' + esc(s.desc) + '</option>';
    }).join('');
  }
  function renderCfg() {
    var c = (state.summary && state.summary.config) || Core.DEFAULTS;
    if (state.cfgLoaded) return;
    state.cfgLoaded = true;
    if ($('cfgInterval')) $('cfgInterval').value = String(c.intervalMinutes);
    if ($('cfgWindow')) $('cfgWindow').value = String(c.windowHours);
    if ($('cfgMax')) $('cfgMax').value = String(c.maxItems);
    if ($('cfgEnabled')) $('cfgEnabled').checked = c.enabled !== false;
    if ($('cfgNotify')) $('cfgNotify').checked = c.notify === true;
  }
  function renderCards() {
    var s = state.summary || Core.summary(null, Date.now());
    $('cToday').innerHTML = esc(String(s.today || 0)) + ' <small>条</small>';
    $('cTodayD').textContent = '北京时间 ' + esc(s.day || '') + ' 采集';
    $('cTotal').innerHTML = esc(String(s.total || 0)) + ' <small>条</small>';
    $('cTotalD').textContent = '时间窗 ' + esc(String(s.config ? s.config.windowHours : 48)) + ' 小时 · 上限 ' +
      esc(String(s.config ? s.config.maxItems : 150)) + ' 条';
    $('cRewrite').innerHTML = esc(String(s.rewritten || 0)) + ' <small>篇</small>';
    $('cRewriteD').textContent = '本机保留最近 60 篇';
    $('cScan').textContent = s.lastScanAt ? clock(s.lastScanAt) : '还没检索';
    $('cScanD').textContent = s.lastScanAt ? ago(s.lastScanAt) + ' · 定时或手动触发' : '定时或手动触发';
    var badge = $('rwProvider');
    if (badge) {
      var p = state.provider === 'deepseek' ? 'DeepSeek API' : (state.provider === 'xai' ? 'xAI API' : '未填 AI Key');
      badge.textContent = '改写走 ' + p + (state.hasPrompt ? ' · 自定义提示词' : ' · 内置提示词');
    }
  }
  function renderChips() {
    var s = state.summary || { topics: {} };
    var all = [{ id: 'all', label: '全部', n: s.total || 0 }].concat(Core.TOPICS.map(function (t) {
      return { id: t.id, label: t.label, n: (s.topics || {})[t.id] || 0 };
    }));
    $('topicChips').innerHTML = all.map(function (t) {
      return '<button type="button" data-act="topic" data-topic="' + esc(t.id) + '"' +
        (state.topic === t.id ? ' class="on"' : '') + '>' + esc(t.label) + ' ' + esc(String(t.n)) + '</button>';
    }).join('');
  }
  function renderTrends() {
    var box = $('trendList');
    if (!box) return;
    var list = state.trends || [];
    var ts = state.trendSummary || {};
    if ($('trendCount')) $('trendCount').textContent = list.length + ' 条';
    var hint = $('trendHint');
    if (hint) {
      hint.textContent = ts.updatedAt
        ? '最近采集 ' + clock(ts.updatedAt) + ' · 本机 ' + (ts.snapshots || 0) + ' 次快照 · 升 ' + (ts.up || 0) +
          ' / 降 ' + (ts.down || 0) + ' / 新 ' + (ts.fresh || 0) + '（本机相邻快照对比，不是平台给出的热度值）'
        : '你在 X 探索页看到的热搜词，插件只读页面已渲染的内容；点条目只在 X 搜索页打开，不会自动发推。';
    }
    if (!list.length) {
      box.innerHTML = '<div class="hint">本机还没有趋势词快照。点「🌐 打开 X 探索页补充热点」，停留几秒后回来，或点「🔍 立即检索」。</div>';
      return;
    }
    function mark(x) {
      if (x.change === 'up') return '<span class="tc up">↑' + esc(String(x.delta || 0)) + '</span>';
      if (x.change === 'down') return '<span class="tc down">↓' + esc(String(Math.abs(x.delta || 0))) + '</span>';
      if (x.change === 'new') return '<span class="tc new">新</span>';
      if (x.change === 'first') return '<span class="tc first">首次</span>';
      return '<span class="tc same">—</span>';
    }
    box.innerHTML = list.map(function (x) {
      return '<a class="trend" href="#" data-act="open" data-url="' + esc(x.url || '') + '">' +
        '<span class="tr">' + esc(String(x.rank)) + '</span>' +
        '<span class="tn" title="' + esc(x.name) + '">' + esc(x.name) + '</span>' +
        (x.category ? '<span class="cnt">' + esc(x.category) + '</span>' : '') +
        mark(x) +
        (x.count ? '<span class="cnt">' + esc(fmtCount(x.count)) + '</span>' : '') +
        '</a>';
    }).join('');
  }
  function visibleItems() {
    var q = state.search.trim().toLowerCase();
    if (!q) return state.items;
    return state.items.filter(function (it) {
      return String(it.text || '').toLowerCase().indexOf(q) !== -1 ||
        String(it.author || '').toLowerCase().indexOf(q) !== -1;
    });
  }
  function renderList() {
    var box = $('hotList');
    if (!box) return;
    var items = visibleItems();
    $('listCount').textContent = items.length + ' 条';
    if (!items.length) {
      box.innerHTML = '<div class="empty-list">' +
        (state.items.length ? '没有匹配的热点，换个关键词或题材试试。' :
          '本机还没有热点。把 <b>x.com 首页 / 探索页</b> 开着并滚动一会儿，或点上面的「🔍 立即检索」；<br>插件只读取 X 自己已经加载出来的公开帖子，不会替你刷页或发请求。') +
        '</div>';
      return;
    }
    box.innerHTML = items.map(function (it, i) {
      var sel = state.selected && state.selected.id === it.id;
      var t = it.createdAt || it.seenAt;
      return '<div class="item' + (sel ? ' sel' : '') + '">' +
        '<div class="rank">' + (i + 1) + '<small>热度 ' + esc(String(it.score || 0)) + '</small></div>' +
        '<div class="main">' +
          '<div class="line1">' +
            '<a class="nm" href="#" data-act="open" data-url="' + esc(it.url || '') + '">@' + esc(it.author || 'unknown') + '</a>' +
            '<span class="tag hot">' + esc(it.topicLabel || Core.topicLabel(it.topic)) + '</span>' +
            '<span class="tag">' + esc(clock(t)) + '</span>' +
            (it.source === 'api' ? '<span class="tag cyan">响应旁听</span>' : '') +
          '</div>' +
          '<div class="meta">❤ ' + esc(fmtCount(it.likes)) + ' · 🔁 ' + esc(fmtCount(it.reposts)) +
            ' · 💬 ' + esc(fmtCount(it.replies)) + ' · 👁 ' + esc(fmtCount(it.views)) +
            (Number(it.velocity) > 0
              ? ' · <span class="tag vel-' + esc(it.velocityTier || 'normal') + '">' +
                esc(Core.velocityLabel(it.velocity)) + ' ' + esc(fmtCount(it.velocity)) + '/h</span>'
              : '') + '</div>' +
          '<div class="body" data-act="expand" data-id="' + esc(it.id) + '" title="点开 / 收起全文">' + esc(it.text || '') + '</div>' +
        '</div>' +
        '<div class="ops">' +
          '<button type="button" class="mini" data-act="open" data-url="' + esc(it.url || '') + '">原帖 ↗</button>' +
          '<button type="button" class="mini" data-act="copySrc" data-id="' + esc(it.id) + '">复制原文</button>' +
          '<button type="button" class="btn-go" data-act="rewrite" data-id="' + esc(it.id) + '">✍️ 改写</button>' +
        '</div></div>';
    }).join('');
  }
  function renderSelection() {
    var box = $('selBox');
    if (!box) return;
    if (!state.selected) {
      box.innerHTML = '先在上面热点榜点一条帖子，或点卡片的「✍️ 改写」。';
      return;
    }
    var it = state.selected;
    box.innerHTML = '<div class="t">已选：@' + esc(it.author) + ' · ' + esc(it.topicLabel || Core.topicLabel(it.topic)) +
      ' · 热度 ' + esc(String(it.score || 0)) + '</div>' +
      '<div class="hint">' + esc(Core.text(it.text, 180)) + (String(it.text || '').length > 180 ? '…' : '') + '</div>';
  }
  function renderVariants() {
    var box = $('rwResults');
    if (!box) return;
    if (!state.variants.length) { box.innerHTML = ''; return; }
    box.innerHTML = state.variants.map(function (v, i) {
      return '<div class="variant"><p>' + esc(v) + '</p><div class="ops">' +
        '<button type="button" class="mini" data-act="copy" data-i="' + i + '">📋 复制</button>' +
        '<button type="button" class="mini" data-act="post" data-i="' + i + '">🚀 去 X 发推（手动发送）</button>' +
        '<span class="hint">第 ' + (i + 1) + ' 条 · ' + esc(String(v.length)) + ' 字</span>' +
        '</div></div>';
    }).join('');
  }
  function renderHistory() {
    var keys = Object.keys(state.history || {}).sort().reverse();
    $('histCount').textContent = keys.length + ' 天';
    $('histList').innerHTML = keys.length ? keys.map(function (k) {
      var d = state.history[k] || {};
      return '<div class="day"><b>' + esc(k) + '</b> · 当天 ' + esc(String(d.total || 0)) + ' 条' +
        (Array.isArray(d.top) ? d.top.slice(0, 3).map(function (t) {
          return '<p>· ' + esc(Core.text(t.text, 60)) + ' <span class="hint">(' + esc(String(t.score || 0)) + ')</span></p>';
        }).join('') : '') + '</div>';
    }).join('') : '<div class="hint">跨天后，前一天最热的帖子会自动精简归档在这里，不会凭空消失。</div>';
    var rows = (state.rewrites || []).slice(0, 12);
    $('rewriteLog').innerHTML = rows.length ? rows.map(function (e, i) {
      return '<div class="logrow"><b>' + esc(clock(e.at)) + '</b> · @' + esc(e.author) + ' · ' +
        esc(e.topicLabel || '') + ' / ' + esc(e.styleLabel || '') + ' · ' + esc(e.provider || '') +
        '<div class="hint">' + esc(Core.text((e.variants || [])[0] || '', 100)) + '</div>' +
        '<button type="button" class="mini" data-act="copyLog" data-i="' + i + '">复制第一条</button></div>';
    }).join('') : '<div class="empty-list">还没有改写记录。选一条热点，点「生成 3 条改写候选」。</div>';
  }
  function renderAll() {
    renderCfg();
    renderCards();
    renderTrends();
    renderChips();
    renderList();
    renderSelection();
    renderVariants();
    renderHistory();
  }

  // ---------------------------------------------------------------- 数据
  async function loadAll(keepUi) {
    var s = await send({ type: 'HOT_STATE' });
    var l = await send({ type: 'HOT_LIST', topic: state.topic, sort: state.sort, limit: 60 });
    state.summary = s.summary || Core.summary(null, Date.now());
    state.provider = s.provider || '';
    state.hasPrompt = !!s.hasPrompt;
    state.items = l.items || [];
    state.history = l.history || {};
    state.rewrites = l.rewrites || [];
    state.trends = l.trends || [];
    state.trendSummary = l.trendSummary || (s.summary && s.summary.trends) || null;
    if (!keepUi) state.variants = state.variants || [];
    if (state.selected) {
      var hit = state.items.filter(function (x) { return x.id === state.selected.id; })[0];
      if (hit) state.selected = hit;
    }
    renderAll();
    var s0 = state.summary;
    say('本机榜单 ' + (s0.total || 0) + ' 条 · 今日新收 ' + (s0.today || 0) + ' 条 · 上次检索 ' +
      ago(s0.lastScanAt) + (state.provider ? ' · 改写服务已就绪' : ' · 还没填 AI Key，改写前请到 AI 设置填 DeepSeek Key'),
      !state.provider);
  }
  async function saveConfig() {
    var cfg = {
      enabled: !!($('cfgEnabled') || {}).checked,
      intervalMinutes: Number(($('cfgInterval') || {}).value || 30),
      windowHours: Number(($('cfgWindow') || {}).value || 48),
      maxItems: Number(($('cfgMax') || {}).value || 150),
      notify: !!($('cfgNotify') || {}).checked
    };
    var r = await send({ type: 'HOT_CONFIG', config: cfg });
    if (!r.ok) { say('保存失败：' + (r.error || '未知原因'), true); return; }
    state.summary = r.summary;
    renderCards();
    say('已保存：' + (cfg.enabled ? '每 ' + cfg.intervalMinutes + ' 分钟检索一次' : '定时检索已关闭') +
      '；榜单时间窗 ' + cfg.windowHours + ' 小时 ✓');
  }
  async function scanNow() {
    say('正在检索已打开的 X 页面…');
    var r = await send({ type: 'HOT_SCAN' });
    if (!r.ok) { say('检索失败：' + (r.error || '未知原因'), true); return; }
    setTimeout(function () { loadAll(true).catch(swallow); }, 900);
    say(r.tabs ? '已扫描 ' + r.tabs + ' 个 X 标签、读到 ' + r.scanned + ' 条帖子' +
      (r.trends ? '、' + r.trends + ' 条趋势词' : '') + '，榜单正在刷新…' :
      r.reason || '没有检测到已打开的 X 页面，本机榜单保持不变；可以点「🌐 打开 X 探索页补充热点」后再试。', !r.tabs);
  }
  async function doRewrite(id) {
    if (state.busy) { say('正在生成中，请稍等…', true); return; }
    var it = state.items.filter(function (x) { return x.id === id; })[0];
    if (!it) { say('这条热点不在当前榜单里了，请重新选一条。', true); return; }
    state.selected = it;
    renderSelection(); renderList();
    state.busy = true;
    var btn = $('rwGo'); if (btn) { btn.disabled = true; btn.textContent = '⏳ 正在改写…'; }
    say('正在把这条公开帖子正文 + 你的提示词发给 ' +
      (state.provider === 'deepseek' ? 'DeepSeek' : (state.provider === 'xai' ? 'xAI' : 'AI 服务')) + '…');
    var r = await send({ type: 'HOT_REWRITE', id: it.id, item: it,
      style: ($('rwStyle') || {}).value || 'opinion', extra: ($('rwExtra') || {}).value || '' });
    state.busy = false;
    if (btn) { btn.disabled = false; btn.textContent = '✨ 生成 3 条改写候选'; }
    if (!r.ok) { say('改写失败：' + (r.error || '未知原因'), true); return; }
    state.variants = r.variants || [];
    if (r.summary) state.summary = r.summary;
    var l = await send({ type: 'HOT_LIST', topic: state.topic, sort: state.sort, limit: 60 });
    state.items = l.items || []; state.rewrites = l.rewrites || [];
    renderAll();
    say('已生成 ' + state.variants.length + ' 条候选（' + (r.model || r.provider || 'AI') +
      '）。点「去 X 发推」只会预填到 X 发推页，仍由你手动点发送 ✓');
  }

  // ---------------------------------------------------------------- 事件（全部委托）
  document.addEventListener('click', safe(function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return;
    var act = el.getAttribute('data-act');
    if (act === 'open') { ev.preventDefault(); var u = el.getAttribute('data-url'); if (u) openPage(u); return; }
    if (act === 'expand') { el.classList.toggle('open'); return; }
    if (act === 'topic') { state.topic = el.getAttribute('data-topic') || 'all'; loadAll(true).catch(swallow); return; }
    if (act === 'copySrc') {
      var src = state.items.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
      if (src) copyText(src.text || '');
      return;
    }
    if (act === 'pick' || act === 'rewrite') {
      var it = state.items.filter(function (x) { return x.id === el.getAttribute('data-id'); })[0];
      if (it) { state.selected = it; renderSelection(); renderList(); }
      if (act === 'rewrite') doRewrite(it ? it.id : '').catch(swallow);
      return;
    }
    if (act === 'copy') { var i = Number(el.getAttribute('data-i')); copyText(state.variants[i] || ''); return; }
    if (act === 'post') {
      var j = Number(el.getAttribute('data-i'));
      var v = state.variants[j];
      if (v) openPage('https://x.com/intent/tweet?text=' + encodeURIComponent(v));
      return;
    }
    if (act === 'copyLog') {
      var k = Number(el.getAttribute('data-i'));
      var e = (state.rewrites || [])[k];
      if (e && e.variants && e.variants[0]) copyText(e.variants[0]);
      return;
    }
  }));
  document.addEventListener('change', safe(function (ev) {
    var id = ev.target && ev.target.id;
    if (id === 'sortBy') { state.sort = ev.target.value || 'hot'; loadAll(true).catch(swallow); }
  }));
  document.addEventListener('input', safe(function (ev) {
    if (ev.target && ev.target.id === 'searchText') { state.search = ev.target.value || ''; renderList(); }
  }));
  var bind = function (id, fn) { var el = $(id); if (el) el.addEventListener('click', safe(fn)); };
  bind('saveConfig', saveConfig);
  bind('scanNow', scanNow);
  bind('openExplore', function () { openPage('https://x.com/explore'); say('已打开 X 探索页；停留几秒即可采到热搜词，滚动几屏后点「🔍 立即检索」，或等下一次定时检索。'); });
  bind('clearAll', function () {
    if (!window.confirm('确定清空本机今日热点榜单、趋势词快照、往日归档与改写记录吗？（设置会保留）')) return;
    send({ type: 'HOT_CLEAR' }).then(function (r) {
      if (!r.ok) { say('清空失败：' + (r.error || ''), true); return; }
      state.selected = null; state.variants = [];
      loadAll(false).catch(swallow);
      say('本机热点数据已清空 ✓');
    }).catch(swallow);
  });
  bind('rwGo', function () {
    if (!state.selected) { say('请先在热点榜选一条帖子 ✍️', true); return; }
    doRewrite(state.selected.id).catch(swallow);
  });
  bind('openAiSettings', function () {
    openPage(chrome.runtime.getURL('popup.html'));
    say('已在新标签打开设置页；展开「🤖 AI 设置」→「✏️ 提示词设置」，改完点「保存设置」。');
  });
  try {
    chrome.storage.onChanged.addListener(safe(function (changes, area) {
      if (area !== 'local' || !changes || !changes.tapeHotStateV1) return;
      clearTimeout(state.reloadTimer);
      state.reloadTimer = setTimeout(function () { loadAll(true).catch(swallow); }, 600);
    }));
  } catch (e) {}

  // ---------------------------------------------------------------- 启动
  renderStyles();
  try { $('hotVer').textContent = 'v' + version(); } catch (e) {}
  loadAll(false).catch(function () { say('读取本机榜单失败，请重新加载扩展后再打开本页。', true); });
  }
  if (typeof TapeCreator !== 'undefined') TapeCreator.bind(attach);
  else attach(null);
})();

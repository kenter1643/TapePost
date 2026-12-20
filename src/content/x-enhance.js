/* 1.5.59：X 页面增强（可在弹窗关闭）
 * 1) 拓宽时间线：给 <html> 加 wbx-x-wide，由 tapepost.css 把 primaryColumn
 *    从 600px 放宽到 clamp(600px, 46vw, 880px)；只看本机样式，不改 DOM 结构。
 * 2) 帖子访问量徽标：读取 X 自己渲染的 analytics 图标 / aria-label 里的
 *    浏览量，在操作栏末尾加一枚只读徽标。1.5.64 起颜色不再是四档离散色，
 *    而是按浏览量（对数刻度，1k→10k 有明显跨度）与可见互动连续计算的
 *    「浅灰 → 鲜红」色带：数字越大底色越深、文字自动取白或深墨色。
 * 不发请求、不读凭证、不修改 X 原有文本；关掉开关会清掉自己加的徽标和样式类。 */
var WBX_VIEW_BADGE = 'wbx-x-views';
var WBX_VIEW_TIER = { low: '普通', mid: '活跃', warm: '升温', hot: '爆款' };
/* 1.5.61：X 2026-12-19 起操作栏按钮改挂 data-engagement-action="reply"/"like" 等，
 * 一批旧节点不再带 data-testid；同时保留旧选择器与 aria-label 兜底（页面语言
 * 中英文都可能出现）。 */
var WBX_SEL_REPLY = '[data-testid="reply"],[data-engagement-action="reply"],button[aria-label$=" Reply"],button[aria-label$="回复"]';
var WBX_SEL_LIKE = '[data-testid="like"],[data-testid="unlike"],[data-engagement-action="like"],[data-engagement-action="unlike"],button[aria-label$=" Like"],[aria-label$=" Unlike"],button[aria-label$="喜欢"],button[aria-label$="赞"]';
var WBX_SEL_REPOST = '[data-testid="retweet"],[data-testid="unretweet"],button[aria-label$=" Repost"],button[aria-label$="转推"],button[aria-label$="转发"]';

function wbxIsX() {
  return typeof SITE !== 'undefined' && SITE && SITE.id === 'x';
}

/* 把 "1.2K" / "3.4万" / "12,345" / "1.2M" 解析成整数 */
function wbxCountFrom(raw) {
  var s = String(raw == null ? '' : raw).replace(/,/g, '');
  var m = s.match(/([\d.]+)\s*(万|亿|[KMB])?/i);
  if (!m) return 0;
  var n = parseFloat(m[1]);
  if (!isFinite(n)) return 0;
  var u = (m[2] || '').toLowerCase();
  if (u === '万') n *= 10000;
  else if (u === '亿') n *= 100000000;
  else if (u === 'k') n *= 1000;
  else if (u === 'm') n *= 1000000;
  else if (u === 'b') n *= 1000000000;
  return Math.max(0, Math.round(n));
}

function wbxFmtCount(n) {
  n = Number(n) || 0;
  if (n >= 100000000) return (n / 100000000).toFixed(1) + '亿';
  if (n >= 10000) return (n / 10000).toFixed(1) + '万';
  if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
  return String(Math.round(n));
}

/* 帖子 id：article 内属于本条帖子的第一条 /status/<数字> 链接（优先带 time 的那条，
 * 避免取到引用帖的 id）；拿不到返回空串 */
function wbxStatusId(article) {
  if (!article || !article.querySelectorAll) return '';
  var links = article.querySelectorAll('a[href*="/status/"]');
  var fallback = '';
  for (var i = 0; i < links.length; i++) {
    var a = links[i];
    if (a.closest && a.closest('article') !== article) continue;
    var m = String(a.getAttribute('href') || '').match(/\/status\/(\d{5,30})/);
    if (!m) continue;
    if (a.querySelector && a.querySelector('time')) return m[1];
    if (!fallback) fallback = m[1];
  }
  return fallback;
}

/* 只读当前 article 已渲染的浏览数；拿不到就返回 0（不猜、不伪造）。
 * 1.5.60：X 2026 首页时间线操作栏不再渲染浏览数，只保留 analytics 图标 /
 * aria-label / 详情页元信息里的数字；正文文本不再参与匹配，避免把帖子内容里
 * 的「100 浏览」误当浏览量。 */
function wbxReadViews(article) {
  if (!article || !article.querySelector) return 0;
  var a = article.querySelector('a[href*="/analytics"]');
  if (a) {
    var n = wbxCountFrom((a.getAttribute('aria-label') || '') + ' ' + (a.innerText || ''));
    if (n > 0) return n;
  }
  var labels = article.querySelectorAll('[aria-label]');
  for (var i = 0; i < labels.length; i++) {
    var lab = '';
    try { lab = labels[i].getAttribute('aria-label') || ''; } catch (e) {}
    if (!/\bviews?\b|查看|浏览|阅读/i.test(lab)) continue;
    var v = wbxCountFrom(lab);
    if (v > 0) return v;
  }
  var nodes = article.querySelectorAll('div, span, a');
  for (var j = 0; j < nodes.length; j++) {
    var el = nodes[j];
    if (el.children && el.children.length) continue;
    if (el.closest && el.closest('[data-testid="tweetText"]')) continue;
    var t = '';
    try { t = String(el.textContent || '').replace(/\s+/g, ' ').trim(); } catch (e) {}
    if (!t || t.length > 40) continue;
    var mm = t.match(/^[\s·•]*([\d.,]+\s*(?:万|亿|[KMB])?)\s*(?:Views?|次查看|浏览|阅读)$/i);
    if (mm) {
      var vv = wbxCountFrom(mm[1]);
      if (vv > 0) return vv;
    }
  }
  return 0;
}

/* 1.5.60：时间线 DOM 没有浏览数时，用 hot-watch.js 汇总的本页只读映射
 * （window.__tapeViews，来自被动旁听的 X 自身 GraphQL 响应 + 本机快照） */
function wbxLocalViews(article) {
  var map = null;
  try { map = window.__tapeViews; } catch (e) { map = null; }
  if (!map) return 0;
  var id = wbxStatusId(article);
  if (!id) return 0;
  var v = Number(map[id]) || 0;
  return v > 0 ? v : 0;
}

function wbxArticleViews(article) {
  var dom = 0;
  try { dom = wbxReadViews(article); } catch (e) { dom = 0; }
  var loc = 0;
  try { loc = wbxLocalViews(article); } catch (e) { loc = 0; }
  return dom > loc ? dom : loc;
}

/* 页面可见的互动数（只读 aria-label / 文本，用于热度分档） */
function wbxReadMetric(article, selector) {
  if (!article || !article.querySelector) return 0;
  var nodes = article.querySelectorAll(selector);
  for (var i = 0; i < nodes.length; i++) {
    var node = nodes[i];
    var holder = (node.closest && node.closest('button,[role="button"]')) || node;
    var raw = '';
    try { raw = (holder.getAttribute('aria-label') || '') + ' ' + (holder.innerText || ''); } catch (e) {}
    if (/like|unlike|retweet|repost|reply|喜欢|赞|转推|转发|回复/i.test(raw) || /\d/.test(raw)) {
      var n = wbxCountFrom(raw);
      if (n > 0) return n;
    }
  }
  return 0;
}

/* 热度分档：浏览量为主，互动量为辅；颜色档位在 tapepost.css 里定义 */
function wbxHeatTier(views, likes, reposts, replies) {
  var eng = (Number(likes) || 0) + 2 * (Number(reposts) || 0) + 3 * (Number(replies) || 0);
  views = Number(views) || 0;
  if (views >= 100000 || eng >= 2000) return 'hot';
  if (views >= 10000 || eng >= 200) return 'warm';
  if (views >= 1000 || eng >= 20) return 'mid';
  return 'low';
}

/* 1.5.63：热度颜色改为连续色阶（浅 → 深），不再四档共用近似色。
 * 1.5.65：按反馈把色带改为「浅灰 → 光亮鲜红」：浅灰 → 冷灰 → 灰粉 → 粉红 →
 * 珊瑚红 → 鲜红，底色越深越红代表浏览量越高。
 * 位置 t 由 log10(浏览量) 在 316 → 316000 之间均匀展开（1k≈0.17、10k=0.50、
 * 100k≈0.83），互动量按 log 权重参与取较大值；色带亮度（相对亮度 Y）严格单调
 * 下降，文字按对比度自动取白或深墨色，确保浅底深字、深底白字都看得清。 */
var WBX_RAMP = [
  [0.00, [232, 235, 238]],
  [0.14, [216, 219, 222]],
  [0.28, [224, 195, 196]],
  [0.42, [240, 163, 165]],
  [0.56, [251, 125, 130]],
  [0.68, [251, 85, 96]],
  [0.80, [245, 52, 66]],
  [0.90, [236, 35, 52]],
  [1.00, [225, 29, 46]]
];
function wbxRampPos(views, likes, reposts, replies) {
  var v = Math.max(1, Number(views) || 0);
  var pv = (Math.log(v) / Math.LN10 - 2.5) / 3;
  var eng = (Number(likes) || 0) + 2 * (Number(reposts) || 0) + 3 * (Number(replies) || 0);
  var pe = eng > 0 ? (Math.log(1 + eng) / Math.LN10 - 1.2) / 3 : 0;
  return Math.max(0, Math.min(1, Math.max(pv, pe)));
}
function wbxRgbMix(a, b, k) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k)
  ];
}
function wbxRampColor(t) {
  var a = WBX_RAMP[0], b = WBX_RAMP[WBX_RAMP.length - 1];
  for (var i = 0; i < WBX_RAMP.length - 1; i++) {
    if (t >= WBX_RAMP[i][0] && t <= WBX_RAMP[i + 1][0]) { a = WBX_RAMP[i]; b = WBX_RAMP[i + 1]; break; }
  }
  var span = (b[0] - a[0]) || 1;
  return wbxRgbMix(a[1], b[1], Math.max(0, Math.min(1, (t - a[0]) / span)));
}
function wbxRgbLum(c) {
  var out = 0, w = [0.2126, 0.7152, 0.0722];
  for (var i = 0; i < 3; i++) {
    var x = c[i] / 255;
    out += w[i] * (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
  }
  return out;
}
function wbxHeatPaint(views, likes, reposts, replies) {
  var t = wbxRampPos(views, likes, reposts, replies);
  var c = wbxRampColor(t);
  var y = wbxRgbLum(c);
  var whiteGap = 1.05 / (y + 0.05);
  var darkY = wbxRgbLum([11, 26, 43]);
  var darkGap = (y + 0.05) / (darkY + 0.05);
  var fg = whiteGap >= darkGap ? [255, 255, 255] : [11, 26, 43];
  var bd = y > 0.2 ? wbxRgbMix(c, [0, 0, 0], 0.18) : wbxRgbMix(c, [255, 255, 255], 0.22);
  return {
    t: t,
    bg: 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')',
    fg: 'rgb(' + fg[0] + ',' + fg[1] + ',' + fg[2] + ')',
    bd: 'rgb(' + bd[0] + ',' + bd[1] + ',' + bd[2] + ')',
    sh: '0 1px ' + Math.round(4 + 6 * t) + 'px rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (0.16 + 0.22 * t).toFixed(2) + ')'
  };
}

/* 1.5.61：从回复按钮往上找同时包含点赞按钮、且不包含正文的那一行（操作栏）。
 * 新 X 的操作栏被多层等宽包装层包住、可能没有 role="group"，所以优先用
 * 「回复 → 往上直到出现点赞」的通用定位，再退回 role="group"。 */
function wbxActionBar(article) {
  if (!article || !article.querySelector) return null;
  var reply = article.querySelector(WBX_SEL_REPLY);
  if (reply) {
    var row = reply.parentElement, depth = 0;
    while (row && depth < 9 && row !== article) {
      if (row.querySelector && row.querySelector(WBX_SEL_LIKE) && !row.querySelector('[data-testid="tweetText"]')) return row;
      row = row.parentElement; depth++;
    }
  }
  var groups = article.querySelectorAll('[role="group"]');
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    if (g.closest && g.closest('article') !== article) continue;
    if (g.querySelector(WBX_SEL_REPLY) && g.querySelector(WBX_SEL_LIKE)) return g;
  }
  return null;
}

/* 操作栏直接子节点里，包住点赞按钮的那一格 */
function wbxLikeSlot(bar) {
  var kids = bar && bar.children;
  if (!kids) return null;
  for (var i = 0; i < kids.length; i++) {
    var c = kids[i];
    if (!c) continue;
    if ((c.matches && c.matches(WBX_SEL_LIKE)) || (c.querySelector && c.querySelector(WBX_SEL_LIKE))) return c;
  }
  return null;
}

/* 操作栏尾部固定宽度的一组（书签 / 分享 / Grok / 朗读） */
function wbxTrailingSlot(bar) {
  var kids = bar && bar.children;
  if (!kids) return null;
  for (var i = 0; i < kids.length; i++) {
    var c = kids[i];
    if (!c || !c.querySelector) continue;
    if (c.matches && c.matches('.flex.shrink-0')) return c;
    if (c.querySelector('button[aria-label="Share post"],button[aria-label="分享帖子"],[data-testid="bookmark"],[data-engagement-action="bookmark"],[data-testid="share"],[data-engagement-action="share"]')) return c;
  }
  return null;
}

function wbxClearViewBadges() {
  var old = document.querySelectorAll('.' + WBX_VIEW_BADGE);
  for (var i = 0; i < old.length; i++) { if (old[i].remove) old[i].remove(); }
}

function decorateXViews() {
  if (!wbxIsX()) return;
  try { layoutXWide(); } catch (e) {}
  if (typeof settings !== 'undefined' && settings.xViews === false) {
    wbxClearViewBadges();
    return;
  }
  var arts = document.querySelectorAll('article[data-testid="tweet"], article');
  for (var i = 0; i < arts.length; i++) {
    var art = arts[i];
    var views = wbxArticleViews(art);
    var badge = art.__wbxViews;
    if (!views) {
      if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
      art.__wbxViews = null;
      continue;
    }
    var bar = wbxActionBar(art);
    if (!bar) continue;
    if (!badge || !badge.parentNode || (badge.closest && badge.closest('article') !== art)) {
      badge = document.createElement('span');
      badge.className = WBX_VIEW_BADGE;
      badge.setAttribute('data-wbx-views', '1');
      badge.setAttribute('data-wbx-ramp', '1');
      badge.__wbxPaint = '';
      art.__wbxViews = badge;
    }
    // 1.5.61：紧跟点赞之后（与原版浏览量位置一致），找不到点赞格就放到尾部固定组之前
    var likeSlot = wbxLikeSlot(bar);
    var anchor = likeSlot ? likeSlot.nextSibling : wbxTrailingSlot(bar);
    if (badge.parentNode !== bar || badge.nextSibling !== anchor) bar.insertBefore(badge, anchor);
    var likes = wbxReadMetric(art, WBX_SEL_LIKE);
    var reposts = wbxReadMetric(art, WBX_SEL_REPOST);
    var replies = wbxReadMetric(art, WBX_SEL_REPLY);
    var tier = wbxHeatTier(views, likes, reposts, replies);
    var text = '浏览 ' + wbxFmtCount(views);
    if (badge.textContent !== text) badge.textContent = text;
    if (badge.getAttribute('data-tier') !== tier) badge.setAttribute('data-tier', tier);
    // 1.5.63：连续色阶——按浏览量 + 互动的对数位置算出底色 / 文字 / 边框，写进 CSS 变量
    var paint = wbxHeatPaint(views, likes, reposts, replies);
    var depth = Math.round(paint.t * 100);
    var pkey = paint.bg + '|' + paint.fg + '|' + paint.bd + '|' + paint.sh + '|' + depth;
    if (badge.__wbxPaint !== pkey) {
      badge.__wbxPaint = pkey;
      if (badge.style && badge.style.setProperty) {
        badge.style.setProperty('--wbx-vbg', paint.bg);
        badge.style.setProperty('--wbx-vfg', paint.fg);
        badge.style.setProperty('--wbx-vbd', paint.bd);
        badge.style.setProperty('--wbx-vsh', paint.sh);
      }
    }
    if (badge.getAttribute('data-depth') !== String(depth)) badge.setAttribute('data-depth', String(depth));
    var tip = '访问量 ' + wbxFmtCount(views) + ' · 热度：' + (WBX_VIEW_TIER[tier] || '') + ' · 深度 ' + depth + '%（颜色越深浏览量越高，按页面可见的浏览量与互动估算）';
    if (badge.title !== tip) badge.title = tip;
    if (badge.getAttribute('aria-label') !== tip) badge.setAttribute('aria-label', tip);
  }
}

/* 1.5.61：X 2026 的列宽由 header + main 里的包装层（祖先 div）控制，只改
 * primaryColumn 自身的 width 会被外层固定宽度和内部 .r-1ye8kvj 限制住。
 * 做法参考 Refreshing 的列宽逻辑：先按原生几何量出中心点、导航宽与右栏占位，
 * 再给 primaryColumn 的祖先包装层、header 导航与 primaryColumn 一起套变量。 */
var wbxWideApplied = '';
var wbxWideCol = null;
function wbxClearWide() {
  var root = document.documentElement;
  if (root && root.classList) root.classList.remove('wbx-x-wide');
  if (root && root.style) {
    root.style.removeProperty('--tpw-col-w');
    root.style.removeProperty('--tpw-extra');
    root.style.removeProperty('--tpw-nav-w');
  }
  var gs = document.querySelectorAll('[data-tpw-group]');
  for (var i = 0; i < gs.length; i++) gs[i].removeAttribute('data-tpw-group');
  var hs = document.querySelectorAll('[data-tpw-nav]');
  for (var j = 0; j < hs.length; j++) hs[j].removeAttribute('data-tpw-nav');
}
function layoutXWide(force) {
  if (typeof settings !== 'undefined' && settings.xWide === false) {
    wbxClearWide(); wbxWideApplied = ''; wbxWideCol = null; return;
  }
  var root = document.documentElement;
  if (!root || typeof document === 'undefined' || !document.querySelector) return;
  var column = document.querySelector('[data-testid="primaryColumn"]');
  var main = column && column.closest ? column.closest('main') : null;
  var header = main && main.previousElementSibling && main.previousElementSibling.tagName === 'HEADER'
    ? main.previousElementSibling : document.querySelector('header[role="banner"]');
  if (!column || !main || !header) return;
  var key = window.innerWidth + '|' + Math.round((window.visualViewport && window.visualViewport.width) || 0) + '|' + (location.pathname || '');
  if (!force && wbxWideApplied === key && wbxWideCol === column) return;

  var groups = [];
  for (var node = column.parentElement; node && node !== main; node = node.parentElement) groups.push(node);
  if (!groups.length) { wbxClearWide(); wbxWideApplied = key; return; }

  // 先清掉上次的列宽，量 X 原生 600px 布局的几何；同一个 JS 任务里随后写回，不会闪
  wbxClearWide();
  var rect = column.getBoundingClientRect();
  if (!rect || !rect.width) return;
  // Chat / Grok 等原生就更宽的列不动
  if (rect.width > 600.5) { wbxWideApplied = key; wbxWideCol = column; return; }
  var center = rect.left + rect.width / 2;
  var desired = Math.max(600, Math.min(880, Math.round(window.innerWidth * 0.46)));
  var sidebar = document.querySelector('[data-testid="sidebarColumn"]');
  var sbRect = sidebar && sidebar.getBoundingClientRect ? sidebar.getBoundingClientRect() : null;
  var sbStyle = sidebar && window.getComputedStyle ? window.getComputedStyle(sidebar) : null;
  var sidebarVisible = !!sbRect && sbRect.width > 0 && (!sbStyle || (sbStyle.display !== 'none' && sbStyle.visibility !== 'hidden'));
  var extra = sidebarVisible ? (sbRect.width + Math.max(0, sbRect.left - rect.right)) : 0;
  var nav = header.firstElementChild;
  var navWidth = nav ? nav.getBoundingClientRect().width : 0;
  if (!navWidth) return;
  var avail = Math.min(
    Math.floor(2 * (center - navWidth - 16)),
    Math.floor(2 * (root.clientWidth - 8 - extra - center))
  );
  var effective = Math.min(desired, avail);
  wbxWideApplied = key;
  wbxWideCol = column;
  if (effective <= 601) return; // 窗口不够宽，保持原样
  var colLeft = Math.max(0, Math.round(center - effective / 2));
  root.style.setProperty('--tpw-col-w', Math.round(effective) + 'px');
  root.style.setProperty('--tpw-extra', Math.round(extra) + 'px');
  root.style.setProperty('--tpw-nav-w', colLeft + 'px');
  header.setAttribute('data-tpw-nav', '1');
  for (var g = 0; g < groups.length; g++) groups[g].setAttribute('data-tpw-group', '1');
  root.classList.add('wbx-x-wide');
}

/* 设置生效 / 热切换入口：main.js 初始化、sync 设置变化、每轮扫描都会调用 */
function applyXEnhance() {
  if (!wbxIsX()) return;
  try { layoutXWide(); } catch (e) {}
  try { decorateXViews(); } catch (e) {}
  try { wbxWriteDiag(); } catch (e) {}
}

/* 1.5.61 临时诊断（只写本机 chrome.storage.local 的 tapeXDiagV1，用于真机确认
 * 拓宽类、操作栏定位、浏览量映射是否到位；下个版本清理） */
var wbxDiagLast = 0;
function wbxWriteDiag() {
  try {
    var now = Date.now();
    if (now - wbxDiagLast < 2500) return;
    wbxDiagLast = now;
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    var col = document.querySelector('[data-testid="primaryColumn"]');
    var arts = document.querySelectorAll('article');
    var bars = 0, samples = [];
    for (var i = 0; i < arts.length; i++) {
      var b = wbxActionBar(arts[i]);
      if (b) bars++;
      if (samples.length < 4) {
        var id = wbxStatusId(arts[i]);
        samples.push((id ? id.slice(-6) : '-') + ':' + (wbxArticleViews(arts[i]) || 0) + ':' + (b ? 1 : 0));
      }
    }
    var map = null;
    try { map = window.__tapeViews; } catch (e) {}
    chrome.storage.local.set({ tapeXDiagV1: {
      at: now,
      ver: (chrome.runtime && chrome.runtime.getManifest ? chrome.runtime.getManifest().version : ''),
      wide: !!(document.documentElement && document.documentElement.classList && document.documentElement.classList.contains('wbx-x-wide')),
      win: window.innerWidth, colW: col ? Math.round(col.getBoundingClientRect().width) : -1,
      arts: arts.length, bars: bars, badges: document.querySelectorAll('.' + WBX_VIEW_BADGE).length,
      mapn: map ? Object.keys(map).length : -1, s: samples.join(' ')
    } }, function () { void (chrome.runtime && chrome.runtime.lastError); });
  } catch (e) {}
}

/* 1.5.60：hot-watch 的浏览量映射更新（接口旁听到 / 快照回填 / 账号切换）时立即重绘 */
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('tp-views-updated', function () {
      try { decorateXViews(); } catch (e) {}
      try { wbxWriteDiag(); } catch (e) {}
    });
    window.addEventListener('resize', function () { try { layoutXWide(); } catch (e) {} });
  }
} catch (e) {}

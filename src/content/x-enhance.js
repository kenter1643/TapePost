/* 1.5.59：X 页面增强（可在弹窗关闭）
 * 帖子访问量徽标：读取 X 自己渲染的 analytics 图标 / aria-label 里的
 *    浏览量，在操作栏末尾加一枚只读徽标。1.5.64 起颜色不再是四档离散色，
 *    而是按浏览量（对数刻度，1k→10k 有明显跨度）与可见互动连续计算的
 *    「浅灰 → 鲜红」色带：数字越大底色越深、文字自动取白或深墨色。
 * 不发请求、不读凭证、不修改 X 原有文本；关掉开关会清掉自己加的徽标和样式类。 */
var WBX_VIEW_BADGE = 'wbx-x-views';
var WBX_VIEW_TIER = { low: '普通', mid: '活跃', warm: '升温', hot: '爆款' };
/* 1.5.72：浏览流速档位（每小时新增浏览）——只影响徽标流光速度 / 强度与外发光，
 * 底色仍由浏览量色阶决定；没有足够采样（<2 个点或样本过期）时保持 still。 */
var WBX_FLOW_TIER = { still: '尚无流速', trickle: '涓流', flow: '流动', fast: '疾速', blast: '炽爆' };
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
function wbxHeatPaint(views, likes, reposts, replies, rate, mode) {
  var t = wbxRampPos(views, likes, reposts, replies);
  var c = wbxRampColor(t);
  var y = wbxRgbLum(c);
  var whiteGap = 1.05 / (y + 0.05);
  var darkY = wbxRgbLum([11, 26, 43]);
  var darkGap = (y + 0.05) / (darkY + 0.05);
  var fg = whiteGap >= darkGap ? [255, 255, 255] : [11, 26, 43];
  var bd = y > 0.2 ? wbxRgbMix(c, [0, 0, 0], 0.18) : wbxRgbMix(c, [255, 255, 255], 0.22);
  // 1.5.73：底色做成上亮下深的釉面渐变（仍由浏览量色阶决定），文字加对比色 / 轻投影
  var hi = wbxRgbMix(c, [255, 255, 255], y > 0.45 ? 0.2 : 0.14);
  var lo = wbxRgbMix(c, [0, 0, 0], 0.07);
  var bg = 'linear-gradient(180deg,rgb(' + hi[0] + ',' + hi[1] + ',' + hi[2] + ') 0%,rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ') 52%,rgb(' + lo[0] + ',' + lo[1] + ',' + lo[2] + ') 100%)';
  // 1.5.72 / 1.5.73：流速只改流光强度 / 周期与速度胶囊，不改底色（底色=浏览量）
  var flow = wbxFlowTier(rate);
  var vop = flow === 'blast' ? 0.82 : flow === 'fast' ? 0.64 : flow === 'flow' ? 0.46 : flow === 'trickle' ? 0.3 : 0;
  var shineRgb = fg[0] === 255 ? '255,255,255' : '236,35,52';
  var rc = 'rgb(' + fg[0] + ',' + fg[1] + ',' + fg[2] + ')';
  return {
    t: t,
    bg: bg,
    fg: 'rgb(' + fg[0] + ',' + fg[1] + ',' + fg[2] + ')',
    bd: 'rgb(' + bd[0] + ',' + bd[1] + ',' + bd[2] + ')',
    sh: '0 1px ' + Math.round(3 + 5 * t) + 'px rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (0.18 + 0.2 * t).toFixed(2) + ')',
    ts: fg[0] === 255 ? '0 1px 1px rgba(0,0,0,.22)' : 'none',
    flow: flow,
    vop: vop,
    shine: 'rgba(' + shineRgb + ',' + vop + ')',
    rc: rc,
    vrb: fg[0] === 255
      ? (mode === 'avg' ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.26)')
      : (mode === 'avg' ? 'rgba(255,255,255,.28)' : 'rgba(255,255,255,.46)'),
    dur: wbxFlowDur(rate)
  };
}

/* 1.5.72：浏览流速 —— hot-watch 把同一帖子多次看到的浏览量采样放在
 * window.__tapeFlow[id].s = [[时间, 浏览量], ...]，这里用 HotCore.flowRate 算
 * 「最近一小时新增浏览」；流速越大徽标流光扫得越快（--wbx-vdur）、越亮
 * （--wbx-vshine），档位只影响动效与速度文字，不覆盖浏览量底色色阶。 */
function wbxFlowTier(rate) {
  var n = Number(rate) || 0;
  if (n <= 0) return 'still';
  if (n < 200) return 'trickle';
  if (n < 2000) return 'flow';
  if (n < 20000) return 'fast';
  return 'blast';
}
/* 流速 → 流光周期（秒）：7s 起步，越快越短，下限 0.55s；连续变化而非四档跳变 */
function wbxFlowDur(rate) {
  var n = Math.max(0, Number(rate) || 0);
  if (!n) return 0;
  var s = 7 / Math.pow(1 + n / 300, 0.55);
  return Math.max(0.55, Math.round(Math.min(7, s) * 100) / 100);
}
/* 流速 → 展示文字：10 以下留 1 位小数，1k / 1万 缩写，不显示 0 */
function wbxFmtRate(n) {
  n = Number(n) || 0;
  if (n <= 0) return '0';
  if (n < 10) return (Math.round(n * 10) / 10).toFixed(1).replace(/\.0$/, '');
  if (n >= 100000000) return (n / 100000000).toFixed(1).replace(/\.0$/, '') + '亿';
  if (n >= 10000) return (n / 10000).toFixed(n >= 100000 ? 0 : 1).replace(/\.0$/, '') + '万';
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(n));
}
/* 发帖时间（毫秒）：优先取本条帖子 /status 链接里的 <time datetime>，避开引用帖 */
function wbxPostedAt(article) {
  if (!article || !article.querySelectorAll) return 0;
  var links = article.querySelectorAll('a[href*="/status/"]');
  for (var i = 0; i < links.length; i++) {
    var a = links[i];
    if (a.closest && a.closest('article') !== article) continue;
    var t = a.querySelector && a.querySelector('time[datetime]');
    if (!t) continue;
    var ms = Date.parse(t.getAttribute('datetime') || '');
    if (isFinite(ms) && ms > 0) return ms;
  }
  var any = article.querySelector && article.querySelector('time[datetime]');
  if (any) {
    var ms2 = Date.parse(any.getAttribute('datetime') || '');
    if (isFinite(ms2) && ms2 > 0) return ms2;
  }
  return 0;
}
/* 1.5.73：流速取数分两级——
 *   1) live：本机对同一条帖留过 ≥2 个时间点且最近 60 分钟有增长 → 实时新增浏览/小时；
 *   2) avg ：只有一次样本（首页新加载的帖大多如此）时，用「公开浏览量 ÷ 发帖时长」
 *      给出均速参考（至少按 0.5 小时算），并明确标成 ≈ / 均速，不冒充实时测量。
 * 这样每条有浏览量的帖子一打开就有流速可看，不再因为只见过一次而完全空白。 */
function wbxArticleFlowInfo(article, now, views) {
  var t = Number(now) || Date.now();
  var map = null;
  try { map = window.__tapeFlow; } catch (e) { map = null; }
  var id = wbxStatusId(article);
  if (map && id) {
    var ent = map[id];
    var s = ent && ent.s;
    if (s && s.length) {
      try {
        var C = window.HotCore;
        if (C && C.flowRate) {
          var live = Number(C.flowRate(s, t)) || 0;
          if (live > 0) return { rate: live, mode: 'live', hours: 0 };
        }
      } catch (e) {}
    }
  }
  var v = Number(views) || 0;
  if (!v) { try { v = wbxArticleViews(article); } catch (e) { v = 0; } }
  if (v > 0) {
    var posted = wbxPostedAt(article);
    if (posted > 0 && t > posted) {
      var hours = (t - posted) / 3600000;
      var avg = 0;
      try {
        var HC = window.HotCore;
        if (HC && HC.flowAvg) avg = Number(HC.flowAvg(v, posted, t)) || 0;
      } catch (e) {}
      if (!avg) avg = Math.max(1, Math.round(v / Math.max(0.5, hours)));
      if (avg > 0) return { rate: avg, mode: 'avg', hours: hours };
    }
  }
  return { rate: 0, mode: 'none', hours: 0 };
}
function wbxArticleFlow(article, now) {
  return wbxArticleFlowInfo(article, now).rate;
}
function wbxFmtAge(hours) {
  var h = Number(hours) || 0;
  if (h < 1) return Math.max(1, Math.round(h * 60)) + ' 分钟';
  if (h < 24) return (Math.round(h * 10) / 10) + ' 小时';
  return (Math.round(h / 2.4) / 10) + ' 天';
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
    if (!badge || !badge.parentNode || !badge.__wbxNum || (badge.closest && badge.closest('article') !== art)) {
      if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
      badge = document.createElement('span');
      badge.className = WBX_VIEW_BADGE;
      badge.setAttribute('data-wbx-views', '1');
      badge.setAttribute('data-wbx-ramp', '1');
      badge.setAttribute('data-wbx-flow', '1');
      badge.__wbxPaint = '';
      // 1.5.73：徽标改成「眼睛图标 + 浏览量 + 速度胶囊」两段式，更紧凑也更好认
      var icoEl = document.createElement('span');
      icoEl.className = 'wbx-vico';
      icoEl.setAttribute('aria-hidden', 'true');
      icoEl.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12S6 5.6 12 5.6 21.5 12 21.5 12 18 18.4 12 18.4 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
      var numEl = document.createElement('span');
      numEl.className = 'wbx-vnum';
      var rateEl = document.createElement('span');
      rateEl.className = 'wbx-vrate';
      rateEl.setAttribute('aria-hidden', 'true');
      badge.appendChild(icoEl);
      badge.appendChild(numEl);
      badge.appendChild(rateEl);
      badge.__wbxNum = numEl;
      badge.__wbxRate = rateEl;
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
    var countText = wbxFmtCount(views);
    if (badge.__wbxNum.textContent !== countText) badge.__wbxNum.textContent = countText;
    // 1.5.72 / 1.5.73：流速（实时优先，否则均速兜底）→ 速度胶囊 + 档位 + 流光周期
    var info = wbxArticleFlowInfo(art, 0, views);
    var rate = info.rate;
    var flowTier = wbxFlowTier(rate);
    var rateText = rate > 0 ? (info.mode === 'live' ? '↑' : '≈') + wbxFmtRate(rate) + '/h' : '';
    if (badge.__wbxRate.textContent !== rateText) badge.__wbxRate.textContent = rateText;
    if (badge.getAttribute('data-tier') !== tier) badge.setAttribute('data-tier', tier);
    if (badge.getAttribute('data-flow') !== flowTier) badge.setAttribute('data-flow', flowTier);
    if (badge.getAttribute('data-mode') !== info.mode) badge.setAttribute('data-mode', info.mode);
    // 1.5.63 / 1.5.73：按浏览量 + 互动对数位置算底色渐变 / 文字 / 边框，写进 CSS 变量
    var paint = wbxHeatPaint(views, likes, reposts, replies, rate, info.mode);
    var depth = Math.round(paint.t * 100);
    var pkey = paint.bg + '|' + paint.fg + '|' + paint.bd + '|' + paint.sh + '|' + paint.ts + '|' + depth + '|' + flowTier + '|' + rate + '|' + info.mode + '|' + paint.dur;
    if (badge.__wbxPaint !== pkey) {
      badge.__wbxPaint = pkey;
      if (badge.style && badge.style.setProperty) {
        badge.style.setProperty('--wbx-vbg', paint.bg);
        badge.style.setProperty('--wbx-vfg', paint.fg);
        badge.style.setProperty('--wbx-vbd', paint.bd);
        badge.style.setProperty('--wbx-vsh', paint.sh);
        badge.style.setProperty('--wbx-vts', paint.ts);
        badge.style.setProperty('--wbx-vshine', paint.shine);
        badge.style.setProperty('--wbx-vrc', paint.rc);
        badge.style.setProperty('--wbx-vrate-bg', paint.vrb);
        badge.style.setProperty('--wbx-vdur', paint.dur + 's');
      }
    }
    if (badge.getAttribute('data-depth') !== String(depth)) badge.setAttribute('data-depth', String(depth));
    if (badge.getAttribute('data-vel') !== String(rate)) badge.setAttribute('data-vel', String(rate));
    var flowTip = rate > 0
      ? (info.mode === 'live'
        ? ' · 实时流速 ' + wbxFmtRate(rate) + '/小时（' + (WBX_FLOW_TIER[flowTier] || '') + '）'
        : ' · 均速 ≈' + wbxFmtRate(rate) + '/小时（按发布 ' + wbxFmtAge(info.hours) + '平均估算，多次看到后转为实时流速）')
      : ' · 流速：暂无足够样本';
    var tip = '浏览量 ' + countText + ' · 热度：' + (WBX_VIEW_TIER[tier] || '') + flowTip +
      ' · 深度 ' + depth + '%（底色越深浏览量越高；流光越快涨得越快）';
    if (badge.title !== tip) badge.title = tip;
    if (badge.getAttribute('aria-label') !== tip) badge.setAttribute('aria-label', tip);
  }
}

/* 设置生效 / 热切换入口：main.js 初始化、sync 设置变化、每轮扫描都会调用 */
function applyXEnhance() {
  if (!wbxIsX()) return;
  try { decorateXViews(); } catch (e) {}
}

/* 1.5.60：hot-watch 的浏览量映射更新（接口旁听到 / 快照回填 / 账号切换）时立即重绘 */
try {
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('tp-views-updated', function () {
      try { decorateXViews(); } catch (e) {}
    });
  }
} catch (e) {}

/* 1.5.72：流速会随时间自然过期（45 分钟没有新样本 → 归 0），每 30 秒轻量重绘一次，
 * 页面不可见时跳过；只更新已有徽标的档位 / 速度文字 / 变量，不重建节点。 */
try {
  if (typeof window !== 'undefined' && window.setInterval) {
    window.setInterval(function () {
      try { if (!document.hidden) decorateXViews(); } catch (e) {}
    }, 30000);
  }
} catch (e) {}

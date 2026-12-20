/* 插件自己打开的 X 发布页不注入「一键转发」按钮：否则发推框里会再叠一个。
 * 1.3.1：/compose/post 也是用户点「回复」后的弹窗页，卡片按钮同样不注入，
 * 但「AI 评论」要照常注入到回复框右侧——这两件事拆开处理。
 * 只放在扫描入口判定（不放 init），X 是 SPA，返回时间线后还能恢复扫描。 */
function isXIntentPage() {
  if (!SITE || SITE.id !== 'x') return false;
  const p = String(PAGE_PATH || '/').toLowerCase();
  return p.indexOf('/intent/') === 0 || p.indexOf('/i/flow/') === 0 ||
    p.indexOf('/compose/') === 0;
}

/* ---------- 1.5.2：视频内容的「一键转发」入口兜底 ----------
 * 真机（2026-11-13，已登录 weibo.com）确认两处漏注入：
 *   ① 首页信息流的视频微博：播放前只有封面 + 播放按钮 + 「xxx的微博视频」
 *      链接，没有 <video>、也没有正文节点 → injectIntoCard 找不到锚点直接
 *      return，整条视频一个按钮都没有；
 *   ② /tv 视频频道：网格卡片既不是 article 也不是 feed_list_item，
 *      getCards() 返回空，整页没有按钮。
 * 这里不依赖卡片选择器，直接从「视频信号」反查内容单元，挂一条独立的
 * 悬浮转发条（一键转发 + 视频剪辑）。它用独立 class，不参与 injectIntoCard
 * 的 existing 判定，也不会被两套逻辑互相重建。
 */
function videoEntryHost(node) {
  try {
    if (node.closest) {
      const known = node.closest(CARD_SELECTORS.join(','));
      if (known && known.appendChild) return known;
    }
  } catch (e) {}
  let el = node;
  for (let i = 0; i < 8 && el && el !== document.body && el !== document.documentElement; i++) {
    try {
      if (el.closest && el.closest('nav, header, aside, footer')) break;
      const r = el.getBoundingClientRect && el.getBoundingClientRect();
      const t = cleanText(el.innerText || el.textContent || '');
      if (r && r.width >= 200 && r.height >= 90 && t.length >= 6) return el;
    } catch (e) {}
    el = el.parentElement;
  }
  return (node.parentElement && node.parentElement.appendChild) ? node.parentElement : null;
}

/* ---------- 1.5.4：视频内容的「根层固定入口」 ----------
 * 真机结论（2026-11-14，1.5.3，微博首页视频帖）：把按钮挂进视频卡片内部
 * 不可靠 —— 播放器图层自带高层级与 overflow 裁剪、无障碍文本（加载百分比 /
 * 当前时间）不断变化让内容指纹抖动、微博前端框架还会重渲染并抹掉外来节点。
 * 现在入口挂在 document.body，用 fixed 定位跟随卡片右上角；卡片离开视口自动
 * 隐藏，被页面删掉也能在下一轮扫描自愈重建。bar 不在卡片内，因此不会触发
 * 「删按钮 → MutationObserver → 再删」的自激循环。 */
const VIDEO_BARS = new Map();   // 内容单元 -> 固定条

function videoContentUnits() {
  const units = new Set();
  let cards = [];
  try { cards = getCards(); } catch (e) {}
  // ① 已知卡片里含视频信号的（首页 <article> 视频帖走这条）
  const known = cards.filter((c) => {
    try { return !!(c.querySelector && c.querySelector(VIDEO_SIGNAL_SEL)); } catch (e) { return false; }
  });
  known.forEach((c) => units.add(c));
  // ② 卡片选择器覆盖不到的视频单元（/tv 网格、播放器浮层）从信号反查宿主
  try {
    document.querySelectorAll(VIDEO_SIGNAL_SEL).forEach((n) => {
      if (!n || !n.getBoundingClientRect) return;
      if (n.closest && n.closest('#wbx-video-studio, [id^="wbx-"], .wbx-video-entry')) return;
      if (known.some((c) => c === n || (c.contains && c.contains(n)))) return;
      const r = n.getBoundingClientRect();
      if (!r || r.width < 60 || r.height < 20) return;
      const host = videoEntryHost(n);
      if (host && host.appendChild && host !== document.body && host !== document.documentElement) units.add(host);
    });
  } catch (e) {}
  const arr = Array.from(units);
  // 同一条视频帖可能被多条路径命中，只保留最外层内容单元，避免重复入口
  return arr.filter((u) => !arr.some((o) => o !== u && o.contains && o.contains(u)));
}

function makeVideoBar(card) {
  const bar = document.createElement('div');
  bar.className = 'wbx-video-entry';
  bar.setAttribute('data-wbx-video-entry', '1');

  const fwd = document.createElement('button');
  fwd.type = 'button';
  fwd.className = 'wbx-fwd-btn';
  fwd.textContent = '一键转发';
  fwd.title = 'TapePost · 视频一键转发（剪接 + 逐帧去水印后发到 X）· ' + WBX_VERSION;
  fwd.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    // 固定条挂在 body 下，按钮 closest() 找不到卡片，必须直接用关联的 card
    return onRepost(card, fwd);
  });

  const clip = document.createElement('button');
  clip.type = 'button';
  clip.className = 'wbx-clip-btn';
  clip.textContent = '视频剪辑';
  clip.title = 'TapePost · 剪接片段 + 逐帧去水印 + 导出 · ' + WBX_VERSION;
  clip.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    return onVideoStudio(card);
  });

  bar.appendChild(fwd);
  bar.appendChild(clip);
  (document.body || document.documentElement).appendChild(bar);
  VIDEO_BARS.set(card, bar);
  return bar;
}

function updateVideoBars() {
  const vh = window.innerHeight || 800;
  const vw = window.innerWidth || 1200;
  VIDEO_BARS.forEach((bar, card) => {
    try {
      if (!bar || bar.isConnected === false || !card || card.isConnected === false) {
        try { if (bar && bar.remove) bar.remove(); } catch (e) {}
        VIDEO_BARS.delete(card);
        return;
      }
      const r = card.getBoundingClientRect && card.getBoundingClientRect();
      // 卡片不在视口内时收起入口，避免悬浮条孤零零停在页面角落
      if (!r || r.width < 120 || r.height < 60 ||
          r.bottom < 40 || r.top > vh - 24 || r.right < 40 || r.left > vw - 40) {
        bar.style.display = 'none';
        return;
      }
      bar.style.display = 'inline-flex';
      const w = bar.offsetWidth || 156;
      bar.style.left = Math.max(6, Math.min(vw - w - 6, r.right - w - 10)) + 'px';
      bar.style.top = Math.max(6, Math.min(vh - 34, r.top + 6)) + 'px';
    } catch (e) {}
  });
}

function injectVideoEntries() {
  // 视频 HD 接口是微博专属；X / 知乎等站的卡片仍走原有标准按钮组
  if (!SITE || SITE.id !== 'weibo') return;
  /* 兼容 1.5.2 / 1.5.3：旧版把悬浮条挂在卡片内部。重载扩展但没刷新页面时
   * 这些残留会和新入口并存，这里统一清掉（新条的父节点是 document.body）。 */
  try {
    Array.from(document.querySelectorAll('.wbx-video-entry')).forEach((old) => {
      if (old.parentElement && old.parentElement !== document.body) {
        try { old.remove(); } catch (e) {}
      }
    });
  } catch (e) {}
  const units = videoContentUnits();
  const live = new Set(units);
  // 卡片被框架换掉 / 滚出虚拟列表时清掉失效入口
  VIDEO_BARS.forEach((bar, card) => {
    if (!live.has(card) || card.isConnected === false) {
      try { bar.remove(); } catch (e) {}
      VIDEO_BARS.delete(card);
    }
  });
  for (const unit of units) {
    try { if (!VIDEO_BARS.has(unit)) makeVideoBar(unit); } catch (e) {}
  }
  updateVideoBars();
}

// ---------- 找卡片 + 注入按钮 ----------
function getCards() {
  // 合并所有选择器（而不是命中第一个就 break）：无限滚动插入的新卡片
  // 可能用不同容器，漏一种是「往下拉没按钮」的常见原因
  const set = new Set();
  for (const s of CARD_SELECTORS) {
    try { document.querySelectorAll(s).forEach((el) => set.add(el)); } catch (e) {}
  }
  const all = Array.from(set);
  return all.filter((c) => !all.some((o) => o !== c && o.contains && o.contains(c)));
}

function findAnchor(card, textNode) {
  if (!textNode) return null;
  const tag = (textNode.tagName || '').toUpperCase();
  if (tag === 'DIV' || tag === 'SECTION' || tag === 'P' || tag === 'ARTICLE') return textNode;
  let el = textNode.parentElement;
  for (let i = 0; i < 2 && el && el !== card; i++) {
    const t = (el.tagName || '').toUpperCase();
    if (t === 'DIV' || t === 'SECTION' || t === 'P') return el;
    el = el.parentElement;
  }
  return textNode;
}

function ensureRelative(el) {
  try {
    if (!el.style) return;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    // 宿主自己已有定位上下文（absolute/fixed/relative）就不要改，避免破坏微博布局
    if (cs && cs.position && cs.position !== 'static') return;
    // important：微博的 CSS 常带更高优先级，普通 inline 会被覆盖导致按钮飘走
    if (typeof el.style.setProperty === 'function') {
      el.style.setProperty('position', 'relative', 'important');
    } else {
      el.style.position = 'relative';
    }
  } catch (e) {
    if (el.style) el.style.position = 'relative';
  }
}

function markNativeRepost(card) {
  const bar = card.querySelector('[node-type="feed_list_options"], .card-act, footer');
  const scope = bar || card;
  let n = 0;
  try {
    scope.querySelectorAll('a, button, li, span').forEach((el) => {
      if (n >= 1) return;
      const txt = (el.innerText || el.textContent || '').replace(/\s/g, '');
      if (txt.includes('转发') && !el.dataset.wbxMarked && el.className !== 'wbx-repost-btn') {
        el.dataset.wbxMarked = '1';
        el.classList.add('wbx-repost-mark');
        el.title = (el.title ? el.title + '；' : '') + '点内容右上角「一键转发」';
        n++;
      }
    });
  } catch (e) {}
}

function injectIntoCard(card) {
  /* 1.5.52：X 时间线推文卡片右上角不再注入「一键转发」按钮。
   * 真机反馈这枚 absolute 按钮（top:2px/right:2px）压在推文正文右上角、
   * 挡住内容。X 站点一律不往卡片注入按钮组，并清掉升级前残留的旧按钮与标记；
   * 回复区的蓝V / AI 评论 / T 按钮由 injectIntoReplyComposers 独立注入，
   * onRepost 主链路、其它站点（微博等）卡片按钮全部保留。 */
  if (SITE && SITE.id === 'x') {
    try {
      if (card && card.querySelectorAll) {
        card.querySelectorAll('.wbx-btn-group, .wbx-repost-btn').forEach((n) => {
          try { n.remove(); } catch (e) {}
        });
        card.querySelectorAll('.wbx-repost-mark').forEach((n) => {
          try { if (n.classList) n.classList.remove('wbx-repost-mark'); } catch (e) {}
        });
      }
    } catch (e) {}
    return;
  }
  /*
   * 修复：早退校验用 quickFingerprint(card)，保存的却曾经是
   * postFingerprint(post)（两者口径不同，bid/文本清洗结果常不一致）。
   * 结果每轮扫描都判定「内容变了」→ 删掉按钮再建 → 触发 MutationObserver
   * → 再扫描 → 无限自触发循环，按钮节点活不过几百毫秒，用户点击直接丢失。
   * 现在校验和保存统一用同一个 qfp，内容不变时一律早退、不再碰 DOM。
   */
  /* 1.5.2：视频单元若已挂独立悬浮入口，不要再叠一组标准按钮，
   * 否则两套入口互相触发 MutationObserver，按钮会不停闪烁。 */
  const floating = card.querySelector && card.querySelector('.wbx-video-entry');
  if (floating) return;
  const qfp = quickFingerprint(card);
  // 1.3.1 起「AI 评论」按钮移到 X 回复填写区右侧，卡片上只留「一键转发」。
  const existing = card.querySelector('.wbx-btn-group') || card.querySelector('.wbx-repost-btn');
  const groupIntact = existing && (String(existing.className || '').indexOf('wbx-btn-group') === -1 ||
    (existing.querySelector && existing.querySelector('.wbx-repost-btn')));
  if (existing && groupIntact && card.contains(existing) && card.dataset.wbxFp === qfp) return;

  const post = resolvePost(card);
  if (!post.text && !post.imageUrls.length && !post.hasVideo) return;

  /* 1.5.4：微博视频卡片不再往卡片内部挂按钮组。真机（1.5.3，2026-11-14）
   * 确认首页视频帖的按钮会被播放器图层 / 微博框架重渲染抹掉，且播放器无障碍
   * 文本不断变化会让 quickFingerprint 抖动、每轮扫描删了重建。视频入口统一
   * 交给 injectVideoEntries() 挂在 document.body 的根层固定条；这里清掉旧版
   * 可能留下的按钮组、记下指纹后早退，不再对卡片做任何 DOM 写入。 */
  if (post.hasVideo && SITE && SITE.id === 'weibo') {
    if (existing) { try { existing.remove(); } catch (e) {} }
    card.dataset.wbxFp = qfp;
    return;
  }

  // 内容变了 / 按钮被框架删掉 → 移除旧按钮重建
  if (existing) { try { existing.remove(); } catch (e) {} }
  // 1.3.1 迁移：老版本把「AI 评论」挂在卡片正文里，全部清掉，改由回复区注入
  try {
    card.querySelectorAll('.wbx-comment-btn').forEach((n) => {
      if (!String(n.className || '').includes('wbx-reply-btn')) n.remove();
    });
  } catch (e) {}
  delete card.dataset.wbxInjected;

  // 纯图/纯视频微博可能没有正文节点：退化到媒体墙，它同样位于内容区而非作者行
  let anchorNode = post.textNode;
  if (!anchorNode) {
    const media = findMediaRoot(card);
    if (media !== card) anchorNode = media;
    else {
      const v = card.querySelector('video') || card.querySelector(VIDEO_SIGNAL_SEL);
      if (v && v.parentElement) anchorNode = v.parentElement;
    }
  }
  /* 1.5.2：视频卡片（首页播放器封面 / /tv 网格）常常一个正文节点都没有，
   * 旧版在这里直接 return，用户就看不到任何按钮。现在一律退回卡片本身，
   * 保证只要是内容单元就至少有一个可点入口。 */
  if (!anchorNode) anchorNode = card;
  const host = findAnchor(card, anchorNode) || card;
  if (!host || !host.appendChild) return;
  ensureRelative(host);
  markNativeRepost(card);

  const btn = document.createElement('button');
  btn.className = 'wbx-repost-btn';
  btn.type = 'button';
  btn.textContent = '一键转发';
  btn.title = 'TapePost · 整理正文与配图，手动发送到 X · ' + WBX_VERSION;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // 不用闭包里的 card：DOM 复用后它可能已不是当前这条；从按钮向上找真实宿主
    const liveCard = (btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card;
    // 不缓存 post：点击瞬间重新解析，才能拿到滚动/懒加载后的真实正文和图片
    return onRepost(liveCard, btn);
  });

  const group = document.createElement('div');
  group.className = 'wbx-btn-group';
  group.appendChild(btn);

  /* 1.5.2：视频卡片额外给一个直达「视频工作台」的入口。此前视频只走后台
   * 下载原片 + 直接打开 X，页面上没有任何可见的视频操作，用户看不到
   * 「视频部分的一键转发」。 */
  if (post.hasVideo) {
    group.classList.add('wbx-btn-group-video');
    const vbtn = document.createElement('button');
    vbtn.className = 'wbx-video-btn';
    vbtn.type = 'button';
    vbtn.textContent = '视频剪辑';
    vbtn.title = 'TapePost · 剪接片段 + 逐帧去水印 + 导出，手动发送到 X · ' + WBX_VERSION;
    vbtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const liveCard = (vbtn.closest && vbtn.closest(CARD_SELECTORS.join(','))) || card;
      return onVideoStudio(liveCard);
    });
    group.appendChild(vbtn);
  }

  host.appendChild(group);
  card.dataset.wbxFp = qfp;   // 与早退判断同口径，切勿改成 postFingerprint(post)
  card.dataset.wbxInjected = '1';
}

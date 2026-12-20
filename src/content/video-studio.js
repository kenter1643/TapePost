/* ---------- 1.5.2：视频工作台（剪接 + 逐帧去水印 + 导出 + 转发） ----------
 * 之前视频只走「后台下载原片 → 尝试写剪贴板 → 直接打开 X」，
 * 页面上没有任何可见的视频操作，也无法剪辑、无法真正逐帧去水印。
 * 现在含视频的一键转发会弹这个右下角工作台：
 *   预览原片 → 设 1~4 段起止（顺序拼接）→ 生成干净片段 → 复制 / 保存 / 打开 X。
 * 所有像素处理都在离屏文档本机完成，不上传视频、不新增权限或网络接收方。
 */
let wbxVideoStudio = null;

function wbxB64ToBlob(b64, mime) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime || 'video/mp4' });
}

function wbxCloseVideoStudio() {
  const s = wbxVideoStudio;
  if (!s) return;
  wbxVideoStudio = null;
  try { if (s.onKey) document.removeEventListener('keydown', s.onKey, true); } catch (e) {}
  try { if (s.outUrl) URL.revokeObjectURL(s.outUrl); } catch (e) {}
  try { if (s.root && s.root.remove) s.root.remove(); } catch (e) {}
  const g = document.getElementById('wbx-gallery');
  if (g && g.classList) { try { g.classList.remove('wbx-vs-shift'); } catch (e) {} }
}

// 视频单元 -> 外层博文卡片；由内向外，命中第一个可用正文就停，
// 不去更外层的推荐流，避免把别人的推文当成这条视频的正文。
function captionRoots(card) {
  const roots = [], seen = new Set();
  const add = (el) => { if (el && !seen.has(el)) { seen.add(el); roots.push(el); } };
  add(card);
  try {
    const sel = CARD_SELECTORS.join(',');
    let el = card;
    for (let i = 0; i < 8 && el && el.parentElement; i++) {
      el = el.parentElement;
      if (!el || el === document.body || el === document.documentElement) break;
      const hit = el.matches ? el.matches(sel)
        : (el.closest && el.closest(sel) === el);
      if (hit) add(el);
    }
  } catch (e) {}
  return roots;
}

function captionCandidatesIn(root) {
  const out = [];
  const push = (raw, source) => {
    const t = normalizeCaption(raw);
    if (captionLooksGarbled(t) || out.some((x) => x.text === t)) return;
    out.push({ text: t, source: source, score: captionScore(t) });
  };
  try {
    const tn = findTextNode(root);
    if (tn) push(bodyText(root, tn), '页面正文');
  } catch (e) {}
  try {
    root.querySelectorAll('[data-text], [title], [aria-label]').forEach((n) => {
      ['data-text', 'title', 'aria-label'].forEach((k) => {
        const v = n.getAttribute && n.getAttribute(k);
        if (v && String(v).length >= 4) push(v, k === 'data-text' ? 'data-text' : '页面标注');
      });
    });
  } catch (e) {}
  return out;
}

function resolveVideoCaption(card) {
  for (const root of captionRoots(card)) {
    const cands = captionCandidatesIn(root);
    if (!cands.length) continue;
    cands.sort((a, b) => b.score - a.score);
    return { text: cands[0].text, source: cands[0].source, ok: true };
  }
  // 兜底：/tv 播放页把视频标题放在 og:title / meta description
  try {
    const metas = document.querySelectorAll(
      'meta[property="og:title"], meta[property="og:description"], meta[name="description"]');
    const all = [];
    metas.forEach((m) => {
      const t = normalizeCaption(m.getAttribute && m.getAttribute('content'));
      if (captionLooksGarbled(t)) return;
      // 信息流里 og:title 常是「微博-随时随地发现新鲜事」，绝不能当成本条正文
      if (/微博[\s-]|随时随地发现新鲜事|Weibo|^首页|^登录|^注册|视频频道/.test(t)) return;
      if (!/[\u4e00-\u9fffA-Za-z]/.test(t)) return;
      const score = captionScore(t);
      if (score >= 40) all.push({ text: t, source: '页面标题', score: score });
    });
    if (all.length) {
      all.sort((a, b) => b.score - a.score);
      return { text: all[0].text, source: all[0].source, ok: true };
    }
  } catch (e) {}
  return { text: '', source: '未识别', ok: false };
}

/* 卡片上的「视频剪辑」快捷按钮：跳过图片流程，只解析视频地址后弹工作台 */
async function onVideoStudio(card) {
  if (isStaleContext()) { return; }  // 1.5.11：自动恢复条接管
  const post = resolvePost(card);
  /* 1.5.18：视频条传进来的常是播放器单元，post.text 会是图标字体 / 时间码 /
   * 内联 JSON 混成的乱码。正文单独走 resolveVideoCaption()（向上找真正的
   * 博文卡片 + 解码 + 质量门槛），post 仍只用来取 videoUrls / bid。 */
  const caption = resolveVideoCaption(card);
  const hashMode = (!SITE || SITE.id === 'weibo') ? settings.hashMode : 'keep';
  const cleaned = cleanRepostText(caption.text, hashMode);
  const text = withSource(withSignature(cleaned), card);
  const xUrl = 'https://' + (settings.xDomain || 'x.com') +
    '/intent/tweet?text=' + encodeURIComponent(text || '');
  showToast(caption.ok
    ? '正在解析视频地址…（已读到本条正文，工作台里可修改）'
    : '正在解析视频地址…（未读到可用正文，请在工作台手动填写，避免发出乱码）', 4500);
  try {
    const r = await bgSend({
      type: 'VIDEO_RESOLVE',
      payload: {
        videoUrls: post.videoUrls || [], bid: post.bid || '',
        preferHD: !!settings.inpaintVideo
      }
    });
    if (!r || !r.ok || !r.url) {
      showToast('视频地址解析失败：' + String((r && r.error) || '页面未暴露直链，接口也不可用'), 9000);
      return;
    }
    showVideoStudio({
      url: r.url, source: r.source || '已解析', text, xUrl,
      captionOk: !!caption.ok, captionSource: caption.source || '未识别',
      videoUrls: post.videoUrls || [], bid: post.bid || '',
      preferHD: !!settings.inpaintVideo
    });
  } catch (e) {
    showToast('视频地址解析失败：' + String(e && e.message || e), 9000);
  }
}

function showVideoStudio(opts) {
  const o = opts || {};
  try { wbxCloseVideoStudio(); } catch (e) {}
  const panel = document.createElement('div');
  panel.id = 'wbx-video-studio';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '视频剪辑与去水印');
  const gallery = document.getElementById('wbx-gallery');
  if (gallery && gallery.classList) { try { gallery.classList.add('wbx-vs-shift'); } catch (e) {} }

  const requestId = 'vs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const state = { root: panel, requestId: requestId, outUrl: null, onKey: null, onProgress: null };
  wbxVideoStudio = state;

  const head = document.createElement('div');
  head.className = 'wbx-vs-head';
  const title = document.createElement('span');
  title.textContent = '视频剪辑 · 去水印';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'wbx-vs-close';
  closeBtn.textContent = '×';
  closeBtn.title = '关闭视频工作台（ESC）';
  closeBtn.addEventListener('click', wbxCloseVideoStudio);
  head.appendChild(title);
  head.appendChild(closeBtn);
  panel.appendChild(head);

  const body = document.createElement('div');
  body.className = 'wbx-vs-body';
  panel.appendChild(body);

  const previewWrap = document.createElement('div');
  previewWrap.className = 'wbx-vs-preview';
  const preview = document.createElement('video');
  preview.className = 'wbx-vs-video';
  preview.controls = true;
  preview.preload = 'metadata';
  preview.muted = true;
  preview.playsInline = true;
  previewWrap.appendChild(preview);
  // 1.5.12：水印框可视化层。平时 pointer-events:none，不挡播放器控件；
  // 点「在预览上拖框」才临时接管鼠标。
  const wmOverlay = document.createElement('div');
  wmOverlay.className = 'wbx-vs-wm-overlay';
  previewWrap.appendChild(wmOverlay);
  body.appendChild(previewWrap);

  const durLine = document.createElement('div');
  durLine.className = 'wbx-vs-hint';
  durLine.textContent = '原片：' + (o.source || '已解析') + '　时长读取中…';
  body.appendChild(durLine);

  /* 1.5.18：把将要预填到 X 的正文显式摆出来、允许直接改。
   * 这样即使站点改版、正文提取失败，用户也能一眼看出并手动补正，
   * 不会再出现「发出去一段乱码」或「不知道发出去的是什么」。 */
  const capWrap = document.createElement('div');
  capWrap.className = 'wbx-vs-caption';
  const capLabel = document.createElement('div');
  capLabel.className = 'wbx-vs-cap-label';
  capLabel.textContent = '发推正文（可修改）';
  /* 任何入口（含旧调用 / 一键转发）都可能没带 captionOk，
   * 这里按真实文本再校验一次，乱码一律清空并提示手填，绝不预填到 X。 */
  const capOk = o.captionOk === false ? false
    : (o.captionOk === true ? true
      : (!!String(o.text || '').trim() && !captionLooksGarbled(normalizeCaption(o.text))));
  const capSource = o.captionSource || '页面正文';
  const capInput = document.createElement('textarea');
  capInput.className = 'wbx-vs-cap-input' + (capOk ? '' : ' wbx-vs-cap-miss');
  if (capInput.setAttribute) capInput.setAttribute('aria-label', '发推正文，可手动修改');
  capInput.rows = 3;
  capInput.placeholder = '未自动读到本条微博正文，请手动填写要发到 X 的文字';
  capInput.value = capOk ? String(o.text || '') : '';
  const capHint = document.createElement('div');
  capHint.className = 'wbx-vs-hint';
  capHint.textContent = !capOk
    ? '未读到可用正文：已过滤播放器 / 图标字体等乱码，请手动填写后再发推。'
    : ('已读取本条微博正文（来源：' + capSource +
       '）；如有偏差可直接改上面，再点「打开 X 发推」。');
  capWrap.appendChild(capLabel);
  capWrap.appendChild(capInput);
  capWrap.appendChild(capHint);
  body.appendChild(capWrap);

  const segBox = document.createElement('div');
  body.appendChild(segBox);
  const segRows = [];

  function addSegment(start, end) {
    if (segRows.length >= 4) return;
    const row = document.createElement('div');
    row.className = 'wbx-vs-seg';
    const tag = document.createElement('span');
    tag.textContent = String(segRows.length + 1) + '.';
    const a = document.createElement('input');
    a.type = 'number'; a.min = '0'; a.step = '0.1'; a.value = String(start || 0);
    a.title = '起始秒';
    const arrow = document.createElement('span');
    arrow.textContent = '→';
    const b = document.createElement('input');
    b.type = 'number'; b.min = '0'; b.step = '0.1';
    b.value = end == null ? '' : String(end);
    b.placeholder = '片尾';
    b.title = '结束秒；留空表示到片尾';
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = '删除这一段';
    del.addEventListener('click', () => {
      const i = segRows.indexOf(rec);
      if (i >= 0) segRows.splice(i, 1);
      try { row.remove(); } catch (e) {}
      renumber();
    });
    row.appendChild(tag); row.appendChild(a); row.appendChild(arrow);
    row.appendChild(b); row.appendChild(del);
    segBox.appendChild(row);
    const rec = { row: row, a: a, b: b, tag: tag };
    segRows.push(rec);
  }
  function renumber() {
    segRows.forEach((r, i) => { r.tag.textContent = String(i + 1) + '.'; });
  }
  addSegment(0, null);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'wbx-vs-add';
  addBtn.textContent = '+ 添加片段（按顺序拼接，最多 4 段）';
  addBtn.addEventListener('click', () => {
    if (segRows.length >= 4) { showToast('最多 4 段。', 3000); return; }
    addSegment(0, null);
  });
  body.appendChild(addBtn);

  const optRow = document.createElement('div');
  optRow.className = 'wbx-vs-row';
  const wmLabel = document.createElement('label');
  const wmChk = document.createElement('input');
  wmChk.type = 'checkbox';
  wmChk.checked = settings.inpaintVideo !== false;
  wmLabel.appendChild(wmChk);
  wmLabel.appendChild(document.createTextNode(' 逐帧去水印'));
  const muteLabel = document.createElement('label');
  const muteChk = document.createElement('input');
  muteChk.type = 'checkbox';
  muteChk.checked = false;
  muteLabel.appendChild(muteChk);
  muteLabel.appendChild(document.createTextNode(' 静音'));
  const sizeLabel = document.createElement('label');
  sizeLabel.appendChild(document.createTextNode('画质 '));
  const sizeSel = document.createElement('select');
  [['540', '540p'], ['720', '720p'], ['1080', '1080p'], ['1440', '原画上限']].forEach((p) => {
    const op = document.createElement('option');
    op.value = p[0]; op.textContent = p[1];
    if (p[0] === '720') op.selected = true;
    sizeSel.appendChild(op);
  });
  sizeLabel.appendChild(sizeSel);
  optRow.appendChild(wmLabel);
  optRow.appendChild(muteLabel);
  optRow.appendChild(sizeLabel);
  body.appendChild(optRow);

  /* ---------- 1.5.12：水印位置（自动检测 + 手动兜底） ----------
   * 真机反馈「逐帧去水印勾了，水印依然存在」：自动检测复用了为静态高清图
   * 调的高阈值，对缩放 + H.264 压缩 + 半透明水印命中率几乎为 0，导出等于
   * 原画面。这里给一组角落预设 + 预览拖框：手动框每帧无条件重建，保证
   * 「用户指出位置 → 一定生效」；自动检不出时结果栏会明确提示改手动。 */
  const WM_PRESETS = [
    { key: 'auto', label: '自动检测', box: null },
    { key: 'rt', label: '右上', box: { x0: 0.58, y0: 0.01, x1: 0.99, y1: 0.14 } },
    { key: 'rb', label: '右下', box: { x0: 0.58, y0: 0.85, x1: 0.99, y1: 0.99 } },
    { key: 'lt', label: '左上', box: { x0: 0.01, y0: 0.01, x1: 0.42, y1: 0.14 } },
    { key: 'lb', label: '左下', box: { x0: 0.01, y0: 0.85, x1: 0.42, y1: 0.99 } },
    { key: 'bottom', label: '底部整条', box: { x0: 0.01, y0: 0.88, x1: 0.99, y1: 0.99 } },
    { key: 'top', label: '顶部整条', box: { x0: 0.01, y0: 0.01, x1: 0.99, y1: 0.13 } },
    { key: 'center', label: '中间', box: { x0: 0.22, y0: 0.43, x1: 0.78, y1: 0.57 } }
  ];
  const presetByKey = {};
  WM_PRESETS.forEach((x) => { if (x.box) presetByKey[x.key] = x.box; });
  let customBox = null;
  let wmSelected = ['auto'];
  let picking = false;
  let dragStart = null;
  let dragRect = null;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  const wmPanel = document.createElement('div');
  wmPanel.className = 'wbx-vs-wm';
  const wmTitle = document.createElement('div');
  wmTitle.className = 'wbx-vs-wm-title';
  wmTitle.textContent = '水印位置：自动检不出时点水印所在角落（可多选）';
  wmPanel.appendChild(wmTitle);
  const presetRow = document.createElement('div');
  presetRow.className = 'wbx-vs-wm-presets';
  const wmBtns = {};
  WM_PRESETS.forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = it.label;
    b.addEventListener('click', () => {
      if (it.key === 'auto') {
        wmSelected = ['auto'];
      } else {
        const base = wmSelected.filter((k) => k !== 'auto');
        const i = base.indexOf(it.key);
        if (i >= 0) base.splice(i, 1); else base.push(it.key);
        wmSelected = base.length ? base : ['auto'];
      }
      if (wmSelected[0] !== 'auto') wmChk.checked = true;
      refreshWm();
    });
    wmBtns[it.key] = b;
    presetRow.appendChild(b);
  });
  wmPanel.appendChild(presetRow);

  const pickRow = document.createElement('div');
  pickRow.className = 'wbx-vs-wm-pick';
  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.textContent = '在预览上拖框';
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.textContent = '清除框';
  pickRow.appendChild(pickBtn);
  pickRow.appendChild(clearBtn);
  wmPanel.appendChild(pickRow);
  const wmCoord = document.createElement('div');
  wmCoord.className = 'wbx-vs-wm-coord';
  wmPanel.appendChild(wmCoord);
  body.appendChild(wmPanel);

  function wmBoxesNow() {
    if (wmSelected.indexOf('auto') >= 0) return [];
    return wmSelected.map((k) => (k === 'custom' ? customBox : presetByKey[k])).filter(Boolean);
  }
  function wmModeNow() {
    if (!wmChk.checked) return 'off';
    return wmBoxesNow().length ? 'manual' : 'auto';
  }
  function renderWmRects() {
    try { wmOverlay.textContent = ''; } catch (e) {}
    for (const b of wmBoxesNow()) {
      const el = document.createElement('div');
      el.className = 'wbx-vs-wm-rect';
      el.style.left = (b.x0 * 100) + '%';
      el.style.top = (b.y0 * 100) + '%';
      el.style.width = ((b.x1 - b.x0) * 100) + '%';
      el.style.height = ((b.y1 - b.y0) * 100) + '%';
      wmOverlay.appendChild(el);
    }
  }
  function refreshWm() {
    Object.keys(wmBtns).forEach((k) => {
      try { wmBtns[k].className = wmSelected.indexOf(k) >= 0 ? 'on' : ''; } catch (e) {}
    });
    const list = wmBoxesNow();
    wmCoord.textContent = list.length
      ? (wmSelected.indexOf('custom') >= 0 ? '自定义框：' : '当前 ' + list.length + ' 个框：') +
        list.map((b) => '(' + Math.round(b.x0 * 100) + ',' + Math.round(b.y0 * 100) + ')→(' +
          Math.round(b.x1 * 100) + ',' + Math.round(b.y1 * 100) + ')').join('  ')
      : '自动检测（逐帧扫描亮色水印条带）';
    renderWmRects();
  }
  function setPicking(on) {
    picking = !!on;
    try { wmOverlay.className = picking ? 'wbx-vs-wm-overlay picking' : 'wbx-vs-wm-overlay'; } catch (e) {}
    try { pickBtn.className = picking ? 'on' : ''; } catch (e) {}
    if (!picking) { dragStart = null; dragRect = null; }
  }
  function wmPointOf(ev) {
    const r = wmOverlay.getBoundingClientRect();
    return {
      x: clamp01((ev.clientX - r.left) / Math.max(1, r.width)),
      y: clamp01((ev.clientY - r.top) / Math.max(1, r.height))
    };
  }
  pickBtn.addEventListener('click', () => setPicking(!picking));
  clearBtn.addEventListener('click', () => {
    wmSelected = ['auto']; customBox = null; setPicking(false); refreshWm();
  });
  wmOverlay.addEventListener('mousedown', (ev) => {
    if (!picking) return;
    dragStart = wmPointOf(ev);
    dragRect = document.createElement('div');
    dragRect.className = 'wbx-vs-wm-rect';
    wmOverlay.appendChild(dragRect);
    if (ev.preventDefault) ev.preventDefault();
  });
  wmOverlay.addEventListener('mousemove', (ev) => {
    if (!picking || !dragStart || !dragRect) return;
    const q = wmPointOf(ev);
    const b = {
      x0: Math.min(q.x, dragStart.x), y0: Math.min(q.y, dragStart.y),
      x1: Math.max(q.x, dragStart.x), y1: Math.max(q.y, dragStart.y)
    };
    dragRect.style.left = (b.x0 * 100) + '%';
    dragRect.style.top = (b.y0 * 100) + '%';
    dragRect.style.width = ((b.x1 - b.x0) * 100) + '%';
    dragRect.style.height = ((b.y1 - b.y0) * 100) + '%';
  });
  wmOverlay.addEventListener('mouseup', (ev) => {
    if (!picking || !dragStart) return;
    const q = wmPointOf(ev);
    const b = {
      x0: Math.min(q.x, dragStart.x), y0: Math.min(q.y, dragStart.y),
      x1: Math.max(q.x, dragStart.x), y1: Math.max(q.y, dragStart.y)
    };
    if (b.x1 - b.x0 > 0.02 && b.y1 - b.y0 > 0.01) {
      customBox = b;
      wmSelected = ['custom'];
      wmChk.checked = true;
    }
    setPicking(false);
    refreshWm();
  });
  wmChk.addEventListener('change', refreshWm);
  refreshWm();

  const mainBtn = document.createElement('button');
  mainBtn.className = 'wbx-vs-main';
  mainBtn.type = 'button';
  mainBtn.textContent = '生成干净片段（本机处理）';
  body.appendChild(mainBtn);

  const bar = document.createElement('div');
  bar.className = 'wbx-vs-bar';
  const barFill = document.createElement('i');
  bar.appendChild(barFill);
  body.appendChild(bar);
  const status = document.createElement('div');
  status.className = 'wbx-vs-status';
  status.textContent = '设置片段起止后点「生成干净片段」。';
  body.appendChild(status);

  const resultBox = document.createElement('div');
  resultBox.style.display = 'none';
  const resultVideo = document.createElement('video');
  resultVideo.className = 'wbx-vs-video';
  resultVideo.controls = true;
  resultVideo.style.marginTop = '8px';
  const resultInfo = document.createElement('div');
  resultInfo.className = 'wbx-vs-hint';
  resultBox.appendChild(resultVideo);
  resultBox.appendChild(resultInfo);
  body.appendChild(resultBox);

  const actions = document.createElement('div');
  actions.className = 'wbx-vs-actions';
  const copyBtn = document.createElement('button');
  copyBtn.className = 'wbx-vs-mini';
  copyBtn.type = 'button';
  copyBtn.textContent = '复制成品';
  const saveBtn = document.createElement('button');
  saveBtn.className = 'wbx-vs-mini';
  saveBtn.type = 'button';
  saveBtn.textContent = '存到下载目录';
  const originBtn = document.createElement('button');
  originBtn.className = 'wbx-vs-mini';
  originBtn.type = 'button';
  originBtn.textContent = '下载原片';
  actions.appendChild(copyBtn);
  actions.appendChild(saveBtn);
  actions.appendChild(originBtn);
  body.appendChild(actions);

  const openX = document.createElement('button');
  openX.className = 'wbx-vs-open';
  openX.type = 'button';
  openX.textContent = '打开 X 发推（正文已预填）';
  body.appendChild(openX);

  const hint = document.createElement('div');
  hint.className = 'wbx-vs-hint';
  hint.textContent = '纯本机剪接与重建，不上传视频。按原片速度实时录制；自动检测对半透明 / 烧录水印可能检不出，这时点上面的「水印位置」选角落或拖框，手动框会逐帧重建。音频尽力保留（离屏无手势时可能无声）。优先 MP4，旧版 Chrome 回退 WebM；片段合计上限 90 秒。';
  body.appendChild(hint);

  let duration = 0;
  preview.addEventListener('loadedmetadata', () => {
    if (!isFinite(preview.duration) || preview.duration <= 0) return;
    duration = preview.duration;
    durLine.textContent = '原片：' + (o.source || '已解析') +
      '　时长 ' + duration.toFixed(1) + 's　（结束留空 = 到片尾）';
    const first = segRows[0];
    if (first && !first.b.value) first.b.value = String(Number(duration.toFixed(1)));
  });
  preview.addEventListener('error', () => {
    durLine.textContent = '页面里无法直接预览（CDN 限制），不影响生成：可手动填写片段秒数。';
  });

  let lastProgressKey = '';
  state.onProgress = (m) => {
    const key = (m.phase || '') + ':' + (m.percent || 0);
    if (key === lastProgressKey) return;
    lastProgressKey = key;
    barFill.style.width = Math.max(0, Math.min(100, Number(m.percent) || 0)) + '%';
    status.textContent = (m.note || m.phase || '处理中') + '　' + (m.percent || 0) + '%';
  };

  let outBlob = null;
  let outMime = 'video/mp4';
  let outExt = 'mp4';
  let busy = false;

  mainBtn.addEventListener('click', async () => {
    if (busy) return;
    const segments = segRows.map((r) => ({
      start: Math.max(0, Number(r.a.value) || 0),
      end: r.b.value === '' ? 0 : Math.max(0, Number(r.b.value) || 0)
    })).filter((s) => s.start >= 0);
    if (!segments.length) { status.textContent = '至少保留一个片段。'; return; }
    const total = segments.reduce((n, s) => n + (s.end > s.start ? s.end - s.start : (duration || 10)), 0);
    if (total > 90) status.textContent = '合计超过 90 秒，将自动截到 90 秒。';
    busy = true;
    mainBtn.disabled = true;
    mainBtn.textContent = '正在剪接 / 去水印…（请勿关闭）';
    lastProgressKey = '';
    barFill.style.width = '2%';
    status.textContent = '准备中…';
    resultBox.style.display = 'none';
    if (state.outUrl) {
      try { URL.revokeObjectURL(state.outUrl); } catch (e) {}
      state.outUrl = null;
    }
    try {
      const resp = await bgSend({
        type: 'VIDEO_EDIT',
        payload: {
          url: o.url || '', source: o.source || '',
          videoUrls: o.videoUrls || [], bid: o.bid || '',
          preferHD: !!o.preferHD, requestId: requestId,
          segments: segments, wm: wmChk.checked, wmMode: wmModeNow(),
          wmBoxes: wmBoxesNow(), mute: muteChk.checked,
          maxEdge: Number(sizeSel.value) || 720
        }
      });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '离屏文档无响应');
      outMime = resp.mime || 'video/mp4';
      outExt = resp.ext || 'mp4';
      if (resp.data) {
        outBlob = wbxB64ToBlob(resp.data, outMime);
        state.outUrl = URL.createObjectURL(outBlob);
        resultVideo.src = state.outUrl;
        resultBox.style.display = '';
      } else {
        outBlob = null;
        resultBox.style.display = 'none';
      }
      const wm = resp.wm || {};
      const wmNote = resp.wmNote || (resp.wmEnabled ? '去水印已启用' : '未启用去水印');
      // 自动模式一个框都没命中 = 水印原样留在成品里，必须显式报警而不是报「完成」
      const wmWarn = !!(resp.wmEnabled && !wm.detected && !wm.frames);
      const bits = [
        resp.duration + 's',
        (resp.size || []).join('x'),
        outExt.toUpperCase(),
        (resp.bytes / 1024 / 1024).toFixed(1) + 'MB',
        resp.audio ? '含音频' : '无音轨'
      ];
      resultInfo.textContent = bits.join(' · ') + '；' + wmNote +
        (resp.oversize ? '；成品较大，已直接存入临时目录，请到那里拖入 X。' : '') +
        (resp.file && resp.file.filename ? ('　临时副本：' + resp.file.filename) : '');
      resultInfo.className = wmWarn ? 'wbx-vs-hint wbx-vs-wm-warn' : 'wbx-vs-hint';
      barFill.style.width = '100%';
      status.textContent = wmWarn
        ? wmNote
        : (resp.oversize
          ? '生成完成：文件较大，已存入临时目录，请拖入 X。'
          : '生成完成：可预览 / 复制 / 存到下载目录，再打开 X。');
    } catch (e) {
      status.textContent = '生成失败：' + String(e && e.message || e);
      barFill.style.width = '0%';
    } finally {
      busy = false;
      mainBtn.disabled = false;
      mainBtn.textContent = '生成干净片段（本机处理）';
    }
  });

  copyBtn.addEventListener('click', async () => {
    if (!outBlob) { showToast('请先生成干净片段。', 4000); return; }
    try {
      const reps = {}; reps[outMime] = outBlob;
      await navigator.clipboard.write([new ClipboardItem(reps)]);
      showToast('成品已复制到剪贴板，到 X 发布框按 Ctrl+V 试试。', 6000);
    } catch (e) {
      showToast('X / Chrome 不接受该视频格式的剪贴板写入，请点「存到下载目录」后拖入 X。', 8000);
    }
  });

  saveBtn.addEventListener('click', () => {
    if (!outBlob || !state.outUrl) { showToast('请先生成干净片段。', 4000); return; }
    const a = document.createElement('a');
    a.href = state.outUrl;
    a.download = 'TapePost_clean_' + Date.now() + '.' + outExt;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('已保存到下载目录（' + a.download + '），拖入 X 即可。', 6000);
  });

  originBtn.addEventListener('click', async () => {
    if (busy) return;
    status.textContent = '正在取原片…';
    try {
      const r = await bgSend({
        type: 'VIDEO_ORIGIN',
        payload: {
          url: o.url || '', source: o.source || '',
          videoUrls: o.videoUrls || [], bid: o.bid || '', preferHD: !!o.preferHD
        }
      });
      status.textContent = (r && r.ok)
        ? ('原片已存入临时目录：' + (r.filename || 'TapePost_tmp/') + '，到期自动清理。')
        : ('原片下载失败：' + String((r && r.error) || '未知原因'));
    } catch (e) {
      status.textContent = '原片下载失败：' + String(e && e.message || e);
    }
  });

  openX.addEventListener('click', () => {
    // 1.5.18：以用户当前看到的文本框内容为准，改完立刻生效
    const cur = String((capInput && capInput.value) || '');
    const url = capInput
      ? 'https://' + (settings.xDomain || 'x.com') +
        '/intent/tweet?text=' + encodeURIComponent(cur)
      : o.xUrl;
    const w = window.open(url, '_blank');
    if (w) growthPing('post', cur || url); // 1.5.26：视频工作台打开发推
    if (!w && cur && navigator.clipboard && navigator.clipboard.writeText) {
      try { navigator.clipboard.writeText(cur).catch(() => {}); } catch (e) {}
      showToast('X 弹窗被拦截，正文已复制到剪贴板，请手动打开 X 粘贴。', 7000);
    } else {
      showToast('X 已打开，正文已预填；把成品拖入发布框或按 Ctrl+V。', 6000);
    }
  });

  state.onKey = (e) => {
    if (e && e.key === 'Escape') {
      try { e.preventDefault(); e.stopPropagation(); } catch (e2) {}
      wbxCloseVideoStudio();
    }
  };
  try { document.addEventListener('keydown', state.onKey, true); } catch (e) {}
  document.body.appendChild(panel);
  // 监听器注册完再赋 src，避免 loadedmetadata 在注册前就触发导致时长读不到
  if (o.url) { try { preview.src = o.url; } catch (e) {} }
}

/* 离屏文档 → background 转发的导出进度；按 requestId 只喂给当前工作台 */
try {
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return false;
    // 1.5.41：多站视频下载面板把本机 daemon 的文件送进现有工作台。
    // fileUrl 指向 127.0.0.1 的只读 /file（远端页面直连会被混合内容拦截），
    // 由离屏文档取流；这里只传引用与文案，不读文件、不改页面 DOM 结构。
    if (msg.type === 'VDL_OPEN_STUDIO') {
      const p = msg.payload || {};
      const urls = Array.isArray(p.videoUrls) ? p.videoUrls.filter((u) => /^http:\/\/127\.0\.0\.1:\d+\/file\?name=/.test(String(u))) : [];
      if (!urls.length) return false;
      try {
        showVideoStudio({
          url: urls[0], source: '本机下载', text: String(p.text || ''),
          videoUrls: urls, bid: '', preferHD: false,
          daemonFile: true
        });
      } catch (e) {}
      return false;
    }
    if (msg.type !== 'VIDEO_PROGRESS_UI' || !wbxVideoStudio) return false;
    const s = wbxVideoStudio;
    if (msg.requestId && s.requestId && msg.requestId !== s.requestId) return false;
    if (s.onProgress) { try { s.onProgress(msg); } catch (e) {} }
    return false;
  });
} catch (e) {}

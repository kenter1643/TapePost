/* ---------- 1.4.29：多图托盘的大图浏览 ----------
 * 托盘里是 96px 的方形缩略图，去水印 / 4K 效果看不清。这里复用托盘已经
 * 生成好的 blob: / data: URL 直接显示大图：不重新解码、不上传、不发请求，
 * 图片数据本身一个字节都不改。
 * 关闭：右上 ×、点遮罩空白、ESC；多图：左右按钮或 ← → 切换。
 * 键盘监听放 document 的捕获阶段并 stopPropagation，避免 X / 微博自身的
 * 快捷键抢先响应（灯箱关掉后监听立即移除，不影响页面原有行为）。
 */
let wbxLightbox = null;
let wbxGalleryUrls = [];

function releaseGalleryUrls() {
  wbxGalleryUrls.forEach((s) => {
    if (s && String(s).indexOf('blob:') === 0 && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try { URL.revokeObjectURL(s); } catch (e) {}
    }
  });
  wbxGalleryUrls = [];
}

function closeLightbox() {
  const lb = wbxLightbox;
  if (!lb) return;
  wbxLightbox = null;
  try {
    if (lb.onKey && document.removeEventListener) document.removeEventListener('keydown', lb.onKey, true);
  } catch (e) {}
  try { if (lb.root && lb.root.remove) lb.root.remove(); } catch (e) {}
}

function openLightbox(srcList, index) {
  const list = (srcList || []).filter(Boolean);
  if (!list.length) return;
  try { closeLightbox(); } catch (e) {}

  const root = document.createElement('div');
  root.id = 'wbx-lightbox';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', '图片放大浏览');
  let cur = Math.max(0, Math.min(list.length - 1, Number(index) || 0));
  let actual = false;

  const bar = document.createElement('div');
  bar.className = 'wbx-lb-bar';
  const info = document.createElement('span');
  info.className = 'wbx-lb-info';
  const zoomBtn = document.createElement('button');
  zoomBtn.className = 'wbx-lb-btn';
  zoomBtn.textContent = '1:1 原图';
  zoomBtn.title = '按原始像素查看，再点一次回到适应窗口';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'wbx-lb-btn wbx-lb-x';
  closeBtn.textContent = '×';
  closeBtn.title = '关闭（ESC）';
  bar.appendChild(info);
  bar.appendChild(zoomBtn);
  bar.appendChild(closeBtn);

  const stage = document.createElement('div');
  stage.className = 'wbx-lb-stage';
  const big = document.createElement('img');
  big.className = 'wbx-lb-img';
  big.setAttribute('alt', '放大浏览');
  big.title = '点击切换 1:1 原图 / 适应窗口';
  stage.appendChild(big);

  const foot = document.createElement('div');
  foot.className = 'wbx-lb-foot';
  foot.textContent = '← → 切换 · ESC 关闭 · 点空白处关闭 · 点图片看 1:1 原图';

  root.appendChild(bar);
  root.appendChild(stage);
  root.appendChild(foot);

  let prev = null, next = null;
  if (list.length > 1) {
    prev = document.createElement('button');
    prev.className = 'wbx-lb-nav wbx-lb-prev';
    prev.textContent = '‹';
    prev.title = '上一张（←）';
    next = document.createElement('button');
    next.className = 'wbx-lb-nav wbx-lb-next';
    next.textContent = '›';
    next.title = '下一张（→）';
    root.appendChild(prev);
    root.appendChild(next);
  }

  const render = () => {
    big.setAttribute('src', list[cur]);
    big.setAttribute('alt', '第 ' + (cur + 1) + ' 张');
    info.textContent = `第 ${cur + 1} / ${list.length} 张`;
  };
  const step = (d) => { cur = (cur + d + list.length) % list.length; render(); };
  const toggleZoom = () => {
    actual = !actual;
    root.className = actual ? 'wbx-lb-actual' : '';
    zoomBtn.textContent = actual ? '适应窗口' : '1:1 原图';
  };
  // 尺寸取自已加载的本地图片，纯本机读取，不触发任何网络请求
  try {
    big.addEventListener('load', () => {
      const w = big.naturalWidth || 0, h = big.naturalHeight || 0;
      if (w && h) info.textContent = `第 ${cur + 1} / ${list.length} 张 · ${w}×${h}`;
    });
  } catch (e) {}

  zoomBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleZoom(); });
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });
  big.addEventListener('click', (e) => { e.stopPropagation(); toggleZoom(); });
  if (prev) prev.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  if (next) next.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
  root.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === root || e.target === stage || e.target === foot) closeLightbox();
  });

  const onKey = (e) => {
    const k = e && e.key;
    if (k === 'Escape' || k === 'Esc') closeLightbox();
    else if (k === 'ArrowLeft' && list.length > 1) step(-1);
    else if (k === 'ArrowRight' && list.length > 1) step(1);
    else return;
    if (e.preventDefault) e.preventDefault();
    // 站点（尤其 X）可能在 document 捕获阶段更早注册了 ESC / 方向键处理，
    // stopPropagation 挡不住同阶段已注册的监听，优先用 stopImmediatePropagation。
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    else if (e.stopPropagation) e.stopPropagation();
  };
  try { if (document.addEventListener) document.addEventListener('keydown', onKey, true); } catch (e) {}

  render();
  document.body.appendChild(root);
  wbxLightbox = { root, onKey };
}

function showGallery(text, images, b64List, xUrl) {
  try { closeLightbox(); } catch (e) {}
  try { releaseGalleryUrls(); } catch (e) {}
  const old = document.getElementById('wbx-gallery');
  if (old && old.remove) { try { old.remove(); } catch (e) {} }
  const panel = document.createElement('div');
  panel.id = 'wbx-gallery';
  panel.setAttribute('data-wbx-count', String(images.length));

  // F托盘要连带F灯箱，否则大图浮层会留在页面上；同时释放 blob URL
  const closeGallery = () => {
    try { closeLightbox(); } catch (e) {}
    try { panel.remove(); } catch (e) {}
    try { releaseGalleryUrls(); } catch (e) {}
  };

  const copied = new Set();
  const head = document.createElement('div');
  head.className = 'wbx-g-head';
  const title = document.createElement('span');
  title.textContent = `干净图 ${images.length} 张`;
  const progress = document.createElement('span');
  progress.className = 'wbx-g-progress';
  const updateProgress = (all) => {
    const n = all ? images.length : copied.size;
    progress.textContent = `已复制 ${n}/${images.length}`;
  };
  updateProgress(false);
  const close = document.createElement('button');
  close.className = 'wbx-g-close';
  close.textContent = '×';
  close.title = '关闭图片托盘';
  close.addEventListener('click', closeGallery);
  head.appendChild(title);
  head.appendChild(progress);
  head.appendChild(close);
  panel.appendChild(head);

  // 多图时 X 由用户点这个按钮再打开：先复制图片、再开 X，托盘不会被抢焦点盖掉
  const openX = document.createElement('button');
  openX.className = 'wbx-g-open';
  openX.textContent = '🚀 打开 X 发推（正文已预填）';
  openX.addEventListener('click', () => {
    const w = window.open(xUrl, '_blank');
    if (w) growthPing('post', text || xUrl); // 1.5.26：多图托盘打开发推
    if (!w && text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
      }
      showToast('X 弹窗被拦截，已把正文复制到剪贴板，请手动打开 X 粘贴。');
    } else {
      showToast('X 已打开，正文已预填；在发布框按 Ctrl+V 粘贴刚才复制的图片。');
    }
  });
  panel.appendChild(openX);

  const tip = document.createElement('div');
  tip.className = 'wbx-g-tip';
  tip.textContent = '点缩略图放大浏览（ESC 关闭）｜① 复制 / 拼长图 → ② 打开 X → ③ Ctrl+V。默认不落盘，需要文件再点「下载到临时目录」。';
  panel.appendChild(tip);

  const list = document.createElement('div');
  list.className = 'wbx-g-list';
  const srcList = [];
  images.forEach((u8, i) => {
    const item = document.createElement('div');
    item.className = 'wbx-g-item';
    const img = document.createElement('img');
    let src = '';
    try { src = URL.createObjectURL(new Blob([u8], { type: 'image/png' })); } catch (e) {}
    if (!src) src = 'data:image/png;base64,' + (b64List[i] || '');
    srcList.push(src);
    img.setAttribute('src', src);
    img.setAttribute('alt', '第 ' + (i + 1) + ' 张');
    img.title = '点击放大浏览第 ' + (i + 1) + ' 张';
    img.addEventListener('click', (e) => {
      e.stopPropagation();
      openLightbox(srcList, i);
    });
    const b = document.createElement('button');
    b.textContent = '复制第 ' + (i + 1) + ' 张';
    b.addEventListener('click', async () => {
      try {
        await copyPng(u8);
        copied.add(i);
        updateProgress(false);
        b.textContent = '✅ 已复制';
        showToast(`第 ${i + 1}/${images.length} 张已进剪贴板（已复制 ${copied.size} 张）：点「打开 X 发推」后按 Ctrl+V 贴上；其它张再回来点。`);
        setTimeout(() => { b.textContent = '复制第 ' + (i + 1) + ' 张'; }, 2500);
      } catch (e) {
        b.textContent = '❌ 失败';
        showToast('复制失败：' + (e && e.message || e) + '，请改用「下载到临时目录」');
      }
    });
    item.appendChild(img);
    item.appendChild(b);
    list.appendChild(item);
  });
  panel.appendChild(list);

  const actions = document.createElement('div');
  actions.className = 'wbx-g-actions';
  const collage = document.createElement('button');
  collage.textContent = '拼成长图并复制';
  collage.addEventListener('click', async () => {
    try {
      const u8 = await makeCollage(images);
      await copyPng(u8);
      updateProgress(true);
      collage.textContent = '✅ 长图已复制';
      showToast(`${images.length} 张已拼成一张长图并复制：点「打开 X 发推」后按 Ctrl+V 一次贴上。`);
      setTimeout(() => { collage.textContent = '拼成长图并复制'; }, 3000);
    } catch (e) {
      showToast('拼图失败：' + (e && e.message || e) + '，请改用逐张复制或临时目录');
    }
  });
  const dl = document.createElement('button');
  dl.textContent = '下载到临时目录';
  dl.addEventListener('click', () => {
    try { chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: b64List }).catch(() => {}); } catch (e) {}
    showToast(`已存 ${b64List.length} 张到临时目录，到期自动清理。`);
  });
  const clean = document.createElement('button');
  clean.textContent = '🧹 清理临时文件';
  clean.addEventListener('click', () => {
    try {
      chrome.runtime.sendMessage({ type: 'TMP_CLEAN' }, (r) => {
        // 1.4.4：端口可能在后台回包前关闭，必须同步读取 lastError
        const err = chrome.runtime && chrome.runtime.lastError;
        showToast(!err && r && r.ok
          ? `已清理 ${r.removed || 0} 个文件${r.remaining ? `，剩 ${r.remaining} 个` : '，本机无残留'}`
          : '清理失败，请在设置面板重试');
      });
    } catch (e) { showToast('清理失败，请在设置面板重试'); }
  });
  actions.appendChild(collage);
  actions.appendChild(dl);
  actions.appendChild(clean);
  panel.appendChild(actions);

  wbxGalleryUrls = srcList.slice();
  document.body.appendChild(panel);
}

// 用户真实点击触发，user activation 一定有效，是最可靠的保底路径
function showCopyButton(text, images) {
  let b = document.getElementById('wbx-copybtn');
  if (b) b.remove();
  b = document.createElement('button');
  b.id = 'wbx-copybtn';
  b.textContent = '📋 复制图片到剪贴板';
  b.addEventListener('click', async () => {
    const fb = await tryWriteClipboardInPage(text, [images[0]]);
    if (fb.ok) {
      b.textContent = '✅ 已复制，切到 X 按 Ctrl+V';
      setTimeout(() => b.remove(), 3000);
    } else {
      b.textContent = '❌ 仍失败：' + fb.error + '，请在设置里开启自动下载';
    }
  });
  document.body.appendChild(b);
}

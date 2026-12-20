// ---------- 结果处理 ----------
function base64ToU8(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/*
 * 页面上下文的二级剪贴板兜底：只写媒体（文字由 X intent 预填），
 * 写不进去才退化为纯文字。避免同一个 ClipboardItem 多格式带来的
 * 「X 只挑图片、文字丢失」或「预填+粘贴重复」。
 */
async function tryWriteClipboardInPage(text, images) {
  const textBlob = new Blob([text || ''], { type: 'text/plain' });
  const pngBlob = images.length ? new Blob([images[0]], { type: 'image/png' }) : null;
  const attempts = [];
  if (pngBlob) attempts.push({ reps: { 'image/png': pngBlob }, text: false, media: 'image' });
  attempts.push({ reps: { 'text/plain': textBlob }, text: true, media: 'none' });
  let lastErr = '';
  for (const a of attempts) {
    try {
      await navigator.clipboard.write([new ClipboardItem(a.reps)]);
      return { ok: true, text: a.text, media: a.media, error: '' };
    } catch (e) {
      lastErr = e && e.name ? e.name + ': ' + e.message : String(e);
    }
  }
  return { ok: false, text: false, media: 'none', error: lastErr };
}

async function handleResult(msg) {
  const results = msg.results || [];
  const text = msg.text || '';
  if (msg.error) { showToast('处理失败：' + msg.error); return; }

  const b64List = results.filter((r) => r.ok && r.data).map((r) => r.data);
  const images = b64List.map(base64ToU8);
  const failedItems = results.filter((r) => !r.ok);
  const failed = failedItems.length;
  const failReason = failedItems.map((r) => r.error).filter(Boolean)[0];
  const video = msg.video || null;
  /* 1.5.2：含视频的一键转发不再自动开窗（否则 X 抢焦点，工作台根本看不见），
   * 改为先弹本机视频工作台，由工作台上的按钮再打开 X。 */
  const studio = !!(video && video.mode === 'studio' && video.ok && video.url);
  const wmDone = results.filter((r) => r.ok && r.wm && r.wm.changed).length;
  const wmSkip = results.filter((r) => r.ok && r.wm && !r.wm.changed).length;
  // 1.4.28：逐张核对命中几处水印、具体在画面哪个方位、几张真正放大到 4K
  const wmRegions = results.reduce((n, r) =>
    n + ((r.ok && r.wm && r.wm.regions && r.wm.regions.length) || 0), 0);
  const wmPlaces = [...new Set(results.reduce((arr, r) => arr.concat(
    ((r.ok && r.wm && r.wm.regions) || []).map((x) => x.name).filter(Boolean)), []))]
    .slice(0, 4).join(' / ');
  const upDone = results.filter((r) =>
    r.ok && r.up && r.up.to && r.up.from && r.up.to[0] > r.up.from[0]).length;

  // 主路径：offscreen（扩展上下文）已把「文字 + 首图/视频」写进同一个 ClipboardItem
  let clipboardOk = !!msg.clipboardOk;
  let clipboardTextOk = !!msg.clipboardText;
  let clipboardMedia = msg.clipboardMedia || 'none';
  let copyErr = msg.clipboardError || '';

  // 二级兜底：offscreen 失败时，在页面里再试（此时还没 window.open，页面仍聚焦）
  if (!clipboardOk && (images.length || text)) {
    const fb = await tryWriteClipboardInPage(text, images);
    clipboardOk = fb.ok;
    clipboardTextOk = fb.text;
    clipboardMedia = fb.media;
    copyErr = fb.ok ? '' : fb.error;
  }

  const firstImageInClipboard = clipboardOk && clipboardMedia === 'image';
  /* 1.4.3：默认不落盘。图片优先走剪贴板 / 托盘逐张复制；
   * 只有用户显式开启「自动下载备份」时才在转发时额外下载，
   * 且这些文件统一进 TapePost_tmp/ 并按保留时长自动清理。 */
  if (settings.autoDownloadBackup) {
    /* 1.5.62：扩展重载后旧上下文调用 sendMessage 会同步抛 Extension context invalidated，
       不能只靠 .catch()，必须 try/catch 兜底 */
    try {
      if (b64List.length > 1) {
        const toDownload = firstImageInClipboard ? b64List.slice(1) : b64List;
        const p = chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: toDownload });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } else if (b64List.length === 1 && !firstImageInClipboard) {
        const p = chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: b64List });
        if (p && typeof p.catch === 'function') p.catch(() => {});
      }
    } catch (e) {}
  }

  // 文字始终预填进 X（最可靠）；剪贴板只放媒体，Ctrl+V 贴图不会带出重复文字
  const xUrl = 'https://' + (settings.xDomain || 'twitter.com') + '/intent/tweet?text=' + encodeURIComponent(text || '');
  const multi = images.length > 1;
  /*
   * 多图 / 视频工作台时不能自动 window.open：新标签会立刻抢走焦点，而托盘
   * 挂在微博页，用户眼前只有 X，根本看不到「多图复制」或「视频剪辑」入口。
   * 改为先把托盘弹在本页，由托盘上的醒目按钮再打开 X（文字照样预填）。
   */
  const holdX = multi || studio;
  const opened = holdX ? null : window.open(xUrl, '_blank');
  if (opened) growthPing('post', text || xUrl); // 1.5.26：打开发推预填即计一条
  if (!opened && text && !clipboardTextOk && !holdX) {
    try { await navigator.clipboard.writeText(text); clipboardTextOk = true; } catch (e) {}
  }

  let tip = multi
    ? `已整理 ${images.length} 张干净图，右下角「图片托盘」已弹出：先逐张复制或拼成长图，再点托盘顶部的「打开 X 发推」按钮（正文自动预填），到 X 里 Ctrl+V 粘贴。`
    : (studio
      ? '右下角「视频工作台」已弹出：拖好片段起止 → 点「生成干净片段」→ 复制或保存，再点「打开 X 发推」。'
      : (clipboardTextOk
        ? '已打开 X（文字已预填，也已进剪贴板）。'
        : '已打开 X（文字已预填）。'));
  if (firstImageInClipboard) tip += ' 干净首图已复制到剪贴板，Ctrl+V 贴入即可。';
  else if (clipboardOk && clipboardMedia === 'video') tip += ' 视频已写入剪贴板，可在 X 里 Ctrl+V 试试。';
  else if (images.length) tip += ` 图片自动复制失败（${copyErr || '剪贴板不可用'}），请点「📋 复制图片到剪贴板」，或点托盘「下载到临时目录」。`;

  if (images.length === 1 && !firstImageInClipboard) {
    tip += settings.autoDownloadBackup
      ? ' 首图已存入临时目录，请拖入 X（到期自动清理）。'
      : ' 需要本地文件时点浮层按钮下载到临时目录。';
  }
  // 数量诊断：识别到几张、成功几张，多图漏采/下载失败一眼可见
  if (results.length) tip += ` 内容图 ${results.length} 张 → 干净图 ${images.length} 张。`;
  if (results.length > 1 && images.length <= 1) {
    tip += '（只采到 1 张：往下滚一下再点，或用托盘「下载到临时目录」取文件）';
  }
  if (video) {
    if (studio) tip += ` 视频源：${video.source || '已解析'}（未落盘，剪接后按需导出）。`;
    else if (video.ok) tip += ` 视频已存入临时目录（${video.source || '原片'}），请拖入 X；到期自动清理。`;
    else tip += ` 视频处理失败：${video.error || '未知原因'}。`;
  }
  if (!opened && !holdX) tip += '（X 弹窗被拦截/打不开，已尝试把文字复制到剪贴板）';
  if (!images.length && !video) tip += ' 无媒体，仅文字。';
  if (wmDone || wmSkip || upDone) {
    tip += ` 图片逐张处理：去水印 ${wmDone} 张（命中 ${wmRegions} 处${wmPlaces ? '：' + wmPlaces : ''}）` +
      (wmSkip ? `、${wmSkip} 张未检出（原图像素不动）` : '') +
      (upDone ? `；4K 输出 ${upDone} 张` : '') + '。';
  }
  if (failed) tip += `（${failed} 张图获取失败${failReason ? '：' + failReason : ''}）`;
  if (multi && settings.autoDownloadBackup) tip += ' 其余图也已存入临时目录。';
  // 把实际转发走的文字回显出来：一旦作者信息/话题尾巴又混进来，点一次就能看见
  const bodyPreview = text ? (text.length > 42 ? text.slice(0, 42) + '…' : text) : '（无正文）';
  showToast(tip + '\n转发正文：' + bodyPreview, 9000);

  // 多图用托盘（逐张复制本身就是「真实点击手势」的保底），不再叠一个浮动复制按钮
  if (multi) showGallery(text, images, b64List, xUrl);
  if (!firstImageInClipboard && images.length === 1) showCopyButton(text, images);
  if (studio) {
    showVideoStudio({
      url: video.url, source: video.source || '已解析',
      text, xUrl, videoUrls: [], bid: '',
      captionOk: !!text && !captionLooksGarbled(normalizeCaption(text)),
      captionSource: '页面正文',
      preferHD: !!settings.inpaintVideo
    });
  }
}

/* ---------- 多图托盘 ----------
 * Chrome 的剪贴板一次只能放一张图（多个 ClipboardItem 会被拒绝），
 * X 又只认粘贴/拖入。所以多图给一个可交互托盘：
 *   逐张复制（真实点击手势，成功率最高）→ 切到 X 粘贴，可重复累加到 4 张
 *   拼成一张长图 → 一次 Ctrl+V 带全部，绕开 4 张上限
 *   全部下载 → 拖入 X 或留档
 */
async function copyPng(u8) {
  const blob = new Blob([u8], { type: 'image/png' });
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

async function makeCollage(images) {
  const bitmaps = await Promise.all(images.map((u8) =>
    createImageBitmap(new Blob([u8], { type: 'image/png' }))));
  const maxW = Math.min(1200, Math.max.apply(null, bitmaps.map((b) => b.width || 1)));
  const gap = 8, MAXH = 6000;
  let rows = bitmaps.map((b) => ({
    b,
    w: maxW,
    h: Math.max(1, Math.round((b.height || 1) * maxW / (b.width || 1)))
  }));
  let total = rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1);
  if (total > MAXH) {
    const k = MAXH / total;
    rows = rows.map((r) => ({ b: r.b, w: Math.round(r.w * k), h: Math.round(r.h * k) }));
    total = MAXH;
  }
  const canvas = document.createElement('canvas');
  canvas.width = maxW;
  canvas.height = total;
  const ctx = canvas.getContext('2d');
  if (ctx.fillStyle !== undefined) ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const r of rows) {
    ctx.drawImage(r.b, (canvas.width - r.w) / 2, y, r.w, r.h);
    y += r.h + gap;
  }
  bitmaps.forEach((b) => { try { if (b.close) b.close(); } catch (e) {} });
  const blob = await new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('拼图编码失败')), 'image/png');
    } catch (e) { reject(e); }
  });
  return new Uint8Array(await blob.arrayBuffer());
}

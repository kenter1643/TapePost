// ---- 1.4.3：临时文件管理（尽量不在本机留下文件） ----
/*
 * 图片默认走剪贴板、不再自动下载；视频只能拖入 X，必须落盘。
 * 所有必要的下载统一放进下载目录的 TapePost_tmp/ 子目录，记录 downloadId + 时间戳，
 * 超过保留时长后 erase（磁盘文件与下载历史一起删）。
 * 不新增任何权限：沿用已有的 downloads / storage；清理由「扩展启动 / 新下载 /
 * 打开设置 / 用户点清理」这些事件顺带触发，Service Worker 被挂起也不会漏掉。
 */
const TMP_DIR = 'TapePost_tmp';
const TMP_KEY = 'tapeTmpDownloads';
const CLEANUP_DEFAULTS = { tmpCleanup: true, tmpKeepMinutes: 30 };

async function getCleanupCfg() {
  try {
    const s = await chrome.storage.sync.get(CLEANUP_DEFAULTS);
    const n = Number(s && s.tmpKeepMinutes);
    return { enabled: !s || s.tmpCleanup !== false, minutes: Number.isFinite(n) ? Math.max(0, n) : 30 };
  } catch (e) { return { enabled: true, minutes: 30 }; }
}

async function readTmpList() {
  try {
    const o = await chrome.storage.local.get(TMP_KEY);
    return Array.isArray(o && o[TMP_KEY]) ? o[TMP_KEY] : [];
  } catch (e) { return []; }
}

async function writeTmpList(list) {
  try { await chrome.storage.local.set({ [TMP_KEY]: list.slice(-200) }); } catch (e) {}
}

async function trackTmp(id, name) {
  if (id == null) return;
  try {
    const list = await readTmpList();
    if (list.some((r) => r.id === id)) return;
    list.push({ id: id, ts: Date.now(), name: String(name || '').split('/').pop() });
    await writeTmpList(list);
  } catch (e) {}
}

async function eraseTmpDownload(id) {
  // erase() 同时删除磁盘文件与下载历史；老版本 Chrome 回退 removeFile()
  try {
    if (chrome.downloads && chrome.downloads.erase) {
      await chrome.downloads.erase({ id: id });
      return true;
    }
  } catch (e) {}
  try {
    if (chrome.downloads && chrome.downloads.removeFile) {
      await chrome.downloads.removeFile(id);
      return true;
    }
  } catch (e) {}
  return false;
}

async function purgeTmp(force) {
  const cfg = await getCleanupCfg();
  const list = await readTmpList();
  if (!list.length) return { removed: 0, remaining: 0 };
  const now = Date.now();
  const keep = [];
  let removed = 0;
  for (const rec of list) {
    const age = now - (rec.ts || 0);
    const expired = !!force || (cfg.enabled && cfg.minutes > 0 && age >= cfg.minutes * 60000);
    if (!expired) { keep.push(rec); continue; }
    const ok = await eraseTmpDownload(rec.id);
    if (ok) removed++;
    // 文件已被用户手动删掉 / 记录失效时，不无限期重试（24 小时后丢弃记录）
    else if (!force && age < 24 * 3600 * 1000) keep.push(rec);
  }
  await writeTmpList(keep);
  return { removed: removed, remaining: keep.length };
}

// offscreen 里直接调 chrome.downloads.download（视频）时，用它兜底记录
if (chrome.downloads && chrome.downloads.onCreated) {
  chrome.downloads.onCreated.addListener((item) => {
    if (!item || !item.filename) return;
    const name = String(item.filename || '');
    const base = name.split('/').pop();
    // 主路径带 TapePost_tmp/ 前缀；<a download> 兜底只有 xpost_ 文件名
    if (name.indexOf(TMP_DIR) === -1 && !/^xpost_/.test(base)) return;
    trackTmp(item.id, name).catch(() => {});
  });
}

function injectedBluevBars() {
  try { return Array.from(document.querySelectorAll('.wbx-bluev-bar')); }
  catch (e) { return []; }
}

function bluevPool() {
  if (typeof TapeBlueV === 'undefined') return [];
  return TapeBlueV.pool({ bluevCustom: settings.bluevCustom || '' }).filter(Boolean);
}

/* 蓝V独立于 T 的复制开关。扩展本地仅记录语料序号，不保存帖子、草稿或自定义文本。 */
let bluevRound = { key: '', ids: [], last: -1, day: '', dayIds: [] };
try {
  if (SITE && SITE.id === 'x') {
    chrome.storage.local.get('bluevRound', data => {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.54：读一次 lastError，避免扩展错误面板红字
      if (!bluevRound.key && data && data.bluevRound) bluevRound = data.bluevRound;
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.bluevRound) {
        bluevRound = changes.bluevRound.newValue || { key: '', ids: [], last: -1, day: '', dayIds: [] };
      }
    });
  }
} catch (e) { /* 存储不可用时在本页轮换 */ }

function bluevText(input) {
  // 文本节点拼接会丢失 X 的段落边界。仅在字符一致时采纳可见换行。
  const raw = replyPlainText(input);
  const visible = input.innerText;
  return typeof visible === 'string' && normReplyText(visible) === normReplyText(raw) ? visible : raw;
}

function findTrailingBluev(full) {
  const last = TapePromo.rtrim(full).split(/\r?\n/).pop();
  return last && bluevPool().includes(last) ? last : '';
}

/* 1.5.69：本地日期键。蓝V语料 1000 条，同一天内随机且不重复；跨天重新开一轮。 */
function bluevDayKey() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function nextBluevLine(prev, tail) {
  const pool = bluevPool();
  if (!pool.length) return '';
  const key = settings.bluevCustom?.trim() ? 'custom-' + pool.length : 'welcome-' + pool.length;
  const today = bluevDayKey();
  const base = bluevRound && typeof bluevRound === 'object' ? bluevRound : {};
  const saved = base.key === key && base.day === today
    ? base : { key, ids: [], last: -1, day: today, dayIds: [] };
  let dayUsed = new Set((Array.isArray(saved.dayIds) ? saved.dayIds : [])
    .filter(i => Number.isInteger(i) && i >= 0 && i < pool.length));
  let avail = pool.map((_, i) => i).filter(i => !dayUsed.has(i));
  // 当天池用尽（或旧记录异常）时清空当天记录重新开始，不把按钮卡死
  if (!avail.length) { dayUsed = new Set(); avail = pool.map((_, i) => i); }
  const ids = saved.ids.length >= pool.length ? [] : saved.ids.slice();
  const history = ids.map(i => pool[i]).filter(Boolean);
  const avoid = tail || (pool.length > 1 ? prev || pool[saved.last] : '');
  const availLines = avail.map(i => pool[i]);
  const fresh = availLines.filter(x => x && x !== avoid);
  let line = TapeBlueV.draw(fresh.length ? fresh : availLines, history, avoid);
  if (!line) {
    // 极端情况：当天只剩被避开的那一句，则无视避开，仍在当天未用句里选
    line = fresh.length ? fresh[Math.floor(Math.random() * fresh.length)]
      : availLines[Math.floor(Math.random() * availLines.length)] || '';
  }
  if (!line) return '';
  const last = pool.indexOf(line);
  bluevRound = { key, ids: [...ids, last], last, day: today, dayIds: [...dayUsed, last] };
  try {
    chrome.storage.local.set({ bluevRound }).catch(() => {});
  } catch (e) { /* 仍保留本页的去重记录 */ }
  return line;
}

async function copyBluev(line, status) {
  const copied = await copyTextFallback(line);
  showToast(status + (copied ? '已复制，可按 ⌘V / Ctrl+V 粘贴。' : '复制失败，请手动复制。'), 4000);
  if (!copied) showNotice('蓝V · 手动复制', line, '选中文字后按 ⌘C 或 Ctrl+C。');
}

function applyQuickBluev(bar, line, copyOnly) {
  if (!bar || bar.__wbxBusy) return;
  bar.__wbxBusy = true;
  try {
    const input = promoInputFor(bar);
    if (copyOnly || !input || replyHasRichContent(input)) {
      if (line) return copyBluev(line, copyOnly ? '' : '未改动回复框。');
      return showToast('请在当前回复框里手动移除这句话。', 3000);
    }
    const full = bluevText(input);
    const tail = findTrailingBluev(full);
    if (!line && !tail) return showToast('末尾没有可移除的蓝V回复。', 2500);
    const body = tail ? TapePromo.rtrim(full).slice(0, -tail.length).replace(/\r?\n(?:\r?\n)?$/, '') : full;
    const finalText = line && body ? body + '\n\n' + line : line || body;
    const wrote = rewriteReplyOnce(input, finalText);
    const after = bluevText(input);
    if (!wrote || normReplyText(after) !== normReplyText(finalText)) {
      if (after !== full) rewriteReplyOnce(input, full);
      const restored = normReplyText(bluevText(input)) === normReplyText(full);
      const status = restored ? '未写入，原文已保留。' : '写入异常，请先检查草稿。';
      return line ? copyBluev(line, status) : showToast(status, 5000);
    }
    bar.__wbxBluevLine = line;
    if (line) return copyBluev(line, '已写入，再点可换句。');
    showToast('已移除蓝V回复。', 2500);
  } finally {
    if (!copyOnly) collapseReplySelection();
    bar.__wbxBusy = false;
  }
}

function injectBluevBar(c) {
  const host = c.host;
  if (!host || !host.appendChild) return;
  let bar = Array.prototype.filter.call(host.children || [],
    (n) => String(n.className || '').indexOf('wbx-bluev-bar') !== -1)[0];
  if (!bar || bar.parentElement !== host) {
    ensureRelative(host);
    bar = document.createElement('div');
    bar.className = 'wbx-bluev-bar';
    bar.__wbxBluevLine = '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wbx-bluev-btn';
    b.textContent = '蓝V';
    b.title = 'TapePost ' + WBX_VERSION + ' · 点一下写入一句蓝V回复并复制；双击换一句，Shift 点击只复制，右键移除';
    b.addEventListener('mousedown', (e) => { if (e.preventDefault) e.preventDefault(); });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 1.5.67：双击换句时，第一下 click 已完成换句 + 复制，第二下（detail >= 2）忽略，
      // 否则双击会连换两句。
      if (Number(e.detail) > 1) return;
      const input = promoInputFor(bar);
      const tail = input ? findTrailingBluev(bluevText(input)) : '';
      const line = (e.shiftKey && tail) || nextBluevLine(bar.__wbxBluevLine || '', tail);
      if (!line) return showToast('仅有这一句，可按住 Shift 点击复制。', 3000);
      applyQuickBluev(bar, line, e.shiftKey);
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      applyQuickBluev(bar, '');
    });
    bar.appendChild(b);
    host.appendChild(bar);
  }
  bar.__wbxInput = c.input;
  bar.__wbxScope = c.scope;
}

/* 1.4.9：全局只保留「一组」回复区按钮（AI 评论 + T）。
 * 旧版对 findReplyComposers() 里的每个 composer 都注入一遍，X 详情页同时
 * 存在主回复框 / 嵌套回复框 / 引用框时就会冒出一排按钮，点哪个都可能
 * 写进另一个框 —— 真机反馈「很多按钮」「文字没写对在回复框」。 */
let lastFocusedReplyInput = null;
try {
  document.addEventListener('focusin', (e) => {
    const t = e && e.target;
    if (!t) return;
    if (t.isContentEditable || (t.getAttribute && t.getAttribute('role') === 'textbox')) {
      lastFocusedReplyInput = t;
    }
  }, true);
} catch (e) { /* 环境不支持 focusin 时退化为 activeElement + 单 composer 判定 */ }

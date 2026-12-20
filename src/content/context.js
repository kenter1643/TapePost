// ---------- X 一键评论：按当前供应商生成 N 条候选（1.5.15 起默认 5、最多 10），选一条后由用户手动回复 ----------
/*
 * 与「一键转发」保持同一套原则：插件只生成 / 写入，绝不自动发布。
 * 1.3.1 主路径：按钮就在回复填写区右侧，选中候选后直接写进当前回复框，
 * 不再另开 intent 发推页。找不到回复框 / 写入失败时才退回 intent 预填 +
 * 剪贴板兜底，保证功能不会倒退。
 */
function extractXStatusId(card) {
  try {
    const m = /\/status\/(\d+)/.exec(extractPermalink(card));
    if (m) return m[1];
  } catch (e) {}
  try {
    const m = /\/status\/(\d+)/.exec(String(PAGE_PATH || ''));
    if (m) return m[1];
  } catch (e) {}
  return '';
}

/* 1.5.28：被回复帖子的作者 handle，从 /handle/status/id 形式的链接里取。 */
function xStatusAuthorFrom(href) {
  const m = /(?:^|\/\/[^/]+)?\/([A-Za-z0-9_]{1,20})\/status\/\d+/.exec(String(href || ''));
  if (!m) return '';
  const h = m[1].toLowerCase();
  return ['i', 'home', 'search', 'explore', 'intent', 'compose'].indexOf(h) >= 0 ? '' : h;
}
function extractXStatusAuthor(card, scope) {
  try { const a = xStatusAuthorFrom(extractPermalink(card)); if (a) return a; } catch (e) {}
  try {
    const link = scope && scope.querySelector && scope.querySelector('a[href*="/status/"]');
    const a = link ? xStatusAuthorFrom(link.getAttribute('href') || link.href) : '';
    if (a) return a;
  } catch (e) {}
  try { return xStatusAuthorFrom(PAGE_PATH); } catch (e) {}
  return '';
}
const growthAuthorByStatus = Object.create(null);

/* 回复弹窗页 URL 是 /compose/post，没有 status id；从弹窗里的原推链接取。 */
function extractXStatusIdFromScope(scope) {
  try {
    const a = scope && scope.querySelector && scope.querySelector('a[href*="/status/"]');
    if (a) {
      const m = /\/status\/(\d+)/.exec(String(a.getAttribute('href') || a.href || ''));
      if (m) return m[1];
    }
  } catch (e) {}
  return '';
}

/* 弹窗里拿不到规整的 article 时，用「Replying to」上方的原推文本做上下文，
 * 去掉 X 自己的 UI 文案，避免把占位符当推文正文发给 Grok。 */
function contextTextFromScope(scope) {
  // 1.3.4：scope 里可能混着几十个插件按钮，必须先剥掉插件 UI 文字再谈上下文
  return sanitizePostText(nodeText(scope)).slice(0, 600);
}

/* 1.3.4：回复弹窗里最可靠的正文来源是 X 官方的 [data-testid="tweetText"]。
 * 上一版靠启发式 findTextNode 扫整个 scope，把回复框工具栏和插件按钮
 * 都算进「推文正文」。这里优先取被回复推文的官方正文节点。 */
function replyTweetText(scope, card) {
  const sels = [
    '[data-testid="tweetDetail"] [data-testid="tweetText"]',
    'article[data-testid="tweet"] [data-testid="tweetText"]',
    '[data-testid="tweetText"]'
  ];
  const roots = [];
  if (scope && scope.querySelector) roots.push(scope);
  if (card && card.querySelector && roots.indexOf(card) === -1) roots.push(card);
  for (const root of roots) {
    for (const sel of sels) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(sel)); } catch (e) { nodes = []; }
      for (const n of nodes) {
        const t = sanitizePostText(textOfNode(n));
        if (t.length >= 4) return t;
      }
    }
  }
  // 详情页的 scope 可能只包住回复框，被回复推文在 scope 外面
  try {
    const n = document.querySelector(sels.join(','));
    if (n) {
      const t = sanitizePostText(textOfNode(n));
      if (t.length >= 4) return t;
    }
  } catch (e) {}
  return '';
}

async function copyTextFallback(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* X 的 CSP / 焦点策略常挡住 clipboard.writeText，走下面兜底 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = !!(document.execCommand && document.execCommand('copy'));
    if (ta.remove) ta.remove();
    return ok;
  } catch (e) { return false; }
}

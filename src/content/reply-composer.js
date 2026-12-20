/* ---------- 1.3.1：X 回复填写区右侧的「AI 评论」按钮 ----------
 * 实测（2026-11-08，已登录 x.com）：点推文的「回复」会跳 /compose/post 弹窗，
 * 输入框 <div aria-label="Post text" role="textbox" contenteditable>，
 * 空值旁显示「Post your reply」，下方工具栏末尾是 Reply 按钮。
 * 主发推框也用 aria-label="Post text"，所以必须靠 Replying to / Post your reply
 * 这类上下文判定，不能只按选择器抓。按钮挂在输入框父容器（编辑区）右上角，
 * 选中候选后直接写回这个框，不再另开 intent 发推页。
 */
const REPLY_CFG = (SITE && SITE.reply) || {
  inputSelectors: [
    'div[aria-label="Post text"][role="textbox"]',
    '[data-testid^="tweetTextarea"][contenteditable="true"]',
    'div[role="textbox"][contenteditable="true"]'
  ],
  scopeSelectors: ['[data-testid="inlineReplyComposer"]', '[role="dialog"]'],
  sendSelectors: ['[data-testid="tweetButtonInline"]', '[data-testid^="tweetButton"]'],
  replyHints: ['Replying to', 'Post your reply', 'Reply to', '回复'],
  postHints: ["What's happening", 'What is happening'],
  sendTexts: ['Reply', '回复', '发布', '回覆', '发送']
};

function replyInputSelectors() {
  const custom = String((settings && settings.replyInputSelector) || '').trim();
  return custom ? custom.split(',').map((s) => s.trim()).filter(Boolean) : REPLY_CFG.inputSelectors;
}

function queryReplyNodes(selectors) {
  const out = [];
  const seen = new Set();
  for (const sel of selectors) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (!seen.has(el)) { seen.add(el); out.push(el); }
      });
    } catch (e) { /* 单个选择器非法不影响其它 */ }
  }
  return out;
}

function nodeText(n) {
  if (!n) return '';
  try { return String(n.innerText || n.textContent || ''); } catch (e) { return ''; }
}

/* 判定用的大范围容器：向上找到包含「Replying to」或 Reply 发送按钮的那一层。
 * 挂按钮不用它（否则会飘到整个弹窗右上角），只用输入框的父容器。 */
function replyScopeOf(input) {
  let el = input && input.parentElement;
  let best = el;
  const hints = REPLY_CFG.replyHints || [];
  const sendSel = (REPLY_CFG.sendSelectors || []).join(',');
  for (let i = 0; i < 8 && el; i++) {
    const tag = String(el.tagName || '').toLowerCase();
    // 不能让 scope 一路涨到 body：否则「回复弹窗 + 首页主发推框」同页时，
    // 主发推框会读到弹窗里的 Replying to，被误判成回复框。
    if (tag === 'body' || tag === 'html') break;
    const t = nodeText(el);
    const hasHint = hints.some((h) => t.indexOf(h) !== -1);
    const hasSend = !!(sendSel && el.querySelector && el.querySelector(sendSel));
    const isDialog = el.getAttribute && /^(dialog)$/.test(String(el.getAttribute('role') || '')) ||
      String(el.getAttribute && el.getAttribute('aria-modal') || '') === 'true';
    if (hasHint || hasSend || isDialog) best = el;
    if (isDialog) break;
    el = el.parentElement;
  }
  return best || (input && input.parentElement);
}

/* 1.5.49：X 改版后发送按钮的 data-testid 会整批换掉，文字 / aria-label
 * 反而稳定。这里把两种线索都算上，且兼容「Reply / 回复 / 发布 / 回覆」。 */
function replySendTexts() {
  const list = REPLY_CFG.sendTexts || ['Reply', '回复', '发布', '回覆'];
  return list.filter(Boolean).map((s) => String(s).toLowerCase());
}

function replyButtonMatches(b) {
  if (!b) return false;
  const texts = replySendTexts();
  const label = String(nodeText(b) || '').trim().toLowerCase();
  const aria = String((b.getAttribute && b.getAttribute('aria-label')) || '').trim().toLowerCase();
  return texts.some((t) => label === t || label.indexOf(t) === 0 || aria.indexOf(t) >= 0);
}

/* 1.3.4 / 1.5.49：X 详情页的「内联回复框」刷新后不带
 * 「Replying to / Post your reply」文案，只剩一个文字为 Reply 的发送按钮；
 * 改版后连 testid 也可能变了。只靠文案线索会判定失败，用户就会看到
 * 「AI 评论按钮不见了 / 点了没反应」。 */
function hasReplySendButton(scope) {
  if (!scope || !scope.querySelectorAll) return false;
  try {
    const btns = Array.from(scope.querySelectorAll('button, [role="button"], input[type="submit"]'));
    if (btns.some(replyButtonMatches)) return true;
    // 再退一步：testid 仍是 tweetButton* 的（X 新旧版都用这个前缀）
    return btns.some((b) => /^tweetbutton/i.test(
      String((b.getAttribute && b.getAttribute('data-testid')) || '')));
  } catch (e) { return false; }
}

/* 1.5.49 relaxed：X 把回复框做成内联、且没有 Replying to / 发送按钮文字时，
 * 只要它明显「不是主发推框」（不在首页主列、没有 What's happening 线索、
 * 又挨着某条推文 article / 处在弹层里）就当作回复框。只在严格第一轮
 * 一个都没找到时才启用，宁可少挂也不把按钮写进主发推框。 */
function isReplyInput(input, scope, relaxed) {
  if (!input) return false;
  // 插件自己的候选面板里也可能有 textbox，别把它当回复框
  if (input.closest && input.closest('[id="wbx-comments"]')) return false;
  const aria = String((input.getAttribute && input.getAttribute('aria-label')) || '');
  const placeholder = String((input.getAttribute && input.getAttribute('data-placeholder')) ||
    (input.getAttribute && input.getAttribute('placeholder')) || '');
  const testid = String((input.getAttribute && input.getAttribute('data-testid')) || '');
  const blob = nodeText(scope) + ' ' + nodeText(input) + ' ' + aria + ' ' + placeholder;
  const hints = REPLY_CFG.replyHints || [];
  const postHints = REPLY_CFG.postHints || [];
  const hasReply = hints.some((h) => blob.indexOf(h) !== -1);
  const hasMain = postHints.some((h) => blob.indexOf(h) !== -1);
  // 主发推框的强特征：testid 明确是主 composer，即使文案被改了也排除
  const isMainById = /^tweetTextarea_(main|compose)/i.test(testid) ||
    !!(input.closest && input.closest('[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"]'));
  const inDialog = !!(input.closest && input.closest('[role="dialog"],[aria-modal="true"],[data-testid*="ReplyComposer"]'));
  const inlineSend = !!(scope && scope.querySelector &&
    scope.querySelector((REPLY_CFG.sendSelectors || []).join(',')));
  const bySendText = hasReplySendButton(scope);
  if (hasMain || isMainById) return false;
  if (relaxed !== true) {
    return (hasReply || inlineSend || bySendText || (inDialog && !hasMain)) && !hasMain;
  }
  // relaxed：必须挨着推文或在弹层里，且输入框自身带可编辑 / textbox 特征
  const editable = /^(?:textarea)$/i.test(String(input.tagName || '')) ||
    /true/i.test(String((input.getAttribute && input.getAttribute('contenteditable')) || '')) ||
    String((input.getAttribute && input.getAttribute('role')) || '') === 'textbox';
  if (!editable) return false;
  const nearTweet = !!(input.closest && input.closest('article,[data-testid="tweet"]'));
  return inDialog || nearTweet || inlineSend || bySendText || /tweettextarea/i.test(testid);
}

function findReplyComposers() {
  const out = [];
  const seen = new Set();
  const collect = (relaxed) => {
    for (const input of queryReplyNodes(replyInputSelectors())) {
      if (seen.has(input)) continue;
      const scope = replyScopeOf(input);
      if (!isReplyInput(input, scope, relaxed)) continue;
      seen.add(input);
      const host = (input.parentElement && input.parentElement.appendChild) ? input.parentElement : input;
      out.push({ input: input, scope: scope, host: host });
    }
  };
  collect(false);
  // 改版兜底：严格判定一个都没命中时再放宽一层，避免整页按钮消失
  if (!out.length) collect(true);
  return out;
}

function injectedReplyButtons() {
  try { return Array.from(document.querySelectorAll('.wbx-reply-btn')); }
  catch (e) { return []; }
}

function injectedPromoBars() {
  try { return Array.from(document.querySelectorAll('.wbx-promo-bar')); }
  catch (e) { return []; }
}

function currentPromoCustom() {
  return {
    tapeout: settings.promoCustomTapeOut || '',
    bem: settings.promoCustomBEM || ''
  };
}

function injectAiButton(c) {
  const host = c.host;
  if (!host || !host.appendChild) return;
  // 内容不变时一律早退：注入按钮本身会触发 MutationObserver，删了重建会自触发死循环。
  // 但每轮扫描都要把按钮重新绑到「当前这个」输入框：X 会复用 DOM 节点，
  // 缓存的旧引用会把候选写进另一个评论区。
  let btn = Array.prototype.filter.call(host.children || [],
    (n) => String(n.className || '').indexOf('wbx-reply-btn') !== -1)[0];
  if (!btn) {
    ensureRelative(host);
    btn = document.createElement('button');
    btn.className = 'wbx-comment-btn wbx-reply-btn';
    btn.type = 'button';
    btn.textContent = 'AI 评论';
    btn.title = 'TapePost · 生成 3 条回复候选，手动发送';
    btn.__wbxReply = true;
    /* 1.4.9：mousedown 默认会把焦点从 contenteditable 抢到按钮上，
     * 之后 execCommand('insertText') 就没有正确的编辑目标 → 文字写不进回复框。 */
    btn.addEventListener('mousedown', (e) => { if (e.preventDefault) e.preventDefault(); });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 点击瞬间实时定位，避免 X 重渲染后闭包里拿到旧的回复框
      const list = findReplyComposers();
      const live = list.find((x) => x.input === btn.__wbxInput) ||
        list.find((x) => x.scope === btn.__wbxScope);
      const ctx = resolveReplyContext(btn, live && live.scope);
      return onAiComment(ctx, btn);
    });
    host.appendChild(btn);
  }
  btn.__wbxInput = c.input;
  btn.__wbxScope = c.scope;
}

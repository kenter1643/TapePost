function pickActiveComposer(composers) {
  if (!composers || !composers.length) return null;
  const active = (typeof document !== 'undefined') ? document.activeElement : null;
  const byFocus = composers.find((c) => c.input === active);
  if (byFocus) return byFocus;
  if (lastFocusedReplyInput) {
    const byLast = composers.find((c) => c.input === lastFocusedReplyInput);
    if (byLast) return byLast;
  }
  if (composers.length === 1) return composers[0];
  // 多个回复框、又没明确焦点：优先弹窗里的那个；再不明确就先不挂按钮，
  // 等用户点进某个框（focusin）再出现，绝不随便挑一个把字写错地方。
  return composers.find((c) => c.input.closest &&
    c.input.closest('[role="dialog"],[aria-modal="true"]')) || null;
}

function injectIntoReplyComposers() {
  if (!SITE || SITE.id !== 'x') return;
  const aiOn = settings.enableAiComment !== false;
  const bluevOn = settings.bluevQuickButtons !== false;
  // 1.5.55：橙色「T」推广按钮下线；升级前注入过的 T 按钮 / 版本标签（.wbx-promo-bar）一律清掉
  injectedPromoBars().forEach((n) => { if (n.remove) n.remove(); });
  // 关掉开关时只清自己那一类，不动页面上其它插件的按钮
  if (!aiOn) injectedReplyButtons().forEach((n) => { if (n.remove) n.remove(); });
  if (!bluevOn) injectedBluevBars().forEach((n) => { if (n.remove) n.remove(); });
  if (!aiOn && !bluevOn) return;
  const composers = findReplyComposers();
  const target = pickActiveComposer(composers);
  const host = target && target.host;

  // 凡是没挂在目标 host 上的按钮一律清掉：页面里永远只有一组
  [injectedReplyButtons(), injectedBluevBars()].forEach((list) => {
    list.forEach((n) => {
      if (!host || n.parentElement !== host) { if (n.remove) n.remove(); }
    });
  });
  if (!host) return;
  /* 1.3.4 关键修复：host.children 是 HTMLCollection，没有 .filter！
   * 每轮扫描都往回复框里再塞按钮会累积到 33 个，按钮文字还会被当成推文正文。 */
  ['wbx-reply-btn', 'wbx-bluev-bar'].forEach((cls) => {
    const mine = Array.prototype.filter.call(host.children || [],
      (x) => String(x.className || '').indexOf(cls) !== -1);
    for (let i = 1; i < mine.length; i++) { if (mine[i].remove) mine[i].remove(); }
  });
  if (host.classList && host.classList.add && !host.classList.contains('wbx-reply-tools-host')) {
    host.classList.add('wbx-reply-tools-host');
  }
  if (aiOn) injectAiButton(target);
  if (bluevOn) injectBluevBar(target);
}

/* 回复弹窗里被回复的推文正文：优先弹窗内的 article，其次按钮所在 article，
 * 再退到详情页的 tweetDetail。找不到时 onAiComment 会给出明确提示。 */
function resolveReplyContext(btn, scope) {
  try {
    if (scope && scope.querySelector) {
      const a = scope.querySelector('article[data-testid="tweet"],[data-testid="tweetDetail"],article');
      if (a) return a;
    }
    if (btn && btn.closest) {
      const a = btn.closest('article');
      if (a) return a;
    }
    return document.querySelector('[data-testid="tweetDetail"]') || null;
  } catch (e) { return null; }
}

/* 把候选写进 X 的 contenteditable 回复框。1.5.17 起统一走
 * replyWriteVerified()：优先粘贴通道、写后严格校验、异常恢复原文，
 * 绝不把「重复 2 条 / 不可编辑」当成写入成功。框里已有草稿时追加一段，
 * 绝不静默覆盖用户写的内容。 */
function writeIntoReply(input, text) {
  if (!input || !text) return false;
  try {
    /* 1.4.11：与 T 按钮统一走「一次全量替换」，不再用「折叠光标 + 追加」。
     * 追加式 insertText 在 X 的受控编辑器里会插入半截 state，表现为文字
     * 重复 / 之后不可编辑；含富文本时直接拒绝，交由候选面板的复制兜底。 */
    if (replyHasRichContent(input)) return false;
    const existing = nodeText(input).trim();
    /* 1.5.17 幂等：这条候选已经在框里（连点 / X 重渲染 / 编辑器双写），
     * 直接视为已写入，绝不再追加第二遍。 */
    if (existing && normReplyText(existing).indexOf(normReplyText(text)) >= 0) {
      collapseReplySelection();
      return true;
    }
    const finalText = existing ? existing + '\n\n' + text : text;
    input.__wbxWriteDirty = false;
    const ok = replyWriteVerified(input, finalText, existing);
    // 恢复标志交给候选面板：这种情况不能另开 intent 窗口，只能复制后手动粘贴
    input.__wbxWriteRecovered = ok ? false : true;
    return ok;
  } catch (e) { collapseReplySelection(); return false; }
}

function applyCommentToReply(text, btn) {
  if (!btn || !btn.__wbxReply) return false;
  // 1.5.17：连点 / 一次点击被 X 重渲染重复派发时只处理一次
  if (btn.__wbxBusy) return false;
  btn.__wbxBusy = true;
  btn.__wbxRecovered = false;
  try {
    // 1.4.9：按钮注入时绑定的那个输入框优先；不再 fallback 到 list[0]
    const bound = btn.__wbxInput;
    let input = null;
    if (bound && bound.parentElement) {
      try {
        if (typeof document !== 'undefined' && document.contains && !document.contains(bound)) return false;
      } catch (e) { /* 测试桩没有 contains */ }
      input = bound;
    } else {
      const list = findReplyComposers();
      const target = list.find((c) => c.input === bound) ||
        list.find((c) => c.scope === btn.__wbxScope);
      input = target ? target.input : null;
    }
    if (!input) return false;
    const ok = writeIntoReply(input, text);
    btn.__wbxRecovered = !ok && input.__wbxWriteRecovered === true;
    btn.__wbxWriteDirty = !ok && input.__wbxWriteDirty === true;
    return ok;
  } finally { btn.__wbxBusy = false; }
}

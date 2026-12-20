/* =========================================================================
 * 1.4.8：T 按钮写回 —— 只发一次「原生编辑命令」，绝不自己改 DOM。
 *
 * 真机复盘（X 详情页）：1.4.7 点 T 后回复框里只剩一句推广语、用户写的正文
 * 整段消失；再点又出现重复。根因有三条：
 *  ① 用 textContent 拼全文算索引，但 X 把换行渲染成 <br>（没有文本节点），
 *     算出来的字符偏移与真实编辑器对不上；
 *  ② matchTail 的模糊匹配会把「正文 + 推广句」整段判成推广句 → start=0 → 全删；
 *  ③ range.deleteContents() / textContent= 直接改 DOM，X 的受控编辑器
 *     state 不同步，下一次输入就把旧文字还原回来 → 重复、乱序。
 *
 * 1.4.8 的五条硬规则：
 *  ① 不 innerText 拼全文重写、不 selectAll、不 range.deleteContents、
 *     不 textContent= / innerText=、不派发合成 InputEvent；
 *  ② 只用 document.execCommand('insertText' / 'delete')，让编辑器自己走
 *     beforeinput → 同步内部 state；
 *  ③ 只选中「末尾那一句」的字符范围，正文分段 / @ / emoji / 配图一律不动；
 *  ④ 末尾识别只做「与内置 / 自定义话术完全一致」的精确匹配，认不出就不写、
 *     只提示并复制，绝不模糊猜、绝不追加成第二句；
 *  ⑤ 回复框由按钮所在容器实时定位，不缓存 scope、不 fallback 到别的框。
 * ========================================================================= */
/* 1.4.9：不再用「上次带入的是哪句」这种额外状态做判断。
 * 一切以点击瞬间回复框里的真实文本为准，用户手工删改后立刻能恢复正常工作。 */

/* 手写递归收集文本节点：不依赖 TreeWalker，X 改版或老环境都能工作。
 * 跳过插件自己注入的按钮 / 候选面板，避免把 UI 文案算进正文。 */
function collectReplyTextNodes(root, out) {
  const kids = root && root.childNodes;
  if (!kids) return out;
  for (let i = 0; i < kids.length; i++) {
    const n = kids[i];
    if (!n) continue;
    if (n.nodeType === 3) {
      const t = String(n.nodeValue == null ? '' : n.nodeValue);
      if (!t) continue;
      const owner = n.parentElement;
      if (owner && owner.closest &&
          owner.closest('.wbx-promo-bar,.wbx-reply-btn,[id="wbx-comments"]')) continue;
      out.push({ node: n, text: t });
    } else if (n.nodeType === 1 && n.childNodes) {
      const cls = String(n.className || '');
      if (cls.indexOf('wbx-promo-bar') !== -1 || cls.indexOf('wbx-reply-btn') !== -1 ||
          n.id === 'wbx-comments') continue;
      collectReplyTextNodes(n, out);
    }
  }
  return out;
}

function replyTextNodes(input) {
  try { return input ? collectReplyTextNodes(input, []) : []; }
  catch (e) { return []; }
}

function replyPlainText(input) {
  const nodes = replyTextNodes(input);
  return nodes.length ? nodes.map((x) => x.text).join('') : nodeText(input);
}

function pointInNodes(nodes, idx) {
  let acc = 0;
  for (let i = 0; i < nodes.length; i++) {
    const len = nodes[i].text.length;
    if (idx <= acc + len) {
      return { node: nodes[i].node, offset: Math.max(0, Math.min(len, idx - acc)) };
    }
    acc += len;
  }
  const last = nodes[nodes.length - 1];
  return last ? { node: last.node, offset: last.text.length } : null;
}

/* 末尾精确识别：只认与内置 / 自定义话术一字不差的一整句。
 * 用户改过标点、删过字就返回 '' —— 此时不写、不删、不乱猜。 */
function knownPromoLines() {
  if (typeof TapePromo === 'undefined') return [];
  const p = TapePromo.pools(currentPromoCustom());
  return p.tapeout.concat(p.bem).filter(Boolean);
}

function findTrailingPromo(full) {
  if (!full) return '';
  const t = (typeof TapePromo !== 'undefined') ? TapePromo.rtrim(full) : String(full).trim();
  let best = '';
  knownPromoLines().forEach((l) => {
    if (l.length > best.length && t.slice(-l.length) === l) best = l;
  });
  return best;
}

function fullContainsKnownPromo(full) {
  if (!full) return false;
  return knownPromoLines().some((l) => full.indexOf(l) >= 0);
}

/* 1.4.10：数一数回复框里到底有几句已知推广句。
 * 真机截图里同一句「顺带一提：TapeOut 把 NAND…」出现了两遍并粘在一起，
 * 之后每点一次 T 都可能再叠一句。只要已经多于一律停手，绝不继续自动写。 */
function countKnownPromo(full) {
  if (!full) return 0;
  let n = 0;
  knownPromoLines().forEach((l) => {
    if (!l) return;
    let i = full.indexOf(l);
    while (i >= 0) { n++; i = full.indexOf(l, i + l.length); }
  });
  return n;
}

/* 1.4.10：写回结束（成功、失败、中途停手）都必须把选区收成一个光标点。
 * selectReplyTail 会选中末尾整句；如果 execCommand 被 X 吃掉或用户中途点了别处，
 * 那段字会一直保持灰色选中态，下一次输入从选区开始替换 → 正文重复、手动改就乱。 */
function collapseReplySelection() {
  try {
    if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return;
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || typeof sel.getRangeAt !== 'function') return;
    const r = sel.getRangeAt(0);
    if (!r || typeof r.collapse !== 'function') return;
    r.collapse(false);                       // 收拢到选区末尾
    if (sel.removeAllRanges) sel.removeAllRanges();
    if (sel.addRange) sel.addRange(r);       // 保留一个折叠的光标，别让编辑器失焦
  } catch (e) { /* 测试桩 / 老环境没有完整 Selection 就跳过 */ }
}

/* 1.4.9：末尾那句是否被用户手工改写过 —— 只用于「停手」，绝不用于删除。
 * 1.4.8 只做全文精确包含判断：用户改了一个标点就认不出来，插件会把改过的
 * 推广句当成普通正文再叠一句新的，看起来就是「手动改就乱」。
 * 只在最后一段里比对，要求归一化相同或高相似度；从不删任何字符。 */
function hasEditedPromoTail(full) {
  if (!full || typeof TapePromo === 'undefined') return false;
  const parts = TapePromo.rtrim(full).split(/[\r\n]+/);
  const tail = parts[parts.length - 1] || '';
  if (tail.length < 8) return false;
  const nt = TapePromo.normalize(tail);
  const known = knownPromoLines();
  for (let i = 0; i < known.length; i++) {
    const line = known[i];
    if (nt && nt === TapePromo.normalize(line)) return true;
    if (TapePromo.similarity(tail, line) >= 0.86) return true;
    // 分隔符被手工删掉时，推广句会跟正文粘在同一段
    if (tail.length > line.length &&
        TapePromo.similarity(tail.slice(-line.length), line) >= 0.9) return true;
  }
  return false;
}

/* 1.4.9：注入时就把「这个按钮属于哪个输入框」记下来，点击时直接用它。
 * 旧版按 host.querySelectorAll(...)[0] 抓第一个，X 详情页一个容器里套着
 * 多个 textbox 时就会写到另一个评论区（真机「文字没写对在回复框」）。 */
function isLiveReplyInput(el, bar) {
  if (!el || !el.parentElement) return false;
  // 按钮和输入框必须挂在同一个 host；否则宁可不写，也绝不跨区乱写
  if (bar && bar.parentElement && el.parentElement !== bar.parentElement) return false;
  try {
    if (typeof document !== 'undefined' && document.contains && !document.contains(el)) return false;
  } catch (e) { /* 测试桩没有 contains */ }
  return true;
}

function promoInputFor(bar) {
  const bound = bar && bar.__wbxInput;
  if (isLiveReplyInput(bound, bar)) return bound;
  const host = bar && bar.parentElement;
  if (!host || typeof host.querySelectorAll !== 'function') return null;
  const sels = replyInputSelectors().concat([
    '[contenteditable="true"][role="textbox"]', '[role="textbox"][contenteditable]'
  ]);
  const found = [];
  for (let i = 0; i < sels.length; i++) {
    let list;
    try { list = host.querySelectorAll(sels[i]); } catch (e) { continue; }
    for (let j = 0; j < list.length; j++) {
      const el = list[j];
      if (!el || found.indexOf(el) !== -1) continue;
      if (el.closest && el.closest('#wbx-comments')) continue;
      found.push(el);
    }
  }
  // 容器里有多于一个输入框时不敢猜：让用户点进要写的那个框再按 T
  if (found.length !== 1) return null;
  return isLiveReplyInput(found[0], bar) ? found[0] : null;
}

function applyReplySelection(input, range) {
  try {
    if (input.focus) input.focus();
    if (typeof window === 'undefined' || typeof window.getSelection !== 'function') return false;
    const sel = window.getSelection();
    if (!sel || !sel.removeAllRanges || !sel.addRange) return false;
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  } catch (e) { return false; }
}

/* 光标移到编辑器末尾（首次带入用） */
function selectReplyEnd(input) {
  try {
    if (typeof document.createRange !== 'function') return false;
    const r = document.createRange();
    if (!r.selectNodeContents || !r.collapse) return false;
    r.selectNodeContents(input);
    r.collapse(false);
    return applyReplySelection(input, r);
  } catch (e) { return false; }
}

/* 只选中末尾 count 个字符（换句 / 清除用），绝不碰 <br>、绝不覆盖正文。
 * trailingJunk：X 常在末尾放零宽占位符，识别时已 rtrim 掉，这里要把它们
 * 排除在选区之外，否则会少选推广句的最后一个字、留下半句。 */
function selectReplyTail(input, count, trailingJunk) {
  try {
    const nodes = replyTextNodes(input);
    const total = nodes.reduce((n, x) => n + x.text.length, 0);
    const end = total - (trailingJunk || 0);
    if (!count || end < count || typeof document.createRange !== 'function') return false;
    const a = pointInNodes(nodes, end - count);
    const b = pointInNodes(nodes, end);
    if (!a || !b) return false;
    const r = document.createRange();
    if (!r.setStart || !r.setEnd) return false;
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    return applyReplySelection(input, r);
  } catch (e) { return false; }
}

/* 唯一的写入口：浏览器原生编辑命令，触发真实 beforeinput / input。
 * 失败就返回 false，绝不退回「直接改 DOM」的兜底。 */
function nativeReplyEdit(input, command, text) {
  try {
    if (typeof document.execCommand !== 'function') return false;
    if (command === 'delete') return !!document.execCommand('delete');
    return !!document.execCommand('insertText', false, String(text == null ? '' : text));
  } catch (e) { return false; }
}

function copyPromoLine(line) {
  if (!line) return;
  try {
    // 纯文本复制：不要走带图片的剪贴板通道，避免 ClipboardItem 在页面里抛异常
    if (typeof copyTextFallback === 'function') copyTextFallback(line);
    else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(line);
  } catch (e) { /* 剪贴板不可用时只靠提示 */ }
}

/* ==========================================================================
 * 1.4.11：唯一的写入口 —— 一次「全量替换」，等价于用户自己按 Cmd+A 后重新输入。
 *
 * 真机取证（v1.4.10 仍复现）：回复框里同一句推广句粘着出现两遍、之后整个框
 * 不可编辑。根因不是「没重载」，而是旧写法用跨文本节点的局部 Range 选中末尾
 * 那句再 delete / insertText。X 的受控编辑器不认这种外部选区：
 *   - insertText 退化成「在当前光标处追加」→ 换句变成叠加第二句；
 *   - 局部删除 + 外部选区让编辑器 state 与 DOM 失步 → 之后打字没反应。
 * 现在只做一次标准选区（selectNodeContents = 全选，用户级操作）+ 一次
 * insertText，把「完整最终文本」先算好再写；绝不局部删改、绝不重试。
 * ========================================================================== */
function rewriteReplyOnce(input, finalText) {
  try {
    if (!input || typeof document.execCommand !== 'function') return false;
    if (input.focus) input.focus();
    if (typeof document.createRange !== 'function' ||
        typeof window === 'undefined' || typeof window.getSelection !== 'function') return false;
    const sel = window.getSelection();
    if (!sel || !sel.removeAllRanges || !sel.addRange) return false;
    const r = document.createRange();
    if (!r.selectNodeContents) return false;
    r.selectNodeContents(input);
    sel.removeAllRanges();
    sel.addRange(r);
    return !!document.execCommand('insertText', false, String(finalText == null ? '' : finalText));
  } catch (e) { return false; }
}

/* ==========================================================================
 * 1.5.17：AI 评论回写「重复 2 条 / 人工无法修改 / 发出去却只有 1 条」的根因
 *
 * X 回复框是 Lexical 一类的受控编辑器：execCommand('insertText') 会被浏览器
 * 原生写进 DOM、又被编辑器 state 记一次，DOM 里同一句就出现两遍；发送时 X
 * 读自己的 state（1 份），于是「界面 2 条、发出去 1 条」，而 DOM 与 state
 * 失步后用户打字会被 state 覆盖回来，看起来就是「人工无法修改」。
 *
 * T 按钮的 applyQuickPromo() 从 1.4.11 起就有「写后严格校验 + 恢复原文」，
 * 但 AI 候选走的 writeIntoReply() 只看 execCommand 返回值，从不核对最终文本，
 * 所以会静默报成功、把两份文本和不可编辑状态留在框里。本版把两条路径对齐，
 * 并优先走「粘贴」通道：X 对 paste 一律自己接管、只更新一次 state，DOM 由它
 * 渲染，天然不会出现两份，也不会让编辑器失步。
 * ========================================================================== */

/* 只派发一次合成 paste；是否生效由调用方读 DOM 校验，绝不与 execCommand 叠加。
 * handled = X 接管了事件（preventDefault），此时再插一次文本就是双写源头。 */
function replyPasteReplace(input, finalText) {
  const none = { dispatched: false, handled: false };
  try {
    if (!input || typeof DataTransfer === 'undefined' ||
        typeof ClipboardEvent === 'undefined' || !input.dispatchEvent) return none;
    if (typeof document === 'undefined' || typeof document.createRange !== 'function' ||
        typeof window === 'undefined' || typeof window.getSelection !== 'function') return none;
    if (input.focus) input.focus();
    const sel = window.getSelection();
    if (!sel || !sel.removeAllRanges || !sel.addRange) return none;
    const r = document.createRange();
    if (!r.selectNodeContents) return none;
    r.selectNodeContents(input);       // 先全选：粘贴才会替换整段，而不是插在光标处
    sel.removeAllRanges();
    sel.addRange(r);
    const dt = new DataTransfer();
    dt.setData('text/plain', String(finalText == null ? '' : finalText));
    const ev = new ClipboardEvent('paste', {
      clipboardData: dt, bubbles: true, cancelable: true
    });
    input.dispatchEvent(ev);
    return { dispatched: true, handled: !!ev.defaultPrevented };
  } catch (e) { return none; }
}

/* AI 候选回写的唯一写入口：写入 → 写后严格校验 → 异常只恢复一次，绝不重试。
 * 校验用「去空白后的完整字符序列」，多一份 / 少半句 / 被追加都会判失败。 */
function replyWriteVerified(input, finalText, original) {
  const want = normReplyText(finalText);
  const orig = normReplyText(original);
  const read = () => normReplyText(nodeText(input).trim());
  const restore = () => {
    // 原文为空也要写一次空文本把框清空，否则双写留下的两份文本会一直挂在页面上
    if (read() === orig) return;
    rewriteReplyOnce(input, original);
    input.__wbxWriteDirty = read() !== orig;   // 恢复也没成功：提示用户刷新回复框
  };

  // 通道 1：X 自己的粘贴处理（只更新一次 state，DOM 一份且保持可编辑）
  const paste = replyPasteReplace(input, finalText);
  if (paste.handled) {
    if (read() === want) { collapseReplySelection(); return true; }
    /* React 可能在微任务里才把 state 渲染进 DOM。此时绝不再叠一次
     * execCommand（那正是双写来源）：给一帧时间只读校验，不对就恢复原文。 */
    if (typeof setTimeout === 'function') {
      setTimeout(() => {
        if (read() !== want) restore();
        collapseReplySelection();
      }, 120);
    }
    return true;
  }

  // 通道 2：浏览器原生一次全量替换（旧版 X / 非受控编辑器 / 测试桩）
  const ok = rewriteReplyOnce(input, finalText);
  const good = !!(ok && read() === want);
  if (!good) restore();
  collapseReplySelection();
  return good;
}

/* 富文本保护：正文里有 @ 提及、emoji 图片、链接卡片、配图时，全量纯文本重写
 * 会把它们丢掉。这种时候一律降级为「只复制推广句，用户自己粘贴」。 */
function replyHasRichContent(input) {
  try {
    if (!input || typeof input.querySelectorAll !== 'function') return false;
    const sel = 'img, a[role="link"], [contenteditable="false"], [data-testid="emoji"], [data-testid^="tweetPhoto"]';
    return input.querySelectorAll(sel).length > 0;
  } catch (e) { return false; }
}

/* X 会把 \n 变成 <br> / 新段落，而 replyPlainText 跳过 <br>，所以比较时
 * 统一去掉所有空白，只校验「内容字符序列」是否一字不差。 */
function normReplyText(s) {
  return String(s == null ? '' : s).replace(/\s+/g, '');
}

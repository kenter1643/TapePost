function makeCommentEl(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/* 1.4.5：两条生成路径（站内直连 / 手动读回回答）都汇到这里，
 * 所以推广尾巴只在这一处注入，不会出现漏加或重复加。
 * 只在用户显式勾选时生效；未加载 promo.js 时安静降级为原始候选。 */
function buildCommentTexts(comments, exclude) {
  const raw = (comments || []).map((c) => String(c == null ? '' : c));
  if (settings.promoEnabled !== true || typeof TapePromo === 'undefined') {
    return { texts: raw, lines: [], enabled: false };
  }
  const out = TapePromo.decorate(raw, {
    target: settings.promoTarget,
    custom: {
      tapeout: settings.promoCustomTapeOut || '',
      bem: settings.promoCustomBEM || ''
    },
    exclude: exclude || []
  });
  return { texts: out.texts, lines: out.lines, enabled: true };
}

function showCommentPicker(comments, statusId, card, btn, postText, mode, diag, exclude) {
  const old = document.getElementById('wbx-comments');
  if (old && old.remove) old.remove();
  const panel = document.createElement('div');
  panel.id = 'wbx-comments';
  const promo = buildCommentTexts(comments, exclude);

  /* 1.5.15：后台回传的 provider 优先，没带就按 mode 推断。
   * DeepSeek 模式这里必须显示 DeepSeek，不能一律显示 Grok。 */
  const who = (diag && diag.provider) || aiProviderName(mode);
  const shortWho = aiShortName(mode);
  const apiAi = isApiAiMode(mode);
  const wantCount = Math.max(1, Math.min(10,
    parseInt((diag && diag.count) || commentCountNow(), 10) || 5));
  /* 1.5.54：AI 评论风格预设（默认 auto = 多风格混搭） */
  const curStyle = commentStyleNow();

  const head = makeCommentEl('div', 'wbx-c-head');
  head.appendChild(makeCommentEl('span', '', `${who} 生成的 ${comments.length} 条回复候选`));
  const close = makeCommentEl('button', 'wbx-c-close', '×');
  close.type = 'button';
  close.title = '关闭';
  close.addEventListener('click', () => { if (panel.remove) panel.remove(); });
  head.appendChild(close);
  panel.appendChild(head);
  /* 1.5.56：候选正文排最上面，设置/选择（风格、条数、提示、诊断、重新生成）统一收在最下面，方便看完候选直接点选 */
  const bottom = [];

  // 供应商徽标 + 候选条数下拉：改条数即存设置并重新生成一次
  const tools = makeCommentEl('div', 'wbx-c-tools');
  tools.appendChild(makeCommentEl('span', 'wbx-c-badge', who));
  tools.appendChild(makeCommentEl('span', 'wbx-c-spacer', ''));
  /* 1.5.54：回复风格下拉 —— 切换即保存并重新生成（借鉴 Refreshing 的预设切换体验） */
  const styleLabel = makeCommentEl('label', '', '回复风格');
  styleLabel.htmlFor = 'wbx-c-style-sel';
  const styleSel = document.createElement('select');
  styleSel.className = 'wbx-c-style';
  styleSel.id = 'wbx-c-style-sel';
  styleSel.title = '切换风格会立即按该风格重新生成一次；默认＝多种风格混搭';
  COMMENT_STYLE_OPTIONS.forEach((pair) => {
    const opt = document.createElement('option');
    opt.value = pair[0];
    opt.textContent = pair[1];
    if (pair[0] === curStyle) opt.selected = true;
    styleSel.appendChild(opt);
  });
  styleSel.addEventListener('change', () => {
    const v = COMMENT_STYLE_OPTIONS.some((p) => p[0] === styleSel.value) ? styleSel.value : 'auto';
    settings.commentStyle = v;
    try { chrome.storage.sync.set({ commentStyle: v }, function () {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    }); } catch (e) { /* 存储不可用时本次仍生效 */ }
    if (panel.remove) panel.remove();
    const liveCard = (btn && btn.__wbxReply)
      ? resolveReplyContext(btn, btn.__wbxScope)
      : ((btn && btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card);
    showToast('已切换为「' + commentStyleLabel(v) + '」风格，正在重新生成…', 2600);
    return onAiComment(liveCard, btn);
  });
  tools.appendChild(styleLabel);
  tools.appendChild(styleSel);
  const cntLabel = makeCommentEl('label', '', '候选条数');
  cntLabel.htmlFor = 'wbx-c-count-sel';
  const cntSel = document.createElement('select');
  cntSel.className = 'wbx-c-count';
  cntSel.id = 'wbx-c-count-sel';
  cntSel.title = '改条数会立即重新生成一次（默认 5 条，最多 10 条）';
  for (let i = 1; i <= 10; i++) {
    const opt = document.createElement('option');
    opt.value = String(i);
    opt.textContent = i + ' 条';
    if (i === wantCount) opt.selected = true;
    cntSel.appendChild(opt);
  }
  cntSel.addEventListener('change', () => {
    const n = Math.max(1, Math.min(10, parseInt(cntSel.value, 10) || 5));
    settings.commentCount = n;
    try { chrome.storage.sync.set({ commentCount: n }, function () {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    }); } catch (e) { /* 存储不可用时本次仍生效 */ }
    if (panel.remove) panel.remove();
    const liveCard = (btn && btn.__wbxReply)
      ? resolveReplyContext(btn, btn.__wbxScope)
      : ((btn && btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card);
    showToast('已设为 ' + n + ' 条，正在重新生成…', 2600);
    return onAiComment(liveCard, btn);
  });
  tools.appendChild(cntLabel);
  tools.appendChild(cntSel);
  bottom.push(tools);

  bottom.push(makeCommentEl('div', 'wbx-c-tip', (curStyle !== 'auto'
    ? '当前风格：' + commentStyleLabel(curStyle) + '（下方「回复风格」可随时切换）。'
    : '') + (promo.enabled
    ? '选一条写入回复框；末尾已随机附一句 TapeOut / $BEM 介绍，可点「🎲 换一批」更换。'
    : '选一条写入回复框，由你手动发送。')));
  // 1.3.2：把「是否真的触发 Grok / 读到回答」明确显示出来，不再静默兜底
  if (diag && mode === 'page') {
    const bits = [diag.hasAnswer === false ? '⚠️ 未确认读到 ' + shortWho + ' 回答，请核对' : '✅ 已确认读到 ' + shortWho + ' 回答'];
    if (diag.promptSent === false) bits.push('提示词可能未发出');
    if (diag.strict === false) bits.push('网页 ' + shortWho + ' 未按 JSON 输出，按原文解析');
    if (diag.stable) bits.push('等待状态 ' + diag.stable);
    bottom.push(makeCommentEl('div', 'wbx-c-diag', bits.join(' · ')));
  }

  /* 1.5.39 / V2.0：模式切换、上下文采集预览、检索来源、耗时 / Token、一键复制全部。
   * 只在后台回传了 V2 诊断时显示；关闭 V2 后候选面板与 1.5.38 完全一致。 */
  if (diag && diag.ctxEnabled) {
    const box = makeCommentEl('div', 'wbx-c-v2');
    const modes = makeCommentEl('div', 'wbx-c-modes');
    modes.appendChild(makeCommentEl('span', '', '工作模式'));
    const curMode = String(settings.ctxMode || 'fast');
    [['fast', '快速'], ['deep', '深度'], ['auto', '自动']].forEach((pair) => {
      const m = pair[0], label = pair[1];
      const b = makeCommentEl('button', 'wbx-c-mode' + (m === curMode ? ' on' : ''), label);
      b.type = 'button';
      b.title = m === 'fast' ? '不联网检索，优先速度与 Token 消耗（默认）'
        : m === 'deep' ? '提取关键词并联网检索背景资料，失败自动降级快速'
          : '按推文主题、时效性与事实核实需求自动选择，可随时手动覆盖';
      b.addEventListener('click', () => {
        settings.ctxMode = m;
        try {
          chrome.storage.sync.set({ ctxMode: m }, function () {
            void (chrome.runtime && chrome.runtime.lastError);
          });
        } catch (e) {}
        if (panel.remove) panel.remove();
        const liveCard = (btn && btn.__wbxReply)
          ? resolveReplyContext(btn, btn.__wbxScope)
          : ((btn && btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card);
        showToast('已切换为' + label + '模式，正在重新生成…', 2600);
        return onAiComment(liveCard, btn);
      });
      modes.appendChild(b);
    });
    const copyAll = makeCommentEl('button', 'wbx-c-copyall', '复制全部');
    copyAll.type = 'button';
    copyAll.addEventListener('click', async () => {
      const ok = await copyTextFallback(comments.join('\n\n'));
      copyAll.textContent = ok ? '已复制 ✓' : '复制失败';
      setTimeout(() => { copyAll.textContent = '复制全部'; }, 1500);
    });
    modes.appendChild(copyAll);
    box.appendChild(modes);

    const d = diag.ctxDigest || {};
    const cap = [
      '本次：' + (diag.ctxMode === 'deep' ? '深度模式' : '快速模式'),
      '评论 ' + (d.comments || 0) + ' 条',
      '作者回复 ' + (d.authorReplies || 0) + ' 条',
      '过滤 ' + (d.dropped || 0) + ' 条'
    ];
    if (d.author) cap.push('作者 ' + d.author);
    if (d.hasBio) cap.push('简介 ✓');
    if (d.hasQuoted) cap.push('引用 ✓');
    if (d.thread) cap.push('长帖 ' + d.thread);
    if (d.media) cap.push('媒体 ' + d.media);
    box.appendChild(makeCommentEl('div', 'wbx-c-digest', cap.join(' · ')));
    /* 1.5.39：可折叠的「上下文采集结果预览」，逐项展示本次真正用于生成的公开文本。
     * 全部用 textContent 渲染，绝不把不可信页面文本拼进 innerHTML。 */
    const pv = diag.ctxPreview || null;
    if (pv) {
      const pvDetails = document.createElement('details');
      pvDetails.className = 'wbx-c-preview';
      pvDetails.appendChild(makeCommentEl('summary', '', '查看本次采集的上下文（本机，未上传）'));
      const pvBody = makeCommentEl('div', 'wbx-c-preview-body');
      const pvRow = (label, value) => {
        if (!value) return;
        pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-row', label + '：' + value));
      };
      pvRow('原推文', pv.post);
      pvRow('作者', pv.author && ((pv.author.name || '') +
        (pv.author.handle ? ' @' + pv.author.handle : '')));
      pvRow('简介', pv.author && pv.author.bio);
      pvRow('当前查看的评论', pv.targetComment);
      if (pv.comments && pv.comments.length) {
        pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-title',
          '评论区有效内容（前 ' + pv.comments.length + ' 条，已过滤与排序）'));
        pv.comments.forEach((c, i) => {
          if (!c) return;
          const who = c.handle ? '@' + c.handle : (c.author || '未知用户');
          pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-row',
            '[' + (i + 1) + '] ' + who + (c.isAuthor ? ' [原作者回复]' : '') +
            '（赞 ' + (Number(c.likes) || 0) + ' / 回复 ' + (Number(c.replies) || 0) + '）：' + (c.text || '')));
        });
      }
      if (pv.authorReplies && pv.authorReplies.length) {
        pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-title', '作者在本页的可见回复'));
        pv.authorReplies.forEach((c) => {
          if (c) pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-row', '· ' + (c.text || '')));
        });
      }
      (pv.thread || []).forEach((t, i) => pvRow('长帖 ' + (i + 1), t));
      (pv.media || []).forEach((m, i) => pvRow('媒体 ' + (i + 1), m));
      pvRow('引用推文', pv.quotedPost);
      if (!pvBody.childNodes.length) pvBody.appendChild(makeCommentEl('div', 'wbx-c-pv-row', '本次未采集到额外上下文'));
      pvDetails.appendChild(pvBody);
      box.appendChild(pvDetails);
    }
    if (diag.ctxDegraded) {
      box.appendChild(makeCommentEl('div', 'wbx-c-warn', '⚠ ' + diag.ctxDegradeReason));
    }
    const usage = diag.tokenUsage || null;
    const tokens = usage
      ? (usage.total_tokens || usage.totalTokens ||
        ((Number(usage.prompt_tokens) || 0) + (Number(usage.completion_tokens) || 0)) || '—')
      : '接口未提供';
    const meta = [
      '耗时 ' + ((Number(diag.latencyMs) || 0) / 1000).toFixed(1) + ' 秒',
      '上下文准备 ' + (Number(diag.ctxPrepareMs) || 0) + ' ms',
      'Token ' + tokens
    ];
    if (diag.ctxSearch) meta.push('检索 ' + (diag.ctxSearch.count || 0) + ' 条 / ' + diag.ctxSearch.provider);
    box.appendChild(makeCommentEl('div', 'wbx-c-meta', meta.join(' · ')));

    if (diag.ctxSources && diag.ctxSources.length) {
      const det = document.createElement('details');
      det.appendChild(makeCommentEl('summary', '',
        '深度模式检索来源（' + diag.ctxSources.length + ' 条，均未核实）'));
      const ul = makeCommentEl('ul', 'wbx-c-sources');
      diag.ctxSources.forEach((s) => {
        const li = document.createElement('li');
        if (s.url) {
          const a = document.createElement('a');
          a.href = s.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.textContent = s.title || s.url;
          li.appendChild(a);
        } else li.textContent = s.title || '';
        if (s.snippet) li.appendChild(makeCommentEl('span', '', ' — ' + s.snippet));
        ul.appendChild(li);
      });
      det.appendChild(ul);
      box.appendChild(det);
    }
    bottom.push(box);
  }

  // 1.5.55：每条候选独占一行，方便从上到下逐条点选
  const grid = makeCommentEl('div', 'wbx-c-grid');
  promo.texts.forEach((c, i) => {
    const item = makeCommentEl('div', 'wbx-c-item');
    item.appendChild(makeCommentEl('div', 'wbx-c-label', '候选 ' + (i + 1)));
    const textEl = makeCommentEl('div', 'wbx-c-text', c);
    textEl.title = String(c);
    item.appendChild(textEl);
    const actions = makeCommentEl('div', 'wbx-c-actions');

    const use = makeCommentEl('button', 'wbx-c-use', '写入回复框');
    use.type = 'button';
    use.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 1.5.17：连点只处理一次，避免同一条候选被写进去两遍
      if (use.__wbxBusy) return;
      use.__wbxBusy = true;
      // 1.3.1 主路径：直接写进按钮旁边那个回复框，不再另开 intent 页面
      const wrote = applyCommentToReply(c, btn);
      if (wrote) {
        // 1.5.26：写入成功即计一条评论（辅助动作口径），最终发送仍由用户点「回复」
        try { if (typeof growthPing === 'function') growthPing('comment', c, growthAuthorByStatus[statusId] || '', statusId); } catch (e) {} // 1.5.26 / 1.5.28 作者归属
        showToast('已写入回复框，可继续手动修改，再点「回复」。', 3500);
        copyTextFallback(c);
        if (panel.remove) panel.remove();
        return;
      }
      /* 1.5.17：X 编辑器写入异常时已经恢复原文，绝不另开 intent 窗口，
       * 只复制候选并明确提示手动粘贴 —— 回复框始终可编辑、不留重复文本。 */
      if (btn && btn.__wbxRecovered) {
        copyTextFallback(c);
        showToast(btn.__wbxWriteDirty
          ? 'X 编辑器写入异常，请点一下回复框或刷新 X 页面；候选已复制，请手动粘贴。'
          : 'X 编辑器拒绝了自动写入，原文已恢复；候选已复制，请手动粘贴后再发送。', 7000);
        use.__wbxBusy = false;
        return;
      }
      use.__wbxBusy = false;
      // 兜底：X 改版导致找不到回复框 / 写入被拒时，退回官方 intent 预填
      const domain = settings.xDomain === 'twitter.com' ? 'twitter.com' : 'x.com';
      const params = new URLSearchParams();
      params.set('text', c);
      if (statusId) params.set('in_reply_to', statusId);
      const url = 'https://' + domain + '/intent/tweet?' + params.toString();
      // window.open 必须放在任何 await 之前：否则用户手势丢失，弹窗会被 Chrome 拦掉
      const win = window.open(url, '_blank', 'noopener,noreferrer');
      if (win) { try { if (typeof growthPing === 'function') growthPing('comment', c, growthAuthorByStatus[statusId] || '', statusId); } catch (e) {} } // 1.5.26：intent 兜底也计一条
      if (!win) {
        showNotice('发布页被拦截', '文字可手动复制。', '请允许本站弹出窗口；候选卡片里的文字可直接复制。');
      }
      copyTextFallback(c).then((ok) => {
        showNotice('已改用 X 预填页', ok ? '文字已复制，确认后手动发送。' : '请在候选卡片里复制文字。',
          statusId ? '没能写入当前回复框，已改用 X 官方预填页。'
                   : '没取到本条推文 ID，已打开新发推框；要回复请粘到该推文的回复框。');
      });
    });
    actions.appendChild(use);

    const copy = makeCommentEl('button', 'wbx-c-copy', '复制');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      const ok = await copyTextFallback(c);
      copy.textContent = ok ? '已复制 ✓' : '复制失败';
      setTimeout(() => { copy.textContent = '复制'; }, 1500);
    });
    actions.appendChild(copy);
    item.appendChild(actions);
    grid.appendChild(item);
  });
  panel.appendChild(grid);
  // 设置、提示、诊断等统一排在候选下方
  bottom.forEach((n) => panel.appendChild(n));

  const foot = makeCommentEl('div', 'wbx-c-foot');
  const again = makeCommentEl('button', '', '🔄 重新生成');
  again.type = 'button';
  again.addEventListener('click', () => {
    if (panel.remove) panel.remove();
    const liveCard = (btn && btn.__wbxReply)
      ? resolveReplyContext(btn, btn.__wbxScope)
      : ((btn && btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card);
    return onAiComment(liveCard, btn);
  });
  const dismiss = makeCommentEl('button', '', '关闭');
  dismiss.type = 'button';
  dismiss.addEventListener('click', () => { if (panel.remove) panel.remove(); });
  foot.appendChild(again);
  if (promo.enabled) {
    const reroll = makeCommentEl('button', '', '🎲 换一批');
    reroll.type = 'button';
    reroll.title = '不重新生成评论，只换末尾的推广句';
    reroll.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (panel.remove) panel.remove();
      showCommentPicker(comments, statusId, card, btn, postText, mode, diag, promo.lines);
    });
    foot.appendChild(reroll);
  }
  foot.appendChild(dismiss);
  panel.appendChild(foot);

  // 非 API 模式的手动兜底：复制提示词自己粘进 Grok 发送 → 读回回答再解析
  const manual = makeCommentEl('div', 'wbx-c-manual');
  // 1.5.15：DeepSeek / xAI API 模式用不到 X 网页 Grok 标签，这块整个藏起来，
  // 免得面板里出现「读取 Grok 回答」这种和当前供应商矛盾的入口。
  manual.style.display = apiAi ? 'none' : '';
  const prep = makeCommentEl('button', '', '📋 复制提示词（手动）');
  prep.type = 'button';
  prep.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    showAiBusy('正在把提示词填进 ' + shortWho);
    try {
      const r = await bgSend({
        type: 'GROK_PAGE_PREPARE',
        payload: { kind: 'comments', text: postText || '' }
      });
      if (!r || !r.ok) throw new Error((r && r.error) || '后台没有返回提示词');
      const ok = await copyTextFallback(r.prompt || '');
      showToast(ok
        ? '已复制提示词并填进 ' + shortWho + ' 输入框：请到 ' + shortWho + ' 里按发送，回答出来后点「读取 ' + shortWho + ' 回答」。'
        : '提示词已填进 ' + shortWho + ' 输入框（剪贴板被拒绝），请手动发送后点「读取 ' + shortWho + ' 回答」。', 9000);
    } catch (err) {
      showToast('准备提示词失败：' + String(err && err.message || err) +
        '。请确认已登录 x.com 且 ' + shortWho + ' 可用，或在设置里点「打开 Grok 页面」。', 10000);
    } finally {
      hideAiBusy();
    }
  });
  const read = makeCommentEl('button', '', '📥 读取 ' + shortWho + ' 回答');
  read.type = 'button';
  read.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    showAiBusy('正在读取 ' + shortWho + ' 回答');
    try {
      const r = await bgSend({
        type: 'GROK_PAGE_READ',
        payload: { kind: 'comments', text: postText || '' }
      });
      if (!r || !r.ok) throw new Error((r && r.error) || '后台没有返回');
      if (!r.comments || !r.comments.length) throw new Error('还没读到可用候选：请等 ' + shortWho + ' 回答完整生成，或让它重新按 JSON 输出后再点。');
      if (panel.remove) panel.remove();
      showCommentPicker(r.comments, statusId, card, btn, postText, r.mode,
        Object.assign({ strict: r.strict }, r.diagnostics || {}));
      showToast(r.strict === false
        ? '已读回回答，但网页 ' + shortWho + ' 没严格按 JSON 输出，以下按原文解析，请自行核对。'
        : '已从 X 站内 ' + shortWho + ' 读回回答，选一条即可回复。', 8000);
    } catch (err) {
      showToast('读取失败：' + String(err && err.message || err) +
        '。请确认 ' + shortWho + ' 回答已生成完毕、X 标签仍打开。', 10000);
    } finally {
      hideAiBusy();
    }
  });
  manual.appendChild(prep);
  manual.appendChild(read);
  panel.appendChild(manual);
  document.body.appendChild(panel);
  placeCommentPanel(panel, btn, card);
}

/* 1.5.55：候选面板贴着回复输入框正下方弹出（宽度对齐输入框、一行一条候选），
 * 窗口缩放 / 页面滚动时重算位置；算不到位置时退回 CSS 的右下角兜底。 */
function commentPanelAnchor(btn, card) {
  const cands = [btn && btn.__wbxInput,
    btn && btn.closest && btn.closest('[data-testid="inlineReplyComposer"],[role="dialog"]'),
    card];
  for (const el of cands) {
    if (el && typeof el.getBoundingClientRect === 'function') {
      const r = el.getBoundingClientRect();
      if (r && (r.width > 0 || r.height > 0)) return r;
    }
  }
  return null;
}

function placeCommentPanel(panel, btn, card) {
  if (!panel || !panel.style) return;
  const place = () => {
    const r = commentPanelAnchor(btn, card);
    if (!r) return;
    const vw = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 1024;
    const vh = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || 768;
    const gap = 8, edge = 10;
    const width = Math.max(300, Math.min(Math.max(r.width, 300), vw - edge * 2));
    const left = Math.min(Math.max(r.left, edge), Math.max(edge, vw - width - edge));
    const top = Math.min(Math.max(r.bottom + gap, edge), Math.max(edge, vh - 180));
    panel.style.position = 'fixed';
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
    panel.style.right = 'auto';
    panel.style.bottom = 'auto';
    panel.style.width = width + 'px';
    panel.style.maxHeight = Math.max(180, vh - top - edge) + 'px';
  };
  place();
  const onWin = () => place();
  try { window.addEventListener('resize', onWin); } catch (e) {}
  try { window.addEventListener('scroll', onWin, true); } catch (e) {}
  const prevRemove = panel.remove;
  panel.remove = function () {
    try { window.removeEventListener('resize', onWin); } catch (e) {}
    try { window.removeEventListener('scroll', onWin, true); } catch (e) {}
    return prevRemove ? prevRemove.apply(panel, arguments) : undefined;
  };
}

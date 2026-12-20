/* 1.3.2：等待浮层 —— 点击即出现，结果回来 / 报错后才关闭。
 * 网页版 Grok 会先输出思考过程，经常十几秒无反馈，之前只有一个 6 秒 toast，
 * 用户根本看不出「到底有没有在跑」。 */
let aiBusyTimer = null;
let aiBusyOverride = '';

function hideAiBusy() {
  aiBusyOverride = '';
  if (aiBusyTimer) { try { clearInterval(aiBusyTimer); } catch (e) {} aiBusyTimer = null; }
  const n = document.getElementById('wbx-ai-busy');
  if (n && n.remove) n.remove();
}
/* 1.5.39：把「正在采集推文 / 分析评论区 / 检索资料」这些阶段压过默认计时文案。 */
function setAiBusyStage(s) { aiBusyOverride = String(s || ''); }

function showAiBusy(label, provider, count) {
  hideAiBusy();
  /* 1.5.15：供应商名与条数都按真实模式显示。选了 DeepSeek 就全程写 DeepSeek，
   * 不再出现「正在连接 X 站内 Grok…」这种误导文案。 */
  const who = provider || aiShortName(aiModeNow());
  const n = Math.max(1, Math.min(10, parseInt(count, 10) || commentCountNow()));
  const box = document.createElement('div');
  box.id = 'wbx-ai-busy';
  box.appendChild(makeCommentEl('div', 'wbx-busy-spin'));
  box.appendChild(makeCommentEl('div', 'wbx-busy-title', label || (who + ' 正在生成 ' + n + ' 条回复候选')));
  const stage = makeCommentEl('div', 'wbx-busy-stage', '正在连接 ' + who + '…');
  const time = makeCommentEl('div', 'wbx-busy-time', '已等待 0.0 秒');
  box.appendChild(stage);
  box.appendChild(time);
  box.appendChild(makeCommentEl('div', 'wbx-busy-hint',
    settings.grokFastMode === false ? '完整模式，最长约 90 秒。' : '快速模式：不思考、通常 5~15 秒，最长约 30 秒。'));
  const cancel = makeCommentEl('button', 'wbx-busy-cancel', '关闭等待提示');
  cancel.type = 'button';
  cancel.title = '只F提示，不中断后台生成';
  cancel.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    hideAiBusy();
    showToast('已关闭提示，后台仍在生成。', 3500);
  });
  box.appendChild(cancel);
  document.body.appendChild(box);

  const t0 = Date.now();
  const fast = settings.grokFastMode !== false;
  const stages = fast ? [
    [0, '正在连接 ' + who + '…'],
    [1500, '提示词已发出，等待 ' + who + ' 回答…'],
    [4000, who + ' 正在写 ' + n + ' 条短评…'],
    [12000, '还在等 ' + who + ' 收尾…'],
    [24000, '接近超时，可关闭提示改用手动模式。']
  ] : [
    [0, '正在连接 ' + who + '…'],
    [2500, '提示词已写入，等待 ' + who + ' 开始回答…'],
    [8000, who + ' 正在生成 ' + n + ' 条候选…'],
    [22000, '还在等 ' + who + ' 输出，请稍候…'],
    [45000, '接近超时，可关闭提示改用手动模式。']
  ];
  aiBusyTimer = setInterval(() => {
    if (document.getElementById && document.getElementById('wbx-ai-busy') !== box) {
      hideAiBusy();
      return;
    }
    const sec = (Date.now() - t0) / 1000;
    time.textContent = '已等待 ' + sec.toFixed(1) + ' 秒';
    let s = stages[0][1];
    for (const st of stages) if (sec * 1000 >= st[0]) s = st[1];
    stage.textContent = aiBusyOverride || s;
  }, 400);
  return box;
}

/* ==================================================================
 * 1.5.39 / V2.0 功能集：向 context-capture.js 请求本机上下文
 * ------------------------------------------------------------------
 * 同一 isolated world 有同步采集函数时直接调用（最快）；否则派发自定义事件
 * 并等 TAPEOUT_CTX_RESULT。超时 / 异常 / 采集脚本未注入一律返回 null，
 * 由后台降级为纯 {POST}，绝不阻塞或报错。
 * ================================================================== */
function requestPageContext(statusId, url, targetText, timeoutMs) {
  return new Promise((resolve) => {
    const id = 'ctx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
    let done = false, timer = 0;
    const finish = (ctx) => {
      if (done) return;
      done = true;
      try { clearTimeout(timer); } catch (e) {}
      try { window.removeEventListener('TAPEOUT_CTX_RESULT', onResult); } catch (e) {}
      resolve(ctx || null);
    };
    const onResult = (e) => {
      const d = e && e.detail;
      if (!d || d.requestId !== id) return;
      finish(d.ctx);
    };
    try { window.addEventListener('TAPEOUT_CTX_RESULT', onResult); }
    catch (e) { resolve(null); return; }
    timer = setTimeout(() => finish(null), Math.max(200, Math.min(5000, parseInt(timeoutMs, 10) || 900)));
    try {
      if (typeof window.__tapeCtxCollect === 'function') {
        finish(window.__tapeCtxCollect({ requestId: id, statusId: statusId, url: url, targetText: targetText }));
        return;
      }
      window.dispatchEvent(new CustomEvent('TAPEOUT_CTX_REQUEST', {
        detail: { requestId: id, statusId: statusId, url: url, targetText: targetText }
      }));
    } catch (e) { finish(null); }
  });
}

function contextTargetText(card, fallback) {
  try {
    if (!card || !card.querySelector) return '';
    const n = card.querySelector('[data-testid="tweetText"]');
    const t = sanitizePostText(n ? (n.innerText || n.textContent || '') : '');
    if (t && t !== fallback) return t.slice(0, 600);
  } catch (e) {}
  return '';
}

async function onAiComment(card, btn) {
  if (!SITE || SITE.id !== 'x') return;
  if (isStaleContext()) { return; }  // 1.5.11：自动恢复条接管
  // 1.5.15：本次生成用哪家、要几条，等待浮层与结果面板都从这里取
  const aiMode = aiModeNow();
  const who = aiShortName(aiMode);
  const apiAi = isApiAiMode(aiMode);
  const wantCount = commentCountNow();
  const scope = (btn && btn.__wbxScope) || null;
  let text = '';
  // 1.3.4：优先用 X 官方 tweetText 节点，避开回复框工具栏与插件按钮
  try { text = replyTweetText(scope, card); } catch (e) {}
  if (!text) { try { if (card) text = resolvePost(card).text || ''; } catch (e) {} }
  if (!text && scope) text = contextTextFromScope(scope);
  text = sanitizePostText(text);
  if (!text) {
    showNotice('没读到推文正文', '已取消生成，请刷新 X 页面重试。',
      '可能只剩插件按钮文字、纯图推文，或 X 页面结构改版。为避免把界面文字发给 ' + who + '，本次已取消。');
    return;
  }
  const statusId = extractXStatusId(card) || extractXStatusIdFromScope(scope);
  try { if (statusId) growthAuthorByStatus[statusId] = extractXStatusAuthor(card, scope); } catch (e) {} // 1.5.28
  let permalink = '';
  try { permalink = card ? extractPermalink(card) : ''; } catch (e) {}
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 生成中'; }
  showAiBusy(who + ' 正在生成 ' + wantCount + ' 条回复候选', who, wantCount);
  /* 1.5.39：先在本机采集评论区 / 作者 / 引用 / 长帖 / 媒体，失败即降级。 */
  let pageCtx = null;
  if (settings.ctxEnabled !== false) {
    setAiBusyStage('正在采集推文与评论区…');
    pageCtx = await requestPageContext(statusId, permalink,
      contextTargetText(card, text), settings.ctxCaptureTimeoutMs);
    setAiBusyStage(pageCtx && pageCtx.ok
      ? '正在分析评论区与作者信息…'
      : '上下文没采到，已自动降级为纯推文正文…');
  }
  try {
    setAiBusyStage('正在检索资料 / 生成 ' + wantCount + ' 条评论（深度模式可能多等几秒）…');
    const resp = await bgSend({
      type: 'GROK_COMMENTS',
      payload: { text, statusId, url: permalink, count: wantCount, context: pageCtx }
    });
    if (resp && resp.prepared) {
      showNotice('提示词已填好', '请到 Grok 里手动发送，再点「读取 Grok 回答」。',
        '当前设为「不自动发送」。回答出现后，用候选面板的「读取 Grok 回答」收回来。');
      return;
    }
    if (!resp || !resp.ok) {
      const rawErr = String((resp && resp.error) || '后台没有响应');
      // 1.4.15：回答解析类失败刷新页面没用，别一律让用户去刷新/查签名
      const parseIssue = /思考|没解析|没返回可用评论|被截断|最终回答帧|回答帧/.test(rawErr);
      const tip = apiAi
        ? '建议：再点一次「AI 评论」；仍失败请到 AI 设置点「测试当前模式」看诊断，检查 Key / 接口地址 / 模型与额度，或换一条更短的推文重试。'
        : parseIssue
          ? '建议：再点一次「AI 评论」；仍失败可到 AI 设置关掉「AI 快速模式」重试，或用「复制提示词（手动）」兜底。'
          : '建议：刷新 X 页面 → 设置里「测试当前模式」看诊断；也可用「复制提示词（手动）」兜底。';
      showNotice('生成失败', briefError(rawErr) + '，点「详情」看原因。',
        rawErr + '\n\n' + tip);
      return;
    }
    showCommentPicker(resp.comments || [], statusId, card, btn, text, resp.mode,
      Object.assign({ strict: resp.strict, provider: resp.provider, count: resp.count }, resp.diagnostics || {}));
  } catch (e) {
    const rawErr = String((e && e.message) || e);
    showNotice('调用失败', briefError(rawErr) + '，点「详情」看原因。',
      rawErr + '\n\n建议：后台连接已自动重连，可再点一次；超时可用「复制提示词（手动）」兜底。');
  } finally {
    hideAiBusy();
    if (btn) { btn.disabled = false; btn.textContent = 'AI 评论'; }
  }
}

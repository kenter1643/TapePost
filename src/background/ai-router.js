async function handleGrokMessage(msg, sender) {
  const payload = msg.payload || {};
  if (typeof TapeAI === 'undefined') throw new Error('grok.js 未加载，请重新加载扩展。');
  const cfg = await getGrokConfig();
  // 1.4.0：消息来自已打开的 X 标签时，auto 优先走站内直连（无需外挂 Grok 标签）。
  // 只有 X 页面会发 GROK_COMMENTS / GROK_VERIFY，所以 URL 因权限读不到时仍按 X 标签处理。
  const senderUrl = (sender && (sender.url || (sender.tab && (sender.tab.url || sender.tab.pendingUrl)))) || '';
  const fromXTab = !!(sender && sender.tab && sender.tab.id != null &&
    (isXTabUrl(senderUrl) || !senderUrl));
  const tabId = sender && sender.tab ? sender.tab.id : null;
  const mode = TapeAI.pickGrokMode(cfg, { inXTab: fromXTab });
  const forceNative = String(cfg.grokMode || '').toLowerCase() === 'native';
  let actualMode = mode;

  // 1.3.3：一键修复「重新加载扩展后旧 X 标签脚本失效」。
  // 只刷新已打开的 /i/grok 页面（不关闭用户标签），再强制新开一个干净标签。
  if (msg.type === 'GROK_PAGE_RESET') {
    if (mode === 'native') {
      const t = await nativeTab(tabId);
      return {
        ok: t != null, mode: 'native', reloaded: 0,
        note: t != null
          ? '站内直连通道正常：当前 X 标签已就绪，不需要重建 Grok 标签。'
          : '没检测到可用的站内直连脚本。请在 chrome://extensions 重新加载扩展后刷新 X 页面；升级 MAIN world 脚本只刷新页面不够。'
      };
    }
    let tabs = [];
    try { tabs = (await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })) || []; }
    catch (e) { /* 无 tabs 权限时跳过刷新，直接走新建分支 */ }
    const grokTabs = tabs.filter((t) => /\/i\/grok(?:\/|\?|$)/.test(String(t.url || t.pendingUrl || '')));
    for (const t of grokTabs) await reloadTab(t.id);
    pageTabPromise = null;
    if (mode === 'api' || mode === 'deepseek') {
      return { ok: true, mode, reloaded: grokTabs.length,
        note: '当前是 ' + (mode === 'deepseek' ? 'DeepSeek' : 'xAI') +
          ' API 模式，用不到 X 站内 Grok 标签；已刷新旧的 Grok 页面。' };
    }
    const r = await callGrokPage('', cfg, 'ping');
    return {
      ok: true, mode: 'page', reloaded: grokTabs.length,
      url: r.url || '', hasInput: !!r.hasInput, createdTab: !!r.createdTab,
      note: '已刷新 ' + grokTabs.length + ' 个旧 Grok 标签，并' +
        (r.createdTab ? '新开' : '复用') + '一个可用标签。'
    };
  }

  if (msg.type === 'GROK_TEST') {
    const started = Date.now();
    // auto + 默认优先直连时，自检也要验证直连通道（弹窗没有 sender.tab，会去找已开的 X 标签）
    const wantNative = mode === 'native' ||
      (String(cfg.grokMode || 'auto').toLowerCase() === 'auto' &&
        cfg.grokPreferNative !== false && !String(cfg.grokApiKey || '').trim());
    let effectiveMode = mode;   // mode 已由 pickGrokMode 解析成 native / page / api
    if (wantNative) {
      // 检测但不发起真实提问：确认 X 会话 + 站内签名可用
      let r = null;
      try { r = await callGrokNative(tabId, { type: 'GROK_NATIVE_CHECK' }); } catch (e) {
        if (forceNative) throw new Error('站内直连自检失败：' + String(e && e.message || e));
      }
      if (r && r.ok) {
        return {
          ok: true, model: 'X 站内 Grok（直连）', protocol: 'native', mode: 'native',
          latencyMs: Date.now() - started,
          sample: (r.check && r.check.note) || '站内直连通道已就绪（会话与签名均可用）'
        };
      }
      if (!forceNative) effectiveMode = String(cfg.grokApiKey || '').trim() ? 'api' : 'page';
      else throw new Error('站内直连脚本没有响应：请在 chrome://extensions 重新加载扩展后刷新 X 页面；升级 MAIN world 脚本只刷新页面不够。');
    }
    if (effectiveMode === 'page') {
      // 页面模式不做真实提问，只验证能不能连上 x.com 里那个 Grok 页面
      const r = await callGrokPage('', cfg, 'ping');
      return {
        ok: true, model: 'x.com Grok（页面模式）', protocol: 'page', mode: 'page',
        latencyMs: Date.now() - started,
        sample: '已连接 ' + (r.url || 'X') + '｜输入框 ' + (r.hasInput ? '✅' : '❌') +
          '｜发送按钮 ' + (r.hasSend ? '✅' : '（输入内容后出现）') +
          (r.createdTab ? '｜本次新开了 Grok 标签' : '｜复用了现有标签')
      };
    }
    const r = await callGrok([
      { role: 'system', content: 'You are a test endpoint. Reply with exactly OK.' },
      { role: 'user', content: 'Reply with exactly: OK' }
    ], 16, cfg);
    return { ok: true, model: r.model, protocol: r.protocol, mode: effectiveMode,
      latencyMs: Date.now() - started, sample: r.text.slice(0, 60) };
  }

  if (msg.type === 'GROK_COMMENTS') {
    const count = cfg.commentCount;
    /* 1.5.54：AI 评论风格预设（默认 auto = 旧的多风格混搭，提示词逐字节不变） */
    const style = (TapeAI.normalizeCommentStyle ? TapeAI.normalizeCommentStyle(cfg.commentStyle) : 'auto');
    const styleName = (TapeAI.commentStyleInfo ? TapeAI.commentStyleInfo(style).name : '');
    const startedAt = Date.now();
    /* 1.5.39：先按工作模式准备上下文与检索。V2 关闭 / 模块缺失 / 采集失败时
     * prepareV2Context 返回 enabled:false，下面逐字节走 1.5.38 的旧链路。 */
    const v2 = await prepareV2Context(payload.context, cfg, payload.text || '');
    if (v2.enabled && v2.compact) {
      // 站内直连 / 网页 Grok 会拒答复杂格式指令，只把精简上下文追加到附加要求里
      cfg.pagePromptExtra = String(cfg.pagePromptExtra || '') + '\n\n' + v2.compact;
    }
    const apiMode = (mode === 'api' || mode === 'deepseek');
    const messages = (v2.enabled && apiMode)
      ? TapeAI.buildRichCommentMessages(payload.text || '', cfg.commentPrompt, count,
          v2.ctx, v2.ctxCfg, { modeNote: v2.modeNote, style: style })
      : TapeAI.buildCommentMessages(payload.text || '', cfg.commentPrompt, count, style);
    let nativeFailure = null;

    // 1.4.0 主路径：直接调 X 自带 Grok 接口，不依赖 /i/grok 标签与 DOM 文本读取
    if (mode === 'native') {
      try {
        // 1.4.18：站内直连改用 XVM 式极简提示词（推文原文 + 一句自然语言要求），
        // 不再叠加角色扮演 / system / 自相矛盾的 JSON+代码块双重约束，
        // 否则 X 自带 Grok persona 会回 "I can't follow that format or role"。
        const prompt = TapeAI.buildNativeCommentPrompt(payload.text || '', cfg.commentPrompt, cfg.pagePromptExtra, count, style);
        const fast = cfg.grokFastMode !== false;
        const r = await callGrokNative(tabId, {
          type: 'GROK_NATIVE_CALL', prompt, kind: 'comments', count: count,
          fast: fast, timeoutMs: fast ? 40000 : 90000
        });
        if (r && r.comments && r.comments.length) {
          return {
            ok: true, comments: r.comments.slice(0, count), model: 'X 站内 Grok（直连）', mode: 'native', strict: true,
            provider: aiProviderLabel('native'), count: count,
            style: style, styleName: styleName,
            raw: String(r.raw || '').slice(0, 1200),
            diagnostics: Object.assign({
              transport: '站内直连 · X 自带 Grok 接口',
              signature: r.via || '',
              endpoint: 'grok.x.com/2/grok/add_response.json',
              tabId: r.tabId || null
            }, v2Info(v2, startedAt, r))
          };
        }
        if (r) nativeFailure = '直连已返回但没解析出候选';
      } catch (e) {
        nativeFailure = String(e && e.message || e);
        if (forceNative) {
          var parseIssueForced = /思考|没解析|没返回可用评论|被截断|最终回答帧|回答帧/.test(nativeFailure);
          var refusedForced = /拒绝了提示词里的角色|不接受注入式指令|can't follow that format/i.test(nativeFailure);
          throw new Error('站内直连 Grok 生成失败：' + nativeFailure +
            (refusedForced
              ? '。这是提示词被 X 站内 Grok 拒答，1.4.18 已改为极简模板；请在 chrome://extensions 重新加载扩展后再试，也可用「复制提示词（手动）→ 读取 Grok 回答」兜底。'
              : parseIssueForced
                ? '。请再点一次「AI 评论」，或到 Grok 设置关掉「AI 快速模式」重试；也可用「复制提示词（手动）→ 读取 Grok 回答」兜底。'
                : '。请刷新 X 页面后重试；也可到 x.com/i/grok 发一条消息让扩展捕获有效签名，' +
                  '或点插件图标 → Grok 设置 → 「测试当前模式」看诊断。'));
        }
        console.log('[bg][grok] 站内直连失败，降级页面模式：' + nativeFailure);
      }
      actualMode = 'page';
    }

    let r;
    try { r = await runGrok(messages, commentMaxTokens(count), cfg, 'comments', payload.text || ''); }
    catch (e) {
      if (nativeFailure) {
        // 1.4.1：把直连的真实失败原因放在最前面，避免被页面模式的
        // 「提示词写入校验失败」盖住。1.4.14：不再建议切回已弃用的页面模式。
        // 1.4.15：失败分两类——签名/认证类才需要刷新页面找签名；
        // 回答解析类（思考布局、final 帧没到）刷新页面没用，给可操作的重试建议。
        var parseIssue = /思考|没解析|没返回可用评论|被截断|最终回答帧|回答帧/.test(nativeFailure);
        // 1.4.18：Grok 明确拒绝角色/格式时，重试与切快速模式都无用，要提示重载扩展
        var refusedIssue = /拒绝了提示词里的角色|不接受注入式指令|can't follow that format/i.test(nativeFailure);
        throw new Error('站内直连失败：' + nativeFailure.slice(0, 420) +
          (refusedIssue
            ? '。这是提示词被 X 站内 Grok 拒答（非签名问题），1.4.18 已改为 XVM 式极简模板；请在 chrome://extensions 重新加载扩展后再点一次「AI 评论」；临时可用「复制提示词（手动）→ 读取 Grok 回答」兜底。'
            : parseIssue
              ? '。这是回答解析阶段的问题，签名通常正常；请再点一次「AI 评论」，或到 Grok 设置关掉「AI 快速模式」重试；临时可用「复制提示词（手动）→ 读取 Grok 回答」兜底。'
              : '。签名不可用时请刷新 X 页面后重试；也可到 x.com/i/grok 发一条消息让扩展捕获有效签名，' +
                '或点插件图标 → Grok 设置 → 「测试当前模式」看诊断；临时可用「复制提示词（手动）→ 读取 Grok 回答」兜底。'));
      }
      throw e;
    }
    if (r.prepared) {
      return { ok: false, prepared: true, mode: 'page', prompt: r.prompt, count: count,
        provider: aiProviderLabel('page'), style: style, styleName: styleName,
        error: '已把提示词填进 X 的 Grok 输入框（当前设为「不自动发送」）。请到 Grok 里按发送，回答出来后点「读取 Grok 回答」。' };
    }
    const p = r.mode === 'page'
      ? parsePageText(r, 'comments', count)
      : { out: TapeAI.parseThreeComments(r.text, count), strict: true, text: r.text };
    const comments = (p.out || []).slice(0, count);
    if (!comments.length) {
      throw new Error('没从 ' + aiProviderLabel(r.mode) + ' 的回答里解析出可用评论（可能没按 JSON 输出，或回答被截断）。' +
        '请点「重新生成」；仍失败就用候选面板的「复制提示词（手动）」发送，再读回回答。' +
        (nativeFailure ? '（站内直连失败原因：' + nativeFailure.slice(0, 180) + '）' : '') +
        '读到的原文：' + String(p.text || r.text || '').slice(0, 200));
    }
    return {
      ok: true, comments, model: r.model, mode: r.mode, strict: p.strict,
      provider: aiProviderLabel(r.mode), count: count,
      style: style, styleName: styleName,
      raw: String(p.text || r.text || '').slice(0, 1200),
      diagnostics: Object.assign(pageDiagnostics(r),
        nativeFailure ? { nativeFallback: nativeFailure } : {},
        v2Info(v2, startedAt, r))
    };
  }

  if (msg.type === 'GROK_VERIFY') {
    // 本地清单结论永远先算出来；即使 Grok 不可用，面板也能给出可靠判定
    const local = TapeAI.matchOfficial(payload.url || '');
    let grok = null;
    let aiError = null;
    try {
      const messages = TapeAI.buildVerifyMessages(payload.url || '', cfg.verifyPrompt);
      if (mode === 'native') {
        try {
          const prompt = TapeAI.buildNativePrompt(messages, 'verify', cfg.pagePromptExtra);
          const nr = await callGrokNative(tabId, {
            type: 'GROK_NATIVE_CALL', prompt, kind: 'verify', timeoutMs: 90000
          });
          if (nr) {
            const v = TapeAI.parseVerdict(nr.raw || (nr.comments || []).join('\n'));
            if (v) { grok = v; grok.model = 'X 站内 Grok（直连）'; grok.strict = true; }
          }
        } catch (e) { aiError = String(e && e.message || e); }
        if (!grok) actualMode = 'page';
      }
      if (!grok) {
        const r = await runGrok(messages, 600, cfg, 'verify');
        if (r.prepared) throw new Error('当前设为「不自动发送」：请到 Grok 里手动发送，再点面板上的「读取 Grok 回答」。');
        const p = r.mode === 'page'
          ? parsePageText(r, 'verdict')
          : { out: TapeAI.parseVerdict(r.text), strict: true };
        grok = p.out;
        if (grok) { grok.model = r.model; grok.strict = p.strict; aiError = null; }
      }
    } catch (e) {
      aiError = String(e && e.message || e);
    }
    return { ok: local.status !== 'invalid', local: localOut(local), grok, aiError, mode: actualMode, source: TapeAI.SOURCE };
  }

  // 手动兜底：只把完整提示词填进 Grok（并回传给页面去复制），不发送
  if (msg.type === 'GROK_PAGE_PREPARE') {
    const kind = payload.kind === 'verify' ? 'verify' : 'comments';
    const prompt = kind === 'comments'
      ? TapeAI.buildPageCommentPrompt(payload.text || '', cfg.commentPrompt, cfg.pagePromptExtra, cfg.commentCount, cfg.commentStyle)
      : TapeAI.buildPagePrompt(messagesFor(kind, payload, cfg), cfg.pagePromptExtra);
    const r = await callGrokPage(prompt, cfg, 'prepare');
    return { ok: true, mode: 'page', prompt, count: cfg.commentCount,
      provider: aiProviderLabel('page'), style: cfg.commentStyle || 'auto',
      page: { url: r.url, hasSend: r.hasSend }, createdTab: r.createdTab };
  }

  // 手动兜底：用户已在 Grok 里发送并等回答出来，这里读回最后一条回答并解析
  if (msg.type === 'GROK_PAGE_READ') {
    const kind = payload.kind === 'verify' ? 'verify' : 'comments';
    const r = await callGrokPage('', cfg, 'read');
    const p = parsePageText(r, kind, cfg.commentCount);
    if (kind === 'verify') {
      const local = TapeAI.matchOfficial(payload.url || '');
      const grok = p.out;
      if (grok) { grok.model = 'x.com Grok（手动读取）'; grok.strict = p.strict; }
      return { ok: local.status !== 'invalid', local: localOut(local), grok, aiError: null,
        mode: 'page', strict: p.strict, raw: String(p.text || '').slice(0, 1200), source: TapeAI.SOURCE };
    }
    return { ok: true, comments: (p.out || []).slice(0, cfg.commentCount), mode: 'page', strict: p.strict,
      provider: aiProviderLabel('page'), count: cfg.commentCount,
      style: cfg.commentStyle || 'auto',
      raw: String(p.text || '').slice(0, 1200), diagnostics: pageDiagnostics(r) };
  }

  throw new Error('未知的 Grok 消息类型：' + msg.type);
}

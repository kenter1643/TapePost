let lastGrokError = null;

function storageGet(area, keys) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => {
      try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) {} // 1.5.29：同步读取，避免 Unchecked lastError
      if (!settled) { settled = true; resolve(v || {}); }
    };
    try {
      const r = chrome.storage[area].get(keys, done);
      // Chrome 95+ 同时支持 Promise 形式；两种环境都兼容
      if (r && typeof r.then === 'function') r.then(done).catch(() => done({}));
    } catch (e) { done({}); }
    setTimeout(() => done({}), 3000);
  });
}

const PAGE_CFG_KEYS = (typeof TapeAI !== 'undefined' && TapeAI.PAGE_MODE_DEFAULTS)
  ? Object.keys(TapeAI.PAGE_MODE_DEFAULTS) : [];

async function getGrokConfig() {
  const [secret, pref] = await Promise.all([
    storageGet('local', ['grokApiKey', 'grokBaseUrl', 'grokModel', 'grokProtocol', 'grokTemperature',
      'deepseekApiKey', 'deepseekBaseUrl', 'deepseekModel', 'deepseekTemperature', 'deepseekJsonMode',
      'ctxSearchApiKey']),
    storageGet('sync', ['commentPrompt', 'verifyPrompt', 'hotPrompt', 'commentCount', 'commentStyle',
      'ctxEnabled', 'ctxMode', 'ctxCommentLimit', 'ctxWeights', 'ctxMaxChars',
      'ctxIncludeStyles', 'ctxIncludeStrategy', 'ctxNativeCompact',
      'ctxCaptureTimeoutMs', 'ctxContextBudget', 'ctxSearch'].concat(PAGE_CFG_KEYS))
  ]);
  const page = {};
  PAGE_CFG_KEYS.forEach((k) => {
    const v = pref[k];
    page[k] = (v == null || v === '') ? TapeAI.PAGE_MODE_DEFAULTS[k] : v;
  });
  /* 1.4.1 双保险：老版本把「X 站内 Grok」存成显式 grokMode="page"，
   * 1.4.0 的 pickGrokMode 遇到非 auto 直接返回，新增的直连链路一次都没走过，
   * 用户一直卡在会报「提示词写入校验失败」的旧 DOM 页面模式上。
   * 只要用户没关掉「优先站内直连」且没填 API Key，就把 page 按 auto 的
   * 免 Key 语义处理（auto 在 X 标签里走直连、其它情况仍回退页面模式）。
   * 这是运行时归一化，不依赖 storage 迁移是否成功，重载后必定生效。 */
  if (String(page.grokMode || '').toLowerCase() === 'page' &&
      page.grokPreferNative !== false && !String(secret.grokApiKey || '').trim()) {
    page.grokMode = 'auto';
  }
  return Object.assign({}, GROK_DEFAULTS, DEEPSEEK_DEFAULTS, page, secret, {
    commentPrompt: pref.commentPrompt || '',
    verifyPrompt: pref.verifyPrompt || '',
    // 1.5.38：今日热点改写提示词（与评论 / 核验提示词一样可在 AI 设置里改）
    hotPrompt: pref.hotPrompt || '',
    // 1.5.15：候选条数是用户设置（默认 5、最多 10），三条生成链路统一读取
    commentCount: (typeof TapeAI !== 'undefined' && TapeAI.normalizeCommentCount)
      ? TapeAI.normalizeCommentCount(pref.commentCount, TapeAI.COMMENT_COUNT_DEFAULT || 5) : 5,
    // 1.5.54：AI 评论风格预设（默认 auto = 沿用旧的多风格混搭），前后都夹一次保证非法值回落 auto
    commentStyle: (typeof TapeAI !== 'undefined' && TapeAI.normalizeCommentStyle)
      ? TapeAI.normalizeCommentStyle(pref.commentStyle) : 'auto',
    // 1.5.3：只有显式选了 DeepSeek 模式才把供应商切过去；其它模式一律保持 xAI 口径，
    // 这样用户既有的 xAI Key / 网关设置与 1.5.2 的行为完全一致。
    aiProvider: String(page.grokMode || '').toLowerCase() === 'deepseek' ? 'deepseek' : 'xai',
    /* 1.5.39 / V2.0 功能集：上下文与策略配置。API Key 单独存 storage.local，
     * 不进 sync、不进日志、不回给页面诊断；V2 关闭时上层完全走旧链路。 */
    ctxEnabled: pref.ctxEnabled !== false,
    ctxConfig: ctxConfigOf(pref, secret)
  });
}

/* 把扁平的 storage 键归一化成 CtxCore 配置对象；没有 CtxCore 时返回原样，
 * 让 prepareV2Context 安静降级，绝不因为纯逻辑模块缺失而中断评论生成。 */
function ctxConfigOf(pref, secret) {
  const rawSearch = Object.assign({},
    (pref.ctxSearch && typeof pref.ctxSearch === 'object') ? pref.ctxSearch : {},
    { apiKey: String((secret && secret.ctxSearchApiKey) || '') });
  const raw = {
    enabled: pref.ctxEnabled !== false,
    mode: pref.ctxMode,
    commentLimit: pref.ctxCommentLimit,
    weights: pref.ctxWeights,
    maxChars: pref.ctxMaxChars,
    includeStyles: pref.ctxIncludeStyles,
    includeStrategy: pref.ctxIncludeStrategy,
    nativeCompact: pref.ctxNativeCompact,
    captureTimeoutMs: pref.ctxCaptureTimeoutMs,
    contextBudget: pref.ctxContextBudget,
    search: rawSearch
  };
  return (typeof CtxCore !== 'undefined' && CtxCore && CtxCore.normalizeConfig)
    ? CtxCore.normalizeConfig(raw) : raw;
}

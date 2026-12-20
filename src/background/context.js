/* =====================================================================
 * 1.5.39 / V2.0 功能集：生成前的上下文准备
 * ---------------------------------------------------------------------
 * - 只在用户点「AI 评论」时执行；上下文由 content.js 采集后随消息带来，
 *   后台不读页面、不主动向 X 发请求；
 * - Auto 模式按推文内容判定 fast / deep；深度模式检索失败一律降级 fast 并给原因；
 * - 检索用到的端点与 Key 只在这里使用，绝不进入 diagnostics 或后台日志。
 * ===================================================================== */
async function prepareV2Context(rawCtx, cfg, postText) {
  const Core = (typeof CtxCore !== 'undefined' && CtxCore) ? CtxCore : null;
  const off = {
    enabled: false, mode: 'fast', ctx: null, ctxCfg: null, digest: null,
    search: null, degradeReason: '', modeNote: '', compact: '', latencyMs: 0
  };
  if (!Core || !cfg || cfg.ctxEnabled === false || !cfg.ctxConfig) return off;
  const started = Date.now();
  let c;
  try { c = Core.normalizeConfig(cfg.ctxConfig); } catch (e) { return off; }
  const ctx = Object.assign({ post: String(postText || '') },
    (rawCtx && typeof rawCtx === 'object') ? rawCtx : {});
  if (!ctx.post) ctx.post = String(postText || '');

  const decision = Core.detectMode(ctx, c);
  let workMode = decision.mode;
  let degradeReason = '';
  let search = null;

  if (workMode === 'deep') {
    const SS = (typeof SearchService !== 'undefined' && SearchService) ? SearchService : null;
    if (!SS || c.search.provider === 'none') {
      workMode = 'fast';
      degradeReason = '深度模式需要联网检索，但尚未配置检索服务，已自动降级为快速模式';
    } else {
      const query = Core.buildQuery(ctx);
      const ds = cfg.aiProvider === 'deepseek';
      const ai = c.search.provider === 'aiBrowse' ? {
        aiEndpoint: ds ? deepseekEndpoint(cfg) : grokEndpoint(cfg),
        aiKey: ds ? String(cfg.deepseekApiKey || '') : String(cfg.grokApiKey || ''),
        aiModel: ds ? String(cfg.deepseekModel || '') : String(cfg.grokModel || '')
      } : {};
      let r = null;
      try { r = await SS.search(query, Object.assign({}, c.search, ai), {}); }
      catch (e) {
        r = { ok: false, provider: c.search.provider, items: [],
          error: String(e && e.message || e), note: '检索异常，已降级为快速模式' };
      }
      if (r && r.ok && r.items && r.items.length) {
        search = {
          provider: r.provider, items: r.items, note: r.note || '',
          latencyMs: r.latencyMs || 0, endpoint: r.endpoint || '', error: '',
          sources: SS.publicSources(r)
        };
        ctx.search = { provider: r.provider, items: r.items };
      } else {
        workMode = 'fast';
        degradeReason = (r && (r.note || r.error)) || '检索失败，已自动降级为快速模式';
        search = {
          provider: (r && r.provider) || c.search.provider, items: [], note: degradeReason,
          latencyMs: (r && r.latencyMs) || 0, endpoint: '',
          error: (r && r.error) || '', sources: []
        };
      }
    }
  }

  const modeNote = workMode === 'deep'
    ? '深度模式：已附检索背景线索（未经核实，只能作为待核实线索，不得写成确定事实）'
    : (degradeReason ? '快速模式（原选深度）：' + degradeReason : '快速模式：不联网检索，优先速度与 Token 消耗');

  let compact = '';
  try {
    compact = c.nativeCompact && typeof TapeAI.compactContextText === 'function'
      ? TapeAI.compactContextText(ctx, c) : '';
  } catch (e) {}
  let digest = null;
  try { digest = Core.captureDigest(ctx, c); } catch (e) {}

  return {
    enabled: true, mode: workMode, ctx: ctx, ctxCfg: c, digest: digest,
    search: search, degradeReason: degradeReason, modeNote: modeNote,
    compact: compact, latencyMs: Date.now() - started
  };
}

/* 采集结果预览：把「本次真正用于生成的上下文」按字段截断后回给候选面板，
 * 全部是页面自己已渲染的公开文本，不含 Key / 请求头 / 端点凭据；
 * 只做展示，不落盘、不上传。放在后台组装可保证预览与本次生成严格一致。 */
function ctxPreviewOf(ctx) {
  const C = (typeof CtxCore !== 'undefined' && CtxCore) ? CtxCore : null;
  if (!C || !ctx) return null;
  const cleaned = C.cleanComments(ctx.comments, { commentLimit: 8 });
  const one = (x) => ({
    author: C.text(x && x.author, 40), handle: C.text(x && x.handle, 20),
    text: C.text(x && x.text, 200), likes: Number(x && x.likes) || 0,
    replies: Number(x && x.replies) || 0, isAuthor: !!(x && x.isAuthor)
  });
  const a = (ctx.author && typeof ctx.author === 'object') ? ctx.author : {};
  return {
    post: C.text(ctx.post, 400),
    author: { name: C.text(a.name, 40), handle: C.text(a.handle, 20), bio: C.text(a.bio, 200) },
    comments: cleaned.items.map(one),
    authorReplies: cleaned.authorReplies.slice(0, 4).map(one),
    quotedPost: C.text(ctx.quotedPost, 300),
    thread: (Array.isArray(ctx.thread) ? ctx.thread.slice(0, 4) : [])
      .map((t) => C.text(typeof t === 'string' ? t : (t && t.text), 200)).filter(Boolean),
    media: (Array.isArray(ctx.media) ? ctx.media.slice(0, 4) : [])
      .map((m) => C.text(typeof m === 'string' ? m : (m && m.text), 160)).filter(Boolean),
    targetComment: C.text(ctx.targetComment, 200)
  };
}

/* 回给候选面板的诊断：只含模式、采集计数、采集预览、来源标题与 URL、耗时、
 * Token 用量，不含任何 Key、请求头或端点凭据。 */
function v2Info(v2, startedAt, r) {
  return {
    ctxEnabled: !!(v2 && v2.enabled),
    ctxMode: (v2 && v2.mode) || 'fast',
    ctxModeNote: (v2 && v2.modeNote) || '',
    ctxDegraded: !!(v2 && v2.degradeReason),
    ctxDegradeReason: (v2 && v2.degradeReason) || '',
    ctxDigest: (v2 && v2.digest) || null,
    ctxPreview: ctxPreviewOf(v2 && v2.ctx),
    ctxSearch: v2 && v2.search ? {
      provider: v2.search.provider, count: v2.search.items.length,
      note: v2.search.note, error: v2.search.error, latencyMs: v2.search.latencyMs
    } : null,
    ctxSources: (v2 && v2.search && v2.search.sources) || [],
    ctxPrepareMs: (v2 && v2.latencyMs) || 0,
    latencyMs: Date.now() - startedAt,
    tokenUsage: (r && r.usage) || null
  };
}

/* 设置页写配置：Key 只进 local，其余进 sync；失败也不抛到 UI 之外。 */
function ctxStoreSet(area, obj) {
  return new Promise(function (resolve) {
    try {
      chrome.storage[area].set(obj, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      });
    } catch (e) { resolve(false); }
  });
}

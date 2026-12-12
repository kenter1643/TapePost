/*
 * background.js — 后台服务 worker
 * 职责：
 *   1. 用 declarativeNetRequest 给各站图床注入对应站点 Referer
 *      （微博→weibo.com、知乎→zhihu.com、公众号→mp.weixin.qq.com、
 *       B站→t.bilibili.com、豆瓣→douban.com、小红书→xiaohongshu.com），
 *      图床强制校验 Referer，否则 403。
 *   2. 管理离屏文档(offscreen)，负责消息路由 requestId → tabId。
 *   3. 把处理后的图片写入下载（作为剪贴板失败时的备份）。
 *   4. 1.4.0：把 Grok 请求路由到当前 X 标签的站内直连通道，失败自动降级页面模式。
 */
'use strict';

/* 1.5.11：MV3 冷启动竞态修复。
 * service worker 空闲被回收后，每次唤醒都要重新执行本文件顶层代码，
 * 主 onMessage 监听器要到 960 行附近才注册完成；这期间投递的消息会被
 * Chrome 判为 "Could not establish connection / Receiving end does not exist"，
 * 页面侧表现为「插件后台连接断开，请刷新页面」。
 * 这里在文件最开头同步注册一个只应答唤醒探测的最小监听器，让 SW 一启动
 * 就有接收端；页面侧的 bgWake() 先唤醒、再发业务消息，主链路不再需要刷新。
 * 不读取页面内容、不新增权限，也不注入任何代码。 */
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'TAPE_WAKE') return false;
  sendResponse = guardedResponse(sendResponse);
  try {
    const m = chrome.runtime.getManifest ? chrome.runtime.getManifest() : null;
    sendResponse({ ok: true, wake: true, version: m && m.version });
  } catch (e) {}
  return false;
});

/* 1.5.21：X 页面内「互F管理」扫描浮层要打开独立分析面板。
 * 内容脚本里 window.open('chrome-extension://…') 会被 Chrome 拦（清单也没有
 * web_accessible_resources），所以改由扩展内部 runtime 消息请后台创建标签页。
 * 只打开扩展自己的 follow.html，不访问任何外部网址、不读取页面内容、
 * 不新增权限或数据流向；与 TAPE_WAKE 一样在文件顶部同步注册，保证 SW 冷启动
 * 就有接收端。 */
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'TAPEFOLLOW_OPEN_PANEL') return false;
  sendResponse = guardedResponse(sendResponse);
  try {
    var p = chrome.tabs.create({ url: chrome.runtime.getURL('follow.html'), active: true });
    if (p && typeof p.catch === 'function') p.catch(function () {});
    sendResponse({ ok: true });
  } catch (e) {
    try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
  }
  return false;
});

// ---- 1. DNR：给图床注入 Referer ----
/*
 * urlFilter 用 ||域名/ 的域名锚点写法：
 *   - 'sinaimg.cn' 这种裸字符串会误伤任何 URL 里带该字样的请求；
 *   - ||sinaimg.cn/ 精确匹配主域 + 全部子域，规则不会因格式问题被拒。
 * 注意：operation 必须是 set（append 对 Referer 不在允许列表里，会导致规则无效）。
 */
/*
 * 每个站点的图床防盗链要求不同，Referer 必须按站给：
 *   微博 → weibo.com、知乎 → zhihu.com、公众号 → mp.weixin.qq.com、
 *   B站 → t.bilibili.com、豆瓣 → douban.com、小红书 → xiaohongshu.com、
 *   X 推文 → x.com（pbs.twimg.com 原图）。
 * 与 sites.js 里各 profile 的 referer / refererHosts 一一对应。
 * 1001/1002 保持原微博规则不变，避免已验证的链路回归。
 */
const SITE_REFERER_RULES = [
  { id: 1001, host: 'sinaimg.cn',   referer: 'https://weibo.com/',          types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1002, host: 'weibocdn.com', referer: 'https://weibo.com/',          types: ['xmlhttprequest', 'media', 'other'] },
  { id: 1003, host: 'zhimg.com',    referer: 'https://www.zhihu.com/',      types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1004, host: 'qpic.cn',      referer: 'https://mp.weixin.qq.com/',   types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1005, host: 'hdslb.com',    referer: 'https://t.bilibili.com/',     types: ['xmlhttprequest', 'image', 'media', 'other'] },
  { id: 1006, host: 'bfsstatic.com',referer: 'https://t.bilibili.com/',     types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1007, host: 'doubanio.com', referer: 'https://www.douban.com/',     types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1008, host: 'xhscdn.com',   referer: 'https://www.xiaohongshu.com/',types: ['xmlhttprequest', 'image', 'other'] },
  { id: 1009, host: 'twimg.com',    referer: 'https://x.com/',            types: ['xmlhttprequest', 'image', 'media', 'other'] }
];

const REFERRER_RULES = SITE_REFERER_RULES.map((r) => ({
  id: r.id,
  priority: 1,
  action: {
    type: 'modifyHeaders',
    requestHeaders: [{ header: 'Referer', operation: 'set', value: r.referer }]
  },
  condition: {
    urlFilter: '||' + r.host + '/',
    resourceTypes: r.types
  }
}));

// 最近一次内部错误：供弹窗「运行环境自检」读取，避免只看得到一句笼统报错
let lastError = null;
let refererRulesPromise = null;

async function installRefererRules() {
  // 重新加载扩展时 onInstalled / onStartup / 顶层可能同时触发，
  // 并发调用 updateDynamicRules 会抛 "operation in progress"，这里做幂等去重。
  if (refererRulesPromise) return refererRulesPromise;
  refererRulesPromise = (async () => {
    try {
      if (!chrome.declarativeNetRequest || !chrome.declarativeNetRequest.updateDynamicRules) {
        throw new Error('declarativeNetRequest API 不可用（权限未生效或 Chrome 版本过低）');
      }
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: REFERRER_RULES.map(r => r.id),
        addRules: REFERRER_RULES
      });
      lastError = null;
      return true;
    } catch (e) {
      lastError = 'DNR 规则注册失败: ' + String(e && e.message || e);
      console.log('[bg] ' + lastError, e);
      return false;
    } finally {
      refererRulesPromise = null;
    }
  })();
  return refererRulesPromise;
}

// ---- 2. 离屏文档管理 ----
let offscreenReady = false;
let offscreenCreating = null;

async function ensureOffscreen() {
  if (offscreenReady) return;
  if (offscreenCreating) return offscreenCreating;
  offscreenCreating = (async () => {
    try {
      // 若已存在则先尝试；hasDocument 较新版本才有，做容错
      if (chrome.offscreen.hasDocument) {
        const has = await chrome.offscreen.hasDocument();
        if (has) { offscreenReady = true; return; }
      }
      await chrome.offscreen.createDocument({
        url: chrome.runtime.getURL('offscreen.html'),
        // 必须是 chrome.offscreen.Reason 的合法枚举值（官方文档共 15 个）。
        // BLOBS: Blob/createImageBitmap/OffscreenCanvas 处理图片；CLIPBOARD: 写系统剪贴板。
        reasons: ['BLOBS', 'CLIPBOARD'],
        justification: '在扩展上下文用 Blob、createImageBitmap 与 OffscreenCanvas 逐张拉取各站点内容图片、用全图瓦片扫描定位任意位置的水印条带并只重建条带内的水印像素，再高保真放大到 4K 后编码 PNG，并把首图写入系统剪贴板'
      });
      // createDocument 的 Promise resolve 即代表文档已创建可用，不再等 ready 消息（避免竞态）
      offscreenReady = true;
    } catch (e) {
      const why = String(e && e.message || e);
      lastError = '离屏文档创建失败: ' + why;
      console.log('[bg] ' + lastError, e);
      // 不要把错误吞掉：否则后面只会报一句笼统的 "Could not establish connection"，
      // 看不到真正原因（如非法 Reason、重复创建、权限被禁用）。
      throw new Error(lastError);
    } finally {
      offscreenCreating = null;
    }
  })();
  return offscreenCreating;
}

// ---- 3. Grok 客户端 ----
/*
 * 两个 AI 功能共用这一段，支持三种运行模式：
 *   native — 1.4.0 默认：在当前 X 标签里直接调 X 自带 Grok 接口（免 Key、最稳定）
 *   api    — Service Worker 直连 api.x.ai（需 Key，按量计费）
 *   deepseek — 1.5.3：Service Worker 直连 api.deepseek.com（OpenAI 兼容，用户自备 Key）
 *   page   — 把提示词送进用户已登录的 x.com 站内 Grok 页面/浮窗，读回回答（旧链路兜底）
 *   auto   — X 页面里优先 native，失败降级 page；显式填了 Key 则走 api
 * 消息类型：
 *   GROK_COMMENTS      — X 一键评论，按设定提示词生成 3 条回复候选
 *   GROK_VERIFY        — TapeOut 生态面板的链接真伪查询
 *   GROK_TEST          — 设置面板「测试当前模式」
 *   GROK_PAGE_PREPARE  — 手动兜底①：只填提示词，不发送
 *   GROK_PAGE_READ     — 手动兜底②：读回 Grok 页面上已生成的回答
 *
 * 页面模式里扩展自己不向任何 AI 服务发请求，对话完全发生在 X 页面里。
 * 1.4.0 站内直连里，请求由 grok-native.js 以用户已登录的 X 会话发给 X 自有的
 * grok.x.com 接口（接收方只有 X/Grok），后台只回收 3 条评论文本，不接触登录态。
 * API Key 只存在 chrome.storage.local（本机、不同步、不入库、不上报），
 * 页面 content script 永远拿不到密钥。
 * 错误写进独立的 lastGrokError，绝不污染 DIAG 用的 lastError（自检回归依赖它为空）。
 */
try {
  if (typeof TapeAI === 'undefined' && typeof importScripts === 'function') importScripts('grok.js');
} catch (e) { /* 独立测试环境无 importScripts，Grok 分支会给出明确提示 */ }
/* 1.5.39 / V2.0 功能集：上下文纯逻辑 + 可插拔检索服务（静态文件，无远程代码）。
 * 分开 try，任一模块缺失都只让 V2 增强安静降级，不影响原有评论链路。 */
try {
  if (typeof CtxCore === 'undefined' && typeof importScripts === 'function') importScripts('context-core.js');
} catch (e) {}
try {
  if (typeof SearchService === 'undefined' && typeof importScripts === 'function') importScripts('search-service.js');
} catch (e) {}
/* 1.5.45 修复：视频下载的两个共享模块必须在顶层同步导入。
 * Chrome 71+ / MV3 service worker 只允许在顶层同步执行期间（或 install 处理程序）
 * 调用 importScripts，放在 onMessage 回调里「按需加载」会直接抛运行时异常；
 * 旧写法被空 catch 吞掉后 VdlCore 永远是 undefined，悬停按钮点击便提示
 * 「下载模块不可用」。两个模块都是 UMD 纯定义，顶层执行不触碰
 * window / document / chrome，静态导入无副作用、不新增 listener、不改权限。 */
try {
  if (typeof VdlCore === 'undefined' && typeof importScripts === 'function') importScripts('video-dl-core.js');
} catch (e) {}
try {
  if (typeof VdlCapture === 'undefined' && typeof importScripts === 'function') importScripts('video-dl-capture.js');
} catch (e) {}

const GROK_DEFAULTS = {
  grokProtocol: 'chat',              // chat = /chat/completions（OpenAI 兼容）；responses = /responses
  grokBaseUrl: 'https://api.x.ai/v1',
  grokModel: 'grok-4.3',             // 2026-11 官方在售；grok-3 / grok-4-fast-* 已于 2026-05-15 退役
  grokTemperature: 0.7,
  // 1.4.11：AI 评论快速模式（默认开）—— 不思考、不并排对比、拿到答案即收尾
  grokFastMode: true
};

/* 1.5.3：DeepSeek 官方 OpenAI 兼容接口（https://api-docs.deepseek.com）。
 * 官方 base_url 是 https://api.deepseek.com（也可填 /v1 或自填兼容网关），
 * 模型为 deepseek-v4-flash / deepseek-v4-pro；旧的 deepseek-chat / deepseek-reasoner
 * 已于 2026-07-24 弃用。这些键与 xAI 的 Key 完全分开存，互不覆盖。 */
const DEEPSEEK_DEFAULTS = {
  deepseekApiKey: '',
  deepseekBaseUrl: 'https://api.deepseek.com',
  deepseekModel: 'deepseek-v4-flash',
  deepseekTemperature: 0.7,
  deepseekJsonMode: true             // 官方模型支持 JSON Output；兼容网关可在设置里关掉
};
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
    storageGet('sync', ['commentPrompt', 'verifyPrompt', 'hotPrompt', 'commentCount',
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

function grokEndpoint(cfg) {
  const base = String(cfg.grokBaseUrl || GROK_DEFAULTS.grokBaseUrl).replace(/\/+$/, '');
  return base + (cfg.grokProtocol === 'responses' ? '/responses' : '/chat/completions');
}

/* 1.5.3：DeepSeek 端点。用户可能填官方根地址、/v1，或干脆填完整的
 * /chat/completions，三种写法都归一成同一个可用 URL。 */
function deepseekEndpoint(cfg) {
  const base = String(cfg.deepseekBaseUrl || DEEPSEEK_DEFAULTS.deepseekBaseUrl).trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(base)) return base;
  return base + '/chat/completions';
}

function deepseekBody(cfg, messages, maxTokens) {
  const model = String(cfg.deepseekModel || DEEPSEEK_DEFAULTS.deepseekModel).trim();
  const temperature = Number(cfg.deepseekTemperature);
  const temp = isFinite(temperature) ? Math.min(1, Math.max(0, temperature)) : 0.7;
  let msgs = messages || [];
  const body = { model, messages: msgs, temperature: temp, max_tokens: maxTokens || 700, stream: false };
  // 两个 AI 功能都要求 JSON；官方模型支持 response_format，兼容网关可关掉
  if (cfg.deepseekJsonMode !== false) {
    body.response_format = { type: 'json_object' };
    /* DeepSeek 官方 JSON Output 要求提示词里出现 "json" 字样，否则可能返回空 content。
     * 默认提示词与 SYSTEM_HINT 都带 JSON，但用户可自定义提示词，所以这里做一次兜底。 */
    const hasJsonWord = msgs.some((m) => /json/i.test(String((m && m.content) || '')));
    if (!hasJsonWord) {
      msgs = [{ role: 'system', content: '请严格用 JSON 格式输出（JSON only）。' }].concat(msgs);
      body.messages = msgs;
    }
  }
  return body;
}

function grokBody(cfg, messages, maxTokens) {
  const model = cfg.grokModel || GROK_DEFAULTS.grokModel;
  const temperature = Number(cfg.grokTemperature);
  const temp = isFinite(temperature) ? Math.min(1, Math.max(0, temperature)) : 0.7;
  if (cfg.grokProtocol === 'responses') {
    const instructions = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    const input = messages.filter(m => m.role !== 'system').map(m => m.content).join('\n\n');
    return {
      model, input, instructions, temperature: temp,
      max_output_tokens: maxTokens || 700, stream: false, store: false
    };
  }
  return { model, messages, temperature: temp, max_tokens: maxTokens || 700, stream: false };
}

function grokText(data, protocol) {
  if (!data) return '';
  if (protocol === 'responses') {
    if (typeof data.output_text === 'string' && data.output_text) return data.output_text;
    const out = data.output || [];
    const chunks = [];
    out.forEach((o) => (o && o.content || []).forEach((c) => {
      if (c && (c.type === 'output_text' || c.type === 'text') && c.text) chunks.push(c.text);
    }));
    return chunks.join('\n');
  }
  try { return data.choices[0].message.content || ''; } catch (e) { return ''; }
}

function grokFriendlyError(status, bodyText, isDeepseek) {
  const provider = isDeepseek ? 'DeepSeek' : 'xAI';
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = (j && (j.error && (j.error.message || j.error) || j.message)) || '';
  } catch (e) { detail = String(bodyText || '').slice(0, 160); }
  detail = String(detail).slice(0, 220);
  if (status === 401 || status === 403) return 'API Key 无效或没有权限（HTTP ' + status + '）。请到设置里重新填写 ' + provider + ' Key。' + (detail ? ' ' + detail : '');
  if (status === 404) return '接口或模型不存在（HTTP 404）。请检查「接口地址 / 模型 ID」，' +
    (isDeepseek ? 'DeepSeek 官方模型是 deepseek-v4-flash / deepseek-v4-pro，默认地址 https://api.deepseek.com。'
                : '当前默认模型是 grok-4.3。');
  if (status === 429) return '调用太频繁或额度不足（HTTP 429）。稍等片刻再试，或到' +
    (isDeepseek ? ' platform.deepseek.com 查看余额。' : ' console.x.ai 查看额度。');
  if (status >= 500) return provider + ' 服务端暂时不可用（HTTP ' + status + '），请稍后重试。';
  return '请求失败（HTTP ' + status + '）' + (detail ? '：' + detail : '');
}

async function callGrok(messages, maxTokens, cfgIn) {
  const cfg = cfgIn || await getGrokConfig();
  /* 1.5.3：同一个函数按 aiProvider 服务两家；选 DeepSeek 时完全不碰 xAI 的
   * Key / 模型 / 网关，也不降级到 X 页面，错误直接指向 DeepSeek 设置。 */
  const ds = cfg.aiProvider === 'deepseek';
  const providerName = ds ? 'DeepSeek' : 'xAI';
  const key = String((ds ? cfg.deepseekApiKey : cfg.grokApiKey) || '').trim();
  if (!key) throw new Error('还没有填 ' + providerName + ' API Key。请点插件图标 →「AI 设置」填入 Key（只存在本机，不会上传）。');
  if (typeof TapeAI === 'undefined') throw new Error('共享逻辑未加载，请在 chrome://extensions 重新加载扩展。');

  const endpoint = ds ? deepseekEndpoint(cfg) : grokEndpoint(cfg);
  const protocol = ds ? 'chat' : cfg.grokProtocol;
  const body = ds ? deepseekBody(cfg, messages, maxTokens) : grokBody(cfg, messages, maxTokens);
  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify(body)
    });
  } catch (e) {
    throw new Error('无法连接 ' + endpoint + '（' + String(e && e.message || e) + '）。' +
      (ds ? '请检查接口地址与网络；DeepSeek 官方地址是 https://api.deepseek.com。'
          : '国内网络通常需要代理；也可以在设置里换用兼容网关地址。'));
  }
  const raw = await resp.text();
  if (!resp.ok) throw new Error(grokFriendlyError(resp.status, raw, ds));
  let data;
  try { data = JSON.parse(raw); } catch (e) { throw new Error('接口返回的不是 JSON：' + raw.slice(0, 120)); }
  const text = grokText(data, protocol);
  if (!text) throw new Error(ds
    ? 'DeepSeek 返回了空内容。可关掉「强制 JSON 输出」，或换一个模型 ID 后重试。'
    : '接口返回了空内容，请把「接口协议」切换成另一项后重试。');
  return {
    text,
    model: ds ? String(cfg.deepseekModel || DEEPSEEK_DEFAULTS.deepseekModel) : cfg.grokModel,
    protocol, endpoint,
    // 1.5.39：API 支持时把 token 用量回传，供候选面板展示；不支持则 null。
    usage: (data && data.usage) || null
  };
}

// ---- 3b. 非 API 模式：把提示词送进 x.com 站内 Grok，再读回回答文本 ----
/*
 * 扩展自己不向 xAI 发任何请求；对话完全发生在用户已登录的 X 页面里。
 * 优先复用「已经有 Grok 输入框」的标签（含时间线上的 Grok 浮窗），
 * 没有才在后台新建 x.com/i/grok 标签，避免打断用户当前操作。
 */
let pageTabPromise = null;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* 1.3.3：扩展在 chrome://extensions 里「重新加载」后，之前已打开的 X 标签
 * 里留的是旧实例的 content script（孤儿上下文）。后台再给它发消息，Chrome 会报
 * "Could not establish connection. Receiving end does not exist."。
 * 这里把这类错误单独打标记，交给上层自动刷新 / 新建标签恢复；
 * 也绝不把 Chrome 的英文原始错误原样抛到用户面前。 */
const TAB_UNREACHABLE_RE = /Could not establish connection|Receiving end does not exist|Extension context invalidated|message port closed/i;
const TAB_HINT = 'X 标签里的插件脚本没响应（通常是刚重新加载过扩展，旧标签还留着失效的脚本）。';

function tabError(raw, tabId) {
  const text = String(raw || '');
  const bad = TAB_UNREACHABLE_RE.test(text);
  const e = new Error(bad
    ? TAB_HINT + '插件已自动尝试刷新 / 新建标签；若仍失败，请刷新所有 X 页面（Cmd+R），或关闭旧的 Grok 对话标签后重试。（原始错误：' + text + '）'
    : text);
  e.tabUnreachable = bad;
  e.tabId = tabId;
  return e;
}

function sendToTab(tabId, message) {
  return new Promise((resolve, reject) => {
    try {
      chrome.tabs.sendMessage(tabId, message, (r) => {
        const err = chrome.runtime && chrome.runtime.lastError;
        if (err) return reject(tabError(String(err.message || err), tabId));
        resolve(r);
      });
    } catch (e) { reject(tabError(String(e && e.message || e), tabId)); }
  });
}

async function pagePing(tabId, cfg) {
  try { return await sendToTab(tabId, { type: 'GROK_PAGE_BRIDGE', action: 'ping', config: cfg }); }
  catch (e) { return null; }
}

/* 刷新标签是修复「扩展重载后孤儿 content script」的唯一可靠手段：
 * 新页面会重新注入当前实例的 grok-page.js / content.js。 */
async function reloadTab(tabId) {
  try { await chrome.tabs.reload(tabId); return true; }
  catch (e) { return false; }
}

let pageCreatedTabs = [];   // 扩展自己新建的 Grok 标签，供「重建连接」时识别

async function ensurePageTab(cfg, forceFresh) {
  if (pageTabPromise && !forceFresh) return pageTabPromise;
  const job = (async () => {
    let tabs = [];
    try {
      tabs = (await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })) || [];
    } catch (e) { /* 没有 tabs 权限时可能拿不到，直接走新建分支 */ }

    if (!forceFresh) {
      // 1) 已经能对话的标签：时间线浮窗 / 用户自己开着的 Grok 页
      for (const t of tabs) {
        const p = await pagePing(t.id, cfg);
        if (p && p.ok && p.hasInput) return { tabId: t.id, ping: p, created: false };
      }
      // 2) 已打开的 /i/grok：扩展重载后这里的脚本是旧实例的孤儿 → 主动刷新一次
      const grok = tabs.find((t) => /\/i\/grok(?:\/|\?|$)/.test(String(t.url || t.pendingUrl || '')));
      if (grok) {
        let p = await pagePing(grok.id, cfg);
        if (p && p.ok && p.hasInput) return { tabId: grok.id, ping: p, created: false };
        await reloadTab(grok.id);
        for (let i = 0; i < 16; i++) {
          await sleep(500);
          p = await pagePing(grok.id, cfg);
          if (p && p.ok && p.hasInput) return { tabId: grok.id, ping: p, created: false, healed: true };
        }
        // 1.3.3 关键修复：刷新后仍然不通，绝不再把这个坏标签交给 callGrokPage
        // （1.3.2 就是在这里把失效标签返回，才冒出 "Receiving end does not exist"）。
        // 直接走第 3 步新建标签 —— 新标签必定注入当前实例的 content script。
      }
    }

    // 3) 后台新开一个 Grok 页面（active:false，不抢焦点）
    let url = String(cfg.grokPageUrl || 'https://x.com/i/grok').trim();
    if (!/^https:\/\/(?:x\.com|twitter\.com)\//i.test(url)) url = 'https://x.com/i/grok'; // 只允许 X 站内
    const created = await chrome.tabs.create({ url, active: false });
    if (pageCreatedTabs.indexOf(created.id) === -1) pageCreatedTabs.push(created.id);
    for (let i = 0; i < 24; i++) {
      await sleep(500);
      const p = await pagePing(created.id, cfg);
      if (p && p.ok && p.hasInput) return { tabId: created.id, ping: p, created: true };
    }
    return { tabId: created.id, ping: null, created: true, notReady: true, staleTabs: tabs.length };
  })();
  pageTabPromise = job.then(
    (v) => { pageTabPromise = null; return v; },
    (e) => { pageTabPromise = null; throw e; }
  );
  return pageTabPromise;
}

async function callGrokPage(prompt, cfg, action) {
  let t = await ensurePageTab(cfg);
  if (t.notReady) {
    throw new Error('已打开 / 新建了 X 的 Grok 页面，但一直没读到输入框。请确认 Chrome 已登录 x.com、账号可用 Grok；' +
      '刚重新加载过扩展的话，请刷新所有 X 页面；若是后台标签被浏览器节流，点设置里的「重建 Grok 标签」激活它再重试。也可改用手动模式。');
  }
  const message = { type: 'GROK_PAGE_BRIDGE', action, prompt, config: cfg, tag: TapeAI.PROMPT_TAG };
  let r;
  try {
    r = await sendToTab(t.tabId, message);
  } catch (e) {
    if (!e.tabUnreachable) throw e;
    // 标签脚本在 ensurePageTab 之后才失效（例如用户刚好刷新/关闭了它）：
    // 先刷新同一个标签等新脚本注入，救不回来再强制新建标签重试一次。
    console.log('[bg][grok] 标签脚本失效，尝试刷新恢复：' + t.tabId);
    await reloadTab(t.tabId);
    let healed = false;
    for (let i = 0; i < 16; i++) {
      await sleep(400);
      const p = await pagePing(t.tabId, cfg);
      if (p && p.ok && p.hasInput) { healed = true; break; }
    }
    if (healed) {
      r = await sendToTab(t.tabId, message);
    } else {
      pageTabPromise = null;
      t = await ensurePageTab(cfg, true);
      if (t.notReady) throw e;
      r = await sendToTab(t.tabId, message);
    }
  }
  if (!r) throw new Error('Grok 页面没有响应（content script 可能失效），请刷新该 X 标签，或点设置里的「重建 Grok 标签」后重试。');
  if (!r.ok) throw new Error(r.error || 'Grok 页面操作失败');
  // 1.3.2：自动发送后必须能证明「提示词发出去了 + 读到了回答」，
  // 否则立刻报错，不再让按行兜底把页面按钮文字当成结果返回给用户。
  if (action === 'auto' && !r.prepared) {
    const why = [];
    if (r.promptSent === false) why.push('页面上没看到本次任务标记，提示词可能没发出去');
    if (r.hasAnswer === false || r.noAnswer === true) why.push('没读到 Grok 的回答块');
    if (r.changed === false) why.push('等待期间 Grok 页面文本没有变化');
    if (why.length) {
      throw new Error('X 站内 Grok 没返回可用结果：' + why.join('；') +
        '。请确认已登录 X、账号可用 Grok，且该标签没被浏览器节流；可点设置里的「打开 Grok 页面」激活后重试，' +
        '或用候选面板的「复制提示词（手动）→ 读取 Grok 回答」。' +
        (r.text ? ' 当前读到：' + String(r.text).slice(0, 120) : ''));
    }
  }
  return Object.assign({ tabId: t.tabId, createdTab: t.created, healed: !!t.healed }, r);
}

/* ------------------------------------------------------------------
 * 1.4.0 站内直连（native）
 * 与 X 网页客户端一样，直接向 X 自带的 Grok 流式接口发请求。请求发生在
 * 用户当前这个 X 标签里（MAIN world 脚本 grok-native.js），后台只负责
 * 转发提示词和回收 3 条评论文本，不开标签、不碰 DOM、不等页面文本稳定。
 * 找不到可用标签 / 脚本未注入时返回 null，由上层安静降级到页面模式。
 * ------------------------------------------------------------------ */
function isXTabUrl(url) {
  return /^https:\/\/(?:[a-z0-9-]+\.)?(?:x|twitter)\.com\//i.test(String(url || ''));
}

async function findXTabId(preferredId) {
  if (preferredId != null) {
    try {
      // 消息本来就来自这个标签，没有 tabs 权限时 url 可能读不到，别因此丢掉它
      const t = await chrome.tabs.get(preferredId);
      if (t) return t.id;
    } catch (e) { /* 标签可能已关闭 */ }
  }
  try {
    const tabs = (await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })) || [];
    const active = tabs.find((t) => t.active) || tabs[0];
    if (active) return active.id;
  } catch (e) { /* 没有 tabs 权限时跳过 */ }
  return null;
}

async function nativeTab(preferredId) {
  const tabId = await findXTabId(preferredId);
  if (tabId == null) return null;
  try {
    const p = await sendToTab(tabId, { type: 'GROK_NATIVE_PING' });
    if (p && p.ok) return tabId;
  } catch (e) { /* 旧标签的孤儿脚本会直接失联 */ }
  return null;
}

async function callGrokNative(preferredId, message) {
  const tabId = await nativeTab(preferredId);
  if (tabId == null) return null;
  const r = await sendToTab(tabId, message);
  if (!r) throw new Error('X 站内 Grok 没有响应，请刷新该 X 标签后重试。');
  if (!r.ok) throw new Error(r.error || 'X 站内 Grok 调用失败');
  return Object.assign({ tabId }, r);
}

/* 1.5.15：面板上的「谁在生成」必须跟真实接收方一致。
 * 选了 DeepSeek 就不能再写 Grok —— 等待浮层、结果头部与错误提示都用这个标签。 */
function aiProviderLabel(mode) {
  const m = String(mode || '').toLowerCase();
  if (m === 'deepseek') return 'DeepSeek API';
  if (m === 'api') return 'xAI API';
  if (m === 'native') return 'X 站内 Grok';
  if (m === 'page') return 'X 站内 Grok（页面模式）';
  return 'Grok';
}

function commentMaxTokens(count) {
  // 5 条候选 700 token 容易截断；按条数放宽，10 条最多 2400
  return Math.min(2400, 320 + (Number(count) || 5) * 180);
}

/* 网页 Grok 会把思考过程 / 用户气泡 / 侧栏按钮一起渲染。
 * 1.3.2：整页 innerText 必须先 cleanPageAnswer 去掉噪声，才允许进入解析；
 * 按行兜底也换成 parsePageAnswer（只认清洗后的回答，不接受 UI 词）。 */
function parsePageText(r, kind, count) {
  const cleanAll = TapeAI.cleanPageAnswer((r && r.allText) || '');
  const tries = [r && r.text]
    .concat((r && r.candidates) || [])
    .concat([cleanAll])
    .filter((x) => typeof x === 'string' && x.trim());
  for (const t of tries) {
    const hit = TapeAI.extractJsonLoose(t, kind);
    if (!hit) continue;
    const out = kind === 'verdict' ? TapeAI.parseVerdict(hit.text) : TapeAI.parseThreeComments(hit.text, count);
    const good = kind === 'verdict' ? !!out.parsed : out.length > 0;
    if (good) return { out, strict: true, text: t };
  }
  // 兜底优先只用「回答块」本身（最纯），不够才拼上候选与清洗后的全文，
  // 避免侧栏/提示词把引号列表的后 3 条挤掉。
  const primary = String((r && r.text) || '').trim();
  const raw = primary || tries.join('\n');
  let out = TapeAI.parsePageAnswer(raw, kind, count);
  const empty = Array.isArray(out) ? !out.length : (!out || out.parsed === false);
  if (empty && primary && tries.length > 1) out = TapeAI.parsePageAnswer(tries.join('\n'), kind, count);
  return { out, strict: false, text: raw };
}

function pageDiagnostics(r) {
  return {
    mode: r && r.mode,
    promptSent: !!(r && r.promptSent !== false),
    hasAnswer: !!(r && r.hasAnswer !== false && !r.noAnswer),
    stable: (r && r.stable) || null,
    changed: r ? r.changed !== false : null,
    submitBy: (r && r.submitBy) || null,
    answerPreview: String((r && (r.text || r.allText)) || '').slice(0, 160)
  };
}

function messagesFor(kind, payload, cfg) {
  return kind === 'verify'
    ? TapeAI.buildVerifyMessages(payload.url || '', cfg.verifyPrompt)
    : TapeAI.buildCommentMessages(payload.text || '', cfg.commentPrompt);
}

/* 统一的 Grok 调用入口：API 模式 / 页面模式对上层透明 */
async function runGrok(messages, maxTokens, cfg, kind, postText) {
  const c = cfg || await getGrokConfig();
  const mode = TapeAI.pickGrokMode(c);
  // 1.5.3：deepseek 与 api 共用同一段「后台直连 → 文本 → 本机解析」链路
  if (mode === 'api' || mode === 'deepseek') {
    const r = await callGrok(messages, maxTokens, c);
    return Object.assign({}, r, { mode });
  }
  // 1.4.18：页面模式的 AI 评论也改用无角色/无矛盾指令的提示词（保留任务标记与 JSON 输出）
  const prompt = (kind === 'comments' && postText !== undefined)
    ? TapeAI.buildPageCommentPrompt(postText, c.commentPrompt, c.pagePromptExtra, c.commentCount)
    : TapeAI.buildPagePrompt(messages, c.pagePromptExtra);
  const r = await callGrokPage(prompt, c, 'auto');
  if (r.prepared) return { prepared: true, mode: 'page', prompt, endpoint: r.url, note: r.note || '' };
  return {
    text: r.text || '',
    allText: r.allText || '',
    candidates: r.candidates || [],
    model: 'x.com Grok（页面模式）',
    protocol: 'page',
    mode: 'page',
    endpoint: r.url,
    submitBy: r.submitBy,
    stable: r.stable,
    changed: r.changed,
    hasAnswer: r.hasAnswer,
    promptSent: r.promptSent,
    noAnswer: r.noAnswer
  };
}

function localOut(local) {
  return {
    status: local.status,
    tier: local.tier || null,
    viaGateway: local.viaGateway || null,
    normalized: local.normalized || null,
    site: local.site || null,
    risks: local.risks || [],
    error: local.error || null
  };
}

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
          v2.ctx, v2.ctxCfg, { modeNote: v2.modeNote })
      : TapeAI.buildCommentMessages(payload.text || '', cfg.commentPrompt, count);
    let nativeFailure = null;

    // 1.4.0 主路径：直接调 X 自带 Grok 接口，不依赖 /i/grok 标签与 DOM 文本读取
    if (mode === 'native') {
      try {
        // 1.4.18：站内直连改用 XVM 式极简提示词（推文原文 + 一句自然语言要求），
        // 不再叠加角色扮演 / system / 自相矛盾的 JSON+代码块双重约束，
        // 否则 X 自带 Grok persona 会回 "I can't follow that format or role"。
        const prompt = TapeAI.buildNativeCommentPrompt(payload.text || '', cfg.commentPrompt, cfg.pagePromptExtra, count);
        const fast = cfg.grokFastMode !== false;
        const r = await callGrokNative(tabId, {
          type: 'GROK_NATIVE_CALL', prompt, kind: 'comments', count: count,
          fast: fast, timeoutMs: fast ? 40000 : 90000
        });
        if (r && r.comments && r.comments.length) {
          return {
            ok: true, comments: r.comments.slice(0, count), model: 'X 站内 Grok（直连）', mode: 'native', strict: true,
            provider: aiProviderLabel('native'), count: count,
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
        provider: aiProviderLabel('page'),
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
      ? TapeAI.buildPageCommentPrompt(payload.text || '', cfg.commentPrompt, cfg.pagePromptExtra, cfg.commentCount)
      : TapeAI.buildPagePrompt(messagesFor(kind, payload, cfg), cfg.pagePromptExtra);
    const r = await callGrokPage(prompt, cfg, 'prepare');
    return { ok: true, mode: 'page', prompt, count: cfg.commentCount,
      provider: aiProviderLabel('page'), page: { url: r.url, hasSend: r.hasSend }, createdTab: r.createdTab };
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
      raw: String(p.text || '').slice(0, 1200), diagnostics: pageDiagnostics(r) };
  }

  throw new Error('未知的 Grok 消息类型：' + msg.type);
}


// ---- 1.4.3：临时文件管理（尽量不在本机留下文件） ----
/*
 * 图片默认走剪贴板、不再自动下载；视频只能拖入 X，必须落盘。
 * 所有必要的下载统一放进下载目录的 TapePost_tmp/ 子目录，记录 downloadId + 时间戳，
 * 超过保留时长后 erase（磁盘文件与下载历史一起删）。
 * 不新增任何权限：沿用已有的 downloads / storage；清理由「扩展启动 / 新下载 /
 * 打开设置 / 用户点清理」这些事件顺带触发，Service Worker 被挂起也不会漏掉。
 */
const TMP_DIR = 'TapePost_tmp';
const TMP_KEY = 'tapeTmpDownloads';
const CLEANUP_DEFAULTS = { tmpCleanup: true, tmpKeepMinutes: 30 };

async function getCleanupCfg() {
  try {
    const s = await chrome.storage.sync.get(CLEANUP_DEFAULTS);
    const n = Number(s && s.tmpKeepMinutes);
    return { enabled: !s || s.tmpCleanup !== false, minutes: Number.isFinite(n) ? Math.max(0, n) : 30 };
  } catch (e) { return { enabled: true, minutes: 30 }; }
}

async function readTmpList() {
  try {
    const o = await chrome.storage.local.get(TMP_KEY);
    return Array.isArray(o && o[TMP_KEY]) ? o[TMP_KEY] : [];
  } catch (e) { return []; }
}

async function writeTmpList(list) {
  try { await chrome.storage.local.set({ [TMP_KEY]: list.slice(-200) }); } catch (e) {}
}

async function trackTmp(id, name) {
  if (id == null) return;
  try {
    const list = await readTmpList();
    if (list.some((r) => r.id === id)) return;
    list.push({ id: id, ts: Date.now(), name: String(name || '').split('/').pop() });
    await writeTmpList(list);
  } catch (e) {}
}

async function eraseTmpDownload(id) {
  // erase() 同时删除磁盘文件与下载历史；老版本 Chrome 回退 removeFile()
  try {
    if (chrome.downloads && chrome.downloads.erase) {
      await chrome.downloads.erase({ id: id });
      return true;
    }
  } catch (e) {}
  try {
    if (chrome.downloads && chrome.downloads.removeFile) {
      await chrome.downloads.removeFile(id);
      return true;
    }
  } catch (e) {}
  return false;
}

async function purgeTmp(force) {
  const cfg = await getCleanupCfg();
  const list = await readTmpList();
  if (!list.length) return { removed: 0, remaining: 0 };
  const now = Date.now();
  const keep = [];
  let removed = 0;
  for (const rec of list) {
    const age = now - (rec.ts || 0);
    const expired = !!force || (cfg.enabled && cfg.minutes > 0 && age >= cfg.minutes * 60000);
    if (!expired) { keep.push(rec); continue; }
    const ok = await eraseTmpDownload(rec.id);
    if (ok) removed++;
    // 文件已被用户手动删掉 / 记录失效时，不无限期重试（24 小时后丢弃记录）
    else if (!force && age < 24 * 3600 * 1000) keep.push(rec);
  }
  await writeTmpList(keep);
  return { removed: removed, remaining: keep.length };
}

// offscreen 里直接调 chrome.downloads.download（视频）时，用它兜底记录
if (chrome.downloads && chrome.downloads.onCreated) {
  chrome.downloads.onCreated.addListener((item) => {
    if (!item || !item.filename) return;
    const name = String(item.filename || '');
    const base = name.split('/').pop();
    // 主路径带 TapePost_tmp/ 前缀；<a download> 兜底只有 xpost_ 文件名
    if (name.indexOf(TMP_DIR) === -1 && !/^xpost_/.test(base)) return;
    trackTmp(item.id, name).catch(() => {});
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  sendResponse = guardedResponse(sendResponse);
  if (msg.type === 'TAPE_WAKE') return false; // 已由文件顶部的早期监听器应答

  if (msg.type === 'OFFSCREEN_READY') {
    offscreenReady = true;
    return false;
  }

  // 弹窗「运行环境自检」：把重新加载后最容易出问题的几项一次性报出来
  if (msg.type === 'DIAG') {
    (async () => {
      let chromeVer = '?';
      let version = '?';
      try { const m = /Chrome\/(\d+)/.exec(String(navigator.userAgent || '')); if (m) chromeVer = m[1]; } catch (e) {}
      try { if (chrome.runtime.getManifest) version = chrome.runtime.getManifest().version || '?'; } catch (e) {}
      const out = {
        ok: true,
        version,
        chrome: chromeVer,
        dnrApi: !!(chrome.declarativeNetRequest && chrome.declarativeNetRequest.updateDynamicRules),
        dnrRules: [],
        dnrError: null,
        offscreenApi: !!chrome.offscreen,
        offscreenReady,
        lastError: lastError || null
      };
      try {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        out.dnrRules = (rules || []).map(r => r.id);
      } catch (e) {
        out.dnrError = String(e && e.message || e);
        out.ok = false;
      }
      // 自检时顺手重注册一次规则（幂等），修好「重新加载后规则丢失」导致的 403
      try { out.reinstalled = await installRefererRules(); } catch (e) {
        out.reinstalled = false;
        out.dnrError = (out.dnrError || '') + ' / 重注册失败: ' + String(e && e.message || e);
      }
      if (lastError) out.lastError = lastError;
      try { sendResponse(out); } catch (e) {}
    })();
    return true;
  }

  // 来自 content script：单次请求-响应，处理完直接回传结果
  if (msg.type === 'CROSSPOST') {
    const payload = msg.payload || {};
    const text = payload.text || '';
    (async () => {
      try {
        await ensureOffscreen();
        const resp = await chrome.runtime.sendMessage({
          type: 'PROCESS_OFFSCREEN',
          payload
        });
        sendResponse({
          type: 'RESULT',
          results: (resp && resp.results) || [],
          text,
          clipboardOk: !!(resp && resp.clipboardOk),
          clipboardError: (resp && resp.clipboardError) || undefined,
          clipboardText: !!(resp && resp.clipboardText),
          clipboardMedia: (resp && resp.clipboardMedia) || 'none',
          video: (resp && resp.video) || null,
          error: (resp && resp.error) || undefined
        });
      } catch (e) {
        lastError = '转发处理失败: ' + String(e && e.message || e);
        console.log('[bg] ' + lastError, e);
        sendResponse({
          type: 'RESULT',
          results: [],
          text,
          clipboardOk: false,
          clipboardText: false,
          clipboardMedia: 'none',
          video: null,
          error: '处理失败: ' + String(e && e.message || e)
        });
      }
    })();
    return true; // 保持通道打开，异步 sendResponse
  }

  /* 1.5.2 视频工作台：离屏文档把进度广播到 background，这里再转发给来源标签页。
   * 转发用 VIDEO_PROGRESS_UI 而不是原名，避免 background 自己的监听器
   * 再次收到同一条消息形成回环。两条路都发：tabs.sendMessage 最可靠，
   * runtime 广播作兜底；content 按 requestId + phase + percent 去重。 */
  if (msg.type === 'VIDEO_PROGRESS') {
    const out = {
      type: 'VIDEO_PROGRESS_UI',
      requestId: msg.requestId || '',
      phase: msg.phase || '',
      percent: Number(msg.percent) || 0,
      note: msg.note || ''
    };
    const swallow = () => { try { void chrome.runtime.lastError; } catch (e) {} };
    try { chrome.runtime.sendMessage(out, swallow); } catch (e) {}
    if (msg.tabId && chrome.tabs && chrome.tabs.sendMessage) {
      try { chrome.tabs.sendMessage(msg.tabId, out, swallow); } catch (e) {}
    }
    return false;
  }

  // 1.5.2：解析视频地址 / 下载原片 / 剪接 + 逐帧去水印导出
  if (msg.type === 'VIDEO_RESOLVE' || msg.type === 'VIDEO_ORIGIN' || msg.type === 'VIDEO_EDIT') {
    const payload = Object.assign({}, msg.payload || {}, {
      tabId: (sender && sender.tab && sender.tab.id) || null
    });
    const offType = msg.type === 'VIDEO_RESOLVE' ? 'VIDEO_RESOLVE_OFFSCREEN'
      : (msg.type === 'VIDEO_ORIGIN' ? 'VIDEO_ORIGIN_OFFSCREEN' : 'PROCESS_VIDEO_OFFSCREEN');
    (async () => {
      try {
        await ensureOffscreen();
        const resp = await chrome.runtime.sendMessage({ type: offType, payload });
        try { sendResponse(resp || { ok: false, error: '离屏文档无响应' }); } catch (e) {}
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
      }
    })();
    return true;
  }

  // 来自 content script：下载处理后的图片（可选备份 / 托盘手动下载）。
  // 注意：Service Worker 里没有 URL.createObjectURL（blob: URL 不可用），
  // 直接用 data: URL 交给 downloads API，避免下载静默失效。
  // 1.4.3：统一放进 TapePost_tmp/ 子目录并登记，便于按保留时长自动清理。
  if (msg.type === 'DOWNLOAD') {
    const list = msg.images || [];
    // 批次随机后缀：自动下载 + 托盘「下载到临时目录」可能在同一毫秒发生，避免同名覆盖
    const batch = Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    (async () => {
      purgeTmp(false).catch(() => {});   // 每次新下载顺带清过期文件，不阻塞本次下载
      for (let i = 0; i < list.length; i++) {
        const b64 = list[i];
        try {
          if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
          const filename = `${TMP_DIR}/xpost_${batch}_${i + 1}.png`;
          const id = await chrome.downloads.download({
            url: 'data:image/png;base64,' + b64,
            filename: filename,
            saveAs: false
          });
          await trackTmp(id, filename);
        } catch (e) { /* ignore */ }
      }
    })();
    try { sendResponse({ ok: true }); } catch (e) {}
    return true;
  }

  // 1.4.3：离屏文档下载视频后主动登记（此时 downloadId 与文件名都已确定）
  if (msg.type === 'TMP_TRACK') {
    trackTmp(msg.id, msg.filename).catch(() => {});
    try { sendResponse({ ok: true }); } catch (e) {}
    return true;
  }

  // 1.4.3：设置面板「立即清理临时文件」/ 剩余文件数查询
  if (msg.type === 'TMP_CLEAN' || msg.type === 'TMP_STATUS') {
    (async () => {
      try {
        const out = (msg.type === 'TMP_CLEAN')
          ? await purgeTmp(true)
          : { removed: 0, remaining: (await readTmpList()).length };
        try { sendResponse(Object.assign({ ok: true }, out)); } catch (e) {}
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e), removed: 0, remaining: 0 }); } catch (e2) {}
      }
    })();
    return true;
  }

  /* ==================================================================
   * 1.5.44：页面内悬停下载按钮的提交路由。
   * 页面（HTTPS）直连 127.0.0.1 会被混合内容拦截，所以按钮只把公开页面
   * 地址交给后台，由后台代发本机 daemon 请求。复用主 listener（不新增）、
   * 复用 1.5.41 的 /download 与 /download-direct 协议与令牌，不改 34 条
   * 固定权限、不改 VIDEO_EDIT 链路。direct 站点（小红书/抖音）用按需注入
   * 的采集函数抠真链，函数与 video-dl-capture.js 同源、只读、自包含。
   * ================================================================== */
  if (msg.type === 'VDL_HOVER_DOWNLOAD') {
    (async () => {
      /* 1.5.46：真机「提交中→没反应」的完整兜底。
       * ① 先确认可选的 127.0.0.1 授权；② direct 采集失败不再静默抛错，
       *    降级为页面模式让请求至少到达本机服务；③ fetch 带超时；
       *    ④ 每一步写进本机诊断 vdlLastTrace，错误原因原样回传给浮层。 */
      const trace = [];
      let ok = false, error = '', fallback = false, note = '';
      let hostHint = '';
      let fileForUi = '';   // 1.5.47：回传给悬停结果条，必须在 try 外声明
      try {
        // 1.5.45：模块由文件顶层 importScripts 静态载入（MV3 禁止回调里动态导入）。
        const C = (typeof VdlCore !== 'undefined' && VdlCore) ? VdlCore : null;
        if (!C) throw new Error('下载模块不可用');

        const cfg = await chrome.storage.local.get(['vdlConfig']);
        const vc = (cfg && cfg.vdlConfig) || {};
        const port = C.portOf(vc.port);
        const token = C.text(vc.token);

        const p = msg.payload || {};
        const pageUrl = C.text(p.pageUrl);
        hostHint = C.text(p.host, 30);
        // 1.5.48：悬停层回传「当前视频所属笔记 id」，注入时只在该笔记里找真链，
        // 避免 SPA 累积的 noteDetailMap 把上一条笔记的视频又下一次。
        const rawNote = String(p.noteId == null ? '' : p.noteId);
        const noteId = /^[0-9a-zA-Z]{16,32}$/.test(rawNote) ? rawNote : '';
        if (noteId) trace.push('当前笔记：' + noteId);
        // 1.5.47：文件名必须取真实笔记标题；站点通用名（小红书_沪ICP备…）一律剔除。
        let fileTitle = C.cleanTitle(p.title, 80);
        if (!C.isPublicHttpUrl(pageUrl)) throw new Error('页面地址不可用');

        // 无 host 权限时 fetch 会被浏览器拦下，且错误只是一句 Failed to fetch。
        try {
          if (chrome.permissions && chrome.permissions.contains) {
            const has = await chrome.permissions.contains({ origins: [C.needOrigin(port)] });
            if (!has) throw new Error('尚未授权本机地址：请打开「视频下载」页点一次「授权本机地址」');
            trace.push('本机地址已授权');
          }
        } catch (permErr) {
          if (/尚未授权本机地址/.test(String(permErr && permErr.message || permErr))) throw permErr;
          trace.push('权限检查不可用，继续');
        }

        let path = '/download';
        let body = { url: pageUrl, title: fileTitle, dest: 'downloads' };

        if (p.direct) {
          // 只读抠页面已渲染的真链；函数自包含，通过 executeScript 注入 MAIN world。
          const Cap = (typeof VdlCapture !== 'undefined' && VdlCapture) ? VdlCapture : null;
          const tabId = sender && sender.tab && sender.tab.id;
          const isDouyin = p.host === 'douyin';
          // 1.5.46：小红书用同步采集函数，由后台逐次注入重试（约 3.2 秒）。
          // 不依赖浏览器是否等待注入函数返回的 Promise，避免真机拿到 undefined。
          const grabFn = Cap && (isDouyin ? Cap.grabDouyinStreamAsync : Cap.grabXhsStream);
          let r = null, grabErr = '';
          if (!grabFn || !tabId) {
            grabErr = '后台未拿到标签页或采集函数';
          } else {
            const rounds = isDouyin ? 1 : 8;
            for (let round = 0; round < rounds; round++) {
              try {
                const inj = await chrome.scripting.executeScript({
                  target: { tabId: tabId }, world: 'MAIN', func: grabFn,
                  args: isDouyin ? [] : [noteId]
                });
                const one = inj && inj[0];
                r = one && one.result;
                if (r && r.url) break;
                if (one && one.exceptionDetails) {
                  grabErr = '页面读取异常：' + C.text(one.exceptionDetails.text, 90);
                  break;
                }
              } catch (e2) { grabErr = String(e2 && e2.message || e2); break; }
              if (round < rounds - 1) await new Promise((res) => setTimeout(res, 400));
            }
          }
          if (r && r.url && C.isPublicHttpUrl(r.url)) {
            const site = C.siteOf(pageUrl);
            fileTitle = C.cleanTitle(r.title, 80) || fileTitle;
            path = '/download-direct';
            body = {
              url: r.url, pageUrl: pageUrl,
              referer: site ? site.referer : '',
              filename: C.safeName((fileTitle || 'video') + '.mp4'),
              dest: 'downloads'
            };
            trace.push('直链命中：' + C.text(r.source || 'page', 20));
          } else {
            // 1.5.46：不再直接抛错。改把页面地址交给本机 yt-dlp，至少让请求
            // 真正发出去、在下载页留下记录，并给出可执行的下一步提示。
            fallback = true;
            note = '没读到原片直链，已改把页面地址交给本机服务；若仍失败，请在「视频下载」页点「读取当前页面」手动抓取。';
            trace.push('直链未命中' + (grabErr ? '（' + C.text(grabErr, 110) + '）' : '') + '，降级页面模式');
          }
        }

        /* 1.5.47：悬停层给的标题若被判为站点通用名，再向 MAIN world 注入一次
         * 自包含的标题读取函数（只读 meta / 已渲染标题元素 / 状态树，不发请求）。
         * 最终文件名只来自真实标题；仍取不到时空着，交给 daemon 用平台名 + 时间兜底。 */
        if (!fileTitle) {
          const tabId2 = sender && sender.tab && sender.tab.id;
          const Cap2 = (typeof VdlCapture !== 'undefined' && VdlCapture) ? VdlCapture : null;
          if (Cap2 && Cap2.grabPageTitle && tabId2) {
            try {
              const inj2 = await chrome.scripting.executeScript({
                target: { tabId: tabId2 }, world: 'MAIN', func: Cap2.grabPageTitle,
                args: [noteId]
              });
              fileTitle = C.cleanTitle(inj2 && inj2[0] && inj2[0].result, 80);
              if (fileTitle) trace.push('页面标题命中');
            } catch (e3) { trace.push('页面标题读取失败，交给本机服务兜底'); }
          }
        }
        if (path === '/download-direct') body.filename = C.safeName((fileTitle || 'video') + '.mp4');
        else body.title = fileTitle;
        fileForUi = fileTitle ? C.safeName(fileTitle + '.mp4') : '';
        if (fileTitle) trace.push('文件名：' + C.text(fileTitle, 40));
        trace.push('提交 ' + path);
        const resp = await fetch(C.apiBase(port) + path, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, C.authHeaders(token)),
          body: JSON.stringify(body), cache: 'no-store',
          signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout)
            ? AbortSignal.timeout(12000) : undefined
        });
        const j = await resp.json().catch(() => ({}));
        if (resp.status !== 202 || !j.queued) {
          throw new Error((j && j.error) || ('本机服务返回 HTTP ' + resp.status + '（请确认 daemon 已启动、端口 ' + port + ' 一致）'));
        }
        trace.push('本机服务已排队');
        ok = true;
      } catch (e) {
        error = String(e && e.message || e);
        if (/Failed to fetch|fetch failed|network/i.test(error)) {
          error = '连不上本机服务：请确认 daemon 已启动、端口一致，并在下载页点「检测服务」（' + error + '）';
        }
        trace.push('失败：' + error);
      }
      try {
        await chrome.storage.local.set({
          vdlLastTrace: { at: Date.now(), host: hostHint, ok: ok, fallback: fallback, error: error, trace: trace }
        });
      } catch (e) {}
      try { sendResponse({ ok: ok, queued: ok, error: error, fallback: fallback,
        note: note, filename: ok ? fileForUi : '', trace: trace }); } catch (e) {}
    })();
    return true;
  }

  /* ==================================================================
   * 1.5.39 / V2.0 功能集：智能互动设置页路由
   * 配置存 storage.sync（不含 Key），检索 Key 单独存 storage.local；
   * 新增域名通过 optional_host_permissions 请求可选授权，不改 34 条基线。
   * 不新增 message listener，全部走主 listener，保持 7 个监听器不变。
   * ================================================================== */
  if (msg.type === 'CTX_CONFIG_GET' || msg.type === 'CTX_CONFIG_SET' ||
      msg.type === 'CTX_SEARCH_TEST' || msg.type === 'CTX_PERMISSION_REQUEST' ||
      msg.type === 'CTX_PERMISSION_CHECK') {
    (async () => {
      try {
        const SS = (typeof SearchService !== 'undefined' && SearchService) ? SearchService : null;
        const Core = (typeof CtxCore !== 'undefined' && CtxCore) ? CtxCore : null;
        const c = await getGrokConfig();
        const cur = c.ctxConfig || {};

        if (msg.type === 'CTX_CONFIG_GET') {
          const s = Object.assign({}, cur.search || {});
          const hasKey = !!String(s.apiKey || '');
          delete s.apiKey;
          sendResponse({ ok: true, enabled: c.ctxEnabled,
            config: Object.assign({}, cur, { search: Object.assign({}, s, { hasKey: hasKey }) }),
            variables: Core ? Core.VARIABLES : [], weights: Core ? Core.WEIGHT_DIMS : [],
            providers: SS ? Object.keys(SS.PROVIDERS) : [], styles: Core ? Core.STYLES : [] });
          return;
        }

        if (msg.type === 'CTX_CONFIG_SET') {
          const input = msg.config || {};
          const s = Object.assign({}, input.search || {});
          delete s.apiKey;                       // Key 绝不进 sync
          const syncObj = {
            ctxEnabled: input.enabled !== false,
            ctxMode: input.mode,
            ctxCommentLimit: input.commentLimit,
            ctxWeights: input.weights,
            ctxMaxChars: input.maxChars,
            ctxIncludeStyles: input.includeStyles,
            ctxIncludeStrategy: input.includeStrategy,
            ctxNativeCompact: input.nativeCompact,
            ctxCaptureTimeoutMs: input.captureTimeoutMs,
            ctxContextBudget: input.contextBudget,
            ctxSearch: s
          };
          await ctxStoreSet('sync', syncObj);
          if (typeof msg.apiKey === 'string' && msg.apiKey) {
            await ctxStoreSet('local', { ctxSearchApiKey: msg.apiKey });
          } else if (msg.clearKey === true) {
            await ctxStoreSet('local', { ctxSearchApiKey: '' });
          }
          const fresh = await getGrokConfig();
          const s2 = Object.assign({}, (fresh.ctxConfig && fresh.ctxConfig.search) || {});
          const hasKey = !!String(s2.apiKey || '');
          delete s2.apiKey;
          sendResponse({ ok: true, enabled: fresh.ctxEnabled,
            config: Object.assign({}, fresh.ctxConfig, { search: Object.assign({}, s2, { hasKey: hasKey }) }) });
          return;
        }

        if (msg.type === 'CTX_SEARCH_TEST') {
          if (!SS) { sendResponse({ ok: false, error: '检索服务模块未加载，请重新加载扩展' }); return; }
          const input = msg.config || {};
          const search = Object.assign({}, cur.search || {}, input.search || {}, {
            apiKey: typeof input.apiKey === 'string' && input.apiKey ? input.apiKey : (cur.search && cur.search.apiKey) || ''
          });
          const ds = c.aiProvider === 'deepseek';
          const ai = search.provider === 'aiBrowse' ? {
            aiEndpoint: ds ? deepseekEndpoint(c) : grokEndpoint(c),
            aiKey: ds ? String(c.deepseekApiKey || '') : String(c.grokApiKey || ''),
            aiModel: ds ? String(c.deepseekModel || '') : String(c.grokModel || '')
          } : {};
          const r = await SS.search(String(msg.query || 'TapeOut 生态 最新进展'), Object.assign({}, search, ai), {});
          sendResponse({ ok: r.ok, provider: r.provider, items: SS.publicSources(r),
            error: r.error || '', note: r.note || '', latencyMs: r.latencyMs || 0,
            endpoint: r.endpoint || '' });
          return;
        }

        // 可选主机权限：只在用户主动配置检索服务时请求，不预先索权
        const origin = (SS && SS.needOrigin({ provider: (msg.config && msg.config.provider) || msg.provider,
          endpoint: (msg.config && msg.config.endpoint) || msg.endpoint })) || '';
        if (!origin) { sendResponse({ ok: true, granted: true, note: '该模式不需要额外主机权限' }); return; }
        if (msg.type === 'CTX_PERMISSION_CHECK') {
          const has = await chrome.permissions.contains({ origins: [origin] });
          sendResponse({ ok: true, granted: !!has, origin: origin });
          return;
        }
        const granted = await chrome.permissions.request({ origins: [origin] });
        sendResponse({ ok: true, granted: !!granted, origin: origin,
          note: granted ? '已授权该检索域名' : '未授权，深度模式会自动降级为快速模式' });
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
      }
    })();
    return true;
  }

  // Grok：AI 评论候选 / 链接真伪查询 / 连接测试。
  // 单次 await + sendResponse，与其它消息一样保持通道打开；失败也一定回包，
  // 避免 content script / 面板那边一直转圈等不到结果。
  if (msg.type === 'GROK_COMMENTS' || msg.type === 'GROK_VERIFY' || msg.type === 'GROK_TEST' ||
      msg.type === 'GROK_PAGE_PREPARE' || msg.type === 'GROK_PAGE_READ' || msg.type === 'GROK_PAGE_RESET') {
    handleGrokMessage(msg, sender).then((out) => {
      lastGrokError = null;
      try { sendResponse(Object.assign({ type: 'GROK_RESULT' }, out)); } catch (e) {}
    }).catch((e) => {
      lastGrokError = String(e && e.message || e);
      console.log('[bg][grok] ' + lastGrokError);
      try { sendResponse({ type: 'GROK_RESULT', ok: false, error: lastGrokError }); } catch (e2) {}
    });
    return true;
  }

  return false;
});

// 1.5.35：async 初始化一律接住 rejection，否则 Service Worker 唤醒时会
// 在 chrome://extensions 错误面板留下 "Uncaught (in promise)"。
chrome.runtime.onInstalled.addListener(() => { installRefererRules().catch(() => {}); purgeTmp(false).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { installRefererRules().catch(() => {}); purgeTmp(false).catch(() => {}); });
installRefererRules().catch(() => {});
purgeTmp(false).catch(() => {});   // Service Worker 每次唤醒也顺带清一次过期临时文件

/* =====================================================================
 * 1.4.13：TapeOut 行情卡片 + 价格上下限提醒
 *
 *  · 定时（chrome.alarms）抓 BEM（analytics）与矿机日产价（1.4.20 起改 /v1/circuit-holders，
 *    即 /circuits/other 页顶实时挂单参考价）；TapeUP $UP 内盘价不走后台 fetch
 *    （tapeup.io 整站 Cloudflare 防护）。1.5.16 起网页采集已全部下线，该项不再更新；
 *  · 价格越过设定的上/下限时，发系统通知 + 给所有标签页广播右下角浮层；
 *  · 通知点击直接打开 Firsto 交易所对应数据页；
 *  · 只有「从区间内跨到区间外」提醒一次，不会每分钟重复轰炸（见 price.js）。
 * 所有新 API 都做存在性判断：老版本 Chrome / 测试沙箱缺 API 时静默跳过，
 * 不影响原有的转发与 Grok 链路。
 * ===================================================================== */
/* 1.5.23：消除 chrome://extensions「错误」面板里的
 *   "Unchecked runtime.lastError: The message port closed before a response was received"
 * 弹窗 / 分析面板在后台异步任务（转发、取价、钱包同步、打卡）完成前被关掉时，
 * 端口已经关闭，后台再调用 sendResponse 会让 Chrome 记一条未检查的 lastError，
 * 长任务（如批量取F）几乎必然触发。这里把所有消息监听器统一包一层：
 * 只回一次包、吞掉端口关闭异常、回调后同步读取 lastError。
 * 只做错误兜底，不改变任何响应内容、不吞掉业务错误。 */
function guardedResponse(sendResponse) {
  var raw = sendResponse;
  var done = false;
  return function (payload) {
    if (done) return;
    done = true;
    try { raw(payload); } catch (e) {}
    try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) {}
  };
}

(function () {
  'use strict';
  try {
    if (typeof TapePrice === 'undefined' && typeof importScripts === 'function') importScripts('price.js');
  } catch (e) { /* 独立测试环境没有 importScripts */ }
  if (typeof TapePrice === 'undefined') return;

  var SNAP_KEY = 'tapePriceSnapshot';      // storage.local：最近一次行情
  var STATE_KEY = 'tapePriceAlertState';    // storage.local：上下限状态机
  var SET_KEY = 'priceSettings';            // storage.sync：用户设置
  var LINK_KEY = 'tapePriceNotifLinks';     // storage.local：通知 id → 交易所链接
  var ALARM = 'tapePricePoll';
  var busy = null;

  function syncGet(key) {
    return new Promise(function (resolve) {
      try { chrome.storage.sync.get(key, function (o) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23：杜绝未检查的 lastError
        resolve(o && o[key] != null ? o[key] : null);
      }); }
      catch (e) { resolve(null); }
    });
  }
  function localGet(key, fallback) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(key, function (o) {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(o && o[key] != null ? o[key] : fallback);
      }); }
      catch (e) { resolve(fallback); }
    });
  }
  function localSet(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      }); }
      catch (e) { resolve(false); }
    });
  }
  function readSettings() { return syncGet(SET_KEY).then(function (v) { return TapePrice.normalizeSettings(v); }); }

  function refresh() {
    if (busy) return busy;   // 弹窗刷新 + alarm 同时到时只发一轮请求
    busy = (async function () {
      var prev = await localGet(SNAP_KEY, null);
      // 1.5.16：不再采集；仅兼容读取历史缓存键，新版本不会写入
      var upCache = await localGet('tapeupPriceCache', null);
      var snap = await TapePrice.fetchSnapshot(fetch, prev, upCache);
      var out = {}; out[SNAP_KEY] = snap;
      await localSet(out);
      var cfg = await readSettings();
      var state = await localGet(STATE_KEY, {});
      var ev = TapePrice.evaluateAlerts(snap, cfg, state, Date.now());
      var st = {}; st[STATE_KEY] = ev.state;
      await localSet(st);
      if (ev.alerts.length) await fire(ev.alerts, cfg);
      return snap;
    })().catch(function (e) {
      console.log('[bg][price] 刷新失败: ' + String(e && e.message || e));
      return null;
    }).then(function (v) {
      busy = null;
      return v;
    });
    return busy;
  }

  async function fire(alerts, cfg) {
    for (var i = 0; i < alerts.length; i++) {
      var a = alerts[i];
      var id = 'tapeprice-' + Date.now() + '-' + i + '-' + a.key;
      var links = await localGet(LINK_KEY, {});
      links[id] = TapePrice.safeLink(a.url);
      var lm = {}; lm[LINK_KEY] = links;
      await localSet(lm);
      if (cfg.notify !== false && chrome.notifications && chrome.notifications.create) {
        try {
          chrome.notifications.create(id, {
            type: 'basic', iconUrl: 'icons/icon128.png',
            title: a.title, message: a.message,
            contextMessage: '点击打开 Firsto 交易所 · TapeOut 涨粉神器',
            priority: 2
          }, function () { void (chrome.runtime && chrome.runtime.lastError); });
        } catch (e) {}
      }
      if (cfg.toast !== false) broadcast(a);
    }
  }

  function broadcast(alert) {
    if (!chrome.tabs || !chrome.tabs.query) return;
    try {
      chrome.tabs.query({}, function (tabs) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        (tabs || []).forEach(function (t) {
          if (!t || !t.id || !/^https?:/i.test(t.url || '')) return;
          try {
            chrome.tabs.sendMessage(t.id, { type: 'PRICE_ALERT_TOAST', alert: alert }, function () {
              void (chrome.runtime && chrome.runtime.lastError); // 同步读取，杜绝 Unchecked lastError
            });
          } catch (e) {}
        });
      });
    } catch (e) {}
  }

  function openLink(url) {
    var u = TapePrice.safeLink(url);
    try {
      chrome.tabs.create({ url: u, active: true }, function () {
        void (chrome.runtime && chrome.runtime.lastError);
      });
    } catch (e) {}
  }

  if (chrome.notifications && chrome.notifications.onClicked) {
    chrome.notifications.onClicked.addListener(function (id) {
      if (!/^tapeprice-/.test(String(id || ''))) return;
      localGet(LINK_KEY, {}).then(function (map) {
        openLink(map[id]);
        try { chrome.notifications.clear(id, function () { void (chrome.runtime && chrome.runtime.lastError); }); }
        catch (e) {}
      }).catch(function () {}); // 1.5.29：通知点击回调不能留未处理的 rejection
    });
  }

  function ensureAlarm() {
    if (!chrome.alarms || !chrome.alarms.create) return Promise.resolve();
    // 返回 Promise：保存设置后必须等闹钟真正重注册完再回包，
    // 否则用户改了间隔、面板显示「已保存」，后台却还在按旧周期跑。
    return readSettings().then(function (cfg) {
      try {
        var ap = chrome.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: cfg.pollMinutes });
        if (ap && typeof ap.catch === 'function') ap.catch(function () {}); // 1.5.23
      }
      catch (e) { /* Chrome < 120 不允许小于 1 分钟的周期，这里最小也是 1 */ }
    });
  }
  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (a) {
      if (a && a.name === ALARM) refresh().catch(function () {});
    });
  }

  /* 1.5.16：TapeUP 网页采集已全部下线。
   * tapeup.io 整站 Cloudflare（实测后台 fetch 403）；TapeAPI 公开服务只有链上只读方法，
   * UP 又是 PoB 全链账本 Token ID、非 ERC-20 且无合约地址，「我的资产」没有接口可读。
   * 而 1.5.13 / 1.5.14 的资产页注入 + 每 30 分钟静默开标签会干扰用户正常访问。
   * 本版移除内容脚本注入、定时 alarm、自动标签与全部资产消息，插件不再触碰该站；
   * 断钱包时仍清掉历史遗留的本机缓存键（见 WALLET_CLEAR）。
   */

  // 独立 listener：不与原有 CROSSPOST / GROK_* 路由耦合，回归风险最低
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^(PRICE_|OPEN_PRICE_LINK|TAPUP_PRICE)/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    (async function () {
      if (msg.type === 'PRICE_GET') {
        var cached = await localGet(SNAP_KEY, null);
        var age = cached ? (Date.now() - Date.parse(cached.updatedAt)) : Infinity;
        // 2 分钟内的缓存直接给面板，避免每次点开弹窗都打两个接口；
        // 但内盘价可能刚在 tapeup.io 页面刷新，单独套用最新缓存，避免面板落后
        var base = (age < 120000) ? cached : await refresh();
        var upCache = await localGet('tapeupPriceCache', null);
        var snap = TapePrice.withUp(base, upCache);
        sendResponse({ ok: true, snapshot: snap, settings: await readSettings() });
      } else if (msg.type === 'PRICE_REFRESH') {
        sendResponse({ ok: true, snapshot: await refresh() });
      } else if (msg.type === 'TAPUP_PRICE') {
        // 内容脚本从 tapeup.io 交易页采集到的内盘价，缓存起来供面板与提醒使用
        // 不依赖 price.js 的 isObj（importScripts 只暴露 TapePrice 为全局，isObj 在其 IIFE 内），
        // 这里直接内联判断，避免真机收到回传时 ReferenceError
        var p = (msg && msg.payload && typeof msg.payload === 'object' && !Array.isArray(msg.payload)) ? msg.payload : {};
        var val = Number(p.value);
        // 1.4.23：K 线动态当前价也是有效采集；页头 BEM/UP 暂缺时不再整条丢弃
        var liveVal = Number(p.livePrice);
        if ((isFinite(val) && val > 0) || (isFinite(liveVal) && liveVal > 0)) {
          var upUsd = Number(p.usdValue);
          var livePct = Number(p.liveChangePct);
          var upItem = { value: (isFinite(val) && val > 0) ? val : null,
            usdValue: (isFinite(upUsd) && upUsd > 0) ? upUsd : null,
            changePct: Number(p.changePct) || null,
            livePrice: (isFinite(liveVal) && liveVal > 0) ? liveVal : null,
            liveChangePct: isFinite(livePct) ? livePct : null,
            liveNote: p.liveNote || null, liveSource: p.liveSource || null,
            asOf: p.asOf || null,
            at: Number(p.at) || Date.now(), debug: (p && p.debug) ? p.debug : null };
          var ups = {}; ups['tapeupPriceCache'] = upItem;
          await localSet(ups);
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'PRICE_SETTINGS') {
        // 阈值改过就清空状态机：新阈值应立即生效，不能被旧状态压住
        var clr = {}; clr[STATE_KEY] = {};
        await localSet(clr);
        await ensureAlarm();
        sendResponse({ ok: true });
      } else if (msg.type === 'PRICE_TEST_ALERT') {
        var cfg = await readSettings();
        // 测试按钮无条件展示两种提醒，方便确认右下角浮层与系统通知是否都正常
        await fire([TapePrice.demoAlert()], Object.assign({}, cfg, { notify: true, toast: true }));
        sendResponse({ ok: true });
      } else if (msg.type === 'OPEN_PRICE_LINK') {
        openLink(msg.url);
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false, error: 'unknown price message' });
      }
    })().catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
    return true; // 保持消息通道，异步回包
  });

  chrome.runtime.onInstalled.addListener(function () { ensureAlarm().catch(function () {}); refresh().catch(function () {}); });
  chrome.runtime.onStartup.addListener(function () { ensureAlarm().catch(function () {}); refresh().catch(function () {}); });
  ensureAlarm().catch(function () {});
})();

/* =====================================================================
 * 1.5.5：钱包（只读 + 本机加密） / TapeOut API 资产 / BEM 信仰者全网账本
 * 1.5.6：钱包绑定成为打卡前置条件；支持票随附昵称 / 头像 / 时间 / 激励话语
 * 1.5.7：名片随时可改可存；改名 / 换头像后当天已上墙的支持票会同步更新
 * 独立 IIFE + 独立 listener，不与 CROSSPOST / GROK_* / PRICE_* 三条路由耦合。
 * ===================================================================== */
(function walletVoteModule() {
  try {
    if (typeof importScripts === 'function') {
      if (typeof Wallet === 'undefined') importScripts('wallet.js');
      if (typeof TapeOutAPI === 'undefined') importScripts('tapeout-api.js');
      if (typeof Vote === 'undefined') importScripts('vote.js');
      if (typeof BemQuotes === 'undefined') importScripts('bem-quotes.js');
    }
  } catch (e) { console.log('[bg][1.5.6] 模块加载失败: ' + String(e && e.message || e)); }
  if (typeof Wallet === 'undefined' || typeof TapeOutAPI === 'undefined' ||
      typeof Vote === 'undefined' || typeof BemQuotes === 'undefined') return;

  const K_KEY = 'wbxWalletKeyV1';       // 本机 AES-GCM 密钥（base64，随机生成，不同步）
  const K_SALT = 'wbxVoteSaltV1';        // 本机投票匿名盐（兼容旧逻辑/测试）
  const K_BIND = 'wbxWalletBindV1';      // 加密后的地址信封
  const K_ASSETS = 'wbxAssetsCacheV1';  // 最近一次资产快照
  const K_TAPEUP_ASSETS = 'tapeupAssetsCache'; // 1.5.16：仅用于清理 1.5.13/1.5.14 遗留缓存
  const K_PROFILE = 'wbxBelieverProfileV1'; // 1.5.6 信仰者名片（昵称 + 内置头像编号）
  const K_VOTE = 'wbxVoteStateV1';       // 账本缓存 / 本机打卡历史 / 待补投
  const VOTE_ALARM = 'bemVoteDailyCheck';
  const CRYPTO = (typeof globalThis !== 'undefined' ? globalThis.crypto : null);

  function sget(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (o) { void (chrome.runtime && chrome.runtime.lastError); resolve(o || {}); }); }
      catch (e) { resolve({}); }
    });
  }
  function sset(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () { void (chrome.runtime && chrome.runtime.lastError); resolve(true); }); }
      catch (e) { resolve(false); }
    });
  }
  function sremove(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.remove(keys, function () { void (chrome.runtime && chrome.runtime.lastError); resolve(true); }); }
      catch (e) { resolve(false); }
    });
  }
  async function secrets() {
    const o = await sget([K_KEY, K_SALT]);
    const key = o[K_KEY] || Wallet.newKey(CRYPTO);
    const salt = o[K_SALT] || Wallet.newSalt(CRYPTO);
    if (!o[K_KEY] || !o[K_SALT]) await sset({ [K_KEY]: key, [K_SALT]: salt });
    return { key: key, salt: salt };
  }
  async function fetchJson(url, init, ms) {
    const ctrl = new AbortController();
    const timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, ms || 6000);
    try {
      const res = await fetch(url, Object.assign({ cache: 'no-store' }, init || {}, { signal: ctrl.signal }));
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  /* ---------- 钱包绑定 ---------- */
  async function saveBinding(address, providerId, providerName, chainId) {
    const s = await secrets();
    const payload = await Wallet.encryptText(CRYPTO, s.key, JSON.stringify({
      address: String(address).toLowerCase(), providerId: providerId || '',
      providerName: providerName || '', chainId: chainId || '', at: Date.now()
    }));
    await sset({ [K_BIND]: payload });
  }
  async function readBinding() {
    const o = await sget([K_BIND, K_KEY]);
    if (!o[K_BIND] || !o[K_KEY]) return null;
    const raw = await Wallet.decryptText(CRYPTO, o[K_KEY], o[K_BIND]);
    if (!raw) return null;
    try {
      const j = JSON.parse(raw);
      return Wallet.normalizeAddress(j.address) ? j : null;
    } catch (e) { return null; }
  }
  /*
   * 资产快照里带有查询用的完整钱包地址。缓存与发往 popup 的消息都先去掉它：
   * 明文地址只存在于 AES-GCM 加密的 K_BIND 里，storage.local 的资产缓存与
   * runtime 消息里只留数字（面板也只需要数字）。
   */
  function publicAssets(a) {
    if (!a || typeof a !== 'object') return a;
    const out = Object.assign({}, a);
    delete out.address;
    return out;
  }
  async function assetsOf(binding, mode) {
    const cached = publicAssets((await sget([K_ASSETS]))[K_ASSETS]);
    // 'cache'：弹窗首屏只读缓存，不发起资产请求，避免打开弹窗被网络拖慢。
    // 1.5.8：旧版缓存里没有 xlayer 字段，第一次打开新版时自动补取一次双链快照，
    // 之后就恢复「首屏读缓存」；没绑定钱包时不发任何请求。
    if (mode === 'cache') {
      if (cached && cached.xlayer && cached.fetchedAt) return { assets: cached, error: null };
      return binding ? assetsOf(binding, true) : { assets: null, error: null };
    }
    if (!mode && cached && cached.fetchedAt && (Date.now() - Date.parse(cached.fetchedAt) < 120000)) {
      return { assets: cached, error: null };
    }
    const snap = (await sget(['tapePriceSnapshot']))['tapePriceSnapshot'];
    const priceUsd = snap && snap.items && snap.items.bem ? snap.items.bem.value : null;
    try {
      const a = await Promise.race([
        TapeOutAPI.fetchAssets(fetch, binding.address, { priceUsd: priceUsd }),
        new Promise(function (r) { setTimeout(function () { r(null); }, 13000); })
      ]);
      if (!a || !a.ok) return { assets: cached || null, error: (a && a.error) || '资产接口超时' };
      const clean = publicAssets(a);
      await sset({ [K_ASSETS]: clean });
      return { assets: clean, error: a.errors && a.errors.length ? a.errors.join('；') : null };
    } catch (e) {
      return { assets: cached || null, error: String(e && e.message || e) };
    }
  }
  async function walletStatus(binding, force) {
    const a = binding ? await assetsOf(binding, force) : { assets: null, error: null };
    return {
      ok: true, bound: !!binding,
      mask: binding ? Wallet.checksumHint(binding.address) : '',
      providerName: binding ? (binding.providerName || '') : '',
      chainId: binding ? (binding.chainId || '') : '',
      assets: a.assets, assetsError: a.error
    };
  }

  /* ---------- 页面 MAIN world 钱包探测 ---------- */
  async function waitTabLoad(tabId) {
    return new Promise(function (resolve) {
      let done = false;
      function finish() {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { chrome.tabs.onUpdated.removeListener(onUpd); } catch (e) {}
        resolve();
      }
      function onUpd(id, info) { if (id === tabId && info && info.status === 'complete') finish(); }
      const timer = setTimeout(finish, 9000);
      try { chrome.tabs.onUpdated.addListener(onUpd); } catch (e) { finish(); }
    });
  }
  async function runInPage(opts) {
    let tabs = [];
    try { tabs = await chrome.tabs.query({ active: true, currentWindow: true }); } catch (e) {}
    const tab = tabs && tabs[0];
    if (tab && tab.id && /^https?:/i.test(tab.url || '')) {
      try {
        const res = await chrome.scripting.executeScript({
          target: { tabId: tab.id }, world: 'MAIN', func: Wallet.pageBridge, args: [opts]
        });
        const out = res && res[0] && res[0].result;
        if (out && out.ok && opts.action === 'connect') return out;
        if (out && out.ok && opts.action === 'list' && out.providers && out.providers.length) return out;
        // 用户在钱包里点了「拒绝」就不再换页面重试，避免反复弹窗
        if (out && out.error && /拒绝|rejected|denied/i.test(out.error)) return out;
      } catch (e) { /* 换到 Firsto 页面重试 */ }
    }
    // 当前页不是普通 http(s)、或没探测到注入式钱包时，打开官方交易终端再探测一次
    try {
      const t = await chrome.tabs.create({ url: 'https://tapeout.firsto.ai/', active: false });
      if (!t || !t.id) throw new Error('无法打开连接页');
      await waitTabLoad(t.id);
      const res = await chrome.scripting.executeScript({
        target: { tabId: t.id }, world: 'MAIN', func: Wallet.pageBridge, args: [opts]
      });
      const out = res && res[0] && res[0].result;
      return out || { ok: false, error: '页面没有返回探测结果' };
    } catch (e) {
      return { ok: false, error: '钱包探测失败：' + String(e && e.message || e) + '；可手动填地址' };
    }
  }

  /* ---------- 全网账本（1.5.6：账本同时返回信仰者墙明细） ---------- */
  function blankVote() {
    return { days: {}, localAdd: {}, history: {}, pending: [], totalVotes: 0,
      supporters: {}, profile: { name: '', avatar: 'a01' },
      lastQuote: '', lastQuoteAt: '', walletBound: false,
      config: Vote.normalizeConfig(null), ledgerAvailable: false, lastSyncAt: 0, lastError: '' };
  }
  async function voteState() {
    const raw = (await sget([K_VOTE]))[K_VOTE];
    const s = Object.assign(blankVote(), Vote.isObj(raw) ? raw : {});
    s.config = Vote.normalizeConfig(s.config);
    if (!Vote.isObj(s.days)) s.days = {};
    if (!Vote.isObj(s.localAdd)) s.localAdd = {};
    if (!Vote.isObj(s.history)) s.history = {};
    if (!Vote.isObj(s.supporters)) s.supporters = {};
    if (!Array.isArray(s.pending)) s.pending = [];
    const p = (await sget([K_PROFILE]))[K_PROFILE];
    s.profile = Vote.normalizeProfile(p);
    // 钱包门槛由后台判定，不信任 popup 传来的布尔值
    s.walletBound = !!(await readBinding());
    return s;
  }
  /* 账本返回的 {days,totalVotes,supporters} 统一落盘，避免三处复制粘贴 */
  function applyLedgerJson(st, j) {
    if (!j || !j.ok || !Vote.isObj(j.days)) return false;
    st.days = {};
    Object.keys(j.days).forEach(function (d) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
      st.days[d] = { support: Math.max(0, Number(j.days[d].support) || 0),
        watch: Math.max(0, Number(j.days[d].watch) || 0) };
    });
    if (Number(j.totalVotes)) st.totalVotes = Number(j.totalVotes);
    if (j.supporters !== undefined) st.supporters = Vote.parseSupporters(j.supporters);
    st.ledgerAvailable = true;
    st.lastSyncAt = Date.now();
    st.lastError = '';
    return true;
  }
  function voteBody(p) {
    return JSON.stringify({ day: p.day, stance: p.stance, voterId: p.voterId,
      name: p.name || '', avatar: p.avatar || 'a01', quote: p.quote || '',
      at: p.at || new Date().toISOString(), clock: p.clock || Vote.beijingClock() });
  }
  async function syncLedger(s) {
    const url = Vote.ledgerUrl(s.config.ledgerBase, '/api/state');
    try {
      const j = await fetchJson(url, { headers: { Accept: 'application/json' } }, 6000);
      const parsed = Vote.parseState(j);
      if (!parsed) throw new Error('账本返回格式不对');
      s.days = parsed.days;
      s.totalVotes = parsed.totalVotes;
      s.supporters = parsed.supporters;
      s.ledgerAvailable = true;
      s.lastSyncAt = Date.now();
      s.lastError = '';
    } catch (e) {
      s.ledgerAvailable = false;
      s.lastError = String(e && e.message || e);
    }
  }
  async function flushPending(s) {
    if (!s.ledgerAvailable || !s.pending.length) return;
    const keep = [], synced = {};
    // 一次同步最多补投 5 票，剩下留到下次，避免长时间断网后打开弹窗被拖住
    const batch = s.pending.slice(0, 5), rest = s.pending.slice(5);
    for (let i = 0; i < batch.length; i++) {
      const p = batch[i];
      try {
        const j = await fetchJson(Vote.ledgerUrl(s.config.ledgerBase, '/api/vote'), {
          method: 'POST', headers: { 'content-type': 'application/json', Accept: 'application/json' },
          body: voteBody(p)
        }, 6000);
        if (applyLedgerJson(s, j)) synced[p.day] = 1;
        else keep.push(p);
      } catch (e) { keep.push(p); }
    }
    s.pending = keep.concat(rest);
    Object.keys(synced).forEach(function (d) { delete s.localAdd[d]; });
  }
  async function syncAll(s) {
    await syncLedger(s);
    await flushPending(s);
    await sset({ [K_VOTE]: s });
    return Vote.summary(s);
  }
  function localAddOne(s, day, stance, prev) {
    if (!s.localAdd[day]) s.localAdd[day] = { support: 0, watch: 0 };
    if (prev === 'support' || prev === 'watch') {
      s.localAdd[day][prev] = Math.max(0, (s.localAdd[day][prev] || 0) - 1);
    }
    s.localAdd[day][stance] = (s.localAdd[day][stance] || 0) + 1;
  }

  /* ---------- 打卡提醒 ---------- */
  async function maybeRemind() {
    const s = await voteState();
    const cfg = s.config;
    if (!cfg.reminderEnabled) return;
    const day = Vote.dayKey();
    if (!Vote.needsCheckin(s.history, day)) return;
    if (cfg.reminderLastDay === day) return;
    /* 闹钟每 30 分钟醒一次，用「已到或已过设定小时」而不是等于：
     * 用户安装时刻未必整点，等于判断可能永远碰不上 20 点整。 */
    if (Vote.beijingHour() < cfg.reminderHour) return;
    cfg.reminderLastDay = day;
    s.config = cfg;
    await sset({ [K_VOTE]: s });
    try {
      chrome.notifications.create('bemvote-' + day, {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: 'TapeOut 涨粉神器 · $BEM 信仰者今天还没打卡',
        message: '连接钱包后为 $BEM 打卡：昵称、头像与一句随机激励话语会记入全网账本，按天累计。',
        contextMessage: '点击查看全网账本 · TapeOut 涨粉神器', priority: 1
      }, function () { void (chrome.runtime && chrome.runtime.lastError); });
    } catch (e) {}
  }
  function ensureVoteAlarm() {
    try {
      var vp = chrome.alarms.create(VOTE_ALARM, { delayInMinutes: 1, periodInMinutes: 30 });
      if (vp && typeof vp.catch === 'function') vp.catch(function () {}); // 1.5.23
    } catch (e) {}
  }
  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (a) {
      if (a && a.name === VOTE_ALARM) maybeRemind().catch(function () {});
    });
  }
  if (chrome.notifications && chrome.notifications.onClicked) {
    chrome.notifications.onClicked.addListener(function (id) {
      if (!/^bemvote-/.test(String(id || ''))) return;
      voteState().then(function (s) {
        try {
          chrome.tabs.create({ url: Vote.publicPage(s.config.ledgerBase), active: true }, function () {
            void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
          });
        } catch (e) {}
        try { chrome.notifications.clear(id, function () { void (chrome.runtime && chrome.runtime.lastError); }); } catch (e) {}
      }).catch(function () {}); // 1.5.29：解密失败等 rejection 不能变成 SW 未处理错误
    });
  }
  chrome.runtime.onInstalled.addListener(ensureVoteAlarm);
  chrome.runtime.onStartup.addListener(ensureVoteAlarm);
  ensureVoteAlarm();

  /* ---------- 消息路由 ---------- */
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^(WALLET_|ASSETS_|VOTE_)/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    (async function () {
      const s = await secrets();
      if (msg.type === 'WALLET_STATUS') {
        sendResponse(await walletStatus(await readBinding(), 'cache'));
      } else if (msg.type === 'WALLET_PROVIDERS') {
        const out = await runInPage({ action: 'list' });
        sendResponse(out && out.ok
          ? { ok: true, providers: out.providers || [], note: '' }
          : { ok: true, providers: [], note: (out && out.error) || '未检测到注入式钱包' });
      } else if (msg.type === 'WALLET_CONNECT') {
        const out = await runInPage({ action: 'connect', providerId: String(msg.providerId || '') });
        if (!out || !out.ok) { sendResponse({ ok: false, error: (out && out.error) || '钱包未连接' }); return; }
        const addr = Wallet.normalizeAddress(out.address);
        if (!addr) { sendResponse({ ok: false, error: '钱包返回的地址无效' }); return; }
        let chain = String(out.chainId || '');
        if (/^0x/i.test(chain)) chain = String(parseInt(chain, 16));
        const pname = out.providerId ? Wallet.providerName(out.providerId, out.providerId) : '注入式钱包';
        await saveBinding(addr, out.providerId || '', pname, chain);
        const b = await readBinding();
        sendResponse(await walletStatus(b, true));
      } else if (msg.type === 'WALLET_MANUAL') {
        const addr = Wallet.normalizeAddress(msg.address);
        if (!addr) { sendResponse({ ok: false, error: '地址格式不对（要 0x + 40 位十六进制）' }); return; }
        // 1.5.8：手动填地址时不知道钱包当前链，不谎报 chainId；资产按 BSC + X Layer 双链读取
        await saveBinding(addr, 'manual', '手动填写', '');
        sendResponse(await walletStatus(await readBinding(), true));
      } else if (msg.type === 'WALLET_CLEAR') {
        // 1.5.16：顺手清掉网页采集时代遗留的本机缓存，避免旧数据残留
        await sremove([K_BIND, K_ASSETS, K_TAPEUP_ASSETS, 'tapeupAssetsStatusV1', 'tapeupAutoTabV1']);
        sendResponse({ ok: true });
      } else if (msg.type === 'ASSETS_GET') {
        const b = await readBinding();
        if (!b) { sendResponse({ ok: false, error: '还没有连接钱包' }); return; }
        const a = await assetsOf(b, true);
        sendResponse({ ok: true, assets: a.assets, error: a.error });
      } else if (msg.type === 'VOTE_STATE') {
        const st = await voteState();
        sendResponse({ ok: true, summary: await syncAll(st) });
      } else if (msg.type === 'VOTE_SYNC') {
        const st = await voteState();
        sendResponse({ ok: true, summary: await syncAll(st) });
      } else if (msg.type === 'VOTE_CONFIG') {
        const st = await voteState();
        const next = Vote.normalizeConfig(Object.assign({}, st.config, msg.config || {}));
        // 改了提醒时间就允许当天再提醒一次，避免旧的 lastDay 把新设置压住
        if (next.reminderHour !== st.config.reminderHour || next.reminderEnabled !== st.config.reminderEnabled) {
          next.reminderLastDay = '';
        }
        st.config = next;
        await sset({ [K_VOTE]: st });
        sendResponse({ ok: true, summary: Vote.summary(st) });
      } else if (msg.type === 'VOTE_PROFILE') {
        /* 1.5.7：名片随时可改可存，且改动要立刻反映到当天已公开的信仰者墙。 */
        const binding = await readBinding();
        const st = await voteState();
        const profile = Vote.normalizeProfile({ name: msg.name, avatar: msg.avatar });
        // 留空昵称时与打卡口径一致，用地址遮罩生成默认名，避免「本机存空、墙上是默认名」
        if (!profile.name && binding) profile.name = Vote.defaultName(Wallet.checksumHint(binding.address));
        const day = Vote.dayKey();
        const changed = !!(profile.name !== st.profile.name || profile.avatar !== st.profile.avatar);
        st.profile = profile;
        await sset({ [K_PROFILE]: profile, [K_VOTE]: st });

        let wallUpdated = false, wallPending = false;
        if (changed && binding && st.history[day] === 'support') {
          const voter = await Wallet.walletVoterId(CRYPTO, binding.address, day);
          if (voter) {
            // 复用上次抽中的话语与时间，只换名片；服务端按当日身份哈希去重，
            // prev === stance 分支只 upsertSupporter，不重复计票、不改变连续打卡。
            const quote = String(st.lastQuote || BemQuotes.pick());
            const at = String(st.lastQuoteAt || new Date().toISOString());
            const payload = { day: day, stance: 'support', voterId: voter,
              name: profile.name, avatar: profile.avatar, quote: quote, at: at,
              clock: Vote.beijingClock(Date.parse(at) || Date.now()) };
            let ok = false;
            try {
              const j = await fetchJson(Vote.ledgerUrl(st.config.ledgerBase, '/api/vote'), {
                method: 'POST', headers: { 'content-type': 'application/json', Accept: 'application/json' },
                body: voteBody(payload)
              }, 6500);
              ok = applyLedgerJson(st, j);
            } catch (e) { st.lastError = String(e && e.message || e); }
            // 当天待补投队列里若已有旧名片，替换成最新这一份，避免联网后把旧名字写回去
            st.pending = st.pending.filter(function (p) { return !(p.day === day && p.stance === 'support'); });
            if (ok) {
              wallUpdated = true;
            } else {
              st.ledgerAvailable = false;
              st.pending.push(payload);   // 断网：交给 flushPending 联网后补投
              wallPending = true;
            }
            await sset({ [K_VOTE]: st });
          }
        }
        sendResponse({ ok: true, summary: Vote.summary(st),
          changed: changed, wallUpdated: wallUpdated, wallPending: wallPending });
      } else if (msg.type === 'VOTE_CAST') {
        const stance = String(msg.stance || '');
        if (Vote.STANCES.indexOf(stance) < 0) { sendResponse({ ok: false, error: '无效的立场' }); return; }
        // 1.5.6：钱包是打卡前置条件，后台自己判定，不信任 popup 传来的状态
        const binding = await readBinding();
        if (!binding) { sendResponse({ ok: false, error: '请先连接钱包，才能为 $BEM 打卡' }); return; }
        const st = await voteState();
        const day = Vote.dayKey();
        const prev = st.history[day] || '';
        const voter = await Wallet.walletVoterId(CRYPTO, binding.address, day);
        if (!voter) { sendResponse({ ok: false, error: '钱包地址无效，请重新连接' }); return; }
        const profile = Vote.normalizeProfile({
          name: msg.name != null ? msg.name : st.profile.name,
          avatar: msg.avatar != null ? msg.avatar : st.profile.avatar
        });
        // 没填昵称时给一个不含完整地址的默认名，避免公开账本出现空名片
        if (!profile.name) profile.name = Vote.defaultName(Wallet.checksumHint(binding.address));
        st.profile = profile;
        await sset({ [K_PROFILE]: profile });
        // 每次打卡从本机 10000 条库随机抽一句；popup「换一句」可指定同一库里的一句；
        // 联网失败补投时复用同一句，避免账本与弹窗显示不一致
        const quote = (typeof msg.quote === 'string' && msg.quote.length)
          ? msg.quote.replace(/[<>]/g, '').slice(0, 80)
          : BemQuotes.pick();
        const at = new Date().toISOString();
        st.lastQuote = quote;
        st.lastQuoteAt = at;
        st.history[day] = stance;
        const payload = { day: day, stance: stance, voterId: voter, name: profile.name,
          avatar: profile.avatar, quote: quote, at: at, clock: Vote.beijingClock() };
        let posted = false;
        try {
          const j = await fetchJson(Vote.ledgerUrl(st.config.ledgerBase, '/api/vote'), {
            method: 'POST', headers: { 'content-type': 'application/json', Accept: 'application/json' },
            body: voteBody(payload)
          }, 6500);
          if (applyLedgerJson(st, j)) {
            delete st.localAdd[day];
            st.pending = st.pending.filter(function (p) { return p.day !== day; });
            posted = true;
          }
        } catch (e) { st.lastError = String(e && e.message || e); }
        if (!posted) {
          st.ledgerAvailable = false;
          localAddOne(st, day, stance, prev);
          st.pending = st.pending.filter(function (p) { return p.day !== day; });
          st.pending.push(payload);
        }
        await sset({ [K_VOTE]: st });
        sendResponse({ ok: true, summary: Vote.summary(st), posted: posted });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    })().catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
    return true; // 异步回包
  });
})();

/* =====================================================================
 * 1.5.26：X 增长计划（每日 40 发推 / 1000 评论）独立模块
 * ---------------------------------------------------------------------
 * 只在本机统计与提醒：辅助动作（打开发推预填 / 写入回复框）触发 +1，
 * 推荐清单从 followData 里已采到的公开「大 V」资料导入，不新增权限 /
 * 域名 / 第三方接收方，不发请求、不读凭证、不自动发帖或评论。
 * 独立 IIFE + 独立 listener，与 WALLET_ / VOTE_ / PRICE_ 路由完全解耦。
 * ===================================================================== */
(function growthModule() {
  if (typeof GrowthCore === 'undefined') {
    try { if (typeof importScripts === 'function') importScripts('growth-core.js'); } catch (e) {}
  }
  if (typeof GrowthCore === 'undefined') return;

  const K_GROWTH = 'tapeGrowthStateV1';
  const K_FOLLOW = 'followData';
  const GROWTH_ALARM = 'tapeGrowthDailyCheck';
  const K_LOG_DAYS = 'tapeGrowthLogDays';

  function gget(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (o) {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(o || {});
      }); } catch (e) { resolve({}); }
    });
  }
  function gset(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      }); } catch (e) { resolve(false); }
    });
  }
  // 增长计划的读-改-写都串行执行（放在最前面：启动时 ensureGrowthAlarm 就会用到）
  let growthChain = Promise.resolve();
  function growthSerial(fn) {
    const next = growthChain.then(fn, fn);
    growthChain = next.catch(function () {});
    return next;
  }
  async function growthState() {
    const r = await gget([K_GROWTH]);
    const s = GrowthCore.normalizeState(r[K_GROWTH], Date.now());
    // 跨天 / 首次加载时把规范后的状态写回，保证历史与今日计数一致
    if (!r[K_GROWTH] || JSON.stringify(GrowthCore.normalizeState(r[K_GROWTH], Date.now())) !==
        JSON.stringify(r[K_GROWTH])) {
      await gset({ [K_GROWTH]: s });
    }
    return s;
  }
  /* 1.5.28：发送日志降级存储（数据库打不开时临时用），每天一个键，留最近 90 天；主路径在 IndexedDB */
  function gremove(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.remove(keys, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      }); } catch (e) { resolve(false); }
    });
  }
  /* 1.5.28：发送日志存进扩展自己的本地数据库（IndexedDB）：刷新、重启浏览器、重载扩展都不丢。
   * 数据库打不开时（极少见）临时落到 chrome.storage.local，下次能打开时自动搬进数据库。 */
  const K_LOG_REV = 'tapeGrowthLogRev';     // 只存一个时间戳，用来通知面板「有新日志」
  const LogDB = (typeof indexedDB !== 'undefined' && indexedDB && typeof IDBKeyRange !== 'undefined')
    ? GrowthCore.createLogDB(indexedDB, IDBKeyRange) : null;
  async function appendLogToStorage(e) {
    const key = GrowthCore.logKey(e.day);
    const r = await gget([key, K_LOG_DAYS]);
    const days = GrowthCore.logDays(r[K_LOG_DAYS], e.day);
    await gset({ [key]: GrowthCore.appendLog(r[key], e), [K_LOG_DAYS]: days.keep });
    if (days.drop.length) await gremove(days.drop.map(GrowthCore.logKey));
  }
  async function appendGrowthLog(input) {
    const e = GrowthCore.logEntry(input, Date.now());
    let saved = false;
    if (LogDB) { try { await LogDB.add([e]); saved = true; } catch (err) {} }
    if (!saved) await appendLogToStorage(e);
    await gset({ [K_LOG_REV]: Date.now() });
    return e;
  }
  /* 把 chrome.storage 里的日志（旧版 / 数据库打不开时的临时记录）搬进数据库 */
  async function migrateGrowthLog() {
    if (!LogDB) return 0;
    const r = await gget([K_LOG_DAYS]);
    const days = Array.isArray(r[K_LOG_DAYS]) ? r[K_LOG_DAYS] : [];
    if (!days.length) return 0;
    const keys = days.map(GrowthCore.logKey);
    const got = await gget(keys);
    let all = [];
    keys.forEach(function (k) { if (Array.isArray(got[k])) all = all.concat(got[k]); });
    if (all.length) await LogDB.add(all);
    await gremove(keys.concat([K_LOG_DAYS]));
    if (all.length) await gset({ [K_LOG_REV]: Date.now() });
    return all.length;
  }
  async function pruneGrowthLog() {
    if (!LogDB) return;
    try { await LogDB.pruneBefore(Date.now() - GrowthCore.DEFAULTS.logKeepDays * 86400000); } catch (e) {}
  }
  async function readGrowthLog(wantDay) {
    const today = GrowthCore.dayKey(Date.now());
    const okDay = /^\d{4}-\d{2}-\d{2}$/.test(String(wantDay || ''));
    if (LogDB) {
      try {
        await migrateGrowthLog();
        const days = GrowthCore.logDays(await LogDB.days(), today, GrowthCore.DEFAULTS.logKeepDays).keep;
        const day = okDay ? String(wantDay) : days[0];
        return { day: day, days: days, entries: await LogDB.byDay(day), total: await LogDB.count(), store: 'indexeddb' };
      } catch (e) {}
    }
    const r = await gget([K_LOG_DAYS]);
    const days = GrowthCore.logDays(r[K_LOG_DAYS], today).keep;
    const day = okDay ? String(wantDay) : days[0];
    const key = GrowthCore.logKey(day);
    const got = await gget([key]);
    const entries = Array.isArray(got[key]) ? got[key] : [];
    return { day: day, days: days, entries: entries, total: entries.length, store: 'storage' };
  }
  async function saveState(s) {
    s.updatedAt = Date.now();
    await gset({ [K_GROWTH]: s });
    return GrowthCore.summary(s, Date.now());
  }

  /* ---------- 监督提醒（北京时间，30 分钟一查，未达标每天只提醒一次） ---------- */
  function growthNotify(id, text, priority) {
    try {
      chrome.notifications.create(id, {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: text.title, message: text.message, contextMessage: text.contextMessage, priority: priority
      }, function () { void (chrome.runtime && chrome.runtime.lastError); });
    } catch (e) {}
  }
  async function maybeGrowthRemind() {
    let s = await growthState();
    // 1.5.28：定时提醒（可设多个时间点 + 到点应完成的百分比）
    const due = GrowthCore.dueReminder(s, Date.now());
    if (due) {
      s = GrowthCore.markReminders(s, due.covers, Date.now());
      const sum = await saveState(s);
      if (due.reasons.length) {
        growthNotify('tapegrowth-' + s.today.day + '-' + due.time.replace(':', ''),
          GrowthCore.reminderText(due.reasons, sum, due), 1);
      }
      return;
    }
    // 提醒时间之前，明显落后节奏时最多 3 小时提醒一次
    const pr = GrowthCore.paceReminderReasons(s, Date.now());
    if (!pr.length) return;
    s.config.paceLastAt = Date.now();
    const sum = await saveState(s);
    growthNotify('tapegrowth-pace-' + Date.now(), GrowthCore.paceReminderText(pr, sum), 0);
  }
  /* 每 30 分钟兜底检查一次；另外按下一个提醒时间设一个精确闹钟，到点准时响 */
  const GROWTH_ALARM_AT = 'tapeGrowthReminderAt';
  async function scheduleGrowthReminder(state) {
    try {
      const s = state || await growthState();
      const at = GrowthCore.nextReminderAt(s, Date.now());
      if (!at) { chrome.alarms.clear(GROWTH_ALARM_AT, function () { void (chrome.runtime && chrome.runtime.lastError); }); return; }
      const p = chrome.alarms.create(GROWTH_ALARM_AT, { when: at + 1000 });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }
  async function growthTick() {
    await maybeGrowthRemind();
    await scheduleGrowthReminder();
    try { await migrateGrowthLog(); } catch (e) {}
    await pruneGrowthLog();
  }
  function ensureGrowthAlarm() {
    try {
      var p = chrome.alarms.create(GROWTH_ALARM, { delayInMinutes: 1, periodInMinutes: 30 });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
    growthSerial(async function () {
      await scheduleGrowthReminder();
      try { await migrateGrowthLog(); } catch (e) {}
    }).catch(function () {});
  }
  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (a) {
      if (a && (a.name === GROWTH_ALARM || a.name === GROWTH_ALARM_AT)) growthSerial(growthTick).catch(function () {});
    });
  }
  if (chrome.notifications && chrome.notifications.onClicked) {
    chrome.notifications.onClicked.addListener(function (id) {
      if (!/^tapegrowth-/.test(String(id || ''))) return;
      try { chrome.tabs.create({ url: chrome.runtime.getURL('growth.html'), active: true }, function () {
        void (chrome.runtime && chrome.runtime.lastError);
      }); } catch (e) {}
      try { chrome.notifications.clear(id, function () { void (chrome.runtime && chrome.runtime.lastError); }); } catch (e) {}
    });
  }
  chrome.runtime.onInstalled.addListener(ensureGrowthAlarm);
  chrome.runtime.onStartup.addListener(ensureGrowthAlarm);
  ensureGrowthAlarm();


  /* ---------- 消息路由 ---------- */
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^GROWTH_/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    // 1.5.28：所有「读-改-写」串行执行，「写入回复框」紧接着「点回复」时两条不会互相覆盖
    growthSerial(async function () {
      const t = String(msg.type || '');
      if (t === 'GROWTH_STATE') {
        const s = await growthState();
        sendResponse({ ok: true, summary: GrowthCore.summary(s, Date.now()) });
      } else if (t === 'GROWTH_RECORD') {
        const kind = String(msg.kind || '');
        if (GrowthCore.KINDS.indexOf(kind) < 0) { sendResponse({ ok: false, error: '无效的计数类型' }); return; }
        const s = await growthState();
        // 1.5.28：target 是帖子作者，清单里的大 V 由 record() 自动记进度（不再二次 markTargetDone）
        // 1.5.28：准备好内容只记「待发送」，检测到 X 发送成功才 +1
        const r = GrowthCore.prepare(s, kind, msg.ref, Date.now(), { target: msg.target, post: msg.post });
        const summary = await saveState(r.state);
        sendResponse({ ok: true, counted: r.counted, reason: r.reason, attributed: !!r.attributed, summary: summary });
      } else if (t === 'GROWTH_SENT') {
        // 1.5.28：growth-watch.js 旁听到用户点了 X 自己的「发布 / 回复」按钮
        const kind = String(msg.kind || '');
        if (GrowthCore.KINDS.indexOf(kind) < 0) { sendResponse({ ok: false, error: '无效的计数类型' }); return; }
        // status：ok = X 确认发送成功（才计数）；fail = X 报错；unknown = 15 秒没结果。后两种只进日志
        const status = msg.status == null ? 'ok' : String(msg.status);
        const s = await growthState();
        let r = { state: s, counted: false, confirmed: false, reason: status };
        if (status === 'ok') r = GrowthCore.recordSent(s, kind, { target: msg.target, post: msg.post }, Date.now());
        const summary = status === 'ok' ? await saveState(r.state) : GrowthCore.summary(s, Date.now());
        await appendGrowthLog({ at: msg.at, kind: kind, status: status,
          reason: status === 'ok' ? (msg.reason || r.reason) : msg.reason,
          source: 'send', target: msg.target, post: msg.post, text: msg.text,
          counted: !!r.counted, confirmed: !!r.confirmed });
        sendResponse({ ok: true, counted: !!r.counted, confirmed: !!r.confirmed, reason: r.reason, summary: summary });
      } else if (t === 'GROWTH_LOG') {
        const g = await readGrowthLog(msg.day);
        sendResponse({ ok: true, day: g.day, days: g.days, entries: g.entries, total: g.total, store: g.store,
          stats: GrowthCore.logStats(g.entries) });
      } else if (t === 'GROWTH_LOG_CLEAR') {
        if (LogDB) { try { await LogDB.clear(); } catch (e) {} }
        const r = await gget([K_LOG_DAYS]);
        const days = Array.isArray(r[K_LOG_DAYS]) ? r[K_LOG_DAYS] : [];
        await gremove(days.map(GrowthCore.logKey).concat([K_LOG_DAYS]));
        await gset({ [K_LOG_REV]: Date.now() });
        sendResponse({ ok: true });
      } else if (t === 'GROWTH_TARGET_ADD') {
        const s = await growthState();
        const r = GrowthCore.addTarget(s, msg.handle, msg.name, Date.now());
        sendResponse({ ok: r.ok, reason: r.reason, summary: await saveState(r.state) });
      } else if (t === 'GROWTH_TARGET_REMOVE') {
        const s = await growthState();
        const r = GrowthCore.removeTarget(s, msg.handle, Date.now());
        sendResponse({ ok: r.ok, summary: await saveState(r.state) });
      } else if (t === 'GROWTH_CONFIG') {
        let s = await growthState();
        const before = JSON.stringify(s.config.reminders) + s.config.reminderEnabled;
        const next = GrowthCore.normalizeConfig(Object.assign({}, s.config, msg.config || {}));
        if (next.paceReminder !== s.config.paceReminder) next.paceLastAt = 0;
        s.config = next;
        // 1.5.28：改了提醒时间 / 开关后，今天已经过去的时间点不补响，只等之后的
        if (JSON.stringify(next.reminders) + next.reminderEnabled !== before) s = GrowthCore.skipPastReminders(s, Date.now());
        const summary = await saveState(s);
        await scheduleGrowthReminder(s);
        sendResponse({ ok: true, summary: summary });
      } else if (t === 'GROWTH_IMPORT') {
        const r = await gget([K_GROWTH, K_FOLLOW]);
        const s = GrowthCore.normalizeState(r[K_GROWTH], Date.now());
        const result = GrowthCore.importBigV(s, r[K_FOLLOW], Date.now());
        const summary = await saveState(result.state);
        sendResponse({ ok: true, added: result.added, updated: result.updated,
          removed: result.removed || 0, total: result.total, summary: summary });
      } else if (t === 'GROWTH_TARGET_DONE') {
        // 1.5.28：「手动记一条」= 给这个大 V 记进度 + 算一条评论（2 分钟内已自动计到则合并）
        const s = await growthState();
        const d = GrowthCore.manualComment(s, msg.handle, Date.now());
        const summary = await saveState(d.state);
        if (d.counted) {
          await appendGrowthLog({ kind: 'comment', status: 'ok', reason: 'mark', source: 'mark',
            target: msg.handle, text: '', counted: true });
        }
        sendResponse({ ok: d.ok, counted: d.counted, reason: d.reason, summary: summary });
      } else if (t === 'GROWTH_CLEAR_TARGETS') {
        const s = await growthState();
        const summary = await saveState(GrowthCore.clearTargets(s, Date.now()));
        sendResponse({ ok: true, summary: summary });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    }).catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
    return true;
  });
})();

/* =====================================================================
 * 1.5.38：今日热点（定时检索 + 按题材改写）独立模块
 * ---------------------------------------------------------------------
 * 「定时检索」= chrome.alarms 每 N 分钟让已打开的 X 标签读一次页面上 X
 * 自己已渲染的帖子，加上 MAIN world 被动旁听到的 X 自己加载的响应，合并
 * 去重、算热度、打题材标签，全部落本机 chrome.storage.local。
 * 不主动向 X 发请求、不重放请求、不改参数、不读凭证、不自动发帖评论。
 * 只有用户点「生成改写」才会把选中的那条公开帖子正文 + 用户自己设置的
 * 提示词发给他自己选定的 AI 服务（优先 DeepSeek），Key 不出设置页。
 * 独立 IIFE + 独立 listener，不与 GROWTH_ / GROK_ / WALLET_ 路由耦合。
 * ===================================================================== */
(function hotModule() {
  if (typeof HotCore === 'undefined') {
    try { if (typeof importScripts === 'function') importScripts('hot-core.js'); } catch (e) {}
  }
  if (typeof HotCore === 'undefined') return;

  const K_HOT = 'tapeHotStateV1';
  const HOT_ALARM = 'tapeHotScan';
  let hotChain = Promise.resolve();
  let lastIngestWrite = 0;
  let manualScanUntil = 0;   // 「立即检索」后 30 秒内允许补采，关闭定时时也尊重用户主动操作

  function hotSerial(fn) {
    const next = hotChain.then(fn, fn);
    hotChain = next.catch(function () {});
    return next;
  }
  function hget(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (o) {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(o || {});
      }); } catch (e) { resolve({}); }
    });
  }
  function hset(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      }); } catch (e) { resolve(false); }
    });
  }
  async function hotState() {
    const r = await hget([K_HOT]);
    return HotCore.normalizeState(r[K_HOT], Date.now());
  }
  async function saveHot(s) {
    s.updatedAt = Date.now();
    await hset({ [K_HOT]: s });
    return HotCore.summary(s, Date.now());
  }
  function hotNotify(txt) {
    try {
      chrome.notifications.create('tapehot-' + Date.now(), {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: txt.title, message: txt.message, contextMessage: txt.contextMessage, priority: 0
      }, function () { void (chrome.runtime && chrome.runtime.lastError); });
    } catch (e) {}
  }

  /* 定时检索：只向已经打开的 X 标签发一条「读本页已渲染帖子」的内部消息。
   * 浏览器没开 X 时不新建标签、不打扰用户，保留上次榜单并标注时间。 */
  async function scanTabs() {
    let tabs = [];
    try {
      tabs = (await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })) || [];
    } catch (e) { tabs = []; }
    let scanned = 0, alive = 0;
    for (const t of tabs.slice(0, 4)) {
      if (!t || typeof t.id !== 'number') continue;
      try {
        const r = await new Promise(function (resolve) {
          try {
            chrome.tabs.sendMessage(t.id, { type: 'HOT_SCAN' }, function (resp) {
              void (chrome.runtime && chrome.runtime.lastError);
              resolve(resp || null);
            });
          } catch (e) { resolve(null); }
          setTimeout(function () { resolve(null); }, 3000);
        });
        if (r && r.ok) { alive++; scanned += Number(r.scanned) || 0; }
      } catch (e) {}
    }
    const s = await hotState();
    s.lastScanAt = Date.now();
    await hset({ [K_HOT]: s });
    return { tabs: alive, scanned: scanned, noTab: tabs.length === 0, lastScanAt: s.lastScanAt };
  }
  /* 只读写 alarm，不进 hotSerial：HOT_CONFIG / HOT_CLEAR 会 await 它，
   * 保证回包前新频率的闹钟已经建好，也不会和消息串行链互相等待。 */
  async function ensureHotAlarm(forceConfig) {
    let cfg = forceConfig;
    if (!cfg) {
      try { cfg = (await hotState()).config; } catch (e) { cfg = HotCore.DEFAULTS; }
    }
    try {
      if (!cfg.enabled) {
        chrome.alarms.clear(HOT_ALARM, function () { void (chrome.runtime && chrome.runtime.lastError); });
        return;
      }
      const p = chrome.alarms.create(HOT_ALARM, {
        delayInMinutes: 1, periodInMinutes: cfg.intervalMinutes
      });
      if (p && typeof p.catch === 'function') await p.catch(function () {});
    } catch (e) {}
  }
  if (chrome.alarms && chrome.alarms.onAlarm) {
    chrome.alarms.onAlarm.addListener(function (a) {
      if (!a || a.name !== HOT_ALARM) return;
      hotSerial(async function () {
        const s = await hotState();
        if (!s.config.enabled) return;
        const r = await scanTabs();
        if (s.config.notify && r.scanned > 0) {
          const sum = HotCore.summary(s, Date.now());
          hotNotify(HotCore.notifyText(sum, sum.top && sum.top[0]));
        }
      }).catch(function () {});
    });
  }
  if (chrome.notifications && chrome.notifications.onClicked) {
    chrome.notifications.onClicked.addListener(function (id) {
      if (!/^tapehot-/.test(String(id || ''))) return;
      try { chrome.tabs.create({ url: chrome.runtime.getURL('hot.html'), active: true }, function () {
        void (chrome.runtime && chrome.runtime.lastError);
      }); } catch (e) {}
      try { chrome.notifications.clear(id, function () { void (chrome.runtime && chrome.runtime.lastError); }); } catch (e) {}
    });
  }
  if (chrome.runtime.onInstalled) chrome.runtime.onInstalled.addListener(function () { ensureHotAlarm().catch(function () {}); });
  if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(function () { ensureHotAlarm().catch(function () {}); });
  ensureHotAlarm().catch(function () {});

  /* 改写用的供应商：热点模块优先 DeepSeek（用户可在 AI 设置里自定义提示词），
   * 只有显式选了 xAI API 且填了 xAI Key 才走 xAI；没 Key 一律不调用。 */
  function pickRewriteProvider(cfg) {
    const mode = String(cfg.grokMode || 'auto').toLowerCase();
    const ds = String(cfg.deepseekApiKey || '').trim();
    const xa = String(cfg.grokApiKey || '').trim();
    if (mode === 'api' && xa) return 'xai';
    if (ds) return 'deepseek';
    if (xa) return 'xai';
    return '';
  }
  async function rewriteHot(msg) {
    const cfg = await getGrokConfig();
    const provider = pickRewriteProvider(cfg);
    if (!provider) {
      throw new Error('还没有填 AI API Key。请点插件图标 →「AI 设置」把运行模式切到 DeepSeek API（或 xAI API）并填入 Key，提示词也在那里改。');
    }
    const s = await hotState();
    const id = String(msg.id || '');
    let item = s.items[id] || null;
    if (!item && msg.item && typeof msg.item === 'object') item = HotCore.cleanTweet(msg.item, Date.now());
    if (!item) throw new Error('这条热点已经不在本机缓存里了，请重新检索后再改写。');
    const style = HotCore.isStyle(msg.style) ? msg.style : 'opinion';
    const src = {
      id: item.id, author: item.author, text: item.text,
      topic: item.topic || HotCore.classify(item.text),
      topicLabel: HotCore.topicLabel(item.topic)
    };
    const prompt = HotCore.buildPrompt(cfg.hotPrompt || HotCore.DEFAULT_HOT_PROMPT, {
      post: src.text, topic: src.topic, topicLabel: src.topicLabel,
      style: style, styleLabel: HotCore.styleLabel(style),
      author: src.author, extra: String(msg.extra || '').slice(0, 300)
    });
    const messages = [
      { role: 'system', content: '你是中文 X 内容改写助手。只输出 JSON（JSON only），不解释过程，不编造事实。' },
      { role: 'user', content: prompt }
    ];
    const aiCfg = Object.assign({}, cfg, { aiProvider: provider });
    const r = await callGrok(messages, 900, aiCfg);
    const variants = HotCore.parseRewrite(r.text);
    if (!variants.length) throw new Error('AI 没返回可用的改写文案，可换一个题材风格或在提示词里明确要求输出 3 条。');
    const entry = HotCore.rewriteEntry(src, style, variants, Date.now());
    entry.provider = provider;
    entry.model = r.model || '';
    const next = HotCore.withRewrite(s, entry, Date.now());
    return { variants: variants, entry: entry, provider: provider, model: r.model || '',
      summary: await saveHot(next) };
  }

  /* ---------- 消息路由 ---------- */
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^HOT_/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    hotSerial(async function () {
      const t = String(msg.type || '');
      if (t === 'HOT_STATE') {
        const s = await hotState();
        const cfg = await getGrokConfig();
        sendResponse({ ok: true, summary: HotCore.summary(s, Date.now()),
          provider: pickRewriteProvider(cfg),
          hasPrompt: !!String(cfg.hotPrompt || '').trim() });
      } else if (t === 'HOT_LIST') {
        const s = await hotState();
        const items = HotCore.rank(s, Date.now(), {
          topic: msg.topic || 'all', sort: msg.sort || 'hot',
          limit: msg.limit || 40, hours: msg.hours || s.config.windowHours,
          minScore: msg.minScore == null ? s.config.minScore : msg.minScore
        });
        sendResponse({ ok: true, items: items, day: s.day,
          lastScanAt: s.lastScanAt, history: s.history, rewrites: s.rewrites.slice(-30),
          trends: HotCore.trendsOf(s, Date.now(), { limit: msg.trendLimit || 30 }),
          trendSummary: HotCore.trendSummary(s, Date.now()) });
      } else if (t === 'HOT_INGEST') {
        const s = await hotState();
        // 关掉定时检索后，页面被动旁听不再写本机榜单；只有用户点了「立即检索」的 30 秒窗口才补采
        if (s.config.enabled === false && Date.now() > manualScanUntil) {
          sendResponse({ ok: true, skipped: true, total: Object.keys(s.items).length,
            summary: HotCore.summary(s, Date.now()) });
          return;
        }
        const r = HotCore.ingest(s, msg.items, Date.now());
        // 页面每 20 秒会补扫一次，纯 seenAt 更新节流写盘，避免无意义的存储抖动
        if (r.added || Date.now() - lastIngestWrite > 15000) {
          lastIngestWrite = Date.now();
          await hset({ [K_HOT]: r.state });
        }
        sendResponse({ ok: true, added: r.added, updated: r.updated, total: r.total,
          summary: HotCore.summary(r.state, Date.now()) });
      } else if (t === 'HOT_TRENDS') {
        // 1.5.40：Explore 页趋势词快照，同样遵守「关闭定时后不落盘」的口径
        const s = await hotState();
        if (s.config.enabled === false && Date.now() > manualScanUntil) {
          sendResponse({ ok: true, skipped: true, summary: HotCore.summary(s, Date.now()) });
          return;
        }
        const r = HotCore.ingestTrends(s, msg.items, Date.now());
        await hset({ [K_HOT]: r.state });
        sendResponse({ ok: true, added: r.added, snapshots: r.total,
          trends: HotCore.trendsOf(r.state, Date.now(), { limit: 30 }),
          summary: HotCore.summary(r.state, Date.now()) });
      } else if (t === 'HOT_SCAN') {
        manualScanUntil = Date.now() + 30000;
        const r = await scanTabs();
        const s = await hotState();
        sendResponse({ ok: true, tabs: r.tabs, scanned: r.scanned, noTab: r.noTab,
          lastScanAt: r.lastScanAt, summary: HotCore.summary(s, Date.now()) });
      } else if (t === 'HOT_CONFIG') {
        const s = await hotState();
        s.config = HotCore.normalizeConfig(Object.assign({}, s.config, msg.config || {}));
        if (s.config.enabled === false) manualScanUntil = 0;   // 关掉定时即撤销之前的手动补采窗口
        const summary = await saveHot(s);
        await ensureHotAlarm(s.config);
        sendResponse({ ok: true, summary: summary });
      } else if (t === 'HOT_REWRITE') {
        const r = await rewriteHot(msg);
        sendResponse({ ok: true, variants: r.variants, entry: r.entry,
          provider: r.provider, model: r.model, summary: r.summary });
      } else if (t === 'HOT_REWRITES') {
        const s = await hotState();
        sendResponse({ ok: true, entries: s.rewrites.slice(-30).reverse() });
      } else if (t === 'HOT_CLEAR') {
        const s = HotCore.emptyState(Date.now());
        s.config = (await hotState()).config;
        await ensureHotAlarm(s.config);
        sendResponse({ ok: true, summary: await saveHot(s) });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    }).catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
    return true;
  });
})();

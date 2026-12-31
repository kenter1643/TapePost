'use strict';

// 已取消「需去水印作者 UID」列表；图片/视频都改由全局开关控制。
// 换用新 key，让旧版保存的 alwaysInpaint / watermarkUids 自动失效，避免旧设置盖掉新默认值。
const PAGE_DEFAULTS = (typeof TapeAI !== 'undefined' && TapeAI.PAGE_MODE_DEFAULTS)
  ? TapeAI.PAGE_MODE_DEFAULTS : {};

const DEFAULTS = Object.assign({
  inpaintImages: true,
  hd4k: true,
  inpaintVideo: true,
  xDomain: 'x.com',
  hashMode: 'truncate',
  appendSignature: false,
  appendSource: false,
  enableAiComment: true,
  replyInputSelector: '',  // 空 = 用 sites.js 内置的 X 回复框选择器
  commentPrompt: '',       // 空 = 用 grok.js 内置默认提示词
  verifyPrompt: '',
  hotPrompt: '',           // 1.5.38：空 = 用 HotCore.DEFAULT_HOT_PROMPT
  enabledSites: {},
  grokModeMigrated141: false, // 1.4.1：旧 page 设置只自动升级一次
  // 1.4.3：临时文件策略
  autoDownloadBackup: false,  // 转发时自动下载图片备份（默认F）
  tmpCleanup: true,           // 到期自动清理
  tmpKeepMinutes: 30,         // 0 = 不自动清理
  // 1.4.5：AI 评论末尾的生态推广尾巴（默认关闭，用户显式勾选才生效）
  promoEnabled: false,
  promoTarget: 'both',        // both | tapeout | bem
  promoCustomTapeOut: '',     // 每行一句；留空用内置话术
  promoCustomBEM: '',
  // 1.5.49：蓝V新人合规回复术语
  bluevQuickButtons: true,
  bluevCustom: '',
  grokFastMode: true,            // AI 评论非思考快速模式
  commentCount: 5,               // 1.5.15：每次生成的候选条数（1~10，默认 5）
  commentStyle: 'auto',          // 1.5.54：AI 评论风格预设（auto = 多风格混搭）
  xViews: true                   // 1.5.59：X 帖子访问量徽标（按热度分色）
}, PAGE_DEFAULTS);

// 1.5.54：与 grok.js TapeAI.COMMENT_STYLES 同一套 key，非法值一律回落 auto
const COMMENT_STYLE_KEYS = ['auto', 'quick', 'detailed', 'friendly', 'professional', 'humorous', 'sharp', 'question'];
function commentStyleFromUi() {
  const el = document.getElementById('commentStyle');
  const v = el ? el.value : 'auto';
  return COMMENT_STYLE_KEYS.indexOf(v) >= 0 ? v : 'auto';
}

// 页面模式的文本配置项；选择器全部可改，X 改版时不用升版本
const PAGE_TEXT_IDS = [
  'grokPageUrl', 'grokPageInputSel', 'grokPageSendSel', 'grokPageRootSel', 'grokPageAnswerSel',
  'grokPageQuietMs', 'grokPageTimeoutMs', 'grokPageMaxChars'
];

// 密钥 / 接口配置只放 storage.local：不同步到其它设备，也不随源码分发
const GROK_SECRET_DEFAULTS = {
  grokApiKey: '',
  grokProtocol: 'chat',
  grokBaseUrl: 'https://api.x.ai/v1',
  grokModel: 'grok-4.3',
  grokTemperature: 0.7,
  // 1.5.3：DeepSeek 与 xAI 的密钥 / 模型 / 网关完全分开存，互不覆盖
  deepseekApiKey: '',
  deepseekModel: 'deepseek-v4-flash',
  deepseekBaseUrl: 'https://api.deepseek.com',
  deepseekTemperature: 0.7,
  deepseekJsonMode: true
};

// 站点列表与 sites.js 共用同一份配置，避免两处维护
const SITE_LIST = (typeof SITE_PROFILES !== 'undefined')
  ? Object.keys(SITE_PROFILES).map((id) => ({ id, label: SITE_PROFILES[id].label }))
  : [
    { id: 'weibo', label: '微博' }, { id: 'zhihu', label: '知乎' },
    { id: 'wechat', label: '微信公众号' }, { id: 'bilibili', label: 'B站动态' },
    { id: 'douban', label: '豆瓣广播' }, { id: 'xiaohongshu', label: '小红书' },
    { id: 'x', label: 'X（推文）' }
  ];

/*
 * 1.4.4：统一发消息通道，消除 chrome://extensions 里的
 * "Unchecked runtime.lastError: The message port closed before a response was received"。
 * popup 随时可能被用户关掉；若端口在后台 sendResponse 之前关闭，回调里
 * 不读取 chrome.runtime.lastError 就会被 Chrome 记成扩展错误。
 * 所有发往后台的消息都走这里，并在回调第一行同步读取 lastError。
 */
function sendBg(msg, cb, _try) {
  const done = (typeof cb === 'function') ? cb : function () {};
  const n = _try || 0;
  /* 1.5.11：后台 service worker 冷启动时第一条消息可能丢，自动退避重试，
   * 避免弹窗一打开就报「连接断开 / 读取中」而必须重新打开。 */
  const retryable = (err) => /Receiving end does not exist|Could not establish connection/i
    .test(String((err && err.message) || err || ''));
  const retry = (err) => {
    if (n < 3 && retryable(err)) {
      setTimeout(() => sendBg(msg, done, n + 1), 200 * (n + 1));
      return true;
    }
    return false;
  };
  try {
    chrome.runtime.sendMessage(msg, function (resp) {
      const err = chrome.runtime && chrome.runtime.lastError; // 必须同步读取
      if (err && retry(err)) return;
      try { done(resp || null, err || null); } catch (e) {}
    });
  } catch (e) {
    if (retry(e)) return;
    try { done(null, e); } catch (e2) {}
  }
}

// ---------- Grok 设置 ----------
const DEFAULT_PROMPTS = (typeof TapeAI !== 'undefined')
  ? { commentPrompt: TapeAI.DEFAULT_COMMENT_PROMPT, verifyPrompt: TapeAI.DEFAULT_VERIFY_PROMPT,
      hotPrompt: (typeof HotCore !== 'undefined' && HotCore.DEFAULT_HOT_PROMPT) || '' }
  : { commentPrompt: '', verifyPrompt: '', hotPrompt: (typeof HotCore !== 'undefined' && HotCore.DEFAULT_HOT_PROMPT) || '' };

/* 提示词显示默认值，但「没改过」时存空串 —— 以后升级内置提示词能自动生效 */
function renderPrompt(id, stored) {
  const el = document.getElementById(id);
  if (!el) return;
  el.dataset.wbxDefault = DEFAULT_PROMPTS[id] || '';
  el.value = stored || el.dataset.wbxDefault;
}

function promptToStore(id) {
  const el = document.getElementById(id);
  if (!el) return '';
  return (el.value === (el.dataset.wbxDefault || '')) ? '' : el.value;
}

function readGrokSecrets() {
  return {
    grokApiKey: (document.getElementById('grokKey') || {}).value || '',
    grokProtocol: (document.getElementById('grokProtocol') || {}).value || 'chat',
    grokBaseUrl: (document.getElementById('grokBaseUrl') || {}).value || GROK_SECRET_DEFAULTS.grokBaseUrl,
    grokModel: (document.getElementById('grokModel') || {}).value || GROK_SECRET_DEFAULTS.grokModel,
    grokTemperature: 0.7,
    // 1.5.3：DeepSeek 专属配置
    deepseekApiKey: (document.getElementById('deepseekKey') || {}).value || '',
    deepseekModel: (document.getElementById('deepseekModel') || {}).value || GROK_SECRET_DEFAULTS.deepseekModel,
    deepseekBaseUrl: (document.getElementById('deepseekBaseUrl') || {}).value || GROK_SECRET_DEFAULTS.deepseekBaseUrl,
    deepseekTemperature: 0.7,
    deepseekJsonMode: (document.getElementById('deepseekJsonMode') || { checked: true }).checked !== false
  };
}

function saveGrokSecrets() {
  return new Promise((resolve) => {
    const secrets = readGrokSecrets();
    try { chrome.storage.local.set(secrets, () => {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
      resolve(secrets);
    }); }
    catch (e) { resolve(secrets); }
  });
}

/* 1.5.3：只有选了 DeepSeek 模式才展开专属配置块，其余模式保持设置页紧凑 */
function syncDeepseekPanel() {
  const box = document.getElementById('deepseekCfg');
  if (!box) return;
  const mode = String((document.getElementById('grokMode') || {}).value || 'auto');
  box.hidden = mode !== 'deepseek';
  // 1.5.15：DeepSeek / xAI API 模式用不到 X 网页 Grok 标签，别再露出「打开 Grok 页面」这类入口
  const apiOnly = mode === 'deepseek' || mode === 'api';
  ['openGrok', 'resetGrokTab'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.style.display = apiOnly ? 'none' : '';
  });
}

function grokStatus(text, good) {
  const box = document.getElementById('grokStatus');
  if (!box) return;
  box.style.display = 'block';
  box.textContent = text;
  box.style.background = good ? '#f0fdf4' : '#fef2f2';
  box.style.color = good ? '#14532d' : '#7f1d1d';
}

function load() {
  chrome.storage.sync.get(DEFAULTS, (s) => {
    void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    document.getElementById('hash').value = s.hashMode || 'truncate';
    document.getElementById('imgWm').checked = !!s.inpaintImages;
    const hd4k = document.getElementById('hd4k');
    if (hd4k) hd4k.checked = s.hd4k !== false;
    document.getElementById('videoWm').checked = !!s.inpaintVideo;
    document.getElementById('sig').checked = !!s.appendSignature;
    const source = document.getElementById('source');
    if (source) source.checked = !!s.appendSource;
    const autoDl = document.getElementById('tmpAutoDownload');
    if (autoDl) autoDl.checked = !!s.autoDownloadBackup;
    const tmpClean = document.getElementById('tmpCleanup');
    if (tmpClean) tmpClean.checked = s.tmpCleanup !== false;
    const keep = document.getElementById('tmpKeepMinutes');
    if (keep) keep.value = String(s.tmpKeepMinutes == null ? 30 : s.tmpKeepMinutes);
    const domainSel = document.getElementById('domain');
    if (domainSel) domainSel.value = s.xDomain || 'x.com';
    const ai = document.getElementById('aiComment');
    if (ai) ai.checked = s.enableAiComment !== false;
    const fastMode = document.getElementById('grokFastMode');
    if (fastMode) fastMode.checked = s.grokFastMode !== false;
    // 1.5.15：候选条数（非法值回落到默认 5）
    const cnt = document.getElementById('commentCount');
    if (cnt) {
      const n = parseInt(s.commentCount, 10);
      cnt.value = String(isFinite(n) && n >= 1 && n <= 10 ? n : 5);
    }
    // 1.5.54：AI 评论风格预设（非法值回落 auto）
    const styleSel = document.getElementById('commentStyle');
    if (styleSel) styleSel.value = COMMENT_STYLE_KEYS.indexOf(s.commentStyle) >= 0 ? s.commentStyle : 'auto';
    // 1.4.5：评论末尾推广（仅 AI 候选自动附加；1.5.55 起 T 按钮已下线）
    const promoOn = document.getElementById('promoEnabled');
    if (promoOn) promoOn.checked = s.promoEnabled === true;
    const promoTarget = document.getElementById('promoTarget');
    if (promoTarget) promoTarget.value = ['both', 'tapeout', 'bem'].indexOf(s.promoTarget) >= 0 ? s.promoTarget : 'both';
    const promoT = document.getElementById('promoCustomTapeOut');
    if (promoT) promoT.value = s.promoCustomTapeOut || '';
    const promoB = document.getElementById('promoCustomBEM');
    if (promoB) promoB.value = s.promoCustomBEM || '';
    // 1.5.49：蓝V合规回复术语
    const bluevOn = document.getElementById('bluevQuickButtons');
    if (bluevOn) bluevOn.checked = s.bluevQuickButtons !== false;
    const xViewsOn = document.getElementById('xViews');
    if (xViewsOn) xViewsOn.checked = s.xViews !== false;
    const bluevCustom = document.getElementById('bluevCustom');
    if (bluevCustom) bluevCustom.value = s.bluevCustom || '';
    const replySel = document.getElementById('replyInputSelector');
    if (replySel) replySel.value = s.replyInputSelector || '';
    renderPrompt('commentPrompt', s.commentPrompt);
    renderPrompt('verifyPrompt', s.verifyPrompt);
    renderPrompt('hotPrompt', s.hotPrompt);
    const mode = document.getElementById('grokMode');
    /* 1.4.1：旧版把「X 站内 Grok」存成显式 page，导致 1.4.0 的直连链路
     * 一次都没被走到。只要用户没主动关掉「优先站内直连」，就在打开设置时
     * 自动纠正为 auto（只写必要的键，不覆盖其它设置）；用户之后手动改回
     * page 会被 save() 打标记，不再被自动改。 */
    const legacyPage = String(s.grokMode || '').toLowerCase() === 'page' &&
      s.grokPreferNative !== false && s.grokModeMigrated141 !== true;
    if (mode) mode.value = legacyPage ? 'auto' : (s.grokMode || 'auto');
    syncDeepseekPanel();   // 1.5.3：sync / local 两个回调谁先回来都要保证配置块显隐正确
    const fixNote = document.getElementById('modeFixNote');
    if (fixNote) fixNote.hidden = !legacyPage;
    if (legacyPage) {
      try {
        chrome.storage.sync.set({ grokMode: 'auto', grokModeMigrated141: true }, function () {
          void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        });
      } catch (e) {}
    }
    const extra = document.getElementById('pagePromptExtra');
    if (extra) extra.value = s.pagePromptExtra || '';
    PAGE_TEXT_IDS.forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      const v = s[id];
      el.value = (v == null || v === '') ? (PAGE_DEFAULTS[id] == null ? '' : PAGE_DEFAULTS[id]) : v;
    });
    ['grokPageAutoSubmit', 'grokPageNewChat', 'grokPreferNative'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.checked = s[id] !== false && s[id] !== 'false';
    });
    const enabled = s.enabledSites || {};
    SITE_LIST.forEach((x) => {
      const el = document.getElementById('site_' + x.id);
      if (el) el.checked = enabled[x.id] !== false; // 默认全开
    });
  });
  chrome.storage.local.get(GROK_SECRET_DEFAULTS, (g) => {
    void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
    set('grokKey', g.grokApiKey || '');
    set('grokProtocol', g.grokProtocol || 'chat');
    set('grokBaseUrl', g.grokBaseUrl || GROK_SECRET_DEFAULTS.grokBaseUrl);
    set('grokModel', g.grokModel || GROK_SECRET_DEFAULTS.grokModel);
    set('deepseekKey', g.deepseekApiKey || '');
    set('deepseekModel', g.deepseekModel || GROK_SECRET_DEFAULTS.deepseekModel);
    set('deepseekBaseUrl', g.deepseekBaseUrl || GROK_SECRET_DEFAULTS.deepseekBaseUrl);
    const dsJson = document.getElementById('deepseekJsonMode');
    if (dsJson) dsJson.checked = g.deepseekJsonMode !== false;
    syncDeepseekPanel();
  });
}

function save() {
  const data = {
    hashMode: document.getElementById('hash').value,
    inpaintImages: document.getElementById('imgWm').checked,
    hd4k: !!(document.getElementById('hd4k') || { checked: true }).checked,
    inpaintVideo: document.getElementById('videoWm').checked,
    appendSignature: document.getElementById('sig').checked,
    appendSource: !!(document.getElementById('source') || {}).checked,
    tmpCleanup: !!(document.getElementById('tmpCleanup') || {}).checked,
    tmpKeepMinutes: Number((document.getElementById('tmpKeepMinutes') || {}).value || 0),
    enableAiComment: !!(document.getElementById('aiComment') || {}).checked,
    // 1.4.11：AI 快速模式 / T 安全模式
    grokFastMode: (document.getElementById('grokFastMode') || { checked: true }).checked !== false,
    // 1.5.15：候选条数，前后都夹一次，防止手改 DOM / 旧值越界
    commentCount: (() => {
      const el = document.getElementById('commentCount');
      const n = parseInt(el ? el.value : 5, 10);
      return isFinite(n) ? Math.max(1, Math.min(10, n)) : 5;
    })(),
    // 1.5.54：AI 评论风格预设（auto = 旧的多风格混搭）
    commentStyle: commentStyleFromUi(),
    // 1.4.5：推广开关与话术
    promoEnabled: !!(document.getElementById('promoEnabled') || {}).checked,
    promoTarget: (document.getElementById('promoTarget') || {}).value || 'both',
    promoCustomTapeOut: (document.getElementById('promoCustomTapeOut') || {}).value || '',
    promoCustomBEM: (document.getElementById('promoCustomBEM') || {}).value || '',
    bluevQuickButtons: (document.getElementById('bluevQuickButtons') || { checked: true }).checked !== false,
    xViews: (document.getElementById('xViews') || { checked: true }).checked !== false,
    bluevCustom: (document.getElementById('bluevCustom') || {}).value || '',
    commentPrompt: promptToStore('commentPrompt'),
    hotPrompt: promptToStore('hotPrompt'),
    enabledSites: (() => {
      const out = {};
      SITE_LIST.forEach((x) => {
        const el = document.getElementById('site_' + x.id);
        out[x.id] = !!(el && el.checked);
      });
      return out;
    })()
  };
  const mode = document.getElementById('grokMode');
  data.grokMode = mode ? mode.value : 'auto';
  // 用户主动保存过设置后，不再把它当「旧版遗留值」自动改掉（尊重显式选页面模式）
  data.grokModeMigrated141 = true;
  // 1.5.91：界面已移除的旧配置（X 域名 / 回复框选择器 / 核验提示词 / 页面模式参数）只在控件还在时才写入，没控件就保持原存储值
  const replySel = document.getElementById('replyInputSelector');
  if (replySel) data.replyInputSelector = replySel.value || '';
  const domainEl = document.getElementById('domain');
  if (domainEl) data.xDomain = domainEl.value;
  const verifyEl = document.getElementById('verifyPrompt');
  if (verifyEl) data.verifyPrompt = promptToStore('verifyPrompt');
  const extra = document.getElementById('pagePromptExtra');
  if (extra) data.pagePromptExtra = extra.value;
  PAGE_TEXT_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    const v = String(el.value || '').trim();
    data[id] = v === '' ? PAGE_DEFAULTS[id] : (/Ms$|MaxChars$/.test(id) ? (Number(v) || PAGE_DEFAULTS[id]) : v);
  });
  ['grokPageAutoSubmit', 'grokPageNewChat', 'grokPreferNative'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) data[id] = !!el.checked;
  });
  chrome.storage.sync.set(data, () => {
    void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    const ok = document.getElementById('ok');
    ok.style.display = 'block';
    setTimeout(() => { ok.style.display = 'none'; }, 1500);
  });
  saveGrokSecrets().catch(() => {});
}

/* 1.5.91：更多设置弹出层——主界面只留导航、常用开关与功能入口，其余配置点按钮再展开 */
(function settingsSheet() {
  const mask = document.getElementById('setMask');
  const openBtn = document.getElementById('openSettings');
  const closeBtn = document.getElementById('setClose');
  if (!mask || !openBtn) return;
  const open = () => {
    mask.hidden = false;
    const body = document.getElementById('setBody');
    if (body) body.scrollTop = 0;
  };
  const close = () => { mask.hidden = true; };
  openBtn.addEventListener('click', open);
  if (closeBtn) closeBtn.addEventListener('click', close);
  mask.addEventListener('click', (e) => { if (e.target === mask) close(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !mask.hidden) close();
  });
})();

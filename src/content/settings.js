/* 1.5.26：X 增长计划计数。只在用户点了「打开发推 / 写入回复框」这类
 * 辅助动作后上报一次，代表 TapePost 已把内容准备好，最终是否发送由用户在
 * X 决定。fire-and-forget：计数失败绝不打断转发 / 评论主流程，也不弹重连条。
 * ref 用「内容摘要 + 分钟」防同一动作连点重复计数，同时允许不同时间发同一文案。 */
function growthHash(s) {
  var h = 2166136261;
  var str = String(s || '');
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h * 16777619) >>> 0;
  }
  return h.toString(36);
}
/* 1.5.28：target 是被评论帖子的作者 handle（用于自动给大 V 清单记进度），
 * post 是帖子 id（用于和之后检测到的「真的点了回复」对上号，不重复计数）。
 * 旧版把帖子 id 当成 target 传，清单里的大 V 永远不会自动 +1。 */
function growthPing(kind, content, target, post) {
  try {
    if (!bgRuntimeOk()) return;
    var ref = kind + ':' + growthHash(content) + ':' + Math.floor(Date.now() / 60000);
    var p = chrome.runtime.sendMessage({
      type: 'GROWTH_RECORD', account: typeof TapeCreator !== 'undefined' ? TapeCreator.current() : undefined, kind: kind, ref: ref, target: String(target || ''),
      post: String(post || '')
    });
    if (p && typeof p.catch === 'function') p.catch(function () {});
  } catch (e) {}
}

// 内置账号信息由 account.js 提供；独立运行/单元测试时保留同样的兜底值
const MY_X = (typeof X_ACCOUNT !== 'undefined') ? X_ACCOUNT : {
  name: '昆哥', handle: 'YikunChen1983', url: 'https://x.com/YikunChen1983',
  community: 'TapeOut社区成员：昆哥'
};

/* ---------- 站点适配 ----------
 * sites.js 按域名给出当前站点的选择器/图床/清洗规则；微博 profile 的值与
 * 改造前的硬编码完全一致，保证已有行为零回归。未知站点返回 null → 不注入。
 * WBX_TEST_HOST 仅供 Node 回归测试注入域名，浏览器里不存在。
 */
const HOST = (typeof location !== 'undefined' && location && location.hostname)
  || (typeof WBX_TEST_HOST !== 'undefined' ? WBX_TEST_HOST : 'weibo.com');
const SITE = (typeof detectSite === 'function') ? detectSite(HOST) : null;
const SITE_LABEL = (SITE && SITE.label) || '当前站点';
/* X 既是来源站又是发布目标：插件自己打开的 /intent/tweet 页面绝不能注入按钮，
 * 否则会在发推框里再叠一个「一键转发」。WBX_TEST_PATH 仅供回归测试注入路径。 */
const PAGE_PATH = (typeof location !== 'undefined' && location && location.pathname)
  || (typeof WBX_TEST_PATH !== 'undefined' ? WBX_TEST_PATH : '/');

const SETTINGS_DEFAULT = {
  // 已取消「需去水印作者 UID」列表，图片/视频都由全局开关控制
  inpaintImages: true,           // 1.4.28：所有站点所有图片逐张去水印（全图多区域）
  hd4k: true,                    // 1.4.28：逐张高保真放大到 4K（长边 3840），PNG 无损
  inpaintVideo: true,            // 对所有视频去水印（优先取 HD 原片）
  xDomain: 'x.com',
  hashMode: 'truncate',          // truncate(删 # 及后) | stripTopics(只删话题块) | keep(不动)
  appendSignature: false,        // 是否在清洗后的正文末尾附上「昆哥 + 主页链接」
  appendSource: false,           // X 来源时是否在正文末尾附上原推文链接（默认关闭）
  enableAiComment: true,         // X 回复填写区右侧是否显示「AI 评论」按钮
  replyInputSelector: '',        // X 改版时可覆盖回复框选择器（留空用 sites.js 内置）
  enabledSites: {},              // 各站点开关；默认全部启用（值为 false 才关闭）
  // 1.4.3：临时文件 / 落盘策略
  autoDownloadBackup: false,     // 转发时自动下载图片备份（默认F：图片走剪贴板不落盘）
  tmpCleanup: true,              // 必要的临时文件（视频 / 手动下载）到期自动清理
  tmpKeepMinutes: 30,            // 保留时长（分钟），0 = 不自动清理
  // 1.4.5：AI 评论末尾的 TapeOut / $BEM 推广尾巴（默认关闭）
  promoEnabled: false,
  promoTarget: 'both',           // both | tapeout | bem
  promoCustomTapeOut: '',
  promoCustomBEM: '',
  // 1.5.49：蓝V新人合规回复术语 —— 回复框右侧的「蓝V」按钮，随机带入一句
  bluevQuickButtons: true,
  bluevCustom: '',               // 每行一句；留空用 bluev.js 内置语料
  // 1.4.11：AI 评论快速模式（不思考、不并排对比、流式拿到答案就收尾）
  grokFastMode: true,
  // 1.5.15：候选条数与当前 AI 运行模式（等待浮层也要知道是 DeepSeek 还是 Grok）
  commentCount: 5,
  // 1.5.54：AI 评论风格预设（默认 auto = 沿用旧的多风格混搭）
  commentStyle: 'auto',
  // 1.5.59：X 页面增强 —— 拓宽时间线 / 帖子访问量徽标（按热度分色）
  xWide: true,
  xViews: true,
  grokMode: 'auto',
  // 1.5.39 / V2.0 功能集：上下文采集开关、工作模式、采集超时（完整配置在后台）
  ctxEnabled: true,
  ctxMode: 'fast',
  ctxCaptureTimeoutMs: 900
};
let settings = Object.assign({}, SETTINGS_DEFAULT);

/* 1.5.15：AI 供应商与候选条数的统一口径。
 * 用户选了 DeepSeek，等待提示、结果头部、错误文案就都必须写 DeepSeek，
 * 不能再一律写 Grok；候选条数默认 5、最多 10。 */
function aiModeNow() { return String(settings.grokMode || 'auto').toLowerCase(); }
function aiProviderName(mode) {
  const m = String(mode || '').toLowerCase();
  if (m === 'deepseek') return 'DeepSeek API';
  if (m === 'api') return 'xAI API';
  if (m === 'native') return 'X 站内 Grok（直连）';
  if (m === 'page') return 'X 站内 Grok（页面模式）';
  return 'X 站内 Grok';
}
function aiShortName(mode) {
  const m = String(mode || '').toLowerCase();
  if (m === 'deepseek') return 'DeepSeek';
  if (m === 'api') return 'xAI API';
  return 'Grok';
}
function isApiAiMode(mode) {
  const m = String(mode || '').toLowerCase();
  return m === 'deepseek' || m === 'api';
}
function commentCountNow() {
  const n = parseInt(settings.commentCount, 10);
  return isFinite(n) ? Math.max(1, Math.min(10, n)) : 5;
}

/* 1.5.54：AI 评论风格预设 —— key/name 与 grok.js 的 TapeAI.COMMENT_STYLES 保持一致。
 * auto 是默认值（多风格混搭，行为不变）；选中某一预设后所有候选统一按该风格生成。 */
const COMMENT_STYLE_OPTIONS = [
  ['auto', '默认（多风格混搭）'],
  ['quick', '简洁直接'],
  ['detailed', '详细充实'],
  ['friendly', '友好共鸣'],
  ['professional', '专业洞察'],
  ['humorous', '幽默轻松'],
  ['sharp', '鲜明观点'],
  ['question', '互动提问']
];
function commentStyleNow() {
  const v = String(settings.commentStyle || 'auto');
  return COMMENT_STYLE_OPTIONS.some((p) => p[0] === v) ? v : 'auto';
}
function commentStyleLabel(v) {
  const hit = COMMENT_STYLE_OPTIONS.find((p) => p[0] === v);
  return hit ? hit[1] : COMMENT_STYLE_OPTIONS[0][1];
}

function loadSettings() {
  return new Promise((resolve) => {
    try {
      chrome.storage.sync.get(SETTINGS_DEFAULT, (s) => {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        settings = Object.assign({}, SETTINGS_DEFAULT, s || {});
        resolve(settings);
      });
    } catch (e) { resolve(settings); }
  });
}

/* 1.4.5：设置页保存「评论末尾推广」后立即生效，已打开的 X 页面不用刷新。
 * 只同步本次新增的 4 个键，不覆盖其它运行期状态；老环境没有 onChanged 时静默跳过。 */
try {
  if (chrome.storage && chrome.storage.onChanged && chrome.storage.onChanged.addListener) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes) return;
      ['xWide', 'xViews'].forEach((k) => {
        if (changes[k]) settings[k] = changes[k].newValue;
      });
      if ((changes.xWide || changes.xViews) && typeof applyXEnhance === 'function') {
        try { applyXEnhance(); } catch (e) {}
      }
      ['promoEnabled', 'promoTarget', 'promoCustomTapeOut', 'promoCustomBEM', 'grokFastMode',
        'bluevQuickButtons', 'bluevCustom',
        'commentCount', 'commentStyle', 'grokMode',
        'ctxEnabled', 'ctxMode', 'ctxCaptureTimeoutMs'].forEach((k) => {
        if (changes[k]) settings[k] = changes[k].newValue;
      });
    });
  }
} catch (e) { /* ignore */ }

/* 1.4.1 一次性设置迁移 —— 让「站内直连」真正生效，且不需要重载扩展。
 * 老版本(1.3.x)把用户选的「X 站内 Grok」存成了显式 grokMode="page"。
 * 1.4.0 的 pickGrokMode 遇到非 auto 会直接返回 page，于是新增的直连链路
 * 一次都没走过，用户仍卡在会报「提示词写入校验失败」的旧 DOM 页面上。
 * 用户选 page 的本意就是「免 API Key 用 X 站内 Grok」，auto 在 X 标签里优先
 * 直连、失败仍回退页面模式，语义完全兼容。这里只写 storage（后台每次请求都
 * 重新读），所以当前已加载的实例只要刷新页面就立刻切到直连。 */
function migrateGrokMode141() {
  try {
    chrome.storage.sync.get(
      ['grokMode', 'grokPreferNative', 'grokModeMigrated141'], (m) => {
        try {
          void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
          if (!m || String(m.grokMode || '').toLowerCase() !== 'page') return;
          if (m.grokPreferNative === false) return;      // 用户显式关掉直连，尊重
          if (m.grokModeMigrated141 === true) return;    // 只迁移一次，不覆盖之后的选择
          chrome.storage.sync.set({ grokMode: 'auto', grokModeMigrated141: true }, function () {
            void (chrome.runtime && chrome.runtime.lastError);
          });
        } catch (e) {}
      });
  } catch (e) {}
}


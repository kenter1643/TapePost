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

/* 1.5.21：X 页面内浮层要打开独立面板（增长计划 / 今日热点）。
 * 内容脚本里 window.open('chrome-extension://…') 会被 Chrome 拦（清单也没有
 * web_accessible_resources），所以改由扩展内部 runtime 消息请后台创建标签页。
 * 只打开扩展自己的页面，不访问任何外部网址、不读取页面内容、
 * 不新增权限或数据流向；与 TAPE_WAKE 一样在文件顶部同步注册，保证 SW 冷启动
 * 就有接收端。1.5.85：互F管理 / F注分析面板已整体下线，不再接受页面浮层
 * 请后台打开 follow.html 的消息。 */
chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'CREATOR_PANEL' && msg.type !== 'CREATOR_ACTIVE') return false;
  sendResponse = guardedResponse(sendResponse);
  try {
    if (msg.type === 'CREATOR_ACTIVE') {
      registerCreator(msg.account).then(sendResponse, () => sendResponse({ok:false}));
      return true;
    }
    const url = chrome.runtime.getURL(CreatorKeys.panel(msg.page, msg.account));
    var p = chrome.tabs.create({ url, active: true });
    if (p && typeof p.catch === 'function') p.catch(function () {});
    sendResponse({ ok: true });
  } catch (e) {
    try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
  }
  return false;
});

/* 1.5.85：互F管理 / F注F系分析整体下线后，清掉旧版本留在本机的互粉缓存
 * （名单、采集状态、取F任务、白名单、设置、锚点、关系信号、浮层草稿）。
 * 只删除上述旧键，不读取也不上传内容；账号分区键（tp:<账号>:follow*）一并清理。 */
const LEGACY_FOLLOW_KEYS = ['followData', 'followCapture', 'followTask', 'followWhitelist', 'followSettings',
  'followScanAnchor', 'followSignals', 'followSelectionDraft', 'followOverlayUi', 'followPageMarks'];
function purgeLegacyFollow() {
  try {
    if (!chrome.storage || !chrome.storage.local || !chrome.storage.local.get) return;
    chrome.storage.local.get(null, function (all) {
      try {
        void (chrome.runtime && chrome.runtime.lastError);
        const keys = Object.keys(all || {}).filter(k =>
          LEGACY_FOLLOW_KEYS.includes(k) || /^tp:[a-z0-9_]{1,15}:follow(Data|Capture|Task|Whitelist|Settings|ScanAnchor|Signals|SelectionDraft|OverlayUi|PageMarks)$/.test(k));
        if (keys.length) chrome.storage.local.remove(keys);
      } catch (e) {}
    });
  } catch (e) {}
}
if (chrome.runtime.onInstalled && chrome.runtime.onInstalled.addListener) chrome.runtime.onInstalled.addListener(purgeLegacyFollow);
if (chrome.runtime.onStartup && chrome.runtime.onStartup.addListener) chrome.runtime.onStartup.addListener(purgeLegacyFollow);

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

// Seed the extension-local TapeOut roster even when no X tab is open.
if (typeof importScripts === 'function' && typeof navigator !== 'undefined' && navigator.locks) {
  importScripts('members.js');
}

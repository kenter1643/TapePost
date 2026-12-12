/*
 * content.js — 在微博网页注入「一键转发」按钮，提取正文/原图/视频/作者，
 * 协调文字清洗、去水印、复制剪贴板、下载备份、打开 X。
 */
'use strict';

/* 1.4.19：版本号不再只能靠把鼠标悬在按钮上看 title。
 * 以 manifest 为准动态读取，升版本时不会出现「按钮写 1.4.18、实际已 1.4.19」的漂移；
 * 独立跑 Node 回归测试（没有 chrome.runtime）时退回内置版本。 */
const WBX_VERSION = (function () {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
      const m = chrome.runtime.getManifest();
      if (m && m.version) return 'v' + m.version;
    }
  } catch (e) {}
  return 'v1.5.51';
})();

/* ==================== 1.5.11：后台连接自愈 ====================
 * MV3 的 service worker 空闲约 30 秒会被回收，重新唤醒时要重新执行
 * background.js 顶层代码，onMessage 监听器要到文件靠后位置才注册完成。
 * 唤醒期间投递的第一条消息会被判 "Could not establish connection /
 * Receiving end does not exist"，旧版直接提示「请刷新页面 Cmd+R」——
 * 其实刷新只是让后台热起来，第二次点就成功，根本不需要刷新。
 *
 * 三层自愈：
 *   1) 预热：距上次与后台通信 >25s 先发 TAPE_WAKE 唤醒 SW，再发业务消息；
 *   2) 重试：只对「接收端不存在」这类冷启动竞态错误指数退避重试。
 *      "message port closed" 意味着后台可能已收到，重发会有副作用，不重试；
 *   3) 真失效：扩展被重新加载 / 更新时旧 content script 上下文永久失效，
 *      重试无用 —— 给一条可取消的 3 秒倒计时自动刷新条，代替手动 Cmd+R。
 * 不改任何权限 / 域名 / 数据流向，不新增运行时文件。
 */
/* === BG_LINK_BEGIN === */
const BG_LINK = {
  transient: /Receiving end does not exist|Could not establish connection|Could not establish a connection/i,
  stale: /Extension context invalidated|Extension context was invalidated|extension context is invalid/i,
  delays: [220, 500, 1000, 2000],
  lastAt: 0,
  recovering: false
};

function bgRuntimeOk() {
  try {
    return typeof chrome !== 'undefined' && !!chrome.runtime &&
      typeof chrome.runtime.sendMessage === 'function';
  } catch (e) { return false; }
}

function bgSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* 唤醒探测：后台在文件最顶部注册了最小监听器，SW 一启动就能应答。
 * fire-and-forget，失败本身也算一次唤醒，不冒泡。 */
function bgWake() {
  try {
    if (!bgRuntimeOk()) return;
    const p = chrome.runtime.sendMessage({ type: 'TAPE_WAKE' });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) {}
}

function bgToast(msg, ms) {
  try { if (typeof showToast === 'function') showToast(msg, ms || 2500); } catch (e) {}
}

const BG_BTN_CSS = 'flex:none;cursor:pointer;border-radius:8px;padding:6px 12px;font:12px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;transition:transform .12s ease,filter .12s ease';

/* 真·上下文失效：旧 content script 的 chrome.* 句柄已废，唯一出路是重新注入。
 * 给一条可取消的倒计时条，3 秒后自动刷新本页；sessionStorage 标记防止
 * 反复刷新（60 秒内最多一次），用户也随时可以点「取消」。 */
function bgAutoRecover() {
  if (BG_LINK.recovering) return;
  BG_LINK.recovering = true;
  let last = 0;
  try { last = Number(sessionStorage.getItem('wbxAutoReloadV1') || 0); } catch (e) {}
  if (Date.now() - last < 60000) {
    bgToast('插件刚更新过，本页已自动恢复过一次；若仍失效请手动刷新页面。', 7000);
    return;
  }
  try {
    const old = document.getElementById('wbx-recover');
    if (old && old.remove) old.remove();
    const bar = document.createElement('div');
    bar.id = 'wbx-recover';
    bar.setAttribute('style', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;flex-wrap:wrap;max-width:min(600px,92vw);padding:12px 16px;border-radius:12px;border:1px solid rgba(255,138,61,.55);background:linear-gradient(135deg,#1c1018,#12101c);box-shadow:0 12px 40px rgba(0,0,0,.5);color:#e8edf4;font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif');
    const txt = document.createElement('span');
    txt.style.flex = '1 1 240px';
    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = '立即恢复';
    again.setAttribute('style', BG_BTN_CSS + ';border:0;background:linear-gradient(92deg,#ffb347,#ff6a3d);color:#241004;font-weight:700');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.setAttribute('style', BG_BTN_CSS + ';border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.06);color:#e8edf4');
    bar.appendChild(txt); bar.appendChild(again); bar.appendChild(cancel);
    (document.body || document.documentElement).appendChild(bar);
    const close = () => { if (bar && bar.remove) bar.remove(); };
    const reload = () => {
      clearInterval(timer);
      try { sessionStorage.setItem('wbxAutoReloadV1', String(Date.now())); } catch (e) {}
      try { location.reload(); } catch (e) { bgToast('自动刷新被阻止，请手动刷新本页后再点一次。', 8000); }
    };
    let left = 3;
    txt.textContent = `插件已重新加载，正在自动恢复连接… ${left} 秒后刷新本页（无需手动 Cmd+R）`;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) { reload(); return; }
      txt.textContent = `插件已重新加载，正在自动恢复连接… ${left} 秒后刷新本页（无需手动 Cmd+R）`;
    }, 1000);
    again.addEventListener('click', reload);
    cancel.addEventListener('click', () => {
      clearInterval(timer); close(); BG_LINK.recovering = false;
      bgToast('已取消自动恢复；需要时手动刷新本页即可。', 5000);
    });
  } catch (e) {
    BG_LINK.recovering = false;
    bgToast('插件刚重新加载过，正在尝试恢复；若仍失效请刷新本页。', 8000);
  }
}

/* 统一发往后台的消息通道：所有需要回包的调用都走这里。 */
async function bgSend(msg, opts) {
  const o = opts || {};
  // 视频剪辑是长耗时任务，重复执行代价大，只留一次重试
  const attempts = (msg && msg.type === 'VIDEO_EDIT') ? 2 : (o.attempts || 5);
  // 后台可能已被回收：先唤醒再发，主动避开冷启动竞态
  if (Date.now() - BG_LINK.lastAt > 25000) {
    bgWake();
    await bgSleep(120);
  }
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      bgWake();
      bgToast(`后台正在唤醒，自动重连 ${i}/${attempts - 1}…（不用刷新页面）`, 2600);
      await bgSleep(BG_LINK.delays[Math.min(i - 1, BG_LINK.delays.length - 1)]);
    }
    try {
      if (!bgRuntimeOk()) throw new Error('Extension context invalidated');
      const resp = await chrome.runtime.sendMessage(msg);
      BG_LINK.lastAt = Date.now();
      if (i > 0) bgToast('已自动恢复后台连接，继续处理。', 2200);
      return resp;
    } catch (e) {
      lastErr = e;
      const why = String((e && e.message) || e || '');
      if (BG_LINK.stale.test(why)) { bgAutoRecover(); throw e; }
      if (!BG_LINK.transient.test(why) || i === attempts - 1) throw e;
    }
  }
  throw lastErr || new Error('后台连接不可用');
}
/* === BG_LINK_END === */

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
      type: 'GROWTH_RECORD', kind: kind, ref: ref, target: String(target || ''),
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
  // 1.4.8：回复框右侧只有一个 T 按钮（与 AI 评论无关，自己写完评论也能点）
  promoQuickButtons: true,
  promoQuickCount: 4,            // 兼容旧配置；1.4.8 起固定一个按钮，不再读取
  // 1.5.49：蓝V新人合规回复术语 —— 回复框右侧的「蓝V」按钮，随机带入一句
  bluevQuickButtons: true,
  bluevCustom: '',               // 每行一句；留空用 bluev.js 内置语料
  // 1.5.51：安全模式默认开启 —— X 编辑器拒绝外部写入，T / 蓝V一律只复制、绝不碰编辑器
  // （1.4.11 起就有的开关；老配置里显式 false 的由 migrateCopyOnly151 一次性翻成 true）
  promoCopyOnly: true,
  // 1.4.11：AI 评论快速模式（不思考、不并排对比、流式拿到答案就收尾）
  grokFastMode: true,
  // 1.5.15：候选条数与当前 AI 运行模式（等待浮层也要知道是 DeepSeek 还是 Grok）
  commentCount: 5,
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
      ['promoEnabled', 'promoTarget', 'promoCustomTapeOut', 'promoCustomBEM',
        'promoQuickButtons', 'promoQuickCount', 'promoCopyOnly', 'grokFastMode',
        'bluevQuickButtons', 'bluevCustom',
        'commentCount', 'grokMode',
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

/* 1.5.51：X 编辑器拒绝外部写入，安全模式（只复制、不碰编辑器）改为默认开启。
 * 老用户 storage 里显式存过 promoCopyOnly:false，Object.assign 会用旧值盖掉新默认，
 * 所以这里一次性把它翻成 true；迁移标记保证用户之后主动关掉不会被再次覆盖。 */
function migrateCopyOnly151() {
  try {
    chrome.storage.sync.get(['promoCopyOnly', 'copyOnlyMigrated151'], (m) => {
      try {
        void (chrome.runtime && chrome.runtime.lastError);
        if (!m || m.copyOnlyMigrated151 === true) return;   // 只迁移一次
        if (m.promoCopyOnly !== false) {                    // 没显式关过，只需打标记
          chrome.storage.sync.set({ copyOnlyMigrated151: true }, () => {
            void (chrome.runtime && chrome.runtime.lastError);
          });
          return;
        }
        chrome.storage.sync.set({ promoCopyOnly: true, copyOnlyMigrated151: true }, () => {
          void (chrome.runtime && chrome.runtime.lastError);
        });
      } catch (e) {}
    });
  } catch (e) {}
}

// ---------- 样式注入 ----------
function injectStyle() {
  if (document.getElementById('wbx-style')) return;
  const css = `
  .wbx-repost-btn{
    position:absolute;top:2px;right:2px;z-index:20;
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#ff7800;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(255,120,0,.4);
  }
  .wbx-repost-btn:hover{background:#ff8c1a;}
  .wbx-repost-btn:disabled{opacity:.6;cursor:default;}
  /* 转发按钮组：由 group 负责绝对定位，组内按钮回到文档流；1.3.1 起组内只有这一个按钮 */
  .wbx-btn-group{
    position:absolute;top:2px;right:2px;z-index:20;
    display:inline-flex;align-items:center;gap:4px;
  }
  .wbx-btn-group .wbx-repost-btn,.wbx-btn-group .wbx-comment-btn{position:static;}
  /* 1.5.2：视频播放器图层层级很高，普通 z-index:20 的按钮会被封面盖住 */
  .wbx-btn-group.wbx-btn-group-video{top:6px;right:8px;z-index:2147483000;}
  .wbx-comment-btn{
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#6b46c1;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(107,70,193,.4);white-space:nowrap;
  }
  .wbx-comment-btn:hover{background:#7c56d6;}
  .wbx-comment-btn:disabled{opacity:.6;cursor:default;}
  /* 1.4.10：两个回复区按钮都移到「编辑区上方外侧」。
   * 1.3.1~1.4.9 用 top:2px，按钮直接压在回复正文第一行右侧（真机截图里
   * 橙 T / 紫 AI 评论盖住「…逻辑门搬到画布上」那几个字），用户点按钮时
   * 还容易先碰到文字、把光标挪到正文中间，之后写入就错位 / 重复。 */
  .wbx-comment-btn.wbx-reply-btn{
    position:absolute !important;top:-26px !important;right:6px !important;z-index:30 !important;
    height:20px !important;padding:0 8px !important;font-size:11px !important;line-height:20px !important;
    box-shadow:0 1px 4px rgba(107,70,193,.5) !important;
    user-select:none !important;-webkit-user-select:none !important;
  }
  /* 1.4.10：全页只有一个 T 按钮，贴着 AI 评论按钮左侧，同样在正文上方外侧 */
  .wbx-promo-bar{
    position:absolute !important;top:-26px !important;right:76px !important;z-index:30 !important;
    display:inline-flex !important;align-items:center;gap:2px;
  }
  /* 只在宿主真的裁剪溢出时才放开：X 的编辑区容器若 overflow:hidden 会把
   * 上移后的按钮整条裁掉。没裁剪时绝不改 X 的布局。 */
  .wbx-reply-tools-host{overflow:visible !important;}
  .wbx-promo-btn.wbx-promo-single{
    display:inline-flex !important;align-items:center;justify-content:center;
    min-width:24px;height:20px;padding:0 7px;box-sizing:border-box;
    border:none;border-radius:6px;cursor:pointer;
    background:#ff7800;color:#fff;font-size:11px;font-weight:700;line-height:20px;
    box-shadow:0 1px 3px rgba(255,120,0,.45);white-space:nowrap;
    user-select:none !important;-webkit-user-select:none !important;
  }
  .wbx-promo-btn.wbx-promo-single:hover{background:#ff8c1a;}
  /* 1.5.49：蓝V新人合规回复按钮，排在 T 按钮左侧。
   * promo bar 从 right:76px 往左排（版本号 + T），蓝V bar 再往左一个身位，
   * 三个按钮从右到左：AI 评论 → 版本/T → 蓝V，互不遮挡。 */
  .wbx-bluev-bar{
    position:absolute !important;top:-26px !important;right:166px !important;z-index:30 !important;
    display:inline-flex !important;align-items:center;gap:2px;
  }
  .wbx-bluev-btn{
    display:inline-flex !important;align-items:center;justify-content:center;
    min-width:34px;height:20px;padding:0 8px;box-sizing:border-box;
    border:none;border-radius:6px;cursor:pointer;
    background:#1d9bf0;color:#fff;font-size:11px;font-weight:700;line-height:20px;
    box-shadow:0 1px 3px rgba(29,155,240,.45);white-space:nowrap;
    user-select:none !important;-webkit-user-select:none !important;
  }
  .wbx-bluev-btn:hover{background:#1a8cd8;}
  /* 1.4.19：版本号常驻可见，贴在 T 按钮左侧（bar 从 right:76px 往左排，
   * 不会撞到 right:6px 的 AI 评论按钮）。橙色品牌色，X 浅/深色主题都能看清。 */
  .wbx-ver{
    display:inline-flex !important;align-items:center;height:18px;padding:0 6px;
    border-radius:6px;background:rgba(255,120,0,.12) !important;
    color:#ff7800 !important;font-size:10px;line-height:18px;font-weight:700;
    letter-spacing:.2px;white-space:nowrap;
    user-select:none !important;-webkit-user-select:none !important;
  }
  /* AI 评论候选卡片：与图片托盘同级的强可见浮层，不抢 X 的焦点 */
  #wbx-comments{
    position:fixed !important;right:20px !important;bottom:20px !important;
    z-index:2147483647 !important;width:440px !important;max-width:calc(100vw - 32px) !important;
    max-height:82vh !important;box-sizing:border-box !important;
    overflow:auto !important;display:block !important;
    background:#fff !important;color:#222 !important;border:2px solid #6b46c1 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:13px !important;line-height:1.5 !important;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  .wbx-c-head{
    display:flex !important;align-items:center;justify-content:space-between;gap:8px;
    padding:9px 12px;background:linear-gradient(100deg,#5a34ac,#7c56d6) !important;color:#fff !important;
    font-weight:700;font-size:13px;border-radius:12px 12px 0 0;
  }
  .wbx-c-head > span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  .wbx-c-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  /* 1.5.15：供应商徽标 + 候选条数下拉（改条数会立即重新生成一次） */
  .wbx-c-tools{display:flex;align-items:center;gap:8px;padding:7px 12px;background:#faf8ff;border-bottom:1px solid #eee;}
  .wbx-c-badge{font-size:10px;font-weight:700;color:#5b3b9e;background:#ede4ff;border:1px solid #d9cff2;
    border-radius:999px;padding:2px 8px;white-space:nowrap;}
  .wbx-c-spacer{flex:1;}
  .wbx-c-tools label{font-size:11px;color:#6b6b7a;white-space:nowrap;}
  .wbx-c-count{border:1px solid #d9cff2;background:#fff;color:#5b3b9e;border-radius:6px;
    font-size:11px;padding:3px 5px;cursor:pointer;}
  .wbx-c-tip{padding:6px 12px;color:#666;font-size:11px;border-bottom:1px solid #eee;}
  /* 1.5.39 / V2.0：模式切换、上下文预览、检索来源、耗时与 Token */
  .wbx-c-v2{padding:7px 12px;background:#f7f4ff;border-bottom:1px solid #eee;font-size:11px;color:#4b3a6b;}
  .wbx-c-modes{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px;}
  .wbx-c-modes > span{color:#6b6b7a;margin-right:2px;}
  .wbx-c-mode{border:1px solid #d9cff2;background:#fff;color:#5b3b9e;border-radius:999px;
    font-size:11px;padding:3px 10px;cursor:pointer;}
  .wbx-c-mode.on{background:#6b46c1;color:#fff;border-color:#6b46c1;font-weight:700;}
  .wbx-c-digest{color:#555;line-height:1.6;}
  .wbx-c-warn{color:#b45309;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:5px 8px;margin-top:5px;}
  .wbx-c-meta{color:#8b7aa8;font-size:10px;margin-top:5px;}
  .wbx-c-v2 details{margin-top:5px;}
  .wbx-c-v2 summary{cursor:pointer;color:#5b3b9e;font-weight:600;}
  .wbx-c-sources{margin:5px 0 0;padding-left:16px;max-height:120px;overflow:auto;}
  .wbx-c-sources li{margin-bottom:3px;word-break:break-all;}
  .wbx-c-sources a{color:#6b46c1;text-decoration:none;}
  .wbx-c-preview-body{max-height:190px;overflow:auto;margin-top:5px;padding:6px 8px;
    background:#fff;border:1px solid #e6dcf8;border-radius:6px;color:#4b3a6b;line-height:1.65;}
  .wbx-c-pv-row{padding:2px 0;border-bottom:1px dashed #f0ebfa;word-break:break-word;white-space:pre-wrap;}
  .wbx-c-pv-row:last-child{border-bottom:0;}
  .wbx-c-pv-title{font-weight:700;color:#5b3b9e;margin-top:4px;}
  .wbx-c-copyall{border:1px solid #d9cff2;background:#fff;color:#6b46c1;border-radius:6px;
    font-size:10px;padding:3px 8px;cursor:pointer;margin-left:auto;}
  /* 4 条起两列紧凑网格，10 条也能一屏看完；正文完整不截断 */
  .wbx-c-grid{display:grid;grid-template-columns:1fr;gap:8px;padding:9px 10px;}
  .wbx-c-grid.dense{grid-template-columns:repeat(2,minmax(0,1fr));}
  .wbx-c-item{display:flex;flex-direction:column;box-sizing:border-box;
    padding:8px 9px;border:1px solid #e9e2f7;border-radius:10px;background:#fff;}
  .wbx-c-item:hover{border-color:#6b46c1;box-shadow:0 2px 10px rgba(107,70,193,.14);}
  .wbx-c-label{font-size:10px;color:#6b46c1;font-weight:700;margin-bottom:4px;letter-spacing:.2px;}
  .wbx-c-text{white-space:pre-wrap;word-break:break-word;color:#222;font-size:12px;line-height:1.5;}
  .wbx-c-actions{display:flex;gap:6px;margin-top:auto;padding-top:7px;}
  .wbx-c-use{
    flex:1;border:none;border-radius:7px;background:#6b46c1;color:#fff;
    font-size:11px;font-weight:700;padding:6px 4px;cursor:pointer;white-space:nowrap;
  }
  .wbx-c-use:hover{background:#7c56d6;}
  .wbx-c-copy{
    border:1px solid #d9cff2;background:#f7f3ff;color:#6b46c1;border-radius:7px;
    font-size:11px;padding:6px 8px;cursor:pointer;white-space:nowrap;
  }
  .wbx-c-foot{display:flex;gap:8px;padding:8px 12px;border-top:1px solid #eee;}
  .wbx-c-foot button{
    flex:1;border:1px solid #d9cff2;background:#fff;color:#6b46c1;border-radius:8px;
    font-size:11px;padding:7px;cursor:pointer;font-weight:600;
  }
  .wbx-c-foot button:hover{background:#f7f3ff;}
  .wbx-c-manual{display:flex;gap:8px;padding:0 12px 10px;}
  .wbx-c-manual button{
    flex:1;border:1px dashed #d9cff2;background:#faf8ff;color:#6b46c1;border-radius:8px;
    font-size:11px;padding:7px 5px;cursor:pointer;font-weight:600;
  }
  .wbx-c-manual button:hover{background:#f1ebff;}
  /* 1.3.2：点击 AI 评论立即出现的等待浮层，结果回来才关闭 */
  #wbx-ai-busy{
    position:fixed !important;left:50% !important;top:50% !important;transform:translate(-50%,-50%) !important;
    z-index:2147483647 !important;width:340px !important;max-width:90vw !important;box-sizing:border-box !important;
    background:#fff !important;color:#222 !important;border:2px solid #6b46c1 !important;border-radius:16px !important;
    box-shadow:0 14px 52px rgba(20,10,45,.38) !important;padding:22px 20px 18px !important;text-align:center !important;
    font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .2s ease-out;
  }
  .wbx-busy-spin{
    width:34px;height:34px;margin:0 auto 12px;border:3px solid #e6dcff;border-top-color:#6b46c1;
    border-radius:50%;animation:wbx-spin .8s linear infinite;
  }
  @keyframes wbx-spin{to{transform:rotate(360deg)}}
  .wbx-busy-title{font-weight:700;font-size:15px;color:#4c2a91;margin-bottom:6px;}
  .wbx-busy-stage{color:#444;min-height:44px;}
  .wbx-busy-time{color:#8b7aa8;font-size:12px;margin-top:8px;}
  .wbx-busy-hint{color:#999;font-size:11px;margin-top:6px;}
  .wbx-busy-cancel{
    margin-top:12px;border:1px solid #d9cff2;background:#fff;color:#6b46c1;border-radius:8px;
    font-size:12px;padding:6px 14px;cursor:pointer;font-weight:600;
  }
  .wbx-busy-cancel:hover{background:#f7f3ff;}
  .wbx-c-diag{padding:7px 12px;background:#f4f0ff;color:#5b3b9e;font-size:11px;border-bottom:1px solid #eee;line-height:1.5;}
  .wbx-repost-mark{position:relative;}
  .wbx-repost-mark::after{
    content:"一键转发↪X";position:absolute;top:-16px;left:50%;transform:translateX(-50%);
    background:#ff7800;color:#fff;font-size:10px;padding:1px 5px;border-radius:8px;white-space:nowrap;
    opacity:0;transition:opacity .15s;pointer-events:none;
  }
  .wbx-repost-mark:hover::after{opacity:1;}
  #wbx-toast{
    position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;
    background:rgba(0,0,0,.82);color:#fff;padding:10px 16px;border-radius:10px;
    font-size:14px;max-width:80vw;box-shadow:0 4px 16px rgba(0,0,0,.3);line-height:1.5;
    white-space:pre-line;
  }
  #wbx-notice{
    position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;
    width:320px;max-width:88vw;box-sizing:border-box;background:#fff;color:#222;
    border:2px solid #6b46c1;border-radius:14px;padding:16px 16px 14px;
    box-shadow:0 12px 44px rgba(20,10,45,.34);
    font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
  }
  .wbx-n-title{font-size:14px;font-weight:700;color:#4c2a91;margin-bottom:8px;}
  .wbx-n-msg{color:#333;margin-bottom:10px;}
  .wbx-n-detail{display:none;max-height:150px;overflow:auto;background:#f6f2ff;color:#5b3b9e;
    border-radius:8px;padding:9px;font-size:11px;white-space:pre-wrap;word-break:break-word;margin-bottom:10px;}
  .wbx-n-detail.open{display:block;}
  .wbx-n-actions{display:flex;gap:8px;}
  .wbx-n-actions button{flex:1;border:1px solid #d9cff2;background:#fff;color:#6b46c1;
    border-radius:8px;font-size:12px;padding:7px;cursor:pointer;}
  .wbx-n-actions button.primary{background:#6b46c1;color:#fff;border-color:#6b46c1;}
  #wbx-copybtn{
    position:fixed;right:24px;bottom:24px;z-index:999999;border:none;border-radius:10px;
    background:#1da1f2;color:#fff;padding:10px 14px;font-size:14px;cursor:pointer;font-weight:600;
    box-shadow:0 4px 16px rgba(29,161,242,.4);
  }
  #wbx-gallery{
    position:fixed !important;right:20px !important;bottom:20px !important;
    z-index:2147483647 !important;width:340px !important;max-height:78vh !important;
    overflow:auto !important;display:block !important;
    background:#fff !important;color:#222 !important;border:2px solid #ff7800 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:12px !important;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  @keyframes wbx-g-in{from{transform:translateY(18px) scale(.96);opacity:0}to{transform:none;opacity:1}}
  .wbx-g-head{
    display:flex !important;align-items:center;justify-content:space-between;
    padding:10px 12px;background:#ff7800 !important;color:#fff !important;font-weight:700;border-radius:12px 12px 0 0;
  }
  .wbx-g-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  .wbx-g-open{
    display:block !important;width:calc(100% - 24px) !important;margin:10px 12px 4px !important;
    border:none !important;border-radius:9px !important;background:#1da1f2 !important;color:#fff !important;
    font-size:14px !important;font-weight:700 !important;padding:10px 8px !important;cursor:pointer;
    box-shadow:0 3px 10px rgba(29,161,242,.35) !important;
  }
  .wbx-g-open:hover{background:#1589d1 !important;}
  .wbx-g-tip{padding:8px 12px;color:#666;line-height:1.5;border-bottom:1px solid #eee;}
  .wbx-g-progress{padding:6px 12px 0;color:#d96000;font-weight:700;}
  .wbx-g-list{display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;}
  .wbx-g-item{width:96px;text-align:center;}
  .wbx-g-item img{
    width:96px;height:96px;object-fit:cover;display:block;border-radius:8px;
    border:1px solid #e5e5e5;background:#f5f5f5;
  }
  .wbx-g-item button{
    width:100%;margin-top:4px;border:none;border-radius:6px;background:#1da1f2;color:#fff;
    font-size:11px;padding:4px 0;cursor:pointer;
  }
  .wbx-g-item button:hover{background:#1589d1;}
  .wbx-g-actions{display:flex;gap:8px;padding:0 12px 12px;}
  .wbx-g-actions button{
    flex:1;border:1px solid #ff7800;background:#fff7f0;color:#d96000;border-radius:8px;
    font-size:11px;padding:7px 4px;cursor:pointer;font-weight:600;
  }
  .wbx-g-actions button:hover{background:#ffe8d0;}
  /* 1.4.29：托盘缩略图可点开大图浏览。hover 微放大 + 放大镜光标，
   * 给出「这里能点」的视觉提示，不改变托盘宽度。 */
  .wbx-g-item img{cursor:zoom-in !important;transition:transform .15s,box-shadow .15s;}
  .wbx-g-item img:hover{transform:translateY(-2px) scale(1.04);box-shadow:0 4px 14px rgba(0,0,0,.28);}
  #wbx-lightbox{
    position:fixed !important;inset:0 !important;z-index:2147483647 !important;
    display:flex !important;flex-direction:column !important;
    background:rgba(10,10,12,.92) !important;color:#fff !important;
    font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-lb-in .16s ease-out;
    -webkit-user-select:none !important;user-select:none !important;
  }
  @keyframes wbx-lb-in{from{opacity:0}to{opacity:1}}
  .wbx-lb-bar{
    flex:0 0 auto !important;display:flex !important;align-items:center;gap:10px;
    padding:10px 16px;background:rgba(0,0,0,.45) !important;
  }
  .wbx-lb-info{
    flex:1;min-width:0;color:#f2f2f2;font-size:13px;font-weight:600;
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  }
  .wbx-lb-btn{
    border:1px solid rgba(255,255,255,.28) !important;background:rgba(255,255,255,.1) !important;
    color:#fff !important;border-radius:8px !important;padding:5px 12px !important;
    font-size:12px !important;cursor:pointer;white-space:nowrap;
  }
  .wbx-lb-btn:hover{background:rgba(255,255,255,.22) !important;}
  .wbx-lb-x{font-size:22px !important;line-height:1 !important;padding:2px 10px !important;}
  .wbx-lb-stage{
    flex:1 1 auto !important;min-height:0 !important;box-sizing:border-box !important;
    display:flex !important;align-items:center !important;justify-content:center !important;
    overflow:hidden !important;padding:14px 64px !important;
  }
  .wbx-lb-img{
    display:block !important;max-width:100% !important;max-height:100% !important;
    width:auto !important;height:auto !important;object-fit:contain !important;
    background:#161616 !important;box-shadow:0 8px 40px rgba(0,0,0,.55) !important;
    border-radius:4px !important;cursor:zoom-in !important;
  }
  .wbx-lb-nav{
    position:absolute !important;top:50% !important;transform:translateY(-50%) !important;
    width:42px !important;height:64px !important;border:none !important;border-radius:10px !important;
    background:rgba(255,255,255,.14) !important;color:#fff !important;
    font-size:26px !important;cursor:pointer;
  }
  .wbx-lb-nav:hover{background:rgba(255,255,255,.3) !important;}
  .wbx-lb-prev{left:14px !important;}
  .wbx-lb-next{right:14px !important;}
  .wbx-lb-foot{
    flex:0 0 auto !important;text-align:center;padding:8px 12px 12px;
    color:rgba(255,255,255,.62) !important;font-size:11px !important;
  }
  /* 1:1 原图像素模式：容器可滚动，用来核对去水印后的细节 */
  #wbx-lightbox.wbx-lb-actual .wbx-lb-stage{
    overflow:auto !important;align-items:flex-start !important;justify-content:flex-start !important;
  }
  #wbx-lightbox.wbx-lb-actual .wbx-lb-img{
    max-width:none !important;max-height:none !important;cursor:zoom-out !important;
  }
  /* 1.5.4：视频内容专属的「根层」悬浮转发条。
   * 真机确认把按钮挂进微博视频卡片内部不可靠：播放器图层层级高、
   * 无障碍文本（加载百分比 / 当前时间）不断变化、微博前端框架还会
   * 重渲染并抹掉外来节点。现在入口挂在 document.body，用 fixed 定位
   * 跟随卡片右上角，不进卡片 DOM，不受 overflow / stacking context 影响。 */
  .wbx-video-entry{
    position:fixed;left:0;top:0;z-index:2147483000;pointer-events:auto;
    display:inline-flex;align-items:center;gap:4px;
    padding:3px 5px;border-radius:10px;background:rgba(18,18,22,.78);
    box-shadow:0 2px 10px rgba(0,0,0,.30);
  }
  .wbx-video-entry button{
    position:static;display:inline-flex;align-items:center;
    height:22px;padding:0 9px;border:none;border-radius:8px;cursor:pointer;
    color:#fff;font-size:12px;line-height:22px;font-weight:600;white-space:nowrap;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
  }
  .wbx-video-entry button:disabled{opacity:.6;cursor:default;}
  .wbx-video-entry .wbx-fwd-btn{background:#ff7800;box-shadow:0 1px 3px rgba(255,120,0,.5);}
  .wbx-video-entry .wbx-fwd-btn:hover{background:#ff8c1a;}
  .wbx-video-entry .wbx-clip-btn{background:#1da1f2;box-shadow:0 1px 3px rgba(29,161,242,.5);}
  .wbx-video-entry .wbx-clip-btn:hover{background:#1589d1;}
  /* 1.5.2：视频工作台 + 卡片上的「视频剪辑」快捷入口 */
  .wbx-video-btn{
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#1da1f2;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(29,161,242,.4);white-space:nowrap;
  }
  .wbx-video-btn:hover{background:#1589d1;}
  #wbx-video-studio{
    position:fixed !important;right:20px !important;bottom:20px !important;
    z-index:2147483647 !important;width:360px !important;max-height:82vh !important;
    overflow:auto !important;display:block !important;box-sizing:border-box !important;
    background:#fff !important;color:#222 !important;border:2px solid #1da1f2 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:12px !important;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  .wbx-vs-head{
    display:flex !important;align-items:center;justify-content:space-between;
    padding:10px 12px;background:#1da1f2 !important;color:#fff !important;
    font-weight:700;border-radius:12px 12px 0 0;
  }
  .wbx-vs-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  .wbx-vs-body{padding:10px 12px 12px;}
  .wbx-vs-video{width:100%;max-height:200px;display:block;background:#000;border-radius:8px;}
  .wbx-vs-row{display:flex;align-items:center;gap:6px;margin:9px 0;flex-wrap:wrap;}
  .wbx-vs-row label{margin:0;font-weight:400;color:#444;}
  .wbx-vs-row select,.wbx-vs-seg input{
    border:1px solid #d9d9d9;border-radius:6px;padding:3px 5px;font-size:12px;
    background:#fff;color:#222;box-sizing:border-box;
  }
  .wbx-vs-seg{display:flex;align-items:center;gap:5px;margin:6px 0;}
  .wbx-vs-seg span{color:#666;font-size:11px;min-width:22px;}
  .wbx-vs-seg input{width:66px;}
  .wbx-vs-seg button{
    border:none;background:#f0f0f0;color:#666;border-radius:6px;
    padding:3px 7px;cursor:pointer;font-size:12px;
  }
  .wbx-vs-seg button:hover{background:#ffe0e0;color:#c33;}
  .wbx-vs-add{
    border:1px dashed #1da1f2;background:#f3faff;color:#1589d1;
    border-radius:7px;padding:5px 9px;cursor:pointer;font-size:11px;font-weight:600;
  }
  .wbx-vs-main{
    display:block !important;width:100% !important;margin:10px 0 6px !important;
    border:none !important;border-radius:9px !important;background:#ff7800 !important;
    color:#fff !important;font-size:13px !important;font-weight:700 !important;
    padding:9px 8px !important;cursor:pointer;
  }
  .wbx-vs-main:hover{background:#ff8c1a !important;}
  .wbx-vs-main:disabled{opacity:.6;cursor:default;}
  .wbx-vs-open{
    display:block !important;width:100% !important;margin:6px 0 !important;
    border:none !important;border-radius:9px !important;background:#1da1f2 !important;
    color:#fff !important;font-size:13px !important;font-weight:700 !important;
    padding:9px 8px !important;cursor:pointer;
  }
  .wbx-vs-open:hover{background:#1589d1 !important;}
  .wbx-vs-mini{
    flex:1;border:1px solid #ff7800;background:#fff7f0;color:#d96000;
    border-radius:8px;font-size:11px;padding:7px 4px;cursor:pointer;font-weight:600;
  }
  .wbx-vs-mini:hover{background:#ffe8d0;}
  .wbx-vs-actions{display:flex;gap:8px;}
  .wbx-vs-bar{height:6px;background:#eef1f4;border-radius:4px;overflow:hidden;margin:8px 0 4px;}
  .wbx-vs-bar > i{display:block;height:100%;width:0;background:#1da1f2;transition:width .2s;}
  .wbx-vs-status{color:#d96000;font-weight:600;min-height:16px;line-height:1.4;}
  .wbx-vs-hint{color:#777;line-height:1.5;font-size:11px;margin-top:8px;}
  /* 1.5.18：发推正文可编辑，避免把播放器乱码直接预填到 X */
  .wbx-vs-caption{margin:10px 0 2px;}
  .wbx-vs-cap-label{font-size:11px;font-weight:700;color:#3a4756;margin-bottom:4px;line-height:1.4;}
  .wbx-vs-cap-input{display:block;width:100%;box-sizing:border-box;min-height:54px;resize:vertical;
    border:1px solid #dfe7ef;border-radius:8px;padding:7px 8px;font-size:12px;line-height:1.5;
    color:#22303c;background:#fff;font-family:inherit;}
  .wbx-vs-cap-input:focus{outline:2px solid #ffb35c;border-color:#ff8c1a;}
  .wbx-vs-cap-miss{border-color:#e5a3a3;background:#fff8f6;}
  .wbx-vs-preview{position:relative;}
  .wbx-vs-wm{border:1px solid #dfe7ef;border-radius:9px;padding:8px;margin:9px 0;background:#f7fbff;}
  .wbx-vs-wm-title{font-size:11px;color:#3a4756;font-weight:700;margin-bottom:6px;line-height:1.4;}
  .wbx-vs-wm-presets{display:flex;flex-wrap:wrap;gap:5px;}
  .wbx-vs-wm-presets button{
    border:1px solid #d9e2ec;background:#fff;color:#41556b;border-radius:6px;
    padding:4px 7px;font-size:11px;cursor:pointer;line-height:1.3;
  }
  .wbx-vs-wm-presets button:hover{border-color:#ff7800;color:#d96000;}
  .wbx-vs-wm-presets button.on{background:#ff7800;border-color:#ff7800;color:#fff;font-weight:700;}
  .wbx-vs-wm-pick{margin-top:7px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
  .wbx-vs-wm-pick button{
    border:1px solid #1da1f2;background:#f3faff;color:#1589d1;border-radius:6px;
    padding:4px 8px;font-size:11px;cursor:pointer;font-weight:600;
  }
  .wbx-vs-wm-pick button.on{background:#1da1f2;color:#fff;}
  .wbx-vs-wm-coord{font-size:10px;color:#6b7887;line-height:1.5;}
  .wbx-vs-wm-overlay{position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none;}
  .wbx-vs-wm-overlay.picking{pointer-events:auto;cursor:crosshair;background:rgba(0,0,0,.14);}
  .wbx-vs-wm-rect{position:absolute;border:2px dashed #ff7800;background:rgba(255,120,0,.2);box-sizing:border-box;}
  .wbx-vs-wm-warn{color:#c0392b;font-weight:700;}
  #wbx-gallery.wbx-vs-shift{right:396px !important;}
  `;
  const style = document.createElement('style');
  style.id = 'wbx-style';
  style.textContent = css;
  document.head.appendChild(style);
}

// ---------- 图片地址升级到原图 ----------
// 微博把缩略图尺寸段换成 large；其他站没有统一尺寸规则，直接返回原地址。
const FALLBACK_SIZE_UPGRADE = {
  hostPattern: 'sinaimg\\.cn/',
  tokens: ['thumb150','thumb300','square','thumbnail','bmiddle','mw690','mw1024','mw2048','orj360','orj480','small','middle'],
  target: 'large'
};
function upgradeImageUrl(url) {
  if (!url) return url;
  let u = url.trim();
  if (u.startsWith('//')) u = 'https:' + u;
  const cfg = (SITE && SITE.sizeUpgrade) || (SITE ? null : FALLBACK_SIZE_UPGRADE);
  if (cfg) {
    for (const t of cfg.tokens) {
      const re = new RegExp('(' + cfg.hostPattern + ')' + t + '/');
      if (re.test(u)) { u = u.replace(re, '$1' + cfg.target + '/'); break; }
    }
  }
  // X 的缩略图尺寸写在 query：?format=jpg&name=small → name=orig 才是原图。
  // 只替换这一个参数，format / 签名等其余参数原样保留。
  const q = SITE && SITE.querySize;
  if (q) {
    const re = new RegExp('([?&]' + q.key + '=)[^&#]+', 'i');
    if (re.test(u)) u = u.replace(re, '$1' + q.value);
    else u += (u.indexOf('?') >= 0 ? '&' : '?') + (q.fallback || q.key + '=' + q.value);
  }
  // 微博 large 图的 query 是无关参数；其他站（小红书签名、知乎图片参数、
  // X 的 format）的 query 含鉴权/格式信息，必须完整保留，否则请求会 403。
  return (!SITE || SITE.id === 'weibo') ? u.split('?')[0] : u;
}

// ---------- 内容单元解析 ----------
/*
 * 微博新版首页每条博文是一个 <article>，内部顺序大致是：
 *   推荐F注条 → 作者行(头像/昵称/时间/认证) → 正文 → 图片墙/视频 → 工具栏
 *
 * 统一以「正文节点」为锚点：按钮挂在它的右上角，文字/图片/视频/作者都从
 * 同一个内容单元解析，保证「看到哪条就转哪条」。
 */
/*
 * 1.5.2：视频信号。
 * 微博的视频有三套完全不一样的 DOM：
 *   ① 首页信息流：article 里是播放器封面 + 「xxx的微博视频」链接，播放前没有 <video>；
 *   ② /tv 视频频道：网格卡片，既没有 article 也没有 feed_list 属性；
 *   ③ video.weibo.com 播放页：整页只有一个播放器。
 * 旧版只认 `video, [class*="video"]`，① 的封面阶段和 ② 的网格都识别不到，
 * 于是「找不到正文节点 + 找不到媒体根」就直接 return，按钮一个都不注入。
 */
const VIDEO_SIGNAL_SEL = [
  'video',
  'source[src*=".mp4"]',
  'a[href*="video.weibo.com/show"]',
  'a[href*="/tv/show/"]',
  'a[href*="fid="][href*="video"]',
  '[class*="woo-video"]',
  '[class*="video-card"]',
  '[class*="video-item"]',
  '[class*="video-player"]',
  '[node-type*="video"]',
  '[data-type="video"]',
  'button[title*="播放"]',
  '[aria-label*="播放视频"]'
].join(',');

const CARD_SELECTORS = (SITE && SITE.cardSelectors) || [
  'article', 'div[action-type="feed_list_item"]', 'div.card-wrap', 'div.WB_cardwrap'
];
const TEXT_SELECTORS = (SITE && SITE.textSelectors) || [
  '[node-type="feed_list_content"]', '.WB_text', '.weibo-text',
  '[data-text]', '.detail_text', '.woo-text'
];
const MEDIA_SELECTORS = (SITE && SITE.mediaSelectors) || [
  '[node-type="feed_list_media"]', '.WB_media_wrap', '.woo-picture-main',
  '[class*="picture"]', '[class*="video"]', '[class*="media"]'
];
// 头像域名：微博 tvax*/tva*.sinaimg.cn；其他站各自配置
const AVATAR_HOSTS = (SITE && SITE.avatarHosts) ||
  [/(?:^|\/\/)(?:tvax|tva)\d*\.sinaimg\.cn/i];
// 头像/昵称链接里的图一律不算内容图；各站链接结构不同，可在站点配置里覆盖
const AVATAR_LINK_SELECTOR = (SITE && SITE.avatarLinkSelector) ||
  'a[href*="/u/"], a[href*="/user/"], a[href*="/people/"]';
// 内容图必有尺寸段（微博 large / mw2000 / orj1080 ...）；其他站不强制
const CONTENT_SIZE = SITE
  ? SITE.contentSize
  : /\/(?:large|mw2000|mw1024|mw2048|mw690|orj1080|orj480|orj360|bmiddle|woriginal|original|thumb150|thumb300|small|middle|square|thumbnail)\//i;

// 图片是否属于当前站点的内容图域名；非微博站允许宽松识别通用图片 URL
function isImageHost(src) {
  if (!src) return false;
  const hosts = (SITE && SITE.imageHosts) || [/sinaimg\.cn/i];
  if (hosts.some((r) => r.test(src))) return true;
  if (SITE && SITE.allowGenericImages) {
    return /\.(?:jpg|jpeg|png|webp|gif)(?:\?|#|$)/i.test(src) ||
      /\/(?:img|image|pic|photo)\//i.test(src);
  }
  return false;
}

function isAvatarUrl(src) {
  if (AVATAR_HOSTS.some((r) => r.test(src))) return true;
  return /\/crop\.|\/avatar\/|emoji|face|50x50|180x180/i.test(src);
}

function cleanText(s) {
  return (s || '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

/*
 * 取正文文本时剔除插件自己注入的按钮。
 * 按钮被 append 到正文节点内部，innerText 会把「一键转发 / ⏳ 处理中…」算进正文，
 * 既污染转发到 X 的文字，也会让指纹随按钮状态变化而抖动。
 */
/* 1.3.4 真机事故防护：插件自己注入的 UI 文字。
 * 上一版回复框被重复注入 33 个「AI 评论」按钮，这些文字被当成推文正文
 * 发给 Grok（提示词里是几十个「AI 评论」），模型只回了一个 🤖，
 * 于是页面报「没读到 Grok 的回答块」。所有取正文的路径都必须先过这一层。 */
const WBX_UI_WORDS = [
  '⏳ 生成中', '⏳ 处理中', '处理中…', 'AI 评论', '一键转发', '视频剪辑',
  '再来 3 条', '复制提示词', '读取 Grok 回答', '请生成英文回复', '✦AI 生成',
  '蓝V'   // 1.5.49：蓝V合规回复按钮文字，别被当成推文正文
];
function stripInjectedUi(raw) {
  let s = String(raw || '');
  for (const w of WBX_UI_WORDS) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(esc, 'g'), ' ');
  }
  return s;
}

/* 最终发给 Grok / 用于转发前的统一清洗：去插件 UI、去 X 自身界面词、压空白、限长 */
function sanitizePostText(t) {
  let s = stripInjectedUi(String(t || ''));
  s = s.replace(/Drafts|Replying to\s*@?\S+|Post your reply|Add photos or video|Add a GIF|Generate image|Add poll|Add emoji|Schedule post|Content disclosure|Show translation|Show more/gi, ' ');
  s = cleanText(s.replace(/\s+/g, ' ')).trim();
  return s.slice(0, 1200);
}

function textOfNode(el) {
  if (!el) return '';
  let raw = el.innerText || el.textContent || '';
  try {
    // 「一键转发」和 X 上的「AI 评论」都挂在正文节点里，两个都要剔除，
    // 否则按钮文字会被当成正文转发，内容指纹也会随按钮状态抖动。
    const btns = el.querySelectorAll ? el.querySelectorAll('.wbx-repost-btn, .wbx-comment-btn, .wbx-bluev-btn') : [];
    for (const b of btns) {
      const t = String((b.innerText || b.textContent || '')).trim();
      if (t) raw = raw.split(t).join('');
    }
  } catch (e) {}
  // 按钮被禁用时文字会变成「⏳ 生成中」，上面的 split 就删不掉残留的「AI 评论」；
  // 再用固定词表全局清一遍，连续注入几十个按钮也能清干净。
  return cleanText(stripInjectedUi(raw));
}

/*
 * 转发文字清洗：默认把「正文后面第一个 # 及其后所有内容」删掉，
 * 即去掉微博的话题标签/推广尾巴。
 * 保护：若 # 出现在开头（#话题# 正文…），截断会把正文全删光，
 * 此时自动退化为「只移除 #...# 话题块」，避免转发出空内容。
 * 设置里可切换 stripTopics（只删话题块）/ keep（不处理）。
 */
function cleanRepostText(raw, mode) {
  const t = cleanText(raw);
  if (!t || mode === 'keep') return t;
  const stripTopics = (s) => cleanText(s.replace(/[#＃][^#＃]{0,80}[#＃]/g, ' '));
  if (mode === 'stripTopics') return stripTopics(t);
  const m = /[#＃]/.exec(t);
  if (!m) return t;
  const head = cleanText(t.slice(0, m.index));
  return head.length >= 6 ? head : stripTopics(t);
}

/*
 * 可选署名：在清洗后的正文末尾附上内置账号信息。
 * 默认关闭，保证「删掉 # 后内容」得到的正文保持干净；
 * 开启后由 X intent 一起预填，并做长度保护避免超出推文上限。
 */
function withSignature(text) {
  if (!settings.appendSignature) return text || '';
  const sig = `\n\n— ${MY_X.name} (@${MY_X.handle})\n${MY_X.url}`;
  const MAX = 250;
  const base = text || '';
  if (base.length + sig.length <= MAX) return base + sig;
  return base.slice(0, Math.max(0, MAX - sig.length)) + '…' + sig;
}

/*
 * 在 X 上把别人的推文转成自己的新推文时，可选附上原推链接做来源标注。
 * 只取卡片里第一条 /<用户>/status/<id> 链接（通常是本条推文的时间戳链接），
 * 不取引用推文里的链接，也不改写正文其它部分。
 */
function extractPermalink(card) {
  if (!SITE || SITE.permalink !== 'x') return '';
  try {
    for (const a of card.querySelectorAll('a[href]')) {
      const h = String(a.href || '');
      const m = /(?:x\.com|twitter\.com)\/([^/?#]+)\/status\/(\d+)/i.exec(h)
        || /^\/([^/?#]+)\/status\/(\d+)/.exec(h);
      if (m) return 'https://x.com/' + m[1] + '/status/' + m[2];
    }
  } catch (e) {}
  return '';
}

function withSource(text, card) {
  if (!settings.appendSource || !SITE || SITE.permalink !== 'x') return text || '';
  const link = extractPermalink(card);
  if (!link) return text || '';
  const suffix = '\n\n原文：' + link;
  const MAX = 250;                 // 推文上限 280，留出余量
  const base = text || '';
  if (base.length + suffix.length <= MAX) return base + suffix;
  return base.slice(0, Math.max(0, MAX - suffix.length)) + '…' + suffix;
}

function looksLikeNoise(t) {
  if (!t) return true;
  if (/关注了|的人也关注|^来自\s|小时前|分钟前|^刚刚$/.test(t)) return true;
  if (/^\d{1,2}-\d{1,2}\s|^20\d\d[-/]\d/.test(t)) return true;
  if (/^(?:关注|粉丝|微博|主页|全部|转发|评论|赞|收藏|分享|更多|\d+)$/.test(t)) return true;
  // 微博认证标签只对微博判定，其他站正文里出现「认证」等词不该被当噪声
  if ((!SITE || SITE.id === 'weibo') && t.length < 30 &&
      /(?:博主|超话|创作官|认证|视频号)/.test(t) && !/[。！？，,.!?]/.test(t)) return true;
  return false;
}

function nodeDepth(el, root) {
  let d = 0, p = el && el.parentElement;
  while (p && p !== root && d < 20) { d++; p = p.parentElement; }
  return d;
}

function scoreText(t) {
  let s = t.length;
  if (/[。！？，、；：,.!?]/.test(t)) s += 20;
  if (/#\S+#|@\S+/.test(t)) s += 15;
  if (/\d+小时前|\d+分钟前|已编辑|来自\s|关注了|的人也关注/.test(t)) s -= 60;
  if (t.length < 40 && /(转发|评论|赞|收藏)\s*\d*$/.test(t)) s -= 40;
  return s;
}

/* ---------- 作者信息头剥离 ----------
 * 微博新版把「推荐条 / 作者昵称 / 时间 / 认证标签」和正文放在同一个
 * <article> 里，启发式选出的容器常把整段作者信息一起当成正文：
 *   限宅 F注了 珑美恩雅 昨天 10:32 音乐博主 超话创作官（OaAngel超话）
 *   微博原创视频博主 说实话 如果我是汪峰…
 * innerText 会把这些节点和正文直接粘连（中文之间甚至没有空格），
 * 单靠文本正则切不干净，所以按 DOM 收集元信息块，从开头整块消费掉。
 */
const META_WORD = (SITE && SITE.metaWords) || /(?:博主|超话|创作官|主持人|认证|视频号|达人|会员)/g;
const TIME_WORD = /(?:昨天|前天|今天|刚刚|\d+\s*(?:秒|分钟|小时)前|\d{1,2}:\d{2}|\d{1,2}-\d{1,2}|\d{4}-\d{2}-\d{2})/;
const TOOL_WORD = /^(?:转发|评论|赞|收藏|分享|更多)(?:\s*\d+)?$/;

function isMetaText(t, n) {
  const s = cleanText(t);
  // 正文再长也不能当成「作者信息块」；只有短的头部/标签节点才算
  if (!s || s.length > 80) return false;
  if (/^来自\s/.test(s)) return true;
  if (TOOL_WORD.test(s)) return true;
  if (/关注了/.test(s) && s.length < 30 && !/[。！？]/.test(s)) return true;
  if (TIME_WORD.test(s) && s.length < 60 && !/[。！？，、]/.test(s)) return true;
  const words = (s.match(META_WORD) || []).length;
  if (words >= 2 && s.length < 60 && !/[。！？，、]/.test(s)) return true;
  if (n && String(n.tagName || '').toUpperCase() === 'A') {
    const href = (n.getAttribute && n.getAttribute('href')) || '';
    // 正文里的 @提及也是 /u/ 链接，靠开头的 @ 区分
    if (/\/u\/\d+/.test(href) && !/^[@#]/.test(s) && s.length <= 24) return true;
  }
  return false;
}

function collectMetaFragments(card, el) {
  const out = new Set();
  try {
    card.querySelectorAll('div, span, a, p, section, header, li').forEach((n) => {
      if (n === el) return;
      const t = cleanText(n.innerText || n.textContent || '');
      if (!isMetaText(t, n)) return;
      out.add(t);
      // 推荐条常带尾巴「…的人也关注」，真实作者行紧接在「关注了」后面，
      // 额外收一个短前缀，保证粘连时也能剥掉
      const k = t.indexOf('关注了');
      if (k >= 0) out.add(t.slice(0, k + 3));
    });
  } catch (e) {}
  // 长片段优先：一次删掉整条作者行，避免留下「昨天 10:32」这类残片
  return Array.from(out).sort((a, b) => b.length - a.length);
}

// 忽略双方空白差异，把 frag 当作 s 的前缀消费，返回消费到的位置
function consumePrefix(s, frag) {
  let i = 0;
  for (let j = 0; j < frag.length; j++) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (/\s/.test(frag[j])) continue;
    if (i >= s.length || s[i] !== frag[j]) return -1;
    i++;
  }
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

function stripMetaTail(s) {
  let out = s;
  for (let k = 0; k < 4; k++) {
    const next = out
      .replace(/\s+(?:转发|评论|赞|收藏|分享|更多)\s*\d*\s*$/g, '')
      .replace(/\s+来自\s*\S+\s*$/g, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

// 纯昵称片段（「珑美恩雅」）只有后面还接着时间/认证信息时才算作者行，
// 否则正文恰好以某人名字开头时会被误删。
function isNameFrag(f) {
  return !TIME_WORD.test(f) && !(f.match(META_WORD) || []).length &&
    !/关注了|来自/.test(f) && !TOOL_WORD.test(f);
}

// 取正文：先按 DOM 元信息块剥掉作者信息头，再去掉工具栏尾巴
function bodyText(card, el) {
  const raw = textOfNode(el);
  if (!raw) return '';
  const frags = (card && card.querySelectorAll) ? collectMetaFragments(card, el) : [];
  let s = raw;
  let changed = true;
  for (let guard = 0; changed && guard < 12; guard++) {
    changed = false;
    for (const f of frags) {
      const cut = consumePrefix(s, f);
      if (cut <= 0 || s.length - cut < 4) continue;
      const rest = s.slice(cut, cut + 8);
      if (isNameFrag(f) && !(TIME_WORD.test(rest) || (rest.match(META_WORD) || []).length)) continue;
      s = s.slice(cut);
      changed = true;
      break;
    }
  }
  const out = cleanText(stripMetaTail(s));
  // 保护：别把短正文误删成空，宁可保留原文
  return out.length >= 4 || out === raw ? out : raw;
}

function findTextNode(card) {
  const hits = new Set();
  TEXT_SELECTORS.forEach((s) => {
    try { card.querySelectorAll(s).forEach((n) => hits.add(n)); } catch (e) {}
  });
  const scored = [];
  hits.forEach((n) => {
    const raw = textOfNode(n);
    const t = bodyText(card, n);
    if (t.length >= 4 && !looksLikeNoise(t)) {
      scored.push({ n, len: t.length, meta: raw.length - t.length });
    }
  });
  if (scored.length) {
    // X 等带引用推文的卡片：命中多个正文节点时按 DOM 顺序取第一个（主推文），
    // 不能按长度排序，否则更长的引用推文会被当成正文转发走。
    if (SITE && SITE.preferFirstText) return scored[0].n;
    // 长度相同则优先「不含元信息」的节点：按钮要锚在正文，不是作者行
    scored.sort((a, b) => (b.len - a.len) || (a.meta - b.meta));
    return scored[0].n;
  }
  const cands = [];
  try {
    card.querySelectorAll('div, p, span, section').forEach((el) => {
      if (el.closest && el.closest('[node-type="feed_list_options"], .card-act, footer')) return;
      if (isMetaText(textOfNode(el), el)) return;
      // 排除嵌套卡片/原生按钮，但忽略插件自己注入的「一键转发」按钮
      if (el.querySelector) {
        const blockers = Array.from(el.querySelectorAll('article, button'));
        const isOurs = (n) => /\bwbx-(?:repost|comment|bluev)-btn\b/.test(String((n && n.className) || ''));
        if (blockers.some((n) => !isOurs(n))) return;
      }
      const raw = textOfNode(el);
      const t = bodyText(card, el);
      if (t.length >= 6 && !looksLikeNoise(t)) {
        // 元信息删得越多，说明这个容器越可能是「作者行+正文」的大壳子，降低优先级
        const meta = raw.length - t.length;
        cands.push({ el, score: scoreText(t) - meta * 2, depth: nodeDepth(el, card) });
      }
    });
  } catch (e) {}
  if (!cands.length) return null;
  cands.sort((a, b) => (b.score - a.score) || (b.depth - a.depth));
  return cands[0].el;
}

function findMediaRoot(card) {
  for (const s of MEDIA_SELECTORS) {
    try {
      const n = card.querySelector(s);
      if (n && (n.querySelectorAll('img').length || n.querySelectorAll('video').length ||
        n.querySelector(VIDEO_SIGNAL_SEL))) return n;
    } catch (e) {}
  }
  /* 1.5.2：播放器封面是 CSS 背景图、播放前没有 <video> 时，
   * 用视频链接 / 播放按钮的父容器当媒体根，别再退化成整张卡片。 */
  try {
    const sig = card.querySelector(VIDEO_SIGNAL_SEL);
    if (sig && sig.parentElement && sig.parentElement !== card) return sig.parentElement;
  } catch (e) {}
  return card;
}

/*
 * 图片懒加载：各站把真实地址放在 src / data-src / data-original / srcset，
 * 顺序由站点配置决定（微信几乎只在 data-src，知乎偏好 data-original）。
 */
function pickImageSrc(im) {
  const keys = (SITE && SITE.imageAttrs) ||
    ['src', 'data-src', 'data-original', 'data-lazy-src', 'data-url', 'data-original-src'];
  for (const k of keys) {
    const v = im.getAttribute && im.getAttribute(k);
    if (v && isImageHost(v)) return v;
  }
  const ss = im.getAttribute && im.getAttribute('srcset');
  if (ss) {
    const m = /https?:\/\/[^\s,]+/i.exec(ss);
    if (m && isImageHost(m[0])) return m[0];
  }
  return (im.src && isImageHost(im.src)) ? im.src : '';
}

// 部分站点把九宫格渲染成 div 的 CSS 背景图，而不是 <img>
function bgImageUrl(el) {
  try {
    let s = (el.getAttribute && el.getAttribute('style')) || '';
    if (!s && typeof getComputedStyle === 'function') {
      s = (getComputedStyle(el).backgroundImage || '').toString();
    }
    const hostPat = (SITE && SITE.imageHostPattern) || 'sinaimg\\.cn';
    const re = new RegExp(
      "url\\(['\"]?((?:https?:)?\\/\\/[^'\")\\s]+" + hostPat + "[^'\")\\s]+)['\"]?\\)", 'i');
    const m = re.exec(String(s).replace(/\\\//g, '/'));
    return m && isImageHost(m[1]) ? m[1] : '';
  } catch (e) { return ''; }
}

function collectContentImages(root, strict) {
  const urls = [];
  const push = (src) => {
    if (!src || !isImageHost(src)) return;
    if (isAvatarUrl(src)) return;
    if (/^data:image|\/loading|placeholder|blank\.gif|1x1/i.test(src)) return;
    // 宽松识别图片的站点要额外排除 logo / 二维码等装饰图
    if (SITE && SITE.allowGenericImages && /logo|icon|sprite|qrcode|banner/i.test(src)) return;
    if (strict && CONTENT_SIZE && !CONTENT_SIZE.test(src)) return;
    const up = upgradeImageUrl(src);
    if (up && !urls.includes(up)) urls.push(up);
  };
  try {
    root.querySelectorAll('img').forEach((im) => {
      // 头像/昵称链接里的图一律不算内容图
      if (im.closest && im.closest(AVATAR_LINK_SELECTOR)) return;
      push(pickImageSrc(im));
    });
    root.querySelectorAll('[style]').forEach((el) => push(bgImageUrl(el)));
    // 纯 CSS 类设置的背景图（没有 inline style）也要能采到
    root.querySelectorAll('div[class*="picture"], li[class*="picture"], div[class*="pic"], li[class*="pic"]')
      .forEach((el) => {
        if (el.getAttribute && el.getAttribute('style')) return;
        push(bgImageUrl(el));
      });
  } catch (e) {}
  return urls;
}

/*
 * 多图最容易漏采：微博把九宫格拆到多个媒体容器，旧代码只取
 * findMediaRoot() 命中的「第一个」容器，于是 3/9 张图只剩首图，
 * 托盘因为 images.length === 1 根本不会弹。改成遍历所有媒体容器
 * + 整卡严格兜底，按升级后的 large 地址去重合并。
 */
/*
 * 微博把九宫格的全部 pic_ids / pic_infos 放在 React props、内联 JSON 或
 * data-* 里，页面上往往只渲染首图（其余滚动/点开才加载）。从整卡 HTML
 * 里补抓内容图地址，才能一次拿到全部，而不是只转走第一张。
 */
function collectEmbeddedImageUrls(card) {
  const out = [];
  // 只有微博的尺寸段规则明确；其他站不做内联补抓，避免把整页推荐图采进来
  const tokens = SITE ? SITE.embeddedTokens
    : 'large|mw2000|mw2048|mw1024|mw690|orj1080|orj480|bmiddle|woriginal|original';
  if (!tokens) return out;
  try {
    const html = String(card.innerHTML || '')
      .replace(/\\\//g, '/').replace(/&amp;/g, '&')
      .replace(/\\u002F/gi, '/').replace(/\\u003A/gi, ':');
    const hostPat = (SITE && SITE.imageHostPattern) || 'sinaimg\\.cn';
    const re = new RegExp(
      '(?:https?:)?\\/\\/[\\w.-]*' + hostPat + '\\/(?:' + tokens +
      ')\\/[^\\s"\'<>,;)\\\\]+?\\.(?:jpg|jpeg|png|webp|gif)', 'gi');
    (html.match(re) || []).forEach((u) => {
      const full = u.startsWith('//') ? 'https:' + u : u;
      if (isAvatarUrl(full)) return;
      const up = upgradeImageUrl(full);
      if (up && !out.includes(up)) out.push(up);
    });
  } catch (e) {}
  return out;
}

function collectAllContentImages(card) {
  const out = [];
  const seen = new Set();
  const addAll = (root, strict) => {
    collectContentImages(root, strict).forEach((u) => {
      if (!seen.has(u)) { seen.add(u); out.push(u); }
    });
  };
  MEDIA_SELECTORS.forEach((s) => {
    try { card.querySelectorAll(s).forEach((n) => addAll(n, false)); } catch (e) {}
  });
  addAll(card, true);
  // 内联数据补抓放在最后：DOM 里已渲染的图保持原顺序（首图仍是剪贴板那张）
  collectEmbeddedImageUrls(card).forEach((u) => {
    if (!seen.has(u)) { seen.add(u); out.push(u); }
  });
  // 微博单条最多 9 张内容图；异常页面（推荐流/广告）不能无限采下去
  return out.slice(0, 9);
}

// ---------- 视频地址提取 ----------
// 微博视频有三种形态：直接 <video src=mp4>、<source src=mp4>、
// 播放器用 blob:(MSE) 而真实地址藏在 data-* / 内联 HTML 里。
// 三条路径都试；仍拿不到时由 offscreen 用 bid 走公开接口兜底。
function normUrl(u) {
  let v = String(u || '')
    .replace(/\\\//g, '/').replace(/&amp;/g, '&')
    .replace(/\\u002F/gi, '/').replace(/\\u003A/gi, ':')
    .trim();
  if (!v || /^blob:/i.test(v)) return '';
  if (v.startsWith('//')) return 'https:' + v;
  return /^https?:\/\//i.test(v) ? v : '';
}

function collectVideoUrls(card) {
  const out = [];
  const videoRe = (!SITE || SITE.id === 'weibo') ? /\.mp4|video\.weibocdn\.com/i : /\.mp4/i;
  const add = (u) => {
    const v = normUrl(u);
    if (v && videoRe.test(v) && !out.includes(v)) out.push(v);
  };
  try {
    card.querySelectorAll('video, source').forEach((v) => {
      add(v.getAttribute('src'));
      add(v.getAttribute('data-src'));
      add(v.src);
      add(v.currentSrc);
    });
  } catch (e) {}
  try {
    card.querySelectorAll('[data-src], [data-url], [data-video], [data-mp4], a[href]').forEach((el) => {
      ['data-src', 'data-url', 'data-video', 'data-mp4', 'href'].forEach((k) => add(el.getAttribute(k)));
    });
  } catch (e) {}
  // 兜底：整卡 HTML 里的 mp4 链接（React props / 内联 JSON 里常出现）
  try {
    const html = String(card.innerHTML || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    (html.match(/https?:\/\/[^"'\s<>]+?\.mp4[^"'\s<>]*/gi) || []).forEach(add);
  } catch (e) {}
  return out;
}

function hasVideoElement(card) {
  try {
    if (card.querySelector(VIDEO_SIGNAL_SEL)) return true;
    /* 播放器挂在 shadow DOM 里时，卡片自身的 querySelector 看不到 */
    const all = card.querySelectorAll('*');
    for (let i = 0; i < all.length && i < 160; i++) {
      const sr = all[i] && all[i].shadowRoot;
      if (sr && sr.querySelector && sr.querySelector('video, [class*="video"]')) return true;
    }
  } catch (e) {}
  return false;
}

function extractUid(card) {
  try {
    const links = card.querySelectorAll('a[href]');
    for (const a of links) {
      const m = /weibo\.com\/(\d{5,})\/[A-Za-z0-9]{6,}/.exec(a.href || '');
      if (m) return m[1];
    }
    for (const a of links) {
      const m = /weibo\.com\/(?:u|n)\/(\d{5,})/.exec(a.href || '');
      if (m) return m[1];
    }
  } catch (e) {}
  return null;
}

function extractBid(card) {
  try {
    for (const a of card.querySelectorAll('a[href]')) {
      const h = a.href || '';
      let m = /weibo\.com\/\d{5,}\/([A-Za-z0-9]{6,})/.exec(h);
      if (m) return m[1];
      m = /(?:m\.weibo\.cn\/status\/|\/detail\/|\/status\/)([A-Za-z0-9]{6,})/.exec(h);
      if (m) return m[1];
    }
    /* 1.5.2：/tv 视频频道与 video.weibo.com 播放页没有 /uid/bid 形式的
     * 永久链接，只有 fid=1034:<16 位 mid>。公开接口同样按 id 接受 mid，
     * 拿它当兜底，工作台才有办法解析出 HD 原片。 */
    for (const a of card.querySelectorAll('a[href]')) {
      const h = a.href || '';
      if (!/video\.weibo\.com\/show|\/tv\/show\/|fid=/i.test(h)) continue;
      const m = /(?:fid=|%3A|\/tv\/show\/)\s*(?:1034(?::|%3A))?(\d{10,20})/i.exec(h);
      if (m) return m[1];
    }
    if (card.dataset && /^\d{10,20}$/.test(String(card.dataset.mid || card.dataset.fid || ''))) {
      return String(card.dataset.mid || card.dataset.fid);
    }
  } catch (e) {}
  return null;
}

// 统一解析：按钮、文字、图片、视频、作者都来自同一个内容单元
function resolvePost(card) {
  const textNode = findTextNode(card);
  const text = bodyText(card, textNode);
  const imageUrls = collectAllContentImages(card);
  const videoUrls = collectVideoUrls(card);
  const hasVideo = hasVideoElement(card) || videoUrls.length > 0;
  // bid / uid 是微博专属的公开接口参数；其他站不能拿去请求 m.weibo.cn
  const isWeibo = !SITE || SITE.permalink === 'weibo';
  return {
    card, textNode, text, imageUrls, videoUrls, hasVideo,
    bid: isWeibo ? extractBid(card) : null,
    uid: isWeibo ? extractUid(card) : null
  };
}

/*
 * 微博首页无限滚动会复用 <article> 节点：往下滚后同一个 DOM 节点里的
 * 内容已经换成另一条博文，但旧按钮和旧数据还挂在上面。
 * 指纹只用「bid + 正文前 40 字」，故意不含图片地址 —— 懒加载填 src
 * 不应触发重建，否则滚动时按钮会不停闪烁。
 */
function postFingerprint(post) {
  return [post.bid || '', (post.text || '').slice(0, 40)].join('|');
}

// 轻量指纹：已注入的卡片在每轮扫描时只算 bid + 正文，不重复扫图片/视频/innerHTML
function quickFingerprint(card) {
  const tn = findTextNode(card);
  return postFingerprint({
    bid: extractBid(card),
    text: bodyText(card, tn)
  });
}

// ---------- 找卡片 + 注入按钮 ----------
function getCards() {
  // 合并所有选择器（而不是命中第一个就 break）：无限滚动插入的新卡片
  // 可能用不同容器，漏一种是「往下拉没按钮」的常见原因
  const set = new Set();
  for (const s of CARD_SELECTORS) {
    try { document.querySelectorAll(s).forEach((el) => set.add(el)); } catch (e) {}
  }
  const all = Array.from(set);
  return all.filter((c) => !all.some((o) => o !== c && o.contains && o.contains(c)));
}

function findAnchor(card, textNode) {
  if (!textNode) return null;
  const tag = (textNode.tagName || '').toUpperCase();
  if (tag === 'DIV' || tag === 'SECTION' || tag === 'P' || tag === 'ARTICLE') return textNode;
  let el = textNode.parentElement;
  for (let i = 0; i < 2 && el && el !== card; i++) {
    const t = (el.tagName || '').toUpperCase();
    if (t === 'DIV' || t === 'SECTION' || t === 'P') return el;
    el = el.parentElement;
  }
  return textNode;
}

function ensureRelative(el) {
  try {
    if (!el.style) return;
    const cs = typeof getComputedStyle === 'function' ? getComputedStyle(el) : null;
    // 宿主自己已有定位上下文（absolute/fixed/relative）就不要改，避免破坏微博布局
    if (cs && cs.position && cs.position !== 'static') return;
    // important：微博的 CSS 常带更高优先级，普通 inline 会被覆盖导致按钮飘走
    if (typeof el.style.setProperty === 'function') {
      el.style.setProperty('position', 'relative', 'important');
    } else {
      el.style.position = 'relative';
    }
  } catch (e) {
    if (el.style) el.style.position = 'relative';
  }
}

/* 1.4.10：按钮已上移到编辑区上方外侧，若宿主正好 overflow:hidden 会被整条裁掉。
 * 只在真的检测到裁剪时才放开，没裁剪时一个样式都不碰，避免破坏 X 的布局。 */
function allowReplyToolsOutside(host) {
  try {
    if (!host || !host.style || typeof getComputedStyle !== 'function') return;
    const cs = getComputedStyle(host);
    if (!cs) return;
    const clipped = String(cs.overflow || '').indexOf('hidden') !== -1 ||
      String(cs.overflowY || '').indexOf('hidden') !== -1;
    if (!clipped) return;
    if (host.classList && host.classList.add) host.classList.add('wbx-reply-tools-host');
    else if (typeof host.style.setProperty === 'function') {
      host.style.setProperty('overflow', 'visible', 'important');
    }
  } catch (e) { /* 取不到样式就不动 X 的布局 */ }
}

function markNativeRepost(card) {
  const bar = card.querySelector('[node-type="feed_list_options"], .card-act, footer');
  const scope = bar || card;
  let n = 0;
  try {
    scope.querySelectorAll('a, button, li, span').forEach((el) => {
      if (n >= 1) return;
      const txt = (el.innerText || el.textContent || '').replace(/\s/g, '');
      if (txt.includes('转发') && !el.dataset.wbxMarked && el.className !== 'wbx-repost-btn') {
        el.dataset.wbxMarked = '1';
        el.classList.add('wbx-repost-mark');
        el.title = (el.title ? el.title + '；' : '') + '点内容右上角「一键转发」';
        n++;
      }
    });
  } catch (e) {}
}

function injectIntoCard(card) {
  /*
   * 修复：早退校验用 quickFingerprint(card)，保存的却曾经是
   * postFingerprint(post)（两者口径不同，bid/文本清洗结果常不一致）。
   * 结果每轮扫描都判定「内容变了」→ 删掉按钮再建 → 触发 MutationObserver
   * → 再扫描 → 无限自触发循环，按钮节点活不过几百毫秒，用户点击直接丢失。
   * 现在校验和保存统一用同一个 qfp，内容不变时一律早退、不再碰 DOM。
   */
  /* 1.5.2：视频单元若已挂独立悬浮入口，不要再叠一组标准按钮，
   * 否则两套入口互相触发 MutationObserver，按钮会不停闪烁。 */
  const floating = card.querySelector && card.querySelector('.wbx-video-entry');
  if (floating) return;
  const qfp = quickFingerprint(card);
  // 1.3.1 起「AI 评论」按钮移到 X 回复填写区右侧，卡片上只留「一键转发」。
  const existing = card.querySelector('.wbx-btn-group') || card.querySelector('.wbx-repost-btn');
  const groupIntact = existing && (String(existing.className || '').indexOf('wbx-btn-group') === -1 ||
    (existing.querySelector && existing.querySelector('.wbx-repost-btn')));
  if (existing && groupIntact && card.contains(existing) && card.dataset.wbxFp === qfp) return;

  const post = resolvePost(card);
  if (!post.text && !post.imageUrls.length && !post.hasVideo) return;

  /* 1.5.4：微博视频卡片不再往卡片内部挂按钮组。真机（1.5.3，2026-11-14）
   * 确认首页视频帖的按钮会被播放器图层 / 微博框架重渲染抹掉，且播放器无障碍
   * 文本不断变化会让 quickFingerprint 抖动、每轮扫描删了重建。视频入口统一
   * 交给 injectVideoEntries() 挂在 document.body 的根层固定条；这里清掉旧版
   * 可能留下的按钮组、记下指纹后早退，不再对卡片做任何 DOM 写入。 */
  if (post.hasVideo && SITE && SITE.id === 'weibo') {
    if (existing) { try { existing.remove(); } catch (e) {} }
    card.dataset.wbxFp = qfp;
    return;
  }

  // 内容变了 / 按钮被框架删掉 → 移除旧按钮重建
  if (existing) { try { existing.remove(); } catch (e) {} }
  // 1.3.1 迁移：老版本把「AI 评论」挂在卡片正文里，全部清掉，改由回复区注入
  try {
    card.querySelectorAll('.wbx-comment-btn').forEach((n) => {
      if (!String(n.className || '').includes('wbx-reply-btn')) n.remove();
    });
  } catch (e) {}
  delete card.dataset.wbxInjected;

  // 纯图/纯视频微博可能没有正文节点：退化到媒体墙，它同样位于内容区而非作者行
  let anchorNode = post.textNode;
  if (!anchorNode) {
    const media = findMediaRoot(card);
    if (media !== card) anchorNode = media;
    else {
      const v = card.querySelector('video') || card.querySelector(VIDEO_SIGNAL_SEL);
      if (v && v.parentElement) anchorNode = v.parentElement;
    }
  }
  /* 1.5.2：视频卡片（首页播放器封面 / /tv 网格）常常一个正文节点都没有，
   * 旧版在这里直接 return，用户就看不到任何按钮。现在一律退回卡片本身，
   * 保证只要是内容单元就至少有一个可点入口。 */
  if (!anchorNode) anchorNode = card;
  const host = findAnchor(card, anchorNode) || card;
  if (!host || !host.appendChild) return;
  ensureRelative(host);
  markNativeRepost(card);

  const btn = document.createElement('button');
  btn.className = 'wbx-repost-btn';
  btn.type = 'button';
  btn.textContent = '一键转发';
  btn.title = 'TapeOut 涨粉神器 · 整理正文与配图，手动发送到 X · ' + WBX_VERSION;
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    // 不用闭包里的 card：DOM 复用后它可能已不是当前这条；从按钮向上找真实宿主
    const liveCard = (btn.closest && btn.closest(CARD_SELECTORS.join(','))) || card;
    // 不缓存 post：点击瞬间重新解析，才能拿到滚动/懒加载后的真实正文和图片
    return onRepost(liveCard, btn);
  });

  const group = document.createElement('div');
  group.className = 'wbx-btn-group';
  group.appendChild(btn);

  /* 1.5.2：视频卡片额外给一个直达「视频工作台」的入口。此前视频只走后台
   * 下载原片 + 直接打开 X，页面上没有任何可见的视频操作，用户看不到
   * 「视频部分的一键转发」。 */
  if (post.hasVideo) {
    group.classList.add('wbx-btn-group-video');
    const vbtn = document.createElement('button');
    vbtn.className = 'wbx-video-btn';
    vbtn.type = 'button';
    vbtn.textContent = '视频剪辑';
    vbtn.title = '剪接片段 + 逐帧去水印 + 导出，手动发送到 X · ' + WBX_VERSION;
    vbtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const liveCard = (vbtn.closest && vbtn.closest(CARD_SELECTORS.join(','))) || card;
      return onVideoStudio(liveCard);
    });
    group.appendChild(vbtn);
  }

  host.appendChild(group);
  card.dataset.wbxFp = qfp;   // 与早退判断同口径，切勿改成 postFingerprint(post)
  card.dataset.wbxInjected = '1';
}

/* ---------- 1.3.1：X 回复填写区右侧的「AI 评论」按钮 ----------
 * 实测（2026-11-08，已登录 x.com）：点推文的「回复」会跳 /compose/post 弹窗，
 * 输入框 <div aria-label="Post text" role="textbox" contenteditable>，
 * 空值旁显示「Post your reply」，下方工具栏末尾是 Reply 按钮。
 * 主发推框也用 aria-label="Post text"，所以必须靠 Replying to / Post your reply
 * 这类上下文判定，不能只按选择器抓。按钮挂在输入框父容器（编辑区）右上角，
 * 选中候选后直接写回这个框，不再另开 intent 发推页。
 */
const REPLY_CFG = (SITE && SITE.reply) || {
  inputSelectors: [
    'div[aria-label="Post text"][role="textbox"]',
    '[data-testid^="tweetTextarea"][contenteditable="true"]',
    'div[role="textbox"][contenteditable="true"]'
  ],
  scopeSelectors: ['[data-testid="inlineReplyComposer"]', '[role="dialog"]'],
  sendSelectors: ['[data-testid="tweetButtonInline"]', '[data-testid^="tweetButton"]'],
  replyHints: ['Replying to', 'Post your reply', 'Reply to', '回复'],
  postHints: ["What's happening", 'What is happening'],
  sendTexts: ['Reply', '回复', '发布', '回覆', '发送']
};

function replyInputSelectors() {
  const custom = String((settings && settings.replyInputSelector) || '').trim();
  return custom ? custom.split(',').map((s) => s.trim()).filter(Boolean) : REPLY_CFG.inputSelectors;
}

function queryReplyNodes(selectors) {
  const out = [];
  const seen = new Set();
  for (const sel of selectors) {
    try {
      document.querySelectorAll(sel).forEach((el) => {
        if (!seen.has(el)) { seen.add(el); out.push(el); }
      });
    } catch (e) { /* 单个选择器非法不影响其它 */ }
  }
  return out;
}

function nodeText(n) {
  if (!n) return '';
  try { return String(n.innerText || n.textContent || ''); } catch (e) { return ''; }
}

/* 判定用的大范围容器：向上找到包含「Replying to」或 Reply 发送按钮的那一层。
 * 挂按钮不用它（否则会飘到整个弹窗右上角），只用输入框的父容器。 */
function replyScopeOf(input) {
  let el = input && input.parentElement;
  let best = el;
  const hints = REPLY_CFG.replyHints || [];
  const sendSel = (REPLY_CFG.sendSelectors || []).join(',');
  for (let i = 0; i < 8 && el; i++) {
    const tag = String(el.tagName || '').toLowerCase();
    // 不能让 scope 一路涨到 body：否则「回复弹窗 + 首页主发推框」同页时，
    // 主发推框会读到弹窗里的 Replying to，被误判成回复框。
    if (tag === 'body' || tag === 'html') break;
    const t = nodeText(el);
    const hasHint = hints.some((h) => t.indexOf(h) !== -1);
    const hasSend = !!(sendSel && el.querySelector && el.querySelector(sendSel));
    const isDialog = el.getAttribute && /^(dialog)$/.test(String(el.getAttribute('role') || '')) ||
      String(el.getAttribute && el.getAttribute('aria-modal') || '') === 'true';
    if (hasHint || hasSend || isDialog) best = el;
    if (isDialog) break;
    el = el.parentElement;
  }
  return best || (input && input.parentElement);
}

/* 1.5.49：X 改版后发送按钮的 data-testid 会整批换掉，文字 / aria-label
 * 反而稳定。这里把两种线索都算上，且兼容「Reply / 回复 / 发布 / 回覆」。 */
function replySendTexts() {
  const list = REPLY_CFG.sendTexts || ['Reply', '回复', '发布', '回覆'];
  return list.filter(Boolean).map((s) => String(s).toLowerCase());
}

function replyButtonMatches(b) {
  if (!b) return false;
  const texts = replySendTexts();
  const label = String(nodeText(b) || '').trim().toLowerCase();
  const aria = String((b.getAttribute && b.getAttribute('aria-label')) || '').trim().toLowerCase();
  return texts.some((t) => label === t || label.indexOf(t) === 0 || aria.indexOf(t) >= 0);
}

/* 1.3.4 / 1.5.49：X 详情页的「内联回复框」刷新后不带
 * 「Replying to / Post your reply」文案，只剩一个文字为 Reply 的发送按钮；
 * 改版后连 testid 也可能变了。只靠文案线索会判定失败，用户就会看到
 * 「AI 评论按钮不见了 / 点了没反应」。 */
function hasReplySendButton(scope) {
  if (!scope || !scope.querySelectorAll) return false;
  try {
    const btns = Array.from(scope.querySelectorAll('button, [role="button"], input[type="submit"]'));
    if (btns.some(replyButtonMatches)) return true;
    // 再退一步：testid 仍是 tweetButton* 的（X 新旧版都用这个前缀）
    return btns.some((b) => /^tweetbutton/i.test(
      String((b.getAttribute && b.getAttribute('data-testid')) || '')));
  } catch (e) { return false; }
}

/* 1.5.49 relaxed：X 把回复框做成内联、且没有 Replying to / 发送按钮文字时，
 * 只要它明显「不是主发推框」（不在首页主列、没有 What's happening 线索、
 * 又挨着某条推文 article / 处在弹层里）就当作回复框。只在严格第一轮
 * 一个都没找到时才启用，宁可少挂也不把按钮写进主发推框。 */
function isReplyInput(input, scope, relaxed) {
  if (!input) return false;
  // 插件自己的候选面板里也可能有 textbox，别把它当回复框
  if (input.closest && input.closest('[id="wbx-comments"]')) return false;
  const aria = String((input.getAttribute && input.getAttribute('aria-label')) || '');
  const placeholder = String((input.getAttribute && input.getAttribute('data-placeholder')) ||
    (input.getAttribute && input.getAttribute('placeholder')) || '');
  const testid = String((input.getAttribute && input.getAttribute('data-testid')) || '');
  const blob = nodeText(scope) + ' ' + nodeText(input) + ' ' + aria + ' ' + placeholder;
  const hints = REPLY_CFG.replyHints || [];
  const postHints = REPLY_CFG.postHints || [];
  const hasReply = hints.some((h) => blob.indexOf(h) !== -1);
  const hasMain = postHints.some((h) => blob.indexOf(h) !== -1);
  // 主发推框的强特征：testid 明确是主 composer，即使文案被改了也排除
  const isMainById = /^tweetTextarea_(main|compose)/i.test(testid) ||
    !!(input.closest && input.closest('[data-testid="primaryColumn"] [data-testid="tweetTextarea_0"]'));
  const inDialog = !!(input.closest && input.closest('[role="dialog"],[aria-modal="true"],[data-testid*="ReplyComposer"]'));
  const inlineSend = !!(scope && scope.querySelector &&
    scope.querySelector((REPLY_CFG.sendSelectors || []).join(',')));
  const bySendText = hasReplySendButton(scope);
  if (hasMain || isMainById) return false;
  if (relaxed !== true) {
    return (hasReply || inlineSend || bySendText || (inDialog && !hasMain)) && !hasMain;
  }
  // relaxed：必须挨着推文或在弹层里，且输入框自身带可编辑 / textbox 特征
  const editable = /^(?:textarea)$/i.test(String(input.tagName || '')) ||
    /true/i.test(String((input.getAttribute && input.getAttribute('contenteditable')) || '')) ||
    String((input.getAttribute && input.getAttribute('role')) || '') === 'textbox';
  if (!editable) return false;
  const nearTweet = !!(input.closest && input.closest('article,[data-testid="tweet"]'));
  return inDialog || nearTweet || inlineSend || bySendText || /tweettextarea/i.test(testid);
}

function findReplyComposers() {
  const out = [];
  const seen = new Set();
  const collect = (relaxed) => {
    for (const input of queryReplyNodes(replyInputSelectors())) {
      if (seen.has(input)) continue;
      const scope = replyScopeOf(input);
      if (!isReplyInput(input, scope, relaxed)) continue;
      seen.add(input);
      const host = (input.parentElement && input.parentElement.appendChild) ? input.parentElement : input;
      out.push({ input: input, scope: scope, host: host });
    }
  };
  collect(false);
  // 改版兜底：严格判定一个都没命中时再放宽一层，避免整页按钮消失
  if (!out.length) collect(true);
  return out;
}

function injectedReplyButtons() {
  try { return Array.from(document.querySelectorAll('.wbx-reply-btn')); }
  catch (e) { return []; }
}

function injectedPromoBars() {
  try { return Array.from(document.querySelectorAll('.wbx-promo-bar')); }
  catch (e) { return []; }
}

function currentPromoCustom() {
  return {
    tapeout: settings.promoCustomTapeOut || '',
    bem: settings.promoCustomBEM || ''
  };
}

/* 1.4.8：只保留一个 T 按钮 —— 每次点击从「内置 + 自定义」池里随机取一句，
 * 并排除上一次那句，保证连点不会出现同一句、也不会叠加第二句。 */
function nextQuickPromoLine(prev, extra) {
  if (typeof TapePromo === 'undefined') return '';
  const p = TapePromo.pools(currentPromoCustom());
  const target = settings.promoTarget || 'both';
  const all = (target === 'tapeout') ? p.tapeout
    : (target === 'bem') ? p.bem
      : p.tapeout.concat(p.bem);
  const unique = all.filter((x, i) => x && all.indexOf(x) === i);
  // extra 是「当前回复框末尾实际那句」：用户手工改过 / 删过之后也要排除它，
  // 否则点 T 可能随机到同一句，看起来像「点了没反应」。
  const usable = unique.filter((x) => x !== prev && x !== extra);
  const pool = usable.length ? usable : unique.filter((x) => x !== extra);
  const finalPool = pool.length ? pool : unique;
  return finalPool[Math.floor(Math.random() * finalPool.length)] || '';
}

function injectAiButton(c) {
  const host = c.host;
  if (!host || !host.appendChild) return;
  // 内容不变时一律早退：注入按钮本身会触发 MutationObserver，删了重建会自触发死循环。
  // 但每轮扫描都要把按钮重新绑到「当前这个」输入框：X 会复用 DOM 节点，
  // 缓存的旧引用会把候选写进另一个评论区。
  let btn = Array.prototype.filter.call(host.children || [],
    (n) => String(n.className || '').indexOf('wbx-reply-btn') !== -1)[0];
  if (!btn) {
    ensureRelative(host);
    btn = document.createElement('button');
    btn.className = 'wbx-comment-btn wbx-reply-btn';
    btn.type = 'button';
    btn.textContent = 'AI 评论';
    btn.title = 'TapeOut 涨粉神器 · 生成 3 条回复候选，手动发送';
    btn.__wbxReply = true;
    /* 1.4.9：mousedown 默认会把焦点从 contenteditable 抢到按钮上，
     * 之后 execCommand('insertText') 就没有正确的编辑目标 → 文字写不进回复框。 */
    btn.addEventListener('mousedown', (e) => { if (e.preventDefault) e.preventDefault(); });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      // 点击瞬间实时定位，避免 X 重渲染后闭包里拿到旧的回复框
      const list = findReplyComposers();
      const live = list.find((x) => x.input === btn.__wbxInput) ||
        list.find((x) => x.scope === btn.__wbxScope);
      const ctx = resolveReplyContext(btn, live && live.scope);
      return onAiComment(ctx, btn);
    });
    host.appendChild(btn);
  }
  btn.__wbxInput = c.input;
  btn.__wbxScope = c.scope;
}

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

/* line 为空 = 右键清除推广句；否则 = 带入 / 换一句。 */
function applyQuickPromo(bar, line) {
  if (!bar || bar.__wbxBusy) return;   // 连点 / 事件冒泡重复触发，一律只处理一次
  bar.__wbxBusy = true;
  try {
    if (typeof TapePromo === 'undefined') return;
    const input = promoInputFor(bar);
    if (!input) {
      showToast('没找到当前回复框：请先点开「回复」，或刷新 X 页面后重试。', 6000);
      return;
    }
    const full = TapePromo.rtrim(replyPlainText(input));
    const tail = findTrailingPromo(full);                 // 精确：一字不差才认
    const body = TapePromo.rtrim(tail ? full.slice(0, full.length - tail.length) : full);

    /* 1.4.11：安全模式 / 含富文本时完全不碰编辑器，只复制 + 聚焦。
     * 这是 100% 不会弄乱正文的退路，手动粘贴后回复框始终可编辑。 */
    if (settings.promoCopyOnly === true || replyHasRichContent(input)) {
      copyPromoLine(line || tail || '');
      if (input.focus) input.focus();
      showToast(settings.promoCopyOnly === true
        ? '复制模式：推广句已复制，光标已回到回复框，按 Cmd/Ctrl+V 粘贴即可（不会改动你写的内容）。'
        : '回复里有 @ / 表情 / 配图，为避免弄丢它们已停止自动写入；推广句已复制，请自行粘贴。', 6000);
      return;
    }

    /* 已有 >=2 句推广句：一律停手，绝不继续自动写，避免越点越乱。 */
    if (line && countKnownPromo(full) > 1) {
      copyPromoLine(line);
      showToast('回复框里已经有不止一句推广句，已停止写入；请右键 T 去掉末尾那句，或手动删掉多余的一句。', 7000);
      return;
    }

    /* 话术还在、但不在末尾或被手工改写：无法安全定位，停手不删任何字符。 */
    if (!tail && (fullContainsKnownPromo(full) || hasEditedPromoTail(full))) {
      copyPromoLine(line);
      showToast(line
        ? '推广句已被手工改动或不在末尾，为避免弄乱正文已停止写入；新句已复制，请自行粘贴 / 删旧句。'
        : '推广句已被手工改动，已停止自动删除，请手动删掉那一行。', 7000);
      bar.__wbxPromoLine = '';
      return;
    }

    if (!line && !tail) { showToast('当前回复框末尾没有可去掉的推广句。', 3000); return; }

    // 随机到当前末尾那句时再取一次，保证「点一下一定换一句」
    if (line && tail && tail === line) {
      const alt = nextQuickPromoLine(tail, tail);
      if (!alt || alt === tail) {
        showToast('话术池里只有这一句，暂时换不了；可以在设置里补充自定义话术。', 3500);
        return;
      }
      line = alt;
    }

    // 完整最终文本：正文一个字不改，推广句单独成一段（\n\n），或右键只留正文
    // 分隔符用本地常量：TapePromo 的共享 API 不暴露 SEP，取不到会拼出 "undefined"
    const finalText = line ? (body ? body + '\n\n' + line : line) : body;
    if (normReplyText(finalText) === normReplyText(full)) {
      showToast('内容没有变化，未写入。', 2500);
      return;
    }

    if (!rewriteReplyOnce(input, finalText)) {
      rewriteReplyOnce(input, full);          // 尽力把原文写回去，绝不留下半截状态
      copyPromoLine(line);
      showToast('X 编辑器拒绝了写入，已恢复原文；推广句已复制，请手动粘贴。', 7000);
      return;
    }

    // 写后只读校验：异常只恢复 + 提示，绝不重试（重试正是重复的来源）
    const after = TapePromo.rtrim(replyPlainText(input));
    const prefixOk = !body || normReplyText(after).indexOf(normReplyText(body)) === 0;
    const once = !line || after.split(line).length - 1 === 1;
    const sane = prefixOk && once && normReplyText(after) === normReplyText(finalText);
    if (!sane) {
      rewriteReplyOnce(input, full);
      copyPromoLine(line);
      showToast('写入结果不对，已恢复原文；推广句已复制到剪贴板，请手动粘贴。', 7000);
      return;
    }

    bar.__wbxPromoLine = line;
    showToast(line
      ? '已带入推广句（单独一段）；再点一次 T 换一句，右键可去掉。'
      : '已去掉推广句，你写的正文一个字都没动。', 3000);
  } finally {
    collapseReplySelection();   // 成功 / 失败 / 中途停手都不留灰色选中块
    bar.__wbxBusy = false;
  }
}

/* 1.4.9：整个 X 页面只有一个 T 按钮，只挂在「当前正在编辑的回复框」右侧。
 * 左键 = 随机带入 / 换一句（排除当前末尾那句）；右键 = 去掉末尾推广句。
 * 注入时绑定真实 input，点击时不再重新猜输入框。 */
function injectPromoBar(c) {
  const host = c.host;
  if (!host || !host.appendChild) return;
  let bar = Array.prototype.filter.call(host.children || [],
    (n) => String(n.className || '').indexOf('wbx-promo-bar') !== -1)[0];
  if (!bar || bar.parentElement !== host) {
    ensureRelative(host);
    bar = document.createElement('div');
    bar.className = 'wbx-promo-bar';
    bar.__wbxPromoLine = '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wbx-promo-btn wbx-promo-single';
    b.textContent = 'T';
    b.title = 'TapeOut 涨粉神器 ' + WBX_VERSION + ' · 点一下随机带入一句推广，再点换一句（不重复、不动正文）；右键去掉推广句';
    // 保住 contenteditable 的焦点与选区：mousedown 默认行为会让按钮抢焦点，
    // 之后 insertText 就写不进这个回复框了（真机「文字没写对」的根因之一）。
    b.addEventListener('mousedown', (e) => { if (e.preventDefault) e.preventDefault(); });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const input = promoInputFor(bar);
      const tail = input ? findTrailingPromo(TapePromo.rtrim(replyPlainText(input))) : '';
      applyQuickPromo(bar, nextQuickPromoLine(bar.__wbxPromoLine || '', tail));
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      applyQuickPromo(bar, '');
    });
    bar.appendChild(b);
    host.appendChild(bar);
  }
  /* 1.4.19：版本号直接显示，不用 hover。放在 bar 里 T 按钮左侧；旧实例
   * （升级前已注入、X 又复用了 DOM）也在这里补上，避免重载后不刷新就看不到。 */
  let verTag = bar.querySelector ? bar.querySelector('.wbx-ver') : null;
  if (!verTag) {
    verTag = document.createElement('span');
    verTag.className = 'wbx-ver';
    verTag.title = 'TapeOut 涨粉神器 版本（来自 manifest）';
    bar.insertBefore(verTag, bar.firstChild || null);
  }
  verTag.textContent = WBX_VERSION;
  // 每轮扫描刷新绑定：X 复用 DOM 节点时，按钮不会还指向上一个回复框
  bar.__wbxInput = c.input;
  bar.__wbxScope = c.scope;
}

/* =========================================================================
 * 1.5.49：蓝V新人「合规回复术语」按钮
 * 点击随机带入一句安全话术（正文用 \n\n 单独成段），再点换一句（排除当前
 * 末尾那句）；右键只去掉末尾那句蓝V话术，用户自己写的正文一个字不动。
 * 写回严格复用 T 按钮的同源通道：rewriteReplyOnce 一次全量替换 + 写后校验，
 * 异常立即恢复原文并复制到剪贴板，绝不重试（重试正是重复的来源）。
 * ========================================================================= */
function injectedBluevBars() {
  try { return Array.from(document.querySelectorAll('.wbx-bluev-bar')); }
  catch (e) { return []; }
}

function bluevPool() {
  if (typeof TapeBlueV === 'undefined') return [];
  return TapeBlueV.pool({ bluevCustom: settings.bluevCustom || '' }).filter(Boolean);
}

/* 找出末尾那句蓝V话术。用户手工改过就不认，绝不乱删正文。 */
function findTrailingBluev(full) {
  if (!full || typeof TapePromo === 'undefined') return '';
  const t = TapePromo.rtrim(full);
  const lines = bluevPool();
  let best = '';
  lines.forEach((l) => {
    if (l.length > best.length && t.slice(-l.length) === l) best = l;
  });
  return best;
}

function nextBluevLine(prev, extra) {
  const pool = bluevPool();
  if (typeof TapeBlueV === 'undefined' || !pool.length) return '';
  const excluded = [prev, extra].filter(Boolean);
  const usable = pool.filter((x) => excluded.indexOf(x) < 0);
  const src = usable.length ? usable : pool.filter((x) => x !== extra);
  if (!src.length) return '';
  return TapeBlueV.pick({ bluevCustom: settings.bluevCustom || '' }, excluded);
}

function applyQuickBluev(bar, line) {
  if (!bar || bar.__wbxBusy) return;
  bar.__wbxBusy = true;
  try {
    if (typeof TapeBlueV === 'undefined') return;
    const input = promoInputFor(bar);
    if (!input) {
      showToast('没找到当前回复框：请先点开「回复」，或刷新 X 页面后重试。', 6000);
      return;
    }
    const full = TapePromo.rtrim(replyPlainText(input));
    const tail = findTrailingBluev(full);
    const body = TapePromo.rtrim(tail ? full.slice(0, full.length - tail.length) : full);

    if (settings.promoCopyOnly === true || replyHasRichContent(input)) {
      copyPromoLine(line || tail || '');
      if (input.focus) input.focus();
      showToast(settings.promoCopyOnly === true
        ? '复制模式：合规话术已复制，光标已回到回复框，按 Cmd/Ctrl+V 粘贴即可。'
        : '回复里有 @ / 表情 / 配图，为避免弄丢它们已停止自动写入；话术已复制，请自行粘贴。', 6000);
      return;
    }

    if (!line && !tail) { showToast('当前回复框末尾没有可去掉的合规话术。', 3000); return; }

    if (line && tail && tail === line) {
      const alt = nextBluevLine(tail, tail);
      if (!alt || alt === tail) {
        showToast('话术池里只有这一句，暂时换不了；可以在设置里补充自定义话术。', 3500);
        return;
      }
      line = alt;
    }

    const finalText = line ? (body ? body + '\n\n' + line : line) : body;
    if (normReplyText(finalText) === normReplyText(full)) {
      showToast('内容没有变化，未写入。', 2500);
      return;
    }

    if (!rewriteReplyOnce(input, finalText)) {
      rewriteReplyOnce(input, full);
      copyPromoLine(line);
      showToast('X 编辑器拒绝了写入，已恢复原文；话术已复制，请手动粘贴。', 7000);
      return;
    }

    const after = TapePromo.rtrim(replyPlainText(input));
    const prefixOk = !body || normReplyText(after).indexOf(normReplyText(body)) === 0;
    const once = !line || after.split(line).length - 1 === 1;
    const sane = prefixOk && once && normReplyText(after) === normReplyText(finalText);
    if (!sane) {
      rewriteReplyOnce(input, full);
      copyPromoLine(line);
      showToast('写入结果不对，已恢复原文；话术已复制到剪贴板，请手动粘贴。', 7000);
      return;
    }
    bar.__wbxBluevLine = line;
    showToast(line ? '已带入蓝V合规回复话术；再点一次换一句，右键可去掉。'
      : '已去掉蓝V话术，你写的正文一个字都没动。', 3000);
  } finally {
    collapseReplySelection();
    bar.__wbxBusy = false;
  }
}

function injectBluevBar(c) {
  const host = c.host;
  if (!host || !host.appendChild) return;
  let bar = Array.prototype.filter.call(host.children || [],
    (n) => String(n.className || '').indexOf('wbx-bluev-bar') !== -1)[0];
  if (!bar || bar.parentElement !== host) {
    ensureRelative(host);
    bar = document.createElement('div');
    bar.className = 'wbx-bluev-bar';
    bar.__wbxBluevLine = '';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wbx-bluev-btn';
    b.textContent = '蓝V';
    b.title = 'TapeOut 涨粉神器 ' + WBX_VERSION + ' · 蓝V新人合规回复术语，点一下随机带入一句安全话术，再点换一句；右键去掉';
    b.addEventListener('mousedown', (e) => { if (e.preventDefault) e.preventDefault(); });
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const input = promoInputFor(bar);
      const tail = input ? findTrailingBluev(TapePromo.rtrim(replyPlainText(input))) : '';
      applyQuickBluev(bar, nextBluevLine(bar.__wbxBluevLine || '', tail));
    });
    b.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      applyQuickBluev(bar, '');
    });
    bar.appendChild(b);
    host.appendChild(bar);
  }
  bar.__wbxInput = c.input;
  bar.__wbxScope = c.scope;
}

/* 1.4.9：全局只保留「一组」回复区按钮（AI 评论 + T）。
 * 旧版对 findReplyComposers() 里的每个 composer 都注入一遍，X 详情页同时
 * 存在主回复框 / 嵌套回复框 / 引用框时就会冒出一排按钮，点哪个都可能
 * 写进另一个框 —— 真机反馈「很多按钮」「文字没写对在回复框」。 */
let lastFocusedReplyInput = null;
try {
  document.addEventListener('focusin', (e) => {
    const t = e && e.target;
    if (!t) return;
    if (t.isContentEditable || (t.getAttribute && t.getAttribute('role') === 'textbox')) {
      lastFocusedReplyInput = t;
    }
  }, true);
} catch (e) { /* 环境不支持 focusin 时退化为 activeElement + 单 composer 判定 */ }

function pickActiveComposer(composers) {
  if (!composers || !composers.length) return null;
  const active = (typeof document !== 'undefined') ? document.activeElement : null;
  const byFocus = composers.find((c) => c.input === active);
  if (byFocus) return byFocus;
  if (lastFocusedReplyInput) {
    const byLast = composers.find((c) => c.input === lastFocusedReplyInput);
    if (byLast) return byLast;
  }
  if (composers.length === 1) return composers[0];
  // 多个回复框、又没明确焦点：优先弹窗里的那个；再不明确就先不挂按钮，
  // 等用户点进某个框（focusin）再出现，绝不随便挑一个把字写错地方。
  return composers.find((c) => c.input.closest &&
    c.input.closest('[role="dialog"],[aria-modal="true"]')) || null;
}

function injectIntoReplyComposers() {
  if (!SITE || SITE.id !== 'x') return;
  const aiOn = settings.enableAiComment !== false;
  const quickOn = settings.promoQuickButtons !== false;
  const bluevOn = settings.bluevQuickButtons !== false;
  // 关掉开关时只清自己那一类，不动页面上其它插件的按钮
  if (!aiOn) injectedReplyButtons().forEach((n) => { if (n.remove) n.remove(); });
  if (!quickOn) injectedPromoBars().forEach((n) => { if (n.remove) n.remove(); });
  if (!bluevOn) injectedBluevBars().forEach((n) => { if (n.remove) n.remove(); });
  if (!aiOn && !quickOn && !bluevOn) return;
  const composers = findReplyComposers();
  const target = pickActiveComposer(composers);
  const host = target && target.host;

  // 凡是没挂在目标 host 上的按钮一律清掉：页面里永远只有一组
  [injectedReplyButtons(), injectedPromoBars(), injectedBluevBars()].forEach((list) => {
    list.forEach((n) => {
      if (!host || n.parentElement !== host) { if (n.remove) n.remove(); }
    });
  });
  if (!host) return;
  /* 1.3.4 关键修复：host.children 是 HTMLCollection，没有 .filter！
   * 每轮扫描都往回复框里再塞按钮会累积到 33 个，按钮文字还会被当成推文正文。 */
  ['wbx-reply-btn', 'wbx-promo-bar', 'wbx-bluev-bar'].forEach((cls) => {
    const mine = Array.prototype.filter.call(host.children || [],
      (x) => String(x.className || '').indexOf(cls) !== -1);
    for (let i = 1; i < mine.length; i++) { if (mine[i].remove) mine[i].remove(); }
  });
  allowReplyToolsOutside(host);        // 只在宿主裁剪溢出时放开，避免上移后的按钮被裁掉
  if (aiOn) injectAiButton(target);
  if (quickOn) injectPromoBar(target);
  if (bluevOn) injectBluevBar(target);
}

/* 回复弹窗里被回复的推文正文：优先弹窗内的 article，其次按钮所在 article，
 * 再退到详情页的 tweetDetail。找不到时 onAiComment 会给出明确提示。 */
function resolveReplyContext(btn, scope) {
  try {
    if (scope && scope.querySelector) {
      const a = scope.querySelector('article[data-testid="tweet"],[data-testid="tweetDetail"],article');
      if (a) return a;
    }
    if (btn && btn.closest) {
      const a = btn.closest('article');
      if (a) return a;
    }
    return document.querySelector('[data-testid="tweetDetail"]') || null;
  } catch (e) { return null; }
}

/* 把候选写进 X 的 contenteditable 回复框。1.5.17 起统一走
 * replyWriteVerified()：优先粘贴通道、写后严格校验、异常恢复原文，
 * 绝不把「重复 2 条 / 不可编辑」当成写入成功。框里已有草稿时追加一段，
 * 绝不静默覆盖用户写的内容。 */
function writeIntoReply(input, text) {
  if (!input || !text) return false;
  try {
    /* 1.4.11：与 T 按钮统一走「一次全量替换」，不再用「折叠光标 + 追加」。
     * 追加式 insertText 在 X 的受控编辑器里会插入半截 state，表现为文字
     * 重复 / 之后不可编辑；含富文本时直接拒绝，交由候选面板的复制兜底。 */
    if (replyHasRichContent(input)) return false;
    const existing = nodeText(input).trim();
    /* 1.5.17 幂等：这条候选已经在框里（连点 / X 重渲染 / 编辑器双写），
     * 直接视为已写入，绝不再追加第二遍。 */
    if (existing && normReplyText(existing).indexOf(normReplyText(text)) >= 0) {
      collapseReplySelection();
      return true;
    }
    const finalText = existing ? existing + '\n\n' + text : text;
    input.__wbxWriteDirty = false;
    const ok = replyWriteVerified(input, finalText, existing);
    // 恢复标志交给候选面板：这种情况不能另开 intent 窗口，只能复制后手动粘贴
    input.__wbxWriteRecovered = ok ? false : true;
    return ok;
  } catch (e) { collapseReplySelection(); return false; }
}

function applyCommentToReply(text, btn) {
  if (!btn || !btn.__wbxReply) return false;
  // 1.5.17：连点 / 一次点击被 X 重渲染重复派发时只处理一次
  if (btn.__wbxBusy) return false;
  btn.__wbxBusy = true;
  btn.__wbxRecovered = false;
  try {
    // 1.4.9：按钮注入时绑定的那个输入框优先；不再 fallback 到 list[0]
    const bound = btn.__wbxInput;
    let input = null;
    if (bound && bound.parentElement) {
      try {
        if (typeof document !== 'undefined' && document.contains && !document.contains(bound)) return false;
      } catch (e) { /* 测试桩没有 contains */ }
      input = bound;
    } else {
      const list = findReplyComposers();
      const target = list.find((c) => c.input === bound) ||
        list.find((c) => c.scope === btn.__wbxScope);
      input = target ? target.input : null;
    }
    if (!input) return false;
    const ok = writeIntoReply(input, text);
    btn.__wbxRecovered = !ok && input.__wbxWriteRecovered === true;
    btn.__wbxWriteDirty = !ok && input.__wbxWriteDirty === true;
    return ok;
  } finally { btn.__wbxBusy = false; }
}

/* 插件自己打开的 X 发布页不注入「一键转发」按钮：否则发推框里会再叠一个。
 * 1.3.1：/compose/post 也是用户点「回复」后的弹窗页，卡片按钮同样不注入，
 * 但「AI 评论」要照常注入到回复框右侧——这两件事拆开处理。
 * 只放在扫描入口判定（不放 init），X 是 SPA，返回时间线后还能恢复扫描。 */
function isXIntentPage() {
  if (!SITE || SITE.id !== 'x') return false;
  const p = String(PAGE_PATH || '/').toLowerCase();
  return p.indexOf('/intent/') === 0 || p.indexOf('/i/flow/') === 0 ||
    p.indexOf('/compose/') === 0;
}

/* ---------- 1.5.2：视频内容的「一键转发」入口兜底 ----------
 * 真机（2026-11-13，已登录 weibo.com）确认两处漏注入：
 *   ① 首页信息流的视频微博：播放前只有封面 + 播放按钮 + 「xxx的微博视频」
 *      链接，没有 <video>、也没有正文节点 → injectIntoCard 找不到锚点直接
 *      return，整条视频一个按钮都没有；
 *   ② /tv 视频频道：网格卡片既不是 article 也不是 feed_list_item，
 *      getCards() 返回空，整页没有按钮。
 * 这里不依赖卡片选择器，直接从「视频信号」反查内容单元，挂一条独立的
 * 悬浮转发条（一键转发 + 视频剪辑）。它用独立 class，不参与 injectIntoCard
 * 的 existing 判定，也不会被两套逻辑互相重建。
 */
function videoEntryHost(node) {
  try {
    if (node.closest) {
      const known = node.closest(CARD_SELECTORS.join(','));
      if (known && known.appendChild) return known;
    }
  } catch (e) {}
  let el = node;
  for (let i = 0; i < 8 && el && el !== document.body && el !== document.documentElement; i++) {
    try {
      if (el.closest && el.closest('nav, header, aside, footer')) break;
      const r = el.getBoundingClientRect && el.getBoundingClientRect();
      const t = cleanText(el.innerText || el.textContent || '');
      if (r && r.width >= 200 && r.height >= 90 && t.length >= 6) return el;
    } catch (e) {}
    el = el.parentElement;
  }
  return (node.parentElement && node.parentElement.appendChild) ? node.parentElement : null;
}

/* ---------- 1.5.4：视频内容的「根层固定入口」 ----------
 * 真机结论（2026-11-14，1.5.3，微博首页视频帖）：把按钮挂进视频卡片内部
 * 不可靠 —— 播放器图层自带高层级与 overflow 裁剪、无障碍文本（加载百分比 /
 * 当前时间）不断变化让内容指纹抖动、微博前端框架还会重渲染并抹掉外来节点。
 * 现在入口挂在 document.body，用 fixed 定位跟随卡片右上角；卡片离开视口自动
 * 隐藏，被页面删掉也能在下一轮扫描自愈重建。bar 不在卡片内，因此不会触发
 * 「删按钮 → MutationObserver → 再删」的自激循环。 */
const VIDEO_BARS = new Map();   // 内容单元 -> 固定条

function videoContentUnits() {
  const units = new Set();
  let cards = [];
  try { cards = getCards(); } catch (e) {}
  // ① 已知卡片里含视频信号的（首页 <article> 视频帖走这条）
  const known = cards.filter((c) => {
    try { return !!(c.querySelector && c.querySelector(VIDEO_SIGNAL_SEL)); } catch (e) { return false; }
  });
  known.forEach((c) => units.add(c));
  // ② 卡片选择器覆盖不到的视频单元（/tv 网格、播放器浮层）从信号反查宿主
  try {
    document.querySelectorAll(VIDEO_SIGNAL_SEL).forEach((n) => {
      if (!n || !n.getBoundingClientRect) return;
      if (n.closest && n.closest('#wbx-video-studio, [id^="wbx-"], .wbx-video-entry')) return;
      if (known.some((c) => c === n || (c.contains && c.contains(n)))) return;
      const r = n.getBoundingClientRect();
      if (!r || r.width < 60 || r.height < 20) return;
      const host = videoEntryHost(n);
      if (host && host.appendChild && host !== document.body && host !== document.documentElement) units.add(host);
    });
  } catch (e) {}
  const arr = Array.from(units);
  // 同一条视频帖可能被多条路径命中，只保留最外层内容单元，避免重复入口
  return arr.filter((u) => !arr.some((o) => o !== u && o.contains && o.contains(u)));
}

function makeVideoBar(card) {
  const bar = document.createElement('div');
  bar.className = 'wbx-video-entry';
  bar.setAttribute('data-wbx-video-entry', '1');

  const fwd = document.createElement('button');
  fwd.type = 'button';
  fwd.className = 'wbx-fwd-btn';
  fwd.textContent = '一键转发';
  fwd.title = 'TapeOut 涨粉神器 · 视频一键转发（剪接 + 逐帧去水印后发到 X）· ' + WBX_VERSION;
  fwd.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    // 固定条挂在 body 下，按钮 closest() 找不到卡片，必须直接用关联的 card
    return onRepost(card, fwd);
  });

  const clip = document.createElement('button');
  clip.type = 'button';
  clip.className = 'wbx-clip-btn';
  clip.textContent = '视频剪辑';
  clip.title = '剪接片段 + 逐帧去水印 + 导出 · ' + WBX_VERSION;
  clip.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    return onVideoStudio(card);
  });

  bar.appendChild(fwd);
  bar.appendChild(clip);
  (document.body || document.documentElement).appendChild(bar);
  VIDEO_BARS.set(card, bar);
  return bar;
}

function updateVideoBars() {
  const vh = window.innerHeight || 800;
  const vw = window.innerWidth || 1200;
  VIDEO_BARS.forEach((bar, card) => {
    try {
      if (!bar || bar.isConnected === false || !card || card.isConnected === false) {
        try { if (bar && bar.remove) bar.remove(); } catch (e) {}
        VIDEO_BARS.delete(card);
        return;
      }
      const r = card.getBoundingClientRect && card.getBoundingClientRect();
      // 卡片不在视口内时收起入口，避免悬浮条孤零零停在页面角落
      if (!r || r.width < 120 || r.height < 60 ||
          r.bottom < 40 || r.top > vh - 24 || r.right < 40 || r.left > vw - 40) {
        bar.style.display = 'none';
        return;
      }
      bar.style.display = 'inline-flex';
      const w = bar.offsetWidth || 156;
      bar.style.left = Math.max(6, Math.min(vw - w - 6, r.right - w - 10)) + 'px';
      bar.style.top = Math.max(6, Math.min(vh - 34, r.top + 6)) + 'px';
    } catch (e) {}
  });
}

function injectVideoEntries() {
  // 视频 HD 接口是微博专属；X / 知乎等站的卡片仍走原有标准按钮组
  if (!SITE || SITE.id !== 'weibo') return;
  /* 兼容 1.5.2 / 1.5.3：旧版把悬浮条挂在卡片内部。重载扩展但没刷新页面时
   * 这些残留会和新入口并存，这里统一清掉（新条的父节点是 document.body）。 */
  try {
    Array.from(document.querySelectorAll('.wbx-video-entry')).forEach((old) => {
      if (old.parentElement && old.parentElement !== document.body) {
        try { old.remove(); } catch (e) {}
      }
    });
  } catch (e) {}
  const units = videoContentUnits();
  const live = new Set(units);
  // 卡片被框架换掉 / 滚出虚拟列表时清掉失效入口
  VIDEO_BARS.forEach((bar, card) => {
    if (!live.has(card) || card.isConnected === false) {
      try { bar.remove(); } catch (e) {}
      VIDEO_BARS.delete(card);
    }
  });
  for (const unit of units) {
    try { if (!VIDEO_BARS.has(unit)) makeVideoBar(unit); } catch (e) {}
  }
  updateVideoBars();
}

function scanAndInject() {
  if (!isXIntentPage()) {
    try { getCards().forEach(injectIntoCard); } catch (e) { /* ignore */ }
    // 1.5.2：卡片选择器覆盖不到的视频单元（/tv 网格、首页播放器）在这里补齐
    try { injectVideoEntries(); } catch (e) { /* ignore */ }
  }
  // 回复框可能在时间线内联展开，也可能在 /compose/post 弹窗里，两种都要扫
  try { injectIntoReplyComposers(); } catch (e) { /* ignore */ }
}

// ---------- 点击处理 ----------
// 重新加载扩展后，页面里旧的 content script 会变成「孤儿上下文」，
// 此时任何 chrome.* 调用都会抛 Extension context invalidated。
// 提前判定并给出可操作提示，避免只看到一句笼统报错。
function isStaleContext() {
  // 1.5.11：只做同步快速判定；真失效往往仍留着 sendMessage 句柄、调用时才抛
  // Extension context invalidated，那一路由 bgSend() 捕获并触发自动恢复。
  let stale = false;
  try {
    stale = !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function';
  } catch (e) { stale = true; }
  if (stale) bgAutoRecover();
  return stale;
}

async function onRepost(card, btn) {
  if (isStaleContext()) { return; }  // 1.5.11：自动恢复条接管，不再要求手动 Cmd+R
  // 每次点击都重新解析：解决「滚动后 DOM 复用导致转到旧内容」和「图片懒加载」
  const post = resolvePost(card);
  /* 1.5.18：含视频的卡片（尤其悬浮条传进来的播放器单元）正文常是乱码或空，
   * 用与视频工作台同一套解析器纠正；图文帖保持原路径一字不动。 */
  if (post.hasVideo && (!SITE || SITE.id === 'weibo')) {
    try {
      const cap = resolveVideoCaption(card);
      if (cap.ok && (!post.text || captionLooksGarbled(normalizeCaption(post.text)))) {
        post.text = cap.text;
      }
    } catch (e) { /* 解析器异常时保留原正文，不让转发失败 */ }
  }
  const { imageUrls: urls, videoUrls, hasVideo, bid } = post;
  // 「删 # 后内容」是微博话题规则；其他站一律保留原文，避免误删正文
  const hashMode = (!SITE || SITE.id === 'weibo') ? settings.hashMode : 'keep';
  const cleaned = cleanRepostText(post.text, hashMode);
  const text = withSource(withSignature(cleaned), card);
  const inpaintImages = !!settings.inpaintImages;
  const hd4k = settings.hd4k !== false;
  const inpaintVideo = !!settings.inpaintVideo;
  /* 1.4.28：不再按站点跳过——7 个站点的每张内容图都逐张走全图多区域检测
   * （右下角 / 左下角 / 顶部 / 中间），检测不到水印的图仍照常输出 4K 版本。 */
  const wmEnabled = inpaintImages;
  // 视频 HD 原片接口是微博专属，其他站直接取页面直链
  const videoHd = (!SITE || SITE.videoApi === 'weibo') ? inpaintVideo : false;
  if (!cleaned && !urls.length && !hasVideo) {
    showToast(`未识别到本条内容的正文、内容图或视频（${SITE_LABEL}结构可能改版），已取消转发。`, 8000);
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 处理中…'; }

  const preview = cleaned ? (cleaned.length > 28 ? cleaned.slice(0, 28) + '…' : cleaned) : '（无正文）';
  const cleanedNote = (hashMode !== 'keep' && post.text !== cleaned && /[#＃]/.test(post.text)) ? '（已删 # 后内容）' : '';
  const sigNote = settings.appendSignature ? '｜含署名' : '';
  const wmNote = `｜图${wmEnabled ? '逐张去水印' : '原图'}${hd4k ? '+4K' : ''}${hasVideo ? '｜视频剪辑工作台' : ''}`;
  showToast(`处理中｜${SITE_LABEL}｜正文：${preview}${cleanedNote}${sigNote}｜内容图 ${urls.length} 张｜视频 ${hasVideo ? 1 : 0} 个${wmNote}`);
  try {
    const resp = await bgSend({
      type: 'CROSSPOST',
      payload: {
        text,
        imageUrls: urls,
        videoUrls,
        hasVideo,
        bid,
        inpaint: wmEnabled ? { enabled: true, fullScan: true } : { enabled: false },
        hd4k,
        inpaintVideo: videoHd,
        videoStudio: hasVideo      // 1.5.2：含视频时只解析地址，弹工作台后再按需取流
      }
    });
    if (btn) { btn.disabled = false; btn.textContent = '一键转发'; }
    await handleResult(resp || {});
  } catch (e) {
    const why = String(e && e.message || e);
    if (BG_LINK.stale.test(why)) {
      // bgSend() 已经弹出可取消的自动恢复条，这里只补一句，不再叫用户手动刷新
      showToast('插件刚更新过，已开始自动恢复本页连接。', 4000);
    } else if (BG_LINK.transient.test(why)) {
      showToast('后台唤醒失败（已自动重连数次）：稍后再点一次「一键转发」即可；若反复出现请到 chrome://extensions 重新加载。', 8000);
    } else {
      showToast('发送失败：' + why, 8000);
    }
    if (btn) { btn.disabled = false; btn.textContent = '一键转发'; }
  }
}

// ---------- X 一键评论：按当前供应商生成 N 条候选（1.5.15 起默认 5、最多 10），选一条后由用户手动回复 ----------
/*
 * 与「一键转发」保持同一套原则：插件只生成 / 写入，绝不自动发布。
 * 1.3.1 主路径：按钮就在回复填写区右侧，选中候选后直接写进当前回复框，
 * 不再另开 intent 发推页。找不到回复框 / 写入失败时才退回 intent 预填 +
 * 剪贴板兜底，保证功能不会倒退。
 */
function extractXStatusId(card) {
  try {
    const m = /\/status\/(\d+)/.exec(extractPermalink(card));
    if (m) return m[1];
  } catch (e) {}
  try {
    const m = /\/status\/(\d+)/.exec(String(PAGE_PATH || ''));
    if (m) return m[1];
  } catch (e) {}
  return '';
}

/* 1.5.28：被回复帖子的作者 handle，从 /handle/status/id 形式的链接里取。 */
function xStatusAuthorFrom(href) {
  const m = /(?:^|\/\/[^/]+)?\/([A-Za-z0-9_]{1,20})\/status\/\d+/.exec(String(href || ''));
  if (!m) return '';
  const h = m[1].toLowerCase();
  return ['i', 'home', 'search', 'explore', 'intent', 'compose'].indexOf(h) >= 0 ? '' : h;
}
function extractXStatusAuthor(card, scope) {
  try { const a = xStatusAuthorFrom(extractPermalink(card)); if (a) return a; } catch (e) {}
  try {
    const link = scope && scope.querySelector && scope.querySelector('a[href*="/status/"]');
    const a = link ? xStatusAuthorFrom(link.getAttribute('href') || link.href) : '';
    if (a) return a;
  } catch (e) {}
  try { return xStatusAuthorFrom(PAGE_PATH); } catch (e) {}
  return '';
}
const growthAuthorByStatus = Object.create(null);

/* 回复弹窗页 URL 是 /compose/post，没有 status id；从弹窗里的原推链接取。 */
function extractXStatusIdFromScope(scope) {
  try {
    const a = scope && scope.querySelector && scope.querySelector('a[href*="/status/"]');
    if (a) {
      const m = /\/status\/(\d+)/.exec(String(a.getAttribute('href') || a.href || ''));
      if (m) return m[1];
    }
  } catch (e) {}
  return '';
}

/* 弹窗里拿不到规整的 article 时，用「Replying to」上方的原推文本做上下文，
 * 去掉 X 自己的 UI 文案，避免把占位符当推文正文发给 Grok。 */
function contextTextFromScope(scope) {
  // 1.3.4：scope 里可能混着几十个插件按钮，必须先剥掉插件 UI 文字再谈上下文
  return sanitizePostText(nodeText(scope)).slice(0, 600);
}

/* 1.3.4：回复弹窗里最可靠的正文来源是 X 官方的 [data-testid="tweetText"]。
 * 上一版靠启发式 findTextNode 扫整个 scope，把回复框工具栏和插件按钮
 * 都算进「推文正文」。这里优先取被回复推文的官方正文节点。 */
function replyTweetText(scope, card) {
  const sels = [
    '[data-testid="tweetDetail"] [data-testid="tweetText"]',
    'article[data-testid="tweet"] [data-testid="tweetText"]',
    '[data-testid="tweetText"]'
  ];
  const roots = [];
  if (scope && scope.querySelector) roots.push(scope);
  if (card && card.querySelector && roots.indexOf(card) === -1) roots.push(card);
  for (const root of roots) {
    for (const sel of sels) {
      let nodes = [];
      try { nodes = Array.from(root.querySelectorAll(sel)); } catch (e) { nodes = []; }
      for (const n of nodes) {
        const t = sanitizePostText(textOfNode(n));
        if (t.length >= 4) return t;
      }
    }
  }
  // 详情页的 scope 可能只包住回复框，被回复推文在 scope 外面
  try {
    const n = document.querySelector(sels.join(','));
    if (n) {
      const t = sanitizePostText(textOfNode(n));
      if (t.length >= 4) return t;
    }
  } catch (e) {}
  return '';
}

async function copyTextFallback(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* X 的 CSP / 焦点策略常挡住 clipboard.writeText，走下面兜底 */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = !!(document.execCommand && document.execCommand('copy'));
    if (ta.remove) ta.remove();
    return ok;
  } catch (e) { return false; }
}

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

  const head = makeCommentEl('div', 'wbx-c-head');
  head.appendChild(makeCommentEl('span', '', `${who} 生成的 ${comments.length} 条回复候选`));
  const close = makeCommentEl('button', 'wbx-c-close', '×');
  close.type = 'button';
  close.title = '关闭';
  close.addEventListener('click', () => { if (panel.remove) panel.remove(); });
  head.appendChild(close);
  panel.appendChild(head);

  // 供应商徽标 + 候选条数下拉：改条数即存设置并重新生成一次
  const tools = makeCommentEl('div', 'wbx-c-tools');
  tools.appendChild(makeCommentEl('span', 'wbx-c-badge', who));
  tools.appendChild(makeCommentEl('span', 'wbx-c-spacer', ''));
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
  panel.appendChild(tools);

  panel.appendChild(makeCommentEl('div', 'wbx-c-tip', (promo.enabled
    ? '选一条写入回复框；末尾已随机附一句 TapeOut / $BEM 介绍，可点「🎲 换一批」更换。'
    : '选一条写入回复框，由你手动发送。') +
    (comments.length >= 4 ? ' 已自动两列紧凑排布；上方下拉可改条数。' : '')));
  // 1.3.2：把「是否真的触发 Grok / 读到回答」明确显示出来，不再静默兜底
  if (diag && mode === 'page') {
    const bits = [diag.hasAnswer === false ? '⚠️ 未确认读到 ' + shortWho + ' 回答，请核对' : '✅ 已确认读到 ' + shortWho + ' 回答'];
    if (diag.promptSent === false) bits.push('提示词可能未发出');
    if (diag.strict === false) bits.push('网页 ' + shortWho + ' 未按 JSON 输出，按原文解析');
    if (diag.stable) bits.push('等待状态 ' + diag.stable);
    panel.appendChild(makeCommentEl('div', 'wbx-c-diag', bits.join(' · ')));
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
    panel.appendChild(box);
  }

  // 1.5.15：4 条起两列紧凑网格，10 条也能在一屏里浏览完
  const grid = makeCommentEl('div', 'wbx-c-grid' + (promo.texts.length >= 4 ? ' dense' : ''));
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
}

// ---------- 结果处理 ----------
function base64ToU8(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/*
 * 页面上下文的二级剪贴板兜底：只写媒体（文字由 X intent 预填），
 * 写不进去才退化为纯文字。避免同一个 ClipboardItem 多格式带来的
 * 「X 只挑图片、文字丢失」或「预填+粘贴重复」。
 */
async function tryWriteClipboardInPage(text, images) {
  const textBlob = new Blob([text || ''], { type: 'text/plain' });
  const pngBlob = images.length ? new Blob([images[0]], { type: 'image/png' }) : null;
  const attempts = [];
  if (pngBlob) attempts.push({ reps: { 'image/png': pngBlob }, text: false, media: 'image' });
  attempts.push({ reps: { 'text/plain': textBlob }, text: true, media: 'none' });
  let lastErr = '';
  for (const a of attempts) {
    try {
      await navigator.clipboard.write([new ClipboardItem(a.reps)]);
      return { ok: true, text: a.text, media: a.media, error: '' };
    } catch (e) {
      lastErr = e && e.name ? e.name + ': ' + e.message : String(e);
    }
  }
  return { ok: false, text: false, media: 'none', error: lastErr };
}

async function handleResult(msg) {
  const results = msg.results || [];
  const text = msg.text || '';
  if (msg.error) { showToast('处理失败：' + msg.error); return; }

  const b64List = results.filter((r) => r.ok && r.data).map((r) => r.data);
  const images = b64List.map(base64ToU8);
  const failedItems = results.filter((r) => !r.ok);
  const failed = failedItems.length;
  const failReason = failedItems.map((r) => r.error).filter(Boolean)[0];
  const video = msg.video || null;
  /* 1.5.2：含视频的一键转发不再自动开窗（否则 X 抢焦点，工作台根本看不见），
   * 改为先弹本机视频工作台，由工作台上的按钮再打开 X。 */
  const studio = !!(video && video.mode === 'studio' && video.ok && video.url);
  const wmDone = results.filter((r) => r.ok && r.wm && r.wm.changed).length;
  const wmSkip = results.filter((r) => r.ok && r.wm && !r.wm.changed).length;
  // 1.4.28：逐张核对命中几处水印、具体在画面哪个方位、几张真正放大到 4K
  const wmRegions = results.reduce((n, r) =>
    n + ((r.ok && r.wm && r.wm.regions && r.wm.regions.length) || 0), 0);
  const wmPlaces = [...new Set(results.reduce((arr, r) => arr.concat(
    ((r.ok && r.wm && r.wm.regions) || []).map((x) => x.name).filter(Boolean)), []))]
    .slice(0, 4).join(' / ');
  const upDone = results.filter((r) =>
    r.ok && r.up && r.up.to && r.up.from && r.up.to[0] > r.up.from[0]).length;

  // 主路径：offscreen（扩展上下文）已把「文字 + 首图/视频」写进同一个 ClipboardItem
  let clipboardOk = !!msg.clipboardOk;
  let clipboardTextOk = !!msg.clipboardText;
  let clipboardMedia = msg.clipboardMedia || 'none';
  let copyErr = msg.clipboardError || '';

  // 二级兜底：offscreen 失败时，在页面里再试（此时还没 window.open，页面仍聚焦）
  if (!clipboardOk && (images.length || text)) {
    const fb = await tryWriteClipboardInPage(text, images);
    clipboardOk = fb.ok;
    clipboardTextOk = fb.text;
    clipboardMedia = fb.media;
    copyErr = fb.ok ? '' : fb.error;
  }

  const firstImageInClipboard = clipboardOk && clipboardMedia === 'image';
  /* 1.4.3：默认不落盘。图片优先走剪贴板 / 托盘逐张复制；
   * 只有用户显式开启「自动下载备份」时才在转发时额外下载，
   * 且这些文件统一进 TapePost_tmp/ 并按保留时长自动清理。 */
  if (settings.autoDownloadBackup) {
    if (b64List.length > 1) {
      const toDownload = firstImageInClipboard ? b64List.slice(1) : b64List;
      chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: toDownload }).catch(() => {});
    } else if (b64List.length === 1 && !firstImageInClipboard) {
      chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: b64List }).catch(() => {});
    }
  }

  // 文字始终预填进 X（最可靠）；剪贴板只放媒体，Ctrl+V 贴图不会带出重复文字
  const xUrl = 'https://' + (settings.xDomain || 'twitter.com') + '/intent/tweet?text=' + encodeURIComponent(text || '');
  const multi = images.length > 1;
  /*
   * 多图 / 视频工作台时不能自动 window.open：新标签会立刻抢走焦点，而托盘
   * 挂在微博页，用户眼前只有 X，根本看不到「多图复制」或「视频剪辑」入口。
   * 改为先把托盘弹在本页，由托盘上的醒目按钮再打开 X（文字照样预填）。
   */
  const holdX = multi || studio;
  const opened = holdX ? null : window.open(xUrl, '_blank');
  if (opened) growthPing('post', text || xUrl); // 1.5.26：打开发推预填即计一条
  if (!opened && text && !clipboardTextOk && !holdX) {
    try { await navigator.clipboard.writeText(text); clipboardTextOk = true; } catch (e) {}
  }

  let tip = multi
    ? `已整理 ${images.length} 张干净图，右下角「图片托盘」已弹出：先逐张复制或拼成长图，再点托盘顶部的「打开 X 发推」按钮（正文自动预填），到 X 里 Ctrl+V 粘贴。`
    : (studio
      ? '右下角「视频工作台」已弹出：拖好片段起止 → 点「生成干净片段」→ 复制或保存，再点「打开 X 发推」。'
      : (clipboardTextOk
        ? '已打开 X（文字已预填，也已进剪贴板）。'
        : '已打开 X（文字已预填）。'));
  if (firstImageInClipboard) tip += ' 干净首图已复制到剪贴板，Ctrl+V 贴入即可。';
  else if (clipboardOk && clipboardMedia === 'video') tip += ' 视频已写入剪贴板，可在 X 里 Ctrl+V 试试。';
  else if (images.length) tip += ` 图片自动复制失败（${copyErr || '剪贴板不可用'}），请点「📋 复制图片到剪贴板」，或点托盘「下载到临时目录」。`;

  if (images.length === 1 && !firstImageInClipboard) {
    tip += settings.autoDownloadBackup
      ? ' 首图已存入临时目录，请拖入 X（到期自动清理）。'
      : ' 需要本地文件时点浮层按钮下载到临时目录。';
  }
  // 数量诊断：识别到几张、成功几张，多图漏采/下载失败一眼可见
  if (results.length) tip += ` 内容图 ${results.length} 张 → 干净图 ${images.length} 张。`;
  if (results.length > 1 && images.length <= 1) {
    tip += '（只采到 1 张：往下滚一下再点，或用托盘「下载到临时目录」取文件）';
  }
  if (video) {
    if (studio) tip += ` 视频源：${video.source || '已解析'}（未落盘，剪接后按需导出）。`;
    else if (video.ok) tip += ` 视频已存入临时目录（${video.source || '原片'}），请拖入 X；到期自动清理。`;
    else tip += ` 视频处理失败：${video.error || '未知原因'}。`;
  }
  if (!opened && !holdX) tip += '（X 弹窗被拦截/打不开，已尝试把文字复制到剪贴板）';
  if (!images.length && !video) tip += ' 无媒体，仅文字。';
  if (wmDone || wmSkip || upDone) {
    tip += ` 图片逐张处理：去水印 ${wmDone} 张（命中 ${wmRegions} 处${wmPlaces ? '：' + wmPlaces : ''}）` +
      (wmSkip ? `、${wmSkip} 张未检出（原图像素不动）` : '') +
      (upDone ? `；4K 输出 ${upDone} 张` : '') + '。';
  }
  if (failed) tip += `（${failed} 张图获取失败${failReason ? '：' + failReason : ''}）`;
  if (multi && settings.autoDownloadBackup) tip += ' 其余图也已存入临时目录。';
  // 把实际转发走的文字回显出来：一旦作者信息/话题尾巴又混进来，点一次就能看见
  const bodyPreview = text ? (text.length > 42 ? text.slice(0, 42) + '…' : text) : '（无正文）';
  showToast(tip + '\n转发正文：' + bodyPreview, 9000);

  // 多图用托盘（逐张复制本身就是「真实点击手势」的保底），不再叠一个浮动复制按钮
  if (multi) showGallery(text, images, b64List, xUrl);
  if (!firstImageInClipboard && images.length === 1) showCopyButton(text, images);
  if (studio) {
    showVideoStudio({
      url: video.url, source: video.source || '已解析',
      text, xUrl, videoUrls: [], bid: '',
      captionOk: !!text && !captionLooksGarbled(normalizeCaption(text)),
      captionSource: '页面正文',
      preferHD: !!settings.inpaintVideo
    });
  }
}

/* ---------- 多图托盘 ----------
 * Chrome 的剪贴板一次只能放一张图（多个 ClipboardItem 会被拒绝），
 * X 又只认粘贴/拖入。所以多图给一个可交互托盘：
 *   逐张复制（真实点击手势，成功率最高）→ 切到 X 粘贴，可重复累加到 4 张
 *   拼成一张长图 → 一次 Ctrl+V 带全部，绕开 4 张上限
 *   全部下载 → 拖入 X 或留档
 */
async function copyPng(u8) {
  const blob = new Blob([u8], { type: 'image/png' });
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
}

async function makeCollage(images) {
  const bitmaps = await Promise.all(images.map((u8) =>
    createImageBitmap(new Blob([u8], { type: 'image/png' }))));
  const maxW = Math.min(1200, Math.max.apply(null, bitmaps.map((b) => b.width || 1)));
  const gap = 8, MAXH = 6000;
  let rows = bitmaps.map((b) => ({
    b,
    w: maxW,
    h: Math.max(1, Math.round((b.height || 1) * maxW / (b.width || 1)))
  }));
  let total = rows.reduce((s, r) => s + r.h, 0) + gap * (rows.length - 1);
  if (total > MAXH) {
    const k = MAXH / total;
    rows = rows.map((r) => ({ b: r.b, w: Math.round(r.w * k), h: Math.round(r.h * k) }));
    total = MAXH;
  }
  const canvas = document.createElement('canvas');
  canvas.width = maxW;
  canvas.height = total;
  const ctx = canvas.getContext('2d');
  if (ctx.fillStyle !== undefined) ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let y = 0;
  for (const r of rows) {
    ctx.drawImage(r.b, (canvas.width - r.w) / 2, y, r.w, r.h);
    y += r.h + gap;
  }
  bitmaps.forEach((b) => { try { if (b.close) b.close(); } catch (e) {} });
  const blob = await new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('拼图编码失败')), 'image/png');
    } catch (e) { reject(e); }
  });
  return new Uint8Array(await blob.arrayBuffer());
}

/* ---------- 1.4.29：多图托盘的大图浏览 ----------
 * 托盘里是 96px 的方形缩略图，去水印 / 4K 效果看不清。这里复用托盘已经
 * 生成好的 blob: / data: URL 直接显示大图：不重新解码、不上传、不发请求，
 * 图片数据本身一个字节都不改。
 * 关闭：右上 ×、点遮罩空白、ESC；多图：左右按钮或 ← → 切换。
 * 键盘监听放 document 的捕获阶段并 stopPropagation，避免 X / 微博自身的
 * 快捷键抢先响应（灯箱关掉后监听立即移除，不影响页面原有行为）。
 */
let wbxLightbox = null;
let wbxGalleryUrls = [];

function releaseGalleryUrls() {
  wbxGalleryUrls.forEach((s) => {
    if (s && String(s).indexOf('blob:') === 0 && typeof URL !== 'undefined' && URL.revokeObjectURL) {
      try { URL.revokeObjectURL(s); } catch (e) {}
    }
  });
  wbxGalleryUrls = [];
}

function closeLightbox() {
  const lb = wbxLightbox;
  if (!lb) return;
  wbxLightbox = null;
  try {
    if (lb.onKey && document.removeEventListener) document.removeEventListener('keydown', lb.onKey, true);
  } catch (e) {}
  try { if (lb.root && lb.root.remove) lb.root.remove(); } catch (e) {}
}

function openLightbox(srcList, index) {
  const list = (srcList || []).filter(Boolean);
  if (!list.length) return;
  try { closeLightbox(); } catch (e) {}

  const root = document.createElement('div');
  root.id = 'wbx-lightbox';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', '图片放大浏览');
  let cur = Math.max(0, Math.min(list.length - 1, Number(index) || 0));
  let actual = false;

  const bar = document.createElement('div');
  bar.className = 'wbx-lb-bar';
  const info = document.createElement('span');
  info.className = 'wbx-lb-info';
  const zoomBtn = document.createElement('button');
  zoomBtn.className = 'wbx-lb-btn';
  zoomBtn.textContent = '1:1 原图';
  zoomBtn.title = '按原始像素查看，再点一次回到适应窗口';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'wbx-lb-btn wbx-lb-x';
  closeBtn.textContent = '×';
  closeBtn.title = '关闭（ESC）';
  bar.appendChild(info);
  bar.appendChild(zoomBtn);
  bar.appendChild(closeBtn);

  const stage = document.createElement('div');
  stage.className = 'wbx-lb-stage';
  const big = document.createElement('img');
  big.className = 'wbx-lb-img';
  big.setAttribute('alt', '放大浏览');
  big.title = '点击切换 1:1 原图 / 适应窗口';
  stage.appendChild(big);

  const foot = document.createElement('div');
  foot.className = 'wbx-lb-foot';
  foot.textContent = '← → 切换 · ESC 关闭 · 点空白处关闭 · 点图片看 1:1 原图';

  root.appendChild(bar);
  root.appendChild(stage);
  root.appendChild(foot);

  let prev = null, next = null;
  if (list.length > 1) {
    prev = document.createElement('button');
    prev.className = 'wbx-lb-nav wbx-lb-prev';
    prev.textContent = '‹';
    prev.title = '上一张（←）';
    next = document.createElement('button');
    next.className = 'wbx-lb-nav wbx-lb-next';
    next.textContent = '›';
    next.title = '下一张（→）';
    root.appendChild(prev);
    root.appendChild(next);
  }

  const render = () => {
    big.setAttribute('src', list[cur]);
    big.setAttribute('alt', '第 ' + (cur + 1) + ' 张');
    info.textContent = `第 ${cur + 1} / ${list.length} 张`;
  };
  const step = (d) => { cur = (cur + d + list.length) % list.length; render(); };
  const toggleZoom = () => {
    actual = !actual;
    root.className = actual ? 'wbx-lb-actual' : '';
    zoomBtn.textContent = actual ? '适应窗口' : '1:1 原图';
  };
  // 尺寸取自已加载的本地图片，纯本机读取，不触发任何网络请求
  try {
    big.addEventListener('load', () => {
      const w = big.naturalWidth || 0, h = big.naturalHeight || 0;
      if (w && h) info.textContent = `第 ${cur + 1} / ${list.length} 张 · ${w}×${h}`;
    });
  } catch (e) {}

  zoomBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleZoom(); });
  closeBtn.addEventListener('click', (e) => { e.stopPropagation(); closeLightbox(); });
  big.addEventListener('click', (e) => { e.stopPropagation(); toggleZoom(); });
  if (prev) prev.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
  if (next) next.addEventListener('click', (e) => { e.stopPropagation(); step(1); });
  root.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target === root || e.target === stage || e.target === foot) closeLightbox();
  });

  const onKey = (e) => {
    const k = e && e.key;
    if (k === 'Escape' || k === 'Esc') closeLightbox();
    else if (k === 'ArrowLeft' && list.length > 1) step(-1);
    else if (k === 'ArrowRight' && list.length > 1) step(1);
    else return;
    if (e.preventDefault) e.preventDefault();
    // 站点（尤其 X）可能在 document 捕获阶段更早注册了 ESC / 方向键处理，
    // stopPropagation 挡不住同阶段已注册的监听，优先用 stopImmediatePropagation。
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    else if (e.stopPropagation) e.stopPropagation();
  };
  try { if (document.addEventListener) document.addEventListener('keydown', onKey, true); } catch (e) {}

  render();
  document.body.appendChild(root);
  wbxLightbox = { root, onKey };
}

function showGallery(text, images, b64List, xUrl) {
  try { closeLightbox(); } catch (e) {}
  try { releaseGalleryUrls(); } catch (e) {}
  const old = document.getElementById('wbx-gallery');
  if (old && old.remove) { try { old.remove(); } catch (e) {} }
  const panel = document.createElement('div');
  panel.id = 'wbx-gallery';
  panel.setAttribute('data-wbx-count', String(images.length));

  // F托盘要连带F灯箱，否则大图浮层会留在页面上；同时释放 blob URL
  const closeGallery = () => {
    try { closeLightbox(); } catch (e) {}
    try { panel.remove(); } catch (e) {}
    try { releaseGalleryUrls(); } catch (e) {}
  };

  const copied = new Set();
  const head = document.createElement('div');
  head.className = 'wbx-g-head';
  const title = document.createElement('span');
  title.textContent = `干净图 ${images.length} 张`;
  const progress = document.createElement('span');
  progress.className = 'wbx-g-progress';
  const updateProgress = (all) => {
    const n = all ? images.length : copied.size;
    progress.textContent = `已复制 ${n}/${images.length}`;
  };
  updateProgress(false);
  const close = document.createElement('button');
  close.className = 'wbx-g-close';
  close.textContent = '×';
  close.title = '关闭图片托盘';
  close.addEventListener('click', closeGallery);
  head.appendChild(title);
  head.appendChild(progress);
  head.appendChild(close);
  panel.appendChild(head);

  // 多图时 X 由用户点这个按钮再打开：先复制图片、再开 X，托盘不会被抢焦点盖掉
  const openX = document.createElement('button');
  openX.className = 'wbx-g-open';
  openX.textContent = '🚀 打开 X 发推（正文已预填）';
  openX.addEventListener('click', () => {
    const w = window.open(xUrl, '_blank');
    if (w) growthPing('post', text || xUrl); // 1.5.26：多图托盘打开发推
    if (!w && text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        try { navigator.clipboard.writeText(text).catch(() => {}); } catch (e) {}
      }
      showToast('X 弹窗被拦截，已把正文复制到剪贴板，请手动打开 X 粘贴。');
    } else {
      showToast('X 已打开，正文已预填；在发布框按 Ctrl+V 粘贴刚才复制的图片。');
    }
  });
  panel.appendChild(openX);

  const tip = document.createElement('div');
  tip.className = 'wbx-g-tip';
  tip.textContent = '点缩略图放大浏览（ESC 关闭）｜① 复制 / 拼长图 → ② 打开 X → ③ Ctrl+V。默认不落盘，需要文件再点「下载到临时目录」。';
  panel.appendChild(tip);

  const list = document.createElement('div');
  list.className = 'wbx-g-list';
  const srcList = [];
  images.forEach((u8, i) => {
    const item = document.createElement('div');
    item.className = 'wbx-g-item';
    const img = document.createElement('img');
    let src = '';
    try { src = URL.createObjectURL(new Blob([u8], { type: 'image/png' })); } catch (e) {}
    if (!src) src = 'data:image/png;base64,' + (b64List[i] || '');
    srcList.push(src);
    img.setAttribute('src', src);
    img.setAttribute('alt', '第 ' + (i + 1) + ' 张');
    img.title = '点击放大浏览第 ' + (i + 1) + ' 张';
    img.addEventListener('click', (e) => {
      e.stopPropagation();
      openLightbox(srcList, i);
    });
    const b = document.createElement('button');
    b.textContent = '复制第 ' + (i + 1) + ' 张';
    b.addEventListener('click', async () => {
      try {
        await copyPng(u8);
        copied.add(i);
        updateProgress(false);
        b.textContent = '✅ 已复制';
        showToast(`第 ${i + 1}/${images.length} 张已进剪贴板（已复制 ${copied.size} 张）：点「打开 X 发推」后按 Ctrl+V 贴上；其它张再回来点。`);
        setTimeout(() => { b.textContent = '复制第 ' + (i + 1) + ' 张'; }, 2500);
      } catch (e) {
        b.textContent = '❌ 失败';
        showToast('复制失败：' + (e && e.message || e) + '，请改用「下载到临时目录」');
      }
    });
    item.appendChild(img);
    item.appendChild(b);
    list.appendChild(item);
  });
  panel.appendChild(list);

  const actions = document.createElement('div');
  actions.className = 'wbx-g-actions';
  const collage = document.createElement('button');
  collage.textContent = '拼成长图并复制';
  collage.addEventListener('click', async () => {
    try {
      const u8 = await makeCollage(images);
      await copyPng(u8);
      updateProgress(true);
      collage.textContent = '✅ 长图已复制';
      showToast(`${images.length} 张已拼成一张长图并复制：点「打开 X 发推」后按 Ctrl+V 一次贴上。`);
      setTimeout(() => { collage.textContent = '拼成长图并复制'; }, 3000);
    } catch (e) {
      showToast('拼图失败：' + (e && e.message || e) + '，请改用逐张复制或临时目录');
    }
  });
  const dl = document.createElement('button');
  dl.textContent = '下载到临时目录';
  dl.addEventListener('click', () => {
    try { chrome.runtime.sendMessage({ type: 'DOWNLOAD', images: b64List }).catch(() => {}); } catch (e) {}
    showToast(`已存 ${b64List.length} 张到临时目录，到期自动清理。`);
  });
  const clean = document.createElement('button');
  clean.textContent = '🧹 清理临时文件';
  clean.addEventListener('click', () => {
    try {
      chrome.runtime.sendMessage({ type: 'TMP_CLEAN' }, (r) => {
        // 1.4.4：端口可能在后台回包前关闭，必须同步读取 lastError
        const err = chrome.runtime && chrome.runtime.lastError;
        showToast(!err && r && r.ok
          ? `已清理 ${r.removed || 0} 个文件${r.remaining ? `，剩 ${r.remaining} 个` : '，本机无残留'}`
          : '清理失败，请在设置面板重试');
      });
    } catch (e) { showToast('清理失败，请在设置面板重试'); }
  });
  actions.appendChild(collage);
  actions.appendChild(dl);
  actions.appendChild(clean);
  panel.appendChild(actions);

  wbxGalleryUrls = srcList.slice();
  document.body.appendChild(panel);
}

// 用户真实点击触发，user activation 一定有效，是最可靠的保底路径
function showCopyButton(text, images) {
  let b = document.getElementById('wbx-copybtn');
  if (b) b.remove();
  b = document.createElement('button');
  b.id = 'wbx-copybtn';
  b.textContent = '📋 复制图片到剪贴板';
  b.addEventListener('click', async () => {
    const fb = await tryWriteClipboardInPage(text, [images[0]]);
    if (fb.ok) {
      b.textContent = '✅ 已复制，切到 X 按 Ctrl+V';
      setTimeout(() => b.remove(), 3000);
    } else {
      b.textContent = '❌ 仍失败：' + fb.error + '，请在设置里开启自动下载';
    }
  });
  document.body.appendChild(b);
}

// ---------- Toast ----------
let toastTimer = null;
function showToast(msg, ms = 3000) {
  let t = document.getElementById('wbx-toast');
  if (!t) { t = document.createElement('div'); t.id = 'wbx-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (t) t.style.display = 'none'; }, ms);
}

/* 1.4.2 文案精简：长报错只给一句结论，完整诊断收进简洁弹窗。 */
function briefError(raw) {
  const s = String(raw || '');
  if (/401|403|认证|authenticate/i.test(s)) return 'X 会话认证失败，请刷新 X 页面';
  if (/没响应|Receiving end|Could not establish|没有响应|连接/i.test(s)) return '后台连接失败，已自动重连，请再点一次';
  if (/没解析|没读到|解析不出|没返回/i.test(s)) return 'AI 没返回可用候选';
  if (/超时|timeout/i.test(s)) return '生成超时，请重试';
  if (/ct0|登录|会话已失效/i.test(s)) return '请先登录 X 并刷新页面';
  if (/429|限流/i.test(s)) return '触发限流，稍后再试';
  return 'AI 生成失败';
}

function showNotice(title, short, detail) {
  const old = document.getElementById('wbx-notice');
  if (old && old.remove) old.remove();
  const box = document.createElement('div');
  box.id = 'wbx-notice';
  const h = document.createElement('div');
  h.className = 'wbx-n-title';
  h.textContent = title || '提示';
  const m = document.createElement('div');
  m.className = 'wbx-n-msg';
  m.textContent = short || '';
  const d = document.createElement('div');
  d.className = 'wbx-n-detail';
  d.textContent = detail || short || '';
  box.appendChild(h);
  box.appendChild(m);
  box.appendChild(d);
  const actions = document.createElement('div');
  actions.className = 'wbx-n-actions';
  const more = document.createElement('button');
  more.type = 'button';
  more.textContent = '详情';
  more.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    d.classList.toggle('open');
    more.textContent = d.classList.contains('open') ? '收起' : '详情';
  });
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'primary';
  ok.textContent = '知道了';
  ok.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (box.remove) box.remove();
  });
  actions.appendChild(more);
  actions.appendChild(ok);
  box.appendChild(actions);
  document.body.appendChild(box);
}

/* ---------- 1.5.2：视频工作台（剪接 + 逐帧去水印 + 导出 + 转发） ----------
 * 之前视频只走「后台下载原片 → 尝试写剪贴板 → 直接打开 X」，
 * 页面上没有任何可见的视频操作，也无法剪辑、无法真正逐帧去水印。
 * 现在含视频的一键转发会弹这个右下角工作台：
 *   预览原片 → 设 1~4 段起止（顺序拼接）→ 生成干净片段 → 复制 / 保存 / 打开 X。
 * 所有像素处理都在离屏文档本机完成，不上传视频、不新增权限或网络接收方。
 */
let wbxVideoStudio = null;

function wbxB64ToBlob(b64, mime) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: mime || 'video/mp4' });
}

function wbxCloseVideoStudio() {
  const s = wbxVideoStudio;
  if (!s) return;
  wbxVideoStudio = null;
  try { if (s.onKey) document.removeEventListener('keydown', s.onKey, true); } catch (e) {}
  try { if (s.outUrl) URL.revokeObjectURL(s.outUrl); } catch (e) {}
  try { if (s.root && s.root.remove) s.root.remove(); } catch (e) {}
  const g = document.getElementById('wbx-gallery');
  if (g && g.classList) { try { g.classList.remove('wbx-vs-shift'); } catch (e) {} }
}

/* ---------- 1.5.18：视频帖正文提取（找对容器 + 去乱码 + 可人工修正） ----------
 * 真机问题：视频剪辑工作台拿到的「微博视频内容文字」是乱码。悬浮视频条传进来的
 * card 是播放器单元（videoContentUnits() 反查的宿主），不是整条 <article>；
 * findTextNode() 只能在播放器里挑节点，于是把图标字体私有区字符（\ue6xx）、
 * 时间码「00:00 / 02:35」、加载百分比、内联 JSON / React props 当成正文。
 * 这里做三件事：① 从视频单元向上找真正的博文卡片并广收候选（含 data-text /
 * title / aria-label / og:title）；② 统一解码并剔除乱码；③ 用质量门槛拒绝残留。
 * 工作台还补一个可编辑文本框：任何提取失败都能由用户手动补正，绝不预填乱码。
 */
function decodeCaptionEscapes(raw) {
  let s = String(raw || '');
  // JSON / React props 里的 \uXXXX、\xXX
  s = s.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\x([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  // HTML 数字实体；&#xe60a; 这类图标字体先变成 PUA，再在下面统一剔除
  s = s.replace(/&#(x[0-9a-fA-F]+|\d+);/g, (m, v) => {
    const n = /^x/i.test(v) ? parseInt(v.slice(1), 16) : parseInt(v, 10);
    if (!isFinite(n) || n < 0 || n > 0x10ffff) return ' ';
    try { return String.fromCodePoint(n); } catch (e) { return ' '; }
  });
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    hellip: '…', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–' };
  s = s.replace(/&([a-zA-Z]+);/g,
    (m, k) => (Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m));
  // 整串百分号编码（%E4%BD%A0%E5%A5%BD）还原成中文；单个数如 100% 不动
  if (/%[0-9A-Fa-f]{2}/.test(s)) {
    s = s.replace(/(?:%[0-9A-Fa-f]{2}){3,}/g, (m) => {
      try { return decodeURIComponent(m); } catch (e) { return ' '; }
    });
  }
  return s;
}

function repairCaptionMojibake(s) {
  // UTF-8 被按 Latin-1 解码：「测试」→「æµ‹è¯•」；只有还原出中文才采用
  try {
    if (!/[\u00c2-\u00f4][\u0080-\u00bf\u00a0-\u00ff]/.test(s)) return s;
    const bytes = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c > 255) return s;
      bytes.push(c);
    }
    const out = new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    return (out && out.indexOf('\ufffd') < 0 && /[\u4e00-\u9fff]/.test(out)) ? out : s;
  } catch (e) { return s; }
}

function normalizeCaption(raw) {
  let s = decodeCaptionEscapes(raw);
  s = repairCaptionMojibake(s);
  s = s.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, ' ');
  s = s.replace(/<[^>]{1,200}>/g, ' ');
  // 先剥内联 JSON：URL 正则太宽会吃掉右花括号，导致 JSON 块再也配不完整
  for (let k = 0; k < 3; k++) {
    s = s.replace(/\{[^{}]*\}/g, (m) => (/["']\s*:/.test(m) ? ' ' : m));
  }
  s = s.replace(/https?:\/\/[^\s"'<>{}]{6,}|\bdata:[^\s"'<>{}]{8,}/gi, ' ');
  s = s.replace(/[\ue000-\uf8ff\ufffd\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200d\ufeff]/g, ' ');
  s = s.replace(/\\[btnrfv"\\/]/g, ' ');
  s = s.replace(/\[object Object\]|\bundefined\b|\bNaN\b|\bwindow\.\w+|\bfunction\s*\(/gi, ' ');
  // 播放器无障碍文本只在整段明显是播放器信息时才剥，避免误删正文里的「明天 10:30」
  const playerIsh = /(?:倍速|全屏|弹幕|音量|静音|次播放|万次播放|已加载|正在缓冲)/.test(s) ||
    (s.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || []).length >= 2;
  if (playerIsh) {
    s = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b|\d{1,3}\s?%/g, ' ');
    s = s.replace(/(?:倍速|全屏|弹幕|音量|静音|播放量|次播放|万次播放|已加载|正在缓冲)/g, ' ');
  }
  s = s.replace(/(?:展开全文|收起全文|网页链接|秒拍视频)/g, ' ');
  return cleanText(stripInjectedUi(s)).slice(0, 1200);
}

function captionLooksGarbled(t) {
  if (!t || t.length < 2) return true;
  if (/[\ue000-\uf8ff\ufffd]/.test(t)) return true;
  if (/\\u[0-9a-fA-F]{4}|&#[xX0-9a-fA-F]+;|%[0-9A-Fa-f]{2}/.test(t)) return true;
  if (/\[object Object\]|\bundefined\b|\bNaN\b|\bwindow\.|\bfunction\s*\(|<script/i.test(t)) return true;
  if (/^\s*[{[]/.test(t) && /["'][\w-]+["']\s*:/.test(t)) return true;
  if (/[ÃÂåæð][\u0080-\u00ff]/.test(t)) return true;
  if (/https?:\/\//i.test(t)) return true;
  const letters = (t.match(/[\u4e00-\u9fffA-Za-z]/g) || []).length;
  if (letters < 2) return true;
  if (t.length >= 12 && letters / t.length < 0.3) return true;
  if (/^(?:\d|[\s:./万次播放赞评论转发])+$/.test(t)) return true;
  return false;
}

function captionScore(t) {
  let s = Math.min(t.length, 400);
  s += (t.match(/[\u4e00-\u9fff]/g) || []).length * 2;
  if (/[。！？，、；：,.!?]/.test(t)) s += 20;
  if (/[#＃]\S+[#＃]|@\S+/.test(t)) s += 8;
  s -= Math.min(20, (t.match(/\d/g) || []).length * 2);
  if (/(?:转发|评论|赞|收藏|分享)\s*\d*$/.test(t)) s -= 20;
  return s;
}

// 视频单元 -> 外层博文卡片；由内向外，命中第一个可用正文就停，
// 不去更外层的推荐流，避免把别人的推文当成这条视频的正文。
function captionRoots(card) {
  const roots = [], seen = new Set();
  const add = (el) => { if (el && !seen.has(el)) { seen.add(el); roots.push(el); } };
  add(card);
  try {
    const sel = CARD_SELECTORS.join(',');
    let el = card;
    for (let i = 0; i < 8 && el && el.parentElement; i++) {
      el = el.parentElement;
      if (!el || el === document.body || el === document.documentElement) break;
      const hit = el.matches ? el.matches(sel)
        : (el.closest && el.closest(sel) === el);
      if (hit) add(el);
    }
  } catch (e) {}
  return roots;
}

function captionCandidatesIn(root) {
  const out = [];
  const push = (raw, source) => {
    const t = normalizeCaption(raw);
    if (captionLooksGarbled(t) || out.some((x) => x.text === t)) return;
    out.push({ text: t, source: source, score: captionScore(t) });
  };
  try {
    const tn = findTextNode(root);
    if (tn) push(bodyText(root, tn), '页面正文');
  } catch (e) {}
  try {
    root.querySelectorAll('[data-text], [title], [aria-label]').forEach((n) => {
      ['data-text', 'title', 'aria-label'].forEach((k) => {
        const v = n.getAttribute && n.getAttribute(k);
        if (v && String(v).length >= 4) push(v, k === 'data-text' ? 'data-text' : '页面标注');
      });
    });
  } catch (e) {}
  return out;
}

function resolveVideoCaption(card) {
  for (const root of captionRoots(card)) {
    const cands = captionCandidatesIn(root);
    if (!cands.length) continue;
    cands.sort((a, b) => b.score - a.score);
    return { text: cands[0].text, source: cands[0].source, ok: true };
  }
  // 兜底：/tv 播放页把视频标题放在 og:title / meta description
  try {
    const metas = document.querySelectorAll(
      'meta[property="og:title"], meta[property="og:description"], meta[name="description"]');
    const all = [];
    metas.forEach((m) => {
      const t = normalizeCaption(m.getAttribute && m.getAttribute('content'));
      if (captionLooksGarbled(t)) return;
      // 信息流里 og:title 常是「微博-随时随地发现新鲜事」，绝不能当成本条正文
      if (/微博[\s-]|随时随地发现新鲜事|Weibo|^首页|^登录|^注册|视频频道/.test(t)) return;
      if (!/[\u4e00-\u9fffA-Za-z]/.test(t)) return;
      const score = captionScore(t);
      if (score >= 40) all.push({ text: t, source: '页面标题', score: score });
    });
    if (all.length) {
      all.sort((a, b) => b.score - a.score);
      return { text: all[0].text, source: all[0].source, ok: true };
    }
  } catch (e) {}
  return { text: '', source: '未识别', ok: false };
}

/* 卡片上的「视频剪辑」快捷按钮：跳过图片流程，只解析视频地址后弹工作台 */
async function onVideoStudio(card) {
  if (isStaleContext()) { return; }  // 1.5.11：自动恢复条接管
  const post = resolvePost(card);
  /* 1.5.18：视频条传进来的常是播放器单元，post.text 会是图标字体 / 时间码 /
   * 内联 JSON 混成的乱码。正文单独走 resolveVideoCaption()（向上找真正的
   * 博文卡片 + 解码 + 质量门槛），post 仍只用来取 videoUrls / bid。 */
  const caption = resolveVideoCaption(card);
  const hashMode = (!SITE || SITE.id === 'weibo') ? settings.hashMode : 'keep';
  const cleaned = cleanRepostText(caption.text, hashMode);
  const text = withSource(withSignature(cleaned), card);
  const xUrl = 'https://' + (settings.xDomain || 'x.com') +
    '/intent/tweet?text=' + encodeURIComponent(text || '');
  showToast(caption.ok
    ? '正在解析视频地址…（已读到本条正文，工作台里可修改）'
    : '正在解析视频地址…（未读到可用正文，请在工作台手动填写，避免发出乱码）', 4500);
  try {
    const r = await bgSend({
      type: 'VIDEO_RESOLVE',
      payload: {
        videoUrls: post.videoUrls || [], bid: post.bid || '',
        preferHD: !!settings.inpaintVideo
      }
    });
    if (!r || !r.ok || !r.url) {
      showToast('视频地址解析失败：' + String((r && r.error) || '页面未暴露直链，接口也不可用'), 9000);
      return;
    }
    showVideoStudio({
      url: r.url, source: r.source || '已解析', text, xUrl,
      captionOk: !!caption.ok, captionSource: caption.source || '未识别',
      videoUrls: post.videoUrls || [], bid: post.bid || '',
      preferHD: !!settings.inpaintVideo
    });
  } catch (e) {
    showToast('视频地址解析失败：' + String(e && e.message || e), 9000);
  }
}

function showVideoStudio(opts) {
  const o = opts || {};
  try { wbxCloseVideoStudio(); } catch (e) {}
  const panel = document.createElement('div');
  panel.id = 'wbx-video-studio';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', '视频剪辑与去水印');
  const gallery = document.getElementById('wbx-gallery');
  if (gallery && gallery.classList) { try { gallery.classList.add('wbx-vs-shift'); } catch (e) {} }

  const requestId = 'vs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const state = { root: panel, requestId: requestId, outUrl: null, onKey: null, onProgress: null };
  wbxVideoStudio = state;

  const head = document.createElement('div');
  head.className = 'wbx-vs-head';
  const title = document.createElement('span');
  title.textContent = '视频剪辑 · 去水印';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'wbx-vs-close';
  closeBtn.textContent = '×';
  closeBtn.title = '关闭视频工作台（ESC）';
  closeBtn.addEventListener('click', wbxCloseVideoStudio);
  head.appendChild(title);
  head.appendChild(closeBtn);
  panel.appendChild(head);

  const body = document.createElement('div');
  body.className = 'wbx-vs-body';
  panel.appendChild(body);

  const previewWrap = document.createElement('div');
  previewWrap.className = 'wbx-vs-preview';
  const preview = document.createElement('video');
  preview.className = 'wbx-vs-video';
  preview.controls = true;
  preview.preload = 'metadata';
  preview.muted = true;
  preview.playsInline = true;
  previewWrap.appendChild(preview);
  // 1.5.12：水印框可视化层。平时 pointer-events:none，不挡播放器控件；
  // 点「在预览上拖框」才临时接管鼠标。
  const wmOverlay = document.createElement('div');
  wmOverlay.className = 'wbx-vs-wm-overlay';
  previewWrap.appendChild(wmOverlay);
  body.appendChild(previewWrap);

  const durLine = document.createElement('div');
  durLine.className = 'wbx-vs-hint';
  durLine.textContent = '原片：' + (o.source || '已解析') + '　时长读取中…';
  body.appendChild(durLine);

  /* 1.5.18：把将要预填到 X 的正文显式摆出来、允许直接改。
   * 这样即使站点改版、正文提取失败，用户也能一眼看出并手动补正，
   * 不会再出现「发出去一段乱码」或「不知道发出去的是什么」。 */
  const capWrap = document.createElement('div');
  capWrap.className = 'wbx-vs-caption';
  const capLabel = document.createElement('div');
  capLabel.className = 'wbx-vs-cap-label';
  capLabel.textContent = '发推正文（可修改）';
  /* 任何入口（含旧调用 / 一键转发）都可能没带 captionOk，
   * 这里按真实文本再校验一次，乱码一律清空并提示手填，绝不预填到 X。 */
  const capOk = o.captionOk === false ? false
    : (o.captionOk === true ? true
      : (!!String(o.text || '').trim() && !captionLooksGarbled(normalizeCaption(o.text))));
  const capSource = o.captionSource || '页面正文';
  const capInput = document.createElement('textarea');
  capInput.className = 'wbx-vs-cap-input' + (capOk ? '' : ' wbx-vs-cap-miss');
  if (capInput.setAttribute) capInput.setAttribute('aria-label', '发推正文，可手动修改');
  capInput.rows = 3;
  capInput.placeholder = '未自动读到本条微博正文，请手动填写要发到 X 的文字';
  capInput.value = capOk ? String(o.text || '') : '';
  const capHint = document.createElement('div');
  capHint.className = 'wbx-vs-hint';
  capHint.textContent = !capOk
    ? '未读到可用正文：已过滤播放器 / 图标字体等乱码，请手动填写后再发推。'
    : ('已读取本条微博正文（来源：' + capSource +
       '）；如有偏差可直接改上面，再点「打开 X 发推」。');
  capWrap.appendChild(capLabel);
  capWrap.appendChild(capInput);
  capWrap.appendChild(capHint);
  body.appendChild(capWrap);

  const segBox = document.createElement('div');
  body.appendChild(segBox);
  const segRows = [];

  function addSegment(start, end) {
    if (segRows.length >= 4) return;
    const row = document.createElement('div');
    row.className = 'wbx-vs-seg';
    const tag = document.createElement('span');
    tag.textContent = String(segRows.length + 1) + '.';
    const a = document.createElement('input');
    a.type = 'number'; a.min = '0'; a.step = '0.1'; a.value = String(start || 0);
    a.title = '起始秒';
    const arrow = document.createElement('span');
    arrow.textContent = '→';
    const b = document.createElement('input');
    b.type = 'number'; b.min = '0'; b.step = '0.1';
    b.value = end == null ? '' : String(end);
    b.placeholder = '片尾';
    b.title = '结束秒；留空表示到片尾';
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = '删除这一段';
    del.addEventListener('click', () => {
      const i = segRows.indexOf(rec);
      if (i >= 0) segRows.splice(i, 1);
      try { row.remove(); } catch (e) {}
      renumber();
    });
    row.appendChild(tag); row.appendChild(a); row.appendChild(arrow);
    row.appendChild(b); row.appendChild(del);
    segBox.appendChild(row);
    const rec = { row: row, a: a, b: b, tag: tag };
    segRows.push(rec);
  }
  function renumber() {
    segRows.forEach((r, i) => { r.tag.textContent = String(i + 1) + '.'; });
  }
  addSegment(0, null);

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'wbx-vs-add';
  addBtn.textContent = '+ 添加片段（按顺序拼接，最多 4 段）';
  addBtn.addEventListener('click', () => {
    if (segRows.length >= 4) { showToast('最多 4 段。', 3000); return; }
    addSegment(0, null);
  });
  body.appendChild(addBtn);

  const optRow = document.createElement('div');
  optRow.className = 'wbx-vs-row';
  const wmLabel = document.createElement('label');
  const wmChk = document.createElement('input');
  wmChk.type = 'checkbox';
  wmChk.checked = settings.inpaintVideo !== false;
  wmLabel.appendChild(wmChk);
  wmLabel.appendChild(document.createTextNode(' 逐帧去水印'));
  const muteLabel = document.createElement('label');
  const muteChk = document.createElement('input');
  muteChk.type = 'checkbox';
  muteChk.checked = false;
  muteLabel.appendChild(muteChk);
  muteLabel.appendChild(document.createTextNode(' 静音'));
  const sizeLabel = document.createElement('label');
  sizeLabel.appendChild(document.createTextNode('画质 '));
  const sizeSel = document.createElement('select');
  [['540', '540p'], ['720', '720p'], ['1080', '1080p'], ['1440', '原画上限']].forEach((p) => {
    const op = document.createElement('option');
    op.value = p[0]; op.textContent = p[1];
    if (p[0] === '720') op.selected = true;
    sizeSel.appendChild(op);
  });
  sizeLabel.appendChild(sizeSel);
  optRow.appendChild(wmLabel);
  optRow.appendChild(muteLabel);
  optRow.appendChild(sizeLabel);
  body.appendChild(optRow);

  /* ---------- 1.5.12：水印位置（自动检测 + 手动兜底） ----------
   * 真机反馈「逐帧去水印勾了，水印依然存在」：自动检测复用了为静态高清图
   * 调的高阈值，对缩放 + H.264 压缩 + 半透明水印命中率几乎为 0，导出等于
   * 原画面。这里给一组角落预设 + 预览拖框：手动框每帧无条件重建，保证
   * 「用户指出位置 → 一定生效」；自动检不出时结果栏会明确提示改手动。 */
  const WM_PRESETS = [
    { key: 'auto', label: '自动检测', box: null },
    { key: 'rt', label: '右上', box: { x0: 0.58, y0: 0.01, x1: 0.99, y1: 0.14 } },
    { key: 'rb', label: '右下', box: { x0: 0.58, y0: 0.85, x1: 0.99, y1: 0.99 } },
    { key: 'lt', label: '左上', box: { x0: 0.01, y0: 0.01, x1: 0.42, y1: 0.14 } },
    { key: 'lb', label: '左下', box: { x0: 0.01, y0: 0.85, x1: 0.42, y1: 0.99 } },
    { key: 'bottom', label: '底部整条', box: { x0: 0.01, y0: 0.88, x1: 0.99, y1: 0.99 } },
    { key: 'top', label: '顶部整条', box: { x0: 0.01, y0: 0.01, x1: 0.99, y1: 0.13 } },
    { key: 'center', label: '中间', box: { x0: 0.22, y0: 0.43, x1: 0.78, y1: 0.57 } }
  ];
  const presetByKey = {};
  WM_PRESETS.forEach((x) => { if (x.box) presetByKey[x.key] = x.box; });
  let customBox = null;
  let wmSelected = ['auto'];
  let picking = false;
  let dragStart = null;
  let dragRect = null;
  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  const wmPanel = document.createElement('div');
  wmPanel.className = 'wbx-vs-wm';
  const wmTitle = document.createElement('div');
  wmTitle.className = 'wbx-vs-wm-title';
  wmTitle.textContent = '水印位置：自动检不出时点水印所在角落（可多选）';
  wmPanel.appendChild(wmTitle);
  const presetRow = document.createElement('div');
  presetRow.className = 'wbx-vs-wm-presets';
  const wmBtns = {};
  WM_PRESETS.forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = it.label;
    b.addEventListener('click', () => {
      if (it.key === 'auto') {
        wmSelected = ['auto'];
      } else {
        const base = wmSelected.filter((k) => k !== 'auto');
        const i = base.indexOf(it.key);
        if (i >= 0) base.splice(i, 1); else base.push(it.key);
        wmSelected = base.length ? base : ['auto'];
      }
      if (wmSelected[0] !== 'auto') wmChk.checked = true;
      refreshWm();
    });
    wmBtns[it.key] = b;
    presetRow.appendChild(b);
  });
  wmPanel.appendChild(presetRow);

  const pickRow = document.createElement('div');
  pickRow.className = 'wbx-vs-wm-pick';
  const pickBtn = document.createElement('button');
  pickBtn.type = 'button';
  pickBtn.textContent = '在预览上拖框';
  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.textContent = '清除框';
  pickRow.appendChild(pickBtn);
  pickRow.appendChild(clearBtn);
  wmPanel.appendChild(pickRow);
  const wmCoord = document.createElement('div');
  wmCoord.className = 'wbx-vs-wm-coord';
  wmPanel.appendChild(wmCoord);
  body.appendChild(wmPanel);

  function wmBoxesNow() {
    if (wmSelected.indexOf('auto') >= 0) return [];
    return wmSelected.map((k) => (k === 'custom' ? customBox : presetByKey[k])).filter(Boolean);
  }
  function wmModeNow() {
    if (!wmChk.checked) return 'off';
    return wmBoxesNow().length ? 'manual' : 'auto';
  }
  function renderWmRects() {
    try { wmOverlay.textContent = ''; } catch (e) {}
    for (const b of wmBoxesNow()) {
      const el = document.createElement('div');
      el.className = 'wbx-vs-wm-rect';
      el.style.left = (b.x0 * 100) + '%';
      el.style.top = (b.y0 * 100) + '%';
      el.style.width = ((b.x1 - b.x0) * 100) + '%';
      el.style.height = ((b.y1 - b.y0) * 100) + '%';
      wmOverlay.appendChild(el);
    }
  }
  function refreshWm() {
    Object.keys(wmBtns).forEach((k) => {
      try { wmBtns[k].className = wmSelected.indexOf(k) >= 0 ? 'on' : ''; } catch (e) {}
    });
    const list = wmBoxesNow();
    wmCoord.textContent = list.length
      ? (wmSelected.indexOf('custom') >= 0 ? '自定义框：' : '当前 ' + list.length + ' 个框：') +
        list.map((b) => '(' + Math.round(b.x0 * 100) + ',' + Math.round(b.y0 * 100) + ')→(' +
          Math.round(b.x1 * 100) + ',' + Math.round(b.y1 * 100) + ')').join('  ')
      : '自动检测（逐帧扫描亮色水印条带）';
    renderWmRects();
  }
  function setPicking(on) {
    picking = !!on;
    try { wmOverlay.className = picking ? 'wbx-vs-wm-overlay picking' : 'wbx-vs-wm-overlay'; } catch (e) {}
    try { pickBtn.className = picking ? 'on' : ''; } catch (e) {}
    if (!picking) { dragStart = null; dragRect = null; }
  }
  function wmPointOf(ev) {
    const r = wmOverlay.getBoundingClientRect();
    return {
      x: clamp01((ev.clientX - r.left) / Math.max(1, r.width)),
      y: clamp01((ev.clientY - r.top) / Math.max(1, r.height))
    };
  }
  pickBtn.addEventListener('click', () => setPicking(!picking));
  clearBtn.addEventListener('click', () => {
    wmSelected = ['auto']; customBox = null; setPicking(false); refreshWm();
  });
  wmOverlay.addEventListener('mousedown', (ev) => {
    if (!picking) return;
    dragStart = wmPointOf(ev);
    dragRect = document.createElement('div');
    dragRect.className = 'wbx-vs-wm-rect';
    wmOverlay.appendChild(dragRect);
    if (ev.preventDefault) ev.preventDefault();
  });
  wmOverlay.addEventListener('mousemove', (ev) => {
    if (!picking || !dragStart || !dragRect) return;
    const q = wmPointOf(ev);
    const b = {
      x0: Math.min(q.x, dragStart.x), y0: Math.min(q.y, dragStart.y),
      x1: Math.max(q.x, dragStart.x), y1: Math.max(q.y, dragStart.y)
    };
    dragRect.style.left = (b.x0 * 100) + '%';
    dragRect.style.top = (b.y0 * 100) + '%';
    dragRect.style.width = ((b.x1 - b.x0) * 100) + '%';
    dragRect.style.height = ((b.y1 - b.y0) * 100) + '%';
  });
  wmOverlay.addEventListener('mouseup', (ev) => {
    if (!picking || !dragStart) return;
    const q = wmPointOf(ev);
    const b = {
      x0: Math.min(q.x, dragStart.x), y0: Math.min(q.y, dragStart.y),
      x1: Math.max(q.x, dragStart.x), y1: Math.max(q.y, dragStart.y)
    };
    if (b.x1 - b.x0 > 0.02 && b.y1 - b.y0 > 0.01) {
      customBox = b;
      wmSelected = ['custom'];
      wmChk.checked = true;
    }
    setPicking(false);
    refreshWm();
  });
  wmChk.addEventListener('change', refreshWm);
  refreshWm();

  const mainBtn = document.createElement('button');
  mainBtn.className = 'wbx-vs-main';
  mainBtn.type = 'button';
  mainBtn.textContent = '生成干净片段（本机处理）';
  body.appendChild(mainBtn);

  const bar = document.createElement('div');
  bar.className = 'wbx-vs-bar';
  const barFill = document.createElement('i');
  bar.appendChild(barFill);
  body.appendChild(bar);
  const status = document.createElement('div');
  status.className = 'wbx-vs-status';
  status.textContent = '设置片段起止后点「生成干净片段」。';
  body.appendChild(status);

  const resultBox = document.createElement('div');
  resultBox.style.display = 'none';
  const resultVideo = document.createElement('video');
  resultVideo.className = 'wbx-vs-video';
  resultVideo.controls = true;
  resultVideo.style.marginTop = '8px';
  const resultInfo = document.createElement('div');
  resultInfo.className = 'wbx-vs-hint';
  resultBox.appendChild(resultVideo);
  resultBox.appendChild(resultInfo);
  body.appendChild(resultBox);

  const actions = document.createElement('div');
  actions.className = 'wbx-vs-actions';
  const copyBtn = document.createElement('button');
  copyBtn.className = 'wbx-vs-mini';
  copyBtn.type = 'button';
  copyBtn.textContent = '复制成品';
  const saveBtn = document.createElement('button');
  saveBtn.className = 'wbx-vs-mini';
  saveBtn.type = 'button';
  saveBtn.textContent = '存到下载目录';
  const originBtn = document.createElement('button');
  originBtn.className = 'wbx-vs-mini';
  originBtn.type = 'button';
  originBtn.textContent = '下载原片';
  actions.appendChild(copyBtn);
  actions.appendChild(saveBtn);
  actions.appendChild(originBtn);
  body.appendChild(actions);

  const openX = document.createElement('button');
  openX.className = 'wbx-vs-open';
  openX.type = 'button';
  openX.textContent = '打开 X 发推（正文已预填）';
  body.appendChild(openX);

  const hint = document.createElement('div');
  hint.className = 'wbx-vs-hint';
  hint.textContent = '纯本机剪接与重建，不上传视频。按原片速度实时录制；自动检测对半透明 / 烧录水印可能检不出，这时点上面的「水印位置」选角落或拖框，手动框会逐帧重建。音频尽力保留（离屏无手势时可能无声）。优先 MP4，旧版 Chrome 回退 WebM；片段合计上限 90 秒。';
  body.appendChild(hint);

  let duration = 0;
  preview.addEventListener('loadedmetadata', () => {
    if (!isFinite(preview.duration) || preview.duration <= 0) return;
    duration = preview.duration;
    durLine.textContent = '原片：' + (o.source || '已解析') +
      '　时长 ' + duration.toFixed(1) + 's　（结束留空 = 到片尾）';
    const first = segRows[0];
    if (first && !first.b.value) first.b.value = String(Number(duration.toFixed(1)));
  });
  preview.addEventListener('error', () => {
    durLine.textContent = '页面里无法直接预览（CDN 限制），不影响生成：可手动填写片段秒数。';
  });

  let lastProgressKey = '';
  state.onProgress = (m) => {
    const key = (m.phase || '') + ':' + (m.percent || 0);
    if (key === lastProgressKey) return;
    lastProgressKey = key;
    barFill.style.width = Math.max(0, Math.min(100, Number(m.percent) || 0)) + '%';
    status.textContent = (m.note || m.phase || '处理中') + '　' + (m.percent || 0) + '%';
  };

  let outBlob = null;
  let outMime = 'video/mp4';
  let outExt = 'mp4';
  let busy = false;

  mainBtn.addEventListener('click', async () => {
    if (busy) return;
    const segments = segRows.map((r) => ({
      start: Math.max(0, Number(r.a.value) || 0),
      end: r.b.value === '' ? 0 : Math.max(0, Number(r.b.value) || 0)
    })).filter((s) => s.start >= 0);
    if (!segments.length) { status.textContent = '至少保留一个片段。'; return; }
    const total = segments.reduce((n, s) => n + (s.end > s.start ? s.end - s.start : (duration || 10)), 0);
    if (total > 90) status.textContent = '合计超过 90 秒，将自动截到 90 秒。';
    busy = true;
    mainBtn.disabled = true;
    mainBtn.textContent = '正在剪接 / 去水印…（请勿关闭）';
    lastProgressKey = '';
    barFill.style.width = '2%';
    status.textContent = '准备中…';
    resultBox.style.display = 'none';
    if (state.outUrl) {
      try { URL.revokeObjectURL(state.outUrl); } catch (e) {}
      state.outUrl = null;
    }
    try {
      const resp = await bgSend({
        type: 'VIDEO_EDIT',
        payload: {
          url: o.url || '', source: o.source || '',
          videoUrls: o.videoUrls || [], bid: o.bid || '',
          preferHD: !!o.preferHD, requestId: requestId,
          segments: segments, wm: wmChk.checked, wmMode: wmModeNow(),
          wmBoxes: wmBoxesNow(), mute: muteChk.checked,
          maxEdge: Number(sizeSel.value) || 720
        }
      });
      if (!resp || !resp.ok) throw new Error((resp && resp.error) || '离屏文档无响应');
      outMime = resp.mime || 'video/mp4';
      outExt = resp.ext || 'mp4';
      if (resp.data) {
        outBlob = wbxB64ToBlob(resp.data, outMime);
        state.outUrl = URL.createObjectURL(outBlob);
        resultVideo.src = state.outUrl;
        resultBox.style.display = '';
      } else {
        outBlob = null;
        resultBox.style.display = 'none';
      }
      const wm = resp.wm || {};
      const wmNote = resp.wmNote || (resp.wmEnabled ? '去水印已启用' : '未启用去水印');
      // 自动模式一个框都没命中 = 水印原样留在成品里，必须显式报警而不是报「完成」
      const wmWarn = !!(resp.wmEnabled && !wm.detected && !wm.frames);
      const bits = [
        resp.duration + 's',
        (resp.size || []).join('x'),
        outExt.toUpperCase(),
        (resp.bytes / 1024 / 1024).toFixed(1) + 'MB',
        resp.audio ? '含音频' : '无音轨'
      ];
      resultInfo.textContent = bits.join(' · ') + '；' + wmNote +
        (resp.oversize ? '；成品较大，已直接存入临时目录，请到那里拖入 X。' : '') +
        (resp.file && resp.file.filename ? ('　临时副本：' + resp.file.filename) : '');
      resultInfo.className = wmWarn ? 'wbx-vs-hint wbx-vs-wm-warn' : 'wbx-vs-hint';
      barFill.style.width = '100%';
      status.textContent = wmWarn
        ? wmNote
        : (resp.oversize
          ? '生成完成：文件较大，已存入临时目录，请拖入 X。'
          : '生成完成：可预览 / 复制 / 存到下载目录，再打开 X。');
    } catch (e) {
      status.textContent = '生成失败：' + String(e && e.message || e);
      barFill.style.width = '0%';
    } finally {
      busy = false;
      mainBtn.disabled = false;
      mainBtn.textContent = '生成干净片段（本机处理）';
    }
  });

  copyBtn.addEventListener('click', async () => {
    if (!outBlob) { showToast('请先生成干净片段。', 4000); return; }
    try {
      const reps = {}; reps[outMime] = outBlob;
      await navigator.clipboard.write([new ClipboardItem(reps)]);
      showToast('成品已复制到剪贴板，到 X 发布框按 Ctrl+V 试试。', 6000);
    } catch (e) {
      showToast('X / Chrome 不接受该视频格式的剪贴板写入，请点「存到下载目录」后拖入 X。', 8000);
    }
  });

  saveBtn.addEventListener('click', () => {
    if (!outBlob || !state.outUrl) { showToast('请先生成干净片段。', 4000); return; }
    const a = document.createElement('a');
    a.href = state.outUrl;
    a.download = 'TapePost_clean_' + Date.now() + '.' + outExt;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showToast('已保存到下载目录（' + a.download + '），拖入 X 即可。', 6000);
  });

  originBtn.addEventListener('click', async () => {
    if (busy) return;
    status.textContent = '正在取原片…';
    try {
      const r = await bgSend({
        type: 'VIDEO_ORIGIN',
        payload: {
          url: o.url || '', source: o.source || '',
          videoUrls: o.videoUrls || [], bid: o.bid || '', preferHD: !!o.preferHD
        }
      });
      status.textContent = (r && r.ok)
        ? ('原片已存入临时目录：' + (r.filename || 'TapePost_tmp/') + '，到期自动清理。')
        : ('原片下载失败：' + String((r && r.error) || '未知原因'));
    } catch (e) {
      status.textContent = '原片下载失败：' + String(e && e.message || e);
    }
  });

  openX.addEventListener('click', () => {
    // 1.5.18：以用户当前看到的文本框内容为准，改完立刻生效
    const cur = String((capInput && capInput.value) || '');
    const url = capInput
      ? 'https://' + (settings.xDomain || 'x.com') +
        '/intent/tweet?text=' + encodeURIComponent(cur)
      : o.xUrl;
    const w = window.open(url, '_blank');
    if (w) growthPing('post', cur || url); // 1.5.26：视频工作台打开发推
    if (!w && cur && navigator.clipboard && navigator.clipboard.writeText) {
      try { navigator.clipboard.writeText(cur).catch(() => {}); } catch (e) {}
      showToast('X 弹窗被拦截，正文已复制到剪贴板，请手动打开 X 粘贴。', 7000);
    } else {
      showToast('X 已打开，正文已预填；把成品拖入发布框或按 Ctrl+V。', 6000);
    }
  });

  state.onKey = (e) => {
    if (e && e.key === 'Escape') {
      try { e.preventDefault(); e.stopPropagation(); } catch (e2) {}
      wbxCloseVideoStudio();
    }
  };
  try { document.addEventListener('keydown', state.onKey, true); } catch (e) {}
  document.body.appendChild(panel);
  // 监听器注册完再赋 src，避免 loadedmetadata 在注册前就触发导致时长读不到
  if (o.url) { try { preview.src = o.url; } catch (e) {} }
}

/* 离屏文档 → background 转发的导出进度；按 requestId 只喂给当前工作台 */
try {
  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg) return false;
    // 1.5.41：多站视频下载面板把本机 daemon 的文件送进现有工作台。
    // fileUrl 指向 127.0.0.1 的只读 /file（远端页面直连会被混合内容拦截），
    // 由离屏文档取流；这里只传引用与文案，不读文件、不改页面 DOM 结构。
    if (msg.type === 'VDL_OPEN_STUDIO') {
      const p = msg.payload || {};
      const urls = Array.isArray(p.videoUrls) ? p.videoUrls.filter((u) => /^http:\/\/127\.0\.0\.1:\d+\/file\?name=/.test(String(u))) : [];
      if (!urls.length) return false;
      try {
        showVideoStudio({
          url: urls[0], source: '本机下载', text: String(p.text || ''),
          videoUrls: urls, bid: '', preferHD: false,
          daemonFile: true
        });
      } catch (e) {}
      return false;
    }
    if (msg.type !== 'VIDEO_PROGRESS_UI' || !wbxVideoStudio) return false;
    const s = wbxVideoStudio;
    if (msg.requestId && s.requestId && msg.requestId !== s.requestId) return false;
    if (s.onProgress) { try { s.onProgress(msg); } catch (e) {} }
    return false;
  });
} catch (e) {}

// ---------- 初始化 ----------
function init() {
  // 未适配的站点不注入任何按钮；已适配但在设置里被关掉也不注入
  if (!SITE) return;
  migrateGrokMode141();   // 一次性把老设置 grokMode="page" 升级为 auto（刷新页面即生效）
  migrateCopyOnly151();   // 1.5.51：一次性把老设置 promoCopyOnly=false 翻成默认只复制
  injectStyle();
  loadSettings().then(() => {
    if (settings.enabledSites && settings.enabledSites[SITE.id] === false) return;
    scanAndInject();
    let timer = null;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(scanAndInject, 400);
    };
    const obs = new MutationObserver(debounced);
    obs.observe(document.body, { childList: true, subtree: true });
    // 滚动时立即校验卡片指纹：DOM 复用后按钮要跟着换到新内容上
    let scrollTimer = null;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(scanAndInject, 150);
    };
    try { window.addEventListener('scroll', onScroll, { passive: true }); } catch (e) {}
    // 微博首页常是内部 div 滚动（window 收不到 scroll），capture 才能捕获
    try { document.addEventListener('scroll', onScroll, { passive: true, capture: true }); } catch (e) {}
    /* 1.5.4：根层固定条用视口坐标定位，滚动 / 缩放时立即跟随（不进 debounce，
     * 否则 150ms 内会看到入口漂在旧位置）。只改 style，不写入卡片 DOM。 */
    try { window.addEventListener('scroll', updateVideoBars, { passive: true, capture: true }); } catch (e) {}
    try { document.addEventListener('scroll', updateVideoBars, { passive: true, capture: true }); } catch (e) {}
    try { window.addEventListener('resize', updateVideoBars, { passive: true }); } catch (e) {}
    setInterval(scanAndInject, 2500);
  }).catch(() => {});  // 1.5.35：初始化链不留未处理 rejection
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

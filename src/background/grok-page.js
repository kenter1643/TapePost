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

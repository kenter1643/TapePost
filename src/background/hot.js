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

  function createAccount(owner, prefix) {
  const K_HOT = prefix + 'tapeHotStateV1';
  const HOT_ALARM = prefix + 'tapeHotScan';
  let hotChain = Promise.resolve();
  let lastIngestWrite = 0;
  let manualScanUntil = 0;   // 「立即检索」后 30 秒内允许补采，关闭定时时也尊重用户主动操作

  function hotSerial(fn) {
    const next = hotChain.then(fn, fn);
    hotChain = next.catch(function () {});
    return next;
  }
  async function hotState() {
    const r = await readLocal([K_HOT]);
    return HotCore.normalizeState(r[K_HOT], Date.now());
  }
  async function saveHot(s) {
    s.updatedAt = Date.now();
    await writeLocal({ [K_HOT]: s });
    return HotCore.summary(s, Date.now());
  }
  function hotNotify(txt) {
    try {
      chrome.notifications.create(prefix + 'tapehot-' + Date.now(), {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: (owner ? "@"+owner+" · " : "") + txt.title, message: txt.message, contextMessage: txt.contextMessage, priority: 0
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
    let scanned = 0, trends = 0, alive = 0;
    for (const t of tabs.slice(0, 4)) {
      if (!t || typeof t.id !== 'number') continue;
      try {
        const r = await new Promise(function (resolve) {
          try {
            chrome.tabs.sendMessage(t.id, { type: 'HOT_SCAN', account: owner }, function (resp) {
              void (chrome.runtime && chrome.runtime.lastError);
              resolve(resp || null);
            });
          } catch (e) { resolve(null); }
          setTimeout(function () { resolve(null); }, 3000);
        });
        if (r && r.ok) { alive++; scanned += Number(r.scanned) || 0; trends += Number(r.trends) || 0; }
      } catch (e) {}
    }
    const s = await hotState();
    s.lastScanAt = Date.now();
    await writeLocal({ [K_HOT]: s });
    return { tabs: alive, scanned: scanned, trends: trends, noTab: tabs.length === 0, lastScanAt: s.lastScanAt };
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
  ensureHotAlarm().catch(() => {});
  function tick() {
      hotSerial(async function () {
        const s = await hotState();
        if (!s.config.enabled) return;
        const r = await scanTabs();
        if (s.config.notify && r.scanned > 0) {
          const sum = HotCore.summary(s, Date.now());
          hotNotify(HotCore.notifyText(sum, sum.top && sum.top[0]));
        }
      }).catch(function () {});
  }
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
  function handle(msg, sendResponse) {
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
          await writeLocal({ [K_HOT]: r.state });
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
        await writeLocal({ [K_HOT]: r.state });
        sendResponse({ ok: true, added: r.added, snapshots: r.total,
          trends: HotCore.trendsOf(r.state, Date.now(), { limit: 30 }),
          summary: HotCore.summary(r.state, Date.now()) });
      } else if (t === 'HOT_RADAR') {
        // 1.5.59：爆款雷达读取本机趋势榜 + 关联帖子（只读，不发请求）
        const s = await hotState();
        const data = HotCore.radar(s, Date.now(), {
          trendLimit: msg.trendLimit || 8, postLimit: msg.postLimit || 3
        });
        sendResponse(Object.assign({ ok: true }, data));
      } else if (t === 'HOT_SCAN') {
        manualScanUntil = Date.now() + 30000;
        const r = await scanTabs();
        const s = await hotState();
        sendResponse({ ok: true, tabs: r.tabs, scanned: r.scanned, trends: r.trends, noTab: r.noTab,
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
  }
  return {handle, tick};
  }
  const resolve = creatorRegistry(createAccount, ['tapeHotScan'], 'hot', 'tapehot-');
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^HOT_/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    resolve(msg, sender).then(instance => instance.handle(msg, sendResponse))
      .catch(error => sendResponse({ok:false, error:error.message}));
    return true;
  });
})();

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
    await TapeTasks.store({ [K_HOT]: s });
    return HotCore.summary(s, Date.now());
  }
  function hotNotify(txt) {
    return chrome.notifications.create(prefix + 'tapehot-' + Date.now(), {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: (owner ? "@"+owner+" · " : "") + txt.title, message: txt.message, contextMessage: txt.contextMessage, priority: 0
    });
  }

  // Old tabs can lose their message receiver after an extension reload. Read only
  // the already-rendered main frame, without reloading X or starting another watcher.
  async function recover(tabId) {
    if (!owner) return {reason:'unassigned'};
    if (!chrome.scripting?.executeScript) return {reason:'blocked'};
    const target = {tabId,frameIds:[0]};
    await chrome.scripting.executeScript({target,files:['hot-core.js','hot-reader.js']});
    const [frame] = await chrome.scripting.executeScript({
      target,args:[owner],func:account=>{
        if (!['x.com','twitter.com','www.x.com','www.twitter.com'].includes(location.hostname)) return {reason:'other'};
        const reader = globalThis.TapeHotReader(account);
        if (reader.reason) return {reason:reader.reason};
        return {ok:true,items:reader.scanDom(),topics:reader.scanTrends()};
      }
    });
    return frame?.result || {reason:'blocked'};
  }
  async function readTab(tab) {
    let timer;
    try {
      const request = new Promise(resolve=>{
        try {
          chrome.tabs.sendMessage(tab.id,{type:'HOT_SCAN',account:owner},response=>{
            void chrome.runtime.lastError;
            resolve(response);
          });
        } catch { resolve(null); }
      }).then(response=>response?.ok ? response : recover(tab.id));
      return await Promise.race([request,new Promise(resolve=>{
        timer = setTimeout(()=>resolve({reason:'timeout'}),3000);
      })]);
    } catch { return {reason:'blocked'}; }
    finally { clearTimeout(timer); }
  }
  async function scanTabs() {
    const open = await chrome.tabs.query({url:['https://x.com/*','https://twitter.com/*',
      'https://www.x.com/*','https://www.twitter.com/*']});
    const tabs = open.filter(t=>Number.isInteger(t.id) && !t.discarded && !t.frozen)
      .sort((a,b)=>Number(!!b.active)-Number(!!a.active) || (b.lastAccessed||0)-(a.lastAccessed||0));
    const reasons = new Set();
    let scanned=0, trends=0, alive=0, recovered=0;
    let s = await hotState();
    // Limit successful scans, not candidate tabs. Stop before the worker's event timeout.
    const deadline = Date.now()+15000;
    for (let i=0;i<tabs.length && alive<4;) {
      if (Date.now()>=deadline) { reasons.add('timeout'); break; }
      const batch = tabs.slice(i,i+4-alive);
      i+=batch.length;
      for (const r of await Promise.all(batch.map(readTab))) {
        if (!r.ok) { reasons.add(r.reason); continue; }
        alive++;
        if (Array.isArray(r.items) && Array.isArray(r.topics)) {
          recovered++;
          s = HotCore.ingest(s,r.items,Date.now()).state;
          if (r.topics.length) s = HotCore.ingestTrends(s,r.topics,Date.now()).state;
          scanned+=r.items.length;
          trends+=r.topics.length;
        } else {
          scanned+=Number(r.scanned)||0;
          trends+=Number(r.trends)||0;
        }
      }
    }
    let status='ok',text='';
    if (alive) {
      s.lastScanAt=Date.now();
      await TapeTasks.store({[K_HOT]:s});
      text=(recovered?'已恢复只读扫描 · ':'')+'扫描 '+alive+' 个标签页 · '+scanned+' 条帖子 · '+trends+' 个趋势';
    } else {
      status='skip';
      if (!open.length) text='没有打开的 X 标签页';
      else if (!tabs.length) text='X 页面已休眠，请切换到该标签页';
      else if (reasons.has('timeout')) {status='warn';text='X 页面响应超时，请稍后重试';}
      else if (reasons.has('blocked')) {status='warn';text='无法读取 X 页面，请检查扩展的站点访问权限';}
      else if (reasons.has('unknown')) text='尚未识别登录账号，请打开已登录的 X 首页';
      else if (reasons.has('unassigned')) text='请选择具体 X 账号，本机未分配记录不跨账号采集';
      else text='当前没有 @'+owner+' 的 X 页面，已保留原榜单';
    }
    return {tabs:alive,scanned,trends,noTab:!open.length,lastScanAt:s.lastScanAt,status,text};
  }
  const ensureHotAlarm = () => TapeTasks.schedule(HOT_ALARM);
  TapeTasks.add(HOT_ALARM,{
    options:[15,30,60,120],
    async read() {
      const {config} = await hotState();
      return {enabled:config.enabled,minutes:config.intervalMinutes};
    },
    save: ({enabled,minutes}) => hotSerial(async()=>{
      const s = await hotState();
      s.config = HotCore.normalizeConfig({...s.config,enabled,intervalMinutes:minutes});
      if (!enabled) manualScanUntil = 0;
      await saveHot(s);
    }),
    execute: source => hotSerial(async()=>{
      const s = await hotState();
      if (source === '手动') manualScanUntil = Date.now()+30000;
      else if (!s.config.enabled) return {status:'skip',text:'已暂停'};
      const r = await scanTabs();
      if (!r.tabs) return {status:r.status,text:r.text};
      if (source !== '手动' && s.config.notify && r.scanned > 0) {
        const sum = HotCore.summary(await hotState(),Date.now());
        await hotNotify(HotCore.notifyText(sum,sum.top && sum.top[0]));
      }
      return {text:r.text};
    })
  });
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
          lastScanAt: r.lastScanAt, reason:r.text, summary: HotCore.summary(s, Date.now()) });
      } else if (t === 'HOT_CONFIG') {
        const s = await hotState();
        s.config = HotCore.normalizeConfig(Object.assign({}, s.config, msg.config || {}));
        if (s.config.enabled === false) manualScanUntil = 0;   // 关掉定时即撤销之前的手动补采窗口
        const summary = await saveHot(s);
        await ensureHotAlarm();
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
        await ensureHotAlarm();
        sendResponse({ ok: true, summary: await saveHot(s) });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    }).catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
  }
  return {handle};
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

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
  let refreshError;

  function syncGet(key) {
    return new Promise(function (resolve) {
      try { chrome.storage.sync.get(key, function (o) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23：杜绝未检查的 lastError
        resolve(o && o[key] != null ? o[key] : null);
      }); }
      catch (e) { resolve(null); }
    });
  }
  async function localGet(key, fallback) {
    const values = await readLocal(key);
    return values[key] ?? fallback;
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
      await TapeTasks.store(out);
      var cfg = await readSettings();
      var state = await localGet(STATE_KEY, {});
      var ev = TapePrice.evaluateAlerts(snap, cfg, state, Date.now());
      var st = {}; st[STATE_KEY] = ev.state;
      await TapeTasks.store(st);
      if (ev.alerts.length) await fire(ev.alerts, cfg);
      return snap;
    })().catch(function (e) {
      console.log('[bg][price] 刷新失败: ' + String(e && e.message || e));
      refreshError = e;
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
      await writeLocal(lm);
      if (cfg.notify !== false && chrome.notifications && chrome.notifications.create) {
        try {
          await chrome.notifications.create(id, {
            type: 'basic', iconUrl: 'icons/icon128.png',
            title: a.title, message: a.message,
            contextMessage: '点击打开 Firsto 交易所 · TapeOut 涨粉神器',
            priority: 2
          });
        } catch (e) { if (cfg.toast !== false) broadcast(a); throw e; }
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

  TapeTasks.add(ALARM,{
    options:[1,5,15,30],
    async read() {
      return {enabled:(await TapeTasks.settings(ALARM)).enabled !== false,minutes:(await readSettings()).pollMinutes};
    },
    async save({enabled,minutes}) {
      const current = await chrome.storage.sync.get(SET_KEY);
      if (current[SET_KEY]?.pollMinutes !== minutes) {
        await chrome.storage.sync.set({[SET_KEY]:{...current[SET_KEY],pollMinutes:minutes}});
      }
      await TapeTasks.periodic(ALARM,minutes,enabled);
    },
    async execute() {
      const snap = await refresh();
      if (!snap) throw refreshError || Error('刷新失败，请检查网络或本地存储');
      const items = Object.entries(snap.items).filter(([key])=>key !== 'up');
      const count = items.filter(([,v])=>!v.stale && v.value != null).length;
      if (!count) throw Error('未取得最新行情，请检查网络或行情接口');
      return {status:count === items.length ? 'ok' : 'warn',text:'已更新 '+count+' / '+items.length+' 项行情'};
    }
  });
  const ensureAlarm = () => TapeTasks.schedule(ALARM);
  chrome.storage.onChanged?.addListener((changes,area)=>{
    if (area === 'sync' && changes[SET_KEY]) ensureAlarm().catch(()=>{});
  });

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
        var base = (age < 120000 || (await TapeTasks.settings(ALARM)).enabled === false) ? cached : await refresh();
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
          await writeLocal(ups);
        }
        sendResponse({ ok: true });
      } else if (msg.type === 'PRICE_SETTINGS') {
        // 阈值改过就清空状态机：新阈值应立即生效，不能被旧状态压住
        var clr = {}; clr[STATE_KEY] = {};
        await writeLocal(clr);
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

  chrome.runtime.onInstalled.addListener(function () { ensureAlarm().catch(()=>{}); TapeTasks.fire(ALARM,'启动'); });
  chrome.runtime.onStartup.addListener(function () { ensureAlarm().catch(()=>{}); TapeTasks.fire(ALARM,'启动'); });
})();

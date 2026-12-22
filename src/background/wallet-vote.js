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

  function sremove(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.remove(keys, function () { void (chrome.runtime && chrome.runtime.lastError); resolve(true); }); }
      catch (e) { resolve(false); }
    });
  }
  async function secrets() {
    const o = await readLocal([K_KEY, K_SALT]);
    const key = o[K_KEY] || Wallet.newKey(CRYPTO);
    const salt = o[K_SALT] || Wallet.newSalt(CRYPTO);
    if (!o[K_KEY] || !o[K_SALT]) await writeLocal({ [K_KEY]: key, [K_SALT]: salt });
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
    await writeLocal({ [K_BIND]: payload });
  }
  async function readBinding() {
    const o = await readLocal([K_BIND, K_KEY]);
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
    const cached = publicAssets((await readLocal([K_ASSETS]))[K_ASSETS]);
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
    const snap = (await readLocal(['tapePriceSnapshot']))['tapePriceSnapshot'];
    const priceUsd = snap && snap.items && snap.items.bem ? snap.items.bem.value : null;
    try {
      const a = await Promise.race([
        TapeOutAPI.fetchAssets(fetch, binding.address, { priceUsd: priceUsd }),
        new Promise(function (r) { setTimeout(function () { r(null); }, 13000); })
      ]);
      if (!a || !a.ok) return { assets: cached || null, error: (a && a.error) || '资产接口超时' };
      const clean = publicAssets(a);
      await writeLocal({ [K_ASSETS]: clean });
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
    const raw = (await readLocal([K_VOTE]))[K_VOTE];
    const s = Object.assign(blankVote(), Vote.isObj(raw) ? raw : {});
    s.config = Vote.normalizeConfig(s.config);
    if (!Vote.isObj(s.days)) s.days = {};
    if (!Vote.isObj(s.localAdd)) s.localAdd = {};
    if (!Vote.isObj(s.history)) s.history = {};
    if (!Vote.isObj(s.supporters)) s.supporters = {};
    if (!Array.isArray(s.pending)) s.pending = [];
    const p = (await readLocal([K_PROFILE]))[K_PROFILE];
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
    await writeLocal({ [K_VOTE]: s });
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
  async function reminderState() {
    const raw = (await readLocal([K_VOTE]))[K_VOTE] || {};
    return {...raw,history:raw.history || {},config:Vote.normalizeConfig(raw.config)};
  }
  async function maybeRemind() {
    const s = await reminderState();
    const cfg = s.config;
    const day = Vote.dayKey();
    if (!Vote.needsCheckin(s.history, day)) return {text:'今日已打卡'};
    if (cfg.reminderLastDay === day) return {text:'今日已提醒'};
    /* 闹钟每 30 分钟醒一次，用「已到或已过设定小时」而不是等于：
     * 用户安装时刻未必整点，等于判断可能永远碰不上 20 点整。 */
    if (Vote.beijingHour() < cfg.reminderHour) return {text:'尚未到提醒时间'};
    await chrome.notifications.create('bemvote-' + day, {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: 'TapePost · $BEM 信仰者今天还没打卡',
        message: '连接钱包后为 $BEM 打卡：昵称、头像与一句随机激励话语会记入全网账本，按天累计。',
        contextMessage: '点击查看全网账本 · TapeOut 涨粉神器', priority: 1
      });
    const latest = await reminderState();
    latest.config.reminderLastDay = day;
    await TapeTasks.store({[K_VOTE]:latest});
    return {text:'已发送打卡提醒'};
  }
  TapeTasks.add(VOTE_ALARM,{
    options:[5,15,30,60],
    async read() {
      const {config} = await reminderState();
      const cfg = await TapeTasks.settings(VOTE_ALARM);
      return {enabled:config.reminderEnabled,hour:config.reminderHour,minutes:cfg.minutes || 30};
    },
    async save({enabled,minutes,hour}) {
      if (!Number.isInteger(hour) || hour<0 || hour>23) throw Error('提醒小时须在 0 到 23 之间');
      const st = await reminderState();
      st.config = Vote.normalizeConfig({...st.config,reminderEnabled:enabled,reminderHour:hour});
      await TapeTasks.store({[K_VOTE]:st});
      await TapeTasks.periodic(VOTE_ALARM,minutes,enabled);
    },
    execute: maybeRemind
  });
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
  const ensureVoteAlarm = () => TapeTasks.schedule(VOTE_ALARM).catch(()=>{});
  chrome.runtime.onInstalled.addListener(ensureVoteAlarm);
  chrome.runtime.onStartup.addListener(ensureVoteAlarm);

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
        await writeLocal({ [K_VOTE]: st });
        await TapeTasks.schedule(VOTE_ALARM);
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
        await writeLocal({ [K_PROFILE]: profile, [K_VOTE]: st });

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
            await writeLocal({ [K_VOTE]: st });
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
        await writeLocal({ [K_PROFILE]: profile });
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
        await writeLocal({ [K_VOTE]: st });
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

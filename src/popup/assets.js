/* =====================================================================
 * 1.5.5：钱包 / TapeOut API 资产 / BEM 信仰者投票
 * popup 只做展示与按钮，抓取、加密、缓存、提醒全在后台，
 * 钱包地址明文不进入 popup（只回传遮罩后的 0x1234…abcd）。
 * ===================================================================== */
const wbxEl = (id) => document.getElementById(id);
const wbxText = (id, v) => { const e = wbxEl(id); if (e) e.textContent = v; };
const wbxVal = (id) => { const e = wbxEl(id); return e ? String(e.value || '').trim() : ''; };
const voteApi = (typeof Vote !== 'undefined') ? Vote : null;
const assetsApi = (typeof TapeOutAPI !== 'undefined') ? TapeOutAPI : null;
let voteSummary = null;
let walletProviders = [];

function wbxStatus(id, msg, bad) {
  const e = wbxEl(id);
  if (!e) return;
  e.textContent = msg || '';
  e.className = (id === 'walletStatus' ? 'wallet-status' : 'vote-status') + (bad ? ' err' : '');
}

/* ---------- 投票（1.5.6 钱包门槛 + 名片；1.5.7 名片随时可改可存并同步上墙） ---------- */
let currentAvatarId = 'a01';
let currentPostUrl = '';

function renderAvatarChip(id) {
  const a = (typeof BemAvatars !== 'undefined')
    ? BemAvatars.get(id) : { id: 'a01', e: '🦊', c: '#ffe3d2' };
  currentAvatarId = a.id;
  const chip = wbxEl('voteAvatarChip');
  if (chip) { chip.textContent = a.e; chip.style.background = a.c; }
  const grid = wbxEl('voteAvatarGrid');
  if (grid) Array.prototype.forEach.call(grid.children, (c) => {
    c.className = (c.dataset && c.dataset.avatar === a.id) ? 'on' : '';
  });
}
function buildAvatarGrid() {
  const grid = wbxEl('voteAvatarGrid');
  if (!grid || typeof BemAvatars === 'undefined') return;
  grid.textContent = '';
  BemAvatars.all().forEach((a) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = a.e;
    b.title = '头像 ' + a.id;
    b.dataset.avatar = a.id;
    b.style.background = a.c;
    b.addEventListener('click', () => { renderAvatarChip(a.id); saveProfile(); });
    grid.appendChild(b);
  });
}
function renderQuote(sum) {
  const box = wbxEl('voteQuoteBox');
  if (!box) return;
  const show = !!(sum.quote && sum.myStance === 'support');
  box.hidden = !show;
  currentPostUrl = show ? (sum.postUrl || '') : '';
  if (show) wbxText('voteQuoteText', '「' + sum.quote + '」');
}
function renderVote(sum) {
  if (!voteApi || !sum) return;
  voteSummary = sum;
  const src = wbxEl('voteSource');
  if (src) { src.textContent = sum.source === 'network' ? '全网' : '本机'; src.className = sum.source === 'network' ? '' : 'local'; }
  const remind = wbxEl('voteRemind');
  if (remind) {
    remind.className = 'vote-remind' + (sum.checkedIn ? ' done' : '');
    remind.textContent = sum.checkedIn
      ? '今日已打卡 ✓ 明天记得再来为 BEM 站台'
      : '今天还没打卡 · 点一下为 BEM 站台';
  }
  // 钱包是打卡前置条件，由后台判定；未连接时按钮禁用并给出引导
  const gate = wbxEl('voteGate');
  if (gate) gate.hidden = !!sum.walletBound;
  const sBtn = wbxEl('voteSupport'), wBtn = wbxEl('voteWatch');
  if (sBtn) { sBtn.className = sum.myStance === 'support' ? 'active' : ''; sBtn.disabled = !sum.walletBound; }
  if (wBtn) { wBtn.className = sum.myStance === 'watch' ? 'active' : ''; wBtn.disabled = !sum.walletBound; }
  // 名片
  const prof = sum.profile || { name: '', avatar: 'a01' };
  const nameEl = wbxEl('voteName');
  if (nameEl && document.activeElement !== nameEl) nameEl.value = prof.name || '';
  renderAvatarChip(prof.avatar);
  renderQuote(sum);
  wbxText('voteTodaySupport', sum.todayCount.support);
  wbxText('voteTotalVotes', sum.total.total);
  wbxText('voteStreak', sum.streak);

  const trend = wbxEl('voteTrend');
  if (trend) {
    trend.textContent = '';
    const max = Math.max(1, ...sum.trend.map((d) => d.total));
    sum.trend.forEach((d) => {
      const bar = document.createElement('i');
      const fill = document.createElement('u');
      fill.style.height = Math.max(2, Math.round(d.total / max * 24)) + 'px';
      bar.appendChild(fill);
      bar.title = d.day + '：支持 ' + d.support + ' · 观望 ' + d.watch;
      trend.appendChild(bar);
    });
  }
  const wallN = Array.isArray(sum.supporters) ? sum.supporters.length : 0;
  wbxStatus('voteStatus',
    (sum.source === 'network' ? '全网账本已同步' : '当前为本机账本（未联到全网账本）') +
    (sum.pending ? ' · 待补投 ' + sum.pending + ' 票' : '') +
    (wallN ? ' · 今日 ' + wallN + ' 位信仰者上墙' : '') +
    ' · 北京时间按天累计');
  const foot = wbxEl('bemFoot');
  if (foot) foot.textContent = '🔥 今日 ' + sum.todayCount.support + ' 票支持 · 连续 ' + sum.streak +
    ' 天 · ' + (sum.source === 'network' ? '全网' : '本机');
  const cfg = sum.config || voteApi.normalizeConfig(null);
  const baseEl = wbxEl('voteLedgerBase');
  if (baseEl && document.activeElement !== baseEl) baseEl.value = cfg.ledgerBase;
  const en = wbxEl('voteReminderEnabled'); if (en) en.checked = cfg.reminderEnabled;
  const hr = wbxEl('voteReminderHour'); if (hr) hr.value = String(cfg.reminderHour);
}

/* 1.5.7：名片随时可改可存。
 * 保存后必须 renderVote 回显（后台会清洗昵称、补全默认名），并刷新「发布到 X」的预填文案；
 * 当天已投支持票时，后台 VOTE_PROFILE 会顺带把新名片同步到公开信仰者墙。 */
let profileSaveTimer = 0;
let lastSavedProfile = '';
function markProfileHint(msg, kind) {
  const h = wbxEl('voteProfileHint');
  if (!h) return;
  h.textContent = msg || '';
  h.className = 'vote-profile-hint' + (kind ? ' ' + kind : '');
}
function saveProfile(opts) {
  const o = opts || {};
  clearTimeout(profileSaveTimer);
  const name = wbxVal('voteName'), avatar = currentAvatarId;
  const sig = name + '|' + avatar;
  if (o.auto && sig === lastSavedProfile) return;   // debounce 与 change 不重复提交
  lastSavedProfile = sig;
  if (!o.auto) markProfileHint('正在保存名片…', '');
  sendBg({ type: 'VOTE_PROFILE', name: name, avatar: avatar }, (r, err) => {
    if (err || !r || !r.ok) {
      lastSavedProfile = '';   // 允许重试
      markProfileHint('保存失败：' + String((r && r.error) || (err && err.message) || '后台无响应'), 'dirty');
      wbxStatus('voteStatus', '名片保存失败，请重试。', true);
      return;
    }
    renderVote(r.summary);      // 回显规范化后的名片 + 刷新发 X 文案
    const p = (r.summary && r.summary.profile) || { name: '', avatar: 'a01' };
    lastSavedProfile = p.name + '|' + p.avatar;
    if (r.wallUpdated) {
      markProfileHint('已保存 ✓ 今日信仰者墙上的名字与头像已同步更新', 'ok');
      wbxStatus('voteStatus', '名片已保存并同步到全网信仰者墙 ✓');
    } else if (r.wallPending) {
      markProfileHint('已存本机 ✓ 联网后自动同步到今日信仰者墙', 'ok');
      wbxStatus('voteStatus', '名片已存本机 ✓ 待联网补投到全网账本');
    } else {
      markProfileHint('已保存 ✓ ' + (r.summary && r.summary.myStance === 'support'
        ? '今日名片无需重复更新' : '下次打卡时生效（今天还没投支持票）'), 'ok');
      wbxStatus('voteStatus', '名片已保存 ✓ ' + (r.summary && r.summary.myStance === 'support'
        ? '今日已上墙' : '下次打卡生效'));
    }
  });
}
function loadVote() {
  sendBg({ type: 'VOTE_STATE' }, (r, err) => {
    if (err || !r || !r.ok) { wbxStatus('voteStatus', '账本读取失败，请重新加载扩展。', true); return; }
    renderVote(r.summary);
    const p = (r.summary && r.summary.profile) || { name: '', avatar: 'a01' };
    lastSavedProfile = p.name + '|' + p.avatar;
  });
}

function castVote(stance, quote) {
  const payload = { type: 'VOTE_CAST', stance: stance,
    name: wbxVal('voteName'), avatar: currentAvatarId };
  if (quote) payload.quote = quote;
  wbxStatus('voteStatus', '正在记票…');
  sendBg(payload, (r, err) => {
    if (err || !r || !r.ok) { wbxStatus('voteStatus', '记票失败：' + String((r && r.error) || (err && err.message) || '后台无响应'), true); return; }
    renderVote(r.summary);
    wbxStatus('voteStatus', r.summary.source === 'network'
      ? '已记入全网账本 ✓ 名片与激励话语已上墙，明天记得回来打卡'
      : '已记入本机账本 ✓ 联网后会自动连同名片补投到全网');
  });
}

function saveVoteConfig() {
  const cfg = {
    ledgerBase: wbxVal('voteLedgerBase'),
    reminderEnabled: !!(wbxEl('voteReminderEnabled') || {}).checked,
    reminderHour: Number(wbxVal('voteReminderHour') || 20)
  };
  wbxStatus('voteStatus', '保存中…');
  sendBg({ type: 'VOTE_CONFIG', config: cfg }, (r, err) => {
    if (err || !r || !r.ok) { wbxStatus('voteStatus', '保存失败：' + String((r && r.error) || '后台无响应'), true); return; }
    renderVote(r.summary);
    wbxStatus('voteStatus', '已保存 ✓ 正在重新同步账本…');
    setTimeout(() => sendBg({ type: 'VOTE_SYNC' }, (s) => { if (s && s.ok) renderVote(s.summary); }), 200);
  });
}

/* ---------- 钱包 + 资产 ---------- */
function fmtAsset(v, digits) {
  if (v == null || !isFinite(Number(v))) return '—';
  return assetsApi ? assetsApi.compact(v) : String(v);
}
const XL_IDS = ['xlMiners', 'xlActive', 'xlDaily', 'xlFab', 'xlPending', 'xlOkb'];

/* 1.5.8：X Layer / FabX PoD 分组。BSC 与 X Layer 各自独立，任一条链失败不影响另一条。 */
function renderXLayer(x) {
  if (!x || !x.ok) {
    XL_IDS.forEach((id) => wbxText(id, '—'));
    wbxText('xlayerState', '链 196 · 未读取');
    wbxText('xlayerSub', '点「↻ 读资产」拉取 X Layer：FAB 余额 / 电路矿机 / 待领 / OKB' +
      (x && x.errors && x.errors.length ? ' · ' + x.errors[0] : ''));
    return;
  }
  wbxText('xlMiners', x.miners == null ? '—' : assetsApi.fmt(x.miners, 0));
  wbxText('xlActive', x.activeMiners == null ? '—' : assetsApi.fmt(x.activeMiners, 0));
  wbxText('xlDaily', fmtAsset(x.daily));
  wbxText('xlFab', fmtAsset(x.balance));
  wbxText('xlPending', fmtAsset(x.pending));
  wbxText('xlOkb', x.okb == null ? '—' : assetsApi.fmt(x.okb, 4));
  const bits = ['FabX PoD API v1', 'X Layer RPC 链 ' + (x.chainId || 196)];
  if (x.verifiedWeight != null) {
    let w = '已验证算力 ' + assetsApi.compact(x.verifiedWeight);
    if (x.network && x.network.totalVerifWeight) {
      w += '（全网 ' + (100 * x.verifiedWeight / x.network.totalVerifWeight).toFixed(2) + '%）';
    }
    bits.push(w);
  }
  if (x.boost != null) bits.push('加成 ' + (x.boost / 10000).toFixed(2) + '×');
  if (x.registeredMiners != null && x.miners != null && x.registeredMiners !== x.miners) {
    bits.push('登记挖矿 ' + x.registeredMiners + ' 台');
  }
  if (x.block) bits.push('区块 #' + x.block);
  bits.push('日产按当前全网权重估算，仅供参考');
  if (x.errors && x.errors.length) bits.push('部分接口未响应：' + x.errors.length + ' 项');
  const src = [x.sources && x.sources.fabx ? 'FabX' : '', x.sources && x.sources.rpc ? 'RPC' : ''].filter(Boolean).join(' + ');
  wbxText('xlayerState', '链 ' + (x.chainId || 196) + ' · ' + (src || '部分数据'));
  wbxText('xlayerSub', bits.join(' · '));
}

function renderAssets(a) {
  if (!a) {
    ['assetMiners', 'assetDaily', 'assetBem', 'assetClaimed', 'assetBnb', 'assetValue']
      .forEach((id) => wbxText(id, '—'));
    wbxText('bscChainState', '链 56');
    wbxText('walletSub', '连接钱包后自动读取 BSC：矿机 / 预估日产 / 持仓 / 已领取 / BNB / 市值');
    renderXLayer(null);
    return;
  }
  const c = a.circuits || {}, bem = a.bem || {}, bnb = a.bnb || {}, tr = a.transistors || {};
  wbxText('assetMiners', c.count == null ? '—' : assetsApi.fmt(c.count, 0));
  wbxText('assetDaily', fmtAsset(bem.daily));
  wbxText('assetBem', fmtAsset(bem.balance));
  wbxText('assetClaimed', fmtAsset(bem.claimedTotal));
  wbxText('assetBnb', bnb.balance == null ? '—' : assetsApi.fmt(bnb.balance, 4));
  wbxText('assetValue', fmtAsset(c.marketValueBnb));
  const v = a.versions || {};
  const bits = ['BSC · TapeOut API v1', 'TapeAPI ' + (v.tapeapi || '3.0.0')];
  if (v.chainSigned) bits.push('链上签名读取（未本机验签）');
  if (tr.nand != null || tr.latch != null) {
    bits.push('NAND ' + assetsApi.fmt(tr.nand, 0) + ' / LATCH ' + assetsApi.fmt(tr.latch, 0));
  }
  if (bem.balanceUsd != null) bits.push('持仓约 $' + assetsApi.fmt(bem.balanceUsd, 2));
  const bscErr = (a.errors || []).filter((e) => !/^xlayer/i.test(String(e))).length;
  if (bscErr) bits.push('部分接口未响应：' + bscErr + ' 项');
  wbxText('walletSub', bits.join(' · '));
  renderXLayer(a.xlayer);
}

function renderWallet(r) {
  if (!r || !r.ok) return;
  const st = wbxEl('walletState');
  if (st) { st.textContent = r.bound ? '已连接（只读）' : '未连接'; st.className = r.bound ? 'on' : ''; }
  wbxText('walletAddr', r.bound
    ? r.mask + (r.providerName ? ' · ' + r.providerName : '') + (r.chainId ? ' · 链 ' + r.chainId : '')
    : '未绑定地址 · 只读，不要私钥、不签名、不转账');
  renderAssets(r.assets);
  if (r.assetsError) wbxStatus('walletStatus', r.assetsError, true);
  else if (r.bound && r.assets) wbxStatus('walletStatus', '资产更新 ' + String(r.assets.asOf || '').slice(11, 19) + ' UTC · 仅本机展示');
}

function loadWallet(force) {
  sendBg({ type: force ? 'ASSETS_GET' : 'WALLET_STATUS', force: !!force }, (r, err) => {
    if (err || !r || !r.ok) {
      wbxStatus('walletStatus', '读取失败：请到 chrome://extensions 重新加载扩展。', true);
      return;
    }
    if (force) {
      if (r.assets) renderAssets(r.assets);
      wbxStatus('walletStatus', r.error ? ('部分数据未取到：' + r.error) : '已刷新 BSC + X Layer 双链资产 ✓');
    } else renderWallet(r);
  });
}

function showProviders(list, note) {
  const box = wbxEl('walletProviders');
  if (!box) return;
  box.textContent = '';
  walletProviders = Array.isArray(list) ? list : [];
  if (!walletProviders.length) {
    const span = document.createElement('span');
    span.className = 'hint';
    span.textContent = note || '未检测到注入式钱包';
    box.appendChild(span);
    return;
  }
  walletProviders.forEach((p) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = p.name || p.id;
    b.title = '用 ' + (p.name || p.id) + ' 读取公开地址（只读）';
    b.addEventListener('click', () => connectWith(p.id));
    box.appendChild(b);
  });
}

function connectWith(providerId) {
  wbxStatus('walletStatus', '正在向钱包请求公开地址…');
  sendBg({ type: 'WALLET_CONNECT', providerId: providerId || '' }, (r, err) => {
    if (err || !r || !r.ok) {
      wbxStatus('walletStatus', '连接失败：' + String((r && r.error) || (err && err.message) || '无响应') +
        '。可在下方手动填地址。', true);
      return;
    }
    renderWallet(r);
    wbxStatus('walletStatus', '已连接 ✓ 地址加密存本机，只读资产');
    loadVote();   // 钱包门槛状态变化，刷新「支持 / 观望」按钮
  });
}

function connectWallet() {
  wbxStatus('walletStatus', '正在探测已安装钱包…');
  sendBg({ type: 'WALLET_PROVIDERS' }, (r, err) => {
    if (err || !r || !r.ok) { wbxStatus('walletStatus', '探测失败，请手动填地址。', true); return; }
    const list = r.providers || [];
    showProviders(list, r.note || '未检测到注入式钱包，可手动填地址');
    if (list.length === 1) connectWith(list[0].id);
    else if (list.length > 1) wbxStatus('walletStatus', '检测到 ' + list.length + ' 个钱包，点上面的名称选一个连接');
    else wbxStatus('walletStatus', '没检测到注入式钱包（OKX / 币安 / TP / MetaMask），可在下方手动填地址');
  });
}

if (voteApi) {
  buildAvatarGrid();
  bind('voteSupport', () => castVote('support'));
  bind('voteWatch', () => castVote('watch'));
  bind('voteSaveCfg', saveVoteConfig);
  bind('voteSync', () => {
    wbxStatus('voteStatus', '同步中…');
    sendBg({ type: 'VOTE_SYNC' }, (r) => {
      if (r && r.ok) { renderVote(r.summary); wbxStatus('voteStatus', '同步完成 ✓'); }
      else wbxStatus('voteStatus', '同步失败，已保留本机账本。', true);
    });
  });
  bind('voteOpen', () => {
    const url = (voteSummary && voteSummary.publicPage) || voteApi.publicPage(voteApi.DEFAULT_LEDGER);
    try { chrome.tabs.create({ url: url, active: true }, function () {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    }); } catch (e) {}
  });
  bind('voteProfileSave', () => saveProfile());
  bind('voteAvatarToggle', () => {
    const g = wbxEl('voteAvatarGrid');
    if (!g) return;
    g.hidden = !g.hidden;
    const b = wbxEl('voteAvatarToggle');
    if (b) b.title = g.hidden ? '选择内置头像' : '收起头像库';
  });
  const nameEl = wbxEl('voteName');
  if (nameEl) {
    // 输入停顿 650ms 自动保存；change / Enter / 💾 立即保存
    nameEl.addEventListener('input', () => {
      markProfileHint('有改动 · 停止输入后自动保存', 'dirty');
      clearTimeout(profileSaveTimer);
      profileSaveTimer = setTimeout(() => saveProfile({ auto: true }), 650);
    });
    nameEl.addEventListener('change', () => saveProfile({ auto: true }));
    nameEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); nameEl.blur(); saveProfile(); }
    });
  }
  bind('voteQuoteReroll', () => {
    if (typeof BemQuotes === 'undefined') return;
    const q = BemQuotes.pick();
    const sum = voteSummary || {};
    const name = wbxVal('voteName') || (sum.profile && sum.profile.name) || 'BEM 信仰者';
    // 1.5.18：发 X 文案末尾只带插件商店链接，不再带账本页（sharecode）链接
    const text = voteApi.tweetText(q, name, sum.today || voteApi.dayKey(), voteApi.beijingClock());
    currentPostUrl = voteApi.postUrl(text);
    wbxText('voteQuoteText', '「' + q + '」');
    // 重新投一次同一立场：服务端按当日身份哈希去重，只会更新名片与话语
    castVote(sum.myStance || 'support', q);
  });
  bind('votePostX', () => {
    if (!currentPostUrl) { wbxStatus('voteStatus', '先打卡支持，才会生成可发布的话语。', true); return; }
    try { chrome.tabs.create({ url: currentPostUrl, active: true }, function () {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    }); } catch (e) {}
  });
  loadVote();
}

if (assetsApi) {
  bind('walletConnect', connectWallet);
  bind('walletRefresh', () => loadWallet(true));
  bind('walletClear', () => {
    sendBg({ type: 'WALLET_CLEAR' }, (r) => {
      if (r && r.ok) {
        renderWallet({ ok: true, bound: false });
        showProviders([]);
        wbxStatus('walletStatus', '已断开并删除本机加密地址 ✓');
        loadVote();
      }
    });
  });
  bind('walletManualSave', () => {
    const addr = wbxVal('walletManualAddr');
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) { wbxStatus('walletStatus', '地址格式不对：要 0x 开头 + 40 位十六进制。', true); return; }
    wbxStatus('walletStatus', '保存中…');
    sendBg({ type: 'WALLET_MANUAL', address: addr }, (r, err) => {
      if (err || !r || !r.ok) { wbxStatus('walletStatus', '保存失败：' + String((r && r.error) || '后台无响应'), true); return; }
      renderWallet(r);
      wbxStatus('walletStatus', '已加密保存 ✓ 正在读取资产…');
      loadVote();
    });
  });
  loadWallet(false);
}

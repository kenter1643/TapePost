/* =====================================================================
 * 1.4.13：面板顶端行情卡片 + 价格上下限提醒设置
 * 价格抓取 / 判定 / 通知全在后台，popup 只负责展示与读写设置，
 * 这样关掉弹窗也不会影响后台定时提醒。
 * ===================================================================== */
const PRICE_SET_KEY = 'priceSettings';
const PRICE_BOUND_IDS = {
  up:    { min: 'priceUpMin',    max: 'priceUpMax' },
  miner: { min: 'priceMinerMin', max: 'priceMinerMax' },
  bem:   { min: 'priceBemMin',   max: 'priceBemMax' }
};
const priceApi = (typeof TapePrice !== 'undefined') ? TapePrice : null;
const priceEl = (id) => document.getElementById(id);
const priceText = (id, v) => { const el = priceEl(id); if (el) el.textContent = v; };
const priceField = (id) => { const el = priceEl(id); return el ? String(el.value || '').trim() : ''; };
const priceCap = (k) => k.charAt(0).toUpperCase() + k.slice(1);

function priceStatus(text, good) {
  const el = priceEl('priceStatus');
  if (!el) return;
  el.textContent = text || '';
  el.style.color = good === false ? '#b91c1c' : (good === true ? '#15803d' : '#999');
}

/* 1.4.26：界面只留数字、两行排布，来源标注 / 版本说明 / 明细行 / 采集明细都不显示。
 * 1.5.16：TapeUP 网页采集已下线，UP 内盘价不再更新；矿机日产与 BEM 仍取 Firsto。 */
function priceClock(iso) {
  const t = Date.parse(iso);
  return isNaN(t) ? ''
    : new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

/* K 线动态价是 8 位定点小数（0.31542257），不能按 2~4 位美元价四舍五入 */
function priceUsdFull(v) {
  if (v == null) return null;
  const n = Number(v);
  if (!isFinite(n)) return null;
  return '$' + n.toLocaleString('en-US',
    { minimumFractionDigits: 2, maximumFractionDigits: 8 });
}

function renderPriceSnapshot(snap) {
  if (!priceApi || !snap || !snap.items) {
    priceText('priceUpdated', '暂无数据');
    return;
  }
  priceApi.KEYS.forEach((k) => {
    const item = snap.items[k] || {};
    const C = priceCap(k);
    const vEl = priceEl('priceValue' + C);
    const uEl = priceEl('priceUnit' + C);
    const sEl = priceEl('priceSub' + C);
    const cEl = priceEl('priceChange' + C);
    const hasVal = item.value != null;

    let mainText, unitText;
    if (k === 'up') {
      const live = (item.livePrice != null) ? item.livePrice : item.usdValue;
      const usdMain = priceUsdFull(live);
      mainText = usdMain || priceApi.format(k, item.value);
      unitText = '';
      /* 1.4.30：主值（左边大字）已经是 K 线动态价 / 页头折算价，右边副行
       * 不再重复那个美元价，只留 BEM/UP 计价与涨跌：
       * $0.31542257  0.0254 BEM/UP · +19.25%，涨跌仍按涨红跌绿着色。
       * 用对象数组标记涨跌项，避免删掉一段后靠固定下标着色出错。 */
      const parts = [];
      // 主值偶尔会退回 BEM/UP 原值（美元价没采到），这时副行只补单位，不再重复数字
      if (hasVal) parts.push({ text: usdMain
        ? priceApi.format(k, item.value) + ' BEM/UP' : 'BEM/UP' });
      if (item.changePct != null) parts.push({ text: priceApi.formatChange(item.changePct), chg: true });
      if (sEl) {
        if (!parts.length) {
          sEl.textContent = '';
          sEl.style.display = 'none';
        } else {
          const chgCls = priceApi.isUp(item.changePct) ? 'up'
            : (priceApi.isDown(item.changePct) ? 'down' : '');
          sEl.innerHTML = parts.map((p) =>
            (p.chg && chgCls)
              ? '<b class="chg ' + chgCls + '">' + p.text + '</b>' : p.text
          ).join(' · ');
          sEl.style.display = '';
        }
      }
    } else {
      mainText = priceApi.format(k, item.value);
      unitText = (k === 'miner') ? 'BNB' : '';
    }
    if (vEl) {
      vEl.textContent = mainText;
      vEl.title = hasVal ? '原始值 ' + item.value : '暂无采集';
    }
    if (uEl) uEl.textContent = unitText;

    /* 1.4.26 / 1.4.30：UP 的涨跌已在行内副串里（带颜色），徽标只在缓存时提示；
     * 矿机的「挂单参考价」属口径说明，不再占并排卡片的宽度。 */
    let badge = (item.changePct != null) ? priceApi.formatChange(item.changePct) : '';
    if (k === 'up') badge = '';
    if (item.stale) badge = badge ? badge + ' · 缓存' : '缓存';
    if (!hasVal && k !== 'up') badge = badge ? badge + ' · 未采集' : '未采集';
    if (cEl) {
      cEl.textContent = badge;
      cEl.className = 'pc-badge' + (priceApi.isUp(item.changePct) ? ' up'
        : (priceApi.isDown(item.changePct) ? ' down' : ''));
      cEl.title = '涨＝红、跌＝绿';
    }
  });

  const t = Date.parse(snap.updatedAt);
  const up = priceEl('priceUpdated');
  priceText('priceUpdated', isNaN(t) ? '' : '更新 ' + priceClock(snap.updatedAt));
  if (up) up.title = (snap.errors && snap.errors.length) ? snap.errors.join('；') : '点 ↻ 立即刷新';
}

function loadPrices(force) {
  if (!priceApi) {
    priceText('priceUpdated', '行情模块未加载');
    return;
  }
  priceText('priceUpdated', force ? '刷新中…' : '读取中…');
  sendBg({ type: force ? 'PRICE_REFRESH' : 'PRICE_GET' }, (r, err) => {
    if (err || !r || !r.ok) {
      priceText('priceUpdated', '读取失败');
      priceStatus('行情读取失败：请到 chrome://extensions 重新加载扩展。', false);
      return;
    }
    renderPriceSnapshot(r.snapshot);
  });
}

function fillPriceSettings(raw) {
  if (!priceApi) return;
  const s = priceApi.normalizeSettings(raw);
  const set = (id, v) => { const el = priceEl(id); if (el) el.value = v; };
  const chk = (id, v) => { const el = priceEl(id); if (el) el.checked = !!v; };
  chk('priceEnabled', s.enabled);
  chk('priceToast', s.toast);
  chk('priceNotify', s.notify);
  set('pricePollMinutes', String(s.pollMinutes));
  set('priceCooldownMinutes', String(s.cooldownMinutes));
  priceApi.KEYS.forEach((k) => {
    const b = s.bounds[k] || {};
    set(PRICE_BOUND_IDS[k].min, b.min || '');
    set(PRICE_BOUND_IDS[k].max, b.max || '');
  });
}

function collectPriceSettings() {
  const bounds = {};
  priceApi.KEYS.forEach((k) => {
    bounds[k] = { min: priceField(PRICE_BOUND_IDS[k].min), max: priceField(PRICE_BOUND_IDS[k].max) };
  });
  return priceApi.normalizeSettings({
    enabled: !!(priceEl('priceEnabled') || {}).checked,
    toast: !!(priceEl('priceToast') || {}).checked,
    notify: !!(priceEl('priceNotify') || {}).checked,
    pollMinutes: Number(priceField('pricePollMinutes') || 5),
    cooldownMinutes: Number(priceField('priceCooldownMinutes') || 30),
    bounds: bounds
  });
}

function savePriceSettings() {
  if (!priceApi) return;
  const cfg = collectPriceSettings();
  const payload = {}; payload[PRICE_SET_KEY] = cfg;
  try {
    chrome.storage.sync.set(payload, () => {
      const er = chrome.runtime && chrome.runtime.lastError; // 同步读取，避免 Unchecked lastError
      if (er) { priceStatus('保存失败：' + er.message, false); return; }
      // 后台清空状态机并按新的检查间隔重注册闹钟
      sendBg({ type: 'PRICE_SETTINGS' }, () => {});
      priceStatus('已保存 ✓ 阈值立即生效，后台按新间隔检查。', true);
      setTimeout(() => priceStatus(''), 3500);
    });
  } catch (e) { priceStatus('保存失败：' + String(e && e.message || e), false); }
}

if (priceApi) {
  bind('priceSave', savePriceSettings);
  bind('priceRefresh', () => loadPrices(true));
  bind('priceTest', () => {
    sendBg({ type: 'PRICE_TEST_ALERT' }, (r, err) => {
      priceStatus(err ? '测试失败：连不上后台，请重新加载扩展。'
        : '已发送测试提醒：看网页右下角浮层 / 系统通知。', !err);
    });
  });
  document.querySelectorAll('[data-price-key]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-price-key');
      try { chrome.tabs.create({ url: priceApi.linkFor(key), active: true }, function () {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
      }); }
      catch (e) { priceStatus('打开交易所失败：' + String(e && e.message || e), false); }
    });
  });
  try {
    chrome.storage.sync.get(PRICE_SET_KEY, (o) => {
      void (chrome.runtime && chrome.runtime.lastError);
      fillPriceSettings(o && o[PRICE_SET_KEY]);
    });
  } catch (e) { /* 存储不可用时用默认设置 */ }
  loadPrices(false);
}

/* 1.4.19：标题旁的版本号以 manifest 为准，升版本时不会漏改静态文案。
 * HTML 里已写死 v1.5.72 作兜底，即使这段没跑到也不会空白。 */
(function showAppVersion() {
  try {
    const v = chrome.runtime.getManifest && chrome.runtime.getManifest().version;
    const n = document.getElementById('appVersion');
    if (v && n) n.textContent = 'v' + v;
  } catch (e) {}
})();

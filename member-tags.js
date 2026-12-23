// TapePost · member category & keyword tags. Local-only rules; no network.
(() => {
  'use strict';
  const KEY = 'tpMemberTagsV1';
  // The 21 builders named in the public community article (kept in sync with members.js initial).
  const BUILDERS = new Set(('bruceblue martin23_sen cryptoloser9 93bitmap benson_doge boostbob spongemochi ' +
    'xiaozhanyangx thewhochen zhuoning293 dreamxthat ywweb3 runes_leo yikunchen1983 longsun5991 ' +
    'aibtctap web3xjq xing8047 blmario669 yeerya web3diandian').split(' '));
  const CATEGORIES = [
    {id:'eco', label:'生态', full:'TapeOut 生态', color:'#ff913d', hint:'TapeOut / BEM 相关官方号或生态项目（按账号名识别）',
      test:h => /tapeout|bem|tapeup|tapemine|tapeliquid|tapeai/.test(h)},
    {id:'builder', label:'建设者', full:'社区建设者', color:'#a78bfa', hint:'公开文章里点名的早期社区建设者',
      test:h => BUILDERS.has(h)},
    {id:'ai', label:'AI', full:'AI / Agent', color:'#22d3ee', hint:'AI、Agent、Bot 类账号（按账号名识别）',
      test:h => /(^|[^a-z])ai(?=$|bot|agent|[^a-z])|ai$|agent|(^|[^a-z])bot($|[^a-z])/.test(h)},
    {id:'project', label:'项目', full:'项目 / 协议', color:'#34d399', hint:'协议、项目类账号（按账号名识别）',
      test:h => /protocol|labs|dao|chain/.test(h)},
    {id:'web3', label:'Web3', full:'Web3 / 加密', color:'#fbbf24', hint:'Web3、加密、行情类账号（按账号名识别）',
      test:h => /bitcoin|btc|crypto|web3|0x|degen|gold|eth|coin/.test(h)},
    {id:'member', label:'成员', full:'社区成员', color:'#9aa4b2', hint:'名单里的其他社区账号',
      test:() => false},
    {id:'user', label:'普通用户', full:'普通用户', color:'#8b93a1', hint:'未命中本地规则的账号（时间线 / 列表，按账号名判断）',
      test:() => false}
  ];
  const KW_RULES = [
    [/tapeout/, 'TapeOut'], [/tapeup/, 'TapeUp'], [/tapeliquid/, 'TapeLiquid'], [/tapemine/, 'TapeMine'],
    [/tapeai|aiagent/, 'TapeAI'], [/bem/, 'BEM'], [/protocol/, 'Protocol'], [/bitcoin|btc/, 'BTC'],
    [/crypto/, 'Crypto'], [/web3/, 'Web3'], [/0x/, '0x'], [/degen/, 'Degen'], [/gold/, 'Gold'],
    [/(^|[^a-z])ai(?=$|bot|agent|[^a-z])|ai$/, 'AI'], [/agent/, 'Agent'], [/bot/, 'Bot'],
    [/scan/, 'Scan'], [/world/, 'World'], [/labs/, 'Labs'], [/dao/, 'DAO'], [/chinese/, '中文'], [/tape/, 'Tape']
  ];
  // 1.5.82：关键词各自配色——同一账号内互不重复，并避开类别色；固定调色板保证同一关键词每次颜色一致
  const KW_PALETTE = ['#60a5fa','#f472b6','#4ade80','#facc15','#c084fc','#fb923c','#2dd4bf','#f87171'];
  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }
  function hexRgb(hex) {
    const h = String(hex || '').replace('#', '');
    return h.length === 6 ? [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] : [0, 0, 0];
  }
  function colorDist(a, b) {
    const x = hexRgb(a), y = hexRgb(b);
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
  }
  function kwColors(keywords, categoryColor) {
    const used = categoryColor ? [String(categoryColor).toLowerCase()] : [];
    return (keywords || []).map(k => {
      const start = hashStr(String(k).toLowerCase()) % KW_PALETTE.length;
      let best = KW_PALETTE[start], bestMin = -1;
      for (let i = 0; i < KW_PALETTE.length; i++) {
        const c = KW_PALETTE[(start + i) % KW_PALETTE.length];
        const min = used.length ? Math.min(...used.map(u => colorDist(c, u))) : 999;
        if (min >= 100) { used.push(c); return c; }
        if (min > bestMin) { bestMin = min; best = c; }
      }
      used.push(best);
      return best;
    });
  }

  function normalize(handle) {
    return String(handle || '').trim().replace(/^@/, '').toLowerCase();
  }
  function parseKeywords(raw) {
    const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,，、;；|]+/);
    const out = [];
    for (const item of list) {
      const s = String(item).trim().replace(/^#/, '').slice(0, 24);
      if (!s || out.some(x => x.toLowerCase() === s.toLowerCase())) continue;
      out.push(s);
      if (out.length >= 8) break;
    }
    return out;
  }
  function keywordsOf(handle) {
    const h = normalize(handle), out = [];
    for (const [re, kw] of KW_RULES) if (re.test(h) && !out.includes(kw)) out.push(kw);
    if (out.some(k => ['TapeOut', 'TapeUp', 'TapeLiquid', 'TapeMine', 'TapeAI'].includes(k))) {
      const i = out.indexOf('Tape');
      if (i >= 0) out.splice(i, 1);
    }
    return out.slice(0, 4);
  }
  // 1.5.80：不再只限名单——任意账号都返回标签；名单成员未命中规则归「成员」，
  // 非名单（时间线上的普通账号）未命中规则归「普通用户」。缺省按名单成员处理，兼容成员管理页。
  function autoMeta(handle, isMember) {
    const h = normalize(handle);
    const category = CATEGORIES.find(c => c.test(h)) ||
      CATEGORIES.find(c => c.id === (isMember === false ? 'user' : 'member'));
    const keywords = keywordsOf(h);
    return {handle:h, category:category.id, label:category.label, full:category.full, color:category.color,
      hint:category.hint, keywords, keywordColors:kwColors(keywords, category.color), auto:true};
  }
  function meta(handle, override, isMember) {
    const auto = autoMeta(handle, isMember);
    if (!override || typeof override !== 'object') return auto;
    const cat = CATEGORIES.find(c => c.id === override.category) || CATEGORIES.find(c => c.id === auto.category);
    const keywords = override.keywords == null ? auto.keywords : parseKeywords(override.keywords);
    return {handle:auto.handle, category:cat.id, label:cat.label, full:cat.full, color:cat.color,
      hint:cat.hint, keywords, keywordColors:kwColors(keywords, cat.color), auto:false};
  }
  async function edit(handle, patch) {
    const h = normalize(handle);
    if (!h) throw Error('缺少账号');
    const store = await chrome.storage.local.get(KEY);
    const map = Object.assign({}, store[KEY] || {});
    if (patch == null) delete map[h];
    else {
      const base = meta(h, null);
      const cat = CATEGORIES.find(c => c.id === (patch.category || base.category));
      if (!cat) throw Error('未知类别');
      map[h] = {category:cat.id, keywords:parseKeywords(patch.keywords == null ? base.keywords : patch.keywords)};
    }
    await chrome.storage.local.set({[KEY]: map});
    return map;
  }
  const api = {KEY, CATEGORIES, KW_PALETTE, BUILDERS:[...BUILDERS], normalize, parseKeywords, keywordsOf, kwColors, autoMeta, meta, edit};
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  if (typeof globalThis !== 'undefined') globalThis.TapeMemberTags = api;
})();

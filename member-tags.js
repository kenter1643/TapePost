// TapePost · user category & keyword tags. Local-only rules; no network.
// 1.5.83: no longer TapeOut-only — rules read both the handle and the bio currently rendered on the page.
// (bio is collected by avatar-fire.js from UserDescription in this page's DOM; in-memory only, never sent.)
(() => {
  'use strict';
  const KEY = 'tpMemberTagsV1';
  const MAX_KEYWORDS = 5;
  // The 21 builders named in the public community article (kept in sync with members.js initial).
  const BUILDERS = new Set(('bruceblue martin23_sen cryptoloser9 93bitmap benson_doge boostbob spongemochi ' +
    'xiaozhanyangx thewhochen zhuoning293 dreamxthat ywweb3 runes_leo yikunchen1983 longsun5991 ' +
    'aibtctap web3xjq xing8047 blmario669 yeerya web3diandian').split(' '));

  // Handle rules match anywhere (handles have no spaces); bio rules use boundaries / Chinese words.
  const AI_H = /(^|[^a-z])ai(?=$|bot|agent|[^a-z])|ai$|agent|(^|[^a-z])bot($|[^a-z])/;
  const AI_B = /(^|[^a-z])(?:ai|aigc|agi|llm|gpt|chatgpt|openai|claude|gemini|agent|prompt|machine learning|deep learning)(?=$|[^a-z])|人工智能|大模型|智能体|机器学习|深度学习|提示词|生成式/;
  const WEB3_H = /bitcoin|btc|crypto|web3|0x|degen|gold|eth|coin/;
  const WEB3_B = /(^|[^a-z])(?:bitcoin|btc|eth|ethereum|crypto|cryptocurrency|web3|blockchain|defi|nft|solana|degen|airdrop|staking|wallet|token|dao|meme|mining|miner|layer ?2|l2|0x[a-z0-9]{2,})(?=$|[^a-z])|区块链|加密|数字货币|虚拟货币|币圈|空投|质押|钱包|以太坊|比特币|挖矿|矿工/;
  const DEV_H = /dev|developer|engineer|programmer|coder|前端|后端|全栈|开源|github|代码/;
  const DEV_B = /(^|[^a-z])(?:developer|developers|dev|engineer|engineers|programmer|coder|devops|frontend|front-end|backend|back-end|full-?stack|open ?source|github|solidity|rust|python|javascript|typescript|react|vue|golang|ios|android|flutter|kubernetes|docker|aws|sre)(?=$|[^a-z])|开发者|程序员|码农|工程师|前端|后端|全栈|开源|写代码|独立开发|软件开发/;
  const FIN_H = /trader|trading|invest|quant|stock|fund|finance|vc|资本/;
  const FIN_B = /(^|[^a-z])(?:trader|trading|investor|investing|investment|quant|quantitative|stocks?|equity|fund|finance|financial|forex|futures|vc|venture|hedge ?fund)(?=$|[^a-z])|交易员|做交易|操盘|量化|投资|股票|炒股|美股|a股|港股|基金|金融|财经|券商|投行|创投|风投|外汇|期货/;
  const DESIGN_H = /design|artist|photo|illust|draw/;
  const DESIGN_B = /(^|[^a-z])(?:designer|design|ui|ux|artist|illustrator|illustration|photographer|photography|painter|architect)(?=$|[^a-z])|设计师|设计|插画|画师|画家|摄影|艺术|建筑/;
  const CREATOR_H = /creator|blogger|writer|author|youtuber|kol|media|news/;
  const CREATOR_B = /(^|[^a-z])(?:creator|blogger|youtuber|influencer|kol|writer|author|journalist|reporter|podcaster|podcast|newsletter|media)(?=$|[^a-z])|自媒体|博主|创作者|主播|up主|公众号|播客|作家|写作|作者|写手|记者|媒体|新闻/;
  const RESEARCH_H = /prof|doctor|phd|research|science|academic/;
  const RESEARCH_B = /(^|[^a-z])(?:phd|professor|researcher|research|scientist|academic|lecturer|postdoc|university|college|student|undergrad|graduate|master)(?=$|[^a-z])|博士|教授|研究员|科研|学者|研究|大学|学院|学生|研究生|硕士|学术/;
  const BIZ_H = /founder|ceo|cto|coo|startup|创业|indie|product|产品经理|运营|营销|growth|marketing/;
  const BIZ_B = /(^|[^a-z])(?:founder|co-?founder|ceo|cto|coo|cfo|entrepreneur|startup|indie|indie ?hacker|maker|product manager|product|marketing|growth|sales|business|consultant|consulting|brand)(?=$|[^a-z])|创业|创始人|合伙人|独立开发|产品经理|运营|营销|增长|销售|商务|咨询|品牌/;
  const PROJ_H = /protocol|labs|dao|chain/;
  const PROJ_B = /(^|[^a-z])(?:protocol|labs?|dao|chain)(?=$|[^a-z])|协议|公链/;

  const CATEGORIES = [
    {id:'eco', label:'生态', full:'TapeOut 生态', color:'#ff913d', hint:'账号名或简介提到 TapeOut / BEM 的生态账号',
      test:(h,b) => /tapeout|bem|tapeup|tapemine|tapeliquid|tapeai/.test(h) ||
        /(^|[^a-z])(?:tapeout|bem|tapeup|tapemine|tapeliquid|tapeai)(?=$|[^a-z])|bem ?(?:生态|社区|builder)/.test(b)},
    {id:'builder', label:'建设者', full:'社区建设者', color:'#a78bfa', hint:'公开文章里点名的早期社区建设者',
      test:(h,b) => BUILDERS.has(h) || /社区建设者|tapeout ?(?:builder|建设者|社区)|bem ?(?:builder|建设者)/.test(b)},
    {id:'ai', label:'AI', full:'AI / Agent', color:'#22d3ee', hint:'账号名或简介提到 AI、大模型、Agent、Prompt、机器学习',
      test:(h,b) => AI_H.test(h) || AI_B.test(b)},
    {id:'web3', label:'Web3', full:'Web3 / 加密', color:'#fbbf24', hint:'账号名或简介提到 Web3、加密、BTC/ETH、NFT、DeFi、空投等',
      test:(h,b) => WEB3_H.test(h) || WEB3_B.test(b)},
    {id:'dev', label:'开发', full:'开发者 / 技术', color:'#3b82f6', hint:'账号名或简介提到开发、工程师、前端/后端、开源、编程语言等',
      test:(h,b) => DEV_H.test(h) || DEV_B.test(b)},
    {id:'finance', label:'金融', full:'金融 / 交易', color:'#eab308', hint:'账号名或简介提到交易、投资、量化、股票、基金、金融等',
      test:(h,b) => FIN_H.test(h) || FIN_B.test(b)},
    {id:'creator', label:'创作', full:'内容创作者', color:'#ec4899', hint:'账号名或简介提到创作者、博主、作家、播客、媒体等',
      test:(h,b) => CREATOR_H.test(h) || CREATOR_B.test(b)},
    {id:'design', label:'设计', full:'设计 / 艺术', color:'#14b8a6', hint:'账号名或简介提到设计、插画、艺术、摄影、建筑等',
      test:(h,b) => DESIGN_H.test(h) || DESIGN_B.test(b)},
    {id:'research', label:'学术', full:'学术 / 研究', color:'#8b5cf6', hint:'账号名或简介提到博士、教授、研究员、大学、学生等',
      test:(h,b) => RESEARCH_H.test(h) || RESEARCH_B.test(b)},
    {id:'business', label:'创业', full:'商业 / 创业', color:'#f43f5e', hint:'账号名或简介提到创始人、创业、产品、运营、营销、咨询等',
      test:(h,b) => BIZ_H.test(h) || BIZ_B.test(b)},
    {id:'project', label:'项目', full:'项目 / 协议', color:'#34d399', hint:'账号名或简介提到协议、项目、DAO、Labs 等',
      test:(h,b) => PROJ_H.test(h) || PROJ_B.test(b)},
    {id:'member', label:'成员', full:'社区成员', color:'#9aa4b2', hint:'名单里的其他社区账号',
      test:() => false},
    {id:'user', label:'普通用户', full:'普通用户', color:'#8b93a1', hint:'未命中规则的账号（时间线 / 列表，按账号名与简介判断）',
      test:() => false}
  ];
  // General keyword dictionary — matched against handle + bio; optional 3rd entry is the stricter bio pattern.
  const KW_RULES = [
    // TapeOut ecosystem (kept)
    [/tapeout/, 'TapeOut'], [/tapeup/, 'TapeUp'], [/tapeliquid/, 'TapeLiquid'], [/tapemine/, 'TapeMine'],
    [/tapeai|aiagent/, 'TapeAI'], [/bem/, 'BEM', /(^|[^a-z])bem($|[^a-z])/], [/tape/, 'Tape'],
    [/scan/, 'Scan'], [/world/, 'World'], [/labs/, 'Labs', /(^|[^a-z])labs?($|[^a-z])/],
    [/dao/, 'DAO', /(^|[^a-z])dao($|[^a-z])/], [/chinese|中文/, '中文'],
    // Crypto / Web3
    [/protocol/, 'Protocol', /(^|[^a-z])protocol($|[^a-z])/],
    [/bitcoin|btc/, 'BTC', /(^|[^a-z])(?:bitcoin|btc)(?=$|[^a-z])/],
    [/crypto|加密货币|数字货币/, 'Crypto'], [/web3/, 'Web3'], [/0x/, '0x', /(^|[^a-z])0x[a-z0-9]{2,}/],
    [/degen/, 'Degen'], [/gold/, 'Gold', /(^|[^a-z])gold(?=$|[^a-z])/],
    [/ethereum|\beth\b|以太坊/, 'ETH'], [/solana/, 'Solana'], [/blockchain|区块链/, '区块链'],
    [/defi|去中心化金融/, 'DeFi'], [/nft/, 'NFT'], [/airdrop|空投|撸毛/, '空投'],
    [/staking|质押/, '质押'], [/mining|\bminer\b|挖矿|矿工/, '挖矿'], [/layer ?2|\bl2\b/, 'L2'],
    [/meme|模因/, 'Meme'], [/wallet|钱包/, '钱包'], [/binance|币安|okx|bybit/, '交易所'],
    [/smart ?contract|solidity|智能合约/, '合约'],
    // AI / Agent
    [/(^|[^a-z])ai(?=$|bot|agent|[^a-z])|ai$|人工智能|大模型/, 'AI'],
    [/agent|智能体/, 'Agent'], [/(^|[^a-z])bot($|[^a-z])|bot$/, 'Bot'],
    [/llm|gpt|chatgpt|openai|claude|gemini|语言模型/, 'LLM'], [/aigc|midjourney|stable ?diffusion|生成式/, 'AIGC'],
    [/machine ?learning|deep ?learning|机器学习|深度学习/, 'ML'], [/prompt|提示词/, 'Prompt'],
    [/robotics|机器人/, '机器人'], [/自动驾驶|self-driving/, '自驾'],
    // Dev / tech
    [/indie hacker|独立开发/, '独立开发'], [/developer|programmer|coder|码农|程序员|开发者|\bdev\b/, '开发者'],
    [/engineer|工程师/, '工程师'], [/frontend|front-end|前端|react|vue|next\.?js/, '前端'],
    [/backend|back-end|后端|django|node\.?js|golang/, '后端'], [/full[- ]?stack|全栈/, '全栈'],
    [/open ?source|开源/, '开源'], [/github/, 'GitHub'], [/devops|\bsre\b|运维|kubernetes|k8s|docker/, 'DevOps'],
    [/\brust\b/, 'Rust'], [/\bpython\b/, 'Python'], [/javascript|typescript|(^|[^a-z])js($|[^a-z])/, 'JS'],
    [/\bios\b|swift|android|flutter|移动端/, '移动端'], [/security|hacker|网络安全|信息安全|渗透/, '安全'],
    [/data ?scien|data ?analyst|数据分析|数据科学/, '数据'], [/\bcloud\b|aws|azure|云计算/, '云'],
    // Finance / trading
    [/quant|量化/, '量化'], [/trader|trading|交易员|操盘|做交易/, '交易'], [/investor|investing|投资/, '投资'],
    [/\bvc\b|venture capital|创投|风投/, 'VC'], [/\bfinance\b|金融|财经/, '金融'],
    [/\bstocks?\b|美股|a股|港股|股票|炒股/, '股票'], [/\bfunds?\b|基金/, '基金'], [/\bforex\b|外汇/, '外汇'],
    // Business / creator / design / media / lifestyle
    [/founder|co-?founder|\bceo\b|\bcto\b|\bcoo\b|创业|创始人|合伙人/, '创业'],
    [/product ?manager|\bpm\b|产品经理/, '产品'], [/marketing|growth|运营|营销|增长/, '运营'],
    [/\bbrand(?:ing)?\b|品牌/, '品牌'], [/\bsales\b|商务|销售/, '商务'], [/consult|咨询/, '咨询'],
    [/indie|独立开发|独立开发者/, '独立开发'],
    [/creator|blogger|youtuber|influencer|\bkol\b|自媒体|博主|创作者|主播|up主|公众号|播客|podcast/, '创作者'],
    [/\bwriter\b|\bauthor\b|writing|作家|写作|作者|写手|小说/, '写作'],
    [/journalist|reporter|记者|媒体|新闻/, '媒体'],
    [/designer|design|ui\/ux|\bui\b|\bux\b|设计/, '设计'],
    [/artist|illustrat|插画|画家|画师|艺术/, '艺术'], [/photograph|摄影/, '摄影'],
    [/video|影视|剪辑|视频/, '视频'], [/music|音乐|歌手|作曲|吉他|钢琴/, '音乐'],
    [/gaming|gamer|电竞|游戏/, '游戏'], [/anime|二次元|动漫|漫画/, '动漫'], [/film|movie|电影/, '电影'],
    [/travel|旅行|旅游|数字游民|nomad/, '旅行'], [/food|美食|吃货|料理/, '美食'],
    [/fitness|健身|马拉松|跑步|运动/, '运动'], [/\b(?:cat|dog|pet)s?\b|猫|狗|宠物/, '宠物'],
    [/\bbooks?\b|\bread(?:ing|er|s)?\b|读书|阅读|书评/, '阅读'],
    [/philosophy|哲学/, '哲学'], [/psycholog|心理/, '心理'], [/history|历史/, '历史'],
    // Research / education / medical / law
    [/\bphd\b|博士|博士生/, 'PhD'], [/professor|教授/, '教授'],
    [/researcher|scientist|研究员|科研|学者/, '研究'],
    [/university|college|student|大学|学院|学生|研究生|硕士/, '学生'],
    [/teacher|老师|教师|讲师|教育|培训/, '教育'], [/doctor|physician|医生|医学|医疗/, '医疗'],
    [/\bhealth\b|健康|养生/, '健康'], [/lawyer|attorney|律师|法律|法务/, '法律'],
  ];

  // 1.5.82: each keyword gets its own colour — unique within one tag, avoiding the category colour; stable by text hash.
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
  // 1.5.83: bio text read from the page's UserDescription (already public on screen).
  function cleanBio(bio) {
    return String(bio || '').replace(/\s+/g, ' ').trim().slice(0, 600).toLowerCase();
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
  // 1.5.83: keywords come from handle + bio (general dictionary, no TapeOut membership needed).
  function keywordsOf(handle, bio) {
    const h = normalize(handle), b = cleanBio(bio), out = [];
    for (const [re, kw, bioRe] of KW_RULES) {
      if ((re.test(h) || (b && (bioRe || re).test(b))) && !out.includes(kw)) out.push(kw);
    }
    if (out.some(k => ['TapeOut', 'TapeUp', 'TapeLiquid', 'TapeMine', 'TapeAI'].includes(k))) {
      const i = out.indexOf('Tape');
      if (i >= 0) out.splice(i, 1);
    }
    return out.slice(0, MAX_KEYWORDS);
  }
  // 1.5.80: every account gets a tag; roster members fall back to 成员, other timeline accounts to 普通用户.
  function autoMeta(handle, isMember, bio) {
    const h = normalize(handle), b = cleanBio(bio);
    const category = CATEGORIES.find(c => c.test(h, b)) ||
      CATEGORIES.find(c => c.id === (isMember === false ? 'user' : 'member'));
    const keywords = keywordsOf(h, bio);
    return {handle:h, category:category.id, label:category.label, full:category.full, color:category.color,
      hint:category.hint, keywords, keywordColors:kwColors(keywords, category.color), auto:true};
  }
  function meta(handle, override, isMember, bio) {
    const auto = autoMeta(handle, isMember, bio);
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
  const api = {KEY, MAX_KEYWORDS, CATEGORIES, KW_PALETTE, BUILDERS:[...BUILDERS], normalize, cleanBio, parseKeywords, keywordsOf, kwColors, autoMeta, meta, edit};
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
    return;
  }
  if (typeof globalThis !== 'undefined') globalThis.TapeMemberTags = api;
})();

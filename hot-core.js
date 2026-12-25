/*
 * TapePost · 今日热点纯逻辑（1.5.38）
 * ---------------------------------------------------------------
 * UMD：浏览器里挂 window.HotCore（MAIN / ISOLATED / 扩展页都能用），
 * Node 里可直接 require 做离线断言。这里不碰 DOM、不碰 chrome、不发请求。
 *
 * 数据边界：只处理 X 页面「自己已经加载出来」的公开帖子（正文 / 作者 /
 * 公开互动数 / 发布时间），本机 chrome.storage.local 保存；题材判定、热度
 * 评分、提示词拼装、AI 回答解析全部在本机完成。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.HotCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var CN_OFFSET = 8 * 3600000;          // 北京时间 UTC+8，与增长计划口径一致
  var HOUR = 3600000;
  var MAX_TEXT = 1200;
  var MAX_VARIANT = 700;
  /* 1.5.40：浏览增速（views/小时）门槛与采样口径。
   * 只在后台两次采到同一帖子、且浏览量确实增长时才记一个样本；
   * 2 分钟内重复扫到不记新样本，避免多标签重复旁听制造假流速。 */
  var VELOCITY = { rise: 1000, hot: 10000 };
  var SAMPLE_MIN_GAP = 2 * 60000;
  var MAX_SAMPLES = 12;
  var MAX_TREND_SNAPSHOTS = 24;
  var TREND_HISTORY_DAYS = 7;
  /* 1.5.89：只有 12 小时内的相邻快照才对比升降，避免拿几天前的旧榜算「↑ / 新」。 */
  var TREND_COMPARE_WINDOW = 12 * HOUR;
  var TREND_STOP = { trending:1, news:1, today:1, now:1, live:1, update:1, updates:1,
    breaking:1, viral:1, posts:1, post:1, the:1, and:1, for:1, with:1, from:1, this:1,
    that:1, what:1, why:1, how:1, who:1, over:1, under:1, after:1, before:1, of:1, in:1,
    on:1, to:1, at:1, by:1, is:1, are:1, was:1, were:1, be:1, as:1, it:1, its:1, or:1, but:1, not:1 };
  var TREND_ACRONYMS = { ai:1, ml:1, vr:1, ar:1, us:1, eu:1, uk:1, un:1, ui:1, ux:1, pc:1,
    tv:1, id:1, ip:1, dj:1, mv:1, ok:1, pr:1, hr:1, it:1, qa:1, vc:1, ev:1 };

  function velocityTier(v) {
    var n = num(v);
    return n >= VELOCITY.hot ? 'hot' : (n >= VELOCITY.rise ? 'rise' : 'normal');
  }
  function velocityLabel(v) {
    var t = velocityTier(v);
    return t === 'hot' ? '🔥 爆发' : (t === 'rise' ? '🚀 升温' : '🌱 平缓');
  }

  /* 1.5.72：浏览流速（徽标专用）。同一条帖子在本机不同时间看到浏览量上涨时
   * 记一个样本点 [时间, 浏览量]：2 分钟内只把最后一个点的值抬高（不新增点），
   * 每条帖最多留 12 个点。流速 = 最近 60 分钟窗口内的平均每小时新增浏览；
   * 窗口内跨度不足 10 分钟就向前多带一个参照点，避免两点间隔太短把速度放大；
   * 最新样本超过 45 分钟没更新视为过期（流速归 0），无增长也是 0。只算已看到
   * 的数字，不猜、不补。档位：still / trickle(≤100，不启动特效) /
   * flow(>100) / fast(≥2500) / blast(≥12000)。1.5.79 起 100/h 以上才启动红光特效。 */
  var FLOW = {
    gap: 2 * 60000,
    max: 12,
    window: 60 * 60000,
    minSpan: 10 * 60000,
    stale: 45 * 60000,
    tiers: [100, 2500, 12000]
  };
  function flowTier(rate) {
    var n = Number(rate) || 0;
    if (n <= 0) return 'still';
    if (n <= FLOW.tiers[0]) return 'trickle';
    if (n < FLOW.tiers[1]) return 'flow';
    if (n < FLOW.tiers[2]) return 'fast';
    return 'blast';
  }
  function flowClean(samples) {
    var out = [];
    if (!Array.isArray(samples)) return out;
    for (var i = 0; i < samples.length; i++) {
      var p = samples[i];
      var pt = Array.isArray(p) ? Number(p[0]) : Number(p && p.t);
      var pv = Array.isArray(p) ? Number(p[1]) : Number(p && p.v);
      if (!isFinite(pt) || !isFinite(pv) || pt <= 0 || pv <= 0) continue;
      out.push([pt, pv]);
    }
    out.sort(function (a, b) { return a[0] - b[0]; });
    return out;
  }
  function flowAppend(samples, t, v) {
    var tt = Number(t) || Date.now();
    var vv = num(v);
    var out = flowClean(samples);
    if (!vv) return out;
    var last = out.length ? out[out.length - 1] : null;
    if (!last) { out.push([tt, vv]); return out; }
    if (vv <= last[1]) return out;
    if (tt - last[0] < FLOW.gap) { last[1] = vv; return out; }
    if (tt < last[0]) tt = last[0] + FLOW.gap;
    out.push([tt, vv]);
    if (out.length > FLOW.max) out = out.slice(-FLOW.max);
    return out;
  }
  function flowRate(samples, now) {
    var t = Number(now) || Date.now();
    var s = flowClean(samples).filter(function (p) { return p[0] <= t + 60000; });
    if (s.length < 2) return 0;
    var last = s[s.length - 1];
    if (t - last[0] > FLOW.stale) return 0;
    var i = s.length - 1;
    while (i > 0 && last[0] - s[i - 1][0] <= FLOW.window) i--;
    if (last[0] - s[i][0] < FLOW.minSpan && i > 0) i--;
    var a = s[i], b = last;
    var dt = b[0] - a[0];
    if (dt < FLOW.gap) return 0;
    var dv = b[1] - a[1];
    if (dv <= 0) return 0;
    return Math.round(dv / (dt / HOUR));
  }
  /* 1.5.73：没有实时采样时的参考流速——按发帖时长把公开浏览量均摊成每小时，
   * 至少按 0.5 小时算，避免刚发几秒的帖子被个位数浏览量放大成虚高。只是展示
   * 用的「均速」，不冒充实时测量；一旦本机有两点以上实时采样就改用 flowRate。 */
  function flowAvg(views, postedAt, now) {
    var v = num(views);
    var p = Number(postedAt);
    var t = Number(now) || Date.now();
    if (!v || !isFinite(p) || p <= 0 || t <= p) return 0;
    var hours = Math.max(0.5, (t - p) / HOUR);
    return Math.max(1, Math.round(v / hours));
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }
  function text(v, cap) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, cap || MAX_TEXT);
  }
  function dayKey(ts) {
    var t = Number(ts);
    if (!isFinite(t)) t = 0;
    return new Date(t + CN_OFFSET).toISOString().slice(0, 10);
  }
  /* X 的 legacy.created_at 是 "Wed Oct 10 20:19:24 +0000 2018"，
   * DOM 的 <time datetime> 是 ISO，抓响应时也可能是秒级数字。 */
  function toTime(v) {
    if (typeof v === 'number' && isFinite(v)) return v < 1e11 ? v * 1000 : v;
    if (v instanceof Date) return v.getTime();
    var s = String(v == null ? '' : v).trim();
    if (!s) return 0;
    if (/^\d+$/.test(s)) { var n = Number(s); return n < 1e11 ? n * 1000 : n; }
    var t = Date.parse(s);
    return isFinite(t) ? t : 0;
  }
  /* 页面 aria-label 里的互动数可能是 "1,234" / "3.4万" / "12K" / "1.2M" */
  function toCount(v) {
    if (typeof v === 'number') return Math.max(0, Math.round(v));
    var s = String(v == null ? '' : v).trim().replace(/,/g, '');
    if (!s) return 0;
    var m = s.match(/^([\d.]+)\s*([万亿KMB]?)/i);
    if (!m) return 0;
    var n = parseFloat(m[1]);
    if (!isFinite(n)) return 0;
    var u = (m[2] || '').toLowerCase();
    if (u === '万') n *= 10000;
    else if (u === '亿') n *= 100000000;
    else if (u === 'k') n *= 1000;
    else if (u === 'm') n *= 1000000;
    else if (u === 'b') n *= 1000000000;
    return Math.max(0, Math.round(n));
  }

  /* ---------- 题材：纯本机关键词规则，不调用 AI、不联网 ---------- */
  var TOPICS = [
    { id: 'ai', label: 'AI / 科技', words: ['ai', '人工智能', '大模型', 'llm', 'gpt', 'grok', 'deepseek', 'agent', '智能体', '机器人', '芯片', '算力', '开源', '编程', '代码', '开发者', '模型', '显卡', '科技', 'apple', 'openai', 'claude', 'gemini'] },
    { id: 'crypto', label: '加密 / Web3', words: ['bitcoin', 'btc', 'eth', 'ethereum', 'crypto', 'web3', '区块链', '链上', '代币', 'token', 'nft', 'defi', 'solana', 'xrp', '加密', '空投', '钱包', '矿机', 'bem', 'tapout', 'xlayer', 'okx', 'binance'] },
    { id: 'finance', label: '财经 / 市场', words: ['股', 'a股', '涨停', '打板', '基金', 'etf', '美股', '纳指', '黄金', '利率', '降息', '美联储', '财报', '营收', '估值', '行情', '指数', '市场', '投资', 'ipo', '汇率', '宏观', '经济'] },
    { id: 'news', label: '时事 / 社会', words: ['政策', '监管', '官方', '发布', '通报', '会议', '国务院', '新闻', '突发', '选举', '法案', '关税', '国际', '战争', '和平', '政府', '通知', '新规'] },
    { id: 'sports', label: '体育', words: ['比赛', '球', '联赛', '冠军', '世界杯', '奥运', 'nba', 'football', '篮球', '足球', '赛后', '球员', '教练', '夺冠'] },
    { id: 'ent', label: '娱乐 / 文化', words: ['电影', '综艺', '音乐', '演唱会', '明星', '导演', '新剧', '上映', '小说', '书', '展览', '游戏', '动漫', '票房', '专辑'] },
    { id: 'life', label: '生活 / 职场', words: ['工作', '职场', '面试', '副业', '创业', '学习', '效率', '习惯', '健康', '睡眠', '旅行', '美食', '家庭', '孩子', '情绪', '成长', '经验', '方法', '自律'] },
    { id: 'other', label: '其他', words: [] }
  ];
  function classify(input) {
    var s = String(input || '').toLowerCase();
    if (!s) return 'other';
    var best = 'other', hits = 0;
    for (var i = 0; i < TOPICS.length; i++) {
      var t = TOPICS[i], n = 0;
      for (var j = 0; j < t.words.length; j++) if (s.indexOf(t.words[j]) !== -1) n++;
      if (n > hits) { hits = n; best = t.id; }
    }
    return best;
  }
  function topicLabel(id) {
    for (var i = 0; i < TOPICS.length; i++) if (TOPICS[i].id === id) return TOPICS[i].label;
    return '其他';
  }

  /* ---------- 改写题材 / 风格 ---------- */
  var STYLES = [
    { id: 'opinion', label: '观点锐评', desc: '亮出明确立场，短句有力，适合带讨论' },
    { id: 'explain', label: '科普拆解', desc: '把事情讲清楚，用类比和分步骤降低门槛' },
    { id: 'question', label: '提问互动', desc: '以一个问题收尾，鼓励别人回复' },
    { id: 'story', label: '故事化表达', desc: '用一个具体场景切入，再带出观点' },
    { id: 'data', label: '数据盘点', desc: '围绕数字与对比展开，克制不夸张' },
    { id: 'list', label: '清单干货', desc: '3~4 条可执行要点，适合收藏' },
    { id: 'contrarian', label: '反向思考', desc: '提出被忽略的另一面，不做极端断言' }
  ];
  function styleLabel(id) {
    for (var i = 0; i < STYLES.length; i++) if (STYLES[i].id === id) return STYLES[i].label;
    return '观点锐评';
  }
  function isStyle(id) {
    for (var i = 0; i < STYLES.length; i++) if (STYLES[i].id === id) return true;
    return false;
  }

  /* DeepSeek / xAI 共用的默认改写提示词。占位符可在「AI 设置」里整段替换。 */
  var DEFAULT_HOT_PROMPT = [
    '你是中文 X（推特）内容创作者，请把下面这条热门帖子改写成可以直接发布的原创 Post。',
    '',
    '【热点题材】{TOPIC}',
    '【改写风格】{STYLE}',
    '【原作者】@{AUTHOR}',
    '【附加要求】{EXTRA}',
    '',
    '【原帖正文】',
    '{POST}',
    '',
    '要求：',
    '1. 只围绕原帖的事实与话题，不编造数据、不冒充原作者、不承诺收益，不照抄原句；',
    '2. 用简体中文，口语化、有信息量，单条不超过 240 字，可带 1~2 个话题标签；',
    '3. 给出 3 条彼此角度不同的候选，不要解释、不要写分析过程；',
    '4. 严格输出 JSON（JSON only）：{"variants":["候选1","候选2","候选3"]}。'
  ].join('\n');
  var PLACEHOLDERS = ['POST', 'TOPIC', 'STYLE', 'AUTHOR', 'EXTRA'];

  /* 用户删掉占位符时把内容补到末尾，保证 AI 一定拿得到原帖正文。 */
  function buildPrompt(tpl, ctx) {
    var base = String(tpl == null || tpl === '' ? DEFAULT_HOT_PROMPT : tpl);
    var c = ctx || {};
    var values = {
      POST: text(c.post, 1200),
      TOPIC: text(c.topicLabel || topicLabel(c.topic), 40) || '其他',
      STYLE: text(c.styleLabel || styleLabel(c.style), 40) || '观点锐评',
      AUTHOR: text(c.author, 40).replace(/^@/, '') || 'unknown',
      EXTRA: text(c.extra, 300) || '无'
    };
    var out = base;
    PLACEHOLDERS.forEach(function (k) {
      out = out.split('{' + k + '}').join(values[k]);
    });
    if (base.indexOf('{POST}') === -1 && values.POST) {
      out += '\n\n【原帖正文】\n' + values.POST;
    }
    return out;
  }

  /* 强制 JSON 输出时也可能被模型包一层 ```json；纯文本模式则要按段落切。 */
  function parseRewrite(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return [];
    var cleaned = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    var list = [];
    var jsonParsed = false;
    var a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
    if (a !== -1 && b > a) {
      try {
        var j = JSON.parse(cleaned.slice(a, b + 1));
        jsonParsed = true;
        var box = j.variants || j.posts || j.texts || j.list || j.rewrites || j.result || j.data || j;
        if (typeof box === 'string') box = [box];
        if (box && !Array.isArray(box)) {
          box = box.variants || box.posts || box.texts || box.list ||
            (typeof box.text === 'string' ? [box.text] : (typeof box.content === 'string' ? [box.content] : []));
        }
        if (Array.isArray(box)) {
          for (var i = 0; i < box.length; i++) {
            var v = box[i];
            if (v && typeof v === 'object') v = v.text || v.content || v.post || '';
            var t = text(v, MAX_VARIANT).replace(/^["“]+|["”]+$/g, '');
            if (t) list.push(t);
          }
        }
      } catch (e) { /* 落到纯文本解析 */ }
    }
    if (jsonParsed && !list.length) return [];   // JSON 里明确给了空数组，不再拿原文当候选
    if (!list.length) {
      var lines = cleaned.replace(/\r/g, '').split(/\n+/);
      var buf = '';
      for (var k = 0; k < lines.length; k++) {
        var line = String(lines[k] || '').trim()
          .replace(/^\s*(?:\d+[.、)]|[-•*]|[（(]\d+[）)])\s*/, '')
          .replace(/^["“]+|["”]+$/g, '');
        if (!line || /^[{}\[\]]+$/.test(line) || /^"?variants"?\s*:/i.test(line)) {
          if (buf) { list.push(text(buf, MAX_VARIANT)); buf = ''; }
          continue;
        }
        buf = buf ? buf + ' ' + line : line;
        if (buf.length >= 40 || /[。！？!?]$/.test(line)) { list.push(text(buf, MAX_VARIANT)); buf = ''; }
      }
      if (buf) list.push(text(buf, MAX_VARIANT));
    }
    var seen = Object.create(null), out = [];
    for (var m = 0; m < list.length && out.length < 5; m++) {
      var val = text(list[m], MAX_VARIANT);
      if (!val || seen[val]) continue;
      seen[val] = 1;
      out.push(val);
    }
    return out;
  }

  /* ---------- 配置 / 状态 ---------- */
  var DEFAULTS = {
    enabled: true,
    intervalMinutes: 30,     // 15 / 30 / 60 / 120
    windowHours: 48,         // 榜单只展示最近 48 小时的帖子
    maxItems: 150,           // 本机最多留 150 条，超出按热度淘汰
    minScore: 0,
    notify: false            // 默认静默，只在面板里更新，不弹通知
  };
  function normalizeConfig(c) {
    var x = c && typeof c === 'object' ? c : {};
    var intervals = [15, 30, 60, 120];
    var iv = Number(x.intervalMinutes);
    if (intervals.indexOf(iv) < 0) iv = DEFAULTS.intervalMinutes;
    var win = Math.round(num(x.windowHours) || DEFAULTS.windowHours);
    var cap = Math.round(num(x.maxItems) || DEFAULTS.maxItems);
    return {
      enabled: x.enabled !== false,
      intervalMinutes: iv,
      windowHours: Math.max(6, Math.min(168, win)),
      maxItems: Math.max(20, Math.min(400, cap)),
      minScore: Math.max(0, Math.min(200, Math.round(num(x.minScore)))),
      notify: x.notify === true
    };
  }

  function score(item, now) {
    var t = Number(now) || Date.now();
    var e = num(item.likes) + 2 * num(item.reposts) + 3 * num(item.replies) + 0.05 * num(item.views);
    var stamp = num(item.createdAt) || num(item.seenAt) || t;
    var ageH = Math.max(0, (t - stamp) / HOUR);
    var decay = 1 / (1 + ageH / 24);
    var s = Math.log10(1 + e) * 40 * decay;
    // 1.5.40：浏览增速加成。velocity 缺失或为 0 时加成也为 0，旧榜单逐字节兼容。
    s += 6 * Math.log10(1 + num(item.velocity) / 500);
    if (dayKey(stamp) === dayKey(t)) s += 8;
    return Math.max(0, Math.round(s));
  }
  function safeUrl(u, author, id) {
    var s = String(u || '');
    if (/^https:\/\/(x\.com|twitter\.com|www\.x\.com|mobile\.twitter\.com)\//i.test(s)) return s.split('?')[0];
    var h = String(author || '').replace(/[^A-Za-z0-9_]/g, '').slice(0, 20);
    var d = String(id || '').replace(/[^0-9]/g, '').slice(0, 30);
    return h && d ? 'https://x.com/' + h + '/status/' + d : '';
  }
  function cleanTweet(raw, now) {
    if (!raw || typeof raw !== 'object') return null;
    var t = Number(now) || Date.now();
    var body = text(raw.text != null ? raw.text : raw.fullText, MAX_TEXT);
    if (!body) return null;
    var id = String(raw.id || raw.idStr || '').replace(/[^0-9]/g, '').slice(0, 30);
    if (!id) return null;
    var author = text(raw.author || raw.handle || raw.screenName, 40).replace(/^@/, '').replace(/[^A-Za-z0-9_]/g, '');
    var created = toTime(raw.createdAt != null ? raw.createdAt : raw.created_at);
    if (!created || created > t + HOUR) created = 0;   // 未来的时间戳不可信，回落到采集时间
    var views = toCount(raw.views != null ? raw.views : (raw.viewCount != null ? raw.viewCount : (raw.view_count != null ? raw.view_count : raw.ext_views_count)));
    var item = {
      id: id,
      url: safeUrl(raw.url, author, id),
      author: author || 'unknown',
      name: text(raw.name || raw.displayName, 60),
      text: body,
      createdAt: created,
      seenAt: t,
      likes: toCount(raw.likes != null ? raw.likes : (raw.favoriteCount != null ? raw.favoriteCount : raw.favorite_count)),
      replies: toCount(raw.replies != null ? raw.replies : (raw.replyCount != null ? raw.replyCount : raw.reply_count)),
      reposts: toCount(raw.reposts != null ? raw.reposts : (raw.retweetCount != null ? raw.retweetCount : raw.retweet_count)),
      views: views,
      source: raw.source === 'api' ? 'api' : 'dom',
      velocity: Math.max(0, Math.round(num(raw.velocity))),
      velocityTier: velocityTier(raw.velocity),
      // 首次出现即记一个浏览样本，下一次有效采样就能算出增速
      viewSamples: views > 0 ? [{ t: t, v: views }] : []
    };
    item.topic = classify(body);
    item.topicLabel = topicLabel(item.topic);
    item.score = score(item, t);
    return item;
  }
  function mergeItem(old, fresh) {
    var out = {
      id: fresh.id,
      url: fresh.url || old.url,
      author: fresh.author !== 'unknown' ? fresh.author : old.author,
      name: fresh.name || old.name,
      text: String(fresh.text || '').length > String(old.text || '').length ? fresh.text : old.text,
      createdAt: num(old.createdAt) || num(fresh.createdAt),
      seenAt: fresh.seenAt,
      likes: Math.max(num(old.likes), num(fresh.likes)),
      replies: Math.max(num(old.replies), num(fresh.replies)),
      reposts: Math.max(num(old.reposts), num(fresh.reposts)),
      views: Math.max(num(old.views), num(fresh.views)),
      source: old.source === 'api' || fresh.source === 'api' ? 'api' : 'dom'
    };
    /* 1.5.40：浏览增速只认「同一帖子、两次有效采样、浏览量确实增长」。
     * 2 分钟内的重复旁听不记新样本，防止多标签同时打开制造虚假爆发。 */
    var samples = Array.isArray(old.viewSamples) ? old.viewSamples.slice(-MAX_SAMPLES) : [];
    var vv = num(fresh.views), tt = num(fresh.seenAt) || Date.now();
    if (vv > 0) {
      var last = samples.length ? samples[samples.length - 1] : null;
      if (!last || (tt - num(last.t) >= SAMPLE_MIN_GAP && vv > num(last.v))) {
        samples.push({ t: tt, v: vv });
        if (samples.length > MAX_SAMPLES) samples.shift();
      }
    }
    var velocity = 0;
    if (samples.length >= 2) {
      var a = samples[0], b = samples[samples.length - 1];
      var hours = (num(b.t) - num(a.t)) / HOUR;
      if (hours > 0) velocity = Math.max(0, (num(b.v) - num(a.v)) / hours);
    }
    out.viewSamples = samples;
    out.velocity = Math.round(velocity);
    out.velocityTier = velocityTier(out.velocity);
    out.topic = classify(out.text);
    out.topicLabel = topicLabel(out.topic);
    return out;
  }

  function emptyState(now) {
    return {
      version: 1,
      day: dayKey(now),
      items: {},
      rewrites: [],
      history: {},
      trends: { snapshots: [], updatedAt: 0 },
      config: normalizeConfig(null),
      lastScanAt: 0,
      lastItemAt: 0,
      updatedAt: 0
    };
  }
  /* 跨天不丢数据：把昨天的前 8 条精简归档进 history，items 仍按时间窗保留，
   * 面板可按天回看「那天最热的是什么」。 */
  function normalizeState(state, now) {
    var t = Number(now) || Date.now();
    var s = state && typeof state === 'object' ? state : {};
    var out = {
      version: 1,
      day: String(s.day || dayKey(t)),
      items: (s.items && typeof s.items === 'object') ? s.items : {},
      rewrites: Array.isArray(s.rewrites) ? s.rewrites.slice(-60) : [],
      history: (s.history && typeof s.history === 'object') ? s.history : {},
      trends: { snapshots: [], updatedAt: 0 },
      config: normalizeConfig(s.config),
      lastScanAt: num(s.lastScanAt),
      lastItemAt: num(s.lastItemAt),
      updatedAt: num(s.updatedAt)
    };
    // 1.5.40：趋势词快照只留最近 7 天 / 24 次，避免本机状态无限膨胀
    if (s.trends && typeof s.trends === 'object') {
      var snaps = Array.isArray(s.trends.snapshots) ? s.trends.snapshots : [];
      var trendCutoff = t - TREND_HISTORY_DAYS * 24 * HOUR;
      out.trends.snapshots = snaps.filter(function (x) {
        return x && typeof x === 'object' && num(x.at) >= trendCutoff && Array.isArray(x.items);
      }).slice(-MAX_TREND_SNAPSHOTS);
      out.trends.updatedAt = num(s.trends.updatedAt);
    }
    var today = dayKey(t);
    if (out.day !== today) {
      var prev = rank(out, t, { limit: 8, hours: 48, sort: 'hot' });
      if (prev.length) {
        out.history[out.day] = { day: out.day, total: Object.keys(out.items).length, top: prev.map(function (x) {
          return { id: x.id, author: x.author, text: text(x.text, 140), score: x.score, topic: x.topic };
        }) };
      }
      out.day = today;
    }
    var hkeys = Object.keys(out.history).sort();
    while (hkeys.length > 7) { delete out.history[hkeys.shift()]; }
    var cutoff = t - Math.max(out.config.windowHours, 48) * HOUR;
    Object.keys(out.items).forEach(function (k) {
      var it = out.items[k];
      if (!it || typeof it !== 'object' || (num(it.createdAt) || num(it.seenAt)) < cutoff) delete out.items[k];
    });
    var keys = Object.keys(out.items);
    if (keys.length > out.config.maxItems) {
      keys.sort(function (a, b) { return score(out.items[b], t) - score(out.items[a], t); });
      for (var i = out.config.maxItems; i < keys.length; i++) delete out.items[keys[i]];
    }
    return out;
  }

  function ingest(state, list, now) {
    var t = Number(now) || Date.now();
    var s = normalizeState(state, t);
    var arr = Array.isArray(list) ? list : [];
    var added = 0, updated = 0;
    for (var i = 0; i < arr.length && i < 400; i++) {
      var it = cleanTweet(arr[i], t);
      if (!it) continue;
      var old = s.items[it.id];
      if (old) { s.items[it.id] = mergeItem(old, it); updated++; }
      else { s.items[it.id] = it; added++; }
    }
    if (added || updated) s.lastItemAt = t;
    return { state: s, added: added, updated: updated, total: Object.keys(s.items).length };
  }

  /* ---------- 1.5.40：X 趋势词快照 ----------
   * 只接收 Explore 页 DOM 只读采到的公开趋势词；不发请求、不重放、不估算热度。
   * 相邻两次快照对比得到「首次 / 新 / 升 / 降 / 持平」，全部在本机计算。 */
  function safeTrendUrl(u, name) {
    var s = String(u || '').split('#')[0];
    if (/^https:\/\/(x\.com|twitter\.com|www\.x\.com)\/search\?/i.test(s)) return s.slice(0, 500);
    if (/^\/search\?/.test(s)) return ('https://x.com' + s).slice(0, 500);
    var n = text(name, 80);
    return n ? 'https://x.com/search?q=' + encodeURIComponent(n) : '';
  }
  /* 1.5.89：X 的栏目说明行（Trending / 中国趋势 / 体育 · 趋势 等）不是趋势词，不能当名字。 */
  function trendContextLabel(s) {
    var t = text(s, 80).replace(/\u200b|\u200d|\ufeff/g, '').replace(/\s+/g, ' ').trim();
    if (!t) return false;
    if (/^\s*[\d.,]+\s*(?:万|亿|[KMB])?\s*(?:posts?|条帖子|条推文)\s*$/i.test(t)) return false;
    if (/^Trending(?:\s+in\s+.+)?$/i.test(t) && t.length <= 40) return true;
    if (/[·•]\s*Trending$/i.test(t) && t.length <= 40) return true;
    if (/^(?:Only on X|Promoted)$/i.test(t)) return true;
    var cn = t.replace(/\s+/g, '');
    if (/^(?:(?:中国|全球|本地|地区|为你推荐)[·•]?)?(?:趋势|正在流行|热点|热议|推荐)$/.test(cn)) return true;
    if (/^(?:体育|娱乐|新闻|政治|科技|商业|科学|健康|音乐|电影|游戏|时尚|旅游|美食|生活|财经|社会|国际|军事|教育|汽车|房产)(?:[·•]?(?:趋势|正在流行|热点))?$/.test(cn)) return true;
    return false;
  }
  function trendCount(v) {
    if (typeof v === 'number') return Math.max(0, Math.round(v));
    var s = String(v == null ? '' : v);
    var m = s.match(/([\d][\d,.]*)\s*(万|亿|[KMB])?/i);
    if (!m) return 0;
    return toCount(m[1] + (m[2] || ''));
  }
  function cleanTrend(raw, now) {
    if (!raw || typeof raw !== 'object') return null;
    // 1.5.59：推广/广告位不进榜单；1.5.89 兼容 tweet_count + 任意位置的数字写法
    if (raw.promoted || raw.promoted_content) return null;
    var name = text(raw.name != null ? raw.name : (raw.trend != null ? raw.trend : raw.text), 80)
      .replace(/\u200b|\u200d|\ufeff/g, '').replace(/\s+/g, ' ').trim();
    if (!name || name.length > 80) return null;
    // 1.5.89：栏目说明 / 纯计数行 / 纯标点不能当成趋势词入库
    if (trendContextLabel(name)) return null;
    if (/^[\d\s.,+%·•—-]+$/.test(name)) return null;
    var r = Math.round(num(raw.rank));
    var cnt = raw.count != null ? raw.count : (raw.tweetCount != null ? raw.tweetCount : raw.tweet_count);
    return {
      name: name,
      rank: r > 0 ? r : 0,
      category: text(raw.category != null ? raw.category : raw.context, 40),
      count: cnt != null ? trendCount(cnt) : 0,
      url: safeTrendUrl(raw.url, name),
      seenAt: Number(now) || Date.now()
    };
  }
  function ingestTrends(state, list, now) {
    var t = Number(now) || Date.now();
    var s = normalizeState(state, t);
    var arr = Array.isArray(list) ? list : [];
    var items = [], seen = Object.create(null);
    for (var i = 0; i < arr.length && items.length < 50; i++) {
      var tr = cleanTrend(arr[i], t);
      if (!tr) continue;
      var key = tr.name.toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      if (!tr.rank) tr.rank = items.length + 1;
      items.push(tr);
    }
    if (!items.length) return { state: s, added: 0, total: s.trends.snapshots.length };
    var snaps = s.trends.snapshots.slice();
    var last = snaps.length ? snaps[snaps.length - 1] : null;
    var snap = { at: t, day: dayKey(t), items: items };
    // 同一分钟内重复采集只替换最新快照，不制造「无变化」的噪音；
    // 1.5.89：如果这一批只是上次完整榜单的子集（例如首页侧栏 2 条 vs 探索页 20 条），
    // 不拿更少条目覆盖完整榜单，保留信息更全的那次快照。
    if (last && t - num(last.at) < 60000) {
      var prev = Object.create(null);
      last.items.forEach(function (x) { prev[String(x.name || '').toLowerCase()] = 1; });
      var subset = items.every(function (x) { return prev[String(x.name || '').toLowerCase()]; });
      if (subset && items.length < last.items.length) {
        return { state: s, added: 0, total: snaps.length };
      }
      snaps[snaps.length - 1] = snap;
    } else snaps.push(snap);
    while (snaps.length > MAX_TREND_SNAPSHOTS) snaps.shift();
    s.trends = { snapshots: snaps, updatedAt: t };
    return { state: s, added: items.length, total: snaps.length };
  }
  function trendsOf(state, now, opts) {
    var s = state && typeof state === 'object' ? state : {};
    var snaps = (s.trends && Array.isArray(s.trends.snapshots)) ? s.trends.snapshots : [];
    if (!snaps.length) return [];
    var cur = snaps[snaps.length - 1];
    var prev = snaps.length > 1 ? snaps[snaps.length - 2] : null;
    // 1.5.89：超过 12 小时的旧快照不再拿来对比升降 / 新上榜，避免旧榜差异误导；
    // 此时标成 stale（界面显示「—」），只有真正的第一次快照才标 first。
    var stale = false;
    if (prev && num(cur.at) - num(prev.at) > TREND_COMPARE_WINDOW) { prev = null; stale = true; }
    var prevRank = Object.create(null);
    if (prev) prev.items.forEach(function (x, i) { prevRank[String(x.name || '').toLowerCase()] = num(x.rank) || i + 1; });
    var out = cur.items.map(function (x, i) {
      var rank = num(x.rank) || i + 1;
      var change = prev ? 'same' : (stale ? 'stale' : 'first'), delta = 0;
      if (prev) {
        var pk = String(x.name || '').toLowerCase();
        if (prevRank[pk] == null) change = 'new';
        else {
          delta = prevRank[pk] - rank;
          change = delta > 0 ? 'up' : (delta < 0 ? 'down' : 'same');
        }
      }
      return {
        name: x.name, rank: rank, category: x.category || '', count: num(x.count),
        url: safeTrendUrl(x.url, x.name), change: change, delta: delta
      };
    });
    out.sort(function (a, b) { return a.rank - b.rank; });
    var limit = Math.max(1, Math.min(50, Math.round(num(opts && opts.limit) || 30)));
    return out.slice(0, limit);
  }
  function trendSummary(state, now) {
    var s = state && typeof state === 'object' ? state : {};
    var snaps = (s.trends && Array.isArray(s.trends.snapshots)) ? s.trends.snapshots : [];
    var list = trendsOf(s, now, { limit: 50 });
    var up = 0, down = 0, fresh = 0;
    list.forEach(function (x) {
      if (x.change === 'up') up++;
      else if (x.change === 'down') down++;
      else if (x.change === 'new') fresh++;
    });
    var cur = snaps.length ? snaps[snaps.length - 1] : null;
    return {
      count: list.length, up: up, down: down, fresh: fresh,
      updatedAt: cur ? num(cur.at) : 0, day: cur ? cur.day : '',
      snapshots: snaps.length
    };
  }

  /* ---------- 1.5.59：爆款雷达（X 趋势榜 + 关联帖子） ----------
   * 只读本机已有趋势快照与榜单帖子，不发请求、不估算热度。
   * 按趋势词（去掉 # 号 / 引号后）匹配帖子正文与作者；匹配不到时由调用方用
   * topPosts 兜底，保证雷达里总能看到本机最热的帖子。 */
  /* 1.5.89：趋势词匹配改用「词元 + 英文词边界」：
   * - 旧版把整串（含 2 字缩写 AI / US）当子串匹配，AI 会命中 said / wait / email，
   *   US 会命中 because / must；现在英文按独立词匹配（2 字全大写缩写还区分大小写）。
   * - 多词趋势要求每个实义词都出现（或作者 handle 是连写形式），不再只靠一个词命中。
   * - 中文只做整词包含，不再把长句拆成单个字误配。 */
  function trendTokens(name) {
    var raw = String(name == null ? '' : name)
      .replace(/[\u200b\u200c\u200d\ufeff]/g, ' ')
      .replace(/^[#＃$＄]+/, '')
      .replace(/[\u300c\u300d\u300e\u300f\u201c\u201d"'\u2018\u2019()\uff08\uff09\[\]\u3010\u3011]/g, ' ');
    var words = raw.match(/[A-Za-z0-9]+|[\u3400-\u9fff]+/g) || [];
    var out = [], seen = Object.create(null);
    for (var i = 0; i < words.length; i++) {
      var w = words[i], low = w.toLowerCase();
      if (low.length < 2 || TREND_STOP[low]) continue;
      if (/[\u3400-\u9fff]/.test(w)) {
        if (seen['c:' + low]) continue;
        seen['c:' + low] = 1;
        out.push({ kind: 'cjk', key: low });
      } else {
        if (low.length === 2 && !(/[0-9]/.test(w) || w === w.toUpperCase() || TREND_ACRONYMS[low])) continue;
        if (seen['l:' + low]) continue;
        seen['l:' + low] = 1;
        out.push({ kind: 'latin', key: low, word: w, cs: low.length === 2 && /[A-Z]/.test(w) && w === w.toUpperCase() });
      }
    }
    return out;
  }
  function trendKeys(name) {
    return trendTokens(name).map(function (t) { return t.key; });
  }
  function latinHit(hay, key) {
    var re = new RegExp('(^|[^a-z0-9_])' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9_]|$)');
    return re.test(hay);
  }
  function latinHitExact(hay, word) {
    var re = new RegExp('(^|[^A-Za-z0-9_])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9_]|$)');
    return re.test(hay);
  }
  function relatedPosts(trend, items, limit) {
    var tokens = trendTokens(trend && trend.name);
    var primary = tokens.filter(function (t) { return t.kind === 'cjk' || t.key.length >= 3; });
    var use = primary.length ? primary : tokens;
    var out = [], list = Array.isArray(items) ? items : [];
    if (!use.length) return out;
    var allLatin = use.every(function (t) { return t.kind === 'latin'; });
    var compact = allLatin && use.length > 1 ? use.map(function (t) { return t.key; }).join('') : '';
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var origText = String(it.text || '');
      var origAuthor = String(it.author || '');
      var textHay = origText.toLowerCase();
      var author = origAuthor.replace(/^@/, '').toLowerCase();
      if (compact && author && author.indexOf(compact) !== -1) { out.push(it); continue; }
      var hay = textHay + ' ' + author;
      var origHay = origText + ' ' + origAuthor;
      var hit = true;
      for (var j = 0; j < use.length; j++) {
        var t = use[j];
        if (t.kind === 'cjk') { if (hay.indexOf(t.key) === -1) { hit = false; break; } }
        else if (t.cs) { if (!latinHitExact(origHay, t.word)) { hit = false; break; } }
        else if (!latinHit(hay, t.key)) { hit = false; break; }
      }
      if (hit) out.push(it);
    }
    return out.slice(0, Math.max(1, Math.min(10, Math.round(num(limit) || 3))));
  }
  function radarPost(it) {
    return {
      id: it.id, url: it.url, author: it.author, name: it.name,
      text: text(it.text, 200), createdAt: num(it.createdAt), seenAt: num(it.seenAt),
      likes: num(it.likes), replies: num(it.replies), reposts: num(it.reposts), views: num(it.views),
      velocity: num(it.velocity), velocityTier: it.velocityTier, topic: it.topic, topicLabel: it.topicLabel,
      score: num(it.score), source: it.source
    };
  }
  function radar(state, now, opts) {
    var t = Number(now) || Date.now();
    var s = normalizeState(state, t);
    var o = opts || {};
    var trendLimit = Math.max(1, Math.min(30, Math.round(num(o.trendLimit) || 8)));
    var postLimit = Math.max(1, Math.min(6, Math.round(num(o.postLimit) || 3)));
    var all = rank(s, t, { topic: 'all', sort: 'hot', limit: 200, hours: s.config.windowHours, minScore: s.config.minScore });
    var trends = trendsOf(s, t, { limit: trendLimit }).map(function (tr) {
      return {
        name: tr.name, rank: tr.rank, category: tr.category, count: tr.count,
        url: tr.url, change: tr.change, delta: tr.delta,
        posts: relatedPosts(tr, all, postLimit).map(radarPost)
      };
    });
    return {
      trends: trends,
      topPosts: all.slice(0, postLimit).map(radarPost),
      summary: trendSummary(s, t),
      updatedAt: (s.trends && num(s.trends.updatedAt)) || 0,
      lastScanAt: num(s.lastScanAt)
    };
  }

  function rank(state, now, opts) {
    var t = Number(now) || Date.now();
    var s = state && typeof state === 'object' ? state : {};
    var o = opts || {};
    var hours = Math.max(1, num(o.hours) || 48);
    var cutoff = t - hours * HOUR;
    var topic = String(o.topic || 'all');
    var minScore = Math.max(0, num(o.minScore));
    var out = [];
    Object.keys(s.items || {}).forEach(function (k) {
      var it = s.items[k];
      if (!it || typeof it !== 'object') return;
      var stamp = num(it.createdAt) || num(it.seenAt);
      if (stamp < cutoff) return;
      if (topic !== 'all' && it.topic !== topic) return;
      var copy = {
        id: it.id, url: it.url, author: it.author, name: it.name, text: it.text,
        createdAt: num(it.createdAt), seenAt: num(it.seenAt),
        likes: num(it.likes), replies: num(it.replies), reposts: num(it.reposts), views: num(it.views),
        velocity: num(it.velocity), velocityTier: velocityTier(it.velocity),
        topic: it.topic || classify(it.text), source: it.source
      };
      copy.topicLabel = topicLabel(copy.topic);
      copy.score = score(copy, t);
      if (copy.score < minScore) return;
      out.push(copy);
    });
    out.sort(o.sort === 'new'
      ? function (a, b) { return (b.createdAt || b.seenAt) - (a.createdAt || a.seenAt) || b.score - a.score; }
      : function (a, b) { return b.score - a.score || (b.createdAt || b.seenAt) - (a.createdAt || a.seenAt); });
    return out.slice(0, Math.max(1, Math.min(200, Math.round(num(o.limit) || 30))));
  }

  function summary(state, now) {
    var t = Number(now) || Date.now();
    var s = normalizeState(state, t);
    var topics = {};
    TOPICS.forEach(function (x) { topics[x.id] = 0; });
    var today = 0;
    Object.keys(s.items).forEach(function (k) {
      var it = s.items[k];
      var tp = it && it.topic ? it.topic : classify(it && it.text);
      if (topics[tp] == null) tp = 'other';
      topics[tp]++;
      if (dayKey(num(it.seenAt)) === dayKey(t)) today++;
    });
    var top = rank(s, t, { limit: 3, hours: s.config.windowHours, minScore: s.config.minScore });
    return {
      day: s.day, total: Object.keys(s.items).length, today: today,
      topics: topics, top: top, lastScanAt: s.lastScanAt, lastItemAt: s.lastItemAt,
      rewritten: s.rewrites.length, config: s.config,
      historyDays: Object.keys(s.history).length,
      trends: trendSummary(s, t)
    };
  }

  /* 只保留精简的改写记录：不存 API Key、不存完整提示词、不存回答原文以外的东西 */
  function rewriteEntry(item, style, variants, now) {
    return {
      at: Number(now) || Date.now(),
      id: String(item && item.id || ''),
      author: text(item && item.author, 40),
      topic: (item && item.topic) || 'other',
      topicLabel: topicLabel(item && item.topic),
      style: isStyle(style) ? style : 'opinion',
      styleLabel: styleLabel(style),
      source: text(item && item.text, 140),
      variants: (Array.isArray(variants) ? variants : []).slice(0, 5).map(function (v) { return text(v, MAX_VARIANT); })
    };
  }
  function withRewrite(state, entry, now) {
    var s = normalizeState(state, now);
    s.rewrites = s.rewrites.concat([entry]).slice(-60);
    return s;
  }
  function notifyText(sum, top) {
    var n = sum && sum.today ? sum.today : 0;
    var head = top && top.text ? text(top.text, 46) : '';
    return {
      title: 'TapePost · 今日热点',
      message: '今日已收 ' + n + ' 条热门帖子' + (head ? '，最热：' + head : '') + '。点开可选题材一键改写。',
      contextMessage: '只在本机检索与保存，不主动向 X 发请求'
    };
  }

  return {
    CN_OFFSET: CN_OFFSET, DEFAULTS: DEFAULTS, TOPICS: TOPICS, STYLES: STYLES,
    VELOCITY: VELOCITY, FLOW: FLOW, DEFAULT_HOT_PROMPT: DEFAULT_HOT_PROMPT,
    dayKey: dayKey, toTime: toTime, toCount: toCount, num: num, text: text,
    classify: classify, topicLabel: topicLabel, styleLabel: styleLabel, isStyle: isStyle,
    buildPrompt: buildPrompt, parseRewrite: parseRewrite, rewriteEntry: rewriteEntry,
    normalizeConfig: normalizeConfig, emptyState: emptyState, normalizeState: normalizeState,
    cleanTweet: cleanTweet, mergeItem: mergeItem, ingest: ingest, score: score,
    velocityTier: velocityTier, velocityLabel: velocityLabel,
    flowTier: flowTier, flowClean: flowClean, flowAppend: flowAppend, flowRate: flowRate, flowAvg: flowAvg,
    cleanTrend: cleanTrend, ingestTrends: ingestTrends, trendsOf: trendsOf, trendSummary: trendSummary,
    trendContextLabel: trendContextLabel, trendCount: trendCount,
    trendKeys: trendKeys, relatedPosts: relatedPosts, radar: radar,
    rank: rank, summary: summary, withRewrite: withRewrite, notifyText: notifyText
  };
});

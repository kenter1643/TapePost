/*
 * TapePost 1.5.38 · 今日热点专项自检（纯离线，不进 Chrome Web Store 商店包）
 *
 * 覆盖：UMD 纯逻辑（题材 / 热度 / 跨天 / 提示词 / 解析）、接线与版本、
 * 合规资料、MAIN world 被动采集、后台消息路由与 AI 改写的离线模拟。
 * 运行：node test-hot.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = __dirname;
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(DIR, f));
const Core = require('./hot-core.js');
const manifest = JSON.parse(read('manifest.json'));
const CUR = manifest.version;
let passed = 0, failed = 0;
function ok(name, cond) { if (cond) passed++; else { failed++; console.log('  FAIL  ' + name); } }
function eq(name, a, b) { ok(name + '（期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a) + '）', a === b); }

const NOW = Date.UTC(2026, 10, 29, 4, 0, 0);   // 北京时间 2026-11-29 12:00
const HOUR = 3600000;
function item(id, over) {
  return Object.assign({
    id: String(id), text: 'AI 大模型 发布 新版本，开发者都在讨论',
    author: 'tester', name: 'Tester', createdAt: NOW - 2 * HOUR,
    likes: 100, replies: 20, reposts: 30, views: 5000, source: 'api'
  }, over || {});
}

// ---------------------------------------------------------------- 1. UMD 与工具
console.log('== 1. UMD 与时间 / 计数工具 ==');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(read('hot-core.js'), sandbox);
ok('hot-core.js 在浏览器 world 里挂载 HotCore', !!sandbox.HotCore && typeof sandbox.HotCore.rank === 'function');
ok('模块同时支持 CommonJS require', typeof Core.ingest === 'function' && typeof Core.classify === 'function');
eq('dayKey 按北京时间切天（UTC 16:00 = 次日）', Core.dayKey(Date.UTC(2026, 10, 28, 16, 30, 0)), '2026-11-29');
eq('dayKey 上午 8 点前仍算前一天', Core.dayKey(Date.UTC(2026, 10, 28, 15, 59, 0)), '2026-11-28');
eq('toCount 纯数字', Core.toCount(1234), 1234);
eq('toCount 千分位', Core.toCount('1,234'), 1234);
eq('toCount 中文万', Core.toCount('3.4万'), 34000);
eq('toCount 中文亿', Core.toCount('1.2亿'), 120000000);
eq('toCount 英文 K', Core.toCount('12K'), 12000);
eq('toCount 英文 M', Core.toCount('1.5M'), 1500000);
eq('toCount 无数字返回 0', Core.toCount('Like'), 0);
eq('toTime ISO 字符串', Core.toTime('2026-11-29T02:00:00.000Z'), Date.UTC(2026, 10, 29, 2, 0, 0));
eq('toTime 秒级数字按秒解释', Core.toTime(1700000000), 1700000000 * 1000);
ok('toTime 兼容 X legacy created_at', Core.toTime('Wed Oct 10 20:19:24 +0000 2018') > 0);
eq('toTime 空值返回 0', Core.toTime(''), 0);

// ---------------------------------------------------------------- 2. 题材 / 风格 / 提示词
console.log('== 2. 题材分类 / 改写风格 / 提示词 ==');
eq('classify 识别 AI 科技', Core.classify('OpenAI 发布新模型，开发者怎么看'), 'ai');
eq('classify 识别加密 Web3', Core.classify('比特币 ETF 与链上钱包'), 'crypto');
eq('classify 识别财经市场', Core.classify('A股涨停与纳指行情'), 'finance');
eq('classify 识别时事', Core.classify('官方发布新规与通报'), 'news');
eq('classify 识别体育', Core.classify('世界杯冠军比赛'), 'sports');
eq('classify 识别娱乐', Core.classify('新电影上映票房'), 'ent');
eq('classify 识别生活职场', Core.classify('职场面试与自律习惯'), 'life');
eq('classify 空 / 未命中归其他', Core.classify(''), 'other');
eq('题材共 8 类', Core.TOPICS.length, 8);
eq('改写风格共 7 种', Core.STYLES.length, 7);
eq('topicLabel 未知回落', Core.topicLabel('nope'), '其他');
eq('styleLabel 未知回落', Core.styleLabel('nope'), '观点锐评');
ok('isStyle 只认真实风格', Core.isStyle('opinion') && Core.isStyle('contrarian') && !Core.isStyle('nope'));
const p1 = Core.buildPrompt(Core.DEFAULT_HOT_PROMPT, {
  post: '原帖正文样例', topic: 'ai', style: 'question', author: '@tester', extra: '口语化'
});
ok('buildPrompt 替换全部占位符', p1.indexOf('原帖正文样例') !== -1 && p1.indexOf('AI / 科技') !== -1 &&
  p1.indexOf('提问互动') !== -1 && p1.indexOf('tester') !== -1 && p1.indexOf('口语化') !== -1 &&
  !/\{(POST|TOPIC|STYLE|AUTHOR|EXTRA)\}/.test(p1));
const p2 = Core.buildPrompt('只写一句话。', { post: '补进来的正文', topic: 'other', style: 'opinion', author: 'a' });
ok('模板删掉 {POST} 时自动补原帖正文', p2.indexOf('补进来的正文') !== -1 && /【原帖正文】/.test(p2));
ok('空模板回落到内置默认', Core.buildPrompt('', { post: 'x' }).indexOf('【热点题材】') !== -1);
ok('默认提示词要求 JSON 与 3 条候选', /JSON/.test(Core.DEFAULT_HOT_PROMPT) && /3 条/.test(Core.DEFAULT_HOT_PROMPT));
ok('默认提示词带 5 个占位符', ['POST', 'TOPIC', 'STYLE', 'AUTHOR', 'EXTRA'].every((k) => Core.DEFAULT_HOT_PROMPT.indexOf('{' + k + '}') !== -1));

console.log('== 3. AI 回答解析 ==');
eq('解析标准 JSON variants', Core.parseRewrite('{"variants":["第一条","第二条","第三条"]}').length, 3);
eq('解析 code fence 包裹的 JSON', Core.parseRewrite('```json\n{"variants":["甲","乙"]}\n```')[0], '甲');
eq('解析 posts / texts 等别名', Core.parseRewrite('{"posts":["A","B"]}').length, 2);
eq('解析单字符串对象', Core.parseRewrite('{"text":"只有一条"}').length, 1);
ok('解析纯文本按行切分', Core.parseRewrite('第一条观点。\n\n第二条观点。\n\n第三条观点。').length >= 2);
ok('解析结果去重', Core.parseRewrite('{"variants":["同","同","另一条"]}').length === 2);
ok('解析结果最多 5 条', Core.parseRewrite('{"variants":["1","2","3","4","5","6","7"]}').length === 5);
eq('空回答返回空数组', Core.parseRewrite('').length, 0);
eq('空数组不抛错', Core.parseRewrite('{"variants":[]}').length, 0);
ok('候选超长会截断', Core.parseRewrite('{"variants":["' + '字'.repeat(900) + '"]}')[0].length <= 700);

// ---------------------------------------------------------------- 4. 状态 / 榜单
console.log('== 4. 清洗 / 去重 / 热度 / 跨天 / 榜单 ==');
const c1 = Core.cleanTweet(item(111), NOW);
ok('cleanTweet 归一字段并打题材', c1 && c1.id === '111' && c1.topic === 'ai' && c1.topicLabel === 'AI / 科技');
ok('cleanTweet 补出安全原帖链接', /^https:\/\/x\.com\/tester\/status\/111$/.test(c1.url));
ok('cleanTweet 拒绝外链 url', Core.cleanTweet(item(112, { url: 'https://evil.example/x' }), NOW).url.indexOf('x.com/tester/status/112') !== -1);
eq('cleanTweet 无正文返回 null', Core.cleanTweet({ id: '1' }, NOW), null);
eq('cleanTweet 无 id 返回 null', Core.cleanTweet({ text: 'hello' }, NOW), null);
ok('cleanTweet 未来时间回落 0', Core.cleanTweet(item(113, { createdAt: NOW + 10 * HOUR }), NOW).createdAt === 0);
ok('cleanTweet 兼容 legacy 字段名', (() => {
  const x = Core.cleanTweet({ idStr: '114', fullText: 'BTC 涨了', screenName: 'abc', favorite_count: 10, retweet_count: 2, reply_count: 3 }, NOW);
  return x && x.id === '114' && x.likes === 10 && x.author === 'abc';
})());
const merged = Core.mergeItem(c1, Core.cleanTweet(item(111, { likes: 500, text: '更长的正文内容补充'.repeat(4) }), NOW));
ok('mergeItem 取较大互动数与较长正文', merged.likes === 500 && merged.text.indexOf('更长的正文内容补充') !== -1);
ok('mergeItem 保留原始发布时间', merged.createdAt === c1.createdAt);
ok('score 新帖高于三天前同互动的旧帖', Core.score(item(1), NOW) > Core.score(item(2, { createdAt: NOW - 72 * HOUR }), NOW));
ok('score 互动量越高分越高', Core.score(item(3, { likes: 100000 }), NOW) > Core.score(item(4, { likes: 10 }), NOW));
const cfg = Core.normalizeConfig({ intervalMinutes: 7, windowHours: 9999, maxItems: 1, minScore: -5 });
eq('normalizeConfig 非法间隔回落 30', cfg.intervalMinutes, 30);
eq('normalizeConfig 时间窗夹到 168', cfg.windowHours, 168);
eq('normalizeConfig 上限夹到 20', cfg.maxItems, 20);
eq('normalizeConfig 最低分不为负', cfg.minScore, 0);
ok('normalizeConfig 默认开启 / 默认静默', Core.normalizeConfig(null).enabled === true && Core.normalizeConfig(null).notify === false);
const empty = Core.emptyState(NOW);
eq('emptyState 日期为北京时间今天', empty.day, '2026-11-29');
eq('emptyState 无榜单', Object.keys(empty.items).length, 0);
const ing1 = Core.ingest(null, [item(1), item(2, { id: '2' }), item(3, { id: '3' })], NOW);
eq('ingest 新增 3 条', ing1.added, 3);
eq('ingest 无重复更新', ing1.updated, 0);
const ing2 = Core.ingest(ing1.state, [item(1), item(4, { id: '4' })], NOW);
eq('ingest 同 id 只更新', ing2.added, 1);
eq('ingest 更新计数', ing2.updated, 1);
eq('ingest 总数 4', ing2.total, 4);
eq('ingest 忽略空列表', Core.ingest(ing2.state, [], NOW).added, 0);
ok('ingest 写入 lastItemAt', ing2.state.lastItemAt === NOW);
const rankHot = Core.rank(ing2.state, NOW, { limit: 10, hours: 48 });
ok('rank 默认按热度降序', rankHot.length === 4 && rankHot.every((x, i) => i === 0 || rankHot[i - 1].score >= x.score));
eq('rank 题材筛选只留 ai', Core.rank(ing2.state, NOW, { topic: 'ai', limit: 20 }).length, 4);
eq('rank 不存在的题材为空', Core.rank(ing2.state, NOW, { topic: 'sports', limit: 20 }).length, 0);
eq('rank limit 生效', Core.rank(ing2.state, NOW, { limit: 2 }).length, 2);
eq('rank 时间窗过滤 72 小时前的帖子', Core.rank(Core.ingest(null, [item(9, { createdAt: NOW - 100 * HOUR })], NOW).state, NOW, { hours: 72 }).length, 0);
ok('rank 按最新排序', (() => {
  const s = Core.ingest(null, [item(1, { createdAt: NOW - 5 * HOUR }), item(2, { createdAt: NOW - HOUR })], NOW).state;
  return Core.rank(s, NOW, { sort: 'new', limit: 2 })[0].id === '2';
})());
const sum = Core.summary(ing2.state, NOW);
eq('summary 总数', sum.total, 4);
eq('summary 今日新收', sum.today, 4);
eq('summary 题材计数 ai', sum.topics.ai, 4);
eq('summary 前三名', sum.top.length, 3);
eq('summary 改写数 0', sum.rewritten, 0);
ok('summary 带配置', sum.config.intervalMinutes === 30);
const yesterday = NOW - 24 * HOUR;
const cross = Core.normalizeState(Core.ingest({ day: '2026-11-28', items: {}, config: Core.DEFAULTS },
  [item(21), item(22, { id: '22' })], yesterday).state, NOW);
eq('跨天把日期切到今天', cross.day, '2026-11-29');
ok('跨天归档昨天最热的帖子', !!cross.history['2026-11-28'] && cross.history['2026-11-28'].top.length === 2);
ok('跨天不清空历史里的正文', /AI|大模型/.test(cross.history['2026-11-28'].top[0].text));
ok('跨天后榜单仍保留时间窗内帖子', Object.keys(cross.items).length === 2);
ok('normalizeState 裁掉超上限的旧帖', (() => {
  const many = {};
  for (let i = 0; i < 30; i++) many['id' + i] = Object.assign({}, Core.cleanTweet(item(1000 + i), NOW), { id: 'id' + i, likes: i });
  const s = Core.normalizeState({ day: '2026-11-29', items: many, config: { maxItems: 20 } }, NOW);
  return Object.keys(s.items).length === 20;
})());
ok('normalizeState 只留最近 7 天归档', (() => {
  const h = {};
  for (let i = 0; i < 12; i++) h['2026-10-' + String(i + 1).padStart(2, '0')] = { day: 'x', top: [] };
  return Object.keys(Core.normalizeState({ day: '2026-11-29', items: {}, history: h }, NOW).history).length === 7;
})());

// ---------------------------------------------------------------- 4b. 1.5.40 趋势词 / 浏览增速
console.log('== 4b. 趋势词快照 / 浏览增速 ==');
function trend(name, rank) { return { name: name, rank: rank }; }
const tr0 = Core.ingestTrends(null, [trend('#AI', 1), trend('DeepSeek', 2)], NOW);
eq('首次趋势词快照 2 条', tr0.added, 2);
eq('首次快照全部标「首次」', Core.trendsOf(tr0.state, NOW).every((x) => x.change === 'first'), true);
const tr1 = Core.ingestTrends(tr0.state, [trend('DeepSeek', 1), trend('#AI', 2), trend('新词', 3)], NOW + 10 * 60000);
const tl = Core.trendsOf(tr1.state, NOW + 10 * 60000);
eq('趋势词升位标记', tl.find((x) => x.name === 'DeepSeek').change, 'up');
eq('趋势词升位差值', tl.find((x) => x.name === 'DeepSeek').delta, 1);
eq('趋势词降位标记', tl.find((x) => x.name === '#AI').change, 'down');
eq('新上榜标记', tl.find((x) => x.name === '新词').change, 'new');
ok('趋势词搜索链接限定 x.com', tl.every((x) => /^https:\/\/x\.com\/search\?q=/.test(x.url)));
eq('趋势词摘要统计升位数', Core.trendSummary(tr1.state, NOW).up, 1);
const trSame = Core.ingestTrends(tr1.state, [trend('只有一条', 1)], NOW + 10 * 60000 + 10000);
eq('同分钟重复采集只替换最新快照', Core.trendSummary(trSame.state, NOW).snapshots, 2);
ok('趋势词外链被换成安全搜索链接', /^https:\/\/x\.com\/search\?q=/.test(Core.cleanTrend({ name: 'X', url: 'https://evil.example/a' }, NOW).url));
eq('空趋势词列表不新增快照', Core.ingestTrends(tr1.state, [], NOW + 20 * 60000).added, 0);
ok('趋势词快照上限 24 次', (() => {
  let s = tr1.state;
  for (let i = 0; i < 30; i++) s = Core.ingestTrends(s, [trend('词' + i, 1)], NOW + (30 + i) * 60000).state;
  return Core.trendSummary(s, NOW).snapshots <= 24;
})());
// ---------- 4c. 1.5.59 爆款雷达（X 榜单趋势 → 关联帖子） ----------
console.log('== 4c. 爆款雷达：趋势榜 + 关联帖子 ==');
eq('趋势词兼容 tweet_count 帖子量', Core.cleanTrend({ name: '#AI', tweet_count: '12.3K posts', url: '/search?q=%23AI' }, NOW).count, 12300);
ok('推广 / 广告位趋势词被丢弃', Core.cleanTrend({ name: 'Ad thing', promoted_content: {} }, NOW) === null);
ok('trendKeys 去掉 # 与引号并拆出英文长词', Core.trendKeys('#DeepSeek AI').indexOf('deepseek') >= 0 && Core.trendKeys('「测试 词」').indexOf('测试') >= 0);
let rs = Core.ingest(null, [item(31, { text: 'DeepSeek 新模型刷屏，AI 圈都在聊' }), item(32, { id: '32', text: '完全无关的体育比赛消息' }), item(33, { id: '33', text: 'DeepSeek 开源权重，开发者实测', likes: 900 })], NOW).state;
const rsT = Core.ingestTrends(rs, [{ name: '#DeepSeek', rank: 1 }, { name: '冷门词', rank: 2 }], NOW);
rs = rsT.state;
const rd = Core.radar(rs, NOW, { trendLimit: 5, postLimit: 3 });
ok('radar 返回趋势榜与摘要', rd.trends.length === 2 && rd.summary.count === 2);
eq('趋势词关联到匹配帖子（按热度排序）', rd.trends[0].posts.map((x) => x.id).join(','), '33,31');
ok('无关帖子不被匹配', rd.trends[0].posts.every((x) => x.id !== '32'));
ok('无匹配趋势 posts 为空且 topPosts 有兜底', rd.trends[1].posts.length === 0 && rd.topPosts.length === 3);
ok('雷达帖子精简字段带热度与互动数', rd.topPosts[0].score > 0 && rd.topPosts[0].likes >= 0 && typeof rd.topPosts[0].text === 'string');

// 1.5.89：爆款雷达准确性——趋势词匹配不再子串误配、多词趋势要求都提到、旧快照不对比升降
function radarState(items, trends) {
  let st = Core.ingest(null, items, NOW).state;
  return Core.ingestTrends(st, trends, NOW).state;
}
const acc = radarState([
  item(41, { id: '41', text: 'AI 大模型刷新纪录，开发者热议' }),
  item(42, { id: '42', text: 'He said he would wait for the train' }),
  item(43, { id: '43', text: 'US and EU announce joint statement' }),
  item(44, { id: '44', text: 'music award season begins' }),
  item(45, { id: '45', text: 'Elon Musk 宣布新计划' }),
  item(46, { id: '46', text: 'Musk 的传记很畅销' }),
  item(47, { id: '47', text: 'management and human resources' })
], [
  { name: '#AI', rank: 1 }, { name: 'US', rank: 2 }, { name: 'Art', rank: 3 }, { name: 'Elon Musk', rank: 4 }
]);
const radAcc = Core.radar(acc, NOW, { trendLimit: 10, postLimit: 5 });
const byTrend = (n) => radAcc.trends.find((t) => t.name === n);
eq('1.5.89：#AI 只匹配独立 AI 词，不误配 said / wait / train', byTrend('#AI').posts.map((x) => x.id).join(','), '41');
eq('1.5.89：US 不误配 said / music / must 等含 us 的字串', byTrend('US').posts.map((x) => x.id).join(','), '43');
eq('1.5.89：Art 不把 award / statement 当命中', byTrend('Art').posts.length, 0);
eq('1.5.89：多词趋势要求关键词都出现', byTrend('Elon Musk').posts.map((x) => x.id).join(','), '45');
ok('1.5.89：2 字大写缩写保留为趋势词元', Core.trendKeys('#AI').indexOf('ai') >= 0 && Core.trendKeys('Elon Musk').join(',') === 'elon,musk');
const tsDup = Core.ingestTrends(null, [{ name: '#AI', rank: 1 }, { name: '#ai', rank: 2 }], NOW);
eq('1.5.89：趋势词大小写去重', tsDup.added, 1);
const tsSub0 = Core.ingestTrends(null, [{ name: '词A', rank: 1 }, { name: '词B', rank: 2 }, { name: '词C', rank: 3 }], NOW);
const tsSub1 = Core.ingestTrends(tsSub0.state, [{ name: '词A', rank: 1 }, { name: '词B', rank: 2 }], NOW + 30000);
eq('1.5.89：同分钟更少条目的子集扫描不覆盖完整榜单', Core.trendsOf(tsSub1.state, NOW + 30000).length, 3);
const tsOld0 = Core.ingestTrends(null, [{ name: '词A', rank: 1 }, { name: '词B', rank: 2 }], NOW);
const tsOld1 = Core.ingestTrends(tsOld0.state, [{ name: '词B', rank: 1 }, { name: '词A', rank: 2 }], NOW + 13 * HOUR);
ok('1.5.89：超过 12 小时的旧快照不再标升降 / 新（标 stale）', Core.trendsOf(tsOld1.state, NOW + 13 * HOUR).every((x) => x.change === 'stale'));
ok('1.5.89：栏目说明行（中国趋势 / Trending / 体育 · 趋势）不能当趋势词', Core.cleanTrend({ name: '中国趋势', context: '中国趋势' }, NOW) === null &&
  Core.cleanTrend({ name: 'Trending', url: '/search?q=x' }, NOW) === null && Core.cleanTrend({ name: '体育 · 趋势' }, NOW) === null &&
  Core.cleanTrend({ name: 'Trending in China' }, NOW) === null);
eq('1.5.89：带「超过」的帖子量也能解析', Core.trendCount('超过 1.2万 条帖子'), 12000);

function vitem(v, at) {
  return { id: '700', text: 'AI 大模型 发布 新版本', author: 'tester', views: v, createdAt: NOW - HOUR, seenAt: at || NOW };
}
let vs = Core.ingest(null, [vitem(1000)], NOW).state;
eq('首次采集记录浏览样本', vs.items['700'].viewSamples.length, 1);
eq('无第二次采样时增速为 0', vs.items['700'].velocity, 0);
vs = Core.ingest(vs, [vitem(13000, NOW + 3 * HOUR)], NOW + 3 * HOUR).state;
eq('两次有效采样算出 views/小时', vs.items['700'].velocity, 4000);
eq('升温档位', vs.items['700'].velocityTier, 'rise');
const vdup = Core.ingest(vs, [vitem(14000, NOW + 3 * HOUR + 60000)], NOW + 3 * HOUR + 60000).state;
eq('2 分钟内重复旁听不记新样本', vdup.items['700'].viewSamples.length, 2);
ok('爆发 / 平缓档位分界', Core.velocityTier(20000) === 'hot' && Core.velocityTier(1000) === 'rise' && Core.velocityTier(100) === 'normal');
ok('爆发徽标带火标', Core.velocityLabel(20000).indexOf('🔥') === 0);
ok('有增速的同帖热度更高', Core.score(Object.assign(item(8), { velocity: 5000 }), NOW) > Core.score(item(9), NOW));
const vr = Core.rank(vs, NOW + 3 * HOUR, { limit: 5 });
ok('rank 回传增速字段', vr.length === 1 && vr[0].velocity === 4000 && vr[0].velocityTier === 'rise');

// 1.5.72：浏览流速（徽标用）纯函数
const FM = 60000;
let f1 = Core.flowAppend([], NOW, 1000);
ok('1.5.72：flowAppend 首点记 [时间, 浏览量]、单点流速 0', f1.length === 1 && f1[0][0] === NOW && f1[0][1] === 1000 && Core.flowRate(f1, NOW) === 0);
f1 = Core.flowAppend(f1, NOW + 60000, 1300);
ok('1.5.72：2 分钟内只抬高末点值、不新增点', f1.length === 1 && f1[0][1] === 1300);
f1 = Core.flowAppend(f1, NOW + 3 * FM, 1200);
ok('1.5.72：浏览量未增长不记点', f1.length === 1);
f1 = Core.flowAppend(f1, NOW + 3 * FM, 1600);
ok('1.5.72：2 分钟后新增样本点', f1.length === 2 && f1[1][0] === NOW + 3 * FM && f1[1][1] === 1600);
eq('1.5.72：flowRate 按每小时新增浏览算（3 分钟 +300 = 6000/h）', Core.flowRate(f1, NOW + 3 * FM), 6000);
eq('1.5.72 / 1.5.79：flowTier 档位分界（≤100 不启动特效，>100 起流）', [0, 1, 100, 101, 2499, 2500, 11999, 12000].map(Core.flowTier).join(','), 'still,trickle,trickle,flow,flow,fast,fast,blast');
eq('1.5.72：窗口不足 10 分钟向前补参照点（10 分钟 +1500 = 9000/h）', Core.flowRate([[NOW, 1000], [NOW + 3 * FM, 1600], [NOW + 10 * FM, 2500]], NOW + 10 * FM), 9000);
eq('1.5.72：60 分钟窗口外旧点不参与（30 分钟 +1500 = 3000/h）', Core.flowRate([[NOW - 120 * FM, 100], [NOW - 30 * FM, 1000], [NOW, 2500]], NOW), 3000);
eq('1.5.72：最新样本超过 45 分钟视为过期返回 0', Core.flowRate(f1, NOW + 3 * FM + 46 * FM), 0);
eq('1.5.72：窗口内没有增长返回 0', Core.flowRate([[NOW - 20 * FM, 5000], [NOW, 5000]], NOW), 0);
let fBig = [];
for (let i = 0; i < 16; i++) fBig = Core.flowAppend(fBig, NOW + i * 3 * FM, 1000 + i * 100);
ok('1.5.72：每条帖最多保留 12 个样本点且按时间升序', fBig.length === 12 && fBig.every((p, i) => i === 0 || p[0] > fBig[i - 1][0]));
ok('1.5.72：flowClean 丢弃非法点并按时间排序', Core.flowClean([[NOW, 0], [NOW + 5, 'x'], [NOW + 10, 20], [NOW - 10, 10]]).map((p) => p[1]).join(',') === '10,20');

// 1.5.73：单点样本的均速兜底（按发帖时长均摊公开浏览量，至少按 0.5 小时）
eq('1.5.73：flowAvg 5 小时帖 1500 浏览 = 300/h', Core.flowAvg(1500, NOW - 5 * HOUR, NOW), 300);
eq('1.5.73：flowAvg 刚发 10 秒按 0.5 小时下限算（10 浏览 = 20/h）', Core.flowAvg(10, NOW - 10000, NOW), 20);
eq('1.5.73：flowAvg 无发帖时间 / 无浏览 / 时间倒挂都返回 0', [Core.flowAvg(1500, 0, NOW), Core.flowAvg(0, NOW - HOUR, NOW), Core.flowAvg(1500, NOW + 1000, NOW)].join(','), '0,0,0');
eq('1.5.73：flowAvg 40 万浏览 10 小时帖 = 4 万/h（炽爆档）', Core.flowTier(Core.flowAvg(400000, NOW - 10 * HOUR, NOW)), 'blast');

console.log('== 5. 改写记录与通知 ==');
const ent = Core.rewriteEntry(item(1), 'question', ['甲', '乙'], NOW);
eq('rewriteEntry 记录风格', ent.styleLabel, '提问互动');
eq('rewriteEntry 保留候选', ent.variants.length, 2);
ok('rewriteEntry 不存完整提示词 / Key', !/prompt|apiKey|Authorization/i.test(JSON.stringify(ent)));
const withRw = Core.withRewrite(ing2.state, ent, NOW);
eq('withRewrite 追加记录', withRw.rewrites.length, 1);
eq('withRewrite 后 summary 改写数为 1', Core.summary(withRw, NOW).rewritten, 1);
ok('withRewrite 最多留 60 条', (() => {
  let s = ing2.state;
  for (let i = 0; i < 70; i++) s = Core.withRewrite(s, ent, NOW);
  return s.rewrites.length === 60;
})());
const nt = Core.notifyText({ today: 12 }, { text: '最热的一条' });
ok('notifyText 带条数与边界说明', /12 条/.test(nt.message) && /不主动向 X 发请求/.test(nt.contextMessage));

// ---------------------------------------------------------------- 6. 接线与合规
console.log('== 6. 接线 / 版本 / 合规资料 ==');
eq('manifest 版本 1.5.91', CUR, '1.5.91');
eq('permissions 仍 9 项', manifest.permissions.length, 9);
eq('host_permissions 仍 34 条', manifest.host_permissions.length, 34);
eq('content_scripts 仍 3 段', manifest.content_scripts.length, 3);
const mainJs = manifest.content_scripts[1].js, isoJs = manifest.content_scripts[2].js;
ok('MAIN 段注入 hot-core 后再注入 hot-capture', mainJs.includes('hot-core.js') && mainJs.includes('hot-capture.js') &&
  mainJs.indexOf('hot-core.js') < mainJs.indexOf('hot-capture.js'));
ok('ISOLATED 段注入 hot-core / hot-watch', isoJs.includes('hot-core.js') && isoJs.includes('hot-watch.js') &&
  isoJs.indexOf('hot-core.js') < isoJs.indexOf('hot-watch.js'));
ok('第三段以 creator.js 打头，注入增长角标样式且互粉脚本已下线', isoJs[0] === 'creator.js' &&
  !isoJs.some((f) => f.indexOf('follow-') === 0) && manifest.content_scripts[2].css[0] === 'growth-hints.css');
ok('MAIN 段仍 document_start / MAIN world', manifest.content_scripts[1].run_at === 'document_start' &&
  manifest.content_scripts[1].world === 'MAIN');
['hot-core.js', 'hot-capture.js', 'hot-watch.js', 'hot.html', 'hot.js'].forEach((f) => ok('新文件存在 ' + f, exists(f)));
const popHtml = read('popup.html'), popJs = read('popup.js'), hotHtml = read('hot.html'), hotJs = read('hot.js');
const bgSrc = read('background.js'), capture = read('hot-capture.js'), watch = read('hot-watch.js') + read('hot-reader.js');
const listing = JSON.parse(read('store/listing.json')), readme = read('README.md');
ok('弹窗有今日热点入口', /id="openHot"/.test(popHtml) && /今日热点/.test(popHtml));
ok('弹窗入口在增长卡之后、行情之前', popHtml.indexOf('id="openGrowth"') < popHtml.indexOf('id="openHot"') &&
  popHtml.indexOf('id="openHot"') < popHtml.indexOf('id="pricePanel"'));
ok('弹窗 AI 设置里有 hotPrompt 输入框与恢复默认', /id="hotPrompt"/.test(popHtml) && /id="resetHot"/.test(popHtml));
ok('弹窗引用 hot-core.js 且在 popup.js 之前', /<script src="hot-core\.js"><\/script>/.test(popHtml) &&
  popHtml.indexOf('<script src="hot-core.js"></script>') < popHtml.indexOf('<script src="popup.js"></script>'));
ok('popup.js 读写 hotPrompt 与打开 hot.html', /hotPrompt: promptToStore\('hotPrompt'\)/.test(popJs) &&
  /renderPrompt\('hotPrompt', s\.hotPrompt\)/.test(popJs) && /getURL\('hot\.html'\)/.test(popJs) &&
  /loadHot\(\)/.test(popJs) && /DEFAULT_HOT_PROMPT/.test(popJs));
ok('hot.html 先引 hot-core 再引 hot.js', hotHtml.indexOf('<script src="hot-core.js"></script>') < hotHtml.indexOf('<script src="hot.js"></script>'));
ok('hot.html 有定时 / 题材 / 改写 / 手动发送说明', /cfgInterval/.test(hotHtml) && /topicChips/.test(hotHtml) &&
  /rwGo/.test(hotHtml) && /手动完成/.test(hotHtml));
ok('hot.js 版本兜底 v' + CUR, /return '1\.5\.91'/.test(hotJs));
ok('hot.js 全用事件委托，不重复绑定', /document\.addEventListener\('click'/.test(hotJs) &&
  !/getElementById\('rwGo'\)\.addEventListener/.test(hotJs));
ok('hot.js 发 X 只走 intent 预填，由用户手动发送', /x\.com\/intent\/tweet\?text=/.test(hotJs));
ok('hot.js 不读取 Key / 不主动请求 X', !/apiKey|Authorization|ct0/.test(hotJs) && !/fetch\(/.test(hotJs));
ok('后台 getGrokConfig 读 hotPrompt', /\['commentPrompt', 'verifyPrompt', 'hotPrompt', 'commentCount',/.test(bgSrc) &&
  /hotPrompt: pref\.hotPrompt/.test(bgSrc));
ok('后台有 HOT_ 路由与定时 alarm', /if \(!msg \|\| !\/\^HOT_\/\.test/.test(bgSrc) && /tapeHotScan/.test(bgSrc));
ok('后台改写优先 DeepSeek 且没 Key 不调用', /if \(ds\) return 'deepseek'/.test(bgSrc) && /还没有填 AI API Key/.test(bgSrc));
ok('后台扫描只发内部消息，不 fetch X', !/fetch\(['"]https:\/\/x\.com/.test(bgSrc.slice(bgSrc.indexOf('(function hotModule'))));
ok('MAIN 采集不发请求 / 不读凭证', /res\.clone\(\)\.text\(\)/.test(capture) &&
  !/document\.cookie|getResponseHeader|getRequestHeader|headers\.get\(['"](authorization|ct0|cookie)/i.test(capture) && !/fetch\(['"]https:/.test(capture));
ok('MAIN 采集用 postMessage 且范围限 X GraphQL 响应', /__tapeHot/.test(capture) && /\/i\/api\/graphql\//.test(capture));
ok('ISOLATED 桥不注入 DOM、不发请求', !/appendChild|insertAdjacentHTML|createElement/.test(watch) && !/fetch\(/.test(watch));
ok('ISOLATED 桥响应 HOT_SCAN 并节流补扫', /msg\.type !== 'HOT_SCAN'/.test(watch) && /setInterval/.test(watch) &&
  /scroll/.test(watch) && /sendIngest/.test(watch));
ok('hot.html 有趋势词区与三档流速徽标样式', /id="secTrends"/.test(hotHtml) && /id="trendList"/.test(hotHtml) &&
  /vel-hot/.test(hotHtml) && /vel-rise/.test(hotHtml) && /vel-normal/.test(hotHtml));
ok('hot.js 渲染趋势词升降新与流速徽标', /renderTrends/.test(hotJs) && /x\.change === 'up'/.test(hotJs) &&
  /velocityLabel/.test(hotJs) && /state\.trends/.test(hotJs));
ok('1.5.59：趋势词只读采集扩展到任意 X 页面（首页右栏也可采），且不注入 DOM / 不发请求', /data-testid="trend"/.test(watch) &&
  /HOT_TRENDS/.test(watch) && /TAPEHOT_TRENDS/.test(watch) && !/path\.indexOf\('\/explore'\)/.test(watch) &&
  !/appendChild|insertAdjacentHTML|createElement/.test(watch) && !/fetch\(/.test(watch));
ok('1.5.59：趋势扫描跳过推广位并解析分类 / 帖子量', /Promoted\|推广\|赞助\|广告/.test(watch) && /posts\?/.test(watch) && /category/.test(watch));
ok('HOT_SCAN 回包带趋势词条数', /trends: trends\.length/.test(watch));
ok('1.5.60：时间线没有浏览数时用 hot-watch 汇总的本页映射读取浏览量', /__tapeViews/.test(watch) && /function noteViews\(/.test(watch) && /tapeHotStateV1/.test(watch) && /tp-views-updated/.test(watch) && /TAPEHOT_DIAG/.test(watch) &&
  /wbxLocalViews/.test(read('content.js')) && /wbxArticleViews/.test(read('content.js')) && /wbxStatusId/.test(read('content.js')) && /window\.__tapeViews/.test(read('content.js')));
ok('1.5.60：被动旁听放宽单响应上限并兼容新字段写法', /MAX_ITEMS = 160/.test(capture) && /MAX_BYTES = 32 \* 1024 \* 1024/.test(capture) && /MAX_DEPTH = 24/.test(capture) &&
  /core\.screen_name/.test(capture) && /legacy\.ext_views/.test(capture));
ok('1.5.60：正文文本不参与浏览量匹配（防把帖子内容里的数字误当浏览数）', /closest\('\[data-testid="tweetText"\]'\)/.test(read('content.js')) && /length > 40/.test(read('content.js')));
ok('1.5.61：浏览量按 rest_id + views.count 独立收集（不依赖正文节点）并发 TAPEHOT_VIEWS', /function collectViews\(/.test(capture) && /function pushView\(/.test(capture) && /v\.views\.count/.test(capture) && /TAPEHOT_VIEWS/.test(capture) && /TAPEHOT_VIEWS/.test(watch) && /d\.type === 'TAPEHOT_VIEWS'/.test(watch) && /noteViews\(d\.items\)/.test(watch));
ok('1.5.61：SSR 首屏内联 value:"..." 数据只读提取浏览量（不发请求）', /extractSsrHtml/.test(capture) && /scanSsrViews/.test(capture) && /scripts\[i\]\.textContent/.test(capture) && !/fetch\(location/.test(capture));
ok('1.5.61：操作栏按 data-engagement-action / aria-label 定位，徽标插在点赞之后', /data-engagement-action="reply"/.test(read('content.js')) && /data-engagement-action="like"/.test(read('content.js')) && /function wbxLikeSlot/.test(read('content.js')) && /function wbxTrailingSlot/.test(read('content.js')) && /likeSlot\.nextSibling/.test(read('content.js')));
ok('1.5.72：浏览流速采样 → 徽标流光 / 速度小字接线（hot-core / hot-watch / x-enhance / CSS）',
  /function flowAppend/.test(read('hot-core.js')) && /function flowRate/.test(read('hot-core.js')) && /function flowTier/.test(read('hot-core.js')) &&
  /window\.__tapeFlow/.test(watch) && /tapeViewFlowV1/.test(watch) && /function noteFlow/.test(watch) && /function flowMerge/.test(watch) && /FLOW_KEEP_ITEMS/.test(watch) && /persistFlowSoon/.test(watch) &&
  /wbxArticleFlow/.test(read('content.js')) && /wbxFlowTier/.test(read('content.js')) && /wbxFlowDur/.test(read('content.js')) && /wbxFmtRate/.test(read('content.js')) && /window\.__tapeFlow/.test(read('content.js')) &&
  /data-wbx-flow/.test(read('content.js')) && /wbx-vrate/.test(read('content.js')) && /--wbx-vdur/.test(read('content.js')) && /--wbx-vshine/.test(read('content.js')) &&
  /wbxFlowSweep/.test(read('tapepost.css')) && /wbxFlowPulse/.test(read('tapepost.css')) && /\.wbx-vrate/.test(read('tapepost.css')) && /prefers-reduced-motion/.test(read('tapepost.css')));
ok('1.5.73：流速样式重做 + 均速兜底 + 头像下粉丝数接线（hot-core / hot-watch / x-enhance / avatar-fire / CSS）',
  /function flowAvg/.test(read('hot-core.js')) && /flowAvg: flowAvg/.test(read('hot-core.js')) &&
  /viewSamples/.test(watch) && /hotMerged/.test(watch) &&
  /wbxPostedAt/.test(read('content.js')) && /wbxArticleFlowInfo/.test(read('content.js')) && /flowAvg/.test(read('content.js')) &&
  /info\.mode === 'live' \? '↑' : '≈'/.test(read('content.js')) && /wbx-vico/.test(read('content.js')) && /data-mode/.test(read('content.js')) &&
  /均速 ≈/.test(read('content.js')) && /线性渐变|linear-gradient\(180deg,rgb\(/i.test(read('content.js')) && /--wbx-vts/.test(read('content.js')) &&
  /\.wbx-vico/.test(read('tapepost.css')) && /\.wbx-vrate::before/.test(read('tapepost.css')) && /\[data-flow="blast"\]/.test(read('tapepost.css')) &&
  /function fmtFans/.test(read('avatar-fire.js')) && /万粉/.test(read('avatar-fire.js')) && /tp-fire-fans/.test(read('avatar-fire.js')) && /\.tp-fire-fans/.test(read('tapepost.css')));
ok('1.5.74：头像下粉丝数标签改用 k / 万 单位（<1 千原数，1 千~1 万 x.xk，≥1 万 x.x万 / ≥1 亿 x.x亿）',
  /function fmtFans/.test(read('avatar-fire.js')) && /n >= 1000/.test(read('avatar-fire.js')) && /\+ 'k粉'/.test(read('avatar-fire.js')) &&
  /\+ '万粉'/.test(read('avatar-fire.js')) && /\+ '亿粉'/.test(read('avatar-fire.js')) && /\+ '粉'/.test(read('avatar-fire.js')));
ok('1.5.75：悬浮资料卡（HoverCard）里头像不显示粉丝胶囊（不挡名字）、星级移到头像右侧', /\[data-testid="HoverCard"\]/.test(read('avatar-fire.js')) && /const inCard = !!host\.closest\?\.\(/.test(read('avatar-fire.js')) &&
  /const fans = inCard \? '' : fmtFans\(total\);/.test(read('avatar-fire.js')) && /function cardStars\(tier\)/.test(read('avatar-fire.js')) &&
  /if \(inCard\) return;/.test(read('avatar-fire.js')) && /if \(inCard && tier\) host\.append\(cardStars\(tier\)\);/.test(read('avatar-fire.js')) &&
  /\.tp-fire-host > svg\.tp-card-stars/.test(read('tapepost.css')) && /\.tp-card-stars \.tp-rank-star/.test(read('tapepost.css')));
ok('1.5.76：成员类别 / 关键词标注（member-tags 规则 + 成员页卡片 + X 列表头像下标签）',
  /tpMemberTagsV1/.test(read('member-tags.js')) && /function autoMeta/.test(read('member-tags.js')) && /function meta\(handle, override, isMember, bio\)/.test(read('member-tags.js')) &&
  /globalThis\.TapeMemberTags = api/.test(read('member-tags.js')) && /member-card/.test(read('members.js')) && /renderCats\(/.test(read('members.js')) &&
  /tag-editor/.test(read('members.js')) && /TapeMemberTags/.test(read('members.js')) && /member-tags\.js/.test(read('members.html')) &&
  /tagApi = globalThis\.TapeMemberTags/.test(read('avatar-fire.js')) && /\[data-testid="UserCell"\]/.test(read('avatar-fire.js')) && /tp-fire-tags/.test(read('avatar-fire.js')) &&
  /\.tp-fire-host > \.tp-fire-tags\{/.test(read('tapepost.css')) && /\.tp-fire-host > \.tp-fire-fans \+ \.tp-fire-tags/.test(read('tapepost.css')) &&
  /member-tags\.js/.test(JSON.stringify(manifest.content_scripts[2].js)) && /m-avatar/.test(read('members.css')));
ok('1.5.79：流速 >100/h 才启动红光特效、越大越鲜红越快（x-enhance / hot-core / CSS）',
  /function wbxFlowGlow/.test(read('content.js')) && /n <= 100\) return 'trickle'/.test(read('content.js')) && /n <= 100\) return 0/.test(read('content.js')) && /Math\.log\(n \/ 100\)/.test(read('content.js')) && /Math\.pow\(n \/ 100, 0\.41\)/.test(read('content.js')) &&
  /function wbxFlowDur/.test(read('content.js')) && /--wbx-vglow/.test(read('content.js')) && /--wbx-vgb/.test(read('content.js')) && /--wbx-vpulse/.test(read('content.js')) &&
  /\[data-flow="flow"\]::before/.test(read('tapepost.css')) && /--wbx-vglow/.test(read('tapepost.css')) && /--wbx-vpulse/.test(read('tapepost.css')) &&
  /calc\(var\(--wbx-vgb/.test(read('tapepost.css')) && /tiers: \[100, 2500, 12000\]/.test(read('hot-core.js')));
ok('1.5.80：标签覆盖时间线所有账号（普通用户兜底）、信息流标签放作者名字行', /id:'user', label:'普通用户'/.test(read('member-tags.js')) && /isMember === false \? 'user' : 'member'/.test(read('member-tags.js')) &&
  /const tweet = !inCard && !inList && size === 'feed' \? host\.closest\?\.\('article\[data-testid="tweet"\]'\) : null;/.test(read('avatar-fire.js')) &&
  /function nameAnchor\(tweet, handle\)/.test(read('avatar-fire.js')) && /\[data-testid="User-Name"\] a\[href\]/.test(read('avatar-fire.js')) &&
  /anchor\.insertAdjacentElement\('afterend', tag\)/.test(read('avatar-fire.js')) && /\.tp-fire-tags\[data-place="name"\]\{/.test(read('tapepost.css')) &&
  /\.tp-fire-tags > \.tp-tag-cat\{/.test(read('tapepost.css')) && /\.tp-fire-tags\[data-cat="user"\] > \.tp-tag-cat\{/.test(read('tapepost.css')));
ok('1.5.81：万粉以上粉丝数标签底色渐变红（avatar-fire / CSS）', /const fansHot = !inCard && total != null && total >= 10000 \? '1' : '0';/.test(read('avatar-fire.js')) && /label\.dataset\.hot = fansHot;/.test(read('avatar-fire.js')) && /oldFans\.dataset\.hot === fansHot/.test(read('avatar-fire.js')) && /\.tp-fire-host > \.tp-fire-fans\[data-hot="1"\]\{/.test(read('tapepost.css')) && /background:linear-gradient\(180deg,#ff5f45 0%,#e9142c 52%,#9c0b22 100%\)!important/.test(read('tapepost.css')) && /\.tp-fire-host > \.tp-fire-fans\[data-hot="1"\]\[data-size="profile"\]\{/.test(read('tapepost.css')));
ok('1.5.82：类别与关键词拆成独立胶囊、宽度随字数自适应、关键词各自配色', /function kwColors\(keywords, categoryColor\)/.test(read('member-tags.js')) && /const KW_PALETTE = \['#60a5fa','#f472b6','#4ade80','#facc15','#c084fc','#fb923c','#2dd4bf','#f87171'\];/.test(read('member-tags.js')) && /keywordColors:kwColors\(keywords, cat\.color\), auto:false/.test(read('member-tags.js')) && /function tagParts\(tagInfo\)/.test(read('avatar-fire.js')) && /cat\.className = 'tp-tag tp-tag-cat'/.test(read('avatar-fire.js')) && /kw\.className = 'tp-tag tp-tag-kw'/.test(read('avatar-fire.js')) && /kw\.style\.setProperty\('--tp-kw', p\.color\)/.test(read('avatar-fire.js')) && /\.tp-fire-tags > \.tp-tag\{[^}]*width:auto!important;max-width:none!important/.test(read('tapepost.css')) && /\.tp-fire-tags > \.tp-tag-kw\{[^}]*var\(--tp-kw/.test(read('tapepost.css')) && /\.tp-fire-tags > \.tp-tag-cat\{[^}]*var\(--tp-cat/.test(read('tapepost.css')) && /var\(--tp-kw/.test(read('members.css')));
ok('X 维持原生布局，无列宽开关或包装层改写', ['content.js','tapepost.css','popup.html','popup.js'].every(file => !/layoutXWide|xWide|data-tpw-group|data-tpw-nav|--tpw-col-w|wbx-x-wide/.test(read(file))));
eq('listing 版本与 manifest 一致', listing.version, CUR);
const changelog = JSON.parse(read('store/CHANGELOG.json'));
ok('更新日志首条为 1.5.91 去 BEM 帽子 + 弹窗精简 + 保留 1.5.90 自动复制移除 / 1.5.89 爆款雷达 / 1.5.88 文案整改 / 1.5.87 合规 / 1.5.86 头像火圈修复 / 1.5.85 互粉下线条目', String(changelog[0]).startsWith('【1.5.91') &&
  /BEM 帽子/.test(changelog[0]) && /更多设置/.test(changelog[0]) &&
  String(changelog[1]).startsWith('【1.5.90') && /自动复制/.test(changelog[1]) &&
  String(changelog[2]).startsWith('【1.5.89') && /爆款雷达/.test(changelog[2]) &&
  String(changelog[3]).startsWith('【1.5.88') && /平台名称/.test(changelog[3]) &&
  String(changelog[4]).startsWith('【1.5.87') && /Keyword Spam|关键词/.test(changelog[4]) &&
  String(changelog[5]).startsWith('【1.5.86') && /runCapture/.test(changelog[5]) && /avatar-counts\.js/.test(changelog[5]) && /63 文件/.test(changelog[5]) &&
  changelog.some((x) => String(x).startsWith('【1.5.85') && /互粉管理/.test(x)) &&
  changelog.some((x) => String(x).startsWith('【1.5.81')) &&
  changelog.some((x) => String(x).startsWith('【1.5.80')) &&
  changelog.some((x) => String(x).startsWith('【1.5.79')) &&
  changelog.some((x) => String(x).startsWith('【1.5.78')) &&
  changelog.some((x) => String(x).startsWith('【1.5.77')) &&
  changelog.some((x) => String(x).startsWith('【1.5.76')) &&
  changelog.some((x) => String(x).startsWith('【1.5.75')) &&
  changelog.some((x) => String(x).startsWith('【1.5.74')) &&
  changelog.some((x) => String(x).startsWith('【1.5.73')) &&
  changelog.some((x) => String(x).startsWith('【1.5.72')) &&
  changelog.some((x) => String(x).startsWith('【1.5.50')) &&
  changelog.some((x) => String(x).startsWith('【1.5.40') && /趋势词/.test(x)) &&
  changelog.some((x) => String(x).startsWith('【1.5.39') && /上下文评论/.test(x)) &&
  changelog.some((x) => String(x).startsWith('【1.5.38') && /题材/.test(x)));
ok('商店详细描述已改为纯功能说明（段落式、无版本印记、无关键词串、无过期功能字样）', Array.isArray(listing.detailed_description) && listing.detailed_description.length >= 4 &&
  !/【1\.5\./.test(listing.detailed_description.join('\n')) && !/互F|速批量取F|破万粉|240 万浏览/.test(listing.detailed_description.join('\n')) &&
  listing.summary_132.length <= 132 && listing.manifest_description_132 === listing.summary_132 &&
  !/互F|速批量取F/.test(listing.summary_132));
ok('上架资料各理由同步 ' + CUR + ' 并保留 1.5.48 / 1.5.41 / 1.5.40 / 1.5.39 历史条目', listing.host_access_justification.startsWith('【' + CUR + ' 补充') && /【1\.5\.48 补充/.test(listing.host_access_justification) &&
  /1\.5\.41/.test(listing.permission_justifications.storage) && /1\.5\.41/.test(listing.data_usage_form_answers) &&
  /【1\.5\.41】无新增第三方接收方/.test(listing.data_use_disclosure.third_party_data_recipients) &&
  /【1\.5\.40 补充/.test(listing.host_access_justification));
ok('发布清单指向 1.5.91 包 / 63 文件', listing.pre_submit_checklist.some((x) => /TapePost_1\.5\.91_store\.zip（63 文件/.test(x)));
ok('README 有 1.5.41 / 1.5.40 / 1.5.39 章节并保留 39 文件历史口径', /### 1\.5\.41：/.test(readme) && /### 1\.5\.40：/.test(readme) && /### 1\.5\.39：/.test(readme) && /### 1\.5\.38：新增「今日热点」/.test(readme) && /39 个文件/.test(readme));
const privs = ['docs/privacy.html', 'store/privacy-site/index.html', path.join(DIR, '..', 'vote-ledger', 'privacy.html')]
  .filter(exists).map(read);
privs.forEach((p, i) => {
  ok('隐私政策副本 ' + (i + 1) + ' 适用版本 1.5.91', /适用版本：1\.5\.91/.test(p));
  ok('隐私政策副本 ' + (i + 1) + ' 披露今日热点数据边界', /1\.5\.38 今日热点/.test(p) &&
    /不主动发请求/.test(p) && /不读取 Authorization/.test(p) && /x\.com\/intent\/tweet/.test(p) &&
    /手动点发送/.test(p) && /可一键清空/.test(p));
  ok('隐私政策副本 ' + (i + 1) + ' 保留旧版页脚日期', /Last updated: 2026-11-22/.test(p));
});
const tutPath = '/Users/kentermacbook/Documents/Obsidian Vault/文章创作/X文章/TapePost信仰者工具小白教程-2026-11-14.md';
if (fs.existsSync(tutPath)) {
  const tut = fs.readFileSync(tutPath, 'utf8');
  ok('Obsidian 教程版本与 1.5.90 / V2.0 / 今日热点章节', /version: 1\.5\.90/.test(tut) && /适用版本：\*\*v1\.5\.90\*\*/.test(tut) && /十二·五十七、1\.5\.90/.test(tut) && /十二·五十六、1\.5\.89/.test(tut) && /十二·五十五、1\.5\.88/.test(tut) && /十二·五十四、1\.5\.87/.test(tut) && /十二·五十三、1\.5\.86/.test(tut) && /十二·五十二、1\.5\.85/.test(tut) && /十二·五十一、1\.5\.84/.test(tut) && /十二·五十、1\.5\.83/.test(tut) && /十二·四十九、1\.5\.82/.test(tut) && /十二·四十八、1\.5\.81/.test(tut) && /十二·四十七、1\.5\.80/.test(tut) && /十二·四十六、1\.5\.79/.test(tut) && /十二·四十五、1\.5\.78/.test(tut) && /十二·四十四、1\.5\.77/.test(tut) && /十二·四十三、1\.5\.76/.test(tut) && /十二·四十二、1\.5\.75/.test(tut) && /十二·四十一、1\.5\.74/.test(tut) && /十二·四十、1\.5\.73/.test(tut) && /十二·三十九、1\.5\.72/.test(tut) && /十二·三十八、1\.5\.71/.test(tut) && /十二·三十七、1\.5\.70/.test(tut) && /十二·三十六、1\.5\.69/.test(tut) && /十二·三十五、1\.5\.68/.test(tut) &&
    /1\.5\.41 新玩法：多站视频下载/.test(tut) && /1\.5\.40 新玩法：热点趋势词/.test(tut) && /1\.5\.39 新玩法：智能互动助手 V2\.0/.test(tut) && /1\.5\.38 新玩法：今日热点/.test(tut));
}

// ---------------------------------------------------------------- 7. MAIN world 采集模拟
console.log('== 7. MAIN world 被动采集离线模拟 ==');
async function captureChecks() {
  const posted = [];
  let fakeFetchCalls = 0;
  const payload = {
    data: { home: { home_timeline_urt: { instructions: [{ entries: [
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '1800000000000000001',
        legacy: { id_str: '1800000000000000001', full_text: 'AI 大模型今天发布了新版本',
          created_at: 'Wed Oct 10 20:19:24 +0000 2018', favorite_count: 1200, retweet_count: 300,
          reply_count: 90, user: { screen_name: 'alice', name: 'Alice' } },
        core: { user_results: { result: { legacy: { screen_name: 'alice', name: 'Alice' } } } },
        views: { count: '90000' }
      } } } } },
      { content: { itemContent: { tweet_results: { result: {
        rest_id: '1800000000000000002',
        legacy: { id_str: '1800000000000000002', full_text: 'BTC 又创新高，链上数据怎么看',
          favorite_count: 40, retweet_count: 5, reply_count: 2 }
      } } } } }
    ] }] } } },
    trends: { trend_results: [
      { trend: { __typename: 'TimelineTrend', name: '#AI', trend_url: '/search?q=%23AI', tweet_count: '12.3K posts' } },
      { trend: { __typename: 'TimelineTrend', name: 'Promo', trend_url: '/search?q=promo', promoted_content: {} } }
    ] }
  };
  const res = {
    headers: { get: () => 'application/json' },
    clone: () => ({ text: () => Promise.resolve(JSON.stringify(payload)) })
  };
  const XHR = function () {};
  XHR.prototype = { open() {}, send() {}, addEventListener() {} };
  const win = {
    HotCore: Core,
    addEventListener() {},
    postMessage(msg) { posted.push(msg); },
    fetch: function () { fakeFetchCalls++; return Promise.resolve(res); },
    XMLHttpRequest: XHR
  };
  const ctx = {
    window: win, document: { addEventListener() {}, hidden: false }, WeakSet, JSON, Object, Array,
    String, Number, Math, Date, RegExp, Error, Promise,
    setTimeout, clearTimeout, console
  };
  ctx.window.window = win;
  vm.createContext(ctx);
  vm.runInContext(read('hot-capture.js'), ctx);
  ok('采集器挂载去重标记', win.__tapeHotCapture === true);
  await win.fetch('https://x.com/i/api/graphql/Abc/HomeTimeline', { method: 'GET' });
  await new Promise((r) => setTimeout(r, 700));
  eq('采集器没有主动发请求（只是包装原 fetch）', fakeFetchCalls, 1);
  const data = posted.filter((m) => m && m.type === 'TAPEHOT_DATA');
  ok('采集器向桥接层送出一批公开帖子', data.length >= 1 && data[0].items.length === 2);
  const first = data.length ? data[0].items[0] : {};
  eq('采集到推文 id', first.id, '1800000000000000001');
  eq('采集到作者', first.author, 'alice');
  eq('采集到点赞数', first.likes, 1200);
  eq('采集到浏览量', first.views, 90000);
  ok('采集数据不含凭证字段', !/authorization|ct0|cookie|bearer/i.test(JSON.stringify(data)));
  const tdata = posted.filter((m) => m && m.type === 'TAPEHOT_TRENDS');
  ok('1.5.59：旁听到 X 榜单趋势节点并单独发出（推广位被跳过）', tdata.length >= 1 && tdata[0].items.length === 1 && tdata[0].items[0].name === '#AI' && tdata[0].items[0].count === '12.3K posts');
  await win.fetch('https://x.com/i/api/1.1/other', {});
  await new Promise((r) => setTimeout(r, 600));
  ok('非 GraphQL 响应不采集', posted.filter((m) => m && m.type === 'TAPEHOT_DATA').length === data.length);
}

// ---------------------------------------------------------------- 8. 后台 HOT 路由离线模拟
console.log('== 8. 后台消息路由 / 定时 / 改写离线模拟 ==');
async function bgChecks() {
  const K = 'tapeHotStateV1';
  const db = Object.create(null);
  const alarms = [], notifications = [], onMessage = [], onAlarm = [], created = [];
  const calls = [];
  const chrome = {
    runtime: {
      lastError: null,
      getManifest: () => ({ version: CUR }),
      getURL: (f) => 'chrome-extension://test/' + f,
      onMessage: { addListener: (f) => onMessage.push(f) },
      onInstalled: { addListener() {} }, onStartup: { addListener() {} }
    },
    storage: { local: {
      get(keys, cb) {
        const o = {};
        (Array.isArray(keys) ? keys : [keys]).forEach((k) => { if (db[k] !== undefined) o[k] = db[k]; });
        cb(o);
      },
      set(obj, cb) { Object.keys(obj).forEach((k) => { db[k] = obj[k]; }); if (cb) cb(); },
      remove(keys, cb) { (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete db[k]); if (cb) cb(); }
    }, sync: { get(keys, cb) { cb({}); } } },
    alarms: {
      create: (name, info) => { const i = alarms.findIndex((x) => x.name === name); if (i >= 0) alarms.splice(i, 1); alarms.push({ name, info }); return Promise.resolve(); },
      clear: (name, cb) => { const i = alarms.findIndex((a) => a.name === name); if (i >= 0) alarms.splice(i, 1); if (cb) cb(); },
      onAlarm: { addListener: (f) => onAlarm.push(f) }
    },
    notifications: {
      create: (id, opts, cb) => { notifications.push({ id, opts }); if (cb) cb(); },
      clear: (id, cb) => { if (cb) cb(); },
      onClicked: { addListener() {} }
    },
    tabs: {
      query: () => Promise.resolve([{ id: 7 }, { id: 8 }]),
      sendMessage: (id, msg, cb) => { calls.push({ id, msg }); cb({ ok: true, scanned: 3 }); },
      create: (opt, cb) => { created.push(opt); if (cb) cb(); }
    }
  };
  const ctx = {
    chrome, HotCore: Core, importScripts() {}, Promise, Object, Array, String, Number, Math,
    // 让后台和固定日期的样本共用时钟，避免样本被真实日期淘汰。
    Date: class extends Date { static now() { return NOW; } },
    JSON, RegExp, Error, WeakSet, setTimeout, clearTimeout, console,
    guardedResponse(raw) {
      let done = false;
      return function (p) { if (done) return; done = true; raw(p); };
    },
    getGrokConfig: () => Promise.resolve({
      grokMode: 'deepseek', deepseekApiKey: 'sk-test', grokApiKey: '',
      hotPrompt: '', aiProvider: 'deepseek', deepseekModel: 'deepseek-v4-flash', deepseekJsonMode: true
    }),
    callGrok: (messages, max, cfg) => {
      ctx.__ai = { messages, max, cfg };
      return Promise.resolve({ text: '{"variants":["改写一","改写二","改写三"]}', model: 'deepseek-v4-flash' });
    }
  };
  vm.createContext(ctx);
  const src = read('background.js');
  const start = src.indexOf('/* =====================================================================\n * 1.5.38：今日热点');
  ok('后台 hotModule 片段可定位', start > 0);
  for (const file of ['src/core/creator.js', 'src/background/local-store.js', 'src/background/tasks.js', 'src/background/creator.js']) {
    vm.runInContext(read(file), ctx);
  }
  vm.runInContext(read('src/background/hot.js'), ctx);
  await new Promise((r) => setTimeout(r, 40));   // 等启动时的 ensureHotAlarm 落地
  function call(type, extra) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('HOT 消息超时: ' + type)), 3000);
      let replied = false;
      const sendResponse = (r) => { if (replied) return; replied = true; clearTimeout(timer); resolve(r); };
      onMessage.forEach((f) => f(Object.assign({ type }, extra || {}), {}, sendResponse));
    });
  }
  ok('hotModule 注册独立 onMessage 监听器', onMessage.length === 1);
  ok('启动时创建定时 alarm（默认 30 分钟）', alarms.some((a) => a.name === 'tapeHotScan' && a.info.periodInMinutes === 30));
  const s0 = await call('HOT_STATE');
  ok('HOT_STATE 返回摘要与供应商', s0.ok && s0.summary.total === 0 && s0.provider === 'deepseek' && s0.hasPrompt === false);
  const ing = await call('HOT_INGEST', { items: [item(1), item(2, { id: '2', text: 'BTC 突破新高，链上数据', topic: 'crypto' })] });
  ok('HOT_INGEST 新增并落盘', ing.ok && ing.added === 2 && db[K] && Object.keys(db[K].items).length === 2);
  const list = await call('HOT_LIST', { topic: 'all', sort: 'hot', limit: 20 });
  ok('HOT_LIST 返回榜单与题材', list.ok && list.items.length === 2 && list.items.some((x) => x.topic === 'crypto'));
  const filtered = await call('HOT_LIST', { topic: 'crypto', limit: 20 });
  eq('HOT_LIST 题材筛选生效', filtered.items.length, 1);
  const trMsg = await call('HOT_TRENDS', { items: [{ name: '#AI', rank: 1 }, { name: 'DeepSeek', rank: 2 }] });
  ok('HOT_TRENDS 只读采集后落本机快照', trMsg.ok && trMsg.added === 2 && db[K].trends.snapshots.length === 1);
  const lTrend = await call('HOT_LIST', { topic: 'all', limit: 20 });
  ok('HOT_LIST 回传趋势词与摘要', lTrend.ok && lTrend.trends.length === 2 && lTrend.trendSummary.count === 2);
  const radarRes = await call('HOT_RADAR', { trendLimit: 5, postLimit: 3 });
  ok('1.5.59：HOT_RADAR 返回趋势榜 + 关联帖子 + 本机热门兜底', radarRes.ok && radarRes.trends.length === 2 &&
    radarRes.trends.some((t) => t.name === '#AI' && t.posts.some((p) => p.id === '1')) && radarRes.topPosts.length >= 1);
  const scan = await call('HOT_SCAN');
  ok('HOT_SCAN 只向 X 标签发内部消息', scan.ok && scan.tabs === 2 && scan.scanned === 6 &&
    calls.length === 2 && calls.every((c) => c.msg.type === 'HOT_SCAN'));
  ok('HOT_SCAN 更新 lastScanAt', db[K].lastScanAt > 0);
  const conf = await call('HOT_CONFIG', { config: { intervalMinutes: 60, enabled: true, notify: true } });
  ok('HOT_CONFIG 保存并重建 alarm', conf.ok && conf.summary.config.intervalMinutes === 60 &&
    alarms.some((a) => a.name === 'tapeHotScan' && a.info.periodInMinutes === 60));
  const rw = await call('HOT_REWRITE', { id: '1', style: 'question', extra: '口语化一点' });
  ok('HOT_REWRITE 用 DeepSeek 返回 3 条候选', rw.ok && rw.provider === 'deepseek' && rw.variants.length === 3 && rw.variants[0] === '改写一');
  ok('改写提示词替换占位符并带上附加要求', /提问互动/.test(ctx.__ai.messages[1].content) &&
    /口语化一点/.test(ctx.__ai.messages[1].content) && /AI 大模型/.test(ctx.__ai.messages[1].content) &&
    ctx.__ai.cfg.aiProvider === 'deepseek');
  ok('改写记录落本机且不存 Key', db[K].rewrites.length === 1 && !/sk-test/.test(JSON.stringify(db[K].rewrites)));
  const rws = await call('HOT_REWRITES');
  ok('HOT_REWRITES 返回记录', rws.ok && rws.entries.length === 1);
  const off = await call('HOT_CONFIG', { config: { enabled: false } });
  ok('关闭定时后移除 alarm', off.ok && !alarms.some((a) => a.name === 'tapeHotScan'));
  const skipped = await call('HOT_INGEST', { items: [item(3, { id: '3' })] });
  ok('关闭定时后被动旁听不再写本机榜单', skipped.skipped === true && Object.keys(db[K].items).length === 2);
  const skippedTrend = await call('HOT_TRENDS', { items: [{ name: '不该落盘', rank: 1 }] });
  ok('关闭定时后趋势词也不落盘', skippedTrend.skipped === true && db[K].trends.snapshots.length === 1);
  await call('HOT_SCAN');
  const allowed = await call('HOT_INGEST', { items: [item(4, { id: '4' })] });
  ok('用户点立即检索后的 30 秒窗口允许补采', allowed.added === 1 && Object.keys(db[K].items).length === 3);
  const cleared = await call('HOT_CLEAR');
  ok('HOT_CLEAR 清空榜单与改写记录但保留配置', cleared.ok && cleared.summary.total === 0 &&
    cleared.summary.rewritten === 0 && db[K].config.intervalMinutes === 60);
  onAlarm.forEach((f) => f({ name: 'tapeHotScan' }));
  await new Promise((r) => setTimeout(r, 60));
  ok('alarm 到点走扫描逻辑（关闭时不再新建 alarm）', !alarms.some((a) => a.name === 'tapeHotScan'));
  ctx.getGrokConfig = () => Promise.resolve({ grokMode: 'auto', deepseekApiKey: '', grokApiKey: '', hotPrompt: '' });
  const noKey = await call('HOT_REWRITE', { id: '1', style: 'opinion' });
  ok('无 Key 时直接报错、不发起 AI 请求', noKey.ok === false && /还没有填 AI API Key/.test(noKey.error || ''));
  ok('无 Key 时 HOT_STATE 回报 provider 为空', (await call('HOT_STATE')).provider === '');
}

// ---------------------------------------------------------------- 9. 1.5.66 发送成功旁听
console.log('== 9. 1.5.66 旁听 CreateTweet 成功响应 ==');
async function sentChecks() {
  const src = read('hot-capture.js');
  ok('1.5.66：识别 CreateTweet / CreateNoteTweet，只从请求体取 in_reply_to_tweet_id 并广播 TAPEHOT_SENT',
    /isCreateTweetUrl/.test(src) && /CreateNoteTweet/.test(src) && /in_reply_to_tweet_id/.test(src) && /TAPEHOT_SENT/.test(src) &&
    /createdTweetId/.test(src) && /pushSent/.test(src) && /sentQueue/.test(src));
  ok('1.5.66：不读取任何请求头 / Cookie / 凭证', !/headers\.get\(['"](authorization|cookie|x-csrf)/i.test(src) && !/document\.cookie/.test(src));
  async function run(body) {
    const posted = [];
    const payloads = body.map((x) => x.response);
    let call = 0;
    const res = () => {
      const payload = payloads[call] || {};
      return { headers: { get: () => 'application/json' }, clone: () => ({ text: () => Promise.resolve(JSON.stringify(payload)) }) };
    };
    const XHR = function () {};
    XHR.prototype = { open() {}, send() {}, addEventListener() {} };
    const win = {
      HotCore: Core, addEventListener() {}, postMessage(msg) { posted.push(msg); },
      fetch: function (u, init) { const p = Promise.resolve(res()); call++; return p; },
      XMLHttpRequest: XHR
    };
    const ctx = { window: win, document: { addEventListener() {}, hidden: false }, WeakSet, JSON, Object, Array,
      String, Number, Math, Date, RegExp, Error, Promise, setTimeout, clearTimeout, console };
    ctx.window.window = win;
    vm.createContext(ctx);
    vm.runInContext(read('hot-capture.js'), ctx);
    for (const b of body) await win.fetch(b.url, { method: 'POST', body: JSON.stringify(b.body) });
    await new Promise((r) => setTimeout(r, 700));
    return posted.filter((m) => m && m.type === 'TAPEHOT_SENT');
  }
  const okBody = (id, reply) => ({ data: { create_tweet: { tweet_results: { result: {
    __typename: 'Tweet', rest_id: id, core: { user_results: { result: { legacy: { screen_name: 'me' } } } },
    legacy: { id_str: id, full_text: 'hello world', favorite_count: 0, retweet_count: 0, reply_count: 0 }
  } } } } });
  const base = 'https://x.com/i/api/graphql/Abc123/CreateTweet';
  const one = await run([{ url: base, body: { variables: { tweet_text: 'hello', reply: { in_reply_to_tweet_id: '2133445566' } } }, response: okBody('9000000000000000001', true) }]);
  ok('回复：CreateTweet 响应带 rest_id → TAPEHOT_SENT 且带 in_reply_to_tweet_id',
    one.length === 1 && one[0].items.length === 1 && one[0].items[0].tweet === '9000000000000000001' && one[0].items[0].reply === '2133445566');
  ok('广播内容只有新帖 id 与回复 id，不含正文 / 凭证', !/hello|tweet_text|authorization|cookie/i.test(JSON.stringify(one)));
  const two = await run([{ url: base, body: { variables: { tweet_text: 'new post' } }, response: okBody('9000000000000000002', false) }]);
  ok('发帖：无 reply → reply 为空字符串', two.length === 1 && two[0].items[0].tweet === '9000000000000000002' && two[0].items[0].reply === '');
  const note = await run([{ url: 'https://x.com/i/api/graphql/Abc/CreateNoteTweet', body: { variables: { reply: { in_reply_to_tweet_id: 777 } } }, response: okBody('9000000000000000003', true) }]);
  ok('长文 CreateNoteTweet 也识别，数字型 reply id 转成字符串', note.length === 1 && note[0].items[0].tweet === '9000000000000000003' && note[0].items[0].reply === '777');
  // 1.5.71：长文发帖真实返回结构（notetweet_create.tweet_results.result.rest_id）不再漏计
  const noteShape = (id) => ({ data: { notetweet_create: { tweet_results: { result: {
    __typename: 'Tweet', rest_id: id, tweet: { rest_id: id, legacy: { full_text: '长文内容', id_str: id } } } } } } });
  const longPost = await run([{ url: 'https://x.com/i/api/graphql/Abc/CreateNoteTweet',
    body: { variables: { tweet_text: '长文内容', noteTweet: { in_reply_to_tweet_id: '' } } }, response: noteShape('9000000000000000010') }]);
  ok('1.5.71：CreateNoteTweet 返回 notetweet_create.rest_id → 识别为发帖（无 reply）',
    longPost.length === 1 && longPost[0].items.length === 1 && longPost[0].items[0].tweet === '9000000000000000010' && longPost[0].items[0].reply === '');
  const longReply = await run([{
    url: 'https://x.com/i/api/graphql/Abc/CreateNoteTweet',
    body: { variables: { noteTweet: { reply: { in_reply_to_tweet_id: '2135000000000000001' } } } },
    response: { data: { notetweet_create: { tweet_results: { result: { rest_id: '9000000000000000011' } } } } }
  }]);
  ok('1.5.71：长文回复的 in_reply_to_tweet_id 嵌套在 variables 任意层也能取到',
    longReply.length === 1 && longReply[0].items[0].tweet === '9000000000000000011' && longReply[0].items[0].reply === '2135000000000000001');
  const v2 = await run([{ url: 'https://x.com/i/api/graphql/Abc/CreateTweetV2',
    body: { variables: {} }, response: okBody('9000000000000000012', false) }]);
  ok('1.5.71：CreateTweetV2 等带后缀操作名也识别', v2.length === 1 && v2[0].items[0].tweet === '9000000000000000012');
  const bad = await run([{ url: base, body: { variables: { tweet_text: 'x' } }, response: { errors: [{ message: 'fail' }] } }]);
  ok('响应没有 create_tweet / rest_id → 不算成功', bad.length === 0);
  const dup = await run([{ url: base, body: { variables: {} }, response: okBody('9000000000000000004', false) },
    { url: base, body: { variables: {} }, response: okBody('9000000000000000004', false) }]);
  ok('同一新帖 id 重复广播只发一次', dup.length === 1 && dup[0].items.length === 1);
}

// ---------------------------------------------------------------- 10. hot-watch 浏览流速采样离线模拟
function watchChecks() {
  console.log('== 10. 1.5.72 浏览流速采样 / 持久化 / 刷新续接 ==');
  const T0 = Date.UTC(2026, 11, 22, 12, 0, 0);
  function makeEnv(initial) {
    let clock = T0;
    const store = JSON.parse(JSON.stringify(initial || {}));
    const timers = [];
    const handlers = {};
    const events = [];
    const chromeMock = {
      runtime: { lastError: undefined, onMessage: { addListener(fn) { handlers.msg = fn; } } },
      storage: { local: {
        get(keys, cb) {
          const out = {};
          [].concat(keys).forEach((k) => { if (k in store) out[k] = JSON.parse(JSON.stringify(store[k])); });
          cb(out);
        },
        set(obj, cb) {
          Object.keys(obj).forEach((k) => { store[k] = JSON.parse(JSON.stringify(obj[k])); });
          if (cb) cb();
        }
      } }
    };
    const win = {
      addEventListener(type, fn) { (handlers['w:' + type] = handlers['w:' + type] || []).push(fn); },
      dispatchEvent(ev) { (handlers['w:' + ev.type] || []).forEach((f) => f(ev)); return true; }
    };
    win.addEventListener('tp-views-updated', () => events.push('updated'));
    const sandbox = {
      window: win, chrome: chromeMock, document: { hidden: true, querySelectorAll: () => [] },
      TapeHotReader: () => ({ scanDom: () => [], scanTrends: () => [] }),
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout: () => {},
      CustomEvent: function (type) { this.type = type; },
      Date: { now: () => clock }
    };
    sandbox.globalThis = sandbox;
    win.HotCore = Core;
    vm.createContext(sandbox);
    vm.runInContext(read('hot-watch.js'), sandbox);
    return {
      win, store, events,
      setClock(v) { clock = v; },
      flush() { let n = 0; while (timers.length && n++ < 50) { const f = timers.shift(); try { f(); } catch (e) {} } },
      views(items) { win.dispatchEvent({ type: 'message', source: win, data: { __tapeHot: true, type: 'TAPEHOT_VIEWS', items } }); }
    };
  }
  const e1 = makeEnv({});
  ok('1.5.72：加载后 window.__tapeFlow 初始为空对象', e1.win.__tapeFlow && typeof e1.win.__tapeFlow === 'object' && Object.keys(e1.win.__tapeFlow).length === 0);
  e1.views([{ id: '5550001', views: 1000 }]);
  ok('1.5.72：首个浏览量记入 __tapeViews 与 __tapeFlow 单点样本', e1.win.__tapeViews['5550001'] === 1000 &&
    e1.win.__tapeFlow['5550001'].s.length === 1 && e1.win.__tapeFlow['5550001'].s[0][0] === T0 && e1.win.__tapeFlow['5550001'].s[0][1] === 1000);
  ok('1.5.72：首次样本触发 tp-views-updated 重绘事件', e1.events.length >= 1);
  e1.flush();
  ok('1.5.72：2.5 秒后把样本写入本机 tapeViewFlowV1（截图/刷新后仍可用）',
    e1.store.tapeViewFlowV1 && e1.store.tapeViewFlowV1.items['5550001'] &&
    e1.store.tapeViewFlowV1.items['5550001'].s.length === 1 && e1.store.tapeViewFlowV1.items['5550001'].s[0][1] === 1000);
  e1.setClock(T0 + 3 * 60000);
  e1.views([{ id: '5550001', views: 2500 }]);
  ok('1.5.72：3 分钟后浏览量上涨 → 追加第二点样本', e1.win.__tapeFlow['5550001'].s.length === 2 &&
    e1.win.__tapeFlow['5550001'].s[1][0] === T0 + 3 * 60000 && e1.win.__tapeFlow['5550001'].s[1][1] === 2500);
  eq('1.5.72：__tapeFlow 两点样本经 HotCore.flowRate = 30000/h', Core.flowRate(e1.win.__tapeFlow['5550001'].s, T0 + 3 * 60000), 30000);
  e1.setClock(T0 + 4 * 60000);
  e1.views([{ id: '5550001', views: 3000 }]);
  ok('1.5.72：距上一采样不足 2 分钟 → 只抬高末点值、不增点', e1.win.__tapeFlow['5550001'].s.length === 2 &&
    e1.win.__tapeFlow['5550001'].s[1][1] === 3000);
  e1.views([{ id: '5550001', views: 3000 }]);
  ok('1.5.72：浏览量未变不重复记样本', e1.win.__tapeFlow['5550001'].s.length === 2);
  e1.views([{ id: '5550002', views: 30 }]);
  ok('1.5.72：不同帖子各自记录样本、互不干扰', e1.win.__tapeFlow['5550002'].s.length === 1 && e1.win.__tapeFlow['5550001'].s.length === 2);
  e1.flush();
  ok('1.5.72：写入本机时保留合并后的末点值', e1.store.tapeViewFlowV1.items['5550001'].s.length === 2 &&
    e1.store.tapeViewFlowV1.items['5550001'].s[1][1] === 3000 && e1.store.tapeViewFlowV1.items['5550002'].s.length === 1);

  // 刷新 / 重开页面：新环境只有本机存储，应从 tapeViewFlowV1 续接样本并立即重绘
  const e2 = makeEnv(e1.store);
  ok('1.5.72：刷新后续接本机样本与最新浏览量',
    e2.win.__tapeFlow['5550001'] && e2.win.__tapeFlow['5550001'].s.length === 2 &&
    e2.win.__tapeViews['5550001'] === 3000 && e2.win.__tapeViews['5550002'] === 30);
  ok('1.5.72：恢复后立即通知徽标重绘', e2.events.length >= 1);
  eq('1.5.72：恢复后流速仍可算（3 分钟 +2000 = 40000/h）', Core.flowRate(e2.win.__tapeFlow['5550001'].s, T0 + 4 * 60000), 40000);
  // 本机存储里的脏数据兜底
  const e3 = makeEnv({ tapeViewFlowV1: { version: 1, items: {
    '5550003': { s: [[T0 - 1000, 50], [T0, 0], [T0 + 5, 'bad'], [T0 + 1000, 90]] },
    '5550004': { s: 'oops' }
  } } });
  ok('1.5.72：恢复时清洗非法样本并忽略坏条目',
    e3.win.__tapeFlow['5550003'] && e3.win.__tapeFlow['5550003'].s.length === 2 &&
    e3.win.__tapeFlow['5550003'].s[1][1] === 90 && !e3.win.__tapeFlow['5550004']);

  // 1.5.73：热点快照 tapeHotStateV1 里的历史多点浏览样本并入本机流速采样（单点跳过）
  const e4 = makeEnv({ tapeHotStateV1: { items: {
    '6660001': { id: '6660001', views: 2000, viewSamples: [{ t: T0 - 30 * 60000, v: 1000 }, { t: T0 - 10 * 60000, v: 2000 }] },
    '6660002': { id: '6660002', views: 500, viewSamples: [{ t: T0 - 10 * 60000, v: 500 }] }
  } } });
  ok('1.5.73：加载时并入热点历史多点样本（单点只保留为当前 1 个样本，不合并历史）', e4.win.__tapeFlow['6660001'] &&
    e4.win.__tapeFlow['6660001'].s.length === 2 && e4.win.__tapeFlow['6660002'].s.length === 1 && e4.win.__tapeFlow['6660002'].s[0][1] === 500);
  eq('1.5.73：并入的历史样本可直接算实时流速（20 分钟 +1000 = 3000/h）', Core.flowRate(e4.win.__tapeFlow['6660001'].s, T0), 3000);
  ok('1.5.73：并入后浏览量映射同步到最新历史值', e4.win.__tapeViews['6660001'] === 2000);
  e4.flush();
  ok('1.5.73：并入的历史样本写回本机 tapeViewFlowV1', e4.store.tapeViewFlowV1 &&
    e4.store.tapeViewFlowV1.items['6660001'] && e4.store.tapeViewFlowV1.items['6660001'].s.length === 2);
}

(async function () {
  await captureChecks().catch((e) => { failed++; console.log('  FAIL  采集模拟抛错 ' + e.message); });
  await sentChecks().catch((e) => { failed++; console.log('  FAIL  发送旁听模拟抛错 ' + e.message); });
  await bgChecks().catch((e) => { failed++; console.log('  FAIL  后台模拟抛错 ' + e.message); });
  try { watchChecks(); } catch (e) { failed++; console.log('  FAIL  流速采样模拟抛错 ' + e.message); }
  console.log('\n== 结果 ==');
  console.log('PASS ' + passed + ' / ' + (passed + failed) + '，FAIL ' + failed);
  if (failed) process.exitCode = 1;
})();

/*
 * TapePost 1.5.39 · X 智能互动助手 V2.0 专项自检（纯离线，不进 Chrome Web Store 商店包）
 * ---------------------------------------------------------------------------
 * 覆盖：
 *   1) context-core.js：9 变量 / 缺失标识 / 不可信数据隔离 / 评论区清洗 /
 *      权重归一 / Auto 判定 / 长度预算 / 提示词组装 / 结果解析；
 *   2) grok.js：旧 buildCommentMessages 逐字节兼容、V2 富上下文装配；
 *   3) search-service.js：provider 适配器、Key 脱敏、超时取消、失败降级；
 *   4) context-api-capture.js：MAIN world 被动旁听 GraphQL 的离线模拟；
 *   5) context-capture.js：ISOLATED world DOM 采集 + 与 MAIN world 缓存合并的离线模拟；
 *   6) 接线 / 版本 / 权限 / 隐私合规的静态断言。
 *
 * 运行：node test-context.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = __dirname;
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(DIR, f));
const Core = require('./context-core.js');
const AI = require('./grok.js');
const SS = require('./search-service.js');
const manifest = JSON.parse(read('manifest.json'));

let passed = 0, failed = 0;
function ok(name, cond) { if (cond) passed++; else { failed++; console.log('  FAIL  ' + name); } }
function eq(name, a, b) { ok(name + '（期望 ' + JSON.stringify(b) + '，实际 ' + JSON.stringify(a) + '）', a === b); }
function sum(o) { return Object.keys(o).reduce((a, k) => a + o[k], 0); }
const has = (s, re) => re.test(s);

/* ================================================================ 1. 注册表与 UMD */
console.log('== 1. UMD / 9 变量 / 5 维权重 / 5 种风格 ==');
const umdCtx = {};
vm.createContext(umdCtx);
vm.runInContext(read('context-core.js'), umdCtx);
ok('context-core.js 在浏览器 world 挂载 CtxCore', !!umdCtx.CtxCore && typeof umdCtx.CtxCore.assembleVars === 'function');
ok('context-core.js 同时支持 CommonJS require', typeof Core.buildPrompt === 'function' && typeof Core.cleanComments === 'function');
ok('两个 realm 的纯逻辑结果一致', JSON.stringify(Core.normalizeWeights({ match: 10, insight: 10 })) ===
  JSON.stringify(umdCtx.CtxCore.normalizeWeights({ match: 10, insight: 10 })));
eq('提示词变量共 9 个', Core.VARIABLES.length, 9);
eq('VAR_KEYS 与注册表顺序一致', Core.VAR_KEYS.join(','),
  ['{POST}', '{COMMENTS}', '{AUTHOR}', '{AUTHOR_REPLIES}', '{AUTHOR_BIO}', '{QUOTED_POST}',
    '{THREAD}', '{SEARCH_CONTEXT}', '{MEDIA_DESCRIPTION}'].join(','));
ok('9 个变量全部标注为不可信外部数据', Core.VARIABLES.every((v) => v.trusted === false));
ok('变量优先级覆盖 P0 / P1 / P2', ['P0', 'P1', 'P2'].every((p) => Core.VARIABLES.some((v) => v.p === p)));
ok('每个变量都有中文说明', Core.VARIABLES.every((v) => v.label && v.desc && v.desc.length >= 8));
eq('五维策略权重共 5 项', Core.WEIGHT_DIMS.length, 5);
eq('五维默认总和 100', sum(Core.DEFAULTS.weights), 100);
eq('五维默认值 30/25/20/15/10', Core.WEIGHT_DIMS.map((d) => d.def).join(','), '30,25,20,15,10');
eq('评论风格共 5 种', Core.STYLES.length, 5);
ok('5 种风格名称齐全', ['同频共鸣型', '哲学思考型', '专业洞察型', '幽默互动型', '深度提问型']
  .every((n) => Core.STYLES.some((s) => s.name === n)));
eq('默认 Fast 模式', Core.DEFAULTS.mode, 'fast');
eq('默认采集 20 条有效评论', Core.DEFAULTS.commentLimit, 20);
eq('默认单条上限 180 字符', Core.DEFAULTS.maxChars, 180);
eq('默认上下文预算 7000 字符', Core.DEFAULTS.contextBudget, 7000);
eq('默认检索服务为 none', Core.DEFAULTS.search.provider, 'none');
eq('检索 provider 共 7 种', Core.SEARCH_PROVIDERS.length, 7);
eq('MISSING 标识固定', Core.MISSING, '（未获取到）');
ok('不可信数据规则同时说明 BEGIN / END 与 JSON 约束',
  /BEGIN/.test(Core.UNTRUSTED_RULE) && /END/.test(Core.UNTRUSTED_RULE) && /JSON/.test(Core.UNTRUSTED_RULE));
ok('不可信数据规则要求忽略改写角色的注入', /忽略|改变角色|系统指令/.test(Core.UNTRUSTED_RULE));

/* ================================================================ 2. 权重与配置归一 */
console.log('== 2. 权重归一化 / 配置边界 ==');
eq('默认权重归一后仍为 100', sum(Core.normalizeWeights(Core.DEFAULTS.weights)), 100);
eq('等比缩放 10:10:10:10:10 → 每项 20', JSON.stringify(Core.normalizeWeights({ match: 10, insight: 10, empathy: 10, differentiation: 10, engagement: 10 })),
  JSON.stringify({ match: 20, insight: 20, empathy: 20, differentiation: 20, engagement: 20 }));
eq('全 0 回落默认权重', sum(Core.normalizeWeights({ match: 0, insight: 0, empathy: 0, differentiation: 0, engagement: 0 })), 100);
eq('非整数 / 负值回落默认值', Core.normalizeWeights({ match: 'abc', insight: -5 }).match, 30);
ok('任意比例缩放后总和恒为 100', [[1, 2, 3, 4, 5], [99, 1, 0, 0, 0], [7, 7, 7, 7, 7], [0, 0, 0, 0, 1]]
  .every((arr) => {
    const w = {}; Core.WEIGHT_DIMS.forEach((d, i) => { w[d.key] = arr[i]; });
    return sum(Core.normalizeWeights(w)) === 100;
  }));
const cfgEdge = Core.normalizeConfig({
  mode: 'BOGUS', commentLimit: 999, maxChars: 999, contextBudget: 1, captureTimeoutMs: 99999,
  includeStyles: false, includeStrategy: false, nativeCompact: false,
  search: { provider: 'BOGUS', timeoutMs: 1, maxResults: 999 }
});
eq('非法模式回落 fast', cfgEdge.mode, 'fast');
eq('采集条数上限 50', cfgEdge.commentLimit, 50);
eq('单条字符上限 280', cfgEdge.maxChars, 280);
eq('上下文预算下限 1500', cfgEdge.contextBudget, 1500);
eq('采集超时上限 5000', cfgEdge.captureTimeoutMs, 5000);
eq('未知 provider 回落 none', cfgEdge.search.provider, 'none');
eq('检索超时下限 2000', cfgEdge.search.timeoutMs, 2000);
eq('检索结果上限 10', cfgEdge.search.maxResults, 10);
ok('显式关闭的开关不会被默认值覆盖', cfgEdge.includeStyles === false && cfgEdge.includeStrategy === false && cfgEdge.nativeCompact === false);
eq('enabled:false 被保留（V2 可整体关闭）', Core.normalizeConfig({ enabled: false }).enabled, false);
eq('search.apiKey 从配置里原样保留（只由后台从 local 读取）',
  Core.normalizeConfig({ search: { apiKey: 'sk-test-123456' } }).search.apiKey, 'sk-test-123456');
ok('strategyBlock 使用归一化后的权重', /30%/.test(Core.strategyBlock({ weights: Core.DEFAULTS.weights })) &&
  /25%/.test(Core.strategyBlock({ weights: Core.DEFAULTS.weights })));

/* ================================================================ 3. 评论区清洗 */
console.log('== 3. 评论区去重 / 过滤 / 作者回复与高互动优先 ==');
ok('中文长评论不会被误判为纯符号（1.5.39 修复点）',
  !Core.isJunk('这个观点我同意，但推理成本还要看实际部署环境'));
ok('纯表情 / 纯标点过滤', Core.isJunk('😂😂😂') && Core.isJunk('!!!') && Core.isJunk('。。。'));
ok('无意义短回复过滤', Core.isJunk('哈哈') && Core.isJunk('顶') && Core.isJunk('yes') && Core.isJunk('Nice'));
ok('广告 / 引流 / 链接过滤', Core.isJunk('加微信领空投 https://t.co/abc') && Core.isJunk('DM me for promo code'));
ok('短英文但含实质内容不被误杀', !Core.isJunk('Ship it'));
const rawComments = [
  { id: 'c1', text: '这个观点我同意，但推理成本还要看实际部署环境', handle: 'alice', author: 'Alice', likes: 12, replies: 2 },
  { id: 'c2', text: '加微信领空投 https://t.co/abc', handle: 'spam', likes: 9999 },
  { id: 'c1', text: '这个观点我同意，但推理成本还要看实际部署环境', handle: 'alice', likes: 12 },
  { id: 'c4', text: '这个观点我同意，但推理成本还要看实际部署环境', handle: 'alice', likes: 12 },
  { id: 'c5', text: '哈哈哈', handle: 'bob' },
  { id: 'c6', text: '我们在生产环境测过，延迟主要卡在首 token', handle: 'bob', author: 'Bob', likes: 300, replies: 40 },
  { id: 'c7', text: '补充一点：作者自己回复了这个问题', handle: 'YikunChen1983', author: '昆哥', isAuthor: true, likes: 1 }
];
const cleaned = Core.cleanComments(rawComments, { commentLimit: 20 });
eq('原始条数统计', cleaned.total, 7);
eq('广告 / 无意义 / 重复共丢弃 4 条', cleaned.dropped, 4);
eq('有效条数', cleaned.kept, 3);
eq('返回条数', cleaned.items.length, 3);
ok('作者回复排在最前（优先级最高）', cleaned.items[0].isAuthor === true && cleaned.items[0].handle === 'YikunChen1983');
ok('其次按互动量排序', cleaned.items[1].likes === 300 && cleaned.items[2].likes === 12);
eq('authorReplies 单列且只含作者', cleaned.authorReplies.length, 1);
eq('作者回复最多 8 条', Core.cleanComments(Array.from({ length: 20 }, (_, i) => ({
  id: 'a' + i, text: '作者回复第 ' + i + ' 条关于部署的观点', isAuthor: true, handle: 'YikunChen1983'
})), { commentLimit: 50 }).authorReplies.length, 8);
eq('commentLimit 生效', Core.cleanComments(rawComments, { commentLimit: 2 }).items.length, 2);
eq('空输入不抛错', Core.cleanComments(null, {}).items.length, 0);
eq('无作者回复时风格分析返回缺失标识', Core.authorStyleOf({ authorReplies: [] }), Core.MISSING);
const styleTxt = Core.authorStyleOf({ authorReplies: [
  { text: '我们在生产环境测过延迟，大概 200ms' },
  { text: '你们是怎么压下来的？' }
] });
ok('作者风格只描述可见统计，不编造性格', /可见回复 2 条/.test(styleTxt) && /含数字/.test(styleTxt) && /含提问/.test(styleTxt));
ok('作者风格明确声明不做推断', /不做推断/.test(styleTxt));

/* ================================================================ 4. 模式判定 / 关键词 */
console.log('== 4. Fast / Deep / Auto 判定与检索关键词 ==');
eq('手动 fast 优先', Core.detectMode({ post: 'AI 大模型发布' }, { mode: 'fast' }).mode, 'fast');
eq('手动 deep 优先', Core.detectMode({ post: '早安' }, { mode: 'deep' }).mode, 'deep');
eq('Auto + 日常问候 → fast', Core.detectMode({ post: '早安，今天天气真好，喝杯咖啡' }, { mode: 'auto' }).mode, 'fast');
eq('Auto + 专业主题 → deep', Core.detectMode({ post: 'AI 大模型的推理算力成本与开源架构' }, { mode: 'auto' }).mode, 'deep');
eq('Auto + 数据 / 时效事实 → deep', Core.detectMode({ post: '最新财报显示营收增长 35%，据报告统计' }, { mode: 'auto' }).mode, 'deep');
eq('Auto + 长专业帖 → deep', Core.detectMode({ post: '关于链上数据、监管政策与估值模型的讨论'.repeat(8) }, { mode: 'auto' }).mode, 'deep');
ok('手动模式给出「用户手动指定」原因', /手动指定/.test(Core.detectMode({ post: 'x' }, { mode: 'deep' }).reason));
ok('Auto 判定附带可解释评分', typeof Core.detectMode({ post: 'AI 政策' }, { mode: 'auto' }).score === 'number');
const kw = Core.keywordsOf('DeepSeek DeepSeek 发布 AI 模型，AI 模型推理成本下降 40% 的 的 的', 8);
ok('关键词包含英文技术名', kw.indexOf('DeepSeek') !== -1 || kw.some((w) => /DeepSeek/i.test(w)));
ok('停用词「的」不会进关键词', kw.indexOf('的') === -1);
ok('关键词数量不超过 cap', Core.keywordsOf('AI 模型 '.repeat(50), 3).length <= 3);
const query = Core.buildQuery({ post: 'AI 大模型推理算力成本最新数据', topic: 'AI 算力' });
ok('检索式包含主题', query.indexOf('AI 算力') !== -1);
ok('检索式长度受限', query.length <= 180);
ok('空推文也能给出可检索式', Core.buildQuery({ post: '' }).length >= 0);

/* ================================================================ 5. 变量组装 / 隔离 / 预算 */
console.log('== 5. 9 变量组装 / 缺失标识 / 防注入隔离 / 长度预算 ==');
const fullCtx = {
  post: 'AI 推理成本持续下降，落地场景才是关键',
  author: { name: '昆哥', handle: 'YikunChen1983', bio: 'TapeOut 社区运营 / AI 产品' },
  comments: rawComments,
  quotedPost: '引用推文：算力价格下降 40%',
  thread: ['串帖 1：先说结论', '串帖 2：再看数据'],
  media: ['图片：推理服务拓扑图', '视频：产品演示'],
  targetComment: '这条评论想让我回应一下延迟问题',
  search: { provider: 'tavily', items: [
    { title: 'AI 推理成本年度报告', url: 'https://example.org/report', snippet: '统计口径与样本说明' }
  ] },
  topic: 'AI 算力'
};
const vars = Core.assembleVars(fullCtx, { commentLimit: 20, contextBudget: 7000 });
eq('返回 9 个变量', Object.keys(vars).length, 9);
ok('9 个变量键齐全', Core.VAR_KEYS.every((k) => Object.prototype.hasOwnProperty.call(vars, k)));
ok('原推文被不可信标签包裹', /^<<<POST_BEGIN>>>/.test(vars['{POST}']) && /<<<POST_END>>>$/.test(vars['{POST}']));
ok('评论区被不可信标签包裹', /^<<<COMMENTS_BEGIN>>>/.test(vars['{COMMENTS}']) && /<<<COMMENTS_END>>>$/.test(vars['{COMMENTS}']));
ok('检索结果被不可信标签包裹', /^<<<SEARCH_CONTEXT_BEGIN>>>/.test(vars['{SEARCH_CONTEXT}']));
ok('检索结果明确标注未核实', /未经独立核实|未核实/.test(vars['{SEARCH_CONTEXT}']));
ok('作者信息与简介分段注入', /昆哥/.test(vars['{AUTHOR}']) && /TapeOut 社区运营/.test(vars['{AUTHOR_BIO}']));
ok('作者回复单独成段', /原作者在评论区的可见回复/.test(vars['{AUTHOR_REPLIES}']) && /\[原作者回复\]/.test(vars['{AUTHOR_REPLIES}']));
ok('引用推文 / 长帖 / 媒体描述各自成段',
  /引用推文/.test(vars['{QUOTED_POST}']) && /串帖 1/.test(vars['{THREAD}']) && /推理服务拓扑图/.test(vars['{MEDIA_DESCRIPTION}']));
ok('当前正在查看的评论置顶注入', vars['{COMMENTS}'].indexOf('当前正在查看的评论') !== -1 &&
  vars['{COMMENTS}'].indexOf('延迟问题') !== -1);
ok('评论区标注已去重与过滤', /已去重|过滤广告/.test(vars['{COMMENTS}']));
const emptyVars = Core.assembleVars({ post: '只有正文' }, {});
['{COMMENTS}', '{AUTHOR}', '{AUTHOR_BIO}', '{AUTHOR_REPLIES}', '{QUOTED_POST}',
  '{THREAD}', '{SEARCH_CONTEXT}', '{MEDIA_DESCRIPTION}'].forEach((k) => {
  ok('未采集到 ' + k + ' 时写缺失标识', emptyVars[k] === Core.MISSING);
});
ok('只有 {POST} 时依然有正文', /只有正文/.test(emptyVars['{POST}']));
ok('缺失标识不会凭空编造内容', !/虚构|推断|例如/.test(JSON.stringify(emptyVars)));

const bigVars = {};
Core.VAR_KEYS.forEach((k) => {
  const label = k.replace(/[{}]/g, '').replace(/_DESCRIPTION$/, '');
  bigVars[k] = Core.wrap(label, (k === '{POST}' || k === '{AUTHOR}') ? '短内容' : '内容'.repeat(1000));
});
const fitted = Core.fitBudget(bigVars, { contextBudget: 1500 });
ok('fitBudget 把注入总量压回预算内', Core.VAR_KEYS.reduce((a, k) => a + String(fitted[k]).length, 0) <= 1500);
ok('裁剪后所有隔离标签仍然闭合', Core.VAR_KEYS.every((k) => {
  const v = String(fitted[k]);
  const m = /^<<<([A-Z_]+)_BEGIN>>>/.exec(v);
  return !m || new RegExp('<<<' + m[1] + '_END>>>\\s*$').test(v);
}));
ok('裁剪不会动 P0 原推文', fitted['{POST}'] === bigVars['{POST}']);

/* ================================================================ 6. 提示词替换与防注入 */
console.log('== 6. 变量替换 / 无残留变量 / 策略与质量块 ==');
const tpl = '正文 {POST} 评论 {COMMENTS} 作者 {AUTHOR} 未知变量 {FOO_BAR}';
const rep = Core.applyVariables(tpl, vars);
ok('已知变量全部替换', !/\{POST\}|\{COMMENTS\}|\{AUTHOR\}/.test(rep.prompt));
ok('未知变量替换成缺失标识并记入 unresolved', rep.unresolved.indexOf('{FOO_BAR}') !== -1 &&
  rep.prompt.indexOf(Core.MISSING) !== -1);
ok('used 记录实际用到的变量', rep.used.indexOf('{POST}') !== -1 && rep.used.indexOf('{COMMENTS}') !== -1);
const missRep = Core.applyVariables('{POST} {COMMENTS}', emptyVars);
ok('missing 记录缺失变量', missRep.missing.indexOf('{COMMENTS}') !== -1);
eq('ensurePost 在模板含 {POST} 时不追加', Core.ensurePost('ABC', vars, '{POST}'), 'ABC');
ok('ensurePost 在模板删掉 {POST} 时把正文补回末尾',
  /推文正文：/.test(Core.ensurePost('只写一句话', vars, '只写一句话')));
const built = Core.buildPrompt(tpl, vars, { weights: Core.DEFAULTS.weights, maxChars: 160 },
  { count: 3, modeNote: '本次为深度模式 {SHOULD_NOT_LEAK}' });
ok('完整提示词里没有任何未替换的 {VAR}', !/\{[A-Z][A-Z0-9_]{1,30}\}/.test(built.prompt));
ok('提示块里的意外变量也被兜底替换', built.unresolved.indexOf('{SHOULD_NOT_LEAK}') !== -1);
ok('提示词包含五维权重', /原文理解与观点匹配/.test(built.prompt) && /30%/.test(built.prompt));
ok('提示词包含 5 种风格', /同频共鸣型/.test(built.prompt) && /深度提问型/.test(built.prompt));
ok('提示词条数跟 count 一致（不再写死 5 条）', /共 3 个字符串元素/.test(built.prompt) && /共 5 个字符串元素/.test(built.prompt) === false);
ok('提示词包含质量控制', /禁止虚构数据/.test(built.prompt) && /JSON/.test(built.prompt));
ok('提示词带本次模式说明', /本次模式/.test(built.prompt));
ok('提示词带不可信数据规则', /数据安全指令/.test(built.prompt));
const noBlocks = Core.buildPrompt('{POST}', vars, { includeStrategy: false, includeStyles: false }, {});
ok('关闭策略注入后不再有权重块', !/评论生成策略权重/.test(noBlocks.prompt));
ok('关闭风格注入后不再有风格清单', !/同频共鸣型/.test(noBlocks.prompt));
ok('质量控制块始终保留', /质量控制/.test(noBlocks.prompt));
ok('maxChars 动态写进质量控制', /不超过 160 个字符/.test(built.prompt));
ok('输出协议仍是 JSON 字符串数组', /JSON 字符串数组/.test(built.prompt));
ok('提示词长度可观测', typeof built.length === 'number' && built.length === built.prompt.length);

/* ================================================================ 7. 结果解析 / 采集摘要 */
console.log('== 7. 结果解析兜底 / 采集摘要 ==');
eq('解析标准 JSON 数组', Core.parseCandidates('["甲","乙","丙","丁","戊"]', 5).length, 5);
eq('解析 code fence 包裹', Core.parseCandidates('```json\n["甲","乙"]\n```', 5)[0], '甲');
eq('解析对象里的 comments 别名', Core.parseCandidates('{"comments":["甲","乙"]}', 5).length, 2);
eq('解析对象数组元素', Core.parseCandidates('[{"text":"甲"},{"content":"乙"}]', 5).length, 2);
ok('非 JSON 按行兜底', Core.parseCandidates('第一条观点\n第二条观点\n第三条观点', 5).length >= 2);
ok('候选去重', Core.parseCandidates('["同","同","另一条"]', 5).length === 2);
ok('候选按 count 截断', Core.parseCandidates('["1","2","3","4","5","6"]', 3).length === 3);
ok('候选超长文本被截断到 280', Core.parseCandidates('["' + '字'.repeat(400) + '"]', 5)[0].length === 280);
eq('空回答返回空数组', Core.parseCandidates('', 5).length, 0);
const digest = Core.captureDigest(fullCtx, { commentLimit: 20 });
eq('摘要：有效评论数', digest.comments, 3);
eq('摘要：作者回复数', digest.authorReplies, 1);
eq('摘要：丢弃数', digest.dropped, 4);
eq('摘要：作者名', digest.author, '昆哥');
ok('摘要：简介 / 引用 / 长帖 / 媒体 / 检索标记',
  digest.hasBio === true && digest.hasQuoted === true && digest.thread === 2 &&
  digest.media === 2 && digest.search === 1);
ok('摘要不含任何 Key / 凭证字段', !/apiKey|key|token|Authorization/i.test(JSON.stringify(digest)));

/* ================================================================ 8. grok.js 旧链路兼容 + V2 装配 */
console.log('== 8. 旧 buildCommentMessages 逐字节兼容 / V2 富上下文 ==');
const CASES = [
  ['推文正文 A', '', undefined],
  ['推文正文 B', '', 3],
  ['推文正文 C', '', 5],
  ['推文正文 D', '', 10],
  ['推文正文 E', '请只写 {POST} 的一条中文回复，共 {POST} 次', 4],
  ['', '', 5]
];
CASES.forEach((c, i) => {
  const old = AI.buildCommentMessages(c[0], c[1], c[2]);
  eq('旧消息数组长度（case ' + i + '）', old.length, 2);
  ok('旧消息 system / user 角色固定（case ' + i + '）', old[0].role === 'system' && old[1].role === 'user');
  ok('V2 关闭时逐字节退回旧链路（case ' + i + '）',
    JSON.stringify(AI.buildRichCommentMessages(c[0], c[1], c[2], fullCtx, { enabled: false })) === JSON.stringify(old));
  ok('缺少 ctx 时逐字节退回旧链路（case ' + i + '）',
    JSON.stringify(AI.buildRichCommentMessages(c[0], c[1], c[2], null, { enabled: true })) === JSON.stringify(old));
  ok('缺少 cfg 时逐字节退回旧链路（case ' + i + '）',
    JSON.stringify(AI.buildRichCommentMessages(c[0], c[1], c[2], fullCtx, null)) === JSON.stringify(old));
});
const noCoreCtx = { console: console };
vm.createContext(noCoreCtx);
vm.runInContext(read('grok.js'), noCoreCtx);
ok('grok.js 在纯浏览器 world 挂载 TapeAI', !!noCoreCtx.TapeAI);
ok('context-core.js 缺失时 V2 装配安静降级为旧链路',
  JSON.stringify(noCoreCtx.TapeAI.buildRichCommentMessages('推文正文 A', '', 5, fullCtx, { enabled: true })) ===
  JSON.stringify(AI.buildCommentMessages('推文正文 A', '', 5)));
ok('默认 V2 提示词包含全部 9 个变量', Core.VAR_KEYS.every((k) => AI.V2_DEFAULT_COMMENT_PROMPT.indexOf(k) !== -1));
ok('v2CommentPromptFor(3) 要求 3 条', /3 条/.test(AI.v2CommentPromptFor(3)));
ok('v2CommentPromptFor(10) 要求 10 条', /10 条/.test(AI.v2CommentPromptFor(10)));
ok('V2 提示词保留 JSON 数组协议', /JSON 数组/.test(AI.V2_DEFAULT_COMMENT_PROMPT));
const rich = AI.buildRichCommentMessages('推文正文：AI 推理成本', '', 3, fullCtx,
  { enabled: true, maxChars: 180 }, { modeNote: '快速模式' });
ok('V2 消息仍是 system + user 两条', rich.length === 2 && rich[0].role === 'system' && rich[1].role === 'user');
ok('V2 system 消息追加不可信数据规则', /数据安全指令/.test(rich[0].content));
ok('V2 user 消息里没有未替换变量', !/\{[A-Z][A-Z0-9_]{1,30}\}/.test(rich[1].content));
ok('V2 提示词条数与 count 对齐', /共 3 个字符串元素/.test(rich[1].content));
ok('V2 注入了评论区 / 作者 / 引用 / 检索内容',
  /推理成本还要看实际部署环境/.test(rich[1].content) && /昆哥/.test(rich[1].content) &&
  /算力价格下降/.test(rich[1].content) && /AI 推理成本年度报告/.test(rich[1].content));
ok('V2 注入了当前正在查看的评论', /当前正在查看的评论/.test(rich[1].content));
ok('V2 提示词不泄露检索配置 Key', !/sk-test|apiKey|Authorization/i.test(rich[1].content));
const compact = AI.compactContextText(fullCtx, { enabled: true });
eq('空上下文时精简上下文返回空串', AI.compactContextText({ post: 'x' }, {}), '');
ok('精简上下文包含作者 / 评论 / 引用 / 检索线索',
  /昆哥/.test(compact) && /评论区前/.test(compact) && /引用推文/.test(compact) && /未核实/.test(compact));
ok('精简上下文长度受控', compact.length <= 900);
ok('精简上下文不加五维权重与 JSON 约束', !/策略权重/.test(compact) && !/JSON 数组/.test(compact));

/* ================================================================ 9. 检索服务（离线 mock） */
console.log('== 9. 可插拔联网检索服务 ==');
const ssCtx = { setTimeout: setTimeout, clearTimeout: clearTimeout, AbortController: AbortController, console: console };
vm.createContext(ssCtx);
vm.runInContext(read('search-service.js'), ssCtx);
ok('search-service.js 在后台 world 挂载 SearchService', !!ssCtx.SearchService && typeof ssCtx.SearchService.search === 'function');
ok('同时支持 CommonJS require', typeof SS.search === 'function');
eq('provider 数量', Object.keys(SS.PROVIDERS).length, 7);
eq('provider 大小写归一：aiBrowse 保留规范键', SS.providerKey('aiBrowse'), 'aiBrowse');
eq('provider 大小写归一：AIBROWSE 同样识别', SS.providerKey('AIBROWSE'), 'aiBrowse');
eq('CtxCore 归一化不再把 aiBrowse 误判为 none',
  Core.normalizeConfig({ search: { provider: 'aiBrowse' } }).search.provider, 'aiBrowse');
eq('tavily 需要可选主机授权', SS.needOrigin({ provider: 'tavily' }), 'https://api.tavily.com/*');
eq('aiBrowse 复用 AI 端点、不需要新域名', SS.needOrigin({ provider: 'aiBrowse' }), '');
eq('未配置检索服务不需要授权', SS.needOrigin({ provider: 'none' }), '');
eq('自定义端点按 origin 申请授权', SS.needOrigin({ provider: 'custom', endpoint: 'https://search.example.com/api?q=1' }), 'https://search.example.com/*');
eq('http 端点被拒绝', SS.httpsOnly('http://search.example.com/api'), '');
eq('https 端点原样保留', SS.httpsOnly('https://search.example.com/api'), 'https://search.example.com/api');
eq('preset 端点可离线读取', SS.endpointFor({ provider: 'serper' }), 'https://google.serper.dev/search');
ok('自定义端点覆盖 preset', SS.endpointFor({ provider: 'tavily', endpoint: 'https://my.example/api' }) === 'https://my.example/api');
ok('Key 脱敏：明文整串替换', SS.redact('failed sk-ABCDEF1234567890', ['ABCDEF1234567890']).indexOf('ABCDEF1234567890') === -1);
ok('Key 脱敏：sk- / Bearer 模式兜底', SS.redact('sk-ABCDEFGHIJKLMNOP 与 Bearer abcdefghijklmnop', []).indexOf('ABCDEFGHIJKLMNOP') === -1);
const rqTavily = SS.requestFor({ provider: 'tavily', apiKey: 'K', maxResults: 4 }, 'AI 算力');
ok('tavily：POST + JSON body 带 query', rqTavily.method === 'POST' && /AI 算力/.test(rqTavily.body));
const rqSerper = SS.requestFor({ provider: 'serper', apiKey: 'K' }, 'AI');
ok('serper：X-API-KEY 请求头', rqSerper.headers['X-API-KEY'] === 'K');
const rqBrave = SS.requestFor({ provider: 'brave', apiKey: 'K' }, 'AI 算力');
ok('brave：GET + q 参数编码', rqBrave.method === 'GET' && /q=/.test(rqBrave.url));
const rqBing = SS.requestFor({ provider: 'bing', apiKey: 'K' }, 'AI');
ok('bing：Ocp-Apim-Subscription-Key 请求头', rqBing.headers['Ocp-Apim-Subscription-Key'] === 'K');
const rqCustom = SS.requestFor({ provider: 'custom', endpoint: 'https://s.example/api', method: 'GET', apiKey: 'K' }, 'AI');
ok('custom：GET 带 q 与 Bearer', rqCustom.method === 'GET' && /q=AI/.test(rqCustom.url) && /Bearer K/.test(rqCustom.headers.Authorization));
const rqAi = SS.requestFor({ provider: 'aiBrowse', aiKey: 'AK', aiModel: 'm', aiEndpoint: 'https://api.example/v1' }, 'AI');
ok('aiBrowse：复用 AI 端点并强制只输出 JSON 数组', /JSON 数组/.test(rqAi.body) && /AK/.test(rqAi.headers.Authorization));
ok('检索结果归一化兼容 results / organic / web / webPages / items / data',
  [SS.normalizeItems({ results: [{ title: 'a', url: 'https://x.org/a' }] }, 'p').length,
    SS.normalizeItems({ organic: [{ title: 'b', url: 'https://x.org/b' }] }, 'p').length,
    SS.normalizeItems({ web: { results: [{ title: 'c', url: 'https://x.org/c' }] } }, 'p').length,
    SS.normalizeItems({ webPages: { value: [{ title: 'd', url: 'https://x.org/d' }] } }, 'p').length,
    SS.normalizeItems({ items: [{ title: 'e', url: 'https://x.org/e' }] }, 'p').length,
    SS.normalizeItems({ data: [{ title: 'f', url: 'https://x.org/f' }] }, 'p').length].every((n) => n === 1));
ok('非 http(s) URL 被清空，不会被当作来源', SS.normalizeItems([{ title: 'a', url: 'javascript:alert(1)' }], 'p')[0].url === '');
ok('重复来源去重', SS.normalizeItems([{ title: 'a', url: 'https://x.org/a' }, { title: 'a', url: 'https://x.org/a' }], 'p').length === 1);
const ranked = SS.rank([
  { title: 't1', url: 'https://www.reddit.com/r/a', snippet: '' },
  { title: 't2', url: 'https://stats.gov.cn/report', snippet: '' }
]);
ok('权威来源排在社媒之前', /gov\.cn/.test(ranked[0].url));
ok('aiBrowse 回答可从 chat/completions 内容里抽出数组', SS.parseAiBrowse({
  choices: [{ message: { content: '```json\n[{"title":"A","url":"https://x.org","snippet":"s"}]\n```' } }]
}).length === 1);
ok('aiBrowse 回答不是数组时安全返回空', SS.parseAiBrowse({ choices: [{ message: { content: '没有资料' } }] }).length === 0);

(async function runSearchTests() {
  const KEY = 'sk-TESTKEY-ABCDEFGHIJKLMN';
  const mockRes = (body, okFlag) => ({ ok: okFlag !== false, status: okFlag === false ? 500 : 200,
    text: async () => body });
  const goodFetch = async () => mockRes(JSON.stringify({ results: [
    { title: '官方统计报告', url: 'https://stats.gov.cn/report', snippet: '统计口径说明' },
    { title: '社区讨论', url: 'https://reddit.com/r/x', snippet: '网友观点' }
  ] }));
  const good = await SS.search('AI 算力 成本', { provider: 'tavily', apiKey: KEY, maxResults: 5, timeoutMs: 12000 },
    { fetchImpl: goodFetch });
  ok('检索成功：ok=true 且未降级', good.ok === true && good.degraded === false);
  eq('检索成功：来源条数', good.items.length, 2);
  ok('检索结果一律标注 verified:false', good.items.every((x) => x.verified === false));
  ok('检索结果按权威来源排序', /gov\.cn/.test(good.items[0].url));
  ok('诊断只回 origin，不回完整端点参数', good.endpoint === 'https://api.tavily.com/*');
  ok('返回结果不含 API Key 明文', JSON.stringify(good).indexOf(KEY) === -1);
  ok('note 明确说明未经核实', /未.*核实|仅供参考/.test(good.note));

  const noneR = await SS.search('AI', { provider: 'none' }, { fetchImpl: goodFetch });
  ok('未配置 provider：降级且给出提示', noneR.ok === false && noneR.degraded === true && /降级/.test(noneR.note));
  const emptyQ = await SS.search('', { provider: 'tavily' }, { fetchImpl: goodFetch });
  ok('空关键词：降级且不发请求', emptyQ.ok === false && /关键词/.test(emptyQ.error));
  const badHttp = await SS.search('AI', { provider: 'tavily' },
    { fetchImpl: async () => mockRes('', false) });
  ok('HTTP 500：降级且回明确原因', badHttp.ok === false && /HTTP 500/.test(badHttp.error) && /降级/.test(badHttp.note));
  const badKeyFetch = async () => { throw new Error('request failed with ' + KEY); };
  const thrown = await SS.search('AI', { provider: 'tavily', apiKey: KEY }, { fetchImpl: badKeyFetch });
  ok('异常信息里的 Key 被脱敏', thrown.ok === false && thrown.error.indexOf(KEY) === -1);
  const ac = new AbortController();
  const cancelFetch = () => new Promise((resolve, reject) => {
    ac.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
    ac.abort();
  });
  const cancelled = await SS.search('AI', { provider: 'tavily', apiKey: KEY },
    { fetchImpl: cancelFetch, signal: ac.signal });
  ok('外部取消 / 超时统一降级为快速模式', cancelled.ok === false && /检索超时/.test(cancelled.error) && /降级/.test(cancelled.note));
  const noResults = await SS.search('AI', { provider: 'tavily' }, { fetchImpl: async () => mockRes('{"results":[]}') });
  ok('检索无结果也降级', noResults.ok === false && /没有返回可用结果/.test(noResults.error));
  const aiBrowseRes = await SS.search('AI 算力', {
    provider: 'aiBrowse', aiEndpoint: 'https://api.deepseek.com/chat/completions',
    aiKey: 'AK', aiModel: 'deepseek-v4-flash', maxResults: 5
  }, { fetchImpl: async () => mockRes(JSON.stringify({ choices: [{ message: { content:
    '[{"title":"官方算力报告","url":"https://stats.gov.cn/x","snippet":"公开统计"}]' } }] })) });
  ok('aiBrowse 端到端可用且复用已有 AI 端点（不新增域名）',
    aiBrowseRes.ok === true && aiBrowseRes.provider === 'aiBrowse' &&
    aiBrowseRes.items.length === 1 && aiBrowseRes.endpoint === 'https://api.deepseek.com/*');
  ok('aiBrowse 结果同样标注 verified:false', aiBrowseRes.items[0].verified === false);
  const aiBrowseNoEndpoint = await SS.search('AI', { provider: 'aiBrowse', aiKey: 'AK' }, { fetchImpl: goodFetch });
  ok('aiBrowse 缺端点时明确降级', aiBrowseNoEndpoint.ok === false && /没有可用的 AI 接口地址/.test(aiBrowseNoEndpoint.error));
  const pub = SS.publicSources(good);
  ok('publicSources 只暴露标题 / URL / 摘要', pub.length === 2 &&
    Object.keys(pub[0]).sort().join(',') === 'snippet,title,url');
  ok('publicSources 不含 score / provider / Key', JSON.stringify(pub).indexOf('score') === -1 && JSON.stringify(pub).indexOf(KEY) === -1);

  /* ============================================================ 10. MAIN world 被动旁听模拟 */
  console.log('== 10. MAIN world GraphQL 被动旁听（离线模拟） ==');
  const gqlBody = JSON.stringify({ data: { entries: [
    { tweet_results: { result: {
      rest_id: '111',
      legacy: { id_str: '111', full_text: 'AI 推理成本持续下降，落地场景才是关键',
        favorite_count: 128, reply_count: 12, retweet_count: 9, conversation_id_str: '111',
        in_reply_to_status_id_str: '', created_at: 'Wed Oct 10 20:19:24 +0000 2018' },
      core: { user_results: { result: { legacy: { name: '昆哥', screen_name: 'YikunChen1983', description: 'TapeOut 社区' } } } },
      quoted_status_result: { result: { legacy: { full_text: '引用推文：算力价格下降 40%' } } },
      note_tweet: { note_tweet_results: { result: { text: 'AI 推理成本持续下降，落地场景才是关键，长帖补充部分……' } } }
    } } },
    { user_results: { result: { legacy: { name: 'Alice', screen_name: 'alice', description: 'AI 产品观察' } } } }
  ] } });
  const posted = [], fetchCalls = [], timers = [];
  let cloneCount = 0;
  const fakeSetTimeout = (fn) => { timers.push(fn); return timers.length; };
  const fakeClearTimeout = (id) => { if (timers[id - 1]) timers[id - 1] = null; };
  const flushTimers = () => { const l = timers.slice(); timers.length = 0; l.forEach((fn) => typeof fn === 'function' && fn()); };
  const response = {
    ok: true,
    headers: { get: (k) => (k === 'content-type' ? 'application/json' : '') },
    clone: function () { cloneCount++; return { text: () => Promise.resolve(gqlBody) }; }
  };
  const origFetch = function (input, init) { fetchCalls.push({ input: input, init: init }); return Promise.resolve(response); };
  const mainWin = {
    fetch: origFetch,
    addEventListener: function () {},
    postMessage: function (m) { posted.push(m); }
  };
  const mainDoc = { addEventListener: function () {} };
  const mainCtx = {
    window: mainWin, document: mainDoc, console: console,
    setTimeout: fakeSetTimeout, clearTimeout: fakeClearTimeout
  };
  mainCtx.globalThis = mainCtx;
  vm.createContext(mainCtx);
  vm.runInContext(read('context-api-capture.js'), mainCtx);
  ok('MAIN world 安装 fetch 被动包装器', mainWin.fetch !== origFetch);
  ok('包装器带可识别的被动标记', mainWin.fetch.__tapeCtxPassive === true);
  await mainWin.fetch('https://x.com/i/api/graphql/abc/TweetDetail?variables=%7B%7D', { method: 'GET' });
  await mainWin.fetch('https://x.com/home', { method: 'GET' });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  flushTimers();
  eq('原始 fetch 只被调用 2 次（没有重放 / 补发请求）', fetchCalls.length, 2);
  eq('非 GraphQL 响应不会被 clone 读取', cloneCount, 1);
  ok('window.postMessage 至少发出一批公开字段', posted.length >= 1);
  const batches = posted.filter((m) => m && m.__tapeCtx === true && m.type === 'TAPEOUT_CTX_API');
  ok('消息带约定的 __tapeCtx 标记与类型', batches.length >= 1);
  const allTweets = batches.reduce((a, m) => a.concat((m.items || []).reduce((x, it) => x.concat(it.tweets || []), [])), []);
  const allUsers = batches.reduce((a, m) => a.concat((m.items || []).reduce((x, it) => x.concat(it.users || []), [])), []);
  const t111 = allTweets.find((t) => t.id === '111');
  ok('能摘出推文 id / 正文 / 作者 handle', !!t111 && /推理成本/.test(t111.text) && t111.handle === 'YikunChen1983');
  ok('能摘出引用推文正文与公开互动数', !!t111 && /引用推文/.test(t111.quotedPost) && t111.likes === 128 && t111.replies === 12);
  ok('能摘出用户公开简介', allUsers.some((u) => u.handle && u.bio && /TapeOut|AI 产品/.test(u.bio)));
  ok('postMessage 里不含凭证字段', !/Authorization|ct0|cookie|Bearer|api_key/i.test(JSON.stringify(posted)));
  const apiSrc = read('context-api-capture.js');
  ok('源码使用 clone().text() 不影响页面自身', /clone\(\)\.text\(\)/.test(apiSrc));
  ok('源码用 origFetch.apply 保持原调用', /origFetch\.apply\(this, arguments\)/.test(apiSrc));
  ok('源码只读 content-type，不读任何凭证请求头',
    /r\.headers\.get\('content-type'\)/.test(apiSrc) &&
    !/headers\.get\(['"](?:authorization|ct0|cookie)/i.test(apiSrc) &&
    !/document\.cookie|arguments\[1\]\.headers/i.test(apiSrc));
  ok('源码不主动 new Request / 不重放', !/new Request\(|fetch\(new/i.test(apiSrc));

  /* ============================================================ 11. ISOLATED world 采集模拟 */
  console.log('== 11. ISOLATED world DOM 采集 + 与 MAIN 缓存合并 ==');
  function nd(o) {
    return Object.assign({
      innerText: '', textContent: '', attrs: {},
      getAttribute: function (k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    }, o || {});
  }
  function mkArticle(q, all) {
    return {
      querySelector: function (s) { return Object.prototype.hasOwnProperty.call(q, s) ? q[s] : null; },
      querySelectorAll: function (s) { return (all && all[s]) || []; }
    };
  }
  const mainText = nd({ innerText: 'AI 推理成本持续下降，落地场景才是关键' });
  const mainArt = mkArticle({
    '[data-testid="tweetText"]': mainText,
    '[data-testid="User-Name"]': nd({ innerText: '昆哥\n@YikunChen1983\n2h' }),
    'a[href*="/status/"]': nd({ attrs: { href: '/YikunChen1983/status/111' } })
  }, {
    '[data-testid="tweetText"]': [mainText],
    '[aria-label]': [nd({ attrs: { 'aria-label': '128 Likes, 12 Replies, 9 Reposts' } })],
    'img[alt]': [nd({ attrs: { alt: '图片：推理服务拓扑图', src: 'https://pbs.twimg.com/media/abc.jpg' } })]
  });
  function commentArt(id, handle, name, body, aria) {
    return mkArticle({
      '[data-testid="tweetText"]': nd({ innerText: body }),
      '[data-testid="User-Name"]': nd({ innerText: name + '\n@' + handle + '\n1h' }),
      'a[href*="/status/"]': nd({ attrs: { href: '/' + handle + '/status/' + id } })
    }, {
      '[aria-label]': [nd({ attrs: { 'aria-label': aria } })]
    });
  }
  const arts = [
    commentArt('222', 'alice', 'Alice', '这个观点我同意，但推理成本还要看实际部署环境', '12 Likes, 2 Replies'),
    commentArt('333', 'spam', 'Spam', '加微信领空投 https://t.co/abc', '9999 Likes'),
    commentArt('444', 'YikunChen1983', '昆哥', '补充一点：作者自己回复了这个问题', '1 Like')
  ];
  const isoHandlers = {};
  const isoWin = {
    addEventListener: function (t, fn) { (isoHandlers[t] = isoHandlers[t] || []).push(fn); },
    removeEventListener: function () {},
    dispatchEvent: function (e) {
      (isoHandlers[e.type] || []).slice().forEach((fn) => { try { fn(e); } catch (err) {} });
      return true;
    },
    postMessage: function () {}
  };
  const isoDoc = {
    querySelector: function (s) {
      if (s === '[data-testid="tweetDetail"]') return mainArt;
      return null;                    // 简介节点故意为 null，走 MAIN world 缓存补齐
    },
    querySelectorAll: function (s) { return s === 'article[data-testid="tweet"]' ? arts : []; },
    addEventListener: function () {}
  };
  function CustomEventFake(type, init) { this.type = type; this.detail = (init && init.detail) || {}; }
  const isoSbx = {
    window: isoWin, document: isoDoc, location: { href: 'https://x.com/YikunChen1983/status/111' },
    CustomEvent: CustomEventFake, Date: Date, console: console
  };
  isoSbx.globalThis = isoSbx;
  vm.createContext(isoSbx);
  vm.runInContext(read('context-core.js'), isoSbx);
  vm.runInContext(read('context-capture.js'), isoSbx);
  ok('ISOLATED world 挂载同步采集入口', typeof isoWin.__tapeCtxCollect === 'function');
  ok('ISOLATED world 挂载采集摘要入口', typeof isoWin.__tapeCtxDigest === 'function');
  ok('ISOLATED world 也拿到 CtxCore', !!isoSbx.CtxCore);

  isoWin.dispatchEvent({ type: 'message', source: isoWin, data: {
    __tapeCtx: true, type: 'TAPEOUT_CTX_API', at: Date.now(), items: [{
      tweets: [
        { id: '111', text: 'AI 推理成本', handle: 'YikunChen1983', author: '昆哥',
          quotedPost: '引用推文：算力价格下降 40%', likes: 128, replies: 12, reposts: 9 },
        { id: '222', text: '成本要看部署', handle: 'alice', author: 'Alice', likes: 999, replies: 5, reposts: 2 }
      ],
      users: [{ handle: 'YikunChen1983', name: '昆哥', bio: 'TapeOut 社区运营 / AI 产品' }]
    }]
  } });

  const ctxReq = { requestId: 'r1', statusId: '111', url: 'https://x.com/YikunChen1983/status/111',
    targetText: '这条评论想让我回应一下延迟问题' };
  const captured = isoWin.__tapeCtxCollect(ctxReq);
  ok('采集返回 ok=true', captured.ok === true);
  ok('采集标记为 dom 来源', captured.source === 'dom');
  ok('采到主帖正文', /推理成本/.test(captured.post));
  eq('采到作者昵称', captured.author.name, '昆哥');
  eq('采到作者 @handle', captured.author.handle, 'YikunChen1983');
  ok('DOM 读不到的简介由 MAIN world 缓存补齐', /TapeOut 社区运营/.test(captured.author.bio));
  ok('DOM 读不到的引用推文由 MAIN world 缓存补齐', /引用推文/.test(captured.quotedPost));
  eq('评论区采到 3 条（详情页才采，避免时间线污染）', captured.comments.length, 3);
  eq('作者回复被单独识别', captured.authorReplies.length, 1);
  ok('作者回复的 handle 与原作者一致', captured.authorReplies[0].handle === 'YikunChen1983');
  const c222 = captured.comments.find((c) => c.id === '222');
  ok('公开互动数与 MAIN 缓存取最大值合并', !!c222 && c222.likes === 999);
  ok('采到图片 alt 描述', captured.media.length === 1 && /推理服务拓扑图/.test(captured.media[0]));
  ok('采到长帖上下文', Array.isArray(captured.thread) && captured.thread.some((t) => /作者自己回复/.test(t)));
  eq('当前正在查看的评论透传', captured.targetComment, '这条评论想让我回应一下延迟问题');
  ok('采集结果不含凭证 / Key', !/Authorization|ct0|cookie|apiKey|Bearer/i.test(JSON.stringify(captured)));
  const isoDigest = isoWin.__tapeCtxDigest();
  ok('摘要入口返回评论数与作者回复数', isoDigest.comments === 3 && isoDigest.authorReplies === 1);

  let resultEvent = null;
  isoWin.addEventListener('TAPEOUT_CTX_RESULT', (e) => { resultEvent = e; });
  isoWin.dispatchEvent(new CustomEventFake('TAPEOUT_CTX_REQUEST', { detail: ctxReq }));
  ok('异步事件入口回 TAPEOUT_CTX_RESULT', !!resultEvent);
  eq('异步入口 requestId 原样回填', resultEvent && resultEvent.detail.requestId, 'r1');
  ok('异步入口也返回 ok=true 的上下文', !!(resultEvent && resultEvent.detail.ctx && resultEvent.detail.ctx.ok));
  const capSrc = read('context-capture.js');
  ok('采集层不主动发请求 / 不重放', !/fetch\(|XMLHttpRequest|new Request/.test(capSrc));
  ok('采集层不读凭证、不注入 DOM', !/cookie|Authorization|ct0|appendChild|innerHTML\s*=/.test(capSrc));
  ok('采集层只监听约定事件', /TAPEOUT_CTX_REQUEST/.test(capSrc) && /TAPEOUT_CTX_RESULT/.test(capSrc));
  ok('采集层异常时返回 ok=false 而不是抛错', /catch \(e\)/.test(capSrc) && /out\.ok = false/.test(capSrc));

  /* ============================================================ 12. 接线 / 版本 / 合规 */
  console.log('== 12. 接线、版本、权限与隐私合规 ==');
  eq('manifest 版本 1.5.90', manifest.version, '1.5.90');
  eq('产品名仍是 TapeOut 涨粉神器', manifest.name, 'TapeOut 涨粉神器');
  eq('permissions 仍 9 项', manifest.permissions.length, 9);
  eq('host_permissions 仍 34 条（检索不新增固定域名）', manifest.host_permissions.length, 34);
  ok('optional_host_permissions 保留 HTTPS 通配', (manifest.optional_host_permissions || []).indexOf('https://*/*') !== -1);
  eq('content_scripts 仍 3 段', manifest.content_scripts.length, 3);
  const mainJs = manifest.content_scripts[1].js, isoJs = manifest.content_scripts[2].js;
  eq('MAIN 段 world', manifest.content_scripts[1].world, 'MAIN');
  ok('MAIN 段注入 context-core.js / context-api-capture.js 且顺序正确',
    mainJs.indexOf('context-core.js') !== -1 && mainJs.indexOf('context-api-capture.js') === mainJs.indexOf('context-core.js') + 1);
  ok('ISOLATED 段注入 context-core.js / context-capture.js 且顺序正确',
    isoJs.indexOf('context-capture.js') === isoJs.indexOf('context-core.js') + 1);
  ok('第三段不再加载互粉脚本，增长角标样式独立', !isoJs.some((f) => f.indexOf('follow-') === 0) && isoJs.includes('growth-watch.js'));
  eq('ISOLATED 段 css 为增长角标样式', manifest.content_scripts[2].css[0], 'growth-hints.css');

  const bg = read('background.js'), content = read('content.js');
  const popupHtml = read('popup.html'), popupJs = read('popup.js');
  const ctxHtml = read('context.html'), ctxJs = read('context.js');
  ok('后台静态加载 3 个 V2 模块',
    /importScripts\('grok\.js'\)/.test(bg) && /importScripts\('context-core\.js'\)/.test(bg) &&
    /importScripts\('search-service\.js'\)/.test(bg));
  ['CTX_CONFIG_GET', 'CTX_CONFIG_SET', 'CTX_SEARCH_TEST', 'CTX_PERMISSION_REQUEST', 'CTX_PERMISSION_CHECK']
    .forEach((t) => ok('后台路由 ' + t, bg.indexOf(t) !== -1));
  ok('CTX 路由复用主 listener，不新增监听器', /不新增 message listener/.test(bg));
  ok('检索 Key 只从 storage.local 读取', /ctxSearchApiKey/.test(bg) && /storage\.local/.test(bg));
  ok('CTX_CONFIG_SET 删除 apiKey 后再写 sync', /delete s\.apiKey/.test(bg));
  ok('CTX_CONFIG_GET 不下发 Key，只回 hasKey', /hasKey/.test(bg) && /delete s\.apiKey/.test(bg));
  ok('可选主机权限按 origin 申请', /chrome\.permissions\.request\(\{ origins: \[origin\] \}\)/.test(bg));
  ok('GROK_COMMENTS 会先准备 V2 上下文', /prepareV2Context\(/.test(bg) && /payload\.context/.test(bg));
  ok('只有 api / deepseek 模式才用富上下文装配', /apiMode/.test(bg) && /buildRichCommentMessages/.test(bg));
  ok('站内 / 页面 Grok 只追加精简上下文', /pagePromptExtra/.test(bg) && /compactContextText/.test(bg));
  ok('深度模式检索失败自动降级', /degradeReason/.test(bg) && /已自动降级为快速模式/.test(bg));
  ok('诊断信息不含 Key / 请求头', !/apiKey|headers/.test((bg.match(/function v2Info[\s\S]{0,900}/) || [''])[0]));
  ok('callGrok 回传 usage 供面板显示 Token', /usage: \(data && data\.usage\) \|\| null/.test(bg));

  /* 采集结果预览：后台纯函数离线抽取执行 + 前端渲染接线 */
  console.log('== 12a. 上下文采集结果预览 ==');
  const pvFnSrc = /function ctxPreviewOf\(ctx\) \{[\s\S]*?\n\}/.exec(bg);
  ok('后台提供 ctxPreviewOf 纯函数', !!pvFnSrc);
  ok('v2Info 把预览随本次诊断回传', /ctxPreview: ctxPreviewOf\(v2 && v2\.ctx\)/.test(bg));
  const pvSbx = { CtxCore: Core, Date: Date, Number: Number, Array: Array, console: console };
  vm.createContext(pvSbx);
  vm.runInContext((pvFnSrc ? pvFnSrc[0] : '') + '\nthis.__pv = ctxPreviewOf;', pvSbx);
  const pvOut = pvSbx.__pv(fullCtx);
  ok('无上下文时预览返回 null', pvSbx.__pv(null) === null);
  ok('预览含正文 / 作者 / 简介 / 引用 / 长帖 / 媒体 / 目标评论',
    /推理成本/.test(pvOut.post) && pvOut.author.name === '昆哥' && /TapeOut 社区运营/.test(pvOut.author.bio) &&
    /引用推文/.test(pvOut.quotedPost) && pvOut.thread.length === 2 && pvOut.media.length === 2 &&
    /延迟问题/.test(pvOut.targetComment));
  ok('预览评论区已清洗且标注作者回复', pvOut.comments.length === 3 &&
    pvOut.comments[0].isAuthor === true && pvOut.authorReplies.length === 1);
  ok('预览最多展示 8 条评论', pvSbx.__pv(Object.assign({}, fullCtx, {
    comments: Array.from({ length: 30 }, (_, i) => ({ id: 'p' + i, text: '有效评论内容第 ' + i + ' 条关于部署', handle: 'u' + i }))
  })).comments.length === 8);
  ok('预览正文 / 评论逐字段截断，不撑爆消息', pvOut.post.length <= 400 && pvOut.comments.every((c) => c.text.length <= 200));
  ok('预览不含 Key / 请求头 / 凭证', !/apiKey|Authorization|Bearer|cookie|headers/i.test(JSON.stringify(pvOut)));
  ok('候选面板提供可折叠采集预览', /查看本次采集的上下文/.test(content) && /ctxPreview/.test(content));
  ok('预览逐项展示评论、长帖、媒体与引用', /wbx-c-pv-row/.test(content) &&
    /评论区有效内容/.test(content) && /长帖 /.test(content) && /媒体 /.test(content));
  ok('预览用 textContent 渲染不可信文本，不拼 innerHTML',
    !/pvBody\.innerHTML|pvDetails\.innerHTML/.test(content) && /makeCommentEl\('div', 'wbx-c-pv-row'/.test(content));

  ok('content.js 默认开启 V2 且默认 fast', /ctxEnabled: true/.test(content) && /ctxMode: 'fast'/.test(content));
  ok('content.js 监听 V2 设置变化', /'ctxEnabled', 'ctxMode', 'ctxCaptureTimeoutMs'/.test(content));
  ok('采集请求有超时与降级兜底', /requestPageContext\(/.test(content) && /finish\(null\)/.test(content) &&
    /Math\.max\(200, Math\.min\(5000/.test(content));
  ok('采集失败时明确提示降级', /上下文没采到，已自动降级为纯推文正文/.test(content));
  ok('GROK_COMMENTS payload 带 context', /context: pageCtx/.test(content));
  ok('等待浮层显示采集 / 生成阶段', /正在采集推文与评论区/.test(content) && /正在检索资料/.test(content));
  ok('候选面板提供 Fast / Deep / Auto 切换', /wbx-c-v2/.test(content) &&
    /\['fast', '快速'\], \['deep', '深度'\], \['auto', '自动'\]/.test(content));
  ok('候选面板显示采集摘要与降级原因', /ctxDigest/.test(content) && /ctxDegradeReason/.test(content));
  ok('候选面板显示耗时 / Token / 检索来源', /tokenUsage|ctxPrepareMs|ctxSources/.test(content));
  ok('候选面板有重新生成与一键复制', /重新生成/.test(content) && /复制全部/.test(content));
  ok('候选仍需用户确认，不自动发布', !/showCommentPicker[\s\S]{0,4000}click\(\).*发送/.test(content));

  ok('popup 有智能互动设置入口', /id="openCtx"/.test(popupHtml) && /智能互动设置/.test(popupHtml));
  ok('popup 有变量快捷插入区', /id="ctxVarChips"/.test(popupHtml));
  ok('popup 引入 context-core.js', /context-core\.js/.test(popupHtml));
  ok('popup.js 打开 context.html', /context\.html/.test(popupJs));
  ok('popup.js 生成变量 chips', /CtxCore\.VARIABLES/.test(popupJs));
  ok('设置页有 9 变量说明与快捷插入容器', /id="varTable"/.test(ctxHtml) && /id="varChips"/.test(ctxHtml));
  ok('设置页有五维权重与恢复默认', /id="weightRows"/.test(ctxHtml) && /id="resetWeights"/.test(ctxHtml));
  ok('设置页 Key 用 password 输入且留空表示不修改', /type="password" id="searchKey"/.test(ctxHtml) && /留空＝保持已保存的 Key/.test(ctxHtml));
  ok('设置页有采集数量 / 超时 / 预算 / 单条长度',
    ['cfgCommentLimit', 'cfgCaptureTimeoutMs', 'cfgContextBudget', 'cfgMaxChars'].every((id) => ctxHtml.indexOf('id="' + id + '"') !== -1));
  ok('设置页有测试检索 / 可选授权 / 清 Key / 保存',
    ['testSearch', 'requestPerm', 'clearKey', 'saveAll'].every((id) => ctxHtml.indexOf('id="' + id + '"') !== -1));
  ok('设置页声明数据边界（本机 / 不落盘 / 手动发布）', /本机/.test(ctxHtml) && /手动/.test(ctxHtml));
  ok('设置页版本徽标 v1.5.90', /v1\.5\.90/.test(ctxHtml));
  ['CTX_CONFIG_GET', 'CTX_CONFIG_SET', 'CTX_SEARCH_TEST', 'CTX_PERMISSION_REQUEST'].forEach((t) =>
    ok('context.js 调用 ' + t, ctxJs.indexOf(t) !== -1));
  ok('context.js 支持 clearKey', /clearKey/.test(ctxJs));
  ok('context.js 动态读 manifest 版本', /getManifest\(\)\.version/.test(ctxJs));

  const readme = read('README.md');
  ok('README 顶部版本 1.5.90', /版本：\*\*1\.5\.90\*\*/.test(readme));
  ok('README 有 1.5.39 V2.0 章节', /1\.5\.39：X 智能互动助手 V2\.0/.test(readme));
  const listing = JSON.parse(read('store/listing.json'));
  eq('listing 版本 1.5.90', String(listing.version), '1.5.90');
  const changelog = JSON.parse(read('store/CHANGELOG.json'));
  ok('更新日志含 V2.0 与 1.5.38 历史', /V2\.0|智能互动/.test(JSON.stringify(changelog)) &&
    /1\.5\.38/.test(JSON.stringify(changelog)));
  const privacyFiles = ['docs/privacy.html', 'store/privacy-site/index.html'];
  privacyFiles.forEach((f) => {
    const s = read(f);
    ok(f + ' 适用版本 1.5.90', /适用版本：1\.5\.90/.test(s));
    ok(f + ' 说明本机上下文采集与不上传', /1\.5\.39/.test(s) && /本机/.test(s) && /不落盘|不上/.test(s));
  });
  const votePrivacy = path.join(DIR, '..', 'vote-ledger', 'privacy.html');
  ok('vote-ledger 隐私政策存在', fs.existsSync(votePrivacy));
  if (fs.existsSync(votePrivacy)) {
    const vp = fs.readFileSync(votePrivacy, 'utf8');
    ok('vote-ledger 隐私政策也同步 1.5.90', /适用版本：1\.5\.90/.test(vp) && /1\.5\.39/.test(vp));
  }
  ok('docs 介绍页有智能互动卡片 08', /智能互动/.test(read('docs/index.html')));
  const tutorial = '/Users/kentermacbook/Documents/Obsidian Vault/文章创作/X文章/TapePost信仰者工具小白教程-2026-11-14.md';
  const hasTutorial = fs.existsSync(tutorial);
  if (!hasTutorial) console.log('（Obsidian 教程不在原路径，跳过教程断言）');
  if (hasTutorial) {
    const tut = fs.readFileSync(tutorial, 'utf8');
    ok('教程同步 1.5.40 / 1.5.39 与 V2.0 章节', /1\.5\.40/.test(tut) && /1\.5\.39/.test(tut) && /智能互动助手 V2\.0/.test(tut));
  }
  ['context-core.js', 'context-capture.js', 'context-api-capture.js', 'search-service.js',
    'context.html', 'context.js'].forEach((f) => ok('新增运行时文件存在：' + f, exists(f)));
  ['hot.js', 'growth.js', 'content.js', 'popup.js', 'panel.html', 'popup.html', 'hot.html', 'growth.html']
    .forEach((f) => ok('版本兜底同步：' + f, /1\.5\.90/.test(read(f))));
  ok('V2 代码不写死任何第三方 API Key', !/sk-[A-Za-z0-9]{20,}/.test(read('search-service.js')));
  const ssSrc = read('search-service.js');
  ok('检索模块不改写固定权限清单', !/host_permissions\s*:/.test(ssSrc) && !/chrome\.permissions|manifest\./.test(ssSrc));
  ok('检索模块只提供可选授权 origin 计算', /needOrigin/.test(ssSrc) && /optional_host_permissions/.test(ssSrc));

  console.log('\n=== 结果：' + passed + ' 通过 / ' + failed + ' 失败 ===');
  if (failed) process.exitCode = 1;
})().catch((e) => {
  console.error('test-context.js 运行异常：', e && e.stack || e);
  process.exitCode = 1;
});

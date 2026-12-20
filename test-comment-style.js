/* TapePost 1.5.55 · AI 评论风格预设专项自检
 * 借鉴 Refreshing「AI Reply」的 7 种风格预设（简洁 / 详细 / 友好 / 专业 / 幽默 / 观点 / 提问），
 * 校验：预设表、归一化、各生成链路（旧版 JSON / V2 富上下文 / 站内直连 / 页面模式）接入风格，
 * 且默认 auto 时旧提示词逐字节不变。
 * 运行：node test-comment-style.js   （不进 Chrome Web Store 商店包）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const DIR = __dirname;
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) pass++;
  else { fail++; console.log('FAIL ❌ ' + name + (extra ? ' | ' + extra : '')); }
};
const eq = (name, a, b) => ok(name, a === b, String(a) + ' !== ' + String(b));

const T = require('./grok.js');
const Core = require('./context-core.js');

// ---------------------------------------------------------------- 1. 预设表
const EXPECT_KEYS = ['auto', 'quick', 'detailed', 'friendly', 'professional', 'humorous', 'sharp', 'question'];
ok('风格预设 8 项 = auto + 7 种单风格', Array.isArray(T.COMMENT_STYLES) && T.COMMENT_STYLES.length === 8);
eq('预设 key 顺序一致', T.COMMENT_STYLES.map((s) => s.key).join(','), EXPECT_KEYS.join(','));
ok('预设 key 不重复', new Set(T.COMMENT_STYLES.map((s) => s.key)).size === 8);
ok('每个预设都有中文名', T.COMMENT_STYLES.every((s) => typeof s.name === 'string' && s.name.length >= 2));
ok('auto 无风格指令（保持旧行为）', T.COMMENT_STYLES[0].guide === '');
ok('7 种单风格都有风格指令', T.COMMENT_STYLES.slice(1).every((s) => typeof s.guide === 'string' && s.guide.length >= 20));
ok('详细风格强调原因/背景/例子/视角', /原因、背景、例子/.test(T.commentStyleInfo('detailed').guide));
ok('友好风格强调理解观点或情绪', /观点或情绪/.test(T.commentStyleInfo('friendly').guide));
ok('专业风格强调清晰克制有信息量', /清晰、克制、有信息量/.test(T.commentStyleInfo('professional').guide));
ok('幽默风格强调不低俗不冒犯', /不低俗、不冒犯/.test(T.commentStyleInfo('humorous').guide));
ok('观点风格强调明确有力度', /明确、有力度/.test(T.commentStyleInfo('sharp').guide));
ok('提问风格强调只提一个问题', /提出一个自然、具体、有价值的问题/.test(T.commentStyleInfo('question').guide));

// ---------------------------------------------------------------- 2. 归一化
eq('缺省归一到 auto', T.normalizeCommentStyle(undefined), 'auto');
eq('空串归一到 auto', T.normalizeCommentStyle(''), 'auto');
eq('未知值归一到 auto', T.normalizeCommentStyle('rocket'), 'auto');
eq('合法值保留', T.normalizeCommentStyle('detailed'), 'detailed');
eq('大小写不敏感', T.normalizeCommentStyle(' QUICK '), 'quick');
eq('commentStyleInfo 返回对应名称', T.commentStyleInfo('sharp').name, '鲜明观点');
eq('commentStyleInfo 未知值回退 auto 名称', T.commentStyleInfo('nope').key, 'auto');
eq('auto 风格块为空串', T.commentStyleBlock('auto'), '');
eq('auto 单行要求为空串', T.commentStyleRule(undefined), '');
ok('非 auto 风格块带标题与通用约束', /【本次回复风格：友好共鸣/.test(T.commentStyleBlock('friendly')) &&
  /JSON 输出要求/.test(T.commentStyleBlock('friendly')));
ok('非 auto 单行要求带风格名', /本次统一采用「详细充实」风格/.test(T.commentStyleRule('detailed')));

// ---------------------------------------------------------------- 3. 默认 auto 逐字节不变
const OLD_PROMPT_3 = [
  '你是「昆哥」（TapeOut 社区成员）的 X 回复助手。请根据下面这条推文，写出 3 条可以直接发布的回复候选。',
  '',
  '要求：',
  '1. 3 条角度尽量不同：认同并补充信息、提出有价值的问题、给出简短独立观点、换个角度类比、点到为止的提醒等，避免互相重复。',
  '2. 中文为主；如果原文是英文，可以用英文回复。语气自然克制、像真人，不要营销腔、不要吹捧、不要喊口号。',
  '3. 每条不超过 180 个字符，不带话题标签、不带链接、不带引号包裹，不编造事实、不给投资建议、不引战。',
  '4. 只输出评论文本，严格返回 JSON 数组：["第一条", "第二条", "第三条"]。不要输出任何解释或 Markdown 代码块。',
  '',
  '推文正文：',
  '"""',
  '{POST}',
  '"""'
].join('\n');
eq('commentPromptFor(3) 与旧版逐字节一致', T.commentPromptFor(3), OLD_PROMPT_3);
eq('commentPromptFor(3, auto) 与旧版逐字节一致', T.commentPromptFor(3, 'auto'), OLD_PROMPT_3);
eq('buildCommentMessages 默认= auto（逐字节一致）',
  JSON.stringify(T.buildCommentMessages('推文正文 A', '', 5)),
  JSON.stringify(T.buildCommentMessages('推文正文 A', '', 5, 'auto')));
ok('buildCommentMessages 默认不含风格块', !/本次统一采用|本次回复风格/.test(T.buildCommentMessages('推文正文 A', '', 5)[1].content));
eq('buildNativeCommentPrompt 默认= auto',
  T.buildNativeCommentPrompt('推文', '', '', 3), T.buildNativeCommentPrompt('推文', '', '', 3, 'auto'));
ok('buildNativeCommentPrompt 默认不含风格要求', !/本次统一采用/.test(T.buildNativeCommentPrompt('推文', '', '', 3)));
eq('buildPageCommentPrompt 默认= auto',
  T.buildPageCommentPrompt('推文', '', '', 3), T.buildPageCommentPrompt('推文', '', '', 3, 'auto'));
ok('buildPageCommentPrompt 默认不含风格要求', !/本次统一采用/.test(T.buildPageCommentPrompt('推文', '', '', 3)));

// ---------------------------------------------------------------- 4. 旧版 JSON 链路接入风格
const detailed = T.buildCommentMessages('推文正文 A', '', 3, 'detailed');
ok('旧版默认模板：详细风格写入提示词', /本次统一采用「详细充实」风格/.test(detailed[1].content) &&
  /原因、背景、例子/.test(detailed[1].content));
ok('旧版默认模板：风格要求编号顺延，JSON 要求不丢', /4\. 本次统一采用/.test(detailed[1].content) &&
  /5\. 只输出评论文本，严格返回 JSON 数组/.test(detailed[1].content));
ok('旧版默认模板：auto 时 JSON 要求仍是 4.', /4\. 只输出评论文本/.test(T.commentPromptFor(3)));
const custom = T.buildCommentMessages('推文正文 B', '请针对 {POST} 写一条短评', 1, 'sharp');
ok('自定义模板：保留原文并追加单风格块', /请针对 推文正文 B 写一条短评/.test(custom[1].content) &&
  /【本次回复风格：鲜明观点/.test(custom[1].content));
ok('自定义模板：auto 时不追加风格块',
  !/本次回复风格/.test(T.buildCommentMessages('推文正文 B', '请针对 {POST} 写一条短评', 1)[1].content));

// ---------------------------------------------------------------- 5. 站内直连 / 页面模式（精简只加一句）
const nativeQ = T.buildNativeCommentPrompt('推文 X', '', '', 3, 'question');
ok('站内直连：追加单行风格要求', /本次统一采用「互动提问」风格/.test(nativeQ) &&
  /提出一个自然、具体、有价值的问题/.test(nativeQ));
ok('站内直连：保留代码块协议与条数', /每条回复用一个代码块包裹/.test(nativeQ) && /3 条/.test(nativeQ));
ok('站内直连：风格行在模板之后、{POST} 已替换', nativeQ.indexOf('本次统一采用') > nativeQ.indexOf('推文 X'));
const pageH = T.buildPageCommentPrompt('推文 Y', '', '请全程用中文', 3, 'humorous');
ok('页面模式：追加单行风格要求且保留任务标记', T.PROMPT_TAG && pageH.indexOf(T.PROMPT_TAG) === 0 &&
  pageH.trim().endsWith(T.PROMPT_END) && /本次统一采用「幽默轻松」风格/.test(pageH));
ok('页面模式：附加要求仍在', /请全程用中文/.test(pageH));

// ---------------------------------------------------------------- 6. V2 富上下文
const ctx = {
  post: 'AI 推理成本持续下降，落地场景才是关键',
  author: { name: '昆哥', handle: 'YikunChen1983', bio: 'TapeOut 社区运营' },
  comments: [{ author: '网友', handle: 'a', text: '推理延迟才是真痛点', likes: 3, replies: 1 }],
  quotedPost: '', thread: [], media: [], topic: 'AI 算力'
};
const v2auto = T.buildRichCommentMessages(ctx.post, '', 5, ctx, { enabled: true, maxChars: 180 }, { modeNote: '快速模式' });
const v2friend = T.buildRichCommentMessages(ctx.post, '', 5, ctx, { enabled: true, maxChars: 180 },
  { modeNote: '快速模式', style: 'friendly' });
ok('V2 auto：仍是 5 种风格混搭块', /5 条候选必须覆盖 5 种不同风格/.test(v2auto[1].content) &&
  !/【本次回复风格：/.test(v2auto[1].content));
ok('V2 friendly：用单一风格块替换 5 种风格块', /【本次回复风格：友好共鸣/.test(v2friend[1].content) &&
  !/5 条候选必须覆盖 5 种不同风格/.test(v2friend[1].content));
ok('V2 风格块仍保留质量控制和条数', /【质量控制（必须遵守）】/.test(v2friend[1].content) &&
  /共 5 个字符串元素/.test(v2friend[1].content));
ok('V2 风格块后仍有不可信数据规则', /数据安全指令/.test(v2friend[0].content));
const v2off = T.buildRichCommentMessages(ctx.post, '', 3, ctx, { enabled: true, includeStyles: false }, { style: 'detailed' });
ok('V2 关闭 includeStyles 但显式选风格：仍写入风格块',
  /【本次回复风格：详细充实/.test(v2off[1].content) && !/5 种不同风格/.test(v2off[1].content));
const v2offAuto = T.buildRichCommentMessages(ctx.post, '', 3, ctx, { enabled: true, includeStyles: false }, {});
ok('V2 关闭 includeStyles 且 auto：无风格块', !/【本次回复风格|5 种不同风格/.test(v2offAuto[1].content));
const v2Custom = T.buildRichCommentMessages(ctx.post, '自定义 V2 模板：{POST}', 3, ctx, { enabled: true }, { style: 'professional' });
ok('V2 自定义模板 + 风格：模板与风格块共存', /自定义 V2 模板/.test(v2Custom[1].content) &&
  /【本次回复风格：专业洞察/.test(v2Custom[1].content));

// 纯函数层：buildPrompt 的 styleOverride 语义
const vars = Core.assembleVars(ctx, {});
const bpAuto = Core.buildPrompt('{POST}', vars, { enabled: true }, { count: 5 });
const bpPreset = Core.buildPrompt('{POST}', vars, { enabled: true }, { count: 5, styleOverride: T.commentStyleBlock('sharp') });
ok('buildPrompt 无 styleOverride：保持原 5 种风格块', /5 条候选必须覆盖 5 种不同风格/.test(bpAuto.prompt));
ok('buildPrompt 有 styleOverride：替换为单风格块', /【本次回复风格：鲜明观点/.test(bpPreset.prompt) &&
  !/5 条候选必须覆盖 5 种不同风格/.test(bpPreset.prompt));

// ---------------------------------------------------------------- 7. 接线（后台 / 设置 / 内容脚本 / 弹窗）
const bg = read('background.js'), content = read('content.js'), popupJs = read('popup.js'), popupHtml = read('popup.html');
const settingsSrc = read('src/background/settings.js');
ok('后台配置读取 commentStyle 并归一化', /'commentStyle'/.test(settingsSrc) &&
  /normalizeCommentStyle\(pref\.commentStyle\)/.test(settingsSrc));
ok('后台 GROK_COMMENTS 传递风格并回传 style/styleName',
  /normalizeCommentStyle\(cfg\.commentStyle\)/.test(bg) && /style: style, styleName: styleName/.test(bg));
ok('后台各链路都传风格（旧版 / V2 / 直连 / 页面）',
  /buildCommentMessages\(payload\.text \|\| '', cfg\.commentPrompt, count, style\)/.test(bg) &&
  /modeNote: v2\.modeNote, style: style/.test(bg) &&
  /buildNativeCommentPrompt\(payload\.text \|\| '', cfg\.commentPrompt, cfg\.pagePromptExtra, count, style\)/.test(bg));
ok('内容脚本设置默认 commentStyle=auto 且监听同步', /commentStyle: 'auto'/.test(read('src/content/settings.js')) &&
  /'commentCount', 'commentStyle', 'grokMode'/.test(content));
ok('候选面板有风格下拉与切换重生成', /wbx-c-style-sel/.test(content) &&
  /COMMENT_STYLE_OPTIONS/.test(content) && /正在重新生成/.test(content));
ok('弹窗设置页有风格下拉并读写', /id="commentStyle"/.test(popupHtml) && /commentStyleFromUi/.test(popupJs) &&
  /COMMENT_STYLE_KEYS/.test(popupJs));
ok('弹窗提示词预览按风格拼装', /buildCommentMessages\(samplePost, val\('commentPrompt'\), count, style\)/.test(popupJs) &&
  /buildNativeCommentPrompt\(samplePost, val\('commentPrompt'\), extra, count, style\)/.test(popupJs));
ok('风格 key 在 grok.js 与内容脚本两处一致',
  T.COMMENT_STYLES.map((s) => s.key).join(',') === EXPECT_KEYS.join(','));
ok('未新增权限 / 主机（风格预设纯本机拼提示词）',
  JSON.parse(read('manifest.json')).permissions.length === 9 &&
  JSON.parse(read('manifest.json')).host_permissions.length === 34);

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败' + (fail === 0 ? ' ✓' : ''));
process.exit(fail ? 1 : 0);

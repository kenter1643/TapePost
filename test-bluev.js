/* TapePost 1.5.51 · 蓝V新人 100 句语料 + 默认复制模式 + X 改版回复框判定专项自检
 * 运行：node test-bluev.js   （不进 Chrome Web Store 商店包）
 * 方式：require 真实 bluev.js / sites.js；vm 加载从 content.js 抽取的真实判定函数。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const DIR = __dirname;
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) pass++;
  else { fail++; console.log('FAIL ❌ ' + name + (extra ? ' | ' + extra : '')); }
};
const eq = (name, a, b) => ok(name, a === b, String(a) + ' !== ' + String(b));

// ---------------------------------------------------------------- 1. 语料合规
const B = require('./bluev.js');
ok('内置语料 100 句（四类各 25 句）', B.LINES.length === 100 &&
  Object.keys(B.CATEGORIES).length === 4 &&
  Object.values(B.CATEGORIES).every((x) => x.length === 25));
eq('语料无重复', new Set(B.LINES).size, B.LINES.length);
ok('单句不超过 110 字', B.LINES.every((l) => B.cpLen(l) <= B.MAX_LINE_CHARS));
ok('全文不超过 260 字上限', B.MAX_CHARS === 260);

const RISK = /https?:\/\/|www\.|\.com|\.cn\b|价格|涨幅|收益|稳赚|包赚|买入|卖出|投资建议|加我|私信|转发抽奖|点赞抽奖| guaranteed/i;
ok('内置语料不含链接 / 收益承诺 / 导流 / 诱导互动',
  B.LINES.every((l) => !RISK.test(l)), B.LINES.filter((l) => RISK.test(l)).join(' | '));
// 1.5.50 内容口径：每条都带「蓝V新人」，且都围绕原创 / 好文章
ok('每条都带「蓝V新人」关键词',
  B.LINES.every((l) => l.indexOf('蓝V新人') >= 0),
  B.LINES.filter((l) => l.indexOf('蓝V新人') < 0).join(' | '));
ok('每条都围绕原创 / 好文章',
  B.LINES.every((l) => /原创|好文|好文章/.test(l)),
  B.LINES.filter((l) => !/原创|好文|好文章/.test(l)).join(' | '));
ok('四类主题都在（感谢 / 鼓励 / 新号自述 / 交流请教）',
  /感谢/.test(B.CATEGORIES.thanks.join('')) &&
  /鼓励|期待|加油|支持/.test(B.CATEGORIES.encourage.join('')) &&
  /新人|起步|报到|认证/.test(B.CATEGORIES.newcomer.join('')) &&
  /请教|交流|想问|好奇/.test(B.CATEGORIES.exchange.join('')));

// ---------------------------------------------------------------- 2. 自定义与随机
eq('自定义空时回退内置 100 句', B.pool({ bluevCustom: '' }).length, 100);
eq('自定义按行解析、去空行', B.pool({ bluevCustom: '甲句\n\n乙句\n  丙句  ' }).join('|'), '甲句|乙句|丙句');
ok('自定义超过 100 行截断', B.parseCustom(Array.from({ length: 120 }, (_, i) => '句' + i).join('\n')).length === B.MAX_CUSTOM_LINES);
ok('自定义优先于内置', B.pool({ bluevCustom: '自定义一\n自定义二' }).every((x) => x.indexOf('自定义') === 0));

let seq = [0, 0.25, 0.5, 0.75, 0.99];
const rng = () => seq.shift();
ok('pick 走可注入 rng', B.pick({}, null, rng) === B.LINES[0]);
ok('pick 排除上一句（池只剩 1 句时仍返回它）',
  B.pick({ bluevCustom: '只有一句' }, '只有一句') === '只有一句');
ok('pick 在自定义池内 picks', B.pick({ bluevCustom: 'A\nB\nC' }, null, () => 0.4) === 'B');
ok('contains 只认内置整句', B.contains(B.LINES[0]) && !B.contains('随便一句'));

// ---------------------------------------------------------------- 3. 页面接线
const manifest = JSON.parse(read('manifest.json'));
const content = read('content.js'), popupJs = read('popup.js'), popupHtml = read('popup.html');
const sitesJs = read('sites.js');
eq('manifest 版本 1.5.51', manifest.version, '1.5.51');
ok('第一段 content_scripts 挂 bluev.js 且在 content.js 之前', (() => {
  const js = manifest.content_scripts[0].js;
  return js.includes('bluev.js') && js.indexOf('bluev.js') < js.indexOf('content.js');
})());
eq('permissions 仍 9 项', manifest.permissions.length, 9);
eq('host_permissions 仍 34 条', manifest.host_permissions.length, 34);
eq('content_scripts 仍 3 段', manifest.content_scripts.length, 3);
ok('popup 也引入 bluev.js', /<script src="bluev\.js"><\/script>/.test(popupHtml));
ok('content.js 有蓝V设置默认值', /bluevQuickButtons: true/.test(content) && /bluevCustom: ''/.test(content));
ok('content.js 监听蓝V设置变化', /'bluevQuickButtons', 'bluevCustom'/.test(content));
ok('popup 有蓝V设置 / 保存 / 预览 / 清空', ['bluevQuickButtons', 'bluevCustom', 'bluevPreview', 'bluevReset']
  .every((id) => popupHtml.includes('id="' + id + '"') || popupJs.includes(id)));
ok('注入逻辑只有一组蓝V按钮且跟随当前 host',
  /injectedBluevBars\(\)/.test(content) && /wbx-bluev-bar/.test(content) &&
  /if \(bluevOn\) injectBluevBar\(target\)/.test(content));
ok('蓝V按钮写回复用 rewriteReplyOnce + 写后校验 + 恢复原文',
  /function applyQuickBluev/.test(content) &&
  /rewriteReplyOnce\(input, finalText\)/.test(content.match(/function applyQuickBluev[\s\S]*?\n\}/)[0]) &&
  /rewriteReplyOnce\(input, full\)/.test(content.match(/function applyQuickBluev[\s\S]*?\n\}/)[0]));
ok('蓝V按钮文字不污染转发正文', /'蓝V'/.test(content) && /wbx-bluev-btn/.test(content));
// 1.5.51：默认复制模式 —— 不碰 X 编辑器 + 一次性迁移
ok('默认复制模式开启（promoCopyOnly: true）', /promoCopyOnly: true/.test(content) && /promoCopyOnly: true/.test(popupJs));
ok('有一次性迁移且不覆盖用户之后的选择', /function migrateCopyOnly151\(\)/.test(content) &&
  /migrateCopyOnly151\(\);/.test(content) && /copyOnlyMigrated151/.test(content));
ok('复制分支提示为「复制模式」+ Cmd\/Ctrl+V', /复制模式：合规话术已复制/.test(content) &&
  /复制模式：推广句已复制/.test(content));

// ---------------------------------------------------------------- 4. X 改版回复框判定（真实函数）
function grab(name) {
  const re = new RegExp('function ' + name + '\\([\\s\\S]*?\\n\\}\\n');
  const m = content.match(re);
  if (!m) throw new Error('content.js 找不到 ' + name);
  return m[0];
}
const FNS = ['nodeText', 'replyInputSelectors', 'replySendTexts', 'replyButtonMatches',
  'hasReplySendButton', 'isReplyInput', 'replyScopeOf', 'queryReplyNodes',
  'findReplyComposers'].map(grab).join('\n');
const SITES = require('./sites.js').SITE_PROFILES.x.reply;

// 极简 DOM 桩：父链单向、无环；支持 textContent / getAttribute / closest / querySelector(All)
function el(o) {
  o = o || {};
  const e = {
    tagName: o.tag || 'DIV', _attrs: o.attrs || {}, children: o.children || [],
    parentElement: o.parent || null, innerText: o.text || '', textContent: o.text || ''
  };
  e.getAttribute = (k) => (k in e._attrs ? e._attrs[k] : null);
  e.closest = (sel) => {
    let cur = e;
    while (cur) {
      if (/role="dialog"/.test(sel) && /^(dialog)$/.test(String(cur.getAttribute('role') || ''))) return cur;
      if (/data-testid\*="ReplyComposer"/.test(sel) && /ReplyComposer/.test(String(cur.getAttribute('data-testid') || ''))) return cur;
      if (/article/.test(sel) && String(cur.tagName).toLowerCase() === 'article') return cur;
      cur = cur.parentElement;
    }
    return null;
  };
  e.querySelectorAll = (sel) => {
    const out = [];
    const walk = (n) => {
      (n.children || []).forEach((c) => {
        if (/(button|role="button")/.test(sel) && /^(button|input)$/i.test(c.tagName)) out.push(c);
        if (/^\[data-testid\^="tweetButton"\]/.test(sel) && /^tweetButton/.test(String(c.getAttribute('data-testid') || ''))) out.push(c);
        walk(c);
      });
    };
    walk(e);
    return out;
  };
  e.querySelector = (sel) => e.querySelectorAll(sel)[0] || null;
  return e;
}
// 造一条 reply 链：input -> scope -> (可选 outer)；父链单向
function chain(inputAttrs, inputText, buttons, outer) {
  const kids = (buttons || []).map((t) => el({ tag: 'BUTTON', text: t }));
  const scope = el({ children: kids, parent: outer || null });
  const input = el({ attrs: inputAttrs, text: inputText || '', parent: scope });
  scope.children.push(input);
  return { input, scope };
}

function makeCtx(inputs) {
  const doc = { querySelectorAll: (sel) => inputs.filter((i) => {
    if (sel.indexOf('[contenteditable="true"]') >= 0) return String(i.getAttribute('contenteditable')) === 'true';
    if (sel.indexOf('[role="textbox"]') >= 0) return String(i.getAttribute('role')) === 'textbox';
    return true;
  }) };
  const g = {
    document: doc, console: { log() {} }, String, Array, Set, Number, Math, RegExp, Object,
    REPLY_CFG: JSON.parse(JSON.stringify(SITES)),
    settings: { replyInputSelector: '' }
  };
  vm.createContext(g);
  vm.runInContext(FNS + '\nthis.__find = findReplyComposers; this.__isReply = isReplyInput;', g);
  return g;
}
const call = (g, expr) => vm.runInContext(expr, g);

// 旧版：Replying to + 老 testid
{
  const c = chain({ 'aria-label': 'Post text', role: 'textbox', contenteditable: 'true', 'data-testid': 'tweetTextarea_0' }, 'Post your reply', ['Reply']);
  ok('旧版回复框仍可判定', call(makeCtx([c.input]), '__find()').length === 1);
}
// 新版：aria-label / testid 全变，只剩发送按钮文字 Reply
{
  const c = chain({ 'data-testid': 'composer-textbox-v2', role: 'textbox', contenteditable: 'true' }, '', ['Reply']);
  ok('新版回复框（标识全变）靠发送按钮文字兜底可判定', call(makeCtx([c.input]), '__find()').length === 1);
}
// 内联回复框：无文案、无发送按钮文字，但在 dialog 里且挨着 article
{
  const dialog = el({ attrs: { role: 'dialog' } });
  const article = el({ attrs: { 'data-testid': 'tweet' }, tag: 'ARTICLE' });
  const c = chain({ 'data-testid': 'tweetTextarea_3', role: 'textbox', contenteditable: 'true' }, '', [], dialog);
  c.scope.children.push(article);
  ok('内联回复框（无文案）放宽一轮仍能判定', call(makeCtx([c.input]), '__find()').length === 1);
}
// 主发推框必须排除
{
  const c = chain({ role: 'textbox', contenteditable: 'true' }, "What's happening?", ['Post']);
  ok('主发推框仍排除（What is happening）', call(makeCtx([c.input]), '__find()').length === 0);
}
// 中文发送按钮
{
  const c = chain({ role: 'textbox', contenteditable: 'true' }, '', ['回复']);
  ok('中文发送按钮「回复」可判定', call(makeCtx([c.input]), '__find()').length === 1);
}

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败' + (fail === 0 ? ' ✓' : ''));
process.exit(fail ? 1 : 0);

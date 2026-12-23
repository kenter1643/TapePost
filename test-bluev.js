/* TapePost 1.5.71 · 蓝V新人 1000 条鼓励原创语料（同一天随机不重复）+ 写入与复制 + X 改版回复框判定专项自检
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
ok('内置语料 1000 句（单一原创鼓励主题池）', B.LINES.length === 1000 &&
  Object.keys(B.CATEGORIES).length === 1 &&
  B.CATEGORIES.original.length === 1000);
eq('语料无重复', new Set(B.LINES).size, B.LINES.length);
ok('单句不超过 110 字', B.LINES.every((l) => B.cpLen(l) <= B.MAX_LINE_CHARS));
ok('全文不超过 260 字上限', B.MAX_CHARS === 260);

const RISK = /https?:\/\/|www\.|\.com|\.cn\b|价格|涨幅|收益|稳赚|包赚|买入|卖出|投资建议|加我|私信|转发抽奖|点赞抽奖| guaranteed/i;
ok('内置语料不含链接 / 收益承诺 / 导流 / 诱导互动',
  B.LINES.every((l) => !RISK.test(l)), B.LINES.filter((l) => RISK.test(l)).join(' | '));
ok('内置语料全部以 ？/！ 结尾且不带前缀（统一加前缀后由 B.pool 输出）',
  B.LINES.every(l => /[？！]$/.test(l) && !l.includes('蓝V新人')));
ok('1.5.55：输出统一以「蓝V新人，」开头（内置与自定义都加）',
  B.PREFIX === '蓝V新人，' && B.pool({}).every(l => l.startsWith('蓝V新人，')) &&
  B.pool({ bluevCustom: '甲\n乙' }).every(l => l.startsWith('蓝V新人，')) &&
  B.pool({ bluevCustom: '蓝V新人，已有前缀\n乙' })[0] === '蓝V新人，已有前缀');
ok('1.5.71：语料围绕鼓励发布原创作品（原创/创作/作品高频出现）',
  B.LINES.filter(l => /原创|创作|作品/.test(l)).length >= 500 &&
  B.LINES.filter(l => /原创|创作|作品|动笔|亲手|自己拍|自己写|自己剪|自己构思|自己动手|自己产出|自己制作|分享/.test(l)).length >= 850 &&
  ['原创','创作','作品','继续','期待'].every(k => B.LINES.some(l => l.includes(k))));
eq('自定义相同句去重', B.pool({bluevCustom:'甲\n甲'}).length,1);
// ---------------------------------------------------------------- 2. 自定义与随机
eq('自定义空时回退内置 1000 句', B.pool({ bluevCustom: '' }).length, 1000);
eq('自定义按行解析、去空行、统一加前缀', B.pool({ bluevCustom: '甲句\n\n乙句\n  丙句  ' }).join('|'), '蓝V新人，甲句|蓝V新人，乙句|蓝V新人，丙句');
eq('自定义已有前缀不重复加', B.pool({ bluevCustom: '蓝V新人，甲句' })[0], '蓝V新人，甲句');
ok('自定义超过 100 行截断', B.parseCustom(Array.from({ length: 120 }, (_, i) => '句' + i).join('\n')).length === B.MAX_CUSTOM_LINES);
ok('自定义优先于内置', B.pool({ bluevCustom: '自定义一\n自定义二' }).every((x) => x.indexOf('自定义') > 0));

let seq = [0, 0.25, 0.5, 0.75, 0.99];
const rng = () => seq.shift();
ok('pick 走可注入 rng', B.pick({}, null, rng) === B.PREFIX + B.LINES[0]);
ok('pick 排除上一句（池只剩 1 句时仍返回它）',
  B.pick({ bluevCustom: '只有一句' }, '蓝V新人，只有一句') === '蓝V新人，只有一句');
ok('pick 在自定义池内 picks', B.pick({ bluevCustom: 'A\nB\nC' }, null, () => 0.4) === '蓝V新人，B');
ok('contains 认内置整句（带不带前缀都认），不认随便一句',
  B.contains(B.LINES[0]) && B.contains(B.PREFIX + B.LINES[0]) && !B.contains('随便一句'));

// ---------------------------------------------------------------- 3. 页面接线
const manifest = JSON.parse(read('manifest.json'));
const content = read('content.js'), popupJs = read('popup.js'), popupHtml = read('popup.html');
const sitesJs = read('sites.js');
eq('manifest 版本 1.5.77', manifest.version, '1.5.77');
ok('弹窗说明写明 1000 句 + 同一天不重复', /内置 1000 句/.test(popupHtml) && /同一天内随机不重复/.test(popupHtml));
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
// 1.5.55：橙色「T」推广按钮下线，蓝V保留
ok('1.5.55：T 按钮 / 复制模式迁移已下线（注入、默认值、弹窗开关都不再有 T）',
  !/promoQuickButtons/.test(content) && !/promoCopyOnly/.test(content) && !/migrateCopyOnly151/.test(content) &&
  !/wbx-promo-btn/.test(content) && !/promoCopyOnly/.test(popupJs) && !/promoQuickButtons/.test(popupHtml));
ok('蓝V按钮保留且复制提示仍在', /已复制，可按 ⌘V/.test(content) && /wbx-bluev-btn/.test(content));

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

// 用真实按钮事件和可控的编辑器、剪贴板跑一轮，包含重载和换帖。
{
  const input = { innerText: '第一行\n我的想法' };
  let saved, copied, rich = false, rejected = false;
  function load(custom = '') {
    const handlers = {};
    const node = () => ({
      children: [], appendChild(c) { this.children.push(c); c.parentElement = this; },
      addEventListener(k, fn) { handlers[k] = fn; }
    });
    const ctx = {
      SITE: { id: 'x' }, WBX_VERSION: '', TapeBlueV: B, TapePromo: require('./promo.js'),
      settings: { promoCopyOnly: true, bluevCustom: custom },
      document: { createElement: node }, ensureRelative() {},
      chrome: { storage: { local: {
        get(k, cb) { cb({bluevRound: saved}); },
        async set(data) { saved = data.bluevRound; }
      }, onChanged: {addListener(){}} } },
      promoInputFor: bar => bar.__wbxInput, replyHasRichContent: () => rich,
      replyPlainText: el => el.innerText.replace(/\n/g, ''),
      rewriteReplyOnce(el, text) { if (rejected) return false; el.innerText = text; return true; },
      async copyTextFallback(t) { copied = t; return true; },
      showToast() {}, collapseReplySelection() {}
    };
    vm.runInNewContext(grab('normReplyText') + read('src/content/bluev.js'), ctx);
    ctx.injectBluevBar({host:node(),input});
    return (type='click', shiftKey=false) => handlers[type]({shiftKey,preventDefault(){},stopPropagation(){}});
  }
  let click = load();
  const body = input.innerText;
  click();
  const first = copied;
  eq('默认直接写入并复制，保留分段', input.innerText, body + '\n\n' + first);
  click();
  ok('再点更换不叠加', first !== copied && input.innerText === body + '\n\n' + copied);
  const second = copied;
  copied = null;
  click('click', true);
  ok('Shift 点击复制当前句，不改草稿', copied === second && input.innerText === body + '\n\n' + second);
  click('contextmenu');
  eq('右键只移除附加句',input.innerText,body);
  const used = new Set([first,second]);
  let valid = true;
  for (let i=2;i<B.LINES.length;i++) {
    if (i===35) click=load();
    input.innerText='';
    click();
    valid = valid && copied === input.innerText && B.contains(copied);
    used.add(copied);
  }
  ok('换帖和重载后一轮无重复', valid && used.size === B.LINES.length);
  const last = copied;
  input.innerText = body;
  rich=true; click();
  ok('跨轮避开上一句，富文本仅复制',copied!==last && input.innerText===body);
  rich=false; rejected=true; copied=null; click();
  ok('写入被拒后仅复制',B.contains(copied) && input.innerText===body);
  rejected=false;
  click=load('行\n行');
  input.innerText='我说这事可行';
  click();
  ok('点击蓝V写入回复带「蓝V新人，」前缀', copied === '蓝V新人，行' && input.innerText === '我说这事可行\n\n蓝V新人，行');
  eq('自定义短句不误删正文后缀',input.innerText,'我说这事可行\n\n蓝V新人，行');
  click();
  eq('单句池再次点击不能误删',input.innerText,'我说这事可行\n\n蓝V新人，行');
  input.innerText=body; copied=null; click('click', true);
  ok('Shift 可只取新句',copied==='蓝V新人，行' && input.innerText===body);
}


// ---------------------------------------------------------------- 1.5.67 评论弹窗自动复制蓝V回复 + 双击换句
function makeBluevEnv(opts) {
  opts = opts || {};
  const copiedLog = [], toasts = [], notices = [], docListeners = {};
  const dialog = opts.dialog ? {
    getAttribute(k) { return k === 'role' ? 'dialog' : (k === 'aria-modal' ? 'true' : null); }
  } : null;
  const makeNode = (tag) => {
    const n = {
      tagName: String(tag || 'div').toUpperCase(), className: '', children: [], _h: {}, parentElement: null,
      appendChild(c) { c.parentElement = n; n.children.push(c); return c; }
    };
    n.addEventListener = (k, fn) => { n._h[k] = fn; };
    return n;
  };
  const input = opts.input || {
    innerText: opts.initial || '',
    closest(sel) { return dialog && /dialog|aria-modal/.test(sel) ? dialog : null; },
    parentElement: dialog || null,
    getAttribute() { return null; }
  };
  const ctx = {
    SITE: { id: 'x' }, WBX_VERSION: '', TapeBlueV: B, TapePromo: require('./promo.js'),
    settings: { bluevQuickButtons: true, bluevCustom: opts.custom || '' },
    document: {
      createElement: makeNode,
      addEventListener: (k, fn) => { docListeners[k] = fn; },
      activeElement: null
    },
    ensureRelative() {}, promoInputFor: (bar) => bar.__wbxInput,
    replyHasRichContent: () => !!opts.rich,
    replyPlainText: (el) => String(el.innerText || '').replace(/\n/g, ''),
    rewriteReplyOnce(el, text) { el.innerText = text; return true; },
    async copyTextFallback(t) { copiedLog.push(t); return true; },
    showToast(msg) { toasts.push(msg); },
    showNotice(title, body) { notices.push(title + '|' + body); },
    collapseReplySelection() {}
  };
  if (opts.location) ctx.location = opts.location;
  vm.runInNewContext(grab('normReplyText') + read('src/content/bluev.js'), ctx);
  return { ctx, input, copiedLog, toasts, notices, docListeners, makeNode };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

const p1567 = (async function tests1567() {
  // 评论弹窗（回复弹窗）打开：自动复制一句、不写入回复框、只一次
  const e = makeBluevEnv({ dialog: true });
  const host = e.makeNode('div');
  e.ctx.injectBluevBar({ host, input: e.input, scope: null });
  const bar = host.children.filter((n) => String(n.className).includes('wbx-bluev-bar'))[0];
  const btn = bar && bar.children[0];
  await flush();
  eq('1.5.67：打开评论弹窗后自动复制 1 句蓝V回复', e.copiedLog.length, 1);
  const first = e.copiedLog[0] || '';
  ok('1.5.67：自动复制的是带「蓝V新人，」前缀的合规语料', B.contains(first) && first.startsWith('蓝V新人，'));
  eq('1.5.67：自动复制不往回复框写文字', e.input.innerText, '');
  eq('1.5.71：自动复制成功不弹任何提示（去掉「已自动复制蓝V回复…」提示）', e.toasts.length, 0);
  eq('1.5.71：自动复制成功也不弹手动复制通知', e.notices.length, 0);

  // 同一弹窗内的后续扫描 / 重渲染：不重复覆盖剪贴板
  e.ctx.injectBluevBar({ host, input: e.input, scope: null });
  await flush();
  eq('1.5.67：同一弹窗后续扫描不重复复制', e.copiedLog.length, 1);

  // 用户粘贴后双击蓝V：第一下换句并替换，第二下忽略（不连换两句）
  e.input.innerText = first;
  btn._h.click({ detail: 1, shiftKey: false, preventDefault() {}, stopPropagation() {} });
  const second = e.copiedLog[1] || '';
  ok('1.5.67：双击第一下换成另一句并复制', second && second !== first && e.input.innerText === second);
  btn._h.click({ detail: 2, shiftKey: false, preventDefault() {}, stopPropagation() {} });
  eq('1.5.67：双击第二下被忽略', e.copiedLog.length, 2);
  eq('1.5.67：双击后回复框保持第二句', e.input.innerText, second);

  // 普通内联回复框：没有点回复按钮 / 不在弹窗内时不自动复制，点击蓝V仍照旧
  const inline = makeBluevEnv({ dialog: false });
  const host2 = inline.makeNode('div');
  inline.ctx.injectBluevBar({ host: host2, input: inline.input, scope: null });
  await flush();
  eq('1.5.67：普通内联回复框不自动复制', inline.copiedLog.length, 0);
  const bar2 = host2.children[0];
  bar2.children[0]._h.click({ detail: 1, shiftKey: false, preventDefault() {}, stopPropagation() {} });
  ok('1.5.67：普通框点击蓝V仍写入并复制', inline.copiedLog.length === 1 && inline.input.innerText === inline.copiedLog[0]);

  // 点了 X 的回复按钮后：哪怕内联回复框也自动复制（中途不自动写入）
  const armed = makeBluevEnv({ dialog: false });
  armed.docListeners.click({ target: { closest: (sel) => /data-testid="reply"/.test(sel) ? {} : null } });
  const host3 = armed.makeNode('div');
  armed.ctx.injectBluevBar({ host: host3, input: armed.input, scope: null });
  await flush();
  eq('1.5.67：点击回复按钮后自动复制（内联框同样覆盖）', armed.copiedLog.length, 1);
  eq('1.5.67：按钮监听后自动复制同样不写入回复框', armed.input.innerText, '');

  // 静态检查
  ok('1.5.71：构建产物 content.js 含自动复制 / 双击去重 / 回复按钮旁听，且不再含成功提示',
    /function maybeAutoCopyBluev/.test(content) && /function copyBluevAuto/.test(content) &&
    /Number\(e\.detail\) > 1/.test(content) && /data-testid="reply"/.test(content) &&
    !/已自动复制蓝V回复/.test(content) && /maybeAutoCopyBluev\(c, bar\)/.test(content) &&
    /if \(!copied\) \{\s*showNotice/.test(read('src/content/bluev.js')));
})();

// ---------------------------------------------------------------- 1.5.71 1000条语料 + 同一天内随机不重复
function tests1569() {
  let saved;
  let now = new Date(2026, 11, 22, 10, 0, 0).getTime();
  class FakeDate extends Date {
    constructor(...a) { if (!a.length) super(now); else super(...a); }
    static now() { return now; }
  }
  const ctx = {
    SITE: { id: 'x' }, WBX_VERSION: '', TapeBlueV: B, TapePromo: require('./promo.js'),
    settings: { bluevQuickButtons: true, bluevCustom: '' },
    document: { createElement: () => ({ children: [], appendChild() {}, addEventListener() {} }) },
    Date: FakeDate,
    chrome: { storage: { local: {
      get(k, cb) { cb({ bluevRound: saved }); },
      async set(d) { saved = d.bluevRound; }
    }, onChanged: { addListener() {} } } }
  };
  vm.runInNewContext(grab('normReplyText') + read('src/content/bluev.js'), ctx);
  const seen = new Set();
  for (let i = 0; i < 1000; i++) seen.add(ctx.nextBluevLine('', ''));
  eq('1.5.71：同一天内 1000 次抽取全部不重复', seen.size, 1000);
  ok('1.5.71：当天记录写入本地（date + 已用序号）',
    saved && saved.day === '2026-12-22' && Array.isArray(saved.dayIds) && saved.dayIds.length === 1000);
  const extra = ctx.nextBluevLine('', '');
  ok('1.5.71：当天池用尽后仍可继续抽取（自动开新轮）',
    B.contains(extra) && extra.startsWith('蓝V新人，'));
  now = new Date(2026, 11, 23, 9, 0, 0).getTime();
  const nextDay = new Set();
  for (let i = 0; i < 1000; i++) nextDay.add(ctx.nextBluevLine('', ''));
  eq('1.5.71：跨天后重新开一轮且当天仍不重复', nextDay.size, 1000);
  eq('1.5.71：跨天后记录日期更新', saved.day, '2026-12-23');
  const src = read('src/content/bluev.js');
  ok('1.5.71：构建产物 content.js 含按天不重复逻辑',
    /function bluevDayKey/.test(content) && /dayIds/.test(content) && /dayIds/.test(src));
}

p1567.then(tests1569).then(() => {
  console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败' + (fail === 0 ? ' ✓' : ''));
  process.exit(fail ? 1 : 0);
});

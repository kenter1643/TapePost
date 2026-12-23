const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const tags = require('../member-tags.js');
const {initial, added, allMembers} = require('../members.js');

test('member tags classify the whole roster with local rules only', () => {
  assert.equal(allMembers.length, 70);
  assert.deepEqual([...new Set(tags.BUILDERS)].sort(), [...initial].sort());
  const counts = {};
  for (const h of allMembers) {
    const t = tags.meta(h);
    assert.ok(tags.CATEGORIES.some(c => c.id === t.category));
    assert.ok(Array.isArray(t.keywords) && t.keywords.length <= 5);
    counts[t.category] = (counts[t.category] || 0) + 1;
  }
  assert.deepEqual(counts, {builder:21, member:27, eco:9, ai:2, web3:9, project:1, research:1});
  assert.equal(tags.meta('TapeOutWorld').category, 'eco');
  assert.deepEqual(tags.meta('TapeOutWorld').keywords, ['TapeOut','World']);
  assert.deepEqual(tags.meta('TapeAIAgent').keywords, ['TapeAI','Agent']);
  assert.equal(tags.meta('BEMGoGoGo').category, 'eco');
  assert.equal(tags.meta('BruceBlue').category, 'builder');
  assert.equal(tags.meta('aibtctap').category, 'builder');
  assert.deepEqual(tags.meta('aibtctap').keywords, ['BTC']);
  assert.equal(tags.meta('FirstoAI').category, 'ai');
  assert.deepEqual(tags.meta('stave_aibot').keywords, ['AI','Bot']);
  assert.equal(tags.meta('ToshProtocol').category, 'project');
  assert.equal(tags.meta('SohanBTC').category, 'web3');
  assert.equal(tags.meta('Blonskr').category, 'member');
  assert.equal(tags.meta('Blonskr', null, false).category, 'user');
  assert.equal(tags.meta('random_timeline_user', null, false).label, '普通用户');
  assert.deepEqual(tags.meta('random_timeline_user', null, false).keywords, []);
  // 1.5.82：每个关键词独立配色——数量与关键词一致、同一标签内互不重复、不与类别色相同
  for (const h of allMembers) {
    const t = tags.meta(h);
    assert.equal(t.keywordColors.length, t.keywords.length);
    assert.equal(new Set(t.keywordColors).size, t.keywordColors.length);
    assert.ok(t.keywordColors.every(c => /^#[0-9a-f]{6}$/i.test(c) && c.toLowerCase() !== t.color.toLowerCase()));
  }
  assert.deepEqual(tags.meta('TapeOutWorld').keywordColors, ['#c084fc', '#4ade80']);
  assert.deepEqual(tags.meta('TapeAIAgent').keywordColors, ['#4ade80', '#60a5fa']);
  assert.deepEqual(tags.meta('cryptoJane', null, false).keywordColors, ['#f472b6']);
});

test('member tag overrides accept categories, keywords and reset', () => {
  assert.deepEqual(tags.parseKeywords('#AI, ai，社区  工具;工具'), ['AI','社区','工具']);
  const overridden = tags.meta('@TapeOutWorld', {category:'builder', keywords:['自定义','TapeOut']});
  assert.equal(overridden.category, 'builder');
  assert.equal(overridden.full, '社区建设者');
  assert.deepEqual(overridden.keywords, ['自定义','TapeOut']);
  assert.equal(overridden.keywordColors.length, 2);
  assert.notEqual(overridden.keywordColors[0], overridden.keywordColors[1]);
  assert.equal(overridden.auto, false);
  const kwOnly = tags.meta('tapeoutworld', {keywords:'#alpha beta'});
  assert.equal(kwOnly.category, 'eco');
  assert.deepEqual(kwOnly.keywords, ['alpha','beta']);
  assert.equal(tags.meta('blonskr', {category:'nope'}).category, 'member');
});

test('member tag edits persist locally and can be cleared', async () => {
  const db = {};
  const context = {module:{exports:{}}, chrome:{storage:{local:{
    get: async () => db,
    set: async value => Object.assign(db, value)
  }}}};
  vm.runInNewContext(fs.readFileSync('member-tags.js','utf8'), context);
  const api = context.module.exports;
  const map = await api.edit('@TapeOutWorld', {category:'builder', keywords:'KOL, 教程'});
  assert.equal(JSON.stringify(map.tapeoutworld), JSON.stringify({category:'builder', keywords:['KOL','教程']}));
  const cleared = await api.edit('tapeoutworld', null);
  assert.equal(cleared.tapeoutworld, undefined);
});

test('member-tags is wired into members page and X list avatars', () => {
  const html = fs.readFileSync('members.html','utf8');
  const js = fs.readFileSync('members.js','utf8');
  const avatar = fs.readFileSync('avatar-fire.js','utf8');
  const manifest = JSON.parse(fs.readFileSync('manifest.json','utf8'));
  const iso = manifest.content_scripts[2].js;
  assert.ok(html.indexOf('member-tags.js') !== -1 && html.indexOf('member-tags.js') < html.indexOf('avatar-fire.js'));
  assert.match(js, /globalThis\.TapeMemberTags/);
  assert.match(avatar, /tagApi\.meta\(handle, tagStore\[handle\], member, bios\.get\(handle\) \|\| ''\)/);
  assert.match(avatar, /article\[data-testid="tweet"\]/);
  assert.match(js, /renderCats\(/);
  assert.match(js, /className = 'member-card'/);
  assert.match(js, /className = 'm-cat'/);
  assert.match(avatar, /tagApi = globalThis\.TapeMemberTags/);
  assert.match(avatar, /\[data-testid="UserCell"\]/);
  assert.match(avatar, /className = 'tp-fire-tags'/);
  assert.ok(iso.indexOf('member-tags.js') !== -1 && iso.indexOf('member-tags.js') < iso.indexOf('avatar-fire.js'));
});

// 1.5.83：不依赖 TapeOut 名单 / 账号名——bio 也能定类别与关键词，且不误中词内片段
test('1.5.83 bio-driven general tags work without TapeOut membership', () => {
  const ai = tags.meta('mika_k', null, false, 'AI researcher & PhD student building LLM agents');
  assert.equal(ai.category, 'ai');
  assert.deepEqual(ai.keywords, ['AI','Agent','LLM','PhD','研究']);
  const trader = tags.meta('mika_k', null, false, 'Crypto trader | BTC/ETH | DeFi | airdrop hunter');
  assert.equal(trader.category, 'web3');
  assert.deepEqual(trader.keywords, ['BTC','Crypto','ETH','DeFi','空投']);
  const creator = tags.meta('mika_k', null, false, 'Travel blogger & photographer');
  assert.equal(creator.category, 'creator');
  assert.deepEqual(creator.keywords, ['创作者','摄影','旅行']);
  const plain = tags.meta('mika_k', null, false, 'bemused by life');
  assert.equal(plain.category, 'user');
  assert.deepEqual(plain.keywords, []);
  const manual = tags.meta('mika_k', {category:'design', keywords:['X']}, false, 'Crypto trader');
  assert.equal(manual.category, 'design');
  assert.deepEqual(manual.keywords, ['X']);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const {pickRelationSignals} = require('../follow-core.js');

test('public follower counts support both X profile formats without polluting relation signals', () => {
  const seen = new Map();
  const data = [
    {__typename:'User', core:{screen_name:'First'}, legacy:{followers_count:0}},
    {legacy:{screen_name:'Second',followers_count:1000000,following:true}},
    {__typename:'User',core:{screen_name:'Third'},public_metrics:{followers:10001}},
    {core:{screen_name:'Fourth'},counts:{followers:'100'}},
    {core:{screen_name:'Fifth'},other:{screen_name:'Another',followers:2000}},
    {screen_name:'Invalid',followers_count:-1},
    {screen_name:'Missing'},
    {__typename:'Tweet',screen_name:'NotAUser',followers_count:100},
    {screen_name:'Unknown',followers_count:null}
  ];
  const signals = pickRelationSignals(JSON.stringify(data),(h,n)=>seen.set(h,n));
  assert.deepEqual(Object.fromEntries(seen),{first:0,second:1000000,third:10001,fourth:100,another:2000});
  assert.deepEqual(signals,pickRelationSignals(data));
  assert.deepEqual(signals.map(s=>s.handle),['second']);
});

// 1.5.71：个人主页大头像 / 侧栏账号头像挂载兜底（静态接线校验；渲染行为另用 mock 页实测）
const fs = require('node:fs');
const path = require('node:path');
test('1.5.71 profile / account-menu avatar fallback host', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  assert.match(src, /function fallbackAvatars\(hosts\)/);
  assert.match(src, /function squareAround\(node, maxDepth\)/);
  assert.match(src, /a\[href\$="\/photo"\],a\[aria-label="Opens profile photo"\]/);
  assert.match(src, /button\[aria-label="Account menu"\]/);
  assert.match(src, /tp-fire-pos/);
  assert.match(src, /fallbackAvatars\(hosts\);/);
  assert.match(css, /\.tp-fire-host\.tp-fire-pos\s*\{position:relative!important\}/);
});

// 1.5.73：头像下方粉丝数标签（几万粉）
test('1.5.73 follower count label under avatars', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  assert.match(src, /function fmtFans\(n\)/);
  assert.match(src, /万粉/);
  assert.match(src, /亿粉/);
  assert.match(src, /const fans = fmtFans\(total\);/);
  assert.match(src, /old\.dataset\.fans === fans/);
  assert.match(src, /label\.className = 'tp-fire-fans'/);
  assert.match(src, /host\.querySelector\(':scope > \.tp-fire-fans'\)\?\.remove\(\)/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\{/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\[data-size="profile"\]\{/);
});

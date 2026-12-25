const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('1.5.85 互粉管理运行时文件已删除，列表/包清单一致', () => {
  const gone = ['follow-core.js','follow-bridge.js','follow-capture.js','follow-overlay.js','follow-overlay.css','follow.html','follow.js','test-follow.js'];
  for (const f of gone) assert.equal(fs.existsSync(path.join(root, f)), false, f);
  const files = JSON.parse(read('scripts/files.json'));
  assert.equal(files.length, 63);
  assert.ok(files.includes('avatar-counts.js') && files.includes('growth-hints.css'));
  for (const f of files) {
    assert.ok(!/^follow-/.test(f) && f !== 'follow.html' && f !== 'follow.js', f);
    assert.equal(fs.existsSync(path.join(root, f)), true, f);
  }
});

test('1.5.85 manifest 第三段不再加载互粉脚本，增长角标样式独立', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.equal(m.version, '1.5.89');
  assert.equal(m.permissions.length, 9);
  assert.equal(m.host_permissions.length, 34);
  assert.equal(m.content_scripts.length, 3);
  const iso = m.content_scripts[2];
  assert.ok(iso.js.includes('growth-watch.js') && iso.js.includes('avatar-fire.js'));
  assert.ok(iso.js.every((f) => !/^follow-/.test(f)));
  assert.deepEqual(iso.css, ['growth-hints.css']);
  const main = m.content_scripts[1];
  assert.ok(main.js.includes('avatar-counts.js') && !main.js.includes('follow-capture.js'));
  const css = read('growth-hints.css');
  assert.match(css, /#tpgHints/);
  assert.match(css, /pointer-events: none !important/);
  assert.match(css, /@keyframes tpgSpark/);
});

test('1.5.85 弹窗 / 增长面板 / 后台不再有互粉入口或导入路由', () => {
  assert.ok(!/openFollow|互F管理|互粉管理/.test(read('popup.html')));
  assert.ok(!/openFollow|importBigV|互F管理|互粉管理/.test(read('growth.html')));
  assert.ok(!/GROWTH_IMPORT|K_FOLLOW|TAPEFOLLOW_OPEN_PANEL/.test(read('background.js')));
  const core = require('../growth-core.js');
  assert.equal(typeof core.importBigV, 'undefined');
  assert.equal(typeof core.isBigV, 'undefined');
  const s = core.addTarget(core.emptyState(), 'Alice', 'Alice', Date.now()).state;
  assert.equal(s.targets[0].handle, 'alice');
  assert.equal(s.targets[0].source, 'manual');
  // 旧版本机互粉缓存键在安装 / 启动时清理（只删除旧键）
  const bg = read('background.js');
  assert.match(bg, /function purgeLegacyFollow\(\)/);
  for (const k of ['followData','followCapture','followTask','followWhitelist','followSettings','followScanAnchor','followSignals','followSelectionDraft','followOverlayUi','followPageMarks']) {
    assert.ok(bg.includes("'" + k + "'"), k);
  }
  assert.match(bg, /onInstalled\.addListener\(purgeLegacyFollow\)/);
  assert.match(bg, /onStartup\.addListener\(purgeLegacyFollow\)/);
  assert.equal((read('background.js').match(/chrome\.runtime\.onMessage\.addListener/g) || []).length, 7);
});

test('1.5.85 头像粉丝数最小采集模块保留', () => {
  const {pickCounts} = require('../avatar-counts.js');
  const out = pickCounts([{__typename:'User', core:{screen_name:'Alice'}, legacy:{followers_count:12345}}]);
  assert.deepEqual(out, [['alice', 12345]]);
  const src = read('avatar-fire.js');
  assert.match(src, /d\?\.__tapeAvatar !== true/);
  assert.match(src, /TAPE_AVATAR_READY/);
  const csrc = read('avatar-counts.js');
  assert.ok(!/fetch\s*\(|XMLHttpRequest\s*=|new\s+Request/.test(csrc));
});

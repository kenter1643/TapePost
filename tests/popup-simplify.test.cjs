const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

// 1.5.91：弹窗配置面板精简——主界面只留常用开关与入口，其余设置收进点击弹出的「更多设置」层；
// 不再使用的旧配置（X 域名 / 回复框选择器 / 核验提示词 / 页面模式参数 / 自动下载备份）从界面移除。
test('1.5.91 popup keeps common toggles on the main view and moves the rest into a click-open settings sheet', () => {
  const html = read('popup.html');
  const js = read('popup.js');
  // 主界面：快捷开关直接生效
  ['creatorBoard', 'xViews', 'xAvatarFire'].forEach((id) => assert.match(html, new RegExp('id="' + id + '"')));
  assert.match(html, /class="tp-quick"/);
  // 入口与导航
  ['openPanel', 'openGrowth', 'openHot', 'openCtx', 'openVideoDl', 'openSettings'].forEach((id) => assert.match(html, new RegExp('id="' + id + '"')));
  assert.match(html, /href="members\.html"/);
  assert.match(html, /href="tasks\.html"/);
  assert.ok(html.indexOf('class="tp-quick"') < html.indexOf('id="openSettings"'), '快捷开关在更多设置按钮之前');
  assert.ok(html.indexOf('id="openSettings"') < html.indexOf('id="openGrowth"'), '更多设置按钮在功能入口之前');
  assert.ok(html.indexOf('id="openSettings"') < html.indexOf('id="setMask"'), '更多设置按钮在弹出层之前');
  // 弹出层结构
  assert.match(html, /<div id="setMask" class="set-mask" hidden>/);
  assert.match(html, /id="setClose"/);
  assert.match(html, /id="setBody"/);
  assert.ok(html.indexOf('id="save"') > html.indexOf('id="setMask"'), '保存按钮移入设置层');
  // 常用但低频的配置仍在设置层里
  ['sites', 'hash', 'imgWm', 'hd4k', 'videoWm', 'sig', 'source', 'tmpCleanup', 'tmpKeepMinutes',
   'aiComment', 'grokFastMode', 'commentCount', 'commentStyle', 'promoBox', 'bluevBox', 'grokMode',
   'commentPrompt', 'hotPrompt', 'priceEnabled', 'check', 'diag'].forEach((id) =>
    assert.match(html, new RegExp('id="' + id + '"')));
  // 已移除的旧配置不再出现在弹窗里
  ['domain', 'replyInputSelector', 'verifyPrompt', 'pagePromptExtra', 'grokPageUrl', 'grokPageInputSel',
   'grokPageSendSel', 'grokPageRootSel', 'grokPageAnswerSel', 'grokPageQuietMs', 'grokPageTimeoutMs',
   'grokPageAutoSubmit', 'grokPageNewChat', 'grokPreferNative', 'tmpAutoDownload'].forEach((id) =>
    assert.ok(!new RegExp('id="' + id + '"').test(html), '不应再出现 #' + id));
  // 设置层开关与 Esc / 遮罩点击关闭
  assert.match(js, /function settingsSheet\(\)/);
  assert.match(js, /openBtn\.addEventListener\('click', open\)/);
  assert.match(js, /if \(e\.target === mask\) close\(\)/);
  assert.match(js, /e\.key === 'Escape' && !mask\.hidden/);
});

test('1.5.91 popup load/save tolerate removed controls without overwriting stored values', () => {
  const js = read('popup.js');
  const src = read('src/popup/settings.js');
  [js, src].forEach((code) => {
    assert.match(code, /const domainSel = document\.getElementById\('domain'\);\n\s+if \(domainSel\) domainSel\.value/);
    assert.match(code, /const replySel = document\.getElementById\('replyInputSelector'\);\n\s+if \(replySel\) data\.replyInputSelector/);
    assert.match(code, /const domainEl = document\.getElementById\('domain'\);\n\s+if \(domainEl\) data\.xDomain/);
    assert.match(code, /const verifyEl = document\.getElementById\('verifyPrompt'\);\n\s+if \(verifyEl\) data\.verifyPrompt/);
    assert.match(code, /const extra = document\.getElementById\('pagePromptExtra'\);\n\s+if \(extra\) data\.pagePromptExtra/);
    assert.match(code, /\['grokPageAutoSubmit', 'grokPageNewChat', 'grokPreferNative'\]\.forEach\(\(id\) => \{\n\s+const el = document\.getElementById\(id\);\n\s+if \(el\) data\[id\] = !!el\.checked;/);
    assert.ok(!/data\.xDomain = document\.getElementById\('domain'\)\.value/.test(code));
    assert.ok(!/data\.pagePromptExtra = extra \? extra\.value/.test(code));
  });
});

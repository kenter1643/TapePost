const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const listing = JSON.parse(read('store/listing.json'));
const changelog = JSON.parse(read('store/CHANGELOG.json'));

// 1.5.87：Chrome Web Store 以 Keyword Spam（描述含过多 / 不相关关键词）拒审后，
// 商店描述改为面向用户的纯功能说明，版本更新日志移入 store/CHANGELOG.json。
// 本测试锁住对外文案的合规底线，防止更新日志 / 关键词串再被贴回商店描述。
const zhText = listing.detailed_description.join('\n\n');
const enText = listing.detailed_description_en.join('\n\n');
const BANNED = /【1\.\d|互F|速批量取F|破万粉|240 万浏览|240万浏览|限速批量取F|免 Key|F注互F/;
// 1.5.88：公开文案里不得点名的其他平台（中英文名）
const OTHER_PLATFORMS = /微博|知乎|公众号|微信公众号|B站|哔哩哔哩|豆瓣|小红书|抖音|快手|头条|百家号|Weibo|Zhihu|WeChat|Weixin|Bilibili|Douban|Xiaohongshu|Douyin|TikTok|Kuaishou/i;

test('1.5.91 listing 版本与 manifest 一致，更新日志单独留档', () => {
  assert.equal(listing.version, manifest.version);
  assert.ok(Array.isArray(changelog) && changelog.length > 100);
  assert.ok(String(changelog[0]).startsWith('【' + manifest.version));
  assert.ok(changelog.some((x) => String(x).startsWith('【1.5.89')));
  assert.ok(changelog.some((x) => String(x).startsWith('【1.5.88')));
  assert.ok(changelog.some((x) => String(x).startsWith('【1.5.87')));
  assert.ok(changelog.some((x) => String(x).startsWith('【1.5.86')));
  assert.ok(changelog.some((x) => String(x).startsWith('【1.5.85')));
  assert.equal(listing.detailed_description_changelog, 'store/CHANGELOG.json');
});

test('1.5.91 短描述（summary / manifest）简短自然、不堆砌关键词、不含已下线功能与其他平台名', () => {
  assert.ok(listing.summary_132.length <= 132);
  assert.ok(manifest.description.length <= 132);
  assert.equal(listing.summary_132, manifest.description);
  assert.equal(listing.manifest_description_132, listing.summary_132);
  assert.ok(listing.summary_en_132.length <= 132);
  for (const s of [listing.summary_132, listing.summary_en_132, manifest.description]) {
    assert.ok(!BANNED.test(s), 'short summary has banned term: ' + s);
    assert.ok(!OTHER_PLATFORMS.test(s), 'short summary names another platform: ' + s);
    assert.ok((s.match(/[；;]/g) || []).length <= 1, 'short summary should not be a keyword list: ' + s);
  }
});

test('1.5.91 中文商店详细描述为段落式功能说明，不再是更新日志或关键词串', () => {
  const paras = listing.detailed_description;
  assert.ok(Array.isArray(paras) && paras.length >= 6 && paras.length <= 12);
  assert.ok(zhText.length >= 800 && zhText.length <= 3200, 'zh length=' + zhText.length);
  assert.ok(!BANNED.test(zhText), 'zh description has banned / stale term');
  assert.ok(!OTHER_PLATFORMS.test(zhText), 'zh description names another platform');
  assert.ok(!/涨粉神器.*涨粉神器/.test(zhText));
  assert.ok((zhText.match(/；/g) || []).length <= 20, 'too many semicolons (keyword list smell)');
  for (const p of paras) {
    if (/^【[^0-9]/.test(p)) { assert.ok(p.length >= 4); continue; } // 小节标题
    assert.ok(/[。！]$/.test(p), 'paragraph should be a complete sentence: ' + p.slice(0, 20));
    assert.ok(p.length >= 30, 'paragraph too short: ' + p.slice(0, 20));
  }
  // 与可直接粘贴的纯文本文件保持同步
  assert.equal(zhText, read('store/listing-text/description-zh.txt').trim());
  assert.equal(listing.summary_132, read('store/listing-text/summary-zh.txt').trim());
});

test('1.5.91 英文商店详细描述同步，且同样不含关键词堆砌与其他平台名', () => {
  const paras = listing.detailed_description_en;
  assert.ok(Array.isArray(paras) && paras.length >= 6 && paras.length <= 12);
  assert.ok(enText.length >= 1200 && enText.length <= 4500, 'en length=' + enText.length);
  assert.ok(!BANNED.test(enText));
  assert.ok(!OTHER_PLATFORMS.test(enText), 'en description names another platform');
  assert.ok(!/[；;]/.test(enText), 'english description should not use semicolon keyword lists');
  assert.equal(enText, read('store/listing-text/description-en.txt').trim());
  assert.equal(listing.summary_en_132, read('store/listing-text/summary-en.txt').trim());
});

test('1.5.91 上架内部字段（权限理由 / 数据披露）已按 1.5.91 补充', () => {
  for (const k of ['single_purpose', 'host_access_justification', 'data_usage_form_answers', 'listing_sync_note']) {
    assert.ok(String(listing[k]).includes('1.5.91'), k + ' missing 1.5.91');
  }
  assert.ok(listing.host_access_justification.startsWith('【1.5.91 补充】'));
  assert.ok(listing.data_use_disclosure.third_party_data_recipients.startsWith('【1.5.91】无新增第三方接收方'));
  assert.ok(listing.pre_submit_checklist[0].includes('1.5.91') && listing.pre_submit_checklist[0].includes('TapePost_1.5.91_store.zip'));
  assert.ok(listing.pre_submit_checklist.some((x) => x.includes('description-zh.txt')));
});

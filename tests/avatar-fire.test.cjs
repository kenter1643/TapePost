const test = require('node:test');
const assert = require('node:assert/strict');
const {pickCounts} = require('../avatar-counts.js');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

// 1.5.86：修复 avatar-counts.js 在 MAIN world 启动时的 ReferenceError（runCapture 未导出）
// —— 之前 fetch/XHR 没被接管、粉丝数收不到，头像火圈整圈不画。
test('1.5.86 avatar-counts boots in page world, hooks fetch and posts TAPE_AVATAR_COUNTS', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-counts.js'), 'utf8');
  const posted = [];
  const listeners = [];
  const timers = [];
  const payload = JSON.stringify({data:{__typename:'User',core:{screen_name:'Alice'},legacy:{followers_count:12345}}});
  const res = {headers:{get:()=> 'application/json'},clone(){return this},text:()=>Promise.resolve(payload)};
  const nativeFetch = () => Promise.resolve(res);
  const win = {
    addEventListener:(t,f)=>{ if(t==='message') listeners.push(f); },
    postMessage:(m)=>posted.push(m),
    fetch:nativeFetch,
    XMLHttpRequest:function(){}
  };
  const ctx = {window:win,globalThis:win,location:{origin:'https://x.com'},
    setTimeout:(f)=>{ timers.push(f); return timers.length; }, console};
  assert.doesNotThrow(()=>vm.runInNewContext(src,ctx,{filename:'avatar-counts.js'}));
  assert.equal(typeof win.AvatarCounts.runCapture, 'function');
  assert.notEqual(win.fetch, nativeFetch, 'window.fetch should be wrapped');
  // 模拟 avatar-fire.js 就绪
  for (const f of listeners) f({source:win,data:{__tapeAvatar:true,type:'TAPE_AVATAR_READY'}});
  await win.fetch('https://x.com/i/api/graphql/abc/UserByScreenName');
  for (let i=0;i<4;i++) await Promise.resolve();
  while (timers.length) timers.shift()();
  const counts = posted.find(m=>m.type==='TAPE_AVATAR_COUNTS');
  assert.ok(counts, 'should post TAPE_AVATAR_COUNTS');
  assert.equal(counts.__tapeAvatar, true);
  assert.equal(JSON.stringify(counts.entries), JSON.stringify([['alice',12345]]));
});

test('1.5.85 public follower counts support both X profile formats (avatar counts stub)', () => {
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
  const pairs = pickCounts(JSON.stringify(data),(h,n)=>seen.set(h,n));
  assert.deepEqual(Object.fromEntries(seen),{first:0,second:1000000,third:10001,fourth:100,another:2000});
  assert.deepEqual(Object.fromEntries(pairs),Object.fromEntries(seen));
  assert.deepEqual(pickCounts(data).map(x=>x[0]).sort(),['another','first','fourth','second','third']);
});

// 1.5.71：个人主页大头像 / 侧栏账号头像挂载兜底（静态接线校验；渲染行为另用 mock 页实测）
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
  assert.match(src, /const fans = inCard \? '' : fmtFans\(total\);/);
  assert.match(src, /old\.dataset\.fans === fans/);
  assert.match(src, /label\.className = 'tp-fire-fans'/);
  assert.match(src, /host\.querySelector\(':scope > \.tp-fire-fans'\)\?\.remove\(\)/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\{/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\[data-size="profile"\]\{/);
});

// 1.5.75：鼠标停在头像/名字上弹出的资料卡（HoverCard）——星级移到头像右侧，粉丝数不显示（挡住名字）
test('1.5.75 hover card moves stars beside avatar and hides follower label', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  assert.match(src, /\[data-testid="HoverCard"\]/);
  assert.match(src, /const inCard = !!host\.closest\?\.\(/);
  assert.match(src, /const fans = inCard \? '' : fmtFans\(total\);/);
  assert.match(src, /'data-card':inCard \? '1' : '0'/);
  assert.match(src, /old\.dataset\.card === \(inCard \? '1' : '0'\)/);
  assert.match(src, /function cardStars\(tier\)/);
  const ring = src.match(/function ring\(tier[\s\S]*?\n  \}\n/);
  assert.ok(ring && /if \(inCard\) return;\s*\n\s*\/\/ Place large-profile stars/.test(ring[0]));
  assert.match(src, /if \(inCard && tier\) host\.append\(cardStars\(tier\)\);/);
  assert.match(src, /host\.querySelector\(':scope > \.tp-card-stars'\)\?\.remove\(\)/);
  const stars = src.match(/function cardStars\(tier\) \{[\s\S]*?\n  \}/);
  assert.ok(stars && /const n = level \+ 1, step = 13.5, pad = 7, h = 16;/.test(stars[0]));
  assert.ok(stars && /for \(let i = 0; i < n; i\+\+\)/.test(stars[0]));
  assert.ok(stars && /width:w, height:h,/.test(stars[0]));
  assert.match(css, /\.tp-fire-host > svg\.tp-card-stars\{/);
  assert.match(css, /left:calc\(100% \+ 9px\)!important/);
  assert.match(css, /\.tp-card-stars \.tp-rank-star\{/);
});

// 1.5.74：粉丝数改用 k / 万 作单位（<1 千原数，1 千~1 万 x.xk，≥1 万 x.x万）
test('1.5.74 follower count uses k / 万 units', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const m = src.match(/function fmtFans\(n\) \{[\s\S]*?\n  \}/);
  assert.ok(m, 'fmtFans should be extractable');
  const fmtFans = new Function('return (' + m[0] + ')')();
  assert.equal(fmtFans(0), '');
  assert.equal(fmtFans(NaN), '');
  assert.equal(fmtFans(320), '320粉');
  assert.equal(fmtFans(999), '999粉');
  assert.equal(fmtFans(1000), '1k粉');
  assert.equal(fmtFans(1200), '1.2k粉');
  assert.equal(fmtFans(3456), '3.5k粉');
  assert.equal(fmtFans(9999), '10k粉');
  assert.equal(fmtFans(10000), '1万粉');
  assert.equal(fmtFans(12345), '1.2万粉');
  assert.equal(fmtFans(1234567), '123万粉');
  assert.equal(fmtFans(123456789), '1.2亿粉');
  assert.match(src, /\+ 'k粉'/);
  assert.match(src, /\+ '万粉'/);
});

// 1.5.76：X 账号列表（UserCell）里头像下方显示成员的类别与关键词（本机标注，可在成员管理页改）
test('1.5.76 member category and keyword labels under list avatars', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  const iso = manifest.content_scripts[2].js;
  assert.match(src, /const tagKey = 'tpMemberTagsV1'/);
  assert.match(src, /const tagApi = globalThis\.TapeMemberTags/);
  assert.match(src, /\[data-testid="UserCell"\]/);
  assert.match(src, /const tagInfo = !inCard && handle && tagApi \? tagApi\.meta\(handle, tagStore\[handle\], member, bios\.get\(handle\) \|\| ''\) : null/);
  assert.match(src, /old\.dataset\.tags === hostTags/);
  assert.match(src, /tag\.className = 'tp-fire-tags'/);
  assert.match(src, /tag\.dataset\.cat = tagInfo\.category/);
  assert.match(src, /host\.querySelector\(':scope > \.tp-fire-tags'\)\?\.remove\(\)/);
  assert.match(src, /changes\[tagKey\]/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-tags\{/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans \+ \.tp-fire-tags\{top:calc\(100% \+ 27px\)!important\}/);
  assert.match(css, /\[data-testid="UserCell"\]:has\(\.tp-fire-tags\)\{padding-bottom:48px!important\}/);
  assert.ok(iso.includes('member-tags.js') && iso.indexOf('member-tags.js') < iso.indexOf('avatar-fire.js'));
});

// 1.5.80：时间线所有账号都打标签（普通用户兜底），信息流放作者名字行
test('1.5.80 all timeline accounts get tags, feed tags sit in author name row', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  const tagSrc = fs.readFileSync(path.join(__dirname, '..', 'member-tags.js'), 'utf8');
  assert.match(tagSrc, /id:'user', label:'普通用户'/);
  assert.match(tagSrc, /isMember === false \? 'user' : 'member'/);
  assert.match(src, /const tweet = !inCard && !inList && size === 'feed' \? host\.closest\?\.\('article\[data-testid="tweet"\]'\) : null;/);
  assert.match(src, /const tagOnName = !!\(tagInfo && tweet\);/);
  assert.match(src, /if \(String\(k\)\.toLowerCase\(\) === String\(tagInfo\.label\)\.toLowerCase\(\)\) return;/);
  assert.match(src, /function nameAnchor\(tweet, handle\)/);
  assert.match(src, /\[data-testid="User-Name"\] a\[href\]/);
  assert.match(src, /tag\.dataset\.place = 'name'/);
  assert.match(src, /anchor\.insertAdjacentElement\('afterend', tag\)/);
  assert.match(src, /document\.querySelectorAll\('\.tp-fire-tags\[data-place="name"\]'\)/);
  assert.match(css, /\.tp-fire-tags\[data-place="name"\]\{/);
  assert.match(css, /\.tp-fire-tags > \.tp-tag-cat\{/);
  assert.match(css, /\.tp-fire-tags\[data-cat="user"\] > \.tp-tag-cat\{/);
});

// 1.5.81：万粉以上粉丝数标签底色渐变红（大 V 一眼可辨）
test('1.5.81 10k+ fans badge gets red gradient to spotlight big accounts', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  assert.match(src, /const fansHot = !inCard && total != null && total >= 10000 \? '1' : '0';/);
  assert.match(src, /label\.dataset\.hot = fansHot;/);
  assert.match(src, /oldFans\.dataset\.hot === fansHot/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\[data-hot="1"\]\{/);
  assert.match(css, /background:linear-gradient\(180deg,#ff5f45 0%,#e9142c 52%,#9c0b22 100%\)!important/);
  assert.match(css, /\.tp-fire-host > \.tp-fire-fans\[data-hot="1"\]\[data-size="profile"\]\{/);
});

// 1.5.82：类别与关键词拆成独立胶囊，宽度随字数自适应，每个关键词独立配色
test('1.5.82 category and each keyword render as separate auto-width colored chips', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  const tagSrc = fs.readFileSync(path.join(__dirname, '..', 'member-tags.js'), 'utf8');
  const memberCss = fs.readFileSync(path.join(__dirname, '..', 'members.css'), 'utf8');
  // 引擎：配色函数 / 导出 / meta 带 keywordColors
  assert.match(tagSrc, /const KW_PALETTE = \['#60a5fa','#f472b6','#4ade80','#facc15','#c084fc','#fb923c','#2dd4bf','#f87171'\];/);
  assert.match(tagSrc, /function kwColors\(keywords, categoryColor\)/);
  assert.match(tagSrc, /keywordColors:kwColors\(keywords, category\.color\), auto:true/);
  assert.match(tagSrc, /keywordColors:kwColors\(keywords, cat\.color\), auto:false/);
  assert.match(tagSrc, /KW_PALETTE, BUILDERS/);
  // 渲染：wrapper 下 类别胶囊 + 每个关键词一个独立胶囊（不是拼接成一个字符串）
  assert.match(src, /function tagParts\(tagInfo\)/);
  assert.match(src, /function tagSig\(tagInfo, parts\)/);
  assert.match(src, /cat\.className = 'tp-tag tp-tag-cat'/);
  assert.match(src, /cat\.textContent = tagInfo\.label/);
  assert.match(src, /kw\.className = 'tp-tag tp-tag-kw'/);
  assert.match(src, /kw\.textContent = p\.text/);
  assert.match(src, /kw\.style\.setProperty\('--tp-kw', p\.color\)/);
  assert.ok(!src.includes("'｜'"), 'no longer joins category and keywords with full-width bar');
  assert.ok(!src.includes("slice(0,2)"), 'shows all keywords instead of truncating to two');
  // CSS：容器透明、胶囊自适应宽度不截断、类别 / 关键词各自配色
  assert.match(css, /\.tp-fire-tags\{[^}]*width:max-content!important;max-width:none!important/);
  assert.match(css, /\.tp-fire-tags > \.tp-tag\{[^}]*width:auto!important;max-width:none!important/);
  assert.ok(!/\.tp-fire-host > \.tp-fire-tags\{[^}]*max-width:122px/.test(css));
  assert.match(css, /\.tp-fire-tags > \.tp-tag-kw\{[^}]*var\(--tp-kw/);
  assert.match(css, /\.tp-fire-tags > \.tp-tag-cat\{[^}]*var\(--tp-cat/);
  assert.match(memberCss, /\.m-kw\{[^}]*var\(--tp-kw/);
});

// 1.5.83：bio 取自本页 DOM 的 UserDescription（资料卡 / 列表 / 主页），只存内存并传给标签引擎
test('1.5.83 bio is collected from on-page UserDescription and passed into tags', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  assert.match(src, /const bios = new Map\(\);/);
  assert.match(src, /function collectBios\(\)/);
  assert.match(src, /querySelectorAll\('\[data-testid="UserDescription"\]'\)/);
  assert.match(src, /const card = el\.closest\('\[data-testid="HoverCard"\],\[data-testid="hoverCard"\],\[data-testid="UserCell"\]'\)/);
  assert.match(src, /collectBios\(\);\n    const hosts = avatars\(\);/);
  assert.match(src, /bios\.set\(handle, text\)/);
  assert.match(src, /bios\.get\(handle\) \|\| ''/);
});

// 1.5.84：标签底色实色化——类别与关键词胶囊都用各自颜色的实色渐变底 + 白字
test('1.5.84 tag capsules use solid colour gradient backgrounds with white text', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  const mem = fs.readFileSync(path.join(__dirname, '..', 'members.css'), 'utf8');
  assert.match(css, /\.tp-fire-tags > \.tp-tag-cat\{[^}]*linear-gradient\(180deg,color-mix\(in srgb,var\(--tp-cat,#9aa4b2\) 92%,#ffffff\) 0%,color-mix\(in srgb,var\(--tp-cat,#9aa4b2\) 70%,#000000\) 100%\)/);
  assert.match(css, /\.tp-fire-tags > \.tp-tag-kw\{[^}]*linear-gradient\(180deg,color-mix\(in srgb,var\(--tp-kw,#60a5fa\) 90%,#ffffff\) 0%,color-mix\(in srgb,var\(--tp-kw,#60a5fa\) 68%,#000000\) 100%\)/);
  assert.match(css, /\.tp-fire-tags > \.tp-tag-kw\{[^}]*color:#ffffff!important/);
  assert.match(css, /\.tp-fire-tags\[data-cat="user"\] > \.tp-tag-cat\{[^}]*linear-gradient\(180deg,color-mix\(in srgb,var\(--tp-cat,#8b93a1\) 86%,#ffffff\) 0%,color-mix\(in srgb,var\(--tp-cat,#8b93a1\) 62%,#000000\) 100%\)/);
  assert.match(mem, /\.m-kw\{[^}]*linear-gradient\(180deg,color-mix\(in srgb,var\(--tp-kw,#9aa4b2\) 90%,#ffffff\) 0%,color-mix\(in srgb,var\(--tp-kw,#9aa4b2\) 68%,#000000\) 100%\)[^}]*color:#fff/);
});

// 1.5.91：去掉 BEM 帽子，成员账号与普通账号统一只画火焰圈（成员名单仍用于标签分类）
test('1.5.91 BEM cap removed; avatars render the same fire ring for everyone', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'avatar-fire.js'), 'utf8');
  const css = fs.readFileSync(path.join(__dirname, '..', 'tapepost.css'), 'utf8');
  const members = fs.readFileSync(path.join(__dirname, '..', 'members.html'), 'utf8');
  const membersCss = fs.readFileSync(path.join(__dirname, '..', 'members.css'), 'utf8');
  assert.ok(!/addCap|tp-bem-cap|tp-bem-letter|tp-bem-sweep|tp-bem-jet|tp-bem-spark|BEM 成员帽|tp-cap-preview|BEM 帽子/.test(src));
  assert.ok(!/tp-bem|cap-preview|tp-fire-preview/.test(css));
  assert.ok(!/BEM 帽子|tp-cap-preview/.test(members));
  assert.ok(!/tp-cap-preview/.test(membersCss));
  assert.match(src, /function ring\(tier, size = 'feed', fans = '', inCard = false, tags = ''\)/);
  assert.match(src, /host\.classList\.toggle\('tp-fire-host', !!tier\);/);
  assert.match(src, /if \(tier\) \{\n\s+if \(getComputedStyle\(host\)\.position === 'static'\) host\.classList\.add\('tp-fire-pos'\);\n\s+host\.append\(ring\(tier,size,fans,inCard,hostTags\)\);/);
  assert.match(src, /const member = members\.has\(handle\);/);
  assert.match(src, /tagApi\.meta\(handle, tagStore\[handle\], member, bios\.get\(handle\) \|\| ''\)/);
  assert.ok(!/location\.protocol === 'chrome-extension:'/.test(src));
  assert.ok(!/data-member/.test(src));
});

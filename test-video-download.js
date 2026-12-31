/* 1.5.41 多站视频下载 · 专项离线自检（不进商店包） */
const fs = require('fs');
const path = require('path');
const C = require('./video-dl-core.js');
const Cap = require('./video-dl-capture.js');
const Hover = require('./video-dl-hover.js');

const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
let pass = 0, fail = 0;
function ok(name, cond) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}
function eq(name, a, b) { ok(name + ' (' + JSON.stringify(a) + ')', a === b); }

console.log('== 1. 版本与权限基线 ==');
const manifest = JSON.parse(read('manifest.json'));
eq('manifest 版本 1.5.91', manifest.version, '1.5.91');
eq('permissions 仍 9 项', manifest.permissions.length, 9);
eq('固定 host_permissions 仍 34 条', manifest.host_permissions.length, 34);
ok('localhost 只在 optional_host_permissions',
  manifest.optional_host_permissions.includes('http://127.0.0.1:7799/*') &&
  !manifest.host_permissions.some((h) => /127\.0\.0\.1|localhost/.test(h)));
ok('未新增 nativeMessaging / webRequest 权限',
  !manifest.permissions.includes('nativeMessaging') && !manifest.permissions.includes('webRequest'));
eq('content_scripts 仍 3 段', manifest.content_scripts.length, 3);
ok('content_scripts 无常驻采集脚本',
  !JSON.stringify(manifest.content_scripts).includes('video-dl-capture.js') &&
  !JSON.stringify(manifest.content_scripts).includes('video-dl-core.js'));
ok('悬停按钮脚本/样式只进第一段 ISOLATED',
  manifest.content_scripts[0].js.includes('video-dl-hover.js') &&
  (manifest.content_scripts[0].css || []).includes('video-dl-hover.css') &&
  !manifest.content_scripts[1].js.includes('video-dl-hover.js') &&
  !manifest.content_scripts[2].js.includes('video-dl-hover.js') &&
  !manifest.content_scripts[0].world);
['content.js', 'popup.js', 'growth.js', 'hot.js', 'context.js'].forEach((f) =>
  ok('版本兜底同步：' + f, /1\.5\.91/.test(read(f))));
ok('video-dl.html / .js 版本 1.5.91', /1\.5\.91/.test(read('video-dl.html')) && /1\.5\.91/.test(read('video-dl.js')));

console.log('== 2. 纯逻辑：站点与入口 ==');
eq('默认端口 7799（错开小耳 7788）', C.DEFAULT_PORT, 7799);
ok('端口可选范围', C.portOf('abc') === 7799 && C.portOf('9000') === 9000 && C.portOf('80') === 7799);
eq('X 单帖识别', C.siteLabel('https://x.com/a/status/123'), 'X / Twitter');
eq('X 时间线识别', C.targetPlan('https://x.com/home').mode, 'feed');
eq('X 单帖走 page', C.targetPlan('https://x.com/a/status/1').mode, 'page');
eq('YouTube 长链', C.siteLabel('https://www.youtube.com/watch?v=x'), 'YouTube');
eq('YouTube 短链', C.siteLabel('https://youtu.be/abc'), 'YouTube');
eq('B站识别', C.siteLabel('https://www.bilibili.com/video/BV1'), 'B站');
eq('抖音走 direct', C.targetPlan('https://www.douyin.com/video/1').mode, 'direct');
eq('小红书走 direct', C.targetPlan('https://www.xiaohongshu.com/explore/abc').mode, 'direct');
eq('未知站点归 other', C.targetPlan('https://example.com/v').site, 'other');
ok('每个站点都有 referer', C.SITES.every((s) => /^https:\/\//.test(s.referer)));

console.log('== 3. 纯逻辑：本机地址与令牌 ==');
eq('apiBase', C.apiBase(7799), 'http://127.0.0.1:7799');
eq('needOrigin', C.needOrigin(7799), 'http://127.0.0.1:7799/*');
eq('无令牌不发头', Object.keys(C.authHeaders('')).length, 0);
eq('令牌作为 X-TVD-Token', C.authHeaders('abc')['X-TVD-Token'], 'abc');
eq('health 正常识别', C.healthOf({ ok: true, service: 'tapeout-videodl', version: '1.0.0' }).ok, true);
eq('health 拒绝其他服务', C.healthOf({ ok: true, service: 'other' }).ok, false);

console.log('== 4. 安全边界：只交给公网地址 ==');
ok('公网 https 地址放行', C.isPublicHttpUrl('https://x.com/a/status/1'));
ok('公网 http 地址放行', C.isPublicHttpUrl('http://example.com/v.mp4'));
['http://127.0.0.1:7788/', 'http://localhost/x', 'http://10.0.0.1/', 'http://192.168.1.1/',
 'http://172.16.0.1/', 'file:///etc/passwd', 'javascript:alert(1)', 'ftp://x/y',
 'http://a.local/'].forEach((u) => ok('拒绝内网/非 http(s)：' + u, !C.isPublicHttpUrl(u)));
eq('/file 文件名清洗', C.safeName('../etc/passwd'), '_etc_passwd');
eq('/file 文件名上限', C.safeName('x'.repeat(300)).length, 150);
ok('/file URL 编码', C.fileUrl(7799, 'a b.mp4').includes('a%20b.mp4'));

console.log('== 5. 纯逻辑：历史与状态 ==');
const hist = [
  { url: 'a', status: 'done', dest: 'downloads', filesize: 1024, filename: 'a.mp4', timestamp: '2026-11-29T10:00:00' },
  { url: 'b', status: 'failed', dest: 'tapepost', timestamp: '2026-11-29T09:00:00' }
];
const merged = C.mergeHistory(hist, [{ url: 'c', status: 'queued', timestamp: '2026-11-29T11:00:00' }]);
eq('历史合并 3 条', merged.length, 3);
eq('pending 排最前', merged[0].url, 'c');
eq('phase 映射 queued', C.phaseOf({ url: 'c', status: 'queued' }, []), 'queued');
eq('phase 映射 downloading', C.phaseOf({ url: 'x', status: 'queued' }, [{ url: 'x' }]), 'queued');
eq('无状态有 pending 视为排队中', C.phaseOf({ url: 'x' }, [{ url: 'x' }]), 'queued');
eq('无状态无 pending 视为下载中', C.phaseOf({ url: 'x' }, []), 'downloading');
const s = C.summary(merged);
eq('summary.done', s.done, 1); eq('summary.failed', s.failed, 1); eq('summary.active', s.active, 1);
eq('formatSize', C.formatSize(1048576), '1.0 MB');
ok('可送去掉水印', C.canSendToInpaint(hist[0]));
ok('失败项不可送去掉水印', !C.canSendToInpaint(hist[1]));
ok('非视频不可送去掉水印', !C.canSendToInpaint({ status: 'done', filename: 'a.txt' }));

console.log('== 6. 采集层：只读边界 ==');
['findXPostWithVideo', 'grabDouyinStream', 'grabDouyinStreamAsync', 'grabXhsStream', 'grabXhsStreamAsync'].forEach((k) => {
  const fn = Cap[k];
  ok(k + ' 自包含', typeof fn === 'function' && !/require\(|chrome\.|VdlCore|VdlCapture/.test(fn.toString()));
  ok(k + ' 不发请求/不改 DOM', !/fetch\(|appendChild|insertAdjacentHTML|createElement|\.click\(/.test(fn.toString()));
});
ok('抖音只挑无签名链接', /tk=webid/.test(Cap.grabDouyinStreamAsync.toString()) &&
  /isSigned\(candidates\[n\]\)/.test(Cap.grabDouyinStreamAsync.toString()));
ok('小红书四条只读兜底都在同步采集函数里',
  ['__INITIAL_STATE__', "querySelectorAll('script')", "querySelectorAll('video')", 'getEntriesByType']
    .every((k) => Cap.grabXhsStream.toString().includes(k)));
ok('小红书同步注入函数不引用外部符号',
  typeof Cap.grabXhsStream === 'function' &&
  !/VdlCapture|VdlCore|grabXhsStreamAsync/.test(Cap.grabXhsStream.toString()));
ok('X 采集回溯单帖链接', /status\\\/|status\//.test(Cap.findXPostWithVideo.toString()));
ok('采集均带重试等待', /setTimeout/.test(Cap.grabDouyinStreamAsync.toString()) &&
  /setTimeout/.test(Cap.grabXhsStreamAsync.toString()));

console.log('== 6b. 悬停按钮：纯逻辑与只读边界 ==');
eq('开关默认开启', Hover.enabledOf(undefined), true);
eq('开关显式关闭', Hover.enabledOf(false), false);
ok('只认 video 标签', Hover.isVideo({ tagName: 'VIDEO' }) && !Hover.isVideo({ tagName: 'DIV' }) && !Hover.isVideo(null));
eq('标题截断', Hover.safeTitle('  a   b  ', 80), 'a b');
eq('X 信息流回溯单帖', Hover.postUrlOf('/alice/status/123?s=20', 'https://x.com/home'), 'https://x.com/alice/status/123');
eq('无单帖链接回退页面地址', Hover.postUrlOf('/alice/likes', 'https://x.com/home'), 'https://x.com/home');
eq('小红书走 direct', Hover.payloadOf('https://www.xiaohongshu.com/explore/abc', 't', 'xiaohongshu').direct, true);
eq('B站走 page', Hover.payloadOf('https://www.bilibili.com/video/BV1', 't', '').direct, false);
eq('direct host 归一化', Hover.payloadOf('https://www.douyin.com/video/1', 't', 'douyin').host, 'douyin');
ok('按钮文案带下载标识', /下载视频/.test(Hover.labelOf(false)) && /下载视频/.test(Hover.labelOf(true)));
/* 1.5.45 回归：鼠标移出 video 后点击浮层按钮仍须拿到目标 */
const fakeVideo = { tagName: 'VIDEO' };
eq('点击目标优先取 activeVideo', Hover.pickTarget(fakeVideo, null), fakeVideo);
eq('activeVideo 为空才回退 hovered', Hover.pickTarget(null, fakeVideo), fakeVideo);
eq('两者皆空返回 null', Hover.pickTarget(null, null), null);
const hoverJs = read('video-dl-hover.js');
ok('onClick 用 pickTarget 而非裸 hovered', /Core\.pickTarget\(activeVideo, hovered\)/.test(hoverJs));
ok('onOut 不清空 activeVideo（浮层可点）', /function onOut\(e\) \{[\s\S]{0,260}hovered = null; scheduleHide\(\);/.test(hoverJs) && !/onOut[\s\S]{0,200}activeVideo = null/.test(hoverJs));
ok('无目标时给出可见提示而非静默 return', /请把鼠标移到视频上/.test(hoverJs));
ok('悬停脚本不发请求/不读凭证',
  !/fetch\(|XMLHttpRequest|\.cookie|Authorization|ct0/.test(hoverJs));
ok('悬停脚本不改页面 DOM 结构',
  !/innerHTML\s*=/.test(hoverJs) && !/\.click\(/.test(hoverJs) && !/scrollTo|window\.scroll/.test(hoverJs));
ok('悬停脚本选择器全带前缀', /tpd-vdl-hover/.test(read('video-dl-hover.css')) &&
  /PREFIX\s*=/.test(hoverJs) && !/querySelector\('\.btn'\)/.test(hoverJs));
ok('后台悬停路由复用主监听器（仍 7 个）',
  /msg\.type === 'VDL_HOVER_DOWNLOAD'/.test(read('background.js')) &&
  (read('background.js').match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 7);
ok('悬停路由走本机 /download 与令牌', (() => {
  const bg = read('background.js');
  const at = bg.indexOf("msg.type === 'VDL_HOVER_DOWNLOAD'");
  const seg = at >= 0 ? bg.slice(at, at + 8000) : '';
  return /\/download-direct/.test(seg) && /C\.authHeaders\(token\)/.test(seg);
})());
ok('下载页有悬停开关并落 storage.local',
  /id="hoverEnabled"/.test(read('video-dl.html')) &&
  /vdlHoverEnabled/.test(read('video-dl.js')));

/* 1.5.45 真机故障回归：MV3 service worker 只允许顶层同步 importScripts。
 * 旧版把 video-dl-core / video-dl-capture 放在 onMessage 的 async 回调里
 * 「按需加载」，Chrome 直接抛运行时异常、被空 catch 吞掉，VdlCore 永远
 * undefined，页面只提示「下载模块不可用」。此断言防止同类写法回流。 */
const bgTop = (() => {
  const bg = read('background.js');
  const cut = bg.indexOf('const GROK_DEFAULTS');
  return cut > 0 ? bg.slice(0, cut) : '';
})();
ok('后台顶层静态导入 video-dl-core.js', /importScripts\('video-dl-core\.js'\)/.test(bgTop));
ok('后台顶层静态导入 video-dl-capture.js', /importScripts\('video-dl-capture\.js'\)/.test(bgTop));
ok('悬停下载路由内不再动态 importScripts', (() => {
  const bg = read('background.js');
  const at = bg.indexOf("msg.type === 'VDL_HOVER_DOWNLOAD'");
  const end = bg.indexOf('CTX_CONFIG_GET', at);
  return at >= 0 && end > at && !/importScripts\s*\(/.test(bg.slice(at, end));
})());
ok('顶层静态导入未增加 onMessage 监听器',
  (read('background.js').match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 7);


/* 1.5.46 真机故障回归：小红书「提交中→没反应」。 */
console.log('== 6c. 1.5.46 真机链路兜底 ==');
const bg46 = read('background.js');
const at46 = bg46.indexOf("msg.type === 'VDL_HOVER_DOWNLOAD'");
const seg46 = at46 >= 0 ? bg46.slice(at46, bg46.indexOf('CTX_CONFIG_GET', at46)) : '';
ok('后台先校验本机地址可选权限', /permissions\.contains/.test(seg46) && /尚未授权本机地址/.test(seg46));
ok('直链失败降级页面模式而非静默抛错', /fallback = true/.test(seg46) && /降级页面模式/.test(seg46));
ok('fetch 带 12 秒超时', /AbortSignal\.timeout\(12000\)/.test(seg46));
ok('写本机诊断 vdlLastTrace', /vdlLastTrace/.test(seg46));
ok('采集改同步注入且后台逐次重试', /Cap\.grabXhsStream\b/.test(seg46) && /rounds = isDouyin \? 1 : 8/.test(seg46));
ok('下载页补引采集模块', /<script src="video-dl-capture\.js"><\/script>/.test(read('video-dl.html')));
ok('下载页改用同步采集函数', /VdlCapture\.grabXhsStream\b/.test(read('video-dl.js')) &&
  /VdlCapture\.grabDouyinStream\b/.test(read('video-dl.js')));
ok('结果条独立且不被 hide() 收起', /tpd-vdl-hover-status/.test(read('video-dl-hover.css')) &&
  /function showStatus/.test(hoverJs) && /ensureStatus\(\)/.test(hoverJs) &&
  !/function hide\(\)[\s\S]{0,120}statusEl/.test(hoverJs));
ok('15 秒无响应兜底', /15000/.test(hoverJs) && /timeoutTextOf/.test(hoverJs));
ok('失败原因完整回传 UI', /resultTextOf\(res\)/.test(hoverJs) && /下载未提交：/.test(hoverJs));
ok('结果文案与超时文案可离线自检', Hover.resultTextOf({ ok: false, error: '连不上' }).kind === 'err' &&
  /15 秒未响应/.test(Hover.timeoutTextOf().text));
ok('daemon 私有网络预检头', /Access-Control-Allow-Private-Network/.test(read('daemon/tapeout-videodl.py')));
ok('后台仍 7 个监听器', (bg46.match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 7);


/* 1.5.47 真机故障回归：下载文件名必须是视频页面 / 笔记标题。 */
console.log('== 6d. 1.5.47 文件名 = 视频页面标题 ==');
eq('core 站点通用标题判空', C.cleanTitle('小红书_沪ICP备20261129'), '');
eq('core 抖音通用标题判空', C.cleanTitle('抖音精选电脑版 - 抖音旗下优质视频平台'), '');
eq('core 剥离结尾站点名', C.cleanTitle('00后靠AI赚了110亿 - 小红书'), '00后靠AI赚了110亿');
eq('core 不误伤含站点词的真实标题', C.cleanTitle('我在小红书学到的 3 招'), '我在小红书学到的 3 招');
eq('hover 同样清洗通用标题', Hover.cleanTitle('小红书_沪ICP备20261129'), '');
eq('hover 从 DOM 读真实笔记标题', Hover.titleFromDom({
  querySelector: (s) => s === '#detail-title' ? { textContent: '港珠通勤的一天' } : null,
  title: '小红书_沪ICP备20261129'
}), '港珠通勤的一天');
ok('悬停点击不再直接用 document.title', /Core\.titleFromDom\(document\)/.test(hoverJs));
ok('悬停 payload 标题先清洗', /title: cleanTitle\(title, 80\)/.test(hoverJs));
ok('后台用 cleanTitle 且可注入 grabPageTitle', /C\.cleanTitle/.test(seg46) &&
  /Cap2\.grabPageTitle/.test(seg46) && /fileForUi/.test(seg46));
ok('后台把文件名回传结果条', /filename: ok \? fileForUi : ''/.test(bg46) && /文件名：/.test(hoverJs));
ok('结果条显示实际文件名', /文件名：真实笔记\.mp4/.test(
  Hover.resultTextOf({ ok: true, filename: '真实笔记.mp4' }).text));
ok('下载页标题清洗并注入 MAIN world 标题函数', /C\.cleanTitle/.test(read('video-dl.js')) &&
  /VdlCapture\.grabPageTitle/.test(read('video-dl.js')));
ok('采集模块导出自包含 grabPageTitle', typeof Cap.grabPageTitle === 'function' &&
  !/VdlCapture|VdlCore|cleanT\(/.test(Cap.grabPageTitle.toString()));
ok('采集函数清洗当前笔记标题并回退 DOM 标题',
  /cleanT\(r\.title, 80\) \|\| domTitle\(active\)/.test(read('video-dl-capture.js')));
const svc47 = read('daemon/tapeout-videodl.py');
ok('daemon 标题即文件名、不再拼平台前缀与日期',
  /def clean_title/.test(svc47) && /stem = clean_title\(title\)/.test(svc47) &&
  !/%s_%s_%s" % \(platform, safe_name\(title/.test(svc47));
ok('daemon 同名文件不覆盖（进程内路径预留）', /def reserve_path/.test(svc47) && /return reserve_path\(DOWNLOADS/.test(svc47) && /_reserved\.add/.test(svc47));
ok('daemon 防 yt-dlp 模板注入', /replace\("%", "_"\)/.test(svc47));
let pyOut = '';
try {
  const pyCode = [
    "import importlib.util",
    "s=importlib.util.spec_from_file_location('v','daemon/tapeout-videodl.py')",
    "m=importlib.util.module_from_spec(s); s.loader.exec_module(m)",
    "print('CLEAN=', repr(m.clean_title('小红书_沪ICP备20261129')))",
    "print('REAL=', repr(m.clean_title('00后靠AI赚了110亿 - 小红书')))",
    "print('NAME=', m.out_path('https://www.xiaohongshu.com/explore/a','downloads','教科书级别送礼').name)"
  ].join('\n');
  const r = require('child_process').spawnSync('python3', ['-c', pyCode],
    { cwd: __dirname, encoding: 'utf8' });
  pyOut = (r && r.stdout) || '';
} catch (e) {}
ok('daemon 清洗站点通用标题', /CLEAN= ''/.test(pyOut), pyOut.trim());
ok('daemon 保留真实笔记标题', /REAL= '00后靠AI赚了110亿'/.test(pyOut), pyOut.trim());
ok('daemon 真实落盘名 = 标题（无前缀/日期）', /NAME= 教科书级别送礼\.mp4/.test(pyOut), pyOut.trim());


/* 1.5.48 真机故障回归：YouTube 无按钮 + 连下第二条笔记串台。 */
console.log('== 6e. 1.5.48 YouTube 与当前视频定位 ==');
const cap48 = read('video-dl-capture.js');
const seg0 = manifest.content_scripts[0];
ok('第一段 content_scripts 含 YouTube 与短链',
  seg0.matches.some((m) => /youtube\.com\/\*/.test(m)) &&
  seg0.matches.some((m) => /youtu\.be\/\*/.test(m)));
ok('新增站点匹配后固定权限基线不变',
  manifest.permissions.length === 9 && manifest.host_permissions.length === 34 &&
  manifest.content_scripts.length === 3 &&
  (read('background.js').match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 7);
eq('hover 从笔记链接取 noteId',
  Hover.noteIdOf('https://www.xiaohongshu.com/explore/6af9ac63000000002b01e962?xsec_token=AB'),
  '6af9ac63000000002b01e962');
eq('hover 过滤非法 noteId', Hover.cleanId('../../etc/passwd'), '');
eq('YouTube watch 链接规范化',
  Hover.youtubeUrlOf('https://www.youtube.com/watch?v=abcdefghijk&t=10', ''),
  'https://www.youtube.com/watch?v=abcdefghijk');
eq('YouTube 短链规范化', Hover.youtubeUrlOf('https://youtu.be/abcdefghijk', ''),
  'https://www.youtube.com/watch?v=abcdefghijk');
eq('YouTube shorts 规范化', Hover.youtubeUrlOf('/shorts/abcdefghijk', ''),
  'https://www.youtube.com/watch?v=abcdefghijk');
ok('YouTube 首页地址不会被当单条视频',
  Hover.youtubeUrlOf('', 'https://www.youtube.com/') === '');
eq('payload 带当前视频所属笔记 id',
  Hover.payloadOf('https://www.xiaohongshu.com/explore/a', '笔记', 'xiaohongshu',
    'abcdef0123456789').noteId, 'abcdef0123456789');
ok('悬停层从鼠标所在 video 回溯单条内容地址',
  /function videoContext/.test(hoverJs) && /Core\.noteIdOf/.test(hoverJs) &&
  /Core\.youtubeUrlOf/.test(hoverJs) && /ctx\.noteId/.test(hoverJs) &&
  /Core\.payloadOf\(pageUrl, Core\.titleFromDom\(document\), hint, ctx\.noteId\)/.test(hoverJs));
ok('后台把 noteId 作为注入参数传给采集与标题函数',
  /args: isDouyin \? \[\] : \[noteId\]/.test(bg46) &&
  /func: Cap2\.grabPageTitle,[\s\S]{0,80}args: \[noteId\]/.test(bg46));
ok('采集函数只在当前笔记对象内递归，不再遍历整棵状态树',
  /dig\(note, 0\)/.test(cap48) && /function pickNote/.test(cap48) &&
  !/dig\(roots\[n\]/.test(cap48));
ok('采集标题只取当前笔记自己的 title / desc',
  /body\.title \|\| body\.displayTitle \|\| body\.desc/.test(cap48));
ok('grabPageTitle 精确查 nd[wanted]，不遍历累积 map',
  /nd\[wanted\]/.test(Cap.grabPageTitle.toString()) &&
  !/Object\.keys\(nd\)/.test(Cap.grabPageTitle.toString()));
ok('采集兜底优先当前活跃 video 与最新已加载资源',
  /function activeVideo/.test(cap48) && /fromDom\(active\)/.test(cap48) &&
  /es\.length - 1/.test(cap48));
const svc48 = read('daemon/tapeout-videodl.py');
ok('daemon 路径预留防并发覆盖', /def reserve_path/.test(svc48) &&
  /_reserved\.add/.test(svc48) && /finally:[\s\S]{0,80}release_path\(out\)/.test(svc48));
ok('daemon 同地址排队去重', /def try_queue/.test(svc48) &&
  /duplicate": True/.test(svc48) && /unqueue\(/.test(svc48));
ok('daemon 历史每条 id 唯一', /entry\["id"\] = "%s_%s"/.test(svc48));
let py48 = '';
try {
  const pyCode = [
    "import importlib.util,tempfile,threading,pathlib,json",
    "s=importlib.util.spec_from_file_location('v','daemon/tapeout-videodl.py')",
    "m=importlib.util.module_from_spec(s); s.loader.exec_module(m)",
    "d=pathlib.Path(tempfile.mkdtemp(prefix='tapeout_vdl_')); m.DOWNLOADS=d; m.HISTORY_FILE=d/'h.jsonl'",
    "m._reserved.clear(); m._queued.clear(); ps=[]",
    "def w(): ps.append(m.reserve_path(d/'同名标题.mp4').name)",
    "ts=[threading.Thread(target=w) for _ in range(12)]",
    "[t.start() for t in ts]; [t.join() for t in ts]",
    "print('UNIQUE=',len(set(ps)))",
    "print('QUEUE=',m.try_queue('u'),m.try_queue('u'))",
    "for i in range(3): m.append_history({'id':'dl_x','url':'u'+str(i)})",
    "ids=[json.loads(x)['id'] for x in m.HISTORY_FILE.read_text().splitlines()]",
    "print('IDS=',len(set(ids)))"
  ].join('\n');
  const r = require('child_process').spawnSync('python3', ['-c', pyCode],
    { cwd: __dirname, encoding: 'utf8' });
  py48 = (r && r.stdout) || '';
} catch (e) {}
ok('daemon 并发 12 线程得到 12 个不同文件名', /UNIQUE= 12/.test(py48), py48.trim());
ok('daemon 同地址第二次排队被拦下', /QUEUE= True False/.test(py48), py48.trim());
ok('daemon 历史 3 条记录 id 全不同', /IDS= 3/.test(py48), py48.trim());

console.log('== 7. daemon 协议与安全闸门 ==');
const svc = read('daemon/tapeout-videodl.py');
py_compile_ok();
function py_compile_ok() {
  try {
    const r = require('child_process').spawnSync('python3', ['-c',
      "import ast,sys;ast.parse(open(sys.argv[1]).read())", 'daemon/tapeout-videodl.py'], { cwd: __dirname });
    ok('daemon Python 语法', r.status === 0);
  } catch (e) { ok('daemon Python 语法', false); }
}
eq('daemon 端口 7799', /TAPEOUT_VDL_PORT", "7799"/.test(svc), true);
ok('只绑 127.0.0.1', /HOST = "127\.0\.0\.1"/.test(svc));
['/health', '/probe', '/download', '/download-direct', '/cancel', '/history', '/history-delete', '/file', '/open', '/reveal']
  .forEach((r) => ok('路由存在 ' + r, svc.includes('"' + r + '"')));
ok('Origin 闸门拒绝网页', /origin\.startswith\(\("http:\/\/", "https:\/\/"\)\)/.test(svc));
ok('令牌校验头 X-TVD-Token', /X-TVD-Token/.test(svc));
ok('/file 限制在下载目录白名单', /TMP_DIR \/ name, DOWNLOADS \/ name/.test(svc));
ok('/file 只读不要求令牌', /只读端点：仅挡网页 Origin/.test(svc));
ok('两种落点 downloads / tapepost', /dest == "tapepost"/.test(svc) && /dest = "tapepost" if/.test(svc));
ok('yt-dlp 限制最高画质', /MAX_HEIGHT/.test(svc) && /--merge-output-format", "mp4"/.test(svc));
ok('直链带 Referer + 跳过代理', /--noproxy/.test(svc) && /Referer: %s/.test(svc));
ok('临时目录自动清理', /KEEP_DAYS/.test(svc) && /xpost_/.test(svc));
ok('下载记录 JSONL', /history\.jsonl/.test(svc));
ok('取消下载 kill 进程', /proc\.kill\(\)/.test(svc));
ok('daemon 不读 Cookie / 凭证头', !/document\.cookie|Cookie:/.test(svc));
ok('daemon 不写日志里的令牌', !/log\(.*TOKEN/.test(svc));
ok('1.5.48 安装脚本默认不生成令牌', !/secrets\.token_hex\(12\)/.test(read('daemon/install.sh')) &&
  /默认免令牌/.test(read('daemon/install.sh')));
ok('令牌仍作可选增强（显式设置才写入 plist）',
  /TAPEOUT_VDL_TOKEN/.test(read('daemon/install.sh')) &&
  /if \[\[ -n "\$TOKEN" \]\]/.test(read('daemon/install.sh')));
ok('daemon 默认无令牌也可直连', /TOKEN = os\.environ\.get\("TAPEOUT_VDL_TOKEN", ""\)\.strip\(\)/.test(svc) &&
  /if TOKEN and/.test(svc));
ok('下载页令牌框收进可选折叠区', /token-opt/.test(read('video-dl.html')) &&
  /默认免令牌/.test(read('video-dl.html')));
ok('卸载脚本存在', fs.existsSync(path.join(__dirname, 'daemon/uninstall.sh')));

console.log('== 8. 接线：不改现有视频链路 ==');
const content = read('content.js');
ok('content.js VDL_OPEN_STUDIO 分支复用现有监听器',
  /msg\.type === 'VDL_OPEN_STUDIO'/.test(content) &&
  (content.match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 1);
ok('工作台入口限定本机只读 /file', (() => {
  const line = content.split('\n').find((l) => l.includes('p.videoUrls.filter'));
  return !!line && line.includes('127') && /\/file/.test(line) && /test\(String\(u\)\)/.test(line);
})());
ok('后台仍 7 个监听器',
  (read('background.js').match(/chrome\.runtime\.onMessage\.addListener/g) || []).length === 7);
ok('video-edit / resolveVideoUrl 未被改写',
  /getAttribute\(src/.test(read('video-edit.js')) === false &&
  /function resolveVideoUrl\(videoUrls, bid, preferHD\)/.test(read('offscreen.js')));
ok('popup 有入口卡与 brief', /id="openVideoDl"/.test(read('popup.html')) &&
  /bind\('openVideoDl'/.test(read('popup.js')) && /loadVdlBrief/.test(read('popup.js')));
ok('下载页使用 Csp 安全的 textContent 渲染',
  /textContent =/.test(read('video-dl.js')) && !/innerHTML\s*=/.test(read('video-dl.js')));
ok('下载页不把令牌写进 URL 或日志',
  !/console\.log/.test(read('video-dl.js')) && !/token=.encodeURIComponent/.test(read('video-dl.js')));

console.log('== 9. 发版资料一致性 ==');
const readme = read('README.md');
ok('README 顶部版本 1.5.91', /版本：\*\*1\.5\.91\*\*/.test(readme));
ok('README 有 1.5.48 章节并保留 1.5.47 / 1.5.41', /### 1\.5\.48：/.test(readme) && /### 1\.5\.47：/.test(readme) && /### 1\.5\.41：/.test(readme));
ok('README 写明商店包 63 文件', /63 文件/.test(readme));
const listing = JSON.parse(read('store/listing.json'));
eq('listing 版本 1.5.91', listing.version, '1.5.91');
const changelog = JSON.parse(read('store/CHANGELOG.json'));
ok('更新日志首条为 1.5.91 去 BEM 帽子 + 弹窗精简 + 保留 1.5.90 自动复制移除 / 1.5.89 爆款雷达 / 1.5.88 文案整改 / 1.5.87 文案合规 / 1.5.86 头像火圈修复 / 1.5.85 互粉下线条目', String(changelog[0]).startsWith('【1.5.91') &&
  /BEM 帽子/.test(changelog[0]) && /更多设置/.test(changelog[0]) &&
  String(changelog[1]).startsWith('【1.5.90') && /自动复制/.test(changelog[1]) &&
  String(changelog[2]).startsWith('【1.5.89') && /爆款雷达/.test(changelog[2]) &&
  String(changelog[3]).startsWith('【1.5.88') && /平台名称/.test(changelog[3]) &&
  String(changelog[4]).startsWith('【1.5.87') && /Keyword Spam|关键词/.test(changelog[4]) && /CHANGELOG\.json/.test(changelog[4]) &&
  String(changelog[5]).startsWith('【1.5.86') && /runCapture/.test(changelog[5]) && /avatar-counts\.js/.test(changelog[5]) && /63 文件/.test(changelog[5]) &&
  changelog.some((x) => String(x).startsWith('【1.5.85') && /互粉管理/.test(x)));
ok('更新日志保留 1.5.41 历史条目', changelog.some((x) => String(x).startsWith('【1.5.41')));
ok('商店详细描述为纯功能说明：不含版本说明段与战绩宣传', Array.isArray(listing.detailed_description) && listing.detailed_description.length >= 4 &&
  !listing.detailed_description.some((x) => /^【1\./.test(String(x))) && !/240 万浏览|破万粉/.test(listing.detailed_description.join('\n')) &&
  Array.isArray(listing.detailed_description_en) && listing.detailed_description_en.length >= 4 &&
  !listing.detailed_description_en.some((x) => /^【1\./.test(String(x))));
ok('listing 发布清单指向 1.5.91 / 63 文件',
  listing.pre_submit_checklist.some((x) => /TapePost_1\.5\.91_store\.zip（63 文件/.test(x)));
ok('listing 无需新固定权限', /固定 host_permissions 仍 34 条、permissions 仍 9 项/.test(listing.host_access_justification));
ok('listing 无新增第三方接收方', /【1.5.91】无新增第三方接收方/.test(listing.data_use_disclosure.third_party_data_recipients));
const fields = listing.dashboard_permission_justifications.fields;
eq('justification en 长度仍 963', fields[0].en.length, 963);
eq('justification en 长度仍 917', fields[1].en.length, 917);
for (const f of ['docs/privacy.html', 'store/privacy-site/index.html', '../vote-ledger/privacy.html']) {
  const s = fs.readFileSync(path.join(__dirname, f), 'utf8');
  ok(f + ' 适用版本 1.5.91', /适用版本：1\.5\.91/.test(s));
  ok(f + ' 有本机下载声明', /本机服务/.test(s) && /127\.0\.0\.1:7799/.test(s));
  ok(f + ' 有悬停按钮声明', /悬停/.test(s));
}
ok('docs 介绍页有 1.5.48 卡片', /多站视频下载 · 悬停即下/.test(read('docs/index.html')));
const tutPath = '/Users/kentermacbook/Documents/Obsidian Vault/文章创作/X文章/TapePost信仰者工具小白教程-2026-11-14.md';
if (fs.existsSync(tutPath)) {
const tut = fs.readFileSync(tutPath, 'utf8');
ok('Obsidian 教程同步 1.5.90', /version: 1\.5\.90/.test(tut) && /适用版本：\*\*v1\.5\.90\*\*/.test(tut) && /十二·五十七、1\.5\.90/.test(tut) && /十二·五十六、1\.5\.89/.test(tut) && /十二·五十五、1\.5\.88/.test(tut) && /十二·五十四、1\.5\.87/.test(tut) && /十二·五十三、1\.5\.86/.test(tut) && /十二·五十二、1\.5\.85/.test(tut) && /十二·五十一、1\.5\.84/.test(tut) && /十二·五十、1\.5\.83/.test(tut) && /十二·四十九、1\.5\.82/.test(tut) && /十二·四十八、1\.5\.81/.test(tut) && /十二·四十七、1\.5\.80/.test(tut) && /十二·四十六、1\.5\.79/.test(tut) && /十二·四十五、1\.5\.78/.test(tut) && /十二·四十四、1\.5\.77/.test(tut) && /十二·四十三、1\.5\.76/.test(tut) && /十二·四十二、1\.5\.75/.test(tut) && /十二·四十一、1\.5\.74/.test(tut) && /十二·四十、1\.5\.73/.test(tut) && /十二·三十九、1\.5\.72/.test(tut) && /十二·38、1\.5\.71/.test(tut.replace('·三十八','·38')) && /十二·37、1\.5\.70/.test(tut.replace('·三十七','·37')) && /十二·三十六、1\.5\.69/.test(tut) && /十二·三十五、1\.5\.68/.test(tut) && /十二·十八、1\.5\.51/.test(tut));
}

console.log('\n结果：' + pass + ' 通过 / ' + fail + ' 失败' + (fail === 0 ? ' ✓' : ''));
process.exit(fail ? 1 : 0);

/* 悬停下载按钮 · 真机链路端到端复测（诊断工具，不进商店包）
 * ---------------------------------------------------------------
 * 模拟 Chrome MV3 service worker 的 importScripts 语义（顶层可用、事件回调抛错），
 * 用 vm 加载真实 background.js，投递 VDL_HOVER_DOWNLOAD 消息，真实请求本机
 * 127.0.0.1:7799 daemon，并让 daemon 真实下载一个本地小文件验证落盘。
 * 1.5.45 修复前：7 项失败 + 「下载模块不可用」；修复后：10/10 全通过。
 *
 * 用法：node test-vdl-hover-e2e.js   （需本机 daemon 在线；不在线会跳过）
 * 测试产物（含 TAPEOUT_E2E_TEST 的 .mp4 与临时历史条目）会自动清理。
 */
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const http = require('http');
const os = require('os');

const DIR = '/Users/kentermacbook/WorkBuddy/2026-11-05-17-11-26/weibo-x-crosspost-ext';
const HOME = os.homedir();
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');
const results = [];
const ok = (name, cond, extra) => { results.push([cond ? 'PASS' : 'FAIL', name, extra || '']); };

const MARK = 'TAPEOUT_E2E_TEST';
const MOCK_PORT = 17801;
const PAGE_XHS = 'https://www.xiaohongshu.com/explore/abcdef0123456789';
// 1.5.48：daemon 加了对同一地址并发排队去重，真实落盘场景用独立 pageUrl。
const PAGE_XHS_DIRECT = 'https://www.xiaohongshu.com/explore/abcdef0123456788';
const PAGE_SIMPLE = 'https://example.com/tapeout-e2e-probe';
let permGranted = true;
let grabResult = { url: 'https://tapeout-e2e.invalid/TAPEOUT_E2E_TEST.mp4', title: MARK, source: 'state' };
let pageTitleResult = MARK + '_笔记标题';   // 1.5.47：MAIN world 标题注入的模拟返回值
const injectArgs = [];                     // 1.5.48：记录每次 executeScript 的 args

const tiny = Buffer.from('TAPEOUT-E2E-PAYLOAD-' + 'x'.repeat(256));

async function main() {
  // 前置：本机 daemon 不在线则跳过，避免常规回归误报
  try {
    const h = await (await fetch('http://127.0.0.1:7799/health',
      { signal: AbortSignal.timeout(2000) })).json();
    if (!h.ok) throw new Error('daemon 不健康');
  } catch (e) {
    console.log('SKIP: 本机 daemon 未运行（127.0.0.1:7799），请先启动再跑本诊断');
    process.exit(0);
  }
  // 本地小文件服务器：模拟小红书真链，供 daemon 用 curl 真实下载
  const srv = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': tiny.length });
    res.end(tiny);
  });
  await new Promise((r) => srv.listen(MOCK_PORT, '127.0.0.1', r));

  const listeners = [];
  const postedBodies = [];   // 1.5.47：记录后台真正发给 daemon 的 body，核对文件名
  const noop = () => {};
  const event = () => ({ addListener: noop, removeListener: noop, hasListener: () => false });
  const chrome = {
    runtime: {
      onMessage: { addListener: (fn) => listeners.push(fn) },
      onInstalled: event(), onStartup: event(), onConnect: event(),
      getManifest: () => ({ version: '1.5.51' }),
      getURL: (p) => 'chrome-extension://fake/' + p,
      sendMessage: noop, lastError: null, id: 'fake'
    },
    storage: {
      local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      sync: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      onChanged: event(), session: { get: async () => ({}), set: async () => {} }
    },
    scripting: {
      // 用公网形式地址（isPublicHttpUrl 会拒绝 localhost / 私网，这是防 SSRF 的设计）
      // 1.5.46：可切换为「采集失败」，验证后台降级而不是静默无响应。
      // 1.5.47：按注入函数名区分「采集」与「标题读取」。
      executeScript: async (opts) => {
        const nm = opts && opts.func && opts.func.name;
        injectArgs.push({ name: nm, args: (opts && opts.args) || [] });
        if (nm === 'grabPageTitle') return [{ result: pageTitleResult }];
        return [{ result: grabResult }];
      }
    },
    tabs: {
      query: async () => [], sendMessage: async () => {}, create: async () => ({}),
      remove: noop, update: async () => ({}), get: async () => ({}),
      onUpdated: event(), onRemoved: event(), onActivated: event()
    },
    alarms: Object.assign({ create: noop, clear: noop, get: async () => {}, getAll: async () => [] }, { onAlarm: event() }),
    declarativeNetRequest: { updateDynamicRules: async () => {}, getDynamicRules: async () => [], onRuleMatchDebug: event() },
    action: { onClicked: event(), setBadgeText: noop, setTitle: noop, setIcon: noop },
    notifications: Object.assign({ create: noop, clear: noop, getAll: async () => ({}) }, { onClicked: event(), onClosed: event(), onButtonClicked: event() }),
    downloads: Object.assign({ download: async () => ({}), open: noop, show: noop }, { onChanged: event() }),
    windows: Object.assign({ create: async () => ({}), update: async () => ({}), getAll: async () => [] }, { onFocusChanged: event(), onRemoved: event() }),
    contextMenus: Object.assign({ create: noop, removeAll: noop, update: noop }, { onClicked: event() }),
    permissions: Object.assign({ request: async () => false, contains: async () => permGranted, remove: async () => false }, { onAdded: event(), onRemoved: event() }),
    offscreen: { createDocument: async () => {}, closeDocument: async () => {} },
    webNavigation: { onCompleted: event(), onHistoryStateUpdated: event() },
    i18n: { getMessage: (k) => k },
    extension: { getURL: (p) => 'chrome-extension://fake/' + p }
  };

  let topLevel = true;
  const ctx = vm.createContext({
    console: { log: noop, warn: noop, error: noop, info: noop, debug: noop },
    chrome,
    setTimeout, clearTimeout, setInterval: () => 1, clearInterval: noop,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    URL, Blob: class {}, TextEncoder, TextDecoder,
    fetch: (...a) => {
      try {
        const u = String(a[0] || '');
        const b = a[1] && a[1].body;
        if (/\/download/.test(u) && typeof b === 'string') postedBodies.push(JSON.parse(b));
      } catch (e) {}
      return globalThis.fetch(...a);
    },
    importScripts: function (name) {
      // Chrome 71+ / MV3：顶层同步执行之外调用会抛运行时异常
      if (!topLevel) throw new Error('importScripts() outside top-level is not supported (MV3)');
      vm.runInContext(read(name), ctx, { filename: name });
    },
    navigator: { userAgent: 'Mozilla/5.0' },
    crypto: globalThis.crypto,
    AbortController, AbortSignal, Headers, Request, Response
  });

  vm.runInContext(read('background.js'), ctx, { filename: 'background.js' });
  ok('background.js 顶层加载成功，listener = 7', listeners.length === 7, '实际 ' + listeners.length);
  const topCore = vm.runInContext('typeof VdlCore', ctx);
  const topCap = vm.runInContext('typeof VdlCapture', ctx);
  ok('顶层 VdlCore 可用', topCore === 'object', 'typeof=' + topCore);
  ok('顶层 VdlCapture 可用', topCap === 'object', 'typeof=' + topCap);
  topLevel = false; // 进入「事件回调」阶段，此后 importScripts 必抛错

  // 找到会处理 VDL_HOVER_DOWNLOAD 的 listener 并投递消息
  function deliver(payload) {
    return new Promise((resolve) => {
      let answered = false;
      const sender = { tab: { id: 123, url: payload.pageUrl }, id: 'fake' };
      for (const fn of listeners) {
        let ret;
        try {
          ret = fn({ type: 'VDL_HOVER_DOWNLOAD', payload }, sender, (res) => {
            if (!answered) { answered = true; resolve(res); }
          });
        } catch (e) { /* 其他 listener 不关心此消息 */ }
        void ret;
      }
      setTimeout(() => { if (!answered) resolve({ ok: false, error: 'NO_RESPONSE' }); }, 8000);
    });
  }

  // ---- 场景 A：普通站点，走 /download ----
  const a = await deliver({ pageUrl: PAGE_SIMPLE, direct: false, host: '', title: MARK });
  ok('普通站点 /download：无「下载模块不可用」', !(a && a.error === '下载模块不可用'), JSON.stringify(a));
  ok('普通站点 /download：后台返回 ok/queued', !!(a && a.ok && a.queued), JSON.stringify(a));
  const aBody = postedBodies.filter((x) => x.url === PAGE_SIMPLE && !x.pageUrl).pop() || {};
  ok('1.5.47 有效页面标题原样交给本机服务', aBody.title === MARK, JSON.stringify(aBody));

  // ---- 场景 B：小红书 direct，标题是站点通用名，必须注入读真实笔记标题 ----
  grabResult = { url: 'https://tapeout-e2e.invalid/TAPEOUT_E2E_TEST.mp4', title: '', source: 'state' };
  injectArgs.length = 0;
  const NOTE_ID = 'abcdef0123456789';
  const b = await deliver({ pageUrl: PAGE_XHS, direct: true, host: 'xiaohongshu',
    title: '小红书_沪ICP备20261129', noteId: NOTE_ID });
  ok('小红书 /download-direct：无「下载模块不可用」', !(b && b.error === '下载模块不可用'), JSON.stringify(b));
  ok('小红书 /download-direct：后台返回 ok/queued', !!(b && b.ok && b.queued), JSON.stringify(b));
  const bBody = postedBodies.filter((x) => x.pageUrl === PAGE_XHS && x.filename).pop() || {};
  ok('1.5.47 站点通用标题不再当文件名',
    !/小红书|沪ICP备|2026\d{4}/.test(String(bBody.filename || '')), JSON.stringify(bBody));
  ok('1.5.47 文件名来自 MAIN world 真实笔记标题',
    bBody.filename === (MARK + '_笔记标题.mp4'), JSON.stringify(bBody));
  ok('1.5.47 结果条回传实际文件名',
    b.filename === (MARK + '_笔记标题.mp4'), JSON.stringify(b));
  ok('1.5.48 采集注入带当前笔记 id（不再整树取旧笔记）',
    injectArgs.some((x) => x.name === 'grabXhsStream' && x.args[0] === NOTE_ID),
    JSON.stringify(injectArgs));
  ok('1.5.48 标题注入也带同一笔记 id',
    injectArgs.some((x) => x.name === 'grabPageTitle' && x.args[0] === NOTE_ID),
    JSON.stringify(injectArgs));
  grabResult = { url: 'https://tapeout-e2e.invalid/TAPEOUT_E2E_TEST.mp4', title: MARK, source: 'state' };

  // ---- 场景 C：daemon 的 /download-direct 真实下载能力（本地小文件）----
  let cQueued = false;
  try {
    const cr = await fetch('http://127.0.0.1:7799/download-direct', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: `http://127.0.0.1:${MOCK_PORT}/tiny.mp4`, pageUrl: PAGE_XHS_DIRECT,
        referer: '', filename: MARK + '_DIRECT.mp4', dest: 'downloads'
      })
    });
    const cj = await cr.json().catch(() => ({}));
    cQueued = cr.status === 202 && !!cj.queued;
  } catch (e) {}
  ok('daemon /download-direct 接受请求并排队', cQueued, 'HTTP 202 queued');

  // 等待 daemon 的 curl 线程真实下载完成
  let hit = '';
  for (let i = 0; i < 30; i++) {
    const f = fs.readdirSync(path.join(HOME, 'Downloads')).filter((n) =>
      n.includes(MARK) && n.endsWith('.mp4') && fs.statSync(path.join(HOME, 'Downloads', n)).size > 0);
    if (f.length) { hit = f[0]; break; }
    await new Promise((r) => setTimeout(r, 300));
  }
  const target = hit ? path.join(HOME, 'Downloads', hit) : '';
  ok('真实文件落盘到 ~/Downloads', !!target && fs.existsSync(target), hit || '(未找到)');
  ok('1.5.47 真实文件名 = 标题，无平台前缀 / 日期',
    /^TAPEOUT_E2E_TEST_DIRECT(_\d+)?\.mp4$/.test(hit) && !/小红书|2026\d{4}/.test(hit), hit || '(未找到)');
  if (target && fs.existsSync(target)) {
    ok('下载文件非空', fs.statSync(target).size === tiny.length, fs.statSync(target).size + ' bytes');
  }

  // ---- 场景 D：1.5.46 直链采集失败，必须降级而不是「提交中→没反应」 ----
  grabResult = { url: '', title: '', source: '', diag: { stateRoots: 0 } };
  const d = await deliver({ pageUrl: PAGE_XHS, direct: true, host: 'xiaohongshu', title: MARK });
  ok('直链失败自动降级且请求真正到达 daemon', !!(d && d.ok && d.fallback), JSON.stringify(d));
  ok('降级时给出可执行的下一步提示', /视频下载/.test(String((d && d.note) || '')), String((d && d.note) || ''));
  grabResult = { url: 'https://tapeout-e2e.invalid/TAPEOUT_E2E_TEST.mp4', title: MARK, source: 'state' };

  // ---- 场景 E：未授权本机地址，必须给明确错误 ----
  permGranted = false;
  const e = await deliver({ pageUrl: PAGE_SIMPLE, direct: false, host: '', title: MARK });
  ok('未授权时返回明确提示而非静默失败', !!(e && !e.ok && /尚未授权本机地址/.test(e.error)), JSON.stringify(e));
  permGranted = true;

  // ---- 场景 F：真实执行 video-dl-capture.js，验证小红书四条只读路径 ----
  function runCapture(sandbox) {
    const capCtx = vm.createContext(Object.assign({
      setTimeout, clearTimeout, WeakSet, URL,
      console: { log: noop, warn: noop, error: noop }
    }, sandbox));
    vm.runInContext(read('video-dl-capture.js'), capCtx, { filename: 'video-dl-capture.js' });
    return vm.runInContext('VdlCapture.grabXhsStreamAsync()', capCtx);
  }
  const loc = { pathname: '/explore/abcdef0123456789', href: PAGE_XHS };
  const emptyDom = { querySelectorAll: () => [], title: '小红书测试' };
  const emptyPerf = { getEntriesByType: () => [] };
  const newSandbox = () => ({ window: {}, document: emptyDom, performance: emptyPerf, location: loc });

  const s1 = newSandbox();
  s1.window.__INITIAL_STATE__ = { note: { noteDetailMap: { abcdef0123456789: { note: {
    title: '测试笔记', video: { media: { stream: {
      h264: [{ masterUrl: 'https://sns-video-hw.xhscdn.com/stream/STATE_TEST.mp4?x=1' }]
    } } }
  } } } } };
  const r1 = await runCapture(s1);
  ok('采集①状态树命中 masterUrl', /STATE_TEST\.mp4/.test(r1.url) && r1.source === 'note', JSON.stringify(r1));

  const s2 = newSandbox();
  s2.document = { querySelectorAll: (sel) => sel === 'script'
    ? [{ textContent: '{"masterUrl":"https://sns-video-hw.xhscdn.com/stream/SCRIPT_TEST.mp4"}' }] : [],
    title: '小红书测试' };
  const r2 = await runCapture(s2);
  ok('采集②内联 script 命中', /SCRIPT_TEST\.mp4/.test(r2.url) && r2.source === 'script', JSON.stringify(r2));

  const s3 = newSandbox();
  s3.document = { querySelectorAll: (sel) => sel === 'video'
    ? [{ getAttribute: () => 'https://sns-video-hw.xhscdn.com/stream/DOM_TEST.mp4',
         currentSrc: '', querySelectorAll: () => [] }] : [], title: '小红书测试' };
  const r3 = await runCapture(s3);
  ok('采集③video/source 命中', /DOM_TEST\.mp4/.test(r3.url) && r3.source === 'dom', JSON.stringify(r3));

  const s4 = newSandbox();
  s4.performance = { getEntriesByType: () => [
    { name: 'https://sns-video-hw.xhscdn.com/stream/PERF_TEST.mp4?a=1' }] };
  const r4 = await runCapture(s4);
  ok('采集④已加载资源命中', /PERF_TEST\.mp4/.test(r4.url) && r4.source === 'performance', JSON.stringify(r4));

  const t0 = Date.now();
  const r5 = await runCapture(newSandbox());
  const cost = Date.now() - t0;
  ok('采集全空时明确返回空地址且不超过 4.5 秒', r5.url === '' && r5.source === '' && cost < 4500,
    '耗时 ' + cost + 'ms ' + JSON.stringify(r5));

  // ---- 场景 H：1.5.48 真机故障复现——连着下载第二条笔记不能拿到上一条的视频 ----
  function runCaptureSync(sandbox, expr) {
    const capCtx = vm.createContext(Object.assign({
      setTimeout, clearTimeout, WeakSet, URL,
      console: { log: noop, warn: noop, error: noop }
    }, sandbox));
    vm.runInContext(read('video-dl-capture.js'), capCtx, { filename: 'video-dl-capture.js' });
    return vm.runInContext(expr, capCtx);
  }
  const ID_OLD = 'aaaaaaaaaaaaaaaa';
  const ID_NEW = 'bbbbbbbbbbbbbbbb';
  const ID_THIRD = 'cccccccccccccccc';
  const mkNote = (title, tag) => ({ note: {
    title: title,
    video: { media: { stream: { h264: [{ masterUrl:
      'https://sns-video-hw.xhscdn.com/stream/' + tag + '.mp4?x=1' }] } } }
  } });
  const hSandbox = (p) => ({
    window: { __INITIAL_STATE__: { note: { noteDetailMap: {
      [ID_OLD]: mkNote('第一条旧笔记', 'OLD'),
      [ID_NEW]: mkNote('第二条新笔记', 'NEW'),
      [ID_THIRD]: mkNote('第三条新笔记', 'THIRD')
    } } } },
    document: { querySelectorAll: () => [], querySelector: () => null,
      title: '小红书_沪ICP备20261129' },
    performance: { getEntriesByType: () => [] },
    location: { pathname: p || ('/explore/' + ID_NEW), href: PAGE_XHS }
  });
  const h1 = runCaptureSync(hSandbox(), "VdlCapture.grabXhsStream('" + ID_NEW + "')");
  const h2 = runCaptureSync(hSandbox(), "VdlCapture.grabXhsStream('" + ID_THIRD + "')");
  const h3 = runCaptureSync(hSandbox(), 'VdlCapture.grabXhsStream()');
  const h3b = runCaptureSync(hSandbox('/explore'), 'VdlCapture.grabXhsStream()');
  const h4 = runCaptureSync(hSandbox(), "VdlCapture.grabPageTitle('" + ID_NEW + "')");
  ok('第二条第 2 条笔记返回自己的真链（不是上一条 OLD）',
    /NEW\.mp4/.test(h1.url) && !/OLD\.mp4/.test(h1.url) && h1.source === 'note', JSON.stringify(h1));
  ok('再下第 3 条笔记返回 THIRD（不是第 2 条）',
    /THIRD\.mp4/.test(h2.url) && !/NEW\.mp4|OLD\.mp4/.test(h2.url), JSON.stringify(h2));
  ok('没传 noteId 时按当前 URL 定位（不是最旧一条）',
    /NEW\.mp4/.test(h3.url) && !/OLD\.mp4/.test(h3.url), JSON.stringify(h3));
  ok('当前 URL 也没有笔记 id 时取最新一条，仍不取最旧一条',
    /THIRD\.mp4/.test(h3b.url) && !/OLD\.mp4/.test(h3b.url), JSON.stringify(h3b));
  ok('标题只取当前笔记，不取累积状态树里的旧标题',
    h1.title === '第二条新笔记' && h4 === '第二条新笔记',
    JSON.stringify({ h1: h1.title, h4: h4 }));
  ok('采集函数不再对整棵状态树 dig(roots[n])',
    !/dig\(roots\[n\]/.test(read('video-dl-capture.js')) &&
    /dig\(note, 0\)/.test(read('video-dl-capture.js')));

  // ---- 场景 G：浮层结果文案（失败原因必须可见） ----
  const H = require(path.join(DIR, 'video-dl-hover.js'));
  const g1 = H.resultTextOf({ ok: false, error: '连不上本机服务' });
  const g2 = H.resultTextOf({ ok: true, fallback: true, note: '改走页面模式' });
  const g3 = H.resultTextOf({ ok: true });
  ok('失败结果带完整原因', g1.kind === 'err' && /连不上本机服务/.test(g1.text), JSON.stringify(g1));
  ok('降级结果带提示', g2.kind === 'warn' && /改走页面模式/.test(g2.text), JSON.stringify(g2));
  ok('成功结果带保存位置', g3.kind === 'ok' && /下载/.test(g3.text), JSON.stringify(g3));
  ok('15 秒无响应有兜底文案', /15 秒未响应/.test(H.timeoutTextOf().text), H.timeoutTextOf().text);

  // ---- 清理测试产物 ----
  for (const n of fs.readdirSync(path.join(HOME, 'Downloads'))) {
    if (n.includes(MARK) && n.endsWith('.mp4')) {
      try { fs.unlinkSync(path.join(HOME, 'Downloads', n)); } catch (e) {}
    }
  }
  try {
    await fetch('http://127.0.0.1:7799/cancel', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: PAGE_XHS })
    });
  } catch (e) {}
  for (const u of [PAGE_XHS, PAGE_XHS_DIRECT, PAGE_SIMPLE]) {
    try {
      await fetch('http://127.0.0.1:7799/history-delete', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: u })
      });
    } catch (e) {}
  }
  srv.close();

  console.log('=== 端到端实测结果 ===');
  for (const [st, name, extra] of results) console.log(`${st}  ${name}${extra ? '  | ' + extra : ''}`);
  const failed = results.filter((r) => r[0] === 'FAIL').length;
  console.log(`SUMMARY: ${results.length - failed} PASS / ${failed} FAIL`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error('E2E 异常:', e.stack); process.exit(2); });

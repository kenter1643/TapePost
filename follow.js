/*
 * TapePost · X F注F系分析面板（1.5.23）
 * ---------------------------------------------------------------
 * 只读本机 chrome.storage.local 里的名单，做统计 / 分类 / 明细，并在用户
 * 明确确认后调度 follow-bridge.js 执行限速批量取F。
 * 本文件不接触 X 页面 DOM，不读取登录态，不上传任何数据。
 */
(function () {
  'use strict';
  function attach(session) {
  const chrome = session ? session.api : globalThis.chrome;
  var Core = window.FollowCore;
  if (!Core) return;

  var K = {
    data: 'followData', capture: 'followCapture', task: 'followTask',
    whitelist: 'followWhitelist', settings: 'followSettings',
    draft: 'followSelectionDraft', signals: 'followSignals',
    marks: 'followPageMarks'   // 1.5.34：X 关注页行内实测的互F标识
  };
  var PAGE_SIZE = 50;
  var DRAFT_TTL = 10 * 60 * 1000;
  // 内核里的区间 id 保持稳定（用于筛选与兼容历史数据），只在界面显示中文
  var BAND_LABELS = {
    '0-100': '100 人以下', '100-1k': '100～1000 人', '1k-1w': '1000～1 万人',
    '1w-10w': '1 万～10 万人', '10w+': '10 万人以上'
  };
  var state = {
    data: { me: '', following: {}, followers: {}, updatedAt: { following: 0, followers: 0 } },
    capture: {}, task: {}, whitelist: [], settings: Object.assign({}, Core.DEFAULTS),
    group: 'notBack', filter: 'all', search: '', sort: 'followers', band: '',
    page: 1, selected: Object.create(null), pending: null,
    signals: {}, recheck: [],   // 1.5.33：静默信号 + 未回F展示层修正明细
    // 1.5.34：X 页面实测 + 已核实/待核实分层，避免把未采全的差集当结论
    marks: {}, verified: {}, pendingCount: 0, pageMarkCount: 0, showPending: false,
    pageChecked: 0   // 1.5.35：差集里真正被 X 关注页实测过的人数
  };

  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var fmt = function (n) { return Number(n || 0).toLocaleString('zh-CN'); };
  var when = function (ts) {
    if (!ts) return '未采集';
    var d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0') + ' ' + String(d.getHours()).padStart(2, '0') + ':' +
      String(d.getMinutes()).padStart(2, '0');
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  function swallow() {} // 1.5.23：事件 / 定时器里的 Promise 一律不留未处理 rejection
  function safe(fn) {   // 包一层：async 事件回调抛错时只吞异常，不改业务逻辑
    return function () {
      try { var p = fn.apply(this, arguments); if (p && typeof p.catch === 'function') p.catch(swallow); }
      catch (e) {}
    };
  }
  // 1.5.35：头像加载失败用捕获阶段委托（error 不冒泡），替掉违反 MV3 CSP 的内联 onerror
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('error', function (e) {
      try {
        var t = e.target;
        if (t && t.tagName === 'IMG' && t.getAttribute('data-av')) t.style.display = 'none';
      } catch (x) {}
    }, true);
  }
  function get(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.get(keys, function (r) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        resolve(r || {});
      }); }
      catch (e) { resolve({}); }
    });
  }
  function set(obj) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.set(obj, function () {
        var err = chrome.runtime && chrome.runtime.lastError;
        resolve(!err);
      }); }
      catch (e) { resolve(false); }
    });
  }
  function emptyData() {
    return { me: '', following: {}, followers: {},
      updatedAt: { following: 0, followers: 0 }, savedAt: 0, version: 1, source: 'passive' };
  }
  // 1.5.28：与桥接层共用 FollowCore 的数据口径（保留墓碑 / 基线 / 变化记录）
  function normalizeData(raw) { return Core.normalizeData(raw); }
  // 任何写 followData 都必须「先读最新再合并」：面板内存里的旧快照不能覆盖
  // 桥接层在面板关闭期间实时落盘的新用户（1.5.20 修复数据丢失的关键）。
  async function writeData(patch) {
    var r = await get([K.data]);
    var d = normalizeData(r[K.data]);
    Object.keys(patch || {}).forEach(function (k) { d[k] = patch[k]; });
    d = normalizeData(d);
    var w = {}; w[K.data] = d;
    await set(w);
    state.data = d;
    return d;
  }

  function tabsQuery(q) {
    return new Promise(function (resolve) {
      try { chrome.tabs.query(q, function (t) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        resolve(t || []);
      }); }
      catch (e) { resolve([]); }
    });
  }
  function tabsCreate(url) {
    return new Promise(function (resolve) {
      try { chrome.tabs.create({ url: url }, function (t) {
        void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
        resolve(t || null);
      }); }
      catch (e) { resolve(null); }
    });
  }
  function sendToTab(tabId, msg) {
    return new Promise(function (resolve) {
      try {
        chrome.tabs.sendMessage(tabId, msg, function (r) {
          // 1.5.35：回调里读 lastError 也要防 chrome.runtime 不存在，
          // 否则异步回调抛错会直接进 chrome://extensions 错误面板。
          try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) {}
          resolve(r || null);
        });
      } catch (e) { resolve(null); }
    });
  }

  function status(id, text, tone) {
    var el = $(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'status' + (tone ? ' ' + tone : '');
  }

  function settingsFromUi() {
    var d = Math.max(3000, Number($('cfgDelay').value) || Core.DEFAULTS.minDelay);
    var j = Math.max(0, Number($('cfgJitter').value) || 0);
    var b = Math.min(50, Math.max(1, Number($('cfgBatch').value) || Core.DEFAULTS.batchLimit));
    return Object.assign({}, Core.DEFAULTS, state.settings, {
      minDelay: d, jitter: j, batchLimit: b,
      skipProtected: $('cfgProtect').value === '1',
      whitelist: state.whitelist
    });
  }

  // ---------------------------------------------------------------- 初始化
  // 面板重新打开时：如果上次采集的状态还停在 running，但 X 标签页已经不在
  // （桥接层超过 30 秒没打过 tick），就标成「已中断」而不是永远显示正在采集。
  // 名单本身完整保留，用户点「继续采集」即可从已保存的部分往下补。
  var CAP_STALE_MS = 30000;
  async function recoverStaleCapture() {
    var c = Object.assign({}, state.capture || {});
    if (c.status !== 'running') return;
    var last = c.lastTickAt || c.startedAt || 0;
    if (last && Date.now() - last < CAP_STALE_MS) return;
    var kept = Object.keys(state.data[c.target] || {}).length;
    c.status = 'interrupted';
    c.finishedAt = Date.now();
    c.message = '上次采集中断，本机已保留 ' + kept + ' 人。点「继续采集」从已保存的名单往下补，' +
      '已抓到的人不会重复；关闭面板不会丢失数据。';
    var w = {}; w[K.capture] = c;
    await set(w);
    state.capture = c;
  }

  /* 1.5.21：接收 X 页面内中文扫描浮层「从当前位置选未回F」带入的账号。
   * 安全边界：这里只把它们放进 state.selected（等同用户手动勾选），
   * 绝不写 followTask、绝不设置 confirmed；用户仍须点「预演」再「我确认」，
   * 由 follow-bridge.js 执行。草稿一次性消费，过期 / 受保护的账号不勾选。 */
  async function adoptDraft() {
    var r = await get([K.draft]);
    var d = r[K.draft];
    if (!d || !Array.isArray(d.handles) || !d.handles.length) return;
    var w = {}; w[K.draft] = null;
    await set(w);
    if (!d.at || Date.now() - Number(d.at) > DRAFT_TTL) return;
    var opts = Object.assign({}, Core.DEFAULTS, state.settings, { whitelist: state.whitelist });
    var n = 0;
    d.handles.forEach(function (h) {
      var k = Core.lowerHandle(h);
      var u = state.data.following[k];
      if (!u || !Core.validHandle(k)) return;
      if (Core.protectedReasons(u, opts).length) return;
      state.selected[k] = true;
      n++;
    });
    var el = $('draftHint');
    if (!el) return;
    el.textContent = n
      ? '已从 X 页面内扫描浮层带入 ' + n + ' 位待选账号（当前可见的未回F）。' +
        '这里只是帮你勾选，仍需点「预演」并确认后才会执行取F。'
      : '页面浮层带入的账号已过期或属于受保护名单，未自动勾选；请在下方手动选择。';
    el.className = 'hint ' + (n ? 'draft-ok' : 'draft-warn');
  }

  async function refresh() {
    var r = await get([K.data, K.capture, K.task, K.whitelist, K.settings, K.signals, K.marks]);
    state.data = normalizeData(r[K.data]);
    state.signals = r[K.signals] || {};
    state.marks = r[K.marks] || {};
    state.capture = r[K.capture] || {};
    state.task = r[K.task] || {};
    state.whitelist = r[K.whitelist] || [];
    state.settings = Object.assign({}, Core.DEFAULTS, r[K.settings] || {});
    if (!$('meHandle').value) $('meHandle').value = state.data.me || '';
    await recoverStaleCapture();
    await adoptDraft();
    renderAll();
  }

  // ---------------------------------------------------------------- 1.5.28 变化记录
  function userChip(u) {
    return '<a class="chip" href="https://x.com/' + encodeURIComponent(u.handle) +
      '" target="_blank" rel="noopener noreferrer" title="粉丝 ' + fmt(u.followers) + '">@' + esc(u.handle) +
      (u.name && u.name !== u.handle ? ' · ' + esc(String(u.name).slice(0, 16)) : '') + '</a>';
  }
  function renderHistory() {
    if (!$('lostList')) return;
    var d = state.data;
    var lost = Core.recentLostFollowers(d, 30, Date.now());
    $('lostBadge').textContent = lost.length + ' 人';
    $('lostList').innerHTML = lost.length ? lost.slice(0, 200).map(function (u) {
      return '<div class="item"><div class="main"><div class="line1">' +
        '<a class="hd" href="https://x.com/' + encodeURIComponent(u.handle) + '" target="_blank" rel="noopener noreferrer">@' +
        esc(u.handle) + '</a><span class="nm">' + esc(u.name || '') + '</span>' +
        (u.followingThem ? '<span class="tag lowratio">你还F注着 TA</span>' : '') + '</div>' +
        '<div class="meta">发现时间 ' + esc(when(u.at)) + ' · 粉丝 ' + fmt(u.followers) + '</div></div></div>';
    }).join('') : '<div class="empty-list">' + (d.baseline.followers
      ? '最近 30 天的粉丝全量扫描里没有发现取F你的人。'
      : '还没有粉丝基线：在 X「粉丝」页用浮层点一次「全量扫描」并扫到底，之后每次全量扫描都会自动对比。') + '</div>';
    var hist = d.history.slice().reverse().slice(0, 30);
    $('histList').innerHTML = hist.length ? hist.map(function (e) {
      var title = e.kind === 'unfollow' ? '批量取F（TapeOut 涨粉神器执行）'
        : (e.source === 'followers' ? '粉丝全量扫描' : 'F注中全量扫描');
      var parts = [];
      if (e.added.length) parts.push((e.source === 'followers' ? '新粉丝 ' : '新F注 ') + e.added.length);
      if (e.removed.length) parts.push(e.kind === 'unfollow' ? '已取F ' + e.removed.length
        : (e.source === 'followers' ? '取F了你 ' : '已不在列表 ') + e.removed.length);
      var names = function (arr, label) {
        if (!arr.length) return '';
        return '<div class="meta">' + label + '：</div><div class="chips">' + arr.slice(0, 40).map(userChip).join('') +
          (arr.length > 40 ? '<span class="hint">…另 ' + (arr.length - 40) + ' 人</span>' : '') + '</div>';
      };
      return '<details class="item hist"><summary><b>' + esc(when(e.at)) + '</b> · ' + esc(title) + ' · ' +
        esc(parts.join(' · ')) + (e.total ? ' · 现有 ' + fmt(e.total) + ' 人' : '') + '</summary>' +
        names(e.added, e.source === 'followers' ? '新粉丝' : '新F注') +
        names(e.removed, e.kind === 'unfollow' ? '已取F' : (e.source === 'followers' ? '取F了你' : '已不在列表')) +
        '</details>';
    }).join('') : '<div class="empty-list">还没有变化记录。全量扫描到底、或用 TapeOut 涨粉神器批量取F后会自动记录。</div>';
  }

  // 1.5.32 静默旁听的疑似取F：只从 X 标签页读线索，不提供任何执行动作
  async function loadSuspects() {
    if (!$('suspectList')) return;
    var tab = await findXTab('x.com');
    if (!tab) {
      $('suspectBadge').textContent = '—';
      $('suspectList').innerHTML = '<div class="empty-list">打开任意 X 页面后，扩展会在你浏览时静默记录公开关系标志；' +
        '回到这里即可看到疑似取F线索。</div>';
      return;
    }
    var r = await sendToTab(tab.id, { type: 'FOLLOW_SUSPECTS' });
    if (!r || !r.ok) {
      $('suspectBadge').textContent = '—';
      $('suspectList').innerHTML = '<div class="empty-list">暂时读不到线索：请刷新该 X 页面后重试。</div>';
      return;
    }
    var list = r.suspects || [];
    $('suspectBadge').textContent = list.length + ' 人';
    $('suspectList').innerHTML = list.length ? list.slice(0, 100).map(function (u) {
      return '<div class="item"><div class="main"><div class="line1">' +
        '<a class="hd" href="https://x.com/' + encodeURIComponent(u.handle) + '" target="_blank" rel="noopener noreferrer">@' +
        esc(u.handle) + '</a><span class="nm">' + esc(u.name || '') + '</span>' +
        '<span class="tag warn">疑似 · 待核实</span></div>' +
        '<div class="meta">线索时间 ' + esc(when(u.at)) + ' · 粉丝 ' + fmt(u.followers) +
        ' · 未回F ' + esc(when(u.trueAt)) + '</div></div></div>';
    }).join('') : '<div class="empty-list">' +
      (r.observed ? '已旁听 ' + fmt(r.observed) + ' 个公开账号，最近 30 天未发现疑似取F。'
        : '还没有旁听记录：打开 X 页面正常浏览一会儿即可。') + '</div>';
  }

  function renderAll() {
    renderHistory();
    loadSuspects().catch(swallow);
    renderCapture();
    renderCards();
    renderChips();
    renderList();
    renderWhitelist();
    renderTask();
  }

  function renderCapture() {
    var d = normalizeData(state.data);
    state.data = d;
    var nf = Object.keys(d.following).length, nr = Object.keys(d.followers).length;
    $('cntFollowing').textContent = fmt(nf);
    $('cntFollowers').textContent = fmt(nr);
    $('whenFollowing').textContent = when(d.updatedAt.following);
    $('whenFollowers').textContent = when(d.updatedAt.followers);
    var lastWrite = d.savedAt || Math.max(d.updatedAt.following, d.updatedAt.followers);
    $('saveHint').textContent = '实时保存：本机已存 ' + fmt(nf + nr) + ' 人（F注中 ' + fmt(nf) +
      ' / 粉丝 ' + fmt(nr) + '）· 最后写入 ' + when(lastWrite) +
      ' · 每批数据立即写盘，关闭面板或中途停止都不会丢，下次打开自动恢复';
    var c = state.capture || {};
    if (c.storageError) {
      $('saveHint').textContent += ' ｜ ⚠ 本机写入异常：' + c.storageError + '（请检查浏览器存储空间后重试）';
    }
    if (c.status === 'running') {
      var why = {
        warming: '正在等待 X 加载第一批分页',
        loading: 'X 正在加载下一页',
        active: 'X 仍在返回数据',
        idleRounds: '正在确认列表是否已到底',
        notBottom: '正在继续向下滚动',
        bottomUnstable: '正在确认列表是否已到底'
      }[(c.scan && c.scan.reason) || ''] || '正在等待 X 分页加载';
      status('capStatus', '正在采集「' + (c.target === 'followers' ? '粉丝' : 'F注中') +
        '」… 已滚动 ' + (c.scrolls || 0) + ' 次，当前 ' + (c.count || 0) +
        ' 人，' + why + '。每批已实时保存；X 分页慢或全是已存账号都不会提前结束，' +
        '只有列表真正到底才会完成。请保持该标签页可见。', 'warn');
    } else if (c.status === 'done') {
      var zero = (c.count || 0) === 0;
      status('capStatus', (c.message || '采集完成') +
        (zero ? '；采到 0 人，请确认已登录 x.com、用户名填写正确，或刷新该标签后重试。' : ''),
        zero ? 'warn' : 'ok');
    } else if (c.status === 'stopped') {
      status('capStatus', '采集已停止，已抓到的名单仍保存在本机。可点「继续采集」接着补。', 'warn');
    } else if (c.status === 'interrupted') {
      status('capStatus', (c.message || '上次采集中断，已保存的名单仍在本机。') +
        ' 点上面的「开始采集」即可从已存名单往下补，已抓到的人不会重复。', 'warn');
    } else {
      status('capStatus', '尚未采集。请先确认已登录 x.com，再点上面两个按钮；采集期间请保持标签页在前台或可见。');
    }
  }

  // 1.5.33：relationSets 的核心不变量不动（归属只按来源页面），只在展示层
  // 用 X 页面自带的公开关系标志修正过期粉丝快照造成的「未回F」误报。
  function sets() {
    var base = Core.relationSets(state.data.following, state.data.followers);
    var out = Core.reconcileSets(base, state.signals, state.data.following,
      Date.now(), Core.RECHECK_DAYS, state.marks, { verifiedOnly: true });
    state.recheck = out.corrected || [];
    // 1.5.34：明确区分「有页面实测/信号负证据」与「仅凭未采全的粉丝快照差集」
    state.verified = out.verified || {};
    state.pendingCount = out.pendingCount || 0;
    state.pageMarkCount = out.pageMarkCount || 0;
    state.pageChecked = out.pageChecked || 0;
    return out.sets;
  }

  /* 未回F清单默认只列已核实的；待核实的须用户显式勾选开关才会出现。 */
  function verifiedNotBack(s) {
    return s.notBack.filter(function (u) {
      return !!state.verified[Core.lowerHandle(u.handle)];
    });
  }

  function renderCards() {
    var s = sets();
    var vals = {
      // 1.5.34：只把「有明确负证据」的算作确定未回F；粉丝名单没采全时，
      // 差集里成千上万人只是待核实，不能冒充结论（用户反馈 4113 不可能）。
      notBack: verifiedNotBack(s).length, toFollowBack: s.toFollowBack.length,
      mutual: s.mutual.length, following: s.followingCount, followers: s.followerCount
    };
    var descs = {
      // 1.5.35：把统计口径写明白——只统计 X 关注页亲自实测过的人，
      // 没实测过的一律不叫「未回F」，避免粉丝快照没采全时虚高或掉到 0 却不知原因。
      notBack: state.pendingCount
        ? '关注页实测 ' + fmt(state.pageChecked) + ' 人 · 另有 ' + fmt(state.pendingCount) + ' 位未实测'
        : (state.pageChecked
          ? '关注页实测 ' + fmt(state.pageChecked) + ' 人'
          : '打开 X 关注页滚动一遍即可核实'), toFollowBack: '对方F注了我、我没回F',
      mutual: '双向F注', following: '我F注的所有人', followers: 'F注我的所有人'
    };
    $('cards').innerHTML = Core.GROUPS.map(function (g) {
      return '<button type="button" class="card ' + g.tone + (state.group === g.id ? ' active' : '') +
        '" data-group="' + g.id + '" title="' + esc(g.hint) + '">' +
        '<div class="k">' + esc(g.label) + '</div>' +
        '<div class="v">' + fmt(vals[g.id]) + '</div>' +
        '<div class="d">' + esc(descs[g.id]) + '</div></button>';
    }).join('');
    Array.prototype.forEach.call($('cards').querySelectorAll('[data-group]'), function (b) {
      b.addEventListener('click', function () {
        state.group = b.getAttribute('data-group');
        state.page = 1;
        renderCards(); renderList();
      });
    });
    $('rateLine').textContent = '互F率 ' + s.mutualRate + '%（互F / 我F注的人）· ' +
      '回F率 ' + s.backRate + '%（互F / 我的粉丝）· 数据截至 ' +
      (when(Math.max(state.data.updatedAt.following, state.data.updatedAt.followers)));
    // 1.5.33：明确告诉用户哪些人是靠实时标志"救回来"的，避免误以为快照已全
    if ($('recheckLine')) {
      var fixed = (state.recheck || []).length;
      var seg = [];
      if (fixed) seg.push('已按 X 页面公开关系标志修正 ' + fixed +
        ' 位（对方其实已回F、本机粉丝快照尚未更新）');
      // 1.5.35：X 的关注列表响应不返回 followed_by，认证过的负证据只有
      // 关注页行内「Follows you / 关注了你」。没实测过的人绝不给出结论。
      if (state.pageChecked) seg.push('X 关注页已实测 ' + fmt(state.pageChecked) + ' 位');
      if (state.pendingCount) {
        seg.push('本机粉丝名单只采到 ' +
          fmt(Object.keys(state.data.followers || {}).length) + ' 人，未覆盖全部粉丝，差集里另有 ' +
          fmt(state.pendingCount) + ' 位尚未实测，一律不计入「未回F」（避免把已回F的人错列）。' +
          '打开 X 关注页滚动一遍即可核实：页面上有 Follows you / 关注了你 的自动移出，确实没有的才计入；' +
          '要拿到完整粉丝名单，请重新全量扫描粉丝页');
      } else if (fixed) {
        seg.push('要拿到完整粉丝名单，请重新全量扫描粉丝页');
      }
      $('recheckLine').textContent = seg.length ? seg.join('；') + '。' : '';
      $('recheckLine').style.display = seg.length ? '' : 'none';
    }
  }

  function renderChips() {
    var s = sets();
    $('listTitle').textContent = (Core.GROUPS.filter(function (g) { return g.id === state.group; })[0] || {}).label || '明细';
    $('chips').innerHTML = Core.FILTERS.map(function (f) {
      return '<button type="button" class="chip' + (state.filter === f.id ? ' active' : '') +
        '" data-filter="' + f.id + '">' + esc(f.label) + '</button>';
    }).join('');
    Array.prototype.forEach.call($('chips').querySelectorAll('[data-filter]'), function (b) {
      b.addEventListener('click', function () {
        state.filter = b.getAttribute('data-filter');
        state.page = 1;
        renderChips(); renderList();
      });
    });
    void s;
  }

  function groupUsers() {
    var s = sets(), d = state.data;
    if (state.group === 'notBack') {
      // 1.5.34：默认只显示已核实；待核实的须用户显式勾选开关
      return state.showPending ? s.notBack : verifiedNotBack(s);
    }
    if (state.group === 'toFollowBack') return s.toFollowBack;
    if (state.group === 'mutual') return s.mutual;
    if (state.group === 'followers') return Core.mapToList(d.followers);
    return Core.mapToList(d.following);
  }

  function decorate(users) {
    var o = settingsFromUi();
    o.now = Date.now();
    return users.map(function (u) {
      var tags = Core.classify(u, o);
      var reasons = Core.protectedReasons(u, o);
      return Object.assign({}, u, { tags: tags, reasons: reasons, band: Core.followerBand(u.followers) });
    });
  }

  function filtered() {
    var q = state.search.trim().toLowerCase();
    var list = decorate(groupUsers());
    list = list.filter(function (u) {
      if (state.filter === 'protected') { if (!u.reasons.length) return false; }
      else if (state.filter !== 'all' && u.tags.indexOf(state.filter) === -1) return false;
      if (state.band && u.band !== state.band) return false;
      if (q && (u.name + ' ' + u.handle + ' ' + (u.bio || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var by = state.sort;
    list.sort(function (a, b) {
      if (by === 'followers') return b.followers - a.followers;
      if (by === 'followersAsc') return a.followers - b.followers;
      if (by === 'tweets') return b.tweets - a.tweets;
      if (by === 'inactive') return Core.parseDate(b.lastTweetAt || b.createdAt) - Core.parseDate(a.lastTweetAt || a.createdAt);
      return String(a.handle).localeCompare(String(b.handle));
    });
    return list;
  }

  function tagHtml(u) {
    var out = u.tags.map(function (t) {
      return '<span class="tag ' + t + '">' + esc(Core.tagLabel(t)) + '</span>';
    });
    if (u.reasons.length) out.push('<span class="tag protected">🛡 ' + esc(u.reasons.join(' / ')) + '</span>');
    if (!out.length) out.push('<span class="tag">普通</span>');
    return out.join('');
  }

  function renderList() {
    var list = filtered();
    // 1.5.23：粉丝名单齐备时，标出「我F注了但对方没F注我」的行
    var nbSet = Object.create(null);
    if (Object.keys(state.data.followers || {}).length) {
      // 1.5.34：只有已核实的行才打「未互F」徽标并显示取F按钮，
      // 待核实的绝不给出误导性结论或取F入口。
      sets().notBack.forEach(function (n) {
        var h = Core.lowerHandle(n.handle);
        if (state.verified[h]) nbSet[h] = true;
      });
    }
    var pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (state.page > pages) state.page = pages;
    var start = (state.page - 1) * PAGE_SIZE;
    var page = list.slice(start, start + PAGE_SIZE);
    $('listCount').textContent = fmt(list.length) + ' 人';
    $('selectedCount').textContent = '已选 ' + Object.keys(state.selected).length + ' 人';
    $('pageInfo').textContent = '第 ' + state.page + ' / ' + pages + ' 页 · 每页 ' + PAGE_SIZE + ' 条';
    $('prevPage').disabled = state.page <= 1;
    $('nextPage').disabled = state.page >= pages;
    if (!list.length) {
      var emptyTxt;
      if (state.group === 'notBack' && !state.showPending && !state.pageChecked) {
        // 1.5.35：粉丝快照没采全时差集不可信，别再拿它当结论；明确告诉用户怎么核实
        emptyTxt = '还没有在 X 关注页实测过。打开 https://x.com/你的用户名/following 滚动一遍，' +
          '扩展会按页面上的 Follows you / 关注了你 自动核实；只把确实没有该标识的人计入未回F。';
      } else if (state.group === 'notBack' && !state.showPending && state.pendingCount) {
        emptyTxt = '关注页已实测 ' + fmt(state.pageChecked) + ' 位，其中没有发现未回F的人。' +
          fmt(state.pendingCount) + ' 位尚未实测，可勾选「显示待核实」查看差集（仅供参考，不作结论）。';
      } else {
        emptyTxt = (Object.keys(state.data.following).length || Object.keys(state.data.followers).length
          ? '当前筛选条件下没有账号。' : '还没有数据，先完成上面的两步采集。');
      }
      $('list').innerHTML = '<div class="empty-list">' + emptyTxt + '</div>';
      $('headCheck').checked = false;
      return;
    }
    $('list').innerHTML = page.map(function (u) {
      var safeAvatar = /^https:\/\//i.test(u.avatar || '') ? esc(u.avatar) : '';
      var checked = !!state.selected[u.handle];
      var wl = state.whitelist.indexOf(u.handle) !== -1;
      var notback = !!nbSet[u.handle];
      return '<div class="item' + (notback ? ' item-notback' : '') + '">' +
        '<input type="checkbox" data-pick="' + esc(u.handle) + '"' + (checked ? ' checked' : '') +
        (u.reasons.length ? ' disabled title="受保护账号不能勾选"' : '') + ' aria-label="选择 ' + esc(u.handle) + '" />' +
        /* 1.5.35：MV3 CSP 禁止内联事件处理器，改用 data-av + 全局捕获 error 事件 */
        (safeAvatar ? '<img class="av" data-av="1" src="' + safeAvatar + '" alt="" referrerpolicy="no-referrer" />'
          : '<div class="av"></div>') +
        '<div class="main"><div class="line1">' +
        '<span class="nm">' + esc(u.name || u.handle) + '</span>' +
        '<a class="hd" href="https://x.com/' + esc(u.handle) + '" target="_blank" rel="noopener noreferrer">@' + esc(u.handle) + '</a>' +
        (notback ? '<span class="tag nb-badge">🚫 未互F</span>' :
          (state.group === 'notBack' && state.showPending
            ? '<span class="tag">⚠ 待核实</span>' : '')) +
        tagHtml(u) + '</div>' +
        '<div class="meta">粉丝 ' + fmt(u.followers) + ' · F注 ' + fmt(u.friends) +
        ' · 推文 ' + fmt(u.tweets) + ' · 粉丝量 ' + esc(BAND_LABELS[u.band] || '未分类') +
        (u.lastTweetAt ? ' · 最后发推 ' + esc(String(u.lastTweetAt).slice(0, 16)) : '') + '</div>' +
        (u.bio ? '<div class="bio" title="' + esc(u.bio) + '">' + esc(u.bio) + '</div>' : '') +
        '</div><div class="ops">' +
        (notback ? '<button type="button" class="mini btn-unfollow" data-unf="' + esc(u.handle) + '"' +
          (u.reasons.length ? ' disabled title="受保护账号不能取F"' : '') + '>🎯 取F</button>' : '') +
        '<button type="button" class="mini ghost" data-wl="' + esc(u.handle) + '">' +
        (wl ? '移出白名单' : '🛡 加入白名单') + '</button>' +
        '</div></div>';
    }).join('');
    Array.prototype.forEach.call($('list').querySelectorAll('[data-pick]'), function (cb) {
      cb.addEventListener('change', function () {
        var h = cb.getAttribute('data-pick');
        if (cb.checked) state.selected[h] = true; else delete state.selected[h];
        $('selectedCount').textContent = '已选 ' + Object.keys(state.selected).length + ' 人';
        syncHeadCheck(page);
      });
    });
    // 1.5.23：行内「🎯 取F」只把账号加入待选并引导到预演区，绝不直接取F
    Array.prototype.forEach.call($('list').querySelectorAll('[data-unf]'), function (b) {
      b.addEventListener('click', safe(function () {
        var h = b.getAttribute('data-unf');
        if (!h) return;
        var u = (list || []).filter(function (x) { return x.handle === h; })[0];
        if (u && u.reasons.length) return; // 受保护账号不勾选
        state.selected[h] = true;
        renderList();
        status('taskStatus', '已把 @' + h + ' 选入待取F名单，请点「预演：查看将取F名单」核对后由你确认；这里不会直接取F。', 'warn');
        try { var sec = $('secUnfollow'); if (sec && sec.scrollIntoView) sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) {}
      }));
    });
    Array.prototype.forEach.call($('list').querySelectorAll('[data-wl]'), function (b) {
      b.addEventListener('click', safe(async function () {
        var h = b.getAttribute('data-wl');
        var wl = (state.whitelist || []).slice();
        var i = wl.indexOf(h);
        if (i === -1) wl.push(h); else wl.splice(i, 1);
        if (i === -1) delete state.selected[h];
        await set((function () { var o = {}; o[K.whitelist] = wl; return o; })());
        state.whitelist = wl;
        renderList(); renderWhitelist();
      }));
    });
    syncHeadCheck(page);
  }

  function syncHeadCheck(page) {
    var pickable = (page || []).filter(function (u) { return !u.reasons.length; });
    $('headCheck').checked = pickable.length > 0 && pickable.every(function (u) { return !!state.selected[u.handle]; });
    $('headCheck').disabled = pickable.length === 0;
  }

  function renderWhitelist() {
    var box = $('whitelist');
    if (!state.whitelist.length) { box.innerHTML = '<span class="hint">还没有白名单账号。在明细行点「🛡 加入白名单」即可保护。</span>'; return; }
    box.innerHTML = state.whitelist.map(function (h) {
      return '<button type="button" class="chip" data-unwl="' + esc(h) + '" title="点击移出白名单">🛡 @' +
        esc(h) + ' ×</button>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('[data-unwl]'), function (b) {
      b.addEventListener('click', safe(async function () {
        var h = b.getAttribute('data-unwl');
        state.whitelist = state.whitelist.filter(function (x) { return x !== h; });
        await set((function () { var o = {}; o[K.whitelist] = state.whitelist; return o; })());
        renderWhitelist(); renderList();
      }));
    });
  }

  // ---------------------------------------------------------------- 任务展示
  function renderTask() {
    var t = state.task || {};
    var total = (t.handles || []).length;
    var done = t.index || 0;
    $('progressBar').style.width = (total ? Math.round(done / total * 100) : 0) + '%';
    var phase = t.phase || 'idle';
    var label = { idle: '任务空闲', running: '执行中', paused: '已暂停', stopped: '已停止', done: '已完成' }[phase] || '任务状态';
    var text = label + ' · 成功 ' + ((t.ok || []).length) + ' / 失败 ' + ((t.fail || []).length) +
      ' / 共 ' + total + (t.message ? ' · ' + t.message : '');
    status('taskStatus', phase === 'idle'
      ? '任务空闲。勾选账号后先点「预演」，确认名单无误再执行。' : text,
      phase === 'done' ? 'ok' : (phase === 'stopped' ? 'err' : (phase === 'running' ? 'warn' : '')));
    var log = (t.log || []).slice(-100).map(function (x) {
      return (x.ok ? '✓ ' : '✗ ') + '@' + x.handle + ' — ' + x.reason;
    });
    $('taskLog').textContent = log.length ? log.join('\n') : '（执行日志会显示在这里）';
    $('pauseTask').disabled = phase !== 'running';
    $('resumeTask').disabled = phase !== 'paused';
    $('stopTask').disabled = phase !== 'running' && phase !== 'paused';
  }

  // ---------------------------------------------------------------- 采集动作
  function meHandle() {
    var v = Core.lowerHandle($('meHandle').value);
    if (!Core.validHandle(v)) { status('capStatus', '请先填写正确的 X 用户名（只含字母、数字、下划线，不含 @）。', 'err'); return ''; }
    return v;
  }

  async function findXTab(pathPart) {
    var tabs = await tabsQuery({ url: ['https://x.com/*', 'https://twitter.com/*'] });
    var hit = tabs.filter(function (t) {
      return pathPart && t.url && String(t.url).toLowerCase().indexOf(pathPart) !== -1;
    });
    return hit[0] || tabs[0] || null;
  }

  async function startCapture(target) {
    var me = meHandle();
    if (!me) return;
    // 从最新缓存起步：面板关闭期间桥接层实时写入的人也算进来，实现断点续采
    var fresh = await get([K.data]);
    var d = normalizeData(fresh[K.data]);
    state.data = d;
    var had = Object.keys(d[target] || {}).length;
    var url = 'https://x.com/' + me + '/' + (target === 'followers' ? 'followers' : 'following');
    var cap = {
      status: 'running', target: target, me: me, startedAt: Date.now(),
      scrolls: 0, idle: 0, count: had, lastCount: had,
      lastTickAt: Date.now(), savedAt: d.savedAt || 0,
      resumedFrom: had, message: ''
    };
    var w = {}; w[K.capture] = cap;
    await set(w);
    state.capture = cap;
    renderCapture();
    var tab = await findXTab('/' + (target === 'followers' ? 'followers' : 'following'));
    if (!tab) {
      tab = await tabsCreate(url);
      await sleep(2500);
    } else if (tab.url && String(tab.url).toLowerCase().indexOf('/' + target) === -1) {
      // 已打开的 X 标签不在目标页，另开一个，避免打断用户正在看的页面
      tab = await tabsCreate(url);
      await sleep(2500);
    }
    if (tab && tab.id != null) {
      var pong = await sendToTab(tab.id, { type: 'FOLLOW_PING' });
      if (!pong || !pong.ok) {
        status('capStatus', '采集脚本还没在这个标签就绪。请刷新该 X 标签页后，回到本面板再点一次「开始采集」；' +
          '已保存的 ' + had + ' 人不会丢失。', 'warn');
        return;
      }
      if (pong.storageError) {
        status('capStatus', '⚠ 本机缓存写入异常：' + pong.storageError +
          '。请检查浏览器存储空间；已保存的 ' + had + ' 人仍在。', 'err');
      }
    }
    status('capStatus', (had ? '继续采集（已从本机缓存恢复 ' + had + ' 人）' : '已开始采集') +
      '：正在自动滚动「' + (target === 'followers' ? '粉丝' : 'F注中') +
      '」页，每批数据立即存到本机；X 分页加载完（连续几轮没有新增）会自动结束。', 'warn');
  }

  async function detectMe() {
    var tab = await findXTab('');
    if (!tab) { status('capStatus', '没找到已打开的 x.com 标签，请先打开 X 首页再点识别；也可以直接手填用户名。', 'warn'); return; }
    var r = await sendToTab(tab.id, { type: 'FOLLOW_DETECT_ME' });
    if (r && r.ok && r.me) {
      $('meHandle').value = r.me;
      await writeData({ me: r.me });
      status('capStatus', '已识别：@' + r.me + '。点「保存」或直接开始采集，已保存的名单不受影响。', 'ok');
    } else {
      status('capStatus', '没能自动识别（可能这个标签是扩展重载前的旧脚本）。请刷新 X 标签后重试，或直接手填用户名。', 'warn');
    }
  }

  // ---------------------------------------------------------------- 预演 / 执行
  /* 弹窗的确认回调只保存一份：旧版按 Esc / 点遮罩关闭时没摘掉确认按钮的监听器，
   * 下次打开别的弹窗点「确认」会把上一个弹窗的动作一起执行（例如关掉取F预演后
   * 去确认「清空名单」，会顺带启动那批取F）。现在任何关闭方式都清空回调。 */
  var modalAction = null;
  function closeModal() {
    modalAction = null;
    $('modal').classList.remove('show');
  }
  function openModal(title, warn, body, onConfirm) {
    $('modalTitle').textContent = title;
    $('modalWarn').innerHTML = warn;
    $('modalBody').textContent = body;
    modalAction = onConfirm;
    $('modal').classList.add('show');
  }

  async function dryRun() {
    var sel = Object.keys(state.selected);
    if (!sel.length) { status('taskStatus', '请先在上方的明细清单里勾选要取F的账号。', 'warn'); return; }
    var users = Core.mapToList(state.data.following);
    var o = settingsFromUi();
    var task = Core.buildTask(sel, users, o);
    state.pending = task;
    if (!task.handles.length) {
      status('taskStatus', '选中的账号全部受保护（白名单 / 认证 / 大 V / 锁推），没有可执行对象。', 'warn');
      return;
    }
    var lines = [];
    lines.push('将取F ' + task.handles.length + ' 个账号（单批上限 ' + task.settings.batchLimit + '）：');
    lines.push(task.handles.map(function (h) { return '@' + h; }).join('  '));
    if (task.skipped.length) {
      lines.push('', '已跳过 ' + task.skipped.length + ' 个受保护账号：');
      task.skipped.forEach(function (s) { lines.push('  @' + s.handle + ' — ' + s.reason); });
    }
    lines.push('', '节奏：每次间隔 ' + task.settings.minDelay + '～' +
      (task.settings.minDelay + task.settings.jitter) + ' 毫秒；预计耗时约 ' +
      Math.ceil(task.handles.length * (task.settings.minDelay + task.settings.jitter / 2) / 60000) + ' 分钟。');
    lines.push('执行时会打开/定位你自己的「F注中」页，只点击对应行的原生按钮，找不到就跳过。');
    openModal('批量取F预演（不会执行任何操作）',
      '<b>请逐行核对名单。</b>X 对自动化批量操作有风控，短时间大量取F可能被临时限制账号；' +
      '本批默认 ≥5 秒间隔、最多 50 人、可随时暂停或停止。',
      lines.join('\n'), safe(executeTask));
    status('taskStatus', '预演已生成：' + task.handles.length + ' 个账号待确认，尚未执行任何取F。', 'warn');
  }

  async function executeTask() {
    var task = state.pending;
    if (!task || !task.handles.length) return;
    var me = meHandle();
    if (!me) return;
    // 上一批还在跑时不能另起一批：新任务会覆盖 followTask，旧循环的进度会混进来
    var curTask = (await get([K.task]))[K.task] || {};
    if (curTask.phase === 'running' && Date.now() - (Number(curTask.beatAt || curTask.startedAt) || 0) < 30000) {
      status('taskStatus', '上一批取F还在执行中，请等它完成，或先点「停止」再开始新的一批。', 'warn');
      return;
    }
    var cfg = settingsFromUi();
    var w = {}; w[K.settings] = {
      minDelay: cfg.minDelay, jitter: cfg.jitter, batchLimit: cfg.batchLimit,
      skipProtected: cfg.skipProtected
    };
    await set(w);
    var url = 'https://x.com/' + me + '/following';
    var tab = await findXTab('/following');
    if (!tab) { tab = await tabsCreate(url); await sleep(3000); }
    if (!tab || tab.id == null) { status('taskStatus', '没能打开 X 的「F注中」页，任务未启动。', 'err'); return; }
    var pong = await sendToTab(tab.id, { type: 'FOLLOW_PING' });
    if (!pong || !pong.ok || pong.source !== 'following') {
      status('taskStatus', '请刷新 X 的「F注中」标签页，确认页面停留在自己的F注列表页后' +
        '再点一次执行（安全起见未启动任务）。', 'err');
      return;
    }
    var t = {
      id: 'ft-' + Date.now(), phase: 'running', dryRun: false, confirmed: true,
      handles: task.handles, settings: task.settings, ok: [], fail: [], log: [],
      index: 0, startedAt: Date.now(), message: '任务已启动，等待逐个点击…'
    };
    var w2 = {}; w2[K.task] = t;
    await set(w2);
    state.task = t;
    renderTask();
    // 不等回调：任务可能跑几分钟，进度统一通过 storage.onChanged 回流
    sendToTab(tab.id, { type: 'FOLLOW_TASK_START' }).then(function (r) {
      if (r && r.ok === false) status('taskStatus', '任务未能启动：' + (r.error || '未知原因'), 'err');
    }).catch(swallow);
  }

  async function setPhase(phase) {
    var r = await get([K.task]);
    var t = r[K.task];
    if (!t) { status('taskStatus', '当前没有运行中的任务。', 'warn'); return; }
    var tab = null;
    if (phase === 'running') {
      // 1.5.28：「继续」要真的把执行循环重新跑起来。旧版只改状态，暂停超过
      // 5 分钟或执行页刷新后循环早已退出，点继续什么都不会发生。
      if (!t.confirmed || t.dryRun !== false) { status('taskStatus', '这个任务没有经过确认，不能继续。', 'err'); return; }
      tab = await findXTab('/following');
      var pong = tab ? await sendToTab(tab.id, { type: 'FOLLOW_PING' }) : null;
      if (!pong || !pong.ok || pong.source !== 'following') {
        status('taskStatus', '请先打开（或刷新）自己的「F注中」页，再点「继续」。任务保持暂停，剩下的人不会丢。', 'err');
        return;
      }
    }
    t.phase = phase;
    t.beatAt = Date.now();
    t.message = phase === 'paused' ? '用户暂停' : phase === 'stopped' ? '用户停止' : '用户继续，从剩下的人接着处理';
    var w = {}; w[K.task] = t;
    await set(w);
    state.task = t;
    renderTask();
    if (tab) {
      sendToTab(tab.id, { type: 'FOLLOW_TASK_START' }).then(function (res) {
        if (res && res.ok === false && !/已有一个任务在运行/.test(res.error || '')) {
          status('taskStatus', '继续失败：' + (res.error || '未知原因'), 'err');
        }
      }).catch(swallow);
    }
  }

  function exportCsv() {
    var list = decorate(filtered()).map(function (u) {
      return Object.assign({}, u, { tags: u.tags.concat(u.reasons.length ? ['protected'] : []) });
    });
    if (!list.length) { status('taskStatus', '当前筛选结果为空，没有可导出的内容。', 'warn'); return; }
    var blob = new Blob(['\ufeff' + Core.toCsv(list)], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'TapeOut涨粉神器F注F系名单-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ---------------------------------------------------------------- 绑定
  function bind() {
    try { $('followVer').textContent = 'v' + chrome.runtime.getManifest().version; } catch (e) {}
    $('detectMe').addEventListener('click', safe(detectMe));
    $('saveMe').addEventListener('click', safe(async function () {
      var me = meHandle();
      if (!me) return;
      await writeData({ me: me });
      status('capStatus', '已保存 @' + me + '。现在可以开始采集，之前采集到的名单仍在。', 'ok');
    }));
    $('capFollowing').addEventListener('click', function () { startCapture('following').catch(swallow); });
    $('capFollowers').addEventListener('click', function () { startCapture('followers').catch(swallow); });
    $('stopCapture').addEventListener('click', safe(async function () {
      var c = Object.assign({}, state.capture || {}, { status: 'stopped', finishedAt: Date.now() });
      var w = {}; w[K.capture] = c;
      await set(w); state.capture = c; renderCapture();
      status('capStatus', '采集已停止。已经抓到的名单已实时保存在本机，不会丢失。', 'warn');
    }));
    $('clearData').addEventListener('click', function () {
      openModal('清空本机名单', '<b>只会删除本机的F注/粉丝快照与任务记录</b>，白名单和设置会保留，X 上的F注F系不会有任何变化。',
        '确定要清空吗？清空后需要重新执行两步采集。', safe(async function () {
          // 覆盖式写入（不用 remove）：面板与桥接层都能看到一次明确的「已清空」状态
          await writeData({ me: $('meHandle').value, following: {}, followers: {},
            updatedAt: { following: 0, followers: 0 }, savedAt: 0,
            gone: {}, baseline: {}, history: [] });
          var w = {}; w[K.capture] = {}; w[K.task] = {}; w[K.marks] = {};
          await set(w);
          state.capture = {}; state.task = {}; state.marks = {};
          state.selected = Object.create(null);
          renderAll();
        }));
    });
    if ($('showPending')) $('showPending').addEventListener('change', function (e) {
      state.showPending = !!e.target.checked;
      state.page = 1;
      renderCards(); renderList();
    });
    $('search').addEventListener('input', function (e) { state.search = e.target.value; state.page = 1; renderList(); });
    $('sortBy').addEventListener('change', function (e) { state.sort = e.target.value; state.page = 1; renderList(); });
    $('band').addEventListener('change', function (e) { state.band = e.target.value; state.page = 1; renderList(); });
    $('selectAll').addEventListener('click', function () {
      filtered().slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE).forEach(function (u) {
        if (!u.reasons.length) state.selected[u.handle] = true;
      });
      renderList();
    });
    $('selectNone').addEventListener('click', function () { state.selected = Object.create(null); renderList(); });
    $('headCheck').addEventListener('change', function (e) {
      var page = filtered().slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);
      page.forEach(function (u) {
        if (u.reasons.length) return;
        if (e.target.checked) state.selected[u.handle] = true; else delete state.selected[u.handle];
      });
      renderList();
    });
    $('exportCsv').addEventListener('click', exportCsv);
    $('prevPage').addEventListener('click', function () { if (state.page > 1) { state.page--; renderList(); } });
    $('nextPage').addEventListener('click', function () { state.page++; renderList(); });
    $('dryRun').addEventListener('click', safe(dryRun));
    $('pauseTask').addEventListener('click', function () { setPhase('paused').catch(swallow); });
    $('resumeTask').addEventListener('click', function () { setPhase('running').catch(swallow); });
    $('stopTask').addEventListener('click', function () { setPhase('stopped').catch(swallow); });
    $('modalCancel').addEventListener('click', closeModal);
    $('modalConfirm').addEventListener('click', function () {
      var fn = modalAction;
      closeModal();
      if (typeof fn === 'function') fn();
    });
    $('modal').addEventListener('click', function (e) {
      if (e.target === $('modal')) closeModal();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
    });
  }

  var lastSuspectLoad = 0;
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(safe(function (changes, area) {
      if (area !== 'local') return;
      if (changes.followSignals) {
        // 1.5.33：信号变了就要立刻重算未回F清单，不能等刷新面板
        state.signals = changes.followSignals.newValue || {};
        renderCards(); renderList();
        if (Date.now() - lastSuspectLoad > 3000) {
          lastSuspectLoad = Date.now();
          loadSuspects().catch(swallow);
        }
      }
      if (changes[K.marks]) {
        // 1.5.34：X 关注页实测标识一到就重算，不用等刷新面板
        state.marks = changes[K.marks].newValue || {};
        renderCards(); renderList();
      }
      if (changes[K.data]) {
        state.data = normalizeData(changes[K.data].newValue || state.data);
        renderCapture(); renderCards(); renderList(); renderHistory();
      }
      if (changes[K.capture]) { state.capture = changes[K.capture].newValue || {}; renderCapture(); }
      if (changes[K.task]) { state.task = changes[K.task].newValue || {}; renderTask(); }
      if (changes[K.whitelist]) { state.whitelist = changes[K.whitelist].newValue || []; renderWhitelist(); renderList(); }
      if (changes[K.settings]) { state.settings = Object.assign({}, Core.DEFAULTS, changes[K.settings].newValue || {}); }
    }));
  }

  bind();
  refresh().catch(swallow);
  }
  if (typeof TapeCreator !== 'undefined') TapeCreator.bind(attach);
  else attach(null);
})();

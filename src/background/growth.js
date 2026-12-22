/* =====================================================================
 * 1.5.26：X 增长计划（每日 40 发推 / 1000 评论）独立模块
 * ---------------------------------------------------------------------
 * 只在本机统计与提醒：辅助动作（打开发推预填 / 写入回复框）触发 +1，
 * 推荐清单从 followData 里已采到的公开「大 V」资料导入，不新增权限 /
 * 域名 / 第三方接收方，不发请求、不读凭证、不自动发帖或评论。
 * 独立 IIFE + 独立 listener，与 WALLET_ / VOTE_ / PRICE_ 路由完全解耦。
 * ===================================================================== */
(function growthModule() {
  if (typeof GrowthCore === 'undefined') {
    try { if (typeof importScripts === 'function') importScripts('growth-core.js'); } catch (e) {}
  }
  if (typeof GrowthCore === 'undefined') return;

  function createAccount(owner, prefix) {
  const K_GROWTH = prefix + 'tapeGrowthStateV1';
  const K_FOLLOW = prefix + 'followData';
  const GROWTH_ALARM = prefix + 'tapeGrowthDailyCheck';
  const K_LOG_DAYS = prefix + 'tapeGrowthLogDays';

  // 增长计划的读-改-写都串行执行（放在最前面：启动时 ensureGrowthAlarm 就会用到）
  let growthChain = Promise.resolve();
  function growthSerial(fn) {
    const next = growthChain.then(fn, fn);
    growthChain = next.catch(function () {});
    return next;
  }
  async function growthState() {
    const r = await readLocal([K_GROWTH]);
    const fixed = GrowthCore.repairDuplicateSends(r[K_GROWTH], Date.now());
    const s = fixed.state;
    // 跨天 / 首次加载 / 1.5.70 去重修复时把规范后的状态写回，保证历史与今日计数一致
    if (!r[K_GROWTH] || fixed.merged || JSON.stringify(s) !== JSON.stringify(r[K_GROWTH])) {
      await TapeTasks.store({ [K_GROWTH]: s });
    }
    return s;
  }
  /* 1.5.28：发送日志降级存储（数据库打不开时临时用），每天一个键，留最近 90 天；主路径在 IndexedDB */
  function gremove(keys) {
    return new Promise(function (resolve) {
      try { chrome.storage.local.remove(keys, function () {
        void (chrome.runtime && chrome.runtime.lastError);
        resolve(true);
      }); } catch (e) { resolve(false); }
    });
  }
  /* 1.5.28：发送日志存进扩展自己的本地数据库（IndexedDB）：刷新、重启浏览器、重载扩展都不丢。
   * 数据库打不开时（极少见）临时落到 chrome.storage.local，下次能打开时自动搬进数据库。 */
  const K_LOG_REV = prefix + 'tapeGrowthLogRev';     // 只存一个时间戳，用来通知面板「有新日志」
  const LogDB = (typeof indexedDB !== 'undefined' && indexedDB && typeof IDBKeyRange !== 'undefined')
    ? GrowthCore.createLogDB(indexedDB, IDBKeyRange, prefix) : null;
  const accountLogKey = day => prefix + GrowthCore.logKey(day);
  async function appendLogToStorage(e) {
    const key = accountLogKey(e.day);
    const r = await readLocal([key, K_LOG_DAYS]);
    const days = GrowthCore.logDays(r[K_LOG_DAYS], e.day);
    await writeLocal({ [key]: GrowthCore.appendLog(r[key], e), [K_LOG_DAYS]: days.keep });
    if (days.drop.length) await gremove(days.drop.map(accountLogKey));
  }
  async function appendGrowthLog(input) {
    const e = GrowthCore.logEntry(input, Date.now());
    let saved = false;
    if (LogDB) { try { await LogDB.add([e]); saved = true; } catch (err) {} }
    if (!saved) await appendLogToStorage(e);
    await writeLocal({ [K_LOG_REV]: Date.now() });
    return e;
  }
  /* 把 chrome.storage 里的日志（旧版 / 数据库打不开时的临时记录）搬进数据库 */
  async function migrateGrowthLog() {
    if (!LogDB) return 0;
    const r = await readLocal([K_LOG_DAYS]);
    const days = Array.isArray(r[K_LOG_DAYS]) ? r[K_LOG_DAYS] : [];
    if (!days.length) return 0;
    const keys = days.map(accountLogKey);
    const got = await readLocal(keys);
    let all = [];
    keys.forEach(function (k) { if (Array.isArray(got[k])) all = all.concat(got[k]); });
    if (all.length) await LogDB.add(all);
    await gremove(keys.concat([K_LOG_DAYS]));
    if (all.length) await writeLocal({ [K_LOG_REV]: Date.now() });
    return all.length;
  }
  async function pruneGrowthLog() {
    if (!LogDB) return;
    await LogDB.pruneBefore(Date.now() - GrowthCore.DEFAULTS.logKeepDays * 86400000);
  }
  async function readGrowthLog(wantDay) {
    const today = GrowthCore.dayKey(Date.now());
    const okDay = /^\d{4}-\d{2}-\d{2}$/.test(String(wantDay || ''));
    if (LogDB) {
      try {
        await migrateGrowthLog();
        const days = GrowthCore.logDays(await LogDB.days(), today, GrowthCore.DEFAULTS.logKeepDays).keep;
        const day = okDay ? String(wantDay) : days[0];
        return { day: day, days: days, entries: await LogDB.byDay(day), total: await LogDB.count(), store: 'indexeddb' };
      } catch (e) {}
    }
    const r = await readLocal([K_LOG_DAYS]);
    const days = GrowthCore.logDays(r[K_LOG_DAYS], today).keep;
    const day = okDay ? String(wantDay) : days[0];
    const key = accountLogKey(day);
    const got = await readLocal([key]);
    const entries = Array.isArray(got[key]) ? got[key] : [];
    return { day: day, days: days, entries: entries, total: entries.length, store: 'storage' };
  }
  async function saveState(s) {
    s.updatedAt = Date.now();
    await TapeTasks.store({ [K_GROWTH]: s });
    return GrowthCore.summary(s, Date.now());
  }

  /* ---------- 监督提醒（北京时间，30 分钟一查，未达标每天只提醒一次） ---------- */
  function growthNotify(id, text, priority) {
    return chrome.notifications.create(prefix + id, {
        type: 'basic', iconUrl: 'icons/icon128.png',
        title: (owner ? "@"+owner+" · " : "") + text.title, message: text.message, contextMessage: text.contextMessage, priority: priority
    });
  }
  async function maybeGrowthRemind() {
    let s = await growthState();
    // 1.5.28：定时提醒（可设多个时间点 + 到点应完成的百分比）
    if (!s.config.reminderEnabled) {
      return {text:'提醒已关闭 · 发帖 '+s.today.post+'/'+s.config.postGoal+' · 评论 '+s.today.comment+'/'+s.config.commentGoal};
    }
    const due = GrowthCore.dueReminder(s, Date.now());
    if (due) {
      s = GrowthCore.markReminders(s, due.covers, Date.now());
      const sum = await saveState(s);
      if (due.reasons.length) {
        await growthNotify('tapegrowth-' + s.today.day + '-' + due.time.replace(':', ''),
          GrowthCore.reminderText(due.reasons, sum, due), 1);
      }
      return {text:due.reasons.length ? '已触发定点提醒' : '已完成本时段目标'};
    }
    // 提醒时间之前，明显落后节奏时最多 3 小时提醒一次
    const pr = GrowthCore.paceReminderReasons(s, Date.now());
    if (!pr.length) return {text:'当前无需提醒'};
    s.config.paceLastAt = Date.now();
    const sum = await saveState(s);
    await growthNotify('tapegrowth-pace-' + Date.now(), GrowthCore.paceReminderText(pr, sum), 0);
    return {text:'已触发进度提醒'};
  }
  /* 每 30 分钟兜底检查一次；另外按下一个提醒时间设一个精确闹钟，到点准时响 */
  const GROWTH_ALARM_AT = prefix + 'tapeGrowthReminderAt';
  const scheduleGrowthReminder = () => TapeTasks.schedule(GROWTH_ALARM_AT);
  TapeTasks.add(GROWTH_ALARM_AT,{
    once:true,
    async read() {
      const raw = (await readLocal([K_GROWTH]))[K_GROWTH];
      const state = GrowthCore.normalizeState(raw,Date.now());
      const at = GrowthCore.nextReminderAt(state,Date.now());
      return {enabled:state.config.reminderEnabled,reminders:state.config.reminders,when:at ? at+1000 : 0};
    },
    save: ({enabled,reminders}) => growthSerial(async()=>{
      const list = GrowthCore.normalizeReminders(reminders);
      if (list.length !== reminders.length || (enabled && !list.length) ||
          reminders.some(r=>!Number.isInteger(r.pct) || r.pct<1 || r.pct>100)) {
        throw Error('请填写 1 至 8 个不重复的提醒时间和 1 至 100 的目标比例');
      }
      let s = await growthState();
      s.config = GrowthCore.normalizeConfig({...s.config,reminderEnabled:enabled,reminders:list});
      s = GrowthCore.skipPastReminders(s,Date.now());
      await saveState(s);
    }),
    execute: () => growthSerial(maybeGrowthRemind)
  });
  TapeTasks.add(GROWTH_ALARM,{
    options:[15,30,60,120],
    async read() {
      const cfg = await TapeTasks.settings(GROWTH_ALARM);
      return {enabled:cfg.enabled !== false,minutes: cfg.minutes || 30};
    },
    save: ({enabled,minutes}) => TapeTasks.periodic(GROWTH_ALARM,minutes,enabled),
    execute: () => growthSerial(async()=>{
      const result = await maybeGrowthRemind();
      await scheduleGrowthReminder();
      await migrateGrowthLog();
      await pruneGrowthLog();
      return {text:'已检查日志 · '+result.text};
    })
  });
  growthSerial(migrateGrowthLog).catch(()=>{});
  /* ---------- 消息路由 ---------- */
  function handle(msg, sendResponse) {
    // 1.5.28：所有「读-改-写」串行执行，「写入回复框」紧接着「点回复」时两条不会互相覆盖
    growthSerial(async function () {
      const t = String(msg.type || '');
      if (t === 'GROWTH_STATE') {
        const s = await growthState();
        sendResponse({ ok: true, summary: GrowthCore.summary(s, Date.now()) });
      } else if (t === 'GROWTH_RECORD') {
        const kind = String(msg.kind || '');
        if (GrowthCore.KINDS.indexOf(kind) < 0) { sendResponse({ ok: false, error: '无效的计数类型' }); return; }
        const s = await growthState();
        // 1.5.28：target 是帖子作者，清单里的大 V 由 record() 自动记进度（不再二次 markTargetDone）
        // 1.5.28：准备好内容只记「待发送」，检测到 X 发送成功才 +1
        const r = GrowthCore.prepare(s, kind, msg.ref, Date.now(), { target: msg.target, post: msg.post });
        const summary = await saveState(r.state);
        sendResponse({ ok: true, counted: r.counted, reason: r.reason, attributed: !!r.attributed, summary: summary });
      } else if (t === 'GROWTH_SENT') {
        // 1.5.28：growth-watch.js 旁听到用户点了 X 自己的「发布 / 回复」按钮
        const kind = String(msg.kind || '');
        if (GrowthCore.KINDS.indexOf(kind) < 0) { sendResponse({ ok: false, error: '无效的计数类型' }); return; }
        // status：ok = X 确认发送成功（才计数）；fail = X 报错；unknown = 15 秒没结果。后两种只进日志
        const status = msg.status == null ? 'ok' : String(msg.status);
        const s = await growthState();
        let r = { state: s, counted: false, confirmed: false, reason: status };
        if (status === 'ok') r = GrowthCore.recordSent(s, kind, { target: msg.target, post: msg.post }, Date.now());
        const summary = status === 'ok' ? await saveState(r.state) : GrowthCore.summary(s, Date.now());
        await appendGrowthLog({ at: msg.at, kind: kind, status: status,
          reason: status === 'ok' ? (msg.reason || r.reason) : msg.reason,
          source: 'send', target: msg.target, post: msg.post, text: msg.text,
          counted: !!r.counted, confirmed: !!r.confirmed });
        sendResponse({ ok: true, counted: !!r.counted, confirmed: !!r.confirmed, reason: r.reason, summary: summary });
      } else if (t === 'GROWTH_LOG') {
        const g = await readGrowthLog(msg.day);
        sendResponse({ ok: true, day: g.day, days: g.days, entries: g.entries, total: g.total, store: g.store,
          stats: GrowthCore.logStats(g.entries) });
      } else if (t === 'GROWTH_LOG_CLEAR') {
        if (LogDB) { try { await LogDB.clear(); } catch (e) {} }
        const r = await readLocal([K_LOG_DAYS]);
        const days = Array.isArray(r[K_LOG_DAYS]) ? r[K_LOG_DAYS] : [];
        await gremove(days.map(accountLogKey).concat([K_LOG_DAYS]));
        await writeLocal({ [K_LOG_REV]: Date.now() });
        sendResponse({ ok: true });
      } else if (t === 'GROWTH_TARGET_ADD') {
        const s = await growthState();
        const r = GrowthCore.addTarget(s, msg.handle, msg.name, Date.now());
        sendResponse({ ok: r.ok, reason: r.reason, summary: await saveState(r.state) });
      } else if (t === 'GROWTH_TARGET_REMOVE') {
        const s = await growthState();
        const r = GrowthCore.removeTarget(s, msg.handle, Date.now());
        sendResponse({ ok: r.ok, summary: await saveState(r.state) });
      } else if (t === 'GROWTH_CONFIG') {
        let s = await growthState();
        const before = JSON.stringify(s.config.reminders) + s.config.reminderEnabled;
        const next = GrowthCore.normalizeConfig(Object.assign({}, s.config, msg.config || {}));
        if (next.paceReminder !== s.config.paceReminder) next.paceLastAt = 0;
        s.config = next;
        // 1.5.28：改了提醒时间 / 开关后，今天已经过去的时间点不补响，只等之后的
        if (JSON.stringify(next.reminders) + next.reminderEnabled !== before) s = GrowthCore.skipPastReminders(s, Date.now());
        const summary = await saveState(s);
        await scheduleGrowthReminder();
        sendResponse({ ok: true, summary: summary });
      } else if (t === 'GROWTH_IMPORT') {
        const r = await readLocal([K_GROWTH, K_FOLLOW]);
        const s = GrowthCore.normalizeState(r[K_GROWTH], Date.now());
        const result = GrowthCore.importBigV(s, r[K_FOLLOW], Date.now());
        const summary = await saveState(result.state);
        sendResponse({ ok: true, added: result.added, updated: result.updated,
          removed: result.removed || 0, total: result.total, summary: summary });
      } else if (t === 'GROWTH_TARGET_DONE') {
        // 1.5.28：「手动记一条」= 给这个大 V 记进度 + 算一条评论（2 分钟内已自动计到则合并）
        const s = await growthState();
        const d = GrowthCore.manualComment(s, msg.handle, Date.now());
        const summary = await saveState(d.state);
        if (d.counted) {
          await appendGrowthLog({ kind: 'comment', status: 'ok', reason: 'mark', source: 'mark',
            target: msg.handle, text: '', counted: true });
        }
        sendResponse({ ok: d.ok, counted: d.counted, reason: d.reason, summary: summary });
      } else if (t === 'GROWTH_CLEAR_TARGETS') {
        const s = await growthState();
        const summary = await saveState(GrowthCore.clearTargets(s, Date.now()));
        sendResponse({ ok: true, summary: summary });
      } else {
        sendResponse({ ok: false, error: '未知消息类型' });
      }
    }).catch(function (e) {
      try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
    });
  }
  return {handle};
  }
  const resolve = creatorRegistry(createAccount, ['tapeGrowthDailyCheck','tapeGrowthReminderAt'], 'growth', 'tapegrowth-');
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || !/^GROWTH_/.test(String(msg.type || ''))) return false;
    sendResponse = guardedResponse(sendResponse);
    resolve(msg, sender).then(instance => instance.handle(msg, sendResponse))
      .catch(error => sendResponse({ok:false, error:error.message}));
    return true;
  });
})();

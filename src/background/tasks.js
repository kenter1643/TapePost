// One alarm name per task and account. Keep scheduling independent of worker lifetime.
const TapeTasks = (() => {
  const jobs = new Map(), factories = new Map(), running = new Map();
  const journals = new Map(), plans = new Map(), failures = new Map(), edits = new Map();
  const globalNames = ['tapePricePoll', 'bemVoteDailyCheck'];
  const localNames = ['tapeHotScan', 'tapeGrowthDailyCheck', 'tapeGrowthReminderAt'];
  const key = name => 'tpTaskLog:' + name;
  const option = name => 'tpTaskOption:' + name;
  const message = e => String(e?.message || e || '执行失败').replace(/https?:\/\/\S+/g,'[链接]').slice(0,160);
  async function store(values) {
    if (!await writeLocal(values)) throw Error('本地存储写入失败');
  }
  async function settings(name) {
    return (await readLocal([option(name)]))[option(name)] || {};
  }
  function serial(queue, name, fn) {
    const next = (queue.get(name) || Promise.resolve()).then(fn,fn);
    queue.set(name,next);
    const clear = () => { if (queue.get(name) === next) queue.delete(name); };
    next.then(clear,clear);
    return next;
  }
  // A pending entry survives a worker shutdown. Only a live in-memory job is still running.
  function append(name, event) {
    return serial(journals,name,async()=>{
      const k = key(name);
      const previous = (await readLocal([k]))[k] || [];
      const list = event.status === 'busy' ? previous : previous.filter(e=>!event.runId || e.runId !== event.runId);
      await store({[k]:[event,...list].slice(0,50)});
    });
  }
  function history(name,list) {
    return list.map(e=>e.status === 'busy' && e.runId !== running.get(name)?.runId
      ? {...e,status:'error',text:'后台已中断，未收到完成结果'} : e);
  }
  function schedule(name) {
    return serial(plans,name,async () => {
      const cfg = await jobs.get(name).read();
      const existing = await chrome.alarms.get?.(name);
      if (!cfg.enabled || (!cfg.minutes && !cfg.when)) {
        await chrome.alarms.clear(name);
      } else if (cfg.minutes) {
        if (existing?.periodInMinutes !== cfg.minutes) {
          await chrome.alarms.create(name,{delayInMinutes:1,periodInMinutes:cfg.minutes});
        }
      } else if (existing?.scheduledTime !== cfg.when) {
        await chrome.alarms.create(name,{when:cfg.when});
      }
      failures.delete(name);
    }).catch(async error => {
      failures.set(name,message(error));
      try { await append(name,{at:Date.now(),source:'调度',status:'error',text:message(error)}); } catch {}
      throw error;
    });
  }
  function add(name,job) {
    jobs.set(name,job);
    schedule(name).catch(()=>{});
  }
  function run(name,source='定时') {
    if (running.has(name)) return running.get(name);
    const job = jobs.get(name);
    const at = Date.now();
    const runId = at+'-'+Math.random();
    const work = (async () => {
      let result;
      try {
        const cfg = await job.read();
        if (!cfg.enabled && source !== '手动') return;
        await append(name,{at,source,runId,status:'busy',text:'执行中'});
        result = await job.execute(source);
        if (job.once) await schedule(name);
      } catch (err) {
        result = {status:'error',text:message(err)};
        if (job.once) await schedule(name).catch(()=>{});
      }
      const event = {at,source,runId,ms:Date.now()-at,status:'ok',...result};
      await append(name,event);
      return event;
    })().finally(()=>running.delete(name));
    work.runId = runId;
    running.set(name,work);
    return work;
  }
  function fire(name,source) {
    run(name,source).catch(e=>failures.set(name,message(e)));
  }
  function periodic(name, minutes, enabled=true) {
    return store({[option(name)]:{minutes,enabled}});
  }
  // Only the dedicated extension page can run jobs or change their schedules.
  async function handle(msg) {
    const state = await readLocal(['tpActive','tpAccounts']);
    const accounts = Object.keys(state.tpAccounts || {}).filter(a=>a && CreatorKeys.handle(a)===a);
    const owner = msg.owner ?? (accounts.includes(state.tpActive) ? state.tpActive : '');
    if (owner !== '' && !accounts.includes(owner)) throw Error('账号不存在，请刷新');
    const prefix = CreatorKeys.prefix(owner);
    for (const factory of factories.values()) factory(owner);
    const names = globalNames.concat(localNames.map(id=>prefix+id));
    if (msg.action === 'list') {
      await Promise.allSettled(names.map(name=>plans.get(name)));
      const logs = await readLocal(names.map(key));
      const tasks = await Promise.all(names.map(async (name,i) => {
        const row = {id:[...globalNames,...localNames][i],events:history(name,logs[key(name)] || []),running:running.has(name)};
        const job = jobs.get(name);
        if (!job) return {...row,error:'模块未加载'};
        try {
          const cfg = await job.read();
          const alarm = await chrome.alarms.get(name);
          const missing = cfg.enabled && (cfg.minutes || cfg.when) && !alarm;
          return {...row,...cfg,next:alarm?.scheduledTime,options:job.options,
            error:failures.get(name) || (missing ? '未找到定时器，请重新保存设置' : '')};
        } catch (err) { return {...row,error:message(err)}; }
      }));
      return {tasks,accounts,owner};
    }
    const name = globalNames.includes(msg.id) ? msg.id : prefix + msg.id;
    const job = jobs.get(name);
    if (!names.includes(name) || !job) throw Error('找不到任务');
    if (msg.action === 'run') return {event:await run(name,'手动')};
    if (msg.action !== 'save') throw Error('未知操作');
    return serial(edits,name,async()=>{
      const cfg = await job.read();
      const enabled = msg.enabled ?? cfg.enabled;
      const minutes = msg.minutes ?? cfg.minutes;
      if (typeof enabled !== 'boolean' || (job.options && !job.options.includes(minutes))) throw Error('无效的任务周期');
      await job.save({...cfg,enabled,minutes,reminders:msg.reminders ?? cfg.reminders,hour:msg.hour ?? cfg.hour});
      await schedule(name);
      return {};
    });
  }
  chrome.alarms?.onAlarm?.addListener(alarm=>{
    if (globalNames.includes(alarm.name) && jobs.has(alarm.name)) fire(alarm.name);
  });
  return {add,settings,periodic,schedule,fire,store,factories,handle,message};
})();

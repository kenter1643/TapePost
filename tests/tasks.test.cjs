const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');

function worker(local={tpAccounts:{alice:true,bob:true},tpActive:'alice'},alarms=new Map(),sync={}) {
  const listeners=[],ticks=[],noop=()=>{};
  const storage=data=>({
    get(keys,cb) {
      const result=structuredClone(Object.fromEntries([].concat(keys).map(k=>[k,data[k]])));
      return cb ? cb(result) : Promise.resolve(result);
    },
    set(patch,cb) {Object.assign(data,structuredClone(patch));cb?.();return Promise.resolve();}
  });
  const chrome={
    runtime:{getURL:p=>'chrome-extension://test/'+p,onMessage:{addListener:f=>listeners.push(f)},
      onStartup:{addListener:noop},onInstalled:{addListener:noop}},
    storage:{local:storage(local),sync:storage(sync)},
    alarms:{onAlarm:{addListener:f=>ticks.push(f)},get:async k=>alarms.get(k),
      create:async (k,o)=>alarms.set(k,{...o,scheduledTime:o.when||Date.now()+60000}),
      clear:async k=>alarms.delete(k)},
    tabs:{query:async()=>[]},notifications:{create:async()=>{},onClicked:{addListener:noop}}
  };
  const price={...require('../price.js'),fetchSnapshot:async()=>({items:{bem:{value:12}},errors:[]}),evaluateAlerts:()=>({alerts:[],state:{}})};
  const ctx=vm.createContext({chrome,console,setTimeout,clearTimeout,installRefererRules:async()=>{},purgeTmp:async()=>{},fetch:noop,TapePrice:price,Vote:require('../vote.js'),
    Wallet:{},TapeOutAPI:{},BemQuotes:{},GrowthCore:require('../growth-core.js'),HotCore:require('../hot-core.js')});
  for(const id of ['core/creator','background/local-store','background/tasks','background/router','background/price','background/wallet-vote',
      'background/creator','background/growth','background/hot']){
    vm.runInContext(fs.readFileSync('src/'+id+'.js','utf8'),ctx,{filename:id});
  }
  const call=(action,id,extra={})=>new Promise(resolve=>{
    listeners.forEach(fn=>fn({type:'TP_TASKS',action,id,...extra},{url:chrome.runtime.getURL('tasks.html')},resolve));
  });
  const list=async owner=>{
    const r=await call('list',null,{owner});
    assert.ok(r.ok,r.error);
    return Object.fromEntries(r.tasks.map(t=>[t.id,t]));
  };
  return {call,list,alarms,local,sync,price,chrome,ctx,listeners,ticks};
}
const hot='tapeHotScan',price='tapePricePoll',growth='tapeGrowthDailyCheck',at='tapeGrowthReminderAt',vote='bemVoteDailyCheck';
const settle=()=>new Promise(resolve=>setImmediate(resolve));
test('五项调度、原设置保留、重启不重置时间、暂停可单次执行',async()=>{
  const w=worker();w.sync.priceSettings={notify:false,pollMinutes:5};
  await w.list();await settle();
  const initial=await w.list();
  assert.deepEqual(Object.keys(initial),[price,vote,hot,growth,at]);
  for(const row of Object.values(initial)) { assert.ok(row.next,row.id);assert.ok(!row.error,row.error); }
  await w.call('save',price,{minutes:15,enabled:false});
  assert.equal(w.sync.priceSettings.notify,false);
  assert.equal(w.sync.priceSettings.pollMinutes,15);
  assert.ok(!w.alarms.has(price));
  w.ticks.forEach(fn=>fn({name:price}));await settle();
  assert.equal((await w.list())[price].events.length,0);
  assert.equal((await w.call('run',price)).event.status,'ok');
  assert.ok(!w.alarms.has(price));
  const old=w.alarms.get('tp:alice:'+hot);
  const next=worker(w.local,w.alarms,w.sync);
  await next.list();await settle();
  assert.equal((await next.list())[price].events.length,1);
  assert.ok(!next.alarms.has(price));
  assert.equal(w.alarms.get('tp:alice:'+hot),old);
  await next.call('save',price,{enabled:true});
  assert.equal(w.alarms.get(price).periodInMinutes,15);
});
test('账号任务独立，雷达没有标签时跳过，定点时间和打卡小时可调整',async()=>{
  const w=worker();await w.list();
  assert.ok((await w.call('save',hot,{enabled:false,minutes:60})).ok);
  assert.equal((await w.call('run',hot)).event.status,'skip');
  assert.equal((await w.list('bob'))[hot].events.length,0);
  assert.equal((await w.list())[hot].enabled,false);
  assert.equal((await w.list('bob'))[hot].enabled,true);
  assert.ok((await w.call('save',at,{reminders:[{time:'16:30',pct:80}]})).ok);
  assert.equal((await w.list())[at].reminders[0].pct,80);
  assert.equal((await w.call('save',at,{reminders:[{time:'30:30',pct:80}]})).ok,false);
  await w.call('save',growth,{enabled:false});
  assert.ok(w.alarms.has('tp:alice:'+at));
  await w.call('save',at,{enabled:false});
  assert.ok(!w.alarms.has('tp:alice:'+at));
  await w.call('save',vote,{enabled:false,hour:19,minutes:15});
  assert.equal((await w.list('bob'))[vote].hour,19);
  assert.ok(!w.alarms.has(vote));
  for(const id of [growth,at,vote]) assert.equal((await w.call('run',id)).event.status,'ok');
});
test('任务异常、并发去重、日志上限和来源限制',async()=>{
  const w=worker();await w.list();
  let calls=0;
  w.price.fetchSnapshot=async()=>{calls++;return {items:{bem:{stale:true}}};};
  const both=await Promise.all([w.call('run',price),w.call('run',price)]);
  assert.equal(calls,1);
  assert.equal(both[0].event.status,'error');
  for(let i=0;i<51;i++) await w.call('run',hot);
  assert.equal((await w.list())[hot].events.length,50);
  assert.equal((await w.call('save',growth,{minutes:2})).ok,false);
  assert.equal((await w.call('run',hot,{owner:'mallory'})).ok,false);
  assert.equal(w.listeners[0]({type:'TP_TASKS',action:'run',id:hot},{url:'https://x.com/'}),false);
});
test('定时触发可追踪，意外退出的任务会标记异常',async()=>{
  const w=worker();
  await w.list();
  w.ticks.forEach(fn=>fn({name:'tp:alice:'+hot}));
  await settle();
  const r=await w.list();
  assert.equal(r[hot].events[0].source,'定时');
  assert.equal(r[hot].events[0].status,'skip');
  w.local['tpTaskLog:'+growth]=[{runId:'stopped',status:'busy',at:Date.now()}];
  assert.equal((await w.list(''))[growth].events[0].status,'error');
  w.chrome.alarms.create=async()=>{throw Error('无法注册闹钟')};
  assert.equal((await w.call('save',price,{minutes:30})).ok,false);
  assert.match((await w.list())[price].error,/无法注册/);
});
test('雷达跳过非本账号，旧标签无接收器时按账号恢复，实际合并公开帖子',async()=>{
  const w=worker();await w.list();
  const calls=[];
  w.chrome.tabs.query=async()=>Array.from({length:5},(_,id)=>({id}));
  w.chrome.tabs.sendMessage=(id,msg,cb)=>cb(undefined);
  const frames=new Map();
  w.chrome.scripting={executeScript:async({target,files,func,args})=>{
    const id=target.tabId;
    if(files) {
      calls.push(id);
      const page=vm.createContext({location:{hostname:'x.com'},document:{
        querySelectorAll(selector) {
          if(selector.includes('AppTabBar_Profile_Link')) return [{getAttribute:()=>id===4?'/alice':'/bob'}];
          if(id!==4) throw Error('错误读取其他账号');
          if(selector.includes('article')) return [{
            querySelectorAll:q=>q.includes('/status/')?[{getAttribute:()=>'/author/status/123456789'}]:[],
            querySelector:q=>q.includes('tweetText')?{innerText:'本地只读扫描测试内容'}:null
          }];
          return [];
        }
      }});
      for(const f of files) vm.runInContext(fs.readFileSync(f,'utf8'),page);
      frames.set(id,page);
      return [];
    }
    return [{result:vm.runInContext('('+func.toString()+')('+JSON.stringify(args[0])+')',frames.get(id))}];
  }};
  const r=await w.call('run',hot);
  assert.equal(r.event.status,'ok',r.event.text);
  assert.deepEqual(calls,[0,1,2,3,4]);
  assert.match(r.event.text,/恢复只读扫描/);
  assert.ok(w.local['tp:alice:tapeHotStateV1'].items['123456789']);
  const at=w.local['tp:alice:tapeHotStateV1'].lastScanAt;
  w.chrome.tabs.query=async()=>[{id:0}];
  const skip=await w.call('run',hot);
  assert.equal(skip.event.status,'skip');
  assert.equal(w.local['tp:alice:tapeHotStateV1'].lastScanAt,at);
  w.chrome.tabs.sendMessage=(id,msg,cb)=>cb({ok:true,scanned:2});
  const normal=await w.call('run',hot);
  assert.match(normal.event.text,/2 条帖子/);
  assert.equal(calls.length,6);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const keys = require('../src/core/creator');

test('只从当前账号导航识别用户，排除歧义、私信、编辑器和他人主页', () => {
  const nav = (...hrefs) => ({querySelectorAll:()=>hrefs.map(href=>({getAttribute:()=>href}))});
  assert.equal(keys.detect(nav('/ALIce')),'alice');
  assert.equal(keys.detect(nav('/alice','/bob')),'');
  assert.equal(keys.detect(nav('/i/user/123')),'');
  assert.equal(keys.detect(nav('/home')),'');
  for (const route of ['/messages','/compose/post','/i/grok','/other','/alice/status/123']) assert.equal(keys.visible(route,'alice'),false);
  for (const route of ['/home','/Alice','/notifications','/explore']) assert.equal(keys.visible(route,'alice'),true);
  assert.throws(()=>keys.panel('https://example.org','a'));
  assert.throws(()=>keys.prefix('a:b'));
});

function sandbox() {
  const handlers=[], alarms=[], events=[], data={};
  const addListener = () => {};
  const chrome={
    runtime:{onMessage:{addListener:fn=>handlers.push(fn)},onStartup:{addListener},onInstalled:{addListener}},
    alarms:{onAlarm:{addListener:fn=>events.push(fn)},create:name=>alarms.push(name),clear:()=>{}},
    storage:{local:{
      get(keys,cb){setImmediate(()=>cb(Object.fromEntries(keys.map(k=>[k,structuredClone(data[k])]))));},
      set(obj,cb){setImmediate(()=>{Object.assign(data,structuredClone(obj));cb();});},
      remove(keys,cb){for(const k of keys)delete data[k];cb();}
    }}
  };
  const ctx=vm.createContext({chrome, console, GrowthCore:require('../growth-core.js'), HotCore:require('../hot-core.js'),
    getGrokConfig:async()=>({}),guardedResponse:f=>f});
  for(const name of ['core/creator','background/local-store','background/tasks','background/creator','background/growth','background/hot']){
    vm.runInContext(fs.readFileSync('src/'+name+'.js','utf8'),ctx,{filename:name});
  }
  function call(account,type,extra={},url='chrome-extension://test/growth.html') {
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error(type+' timeout')),3000);
      handlers.forEach(fn=>fn({account,type,...extra},{url},r=>{clearTimeout(timer);resolve(r);}));
    });
  }
  return {data,alarms,call,ctx};
}
test('双账号并发发帖、日志清理、闹钟和未分配记录相互独立',async()=>{
  const {data,alarms,call,ctx}=sandbox();
  await Promise.all(['alice','bob'].map(a=>ctx.registerCreator(a)));
  assert.deepEqual(Object.keys(data.tpAccounts).sort(),['alice','bob']);
  await Promise.all(['alice','bob','alice',''].map((a,i)=>call(a,'GROWTH_SENT',{kind:'comment',post:String(100+i),status:'ok',text:'post'+i})));
  assert.equal((await call('alice','GROWTH_STATE')).summary.comment,2);
  assert.equal((await call('bob','GROWTH_STATE')).summary.comment,1);
  assert.equal((await call('','GROWTH_STATE')).summary.comment,1);
  assert.equal((await call(undefined,'GROWTH_STATE',{},'https://x.com/home')).ok,false);
  assert.equal((await call('bad!','GROWTH_STATE')).ok,false);
  assert.equal((await call('bob','GROWTH_LOG')).entries[0].text,'post1');
  await call('alice','GROWTH_LOG_CLEAR');
  assert.equal((await call('alice','GROWTH_LOG')).entries.length,0);
  assert.equal((await call('bob','GROWTH_LOG')).entries.length,1);
  assert.ok(alarms.includes('tp:bob:tapeGrowthDailyCheck'));
  assert.ok(alarms.includes('tp:alice:tapeGrowthDailyCheck'));
});
test('热点收录、清空、配置与闹钟按账号隔离',async()=>{
  const {call,data,alarms}=sandbox();
  const item={id:'123456789',author:'user',text:'AI 测试内容，今天发布了新的模型和数据',views:20000,likes:400,createdAt:Date.now()-3600000};
  await call('alice','HOT_INGEST',{items:[item]});
  await call('bob','HOT_CLEAR');
  assert.equal((await call('bob','HOT_STATE')).summary.total,0);
  assert.equal((await call('alice','HOT_STATE')).summary.total,1);
  assert.equal(data.tapeHotStateV1,undefined);
  assert.ok(alarms.includes('tp:alice:tapeHotScan'));
  assert.ok(alarms.includes('tp:bob:tapeHotScan'));
});

test('两个独立面板只读写各自名单、日程和账号消息，旧分区保持可读',()=>{
  const data={followData:{me:'old'}}, listeners=[], messages=[];
  function open(account){
    const ctx=vm.createContext({
      URLSearchParams, location:{protocol:'chrome-extension:',pathname:'/follow.html',search:'?account='+account},
      document:{createElement:()=>({style:{},append(){}}),body:{prepend(){}}},
      chrome:{storage:{local:{
        get:(ks,cb)=>cb(Object.fromEntries(ks.map(k=>[k,data[k]]))),
        set:(obj,cb)=>{Object.assign(data,obj); for(const f of listeners)f(obj,'local');cb();}
      },onChanged:{addListener:f=>listeners.push(f)}},
      runtime:{sendMessage:(m,cb)=>{messages.push(m);cb({ok:true});}}}
    });
    for(const f of ['core/creator','creator/session'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx);
    vm.runInContext('TapeCreator.bind(s => globalThis.api=s.api)',ctx);
    return ctx.api;
  }
  const a=open('alice'),b=open('bob'),old=open('');
  let changes=0;
  a.storage.onChanged.addListener(()=>changes++);
  b.storage.local.set({followData:{me:'bob'},followTask:{id:1}});
  assert.equal(changes,0);
  a.storage.local.set({followData:{me:'alice'}});
  assert.equal(changes,1);
  for(const [api,owner] of [[a,'alice'],[b,'bob'],[old,'old']]){
    api.storage.local.get(['followData','followTask'], r=>{
      assert.equal(r.followData.me,owner);
      assert.equal(r.followTask?.id,owner==='bob'?1:undefined);
    });
  }
  a.runtime.sendMessage({type:'HOT_STATE',account:'bob'});
  assert.equal(messages[0].account,'alice');
});

test('发送日志的 IndexedDB 库名随账号隔离，并保留旧库名',()=>{
  const growth=require('../growth-core.js');
  const db = owner => growth.createLogDB({}, {}, keys.prefix(owner)).name;
  assert.equal(db(''),'tapepost-growth');
  assert.notEqual(db('alice'),db('bob'));
  assert.notEqual(db('alice'),db(''));
});

test('1.5.62：扩展重载后上下文失效，creator 同步抛错被吞掉且不再重试',()=>{
  let sends=0,observerCb=null,capturedApi=null;
  const timers=[];
  const chrome={
    runtime:{sendMessage(){sends++;throw new Error('Extension context invalidated.');},onMessage:{addListener(){}}},
    storage:{onChanged:{addListener(){},removeListener(){}}}
  };
  const document={hidden:false,querySelectorAll:()=>[{getAttribute:()=>'/alice'}],addEventListener(){}};
  const ctx=vm.createContext({chrome,document,URLSearchParams,
    location:{protocol:'https:',pathname:'/home',search:''},window:{addEventListener(){}},
    MutationObserver:class{constructor(cb){observerCb=cb;}observe(){}},
    setTimeout(fn){timers.push(fn);return timers.length;},clearTimeout(){}});
  for(const f of ['core/creator','creator/session'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx);
  vm.runInContext('TapeCreator.bind(s => { globalThis.api = s.api; })',ctx);
  assert.equal(sends,0);
  const runTimers=()=>{while(timers.length)timers.shift()();};
  assert.doesNotThrow(runTimers);            // 180ms 后识别到账号并 remember()
  assert.equal(sends,1);
  capturedApi=ctx.api;
  assert.ok(capturedApi);
  assert.doesNotThrow(()=>{capturedApi.runtime.sendMessage({type:'X'},()=>{});capturedApi.runtime.getManifest();capturedApi.storage.local.get(['a'],()=>{});capturedApi.storage.local.set({a:1});});
  assert.equal(sends,1);                     // 失效后不再调用 chrome.*
  observerCb();                              // 页面继续变更触发 sync
  assert.doesNotThrow(runTimers);
  assert.equal(sends,1);
});

test('1.5.62：面板页上下文失效时 TapeCreator 适配器静默失败',()=>{
  let calls=0;
  const boom=()=>{calls++;throw new Error('Extension context invalidated.');};
  const chrome={
    runtime:{sendMessage:boom,onMessage:{addListener:boom,removeListener(){}},getURL:boom,getManifest:boom,id:undefined,lastError:undefined},
    storage:{local:{get:boom,set:boom},onChanged:{addListener:boom,removeListener(){}}}
  };
  const el=()=>({style:{},append(){}});
  const ctx=vm.createContext({URLSearchParams,location:{protocol:'chrome-extension:',pathname:'/growth.html',search:'?account=alice'},
    document:{createElement:el,body:{prepend(){}}},chrome});
  for(const f of ['core/creator','creator/session'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx);
  vm.runInContext('TapeCreator.bind(s => { globalThis.api = s.api; })',ctx);
  const api=ctx.api;
  assert.ok(api);
  assert.doesNotThrow(()=>{
    api.runtime.sendMessage({type:'X'},()=>{});
    api.runtime.getManifest();api.runtime.getURL('growth.html');api.runtime.id;
    api.storage.local.get(['a'],()=>{});api.storage.local.set({a:1});api.tabs.create({},()=>{});
  });
  assert.equal(calls,1);                     // 第一次同步抛错后被识别为失效，后续调用直接跳过
});

test('1.5.65：工厂启动时抛上下文失效错误会标记失效且不再上报；全局拦截失效的 error / unhandledrejection',()=>{
  let sends=0;
  const timers=[], winHandlers={};
  const chrome={
    runtime:{sendMessage(){sends++;throw new Error('Extension context invalidated.');},onMessage:{addListener(){}},getManifest(){return{version:'1.5.65'};},getURL:u=>u,id:'x',lastError:undefined},
    storage:{local:{get(){},set(){}},sync:{get(){}},onChanged:{addListener(){},removeListener(){}}}
  };
  const document={hidden:false,querySelectorAll:()=>[{getAttribute:()=>'/alice'}],addEventListener(){}};
  const window={addEventListener(type,fn){(winHandlers[type]=winHandlers[type]||[]).push(fn);}};
  const ctx=vm.createContext({chrome,document,URLSearchParams,
    location:{protocol:'https:',pathname:'/home',search:''},window,
    MutationObserver:class{constructor(cb){this.cb=cb;}observe(){}},
    setTimeout(fn){timers.push(fn);return timers.length;},clearTimeout(){}});
  for(const f of ['core/creator','creator/session'])vm.runInContext(fs.readFileSync('src/'+f+'.js','utf8'),ctx);
  vm.runInContext("TapeCreator.bind(() => { throw new Error('Extension context invalidated.'); })",ctx);
  while(timers.length) timers.shift()();
  assert.equal(sends,0);                      // 工厂报失效后直接 dead，remember 不再发消息
  assert.equal((winHandlers.error||[]).length,1);
  assert.equal((winHandlers.unhandledrejection||[]).length,1);
  let prevented=0;
  winHandlers.error[0]({error:new Error('Extension context invalidated.'),preventDefault(){prevented++;},stopImmediatePropagation(){}});
  winHandlers.unhandledrejection[0]({reason:new Error('Extension context invalidated.'),preventDefault(){prevented++;}});
  let other=0;
  winHandlers.error[0]({error:new Error('Other bug'),preventDefault(){other++;},stopImmediatePropagation(){}});
  assert.equal(prevented,2);
  assert.equal(other,0);                      // 非失效错误不拦截
});

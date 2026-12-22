'use strict';
const $ = id => document.getElementById(id);
const meta = {
  tapePricePoll:['行情监控','按周期获取行情并检查价格阈值。暂停后仍可手动刷新。'],
  bemVoteDailyCheck:['BEM 打卡提醒','到达设定小时后，首次检查到当天未打卡时提醒一次。'],
  tapeHotScan:['爆款雷达','扫描已打开的 X 页面。暂停也会停止被动收录，手动扫描允许 30 秒补采。'],
  tapeGrowthDailyCheck:['增长检查','检查进度、补查提醒并维护发送日志。暂停不影响单独设置的定点提醒。'],
  tapeGrowthReminderAt:['增长定点提醒','设置每天各时段的目标完成比例。关闭后也会停止进度提醒。手动检查仍遵守提醒条件。']
};
const labels = {ok:'成功',error:'异常',warn:'警告',skip:'跳过',busy:'运行中',idle:'暂无记录'};
const date = new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const time = t => t ? date.format(t) : '—';
const interval = m => m>=60 ? m/60+' 小时' : m+' 分钟';
let owner, tasks=[], editing, timer, version=0;
const pending = new Set();
function el(tag,text,cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function toast(text) {
  clearTimeout(timer);
  $('toast').textContent = text;
  $('toast').hidden = false;
  timer = setTimeout(()=>$('toast').hidden=true,4500);
}
async function request(action,extra={}) {
  const r = await chrome.runtime.sendMessage({type:'TP_TASKS',action,owner,...extra});
  if (!r?.ok) throw Error(r?.error || '后台未响应，请重新打开任务中心');
  return r;
}
function renderHistory() {
  const filter = $('filter').value, status = $('status').value;
  const rows = tasks.filter(t=>!filter || t.id===filter)
    .flatMap(t=>t.events.map(e=>({...e,name:meta[t.id][0]})))
    .filter(e=>!status || (status==='bad' ? ['error','warn'].includes(e.status) : status===e.status))
    .sort((a,b)=>b.at-a.at);
  $('history').replaceChildren(...rows.map(e=>{
    const row=el('div',null,'entry');
    row.append(el('time',time(e.at)),el('strong',e.name),el('span',e.source),
      el('span',labels[e.status],e.status),el('span',e.text),el('span',e.ms==null?'—':e.ms+' ms'));
    return row;
  }));
  if (!rows.length) $('history').append(el('p',filter||status?'没有匹配的运行记录':'暂无记录，执行一次任务后会显示结果。','empty'));
}
function render() {
  const count = fn => tasks.filter(fn).length;
  const values = [['任务总数',tasks.length],['自动执行',count(t=>t.enabled)],['已暂停',count(t=>t.enabled===false)],
    ['异常与警告',count(t=>t.error || ['error','warn'].includes(t.events[0]?.status))]];
  $('summary').replaceChildren(...values.map(([name,n])=>{
    const box=el('div',name,'metric');box.append(el('b',n));return box;
  }));
  $('jobs').replaceChildren(...tasks.map(t=>{
    const name=meta[t.id][0], last=t.events[0], row=el('tr');
    function cell(value) { const c=el('td',value);row.append(c);return c; }
    const busy=t.running || pending.has(t.id);
    const disabled=busy || t.enabled==null;
    const scope=['tapePricePoll','bemVoteDailyCheck'].includes(t.id)?'全局':owner?'@'+owner:'本机未分配';
    cell(name).append(el('small',scope));
    const toggle=el('button');toggle.setAttribute('role','switch');
    toggle.setAttribute('aria-label',name+'自动执行');
    toggle.setAttribute('aria-checked',String(!!t.enabled));toggle.disabled=disabled;
    toggle.onclick=()=>change(t,'save',{enabled:!t.enabled});
    cell().append(toggle);
    const schedule=cell(t.minutes?'每 '+interval(t.minutes):t.reminders?'每天 '+t.reminders.length+' 次':'—');
    if (t.reminders) schedule.append(el('small',t.reminders.map(r=>r.time+' · '+r.pct+'%').join(' / ')));
    if (t.hour!=null) schedule.append(el('small',t.hour+':00 起检查'));
    const state=busy?'busy':t.error?'error':last?.status||'idle';
    cell().append(el('strong',labels[state],state),el('small',t.error||time(last?.at)));
    cell(t.enabled===false?'已暂停':time(t.next));
    const setup=el('button','设置'),run=el('button',busy?'处理中…':'执行一次','primary');
    setup.disabled=run.disabled=disabled;
    setup.onclick=()=>edit(t);run.onclick=()=>change(t,'run');
    cell().append(setup,run);
    return row;
  }));
  $('account').disabled=pending.size>0;
  renderHistory();
}
async function load() {
  const ticket=++version;
  try {
    const r=await request('list');
    if (version!==ticket) return;
    tasks=r.tasks;owner=r.owner;
    const select=$('account');
    if ([...select.options].map(o=>o.value).join('|')!==['',...r.accounts].join('|') || !select.length) {
      select.replaceChildren(new Option('本机未分配',''),...r.accounts.map(a=>new Option('@'+a,a)));
    }
    select.value=owner;
    $('stamp').textContent='更新于 '+time(Date.now());
    render();
  } catch(e) {
    if (ticket!==version) return;
    $('stamp').textContent='读取失败 · '+e.message;
    tasks=[];render();
  }
}
async function change(t,action,extra={}) {
  if (pending.has(t.id)) return;
  pending.add(t.id);render();
  try {
    const r=await request(action,{id:t.id,...extra});
    if (editing===t) $('editor').close();
    toast(meta[t.id][0]+' · '+(r.event?.text||'设置已保存'));
  } catch(e) {
    if (editing===t) $('validation').textContent=e.message;
    else toast(e.message);
  } finally {pending.delete(t.id);await load();}
}
function edit(t) {
  editing=t;
  $('title').textContent=meta[t.id][0];
  $('desc').textContent=meta[t.id][1];
  $('validation').textContent='';
  const fields=$('fields');fields.replaceChildren();
  function select(label,id,options,format,value) {
    const l=el('label',label+' '),s=el('select');s.id=id;
    options.forEach(v=>s.add(new Option(format(v),v)));
    s.value=value;l.append(s);fields.append(l);
  }
  if (t.options) select('执行周期','minutes',t.options,interval,t.minutes);
  if (t.hour!=null) select('提醒时间（北京）','hour',Array.from({length:24},(_,i)=>i),v=>v+':00',t.hour);
  if (t.reminders) {
    const label=el('label','每日时间和目标百分比（北京，最多 8 组）');
    const input=el('input');input.id='times';input.required=true;input.placeholder='12:00 30%, 18:00 70%, 21:00 100%';
    input.value=t.reminders.map(r=>r.time+' '+r.pct+'%').join(', ');
    label.append(input,el('small','示例：12:00 30%, 18:00 70%, 21:00 100%'));fields.append(label);
  }
  $('editor').showModal();
}
$('settings').onsubmit=async e=>{
  e.preventDefault();
  const patch={};
  if ($('minutes')) patch.minutes=Number($('minutes').value);
  if ($('hour')) patch.hour=Number($('hour').value);
  if ($('times')) {
    patch.reminders=$('times').value.split(/[,，]/).map(item=>{
      const m=item.trim().match(/^([01]\d|2[0-3]):([0-5]\d)\s+(\d{1,3})%?$/);
      return m && {time:m[1]+':'+m[2],pct:Number(m[3])};
    });
    if (patch.reminders.includes(null)) {
      $('validation').textContent='请按示例输入时间、空格和目标百分比，多组用逗号分隔。';return;
    }
  }
  $('save').disabled=true;
  await change(editing,'save',patch);
  $('save').disabled=false;
};
$('editor').onclose=()=>{editing=null;};
$('cancel').onclick=()=>$('editor').close();
for (const [id,[name]] of Object.entries(meta)) $('filter').add(new Option(name,id));
$('filter').onchange=$('status').onchange=renderHistory;
$('account').onchange=()=>{owner=$('account').value;tasks=[];render();load();};
$('refresh').onclick=load;
document.addEventListener('visibilitychange',()=>{if(!document.hidden)load();});
let update;
chrome.storage.onChanged.addListener((changes,area)=>{
  if (area==='sync' || Object.keys(changes).some(k=>k.startsWith('tpTask') || k==='tpAccounts')) {
    clearTimeout(update);update=setTimeout(load,300);
  }
});
load();

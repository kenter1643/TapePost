// One queue, log database and alarm set per account, even with concurrent X tabs.
function creatorRegistry(build, alarmNames, page, notificationPrefix) {
  const instances = new Map();
  function get(owner) {
    if (!instances.has(owner)) instances.set(owner, build(owner, CreatorKeys.prefix(owner)));
    return instances.get(owner);
  }
  TapeTasks.factories.set(page,get);
  async function resolve(msg, sender) {
    if (msg.account === undefined && !/^https?:/.test(sender?.url || '')) {
      const last = await readLocal(['tpActive']);
      return get(CreatorKeys.handle(last.tpActive));
    }
    const owner = CreatorKeys.handle(msg.account);
    if (!owner && (msg.account || /^https?:/.test(sender?.url || ''))) throw Error('请先在 X 确认当前账号');
    return get(owner);
  }
  chrome.alarms?.onAlarm?.addListener(alarm => {
    const match = /^(?:tp:(\w+):)?(\w+)$/.exec(alarm.name);
    if (match && alarmNames.includes(match[2])) {
      get(match[1] || '');
      TapeTasks.fire(alarm.name);
    }
  });
  chrome.notifications?.onClicked?.addListener(id => {
    const match = /^(?:tp:(\w+):)?(.+)$/.exec(id);
    if (!match || !match[2].startsWith(notificationPrefix)) return;
    chrome.tabs.create({url:chrome.runtime.getURL(CreatorKeys.panel(page, match[1])),active:true});
    chrome.notifications.clear(id);
  });
  async function restore() {
    const states = await readLocal(['tpAccounts']);
    for (const owner of Object.keys(states.tpAccounts || {})) {
      if (CreatorKeys.handle(owner) === owner) get(owner);
    }
  }
  chrome.runtime.onInstalled?.addListener(restore);
  chrome.runtime.onStartup?.addListener(restore);
  get(''); // Keep original alarms and access to pre-upgrade records.
  return resolve;
}

let registration = Promise.resolve();
function registerCreator(name) {
  const owner = CreatorKeys.handle(name);
  if (!owner) return Promise.resolve({ok:false});
  registration = registration.catch(() => {}).then(async () => {
    const data = await readLocal(['tpAccounts']);
    const accounts = {...data.tpAccounts, [owner]:true};
    return {ok:await writeLocal({tpActive:owner,tpAccounts:accounts})};
  });
  return registration;
}

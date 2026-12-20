// Account-bound adapters keep storage, callbacks and outstanding actions on one identity.
const TapeCreator = (() => {
  const panel = location.protocol === 'chrome-extension:';
  const factories = [];
  let session, owner = '', pending, candidate = '', active = '';
  /* 1.5.62：扩展被重新加载 / 更新后，旧页面里的内容脚本会拿到
   * "Extension context invalidated."：chrome.runtime.sendMessage、storage 等
   * 会同步抛错（旧版只在 .catch() 里兜底，抓不到同步异常，chrome://extensions
   * 的错误面板就会出现 Uncaught Error: Extension context invalidated）。
   * 这里在调用点统一 try/catch，并记下上下文已失效：之后直接跳过 chrome.*
   * 调用，不再反复抛错；页面刷新后新内容脚本会重新建立连接。 */
  let dead = false;
  function noteStale(error) {
    const message = String((error && error.message) || error || '');
    if (/Extension context invalidated|Extension context was invalidated|extension context is invalid/i.test(message)) dead = true;
  }
  function safe(fn, fallback) {
    if (dead) return fallback;
    try { return fn(); } catch (error) { noteStale(error); return fallback; }
  }
  /* 1.5.65：兜底拦截——即使还有个别异步回调 / Promise 拒绝在扩展重载后抛出
   * "Extension context invalidated"，也在本页吞掉并标记 dead，不让它冒到
   * chrome://extensions 的错误面板；只拦这一种失效错误，其它错误照常暴露。 */
  if (!panel && typeof window !== 'undefined' && window.addEventListener) {
    const staleText = (v) => /Extension context invalidated|Extension context was invalidated|extension context is invalid/i.test(String((v && (v.message || (v.reason && v.reason.message))) || v || ''));
    window.addEventListener('error', (ev) => {
      if (!staleText(ev && (ev.error || ev.message))) return;
      dead = true;
      try { ev.preventDefault(); } catch (e) {}
      try { ev.stopImmediatePropagation(); } catch (e) {}
    }, true);
    window.addEventListener('unhandledrejection', (ev) => {
      if (!staleText(ev && ev.reason)) return;
      dead = true;
      try { ev.preventDefault(); } catch (e) {}
    }, true);
  }
  function makeSession(account) {
    const prefix = CreatorKeys.prefix(account);
    const cleanup = new Set();
    const live = () => !closed && (panel || CreatorKeys.detect(document) === account);
    let closed = false;
    function dispose(fn) { if (closed) fn(); else cleanup.add(fn); }
    function close() {
      closed = true;
      for (const fn of cleanup) { try { fn(); } catch {} }
      cleanup.clear();
    }
    function on(target, type, fn, options) {
      const listener = (...args) => { if (!closed) fn(...args); };
      target.addEventListener(type, listener, options);
      dispose(() => target.removeEventListener(type, listener, options));
    }
    function listen(event, fn) {
      if (!event || dead) return;
      try {
        event.addListener(fn);
        dispose(() => { try { event.removeListener(fn); } catch (e) {} });
      } catch (error) { noteStale(error); }
    }
    function interval(fn, delay) {
      const id = setInterval(() => { if (!closed) fn(); }, delay);
      dispose(() => clearInterval(id));
      return id;
    }
    function mapKeys(obj, add) {
      const values = {};
      for (const [key, value] of Object.entries(obj)) {
        if (add) values[prefix + key] = value;
        else if (key.startsWith(prefix) && (prefix || !key.startsWith('tp:'))) values[key.slice(prefix.length)] = value;
      }
      return values;
    }
    const scoped = {
      runtime: {
        get id() { return safe(() => chrome.runtime.id, ''); },
        get lastError() { return safe(() => chrome.runtime.lastError, undefined); },
        getManifest: () => safe(() => chrome.runtime.getManifest(), {version: ''}) || {version: ''},
        getURL: path => safe(() => chrome.runtime.getURL(/^(growth|follow|hot)\.html$/.test(path) ? path+'?account='+account : path), ''),
        sendMessage(msg, done) {
          if (!live()) return;
          return safe(() => chrome.runtime.sendMessage({...msg, account}, result => {
            safe(() => { void chrome.runtime.lastError; });
            if (live() && done) done(result);
          }));
        },
        onMessage: {addListener(fn) {
          listen(safe(() => chrome.runtime.onMessage), (msg, sender, reply) => {
            if (msg.account !== account || !live()) return false;
            try { return fn(msg, sender, reply); } catch (error) { noteStale(error); return false; }
          });
        }}
      },
      tabs: panel ? {
        create: (opts, cb) => safe(() => chrome.tabs.create(opts, t => { safe(() => { void chrome.runtime.lastError; }); cb?.(t); })),
        query: (opts, cb) => safe(() => chrome.tabs.query(opts, t => { safe(() => { void chrome.runtime.lastError; }); cb(t); })),
        sendMessage: (id, msg, cb) => safe(() => chrome.tabs.sendMessage(id, {...msg, account}, r => { safe(() => { void chrome.runtime.lastError; }); cb(r); }))
      } : undefined,
      storage: {
        local: {
          get(keys, cb) {
            if (!live()) return;
            safe(() => chrome.storage.local.get([].concat(keys).map(k => prefix+k), values => {
              safe(() => { void chrome.runtime.lastError; });
              if (live()) cb(mapKeys(values || {}, false));
            }));
          },
          set(values, cb) {
            if (!live()) return;
            safe(() => chrome.storage.local.set(mapKeys(values, true), () => {
              safe(() => { void chrome.runtime.lastError; });
              if (live() && cb) cb();
            }));
          }
        },
        onChanged: {addListener(fn) {
          listen(safe(() => chrome.storage.onChanged), (changes, area) => {
            if (area !== 'local' || closed) return;
            const local = mapKeys(changes, false);
            if (Object.keys(local).length && live()) fn(local, area);
          });
        }}
      }
    };
    return {account, prefix, live, on, dispose, close, interval, api:scoped};
  }
  function start(factory) {
    try { factory(session); } catch (error) {
      noteStale(error);
      if (dead) return;
      console.warn('TapePost', error.message);
    }
  }
  function bind(factory) {
    factories.push(factory);
    if (session) start(factory);
  }
  function activate(next) {
    if (dead || (session && owner === next)) return;
    session?.close();
    owner = next;
    session = panel || owner ? makeSession(owner) : null;
    if (session) factories.forEach(start);
  }
  function sync() {
    if (dead) return;
    const next = CreatorKeys.detect(document);
    if (candidate !== next) {
      candidate = next;
      activate('');
      active = '';
      clearTimeout(pending);
      if (next) pending = setTimeout(() => {
        if (dead) return;
        if (CreatorKeys.detect(document) === next) { activate(next); remember(); }
      }, 180);
    }
    remember();
  }
  function remember() {
    if (dead || !owner || document.hidden || active === owner) return;
    active = owner;
    try {
      const p = chrome.runtime.sendMessage({type:'CREATOR_ACTIVE',account:owner});
      if (p && typeof p.catch === 'function') p.catch(() => {active = '';});
    } catch (error) { noteStale(error); active = ''; }
  }
  if (panel) {
    const query = new URLSearchParams(location.search);
    const open = name => {
      const current = CreatorKeys.handle(name);
      const label = document.createElement('div');
      label.className = 'tp-account';
      label.textContent = current ? 'TapePost  ·  @'+current : 'TapePost  ·  升级前的本机记录（未分配账号）';
      const link = document.createElement('a');
      link.href = location.pathname + (current ? '?account=' : '');
      link.textContent = current ? '查看旧记录' : '返回最近使用的账号';
      link.style.marginLeft = '18px';
      label.append(link);
      document.body.prepend(label);
      activate(current);
    };
    if (query.has('account')) open(query.get('account'));
    else safe(() => chrome.storage.local.get('tpActive', r => { safe(() => { void chrome.runtime.lastError; }); open(r?.tpActive); }));
  } else {
    let queued = false;
    const observer = new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => {queued = false; sync();}, 100);
    });
    observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['href']});
    document.addEventListener('visibilitychange', () => {active=''; sync();});
    window.addEventListener('focus', () => {active=''; sync();});
    sync();
  }
  return {bind, current:() => session?.live() ? owner : '', panel};
})();

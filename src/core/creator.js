// The account comes only from X's own profile navigation, never the viewed profile.
const CreatorKeys = (() => {
  function handle(value) {
    const name = String(value || '').trim().replace(/^@/, '').toLowerCase();
    return /^[a-z0-9_]{1,15}$/.test(name) && !/^(home|i|explore|notifications|messages|compose|settings|search|intent|login|logout)$/.test(name) ? name : '';
  }
  function detect(doc) {
    const owners = new Set();
    // 1.5.57：X 2026 改版后左侧导航的 Profile 链接不一定保留旧 data-testid，
    // 同时认 aria-label="Profile" 的导航链接，并仍要求只能得到唯一账号。
    for (const link of doc.querySelectorAll('[data-testid="AppTabBar_Profile_Link"], nav a[aria-label="Profile"][href], header a[aria-label="Profile"][href], a[aria-label="Profile"][href]')) {
      const path = link.getAttribute('href') || '';
      const match = /^\/(\w+)\/?$/.exec(path);
      if (match && handle(match[1])) owners.add(handle(match[1]));
    }
    if (!owners.size) {
      // 兜底：左下角账号菜单按钮（文案 / aria-label 末尾带 @handle）
      const btn = doc.querySelector ? doc.querySelector('[data-testid="SideNav_AccountSwitcher_Button"], button[aria-label="Account menu"], [aria-label="Account menu"]') : null;
      const text = btn && (btn.textContent || btn.getAttribute('aria-label') || '');
      const found = new Set();
      for (const m of String(text || '').matchAll(/@([A-Za-z0-9_]{1,15})\b/g)) {
        const h = handle(m[1]);
        if (h) found.add(h);
      }
      if (found.size === 1) owners.add([...found][0]);
    }
    return owners.size === 1 ? [...owners][0] : '';
  }
  function prefix(owner) {
    if (!owner) return ''; // original, unassigned profile
    if (handle(owner) !== owner) throw Error('账号格式错误');
    return 'tp:' + owner + ':';
  }
  function visible(path, owner) {
    const p = path.replace(/\/$/, '').toLowerCase();
    return !!owner && (['/home','/explore','/notifications','/notifications/verified','/notifications/mentions','/search','/i/bookmarks','/i/account_analytics'].includes(p) || p === '/' + owner);
  }
  function panel(page, owner) {
    if (!['growth','follow','hot'].includes(page)) throw Error('无效面板');
    return page + '.html?account=' + handle(owner);
  }
  return {handle, detect, prefix, visible, panel};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = CreatorKeys;

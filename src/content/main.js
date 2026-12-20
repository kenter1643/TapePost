// ---------- 初始化 ----------
function init() {
  // 未适配的站点不注入任何按钮；已适配但在设置里被关掉也不注入
  if (!SITE) return;
  migrateGrokMode141();   // 一次性把老设置 grokMode="page" 升级为 auto（刷新页面即生效）
  injectStyle();
  loadSettings().then(() => {
    if (settings.enabledSites && settings.enabledSites[SITE.id] === false) return;
    if (typeof applyXEnhance === 'function') { try { applyXEnhance(); } catch (e) {} }
    scanAndInject();
    let timer = null;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(scanAndInject, 400);
    };
    const obs = new MutationObserver(debounced);
    obs.observe(document.body, { childList: true, subtree: true });
    // 滚动时立即校验卡片指纹：DOM 复用后按钮要跟着换到新内容上
    let scrollTimer = null;
    const onScroll = () => {
      clearTimeout(scrollTimer);
      scrollTimer = setTimeout(scanAndInject, 150);
    };
    try { window.addEventListener('scroll', onScroll, { passive: true }); } catch (e) {}
    // 微博首页常是内部 div 滚动（window 收不到 scroll），capture 才能捕获
    try { document.addEventListener('scroll', onScroll, { passive: true, capture: true }); } catch (e) {}
    /* 1.5.4：根层固定条用视口坐标定位，滚动 / 缩放时立即跟随（不进 debounce，
     * 否则 150ms 内会看到入口漂在旧位置）。只改 style，不写入卡片 DOM。 */
    try { window.addEventListener('scroll', updateVideoBars, { passive: true, capture: true }); } catch (e) {}
    try { document.addEventListener('scroll', updateVideoBars, { passive: true, capture: true }); } catch (e) {}
    try { window.addEventListener('resize', updateVideoBars, { passive: true }); } catch (e) {}
    setInterval(scanAndInject, 2500);
  }).catch(() => {});  // 1.5.35：初始化链不留未处理 rejection
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

/*
 * TapePost · 站内直连 Grok 的 ISOLATED ↔ MAIN 桥（只在 X 页面注入）
 * ---------------------------------------------------------------
 * MAIN world 的 grok-native.js 拿不到 chrome.runtime，这里负责：
 *   - 把后台的 GROK_NATIVE_PING / GROK_NATIVE_CALL 转成 window.postMessage；
 *   - 把 MAIN world 的结果回传给后台；
 *   - 加超时，避免扩展重载后旧标签的孤儿脚本把请求永久挂住。
 */
(function () {
  'use strict';
  if (window.__tapeGrokBridge) return;
  window.__tapeGrokBridge = true;

  var pending = Object.create(null);

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    var d = event.data;
    if (!d || d.__tape !== true || d.type !== 'TAPEGROK_NATIVE_RES') return;
    var p = pending[d.requestId];
    if (!p) return;
    delete pending[d.requestId];
    clearTimeout(p.timer);
    p.resolve(d);
  });

  function call(payload, timeoutMs) {
    return new Promise(function (resolve) {
      var id = 'tg-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      var timer = setTimeout(function () {
        delete pending[id];
        resolve({ ok: false, error: 'X 站内 Grok 没有响应（可能这个标签是扩展重载前的旧脚本）。请刷新 X 页面后重试。', timeout: true });
      }, timeoutMs);
      pending[id] = { resolve: resolve, timer: timer };
      try {
        window.postMessage(Object.assign({ type: 'TAPEGROK_NATIVE_REQ', requestId: id, __tape: true }, payload), '*');
      } catch (e) {
        delete pending[id];
        clearTimeout(timer);
        resolve({ ok: false, error: '页面内消息发送失败：' + (e && e.message || e) });
      }
    });
  }

  if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.onMessage) return;

  /* 1.5.29：与 background.js 的 guardedResponse 同款。这里的 call() 最长要等 90 秒，
   * 期间 service worker 可能因空闲被回收、弹窗/面板也可能被关掉，消息端口提前关闭。
   * 旧版直接 .then(sendResponse)：端口关闭时 sendResponse 抛错变成 Uncaught (in promise)，
   * 或留下 Unchecked runtime.lastError —— 都会记进 chrome://extensions 的错误面板。
   * 只做错误兜底，不改变任何响应内容、不吞业务错误。 */
  function guardedResponse(sendResponse) {
    var raw = sendResponse, done = false;
    return function (payload) {
      if (done) return;
      done = true;
      try { raw(payload); } catch (e) {}
      try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) {}
    };
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg) return false;
    var reply = guardedResponse(sendResponse);
    if (msg.type === 'GROK_NATIVE_PING') {
      call({ action: 'ping' }, 4000).then(reply, function () {});
      return true;
    }
    if (msg.type === 'GROK_NATIVE_CHECK') {
      call({ action: 'check' }, 25000).then(reply, function () {});
      return true;
    }
    if (msg.type === 'GROK_NATIVE_CALL') {
      // 1.5.15：候选条数随消息带到 MAIN world，站内直连也按用户设定生成
      call({ action: 'generate', prompt: msg.prompt || '', fast: msg.fast !== false, count: msg.count },
        msg.timeoutMs || 90000).then(reply, function () {});
      return true;
    }
    return false;
  });
})();

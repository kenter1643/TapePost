/*
 * content.js — 在微博网页注入「一键转发」按钮，提取正文/原图/视频/作者，
 * 协调文字清洗、去水印、复制剪贴板、下载备份、打开 X。
 */
'use strict';

/* 1.4.19：版本号不再只能靠把鼠标悬在按钮上看 title。
 * 以 manifest 为准动态读取，升版本时不会出现「按钮写 1.4.18、实际已 1.4.19」的漂移；
 * 独立跑 Node 回归测试（没有 chrome.runtime）时退回内置版本。 */
const WBX_VERSION = (function () {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.getManifest) {
      const m = chrome.runtime.getManifest();
      if (m && m.version) return 'v' + m.version;
    }
  } catch (e) {}
  return 'v1.5.71';
})();

/* ==================== 1.5.11：后台连接自愈 ====================
 * MV3 的 service worker 空闲约 30 秒会被回收，重新唤醒时要重新执行
 * background.js 顶层代码，onMessage 监听器要到文件靠后位置才注册完成。
 * 唤醒期间投递的第一条消息会被判 "Could not establish connection /
 * Receiving end does not exist"，旧版直接提示「请刷新页面 Cmd+R」——
 * 其实刷新只是让后台热起来，第二次点就成功，根本不需要刷新。
 *
 * 三层自愈：
 *   1) 预热：距上次与后台通信 >25s 先发 TAPE_WAKE 唤醒 SW，再发业务消息；
 *   2) 重试：只对「接收端不存在」这类冷启动竞态错误指数退避重试。
 *      "message port closed" 意味着后台可能已收到，重发会有副作用，不重试；
 *   3) 真失效：扩展被重新加载 / 更新时旧 content script 上下文永久失效，
 *      重试无用 —— 给一条可取消的 3 秒倒计时自动刷新条，代替手动 Cmd+R。
 * 不改任何权限 / 域名 / 数据流向，不新增运行时文件。
 */
/* === BG_LINK_BEGIN === */
const BG_LINK = {
  transient: /Receiving end does not exist|Could not establish connection|Could not establish a connection/i,
  stale: /Extension context invalidated|Extension context was invalidated|extension context is invalid/i,
  delays: [220, 500, 1000, 2000],
  lastAt: 0,
  recovering: false
};

function bgRuntimeOk() {
  try {
    return typeof chrome !== 'undefined' && !!chrome.runtime &&
      typeof chrome.runtime.sendMessage === 'function';
  } catch (e) { return false; }
}

function bgSleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* 唤醒探测：后台在文件最顶部注册了最小监听器，SW 一启动就能应答。
 * fire-and-forget，失败本身也算一次唤醒，不冒泡。 */
function bgWake() {
  try {
    if (!bgRuntimeOk()) return;
    const p = chrome.runtime.sendMessage({ type: 'TAPE_WAKE' });
    if (p && typeof p.catch === 'function') p.catch(() => {});
  } catch (e) {}
}

function bgToast(msg, ms) {
  try { if (typeof showToast === 'function') showToast(msg, ms || 2500); } catch (e) {}
}

const BG_BTN_CSS = 'flex:none;cursor:pointer;border-radius:8px;padding:6px 12px;font:12px/1.2 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;transition:transform .12s ease,filter .12s ease';

/* 真·上下文失效：旧 content script 的 chrome.* 句柄已废，唯一出路是重新注入。
 * 给一条可取消的倒计时条，3 秒后自动刷新本页；sessionStorage 标记防止
 * 反复刷新（60 秒内最多一次），用户也随时可以点「取消」。 */
function bgAutoRecover() {
  if (BG_LINK.recovering) return;
  BG_LINK.recovering = true;
  let last = 0;
  try { last = Number(sessionStorage.getItem('wbxAutoReloadV1') || 0); } catch (e) {}
  if (Date.now() - last < 60000) {
    bgToast('插件刚更新过，本页已自动恢复过一次；若仍失效请手动刷新页面。', 7000);
    return;
  }
  try {
    const old = document.getElementById('wbx-recover');
    if (old && old.remove) old.remove();
    const bar = document.createElement('div');
    bar.id = 'wbx-recover';
    bar.setAttribute('style', 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;display:flex;align-items:center;gap:12px;flex-wrap:wrap;max-width:min(600px,92vw);padding:12px 16px;border-radius:12px;border:1px solid rgba(255,138,61,.55);background:linear-gradient(135deg,#1c1018,#12101c);box-shadow:0 12px 40px rgba(0,0,0,.5);color:#e8edf4;font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif');
    const txt = document.createElement('span');
    txt.style.flex = '1 1 240px';
    const again = document.createElement('button');
    again.type = 'button';
    again.textContent = '立即恢复';
    again.setAttribute('style', BG_BTN_CSS + ';border:0;background:linear-gradient(92deg,#ffb347,#ff6a3d);color:#241004;font-weight:700');
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = '取消';
    cancel.setAttribute('style', BG_BTN_CSS + ';border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.06);color:#e8edf4');
    bar.appendChild(txt); bar.appendChild(again); bar.appendChild(cancel);
    (document.body || document.documentElement).appendChild(bar);
    const close = () => { if (bar && bar.remove) bar.remove(); };
    const reload = () => {
      clearInterval(timer);
      try { sessionStorage.setItem('wbxAutoReloadV1', String(Date.now())); } catch (e) {}
      try { location.reload(); } catch (e) { bgToast('自动刷新被阻止，请手动刷新本页后再点一次。', 8000); }
    };
    let left = 3;
    txt.textContent = `插件已重新加载，正在自动恢复连接… ${left} 秒后刷新本页（无需手动 Cmd+R）`;
    const timer = setInterval(() => {
      left -= 1;
      if (left <= 0) { reload(); return; }
      txt.textContent = `插件已重新加载，正在自动恢复连接… ${left} 秒后刷新本页（无需手动 Cmd+R）`;
    }, 1000);
    again.addEventListener('click', reload);
    cancel.addEventListener('click', () => {
      clearInterval(timer); close(); BG_LINK.recovering = false;
      bgToast('已取消自动恢复；需要时手动刷新本页即可。', 5000);
    });
  } catch (e) {
    BG_LINK.recovering = false;
    bgToast('插件刚重新加载过，正在尝试恢复；若仍失效请刷新本页。', 8000);
  }
}

/* 统一发往后台的消息通道：所有需要回包的调用都走这里。 */
async function bgSend(msg, opts) {
  const o = opts || {};
  // 视频剪辑是长耗时任务，重复执行代价大，只留一次重试
  const attempts = (msg && msg.type === 'VIDEO_EDIT') ? 2 : (o.attempts || 5);
  // 后台可能已被回收：先唤醒再发，主动避开冷启动竞态
  if (Date.now() - BG_LINK.lastAt > 25000) {
    bgWake();
    await bgSleep(120);
  }
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) {
      bgWake();
      bgToast(`后台正在唤醒，自动重连 ${i}/${attempts - 1}…（不用刷新页面）`, 2600);
      await bgSleep(BG_LINK.delays[Math.min(i - 1, BG_LINK.delays.length - 1)]);
    }
    try {
      if (!bgRuntimeOk()) throw new Error('Extension context invalidated');
      const resp = await chrome.runtime.sendMessage(msg);
      BG_LINK.lastAt = Date.now();
      if (i > 0) bgToast('已自动恢复后台连接，继续处理。', 2200);
      return resp;
    } catch (e) {
      lastErr = e;
      const why = String((e && e.message) || e || '');
      if (BG_LINK.stale.test(why)) { bgAutoRecover(); throw e; }
      if (!BG_LINK.transient.test(why) || i === attempts - 1) throw e;
    }
  }
  throw lastErr || new Error('后台连接不可用');
}
/* === BG_LINK_END === */

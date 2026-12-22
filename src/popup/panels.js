function loadGrowth() {
  sendBg({ type: 'GROWTH_STATE' }, (r) => {
    const s = r && r.summary;
    if (!s) return;
    const setBar = (bar, txt, v, goal) => {
      const el = document.getElementById(bar), t = document.getElementById(txt);
      if (el) el.style.width = Math.min(100, goal ? (v * 100 / goal) : 0) + '%';
      // 1.5.28：不加千分位逗号（1000 而不是 1,000）
      if (t) t.textContent = String(Math.round(Number(v) || 0)) + '/' + String(Math.round(Number(goal) || 0));
    };
    setBar('grPostBar', 'grPostText', s.post, s.postGoal);
    setBar('grCommentBar', 'grCommentText', s.comment, s.commentGoal);
    // 1.5.37：北京时间跨天归零后，把昨日 / 近 7 天留在弹窗第一屏
    const prev = document.getElementById('grPrev');
    if (prev) {
      const hb = s.historyBrief;
      prev.textContent = hb && hb.days
        ? '昨日 发推 ' + Math.round(hb.yesterday.post) + ' / 评论 ' + Math.round(hb.yesterday.comment) +
          ' · 近 7 天 发推 ' + Math.round(hb.last7.post) + ' / 评论 ' + Math.round(hb.last7.comment) +
          ' · 已记录 ' + hb.days + ' 天'
        : '按北京时间每日归零，历史记录不会丢';
    }
  });
}
loadGrowth();
// 1.5.38：今日热点入口 → 独立面板（本机热点榜 / 定时检索 / 按题材改写）
bind('openHot', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('hot.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError);
  }); }
  catch (e) { grokStatus('打开今日热点面板失败：' + String(e && e.message || e), false); }
});
function loadHot() {
  sendBg({ type: 'HOT_STATE' }, (r) => {
    const s = r && r.summary;
    const el = document.getElementById('hotBrief');
    if (!el) return;
    if (!s) { el.textContent = '热点'; return; }
    const kinds = Object.keys(s.topics || {}).filter((k) => (s.topics[k] || 0) > 0).length;
    el.textContent = (s.today || 0) + ' 条 · ' + kinds + ' 类';
  });
}
loadHot();
/* 1.5.39 / V2.0：智能互动设置入口 + 9 个上下文变量快捷插入 */
bind('openCtx', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('context.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError);
  }); }
  catch (e) { grokStatus('打开智能互动设置失败：' + String(e && e.message || e), false); }
});
/* 1.5.41：多站视频下载入口（本机 daemon 可选增强） */
bind('openVideoDl', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('video-dl.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError);
  }); }
  catch (e) { grokStatus('打开多站视频下载失败：' + String(e && e.message || e), false); }
});
function loadVdlBrief() {
  const el = document.getElementById('vdlBrief');
  if (!el) return;
  try {
    chrome.storage.local.get('vdlConfig', (s) => {
      void (chrome.runtime && chrome.runtime.lastError);
      const c = (s && s.vdlConfig) || {};
      el.textContent = c.token ? '已配置' : '可选';
    });
  } catch (e) {}
}
loadVdlBrief();
function loadCtxBrief() {
  const el = document.getElementById('ctxBrief');
  if (!el) return;
  try {
    chrome.storage.sync.get(['ctxEnabled', 'ctxMode'], (s) => {
      void (chrome.runtime && chrome.runtime.lastError);
      const off = s && s.ctxEnabled === false;
      const m = String((s && s.ctxMode) || 'fast');
      el.textContent = off ? '已关闭' : (m === 'deep' ? '深度' : m === 'auto' ? '自动' : '快速');
    });
  } catch (e) { el.textContent = '快速'; }
}
loadCtxBrief();
function buildCtxVarChips() {
  const box = document.getElementById('ctxVarChips');
  if (!box || typeof CtxCore === 'undefined' || !CtxCore) return;
  box.innerHTML = '';
  CtxCore.VARIABLES.forEach((v) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'varchip';
    b.textContent = v.key;
    b.title = v.label + '（' + v.p + '）：' + v.desc;
    b.setAttribute('data-ctxvar', v.key);
    box.appendChild(b);
  });
  box.addEventListener('click', (e) => {
    const t = e.target;
    const key = t && t.getAttribute && t.getAttribute('data-ctxvar');
    if (!key) return;
    const ta = document.getElementById('commentPrompt');
    if (!ta) return;
    const start = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
    const end = ta.selectionEnd != null ? ta.selectionEnd : start;
    ta.value = ta.value.slice(0, start) + key + ta.value.slice(end);
    try { ta.focus(); ta.setSelectionRange(start + key.length, start + key.length); } catch (err) {}
    grokStatus('已插入 ' + key + '，记得点「保存设置」。', true);
  });
}
buildCtxVarChips();
bind('testGrok', testGrok);
const modeSel = document.getElementById('grokMode');
if (modeSel) modeSel.addEventListener('change', syncDeepseekPanel);
bind('resetGrokTab', resetGrokTab);
bind('grantOrigin', grantOrigin);
bind('showKey', () => {
  // 1.5.3：显示当前所选 API 供应商的 Key，不把两家的输入框同时切成明文
  const isDs = String((document.getElementById('grokMode') || {}).value || '') === 'deepseek';
  const k = document.getElementById(isDs ? 'deepseekKey' : 'grokKey');
  const b = document.getElementById('showKey');
  if (!k || !b) return;
  const show = k.type === 'password';
  k.type = show ? 'text' : 'password';
  b.textContent = show ? '🙈 隐藏 Key' : '👁 显示 Key';
});
bind('resetComment', () => renderPrompt('commentPrompt', ''));
bind('resetVerify', () => renderPrompt('verifyPrompt', ''));
// 1.5.38：热点改写提示词与 DeepSeek / xAI 设置同页，留空即用内置模板
bind('resetHot', () => renderPrompt('hotPrompt', ''));
bind('resetPageExtra', () => {
  const el = document.getElementById('pagePromptExtra');
  if (el) el.value = '';
  grokStatus('页面模式附加要求已清空（记得点「保存设置」）。', true);
});
bind('previewPrompt', previewPrompt);
bind('openGrok', openGrokPage);

/* 1.4.5：随机预览 —— 用的是候选注入时同一份话术库与抽取逻辑 */
function previewPromo() {
  const box = document.getElementById('promoPreviewBox');
  if (!box || typeof TapePromo === 'undefined') return;
  const target = (document.getElementById('promoTarget') || {}).value || 'both';
  const custom = {
    tapeout: (document.getElementById('promoCustomTapeOut') || {}).value || '',
    bem: (document.getElementById('promoCustomBEM') || {}).value || ''
  };
  const lines = TapePromo.pickLines(target, custom, 3);
  const label = target === 'tapeout' ? 'TapeOut' : (target === 'bem' ? '$BEM' : 'TapeOut + $BEM 交替');
  box.textContent = '当前主题：' + label + '\n\n' +
    lines.map((l, i) => `候选 ${i + 1} → ${l}`).join('\n\n');
  box.style.display = 'block';
}
bind('promoPreview', previewPromo);
bind('promoReset', () => {
  ['promoCustomTapeOut', 'promoCustomBEM'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  grokStatus('自定义话术已清空，恢复内置话术（记得点「保存设置」）。', true);
});

/* 1.5.49：蓝V合规话术随机预览 —— 与回复按钮共用 bluev.js 同一份语料 */
function previewBluev() {
  const box = document.getElementById('bluevPreviewBox');
  if (!box || typeof TapeBlueV === 'undefined') return;
  const custom = { bluevCustom: (document.getElementById('bluevCustom') || {}).value || '' };
  const pool = TapeBlueV.pool(custom);
  const lines = [];
  while (lines.length < Math.min(3, pool.length)) lines.push(TapeBlueV.draw(pool, lines));
  box.textContent = '蓝V · 鼓励原创作品的回复（统一以「蓝V新人，」开头）\n\n' +
    lines.map((l, i) => `候选 ${i + 1} → ${l}`).join('\n\n');
  box.style.display = 'block';
}
bind('bluevPreview', previewBluev);
bind('bluevReset', () => {
  const el = document.getElementById('bluevCustom');
  if (el) el.value = '';
  grokStatus('蓝V自定义话术已清空，恢复内置语料（记得点「保存设置」）。', true);
});

/* 1.4.2 文案精简：长说明收进一个简洁弹窗，设置页只留一句结论。 */
const INFO = {
  modes: {
    title: '运行模式',
    lines: [
      '自动（推荐）：在 X 页面直连 Grok，免 Key、免费。',
      '站内直连：同自动，但失败时直接报错不降级。',
      '页面模式：旧 DOM 链路，仅作手动兜底。',
      'xAI API：填自己的 Key，按量计费。',
      'DeepSeek API：填自己的 Key，走 api.deepseek.com，按量计费。',
      'API 模式只请求你选的那家服务商，不经开发者服务器。'
    ]
  },
  usage: {
    title: '使用说明',
    lines: [
      '一键转发：内容右上角点按钮，整理正文与配图成 X 草稿。',
      'AI 评论：先点推文「回复」，按钮在填写区上方右侧，不压住正文。',
      '选中候选会写回回复框，最后一步仍由你手动点「回复」。',
      '多图弹托盘：逐张复制、拼长图或下载到临时目录。',
      '所有站点的每张图片都逐张在本机去水印（右下角 / 中间 / 顶部全图检测），只改水印像素；未检出的图原像素不动。',
      '4K 输出：逐张高保真放大到长边 3840、PNG 无损；原图已达 4K 则保持原尺寸，全程不上传图片。',
      '生态面板：295 条内置清单核验链接，以本地结论为准。',
      'X 改版导致按钮不出现时，可填「回复框选择器」。'
    ]
  },
  promo: {
    title: '评论末尾推广',
    lines: [
      '只作用于 AI 评论候选：开关打开后，生成的每条候选末尾自动随机附一句生态介绍（默认关闭）。',
      '候选面板可点「🎲 换一批」只换末尾推广句，不重新生成评论。',
      '1.5.55 起，回复框右侧的橙色 T 按钮已下线，不再往回复框写入推广句；你在回复框里写的内容一个字不动。',
      '可自定义话术：每行一句，按 TapeOut / $BEM 分开填；留空用内置话术。',
      '内置话术只讲生态与技术，不提价格、收益或买入建议，也不带外链。',
      '推广句只影响最终由你手动发送的评论内容；不联网、不代发。'
    ]
  },
  tmp: {
    title: '临时文件',
    lines: [
      '图片默认走剪贴板，转发不再自动落盘。',
      '视频只能拖入 X，会存到下载目录的 TapePost_tmp/ 子目录。',
      '托盘「下载到临时目录」也是同一位置，用完可点「🧹 清理」。',
      '按保留时长自动删除文件与下载记录，默认 30 分钟。',
      '扩展启动、新下载、打开设置时都会顺带清一次。',
      '选「不自动清理」时，请手动点「立即清理临时文件」。'
    ]
  },
  privacy: {
    title: '隐私说明',
    lines: [
      '转发全链路本机完成：不上传正文、图片或浏览记录。',
      '站内直连只把提示词发给 X/Grok，不新增第三方。',
      'API Key 存本机 chrome.storage.local，不同步、不入库。',
      '只有 API 模式才由后台直连 xAI / DeepSeek，费用自行承担。',
      '插件不调用任何发布接口，不替你发推或回复。'
    ]
  },
};

const infoMask = document.getElementById('infoMask');
const infoTitle = document.getElementById('infoTitle');
const infoBody = document.getElementById('infoBody');
function closeInfo() { if (infoMask) infoMask.hidden = true; }
function openInfo(key) {
  const d = INFO[key];
  if (!d || !infoMask || !infoBody || !infoTitle) return;
  infoTitle.textContent = d.title;
  infoBody.replaceChildren();
  d.lines.forEach(function (line) {
    const p = document.createElement('p');
    p.textContent = '· ' + line;
    infoBody.appendChild(p);
  });
  infoMask.hidden = false;
}
document.querySelectorAll('[data-info]').forEach(function (btn) {
  btn.addEventListener('click', function () { openInfo(btn.getAttribute('data-info')); });
});
bind('infoClose', closeInfo);
bind('infoOk', closeInfo);

// 1.4.3：临时文件状态与立即清理
// 1.4.4：状态直接读 storage.local —— popup 打开时不再发 runtime 消息，
// 避免弹窗被快速关闭时留下 "message port closed before a response" 错误。
function refreshTmpStatus() {
  const el = document.getElementById('tmpStatus');
  if (!el) return;
  const fallback = () => { el.textContent = '临时文件：状态不可用'; };
  try {
    if (!chrome.storage || !chrome.storage.local) return fallback();
    chrome.storage.local.get('tapeTmpDownloads', (o) => {
      const err = chrome.runtime && chrome.runtime.lastError;
      if (err) return fallback();
      const list = (o && Array.isArray(o.tapeTmpDownloads)) ? o.tapeTmpDownloads : [];
      el.textContent = `当前记录 ${list.length} 个临时文件（到期自动清理）`;
    });
  } catch (e) { fallback(); }
}
bind('tmpCleanNow', () => {
  sendBg({ type: 'TMP_CLEAN' }, (r, err) => {
    const el = document.getElementById('tmpStatus');
    if (el) el.textContent = (!err && r && r.ok)
      ? `已清理 ${r.removed || 0} 个文件，剩 ${r.remaining || 0} 个`
      : '清理失败，请重试';
  });
});
if (infoMask) infoMask.addEventListener('click', function (e) {
  if (e.target === infoMask) closeInfo();
});
document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape') closeInfo();
});

load();
refreshTmpStatus();

(function creatorPreferences() {
  const checkbox = document.getElementById('creatorBoard');
  if (!checkbox) return;
  chrome.storage.sync.get(['creatorBoard'], s => { void chrome.runtime.lastError; checkbox.checked = s?.creatorBoard !== false; });
  checkbox.addEventListener('change', () => chrome.storage.sync.set({creatorBoard:checkbox.checked}).catch(() => {checkbox.checked = !checkbox.checked;}));
  ['xViews', 'xAvatarFire'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    chrome.storage.sync.get([id], (r) => { void chrome.runtime.lastError; el.checked = r[id] !== false; });
    el.addEventListener('change', () => chrome.storage.sync.set({[id]: el.checked}).catch(() => {el.checked = !el.checked;}));
  });
  chrome.storage.local.get(['tpActive'], s => {
    if (chrome.runtime.lastError) return;
    const label = document.getElementById('creatorOwner');
    if (label && s.tpActive) label.textContent = '最近使用 · @'+s.tpActive;
  });
})();

function testGrok() {
  const m = String((document.getElementById('grokMode') || {}).value || 'auto');
  const who = m === 'deepseek' ? 'DeepSeek API' : (m === 'api' ? 'xAI API' :
    (m === 'native' ? 'X 站内 Grok' : '当前 AI 模式'));
  grokStatus('正在连接 ' + who + '…', true);
  saveGrokSecrets().then(() => {
    try {
      sendBg({ type: 'GROK_TEST' }, (r, err) => {
        if (err) return grokStatus('连不上后台：' + err.message + '（请到 chrome://extensions 重新加载扩展）', false);
        if (!r || !r.ok) return grokStatus('连接失败：' + ((r && r.error) || '后台没有返回结果'), false);
        const modeText = r.mode === 'deepseek' ? 'DeepSeek API'
          : (r.mode === 'page' || r.mode === 'native') ? 'X 站内 Grok（免 API Key）' : 'xAI API';
        grokStatus('✅ ' + modeText + ' 已连通｜' + r.model + '｜' + r.protocol +
          '｜耗时 ' + r.latencyMs + 'ms｜' + (r.sample || '').replace(/\s+/g, ' '), true);
      });
    } catch (e) {
      grokStatus('测试调用失败：' + String(e && e.message || e), false);
    }
  });
}

/* 预览：按当前运行模式，把「设置里的提示词 + 该模式的输出约束」拼成真正会发给 Grok 的完整文本 */
function previewPrompt() {
  const box = document.getElementById('promptPreview');
  if (!box) return;
  if (typeof TapeAI === 'undefined') { grokStatus('提示词模块未加载，请重新加载扩展。', false); return; }
  const val = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
  const extra = val('pagePromptExtra');
  const mode = (document.getElementById('grokMode') || {}).value || 'auto';
  // 1.5.3：xAI / DeepSeek API 模式发的是原始 system+user messages，不带页面模式的任务标记
  const apiMode = mode === 'api' || mode === 'deepseek';
  const native = !apiMode && (mode === 'native' ||
    (mode === 'auto' && (document.getElementById('grokPreferNative') || {}).checked !== false));
  const samplePost = '（示例推文）TapeOut 生态又多了一个链上应用，DeWeb 容器索引突破 200 个。';
  // 1.5.15：预览必须和真实请求一样按设置的条数生成
  const cntEl = document.getElementById('commentCount');
  const cntN = parseInt(cntEl ? cntEl.value : 5, 10);
  const count = isFinite(cntN) ? Math.max(1, Math.min(10, cntN)) : 5;
  // 1.5.3：DeepSeek 开启 JSON Output 且提示词里没有 json 字样时，后台会补一条 system 提示；
  // 预览必须与实际发送一致，所以这里做同样的归一化（xAI API 模式不补）。
  const dsJsonOn = mode === 'deepseek' &&
    (document.getElementById('deepseekJsonMode') || { checked: true }).checked !== false;
  const normalizeForApi = (messages) => {
    const list = messages || [];
    if (!dsJsonOn || list.some((m) => /json/i.test(String((m && m.content) || '')))) return list;
    return [{ role: 'system', content: '请严格用 JSON 格式输出（JSON only）。' }].concat(list);
  };
  const fmtApi = (messages) => normalizeForApi(messages)
    .map((m) => '【' + m.role + '】\n' + m.content).join('\n\n');
  // 1.5.54：预览必须与真实请求一致，带上当前评论风格预设
  const style = commentStyleFromUi();
  // 1.4.18：站内直连的 AI 评论走 XVM 式极简模板，预览必须与实际发送一致
  const comment = apiMode
    ? fmtApi(TapeAI.buildCommentMessages(samplePost, val('commentPrompt'), count, style))
    : native
      ? TapeAI.buildNativeCommentPrompt(samplePost, val('commentPrompt'), extra, count, style)
      : TapeAI.buildPageCommentPrompt(samplePost, val('commentPrompt'), extra, count, style);
  const buildVerify = (messages, kind) => apiMode
    ? fmtApi(messages)
    : native
      ? TapeAI.buildNativePrompt(messages, kind, extra)
      : TapeAI.buildPagePrompt(messages, extra);
  const verify = buildVerify(
    TapeAI.buildVerifyMessages('https://tapeout.net/', val('verifyPrompt')), 'verify');
  const who = native ? 'X 站内 Grok'
    : (mode === 'deepseek' ? 'DeepSeek API' : (mode === 'api' ? 'xAI API' : 'X 页面 Grok'));
  box.style.display = 'block';
  box.textContent = '【AI 评论 · 实际发送内容｜' + who + ' · ' + count + ' 条候选】\n' + comment +
    '\n\n────────────────────\n\n【链接核验 · 实际发送内容】\n' +
    verify.slice(0, 1600) + (verify.length > 1600 ? '\n…（清单摘要较长，此处省略）' : '');
  const label = native ? '站内直连'
    : (mode === 'deepseek' ? 'DeepSeek API' : (mode === 'api' ? 'xAI API' : '页面模式'));
  grokStatus('已生成预览：这就是' + label +
    '下实际发送的完整文本（用示例内容拼装，不会真的发送）。', true);
}

/* 1.3.3：扩展重载后旧 X 标签的 content script 是孤儿，页面模式会报
 * "Receiving end does not exist"。这个按钮刷新旧的 Grok 标签并新建干净标签。 */
function resetGrokTab() {
  grokStatus('正在刷新旧的 Grok 标签并重建连接…', true);
  saveGrokSecrets().then(() => {
    try {
      sendBg({ type: 'GROK_PAGE_RESET' }, (r, err) => {
        if (err) return grokStatus('连不上后台：' + err.message + '（请到 chrome://extensions 重新加载扩展）', false);
        if (!r || !r.ok) {
          return grokStatus('重建失败：' + ((r && r.error) || '后台没有返回结果') +
            '｜请先手动刷新所有 X 页面（Cmd+R），或点「打开 Grok 页面」。', false);
        }
        grokStatus('✅ ' + (r.note || '已重建') + (r.url ? '｜' + r.url : '') +
          '｜输入框 ' + (r.hasInput ? '可用' : '未就绪'), true);
      });
    } catch (e) {
      grokStatus('重建调用失败：' + String(e && e.message || e), false);
    }
  });
}

function openGrokPage() {
  const el = document.getElementById('grokPageUrl');
  let url = String((el && el.value) || PAGE_DEFAULTS.grokPageUrl || 'https://x.com/i/grok').trim();
  if (!/^https:\/\/(?:x\.com|twitter\.com)\//i.test(url)) url = 'https://x.com/i/grok';
  try {
    chrome.tabs.create({ url, active: true }, function () {
      void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
    });
    grokStatus('已打开 ' + url + '。页面模式会优先复用这个标签；若账号没登录或 Grok 不可用，请先在这里登录。', true);
  } catch (e) {
    grokStatus('打开 Grok 页面失败：' + String(e && e.message || e), false);
  }
}

/* 自定义网关不是默认 host_permissions，用户主动点一下才申请该域名访问权 */
function grantOrigin() {
  // 1.5.3：按当前运行模式申请对应服务商 / 网关的域名权限
  const isDs = String((document.getElementById('grokMode') || {}).value || '') === 'deepseek';
  const base = (document.getElementById(isDs ? 'deepseekBaseUrl' : 'grokBaseUrl') || {}).value ||
    (isDs ? GROK_SECRET_DEFAULTS.deepseekBaseUrl : GROK_SECRET_DEFAULTS.grokBaseUrl);
  let origin;
  try { origin = new URL(String(base).trim()).origin; }
  catch (e) { grokStatus('接口地址不是合法 URL，请检查后再点。', false); return; }
  if (!chrome.permissions || !chrome.permissions.request) {
    grokStatus('当前 Chrome 不支持动态权限申请；请用官方默认地址，或让网关允许跨域。', false);
    return;
  }
  chrome.permissions.request({ origins: [origin + '/*'] }, (granted) => {
    grokStatus(granted ? '✅ 已允许访问 ' + origin + '，可以点「测试连接」了。'
      : '没有授予 ' + origin + ' 的访问权限；可继续用官方默认地址。', !!granted);
  });
}

/*
 * 运行环境自检：Chrome 在 chrome://extensions 里点「重新加载」后，
 * 旧页面的 content script 会失效、Service Worker 会重启、DNR 动态规则可能丢失。
 * 用回调式 sendMessage（兼容各版本），把后台状态直接显示在弹窗里，
 * 不用去翻 chrome://extensions 的「错误」面板。
 */
function runDiagnostics() {
  const box = document.getElementById('diag');
  box.style.display = 'block';
  box.textContent = '正在检查…';
  let finished = false;
  const finish = (lines) => {
    if (finished) return;
    finished = true;
    box.textContent = lines.join('\n');
  };
  setTimeout(() => {
    if (!finished) finish([
      '⚠️ 后台 Service Worker 5 秒内没有响应',
      '',
      '常见原因：',
      '1) 重新加载后微博页面还没刷新（旧按钮会失效）→ 刷新微博页',
      '2) 扩展被 Chrome 停用 → 到 chrome://extensions 重新启用',
      '3) 后台崩溃 → 在扩展卡片点「Service Worker → 检查视图」看控制台'
    ]);
  }, 5000);

  try {
    sendBg({ type: 'DIAG' }, (r, err) => {
      if (err) {
        finish(['⚠️ 无法连接后台：' + err.message, '', '请在 chrome://extensions 重新加载扩展，并刷新微博页面。']);
        return;
      }
      if (!r) { finish(['⚠️ 后台返回空结果', '', '请在 chrome://extensions 重新加载扩展后重试。']); return; }
      const yes = (v) => v ? '✅ 正常' : '❌ 异常';
      const lines = [
        '插件版本：' + r.version + '   Chrome：' + r.chrome,
        '后台 Service Worker：✅ 已响应',
        'Referer 注入 API：' + yes(r.dnrApi),
        '已生效规则 ID：' + (r.dnrRules && r.dnrRules.length ? r.dnrRules.join(', ') : '（无）'),
        '规则重注册：' + (r.reinstalled ? '✅ 成功' : '❌ 失败'),
        '离屏文档 API：' + yes(r.offscreenApi),
        '离屏文档：' + (r.offscreenReady ? '已创建' : '未创建（点「一键转发」时自动创建）'),
        '最近内部错误：' + (r.lastError || '无')
      ];
      if (r.dnrError) lines.push('规则错误详情：' + r.dnrError);
      if (r.dnrApi && r.reinstalled && !r.lastError) {
        lines.push('', '✅ 自检通过。若微博页仍报错，请刷新微博页面（重新加载扩展后旧按钮会失效）。');
      } else {
        lines.push('', '⚠️ 有异常项：把上面内容截图发我，或到 chrome://extensions 看「错误」面板。');
      }
      finish(lines);
    });
  } catch (e) {
    finish(['⚠️ 自检调用失败：' + String(e && e.message || e), '', '请重新加载扩展后重试。']);
  }
}

const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
bind('save', save);
bind('check', runDiagnostics);
bind('openPanel', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('panel.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
  }); }
  catch (e) { grokStatus('打开生态面板失败：' + String(e && e.message || e), false); }
});
// 1.5.22：弹窗顶部「👥 互F管理」主入口 → X F注F系分析面板（未回F统计 / 分类明细 / 限速批量取F）
bind('openFollow', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('follow.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError); // 1.5.23
  }); }
  catch (e) { grokStatus('打开F注分析面板失败：' + String(e && e.message || e), false); }
});
// 1.5.26：增长计划统计卡 → 详情页（40 发推 / 1000 评论进度、明细、大 V 推荐清单）
bind('openGrowth', () => {
  try { chrome.tabs.create({ url: chrome.runtime.getURL('growth.html') }, function () {
    void (chrome.runtime && chrome.runtime.lastError);
  }); }
  catch (e) { grokStatus('打开增长计划面板失败：' + String(e && e.message || e), false); }
});

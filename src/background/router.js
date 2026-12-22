chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return false;
  sendResponse = guardedResponse(sendResponse);
  if (msg.type === 'TAPE_WAKE') return false; // 已由文件顶部的早期监听器应答

  if (msg.type === 'TP_TASKS') {
    if (sender.url !== chrome.runtime.getURL('tasks.html')) return false;
    TapeTasks.handle(msg).then(data => sendResponse({ok:true,...data}),
      err => sendResponse({ok:false,error:TapeTasks.message(err)}));
    return true;
  }

  if (msg.type === 'OFFSCREEN_READY') {
    offscreenReady = true;
    return false;
  }

  // 弹窗「运行环境自检」：把重新加载后最容易出问题的几项一次性报出来
  if (msg.type === 'DIAG') {
    (async () => {
      let chromeVer = '?';
      let version = '?';
      try { const m = /Chrome\/(\d+)/.exec(String(navigator.userAgent || '')); if (m) chromeVer = m[1]; } catch (e) {}
      try { if (chrome.runtime.getManifest) version = chrome.runtime.getManifest().version || '?'; } catch (e) {}
      const out = {
        ok: true,
        version,
        chrome: chromeVer,
        dnrApi: !!(chrome.declarativeNetRequest && chrome.declarativeNetRequest.updateDynamicRules),
        dnrRules: [],
        dnrError: null,
        offscreenApi: !!chrome.offscreen,
        offscreenReady,
        lastError: lastError || null
      };
      try {
        const rules = await chrome.declarativeNetRequest.getDynamicRules();
        out.dnrRules = (rules || []).map(r => r.id);
      } catch (e) {
        out.dnrError = String(e && e.message || e);
        out.ok = false;
      }
      // 自检时顺手重注册一次规则（幂等），修好「重新加载后规则丢失」导致的 403
      try { out.reinstalled = await installRefererRules(); } catch (e) {
        out.reinstalled = false;
        out.dnrError = (out.dnrError || '') + ' / 重注册失败: ' + String(e && e.message || e);
      }
      if (lastError) out.lastError = lastError;
      try { sendResponse(out); } catch (e) {}
    })();
    return true;
  }

  // 来自 content script：单次请求-响应，处理完直接回传结果
  if (msg.type === 'CROSSPOST') {
    const payload = msg.payload || {};
    const text = payload.text || '';
    (async () => {
      try {
        await ensureOffscreen();
        const resp = await chrome.runtime.sendMessage({
          type: 'PROCESS_OFFSCREEN',
          payload
        });
        sendResponse({
          type: 'RESULT',
          results: (resp && resp.results) || [],
          text,
          clipboardOk: !!(resp && resp.clipboardOk),
          clipboardError: (resp && resp.clipboardError) || undefined,
          clipboardText: !!(resp && resp.clipboardText),
          clipboardMedia: (resp && resp.clipboardMedia) || 'none',
          video: (resp && resp.video) || null,
          error: (resp && resp.error) || undefined
        });
      } catch (e) {
        lastError = '转发处理失败: ' + String(e && e.message || e);
        console.log('[bg] ' + lastError, e);
        sendResponse({
          type: 'RESULT',
          results: [],
          text,
          clipboardOk: false,
          clipboardText: false,
          clipboardMedia: 'none',
          video: null,
          error: '处理失败: ' + String(e && e.message || e)
        });
      }
    })();
    return true; // 保持通道打开，异步 sendResponse
  }

  /* 1.5.2 视频工作台：离屏文档把进度广播到 background，这里再转发给来源标签页。
   * 转发用 VIDEO_PROGRESS_UI 而不是原名，避免 background 自己的监听器
   * 再次收到同一条消息形成回环。两条路都发：tabs.sendMessage 最可靠，
   * runtime 广播作兜底；content 按 requestId + phase + percent 去重。 */
  if (msg.type === 'VIDEO_PROGRESS') {
    const out = {
      type: 'VIDEO_PROGRESS_UI',
      requestId: msg.requestId || '',
      phase: msg.phase || '',
      percent: Number(msg.percent) || 0,
      note: msg.note || ''
    };
    const swallow = () => { try { void chrome.runtime.lastError; } catch (e) {} };
    try { chrome.runtime.sendMessage(out, swallow); } catch (e) {}
    if (msg.tabId && chrome.tabs && chrome.tabs.sendMessage) {
      try { chrome.tabs.sendMessage(msg.tabId, out, swallow); } catch (e) {}
    }
    return false;
  }

  // 1.5.2：解析视频地址 / 下载原片 / 剪接 + 逐帧去水印导出
  if (msg.type === 'VIDEO_RESOLVE' || msg.type === 'VIDEO_ORIGIN' || msg.type === 'VIDEO_EDIT') {
    const payload = Object.assign({}, msg.payload || {}, {
      tabId: (sender && sender.tab && sender.tab.id) || null
    });
    const offType = msg.type === 'VIDEO_RESOLVE' ? 'VIDEO_RESOLVE_OFFSCREEN'
      : (msg.type === 'VIDEO_ORIGIN' ? 'VIDEO_ORIGIN_OFFSCREEN' : 'PROCESS_VIDEO_OFFSCREEN');
    (async () => {
      try {
        await ensureOffscreen();
        const resp = await chrome.runtime.sendMessage({ type: offType, payload });
        try { sendResponse(resp || { ok: false, error: '离屏文档无响应' }); } catch (e) {}
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
      }
    })();
    return true;
  }

  // 来自 content script：下载处理后的图片（可选备份 / 托盘手动下载）。
  // 注意：Service Worker 里没有 URL.createObjectURL（blob: URL 不可用），
  // 直接用 data: URL 交给 downloads API，避免下载静默失效。
  // 1.4.3：统一放进 TapePost_tmp/ 子目录并登记，便于按保留时长自动清理。
  if (msg.type === 'DOWNLOAD') {
    const list = msg.images || [];
    // 批次随机后缀：自动下载 + 托盘「下载到临时目录」可能在同一毫秒发生，避免同名覆盖
    const batch = Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    (async () => {
      purgeTmp(false).catch(() => {});   // 每次新下载顺带清过期文件，不阻塞本次下载
      for (let i = 0; i < list.length; i++) {
        const b64 = list[i];
        try {
          if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) continue;
          const filename = `${TMP_DIR}/xpost_${batch}_${i + 1}.png`;
          const id = await chrome.downloads.download({
            url: 'data:image/png;base64,' + b64,
            filename: filename,
            saveAs: false
          });
          await trackTmp(id, filename);
        } catch (e) { /* ignore */ }
      }
    })();
    try { sendResponse({ ok: true }); } catch (e) {}
    return true;
  }

  // 1.4.3：离屏文档下载视频后主动登记（此时 downloadId 与文件名都已确定）
  if (msg.type === 'TMP_TRACK') {
    trackTmp(msg.id, msg.filename).catch(() => {});
    try { sendResponse({ ok: true }); } catch (e) {}
    return true;
  }

  // 1.4.3：设置面板「立即清理临时文件」/ 剩余文件数查询
  if (msg.type === 'TMP_CLEAN' || msg.type === 'TMP_STATUS') {
    (async () => {
      try {
        const out = (msg.type === 'TMP_CLEAN')
          ? await purgeTmp(true)
          : { removed: 0, remaining: (await readTmpList()).length };
        try { sendResponse(Object.assign({ ok: true }, out)); } catch (e) {}
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e), removed: 0, remaining: 0 }); } catch (e2) {}
      }
    })();
    return true;
  }

  /* ==================================================================
   * 1.5.44：页面内悬停下载按钮的提交路由。
   * 页面（HTTPS）直连 127.0.0.1 会被混合内容拦截，所以按钮只把公开页面
   * 地址交给后台，由后台代发本机 daemon 请求。复用主 listener（不新增）、
   * 复用 1.5.41 的 /download 与 /download-direct 协议与令牌，不改 34 条
   * 固定权限、不改 VIDEO_EDIT 链路。direct 站点（小红书/抖音）用按需注入
   * 的采集函数抠真链，函数与 video-dl-capture.js 同源、只读、自包含。
   * ================================================================== */
  if (msg.type === 'VDL_HOVER_DOWNLOAD') {
    (async () => {
      /* 1.5.46：真机「提交中→没反应」的完整兜底。
       * ① 先确认可选的 127.0.0.1 授权；② direct 采集失败不再静默抛错，
       *    降级为页面模式让请求至少到达本机服务；③ fetch 带超时；
       *    ④ 每一步写进本机诊断 vdlLastTrace，错误原因原样回传给浮层。 */
      const trace = [];
      let ok = false, error = '', fallback = false, note = '';
      let hostHint = '';
      let fileForUi = '';   // 1.5.47：回传给悬停结果条，必须在 try 外声明
      try {
        // 1.5.45：模块由文件顶层 importScripts 静态载入（MV3 禁止回调里动态导入）。
        const C = (typeof VdlCore !== 'undefined' && VdlCore) ? VdlCore : null;
        if (!C) throw new Error('下载模块不可用');

        const cfg = await chrome.storage.local.get(['vdlConfig']);
        const vc = (cfg && cfg.vdlConfig) || {};
        const port = C.portOf(vc.port);
        const token = C.text(vc.token);

        const p = msg.payload || {};
        const pageUrl = C.text(p.pageUrl);
        hostHint = C.text(p.host, 30);
        // 1.5.48：悬停层回传「当前视频所属笔记 id」，注入时只在该笔记里找真链，
        // 避免 SPA 累积的 noteDetailMap 把上一条笔记的视频又下一次。
        const rawNote = String(p.noteId == null ? '' : p.noteId);
        const noteId = /^[0-9a-zA-Z]{16,32}$/.test(rawNote) ? rawNote : '';
        if (noteId) trace.push('当前笔记：' + noteId);
        // 1.5.47：文件名必须取真实笔记标题；站点通用名（小红书_沪ICP备…）一律剔除。
        let fileTitle = C.cleanTitle(p.title, 80);
        if (!C.isPublicHttpUrl(pageUrl)) throw new Error('页面地址不可用');

        // 无 host 权限时 fetch 会被浏览器拦下，且错误只是一句 Failed to fetch。
        try {
          if (chrome.permissions && chrome.permissions.contains) {
            const has = await chrome.permissions.contains({ origins: [C.needOrigin(port)] });
            if (!has) throw new Error('尚未授权本机地址：请打开「视频下载」页点一次「授权本机地址」');
            trace.push('本机地址已授权');
          }
        } catch (permErr) {
          if (/尚未授权本机地址/.test(String(permErr && permErr.message || permErr))) throw permErr;
          trace.push('权限检查不可用，继续');
        }

        let path = '/download';
        let body = { url: pageUrl, title: fileTitle, dest: 'downloads' };

        if (p.direct) {
          // 只读抠页面已渲染的真链；函数自包含，通过 executeScript 注入 MAIN world。
          const Cap = (typeof VdlCapture !== 'undefined' && VdlCapture) ? VdlCapture : null;
          const tabId = sender && sender.tab && sender.tab.id;
          const isDouyin = p.host === 'douyin';
          // 1.5.46：小红书用同步采集函数，由后台逐次注入重试（约 3.2 秒）。
          // 不依赖浏览器是否等待注入函数返回的 Promise，避免真机拿到 undefined。
          const grabFn = Cap && (isDouyin ? Cap.grabDouyinStreamAsync : Cap.grabXhsStream);
          let r = null, grabErr = '';
          if (!grabFn || !tabId) {
            grabErr = '后台未拿到标签页或采集函数';
          } else {
            const rounds = isDouyin ? 1 : 8;
            for (let round = 0; round < rounds; round++) {
              try {
                const inj = await chrome.scripting.executeScript({
                  target: { tabId: tabId }, world: 'MAIN', func: grabFn,
                  args: isDouyin ? [] : [noteId]
                });
                const one = inj && inj[0];
                r = one && one.result;
                if (r && r.url) break;
                if (one && one.exceptionDetails) {
                  grabErr = '页面读取异常：' + C.text(one.exceptionDetails.text, 90);
                  break;
                }
              } catch (e2) { grabErr = String(e2 && e2.message || e2); break; }
              if (round < rounds - 1) await new Promise((res) => setTimeout(res, 400));
            }
          }
          if (r && r.url && C.isPublicHttpUrl(r.url)) {
            const site = C.siteOf(pageUrl);
            fileTitle = C.cleanTitle(r.title, 80) || fileTitle;
            path = '/download-direct';
            body = {
              url: r.url, pageUrl: pageUrl,
              referer: site ? site.referer : '',
              filename: C.safeName((fileTitle || 'video') + '.mp4'),
              dest: 'downloads'
            };
            trace.push('直链命中：' + C.text(r.source || 'page', 20));
          } else {
            // 1.5.46：不再直接抛错。改把页面地址交给本机 yt-dlp，至少让请求
            // 真正发出去、在下载页留下记录，并给出可执行的下一步提示。
            fallback = true;
            note = '没读到原片直链，已改把页面地址交给本机服务；若仍失败，请在「视频下载」页点「读取当前页面」手动抓取。';
            trace.push('直链未命中' + (grabErr ? '（' + C.text(grabErr, 110) + '）' : '') + '，降级页面模式');
          }
        }

        /* 1.5.47：悬停层给的标题若被判为站点通用名，再向 MAIN world 注入一次
         * 自包含的标题读取函数（只读 meta / 已渲染标题元素 / 状态树，不发请求）。
         * 最终文件名只来自真实标题；仍取不到时空着，交给 daemon 用平台名 + 时间兜底。 */
        if (!fileTitle) {
          const tabId2 = sender && sender.tab && sender.tab.id;
          const Cap2 = (typeof VdlCapture !== 'undefined' && VdlCapture) ? VdlCapture : null;
          if (Cap2 && Cap2.grabPageTitle && tabId2) {
            try {
              const inj2 = await chrome.scripting.executeScript({
                target: { tabId: tabId2 }, world: 'MAIN', func: Cap2.grabPageTitle,
                args: [noteId]
              });
              fileTitle = C.cleanTitle(inj2 && inj2[0] && inj2[0].result, 80);
              if (fileTitle) trace.push('页面标题命中');
            } catch (e3) { trace.push('页面标题读取失败，交给本机服务兜底'); }
          }
        }
        if (path === '/download-direct') body.filename = C.safeName((fileTitle || 'video') + '.mp4');
        else body.title = fileTitle;
        fileForUi = fileTitle ? C.safeName(fileTitle + '.mp4') : '';
        if (fileTitle) trace.push('文件名：' + C.text(fileTitle, 40));
        trace.push('提交 ' + path);
        const resp = await fetch(C.apiBase(port) + path, {
          method: 'POST',
          headers: Object.assign({ 'Content-Type': 'application/json' }, C.authHeaders(token)),
          body: JSON.stringify(body), cache: 'no-store',
          signal: (typeof AbortSignal !== 'undefined' && AbortSignal.timeout)
            ? AbortSignal.timeout(12000) : undefined
        });
        const j = await resp.json().catch(() => ({}));
        if (resp.status !== 202 || !j.queued) {
          throw new Error((j && j.error) || ('本机服务返回 HTTP ' + resp.status + '（请确认 daemon 已启动、端口 ' + port + ' 一致）'));
        }
        trace.push('本机服务已排队');
        ok = true;
      } catch (e) {
        error = String(e && e.message || e);
        if (/Failed to fetch|fetch failed|network/i.test(error)) {
          error = '连不上本机服务：请确认 daemon 已启动、端口一致，并在下载页点「检测服务」（' + error + '）';
        }
        trace.push('失败：' + error);
      }
      try {
        await chrome.storage.local.set({
          vdlLastTrace: { at: Date.now(), host: hostHint, ok: ok, fallback: fallback, error: error, trace: trace }
        });
      } catch (e) {}
      try { sendResponse({ ok: ok, queued: ok, error: error, fallback: fallback,
        note: note, filename: ok ? fileForUi : '', trace: trace }); } catch (e) {}
    })();
    return true;
  }

  /* ==================================================================
   * 1.5.39 / V2.0 功能集：智能互动设置页路由
   * 配置存 storage.sync（不含 Key），检索 Key 单独存 storage.local；
   * 新增域名通过 optional_host_permissions 请求可选授权，不改 34 条基线。
   * 不新增 message listener，全部走主 listener，保持 7 个监听器不变。
   * ================================================================== */
  if (msg.type === 'CTX_CONFIG_GET' || msg.type === 'CTX_CONFIG_SET' ||
      msg.type === 'CTX_SEARCH_TEST' || msg.type === 'CTX_PERMISSION_REQUEST' ||
      msg.type === 'CTX_PERMISSION_CHECK') {
    (async () => {
      try {
        const SS = (typeof SearchService !== 'undefined' && SearchService) ? SearchService : null;
        const Core = (typeof CtxCore !== 'undefined' && CtxCore) ? CtxCore : null;
        const c = await getGrokConfig();
        const cur = c.ctxConfig || {};

        if (msg.type === 'CTX_CONFIG_GET') {
          const s = Object.assign({}, cur.search || {});
          const hasKey = !!String(s.apiKey || '');
          delete s.apiKey;
          sendResponse({ ok: true, enabled: c.ctxEnabled,
            config: Object.assign({}, cur, { search: Object.assign({}, s, { hasKey: hasKey }) }),
            variables: Core ? Core.VARIABLES : [], weights: Core ? Core.WEIGHT_DIMS : [],
            providers: SS ? Object.keys(SS.PROVIDERS) : [], styles: Core ? Core.STYLES : [] });
          return;
        }

        if (msg.type === 'CTX_CONFIG_SET') {
          const input = msg.config || {};
          const s = Object.assign({}, input.search || {});
          delete s.apiKey;                       // Key 绝不进 sync
          const syncObj = {
            ctxEnabled: input.enabled !== false,
            ctxMode: input.mode,
            ctxCommentLimit: input.commentLimit,
            ctxWeights: input.weights,
            ctxMaxChars: input.maxChars,
            ctxIncludeStyles: input.includeStyles,
            ctxIncludeStrategy: input.includeStrategy,
            ctxNativeCompact: input.nativeCompact,
            ctxCaptureTimeoutMs: input.captureTimeoutMs,
            ctxContextBudget: input.contextBudget,
            ctxSearch: s
          };
          await ctxStoreSet('sync', syncObj);
          if (typeof msg.apiKey === 'string' && msg.apiKey) {
            await ctxStoreSet('local', { ctxSearchApiKey: msg.apiKey });
          } else if (msg.clearKey === true) {
            await ctxStoreSet('local', { ctxSearchApiKey: '' });
          }
          const fresh = await getGrokConfig();
          const s2 = Object.assign({}, (fresh.ctxConfig && fresh.ctxConfig.search) || {});
          const hasKey = !!String(s2.apiKey || '');
          delete s2.apiKey;
          sendResponse({ ok: true, enabled: fresh.ctxEnabled,
            config: Object.assign({}, fresh.ctxConfig, { search: Object.assign({}, s2, { hasKey: hasKey }) }) });
          return;
        }

        if (msg.type === 'CTX_SEARCH_TEST') {
          if (!SS) { sendResponse({ ok: false, error: '检索服务模块未加载，请重新加载扩展' }); return; }
          const input = msg.config || {};
          const search = Object.assign({}, cur.search || {}, input.search || {}, {
            apiKey: typeof input.apiKey === 'string' && input.apiKey ? input.apiKey : (cur.search && cur.search.apiKey) || ''
          });
          const ds = c.aiProvider === 'deepseek';
          const ai = search.provider === 'aiBrowse' ? {
            aiEndpoint: ds ? deepseekEndpoint(c) : grokEndpoint(c),
            aiKey: ds ? String(c.deepseekApiKey || '') : String(c.grokApiKey || ''),
            aiModel: ds ? String(c.deepseekModel || '') : String(c.grokModel || '')
          } : {};
          const r = await SS.search(String(msg.query || 'TapeOut 生态 最新进展'), Object.assign({}, search, ai), {});
          sendResponse({ ok: r.ok, provider: r.provider, items: SS.publicSources(r),
            error: r.error || '', note: r.note || '', latencyMs: r.latencyMs || 0,
            endpoint: r.endpoint || '' });
          return;
        }

        // 可选主机权限：只在用户主动配置检索服务时请求，不预先索权
        const origin = (SS && SS.needOrigin({ provider: (msg.config && msg.config.provider) || msg.provider,
          endpoint: (msg.config && msg.config.endpoint) || msg.endpoint })) || '';
        if (!origin) { sendResponse({ ok: true, granted: true, note: '该模式不需要额外主机权限' }); return; }
        if (msg.type === 'CTX_PERMISSION_CHECK') {
          const has = await chrome.permissions.contains({ origins: [origin] });
          sendResponse({ ok: true, granted: !!has, origin: origin });
          return;
        }
        const granted = await chrome.permissions.request({ origins: [origin] });
        sendResponse({ ok: true, granted: !!granted, origin: origin,
          note: granted ? '已授权该检索域名' : '未授权，深度模式会自动降级为快速模式' });
      } catch (e) {
        try { sendResponse({ ok: false, error: String(e && e.message || e) }); } catch (e2) {}
      }
    })();
    return true;
  }

  // Grok：AI 评论候选 / 链接真伪查询 / 连接测试。
  // 单次 await + sendResponse，与其它消息一样保持通道打开；失败也一定回包，
  // 避免 content script / 面板那边一直转圈等不到结果。
  if (msg.type === 'GROK_COMMENTS' || msg.type === 'GROK_VERIFY' || msg.type === 'GROK_TEST' ||
      msg.type === 'GROK_PAGE_PREPARE' || msg.type === 'GROK_PAGE_READ' || msg.type === 'GROK_PAGE_RESET') {
    handleGrokMessage(msg, sender).then((out) => {
      lastGrokError = null;
      try { sendResponse(Object.assign({ type: 'GROK_RESULT' }, out)); } catch (e) {}
    }).catch((e) => {
      lastGrokError = String(e && e.message || e);
      console.log('[bg][grok] ' + lastGrokError);
      try { sendResponse({ type: 'GROK_RESULT', ok: false, error: lastGrokError }); } catch (e2) {}
    });
    return true;
  }

  return false;
});

// 1.5.35：async 初始化一律接住 rejection，否则 Service Worker 唤醒时会
// 在 chrome://extensions 错误面板留下 "Uncaught (in promise)"。
chrome.runtime.onInstalled.addListener(() => { installRefererRules().catch(() => {}); purgeTmp(false).catch(() => {}); });
chrome.runtime.onStartup.addListener(() => { installRefererRules().catch(() => {}); purgeTmp(false).catch(() => {}); });
installRefererRules().catch(() => {});
purgeTmp(false).catch(() => {});   // Service Worker 每次唤醒也顺带清一次过期临时文件

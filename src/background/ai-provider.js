/* ------------------------------------------------------------------
 * 1.4.0 站内直连（native）
 * 与 X 网页客户端一样，直接向 X 自带的 Grok 流式接口发请求。请求发生在
 * 用户当前这个 X 标签里（MAIN world 脚本 grok-native.js），后台只负责
 * 转发提示词和回收 3 条评论文本，不开标签、不碰 DOM、不等页面文本稳定。
 * 找不到可用标签 / 脚本未注入时返回 null，由上层安静降级到页面模式。
 * ------------------------------------------------------------------ */
function isXTabUrl(url) {
  return /^https:\/\/(?:[a-z0-9-]+\.)?(?:x|twitter)\.com\//i.test(String(url || ''));
}

async function findXTabId(preferredId) {
  if (preferredId != null) {
    try {
      // 消息本来就来自这个标签，没有 tabs 权限时 url 可能读不到，别因此丢掉它
      const t = await chrome.tabs.get(preferredId);
      if (t) return t.id;
    } catch (e) { /* 标签可能已关闭 */ }
  }
  try {
    const tabs = (await chrome.tabs.query({ url: ['https://x.com/*', 'https://twitter.com/*'] })) || [];
    const active = tabs.find((t) => t.active) || tabs[0];
    if (active) return active.id;
  } catch (e) { /* 没有 tabs 权限时跳过 */ }
  return null;
}

async function nativeTab(preferredId) {
  const tabId = await findXTabId(preferredId);
  if (tabId == null) return null;
  try {
    const p = await sendToTab(tabId, { type: 'GROK_NATIVE_PING' });
    if (p && p.ok) return tabId;
  } catch (e) { /* 旧标签的孤儿脚本会直接失联 */ }
  return null;
}

async function callGrokNative(preferredId, message) {
  const tabId = await nativeTab(preferredId);
  if (tabId == null) return null;
  const r = await sendToTab(tabId, message);
  if (!r) throw new Error('X 站内 Grok 没有响应，请刷新该 X 标签后重试。');
  if (!r.ok) throw new Error(r.error || 'X 站内 Grok 调用失败');
  return Object.assign({ tabId }, r);
}

/* 1.5.15：面板上的「谁在生成」必须跟真实接收方一致。
 * 选了 DeepSeek 就不能再写 Grok —— 等待浮层、结果头部与错误提示都用这个标签。 */
function aiProviderLabel(mode) {
  const m = String(mode || '').toLowerCase();
  if (m === 'deepseek') return 'DeepSeek API';
  if (m === 'api') return 'xAI API';
  if (m === 'native') return 'X 站内 Grok';
  if (m === 'page') return 'X 站内 Grok（页面模式）';
  return 'Grok';
}

function commentMaxTokens(count) {
  // 5 条候选 700 token 容易截断；按条数放宽，10 条最多 2400
  return Math.min(2400, 320 + (Number(count) || 5) * 180);
}

/* 网页 Grok 会把思考过程 / 用户气泡 / 侧栏按钮一起渲染。
 * 1.3.2：整页 innerText 必须先 cleanPageAnswer 去掉噪声，才允许进入解析；
 * 按行兜底也换成 parsePageAnswer（只认清洗后的回答，不接受 UI 词）。 */
function parsePageText(r, kind, count) {
  const cleanAll = TapeAI.cleanPageAnswer((r && r.allText) || '');
  const tries = [r && r.text]
    .concat((r && r.candidates) || [])
    .concat([cleanAll])
    .filter((x) => typeof x === 'string' && x.trim());
  for (const t of tries) {
    const hit = TapeAI.extractJsonLoose(t, kind);
    if (!hit) continue;
    const out = kind === 'verdict' ? TapeAI.parseVerdict(hit.text) : TapeAI.parseThreeComments(hit.text, count);
    const good = kind === 'verdict' ? !!out.parsed : out.length > 0;
    if (good) return { out, strict: true, text: t };
  }
  // 兜底优先只用「回答块」本身（最纯），不够才拼上候选与清洗后的全文，
  // 避免侧栏/提示词把引号列表的后 3 条挤掉。
  const primary = String((r && r.text) || '').trim();
  const raw = primary || tries.join('\n');
  let out = TapeAI.parsePageAnswer(raw, kind, count);
  const empty = Array.isArray(out) ? !out.length : (!out || out.parsed === false);
  if (empty && primary && tries.length > 1) out = TapeAI.parsePageAnswer(tries.join('\n'), kind, count);
  return { out, strict: false, text: raw };
}

function pageDiagnostics(r) {
  return {
    mode: r && r.mode,
    promptSent: !!(r && r.promptSent !== false),
    hasAnswer: !!(r && r.hasAnswer !== false && !r.noAnswer),
    stable: (r && r.stable) || null,
    changed: r ? r.changed !== false : null,
    submitBy: (r && r.submitBy) || null,
    answerPreview: String((r && (r.text || r.allText)) || '').slice(0, 160)
  };
}

function messagesFor(kind, payload, cfg) {
  return kind === 'verify'
    ? TapeAI.buildVerifyMessages(payload.url || '', cfg.verifyPrompt)
    : TapeAI.buildCommentMessages(payload.text || '', cfg.commentPrompt, undefined, cfg.commentStyle);
}

/* 统一的 Grok 调用入口：API 模式 / 页面模式对上层透明 */
async function runGrok(messages, maxTokens, cfg, kind, postText) {
  const c = cfg || await getGrokConfig();
  const mode = TapeAI.pickGrokMode(c);
  // 1.5.3：deepseek 与 api 共用同一段「后台直连 → 文本 → 本机解析」链路
  if (mode === 'api' || mode === 'deepseek') {
    const r = await callGrok(messages, maxTokens, c);
    return Object.assign({}, r, { mode });
  }
  // 1.4.18：页面模式的 AI 评论也改用无角色/无矛盾指令的提示词（保留任务标记与 JSON 输出）
  const prompt = (kind === 'comments' && postText !== undefined)
    ? TapeAI.buildPageCommentPrompt(postText, c.commentPrompt, c.pagePromptExtra, c.commentCount, c.commentStyle)
    : TapeAI.buildPagePrompt(messages, c.pagePromptExtra);
  const r = await callGrokPage(prompt, c, 'auto');
  if (r.prepared) return { prepared: true, mode: 'page', prompt, endpoint: r.url, note: r.note || '' };
  return {
    text: r.text || '',
    allText: r.allText || '',
    candidates: r.candidates || [],
    model: 'x.com Grok（页面模式）',
    protocol: 'page',
    mode: 'page',
    endpoint: r.url,
    submitBy: r.submitBy,
    stable: r.stable,
    changed: r.changed,
    hasAnswer: r.hasAnswer,
    promptSent: r.promptSent,
    noAnswer: r.noAnswer
  };
}

function localOut(local) {
  return {
    status: local.status,
    tier: local.tier || null,
    viaGateway: local.viaGateway || null,
    normalized: local.normalized || null,
    site: local.site || null,
    risks: local.risks || [],
    error: local.error || null
  };
}

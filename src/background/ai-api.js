async function callGrok(messages, maxTokens, cfgIn) {
  const cfg = cfgIn || await getGrokConfig();
  /* 1.5.3：同一个函数按 aiProvider 服务两家；选 DeepSeek 时完全不碰 xAI 的
   * Key / 模型 / 网关，也不降级到 X 页面，错误直接指向 DeepSeek 设置。 */
  const ds = cfg.aiProvider === 'deepseek';
  const providerName = ds ? 'DeepSeek' : 'xAI';
  const key = String((ds ? cfg.deepseekApiKey : cfg.grokApiKey) || '').trim();
  if (!key) throw new Error('还没有填 ' + providerName + ' API Key。请点插件图标 →「AI 设置」填入 Key（只存在本机，不会上传）。');
  if (typeof TapeAI === 'undefined') throw new Error('共享逻辑未加载，请在 chrome://extensions 重新加载扩展。');

  const endpoint = ds ? deepseekEndpoint(cfg) : grokEndpoint(cfg);
  const protocol = ds ? 'chat' : cfg.grokProtocol;
  const body = ds ? deepseekBody(cfg, messages, maxTokens) : grokBody(cfg, messages, maxTokens);
  let resp;
  try {
    resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify(body)
    });
  } catch (e) {
    throw new Error('无法连接 ' + endpoint + '（' + String(e && e.message || e) + '）。' +
      (ds ? '请检查接口地址与网络；DeepSeek 官方地址是 https://api.deepseek.com。'
          : '国内网络通常需要代理；也可以在设置里换用兼容网关地址。'));
  }
  const raw = await resp.text();
  if (!resp.ok) throw new Error(grokFriendlyError(resp.status, raw, ds));
  let data;
  try { data = JSON.parse(raw); } catch (e) { throw new Error('接口返回的不是 JSON：' + raw.slice(0, 120)); }
  const text = grokText(data, protocol);
  if (!text) throw new Error(ds
    ? 'DeepSeek 返回了空内容。可关掉「强制 JSON 输出」，或换一个模型 ID 后重试。'
    : '接口返回了空内容，请把「接口协议」切换成另一项后重试。');
  return {
    text,
    model: ds ? String(cfg.deepseekModel || DEEPSEEK_DEFAULTS.deepseekModel) : cfg.grokModel,
    protocol, endpoint,
    // 1.5.39：API 支持时把 token 用量回传，供候选面板展示；不支持则 null。
    usage: (data && data.usage) || null
  };
}

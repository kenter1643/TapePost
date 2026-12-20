const GROK_DEFAULTS = {
  grokProtocol: 'chat',              // chat = /chat/completions（OpenAI 兼容）；responses = /responses
  grokBaseUrl: 'https://api.x.ai/v1',
  grokModel: 'grok-4.3',             // 2026-11 官方在售；grok-3 / grok-4-fast-* 已于 2026-05-15 退役
  grokTemperature: 0.7,
  // 1.4.11：AI 评论快速模式（默认开）—— 不思考、不并排对比、拿到答案即收尾
  grokFastMode: true
};

/* 1.5.3：DeepSeek 官方 OpenAI 兼容接口（https://api-docs.deepseek.com）。
 * 官方 base_url 是 https://api.deepseek.com（也可填 /v1 或自填兼容网关），
 * 模型为 deepseek-v4-flash / deepseek-v4-pro；旧的 deepseek-chat / deepseek-reasoner
 * 已于 2026-07-24 弃用。这些键与 xAI 的 Key 完全分开存，互不覆盖。 */
const DEEPSEEK_DEFAULTS = {
  deepseekApiKey: '',
  deepseekBaseUrl: 'https://api.deepseek.com',
  deepseekModel: 'deepseek-v4-flash',
  deepseekTemperature: 0.7,
  deepseekJsonMode: true             // 官方模型支持 JSON Output；兼容网关可在设置里关掉
};
function grokEndpoint(cfg) {
  const base = String(cfg.grokBaseUrl || GROK_DEFAULTS.grokBaseUrl).replace(/\/+$/, '');
  return base + (cfg.grokProtocol === 'responses' ? '/responses' : '/chat/completions');
}

/* 1.5.3：DeepSeek 端点。用户可能填官方根地址、/v1，或干脆填完整的
 * /chat/completions，三种写法都归一成同一个可用 URL。 */
function deepseekEndpoint(cfg) {
  const base = String(cfg.deepseekBaseUrl || DEEPSEEK_DEFAULTS.deepseekBaseUrl).trim().replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(base)) return base;
  return base + '/chat/completions';
}

function deepseekBody(cfg, messages, maxTokens) {
  const model = String(cfg.deepseekModel || DEEPSEEK_DEFAULTS.deepseekModel).trim();
  const temperature = Number(cfg.deepseekTemperature);
  const temp = isFinite(temperature) ? Math.min(1, Math.max(0, temperature)) : 0.7;
  let msgs = messages || [];
  const body = { model, messages: msgs, temperature: temp, max_tokens: maxTokens || 700, stream: false };
  // 两个 AI 功能都要求 JSON；官方模型支持 response_format，兼容网关可关掉
  if (cfg.deepseekJsonMode !== false) {
    body.response_format = { type: 'json_object' };
    /* DeepSeek 官方 JSON Output 要求提示词里出现 "json" 字样，否则可能返回空 content。
     * 默认提示词与 SYSTEM_HINT 都带 JSON，但用户可自定义提示词，所以这里做一次兜底。 */
    const hasJsonWord = msgs.some((m) => /json/i.test(String((m && m.content) || '')));
    if (!hasJsonWord) {
      msgs = [{ role: 'system', content: '请严格用 JSON 格式输出（JSON only）。' }].concat(msgs);
      body.messages = msgs;
    }
  }
  return body;
}

function grokBody(cfg, messages, maxTokens) {
  const model = cfg.grokModel || GROK_DEFAULTS.grokModel;
  const temperature = Number(cfg.grokTemperature);
  const temp = isFinite(temperature) ? Math.min(1, Math.max(0, temperature)) : 0.7;
  if (cfg.grokProtocol === 'responses') {
    const instructions = messages.filter(m => m.role === 'system').map(m => m.content).join('\n');
    const input = messages.filter(m => m.role !== 'system').map(m => m.content).join('\n\n');
    return {
      model, input, instructions, temperature: temp,
      max_output_tokens: maxTokens || 700, stream: false, store: false
    };
  }
  return { model, messages, temperature: temp, max_tokens: maxTokens || 700, stream: false };
}

function grokText(data, protocol) {
  if (!data) return '';
  if (protocol === 'responses') {
    if (typeof data.output_text === 'string' && data.output_text) return data.output_text;
    const out = data.output || [];
    const chunks = [];
    out.forEach((o) => (o && o.content || []).forEach((c) => {
      if (c && (c.type === 'output_text' || c.type === 'text') && c.text) chunks.push(c.text);
    }));
    return chunks.join('\n');
  }
  try { return data.choices[0].message.content || ''; } catch (e) { return ''; }
}

function grokFriendlyError(status, bodyText, isDeepseek) {
  const provider = isDeepseek ? 'DeepSeek' : 'xAI';
  let detail = '';
  try {
    const j = JSON.parse(bodyText);
    detail = (j && (j.error && (j.error.message || j.error) || j.message)) || '';
  } catch (e) { detail = String(bodyText || '').slice(0, 160); }
  detail = String(detail).slice(0, 220);
  if (status === 401 || status === 403) return 'API Key 无效或没有权限（HTTP ' + status + '）。请到设置里重新填写 ' + provider + ' Key。' + (detail ? ' ' + detail : '');
  if (status === 404) return '接口或模型不存在（HTTP 404）。请检查「接口地址 / 模型 ID」，' +
    (isDeepseek ? 'DeepSeek 官方模型是 deepseek-v4-flash / deepseek-v4-pro，默认地址 https://api.deepseek.com。'
                : '当前默认模型是 grok-4.3。');
  if (status === 429) return '调用太频繁或额度不足（HTTP 429）。稍等片刻再试，或到' +
    (isDeepseek ? ' platform.deepseek.com 查看余额。' : ' console.x.ai 查看额度。');
  if (status >= 500) return provider + ' 服务端暂时不可用（HTTP ' + status + '），请稍后重试。';
  return '请求失败（HTTP ' + status + '）' + (detail ? '：' + detail : '');
}


if (typeof module !== 'undefined' && module.exports) {
  module.exports = { grokEndpoint, deepseekEndpoint, grokBody, deepseekBody, grokText, grokFriendlyError };
}

/*
 * TapePost · X 智能互动助手 V2.0 功能集 / 插件 1.5.41
 * search-service.js —— 可插拔联网检索服务（独立模块）
 * ---------------------------------------------------------------
 * UMD：后台 service worker 里 importScripts('search-service.js') 挂
 * window.SearchService；Node 里可 require 做离线断言。
 *
 * 设计要点：
 *   1) provider 可插拔：none / aiBrowse（复用已配置 AI 端点，无需新域名）/
 *      tavily / serper / brave / bing / custom，后续加搜索 API 只需注册一个适配器；
 *   2) 只有用户在深度模式主动生成时才调用，端点与 Key 全部由用户自填，
 *      不内置任何 Key、不硬编码第三方主机到 host_permissions；
 *   3) 新增域名走扩展已有的 optional_host_permissions（HTTPS 通配），
 *      由后台在用户保存配置时请求可选授权，不改 34 条权限基线；
 *   4) AbortController 超时 + 外部取消 + 异常降级，失败一定返回明确原因；
 *   5) API Key 绝不进入日志、错误信息或返回给页面的诊断对象。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SearchService = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PROVIDERS = {
    none: { label: '未配置', origin: '' },
    aiBrowse: { label: '复用已配置 AI 端点', origin: '' },
    tavily: { label: 'Tavily', origin: 'https://api.tavily.com/*', endpoint: 'https://api.tavily.com/search' },
    serper: { label: 'Serper', origin: 'https://google.serper.dev/*', endpoint: 'https://google.serper.dev/search' },
    brave: { label: 'Brave Search', origin: 'https://api.search.brave.com/*', endpoint: 'https://api.search.brave.com/res/v1/web/search' },
    bing: { label: 'Bing Web Search', origin: 'https://api.bing.microsoft.com/*', endpoint: 'https://api.bing.microsoft.com/v7.0/search' },
    custom: { label: '自定义端点', origin: '' }
  };

  /* provider 统一按小写匹配后回填规范键（aiBrowse 含大写 B）。
   * 历史坑：直接 toLowerCase() 会让 'aiBrowse' 永远匹配不上 PROVIDERS /
   * requestFor 里的分支，深度模式被误判成「未配置检索服务」。 */
  var PROVIDER_KEYS = ['none', 'aiBrowse', 'tavily', 'serper', 'brave', 'bing', 'custom'];
  function providerKey(v) {
    var k = String(v == null ? 'none' : v).toLowerCase();
    for (var i = 0; i < PROVIDER_KEYS.length; i++) {
      if (PROVIDER_KEYS[i].toLowerCase() === k) return PROVIDER_KEYS[i];
    }
    return 'none';
  }

  var PRESET_ENDPOINTS = {
    tavily: 'https://api.tavily.com/search',
    serper: 'https://google.serper.dev/search',
    brave: 'https://api.search.brave.com/res/v1/web/search',
    bing: 'https://api.bing.microsoft.com/v7.0/search'
  };

  /* 权威来源排序：官方 / 政府 / 学术 / 主流媒体优先，社媒与聚合站靠后。 */
  var TRUSTED_RE = /(?:\.gov\b|\.edu\b|\.org\b|reuters\.com|bloomberg\.com|apnews\.com|bbc\.com|nature\.com|science\.org|ieee\.org|arxiv\.org|sec\.gov|stats\.gov|worldbank\.org|oecd\.org|imf\.org|github\.io|\.edu\.cn|gov\.cn)/i;
  var LOW_TRUST_RE = /(?:reddit\.com|quora\.com|medium\.com|zhihu\.com|weibo\.com|pinterest\.com|facebook\.com|tiktok\.com)/i;

  function text(v, cap) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, cap || 300);
  }
  function redact(s, keys) {
    var out = String(s == null ? '' : s);
    (keys || []).forEach(function (k) {
      if (!k || String(k).length < 6) return;
      out = out.split(String(k)).join('***');
    });
    return out.replace(/(?:sk-|Bearer\s+)[A-Za-z0-9_\-]{12,}/gi, '***');
  }
  function httpsOnly(u) {
    var s = String(u || '').trim();
    return /^https:\/\/[^\s/]+/i.test(s) ? s : '';
  }
  function originOf(u) {
    var m = /^(https:\/\/[^/\s]+)/i.exec(String(u || ''));
    return m ? m[1] + '/*' : '';
  }
  function endpointFor(cfg) {
    var p = providerKey(cfg && cfg.provider);
    var custom = httpsOnly(cfg && cfg.endpoint);
    return custom || PRESET_ENDPOINTS[p] || '';
  }
  function needOrigin(cfg) {
    var p = PROVIDERS[providerKey(cfg && cfg.provider)];
    if (!p) return '';
    if (p.origin) return p.origin;
    if (providerKey(cfg && cfg.provider) === 'custom') return originOf(cfg && cfg.endpoint);
    return '';
  }

  function normalizeItems(data, provider) {
    var raw = [];
    if (Array.isArray(data)) raw = data;
    else if (data && Array.isArray(data.results)) raw = data.results;
    else if (data && Array.isArray(data.organic)) raw = data.organic;
    else if (data && data.web && Array.isArray(data.web.results)) raw = data.web.results;
    else if (data && data.webPages && Array.isArray(data.webPages.value)) raw = data.webPages.value;
    else if (data && Array.isArray(data.items)) raw = data.items;
    else if (data && Array.isArray(data.data)) raw = data.data;
    else if (data && typeof data === 'object') {
      // aiBrowse：模型返回 [{title,url,snippet}] 或 {items:[...]}
      if (Array.isArray(data.items)) raw = data.items;
      else if (Array.isArray(data.sources)) raw = data.sources;
    }
    var seen = {}, out = [];
    for (var i = 0; i < raw.length && out.length < 20; i++) {
      var r = raw[i] || {};
      var title = text(r.title || r.name || r.heading, 160);
      var url = text(r.url || r.link || r.href, 220);
      var snippet = text(r.snippet || r.content || r.description || r.body || r.summary, 400);
      if (!title && !snippet) continue;
      if (!/^https?:\/\//i.test(url)) url = '';
      var key = (url || title).toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;
      out.push({ title: title || snippet.slice(0, 60), url: url, snippet: snippet, provider: provider });
    }
    return out;
  }

  function rank(items) {
    return items.map(function (r, i) {
      var score = 20 - i;
      if (TRUSTED_RE.test(r.url)) score += 30;
      if (LOW_TRUST_RE.test(r.url)) score -= 15;
      if (/\b(?:report|study|whitepaper|official|annual|statistics|数据|报告|研究)\b/i.test(r.title)) score += 6;
      return Object.assign({}, r, { score: score });
    }).sort(function (a, b) { return b.score - a.score; });
  }

  function requestFor(cfg, query) {
    var p = providerKey(cfg.provider);
    var url = endpointFor(cfg);
    var key = String(cfg.apiKey || '');
    var n = Math.max(1, Math.min(10, parseInt(cfg.maxResults, 10) || 5));
    var q = text(query, 200);
    var base = { url: url, method: 'GET', headers: {}, body: null };
    if (p === 'tavily') {
      base.method = 'POST';
      base.headers = { 'Content-Type': 'application/json' };
      base.body = JSON.stringify({ api_key: key, query: q, max_results: n, search_depth: 'basic' });
    } else if (p === 'serper') {
      base.method = 'POST';
      base.headers = { 'Content-Type': 'application/json', 'X-API-KEY': key };
      base.body = JSON.stringify({ q: q, num: n });
    } else if (p === 'brave') {
      base.url = url + '?q=' + encodeURIComponent(q) + '&count=' + n;
      base.headers = { 'Accept': 'application/json', 'X-Subscription-Token': key };
    } else if (p === 'bing') {
      base.url = url + '?q=' + encodeURIComponent(q) + '&count=' + n;
      base.headers = { 'Ocp-Apim-Subscription-Key': key };
    } else if (p === 'custom') {
      base.method = cfg.method === 'GET' ? 'GET' : 'POST';
      if (base.method === 'GET') base.url = url + (url.indexOf('?') === -1 ? '?' : '&') + 'q=' + encodeURIComponent(q);
      else {
        base.headers = { 'Content-Type': 'application/json' };
        base.body = JSON.stringify({ query: q, q: q, maxResults: n });
      }
      if (key) base.headers.Authorization = 'Bearer ' + key;
    } else if (p === 'aiBrowse') {
      // 复用用户在 AI 设置里已填的端点；不发到任何新域名。
      base.method = 'POST';
      base.headers = { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + String(cfg.aiKey || '') };
      base.body = JSON.stringify({
        model: String(cfg.aiModel || ''),
        temperature: 0.2,
        messages: [
          { role: 'system', content: '你只输出一个 JSON 数组，元素形如 {"title":"","url":"","snippet":""}。不要解释、不要 Markdown。没有可靠来源时返回空数组。' },
          { role: 'user', content: '针对以下主题，列出你确有把握的公开背景资料、官方文件或权威统计（最多 ' + n + ' 条），每条必须给出真实可访问的 URL 与一句摘要；无法确认出处的内容一律不要写，宁可返回空数组：' + q }
        ]
      });
    }
    return base;
  }

  function parseAiBrowse(data) {
    var s = '';
    if (data && data.choices && data.choices[0] && data.choices[0].message) s = data.choices[0].message.content || '';
    else if (data && data.output_text) s = data.output_text;
    else if (typeof data === 'string') s = data;
    s = String(s || '').replace(/^\s*```(?:json)?\s*/im, '').replace(/```\s*$/m, '').trim();
    var a = s.indexOf('['), b = s.lastIndexOf(']');
    if (a === -1 || b <= a) return [];
    try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { return []; }
  }

  /* 主入口。opts: {fetchImpl, signal, now}
   * 返回 {ok, items, provider, latencyMs, error, degraded, note, endpoint}
   * error 已脱敏，绝不含 Key。 */
  async function search(query, cfg, opts) {
    var started = Date.now();
    opts = opts || {};
    var c = cfg && typeof cfg === 'object' ? cfg : {};
    var p = providerKey(c.provider);
    var q = text(query, 200);
    var secretKeys = [c.apiKey, c.aiKey];
    var base = {
      ok: false, items: [], provider: p, latencyMs: 0, error: '', degraded: true,
      note: '', endpoint: '', query: q
    };
    if (!PROVIDERS[p] || p === 'none') {
      base.error = '未配置检索服务';
      base.note = '深度模式已自动降级为快速模式（不联网检索）';
      return base;
    }
    if (!q) {
      base.error = '没有可检索的关键词';
      base.note = '已降级为快速模式';
      return base;
    }
    var req;
    try { req = requestFor(c, q); } catch (e) {
      base.error = redact(String(e && e.message || e), secretKeys);
      return base;
    }
    if (p === 'aiBrowse') req.url = httpsOnly(c.aiEndpoint);
    if (!req.url) {
      base.error = p === 'aiBrowse' ? '没有可用的 AI 接口地址' : '检索端点不是合法的 HTTPS 地址';
      base.note = '已降级为快速模式';
      return base;
    }
    base.endpoint = originOf(req.url);

    var fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
    if (!fetchImpl) { base.error = '当前环境不支持网络请求'; return base; }

    var timeoutMs = Math.max(2000, Math.min(60000, parseInt(c.timeoutMs, 10) || 12000));
    var controller = null, timer = 0;
    try {
      if (typeof AbortController === 'function') controller = new AbortController();
    } catch (e) {}
    var signal = opts.signal || (controller ? controller.signal : undefined);
    timer = setTimeout(function () { try { controller && controller.abort(); } catch (e) {} }, timeoutMs);

    try {
      var init = { method: req.method, headers: req.headers, signal: signal };
      if (req.body) init.body = req.body;
      var res = await fetchImpl(req.url, init);
      if (!res || !res.ok) {
        base.error = '检索服务返回 HTTP ' + (res && res.status != null ? res.status : '未知');
        base.note = '已降级为快速模式，可到「智能互动设置」测试检索配置';
        return base;
      }
      var raw = await res.text();
      var data = null;
      try { data = JSON.parse(raw); } catch (e) { data = raw; }
      var items = (p === 'aiBrowse') ? normalizeItems(parseAiBrowse(data), p) : normalizeItems(data, p);
      items = rank(items).slice(0, Math.max(1, Math.min(10, parseInt(c.maxResults, 10) || 5)));
      if (!items.length) {
        base.error = '检索没有返回可用结果';
        base.note = '已降级为快速模式';
        return base;
      }
      items = items.map(function (r) {
        return { title: r.title, url: r.url, snippet: r.snippet, provider: r.provider, score: r.score,
          verified: false };   // 一律标注未核实，不得当确定事实
      });
      base.ok = true;
      base.degraded = false;
      base.items = items;
      base.note = p === 'aiBrowse'
        ? '由已配置的 AI 端点提供背景线索，未经独立核实，仅供参考'
        : '检索摘要仅供参考，未经独立核实';
      base.latencyMs = Date.now() - started;
      return base;
    } catch (e) {
      var msg = String(e && e.name === 'AbortError' ? '检索超时' : (e && e.message || e));
      base.error = redact(msg, secretKeys);
      base.note = '已降级为快速模式';
      base.latencyMs = Date.now() - started;
      return base;
    } finally {
      try { if (timer) clearTimeout(timer); } catch (e) {}
    }
  }

  /* 给面板展示的来源清单（不含 Key、不含请求头）。 */
  function publicSources(r) {
    if (!r || !Array.isArray(r.items)) return [];
    return r.items.map(function (x) {
      return { title: text(x.title, 120), url: text(x.url, 200), snippet: text(x.snippet, 200) };
    });
  }

  return {
    PROVIDERS: PROVIDERS,
    PRESET_ENDPOINTS: PRESET_ENDPOINTS,
    text: text,
    redact: redact,
    httpsOnly: httpsOnly,
    originOf: originOf,
    endpointFor: endpointFor,
    needOrigin: needOrigin,
    providerKey: providerKey,
    requestFor: requestFor,
    normalizeItems: normalizeItems,
    rank: rank,
    parseAiBrowse: parseAiBrowse,
    search: search,
    publicSources: publicSources
  };
});

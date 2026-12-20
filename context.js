/*
 * TapeOut 涨粉神器 · 智能互动设置页（1.5.41 / V2.0 功能集）
 * ---------------------------------------------------------------
 * 只读本机配置 + 写本机配置；不访问 X 页面、不读凭证、不打印 Key。
 * 所有交互用事件委托，避免 MV3 扩展页的 inline handler CSP 限制。
 */
(function () {
  'use strict';

  var Core = (typeof CtxCore !== 'undefined' && CtxCore) ? CtxCore : null;
  var DEFAULTS = Core ? Core.DEFAULTS : {
    enabled: true, mode: 'fast', commentLimit: 20, maxChars: 180,
    includeStyles: true, includeStrategy: true, nativeCompact: true,
    captureTimeoutMs: 900, contextBudget: 7000,
    weights: { match: 30, insight: 25, empathy: 20, differentiation: 15, engagement: 10 },
    search: { provider: 'none', endpoint: '', model: '', timeoutMs: 12000, maxResults: 5 }
  };
  var DIMS = Core ? Core.WEIGHT_DIMS : Object.keys(DEFAULTS.weights).map(function (k, i) {
    return { key: k, label: ['原文理解与观点匹配', '增量信息与专业洞察', '情绪价值与同频共鸣',
      '评论区差异化分析', '互动引导与表达技巧'][i], def: DEFAULTS.weights[k] };
  });
  var VARS = Core ? Core.VARIABLES : [];

  function $(id) { return document.getElementById(id); }
  function val(id) { var e = $(id); return e ? e.value : ''; }
  function checked(id) { var e = $(id); return !!(e && e.checked); }
  function setVal(id, v) { var e = $(id); if (e) e.value = String(v == null ? '' : v); }
  function setChecked(id, v) { var e = $(id); if (e) e.checked = !!v; }
  function intVal(id, def) { var n = parseInt(val(id), 10); return isFinite(n) ? n : def; }

  function status(msg, kind) {
    var e = $('status');
    if (!e) return;
    e.textContent = msg;
    e.className = 'status' + (kind ? ' ' + kind : '');
  }
  function searchStatus(msg, kind) {
    var e = $('searchStatus');
    if (!e) return;
    e.textContent = msg;
    e.className = 'status' + (kind ? ' ' + kind : '');
  }

  function send(type, extra) {
    return new Promise(function (resolve) {
      var msg = Object.assign({ type: type }, extra || {});
      try {
        chrome.runtime.sendMessage(msg, function (r) {
          void (chrome.runtime && chrome.runtime.lastError);
          resolve(r || { ok: false, error: '后台没有响应' });
        });
      } catch (e) { resolve({ ok: false, error: String(e && e.message || e) }); }
    });
  }

  /* ---------- 版本（动态读 manifest，失败用兜底） ---------- */
  try {
    var v = chrome.runtime.getManifest().version;
    var e = $('ctxVer');
    if (e && v) e.textContent = 'v' + v;
  } catch (err) {
    try { var e2 = $('ctxVer'); if (e2) e2.textContent = 'v1.5.65'; } catch (e3) {}
  }

  /* ---------- 权重行 / 变量表（一次性生成） ---------- */
  function buildWeightRows() {
    var box = $('weightRows');
    if (!box) return;
    box.innerHTML = '';
    DIMS.forEach(function (d) {
      var row = document.createElement('div');
      row.className = 'wrow';
      var label = document.createElement('span');
      label.textContent = d.label;
      var input = document.createElement('input');
      input.type = 'range'; input.min = '0'; input.max = '100'; input.step = '1';
      input.id = 'w_' + d.key; input.setAttribute('data-weight', d.key);
      input.value = String(d.def);
      var out = document.createElement('output');
      out.id = 'wo_' + d.key; out.textContent = d.def + '%';
      row.appendChild(label); row.appendChild(input); row.appendChild(out);
      box.appendChild(row);
    });
  }

  function buildVarTable() {
    var tbody = $('varTable'), chips = $('varChips');
    if (tbody) tbody.innerHTML = '';
    if (chips) chips.innerHTML = '';
    VARS.forEach(function (v) {
      if (chips) {
        var chip = document.createElement('button');
        chip.type = 'button'; chip.className = 'chip';
        chip.setAttribute('data-var', v.key); chip.title = '复制 ' + v.key;
        chip.textContent = v.key + ' · ' + v.label;
        chips.appendChild(chip);
      }
      if (tbody) {
        var tr = document.createElement('tr');
        var c1 = document.createElement('td'), code = document.createElement('code');
        code.textContent = v.key; c1.appendChild(code);
        var c2 = document.createElement('td'); c2.textContent = v.label;
        var c3 = document.createElement('td'); c3.className = 'pcell'; c3.textContent = v.p;
        var c4 = document.createElement('td'); c4.textContent = v.desc;
        tr.appendChild(c1); tr.appendChild(c2); tr.appendChild(c3); tr.appendChild(c4);
        tbody.appendChild(tr);
      }
    });
  }

  function refreshWeightTotal() {
    var sum = 0;
    DIMS.forEach(function (d) {
      var el = $('w_' + d.key), out = $('wo_' + d.key);
      var n = el ? parseInt(el.value, 10) : d.def;
      if (!isFinite(n)) n = d.def;
      if (out) out.textContent = n + '%';
      sum += n;
    });
    var box = $('weightTotal');
    if (!box) return;
    box.textContent = sum === 100
      ? '当前合计 100% ✓ 保存后按此比例分配篇幅与用力'
      : '当前合计 ' + sum + '% —— 保存时会自动按比例归一到 100%（不会丢弃你的相对偏好）';
    box.className = 'total' + (sum === 100 ? '' : ' bad');
  }

  /* ---------- 表单读 / 写 ---------- */
  function fill(config, enabled) {
    var c = config || DEFAULTS;
    var s = c.search || DEFAULTS.search;
    setChecked('cfgEnabled', enabled !== false && c.enabled !== false);
    setVal('cfgMode', c.mode || 'fast');
    setVal('cfgCommentLimit', c.commentLimit);
    setVal('cfgCaptureTimeoutMs', c.captureTimeoutMs);
    setVal('cfgContextBudget', c.contextBudget);
    setVal('cfgMaxChars', c.maxChars);
    setChecked('cfgIncludeStrategy', c.includeStrategy !== false);
    setChecked('cfgIncludeStyles', c.includeStyles !== false);
    setChecked('cfgNativeCompact', c.nativeCompact !== false);
    DIMS.forEach(function (d) {
      var w = (c.weights && c.weights[d.key] != null) ? c.weights[d.key] : d.def;
      setVal('w_' + d.key, w);
    });
    setVal('searchProvider', s.provider || 'none');
    setVal('searchEndpoint', s.endpoint || '');
    setVal('searchModel', s.model || '');
    setVal('searchTimeoutMs', s.timeoutMs);
    setVal('searchMaxResults', s.maxResults);
    var hint = $('keyHint');
    if (hint) hint.textContent = s.hasKey ? '已保存 Key（留空表示不修改）' : '未保存 Key';
    refreshWeightTotal();
    syncProviderFields();
  }

  function collect() {
    var weights = {};
    DIMS.forEach(function (d) { weights[d.key] = intVal('w_' + d.key, d.def); });
    return {
      enabled: checked('cfgEnabled'),
      mode: val('cfgMode') || 'fast',
      commentLimit: intVal('cfgCommentLimit', 20),
      captureTimeoutMs: intVal('cfgCaptureTimeoutMs', 900),
      contextBudget: intVal('cfgContextBudget', 7000),
      maxChars: intVal('cfgMaxChars', 180),
      includeStrategy: checked('cfgIncludeStrategy'),
      includeStyles: checked('cfgIncludeStyles'),
      nativeCompact: checked('cfgNativeCompact'),
      weights: weights,
      search: {
        provider: val('searchProvider') || 'none',
        endpoint: val('searchEndpoint').trim(),
        model: val('searchModel').trim(),
        timeoutMs: intVal('searchTimeoutMs', 12000),
        maxResults: intVal('searchMaxResults', 5),
        method: 'POST'
      }
    };
  }

  function syncProviderFields() {
    var p = val('searchProvider');
    var needEndpoint = (p === 'custom');
    var needKey = ['tavily', 'serper', 'brave', 'bing'].indexOf(p) !== -1;
    var ep = $('searchEndpoint'), key = $('searchKey');
    if (ep) ep.placeholder = needEndpoint ? '必填，例如 https://your-search.example/api' : '留空＝使用所选服务的官方地址';
    if (key) key.placeholder = needKey ? '填入该服务的 API Key' : '此模式通常不需要 Key';
  }

  /* ---------- 动作 ---------- */
  async function load() {
    buildWeightRows();
    buildVarTable();
    var r = await send('CTX_CONFIG_GET');
    if (!r || !r.ok) { status('读取配置失败：' + String((r && r.error) || '后台无响应'), 'err'); return; }
    fill(r.config, r.enabled);
    status('已读取本机配置。改动后请点「保存全部设置」。', 'ok');
  }

  async function save(clearKey) {
    status('正在保存…');
    var cfg = collect();
    var payload = { config: cfg };
    var k = val('searchKey');
    if (clearKey === true) payload.clearKey = true;
    else if (k) payload.apiKey = k;
    var r = await send('CTX_CONFIG_SET', payload);
    if (!r || !r.ok) { status('保存失败：' + String((r && r.error) || '后台无响应'), 'err'); return; }
    fill(r.config, r.enabled);
    var keyEl = $('searchKey'); if (keyEl) keyEl.value = '';
    status('已保存到本机 ✓ 下次点「AI 评论」立即生效（已打开的 X 页面不用刷新）。', 'ok');
  }

  async function testSearch() {
    searchStatus('正在测试检索（最多等你在上面设定的超时时间）…');
    var cfg = collect();
    var k = val('searchKey');
    var r = await send('CTX_SEARCH_TEST', {
      query: 'TapeOut 生态 最新进展 官方数据',
      config: { search: cfg.search },
      apiKey: k || undefined
    });
    var box = $('searchSources');
    if (box) box.innerHTML = '';
    if (!r || !r.ok) {
      searchStatus('测试未通过：' + String((r && (r.error || r.note)) || '后台无响应') +
        '。深度模式会自动降级为快速模式。', 'err');
      return;
    }
    searchStatus('检索成功：' + (r.items || []).length + ' 条结果 · ' +
      (r.provider || '') + ' · ' + (r.latencyMs || 0) + ' ms。' + (r.note || ''), 'ok');
    if (box) {
      (r.items || []).forEach(function (x) {
        var li = document.createElement('li');
        if (x.url) {
          var a = document.createElement('a');
          a.href = x.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
          a.textContent = x.title || x.url; li.appendChild(a);
        } else li.textContent = x.title || '';
        if (x.snippet) li.appendChild(document.createTextNode(' — ' + x.snippet));
        box.appendChild(li);
      });
    }
  }

  async function requestPerm() {
    var cfg = collect();
    var r = await send('CTX_PERMISSION_REQUEST', {
      config: { provider: cfg.search.provider, endpoint: cfg.search.endpoint }
    });
    if (!r || !r.ok) { searchStatus('授权失败：' + String((r && r.error) || '后台无响应'), 'err'); return; }
    searchStatus(r.granted
      ? '已授权 ' + (r.origin || '该域名') + ' ✓ 深度模式现在可以检索。'
      : '未授权。' + (r.note || '深度模式会自动降级为快速模式。'), r.granted ? 'ok' : 'err');
  }

  /* ---------- 事件委托 ---------- */
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-weight')) refreshWeightTotal();
  });
  document.addEventListener('change', function (e) {
    if (e.target && e.target.id === 'searchProvider') syncProviderFields();
  });
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t) return;
    var id = t.id || '';
    if (id === 'saveAll') { e.preventDefault(); save(false); return; }
    if (id === 'resetAll') {
      e.preventDefault(); fill(DEFAULTS, true);
      status('已填回默认值，尚未保存 —— 点「保存全部设置」才会生效。'); return;
    }
    if (id === 'resetWeights') {
      e.preventDefault();
      DIMS.forEach(function (d) { setVal('w_' + d.key, d.def); });
      refreshWeightTotal(); status('权重已恢复默认，记得保存。'); return;
    }
    if (id === 'testSearch') { e.preventDefault(); testSearch(); return; }
    if (id === 'requestPerm') { e.preventDefault(); requestPerm(); return; }
    if (id === 'clearKey') {
      e.preventDefault(); save(true); return;
    }
    var v = t.getAttribute && t.getAttribute('data-var');
    if (v) {
      e.preventDefault();
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(v).then(function () {
            status('已复制 ' + v + '，可粘贴到「X 一键评论提示词」里。', 'ok');
          }).catch(function () { status('复制失败，请手动选中变量名复制。', 'err'); });
        } else status(v);
      } catch (err) { status('复制失败，请手动选中变量名复制。', 'err'); }
    }
  });

  load();
})();

/* TapeOut 多站视频下载 · 纯逻辑层（UMD，不碰 DOM / chrome / 网络）
 * 浏览器挂 window.VdlCore；Node 可 require() 做离线自检。
 * 所有站点判断、URL 归一化、daemon 状态与历史合并都放这里，页面只负责渲染。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.VdlCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DEFAULT_PORT = 7799;          // 与小耳 VideoLab 的 7788 错开
  var DESTS = ['downloads', 'tapepost'];
  var SITES = [
    { id: 'x', label: 'X / Twitter', host: /(^|\.)(x|twitter)\.com$/i, mode: 'feed', referer: 'https://x.com/' },
    { id: 'youtube', label: 'YouTube', host: /(^|\.)youtube\.com$|(^|\.)youtu\.be$/i, mode: 'page', referer: 'https://www.youtube.com/' },
    { id: 'bilibili', label: 'B站', host: /(^|\.)(bilibili|b23)\.com$/i, mode: 'page', referer: 'https://www.bilibili.com/' },
    { id: 'douyin', label: '抖音', host: /(^|\.)(douyin|iesdouyin)\.com$/i, mode: 'direct', referer: 'https://www.douyin.com/' },
    { id: 'xiaohongshu', label: '小红书', host: /(^|\.)(xiaohongshu|xhslink)\.com$/i, mode: 'direct', referer: 'https://www.xiaohongshu.com/' }
  ];
  var POST_RE = /\/status\/\d+/i;

  function text(v, max) {
    var s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    return max && s.length > max ? s.slice(0, max) : s;
  }

  function hostname(url) {
    try { return (new URL(String(url))).hostname.toLowerCase(); } catch (e) { return ''; }
  }

  function siteOf(url) {
    var host = hostname(url);
    if (!host) return null;
    for (var i = 0; i < SITES.length; i++) {
      if (SITES[i].host.test(host)) return SITES[i];
    }
    return null;
  }

  function siteLabel(url) {
    var s = siteOf(url);
    return s ? s.label : '其他站点';
  }

  /* X 单条帖子页直接交给 daemon；时间线/主页需要页面注入找单帖；
   * 抖音/小红书反爬页要由页面抠真链后走 download-direct。 */
  function targetPlan(url) {
    var raw = String(url || '');
    var site = siteOf(raw);
    var mode = site ? site.mode : 'page';
    if (site && site.id === 'x' && POST_RE.test(raw)) mode = 'page';
    return {
      site: site ? site.id : 'other',
      label: site ? site.label : '其他站点',
      mode: mode,
      url: raw,
      referer: site ? site.referer : '',
      note: mode === 'feed' ? '当前是信息流页，请停在要下载的视频上方后点抓取'
        : mode === 'direct' ? '当前站点有反爬，会从页面已渲染内容读真实流地址'
        : '把当前页面地址交给本机下载服务'
    };
  }

  function destOf(v) { return DESTS.indexOf(v) >= 0 ? v : 'downloads'; }

  function portOf(v) {
    var n = parseInt(v, 10);
    return isFinite(n) && n >= 1024 && n <= 65535 ? n : DEFAULT_PORT;
  }

  function apiBase(port) { return 'http://127.0.0.1:' + portOf(port); }
  function needOrigin(port) { return 'http://127.0.0.1:' + portOf(port) + '/*'; }

  function authHeaders(token) {
    var t = text(token);
    return t ? { 'X-TVD-Token': t } : {};
  }

  function healthOf(h) {
    var o = h && typeof h === 'object' ? h : {};
    return {
      ok: !!o.ok && o.service === 'tapeout-videodl',
      needToken: !!o.needToken,
      version: text(o.version, 40),
      maxHeight: parseInt(o.maxHeight, 10) || 1080,
      downloads: text(o.downloads, 300)
    };
  }

  /* 只允许公网 http(s) 页面交给本机 daemon，挡住内网探测与文件伪协议。 */
  function isPublicHttpUrl(url) {
    var u;
    try { u = new URL(String(url)); } catch (e) { return false; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    var h = u.hostname.toLowerCase();
    if (!h || h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return false;
    if (/^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return false;
    if (/\.local$|\.internal$|\.lan$/.test(h)) return false;
    return true;
  }

  function safeName(name) {
    var s = String(name == null ? '' : name).replace(/[/\\]/g, '_');
    s = s.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').trim();
    return (s || 'video').slice(0, 150);
  }

  /* 1.5.47：文件名必须来自「视频页面标题」，不能是站点通用名。
   * 小红书 pc_feed 的 document.title 常是「小红书_沪ICP备…」，抖音是「抖音精选电脑版…」，
   * 这些一律判为空，让上层去读真实笔记标题 / 由 daemon 回退平台名 + 时间。
   * 纯字符串处理，不碰 DOM、不发请求。 */
  function cleanTitle(raw, max) {
    var s = String(raw == null ? '' : raw)
      .replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    // 备案号 / 版权尾巴：小红书_沪ICP备… → 小红书
    s = s.replace(/[\s_\-—|·]*(沪ICP备|京ICP备|粤ICP备|ICP备|版权所有|©)[\s\S]*$/i, '').trim();
    // 站点后缀：「00后靠AI赚了110亿 - 小红书」→「00后靠AI赚了110亿」
    s = s.replace(/[\s_\-—|·]+(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|西瓜视频|快手|YouTube|Twitter|X|今日头条)([\s_\-—|·]*(你的生活指南|网页版|官网|视频|精选|电脑版)?)?\s*$/i, '').trim();
    // 站点前缀：「小红书 - 你的生活指南」→ 交给通用名判定
    s = s.replace(/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣)[\s_\-—|·:：]+/i, '').trim();
    s = s.replace(/^[\s_\-—|·]+|[\s_\-—|·]+$/g, '').trim();
    if (!s || s.length < 2) return '';
    if (/^(小红书|抖音精选电脑版|抖音|哔哩哔哩|bilibili|微博|知乎|豆瓣|首页|发现|推荐|登录|主页|你的生活指南|抖音旗下优质视频平台|优质视频平台|video|NA|未知|无标题)$/i.test(s)) return '';
    if (/^(xpost_|dl_|https?:\/\/)/i.test(s)) return '';
    return max && s.length > max ? s.slice(0, max) : s;
  }

  function fileUrl(port, filename) {
    return apiBase(port) + '/file?name=' + encodeURIComponent(safeName(filename));
  }

  function statusText(s) {
    return s === 'done' ? '已完成' : s === 'failed' ? '失败' : s === 'queued' ? '排队中' : '下载中';
  }

  function phaseOf(entry, pending) {
    var e = entry || {};
    if (e.status === 'done' || e.status === 'failed') return e.status;
    var url = e.url || '';
    var hasPending = (pending || []).some(function (p) { return p && p.url === url; });
    // daemon 明确写了 queued 就尊重它；本地 pending 只在 daemon 尚未落记录时
    // 用来把「下载中」纠正回「排队中」。
    if (e.status === 'queued') return 'queued';
    return hasPending ? 'queued' : 'downloading';
  }

  function historyKey(e) { return text((e || {}).url, 500); }

  /* 本机 pending 与 daemon history 合并：daemon 只在结束时写一条，
   * 所以进行中的条目用扩展侧的 pending 补齐，history 优先。 */
  function mergeHistory(history, pending) {
    var list = Array.isArray(history) ? history.slice() : [];
    var seen = {};
    list.forEach(function (e) { seen[historyKey(e)] = true; });
    (pending || []).forEach(function (p) {
      if (!p || seen[historyKey(p)]) return;
      seen[historyKey(p)] = true;
      list.push({
        id: p.id || '', url: p.url || '', title: text(p.title, 120),
        filename: '', filepath: '', dest: destOf(p.dest),
        filesize: 0, timestamp: p.timestamp || new Date().toISOString(),
        status: 'queued', error: '', local: true
      });
    });
    list.sort(function (a, b) {
      return String(b.timestamp || '').localeCompare(String(a.timestamp || ''));
    });
    return list.slice(0, 80);
  }

  function summary(list) {
    var out = { total: 0, done: 0, failed: 0, active: 0, tapepost: 0 };
    (list || []).forEach(function (e) {
      out.total++;
      if (e.status === 'done') { out.done++; if (destOf(e.dest) === 'tapepost') out.tapepost++; }
      else if (e.status === 'failed') out.failed++;
      else out.active++;
    });
    return out;
  }

  function formatSize(n) {
    var b = Number(n) || 0;
    if (b < 1024) return b ? b + ' B' : '—';
    if (b < 1048576) return (b / 1024).toFixed(1) + ' KB';
    if (b < 1073741824) return (b / 1048576).toFixed(1) + ' MB';
    return (b / 1073741824).toFixed(2) + ' GB';
  }

  function canSendToInpaint(entry) {
    var e = entry || {};
    return e.status === 'done' && !!e.filename && /\.(mp4|webm|mkv|mov|m4v)$/i.test(e.filename);
  }

  function installHint(port) {
    return [
      '1. 终端安装引擎：brew install yt-dlp ffmpeg',
      '2. 进入扩展目录执行：cd daemon && ./install.sh',
      '3. 把安装脚本打印的令牌填进下方「服务令牌」',
      '4. 点「检测服务」，显示在线即可下载（服务地址 ' + apiBase(port) + '）'
    ].join('\n');
  }

  return {
    DEFAULT_PORT: DEFAULT_PORT, DESTS: DESTS, SITES: SITES, POST_RE: POST_RE,
    text: text, hostname: hostname, siteOf: siteOf, siteLabel: siteLabel,
    targetPlan: targetPlan, destOf: destOf, portOf: portOf,
    apiBase: apiBase, needOrigin: needOrigin, authHeaders: authHeaders,
    healthOf: healthOf, isPublicHttpUrl: isPublicHttpUrl,
    safeName: safeName, cleanTitle: cleanTitle, fileUrl: fileUrl,
    statusText: statusText, phaseOf: phaseOf, historyKey: historyKey,
    mergeHistory: mergeHistory, summary: summary, formatSize: formatSize,
    canSendToInpaint: canSendToInpaint, installHint: installHint
  };
});

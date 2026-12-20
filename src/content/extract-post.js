function textOfNode(el) {
  if (!el) return '';
  let raw = el.innerText || el.textContent || '';
  try {
    // 「一键转发」和 X 上的「AI 评论」都挂在正文节点里，两个都要剔除，
    // 否则按钮文字会被当成正文转发，内容指纹也会随按钮状态抖动。
    const btns = el.querySelectorAll ? el.querySelectorAll('.wbx-repost-btn, .wbx-comment-btn, .wbx-bluev-btn') : [];
    for (const b of btns) {
      const t = String((b.innerText || b.textContent || '')).trim();
      if (t) raw = raw.split(t).join('');
    }
  } catch (e) {}
  // 按钮被禁用时文字会变成「⏳ 生成中」，上面的 split 就删不掉残留的「AI 评论」；
  // 再用固定词表全局清一遍，连续注入几十个按钮也能清干净。
  return cleanText(stripInjectedUi(raw));
}

/*
 * 可选署名：在清洗后的正文末尾附上内置账号信息。
 * 默认关闭，保证「删掉 # 后内容」得到的正文保持干净；
 * 开启后由 X intent 一起预填，并做长度保护避免超出推文上限。
 */
function withSignature(text) {
  if (!settings.appendSignature) return text || '';
  const sig = `\n\n— ${MY_X.name} (@${MY_X.handle})\n${MY_X.url}`;
  const MAX = 250;
  const base = text || '';
  if (base.length + sig.length <= MAX) return base + sig;
  return base.slice(0, Math.max(0, MAX - sig.length)) + '…' + sig;
}

/*
 * 在 X 上把别人的推文转成自己的新推文时，可选附上原推链接做来源标注。
 * 只取卡片里第一条 /<用户>/status/<id> 链接（通常是本条推文的时间戳链接），
 * 不取引用推文里的链接，也不改写正文其它部分。
 */
function extractPermalink(card) {
  if (!SITE || SITE.permalink !== 'x') return '';
  try {
    for (const a of card.querySelectorAll('a[href]')) {
      const h = String(a.href || '');
      const m = /(?:x\.com|twitter\.com)\/([^/?#]+)\/status\/(\d+)/i.exec(h)
        || /^\/([^/?#]+)\/status\/(\d+)/.exec(h);
      if (m) return 'https://x.com/' + m[1] + '/status/' + m[2];
    }
  } catch (e) {}
  return '';
}

function withSource(text, card) {
  if (!settings.appendSource || !SITE || SITE.permalink !== 'x') return text || '';
  const link = extractPermalink(card);
  if (!link) return text || '';
  const suffix = '\n\n原文：' + link;
  const MAX = 250;                 // 推文上限 280，留出余量
  const base = text || '';
  if (base.length + suffix.length <= MAX) return base + suffix;
  return base.slice(0, Math.max(0, MAX - suffix.length)) + '…' + suffix;
}

function looksLikeNoise(t) {
  if (!t) return true;
  if (/关注了|的人也关注|^来自\s|小时前|分钟前|^刚刚$/.test(t)) return true;
  if (/^\d{1,2}-\d{1,2}\s|^20\d\d[-/]\d/.test(t)) return true;
  if (/^(?:关注|粉丝|微博|主页|全部|转发|评论|赞|收藏|分享|更多|\d+)$/.test(t)) return true;
  // 微博认证标签只对微博判定，其他站正文里出现「认证」等词不该被当噪声
  if ((!SITE || SITE.id === 'weibo') && t.length < 30 &&
      /(?:博主|超话|创作官|认证|视频号)/.test(t) && !/[。！？，,.!?]/.test(t)) return true;
  return false;
}

function nodeDepth(el, root) {
  let d = 0, p = el && el.parentElement;
  while (p && p !== root && d < 20) { d++; p = p.parentElement; }
  return d;
}

function scoreText(t) {
  let s = t.length;
  if (/[。！？，、；：,.!?]/.test(t)) s += 20;
  if (/#\S+#|@\S+/.test(t)) s += 15;
  if (/\d+小时前|\d+分钟前|已编辑|来自\s|关注了|的人也关注/.test(t)) s -= 60;
  if (t.length < 40 && /(转发|评论|赞|收藏)\s*\d*$/.test(t)) s -= 40;
  return s;
}

/* ---------- 作者信息头剥离 ----------
 * 微博新版把「推荐条 / 作者昵称 / 时间 / 认证标签」和正文放在同一个
 * <article> 里，启发式选出的容器常把整段作者信息一起当成正文：
 *   限宅 F注了 珑美恩雅 昨天 10:32 音乐博主 超话创作官（OaAngel超话）
 *   微博原创视频博主 说实话 如果我是汪峰…
 * innerText 会把这些节点和正文直接粘连（中文之间甚至没有空格），
 * 单靠文本正则切不干净，所以按 DOM 收集元信息块，从开头整块消费掉。
 */
const META_WORD = (SITE && SITE.metaWords) || /(?:博主|超话|创作官|主持人|认证|视频号|达人|会员)/g;
const TIME_WORD = /(?:昨天|前天|今天|刚刚|\d+\s*(?:秒|分钟|小时)前|\d{1,2}:\d{2}|\d{1,2}-\d{1,2}|\d{4}-\d{2}-\d{2})/;
const TOOL_WORD = /^(?:转发|评论|赞|收藏|分享|更多)(?:\s*\d+)?$/;

function isMetaText(t, n) {
  const s = cleanText(t);
  // 正文再长也不能当成「作者信息块」；只有短的头部/标签节点才算
  if (!s || s.length > 80) return false;
  if (/^来自\s/.test(s)) return true;
  if (TOOL_WORD.test(s)) return true;
  if (/关注了/.test(s) && s.length < 30 && !/[。！？]/.test(s)) return true;
  if (TIME_WORD.test(s) && s.length < 60 && !/[。！？，、]/.test(s)) return true;
  const words = (s.match(META_WORD) || []).length;
  if (words >= 2 && s.length < 60 && !/[。！？，、]/.test(s)) return true;
  if (n && String(n.tagName || '').toUpperCase() === 'A') {
    const href = (n.getAttribute && n.getAttribute('href')) || '';
    // 正文里的 @提及也是 /u/ 链接，靠开头的 @ 区分
    if (/\/u\/\d+/.test(href) && !/^[@#]/.test(s) && s.length <= 24) return true;
  }
  return false;
}

function collectMetaFragments(card, el) {
  const out = new Set();
  try {
    card.querySelectorAll('div, span, a, p, section, header, li').forEach((n) => {
      if (n === el) return;
      const t = cleanText(n.innerText || n.textContent || '');
      if (!isMetaText(t, n)) return;
      out.add(t);
      // 推荐条常带尾巴「…的人也关注」，真实作者行紧接在「关注了」后面，
      // 额外收一个短前缀，保证粘连时也能剥掉
      const k = t.indexOf('关注了');
      if (k >= 0) out.add(t.slice(0, k + 3));
    });
  } catch (e) {}
  // 长片段优先：一次删掉整条作者行，避免留下「昨天 10:32」这类残片
  return Array.from(out).sort((a, b) => b.length - a.length);
}

// 忽略双方空白差异，把 frag 当作 s 的前缀消费，返回消费到的位置
function consumePrefix(s, frag) {
  let i = 0;
  for (let j = 0; j < frag.length; j++) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (/\s/.test(frag[j])) continue;
    if (i >= s.length || s[i] !== frag[j]) return -1;
    i++;
  }
  while (i < s.length && /\s/.test(s[i])) i++;
  return i;
}

function stripMetaTail(s) {
  let out = s;
  for (let k = 0; k < 4; k++) {
    const next = out
      .replace(/\s+(?:转发|评论|赞|收藏|分享|更多)\s*\d*\s*$/g, '')
      .replace(/\s+来自\s*\S+\s*$/g, '');
    if (next === out) break;
    out = next;
  }
  return out;
}

// 纯昵称片段（「珑美恩雅」）只有后面还接着时间/认证信息时才算作者行，
// 否则正文恰好以某人名字开头时会被误删。
function isNameFrag(f) {
  return !TIME_WORD.test(f) && !(f.match(META_WORD) || []).length &&
    !/关注了|来自/.test(f) && !TOOL_WORD.test(f);
}

// 取正文：先按 DOM 元信息块剥掉作者信息头，再去掉工具栏尾巴
function bodyText(card, el) {
  const raw = textOfNode(el);
  if (!raw) return '';
  const frags = (card && card.querySelectorAll) ? collectMetaFragments(card, el) : [];
  let s = raw;
  let changed = true;
  for (let guard = 0; changed && guard < 12; guard++) {
    changed = false;
    for (const f of frags) {
      const cut = consumePrefix(s, f);
      if (cut <= 0 || s.length - cut < 4) continue;
      const rest = s.slice(cut, cut + 8);
      if (isNameFrag(f) && !(TIME_WORD.test(rest) || (rest.match(META_WORD) || []).length)) continue;
      s = s.slice(cut);
      changed = true;
      break;
    }
  }
  const out = cleanText(stripMetaTail(s));
  // 保护：别把短正文误删成空，宁可保留原文
  return out.length >= 4 || out === raw ? out : raw;
}

function findTextNode(card) {
  const hits = new Set();
  TEXT_SELECTORS.forEach((s) => {
    try { card.querySelectorAll(s).forEach((n) => hits.add(n)); } catch (e) {}
  });
  const scored = [];
  hits.forEach((n) => {
    const raw = textOfNode(n);
    const t = bodyText(card, n);
    if (t.length >= 4 && !looksLikeNoise(t)) {
      scored.push({ n, len: t.length, meta: raw.length - t.length });
    }
  });
  if (scored.length) {
    // X 等带引用推文的卡片：命中多个正文节点时按 DOM 顺序取第一个（主推文），
    // 不能按长度排序，否则更长的引用推文会被当成正文转发走。
    if (SITE && SITE.preferFirstText) return scored[0].n;
    // 长度相同则优先「不含元信息」的节点：按钮要锚在正文，不是作者行
    scored.sort((a, b) => (b.len - a.len) || (a.meta - b.meta));
    return scored[0].n;
  }
  const cands = [];
  try {
    card.querySelectorAll('div, p, span, section').forEach((el) => {
      if (el.closest && el.closest('[node-type="feed_list_options"], .card-act, footer')) return;
      if (isMetaText(textOfNode(el), el)) return;
      // 排除嵌套卡片/原生按钮，但忽略插件自己注入的「一键转发」按钮
      if (el.querySelector) {
        const blockers = Array.from(el.querySelectorAll('article, button'));
        const isOurs = (n) => /\bwbx-(?:repost|comment|bluev)-btn\b/.test(String((n && n.className) || ''));
        if (blockers.some((n) => !isOurs(n))) return;
      }
      const raw = textOfNode(el);
      const t = bodyText(card, el);
      if (t.length >= 6 && !looksLikeNoise(t)) {
        // 元信息删得越多，说明这个容器越可能是「作者行+正文」的大壳子，降低优先级
        const meta = raw.length - t.length;
        cands.push({ el, score: scoreText(t) - meta * 2, depth: nodeDepth(el, card) });
      }
    });
  } catch (e) {}
  if (!cands.length) return null;
  cands.sort((a, b) => (b.score - a.score) || (b.depth - a.depth));
  return cands[0].el;
}

function findMediaRoot(card) {
  for (const s of MEDIA_SELECTORS) {
    try {
      const n = card.querySelector(s);
      if (n && (n.querySelectorAll('img').length || n.querySelectorAll('video').length ||
        n.querySelector(VIDEO_SIGNAL_SEL))) return n;
    } catch (e) {}
  }
  /* 1.5.2：播放器封面是 CSS 背景图、播放前没有 <video> 时，
   * 用视频链接 / 播放按钮的父容器当媒体根，别再退化成整张卡片。 */
  try {
    const sig = card.querySelector(VIDEO_SIGNAL_SEL);
    if (sig && sig.parentElement && sig.parentElement !== card) return sig.parentElement;
  } catch (e) {}
  return card;
}

/*
 * 图片懒加载：各站把真实地址放在 src / data-src / data-original / srcset，
 * 顺序由站点配置决定（微信几乎只在 data-src，知乎偏好 data-original）。
 */
function pickImageSrc(im) {
  const keys = (SITE && SITE.imageAttrs) ||
    ['src', 'data-src', 'data-original', 'data-lazy-src', 'data-url', 'data-original-src'];
  for (const k of keys) {
    const v = im.getAttribute && im.getAttribute(k);
    if (v && isImageHost(v)) return v;
  }
  const ss = im.getAttribute && im.getAttribute('srcset');
  if (ss) {
    const m = /https?:\/\/[^\s,]+/i.exec(ss);
    if (m && isImageHost(m[0])) return m[0];
  }
  return (im.src && isImageHost(im.src)) ? im.src : '';
}

// 部分站点把九宫格渲染成 div 的 CSS 背景图，而不是 <img>
function bgImageUrl(el) {
  try {
    let s = (el.getAttribute && el.getAttribute('style')) || '';
    if (!s && typeof getComputedStyle === 'function') {
      s = (getComputedStyle(el).backgroundImage || '').toString();
    }
    const hostPat = (SITE && SITE.imageHostPattern) || 'sinaimg\\.cn';
    const re = new RegExp(
      "url\\(['\"]?((?:https?:)?\\/\\/[^'\")\\s]+" + hostPat + "[^'\")\\s]+)['\"]?\\)", 'i');
    const m = re.exec(String(s).replace(/\\\//g, '/'));
    return m && isImageHost(m[1]) ? m[1] : '';
  } catch (e) { return ''; }
}

function collectContentImages(root, strict) {
  const urls = [];
  const push = (src) => {
    if (!src || !isImageHost(src)) return;
    if (isAvatarUrl(src)) return;
    if (/^data:image|\/loading|placeholder|blank\.gif|1x1/i.test(src)) return;
    // 宽松识别图片的站点要额外排除 logo / 二维码等装饰图
    if (SITE && SITE.allowGenericImages && /logo|icon|sprite|qrcode|banner/i.test(src)) return;
    if (strict && CONTENT_SIZE && !CONTENT_SIZE.test(src)) return;
    const up = upgradeImageUrl(src);
    if (up && !urls.includes(up)) urls.push(up);
  };
  try {
    root.querySelectorAll('img').forEach((im) => {
      // 头像/昵称链接里的图一律不算内容图
      if (im.closest && im.closest(AVATAR_LINK_SELECTOR)) return;
      push(pickImageSrc(im));
    });
    root.querySelectorAll('[style]').forEach((el) => push(bgImageUrl(el)));
    // 纯 CSS 类设置的背景图（没有 inline style）也要能采到
    root.querySelectorAll('div[class*="picture"], li[class*="picture"], div[class*="pic"], li[class*="pic"]')
      .forEach((el) => {
        if (el.getAttribute && el.getAttribute('style')) return;
        push(bgImageUrl(el));
      });
  } catch (e) {}
  return urls;
}

/*
 * 多图最容易漏采：微博把九宫格拆到多个媒体容器，旧代码只取
 * findMediaRoot() 命中的「第一个」容器，于是 3/9 张图只剩首图，
 * 托盘因为 images.length === 1 根本不会弹。改成遍历所有媒体容器
 * + 整卡严格兜底，按升级后的 large 地址去重合并。
 */
/*
 * 微博把九宫格的全部 pic_ids / pic_infos 放在 React props、内联 JSON 或
 * data-* 里，页面上往往只渲染首图（其余滚动/点开才加载）。从整卡 HTML
 * 里补抓内容图地址，才能一次拿到全部，而不是只转走第一张。
 */
function collectEmbeddedImageUrls(card) {
  const out = [];
  // 只有微博的尺寸段规则明确；其他站不做内联补抓，避免把整页推荐图采进来
  const tokens = SITE ? SITE.embeddedTokens
    : 'large|mw2000|mw2048|mw1024|mw690|orj1080|orj480|bmiddle|woriginal|original';
  if (!tokens) return out;
  try {
    const html = String(card.innerHTML || '')
      .replace(/\\\//g, '/').replace(/&amp;/g, '&')
      .replace(/\\u002F/gi, '/').replace(/\\u003A/gi, ':');
    const hostPat = (SITE && SITE.imageHostPattern) || 'sinaimg\\.cn';
    const re = new RegExp(
      '(?:https?:)?\\/\\/[\\w.-]*' + hostPat + '\\/(?:' + tokens +
      ')\\/[^\\s"\'<>,;)\\\\]+?\\.(?:jpg|jpeg|png|webp|gif)', 'gi');
    (html.match(re) || []).forEach((u) => {
      const full = u.startsWith('//') ? 'https:' + u : u;
      if (isAvatarUrl(full)) return;
      const up = upgradeImageUrl(full);
      if (up && !out.includes(up)) out.push(up);
    });
  } catch (e) {}
  return out;
}

function collectAllContentImages(card) {
  const out = [];
  const seen = new Set();
  const addAll = (root, strict) => {
    collectContentImages(root, strict).forEach((u) => {
      if (!seen.has(u)) { seen.add(u); out.push(u); }
    });
  };
  MEDIA_SELECTORS.forEach((s) => {
    try { card.querySelectorAll(s).forEach((n) => addAll(n, false)); } catch (e) {}
  });
  addAll(card, true);
  // 内联数据补抓放在最后：DOM 里已渲染的图保持原顺序（首图仍是剪贴板那张）
  collectEmbeddedImageUrls(card).forEach((u) => {
    if (!seen.has(u)) { seen.add(u); out.push(u); }
  });
  // 微博单条最多 9 张内容图；异常页面（推荐流/广告）不能无限采下去
  return out.slice(0, 9);
}

// ---------- 视频地址提取 ----------
// 微博视频有三种形态：直接 <video src=mp4>、<source src=mp4>、
// 播放器用 blob:(MSE) 而真实地址藏在 data-* / 内联 HTML 里。
// 三条路径都试；仍拿不到时由 offscreen 用 bid 走公开接口兜底。
function normUrl(u) {
  let v = String(u || '')
    .replace(/\\\//g, '/').replace(/&amp;/g, '&')
    .replace(/\\u002F/gi, '/').replace(/\\u003A/gi, ':')
    .trim();
  if (!v || /^blob:/i.test(v)) return '';
  if (v.startsWith('//')) return 'https:' + v;
  return /^https?:\/\//i.test(v) ? v : '';
}

function collectVideoUrls(card) {
  const out = [];
  const videoRe = (!SITE || SITE.id === 'weibo') ? /\.mp4|video\.weibocdn\.com/i : /\.mp4/i;
  const add = (u) => {
    const v = normUrl(u);
    if (v && videoRe.test(v) && !out.includes(v)) out.push(v);
  };
  try {
    card.querySelectorAll('video, source').forEach((v) => {
      add(v.getAttribute('src'));
      add(v.getAttribute('data-src'));
      add(v.src);
      add(v.currentSrc);
    });
  } catch (e) {}
  try {
    card.querySelectorAll('[data-src], [data-url], [data-video], [data-mp4], a[href]').forEach((el) => {
      ['data-src', 'data-url', 'data-video', 'data-mp4', 'href'].forEach((k) => add(el.getAttribute(k)));
    });
  } catch (e) {}
  // 兜底：整卡 HTML 里的 mp4 链接（React props / 内联 JSON 里常出现）
  try {
    const html = String(card.innerHTML || '').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    (html.match(/https?:\/\/[^"'\s<>]+?\.mp4[^"'\s<>]*/gi) || []).forEach(add);
  } catch (e) {}
  return out;
}

function hasVideoElement(card) {
  try {
    if (card.querySelector(VIDEO_SIGNAL_SEL)) return true;
    /* 播放器挂在 shadow DOM 里时，卡片自身的 querySelector 看不到 */
    const all = card.querySelectorAll('*');
    for (let i = 0; i < all.length && i < 160; i++) {
      const sr = all[i] && all[i].shadowRoot;
      if (sr && sr.querySelector && sr.querySelector('video, [class*="video"]')) return true;
    }
  } catch (e) {}
  return false;
}

function extractUid(card) {
  try {
    const links = card.querySelectorAll('a[href]');
    for (const a of links) {
      const m = /weibo\.com\/(\d{5,})\/[A-Za-z0-9]{6,}/.exec(a.href || '');
      if (m) return m[1];
    }
    for (const a of links) {
      const m = /weibo\.com\/(?:u|n)\/(\d{5,})/.exec(a.href || '');
      if (m) return m[1];
    }
  } catch (e) {}
  return null;
}

function extractBid(card) {
  try {
    for (const a of card.querySelectorAll('a[href]')) {
      const h = a.href || '';
      let m = /weibo\.com\/\d{5,}\/([A-Za-z0-9]{6,})/.exec(h);
      if (m) return m[1];
      m = /(?:m\.weibo\.cn\/status\/|\/detail\/|\/status\/)([A-Za-z0-9]{6,})/.exec(h);
      if (m) return m[1];
    }
    /* 1.5.2：/tv 视频频道与 video.weibo.com 播放页没有 /uid/bid 形式的
     * 永久链接，只有 fid=1034:<16 位 mid>。公开接口同样按 id 接受 mid，
     * 拿它当兜底，工作台才有办法解析出 HD 原片。 */
    for (const a of card.querySelectorAll('a[href]')) {
      const h = a.href || '';
      if (!/video\.weibo\.com\/show|\/tv\/show\/|fid=/i.test(h)) continue;
      const m = /(?:fid=|%3A|\/tv\/show\/)\s*(?:1034(?::|%3A))?(\d{10,20})/i.exec(h);
      if (m) return m[1];
    }
    if (card.dataset && /^\d{10,20}$/.test(String(card.dataset.mid || card.dataset.fid || ''))) {
      return String(card.dataset.mid || card.dataset.fid);
    }
  } catch (e) {}
  return null;
}

// 统一解析：按钮、文字、图片、视频、作者都来自同一个内容单元
function resolvePost(card) {
  const textNode = findTextNode(card);
  const text = bodyText(card, textNode);
  const imageUrls = collectAllContentImages(card);
  const videoUrls = collectVideoUrls(card);
  const hasVideo = hasVideoElement(card) || videoUrls.length > 0;
  // bid / uid 是微博专属的公开接口参数；其他站不能拿去请求 m.weibo.cn
  const isWeibo = !SITE || SITE.permalink === 'weibo';
  return {
    card, textNode, text, imageUrls, videoUrls, hasVideo,
    bid: isWeibo ? extractBid(card) : null,
    uid: isWeibo ? extractUid(card) : null
  };
}

/*
 * 微博首页无限滚动会复用 <article> 节点：往下滚后同一个 DOM 节点里的
 * 内容已经换成另一条博文，但旧按钮和旧数据还挂在上面。
 * 指纹只用「bid + 正文前 40 字」，故意不含图片地址 —— 懒加载填 src
 * 不应触发重建，否则滚动时按钮会不停闪烁。
 */
function postFingerprint(post) {
  return [post.bid || '', (post.text || '').slice(0, 40)].join('|');
}

// 轻量指纹：已注入的卡片在每轮扫描时只算 bid + 正文，不重复扫图片/视频/innerHTML
function quickFingerprint(card) {
  const tn = findTextNode(card);
  return postFingerprint({
    bid: extractBid(card),
    text: bodyText(card, tn)
  });
}

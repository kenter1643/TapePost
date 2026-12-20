// ---------- 图片地址升级到原图 ----------
// 微博把缩略图尺寸段换成 large；其他站没有统一尺寸规则，直接返回原地址。
const FALLBACK_SIZE_UPGRADE = {
  hostPattern: 'sinaimg\\.cn/',
  tokens: ['thumb150','thumb300','square','thumbnail','bmiddle','mw690','mw1024','mw2048','orj360','orj480','small','middle'],
  target: 'large'
};
function upgradeImageUrl(url) {
  if (!url) return url;
  let u = url.trim();
  if (u.startsWith('//')) u = 'https:' + u;
  const cfg = (SITE && SITE.sizeUpgrade) || (SITE ? null : FALLBACK_SIZE_UPGRADE);
  if (cfg) {
    for (const t of cfg.tokens) {
      const re = new RegExp('(' + cfg.hostPattern + ')' + t + '/');
      if (re.test(u)) { u = u.replace(re, '$1' + cfg.target + '/'); break; }
    }
  }
  // X 的缩略图尺寸写在 query：?format=jpg&name=small → name=orig 才是原图。
  // 只替换这一个参数，format / 签名等其余参数原样保留。
  const q = SITE && SITE.querySize;
  if (q) {
    const re = new RegExp('([?&]' + q.key + '=)[^&#]+', 'i');
    if (re.test(u)) u = u.replace(re, '$1' + q.value);
    else u += (u.indexOf('?') >= 0 ? '&' : '?') + (q.fallback || q.key + '=' + q.value);
  }
  // 微博 large 图的 query 是无关参数；其他站（小红书签名、知乎图片参数、
  // X 的 format）的 query 含鉴权/格式信息，必须完整保留，否则请求会 403。
  return (!SITE || SITE.id === 'weibo') ? u.split('?')[0] : u;
}

// ---------- 内容单元解析 ----------
/*
 * 微博新版首页每条博文是一个 <article>，内部顺序大致是：
 *   推荐F注条 → 作者行(头像/昵称/时间/认证) → 正文 → 图片墙/视频 → 工具栏
 *
 * 统一以「正文节点」为锚点：按钮挂在它的右上角，文字/图片/视频/作者都从
 * 同一个内容单元解析，保证「看到哪条就转哪条」。
 */
/*
 * 1.5.2：视频信号。
 * 微博的视频有三套完全不一样的 DOM：
 *   ① 首页信息流：article 里是播放器封面 + 「xxx的微博视频」链接，播放前没有 <video>；
 *   ② /tv 视频频道：网格卡片，既没有 article 也没有 feed_list 属性；
 *   ③ video.weibo.com 播放页：整页只有一个播放器。
 * 旧版只认 `video, [class*="video"]`，① 的封面阶段和 ② 的网格都识别不到，
 * 于是「找不到正文节点 + 找不到媒体根」就直接 return，按钮一个都不注入。
 */
const VIDEO_SIGNAL_SEL = [
  'video',
  'source[src*=".mp4"]',
  'a[href*="video.weibo.com/show"]',
  'a[href*="/tv/show/"]',
  'a[href*="fid="][href*="video"]',
  '[class*="woo-video"]',
  '[class*="video-card"]',
  '[class*="video-item"]',
  '[class*="video-player"]',
  '[node-type*="video"]',
  '[data-type="video"]',
  'button[title*="播放"]',
  '[aria-label*="播放视频"]'
].join(',');

const CARD_SELECTORS = (SITE && SITE.cardSelectors) || [
  'article', 'div[action-type="feed_list_item"]', 'div.card-wrap', 'div.WB_cardwrap'
];
const TEXT_SELECTORS = (SITE && SITE.textSelectors) || [
  '[node-type="feed_list_content"]', '.WB_text', '.weibo-text',
  '[data-text]', '.detail_text', '.woo-text'
];
const MEDIA_SELECTORS = (SITE && SITE.mediaSelectors) || [
  '[node-type="feed_list_media"]', '.WB_media_wrap', '.woo-picture-main',
  '[class*="picture"]', '[class*="video"]', '[class*="media"]'
];
// 头像域名：微博 tvax*/tva*.sinaimg.cn；其他站各自配置
const AVATAR_HOSTS = (SITE && SITE.avatarHosts) ||
  [/(?:^|\/\/)(?:tvax|tva)\d*\.sinaimg\.cn/i];
// 头像/昵称链接里的图一律不算内容图；各站链接结构不同，可在站点配置里覆盖
const AVATAR_LINK_SELECTOR = (SITE && SITE.avatarLinkSelector) ||
  'a[href*="/u/"], a[href*="/user/"], a[href*="/people/"]';
// 内容图必有尺寸段（微博 large / mw2000 / orj1080 ...）；其他站不强制
const CONTENT_SIZE = SITE
  ? SITE.contentSize
  : /\/(?:large|mw2000|mw1024|mw2048|mw690|orj1080|orj480|orj360|bmiddle|woriginal|original|thumb150|thumb300|small|middle|square|thumbnail)\//i;

// 图片是否属于当前站点的内容图域名；非微博站允许宽松识别通用图片 URL
function isImageHost(src) {
  if (!src) return false;
  const hosts = (SITE && SITE.imageHosts) || [/sinaimg\.cn/i];
  if (hosts.some((r) => r.test(src))) return true;
  if (SITE && SITE.allowGenericImages) {
    return /\.(?:jpg|jpeg|png|webp|gif)(?:\?|#|$)/i.test(src) ||
      /\/(?:img|image|pic|photo)\//i.test(src);
  }
  return false;
}

function isAvatarUrl(src) {
  if (AVATAR_HOSTS.some((r) => r.test(src))) return true;
  return /\/crop\.|\/avatar\/|emoji|face|50x50|180x180/i.test(src);
}

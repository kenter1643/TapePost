function cleanText(s) {
  return (s || '').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim();
}

/*
 * 取正文文本时剔除插件自己注入的按钮。
 * 按钮被 append 到正文节点内部，innerText 会把「一键转发 / ⏳ 处理中…」算进正文，
 * 既污染转发到 X 的文字，也会让指纹随按钮状态变化而抖动。
 */
/* 1.3.4 真机事故防护：插件自己注入的 UI 文字。
 * 上一版回复框被重复注入 33 个「AI 评论」按钮，这些文字被当成推文正文
 * 发给 Grok（提示词里是几十个「AI 评论」），模型只回了一个 🤖，
 * 于是页面报「没读到 Grok 的回答块」。所有取正文的路径都必须先过这一层。 */
const WBX_UI_WORDS = [
  '⏳ 生成中', '⏳ 处理中', '处理中…', 'AI 评论', '一键转发', '视频剪辑',
  '再来 3 条', '复制提示词', '读取 Grok 回答', '请生成英文回复', '✦AI 生成',
  '蓝V'   // 1.5.49：蓝V合规回复按钮文字，别被当成推文正文
];
function stripInjectedUi(raw) {
  let s = String(raw || '');
  for (const w of WBX_UI_WORDS) {
    const esc = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(esc, 'g'), ' ');
  }
  return s;
}

/* 最终发给 Grok / 用于转发前的统一清洗：去插件 UI、去 X 自身界面词、压空白、限长 */
function sanitizePostText(t) {
  let s = stripInjectedUi(String(t || ''));
  s = s.replace(/Drafts|Replying to\s*@?\S+|Post your reply|Add photos or video|Add a GIF|Generate image|Add poll|Add emoji|Schedule post|Content disclosure|Show translation|Show more/gi, ' ');
  s = cleanText(s.replace(/\s+/g, ' ')).trim();
  return s.slice(0, 1200);
}

/*
 * 转发文字清洗：默认把「正文后面第一个 # 及其后所有内容」删掉，
 * 即去掉微博的话题标签/推广尾巴。
 * 保护：若 # 出现在开头（#话题# 正文…），截断会把正文全删光，
 * 此时自动退化为「只移除 #...# 话题块」，避免转发出空内容。
 * 设置里可切换 stripTopics（只删话题块）/ keep（不处理）。
 */
function cleanRepostText(raw, mode) {
  const t = cleanText(raw);
  if (!t || mode === 'keep') return t;
  const stripTopics = (s) => cleanText(s.replace(/[#＃][^#＃]{0,80}[#＃]/g, ' '));
  if (mode === 'stripTopics') return stripTopics(t);
  const m = /[#＃]/.exec(t);
  if (!m) return t;
  const head = cleanText(t.slice(0, m.index));
  return head.length >= 6 ? head : stripTopics(t);
}

/* ---------- 1.5.18：视频帖正文提取（找对容器 + 去乱码 + 可人工修正） ----------
 * 真机问题：视频剪辑工作台拿到的「微博视频内容文字」是乱码。悬浮视频条传进来的
 * card 是播放器单元（videoContentUnits() 反查的宿主），不是整条 <article>；
 * findTextNode() 只能在播放器里挑节点，于是把图标字体私有区字符（\ue6xx）、
 * 时间码「00:00 / 02:35」、加载百分比、内联 JSON / React props 当成正文。
 * 这里做三件事：① 从视频单元向上找真正的博文卡片并广收候选（含 data-text /
 * title / aria-label / og:title）；② 统一解码并剔除乱码；③ 用质量门槛拒绝残留。
 * 工作台还补一个可编辑文本框：任何提取失败都能由用户手动补正，绝不预填乱码。
 */
function decodeCaptionEscapes(raw) {
  let s = String(raw || '');
  // JSON / React props 里的 \uXXXX、\xXX
  s = s.replace(/\\u([0-9a-fA-F]{4})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\x([0-9a-fA-F]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  // HTML 数字实体；&#xe60a; 这类图标字体先变成 PUA，再在下面统一剔除
  s = s.replace(/&#(x[0-9a-fA-F]+|\d+);/g, (m, v) => {
    const n = /^x/i.test(v) ? parseInt(v.slice(1), 16) : parseInt(v, 10);
    if (!isFinite(n) || n < 0 || n > 0x10ffff) return ' ';
    try { return String.fromCodePoint(n); } catch (e) { return ' '; }
  });
  const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
    hellip: '…', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–' };
  s = s.replace(/&([a-zA-Z]+);/g,
    (m, k) => (Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m));
  // 整串百分号编码（%E4%BD%A0%E5%A5%BD）还原成中文；单个数如 100% 不动
  if (/%[0-9A-Fa-f]{2}/.test(s)) {
    s = s.replace(/(?:%[0-9A-Fa-f]{2}){3,}/g, (m) => {
      try { return decodeURIComponent(m); } catch (e) { return ' '; }
    });
  }
  return s;
}

function repairCaptionMojibake(s) {
  // UTF-8 被按 Latin-1 解码：「测试」→「æµ‹è¯•」；只有还原出中文才采用
  try {
    if (!/[\u00c2-\u00f4][\u0080-\u00bf\u00a0-\u00ff]/.test(s)) return s;
    const bytes = [];
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c > 255) return s;
      bytes.push(c);
    }
    const out = new TextDecoder('utf-8').decode(new Uint8Array(bytes));
    return (out && out.indexOf('\ufffd') < 0 && /[\u4e00-\u9fff]/.test(out)) ? out : s;
  } catch (e) { return s; }
}

function normalizeCaption(raw) {
  let s = decodeCaptionEscapes(raw);
  s = repairCaptionMojibake(s);
  s = s.replace(/<(?:script|style)\b[^>]*>[\s\S]*?<\/(?:script|style)>/gi, ' ');
  s = s.replace(/<[^>]{1,200}>/g, ' ');
  // 先剥内联 JSON：URL 正则太宽会吃掉右花括号，导致 JSON 块再也配不完整
  for (let k = 0; k < 3; k++) {
    s = s.replace(/\{[^{}]*\}/g, (m) => (/["']\s*:/.test(m) ? ' ' : m));
  }
  s = s.replace(/https?:\/\/[^\s"'<>{}]{6,}|\bdata:[^\s"'<>{}]{8,}/gi, ' ');
  s = s.replace(/[\ue000-\uf8ff\ufffd\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200d\ufeff]/g, ' ');
  s = s.replace(/\\[btnrfv"\\/]/g, ' ');
  s = s.replace(/\[object Object\]|\bundefined\b|\bNaN\b|\bwindow\.\w+|\bfunction\s*\(/gi, ' ');
  // 播放器无障碍文本只在整段明显是播放器信息时才剥，避免误删正文里的「明天 10:30」
  const playerIsh = /(?:倍速|全屏|弹幕|音量|静音|次播放|万次播放|已加载|正在缓冲)/.test(s) ||
    (s.match(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g) || []).length >= 2;
  if (playerIsh) {
    s = s.replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b|\d{1,3}\s?%/g, ' ');
    s = s.replace(/(?:倍速|全屏|弹幕|音量|静音|播放量|次播放|万次播放|已加载|正在缓冲)/g, ' ');
  }
  s = s.replace(/(?:展开全文|收起全文|网页链接|秒拍视频)/g, ' ');
  return cleanText(stripInjectedUi(s)).slice(0, 1200);
}

function captionLooksGarbled(t) {
  if (!t || t.length < 2) return true;
  if (/[\ue000-\uf8ff\ufffd]/.test(t)) return true;
  if (/\\u[0-9a-fA-F]{4}|&#[xX0-9a-fA-F]+;|%[0-9A-Fa-f]{2}/.test(t)) return true;
  if (/\[object Object\]|\bundefined\b|\bNaN\b|\bwindow\.|\bfunction\s*\(|<script/i.test(t)) return true;
  if (/^\s*[{[]/.test(t) && /["'][\w-]+["']\s*:/.test(t)) return true;
  if (/[ÃÂåæð][\u0080-\u00ff]/.test(t)) return true;
  if (/https?:\/\//i.test(t)) return true;
  const letters = (t.match(/[\u4e00-\u9fffA-Za-z]/g) || []).length;
  if (letters < 2) return true;
  if (t.length >= 12 && letters / t.length < 0.3) return true;
  if (/^(?:\d|[\s:./万次播放赞评论转发])+$/.test(t)) return true;
  return false;
}

function captionScore(t) {
  let s = Math.min(t.length, 400);
  s += (t.match(/[\u4e00-\u9fff]/g) || []).length * 2;
  if (/[。！？，、；：,.!?]/.test(t)) s += 20;
  if (/[#＃]\S+[#＃]|@\S+/.test(t)) s += 8;
  s -= Math.min(20, (t.match(/\d/g) || []).length * 2);
  if (/(?:转发|评论|赞|收藏|分享)\s*\d*$/.test(t)) s -= 20;
  return s;
}


if (typeof module !== 'undefined' && module.exports) {
  module.exports = { cleanText, stripInjectedUi, sanitizePostText, cleanRepostText, normalizeCaption, captionLooksGarbled, captionScore };
}

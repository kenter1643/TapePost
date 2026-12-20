// Only occupy space in the sidebar. On mobile the compact button lives in navigation.
if (!TapeCreator.panel) TapeCreator.bind(session => {
  const {account, api, live, on, dispose} = session;
  const host = document.createElement('div');
  host.id = 'tapepost-creator';
  const root = host.attachShadow({mode:'closed'});
  root.innerHTML = `
  <style>
  :host{display:block;box-sizing:border-box;min-width:0;width:100%;margin:12px 0 4px;color-scheme:light;--ink:#2e1b11;--sub:#7b6354;--line:#f0ddcf;--bg:#fff;--soft:#fff7f0;--accent:#b03e05;--tint:#fff1e4;--orange:#ff721b;--shadow:0 1px 2px rgba(84,40,10,.05),0 12px 28px -20px rgba(130,58,10,.45)}
  :host([dark]){color-scheme:dark;--ink:#f7ece4;--sub:#c9b3a3;--line:#463023;--bg:#1d1815;--soft:#2b211a;--accent:#ffa062;--tint:#352217;--orange:#ff7b2e;--shadow:0 1px 2px rgba(0,0,0,.5),0 14px 30px -18px rgba(0,0,0,.75)}
  *{box-sizing:border-box}
  section,button,dialog{font:14px/1.45 -apple-system,BlinkMacSystemFont,"PingFang SC","Helvetica Neue",sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
  section{border-radius:16px;border:1px solid var(--line);box-shadow:var(--shadow);background:var(--bg);overflow:hidden;text-align:left}
  button{cursor:pointer;border:0;background:transparent;padding:0;transition:background .16s ease,color .16s ease}
  button:hover{background:var(--soft)}button:focus-visible{outline:2px solid var(--orange);outline-offset:-3px}
  header,.row,.title,#mini{display:flex;align-items:center;gap:9px}
  header{position:relative;padding:13px 14px;background:linear-gradient(112deg,var(--tint),var(--bg) 78%);border-bottom:1px solid var(--line)}
  header::after{content:"";position:absolute;right:52px;top:0;width:38px;height:100%;pointer-events:none;transform:skew(-18deg);background:repeating-linear-gradient(90deg,var(--orange) 0 4px,transparent 4px 10px);opacity:.13}
  header b{color:var(--accent)}
  .tiles button::before{content:"";display:inline-block;width:7px;height:9px;margin-right:7px;transform:skew(-14deg);background:var(--orange);border-radius:2px 2px 2px 0}
  .tiles button:hover b{color:var(--accent)}
  .logo{display:block;background:var(--tp-mark) center/contain no-repeat;width:34px;height:34px;flex-shrink:0}
  b{font-weight:650}header b{font-size:17px;letter-spacing:-.5px}
  small{color:var(--sub);font-size:12px;display:block}
  .push{margin-left:auto}
  #fold{background:var(--tint);color:var(--accent);border-radius:50%;width:28px;height:28px;font-size:18px;line-height:1;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0}
  #fold:hover{background:var(--soft)}
  #plan{display:block;width:100%;text-align:left;padding:12px 14px 14px}
  .title{font-weight:650}.arrow{color:var(--sub);font-size:17px}
  .row{margin-top:8px;font-size:13px}.row small{display:inline}
  progress{display:block;width:100%;height:6px;border:0;appearance:none;margin-top:5px}
  progress::-webkit-progress-bar{background:var(--line);border-radius:999px;overflow:hidden}
  progress::-webkit-progress-value{background:linear-gradient(90deg,#ffab4a,#f05a0a);border-radius:999px}
  #cb::-webkit-progress-value{background:repeating-linear-gradient(115deg,#ff751c 0 6px,#ffa145 6px 10px)}
  .tiles{display:grid;grid-template-columns:1fr 1fr;border-block:1px solid var(--line)}
  .tiles button{padding:11px 14px 12px;text-align:left}.tiles button+button{border-left:1px solid var(--line)}
  .tiles button:hover{background:var(--soft)}
  .tiles b{font-size:19px;display:block;margin:2px 0 1px}
  footer{display:flex;align-items:center;gap:6px;padding:10px 14px;color:var(--sub);font-size:11.5px;flex-wrap:wrap;background:var(--soft)}
  footer span{border:1px solid var(--line);background:var(--bg);padding:2px 8px;line-height:1.5;border-radius:8px}
  #radarBtn{margin-left:auto;display:inline-flex;align-items:center;gap:2px;border:1px solid var(--line);background:var(--tint);color:var(--accent);padding:2px 8px;line-height:1.5;border-radius:8px;font-size:11.5px;font-weight:650}
  #radarBtn:hover{background:var(--soft)}
  #radarBtn[aria-expanded="true"]{background:var(--accent);color:#fff;border-color:var(--accent)}
  #radar{border-top:1px solid var(--line);padding:10px 12px 12px;background:var(--bg);max-height:520px;overflow:auto;overscroll-behavior:contain}
  .rd-head{display:flex;align-items:center;gap:5px;margin-bottom:5px}
  .rd-head b{font-size:13px;flex:none}
  .rd-head small{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px}
  .rd-btn{display:inline-flex;align-items:center;justify-content:center;gap:2px;border:1px solid var(--line);background:var(--bg);color:var(--sub);border-radius:7px;padding:2px 7px;font:inherit;font-size:11px;line-height:1.5;text-decoration:none;white-space:nowrap}
  .rd-btn:hover{color:var(--accent);background:var(--tint)}
  .rd-list{display:flex;flex-direction:column;gap:1px}
  .rd-trend{display:flex;align-items:center;gap:2px;border-radius:8px}
  .rd-trend:hover{background:var(--soft)}.rd-trend.on{background:var(--tint)}
  .rd-pick{display:flex;align-items:center;gap:6px;flex:1;min-width:0;text-align:left;padding:5px 6px;border-radius:8px;font-size:12.5px;color:var(--ink)}
  .rd-pick:hover{background:var(--soft)}
  .rd-rank{flex:0 0 16px;text-align:center;font-weight:750;font-size:11.5px;color:var(--orange)}
  .rd-trend.on .rd-rank{color:var(--accent)}
  .rd-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  .rd-chg{flex:0 0 auto;font-size:10px;padding:0 4px;border-radius:5px;background:var(--bg);color:var(--accent);line-height:1.6}
  .rd-cnt{flex:0 0 auto;font-size:10.5px;color:var(--sub)}
  .rd-go{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;border-radius:6px;color:var(--sub);font-size:11px;text-decoration:none}
  .rd-go:hover{background:var(--bg);color:var(--accent)}
  .rd-sec{display:flex;align-items:center;gap:6px;margin:10px 0 5px;font-size:11px;color:var(--sub);font-weight:600}
  .rd-sec::before,.rd-sec::after{content:"";flex:1;height:1px;background:var(--line)}
  .rd-posts{display:flex;flex-direction:column;gap:6px}
  .rd-post{border:1px solid var(--line);border-radius:10px;padding:7px 8px;background:var(--soft)}
  .rd-top{display:flex;align-items:center;gap:6px;margin-bottom:2px}
  .rd-author{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:650;color:var(--ink);text-decoration:none}
  .rd-author:hover{color:var(--accent)}
  .rd-score{flex:0 0 auto;font-size:10.5px;font-weight:700;color:var(--accent)}
  .rd-text{font-size:12px;line-height:1.5;color:var(--ink);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word}
  .rd-meta{margin-top:3px;font-size:10.5px;color:var(--sub)}
  .rd-ops{display:flex;gap:4px;margin-top:5px;flex-wrap:wrap}
  .rd-rw{display:flex;flex-direction:column;gap:4px;margin-top:5px}
  .rd-v{border:1px dashed var(--line);border-radius:8px;padding:5px 6px;font-size:12px;line-height:1.5;background:var(--bg);white-space:pre-wrap;word-break:break-word}
  .rd-empty{font-size:11.5px;color:var(--sub);line-height:1.6;padding:2px 1px}
  .rd-err{color:#b3261e}
  :host([dark]) .rd-err{color:#ff8a80}
  #mini{padding:7px 12px;background:var(--tint);color:var(--accent);border:1px solid var(--line);border-radius:14px;max-width:100%;font-weight:650;box-shadow:var(--shadow)}
  #mini .logo{height:22px;width:22px}
  :host([narrow]) #mini{padding:6px;width:34px;justify-content:center}
  :host([narrow]) #mini b{display:none}
  dialog{background:none;border:0;padding:0;border-radius:16px;width:min(340px,92vw);margin:auto;max-height:90vh;overflow:auto}
  dialog::backdrop{background:#09172655}
  [hidden]{display:none!important}
  </style>
  <button id="mini" aria-label="展开 TapePost 运营看板"><span class="logo" aria-hidden="true"></span><b>TapePost · 展开看板</b></button>
  <dialog aria-label="TapePost 运营看板"></dialog>
  <section>
    <header><div class="logo" aria-hidden="true"></div><div><b>TapePost</b><small id="owner"></small></div>
      <button class="push" id="fold" title="收起看板" aria-label="收起看板">−</button></header>
    <button id="plan" data-page="growth"><div class="title">今日增长计划 <small class="push" id="date"></small><span class="arrow">›</span></div>
      <div class="row">发帖 <b class="push" id="post">—</b></div><progress id="pb" aria-label="发帖进度" max="100" value="0"></progress>
      <div class="row">评论 <b class="push" id="comment">—</b></div><progress id="cb" aria-label="评论进度" max="100" value="0"></progress></button>
    <div class="tiles">
      <button data-page="follow">互粉管理 ›<b id="mutual">—</b><small id="relation">已采集互粉</small></button>
      <button data-page="hot">今日热点 ›<b id="today">—</b><small id="trends">今日收录</small></button>
    </div>
    <footer><span>规划中</span><span>收益分析</span><span>AI 创作</span><button type="button" id="radarBtn" aria-expanded="false" aria-controls="radar" aria-label="展开爆款雷达">爆款雷达 ›</button></footer>
    <div id="radar" hidden></div>
  </section>`;
  const $ = id => root.getElementById(id);
  const card = root.querySelector('section'), dialog = root.querySelector('dialog');
  const radarEl = root.getElementById('radar'), radarBtn = root.getElementById('radarBtn');
  $('owner').textContent = '@'+account;
  let enabled = false, folded = false, narrow = false, refreshTimer, lastDay = '';
  function renderMode() {
    $('mini').hidden = !narrow && !folded;
    if (dialog.open && !narrow) dialog.close();
    const parent = narrow ? dialog : root;
    if (card.parentNode !== parent) parent.append(card);
    card.hidden = !narrow && folded;
    host.toggleAttribute('narrow', narrow);
  }
  /* 1.5.57：X 2026 改版后右栏容器可能不再带旧 data-testid，按搜索框位置向上回溯找右栏 */
  function findSidebar() {
    const direct = document.querySelector('[data-testid="sidebarColumn"]');
    if (direct) return direct;
    const search = document.querySelector('[data-testid="SearchBox_Search_Input"], input[aria-label="Search query"], input[placeholder="Search"]');
    let el = search && search.parentElement, best = null;
    const vw = window.innerWidth || document.documentElement.clientWidth || 0;
    while (el && el !== document.body) {
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      if (!r || r.width > 520 || r.left < vw * 0.5) break;
      if (r.width >= 240) best = el;
      el = el.parentElement;
    }
    return best || document.querySelector('[role="complementary"], aside[aria-label]');
  }
  /* 1.5.58：右栏容器通常比下方卡片内容宽，按下方卡片实测左右缩进让看板与之对齐 */
  function align(side) {
    if (narrow || !side) {
      if (host.style.paddingLeft || host.style.paddingRight) { host.style.paddingLeft = ''; host.style.paddingRight = ''; }
      return;
    }
    const box = host.getBoundingClientRect();
    if (!box.width) return;
    let best = null;
    const consider = r => {
      if (!r || r.width < 220 || r.width > box.width - 4 || r.height < 16) return;
      if (r.left < box.left - 2 || r.right > box.right + 2) return;
      if (!best || r.width > best.width) best = r;
    };
    for (const el of side.querySelectorAll('[role="search"], aside, section, [data-testid="trend"]')) consider(el.getBoundingClientRect());
    const input = side.querySelector('[data-testid="SearchBox_Search_Input"], input[aria-label="Search query"], input[placeholder="Search"]');
    for (let el = input; el && el !== side; el = el.parentElement) consider(el.getBoundingClientRect());
    const left = best ? Math.max(0, Math.round(best.left - box.left)) : 0;
    const right = best ? Math.max(0, Math.round(box.right - best.right)) : 0;
    const l = left ? left + 'px' : '', r = right ? right + 'px' : '';
    if (host.style.paddingLeft !== l) host.style.paddingLeft = l;
    if (host.style.paddingRight !== r) host.style.paddingRight = r;
  }
  function position() {
    if (!enabled || !live() || !CreatorKeys.visible(location.pathname,account)) {
      if (dialog.open) dialog.close();
      host.remove();
      return;
    }
    const side = findSidebar();
    const width = side?.getBoundingClientRect().width || 0;
    narrow = width < 270 || window.innerWidth < 1000;
    const nav = (document.querySelector('[data-testid="AppTabBar_Profile_Link"]') ||
      document.querySelector('a[aria-label="Profile"][href]'))?.closest('nav, header');
    const anchor = !narrow && side?.querySelector('aside, [data-testid="trend"]')?.closest('aside');
    const parent = narrow ? nav : anchor?.parentElement || side;
    if (!parent) { host.remove(); return; }
    if (host.parentElement !== parent) parent.insertBefore(host, anchor || (narrow ? null : parent.firstChild));
    align(side);
    const rgb = getComputedStyle(document.body).backgroundColor.match(/[\d.]+/g);
    host.toggleAttribute('dark', rgb && rgb[3] !== '0' ? Number(rgb[1]) < 115 : matchMedia('(prefers-color-scheme: dark)').matches);
    renderMode();
  }
  function toggle(value) {
    folded = value;
    api.storage.local.set({creatorFolded:folded});
    renderMode();
  }
  $('mini').onclick = () => { if (narrow) dialog.showModal(); else toggle(false); };
  $('fold').onclick = () => { if (dialog.open) dialog.close(); else toggle(true); };
  for (const btn of root.querySelectorAll('[data-page]')) btn.onclick = () => {
    api.runtime.sendMessage({type:'CREATOR_PANEL',page:btn.dataset.page});
  };
  /* 1.5.59：爆款雷达——看板内展开 X 趋势榜 + 关联帖子 + 参考改写（只读本机榜单，保留手动发送） */
  let radarOpen = false, radarLoading = false, radarData = null, radarPick = 0, radarLoadErr = '', radarTimer = 0;
  let radarBusy = {}, radarVariants = {}, radarErr = {}, radarNotice = '', radarNoticeTimer = 0;
  const rEsc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rNum = v => Number(v) || 0;
  const rFmt = n => { n = rNum(n); if (n >= 1e8) return (n / 1e8).toFixed(1) + '亿'; if (n >= 1e4) return (n / 1e4).toFixed(1) + '万'; if (n >= 1e3) return (n / 1e3).toFixed(1) + 'k'; return String(Math.round(n)); };
  const rAgo = ts => { ts = rNum(ts); if (!ts) return ''; const m = Math.max(0, Math.floor((Date.now() - ts) / 60000)); if (m < 1) return '刚刚'; if (m < 60) return m + ' 分钟前'; if (m < 1440) return Math.floor(m / 60) + ' 小时前'; return Math.floor(m / 1440) + ' 天前'; };
  const rHref = u => /^https:\/\/x\.com\//.test(String(u || '')) ? String(u) : '';
  function rNotice(txt) {
    radarNotice = txt; radarRender();
    clearTimeout(radarNoticeTimer);
    radarNoticeTimer = setTimeout(() => { radarNotice = ''; radarRender(); }, 1800);
  }
  function rPostById(id) {
    const d = radarData || {};
    for (const t of (d.trends || [])) for (const p of (t.posts || [])) if (p.id === id) return p;
    for (const p of (d.topPosts || [])) if (p.id === id) return p;
    return null;
  }
  function rCopy(text) {
    if (!text) return;
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand('copy');
        ta.remove(); rNotice(ok ? '已复制到剪贴板 ✓' : '复制失败，请手动选中');
      } catch (e) { rNotice('复制失败，请手动选中'); }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => rNotice('已复制到剪贴板 ✓'), fallback);
        return;
      }
    } catch (e) {}
    fallback();
  }
  function rChg(x) {
    if (x.change === 'up') return '<span class="rd-chg">↑' + rEsc(x.delta) + '</span>';
    if (x.change === 'new') return '<span class="rd-chg">新</span>';
    if (x.change === 'down') return '<span class="rd-chg">↓' + rEsc(Math.abs(x.delta || 0)) + '</span>';
    return '';
  }
  function rPostHtml(p) {
    const id = rEsc(p.id), href = rHref(p.url);
    const author = href ? '<a class="rd-author" href="' + rEsc(href) + '" target="_blank" rel="noopener noreferrer">@' + rEsc(p.author || 'unknown') + '</a>'
      : '<span class="rd-author">@' + rEsc(p.author || 'unknown') + '</span>';
    const rw = radarBusy[p.id] ? '<div class="rd-rw"><div class="rd-empty">正在生成参考改写…</div></div>'
      : radarErr[p.id] ? '<div class="rd-rw"><div class="rd-empty rd-err">' + rEsc(radarErr[p.id]) + '</div></div>'
      : (radarVariants[p.id] || []).length ? '<div class="rd-rw">' + radarVariants[p.id].map((v, i) =>
          '<div class="rd-v">' + rEsc(v) + '<div class="rd-ops"><button type="button" class="rd-btn" data-copyv="' + i + '" data-pid="' + id + '">复制这条</button></div></div>').join('') + '</div>' : '';
    return '<div class="rd-post">' +
      '<div class="rd-top">' + author + '<span class="rd-score">热度 ' + rEsc(p.score || 0) + '</span></div>' +
      '<div class="rd-text">' + rEsc(p.text || '') + '</div>' +
      '<div class="rd-meta">赞 ' + rFmt(p.likes) + ' · 转 ' + rFmt(p.reposts) + ' · 评 ' + rFmt(p.replies) + ' · 览 ' + rFmt(p.views) + '</div>' +
      '<div class="rd-ops">' + (href ? '<a class="rd-btn" href="' + rEsc(href) + '" target="_blank" rel="noopener noreferrer">原帖 ↗</a>' : '') +
      '<button type="button" class="rd-btn" data-rw="' + id + '">参考改写</button>' +
      '<button type="button" class="rd-btn" data-copy="' + id + '">复制原文</button></div>' + rw + '</div>';
  }
  function radarRender() {
    if (!radarEl) return;
    if (!radarOpen) { radarEl.hidden = true; return; }
    radarEl.hidden = false;
    const d = radarData || { trends: [], topPosts: [] };
    const trends = d.trends || [];
    const ts = d.summary || {};
    let html = '<div class="rd-head"><b>爆款雷达</b><small>' +
      (radarLoading ? '正在读取本机榜单…' : (ts.updatedAt ? 'X 榜单 · ' + rEsc(rAgo(ts.updatedAt)) + ' 采集' : 'X 榜单 · 等待采集')) +
      '</small><button type="button" class="rd-btn" data-radar-refresh>刷新</button><button type="button" class="rd-btn" data-radar-hot>今日热点</button></div>';
    if (radarNotice) html += '<div class="rd-empty">' + rEsc(radarNotice) + '</div>';
    if (radarLoadErr) html += '<div class="rd-empty rd-err">读取失败：' + rEsc(radarLoadErr) + '</div>';
    if (!trends.length) {
      html += '<div class="rd-empty">还没有 X 榜单数据。打开 X 首页或探索页停留几秒，右侧 What\'s happening 趋势会被动采到；也可以点上方「今日热点」→「立即检索」。</div>';
    } else {
      if (radarPick >= trends.length) radarPick = 0;
      html += '<div class="rd-list">' + trends.map((t, i) => {
        const url = rHref(t.url);
        return '<div class="rd-trend' + (i === radarPick ? ' on' : '') + '">' +
          '<button type="button" class="rd-pick" data-trend="' + i + '" title="' + rEsc(t.name) + (t.category ? ' · ' + rEsc(t.category) : '') + '">' +
            '<span class="rd-rank">' + rEsc(t.rank || (i + 1)) + '</span><span class="rd-name">' + rEsc(t.name) + '</span>' +
            rChg(t) + (t.count ? '<span class="rd-cnt">' + rFmt(t.count) + '</span>' : '') + '</button>' +
          (url ? '<a class="rd-go" href="' + rEsc(url) + '" target="_blank" rel="noopener noreferrer" title="在 X 搜索打开">↗</a>' : '') +
        '</div>';
      }).join('') + '</div>';
    }
    const cur = trends[radarPick] || null;
    let posts = cur ? (cur.posts || []) : [];
    let note = '';
    if (cur && !posts.length) { posts = d.topPosts || []; note = '该趋势本机暂无匹配帖子，下面是本机热门帖子'; }
    if (!cur && !posts.length) posts = d.topPosts || [];
    if (posts.length) {
      html += '<div class="rd-sec">' + rEsc(cur ? (cur.posts && cur.posts.length ? '相关帖子 · ' + cur.name : '本机热门帖子') : '本机热门帖子') + '</div>';
      if (note) html += '<div class="rd-empty">' + rEsc(note) + '</div>';
      html += '<div class="rd-posts">' + posts.map(rPostHtml).join('') + '</div>';
    } else if (trends.length) {
      html += '<div class="rd-sec">相关帖子</div><div class="rd-empty">本机还没有关联帖子。在 X 首页或搜索页滚动一会儿，或点「立即检索」补充采集。</div>';
    }
    radarEl.innerHTML = html;
  }
  function radarLoad() {
    if (!radarOpen) return;
    radarLoading = true; radarLoadErr = ''; radarRender();
    api.runtime.sendMessage({ type: 'HOT_RADAR', trendLimit: 8, postLimit: 3 }, r => {
      radarLoading = false;
      if (!r || !r.ok) {
        radarData = radarData || { trends: [], topPosts: [] };
        radarLoadErr = (r && r.error) || '未知原因';
      } else {
        radarData = r;
        if (radarPick >= (r.trends || []).length) radarPick = 0;
      }
      radarRender();
    });
  }
  function radarRewrite(id) {
    if (!id || radarBusy[id]) return;
    radarBusy[id] = true; radarErr[id] = ''; radarRender();
    api.runtime.sendMessage({ type: 'HOT_REWRITE', id: id, style: 'opinion' }, r => {
      radarBusy[id] = false;
      if (r && r.ok && (r.variants || []).length) { radarVariants[id] = r.variants; radarErr[id] = ''; }
      else radarErr[id] = (r && r.error) || '参考改写失败，请检查 AI 设置';
      radarRender();
    });
  }
  if (radarBtn) radarBtn.onclick = () => {
    radarOpen = !radarOpen;
    radarBtn.setAttribute('aria-expanded', radarOpen ? 'true' : 'false');
    radarRender();
    if (radarOpen) radarLoad();
  };
  if (radarEl) radarEl.onclick = ev => {
    const el = ev.target && ev.target.closest ? ev.target.closest('[data-trend],[data-rw],[data-copy],[data-copyv],[data-radar-refresh],[data-radar-hot]') : null;
    if (!el) return;
    if (el.hasAttribute('data-trend')) { const i = Number(el.getAttribute('data-trend')); radarPick = radarPick === i ? -1 : i; radarRender(); return; }
    if (el.hasAttribute('data-radar-refresh')) { radarLoad(); return; }
    if (el.hasAttribute('data-radar-hot')) { api.runtime.sendMessage({ type: 'CREATOR_PANEL', page: 'hot' }); return; }
    if (el.hasAttribute('data-copy')) { const p = rPostById(el.getAttribute('data-copy')); if (p) rCopy(p.text || ''); return; }
    if (el.hasAttribute('data-copyv')) { const id = el.getAttribute('data-pid'); const v = (radarVariants[id] || [])[Number(el.getAttribute('data-copyv'))]; if (v) rCopy(v); return; }
    if (el.hasAttribute('data-rw')) { radarRewrite(el.getAttribute('data-rw')); return; }
  };

  function refresh(includeFollow = false) {
    if (!live() || !enabled) return;
    api.runtime.sendMessage({type:'GROWTH_STATE'}, r => {
      const s = r?.summary;
      $('date').textContent = s ? s.day.slice(5) : '暂不可用';
      if (!s) return;
      for (const key of ['post','comment']) {
        $(key).textContent = s[key]+' / '+s[key+'Goal'];
        $(key === 'post' ? 'pb' : 'cb').value = s[key+'Pct'];
      }
    });
    api.runtime.sendMessage({type:'HOT_STATE'}, r => {
      $('today').textContent = r?.summary?.today ?? '—';
    });
    if (includeFollow) api.storage.local.get(['followData'], r => {
      const data = r.followData;
      const ready = data?.updatedAt?.following && data?.updatedAt?.followers;
      $('mutual').textContent = ready ? FollowCore.relationSets(data.following,data.followers).mutual.length : '—';
      $('relation').textContent = ready ? '已采集互粉' : '待采集双方名单';
    });
  }
  let needFollow = false;
  api.storage.onChanged.addListener(ch => {
    if (ch.creatorFolded) {folded = !!ch.creatorFolded.newValue; renderMode();}
    if (ch.tapeHotStateV1 && radarOpen) { clearTimeout(radarTimer); radarTimer = setTimeout(radarLoad, 600); }
    if (!ch.tapeGrowthStateV1 && !ch.tapeHotStateV1 && !ch.followData) return;
    needFollow ||= !!ch.followData;
    if (!refreshTimer) refreshTimer = setTimeout(() => {
      refreshTimer = null; refresh(needFollow); needFollow = false;
    }, 350);
  });
  function configure(settings) {
    if (!live()) return;
    enabled = settings.enabledSites?.x !== false && settings.creatorBoard !== false;
    position();
    if (enabled) refresh(true);
  }
  /* 1.5.62：扩展重载后旧上下文里的 storage 调用会同步抛 Extension context invalidated，全部静默兜底 */
  const readSettings = () => {
    try {
      chrome.storage.sync.get(['enabledSites','creatorBoard'],s => {
        try { void chrome.runtime.lastError; } catch (e) {}
        if (s) configure(s);
      });
    } catch (e) {}
  };
  const change = (values, area) => {
    if (area === 'sync' && (values.enabledSites || values.creatorBoard)) readSettings();
  };
  try { chrome.storage.onChanged.addListener(change); } catch (e) {}
  dispose(() => { clearTimeout(refreshTimer); clearTimeout(radarTimer); clearTimeout(radarNoticeTimer); host.remove(); try { chrome.storage.onChanged.removeListener(change); } catch (e) {} });
  api.storage.local.get(['creatorFolded'], r => {folded = !!r.creatorFolded; readSettings();});
  session.interval(() => {
    position();
    const day = Math.floor((Date.now()+28800000)/86400000);
    if (day !== lastDay) {if (lastDay !== '') refresh(); lastDay = day;}
  }, 900);
  on(window,'resize',position);
  on(window,'popstate',position);
});

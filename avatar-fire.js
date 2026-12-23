// TapePost · fan counts stay in this tab. No profile lookups or persistent cache.
(() => {
  'use strict';
  // Visual rank and orbit speed advance independently inside the blue band.
  const tiers = [
    {min:0,       level:0, seconds:0,    label:'<100'},
    {min:100,     level:1, seconds:0,    label:'100+'},
    {min:1000,    level:2, seconds:7.2,  label:'1千+'},
    {min:3000,    level:2, seconds:3.6,  label:'3千+'},
    {min:5000,    level:2, seconds:2.4,  label:'5千+'},
    {min:8000,    level:2, seconds:1.8,  label:'8千+'},
    {min:10000,   level:3, seconds:1.44, label:'1万+'},
    {min:100000,  level:4, seconds:1.2,  label:'10万+'},
    {min:1000000, level:5, seconds:.9,   label:'100万+'}
  ];
  const names = ['火种', '星火', '蓝焰', '青焰', '橙焰', '赤焰'];
  // 1.5.74：头像下方粉丝数标签统一用 k / 万 作单位：<1 千显示原数，1 千~1 万显示 x.xk，1 万以上 x.x万（≥100 万取整），≥1 亿 x.x亿
  function fmtFans(n) {
    if (!Number.isFinite(n) || n <= 0) return '';
    if (n >= 1e8) return (Math.round(n / 1e7) / 10).toFixed(1).replace(/\.0$/, '') + '亿粉';
    if (n >= 1e4) {
      const w = n / 1e4;
      const t = w >= 100 ? String(Math.round(w)) : (Math.round(w * 10) / 10).toFixed(1).replace(/\.0$/, '');
      return t + '万粉';
    }
    if (n >= 1000) return (Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '') + 'k粉';
    return Math.round(n) + '粉';
  }
  // Rim, midtone, hot core, highlight.
  const colors = [
    ['#ff9954','#ffb510','#ffcf45','#fff7a4'],
    ['#ff7922','#ffb510','#ffcf45','#fff7a4'],
    ['#2155ff','#268aff','#78d5ff','#e4f7ff'],
    ['#008cae','#00cedb','#7effed','#e9fffa'],
    ['#ff6300','#ff9c08','#ffda32','#fff7a4'],
    ['#e4062e','#ff3421','#ff9c29','#fff09c']
  ];
  const svg = (name, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key, value);
    return el;
  };

  function ring(tier, member = false, size = 'feed', fans = '', inCard = false, tags = '') {
    const {min, level, seconds} = tier || {min:'unknown',level:0,seconds:0};
    const [ink, mid, hot, highlight] = colors[level];
    const art = svg('svg', {class:'tp-avatar-fire', 'data-level':level, 'data-tier':min, 'data-member':member, 'data-size':size, 'data-fans':fans, 'data-card':inCard ? '1' : '0', 'data-tags':tags, viewBox:'-12 -16 64 72', 'aria-hidden':'true'});
    const circle = (r, stroke, width, extra={}) =>
      art.append(svg('circle', {cx:20,cy:20,r,fill:'none',stroke,'stroke-width':width,...extra}));
    if (member) {
      const title = svg('title',{});
      title.textContent = 'TapeOut · BEM 成员帽';
      art.append(title);
    }
    if (tier) drawFire();
    if (member) addCap(art,size);
    return art;

    function drawFire() {
      // Mirror the two wings around the centre. The hot inner edge follows
      // the avatar, leaving the face and the star row outside the animation.
      const blaze = svg('g',{class:'tp-blaze'});
      art.append(blaze);
      const shape = (group,fill,d) => group.append(svg('path',{fill,d}));
      for (const side of [-1,1]) {
        const wing = svg('g',{transform:'translate(20 0) scale('+side+' 1)'});
        blaze.append(wing);
        if (level >= 4) {
          shape(wing,ink,'M17 8Q24 6 29 -6C30 4 25 8 24 12L29 7Q30 14 24 20L28 18Q27 29 15 35Q23 20 17 8Z');
          shape(wing,mid,'M17 10Q23 9 28 0L22 15L27 12Q25 21 20 24Z');
        }
        if (level === 5) {
          shape(wing,mid,'M13 4Q17 0 17 -8L20 -2L26 -12Q26 1 16 8ZM20 27L27 23Q24 36 6 41L16 33Z');
          shape(wing,hot,'M15 6L18 -4L19 1L24 -6Q22 3 15 6ZM21 29L25 26L15 36Z');
        }
        if (level >= 3) {
          shape(wing,ink,'M7 3Q16 1 14 -7Q21 -3 19 6L24 1Q24 12 20 18Z');
          shape(wing,mid,'M10 3L16 -2L16 6L22 4L18 13Z');
        }
        if (level >= 1) {
          shape(wing,ink,'M0 0Q7 -2 7 -9Q13 -6 12 5Z');
          shape(wing,mid,'M3 1Q8 -2 8 -5L11 3Z');
        }
        if (level >= 2) {
          shape(wing,mid,'M11 3Q18 5 20 1Q24 9 21 16Z');
          shape(wing,hot,'M12 4L19 5L21 12Z');
          const sparks = svg('g',{class:side===1?'tp-ember':'tp-ember tp-late'});
          shape(sparks,mid,'M11 -6L12 -8L13 -6L12 -4Z');
          if (level >= 4) shape(sparks,hot,'M19 -10L20 -7L22 -6L20 -5L19 -2L18 -5L16 -6L18 -7Z');
          if (level === 5) shape(sparks,mid,'M27 1L29 -2L28 2ZM24 16L26 12L27 15L26 19Z');
          wing.append(sparks);
        }
      }
      const core = svg('g',{transform:'translate(20 1) scale('+(.56+level*.13)+' '+(.52+level*.105)+')'});
      shape(core,ink,'M-6 0Q-9 -4 -6 -9L-4 -5Q-5 -9 2 -13Q0 -8 4 -6L6 -10Q9 -3 5 0Z');
      shape(core,mid,'M-5 0L-5 -5L-3 -3L0 -9Q1 -6 4 -4L5 -6L4 0Z');
      shape(core,highlight,'M-2 0Q-3 -2 0 -5L3 0Z');
      blaze.append(core);
      circle(21,ink,1.25+level*.32);
      if (level >= 2) circle(20.4,hot,.95);
      if (seconds) {
        art.style.setProperty('--tp-orbit',seconds+'s');
        // Uneven arcs and a bright leading dot make one full turn easy to follow.
        const orbit = svg('g',{class:'tp-fire-orbit'});
        // Symmetric bounds keep the off-centre marker from shifting the rotation axis.
        orbit.append(svg('rect',{x:-4,y:-4,width:48,height:48,fill:'none'}));
        orbit.append(svg('circle',{cx:20,cy:20,r:21.4,fill:'none',stroke:highlight,
          'stroke-width':1.45,'stroke-dasharray':'23 14 5 25 11 60','stroke-linecap':'round'}));
        orbit.append(svg('circle',{cx:41.4,cy:20,r:2.25,stroke:ink,'stroke-width':.85,fill:highlight}));
        art.append(orbit);
      }
      // 1.5.75：悬浮资料卡里的头像不再把星标压在头像下缘（会顶到卡片里的名字），改由 cardStars() 画在头像右侧。
      if (inCard) return;
      // Place large-profile stars along the rim so they clear the display name.
      const stars = svg('g', {class:'tp-fire-stars',fill:ink,'stroke-linejoin':'round'});
      const large = size !== 'feed';
      const scale = large ? .91 : level === 5 ? 1.23 : 1.4;
      const d = 'M0 -3.95L1.14 -1.3L3.95 -1.12L1.82 .8L2.38 3.6L0 2.05L-2.38 3.6L-1.82 .8L-3.95 -1.12L-1.14 -1.3Z';
      for (let i=0; i<=level; i++) {
        const pos = i-level/2;
        const angle = pos*.374;
        const x = large ? 20+21*Math.sin(angle) : 20+pos*(level===5 ? 10 : 11);
        const y = large ? 20+21*Math.cos(angle) : 46.3-pos*pos*1.6;
        const slot = svg('g',{transform:'translate('+x+' '+y+') scale('+scale+')'});
        const star = svg('g',{class:'tp-rank-star'});
        star.style.animationDelay = (-i*.28)+'s';
        star.style.setProperty('--tp-facet',hot);
        star.append(svg('path',{d,stroke:'#fff','stroke-width':1.3,'paint-order':'stroke fill'}));
        star.append(svg('path',{d,stroke:'#241833','stroke-width':.42,fill:'none'}));
        star.append(svg('path',{d:'M0 -3.2L0 0L-1.5 -.64L-.74 -.76Z',fill:highlight}));
        slot.append(star);
        stars.append(slot);
      }
      art.append(stars);
    }
  }

  // 1.5.75：悬浮资料卡（HoverCard）里的星级：改为头像右侧一排小星，卡片里的名字区域不再被压住。
  function cardStars(tier) {
    const {level} = tier || {level:0};
    const [ink, mid, hot, highlight] = colors[level];
    const n = level + 1, step = 13.5, pad = 7, h = 16;
    const w = pad * 2 + (n - 1) * step;
    const box = svg('svg', {class:'tp-card-stars', 'data-level':level, 'data-count':n, width:w, height:h,
      viewBox:'0 0 '+w+' '+h, fill:ink, 'stroke-linejoin':'round', 'aria-hidden':'true'});
    const d = 'M0 -3.95L1.14 -1.3L3.95 -1.12L1.82 .8L2.38 3.6L0 2.05L-2.38 3.6L-1.82 .8L-3.95 -1.12L-1.14 -1.3Z';
    for (let i = 0; i < n; i++) {
      const slot = svg('g', {transform:'translate('+(pad + i*step)+' '+(h/2)+') scale(1.62)'});
      const star = svg('g', {class:'tp-rank-star'});
      star.style.animationDelay = (-i*.28)+'s';
      star.style.setProperty('--tp-facet', hot);
      star.append(svg('path', {d, stroke:'#fff', 'stroke-width':1.2, 'paint-order':'stroke fill'}));
      star.append(svg('path', {d, stroke:'#241833', 'stroke-width':.42, fill:'none'}));
      star.append(svg('path', {d:'M0 -3.2L0 0L-1.5 -.64L-.74 -.76Z', fill:highlight}));
      slot.append(star);
      box.append(slot);
    }
    return box;
  }

  // Vector lettering stays readable on 40px avatars without page fonts or SVG IDs.
  function addCap(art,size) {
    const cap = svg('g',{class:'tp-bem-cap',transform:size==='feed'
      ? 'translate(20 2) rotate(-6)' : 'translate(20 1) rotate(-6) scale(.96)'});
    const path = (d,fill,attrs={}) => cap.append(svg('path',{d,fill,...attrs}));
    const line = (d,stroke,width,cls='') => path(d,'none',{stroke,'stroke-width':width,
      'stroke-linejoin':'round','stroke-linecap':'round',class:cls});
    const edge = {stroke:'#190e25','stroke-linejoin':'round','stroke-width':.85};
    // Six-panel midnight cap, amber piping and an offset visor.
    path('M-4 -12Q-3 -15 1 -14L2 -12Z','#ff9616',edge);
    path('M-19 3L-18 -4Q-17 -12 -3 -13Q11 -14 15 -6L17 1Q-2 -3 -19 3Z','#17142f',edge);
    path('M-18 1Q-19 -10 -5 -12Q-13 -10 -13 0Z','#55356f');
    path('M-15 -7Q-10 -12 0 -12L-7 -10L-11 -7Z','#9365a5');
    path('M10 -10Q15 -8 16 0L13 -1Z','#ac371a');
    line('M-19 2L-18 -4Q-17 -12 -3 -13Q11 -14 15 -6L16 0','#ff9129',1.1);
    line('M-18 -1L-15 -2L-14 -5L-12 -6M10 -10L12 -5L15 -4','#ff6630',.85);
    line('M-18 0L-14 -1L-13 -4L-11 -5','#73faff',.8,'tp-bem-signal');
    path('M-19 1Q-5 -3 15 -1L24 4Q18 8 7 5Q-3 1 -18 5Z','#c43b08',edge);
    path('M-18 1Q-1 -3 15 -1L24 4Q16 5 8 3Q-3 0 -18 4Z','#ff9418');
    path('M-6 1L14 -1L22 3L9 2Z','#ffda57');
    const rail='M-18 4Q-4 .2 8 4Q17 7 24 4';
    line(rail,'#ff7216',1.15);
    line(rail,'#fffad2',1.15,'tp-bem-sweep');
    // BEM is drawn with three custom block glyphs and two open counters.
    path('M-10 -2V-10H-5Q-2 -10 -2 -8Q-2 -6.6 -3.35 -6.1Q-1.6 -5.8 -1.6 -4Q-1.6 -2 -4 -2ZM-7.7 -8.25V-6.9H-5Q-4 -7.6 -5 -8.25ZM-7.7 -5.25V-3.8H-4.8Q-3.6 -4.5 -4.8 -5.25Z','currentColor',{'fill-rule':'evenodd',class:'tp-bem-letter'});
    path('M-.6 -10H5V-8.1H1.5V-7H4.6V-5.2H1.5V-4H5V-2H-.6Z','currentColor',{class:'tp-bem-letter tp-bem-e'});
    path('M6 -2V-10H8.3L10.1 -6.5L11.8 -10H14V-2H12V-6.5L10 -3L8 -6.5V-2Z','currentColor',{class:'tp-bem-letter tp-bem-m'});
    for (const letter of cap.querySelectorAll('.tp-bem-letter')) {
      letter.setAttribute('transform','translate(-1 .25) scale(.9 1)');
    }
    for (const side of [-1,1]) {
      const burst = svg('g',{transform:'translate('+(side*17)+' -6) scale('+side+' 1)'});
      const bolt = svg('g',{class:side===1?'tp-bem-jet':'tp-bem-jet tp-bem-left'});
      bolt.append(svg('path',{fill:'#ff6713',d:'M0 3L5 -1L4 1L10 -1L3 5L4 3Z'}));
      bolt.append(svg('path',{fill:'#ffea78',d:'M0 3L6 1L3 3ZM2 -1L6 -5L5 -2Z'}));
      burst.append(bolt);
      cap.append(burst);
    }
    path('M12 -14L13 -11L16 -10L13 -9L12 -6L11 -9L8 -10L11 -11Z','#fff8c3',{class:'tp-bem-spark'});
    art.append(cap);
  }

  if (location.protocol === 'chrome-extension:') {
    document.getElementById('tp-cap-preview')?.append(ring(tiers[6],true,'profile'));
    const preview = document.getElementById('tp-fire-preview');
    if (preview) tiers.forEach(tier => {
      const {label,level,seconds} = tier;
      const item = document.createElement('span');
      const icon = document.createElement('i');
      icon.append(ring(tier));
      item.title = (level+1)+' 星 · '+names[level]+' · '+label+' 粉丝 · '+(seconds ? seconds+' 秒/圈' : '静态');
      item.append(icon,label);
      preview.append(item);
    });
    return;
  }

  const counts = new Map();
  // 1.5.83：从当前页面已渲染的简介（UserDescription）收集 handle → bio，只存本页内存，不请求、不外发
  const bios = new Map();
  const RESERVED_PATHS = new Set(['home','explore','search','notifications','messages','settings','i','compose','login','signup','tos','privacy']);
  function collectBios() {
    for (const el of document.querySelectorAll('[data-testid="UserDescription"]')) {
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      let handle = '';
      const card = el.closest('[data-testid="HoverCard"],[data-testid="hoverCard"],[data-testid="UserCell"]');
      if (card) {
        for (const a of card.querySelectorAll('a[href]')) {
          const h = handleFromHref(a.getAttribute('href') || '');
          if (h) { handle = h; break; }
        }
      } else if (!el.closest('aside,[data-testid="sidebarColumn"],article,[data-testid="tweet"]')) {
        const m = location.pathname.match(/^\/([a-z0-9_]{1,15})(?:\/|$)/i);
        if (m && !RESERVED_PATHS.has(m[1].toLowerCase())) handle = m[1].toLowerCase();
      }
      if (!handle || bios.get(handle) === text) continue;
      bios.delete(handle);
      bios.set(handle, text);
      if (bios.size > 3000) bios.delete(bios.keys().next().value);
    }
  }
  const memberKey = 'tpTapeOutMembersV1';
  const tagKey = 'tpMemberTagsV1';
  const tagApi = globalThis.TapeMemberTags;
  let members = new Set();
  let tagStore = {};
  function setMembers(handles) {
    members = new Set(Array.isArray(handles) ? handles : []);
    schedule();
  }
  const sizes = new WeakMap();
  function profileTotal(handle) {
    const link = document.querySelector('a[href="/'+handle+'/verified_followers" i],a[href="/'+handle+'/followers" i]');
    const parts = link?.textContent.trim().replace(/,/g,'').match(/^([0-9]+(?:[.][0-9]+)?)\s*(K|M|B|万|亿)?/i);
    if (!parts) return;
    return Math.round(Number(parts[1])*({K:1e3,M:1e6,B:1e9,万:1e4,亿:1e8}[parts[2]?.toUpperCase()]||1));
  }
  const selector = '[data-testid^="UserAvatar-Container-"]';
  const profileImage = 'img[src*="pbs.twimg.com/profile_images/"],img[src*="pbs.twimg.com/sticky/default_profile_images/"]';
  const photoLinks = 'a[href$="/photo"],a[aria-label="Opens profile photo"]';
  const candidates = selector + ',' + profileImage + ',' + photoLinks + ',a[href$="/followers"],a[href$="/verified_followers"]';
  // 1.5.71：主页大头像 / 侧栏账号头像不一定带 UserAvatar-Container 容器，原逻辑只认
  // 带 data-testid 的容器或「position 非 static 且 overflow visible」的方形外层，
  // X 换成普通方形容器后这类头像找不到挂载点 → 效果消失。这里按「头像方形包装层」兜底：
  // 从 img / 头像链接向上找第一个宽高≈头像尺寸的方形块，不要求它已定位或已裁切；
  // 画的时候再给挂载点补 tp-fire-pos（仅 position:static 时）和 overflow:visible。
  function handleFromHref(href) {
    try {
      const m = new URL(href, location.origin).pathname.match(/^\/([a-z0-9_]{1,15})(?:\/photo)?\/?$/i);
      return m ? m[1].toLowerCase() : '';
    } catch (e) { return ''; }
  }
  function squareAround(node, maxDepth) {
    const w0 = node.offsetWidth || 0;
    if (w0 < 24) return null;
    // 取最外层的方形包装（仍与头像同尺寸）：它才是 X 用来裁圆的那层，列进
    // tp-fire-host 后 overflow:visible 才能让火焰伸出圆外，不被内层裁掉。
    let found = null;
    let el = node.parentElement;
    for (let d = 0; el && d < maxDepth; d++, el = el.parentElement) {
      const w = el.offsetWidth;
      if (w < 24 || Math.abs(w - el.offsetHeight) > 2) continue;
      if (Math.abs(w - w0) > Math.max(2, w0 * 0.2)) continue;
      found = el;
    }
    return found;
  }
  function coveredByHost(el, hosts) {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (hosts.has(n)) return true;
    for (const k of hosts.keys()) if (k !== el && el.contains(k)) return true;
    return false;
  }
  function fallbackAvatars(hosts) {
    for (const img of document.querySelectorAll(profileImage)) {
      const w = img.offsetWidth || 0;
      if (w < 24 || coveredByHost(img, hosts)) continue;
      let handle = '';
      const link = img.closest('a[href]');
      if (link) handle = handleFromHref(link.getAttribute('href') || '');
      if (!handle) {
        const tagged = img.closest(selector);
        const tm = tagged && (tagged.getAttribute('data-testid') || '').match(/^UserAvatar-Container-([a-z0-9_]{1,15})$/i);
        if (tm) handle = tm[1].toLowerCase();
      }
      if (!handle) {
        // 侧栏左下角账号切换（button aria-label="Account menu"）里的头像
        const holder = img.closest('button[aria-label="Account menu"],[data-testid="SideNav_AccountSwitcher_Button"]');
        const txt = holder ? (holder.getAttribute('aria-label') || '') + ' ' + (holder.textContent || '') : '';
        const m = txt.match(/@([a-z0-9_]{1,15})\b/i);
        if (m) handle = m[1].toLowerCase();
      }
      if (!handle) continue;
      const big = w >= 80;
      const host = squareAround(img, big ? 7 : 4) || (big && link) || img.parentElement;
      if (!host || hosts.has(host)) continue;
      hosts.set(host, handle);
      sizes.set(host, big ? 'profile' : 'feed');
    }
    // 主页大头像若是背景图 / 无 pbs img 节点，则直接按「查看头像」链接兜底
    for (const a of document.querySelectorAll(photoLinks)) {
      if (coveredByHost(a, hosts)) continue;
      const handle = handleFromHref(a.getAttribute('href') || '');
      if (!handle) continue;
      const img = a.querySelector('img');
      const w = Math.max(a.offsetWidth || 0, img ? img.offsetWidth || 0 : 0);
      if (w < 60) continue;
      const host = (img && squareAround(img, 7)) || squareAround(a, 4) || a;
      if (!host || hosts.has(host)) continue;
      hosts.set(host, handle);
      sizes.set(host, 'profile');
    }
  }
  function avatars() {
    const hosts = new Map();
    const photo = location.pathname.match(/^\/([a-z0-9_]{1,15})\/photo\/?$/i)?.[1].toLowerCase();
    for (const node of document.querySelectorAll(selector+','+profileImage)) {
      if (node.matches(selector)) {
        const handle = node.dataset.testid.match(/^UserAvatar-Container-([a-z0-9_]{1,15})$/i)?.[1];
        if (handle) {
          sizes.set(node,node.offsetWidth>=80?'profile':'feed');
          hosts.set(node,handle.toLowerCase());
        }
        continue;
      }
      const link = node.closest('a[href]');
      const dialog = photo && node.closest('[role="dialog"]') && node.offsetWidth>=80;
      const handle = dialog ? photo : link?.pathname.match(/^\/([a-z0-9_]{1,15})(?:\/photo)?\/?$/i)?.[1].toLowerCase();
      if (!handle || (!dialog && link.origin !== location.origin)) continue;
      const large = dialog || (node.offsetWidth>=80 && /\/photo\/?$/i.test(link.pathname));
      const host = node.closest(selector);
      if (!large && hosts.has(host)) continue;
      // Keep the original rounded clip intact. Attach to a square outside it.
      let box = large ? (dialog ? node : link).parentElement : link.parentElement;
      for (let depth=0; box && depth<(large?7:1); depth++,box=box.parentElement) {
        const width=box.offsetWidth;
        if (width<24 || Math.abs(width-box.offsetHeight)>2 ||
            Math.abs(width-node.offsetWidth)>Math.max(2,large?node.offsetWidth*.16:0)) continue;
        const style = getComputedStyle(box);
        if (style.position==='static' || (large && style.overflow!=='visible')) continue;
        if (host && large) hosts.delete(host);
        sizes.set(box,dialog?'photo':large?'profile':'feed');
        hosts.set(box,handle);
        break;
      }
    }
    fallbackAvatars(hosts);
    return hosts;
  }
  let enabled = false, pending = false;
  const nameTags = new WeakMap();
  // 1.5.80：在信息流帖子作者名字行里找本账号的链接（@handle 链接后插标签）
  function nameAnchor(tweet, handle) {
    const h = handle.toLowerCase();
    for (const a of tweet.querySelectorAll('[data-testid="User-Name"] a[href]')) {
      let p = '';
      try { p = new URL(a.getAttribute('href') || '', location.origin).pathname.toLowerCase(); } catch (e) {}
      if (p === '/' + h || p === '/' + h + '/') return a;
    }
    return null;
  }
  // 1.5.82：类别与关键词拆成独立小胶囊（宽度随字数自适应）；关键词按各自配色显示，过滤与类别同名的重复词
  function tagParts(tagInfo) {
    const kws = [];
    (tagInfo.keywords || []).forEach((k, i) => {
      if (String(k).toLowerCase() === String(tagInfo.label).toLowerCase()) return;
      kws.push({text: k, color: (tagInfo.keywordColors && tagInfo.keywordColors[i]) || '#60a5fa'});
    });
    return kws;
  }
  function tagSig(tagInfo, parts) {
    return tagInfo ? [tagInfo.category, tagInfo.label, parts.map(p => p.text).join(',')].join('|') : '';
  }
  function newTag(tagInfo, parts) {
    const tag = document.createElement('span');
    tag.className = 'tp-fire-tags';
    tag.dataset.cat = tagInfo.category;
    tag.dataset.sig = tagSig(tagInfo, parts);
    tag.style.setProperty('--tp-cat', tagInfo.color);
    tag.title = tagInfo.full + (parts.length ? '：' + parts.map(p => p.text).join('、') : '');
    const cat = document.createElement('span');
    cat.className = 'tp-tag tp-tag-cat';
    cat.textContent = tagInfo.label;
    tag.append(cat);
    for (const p of parts) {
      const kw = document.createElement('span');
      kw.className = 'tp-tag tp-tag-kw';
      kw.textContent = p.text;
      kw.style.setProperty('--tp-kw', p.color);
      tag.append(kw);
    }
    return tag;
  }
  function paint() {
    pending = false;
    if (!enabled) return;
    if (!chrome.runtime?.id) return toggle(false);
    collectBios();
    const hosts = avatars();
    for (const host of document.querySelectorAll('.tp-fire-host')) {
      if (!hosts.has(host)) hosts.set(host,null);
    }
    const liveNameTags = new Set();
    for (const [host,handle] of hosts) {
      const size = sizes.get(host);
      const member = members.has(handle);
      // 1.5.75：悬浮资料卡（鼠标停在头像/名字上弹出的那张卡）——粉丝数不显示（会压住卡片里的名字），星级改到头像右侧
      const inCard = !!host.closest?.('[data-testid="HoverCard"],[data-testid="hoverCard"]');
      const total = counts.get(handle) ?? (handle && size!=='feed' ? profileTotal(handle) : undefined);
      const fans = inCard ? '' : fmtFans(total);
      // 1.5.81：粉丝数 ≥1 万 → 标签底色渐变红（大 V 一眼可辨）
      const fansHot = !inCard && total != null && total >= 10000 ? '1' : '0';
      // 1.5.76：X 账号列表（UserCell）里头像下方追加类别 / 关键词标签（本机标注）
      const inList = !inCard && !!host.closest?.('[data-testid="UserCell"]');
      // 1.5.80：信息流帖子（含回复 / 引用）作者头像 → 标签改放作者名字行；不再限制成员名单，所有账号都打
      const tweet = !inCard && !inList && size === 'feed' ? host.closest?.('article[data-testid="tweet"]') : null;
      const tagInfo = !inCard && handle && tagApi ? tagApi.meta(handle, tagStore[handle], member, bios.get(handle) || '') : null;
      const parts = tagInfo ? tagParts(tagInfo) : [];
      const tagSigText = tagSig(tagInfo, parts);
      const tagOnAvatar = !!(tagInfo && inList);
      const tagOnName = !!(tagInfo && tweet);
      if (tagOnName) {
        const anchor = nameAnchor(tweet, handle);
        const prev = nameTags.get(host);
        if (anchor) {
          if (prev && prev.tag.isConnected && prev.anchor === anchor && prev.sig === tagSigText &&
              prev.cat === tagInfo.category) {
            liveNameTags.add(prev.tag);
          } else {
            let tag = null;
            const sib = anchor.nextElementSibling;
            if (sib && sib.classList?.contains('tp-fire-tags') && sib.dataset.place === 'name' &&
                sib.dataset.handle === handle && sib.dataset.sig === tagSigText && sib.dataset.cat === tagInfo.category) {
              tag = sib;
              if (prev && prev.tag !== tag) prev.tag.remove();
            } else {
              if (prev) prev.tag.remove();
              tag = newTag(tagInfo, parts);
              tag.dataset.place = 'name';
              tag.dataset.handle = handle;
              anchor.insertAdjacentElement('afterend', tag);
            }
            nameTags.set(host, {tag, anchor, sig: tagSigText, cat: tagInfo.category});
            liveNameTags.add(tag);
          }
        } else if (prev) {
          prev.tag.remove();
          nameTags.delete(host);
        }
      } else {
        const prev = nameTags.get(host);
        if (prev) { prev.tag.remove(); nameTags.delete(host); }
      }
      const old = host.querySelector(':scope > .tp-avatar-fire');
      const oldFans = host.querySelector(':scope > .tp-fire-fans');
      const oldStars = host.querySelector(':scope > .tp-card-stars');
      const oldTags = host.querySelector(':scope > .tp-fire-tags');
      const tier = tiers.findLast(t => total != null && total >= t.min);
      const hostTags = tagOnAvatar ? tagSigText : '';
      if (old && (tier || member) && old.dataset.tier === String(tier?.min ?? 'unknown') &&
          old.dataset.member === String(member) && old.dataset.size === size && old.dataset.fans === fans &&
          old.dataset.card === (inCard ? '1' : '0') && old.dataset.tags === hostTags) {
        if ((!fans || (oldFans && oldFans.textContent === fans && oldFans.dataset.hot === fansHot)) &&
            (!hostTags || (oldTags && oldTags.dataset.sig === hostTags && oldTags.dataset.cat === tagInfo.category))) continue;
      }
      old?.remove();
      oldFans?.remove();
      oldStars?.remove();
      oldTags?.remove();
      host.classList.toggle('tp-fire-host', !!tier || member);
      if (tier || member) {
        if (getComputedStyle(host).position === 'static') host.classList.add('tp-fire-pos');
        host.append(ring(tier,member,size,fans,inCard,hostTags));
        // 1.5.75：悬浮资料卡里头像右侧显示星级（不压名字）
        if (inCard && tier) host.append(cardStars(tier));
        // 1.5.73：头像下面显示「几万粉」（只显示已知的公开粉丝数；未知不猜）；1.5.75 起悬浮资料卡里不显示
        if (fans) {
          const label = document.createElement('span');
          label.className = 'tp-fire-fans';
          label.dataset.size = size === 'feed' ? 'feed' : 'profile';
          label.dataset.hot = fansHot;
          label.textContent = fans;
          host.append(label);
        }
        if (tagOnAvatar) {
          const tag = newTag(tagInfo, parts);
          tag.dataset.size = size === 'feed' ? 'feed' : 'profile';
          host.append(tag);
        }
      } else {
        host.classList.remove('tp-fire-pos');
      }
    }
    for (const el of document.querySelectorAll('.tp-fire-tags[data-place="name"]')) {
      if (!liveNameTags.has(el)) el.remove();
    }
  }
  function schedule() {
    if (enabled && !pending) {
      pending = true;
      setTimeout(paint, 120);
    }
  }
  document.addEventListener('load', event => {
    if (enabled && event.target.matches?.(profileImage)) schedule();
  }, true);
  const observer = new MutationObserver(records => {
    if (pending) return;
    for (const record of records) {
      if (record.type === 'attributes' && (record.attributeName === 'data-testid' ||
          record.target.closest('.tp-fire-host') || record.target.matches(profileImage) ||
          (record.attributeName === 'href' && record.target.querySelector(profileImage)))) return schedule();
      if ([...record.addedNodes,...record.removedNodes].some(node =>
        node.nodeType === 1 && (node.matches(candidates) || node.querySelector(candidates) ||
          // 1.5.80：名字行被 X 重绘 / 标签被移除时也要补回（信息流标签挂在 User-Name 内）
          // 1.5.83：页面新出现的简介（资料卡 / 列表）也要触发重算
          node.matches('.tp-fire-tags[data-place="name"],[data-testid="User-Name"],[data-testid="UserDescription"]') ||
          node.querySelector('.tp-fire-tags[data-place="name"],[data-testid="User-Name"],[data-testid="UserDescription"]')))) return schedule();
    }
  });
  function toggle(on) {
    enabled = on;
    observer.disconnect();
    if (on) {
      observer.observe(document,{subtree:true,childList:true,attributeFilter:['data-testid','href','src']});
      schedule();
    } else {
      document.querySelectorAll('.tp-fire-host').forEach(host => {
        host.querySelector(':scope > .tp-avatar-fire')?.remove();
        host.querySelector(':scope > .tp-fire-fans')?.remove();
        host.querySelector(':scope > .tp-card-stars')?.remove();
        host.querySelector(':scope > .tp-fire-tags')?.remove();
        host.classList.remove('tp-fire-host','tp-fire-pos');
      });
    }
  }
  window.addEventListener('message', event => {
    const d = event.data;
    if (event.source !== window || event.origin !== location.origin || d?.__tapeFollow !== true ||
        d.type !== 'TAPE_AVATAR_COUNTS' || !Array.isArray(d.entries)) return;
    for (const entry of d.entries.slice(-800)) {
      if (!Array.isArray(entry)) continue;
      const [handle,total] = entry;
      if (typeof handle !== 'string' || !/^[a-z0-9_]{1,15}$/.test(handle) ||
          !Number.isSafeInteger(total) || total < 0) continue;
      counts.delete(handle);
      counts.set(handle,total);
      if (counts.size > 3000) counts.delete(counts.keys().next().value);
    }
    schedule();
  });
  window.postMessage({__tapeFollow:true,type:'TAPEFOLLOW_CMD',action:'avatarReady'},location.origin);
  window.addEventListener('resize',schedule);
  window.addEventListener('popstate',schedule);
  window.navigation?.addEventListener('navigatesuccess',schedule);
  chrome.storage.local?.get([memberKey,tagKey]).then(s=>{tagStore = s[tagKey] || {}; setMembers(s[memberKey]);}).catch(()=>{});
  chrome.storage.sync.get(['xAvatarFire']).then(s => toggle(s.xAvatarFire !== false)).catch(() => toggle(false));
  chrome.storage.onChanged.addListener((changes,area) => {
    if (area==='local' && changes[memberKey]) setMembers(changes[memberKey].newValue);
    if (area==='local' && changes[tagKey]) {tagStore = changes[tagKey].newValue || {}; schedule();}
    if (area === 'sync' && changes.xAvatarFire) toggle(changes.xAvatarFire.newValue !== false);
  });
})();

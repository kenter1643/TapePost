# -*- coding: utf-8 -*-
"""生成 Chrome Web Store 商店截图（1280x800）→ 输出 HTML，供 Chrome headless 渲染。
设计：深色科技风，贴合 1.5.x 真实弹窗主题（深底 + 橙红渐变 + 品牌橙）。
用法：python3 tools/gen_store_shots.py  → 生成 store/assets/screenshots/_html/*.html
"""
import base64, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'store', 'assets', 'screenshots', '_html')
os.makedirs(OUT, exist_ok=True)

with open(os.path.join(ROOT, 'icons', 'icon256.png'), 'rb') as f:
    ICON = 'data:image/png;base64,' + base64.b64encode(f.read()).decode()

CSS = r"""
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1280px;height:800px;overflow:hidden}
body{
  font-family:"PingFang SC","Hiragino Sans GB","Microsoft YaHei",-apple-system,BlinkMacSystemFont,sans-serif;
  color:#f3f6fa;background:#0c0a16;position:relative;
  background-image:
    radial-gradient(760px 380px at 50% -10%,rgba(255,94,77,.20),transparent 62%),
    radial-gradient(620px 420px at 115% -4%,rgba(255,180,60,.15),transparent 58%),
    radial-gradient(680px 460px at -12% 116%,rgba(120,90,255,.13),transparent 60%),
    linear-gradient(180deg,#150a12 0%,#0c0a16 52%,#090b13 100%);
}
body::before{content:"";position:absolute;inset:-30% -20%;pointer-events:none;
  background:repeating-linear-gradient(118deg,rgba(255,94,77,.035) 0 24px,rgba(255,170,60,.026) 24px 48px,transparent 48px 86px);
  transform:skewY(-5deg)}
.topbar{position:absolute;top:0;left:0;right:0;height:7px;background:linear-gradient(92deg,#ffe14d,#ff9a3d 45%,#ff5f4d)}
.wrap{position:relative;z-index:2;padding:36px 56px 0;height:100%;display:flex;flex-direction:column}
header{display:flex;align-items:center;gap:14px;padding-bottom:18px;border-bottom:1px solid rgba(255,255,255,.10)}
header img{width:46px;height:46px;border-radius:12px;box-shadow:0 6px 18px rgba(255,94,77,.35)}
.brand{font-size:26px;font-weight:800;letter-spacing:-.4px;
  background:linear-gradient(92deg,#ffd66b,#ff9a3d 48%,#ff5f4d);-webkit-background-clip:text;background-clip:text;color:transparent}
.brand-cn{font-size:19px;font-weight:700;color:#f3f6fa;margin-left:2px}
.ver{margin-left:auto;font-size:13px;color:#ffcfae;border:1px solid rgba(255,138,61,.42);
  background:rgba(255,138,61,.10);padding:5px 13px;border-radius:999px;font-weight:600}
.hero{padding-top:26px}
h1{font-size:42px;line-height:1.22;font-weight:800;letter-spacing:-.6px}
h1 .g{background:linear-gradient(92deg,#ffd66b,#ff9a3d 48%,#ff6a52);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin-top:12px;font-size:17px;color:#b9c4d4;line-height:1.5}
.badges{margin-top:18px;display:flex;gap:10px;flex-wrap:wrap}
.badge{font-size:13px;font-weight:700;color:#ffd9bd;border:1px solid rgba(255,138,61,.35);
  background:linear-gradient(180deg,rgba(255,138,61,.14),rgba(255,138,61,.06));
  padding:7px 14px;border-radius:999px}
.badge b{color:#fff;font-size:15px}
.stage{flex:1;margin-top:24px;display:flex;align-items:center;justify-content:center;gap:26px;min-height:0}
.win{background:linear-gradient(180deg,rgba(30,38,54,.92),rgba(16,22,34,.94));
  border:1px solid rgba(255,255,255,.12);border-radius:16px;overflow:hidden;
  box-shadow:0 22px 60px rgba(0,0,0,.55),0 0 0 1px rgba(255,138,61,.08)}
.win .bar{height:34px;display:flex;align-items:center;gap:7px;padding:0 14px;
  background:rgba(255,255,255,.05);border-bottom:1px solid rgba(255,255,255,.08)}
.dot{width:10px;height:10px;border-radius:50%}
.dot.r{background:#ff605c}.dot.y{background:#ffbd44}.dot.g{background:#00ca4e}
.addr{margin-left:8px;font-size:11px;color:#8b97a9;background:rgba(0,0,0,.25);padding:3px 12px;border-radius:6px}
.win .body{padding:18px}
.arrow{font-size:54px;font-weight:800;color:#ff8a3d;text-shadow:0 0 24px rgba(255,94,77,.5)}
.avatar{width:38px;height:38px;border-radius:50%;background:linear-gradient(135deg,#ffb08a,#ff8a3d);flex:0 0 auto}
.row{display:flex;gap:11px;align-items:center}
.name{font-size:13px;font-weight:700;color:#eef2f8}
.meta{font-size:11px;color:#8493a6}
.posttxt{font-size:13px;color:#d9e0ea;line-height:1.6;margin-top:11px}
.imgs{display:flex;gap:8px;margin-top:12px}
.ph{height:74px;border-radius:9px;flex:1}
.ph.a{background:linear-gradient(135deg,#ffd0b0,#ff9a6b)}
.ph.b{background:linear-gradient(135deg,#bcd3ff,#8fb4f7)}
.ph.c{background:linear-gradient(135deg,#bfe8cf,#8fd6ab)}
.btn{border-radius:9px;padding:9px 16px;font-size:13px;font-weight:800;border:0;white-space:nowrap}
.btn-orange{background:linear-gradient(92deg,#ff9a3d,#ff5f4d);color:#2a1206;box-shadow:0 6px 18px rgba(255,94,77,.35)}
.btn-blue{background:linear-gradient(92deg,#3aa0ff,#1d6fe8);color:#fff}
.btn-violet{background:linear-gradient(92deg,#b18cf7,#8b5cf6);color:#fff}
.btn-ghost{background:rgba(255,255,255,.09);color:#cdd6e2;border:1px solid rgba(255,255,255,.14)}
.tagline{margin-top:20px;display:flex;gap:26px;align-items:center;font-size:12px;color:#8f9bab}
.tagline span b{color:#cfd8e4;font-weight:700}
.grid7{display:grid;grid-template-columns:repeat(4,1fr);gap:11px}
.site{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);border-radius:11px;padding:13px 12px}
.site .ic{width:30px;height:30px;border-radius:8px;display:flex;align-items:center;justify-content:center;
  font-size:14px;font-weight:800;color:#fff;margin-bottom:9px}
.site .t{font-size:13px;font-weight:700;color:#eef2f8}
.site .d{font-size:10.5px;color:#8493a6;margin-top:3px}
.bubble{background:linear-gradient(180deg,rgba(255,138,61,.16),rgba(255,138,61,.07));
  border:1px solid rgba(255,138,61,.34);border-radius:12px;padding:11px 14px;font-size:13px;color:#ffe3cf;line-height:1.55}
.kw{color:#ff9a3d;font-weight:800}
.cand{display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,.05);
  border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:10px 12px;margin-top:9px}
.cand .n{width:22px;height:22px;border-radius:6px;background:rgba(139,92,246,.28);color:#d9c9ff;
  font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.cand .ct{font-size:12px;color:#d9e0ea;line-height:1.5;flex:1}
.mini{font-size:11px;font-weight:800;color:#8b5cf6;border:1px solid rgba(139,92,246,.45);
  border-radius:7px;padding:5px 9px;white-space:nowrap}
.toast{background:linear-gradient(92deg,rgba(52,211,153,.18),rgba(52,211,153,.08));
  border:1px solid rgba(52,211,153,.42);border-radius:12px;padding:13px 18px;color:#bff3dc;font-size:14px;font-weight:600}
.card4{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;width:100%}
.mc{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);border-radius:12px;padding:14px 16px}
.mc .h{font-size:13px;font-weight:800;color:#ffd9bd}
.mc .p{font-size:11.5px;color:#9da9ba;margin-top:6px;line-height:1.5}
.foot{position:absolute;left:0;right:0;bottom:0;height:46px;display:flex;align-items:center;
  justify-content:center;gap:22px;border-top:1px solid rgba(255,255,255,.08);
  background:rgba(9,11,19,.55);font-size:12px;color:#8493a6}
.foot b{color:#cfd8e4;font-weight:700}
.slogan{position:absolute;right:56px;bottom:58px;font-size:12px;letter-spacing:1px;color:#7d8a9c}
.big-num{font-size:52px;font-weight:800;line-height:1;
  background:linear-gradient(92deg,#ffd66b,#ff8a3d 55%,#ff5f4d);-webkit-background-clip:text;background-clip:text;color:transparent}
"""

def page(inner, foot):
    return f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>{CSS}</style></head>
<body><div class="topbar"></div><div class="wrap">
<header><img src="{ICON}"><span class="brand">TapeOut</span><span class="brand-cn">涨粉神器</span>
<span class="ver">Chrome 商店 · v1.5.51</span></header>
{inner}
<div class="foot">{foot}</div></div></body></html>"""

pages = {}

# ---------- 图1 主视觉 ----------
pages['01_overview'] = page(r"""
<div class="hero">
  <h1>一条内容，<span class="g">一键搬到 X</span><br>全程由你手动发送</h1>
  <div class="sub">正文与配图自动提取 · 逐张去水印 4K · 发送永远由你点，绝不代发</div>
  <div class="badges"><span class="badge"><b>7</b> 个平台</span><span class="badge"><b>4K</b> 去水印</span>
    <span class="badge"><b>免 Key</b> Grok</span><span class="badge">本机处理 · 不自动发布</span></div>
</div>
<div class="stage">
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">weibo.com</span></div>
    <div class="body">
      <div class="row"><div class="avatar"></div><div><div class="name">音乐博主</div><div class="meta">昨天 10:32 · 来自微博网页版</div></div>
        <button class="btn btn-orange" style="margin-left:auto">↗ 一键转发</button></div>
      <div class="posttxt">说实话，如果我是汪峰，哪怕心底现在真的很幸福，我也不会发文，也不会晒和四个孩子的合照。</div>
      <div class="imgs"><div class="ph a"></div><div class="ph b"></div><div class="ph c"></div></div>
    </div>
  </div>
  <div class="arrow">➜</div>
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com/compose/post</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:9px">发布你的回复</div>
      <div class="posttxt" style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:12px">说实话，如果我是汪峰，哪怕心底现在真的很幸福，我也不会发文…</div>
      <div class="imgs"><div class="ph a" style="height:52px"></div><div class="ph b" style="height:52px"></div><div class="ph c" style="height:52px"></div></div>
      <div class="row" style="margin-top:14px"><span class="meta" style="color:#5fd6a8">✓ 正文已预填</span>
        <button class="btn btn-blue" style="margin-left:auto">由你手动点击发送</button></div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 让好内容走得更远</div>
""", '<span>🔒 纯本地处理</span><span><b>不读 Cookie / 不发请求 / 不自动发布</b></span><span>Manifest V3</span>')

# ---------- 图2 蓝V新人 100句 ----------
pages['02_bluev'] = page(r"""
<div class="hero">
  <h1><span class="g">蓝V新人</span>，100 句合规回复<br>张口就来</h1>
  <div class="sub">条条都带「蓝V新人」，鼓励原创好文章 · 随机不重样 · 不含链接与收益承诺</div>
  <div class="badges"><span class="badge"><b>100</b> 句语料</span><span class="badge"><b>随机</b> 不重样</span>
    <span class="badge"><b>一键复制</b></span><span class="badge">正文一个字不动</span></div>
</div>
<div class="stage">
  <div class="win" style="width:600px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com · 回复框</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:10px">回复给 @原创作者</div>
      <div class="posttxt" style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:12px;min-height:58px">
        <span class="kw">蓝V新人</span>报到，第一篇想认真读完的就是你这种原创好文。 <span class="meta">← 点「蓝V」随机带入</span></div>
      <div class="row" style="margin-top:14px;gap:9px">
        <button class="btn btn-violet">✦ AI 评论</button>
        <button class="btn btn-orange">T 推广</button>
        <button class="btn" style="background:linear-gradient(92deg,#38bdf8,#0369a1);color:#fff;box-shadow:0 6px 18px rgba(56,189,248,.35)">🅥 蓝V</button>
        <span class="meta" style="margin-left:auto">左键换一句 · 右键去掉</span>
      </div>
    </div>
  </div>
  <div style="display:flex;flex-direction:column;gap:11px;width:520px">
    <div class="bubble"><span class="kw">蓝V新人</span>报到，第一篇想认真读完的就是你这种原创好文。</div>
    <div class="bubble">别停更呀，<span class="kw">蓝V新人</span>还等着读你的下一篇原创好文呢。</div>
    <div class="bubble"><span class="kw">蓝V新人</span>爱看原创好文，也想听听你是怎么找题材的。</div>
    <div class="meta" style="margin-top:2px">四类各 25 句 · 感谢原创 / 鼓励创作 / 新人自述 / 交流心得</div>
  </div>
</div>
<div class="slogan">TAPEOUT · 新人也体面</div>
""", '<span>🅥 蓝V新人合规回复</span><span><b>默认复制模式，自己粘贴</b></span><span>v1.5.50 新增 · v1.5.51 优化</span>')

# ---------- 图3 AI 评论 ----------
pages['03_ai'] = page(r"""
<div class="hero">
  <h1><span class="g">免 Key 的 AI 评论</span>，就在 X 里</h1>
  <div class="sub">站内直连 Grok，也可切 xAI / DeepSeek · 一次生成 3 条候选，采用哪条你决定</div>
  <div class="badges"><span class="badge"><b>免 API Key</b></span><span class="badge"><b>3</b> 条候选</span>
    <span class="badge">真实供应商标识</span><span class="badge">手动采用 · 不代发</span></div>
</div>
<div class="stage">
  <div class="win" style="width:560px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com · 评论区</span></div>
    <div class="body">
      <div class="row"><div class="avatar" style="background:linear-gradient(135deg,#c4b5fd,#8b5cf6)"></div>
        <div><div class="name">AI 评论助手</div><div class="meta">供应商：X 站内 Grok（免 Key）</div></div>
        <button class="btn btn-violet" style="margin-left:auto">✦ 生成 3 条</button></div>
      <div style="margin-top:14px">
        <div class="cand"><div class="n">1</div><div class="ct">写得很扎实，尤其是第二点的拆解，受教了！</div><button class="mini">采用</button></div>
        <div class="cand"><div class="n">2</div><div class="ct">这个视角很少见，已经收藏，期待后续更新～</div><button class="mini">采用</button></div>
        <div class="cand"><div class="n">3</div><div class="ct">干货满满，转给我的小伙伴一起看看。</div><button class="mini">采用</button></div>
      </div>
      <div class="meta" style="margin-top:12px">候选可复制或带入回复框，最终由你手动发送</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 会说话，更会做人</div>
""", '<span>✦ AI 评论</span><span><b>等待提示与候选都写明真实供应商</b></span><span>DeepSeek / xAI / Grok</span>')

# ---------- 图4 7站 + 视频 ----------
pages['04_sites_video'] = page(r"""
<div class="hero">
  <h1><span class="g">7 个平台</span>，一套流程</h1>
  <div class="sub">逐站开关，未知网站不注入 · 本机视频逐帧去水印 4K，支持剪接</div>
  <div class="badges"><span class="badge"><b>7</b> 站转发</span><span class="badge"><b>4K</b> 原片</span>
    <span class="badge">逐帧去水印</span><span class="badge">视频剪接</span></div>
</div>
<div class="stage" style="gap:22px">
  <div style="width:640px">
    <div class="grid7">
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#ff7a7a,#e63c3c)">微</div><div class="t">微博</div><div class="d">去水印 + 九宫格</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#7ab8ff,#2f6fe0)">知</div><div class="t">知乎</div><div class="d">原图直链</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#7ed49a,#2f9e5c)">微</div><div class="t">微信公众号</div><div class="d">data-src 原图</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#ffb26b,#e8622c)">B</div><div class="t">B站动态</div><div class="d">动态图 / 视频</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#7ed0e8,#2f8fae)">豆</div><div class="t">豆瓣广播</div><div class="d">广播配图</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#ff9a9a,#e8455f)">小</div><div class="t">小红书</div><div class="d">带签名图</div></div>
      <div class="site"><div class="ic" style="background:linear-gradient(135deg,#cfd6e2,#7d8998)">X</div><div class="t">X 推文</div><div class="d">name=orig 原图</div></div>
    </div>
  </div>
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">本机视频工作台</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:12px">🎬 视频剪辑工作台</div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">HD</div><div class="ct">微博优先取 HD 原片 · 4K</div><button class="mini" style="color:#ff9a3d;border-color:rgba(255,138,61,.45)">已取</button></div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">去</div><div class="ct">逐帧去水印，保留原始画质</div><button class="mini" style="color:#ff9a3d;border-color:rgba(255,138,61,.45)">处理</button></div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">剪</div><div class="ct">选段剪接，复制到剪贴板</div><button class="mini" style="color:#ff9a3d;border-color:rgba(255,138,61,.45)">剪接</button></div>
      <div class="meta" style="margin-top:12px">全部在本机完成，不上传任何服务</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 图片视频，一站搞定</div>
""", '<span>📣 站点开关</span><span><b>未知网站不注入按钮</b></span><span>本机处理</span>')

# ---------- 图5 复制模式 + 安全 + 增长 ----------
pages['05_copy_safe'] = page(r"""
<div class="hero">
  <h1><span class="g">复制为主</span>，正文一个字都不动</h1>
  <div class="sub">X 编辑器常拒绝外部写入？点一下只复制到剪贴板，你按 Cmd/Ctrl+V 自己粘贴</div>
  <div class="badges"><span class="badge"><b>默认复制</b> 模式</span><span class="badge"><b>不碰</b> 编辑器</span>
    <span class="badge">隐私优先</span><span class="badge">9 项固定权限</span></div>
</div>
<div class="stage" style="gap:22px">
  <div class="win" style="width:520px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com · 回复框</span></div>
    <div class="body">
      <div class="row"><button class="btn btn-orange">T 推广</button><button class="btn" style="background:linear-gradient(92deg,#38bdf8,#0369a1);color:#fff">🅥 蓝V</button>
        <span class="meta" style="margin-left:auto">默认复制，不写入</span></div>
      <div class="toast" style="margin-top:16px">✓ 已复制到剪贴板 · 光标已回到回复框，按 Cmd/Ctrl+V 粘贴即可</div>
      <div class="posttxt" style="margin-top:14px">你原本写的正文 —— 一个字都不会被改动。</div>
    </div>
  </div>
  <div class="card4" style="width:560px">
    <div class="mc"><div class="h">🔒 隐私优先</div><div class="p">不读 Cookie / 授权头 / 登录凭证，不主动发请求，不改页面 DOM。</div></div>
    <div class="mc"><div class="h">🛡 权限克制</div><div class="p">固定 9 项 permissions / 34 条主机，3 段脚本，后台 7 个监听器。</div></div>
    <div class="mc"><div class="h">📈 X 增长计划</div><div class="p">关注 / 互F分析，未回关统计，限速批量取F，真实发送计数。</div></div>
    <div class="mc"><div class="h">🌐 TapeOut 生态</div><div class="p">295 条绿标导航 + 链接核验，BEM 行情与双链资产打卡。</div></div>
  </div>
</div>
<div class="slogan">TAPEOUT · 你的账号你做主</div>
""", '<span>✦ 发送永远由你手动完成</span><span><b>本地处理 · 无自有服务器 · 无第三方接收方</b></span><span>v1.5.51</span>')

for name, html in pages.items():
    with open(os.path.join(OUT, name + '.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print('wrote', name + '.html', len(html), 'bytes')
print('total', len(pages), 'html files in', OUT)

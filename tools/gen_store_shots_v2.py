# -*- coding: utf-8 -*-
"""生成 Chrome Web Store 商店截图 v2（1280x800）→ 输出 HTML，供 Chrome headless 渲染。
叙事主线：昆哥破万粉实战版（真实战绩背书 + 涨粉三件事 + 6 条实战卖点 + 蓝V100句）。
设计：深色科技风，贴合 1.5.x 真实弹窗主题（深底 + 橙红渐变 + 品牌橙）。
用法：python3 tools/gen_store_shots_v2.py  → 生成 store/assets/screenshots/_html/*.html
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
.hero{padding-top:24px}
h1{font-size:40px;line-height:1.22;font-weight:800;letter-spacing:-.6px}
h1 .g{background:linear-gradient(92deg,#ffd66b,#ff9a3d 48%,#ff6a52);-webkit-background-clip:text;background-clip:text;color:transparent}
.sub{margin-top:11px;font-size:16px;color:#b9c4d4;line-height:1.5}
.badges{margin-top:16px;display:flex;gap:10px;flex-wrap:wrap}
.badge{font-size:13px;font-weight:700;color:#ffd9bd;border:1px solid rgba(255,138,61,.35);
  background:linear-gradient(180deg,rgba(255,138,61,.14),rgba(255,138,61,.06));
  padding:7px 14px;border-radius:999px}
.badge b{color:#fff;font-size:15px}
.stage{flex:1;margin-top:18px;display:flex;align-items:center;justify-content:center;gap:24px;min-height:0}
.win{background:linear-gradient(180deg,rgba(30,38,54,.92),rgba(16,22,34,.94));
  border:1px solid rgba(255,255,255,.12);border-radius:16px;overflow:hidden;
  box-shadow:0 22px 60px rgba(0,0,0,.55),0 0 0 1px rgba(255,138,61,.08)}
.win .bar{height:34px;display:flex;align-items:center;gap:7px;padding:0 14px;
  background:rgba(255,255,255,.05);border-bottom:1px solid rgba(255,255,255,.08)}
.dot{width:10px;height:10px;border-radius:50%}
.dot.r{background:#ff605c}.dot.y{background:#ffbd44}.dot.g{background:#00ca4e}
.addr{margin-left:8px;font-size:11px;color:#8b97a9;background:rgba(0,0,0,.25);padding:3px 12px;border-radius:6px}
.win .body{padding:18px}
.arrow{font-size:48px;font-weight:800;color:#ff8a3d;text-shadow:0 0 24px rgba(255,94,77,.5)}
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
.big-num{font-size:56px;font-weight:800;line-height:1;
  background:linear-gradient(92deg,#ffd66b,#ff8a3d 55%,#ff5f4d);-webkit-background-clip:text;background-clip:text;color:transparent}
.kw{color:#ff9a3d;font-weight:800}
.bubble{background:linear-gradient(180deg,rgba(255,138,61,.16),rgba(255,138,61,.07));
  border:1px solid rgba(255,138,61,.34);border-radius:12px;padding:11px 14px;font-size:13px;color:#ffe3cf;line-height:1.55}
.cand{display:flex;gap:10px;align-items:flex-start;background:rgba(255,255,255,.05);
  border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:10px 12px;margin-top:9px}
.cand .n{width:22px;height:22px;border-radius:6px;background:rgba(139,92,246,.28);color:#d9c9ff;
  font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.cand .ct{font-size:12px;color:#d9e0ea;line-height:1.5;flex:1}
.mini{font-size:11px;font-weight:800;color:#8b5cf6;border:1px solid rgba(139,92,246,.45);
  border-radius:7px;padding:5px 9px;white-space:nowrap}
.toast{background:linear-gradient(92deg,rgba(52,211,153,.18),rgba(52,211,153,.08));
  border:1px solid rgba(52,211,153,.42);border-radius:12px;padding:13px 18px;color:#bff3dc;font-size:14px;font-weight:600}
/* 三件事 / 流水线 */
.flow3{display:flex;gap:11px}
.flow-node{flex:1;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);
  border-radius:12px;padding:15px 10px;text-align:center}
.flow-node .ic{font-size:24px}
.flow-node .t{font-size:14px;font-weight:800;margin-top:7px}
.flow-node .d{font-size:11px;color:#8493a6;margin-top:4px;line-height:1.4}
.pipe{display:flex;align-items:center;gap:9px;margin-top:15px;justify-content:center}
.pipe .node{background:linear-gradient(180deg,rgba(255,138,61,.18),rgba(255,138,61,.07));
  border:1px solid rgba(255,138,61,.38);border-radius:999px;padding:8px 17px;font-size:13px;font-weight:700;color:#ffd9bd}
.pipe .arw{color:#ff8a3d;font-size:17px}
/* 进度条 / 目标 */
.prog{height:8px;background:rgba(255,255,255,.10);border-radius:999px;overflow:hidden;margin-top:7px}
.prog i{display:block;height:100%;border-radius:999px;background:linear-gradient(92deg,#ff9a3d,#ff5f4d)}
.prog.grn i{background:linear-gradient(92deg,#6ee7b7,#10b981)}
.goal-row{margin-top:13px}
.goal-row .lab{display:flex;justify-content:space-between;font-size:12px;color:#cfd8e4}
.goal-row .lab b{color:#fff}
/* 标红列表 */
.redrow{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:9px;margin-top:8px;
  background:rgba(255,107,94,.10);border:1px solid rgba(255,107,94,.34)}
.redrow .avatar{width:30px;height:30px;box-shadow:0 0 13px rgba(255,107,94,.65)}
.redrow .why{margin-left:auto;font-size:11px;color:#ff9d94;font-weight:700}
/* 高互动帖 */
.hotpost{padding:10px 12px;border-radius:10px;margin-top:8px;
  background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10)}
.hotpost .top{display:flex;align-items:center;gap:8px}
.vtag{font-size:10px;font-weight:800;color:#7dd3fc;border:1px solid rgba(125,211,252,.42);
  border-radius:5px;padding:2px 6px}
.views{margin-left:auto;font-size:11px;color:#ffcfae;font-weight:700}
.foot{position:absolute;left:0;right:0;bottom:0;height:46px;display:flex;align-items:center;
  justify-content:center;gap:22px;border-top:1px solid rgba(255,255,255,.08);
  background:rgba(9,11,19,.55);font-size:12px;color:#8493a6}
.foot b{color:#cfd8e4;font-weight:700}
.slogan{position:absolute;right:56px;bottom:58px;font-size:12px;letter-spacing:1px;color:#7d8a9c}
"""

def page(inner, foot):
    return f"""<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><style>{CSS}</style></head>
<body><div class="topbar"></div><div class="wrap">
<header><img src="{ICON}"><span class="brand">TapeOut</span><span class="brand-cn">涨粉神器</span>
<span class="ver">昆哥破万粉实战版 · v1.5.52</span></header>
{inner}
<div class="foot">{foot}</div></div></body></html>"""

pages = {}

# ---------- 图1 主视觉：战绩背书 + 涨粉三件事 ----------
pages['01_overview'] = page(r"""
<div class="hero">
  <h1>破万粉、单帖 <span class="g">240 万浏览</span><br>我把涨粉方法做成了工具</h1>
  <div class="sub">涨粉靠三件事：进对圈子 · 保持节奏 · 写原创长文。TapePost 把最磨人的「保持节奏」变成一条流水线。</div>
  <div class="badges"><span class="badge"><b>10,000+</b> 已破万粉</span><span class="badge"><b>240万</b> 单帖最高浏览</span>
    <span class="badge">准备 → 提醒 → 追踪</span><span class="badge">发送永远由你点</span></div>
</div>
<div class="stage">
  <div class="win" style="width:410px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com · @YikunChen1983</span></div>
    <div class="body">
      <div class="row"><div class="avatar" style="background:linear-gradient(135deg,#ffd66b,#ff5f4d)"></div>
        <div><div class="name">昆哥 @YikunChen1983</div><div class="meta">实战复盘 · X 已破万粉</div></div></div>
      <div style="margin-top:16px;text-align:center"><div class="big-num">240万</div>
        <div class="meta" style="margin-top:5px;font-size:12px">单帖最高浏览</div></div>
      <div class="row" style="margin-top:16px;justify-content:center;gap:30px">
        <div style="text-align:center"><div style="font-size:24px;font-weight:800;color:#ffd9bd">10,000+</div><div class="meta">粉丝</div></div>
        <div style="text-align:center"><div style="font-size:24px;font-weight:800;color:#ffd9bd">3</div><div class="meta">涨粉要事</div></div>
      </div>
      <div class="posttxt" style="margin-top:15px;font-size:12px">回头复盘，涨粉靠的就三件事：<b style="color:#ffcfae">进对圈子、保持节奏、写原创长文。</b></div>
    </div>
  </div>
  <div class="arrow">➜</div>
  <div class="win" style="width:570px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">TapeOut · 涨粉流水线</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:12px">把「保持节奏」变成一条流水线</div>
      <div class="flow3">
        <div class="flow-node"><div class="ic">🎯</div><div class="t">进对圈子</div><div class="d">找到大 V 流量池</div></div>
        <div class="flow-node"><div class="ic">⏰</div><div class="t">保持节奏</div><div class="d">目标 · 提醒 · 追踪</div></div>
        <div class="flow-node"><div class="ic">✍️</div><div class="t">写原创长文</div><div class="d">一键整理成草稿</div></div>
      </div>
      <div class="pipe"><span class="node">准备</span><span class="arw">→</span><span class="node">提醒</span><span class="arw">→</span><span class="node">追踪</span></div>
      <div class="meta" style="margin-top:14px;text-align:center;font-size:12px">准备工作全在本机完成 · 发送永远由你自己点</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 涨粉是门手艺</div>
""", '<span>🔒 本机准备</span><span><b>不读凭证 / 不代发代点 / 不调发布接口</b></span><span>Chrome 商店 v1.5.52</span>')

# ---------- 图2 卖点① 日更不再靠灵感 ----------
pages['02_daily'] = page(r"""
<div class="hero">
  <h1><span class="g">日更不再靠灵感</span></h1>
  <div class="sub">那条 240 万浏览的帖子，是跟着大热点发的。好素材一键整理成 X 草稿，图片转 4K、视频可剪接；加上你的判断，几分钟就是今天的 Post。</div>
  <div class="badges"><span class="badge">一键草稿</span><span class="badge"><b>4K</b> 图片</span>
    <span class="badge">视频剪接</span><span class="badge">加你自己的角度</span></div>
</div>
<div class="stage">
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">微博 · 热点素材</span></div>
    <div class="body">
      <div class="row"><div class="avatar"></div><div><div class="name">热点博主</div><div class="meta">今天 09:12 · 高互动</div></div>
        <button class="btn btn-orange" style="margin-left:auto">↗ 一键转发</button></div>
      <div class="posttxt">今天最值得聊的话题，配图和原文都在这里，拿去改成你的角度。</div>
      <div class="imgs"><div class="ph a"></div><div class="ph b"></div><div class="ph c"></div></div>
      <div class="meta" style="margin-top:12px">正文与配图自动提取 · 本机处理</div>
    </div>
  </div>
  <div class="arrow">➜</div>
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">x.com/compose/post</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:9px">今天的 Post · 草稿已就位</div>
      <div class="posttxt" style="background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.10);border-radius:10px;padding:12px">（素材已整理）加上我的判断：这件事真正值得关注的是…</div>
      <div class="imgs"><div class="ph a" style="height:50px"></div><div class="ph b" style="height:50px"></div><div class="ph c" style="height:50px"></div></div>
      <div class="row" style="margin-top:14px"><span class="meta" style="color:#5fd6a8">✓ 4K 原图 · 视频可剪接</span>
        <button class="btn btn-blue" style="margin-left:auto">由你手动点击发送</button></div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 热点不等人</div>
""", '<span>✦ 素材一键成稿</span><span><b>流量嗅觉和写作能力一样重要</b></span><span>发送由你手动</span>')

# ---------- 图3 卖点② 盯进度 + ③ 大V流量池 ----------
pages['03_focus'] = page(r"""
<div class="hero">
  <h1><span class="g">每天的推和评论</span>，有人替你盯着</h1>
  <div class="sub">设好每日目标，进度实时可见、到点提醒；推荐清单专挑认证账号和万粉大 V 的高互动帖，逐条记进度。一条好评论，比十条没人看的推更容易被看见。</div>
  <div class="badges"><span class="badge">每日目标</span><span class="badge">到点提醒</span>
    <span class="badge"><b>大V</b> 高互动帖</span><span class="badge">逐条记进度</span></div>
</div>
<div class="stage" style="gap:22px">
  <div class="win" style="width:500px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">今日节奏 · 进度面板</span></div>
    <div class="body">
      <div class="row"><div class="name">今天的涨粉节奏</div><span class="vtag" style="margin-left:auto">到点提醒已开</span></div>
      <div class="goal-row"><div class="lab"><span>发帖</span><b>6 / 10 条</b></div><div class="prog"><i style="width:60%"></i></div></div>
      <div class="goal-row"><div class="lab"><span>评论</span><b>22 / 30 条</b></div><div class="prog grn"><i style="width:73%"></i></div></div>
      <div class="goal-row"><div class="lab"><span>高互动帖评论</span><b>3 / 5 条</b></div><div class="prog"><i style="width:60%"></i></div></div>
      <div class="toast" style="margin-top:16px;font-size:12px">⏰ 今天还差 4 条评论、1 条大 V 高互动帖</div>
    </div>
  </div>
  <div class="win" style="width:540px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">推荐清单 · 已关注的大 V</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:4px">高互动帖 · 逐条记进度</div>
      <div class="hotpost"><div class="top"><span class="vtag">认证大V</span><span class="name">@行业大号</span><span class="views">38万 浏览</span></div>
        <div class="meta" style="margin-top:6px">写了一条关于选题的好帖，评论区很活跃 → 去留一条有观点的评论</div></div>
      <div class="hotpost"><div class="top"><span class="vtag">万粉</span><span class="name">@实战博主</span><span class="views">12万 浏览</span></div>
        <div class="meta" style="margin-top:6px">新一轮涨粉复盘，正好接得上你的经验</div></div>
      <div class="hotpost"><div class="top"><span class="vtag">认证大V</span><span class="name">@工具达人</span><span class="views">9.6万 浏览</span></div>
        <div class="meta" style="margin-top:6px">热门讨论里，一条精彩评论就可能被记住</div></div>
      <div class="meta" style="margin-top:11px">进度逐条记录，不用靠脑子记「今天回没回」</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 保持节奏</div>
""", '<span>📈 进度实时可见</span><span><b>一条好评论，比十条没人看的推更容易被看见</b></span><span>逐条追踪</span>')

# ---------- 图4 卖点④ 互关 + ⑤ AI评论 ----------
pages['04_follow_ai'] = page(r"""
<div class="hero">
  <h1><span class="g">互关一目了然</span>，评论不像机器人</h1>
  <div class="sub">没回关你的人自动标红、头像发光；找出谁取关了你，限速批量清理。评论可免 Key 用站内 Grok，也能切 DeepSeek / xAI，一次多条候选——AI 给思路，你改成自己的话再发。</div>
  <div class="badges"><span class="badge">未回关标红</span><span class="badge">限速批量清理</span>
    <span class="badge"><b>免 Key</b> Grok</span><span class="badge">多条候选 · 你来改</span></div>
</div>
<div class="stage" style="gap:22px">
  <div class="win" style="width:500px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">X · 关注关系分析</span></div>
    <div class="body">
      <div class="row"><div class="name">未回关 · 已标红</div><span class="vtag" style="margin-left:auto">头像发光</span></div>
      <div class="redrow"><div class="avatar" style="background:linear-gradient(135deg,#ff9d94,#e8455f)"></div>
        <div><div class="name">@账号A</div><div class="meta">我关注了 TA · TA 未回关</div></div><span class="why">标红</span></div>
      <div class="redrow"><div class="avatar" style="background:linear-gradient(135deg,#ff9d94,#e8455f)"></div>
        <div><div class="name">@账号B</div><div class="meta">我关注了 TA · TA 未回关</div></div><span class="why">标红</span></div>
      <div class="redrow"><div class="avatar" style="background:linear-gradient(135deg,#ffd0b0,#ff8a3d)"></div>
        <div><div class="name">@账号C</div><div class="meta">近期取关了你</div></div><span class="why">取关</span></div>
      <div class="meta" style="margin-top:12px">限速批量清理无效关注，把精力留给真互动的人</div>
    </div>
  </div>
  <div class="win" style="width:540px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">X · 评论区</span></div>
    <div class="body">
      <div class="row"><div class="avatar" style="background:linear-gradient(135deg,#c4b5fd,#8b5cf6)"></div>
        <div><div class="name">AI 评论助手</div><div class="meta">供应商：X 站内 Grok（免 Key）· 5 种模式</div></div>
        <button class="btn btn-violet" style="margin-left:auto">✦ 多条候选</button></div>
      <div class="cand"><div class="n">1</div><div class="ct">写得很扎实，尤其是第二点的拆解，受教了！</div><button class="mini">采用</button></div>
      <div class="cand"><div class="n">2</div><div class="ct">这个视角很少见，已经收藏，期待后续更新～</div><button class="mini">采用</button></div>
      <div class="cand"><div class="n">3</div><div class="ct">干货满满，转给我的小伙伴一起看看。</div><button class="mini">采用</button></div>
      <div class="meta" style="margin-top:12px">AI 给思路，改成你自己的话再发 · 回得有内容才有人回关</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 回得有内容</div>
""", '<span>👀 互关清晰</span><span><b>DeepSeek / xAI / Grok 可切，候选你来改</b></span><span>不代发</span>')

# ---------- 图5 卖点⑥ 不踩红线 + 蓝V100句 ----------
pages['05_safe'] = page(r"""
<div class="hero">
  <h1><span class="g">涨粉，但不踩红线</span></h1>
  <div class="sub">抓取、生成、整理都在本机完成。不读登录凭证，不代发代点，不调用发布接口。最后那一下「发送」，始终由你亲手按。蓝V新人更有 100 句合规回复，鼓励原创好文。</div>
  <div class="badges"><span class="badge"><b>本机</b> 处理</span><span class="badge">不读凭证</span>
    <span class="badge">不代发代点</span><span class="badge"><b>蓝V100句</b> 合规回复</span></div>
</div>
<div class="stage" style="gap:22px">
  <div class="win" style="width:470px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">本机 · 不踩红线</span></div>
    <div class="body">
      <div class="name" style="margin-bottom:10px">最后那一下，始终由你亲手按</div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">✓</div><div class="ct">抓取 · 生成 · 整理，全在本机完成</div></div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">✓</div><div class="ct">不读登录凭证 · 不调用发布接口</div></div>
      <div class="cand"><div class="n" style="background:rgba(255,138,61,.28);color:#ffd9bd">✓</div><div class="ct">不代发代点 · 不模拟点击</div></div>
      <div class="toast" style="margin-top:15px;font-size:13px">🔒 发送永远由你手动完成，账号你做主</div>
    </div>
  </div>
  <div class="win" style="width:540px">
    <div class="bar"><span class="dot r"></span><span class="dot y"></span><span class="dot g"></span><span class="addr">X · 蓝V新人合规回复</span></div>
    <div class="body">
      <div class="row"><button class="btn" style="background:linear-gradient(92deg,#38bdf8,#0369a1);color:#fff">🅥 蓝V</button>
        <span class="meta" style="margin-left:auto">100 句 · 随机不重样</span></div>
      <div class="bubble" style="margin-top:13px"><span class="kw">蓝V新人</span>报到，第一篇想认真读完的就是你这种原创好文。</div>
      <div class="bubble" style="margin-top:9px"><span class="kw">蓝V新人</span>爱看原创好文，也想听听你是怎么找题材的。</div>
      <div class="meta" style="margin-top:12px">感谢原创 / 鼓励创作 / 新人自述 / 交流心得 · 不含链接与收益承诺</div>
    </div>
  </div>
</div>
<div class="slogan">TAPEOUT · 你的账号你做主</div>
""", '<span>🔒 本机处理</span><span><b>不读凭证 / 不代发代点 / 发送亲手按</b></span><span>v1.5.52</span>')

for name, html in pages.items():
    with open(os.path.join(OUT, name + '.html'), 'w', encoding='utf-8') as f:
        f.write(html)
    print('wrote', name + '.html', len(html), 'bytes')
print('total', len(pages), 'html files in', OUT)

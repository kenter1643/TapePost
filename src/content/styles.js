// ---------- 样式注入 ----------
function injectStyle() {
  if (document.getElementById('wbx-style')) return;
  const css = `
  .wbx-repost-btn{
    position:absolute;top:2px;right:2px;z-index:20;
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#ff7800;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(255,120,0,.4);
  }
  .wbx-repost-btn:hover{background:#ff8c1a;}
  .wbx-repost-btn:disabled{opacity:.6;cursor:default;}
  /* 转发按钮组：由 group 负责绝对定位，组内按钮回到文档流；1.3.1 起组内只有这一个按钮 */
  .wbx-btn-group{
    position:absolute;top:2px;right:2px;z-index:20;
    display:inline-flex;align-items:center;gap:4px;
  }
  .wbx-btn-group .wbx-repost-btn,.wbx-btn-group .wbx-comment-btn{position:static;}
  /* 1.5.2：视频播放器图层层级很高，普通 z-index:20 的按钮会被封面盖住 */
  .wbx-btn-group.wbx-btn-group-video{top:6px;right:8px;z-index:2147483000;}
  .wbx-comment-btn{
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#b74300;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(196,78,4,.4);white-space:nowrap;
  }
  .wbx-comment-btn:hover{background:#9e3300;}
  .wbx-comment-btn:disabled{opacity:.6;cursor:default;}
  /* 在回复框内部预留工具行，避免被 X 的上层滚动容器裁剪。
   * 切换焦点或关闭所有按钮时，旧宿主自动恢复原间距。 */
  .wbx-reply-tools-host:has(> .wbx-reply-btn, > .wbx-bluev-bar){
    padding-top:30px !important;
  }
  .wbx-comment-btn.wbx-reply-btn{
    position:absolute !important;top:4px !important;right:6px !important;z-index:30 !important;
    height:20px !important;padding:0 8px !important;font-size:11px !important;line-height:20px !important;
    box-shadow:0 1px 4px rgba(196,78,4,.5) !important;
    user-select:none !important;-webkit-user-select:none !important;
  }
  /* 1.5.49：蓝V新人合规回复按钮。1.5.55 起 T 按钮 / 版本标签已下线，
   * 回复区只剩两个按钮：AI 评论（right:6px，宽 64px）与它左侧的蓝V（right:76px）。 */
  .wbx-bluev-bar{
    position:absolute !important;top:4px !important;right:76px !important;z-index:30 !important;
    display:inline-flex !important;align-items:center;gap:2px;
  }
  .wbx-bluev-btn{
    display:inline-flex !important;align-items:center;justify-content:center;
    min-width:34px;height:20px;padding:0 8px;box-sizing:border-box;
    border:none;border-radius:6px;cursor:pointer;
    background:#ba4400;color:#fff;font-size:11px;font-weight:700;line-height:20px;
    box-shadow:0 1px 3px rgba(29,155,240,.45);white-space:nowrap;
    user-select:none !important;-webkit-user-select:none !important;
  }
  .wbx-bluev-btn:hover{background:#993500;}
  /* AI 评论候选卡片：与图片托盘同级的强可见浮层，不抢 X 的焦点 */
  /* 1.5.55：面板默认在回复输入框正下方弹出，位置 / 宽度由脚本按输入框实时计算并写入内联样式；
   * 这里只保留算不到位置时的兜底（右下角）。left/top/right/bottom/width/max-height 不能用 !important，
   * 否则内联定位会被压掉。 */
  #wbx-comments{
    position:fixed !important;right:20px;bottom:20px;
    z-index:2147483647 !important;width:440px;max-width:calc(100vw - 24px);
    max-height:82vh;box-sizing:border-box !important;
    overflow:auto !important;display:block !important;
    background:#fff !important;color:#222 !important;border:2px solid #b74300 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:13px !important;line-height:1.5 !important;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  .wbx-c-head{
    display:flex !important;align-items:center;justify-content:space-between;gap:8px;
    padding:9px 12px;background:linear-gradient(100deg,#b54200,#9e3300) !important;color:#fff !important;
    font-weight:700;font-size:13px;border-radius:12px 12px 0 0;
  }
  .wbx-c-head > span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  .wbx-c-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  /* 1.5.15：供应商徽标 + 候选条数下拉（改条数会立即重新生成一次） */
  .wbx-c-tools{display:flex;align-items:center;gap:8px;padding:7px 12px;background:#fff9f2;border-top:1px solid #eee;}
  .wbx-c-badge{font-size:10px;font-weight:700;color:#913300;background:#ffebdc;border:1px solid #efcaa8;
    border-radius:999px;padding:2px 8px;white-space:nowrap;}
  .wbx-c-spacer{flex:1;}
  .wbx-c-tools label{font-size:11px;color:#6b6b7a;white-space:nowrap;}
  .wbx-c-count,.wbx-c-style{border:1px solid #efcaa8;background:#fff;color:#913300;border-radius:6px;
    font-size:11px;padding:3px 5px;cursor:pointer;}
  .wbx-c-tip{padding:6px 12px;color:#666;font-size:11px;border-bottom:1px solid #eee;}
  /* 1.5.39 / V2.0：模式切换、上下文预览、检索来源、耗时与 Token */
  .wbx-c-v2{padding:7px 12px;background:#fff4e8;border-bottom:1px solid #eee;font-size:11px;color:#673414;}
  .wbx-c-modes{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-bottom:6px;}
  .wbx-c-modes > span{color:#6b6b7a;margin-right:2px;}
  .wbx-c-mode{border:1px solid #efcaa8;background:#fff;color:#913300;border-radius:999px;
    font-size:11px;padding:3px 10px;cursor:pointer;}
  .wbx-c-mode.on{background:#b74300;color:#fff;border-color:#b74300;font-weight:700;}
  .wbx-c-digest{color:#555;line-height:1.6;}
  .wbx-c-warn{color:#b45309;background:#fff7ed;border:1px solid #fed7aa;border-radius:6px;padding:5px 8px;margin-top:5px;}
  .wbx-c-meta{color:#966041;font-size:10px;margin-top:5px;}
  .wbx-c-v2 details{margin-top:5px;}
  .wbx-c-v2 summary{cursor:pointer;color:#913300;font-weight:600;}
  .wbx-c-sources{margin:5px 0 0;padding-left:16px;max-height:120px;overflow:auto;}
  .wbx-c-sources li{margin-bottom:3px;word-break:break-all;}
  .wbx-c-sources a{color:#b74300;text-decoration:none;}
  .wbx-c-preview-body{max-height:190px;overflow:auto;margin-top:5px;padding:6px 8px;
    background:#fff;border:1px solid #f6d3bb;border-radius:6px;color:#673414;line-height:1.65;}
  .wbx-c-pv-row{padding:2px 0;border-bottom:1px dashed #f0ebfa;word-break:break-word;white-space:pre-wrap;}
  .wbx-c-pv-row:last-child{border-bottom:0;}
  .wbx-c-pv-title{font-weight:700;color:#913300;margin-top:4px;}
  .wbx-c-copyall{border:1px solid #efcaa8;background:#fff;color:#b74300;border-radius:6px;
    font-size:10px;padding:3px 8px;cursor:pointer;margin-left:auto;}
  /* 1.5.55：每条候选独占一行（横排：候选 n | 正文 | 写入回复框 | 复制），上下滑动逐条点选 */
  .wbx-c-grid{display:flex;flex-direction:column;gap:6px;padding:9px 10px;}
  .wbx-c-item{display:flex;flex-direction:row;align-items:center;gap:8px;box-sizing:border-box;
    padding:7px 9px;border:1px solid #f7ddc8;border-radius:10px;background:#fff;}
  .wbx-c-item:hover{border-color:#b74300;box-shadow:0 2px 10px rgba(196,78,4,.14);}
  .wbx-c-label{flex:none;font-size:10px;color:#b74300;font-weight:700;letter-spacing:.2px;white-space:nowrap;}
  .wbx-c-text{flex:1;min-width:0;white-space:pre-wrap;word-break:break-word;color:#222;font-size:12px;line-height:1.5;}
  .wbx-c-actions{flex:none;display:flex;gap:5px;}
  .wbx-c-use{
    flex:none;border:none;border-radius:7px;background:#b74300;color:#fff;
    font-size:11px;font-weight:700;padding:5px 10px;cursor:pointer;white-space:nowrap;
  }
  .wbx-c-use:hover{background:#9e3300;}
  .wbx-c-copy{
    border:1px solid #efcaa8;background:#fff5ed;color:#b74300;border-radius:7px;
    font-size:11px;padding:5px 8px;cursor:pointer;white-space:nowrap;
  }
  .wbx-c-foot{display:flex;gap:8px;padding:8px 12px;border-top:1px solid #eee;}
  .wbx-c-foot button{
    flex:1;border:1px solid #efcaa8;background:#fff;color:#b74300;border-radius:8px;
    font-size:11px;padding:7px;cursor:pointer;font-weight:600;
  }
  .wbx-c-foot button:hover{background:#fff5ed;}
  .wbx-c-manual{display:flex;gap:8px;padding:0 12px 10px;}
  .wbx-c-manual button{
    flex:1;border:1px dashed #efcaa8;background:#fff9f2;color:#b74300;border-radius:8px;
    font-size:11px;padding:7px 5px;cursor:pointer;font-weight:600;
  }
  .wbx-c-manual button:hover{background:#ffebd8;}
  /* 1.3.2：点击 AI 评论立即出现的等待浮层，结果回来才关闭 */
  #wbx-ai-busy{
    position:fixed !important;left:50% !important;top:50% !important;transform:translate(-50%,-50%) !important;
    z-index:2147483647 !important;width:340px !important;max-width:90vw !important;box-sizing:border-box !important;
    background:#fff !important;color:#222 !important;border:2px solid #b74300 !important;border-radius:16px !important;
    box-shadow:0 14px 52px rgba(20,10,45,.38) !important;padding:22px 20px 18px !important;text-align:center !important;
    font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .2s ease-out;
  }
  .wbx-busy-spin{
    width:34px;height:34px;margin:0 auto 12px;border:3px solid #ffe5ce;border-top-color:#b74300;
    border-radius:50%;animation:wbx-spin .8s linear infinite;
  }
  @keyframes wbx-spin{to{transform:rotate(360deg)}}
  .wbx-busy-title{font-weight:700;font-size:15px;color:#a23a00;margin-bottom:6px;}
  .wbx-busy-stage{color:#444;min-height:44px;}
  .wbx-busy-time{color:#966041;font-size:12px;margin-top:8px;}
  .wbx-busy-hint{color:#999;font-size:11px;margin-top:6px;}
  .wbx-busy-cancel{
    margin-top:12px;border:1px solid #efcaa8;background:#fff;color:#b74300;border-radius:8px;
    font-size:12px;padding:6px 14px;cursor:pointer;font-weight:600;
  }
  .wbx-busy-cancel:hover{background:#fff5ed;}
  .wbx-c-diag{padding:7px 12px;background:#ffefe0;color:#913300;font-size:11px;border-bottom:1px solid #eee;line-height:1.5;}
  .wbx-repost-mark{position:relative;}
  .wbx-repost-mark::after{
    content:"一键转发↪X";position:absolute;top:-16px;left:50%;transform:translateX(-50%);
    background:#ff7800;color:#fff;font-size:10px;padding:1px 5px;border-radius:8px;white-space:nowrap;
    opacity:0;transition:opacity .15s;pointer-events:none;
  }
  .wbx-repost-mark:hover::after{opacity:1;}
  #wbx-toast{
    position:fixed;left:50%;bottom:32px;transform:translateX(-50%);z-index:2147483647;
    background:rgba(0,0,0,.82);color:#fff;padding:10px 16px;border-radius:10px;
    font-size:14px;max-width:80vw;box-shadow:0 4px 16px rgba(0,0,0,.3);line-height:1.5;
    white-space:pre-line;
  }
  #wbx-notice{
    position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;
    width:320px;max-width:88vw;box-sizing:border-box;background:#fff;color:#222;
    border:2px solid #b74300;border-radius:14px;padding:16px 16px 14px;
    box-shadow:0 12px 44px rgba(20,10,45,.34);
    font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
  }
  .wbx-n-title{font-size:14px;font-weight:700;color:#a23a00;margin-bottom:8px;}
  .wbx-n-msg{color:#333;margin-bottom:10px;}
  .wbx-n-detail{display:none;max-height:150px;overflow:auto;background:#fff4e8;color:#913300;
    border-radius:8px;padding:9px;font-size:11px;white-space:pre-wrap;word-break:break-word;margin-bottom:10px;}
  .wbx-n-detail.open{display:block;}
  .wbx-n-actions{display:flex;gap:8px;}
  .wbx-n-actions button{flex:1;border:1px solid #efcaa8;background:#fff;color:#b74300;
    border-radius:8px;font-size:12px;padding:7px;cursor:pointer;}
  .wbx-n-actions button.primary{background:#b74300;color:#fff;border-color:#b74300;}
  #wbx-copybtn{
    position:fixed;right:24px;bottom:24px;z-index:999999;border:none;border-radius:10px;
    background:#bb4400;color:#fff;padding:10px 14px;font-size:14px;cursor:pointer;font-weight:600;
    box-shadow:0 4px 16px rgba(218,91,10,.4);
  }
  #wbx-gallery{
    position:fixed !important;right:20px !important;bottom:20px !important;
    z-index:2147483647 !important;width:340px !important;max-height:78vh !important;
    overflow:auto !important;display:block !important;
    background:#fff !important;color:#222 !important;border:2px solid #ff7800 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:12px !important;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  @keyframes wbx-g-in{from{transform:translateY(18px) scale(.96);opacity:0}to{transform:none;opacity:1}}
  .wbx-g-head{
    display:flex !important;align-items:center;justify-content:space-between;
    padding:10px 12px;background:#ff7800 !important;color:#fff !important;font-weight:700;border-radius:12px 12px 0 0;
  }
  .wbx-g-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  .wbx-g-open{
    display:block !important;width:calc(100% - 24px) !important;margin:10px 12px 4px !important;
    border:none !important;border-radius:9px !important;background:#bb4400 !important;color:#fff !important;
    font-size:14px !important;font-weight:700 !important;padding:10px 8px !important;cursor:pointer;
    box-shadow:0 3px 10px rgba(218,91,10,.35) !important;
  }
  .wbx-g-open:hover{background:#953300 !important;}
  .wbx-g-tip{padding:8px 12px;color:#666;line-height:1.5;border-bottom:1px solid #eee;}
  .wbx-g-progress{padding:6px 12px 0;color:#d96000;font-weight:700;}
  .wbx-g-list{display:flex;flex-wrap:wrap;gap:8px;padding:10px 12px;}
  .wbx-g-item{width:96px;text-align:center;}
  .wbx-g-item img{
    width:96px;height:96px;object-fit:cover;display:block;border-radius:8px;
    border:1px solid #e5e5e5;background:#f5f5f5;
  }
  .wbx-g-item button{
    width:100%;margin-top:4px;border:none;border-radius:6px;background:#bb4400;color:#fff;
    font-size:11px;padding:4px 0;cursor:pointer;
  }
  .wbx-g-item button:hover{background:#953300;}
  .wbx-g-actions{display:flex;gap:8px;padding:0 12px 12px;}
  .wbx-g-actions button{
    flex:1;border:1px solid #ff7800;background:#fff7f0;color:#d96000;border-radius:8px;
    font-size:11px;padding:7px 4px;cursor:pointer;font-weight:600;
  }
  .wbx-g-actions button:hover{background:#ffe8d0;}
  /* 1.4.29：托盘缩略图可点开大图浏览。hover 微放大 + 放大镜光标，
   * 给出「这里能点」的视觉提示，不改变托盘宽度。 */
  .wbx-g-item img{cursor:zoom-in !important;transition:transform .15s,box-shadow .15s;}
  .wbx-g-item img:hover{transform:translateY(-2px) scale(1.04);box-shadow:0 4px 14px rgba(0,0,0,.28);}
  #wbx-lightbox{
    position:fixed !important;inset:0 !important;z-index:2147483647 !important;
    display:flex !important;flex-direction:column !important;
    background:rgba(10,10,12,.92) !important;color:#fff !important;
    font:13px/1.5 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-lb-in .16s ease-out;
    -webkit-user-select:none !important;user-select:none !important;
  }
  @keyframes wbx-lb-in{from{opacity:0}to{opacity:1}}
  .wbx-lb-bar{
    flex:0 0 auto !important;display:flex !important;align-items:center;gap:10px;
    padding:10px 16px;background:rgba(0,0,0,.45) !important;
  }
  .wbx-lb-info{
    flex:1;min-width:0;color:#f2f2f2;font-size:13px;font-weight:600;
    white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  }
  .wbx-lb-btn{
    border:1px solid rgba(255,255,255,.28) !important;background:rgba(255,255,255,.1) !important;
    color:#fff !important;border-radius:8px !important;padding:5px 12px !important;
    font-size:12px !important;cursor:pointer;white-space:nowrap;
  }
  .wbx-lb-btn:hover{background:rgba(255,255,255,.22) !important;}
  .wbx-lb-x{font-size:22px !important;line-height:1 !important;padding:2px 10px !important;}
  .wbx-lb-stage{
    flex:1 1 auto !important;min-height:0 !important;box-sizing:border-box !important;
    display:flex !important;align-items:center !important;justify-content:center !important;
    overflow:hidden !important;padding:14px 64px !important;
  }
  .wbx-lb-img{
    display:block !important;max-width:100% !important;max-height:100% !important;
    width:auto !important;height:auto !important;object-fit:contain !important;
    background:#161616 !important;box-shadow:0 8px 40px rgba(0,0,0,.55) !important;
    border-radius:4px !important;cursor:zoom-in !important;
  }
  .wbx-lb-nav{
    position:absolute !important;top:50% !important;transform:translateY(-50%) !important;
    width:42px !important;height:64px !important;border:none !important;border-radius:10px !important;
    background:rgba(255,255,255,.14) !important;color:#fff !important;
    font-size:26px !important;cursor:pointer;
  }
  .wbx-lb-nav:hover{background:rgba(255,255,255,.3) !important;}
  .wbx-lb-prev{left:14px !important;}
  .wbx-lb-next{right:14px !important;}
  .wbx-lb-foot{
    flex:0 0 auto !important;text-align:center;padding:8px 12px 12px;
    color:rgba(255,255,255,.62) !important;font-size:11px !important;
  }
  /* 1:1 原图像素模式：容器可滚动，用来核对去水印后的细节 */
  #wbx-lightbox.wbx-lb-actual .wbx-lb-stage{
    overflow:auto !important;align-items:flex-start !important;justify-content:flex-start !important;
  }
  #wbx-lightbox.wbx-lb-actual .wbx-lb-img{
    max-width:none !important;max-height:none !important;cursor:zoom-out !important;
  }
  /* 1.5.4：视频内容专属的「根层」悬浮转发条。
   * 真机确认把按钮挂进微博视频卡片内部不可靠：播放器图层层级高、
   * 无障碍文本（加载百分比 / 当前时间）不断变化、微博前端框架还会
   * 重渲染并抹掉外来节点。现在入口挂在 document.body，用 fixed 定位
   * 跟随卡片右上角，不进卡片 DOM，不受 overflow / stacking context 影响。 */
  .wbx-video-entry{
    position:fixed;left:0;top:0;z-index:2147483000;pointer-events:auto;
    display:inline-flex;align-items:center;gap:4px;
    padding:3px 5px;border-radius:10px;background:rgba(18,18,22,.78);
    box-shadow:0 2px 10px rgba(0,0,0,.30);
  }
  .wbx-video-entry button{
    position:static;display:inline-flex;align-items:center;
    height:22px;padding:0 9px;border:none;border-radius:8px;cursor:pointer;
    color:#fff;font-size:12px;line-height:22px;font-weight:600;white-space:nowrap;
    font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;
  }
  .wbx-video-entry button:disabled{opacity:.6;cursor:default;}
  .wbx-video-entry .wbx-fwd-btn{background:#ff7800;box-shadow:0 1px 3px rgba(255,120,0,.5);}
  .wbx-video-entry .wbx-fwd-btn:hover{background:#ff8c1a;}
  .wbx-video-entry .wbx-clip-btn{background:#bb4400;box-shadow:0 1px 3px rgba(218,91,10,.5);}
  .wbx-video-entry .wbx-clip-btn:hover{background:#953300;}
  /* 1.5.2：视频工作台 + 卡片上的「视频剪辑」快捷入口 */
  .wbx-video-btn{
    display:inline-flex;align-items:center;gap:2px;
    padding:0 6px;height:18px;border:none;border-radius:8px;cursor:pointer;
    background:#bb4400;color:#fff;font-size:11px;line-height:18px;font-weight:600;
    box-shadow:0 1px 2px rgba(218,91,10,.4);white-space:nowrap;
  }
  .wbx-video-btn:hover{background:#953300;}
  #wbx-video-studio{
    position:fixed !important;right:20px !important;bottom:20px !important;
    z-index:2147483647 !important;width:360px !important;max-height:82vh !important;
    overflow:auto !important;display:block !important;box-sizing:border-box !important;
    background:#fff !important;color:#222 !important;border:2px solid #bb4400 !important;
    border-radius:14px !important;box-shadow:0 8px 32px rgba(0,0,0,.35) !important;
    font-size:12px !important;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif !important;
    animation:wbx-g-in .22s ease-out;
  }
  .wbx-vs-head{
    display:flex !important;align-items:center;justify-content:space-between;
    padding:10px 12px;background:#bb4400 !important;color:#fff !important;
    font-weight:700;border-radius:12px 12px 0 0;
  }
  .wbx-vs-close{background:none;border:none;color:#fff;font-size:16px;cursor:pointer;line-height:1;}
  .wbx-vs-body{padding:10px 12px 12px;}
  .wbx-vs-video{width:100%;max-height:200px;display:block;background:#000;border-radius:8px;}
  .wbx-vs-row{display:flex;align-items:center;gap:6px;margin:9px 0;flex-wrap:wrap;}
  .wbx-vs-row label{margin:0;font-weight:400;color:#444;}
  .wbx-vs-row select,.wbx-vs-seg input{
    border:1px solid #d9d9d9;border-radius:6px;padding:3px 5px;font-size:12px;
    background:#fff;color:#222;box-sizing:border-box;
  }
  .wbx-vs-seg{display:flex;align-items:center;gap:5px;margin:6px 0;}
  .wbx-vs-seg span{color:#666;font-size:11px;min-width:22px;}
  .wbx-vs-seg input{width:66px;}
  .wbx-vs-seg button{
    border:none;background:#f0f0f0;color:#666;border-radius:6px;
    padding:3px 7px;cursor:pointer;font-size:12px;
  }
  .wbx-vs-seg button:hover{background:#ffe0e0;color:#c33;}
  .wbx-vs-add{
    border:1px dashed #bb4400;background:#f3faff;color:#953300;
    border-radius:7px;padding:5px 9px;cursor:pointer;font-size:11px;font-weight:600;
  }
  .wbx-vs-main{
    display:block !important;width:100% !important;margin:10px 0 6px !important;
    border:none !important;border-radius:9px !important;background:#ff7800 !important;
    color:#fff !important;font-size:13px !important;font-weight:700 !important;
    padding:9px 8px !important;cursor:pointer;
  }
  .wbx-vs-main:hover{background:#ff8c1a !important;}
  .wbx-vs-main:disabled{opacity:.6;cursor:default;}
  .wbx-vs-open{
    display:block !important;width:100% !important;margin:6px 0 !important;
    border:none !important;border-radius:9px !important;background:#bb4400 !important;
    color:#fff !important;font-size:13px !important;font-weight:700 !important;
    padding:9px 8px !important;cursor:pointer;
  }
  .wbx-vs-open:hover{background:#953300 !important;}
  .wbx-vs-mini{
    flex:1;border:1px solid #ff7800;background:#fff7f0;color:#d96000;
    border-radius:8px;font-size:11px;padding:7px 4px;cursor:pointer;font-weight:600;
  }
  .wbx-vs-mini:hover{background:#ffe8d0;}
  .wbx-vs-actions{display:flex;gap:8px;}
  .wbx-vs-bar{height:6px;background:#eef1f4;border-radius:4px;overflow:hidden;margin:8px 0 4px;}
  .wbx-vs-bar > i{display:block;height:100%;width:0;background:#bb4400;transition:width .2s;}
  .wbx-vs-status{color:#d96000;font-weight:600;min-height:16px;line-height:1.4;}
  .wbx-vs-hint{color:#777;line-height:1.5;font-size:11px;margin-top:8px;}
  /* 1.5.18：发推正文可编辑，避免把播放器乱码直接预填到 X */
  .wbx-vs-caption{margin:10px 0 2px;}
  .wbx-vs-cap-label{font-size:11px;font-weight:700;color:#3a4756;margin-bottom:4px;line-height:1.4;}
  .wbx-vs-cap-input{display:block;width:100%;box-sizing:border-box;min-height:54px;resize:vertical;
    border:1px solid #dfe7ef;border-radius:8px;padding:7px 8px;font-size:12px;line-height:1.5;
    color:#22303c;background:#fff;font-family:inherit;}
  .wbx-vs-cap-input:focus{outline:2px solid #ffb35c;border-color:#ff8c1a;}
  .wbx-vs-cap-miss{border-color:#e5a3a3;background:#fff8f6;}
  .wbx-vs-preview{position:relative;}
  .wbx-vs-wm{border:1px solid #dfe7ef;border-radius:9px;padding:8px;margin:9px 0;background:#fff8ef;}
  .wbx-vs-wm-title{font-size:11px;color:#3a4756;font-weight:700;margin-bottom:6px;line-height:1.4;}
  .wbx-vs-wm-presets{display:flex;flex-wrap:wrap;gap:5px;}
  .wbx-vs-wm-presets button{
    border:1px solid #d9e2ec;background:#fff;color:#41556b;border-radius:6px;
    padding:4px 7px;font-size:11px;cursor:pointer;line-height:1.3;
  }
  .wbx-vs-wm-presets button:hover{border-color:#ff7800;color:#d96000;}
  .wbx-vs-wm-presets button.on{background:#ff7800;border-color:#ff7800;color:#fff;font-weight:700;}
  .wbx-vs-wm-pick{margin-top:7px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
  .wbx-vs-wm-pick button{
    border:1px solid #bb4400;background:#f3faff;color:#953300;border-radius:6px;
    padding:4px 8px;font-size:11px;cursor:pointer;font-weight:600;
  }
  .wbx-vs-wm-pick button.on{background:#bb4400;color:#fff;}
  .wbx-vs-wm-coord{font-size:10px;color:#6b7887;line-height:1.5;}
  .wbx-vs-wm-overlay{position:absolute;left:0;right:0;top:0;bottom:0;pointer-events:none;}
  .wbx-vs-wm-overlay.picking{pointer-events:auto;cursor:crosshair;background:rgba(0,0,0,.14);}
  .wbx-vs-wm-rect{position:absolute;border:2px dashed #ff7800;background:rgba(255,120,0,.2);box-sizing:border-box;}
  .wbx-vs-wm-warn{color:#c0392b;font-weight:700;}
  #wbx-gallery.wbx-vs-shift{right:396px !important;}
  `;
  const style = document.createElement('style');
  style.id = 'wbx-style';
  style.textContent = css;
  document.head.appendChild(style);
}

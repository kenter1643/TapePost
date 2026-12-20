function scanAndInject() {
  if (!isXIntentPage()) {
    try { getCards().forEach(injectIntoCard); } catch (e) { /* ignore */ }
    // 1.5.2：卡片选择器覆盖不到的视频单元（/tv 网格、首页播放器）在这里补齐
    try { injectVideoEntries(); } catch (e) { /* ignore */ }
  }
  // 回复框可能在时间线内联展开，也可能在 /compose/post 弹窗里，两种都要扫
  try { injectIntoReplyComposers(); } catch (e) { /* ignore */ }
  // 1.5.59：X 帖子访问量徽标（滚动虚拟列表时同步更新）
  try { decorateXViews(); } catch (e) { /* ignore */ }
}

// ---------- 点击处理 ----------
// 重新加载扩展后，页面里旧的 content script 会变成「孤儿上下文」，
// 此时任何 chrome.* 调用都会抛 Extension context invalidated。
// 提前判定并给出可操作提示，避免只看到一句笼统报错。
function isStaleContext() {
  // 1.5.11：只做同步快速判定；真失效往往仍留着 sendMessage 句柄、调用时才抛
  // Extension context invalidated，那一路由 bgSend() 捕获并触发自动恢复。
  let stale = false;
  try {
    stale = !chrome.runtime || typeof chrome.runtime.sendMessage !== 'function';
  } catch (e) { stale = true; }
  if (stale) bgAutoRecover();
  return stale;
}

async function onRepost(card, btn) {
  if (isStaleContext()) { return; }  // 1.5.11：自动恢复条接管，不再要求手动 Cmd+R
  // 每次点击都重新解析：解决「滚动后 DOM 复用导致转到旧内容」和「图片懒加载」
  const post = resolvePost(card);
  /* 1.5.18：含视频的卡片（尤其悬浮条传进来的播放器单元）正文常是乱码或空，
   * 用与视频工作台同一套解析器纠正；图文帖保持原路径一字不动。 */
  if (post.hasVideo && (!SITE || SITE.id === 'weibo')) {
    try {
      const cap = resolveVideoCaption(card);
      if (cap.ok && (!post.text || captionLooksGarbled(normalizeCaption(post.text)))) {
        post.text = cap.text;
      }
    } catch (e) { /* 解析器异常时保留原正文，不让转发失败 */ }
  }
  const { imageUrls: urls, hasVideo } = post;
  const policy = crosspostPolicy(SITE, settings);
  const { hashMode, hd4k, wmEnabled } = policy;
  const cleaned = cleanRepostText(post.text, hashMode);
  const text = withSource(withSignature(cleaned), card);
  if (!cleaned && !urls.length && !hasVideo) {
    showToast(`未识别到本条内容的正文、内容图或视频（${SITE_LABEL}结构可能改版），已取消转发。`, 8000);
    return;
  }
  if (btn) { btn.disabled = true; btn.textContent = '⏳ 处理中…'; }

  const preview = cleaned ? (cleaned.length > 28 ? cleaned.slice(0, 28) + '…' : cleaned) : '（无正文）';
  const cleanedNote = (hashMode !== 'keep' && post.text !== cleaned && /[#＃]/.test(post.text)) ? '（已删 # 后内容）' : '';
  const sigNote = settings.appendSignature ? '｜含署名' : '';
  const wmNote = `｜图${wmEnabled ? '逐张去水印' : '原图'}${hd4k ? '+4K' : ''}${hasVideo ? '｜视频剪辑工作台' : ''}`;
  showToast(`处理中｜${SITE_LABEL}｜正文：${preview}${cleanedNote}${sigNote}｜内容图 ${urls.length} 张｜视频 ${hasVideo ? 1 : 0} 个${wmNote}`);
  try {
    const resp = await bgSend({
      type: 'CROSSPOST',
      payload: crosspostPayload(post, text, policy)
    });
    if (btn) { btn.disabled = false; btn.textContent = '一键转发'; }
    await handleResult(resp || {});
  } catch (e) {
    const why = String(e && e.message || e);
    if (BG_LINK.stale.test(why)) {
      // bgSend() 已经弹出可取消的自动恢复条，这里只补一句，不再叫用户手动刷新
      showToast('插件刚更新过，已开始自动恢复本页连接。', 4000);
    } else if (BG_LINK.transient.test(why)) {
      showToast('后台唤醒失败（已自动重连数次）：稍后再点一次「一键转发」即可；若反复出现请到 chrome://extensions 重新加载。', 8000);
    } else {
      showToast('发送失败：' + why, 8000);
    }
    if (btn) { btn.disabled = false; btn.textContent = '一键转发'; }
  }
}

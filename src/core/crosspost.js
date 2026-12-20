// 微博的话题和视频接口规则独立于各站通用的图片处理设置。
function crosspostPolicy(site, settings) {
  return {
    hashMode: !site || site.id === 'weibo' ? settings.hashMode : 'keep',
    hd4k: settings.hd4k !== false,
    wmEnabled: !!settings.inpaintImages,
    videoHd: (!site || site.videoApi === 'weibo') && !!settings.inpaintVideo
  };
}

function crosspostPayload(post, text, policy) {
  const { imageUrls, videoUrls, hasVideo, bid } = post;
  return {
    text, imageUrls, videoUrls, hasVideo, bid,
    inpaint: policy.wmEnabled ? { enabled: true, fullScan: true } : { enabled: false },
    hd4k: policy.hd4k,
    inpaintVideo: policy.videoHd,
    videoStudio: hasVideo
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { crosspostPolicy, crosspostPayload };
}

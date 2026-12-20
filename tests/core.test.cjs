const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const text = require('../src/core/post-text');
const ai = require('../src/core/ai-protocol');
const {crosspostPolicy, crosspostPayload} = require('../src/core/crosspost');

test('话题在开头时保留正文，其他站点保留话题', () => {
  const raw = '#新闻# 今天有新消息';
  assert.equal(text.cleanRepostText(raw, 'cut'), '今天有新消息');
  assert.equal(text.cleanRepostText(raw, 'keep'), raw);
  assert.equal(text.sanitizePostText('正文 AI 评论 一键转发'), '正文');
});
test('视频文案保留时间，排除播放器信息', () => {
  assert.equal(text.normalizeCaption('明天 10:30 见'), '明天 10:30 见');
  assert.equal(text.normalizeCaption('00:01 / 02:00 全屏 视频正文').includes('00:01'), false);
  assert.equal(text.captionLooksGarbled('[object Object]'), true);
});
test('微博视频接口与全站图片设置互相独立', () => {
  const settings = Object.freeze({hashMode:'cut', inpaintVideo:true, inpaintImages:true});
  const x = crosspostPolicy({id:'x'}, settings);
  assert.deepEqual(x, {hashMode:'keep', hd4k:true, wmEnabled:true, videoHd:false});
  assert.equal(crosspostPolicy({id:'weibo', videoApi:'weibo'}, settings).videoHd, true);
  assert.equal(crosspostPolicy(null, settings).hashMode, 'cut');
  const post = Object.freeze({bid:'1', imageUrls:['img'], videoUrls:['vid'], hasVideo:true});
  assert.deepEqual(crosspostPayload(post,'文案',x), {
    ...post, text:'文案', inpaint:{enabled:true,fullScan:true}, hd4k:true, inpaintVideo:false, videoStudio:true
  });
});
test('DeepSeek 网关与 JSON 提示保持幂等，不修改原消息', () => {
  const messages = Object.freeze([{role:'user',content:'你好'}]);
  assert.equal(ai.deepseekEndpoint({deepseekBaseUrl:'https://example.org/chat/completions/'}),'https://example.org/chat/completions');
  const result = ai.deepseekBody({},messages);
  assert.equal(result.messages.length,2);
  assert.equal(ai.deepseekBody({},result.messages).messages.length,2);
  assert.equal(messages.length,1);
});
test('xAI Responses 分离系统提示并解析多段输出', () => {
  const result = ai.grokBody({grokProtocol:'responses'},[{role:'system',content:'规则'},{role:'user',content:'正文'}]);
  assert.equal(result.instructions,'规则');
  assert.equal(result.input,'正文');
  assert.equal(ai.grokText({output:[{content:[{type:'output_text',text:'一'},{type:'text',text:'二'}]}]},'responses'),'一\n二');
});
test('共享存储在回调期间读取 lastError，并处理异常和空值', async () => {
  let reads = 0, error = null;
  const local = {get: (_,cb)=>cb({key:false}), set: (_,cb)=>cb()};
  const ctx = vm.createContext({chrome:{storage:{local}, runtime:{get lastError(){reads++;return error;}}}});
  vm.runInContext(fs.readFileSync('src/background/local-store.js','utf8'),ctx);
  assert.equal((await ctx.readLocal('key')).key, false);
  assert.equal(await ctx.writeLocal({}),true);
  error = {message:'quota'};
  assert.equal((await ctx.readLocal('key')).key,undefined);
  assert.equal(await ctx.writeLocal({}),false);
  assert.equal(reads,4);
  local.get = local.set = () => { throw Error('unavailable'); };
  assert.equal((await ctx.readLocal('key')).key,undefined);
  assert.equal(await ctx.writeLocal({}),false);
});

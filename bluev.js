/* 写给刚加入的朋友。手动选择、编辑与发送，不请求外部服务。 */
'use strict';

var TapeBlueV = (function () {
  var CATEGORIES = {
    "welcome": [
      "欢迎来玩！你最初是被什么话题吸引过来的？",
      "一上来就愿意分享，真好。你想把这里当日记本，还是聊天角？",
      "新面孔，好亲切的语气。平时朋友也这么叫你吗？",
      "很高兴在这里遇见你！最近有什么让你特别想聊的事？",
      "开了个好头呀，你来之前最期待这里有什么？",
      "刚来就能这么自在地表达，挺难得。发出来的感觉怎么样？",
      "欢迎新朋友！有什么爱好是你一聊就停不下来的？",
      "喜欢你这股新鲜劲儿，逛下来最意外的发现是什么？",
      "能在这里读到你的想法真好。你希望遇到哪些同好？",
      "初次见面，给你递杯茶。你平常喜欢听故事还是讲故事？",
      "新朋友你好呀，你的昵称背后有什么故事吗？",
      "愿意把心里话写出来就很棒。你在这里还习惯吗？",
      "很开心刷到一个新声音。你更喜欢热热闹闹地聊，还是慢慢写？",
      "欢迎加入！如果用三个词介绍自己，你会选哪三个？",
      "你给人的第一印象挺暖的。最近哪件小事让你觉得来对了？",
      "这份坦率挺招人喜欢的。刚开始发帖，有什么比想象中容易？",
      "给刚出发的你鼓个掌！想从这里认识什么样的朋友？",
      "有自己的表达就很棒。来这儿之前，你一般在哪儿记录生活？",
      "能迈出分享这一步就值得庆祝。今天怎么想到发这一条的？",
      "欢迎呀！如果这里能多一个你喜欢的话题，你会选什么？"
    ],
    "voice": [
      "读起来像朋友在聊天，很舒服。你平时说话也是这个风格吗？",
      "你的语气好自然，写的时候脑海里有个具体的听众吗？",
      "喜欢这种直来直去的表达。哪句话是你最想让大家记住的？",
      "你有自己的节奏。写东西时喜欢一口气写完，还是边想边改？",
      "短短几句就让人想接话，你最想听大家聊哪一点？",
      "文字里有股真诚劲儿。你觉得说出来和写下来，哪个更自在？",
      "这个角度挺有意思，最早是怎么想到的？",
      "你这么一说，倒让我停下来想了想。还有别的看法想补充吗？",
      "很喜欢你用自己的话讲这件事。你会怎么跟老朋友说起它？",
      "表达得挺清楚的。动笔前你会先理一理思路吗？",
      "读着有种面对面聊天的感觉。你更享受写的过程，还是发完一起讨论？",
      "这条挺有个人味道的。有没有谁的表达方式曾经启发过你？",
      "愿意说出自己的看法很可贵。你最看重的是哪一点？",
      "开头就抓住我了。这句话是先想到的，还是写完才加的？",
      "你把想法说得很顺。要是再多写一段，你会从哪里接着讲？",
      "喜欢这种不端着的语气。你有没有特别常用的口头禅？",
      "很有辨识度的表达，换成语音来讲会有什么不一样？",
      "你这几句挺有感染力的。写到哪儿的时候最有感觉？",
      "我喜欢这份直接。要给这条起个小标题，你会怎么取？",
      "看完还想听你多聊两句。有没有哪部分你觉得光靠文字很难讲清？"
    ],
    "story": [
      "好奇这条背后的故事，能从最开始的那个瞬间讲讲吗？",
      "你挑的这个话题挺有意思，最近是遇到了什么吗？",
      "这条让人有画面感。当时最先引起你注意的是什么？",
      "挺喜欢你记录下来的这一刻。过阵子回看，你最想记住什么？",
      "能把自己的感受讲出来真好。你当时脑子里冒出的第一句话是什么？",
      "读到这里有点好奇，事情后来有新进展吗？",
      "你把我带进这个话题了。有没有一个小例子能再讲讲？",
      "这条值得留个纪念。你会给今天的自己留句什么话？",
      "我喜欢这种随手分享的感觉。这个念头是今天才有的吗？",
      "这事从你的视角看挺新鲜。身边的朋友会怎么看？",
      "你观察得挺细。有没有一个别人容易忽略的小地方？",
      "好想听个幕后花絮，发出来之前有没有一段被你删掉了？",
      "能注意到这一点很有意思。你以前也有过类似的经历吗？",
      "这个话题有得聊！你对它的印象是从哪儿来的？",
      "你讲得挺实在的。跟你一开始想的比，差别大吗？",
      "这条勾起我的好奇心了。有没有哪个瞬间让你改了主意？",
      "喜欢你把感受留下来。要是用一张照片来配，你会选什么？",
      "从你这里听到一个新角度。有没有什么背景是我们没看到的？",
      "这段分享挺鲜活。要是当时有朋友在旁边，你最想跟他说什么？",
      "谢谢你讲出来。现在回头看，感受和当时一样吗？"
    ],
    "habits": [
      "好奇你平时怎么存灵感，备忘录还是随手拍？",
      "能开始记录就挺了不起。每天哪个时段你最有表达欲？",
      "你这条写得很自在。一般是想到就发，还是先放进草稿里？",
      "认真分享的人很可爱。你最近的小本子里都记些什么？",
      "这股行动力值得学。冒出念头到按下发布，中间花了多久？",
      "你写得挺顺手呀，平时有写日记的习惯吗？",
      "能把想法落成文字就很棒。你习惯打字，还是先用语音记下来？",
      "喜欢这种轻松的分享。你通常在哪儿最容易冒出新点子？",
      "你很会找话题。散步、看书、聊天，哪个最容易给你灵感？",
      "刚开始就敢动笔，给你鼓掌。你是怎么跨过第一句的？",
      "看着挺自然的，发之前会自己先念一遍吗？",
      "想向你取个经，有了想法却不知道怎么开头时，你会怎么办？",
      "感觉你挺享受分享。你喜欢安静地写，还是放点音乐？",
      "很欣赏你把想法付诸行动。忙起来的时候，你会怎么留住灵感？",
      "好奇这条的诞生过程，你先有了整段想法，还是从一个词开始的？",
      "你这么写很容易读进去。平时会特意留意别人怎么写吗？",
      "把日常变成文字挺有意思。你手机里存得更多的是照片还是随笔？",
      "你这条让我也想写点东西了。有什么简单的起步方法推荐吗？",
      "有想法就愿意试，这点很棒。你发完会回来看自己的文字吗？",
      "能找到适合自己的方式就好。你觉得怎样的更新节奏最舒服？"
    ],
    "discovery": [
      "新旅程才刚开始，最近在这里学到的第一招是什么？",
      "你愿意出来聊聊真好。刚来时最想弄明白的问题解决了吗？",
      "新朋友的视角很宝贵，哪一点跟你来之前听说的不一样？",
      "刚上手就愿意探索，挺棒的。发现什么特别好用的小功能了吗？",
      "欢迎来串门！最近刷到过什么让你眼前一亮的内容？",
      "很喜欢你这种开放的态度。目前最想跟大家交流哪方面的经验？",
      "刚起步的感受特别值得记下来。这里的第一天你会怎么形容？",
      "为你的新开始开心！有没有哪次交流让你一下子放松了？",
      "你的好奇心很有感染力。最近有没有意外入坑的新领域？",
      "很高兴你也来了。这里有什么习惯是你还在慢慢适应的？",
      "新鲜视角总能带来惊喜。你觉得这里最有趣的地方在哪儿？",
      "第一次看到你的分享，挺有缘。你喜欢主动找话题，还是等首页推荐？",
      "给新朋友打个招呼！哪类帖子最容易让你停下来认真读？",
      "愿意尝试新平台很酷。你以前的哪些习惯也跟着带过来了？",
      "很想听听新来的朋友怎么看。你觉得怎样的回复最让人愿意接着聊？",
      "探索的过程也挺有趣。最近有没有哪个词是到了这里才认识的？",
      "你带来了新的声音，真好。什么样的讨论氛围让你最自在？",
      "看到新朋友开口就很开心。有没有哪个小疑问一直没找到人问？",
      "欢迎你来分享！在这里看到什么内容会让你忍不住笑出声？",
      "刚来时的观察最难得。如果给明天才来的朋友一句提醒，你会说什么？"
    ],
    "future": [
      "这个开头真不错。下一条你想接着聊，还是换个口味？",
      "挺期待看到更多你的想法。有没有一个一直想写的主题？",
      "你这条很适合展开聊。要做成小系列，第一篇会从哪儿说起？",
      "为刚起步的你加油！这周想试一件什么新鲜事？",
      "感觉你有不少故事。下次会考虑配张图一起讲吗？",
      "喜欢你现在这股劲头。一个月后再回看，希望自己多了什么变化？",
      "很高兴看到你动笔。以后更想写生活片段，还是聊自己的拿手好戏？",
      "这个方向值得继续探索。你打算从哪个小问题开始？",
      "有点期待你的下一次分享。最近有什么正在酝酿的小计划？",
      "想法挺有趣，换种形式表达的话，你会试试视频还是图文？",
      "能开始就已经很好了。哪件事是你想慢慢坚持下去的？",
      "你这条留了不少想象空间。如果写个续篇，最想回答哪个问题？",
      "你挺适合讲自己的故事。有没有一段经历想等准备好了再写？",
      "给你的新起点留个脚印。以后想把这里慢慢打造成什么样子？",
      "喜欢你愿意尝试的样子。除了发帖，还想体验一下什么玩法？",
      "这个话题我愿意接着听。下回想从亲身经历聊起，还是聊你的观察？",
      "先为这一步喝彩！如果只给自己定一个小目标，会是什么？",
      "你有自己的想法，值得多写写。有没有什么题材想第一次挑战一下？",
      "期待你在这里玩得开心。要是有一整天空闲，你最想研究点什么？",
      "这条给了我一个好印象。以后希望大家一看到你，就想到什么？"
    ]
  };
  var LINES = Object.values(CATEGORIES).flat();
  /* 1.5.55：点击蓝V生成的回复统一以「蓝V新人，」开头（用户已自带前缀则不重复加）。 */
  var PREFIX = '蓝V新人，';
  function withPrefix(s) {
    var t = String(s == null ? '' : s).trim();
    if (!t) return '';
    return t.indexOf(PREFIX) === 0 ? t : PREFIX + t;
  }
  var topics = new Map();
  Object.entries(CATEGORIES).forEach(([key, lines]) => lines.forEach(line => {
    topics.set(line, key);
    topics.set(withPrefix(line), key);
  }));

  var MAX_CHARS = 260;              // X 正文上限 280 的保守值
  var MAX_LINE_CHARS = 110;         // 单句上限，避免长句挤掉正文
  var MAX_CUSTOM_LINES = 100;       // 自定义话术最多 100 行

  function cpLen(s) { return Array.from(String(s == null ? '' : s)).length; }
  function clip(s, n) {
    return Array.from(String(s == null ? '' : s)).slice(0, Math.max(0, n)).join('');
  }

  function parseCustom(text) {
    return [...new Set(String(text == null ? '' : text)
      .split(/\r?\n/)
      .map(function (x) { return clip(String(x || '').trim(), MAX_LINE_CHARS); })
      .filter(function (x) { return x.length > 0; }))]
      .slice(0, MAX_CUSTOM_LINES);
  }

  // 自定义话术非空时整体覆盖内置池（与 TapePromo 的口径一致）；输出统一带「蓝V新人，」前缀
  function pool(custom) {
    var lines = [];
    if (custom && typeof custom === 'object') lines = parseCustom(custom.bluevCustom);
    if (!lines.length) lines = LINES;
    return lines.map(withPrefix);
  }

  /* 随机取一句，尽量避开上一句（exclude 可传字符串或数组）。
   * rng 可注入，便于离线自检复现。池里只有一句时只能返回那一句。 */
  function pick(custom, exclude, rng) {
    var r = (typeof rng === 'function') ? rng : Math.random;
    var list = pool(custom).filter(Boolean);
    if (!list.length) return '';
    var used = Array.isArray(exclude) ? exclude.slice()
      : (exclude ? [String(exclude)] : []);
    var avail = list.filter(function (x) { return used.indexOf(x) < 0; });
    var src = avail.length ? avail : list;
    var i = Math.floor(r() * src.length) % src.length;
    return src[i < 0 ? 0 : i];
  }

  // 最近使用的排后面。未用完一轮时在剩余句子中换话题，跨轮避开最近半池。
  function draw(lines, history, tail, rng = Math.random) {
    const choices = lines.filter(x => x !== tail);
    if (!choices.length) return '';
    const seen = new Set(history);
    let fresh = choices.filter(x => !seen.has(x));
    if (!fresh.length) {
      const recent = new Set(history.slice(-Math.max(1, Math.floor(lines.length / 2))));
      fresh = choices.filter(x => !recent.has(x));
      if (!fresh.length) fresh = choices;
    }
    const lastTopic = topics.get(history[history.length - 1] || tail);
    const other = fresh.filter(x => topics.get(x) !== lastTopic);
    const pool = other.length ? other : fresh;
    return pool[Math.floor(rng() * pool.length)];
  }

  function contains(line) {
    var t = String(line == null ? '' : line).trim();
    return LINES.indexOf(t) >= 0 || LINES.some(function (x) { return withPrefix(x) === t; });
  }

  return {
    LINES: LINES,
    CATEGORIES: CATEGORIES,
    PREFIX: PREFIX,
    withPrefix: withPrefix,
    MAX_CHARS: MAX_CHARS,
    MAX_LINE_CHARS: MAX_LINE_CHARS,
    MAX_CUSTOM_LINES: MAX_CUSTOM_LINES,
    cpLen: cpLen,
    clip: clip,
    parseCustom: parseCustom,
    pool: pool,
    pick: pick,
    draw: draw,
    contains: contains
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = TapeBlueV;

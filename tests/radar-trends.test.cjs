const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ROOT = path.join(__dirname, '..');
const Core = require('../hot-core.js');

function trendEl(opts) {
  const labels = (opts.labels || []).map((s) => ({ textContent: s }));
  return {
    innerText: opts.innerText || '',
    querySelectorAll(sel) {
      if (sel === '[dir="ltr"]') return labels;
      return [];
    },
    querySelector(sel) {
      if (sel.includes('search?q=')) return opts.href ? { getAttribute: () => opts.href } : null;
      return null;
    }
  };
}
function withDom(nodes, fn) {
  const src = fs.readFileSync(path.join(ROOT, 'src/core/hot-reader.js'), 'utf8');
  const ctx = {
    HotCore: Core,
    CreatorKeys: { detect: () => 'acct' },
    document: { querySelectorAll: (sel) => (sel === '[data-testid="trend"]' ? nodes : []) },
    console
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  return fn(ctx.TapeHotReader('acct'));
}

test('1.5.89 趋势 DOM：中国趋势 / 全球趋势 等栏目行不再被当成趋势名', () => {
  const nodes = [
    trendEl({ labels: ['中国趋势', '#DeepSeek 上新', '1.2万 条帖子'], href: '/search?q=%23DeepSeek' }),
    trendEl({ labels: ['全球趋势\n#测试\n2,345 条帖子'] })
  ];
  const out = withDom(nodes, (r) => r.scanTrends());
  assert.equal(out.length, 2);
  assert.equal(out[0].name, '#DeepSeek 上新');
  assert.equal(out[0].category, '中国趋势');
  assert.equal(out[0].count, 12000);
  assert.equal(out[0].rank, 1);
  assert.equal(out[1].name, '#测试');
  assert.equal(out[1].count, 2345);
  assert.equal(out[1].rank, 2);
});

test('1.5.89 趋势 DOM：容器组合文本不抢趋势名，推广位跳过，英文分类与帖子量正确', () => {
  const nodes = [
    trendEl({ labels: ['Sports · Trending\n#NBA\n12.3K posts', 'Sports · Trending', '#NBA', '12.3K posts'], href: '/search?q=%23NBA' }),
    trendEl({ labels: ['Promoted', '某广告', '1K posts'] }),
    trendEl({ labels: ['Trending', '#AI', '5,432 posts'] })
  ];
  const out = withDom(nodes, (r) => r.scanTrends());
  assert.deepEqual(out.map((x) => x.name), ['#NBA', '#AI']);
  assert.equal(out[0].category, 'Sports · Trending');
  assert.equal(out[0].count, 12300);
  assert.equal(out[1].count, 5432);
  assert.equal(out[1].rank, 2);
});

test('1.5.89 趋势 DOM：无 [dir=ltr] 时回退 innerText，仍能识别名字、分类与帖子量', () => {
  const node = trendEl({ innerText: 'Trending in China\n#AI\n超过 1.2万 条帖子' });
  const out = withDom([node], (r) => r.scanTrends());
  assert.equal(out.length, 1);
  assert.equal(out[0].name, '#AI');
  assert.equal(out[0].category, 'Trending in China');
  assert.equal(out[0].count, 12000);
});

test('1.5.89 看板刷新会先重扫已打开的 X 页面（HOT_SCAN）再读雷达数据', () => {
  const board = fs.readFileSync(path.join(ROOT, 'src/creator/board.js'), 'utf8');
  assert.ok(/function radarRescan\(\)/.test(board));
  assert.ok(/type: 'HOT_SCAN'/.test(board));
  assert.ok(/data-radar-refresh'\)\) \{ radarRescan\(\)/.test(board));
});

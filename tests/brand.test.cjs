const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const manifest=require('../manifest.json');
const files=require('../scripts/files.json');
test('TapePost 样式随内容脚本和所有可见扩展页面加载',()=>{
  assert.ok(manifest.content_scripts[0].css.includes('tapepost.css'));
  assert.ok(files.includes('tapepost.css'));
  for(const page of files.filter(f=>f.endsWith('.html') && f!=='offscreen.html')){
    const html=fs.readFileSync(page,'utf8');
    assert.match(html,/class="tp-app"/, page);
    assert.match(html,/href="tapepost.css"/, page);
    assert.match(html,/<h1>[\s\S]*?class="brand-word">TapePost<\/span>/,page);
  }
  assert.match(fs.readFileSync('tapepost.css','utf8'),/data:image\/svg\+xml,%3Csvg/);
});
test('工具栏图标与清单标注的像素尺寸一致',()=>{
  for(const [size,path] of Object.entries(manifest.icons)){
    const png=fs.readFileSync(path);
    assert.equal(png.readUInt32BE(16),Number(size));
    assert.equal(png.readUInt32BE(20),Number(size));
  }
});

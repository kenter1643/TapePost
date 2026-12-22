const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {parse,initial,added,allMembers}=require('../members.js');
test('TapeOut import normalizes, deduplicates and rejects non-profile links',()=>{
  assert.deepEqual(parse('@One,one\nhttps://x.com/TWO/，https://twitter.com/Three'),{handles:['one','two','three'],invalid:[]});
  assert.deepEqual(parse('https://x.com/a/status/1 @home <img> https://bad.test/a').handles,[]);
  assert.equal(initial.length,21);
  assert.equal(added.length,49);
  assert.equal(allMembers.length,70);
  assert.deepEqual(parse(allMembers.join('\n')).handles,allMembers);
  assert.ok(added.includes('blonskr') && added.includes('tapeoutworld') && added.includes('hanlidv') && added.includes('sohanbtc'));
  assert.ok(allMembers.every(h=>/^[a-z0-9_]{1,15}$/.test(h)) && new Set(allMembers).size===allMembers.length);
});
test('TapeOut seed persists once and removal survives worker restarts',async()=>{
  const db={};
  const context={module:{exports:{}},navigator:{locks:{request:(_,f)=>f()}},
    chrome:{storage:{local:{get:async()=>db,set:async value=>Object.assign(db,value)}}}};
  vm.runInNewContext(fs.readFileSync('members.js','utf8'),context);
  const {edit}=context.module.exports;
  assert.equal((await edit()).after.length,70);
  await edit(list=>list.filter(h=>h!=='yikunchen1983'));
  assert.equal((await edit()).after.length,69);
  await edit(()=>[]);
  assert.equal((await edit()).after.length,0);
});
test('TapeOut expansion folds into a legacy 21-handle roster once and respects later removals',async()=>{
  const legacy=initial.slice();
  legacy.splice(legacy.indexOf('yeerya'),1);
  const db={tpTapeOutMembersV1:legacy};
  const context={module:{exports:{}},navigator:{locks:{request:(_,f)=>f()}},
    chrome:{storage:{local:{get:async()=>db,set:async value=>Object.assign(db,value)}}}};
  vm.runInNewContext(fs.readFileSync('members.js','utf8'),context);
  const {edit}=context.module.exports;
  const first=await edit();
  assert.equal(first.after.length,69);
  assert.ok(first.after.includes('yeerya')===false);
  assert.ok(first.after.includes('blonskr') && first.after.includes('hanlidv'));
  await edit(list=>list.filter(h=>h!=='blonskr'));
  assert.equal((await edit()).after.includes('blonskr'),false);
  assert.equal((await edit()).after.length,68);
});

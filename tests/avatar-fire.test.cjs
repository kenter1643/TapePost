const test = require('node:test');
const assert = require('node:assert/strict');
const {pickRelationSignals} = require('../follow-core.js');

test('public follower counts support both X profile formats without polluting relation signals', () => {
  const seen = new Map();
  const data = [
    {__typename:'User', core:{screen_name:'First'}, legacy:{followers_count:0}},
    {legacy:{screen_name:'Second',followers_count:1000000,following:true}},
    {__typename:'User',core:{screen_name:'Third'},public_metrics:{followers:10001}},
    {core:{screen_name:'Fourth'},counts:{followers:'100'}},
    {core:{screen_name:'Fifth'},other:{screen_name:'Another',followers:2000}},
    {screen_name:'Invalid',followers_count:-1},
    {screen_name:'Missing'},
    {__typename:'Tweet',screen_name:'NotAUser',followers_count:100},
    {screen_name:'Unknown',followers_count:null}
  ];
  const signals = pickRelationSignals(JSON.stringify(data),(h,n)=>seen.set(h,n));
  assert.deepEqual(Object.fromEntries(seen),{first:0,second:1000000,third:10001,fourth:100,another:2000});
  assert.deepEqual(signals,pickRelationSignals(data));
  assert.deepEqual(signals.map(s=>s.handle),['second']);
});

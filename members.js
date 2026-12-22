// TapePost local community list. Public builders cited in BruceBlue's article
// https://x.com/BruceBlue/article/2113531131593412696, plus accounts openly
// discussing TapeOut / BEM in public community posts. Not an official registry.
(() => {
  'use strict';
  const key = 'tpTapeOutMembersV1';
  const seedKey = 'tpTapeOutMembersSeedV2';
  const initial = ["BruceBlue","martin23_sen","CryptoLoser9","93bitmap","benson_doge","boostbob","spongemochi","xiaozhanyangx","thewhoChen","zhuoning293","DreamXThat","ywweb3","runes_leo","YikunChen1983","longsun5991","AIBTCTAP","web3xJQ","xing8047","blmario669","yeerya","Web3diandian"].map(h => h.toLowerCase());
  // 1.5.68: public accounts that discuss TapeOut in community threads (official / ecosystem / CN+EN community).
  const added = [
    "Blonskr","TapeOutWorld","BEMGoGoGo","TapeOutCF","FirstoAI","nat_poprika","TapeOutPercy",
    "bitcoin2themars","web3lgx","tapeupio","TapeAIAgent","tapemineworld","TapeOutScan",
    "TAPELIQUID","Icp_chinese","ToshProtocol","HanLiDV","KyymYu","JinShouZhiqywg","clotyufu",
    "Demain6250","scy9191","Ciciyingying","yztc123","ygmharryyy","ChKChOw","blueshirt666",
    "iruletrenches","Theairresearch","Zorvh87","oxrio_","sahif727664","VeZuko_","0xManner",
    "honor911","berlandId","Theleoriven0","SohanBTC","SamDegenX","AnamulHoss2002","riaz_btc",
    "RubaetRSR","PowerArko","stave_aibot","0xstormx","BitGoldKnight","Hjx_Rifat","Xerexx4",
    "Sojibcryptoweb3"
  ].map(h => h.toLowerCase());
  const allMembers = [...new Set([...initial, ...added])];
  function parse(raw) {
    const found = new Set(), invalid = [];
    for (const token of raw.trim().split(/[\s,，;；、]+/).filter(Boolean)) {
      const match = token.match(/^(?:@|https?:\/\/(?:www\.)?(?:x|twitter)\.com\/)?([A-Za-z0-9_]{1,15})\/?$/i);
      const name = match?.[1].toLowerCase();
      if (!name || /^(home|search|i|intent|explore|settings|messages|notifications|compose|login|share|privacy)$/.test(name)) invalid.push(token);
      else found.add(name);
    }
    return {handles:[...found],invalid};
  }

  // Seed once per browser profile. On upgrade from the 21-handle roster, fold in
  // the added accounts exactly once (seedKey); never re-add a manually removed member.
  const edit = change => navigator.locks.request(key, async () => {
    const store = await chrome.storage.local.get([key, seedKey]);
    const saved = store[key];
    if (saved !== undefined && !Array.isArray(saved)) throw Error('本机名单格式异常，已保留原数据');
    const before = saved ?? allMembers;
    let after = change ? change(before) : before;
    const delta = after.length - before.length;
    if (saved === undefined) after = allMembers;
    else if (store[seedKey] !== 2) after = [...new Set([...after, ...added])];
    if (saved === undefined || change || store[seedKey] !== 2) {
      await chrome.storage.local.set({[key]:after,[seedKey]:2});
    }
    return {after,delta};
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {parse,initial,added,allMembers,edit};
    return;
  }
  if (typeof document === 'undefined') {
    edit().catch(error => console.warn('TapeOut 名单初始化失败',error));
    return;
  }
  const el = id => document.getElementById(id);
  const status = message => {el('status').textContent = message;};
  let roster = [];
  function render(handles) {
    roster = handles;
    el('total').textContent = handles.length+' 位';
    const query = el('filter').value.trim().replace(/^@/,'').toLowerCase();
    const cards = handles.filter(h=>h.includes(query)).sort().map(handle => {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.href = 'https://x.com/'+encodeURIComponent(handle);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '@'+handle;
      const remove = document.createElement('button');
      remove.textContent = '移除';
      remove.setAttribute('aria-label','移除 @'+handle);
      remove.onclick = async () => {
        try {
          const {after} = await edit(list => list.filter(h=>h!==handle));
          render(after);
          status('已移除 @'+handle);
        } catch(e) {status(e.message);}
      };
      row.append(link,remove);
      return row;
    });
    el('list').replaceChildren(...cards);
    el('empty').hidden = cards.length>0;
  }
  el('filter').oninput = () => render(roster);
  el('file').onchange = async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size>512000) throw Error('请选择小于 500 KB 的纯文本名单');
      el('handles').value = await file.text();
      status('已读入文件，确认内容后点击合并导入。');
    } catch(e) {status(e.message);}
    event.target.value = '';
  };
  el('seed').onclick = () => {el('handles').value = allMembers.map(h=>'@'+h).join('\n');status('已填入完整名单，点击合并导入后生效。');};
  el('merge').onclick = async () => {
    const {handles,invalid} = parse(el('handles').value);
    if (invalid.length) return status('未导入，请检查 '+invalid.slice(0,4).join('、'));
    if (!handles.length) return status('请先输入 X 账号。');
    try {
      const {after,delta} = await edit(list=>[...new Set([...list,...handles])]);
      render(after);
      status('新增 '+delta+' 位，已在名单中 '+(handles.length-delta)+' 位。');
      el('handles').value = '';
    } catch(e) {status(e.message);}
  };
  chrome.storage.onChanged.addListener((changes,area)=>{
    if (area==='local' && changes[key]) render(changes[key].newValue||[]);
  });
  edit().then(({after})=>render(after)).catch(e=>status(e.message));
})();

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
  const Tags = globalThis.TapeMemberTags;
  const tagKey = Tags ? Tags.KEY : 'tpMemberTagsV1';
  let roster = [];
  let storedTags = {};
  let catFilter = 'all';
  let editing = null;

  function tagOf(handle) {
    return Tags ? Tags.meta(handle, storedTags[handle])
      : {handle, category:'member', label:'成员', full:'社区成员', color:'#9aa4b2', hint:'', keywords:[], keywordColors:[], auto:true};
  }
  function initials(handle) {
    return (handle.replace(/[^a-z0-9]/gi, '').slice(0, 2) || '?').toUpperCase();
  }
  function renderCats(all) {
    const box = el('cats');
    if (!box || !Tags) return;
    const counts = new Map();
    all.forEach(h => { const id = tagOf(h).category; counts.set(id, (counts.get(id) || 0) + 1); });
    const items = [['all', '全部', all.length]].concat(
      Tags.CATEGORIES.filter(c => counts.get(c.id)).map(c => [c.id, c.full, counts.get(c.id)]));
    box.replaceChildren(...items.map(([id, label, count]) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'cat-chip' + (catFilter === id ? ' is-on' : '');
      chip.dataset.cat = id;
      chip.setAttribute('aria-pressed', catFilter === id ? 'true' : 'false');
      chip.textContent = label + ' ' + count;
      chip.onclick = () => {catFilter = id; render(roster);};
      return chip;
    }));
  }
  function openEditor(handle, card) {
    if (!Tags) return;
    const t = tagOf(handle);
    const form = document.createElement('form');
    form.className = 'tag-editor';
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', '类别 @' + handle);
    Tags.CATEGORIES.forEach(c => {
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.full;
      if (c.id === t.category) opt.selected = true;
      sel.append(opt);
    });
    const input = document.createElement('input');
    input.type = 'text';
    input.value = t.keywords.join(' ');
    input.placeholder = '关键词，用空格或逗号分隔';
    input.setAttribute('aria-label', '关键词 @' + handle);
    const save = document.createElement('button');
    save.type = 'submit'; save.textContent = '保存标注';
    const reset = document.createElement('button');
    reset.type = 'button'; reset.textContent = '恢复自动';
    reset.onclick = async () => {
      try {
        storedTags = await Tags.edit(handle, null);
        editing = null;
        render(roster);
        status('已恢复自动分类 @' + handle);
      } catch (e) {status(e.message);}
    };
    const cancel = document.createElement('button');
    cancel.type = 'button'; cancel.textContent = '取消';
    cancel.onclick = () => {editing = null; render(roster);};
    form.onsubmit = async event => {
      event.preventDefault();
      try {
        storedTags = await Tags.edit(handle, {category: sel.value, keywords: input.value});
        editing = null;
        render(roster);
        status('已保存标注 @' + handle);
      } catch (e) {status(e.message);}
    };
    form.append(sel, input, save, reset, cancel);
    card.append(form);
    input.focus();
  }
  function render(handles) {
    roster = handles;
    el('total').textContent = handles.length + ' 位';
    renderCats(handles);
    const query = el('filter').value.trim().replace(/^@/, '').toLowerCase();
    const cards = handles.filter(handle => {
      const t = tagOf(handle);
      if (catFilter !== 'all' && t.category !== catFilter) return false;
      if (!query) return true;
      return handle.includes(query) || t.full.toLowerCase().includes(query) ||
        t.label.toLowerCase().includes(query) || t.keywords.some(k => k.toLowerCase().includes(query));
    }).sort().map(handle => {
      const t = tagOf(handle);
      const row = document.createElement('li');
      row.className = 'member-card';
      row.dataset.cat = t.category;
      row.style.setProperty('--cat', t.color);
      const link = document.createElement('a');
      link.className = 'm-link';
      link.href = 'https://x.com/' + encodeURIComponent(handle);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = '@' + handle;
      const avatar = document.createElement('span');
      avatar.className = 'm-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = initials(handle);
      const marks = document.createElement('div');
      marks.className = 'm-marks';
      const cat = document.createElement('span');
      cat.className = 'm-cat';
      cat.title = t.hint || t.full;
      cat.textContent = t.full;
      const kws = document.createElement('span');
      kws.className = 'm-kws';
      if (t.keywords.length) {
        t.keywords.forEach((k, i) => {
          const kk = document.createElement('span');
          kk.className = 'm-kw';
          kk.textContent = '#' + k;
          // 1.5.82：每个关键词用各自的配色，和 X 页面上的关键词胶囊一致
          const c = t.keywordColors && t.keywordColors[i];
          if (c) kk.style.setProperty('--tp-kw', c);
          kws.append(kk);
        });
      } else {
        const kk = document.createElement('span');
        kk.className = 'm-kw is-empty';
        kk.textContent = '未标注关键词';
        kws.append(kk);
      }
      marks.append(cat, kws);
      const actions = document.createElement('div');
      actions.className = 'm-actions';
      if (Tags) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.textContent = '改标注';
        editBtn.setAttribute('aria-label', '改标注 @' + handle);
        editBtn.onclick = () => {editing = handle; render(roster);};
        actions.append(editBtn);
      }
      const remove = document.createElement('button');
      remove.textContent = '移除';
      remove.setAttribute('aria-label', '移除 @' + handle);
      remove.onclick = async () => {
        try {
          const {after} = await edit(list => list.filter(h => h !== handle));
          render(after);
          status('已移除 @' + handle);
        } catch (e) {status(e.message);}
      };
      actions.append(remove);
      row.append(avatar, link, marks, actions);
      if (editing === handle) openEditor(handle, row);
      return row;
    });
    el('list').replaceChildren(...cards);
    el('empty').hidden = cards.length > 0;
  }
  if (Tags) {
    chrome.storage.local.get(tagKey).then(store => {
      storedTags = store[tagKey] || {};
      render(roster);
    }).catch(() => {});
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
    if (area!=='local') return;
    if (changes[key]) render(changes[key].newValue||[]);
    if (changes[tagKey]) {storedTags = changes[tagKey].newValue||{}; render(roster);}
  });
  edit().then(({after})=>render(after)).catch(e=>status(e.message));
})();

// ---------- Toast ----------
let toastTimer = null;
function showToast(msg, ms = 3000) {
  let t = document.getElementById('wbx-toast');
  if (!t) { t = document.createElement('div'); t.id = 'wbx-toast'; document.body.appendChild(t); }
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { if (t) t.style.display = 'none'; }, ms);
}

/* 1.4.2 文案精简：长报错只给一句结论，完整诊断收进简洁弹窗。 */
function briefError(raw) {
  const s = String(raw || '');
  if (/401|403|认证|authenticate/i.test(s)) return 'X 会话认证失败，请刷新 X 页面';
  if (/没响应|Receiving end|Could not establish|没有响应|连接/i.test(s)) return '后台连接失败，已自动重连，请再点一次';
  if (/没解析|没读到|解析不出|没返回/i.test(s)) return 'AI 没返回可用候选';
  if (/超时|timeout/i.test(s)) return '生成超时，请重试';
  if (/ct0|登录|会话已失效/i.test(s)) return '请先登录 X 并刷新页面';
  if (/429|限流/i.test(s)) return '触发限流，稍后再试';
  return 'AI 生成失败';
}

function showNotice(title, short, detail) {
  const old = document.getElementById('wbx-notice');
  if (old && old.remove) old.remove();
  const box = document.createElement('div');
  box.id = 'wbx-notice';
  const h = document.createElement('div');
  h.className = 'wbx-n-title';
  h.textContent = title || '提示';
  const m = document.createElement('div');
  m.className = 'wbx-n-msg';
  m.textContent = short || '';
  const d = document.createElement('div');
  d.className = 'wbx-n-detail';
  d.textContent = detail || short || '';
  box.appendChild(h);
  box.appendChild(m);
  box.appendChild(d);
  const actions = document.createElement('div');
  actions.className = 'wbx-n-actions';
  const more = document.createElement('button');
  more.type = 'button';
  more.textContent = '详情';
  more.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    d.classList.toggle('open');
    more.textContent = d.classList.contains('open') ? '收起' : '详情';
  });
  const ok = document.createElement('button');
  ok.type = 'button';
  ok.className = 'primary';
  ok.textContent = '知道了';
  ok.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (box.remove) box.remove();
  });
  actions.appendChild(more);
  actions.appendChild(ok);
  box.appendChild(actions);
  document.body.appendChild(box);
}

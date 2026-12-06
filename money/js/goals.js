// Цели накоплений, долги («кто кому должен») и деление счёта с друзьями.
import { S, save, uid, acc, fmt, today, balance, addOp, dateLabel, parseIso, accCur } from './store.js';
import { esc, sheet, pick, prompt2, confirmBox, toast } from './ui.js';

const st = { tab: 'goals' };
const n = (v) => parseFloat(String(v || '').replace(/\s/g, '').replace(',', '.')) || 0;

export function goalSaved(g) { return g.account && acc(g.account) ? Math.max(0, balance(g.account)) : g.saved || 0; }
export function debtLeft(d) { return Math.max(0, d.amount - (d.paid || []).reduce((s, p) => s + p.amount, 0)); }

function monthsLeft(deadline) {
  if (!deadline) return null;
  const now = new Date(), d = parseIso(deadline);
  return Math.max(1, (d.getFullYear() - now.getFullYear()) * 12 + d.getMonth() - now.getMonth() + (d.getDate() >= now.getDate() ? 0 : -1) + 1);
}

// ---------- цели ----------
function editGoal(g, done) {
  const isNew = !g;
  const d = g ? { ...g } : { name: '', icon: '🎯', target: '', saved: 0, deadline: '', account: '' };
  const icons = ['🎯', '🏖️', '🚗', '🏠', '💍', '🎓', '💻', '📱', '🛡️', '🕋', '👶', '🎁'];
  const s = sheet({ title: isNew ? 'Новая цель' : 'Цель', full: true });
  const render = () => {
    s.body.innerHTML = `<div class="pad">
      <label class="lbl-top">На что копим</label><input class="input" data-f="name" value="${esc(d.name)}" placeholder="Отпуск, машина, подушка безопасности">
      <label class="lbl-top">Сколько нужно</label><input class="input" data-f="target" inputmode="decimal" value="${d.target || ''}" placeholder="500 000">
      <label class="lbl-top">К какому сроку (необязательно)</label><input class="input" type="date" data-f="deadline" value="${d.deadline || ''}">
      <label class="lbl-top">Где лежат деньги</label>
      <button class="field-row" data-act="acc"><span class="val">${d.account && acc(d.account) ? `${acc(d.account).icon} ${esc(acc(d.account).name)} — прогресс = баланс счёта` : 'Отдельно — пополняю вручную'}</span><span class="chev">›</span></button>
      ${!d.account ? `<label class="lbl-top">Уже накоплено</label><input class="input" data-f="saved" inputmode="decimal" value="${d.saved || ''}" placeholder="0">` : ''}
      <label class="lbl-top">Иконка</label>
      <div class="icon-grid">${icons.map((i) => `<button class="ig ${d.icon === i ? 'on' : ''}" data-icon="${i}">${i}</button>`).join('')}</div>
      <button class="btn primary wide mt" data-act="save">Сохранить</button>
      ${!isNew ? '<button class="btn danger-ghost wide mt" data-act="del">Удалить цель</button>' : ''}
    </div>`;
  };
  s.body.addEventListener('input', (e) => { const f = e.target.dataset.f; if (f) d[f] = e.target.value; });
  s.body.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.icon) { d.icon = t.dataset.icon; render(); }
    else if (t.dataset.act === 'acc') {
      const v = await pick('Где лежат деньги', [{ value: '', label: 'Отдельно — пополняю вручную', icon: '✍️' }, ...S.accounts.map((a) => ({ value: a.id, label: a.name, icon: a.icon, color: a.color, sub: fmt(balance(a.id), a.currency) }))], d.account);
      if (v !== undefined) { d.account = v; render(); }
    } else if (t.dataset.act === 'save') {
      if (!d.name.trim() || !n(d.target)) { toast('Укажите название и сумму'); return; }
      const obj = { name: d.name.trim(), icon: d.icon, target: n(d.target), saved: n(d.saved), deadline: d.deadline || '', account: d.account || '' };
      if (isNew) S.goals.push({ id: uid(), created: today(), ...obj }); else Object.assign(g, obj);
      save(); s.close(); done();
    } else if (t.dataset.act === 'del' && await confirmBox('Удалить цель?')) { S.goals = S.goals.filter((x) => x !== g); save(); s.close(); done(); }
  });
  render();
}

function goalCard(g) {
  const saved = goalSaved(g);
  const p = Math.min(100, (saved / g.target) * 100);
  const left = Math.max(0, g.target - saved);
  const m = monthsLeft(g.deadline);
  return `<div class="goal-card">
    <button class="goal-main" data-goal="${g.id}">
      <span class="ic plain big-ic">${g.icon}</span>
      <span class="grow"><b>${esc(g.name)}</b><small class="muted">${fmt(saved)} из ${fmt(g.target)}${g.deadline ? ` · до ${dateLabel(g.deadline, false)}` : ''}</small>
        <span class="bar thick"><i style="width:${p}%;background:${p >= 100 ? 'var(--green)' : 'var(--accent)'}"></i></span>
        <small>${p >= 100 ? '🎉 Цель достигнута!' : m ? `Откладывайте <b>${fmt(Math.ceil(left / m))}</b> в месяц · осталось ${fmt(left)}` : `Осталось ${fmt(left)}`}</small>
      </span>
    </button>
    ${!g.account && p < 100 ? `<button class="chip on" data-topup="${g.id}">＋ Отложить</button>` : ''}
  </div>`;
}

// ---------- долги ----------
function editDebt(dbt, done, preset = {}) {
  const isNew = !dbt;
  const d = dbt ? { ...dbt } : { person: '', dir: 'they', amount: '', due: '', note: '', withOp: true, account: S.settings.defaultAccount, ...preset };
  const s = sheet({ title: isNew ? 'Новый долг' : 'Долг', full: true });
  const render = () => {
    s.body.innerHTML = `<div class="pad">
      <div class="seg type-seg">${[['they', 'Мне должны'], ['me', 'Я должен']].map(([v, l]) => `<button class="${d.dir === v ? `on ${v === 'they' ? 't-inc' : 't-exp'}` : ''}" data-dir="${v}">${l}</button>`).join('')}</div>
      <label class="lbl-top">Кто</label><input class="input" data-f="person" value="${esc(d.person)}" placeholder="Имя">
      <label class="lbl-top">Сумма</label><input class="input" data-f="amount" inputmode="decimal" value="${d.amount || ''}" placeholder="10 000">
      <label class="lbl-top">Вернуть до (необязательно)</label><input class="input" type="date" data-f="due" value="${d.due || ''}">
      <label class="lbl-top">За что</label><input class="input" data-f="note" value="${esc(d.note || '')}" placeholder="Например: ужин в кафе">
      ${isNew && !preset.fromOp ? `<label class="field-row mt"><span class="lbl">${d.dir === 'they' ? 'Я дал деньги со счёта — записать расход' : 'Мне дали деньги на счёт — записать доход'}</span><input type="checkbox" class="switch" data-f="withOp" ${d.withOp ? 'checked' : ''}></label>
        ${d.withOp ? `<button class="field-row" data-act="acc"><span class="lbl">Счёт</span><span class="val">${esc(acc(d.account)?.name || '')}</span><span class="chev">›</span></button>` : ''}` : ''}
      <button class="btn primary wide mt" data-act="save">Сохранить</button>
      ${!isNew ? '<button class="btn danger-ghost wide mt" data-act="del">Удалить</button>' : ''}
    </div>`;
  };
  s.body.addEventListener('input', (e) => { const f = e.target.dataset.f; if (f && e.target.type !== 'checkbox') d[f] = e.target.value; });
  s.body.addEventListener('change', (e) => { if (e.target.dataset.f === 'withOp') { d.withOp = e.target.checked; render(); } });
  s.body.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.dir) { d.dir = t.dataset.dir; render(); }
    else if (t.dataset.act === 'acc') { const v = await pick('Счёт', S.accounts.map((a) => ({ value: a.id, label: a.name, icon: a.icon, color: a.color })), d.account); if (v) { d.account = v; render(); } }
    else if (t.dataset.act === 'save') {
      if (!d.person.trim() || !n(d.amount)) { toast('Укажите имя и сумму'); return; }
      const obj = { person: d.person.trim(), dir: d.dir, amount: n(d.amount), due: d.due || '', note: d.note || '' };
      if (isNew) {
        S.debts.push({ id: uid(), created: today(), paid: [], opId: preset.fromOp || null, ...obj });
        if (d.withOp && !preset.fromOp) addOp({ type: d.dir === 'they' ? 'exp' : 'inc', amount: obj.amount, account: d.account, category: d.dir === 'they' ? 'transfers' : 'from_people', date: today(), note: `${d.dir === 'they' ? 'В долг' : 'Взял в долг у'} ${obj.person}`, source: 'debt' });
      } else Object.assign(dbt, obj);
      save(); s.close(); done();
    } else if (t.dataset.act === 'del' && await confirmBox('Удалить долг?')) { S.debts = S.debts.filter((x) => x !== dbt); save(); s.close(); done(); }
  });
  render();
}

async function payDebt(dbt, done) {
  const left = debtLeft(dbt);
  const v = await prompt2(dbt.dir === 'they' ? `Сколько вернул(а) ${dbt.person}?` : `Сколько вы отдали ${dbt.person}?`, String(left));
  if (!v) return;
  const amount = Math.min(left, n(v));
  if (!amount) return;
  const account = await pick('На какой счёт', [{ value: '', label: 'Не записывать операцию', icon: '—' }, ...S.accounts.map((a) => ({ value: a.id, label: a.name, icon: a.icon, color: a.color }))], S.settings.defaultAccount);
  if (account === undefined) return;
  dbt.paid.push({ date: today(), amount });
  if (account) addOp({ type: dbt.dir === 'they' ? 'inc' : 'exp', amount, account, category: dbt.dir === 'they' ? 'from_people' : 'transfers', date: today(), note: `${dbt.dir === 'they' ? 'Вернул долг' : 'Вернул долг'} ${dbt.person}`, source: 'debt' });
  save();
  toast(debtLeft(dbt) <= 0 ? '🎉 Долг закрыт' : `Осталось ${fmt(debtLeft(dbt))}`);
  done();
}

function debtRow(d) {
  const left = debtLeft(d);
  const overdue = d.due && d.due < today() && left > 0;
  return `<div class="list-item ${left <= 0 ? 'closed' : ''}">
    <button class="grow row gap" data-debt="${d.id}" style="text-align:left">
      <span class="ic plain">${d.dir === 'they' ? '🫴' : '🤲'}</span>
      <span class="grow" style="display:flex;flex-direction:column"><b>${esc(d.person)}</b><small class="${overdue ? 'neg' : 'muted'}">${esc(d.note || '')}${d.due ? ` · до ${dateLabel(d.due, false)}${overdue ? ' — просрочен' : ''}` : ''}${d.paid?.length ? ` · вернули ${fmt(d.amount - left)}` : ''}</small></span>
    </button>
    <b class="${d.dir === 'they' ? 'pos' : 'neg'}">${left <= 0 ? '✓' : fmt(left)}</b>
    ${left > 0 ? `<button class="chip" data-pay="${d.id}">${d.dir === 'they' ? 'Вернули' : 'Отдал'}</button>` : ''}
  </div>`;
}

export function renderGoals(root, nav) {
  const rerender = () => renderGoals(root, nav);
  const they = S.debts.filter((d) => d.dir === 'they'), me = S.debts.filter((d) => d.dir === 'me');
  const sum = (l) => l.reduce((s, d) => s + debtLeft(d), 0);
  root.innerHTML = `
    <header class="page-head"><button class="icon-btn" data-back>‹</button><h1>Цели и долги</h1></header>
    <div class="seg tab-seg">${[['goals', 'Цели'], ['debts', 'Долги']].map(([v, l]) => `<button class="${st.tab === v ? 'on' : ''}" data-tab="${v}">${l}</button>`).join('')}</div>
    ${st.tab === 'goals' ? `
      <div class="goal-list">${S.goals.length ? S.goals.map(goalCard).join('') : '<div class="empty">Копите на отпуск, машину или подушку безопасности?<br><small>Монета посчитает, сколько откладывать в месяц.</small></div>'}</div>
      <button class="btn primary wide mt" data-act="addgoal">＋ Новая цель</button>` : `
      <div class="tiles mt"><div class="tile"><small>Мне должны</small><b class="pos">${fmt(sum(they))}</b></div><div class="tile"><small>Я должен</small><b class="neg">${fmt(sum(me))}</b></div></div>
      ${they.length ? `<div class="sec-title">Мне должны</div><div class="list">${they.sort((a, b) => debtLeft(b) - debtLeft(a)).map(debtRow).join('')}</div>` : ''}
      ${me.length ? `<div class="sec-title">Я должен</div><div class="list">${me.sort((a, b) => debtLeft(b) - debtLeft(a)).map(debtRow).join('')}</div>` : ''}
      ${!S.debts.length ? '<div class="empty">Долгов нет 👌<br><small>Совет: счёт из кафе можно разделить с друзьями — кнопка «👥 Разделить» в операции.</small></div>' : ''}
      <button class="btn primary wide mt" data-act="adddebt">＋ Новый долг</button>`}`;
  root.onclick = async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.hasAttribute('data-back')) nav('more');
    else if (t.dataset.tab) { st.tab = t.dataset.tab; rerender(); }
    else if (t.dataset.act === 'addgoal') editGoal(null, rerender);
    else if (t.dataset.goal) editGoal(S.goals.find((g) => g.id === t.dataset.goal), rerender);
    else if (t.dataset.topup) {
      const g = S.goals.find((x) => x.id === t.dataset.topup);
      const v = await prompt2(`Отложить на «${g.name}»`, '', { placeholder: 'сумма' });
      if (v && n(v)) { g.saved = (g.saved || 0) + n(v); save(); toast(`Накоплено ${fmt(g.saved)} из ${fmt(g.target)}`); rerender(); }
    } else if (t.dataset.act === 'adddebt') editDebt(null, rerender);
    else if (t.dataset.debt) editDebt(S.debts.find((d) => d.id === t.dataset.debt), rerender);
    else if (t.dataset.pay) payDebt(S.debts.find((d) => d.id === t.dataset.pay), rerender);
  };
}

// ---------- разделить счёт ----------
export function splitBill(op, done) {
  const cur = accCur(op.account);
  const people = [];
  let includeMe = true;
  let custom = {};
  const s = sheet({ title: 'Разделить счёт', full: true });
  const shares = () => {
    const fixed = Object.values(custom).reduce((a, b) => a + b, 0);
    const flexible = people.filter((p) => custom[p] == null).length + (includeMe && custom.__me == null ? 1 : 0);
    const each = flexible ? Math.max(0, op.amount - fixed) / flexible : 0;
    const res = people.map((p) => ({ p, v: custom[p] ?? each }));
    return { res, me: includeMe ? custom.__me ?? each : 0 };
  };
  const render = () => {
    const { res, me } = shares();
    s.body.innerHTML = `<div class="pad">
      <p class="muted center">${esc(op.note || 'Счёт')} · <b>${fmt(op.amount, cur)}</b></p>
      ${op.items?.length ? `<p class="small muted center">Позиции: ${esc(op.items.map((i) => i.name).join(', '))}</p>` : ''}
      <div class="row gap"><input class="input grow person-in" placeholder="Имя друга"><button class="btn ghost" data-act="addp">＋</button></div>
      <label class="field-row mt"><span class="lbl">Я тоже участвую</span><input type="checkbox" class="switch me-sw" ${includeMe ? 'checked' : ''}></label>
      <div class="list mt">
        ${includeMe ? `<div class="list-item"><span class="ic plain">🙂</span><span class="grow"><b>Я</b></span><input class="input slim amt-in" data-share="__me" inputmode="decimal" value="${Math.round(me * 100) / 100}"></div>` : ''}
        ${res.map(({ p, v }) => `<div class="list-item"><span class="ic plain">👤</span><span class="grow"><b>${esc(p)}</b><small class="muted">будет должен(на) мне</small></span><input class="input slim amt-in" data-share="${esc(p)}" inputmode="decimal" value="${Math.round(v * 100) / 100}"><button class="icon-btn" data-rm="${esc(p)}">✕</button></div>`).join('')}
      </div>
      ${people.length ? `<button class="btn ghost wide mt" data-act="equal">Поровну</button><button class="btn primary wide mt" data-act="save">Записать долги · ${people.length}</button>` : '<p class="muted small center mt">Добавьте друзей, с кем делите счёт. Суммы можно поправить — остальное поделится поровну.</p>'}
    </div>`;
  };
  s.body.addEventListener('change', (e) => {
    if (e.target.classList.contains('me-sw')) { includeMe = e.target.checked; delete custom.__me; render(); }
    if (e.target.dataset.share != null) { custom[e.target.dataset.share] = n(e.target.value); render(); }
  });
  s.body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('person-in')) s.body.querySelector('[data-act=addp]').click(); });
  s.body.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.act === 'addp') { const v = s.body.querySelector('.person-in').value.trim(); if (v && !people.includes(v)) { people.push(v); render(); s.body.querySelector('.person-in').focus(); } }
    else if (t.dataset.rm) { people.splice(people.indexOf(t.dataset.rm), 1); delete custom[t.dataset.rm]; render(); }
    else if (t.dataset.act === 'equal') { custom = {}; render(); }
    else if (t.dataset.act === 'save') {
      const { res } = shares();
      for (const { p, v } of res) if (v > 0) S.debts.push({ id: uid(), created: today(), paid: [], person: p, dir: 'they', amount: Math.round(v * 100) / 100, due: '', note: op.note || 'Общий счёт', opId: op.id });
      save(); s.close(); toast(`Записано: ${res.length} долг(а). Смотрите «Цели и долги»`); done && done();
    }
  });
  render();
}

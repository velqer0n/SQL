// Счета: карты, наличные, накопления. Переводы между ними.
import { S, save, uid, acc, balance, totalBalance, fmt, toBase } from './store.js';
import { ACCOUNT_ICONS, COLORS, CURRENCIES } from './defaults.js';
import { esc, sheet, pick, confirmBox, toast } from './ui.js';
import { openEditor } from './add.js';

export function editAccount(a, onDone) {
  const isNew = !a;
  const d = a ? { ...a, kw: (a.kw || []).join(', ') } : { name: '', icon: '💳', color: COLORS[12], currency: S.settings.currency, start: 0, excluded: false, kw: '', mask: '' };
  const s = sheet({ title: isNew ? 'Новый счёт' : 'Счёт', full: true });
  const render = () => {
    s.body.innerHTML = `
      <div class="pad">
        <label class="lbl-top">Название</label>
        <input class="input" data-f="name" value="${esc(d.name)}" placeholder="Kaspi Gold, Наличные, Депозит">
        <label class="lbl-top">${isNew ? 'Текущий баланс' : 'Начальный баланс'}</label>
        <input class="input" data-f="start" inputmode="decimal" value="${isNew ? '' : d.start}" placeholder="0">
        ${!isNew ? `<small class="muted">Сейчас на счёте: ${fmt(balance(a.id), a.currency)}. Чтобы поправить баланс, измените начальный.</small>` : ''}
        <label class="lbl-top">Валюта</label>
        <button class="field-row" data-act="cur"><span class="val">${d.currency} · ${CURRENCIES[d.currency]?.name || ''}</span><span class="chev">›</span></button>
        <label class="lbl-top">Иконка</label>
        <div class="icon-grid">${ACCOUNT_ICONS.map((i) => `<button class="ig ${d.icon === i ? 'on' : ''}" data-icon="${i}">${i}</button>`).join('')}</div>
        <label class="lbl-top">Цвет</label>
        <div class="color-grid">${COLORS.map((c) => `<button class="cg ${d.color === c ? 'on' : ''}" data-color="${c}" style="background:${c}"></button>`).join('')}</div>
        <label class="lbl-top">Слова для уведомлений банка</label>
        <input class="input" data-f="kw" value="${esc(d.kw)}" placeholder="kaspi, каспи, gold">
        <label class="lbl-top">Последние цифры карты</label>
        <input class="input" data-f="mask" value="${esc(d.mask || '')}" inputmode="numeric" placeholder="например 1234">
        <small class="muted">По этим словам и цифрам операции из уведомлений сами попадают на этот счёт.</small>
        <label class="field-row mt"><span class="lbl">Не учитывать в общем балансе</span><input type="checkbox" class="switch" data-f="excluded" ${d.excluded ? 'checked' : ''}></label>
        <label class="field-row"><span class="lbl">Счёт по умолчанию</span><input type="checkbox" class="switch" data-f="isDefault" ${!isNew && S.settings.defaultAccount === a.id ? 'checked' : ''}></label>
        <button class="btn primary wide mt" data-act="save">Сохранить</button>
        ${!isNew ? '<button class="btn danger-ghost wide mt" data-act="del">Удалить счёт</button>' : ''}
      </div>`;
  };
  s.body.addEventListener('input', (e) => { const f = e.target.dataset.f; if (f && e.target.type !== 'checkbox') d[f] = e.target.value; });
  s.body.addEventListener('change', (e) => { const f = e.target.dataset.f; if (f && e.target.type === 'checkbox') d[f] = e.target.checked; });
  s.body.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.icon) { d.icon = t.dataset.icon; render(); }
    else if (t.dataset.color) { d.color = t.dataset.color; render(); }
    else if (t.dataset.act === 'cur') {
      const v = await pick('Валюта', Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} · ${c.name}`, icon: c.sym.length < 3 ? c.sym : '¤' })), d.currency);
      if (v) { d.currency = v; render(); }
    } else if (t.dataset.act === 'save') {
      if (!d.name.trim()) { toast('Введите название'); return; }
      const obj = { name: d.name.trim(), icon: d.icon, color: d.color, currency: d.currency, start: parseFloat(String(d.start).replace(/\s/g, '').replace(',', '.')) || 0, excluded: !!d.excluded, kw: d.kw.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean), mask: (d.mask || '').trim() };
      let id;
      if (isNew) { id = uid(); S.accounts.push({ id, ...obj }); } else { Object.assign(a, obj); id = a.id; }
      if (d.isDefault) S.settings.defaultAccount = id;
      save(); s.close(); onDone && onDone();
    } else if (t.dataset.act === 'del') {
      const used = S.ops.some((o) => o.account === a.id || o.toAccount === a.id);
      if (await confirmBox(used ? 'У счёта есть операции — они тоже удалятся. Удалить?' : 'Удалить счёт?')) {
        S.ops = S.ops.filter((o) => o.account !== a.id && o.toAccount !== a.id);
        S.accounts = S.accounts.filter((x) => x !== a);
        if (S.settings.accountFilter === a.id) S.settings.accountFilter = 'all';
        if (S.settings.defaultAccount === a.id) S.settings.defaultAccount = S.accounts[0]?.id;
        save(); s.close(); onDone && onDone();
      }
    }
  });
  render();
}

export function renderAccounts(root) {
  const rerender = () => renderAccounts(root);
  const groups = {};
  for (const a of S.accounts) (groups[a.currency] ||= []).push(a);
  root.innerHTML = `
    <header class="page-head"><h1>Счета</h1></header>
    <div class="hero small">
      <small class="muted">Итого</small>
      <div class="hero-bal">${fmt(totalBalance())}</div>
      ${Object.keys(groups).length > 1 ? `<small class="muted">${Object.entries(groups).map(([c, list]) => fmt(list.filter((a) => !a.excluded).reduce((s, a) => s + balance(a.id), 0), c)).join(' · ')}</small>` : ''}
    </div>
    <div class="row gap">
      <button class="btn ghost grow" data-act="transfer">⇄ Перевод</button>
      <button class="btn ghost grow" data-act="add">＋ Счёт</button>
    </div>
    <div class="acc-list">
      ${S.accounts.map((a) => {
        const b = balance(a.id);
        return `<button class="acc-card" data-acc="${a.id}" style="--c:${a.color}">
          <span class="ic" style="background:${a.color}">${a.icon}</span>
          <span class="grow"><b>${esc(a.name)}</b><small class="muted">${a.currency}${a.excluded ? ' · не в итоге' : ''}${S.settings.defaultAccount === a.id ? ' · по умолчанию' : ''}${a.currency !== S.settings.currency ? ` · ≈ ${fmt(toBase(b, a.currency))}` : ''}</small></span>
          <b class="${b < 0 ? 'neg' : ''}">${fmt(b, a.currency)}</b>
        </button>`;
      }).join('')}
    </div>`;
  root.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.acc) editAccount(acc(t.dataset.acc), rerender);
    else if (t.dataset.act === 'add') editAccount(null, rerender);
    else if (t.dataset.act === 'transfer') {
      if (S.accounts.length < 2) { toast('Нужно хотя бы два счёта'); return; }
      openEditor({ type: 'tr' }, { onSaved: rerender });
    }
  };
}

// Экран добавления / редактирования операции: калькулятор, категории, теги, дата, повтор.
import { S, save, acc, cat, catsOf, fmt, curSym, today, addDays, addOp, uid, learnRule, accCur, addPeriod, dateLabel } from './store.js';
import { calc } from './parse.js';
import { sheet, esc, pick, prompt2, confirmBox, toast, vibrate } from './ui.js';

const REPEAT = [['', 'Не повторять'], ['week', 'Каждую неделю'], ['month', 'Каждый месяц'], ['quarter', 'Каждый квартал'], ['year', 'Каждый год']];

function usageOrder(type) {
  const cnt = {};
  for (const o of S.ops) if (o.type === type) cnt[o.category] = (cnt[o.category] || 0) + 1;
  const top = (id) => { const c = cat(id); return c && c.parent ? c.parent : id; };
  const byTop = {};
  for (const [id, n] of Object.entries(cnt)) byTop[top(id)] = (byTop[top(id)] || 0) + n;
  return catsOf(type).sort((a, b) => (byTop[b.id] || 0) - (byTop[a.id] || 0) || (a.order ?? 0) - (b.order ?? 0));
}

// Частые операции: одинаковые название+категория+сумма, встречались 2+ раза
function favorites(type) {
  const m = new Map();
  for (const o of S.ops.slice(-400)) {
    if (o.type !== type || !o.category || o.items) continue;
    const k = `${(o.note || '').toLowerCase()}|${o.category}|${o.amount}`;
    const e = m.get(k) || { n: 0, o };
    e.n++; e.o = o; m.set(k, e);
  }
  return [...m.values()].filter((e) => e.n >= 2).sort((a, b) => b.n - a.n).slice(0, 6).map((e) => e.o);
}

export function openEditor(init = {}, { onSaved } = {}) {
  const editing = init.id ? S.ops.find((o) => o.id === init.id) : null;
  const d = {
    type: 'exp', expr: '', account: S.settings.defaultAccount && acc(S.settings.defaultAccount) ? S.settings.defaultAccount : S.accounts[0]?.id,
    toAccount: null, toExpr: '', category: null, date: today(), tags: [], note: '', memo: '', repeat: '', auto: true, items: null,
    ...(editing ? JSON.parse(JSON.stringify(editing)) : {}),
    ...(editing ? {} : init),
  };
  if (editing || init.amount) d.expr = String(d.amount ?? '').replace('.', ',');
  if (d.toAmount != null) d.toExpr = String(d.toAmount).replace('.', ',');
  if (S.settings.accountFilter !== 'all' && !editing && !init.account && acc(S.settings.accountFilter)) d.account = S.settings.accountFilter;
  if (d.type === 'tr' && !d.toAccount) d.toAccount = S.accounts.find((a) => a.id !== d.account)?.id;
  let showMoreCats = false;
  let catTouched = !!d.category;
  let keyTarget = 'expr';

  const s = sheet({ title: editing ? 'Редактирование' : 'Новая операция', full: true, cls: 'editor' });
  const body = s.body;

  function render() {
    const cats = usageOrder(d.type === 'inc' ? 'inc' : 'exp');
    const visible = showMoreCats ? cats : cats.slice(0, 11);
    const selTop = d.category ? (cat(d.category)?.parent || d.category) : null;
    const subs = selTop ? catsOf(d.type, selTop) : [];
    const a = acc(d.account);
    const ta = acc(d.toAccount);
    const cur = accCur(d.account);
    const needTo = d.type === 'tr' && ta && ta.currency !== cur;
    const recentTags = [...new Set([...S.ops.filter((o) => o.category === d.category).flatMap((o) => o.tags || []), ...S.tags])].slice(0, 14);
    const dateChips = [[today(), 'Сегодня'], [addDays(today(), -1), 'Вчера'], [addDays(today(), -2), 'Позавчера']];

    body.innerHTML = `
      <div class="seg type-seg">
        ${[['exp', 'Расход'], ['inc', 'Доход'], ['tr', 'Перевод']].map(([v, l]) => `<button class="${d.type === v ? 'on' : ''} t-${v}" data-type="${v}">${l}</button>`).join('')}
      </div>

      <div class="amount-box ${keyTarget === 'expr' ? 'focus' : ''}" data-key="expr">
        <div class="amount-expr t-${d.type}">${esc(d.expr || '0')}</div>
        <div class="amount-cur">${curSym(cur)}</div>
        ${/[+\-×÷−]/.test(d.expr) ? `<div class="amount-res">= ${fmt(calc(d.expr) || 0, cur)}</div>` : ''}
      </div>

      ${!editing && d.type !== 'tr' && !d.expr ? (() => { const fav = favorites(d.type); return fav.length ? `<div class="chips fav-chips">${fav.map((o, i) => `<button class="chip" data-fav="${i}">⚡ ${esc(o.note || cat(o.category)?.name || '')} · ${fmt(o.amount, accCur(o.account))}</button>`).join('')}</div>` : ''; })() : ''}
      <div class="quick-tools">
        <button class="chip" data-act="voice">🎤 Голосом</button>
        <button class="chip" data-act="receipt">📷 Чек</button>
        ${editing ? `${editing.type === 'exp' ? '<button class="chip" data-act="split">👥 Разделить</button>' : ''}<button class="chip" data-act="copy">⧉ Копия</button><button class="chip danger" data-act="del">🗑 Удалить</button>` : ''}
      </div>

      <div class="field-row" data-act="account">
        <span class="lbl">${d.type === 'tr' ? 'Со счёта' : 'Счёт'}</span>
        <span class="val">${a ? `${a.icon} ${esc(a.name)}` : 'Выберите'}</span><span class="chev">›</span>
      </div>
      ${d.type === 'tr' ? `
        <div class="field-row" data-act="toAccount">
          <span class="lbl">На счёт</span>
          <span class="val">${ta ? `${ta.icon} ${esc(ta.name)}` : 'Выберите'}</span><span class="chev">›</span>
        </div>
        ${needTo ? `<div class="amount-box small ${keyTarget === 'toExpr' ? 'focus' : ''}" data-key="toExpr"><span class="lbl">Зачислено</span><div class="amount-expr">${esc(d.toExpr || '0')}</div><div class="amount-cur">${curSym(ta.currency)}</div></div>` : ''}
      ` : `
        <div class="sec-title">Категория</div>
        <div class="cat-grid">
          ${visible.map((c) => `
            <button class="cat-cell ${selTop === c.id ? 'on' : ''}" data-cat="${c.id}">
              <span class="cat-ic" style="background:${c.color}">${c.icon}</span><span class="cat-nm">${esc(c.name)}</span>
            </button>`).join('')}
          ${cats.length > 11 ? `<button class="cat-cell" data-act="morecats"><span class="cat-ic more">${showMoreCats ? '−' : '⋯'}</span><span class="cat-nm">${showMoreCats ? 'Свернуть' : 'Ещё'}</span></button>` : ''}
        </div>
        ${subs.length ? `<div class="chips">${subs.map((c) => `<button class="chip ${d.category === c.id ? 'on' : ''}" data-cat="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div>` : ''}
      `}

      <div class="sec-title">Дата</div>
      <div class="chips">
        ${dateChips.map(([v, l]) => `<button class="chip ${d.date === v ? 'on' : ''}" data-date="${v}">${l}</button>`).join('')}
        <label class="chip ${dateChips.some(([v]) => v === d.date) ? '' : 'on'}">📅 ${dateChips.some(([v]) => v === d.date) ? 'Другая' : dateLabel(d.date, false)}<input type="date" class="hidden-date" value="${d.date}"></label>
      </div>

      ${d.type !== 'tr' ? `
      <div class="sec-title">Теги</div>
      <div class="chips">
        ${[...new Set([...d.tags, ...recentTags])].map((t) => `<button class="chip ${d.tags.includes(t) ? 'on' : ''}" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}
        <button class="chip ghost" data-act="newtag">+ тег</button>
      </div>` : ''}

      <div class="sec-title">Комментарий</div>
      <input class="input note-input" placeholder="Например: Magnum, обед с коллегами" value="${esc(d.note)}">
      <textarea class="input memo-input mt" rows="${d.memo ? Math.min(8, d.memo.split('\n').length + 1) : 2}" placeholder="Подробности: что купили, для кого…">${esc(d.memo || '')}</textarea>

      ${d.items && d.items.length ? `
        <div class="sec-title">Позиции чека · ${d.items.length}</div>
        <div class="mini-items">${d.items.map((i) => `<div class="mini-item"><span>${esc(i.name)}</span><span class="muted">${esc(cat(i.category)?.name || '')}</span><b>${fmt(i.amount, cur)}</b></div>`).join('')}</div>` : ''}

      ${!editing ? `
      <div class="sec-title">Повтор</div>
      <div class="field-row" data-act="repeat"><span class="lbl">Повторять</span><span class="val">${REPEAT.find((r) => r[0] === d.repeat)[1]}</span><span class="chev">›</span></div>
      ${d.repeat ? `<label class="field-row"><span class="lbl">Записывать автоматически</span><input type="checkbox" class="switch auto-sw" ${d.auto ? 'checked' : ''}></label>` : ''}` : ''}

      <div class="keypad-spacer"></div>
      <div class="keypad">
        ${['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', ',', '0', '⌫', '+'].map((k) => `<button class="key ${/[÷×−+]/.test(k) ? 'op' : ''}" data-k="${k}">${k}</button>`).join('')}
        <button class="key save-key" data-act="save">${editing ? 'Сохранить' : 'Добавить'}</button>
      </div>`;
  }

  function amountOf(expr) { const v = calc(expr); return isNaN(v) ? 0 : v; }

  function doSave() {
    const amount = amountOf(d.expr);
    if (!amount || amount <= 0) { toast('Введите сумму'); vibrate(40); return; }
    if (!d.account) { toast('Выберите счёт'); return; }
    if (d.type === 'tr' && (!d.toAccount || d.toAccount === d.account)) { toast('Выберите другой счёт для перевода'); return; }
    if (d.type !== 'tr' && !d.category) { toast('Выберите категорию'); vibrate(40); return; }
    const op = {
      type: d.type, amount, account: d.account, date: d.date, note: d.note.trim(), memo: (d.memo || '').trim(), tags: d.tags,
      category: d.type === 'tr' ? null : d.category,
    };
    if (d.type === 'tr') { op.toAccount = d.toAccount; const ta = acc(d.toAccount); op.toAmount = ta && ta.currency !== accCur(d.account) ? amountOf(d.toExpr) || amount : amount; }
    if (d.items) op.items = editing && editing.category !== op.category ? d.items.map((i) => ({ ...i, category: op.category })) : d.items;
    if (d.photo) op.photo = d.photo;
    if (editing) {
      if (editing.source === 'bank' && editing.category !== op.category && editing.note) learnRule(editing.note, op.category, op.type);
      Object.assign(editing, op);
      if (op.type === 'tr') delete editing.category; else { delete editing.toAccount; delete editing.toAmount; }
      for (const t of op.tags) if (!S.tags.includes(t)) S.tags.push(t);
    } else {
      const saved = addOp({ ...op, source: d.source || 'manual' });
      if (d.repeat) {
        const r = { id: uid(), every: d.repeat, next: addPeriod(d.date, d.repeat), auto: d.auto, op: { ...op } };
        saved.recurringId = r.id;
        S.recurring.push(r);
      }
    }
    save();
    vibrate(20);
    s.close();
    toast(editing ? 'Сохранено' : `Добавлено: ${fmt(amount, accCur(d.account))}`);
    onSaved && onSaved();
  }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('button, [data-act], [data-key]');
    if (!t) return;
    if (t.dataset.k) {
      const k = t.dataset.k;
      let v = d[keyTarget];
      if (k === '⌫') v = v.slice(0, -1);
      else if (/[÷×−+]/.test(k)) { if (!v) return; v = /[÷×−+]$/.test(v) ? v.slice(0, -1) + k : v + k; }
      else if (k === ',') { const lastNum = v.split(/[÷×−+]/).pop(); if (lastNum.includes(',')) return; v += lastNum ? ',' : '0,'; }
      else { const lastNum = v.split(/[÷×−+]/).pop(); if (/,\d\d$/.test(lastNum)) return; if (lastNum === '0') v = v.slice(0, -1); v += k; }
      if (v.length > 40) return;
      d[keyTarget] = v; vibrate(6); render(); return;
    }
    if (t.dataset.key) { keyTarget = t.dataset.key; render(); return; }
    if (t.dataset.type) { d.type = t.dataset.type; if (d.category && cat(d.category)?.type !== d.type) d.category = null; if (d.type === 'tr' && !d.toAccount) d.toAccount = S.accounts.find((x) => x.id !== d.account)?.id; render(); return; }
    if (t.dataset.cat) { d.category = t.dataset.cat; catTouched = true; vibrate(8); render(); return; }
    if (t.dataset.fav) {
      const o = favorites(d.type)[+t.dataset.fav];
      Object.assign(d, { expr: String(o.amount).replace('.', ','), category: o.category, note: o.note || '', account: o.account, tags: [...(o.tags || [])] });
      catTouched = true; vibrate(10); render(); return;
    }
    if (t.dataset.date) { d.date = t.dataset.date; render(); return; }
    if (t.dataset.tag) { const tg = t.dataset.tag; d.tags = d.tags.includes(tg) ? d.tags.filter((x) => x !== tg) : [...d.tags, tg]; render(); return; }
    const act = t.dataset.act;
    if (act === 'morecats') { showMoreCats = !showMoreCats; render(); }
    else if (act === 'save') doSave();
    else if (act === 'account' || act === 'toAccount') {
      const v = await pick(act === 'account' ? 'Счёт' : 'На счёт', S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color, sub: x.currency })), d[act]);
      if (v) { d[act] = v; render(); }
    } else if (act === 'newtag') {
      const v = await prompt2('Новый тег', '', { placeholder: 'например: обед, семья, отпуск' });
      if (v) { const tg = v.replace(/^#/, ''); if (!d.tags.includes(tg)) d.tags.push(tg); render(); }
    } else if (act === 'repeat') {
      const v = await pick('Повторять', REPEAT.map(([value, label]) => ({ value, label })), d.repeat);
      if (v !== undefined) { d.repeat = v; render(); }
    } else if (act === 'del') {
      if (await confirmBox('Удалить операцию?')) {
        const i = S.ops.indexOf(editing); const removed = S.ops.splice(i, 1)[0]; save(); s.close();
        toast('Операция удалена', { label: 'Вернуть', fn: () => { S.ops.splice(i, 0, removed); save(); } });
        onSaved && onSaved();
      }
    } else if (act === 'copy') {
      s.close();
      setTimeout(() => openEditor({ ...editing, id: undefined, date: today() }, { onSaved }), 260);
    } else if (act === 'split') {
      const { splitBill } = await import('./goals.js');
      s.close(); setTimeout(() => splitBill(editing, onSaved), 260);
    } else if (act === 'voice') {
      const { startVoiceFlow } = await import('./voice.js');
      s.close(); setTimeout(() => startVoiceFlow(onSaved), 260);
    } else if (act === 'receipt') {
      const { startReceiptFlow } = await import('./receipt.js');
      s.close(); setTimeout(() => startReceiptFlow(onSaved), 260);
    }
  });
  body.addEventListener('input', (e) => {
    if (e.target.classList.contains('note-input')) d.note = e.target.value;
    if (e.target.classList.contains('memo-input')) d.memo = e.target.value;
  });
  body.addEventListener('change', (e) => {
    if (e.target.classList.contains('hidden-date') && e.target.value) { d.date = e.target.value; render(); }
    if (e.target.classList.contains('auto-sw')) d.auto = e.target.checked;
  });
  const isText = (el) => el.classList.contains('note-input') || el.classList.contains('memo-input');
  body.addEventListener('focusin', (e) => { if (isText(e.target)) body.classList.add('typing'); });
  body.addEventListener('focusout', async (e) => {
    if (!isText(e.target)) return;
    body.classList.remove('typing');
    // написали «Magnum» или «такси» — категория подберётся сама, если вы её ещё не выбрали
    if (e.target.classList.contains('note-input') && !catTouched && d.type !== 'tr' && d.note.trim()) {
      const { categorize } = await import('./parse.js');
      const c = categorize(d.note, d.type, { fallback: '' });
      if (c) { d.category = c; render(); toast(`Категория: ${cat(c).name}`); }
    }
  });

  render();
}

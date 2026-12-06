// Главный экран «Обзор»: баланс, диаграмма по категориям, новые операции из банка, ближайшие платежи.
import { S, save, acc, cat, topCat, fmt, toBase, accCur, totalBalance, balance, periodRange, opsIn, opParts, upcoming, dateLabel, addOp, addPeriod, today } from './store.js';
import { esc, pick, toast } from './ui.js';
import { openEditor } from './add.js';
import { homeSummary, closeHomeSummary } from './insights.js';
import { goalSaved, debtLeft } from './goals.js';
import { opRow, bindOpRows } from './ops.js';

const st = { tab: 'exp', offset: 0, open: null };

export function donut(parts, size = 200, stroke = 22, center = '') {
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const total = parts.reduce((s, p) => s + p.value, 0);
  let off = 0;
  const segs = total ? parts.map((p) => {
    const len = (p.value / total) * C;
    const gap = parts.length > 1 ? Math.min(2, len / 3) : 0;
    const seg = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${p.color}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - gap)} ${C}" stroke-dashoffset="${-off}" />`;
    off += len;
    return seg;
  }).join('') : `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--surface2)" stroke-width="${stroke}" />`;
  return `<svg class="donut" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><g transform="rotate(-90 ${size / 2} ${size / 2})">${segs}</g>${center}</svg>`;
}

export function categoryTotals(ops) {
  const map = new Map();
  for (const o of ops) {
    const cur = accCur(o.account);
    for (const p of opParts(o)) {
      const top = topCat(p.category) || { id: 'none', name: 'Без категории', icon: '❔', color: '#9e9e9e' };
      const v = toBase(p.amount, cur);
      const e = map.get(top.id) || { cat: top, value: 0, subs: new Map(), ops: [] };
      e.value += v;
      const sub = cat(p.category);
      if (sub && sub.parent) e.subs.set(sub.id, (e.subs.get(sub.id) || 0) + v);
      if (!e.ops.includes(o)) e.ops.push(o);
      map.set(top.id, e);
    }
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

function goalsCard() {
  const goals = S.goals.filter((g) => goalSaved(g) < g.target).slice(0, 2);
  const theyOwe = S.debts.filter((d) => d.dir === 'they').reduce((a, d) => a + Math.max(0, debtLeft(d)), 0);
  const iOwe = S.debts.filter((d) => d.dir === 'me').reduce((a, d) => a + Math.max(0, debtLeft(d)), 0);
  if (!goals.length && !theyOwe && !iOwe) return '';
  return `<button class="card" data-act="goals" style="display:block;width:100%;text-align:left">
    <div class="card-title">Цели и долги</div>
    ${goals.map((g) => { const p = Math.min(100, (goalSaved(g) / g.target) * 100); return `<div class="sum-row"><span>${g.icon} ${esc(g.name)}</span><small class="muted">${Math.round(p)}%</small></div><span class="bar"><i style="width:${p}%;background:var(--accent)"></i></span>`; }).join('')}
    ${theyOwe || iOwe ? `<div class="sum-row mt">${theyOwe ? `<span>Мне должны <b class="pos">${fmt(theyOwe)}</b></span>` : '<span></span>'}${iOwe ? `<span>Я должен <b class="neg">${fmt(iOwe)}</b></span>` : ''}</div>` : ''}
  </button>`;
}

export function renderHome(root, nav) {
  const range = periodRange(S.settings.period, st.offset);
  const accF = S.settings.accountFilter;
  const a = accF !== 'all' ? acc(accF) : null;
  const bal = a ? balance(a.id) : totalBalance();
  const balCur = a ? a.currency : S.settings.currency;
  const ops = opsIn(range, { type: st.tab });
  const totals = categoryTotals(ops);
  const sum = totals.reduce((s, t) => s + t.value, 0);
  const otherTab = opsIn(range, { type: st.tab === 'exp' ? 'inc' : 'exp' }).reduce((s, o) => s + toBase(o.amount, accCur(o.account)), 0);
  const inbox = S.inbox;
  const inboxSum = inbox.reduce((s, o) => s + (o.type === 'inc' ? 1 : -1) * toBase(o.amount, o.currency), 0);
  const ups = upcoming(3);
  const monthRange = periodRange('month', 0);
  const limits = S.categories.filter((c) => c.limit > 0 && c.type === 'exp');

  root.innerHTML = `
    <header class="hero">
      <button class="acc-switch" data-act="accsel">${a ? `${a.icon} ${esc(a.name)}` : '🏦 Все счета'} <span class="chev">▾</span></button>
      <div class="hero-bal ${bal < 0 ? 'neg' : ''}">${fmt(bal, balCur)}</div>
      <div class="seg tab-seg">
        <button class="${st.tab === 'exp' ? 'on' : ''}" data-tab="exp">Расходы</button>
        <button class="${st.tab === 'inc' ? 'on' : ''}" data-tab="inc">Доходы</button>
      </div>
    </header>

    <div class="quick-row">
      <button data-quick="voice"><span>🎤</span>Голосом</button>
      <button data-quick="receipt"><span>📷</span>Чек</button>
      <button data-quick="paste"><span>📲</span>Из банка</button>
      <button data-quick="transfer"><span>⇄</span>Перевод</button>
    </div>

    ${inbox.length ? `
      <button class="inbox-card" data-act="inbox">
        <div class="ib-top"><span class="ib-ic">📲</span><span class="grow"><b>Новые операции</b><small>Уведомления и выписки банков</small></span><span class="badge">${inbox.length}</span></div>
        <div class="ib-mid"><small>Ждут разбора</small><div class="ib-sum">${fmt(inboxSum, S.settings.currency, { sign: true })}</div></div>
        <div class="ib-cta">Проверить и сохранить ›</div>
      </button>` : ''}

    ${homeSummary()}
    ${goalsCard()}

    ${ups.length ? `
      <div class="card">
        <div class="card-title">Ближайшие платежи</div>
        ${ups.map((r) => { const c = cat(r.op.category); const overdue = r.next < today(); return `
          <div class="up-row">
            <span class="ic" style="background:${c?.color || '#777'}">${c?.icon || '🔁'}</span>
            <span class="grow"><b>${esc(r.op.note || c?.name || 'Платёж')}</b><small class="${overdue ? 'neg' : 'muted'}">${overdue ? 'Просрочен · ' : ''}${dateLabel(r.next)}${r.auto ? ' · авто' : ''}</small></span>
            <b>${fmt(r.op.amount, accCur(r.op.account))}</b>
            ${!r.auto ? `<button class="chip on" data-pay="${r.id}">Записать</button>` : ''}
          </div>`; }).join('')}
      </div>` : ''}

    <div class="card chart-card">
      <div class="seg period-seg">
        ${[['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год'], ['all', 'Всё']].map(([v, l]) => `<button class="${S.settings.period === v ? 'on' : ''}" data-period="${v}">${l}</button>`).join('')}
      </div>
      <div class="period-nav">
        ${S.settings.period !== 'all' ? '<button class="icon-btn" data-off="-1">‹</button>' : '<span></span>'}
        <span class="period-label">${esc(range.label)}</span>
        ${S.settings.period !== 'all' ? `<button class="icon-btn" data-off="1" ${st.offset >= 0 ? 'disabled' : ''}>›</button>` : '<span></span>'}
      </div>
      <div class="donut-wrap">
        ${donut(totals.map((t) => ({ value: t.value, color: t.cat.color })), 210, 24)}
        <div class="donut-center">
          <div class="dc-sum t-${st.tab}">${fmt(sum)}</div>
          <small class="muted">${st.tab === 'exp' ? 'доходы' : 'расходы'}: ${fmt(otherTab)}</small>
        </div>
        <button class="fab-mini" data-act="add" aria-label="Добавить">＋</button>
      </div>
    </div>

    <div class="cat-list">
      ${totals.length ? totals.map((t) => {
        const pct = sum ? Math.round((t.value / sum) * 100) : 0;
        const lim = st.tab === 'exp' && t.cat.limit > 0 && S.settings.period === 'month' ? t.cat.limit : 0;
        const open = st.open === t.cat.id;
        return `
        <div class="cat-row-wrap ${open ? 'open' : ''}">
          <button class="cat-row" data-open="${t.cat.id}">
            <span class="ic" style="background:${t.cat.color}">${t.cat.icon}</span>
            <span class="grow"><b>${esc(t.cat.name)}</b>
              ${lim ? `<span class="bar"><i style="width:${Math.min(100, (t.value / lim) * 100)}%;background:${t.value > lim ? 'var(--red)' : t.cat.color}"></i></span><small class="muted">${fmt(t.value)} из ${fmt(lim)}</small>` : `<span class="bar"><i style="width:${pct}%;background:${t.cat.color}"></i></span>`}
            </span>
            <span class="pct">${pct}%</span>
            <b class="amt">${fmt(t.value)}</b>
          </button>
          ${open ? `<div class="cat-ops">
            ${t.subs.size ? `<div class="sub-rows">${[...t.subs].sort((a, b) => b[1] - a[1]).map(([id, v]) => `<div class="sub-row"><span>${cat(id)?.icon || ''} ${esc(cat(id)?.name)}</span><span class="bar"><i style="width:${(v / t.value) * 100}%;background:${cat(id)?.color || t.cat.color}"></i></span><small class="muted">${Math.round((v / t.value) * 100)}%</small><b>${fmt(v)}</b></div>`).join('')}${t.value - [...t.subs.values()].reduce((a, b) => a + b, 0) > 0.5 ? `<div class="sub-row"><span class="muted">Без подкатегории</span><span></span><span></span><b class="muted">${fmt(t.value - [...t.subs.values()].reduce((a, b) => a + b, 0))}</b></div>` : ''}</div>` : ''}
            ${t.ops.sort((x, y) => y.date.localeCompare(x.date)).slice(0, 30).map((o) => opRow(o, true)).join('')}
          </div>` : ''}
        </div>`;
      }).join('') : `<div class="empty">Пока пусто.<br><small>Нажмите «＋», скажите голосом или вставьте уведомление банка.</small></div>`}
    </div>

    ${limits.length && st.tab === 'exp' ? `
      <div class="card">
        <div class="card-title">Лимиты на ${esc(monthRange.label)}</div>
        ${limits.map((c) => {
          const spent = categoryTotals(opsIn(monthRange, { type: 'exp' })).find((t) => t.cat.id === c.id)?.value || 0;
          const p = Math.min(100, (spent / c.limit) * 100);
          return `<div class="lim-row"><span>${c.icon} ${esc(c.name)}</span><span class="bar"><i style="width:${p}%;background:${spent > c.limit ? 'var(--red)' : p > 80 ? 'var(--yellow)' : 'var(--green)'}"></i></span><small>${fmt(spent)} / ${fmt(c.limit)}</small></div>`;
        }).join('')}
      </div>` : ''}
  `;

  bindOpRows(root, () => renderHome(root, nav));

  root.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t || t.closest('.op-row')) return;
    if (t.dataset.quick) {
      const q = t.dataset.quick, re = () => renderHome(root, nav);
      if (q === 'voice') (await import('./voice.js')).startVoiceFlow(re);
      else if (q === 'receipt') (await import('./receipt.js')).startReceiptFlow(re);
      else if (q === 'paste') nav('inbox');
      else if (q === 'transfer') { if (S.accounts.length < 2) toast('Сначала добавьте второй счёт'); else openEditor({ type: 'tr' }, { onSaved: re }); }
      return;
    }
    if (t.dataset.tab) { st.tab = t.dataset.tab; st.open = null; renderHome(root, nav); }
    else if (t.dataset.period) { S.settings.period = t.dataset.period; st.offset = 0; save(); renderHome(root, nav); }
    else if (t.dataset.off) { st.offset = Math.min(0, st.offset + +t.dataset.off); renderHome(root, nav); }
    else if (t.dataset.open) { st.open = st.open === t.dataset.open ? null : t.dataset.open; renderHome(root, nav); }
    else if (t.dataset.pay) {
      const r = S.recurring.find((x) => x.id === t.dataset.pay);
      if (r) { addOp({ ...r.op, date: r.next, source: 'recurring', recurringId: r.id }); r.next = addPeriod(r.next, r.every); save(); toast('Платёж записан'); renderHome(root, nav); }
    } else if (t.dataset.act === 'inbox') nav('inbox');
    else if (t.dataset.act === 'goals') nav('goals');
    else if (t.dataset.act === 'sumclose') { closeHomeSummary(); renderHome(root, nav); }
    else if (t.dataset.act === 'add') openEditor({ type: st.tab }, { onSaved: () => renderHome(root, nav) });
    else if (t.dataset.act === 'accsel') {
      const v = await pick('Показывать', [{ value: 'all', label: 'Все счета', icon: '🏦', sub: fmt(totalBalance()) }, ...S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color, sub: fmt(balance(x.id), x.currency) }))], accF);
      if (v) { S.settings.accountFilter = v; save(); renderHome(root, nav); }
    }
  };
}

export const homeState = st;

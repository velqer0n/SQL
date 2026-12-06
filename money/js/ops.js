// Список операций с поиском и группировкой по дням.
import { S, acc, cat, fmt, accCur, toBase, dateLabel } from './store.js';
import { esc } from './ui.js';
import { openEditor } from './add.js';

const SRC = { bank: '📲', voice: '🎤', receipt: '🧾', recurring: '🔁', import: '📥' };

export function opRow(o, compact = false) {
  const cur = accCur(o.account);
  if (o.type === 'tr') {
    const a = acc(o.account), b = acc(o.toAccount);
    return `<button class="op-row" data-op="${o.id}">
      <span class="ic" style="background:#546e7a">⇄</span>
      <span class="grow"><b>${esc(a?.name || '?')} → ${esc(b?.name || '?')}</b><small class="muted">${esc(o.note || 'Перевод')}</small></span>
      <b class="amt">${fmt(o.amount, cur)}</b></button>`;
  }
  const c = cat(o.category);
  const sub = [compact ? dateLabel(o.date) : acc(o.account)?.name, o.items?.length ? `${o.items.length} поз.` : (o.memo ? o.memo.split('\n')[0].slice(0, 40) : ''), ...(o.tags || []).map((t) => `#${t}`)].filter(Boolean).join(' · ');
  return `<button class="op-row" data-op="${o.id}">
    <span class="ic" style="background:${c?.color || '#777'}">${c?.icon || '❔'}</span>
    <span class="grow"><b>${esc(o.note || c?.name || 'Без категории')}${SRC[o.source] ? ` <span class="src">${SRC[o.source]}</span>` : ''}</b><small class="muted">${esc(o.note ? `${c?.name || ''}${sub ? ' · ' : ''}${sub}` : sub)}</small></span>
    <b class="amt t-${o.type}">${o.type === 'inc' ? '+' : '−'}${fmt(o.amount, cur)}</b></button>`;
}

export function bindOpRows(root, rerender) {
  root._rerender = rerender;
  if (root._opBound) return;
  root._opBound = true;
  root.addEventListener('click', (e) => {
    const r = e.target.closest('.op-row');
    if (!r) return;
    e.stopPropagation();
    openEditor({ id: r.dataset.op }, { onSaved: () => root._rerender() });
  }, { capture: true });
}

const st = { q: '', type: '' };

export function renderOps(root) {
  const q = st.q.toLowerCase();
  const list = S.ops.filter((o) => {
    if (st.type && o.type !== st.type) return false;
    if (S.settings.accountFilter !== 'all' && o.account !== S.settings.accountFilter && o.toAccount !== S.settings.accountFilter) return false;
    if (!q) return true;
    const hay = [o.note, o.memo, cat(o.category)?.name, acc(o.account)?.name, ...(o.tags || []), ...(o.items || []).map((i) => i.name), String(o.amount)].join(' ').toLowerCase();
    return hay.includes(q);
  }).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));

  const groups = new Map();
  for (const o of list.slice(0, 600)) { if (!groups.has(o.date)) groups.set(o.date, []); groups.get(o.date).push(o); }
  const total = list.reduce((s, o) => s + (o.type === 'exp' ? -1 : o.type === 'inc' ? 1 : 0) * toBase(o.amount, accCur(o.account)), 0);

  root.innerHTML = `
    <header class="page-head"><h1>Операции</h1></header>
    <div class="search-bar"><span>🔍</span><input class="input search" placeholder="Поиск: магазин, тег, сумма, позиция чека" value="${esc(st.q)}"></div>
    <div class="seg small-seg">
      ${[['', 'Все'], ['exp', 'Расходы'], ['inc', 'Доходы'], ['tr', 'Переводы']].map(([v, l]) => `<button class="${st.type === v ? 'on' : ''}" data-type="${v}">${l}</button>`).join('')}
    </div>
    ${q ? `<div class="muted pad-x">Найдено: ${list.length} · итог ${fmt(total, S.settings.currency, { sign: true })}</div>` : ''}
    <div class="ops-list">
      ${groups.size ? [...groups].map(([date, ops]) => {
        const day = ops.reduce((s, o) => s + (o.type === 'exp' ? -1 : o.type === 'inc' ? 1 : 0) * toBase(o.amount, accCur(o.account)), 0);
        return `<div class="day-head"><span>${dateLabel(date)}</span><span class="${day < 0 ? 'neg' : 'pos'}">${fmt(day, S.settings.currency, { sign: true })}</span></div>${ops.map((o) => opRow(o)).join('')}`;
      }).join('') : '<div class="empty">Операций нет</div>'}
    </div>`;

  bindOpRows(root, () => renderOps(root));
  const inp = root.querySelector('.search');
  inp.oninput = () => { st.q = inp.value; const pos = inp.selectionStart; renderOps(root); const n = root.querySelector('.search'); n.focus(); n.setSelectionRange(pos, pos); };
  root.querySelectorAll('[data-type]').forEach((b) => { b.onclick = () => { st.type = b.dataset.type; renderOps(root); }; });
}

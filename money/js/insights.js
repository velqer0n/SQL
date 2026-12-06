// Умные подсказки: итоги месяца, поиск подписок, сумма регулярных платежей.
import { S, save, cat, fmt, toBase, accCur, periodRange, opsIn, opParts, topCat, addPeriod, uid, today, addDays } from './store.js';
import { esc } from './ui.js';

const sumOf = (ops) => ops.reduce((s, o) => s + toBase(o.amount, accCur(o.account)), 0);

function byTop(ops) {
  const m = {};
  for (const o of ops) for (const p of opParts(o)) {
    const t = topCat(p.category);
    if (t) m[t.id] = (m[t.id] || 0) + toBase(p.amount, accCur(o.account));
  }
  return m;
}

// Итоги месяца (offset = -1 — прошлый месяц).
export function monthSummary(offset = -1) {
  const r = periodRange('month', offset), p = periodRange('month', offset - 1);
  const expOps = opsIn(r, { type: 'exp', account: 'all' });
  const exp = sumOf(expOps), inc = sumOf(opsIn(r, { type: 'inc', account: 'all' }));
  if (!exp && !inc) return null;
  const cur = byTop(expOps), prev = byTop(opsIn(p, { type: 'exp', account: 'all' }));
  const top = Object.entries(cur).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, v]) => ({ c: cat(id), v, d: prev[id] ? Math.round(((v - prev[id]) / prev[id]) * 100) : null }));
  const over = S.categories.filter((c) => c.limit > 0 && !c.parent && (cur[c.id] || 0) > c.limit).map((c) => ({ c, v: cur[c.id] }));
  return { label: r.label, exp, inc, saved: inc - exp, top, over, prevExp: sumOf(opsIn(p, { type: 'exp', account: 'all' })) };
}

export function summaryHtml(s, { closable = false } = {}) {
  if (!s) return '';
  const d = s.prevExp ? Math.round(((s.exp - s.prevExp) / s.prevExp) * 100) : null;
  return `<div class="sum-card">
    <div class="row"><h3 class="grow">📅 Итоги: ${esc(s.label)}</h3>${closable ? '<button class="icon-btn" data-act="sumclose">✕</button>' : ''}</div>
    <div class="sum-row"><span>Доходы</span><b class="pos">${fmt(s.inc)}</b></div>
    <div class="sum-row"><span>Расходы${d != null ? ` <small class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.abs(d)}%</small>` : ''}</span><b class="neg">${fmt(s.exp)}</b></div>
    <div class="sum-row"><span>${s.saved >= 0 ? 'Отложено' : 'Перерасход'}</span><b class="${s.saved >= 0 ? 'pos' : 'neg'}">${fmt(Math.abs(s.saved))}${s.inc ? ` · ${Math.round((s.saved / s.inc) * 100)}%` : ''}</b></div>
    ${s.top.length ? `<div class="sec-title" style="margin:8px 0 2px">Больше всего ушло на</div>${s.top.map((t) => `<div class="sum-row"><span>${t.c?.icon || ''} ${esc(t.c?.name || '')}${t.d != null ? ` <small class="${t.d > 0 ? 'up' : 'down'}">${t.d > 0 ? '+' : ''}${t.d}%</small>` : ''}</span><b>${fmt(t.v)}</b></div>`).join('')}` : ''}
    ${s.over.length ? `<div class="small neg mt">⚠️ Лимит превышен: ${s.over.map((o) => `${esc(o.c.name)} (${fmt(o.v)} из ${fmt(o.c.limit)})`).join(', ')}</div>` : ''}
  </div>`;
}

// Показывать на «Обзоре» первые 7 дней месяца, пока не закрыли.
export function homeSummary() {
  const key = periodRange('month', -1).from;
  if (new Date().getDate() > 7 || S.settings.summarySeen === key) return '';
  return summaryHtml(monthSummary(-1), { closable: true });
}
export function closeHomeSummary() { S.settings.summarySeen = periodRange('month', -1).from; save(); }

// ---------- регулярные ----------
const PER_MONTH = { week: 52 / 12, month: 1, quarter: 1 / 3, year: 1 / 12 };
export function monthlyCost(r) { return toBase(r.op.amount, accCur(r.op.account)) * (PER_MONTH[r.every] || 1); }

const norm = (s) => (s || '').toLowerCase().replace(/[^a-zа-яё0-9]+/gi, ' ').trim();

// Ищем траты, которые повторяются примерно раз в месяц на ту же сумму у того же продавца.
export function detectSubscriptions() {
  const known = new Set(S.recurring.map((r) => norm(r.op.note)));
  const ignored = new Set(S.settings.subIgnore || []);
  const since = addDays(today(), -200);
  const groups = {};
  for (const o of S.ops) {
    if (o.type !== 'exp' || o.date < since || o.recurringId || !o.note) continue;
    const k = `${norm(o.note)}|${Math.round(o.amount)}`;
    (groups[k] = groups[k] || []).push(o);
  }
  const out = [];
  for (const [k, list] of Object.entries(groups)) {
    if (list.length < 2 || known.has(norm(list[0].note)) || ignored.has(k)) continue;
    list.sort((a, b) => a.date.localeCompare(b.date));
    const gaps = list.slice(1).map((o, i) => (new Date(o.date) - new Date(list[i].date)) / 864e5);
    const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    if (avg < 25 || avg > 35 || gaps.some((g) => g < 20 || g > 40)) continue;
    const last = list[list.length - 1];
    out.push({ key: k, op: last, count: list.length, next: addPeriod(last.date, 'month') });
  }
  return out;
}

export function makeRecurring(sug) {
  const o = sug.op;
  S.recurring.push({ id: uid(), every: 'month', next: sug.next, auto: false, op: { type: 'exp', amount: o.amount, account: o.account, category: o.category, note: o.note, tags: [] } });
  save();
}
export function ignoreSuggestion(key) { S.settings.subIgnore = [...(S.settings.subIgnore || []), key]; save(); }

export function suggestionsHtml(list) {
  return list.map((s) => { const c = cat(s.op.category); return `<div class="suggest"><span class="ic" style="background:${c?.color || '#777'}">${c?.icon || '🔁'}</span><span class="grow"><b>${esc(s.op.note)}</b><small class="muted">${s.count} раза ≈ раз в месяц · ${fmt(s.op.amount, accCur(s.op.account))}</small></span><button class="chip on" data-mkrec="${esc(s.key)}">Сделать регулярным</button><button class="icon-btn" data-ign="${esc(s.key)}">✕</button></div>`; }).join('');
}

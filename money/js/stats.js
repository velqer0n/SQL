// Аналитика: доходы/расходы по месяцам, итоги, сравнение с прошлым месяцем, топ трат.
import { monthSummary, summaryHtml } from './insights.js';
import { S, fmt, toBase, accCur, periodRange, opsIn, monthName, dateLabel, cat, pad } from './store.js';
import { categoryTotals, donut } from './home.js';
import { esc } from './ui.js';

const st = { year: new Date().getFullYear(), sel: null };

const sumOf = (ops) => ops.reduce((s, o) => s + toBase(o.amount, accCur(o.account)), 0);

function barChart(data) {
  // data: [{label, inc, exp}]
  const W = 340, H = 180, top = 10, bottom = 22, left = 4;
  const max = Math.max(1, ...data.flatMap((d) => [d.inc, d.exp]));
  const slot = (W - left) / data.length;
  const bw = Math.max(3, Math.min(10, slot / 2 - 3));
  const y = (v) => H - bottom - (v / max) * (H - top - bottom);
  const bar = (x, v, color) => {
    if (v <= 0) return '';
    const h = H - bottom - y(v);
    const r = Math.min(4, bw / 2, h);
    return `<path d="M${x},${H - bottom} V${y(v) + r} q0,-${r} ${r},-${r} h${bw - 2 * r} q${r},0 ${r},${r} V${H - bottom} Z" fill="${color}"/>`;
  };
  return `<svg class="bars" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${[0.5, 1].map((k) => `<line x1="0" x2="${W}" y1="${y(max * k)}" y2="${y(max * k)}" class="grid"/>`).join('')}
    <line x1="0" x2="${W}" y1="${H - bottom}" y2="${H - bottom}" class="axis"/>
    ${data.map((d, i) => {
      const cx = left + slot * i + slot / 2;
      return `<g class="bar-g ${st.sel === i ? 'sel' : ''}" data-i="${i}">
        <rect x="${cx - slot / 2}" y="0" width="${slot}" height="${H}" fill="transparent"/>
        ${bar(cx - bw - 1, d.inc, 'var(--green)')}${bar(cx + 1, d.exp, 'var(--red)')}
        <text x="${cx}" y="${H - 6}" text-anchor="middle">${d.label}</text>
      </g>`;
    }).join('')}
  </svg>`;
}

export function renderStats(root) {
  const rerender = () => renderStats(root);
  const months = Array.from({ length: 12 }, (_, m) => {
    const from = `${st.year}-${pad(m + 1)}-01`;
    const to = `${st.year}-${pad(m + 1)}-31`;
    return { label: monthName(m).slice(0, 3), inc: sumOf(opsIn({ from, to }, { type: 'inc' })), exp: sumOf(opsIn({ from, to }, { type: 'exp' })), m };
  });
  const yearRange = { from: `${st.year}-01-01`, to: `${st.year}-12-31` };
  const yInc = months.reduce((s, d) => s + d.inc, 0), yExp = months.reduce((s, d) => s + d.exp, 0);

  const cur = periodRange('month', 0), prev = periodRange('month', -1);
  const curOps = opsIn(cur, { type: 'exp' });
  const curExp = sumOf(curOps), prevExp = sumOf(opsIn(prev, { type: 'exp' }));
  const dayOfMonth = new Date().getDate();
  const avgDay = curExp / dayOfMonth;
  const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const byDay = {};
  for (const o of curOps) byDay[o.date] = (byDay[o.date] || 0) + toBase(o.amount, accCur(o.account));
  const maxDay = Object.entries(byDay).sort((a, b) => b[1] - a[1])[0];
  const biggest = [...curOps].sort((a, b) => toBase(b.amount, accCur(b.account)) - toBase(a.amount, accCur(a.account)))[0];
  const diff = prevExp ? Math.round(((curExp - prevExp) / prevExp) * 100) : null;
  const yearCats = categoryTotals(opsIn(yearRange, { type: 'exp' }));
  const yCatSum = yearCats.reduce((s, t) => s + t.value, 0);
  const sel = st.sel != null ? months[st.sel] : null;

  root.innerHTML = `
    <header class="page-head"><h1>Аналитика</h1></header>
    ${summaryHtml(monthSummary(-1))}

    <div class="tiles">
      <div class="tile"><small>Расходы за ${esc(cur.label.split(' ')[0])}</small><b>${fmt(curExp)}</b>${diff != null ? `<small class="${diff > 0 ? 'neg' : 'pos'}">${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)}% к прошлому месяцу</small>` : '<small class="muted">нет данных за прошлый месяц</small>'}</div>
      <div class="tile"><small>В среднем в день</small><b>${fmt(avgDay)}</b><small class="muted">прогноз на месяц ≈ ${fmt(avgDay * daysInMonth)}</small></div>
      <div class="tile"><small>Самый дорогой день</small><b>${maxDay ? fmt(maxDay[1]) : '—'}</b><small class="muted">${maxDay ? dateLabel(maxDay[0]) : ''}</small></div>
      <div class="tile"><small>Самая большая трата</small><b>${biggest ? fmt(toBase(biggest.amount, accCur(biggest.account))) : '—'}</b><small class="muted">${biggest ? esc(biggest.note || cat(biggest.category)?.name || '') : ''}</small></div>
    </div>

    <div class="card">
      <div class="period-nav">
        <button class="icon-btn" data-y="-1">‹</button>
        <span class="period-label">${st.year}</span>
        <button class="icon-btn" data-y="1" ${st.year >= new Date().getFullYear() ? 'disabled' : ''}>›</button>
      </div>
      <div class="legend"><span><i style="background:var(--green)"></i>Доходы ${fmt(yInc)}</span><span><i style="background:var(--red)"></i>Расходы ${fmt(yExp)}</span></div>
      ${barChart(months)}
      <div class="bar-tip">${sel ? `<b>${esc(monthName(sel.m))}</b> · доходы ${fmt(sel.inc)} · расходы ${fmt(sel.exp)} · итог <span class="${sel.inc - sel.exp < 0 ? 'neg' : 'pos'}">${fmt(sel.inc - sel.exp, S.settings.currency, { sign: true })}</span>` : '<span class="muted">Нажмите на месяц, чтобы увидеть суммы</span>'}</div>
      <div class="tile-row"><span>Сбережения за год</span><b class="${yInc - yExp < 0 ? 'neg' : 'pos'}">${fmt(yInc - yExp, S.settings.currency, { sign: true })}</b></div>
    </div>

    <div class="card">
      <div class="card-title">Расходы по категориям за ${st.year}</div>
      ${yearCats.length ? `
        <div class="donut-wrap small">${donut(yearCats.map((t) => ({ value: t.value, color: t.cat.color })), 160, 20)}<div class="donut-center"><div class="dc-sum">${fmt(yCatSum)}</div></div></div>
        ${yearCats.map((t) => `<div class="lim-row"><span>${t.cat.icon} ${esc(t.cat.name)}</span><span class="bar"><i style="width:${(t.value / yearCats[0].value) * 100}%;background:${t.cat.color}"></i></span><small>${Math.round((t.value / yCatSum) * 100)}% · ${fmt(t.value)}</small></div>`).join('')}
      ` : '<div class="empty">Нет расходов за год</div>'}
    </div>`;

  root.onclick = (e) => {
    const y = e.target.closest('[data-y]');
    if (y) { st.year += +y.dataset.y; st.sel = null; rerender(); return; }
    const g = e.target.closest('.bar-g');
    if (g) { st.sel = st.sel === +g.dataset.i ? null : +g.dataset.i; rerender(); }
  };
}

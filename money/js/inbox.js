// «Новые операции»: уведомления банков, SMS, выписки CSV/PDF → проверка → сохранение.
import { S, save, acc, cat, catsOf, fmt, toBase, uid, addOp, learnRule, dateLabel, parseIso } from './store.js';
import { catPickItems, catFullName } from './store.js';
import { parseBankText, parseCSV, csvToOps, isDuplicate, parseStatementLine } from './parse.js';
import { esc, sheet, pick, toast, pickFile, prompt2, confirmBox } from './ui.js';
import { aiParse } from './ai.js';

// Добавить распознанные операции в очередь. Возвращает {added, skipped}.
// Уже записан чек на эту сумму (±1) в этот день (±1)? Тогда уведомление банка — дубль.
function receiptTwin(o) {
  if (o.type !== 'exp') return false;
  return S.ops.some((x) => x.receipt && Math.abs(x.receipt.total - o.amount) <= 1 && Math.abs((parseIso(x.date) - parseIso(o.date)) / 86400000) <= 1);
}

export function addToInbox(list, source = 'bank') {
  let added = 0, skipped = 0;
  for (const o of list) {
    if (isDuplicate(o) || receiptTwin(o)) { skipped++; continue; }
    S.inbox.unshift({ id: uid(), source, ...o, origCategory: o.category });
    added++;
  }
  save();
  return { added, skipped };
}

// Точка входа для текста из «Поделиться» и будущего Android-приложения.
// auto: записать сразу в операции (уведомления банков), иначе — в «Новые операции» на проверку.
export async function ingestText(text, source = 'bank', { auto = false, when = 0 } = {}) {
  let ops = parseBankText(text);
  if (!ops.length && S.settings.aiUrl) {
    try { ops = await aiParse(text); } catch (e) { console.warn(e); }
  }
  if (when) { const d = new Date(when); const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; ops.forEach((o) => { if (!/\d{2}\.\d{2}/.test(text)) o.date = iso; }); }
  if (!auto || !S.settings.bankAutoSave) return addToInbox(ops, source);
  let added = 0, skipped = 0;
  const saved = [];
  for (const o of ops) {
    if (isDuplicate(o) || receiptTwin(o)) { skipped++; continue; }
    if (!o.account || !acc(o.account)) o.account = acc(S.settings.defaultAccount) ? S.settings.defaultAccount : S.accounts[0]?.id;
    saved.push(addOp({ type: o.type, amount: o.amount, account: o.account, category: o.category, date: o.date, note: o.merchant, source: 'bank', raw: o.raw, auto: true }));
    added++;
  }
  save();
  return { added, skipped, saved };
}

async function extractPdfLines(file) {
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/pdf.worker.min.mjs';
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const content = await (await doc.getPage(p)).getTextContent();
    const rows = new Map();
    for (const it of content.items) {
      const y = Math.round(it.transform[5] / 3) * 3;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push({ x: it.transform[4], s: it.str });
    }
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => {
      const line = items.sort((a, b) => a.x - b.x).map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim();
      if (line) lines.push(line);
    });
  }
  return lines;
}

async function importFile(rerender) {
  const file = await pickFile('.csv,.txt,.pdf,text/csv,application/pdf,text/plain');
  if (!file) return;
  let ops = [];
  try {
    if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
      toast('Читаю PDF…');
      const lines = await extractPdfLines(file);
      ops = lines.map(parseStatementLine).filter(Boolean);
      if (!ops.length) ops = parseBankText(lines.join('\n'));
      if (!ops.length && S.settings.aiUrl) { toast('Формат незнакомый — разбираю с ИИ…'); ops = await aiParse(lines.join('\n').slice(0, 60000)); }
    } else {
      const text = await file.text();
      const rows = parseCSV(text);
      ops = rows.length > 1 && rows[0].length > 1 ? csvToOps(rows) : parseBankText(text);
    }
  } catch (e) { toast(`Не удалось прочитать файл: ${e.message}`); return; }
  const { added, skipped } = addToInbox(ops, 'import');
  toast(added ? `Добавлено: ${added}${skipped ? `, пропущено дублей: ${skipped}` : ''}` : skipped ? `Все ${skipped} уже есть` : 'Операции не найдены');
  rerender();
}

function pasteSheet(rerender) {
  sheet({
    title: 'Вставить уведомления',
    html: `<div class="pad">
      <p class="muted">Скопируйте текст пуш-уведомлений или SMS банка (можно сразу несколько) и вставьте сюда.</p>
      <textarea class="input" rows="7" placeholder="Покупка 4 890 ₸ Magnum Kaspi Gold&#10;Перевод 15 000 ₸ от Айгерим К.&#10;Оплата 1 450 ₸ Yandex Go"></textarea>
      <button class="btn ghost wide mt" data-act="clip">📋 Вставить из буфера</button>
      <button class="btn primary wide mt" data-act="go">Распознать</button>
    </div>`,
    onMount(body, close) {
      const ta = body.querySelector('textarea');
      body.querySelector('[data-act=clip]').onclick = async () => { try { ta.value = await navigator.clipboard.readText(); } catch { toast('Нет доступа к буферу — вставьте вручную'); } };
      body.querySelector('[data-act=go]').onclick = async (e) => {
        if (!ta.value.trim()) return;
        e.target.disabled = true; e.target.textContent = 'Распознаю…';
        const { added, skipped } = await ingestText(ta.value, 'bank');
        toast(added ? `Добавлено: ${added}${skipped ? `, дублей: ${skipped}` : ''}` : skipped ? 'Это уже было' : 'Суммы не найдены');
        close(); rerender();
      };
    },
  });
}

function editItem(o, rerender) {
  const s = sheet({ title: 'Операция из банка' });
  const render = () => {
    const c = cat(o.category); const a = acc(o.account);
    s.body.innerHTML = `
      ${o.raw ? `<div class="raw">${esc(o.raw)}</div>` : ''}
      <div class="seg type-seg">${[['exp', 'Расход'], ['inc', 'Доход']].map(([v, l]) => `<button class="${o.type === v ? 'on' : ''} t-${v}" data-type="${v}">${l}</button>`).join('')}</div>
      <div class="field-row" data-f="amount"><span class="lbl">Сумма</span><span class="val">${fmt(o.amount, o.currency)}</span><span class="chev">›</span></div>
      <div class="field-row" data-f="merchant"><span class="lbl">Название</span><span class="val">${esc(o.merchant)}</span><span class="chev">›</span></div>
      <div class="field-row" data-f="category"><span class="lbl">Категория</span><span class="val">${c ? `${c.icon} ${esc(c.name)}` : '—'}</span><span class="chev">›</span></div>
      <div class="field-row" data-f="account"><span class="lbl">Счёт</span><span class="val">${a ? `${a.icon} ${esc(a.name)}` : '—'}</span><span class="chev">›</span></div>
      <div class="field-row" data-f="date"><span class="lbl">Дата</span><span class="val">${dateLabel(o.date)}</span><span class="chev">›</span></div>
      <label class="field-row"><span class="lbl">Запомнить категорию для «${esc(o.merchant)}»</span><input type="checkbox" class="switch remember" ${o.remember !== false ? 'checked' : ''}></label>
      <div class="row gap mt"><button class="btn ghost grow" data-a="drop">Не записывать</button><button class="btn primary grow" data-a="ok">Сохранить</button></div>`;
  };
  s.body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-f], [data-a], [data-type]');
    if (!t) return;
    if (t.dataset.type) { o.type = t.dataset.type; if (cat(o.category)?.type !== o.type) o.category = o.type === 'inc' ? 'other_inc' : 'other_exp'; render(); return; }
    const f = t.dataset.f;
    if (f === 'amount') { const v = await prompt2('Сумма', String(o.amount)); if (v) o.amount = parseFloat(v.replace(/\s/g, '').replace(',', '.')) || o.amount; }
    else if (f === 'merchant') { const v = await prompt2('Название', o.merchant); if (v) o.merchant = v; }
    else if (f === 'category') {
      const v = await pick('Категория', catPickItems(o.type), o.category);
      if (v) o.category = v;
    } else if (f === 'account') { const v = await pick('Счёт', S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color })), o.account); if (v) o.account = v; }
    else if (f === 'date') { const v = await prompt2('Дата', o.date, { type: 'date' }); if (v) o.date = v; }
    else if (t.dataset.a === 'drop') { S.inbox = S.inbox.filter((x) => x !== o); save(); s.close(); rerender(); return; }
    else if (t.dataset.a === 'ok') { o.remember = s.body.querySelector('.remember').checked; commit([o]); s.close(); rerender(); toast('Сохранено'); return; }
    save(); render();
  });
  render();
}

function commit(list) {
  for (const o of list) {
    if (o.remember !== false && o.category !== o.origCategory) learnRule(o.merchant, o.category, o.type);
    addOp({ type: o.type, amount: o.amount, account: o.account, category: o.category, date: o.date, note: o.merchant, source: 'bank', raw: o.raw });
  }
  const ids = new Set(list.map((o) => o.id));
  S.inbox = S.inbox.filter((o) => !ids.has(o.id));
  save();
}

export function renderInbox(root) {
  const rerender = () => renderInbox(root);
  const items = S.inbox;
  const inc = items.filter((o) => o.type === 'inc').reduce((s, o) => s + toBase(o.amount, o.currency), 0);
  const exp = items.filter((o) => o.type === 'exp').reduce((s, o) => s + toBase(o.amount, o.currency), 0);
  const groups = new Map();
  for (const o of [...items].sort((a, b) => b.date.localeCompare(a.date))) { if (!groups.has(o.date)) groups.set(o.date, []); groups.get(o.date).push(o); }

  root.innerHTML = `
    <header class="page-head"><h1>Новые операции</h1></header>
    <div class="inbox-card static">
      <div class="ib-top"><span class="ib-ic">📲</span><span class="grow"><b>Из банков</b><small>Уведомления, SMS и выписки</small></span><span class="badge">${items.length}</span></div>
      <div class="ib-mid"><small>Ждут разбора</small><div class="ib-sum">${fmt(inc - exp, S.settings.currency, { sign: true })}</div></div>
      <div class="ib-split"><span class="pos">↙ Доходы +${fmt(inc)}</span><span class="neg">Расходы −${fmt(exp)} ↗</span></div>
    </div>
    ${items.length ? `<button class="btn primary wide" data-act="saveall">Сохранить все · ${items.length}</button>` : ''}
    <div class="row gap mt">
      <button class="btn ghost grow" data-act="paste">📋 Вставить текст</button>
      <button class="btn ghost grow" data-act="file">📄 CSV / PDF</button>
    </div>
    <div class="ops-list">
      ${groups.size ? [...groups].map(([d, list]) => `<div class="day-head"><span>${dateLabel(d)}</span></div>${list.map((o) => {
        const c = cat(o.category); const a = acc(o.account);
        return `<div class="ib-row">
          <button class="op-like" data-edit="${o.id}">
            <span class="ic" style="background:${c?.color || '#777'}">${c?.icon || '❔'}</span>
            <span class="grow"><b>${esc(o.merchant)}</b><small class="muted">${esc(c?.name || '')} · ${esc(a?.name || '')}</small></span>
            <b class="amt t-${o.type}">${o.type === 'inc' ? '+' : '−'}${fmt(o.amount, o.currency)}</b>
          </button>
          <button class="icon-btn" data-drop="${o.id}" aria-label="Убрать">✕</button>
        </div>`;
      }).join('')}`).join('') : `
        <div class="help-card">
          <b>Как сюда попадают операции</b>
          <ol>
            <li><b>Поделиться:</b> в Kaspi/Halyk или в SMS выделите уведомление → «Поделиться» → <b>Монета</b> (после установки приложения на главный экран).</li>
            <li><b>Вставить текст:</b> скопируйте одно или сразу много уведомлений.</li>
            <li><b>Выписка:</b> Kaspi → Выписка → PDF, или любой CSV — дубли пропускаются.</li>
            <li><b>Автоматически:</b> Android-версия будет читать уведомления банков сама (см. README).</li>
          </ol>
          <small class="muted">Категорию приложение подбирает само. Исправите один раз — запомнит магазин навсегда.</small>
        </div>`}
    </div>`;

  root.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.edit) editItem(S.inbox.find((o) => o.id === t.dataset.edit), rerender);
    else if (t.dataset.drop) { const i = S.inbox.findIndex((o) => o.id === t.dataset.drop); const [rm] = S.inbox.splice(i, 1); save(); rerender(); toast('Убрано', { label: 'Вернуть', fn: () => { S.inbox.splice(i, 0, rm); save(); rerender(); } }); }
    else if (t.dataset.act === 'saveall') { const n = S.inbox.length; commit([...S.inbox]); toast(`Сохранено: ${n}`); rerender(); }
    else if (t.dataset.act === 'paste') pasteSheet(rerender);
    else if (t.dataset.act === 'file') importFile(rerender);
  };
}

export async function clearInbox() {
  if (await confirmBox('Очистить все новые операции?', 'Очистить')) { S.inbox = []; save(); }
}

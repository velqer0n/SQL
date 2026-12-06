// Чек: фото → позиции (бесплатно на телефоне или через ИИ) → умная раскладка → запись.
//  • Кафе, АЗС, аптека… → одна запись в категорию места, позиции — в комментарий.
//  • Супермаркет → позиции расходятся по категориям: морковь → Продукты, чипсы → Сладкое, шампунь → Бытовая химия.
// Режим для каждого магазина запоминается, для категорий настраивается в редакторе категории.
import { S, save, cat, catsOf, fmt, addOp, acc, accCur, dateLabel, learnRule, uid, parseIso } from './store.js';
import { catPickItems, catFullName } from './store.js';
import { GOODS } from './defaults.js';
import { categorize } from './parse.js';
import { sheet, esc, pick, toast, compressImage, pickFile, prompt2, confirmBox } from './ui.js';
import { aiReceipt } from './ai.js';
import { openEditor } from './add.js';

const num = (n) => n.toLocaleString('ru-RU', { maximumFractionDigits: 2 }).replace(/ /g, ' ');
const dayDiff = (a, b) => Math.abs((parseIso(a) - parseIso(b)) / 86400000);

// Трата из банка с той же суммой ±1 и датой ±1 день — скорее всего этот же чек.
export function findTwin(total, date) {
  const near = (o) => o.type === 'exp' && Math.abs(o.amount - total) <= 1 && dayDiff(o.date, date) <= 1;
  return { op: S.ops.find((o) => o.source === 'bank' && near(o)), inbox: S.inbox.find(near) };
}

// Решить, как записать чек: одной строкой или по категориям.
export function smartPlan(r) {
  const storeLow = r.store.toLowerCase();
  const rule = S.storeRules.find((x) => storeLow.includes(x.match));
  const storeCat = categorize(r.store, 'exp', { fallback: '' });
  const storeIsGoods = storeCat && GOODS.includes(cat(storeCat)?.parent || storeCat);
  for (const i of r.items) {
    if (!i.category || !cat(i.category) || i.category === 'other_exp') {
      i.category = categorize(i.name, 'exp', { only: GOODS, fallback: storeIsGoods ? storeCat : 'groceries', byPosition: true });
    }
  }
  const pos = r.items.filter((i) => i.amount > 0);
  const sum = pos.reduce((a, b) => a + b.amount, 0) || 1;
  const cafeShare = pos.filter((i) => { const c = categorize(i.name, 'exp', { fallback: '' }); return c === 'cafe' || cat(c)?.parent === 'cafe'; }).reduce((a, b) => a + b.amount, 0) / sum;

  let mode = 'split', category = null, why = '';
  if (rule) { mode = rule.mode; category = rule.category; why = `так вы сохраняли чеки «${rule.match}»`; }
  else if (storeCat && (cat(storeCat)?.receiptSingle || cat(cat(storeCat)?.parent)?.receiptSingle)) { mode = 'single'; category = storeCat; why = `«${cat(storeCat).name}» записывается одной строкой`; }
  else if (cafeShare >= 0.6) { mode = 'single'; category = 'cafe'; why = 'похоже на чек из кафе'; }
  else { why = 'позиции разложены по категориям'; }
  if (!category || !cat(category)) {
    const by = {};
    for (const i of pos) by[i.category] = (by[i.category] || 0) + i.amount;
    category = Object.entries(by).sort((a, b) => b[1] - a[1])[0]?.[0] || storeCat || 'groceries';
  }
  return { mode, category, why, ruleExists: !!rule };
}

export async function startReceiptFlow(onSaved) {
  const how = await pick('Чек', [
    { value: 'camera', label: 'Сфотографировать', icon: '📷' },
    { value: 'gallery', label: 'Выбрать из галереи', icon: '🖼️' },
  ]);
  if (!how) return;
  const file = await pickFile('image/*', how === 'camera' ? 'environment' : undefined);
  if (!file) return;
  const img = await compressImage(file, 2000, 0.9);
  const thumb = (await compressImage(file, 480, 0.6)).dataUrl;
  const useAI = !!S.settings.aiUrl && S.settings.receiptEngine !== 'free';

  let cancelled = false;
  const loading = sheet({
    title: 'Сканирование чека', full: true,
    html: `<div class="scan"><img src="${img.dataUrl}" alt=""><div class="scan-line"></div></div>
      <div class="row gap pad center"><span class="spinner"></span><span class="scan-status">${useAI ? 'Распознаём позиции чека…' : 'Распознаём на телефоне (бесплатно)…'}</span></div>
      <div class="pad-x"><div class="bar"><i class="scan-prog" style="width:3%;background:var(--accent)"></i></div></div>
      <button class="btn ghost wide mt" data-act="manual">Ввести вручную</button>`,
    onMount(body, close) {
      body.querySelector('[data-act=manual]').onclick = () => { cancelled = true; close(); setTimeout(() => openEditor({ photo: thumb, source: 'receipt' }, { onSaved }), 260); };
    },
  });
  const status = (t, p) => {
    const s = loading.body.querySelector('.scan-status'); if (s && t) s.textContent = t;
    const b = loading.body.querySelector('.scan-prog'); if (b && p != null) b.style.width = `${Math.round(p * 100)}%`;
  };

  let r, qrRes = null;
  try {
    status('Ищу QR-код чека…', 0.02);
    try { const { receiptFromQR } = await import('./qr.js'); qrRes = await receiptFromQR(img.dataUrl); } catch (e) { console.warn(e); }
    if (cancelled) return;
    if (qrRes?.receipt) { r = qrRes.receipt; r.fromQR = true; }
    else if (useAI) { status(null, 0.4); r = await aiReceipt(img.base64, img.mediaType); }
    else {
      const { ocrImage, parseReceiptText } = await import('./ocr.js');
      const text = await ocrImage(img.dataUrl, (m) => {
        if (m.status === 'recognizing text') status('Читаю строки чека…', 0.3 + m.progress * 0.7);
        else if (/load|download|initializ/i.test(m.status)) status('Первая загрузка распознавания (один раз, ~15 МБ)…', (m.progress || 0) * 0.3);
      });
      r = parseReceiptText(text);
      r.rawText = text;
    }
  } catch (err) {
    if (cancelled) return;
    loading.close();
    toast(`Не удалось распознать: ${err.message}`);
    setTimeout(() => openEditor({ photo: thumb, source: 'receipt' }, { onSaved }), 260);
    return;
  }
  if (cancelled || !document.body.contains(loading.wrap)) return;
  loading.close();
  // QR надёжнее OCR для итоговой суммы и даты
  if (qrRes?.qr?.total) r.total = qrRes.qr.total;
  if (qrRes?.qr?.date) r.date = qrRes.qr.date;
  if (!r.items.length) {
    toast('Позиции не найдены — попробуйте фото ровнее и ближе, или введите вручную');
    setTimeout(() => openEditor({ photo: thumb, amount: r.total || undefined, source: 'receipt' }, { onSaved }), 260);
    return;
  }
  setTimeout(() => reviewReceipt(r, thumb, onSaved), 260);
}

export function reviewReceipt(r, thumb, onSaved) {
  const plan = smartPlan(r);
  let mode = plan.mode;
  let mainCat = plan.category;
  let remember = false;
  const twin = findTwin(r.total || r.items.reduce((a, b) => a + b.amount, 0), r.date);
  let account = twin.inbox?.account || twin.op?.account
    || S.accounts.find((a) => a.currency === r.currency && a.id === S.settings.defaultAccount)?.id
    || S.accounts.find((a) => a.currency === r.currency)?.id || S.settings.defaultAccount || S.accounts[0]?.id;
  const s = sheet({ title: r.store, full: true });
  const body = s.body;

  const groups = () => {
    const m = new Map();
    for (const i of r.items) if (i.amount > 0) m.set(i.category, (m.get(i.category) || 0) + i.amount);
    return [...m].map(([id, v]) => ({ c: cat(id), v })).filter((x) => x.c).sort((a, b) => b.v - a.v);
  };

  function render() {
    const sum = r.items.reduce((a, b) => a + b.amount, 0);
    const total = r.total || sum;
    const cur = accCur(account);
    const mc = cat(mainCat);
    const gs = mode === 'single' ? [{ c: mc, v: total }] : groups();
    const gsum = gs.reduce((a, b) => a + b.v, 0) || 1;
    body.innerHTML = `
      <div class="seg type-seg mt">
        <button class="${mode === 'split' ? 'on t-inc' : ''}" data-mode="split">По категориям</button>
        <button class="${mode === 'single' ? 'on t-inc' : ''}" data-mode="single">Одной записью</button>
      </div>
      <p class="muted small center">${mode === plan.mode ? `✨ ${esc(plan.why)}` : mode === 'single' ? 'Одна запись, все позиции — в комментарии' : 'Каждая категория — отдельной записью'}</p>
      ${mode === 'single' ? `<div class="field-row" data-act="maincat"><span class="lbl">Категория</span><span class="val">${mc ? `${mc.icon} ${esc(mc.name)}` : '—'}</span><span class="chev">›</span></div>` : ''}

      <div class="receipt">
        <div class="rc-store">${esc(r.store.toUpperCase())}</div>
        <div class="rc-date">${dateLabel(r.date, false)}</div>
        <div class="rc-bar">${gs.map((x) => `<i style="flex:${x.v};background:${x.c.color}"></i>`).join('')}</div>
        <div class="rc-legend">${gs.map((x) => `<div><span class="dot" style="background:${x.c.color}"></span>${esc(x.c.name)}<span class="grow"></span><span class="muted">${Math.round((x.v / gsum) * 100)}%</span>&nbsp;&nbsp;${fmt(x.v, cur)}</div>`).join('')}</div>
        <div class="rc-sep"></div>
        ${r.items.map((i, idx) => `
          <button class="rc-item" data-item="${idx}">
            <div class="rc-line"><span>${esc(i.name)}</span><b>${fmt(i.amount, cur)}</b></div>
            <div class="rc-line muted"><small>${esc(i.qty || '')}</small><small>${i.amount < 0 ? 'распределится по позициям' : mode === 'split' ? `<span class="dot" style="background:${cat(i.category)?.color || '#999'}"></span> ${esc(catFullName(i.category) || '—')}` : ''}</small></div>
          </button>`).join('')}
        <div class="rc-sep"></div>
        <div class="rc-line muted"><span>позиции</span><span>${fmt(sum, cur)}</span></div>
        <div class="rc-line rc-total"><span>ИТОГО</span><span>${fmt(total, cur)}</span></div>
        ${Math.abs(total - sum) > 0.5 ? '<div class="rc-warn">Сумма позиций не совпадает с итогом — разница распределится по позициям. Проверьте строки или нажмите на итог, чтобы исправить.</div>' : ''}
        <div class="rc-foot">нажмите строку, чтобы изменить категорию, название или сумму</div>
      </div>

      ${twin.op || twin.inbox ? `<div class="twin">🔗 Эта покупка уже пришла из банка: <b>${esc((twin.op || twin.inbox).note || (twin.op || twin.inbox).merchant || '')}</b> ${fmt((twin.op || twin.inbox).amount, cur)}. При сохранении она заменится чеком — трата не посчитается дважды.</div>` : ''}

      <div class="field-row" data-act="account"><span class="lbl">Счёт</span><span class="val">${acc(account)?.icon || ''} ${esc(acc(account)?.name || '')}</span><span class="chev">›</span></div>
      <div class="field-row" data-act="date"><span class="lbl">Дата</span><span class="val">${dateLabel(r.date)}</span><span class="chev">›</span></div>
      <div class="field-row" data-act="store"><span class="lbl">Магазин</span><span class="val">${esc(r.store)}</span><span class="chev">›</span></div>
      <div class="field-row" data-act="total"><span class="lbl">Итого по чеку</span><span class="val">${fmt(total, cur)}</span><span class="chev">›</span></div>
      <label class="field-row"><span class="lbl">Всегда так записывать чеки «${esc(r.store)}»</span><input type="checkbox" class="switch remember" ${remember ? 'checked' : ''}></label>
      <button class="btn ghost wide mt" data-act="additem">+ Добавить позицию</button>
      <button class="btn primary wide mt" data-act="save">Сохранить${mode === 'split' ? ` · ${gs.length} ${gs.length === 1 ? 'запись' : gs.length < 5 ? 'записи' : 'записей'}` : ''}</button>
      <div style="height:18px"></div>`;
  }

  async function chooseCat(current) {
    return pick('Категория', catPickItems('exp'), current);
  }

  async function editItem(idx) {
    const it = r.items[idx];
    const v = await pick(it.name, [
      ...(mode === 'split' ? [{ value: 'cat', label: 'Категория', icon: cat(it.category)?.icon, sub: cat(it.category)?.name }] : []),
      { value: 'name', label: 'Название', icon: '✏️', sub: it.name },
      { value: 'amount', label: 'Сумма', icon: '💲', sub: String(it.amount) },
      { value: 'del', label: 'Удалить строку', icon: '🗑️' },
    ]);
    if (v === 'cat') { const c = await chooseCat(it.category); if (c) { it.category = c; learnRule(it.name.toLowerCase().split(/[\s,]+/).slice(0, 2).join(' '), c, 'exp'); } }
    else if (v === 'name') { const n = await prompt2('Название', it.name); if (n) it.name = n; }
    else if (v === 'amount') { const n = await prompt2('Сумма', String(it.amount)); if (n) it.amount = parseFloat(n.replace(/\s/g, '').replace(',', '.')) || it.amount; }
    else if (v === 'del') r.items.splice(idx, 1);
    render();
  }

  function doSave() {
    remember = body.querySelector('.remember')?.checked;
    const pos = r.items.filter((i) => i.amount > 0);
    const sumPos = pos.reduce((a, b) => a + b.amount, 0);
    const total = r.total || r.items.reduce((a, b) => a + b.amount, 0);
    if (!total || total <= 0) { toast('Нет суммы'); return; }
    const k = sumPos ? total / sumPos : 1; // скидки распределяются по позициям
    const receipt = { id: uid(), total, store: r.store };
    const memoOf = (list) => list.map((i) => `${i.name}${i.qty ? ` (${i.qty})` : ''} — ${num(i.amount)}`).join('\n');
    const clean = (list, catId) => list.map(({ name, amount, qty, category }) => ({ name, amount, qty, category: catId || category }));

    if (twin.inbox) S.inbox = S.inbox.filter((o) => o !== twin.inbox);
    if (twin.op) S.ops = S.ops.filter((o) => o !== twin.op);

    let n = 0;
    if (mode === 'single') {
      addOp({ type: 'exp', amount: total, account, category: mainCat, date: r.date, note: r.store, memo: memoOf(r.items), items: clean(r.items, mainCat), photo: thumb, receipt, source: 'receipt' });
      n = 1;
    } else {
      const byCat = new Map();
      for (const i of pos) { if (!byCat.has(i.category)) byCat.set(i.category, []); byCat.get(i.category).push(i); }
      for (const [catId, list] of byCat) {
        const amount = list.reduce((a, b) => a + b.amount, 0) * k;
        addOp({ type: 'exp', amount, account, category: catId, date: r.date, note: r.store, memo: memoOf(list), items: clean(list), receipt, source: 'receipt', ...(n === 0 ? { photo: thumb } : {}) });
        n++;
      }
    }
    if (remember) {
      const match = r.store.toLowerCase().replace(/["«»]/g, '').trim();
      S.storeRules = S.storeRules.filter((x) => x.match !== match);
      S.storeRules.push({ id: uid(), match, mode, category: mode === 'single' ? mainCat : null });
    }
    save();
    s.close();
    toast(`Чек сохранён: ${fmt(total, accCur(account))}${n > 1 ? ` · ${n} записи` : ''}${twin.op || twin.inbox ? ' · заменил уведомление банка' : ''}`);
    onSaved && onSaved();
  }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-item], [data-act], [data-mode]');
    if (!t) return;
    if (t.dataset.item) return editItem(+t.dataset.item);
    if (t.dataset.mode) {
      remember = body.querySelector('.remember')?.checked || t.dataset.mode !== plan.mode;
      mode = t.dataset.mode; render();
      body.querySelector('.remember').checked = remember;
      return;
    }
    const act = t.dataset.act;
    if (act === 'maincat') { const c = await chooseCat(mainCat); if (c) { mainCat = c; remember = true; render(); body.querySelector('.remember').checked = true; } }
    else if (act === 'account') {
      const v = await pick('Счёт', S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color, sub: x.currency })), account);
      if (v) { account = v; render(); }
    } else if (act === 'date') { const v = await prompt2('Дата', r.date, { type: 'date' }); if (v) { r.date = v; render(); } }
    else if (act === 'store') { const v = await prompt2('Магазин', r.store); if (v) { r.store = v; s.wrap.querySelector('.sheet-title').textContent = v; render(); } }
    else if (act === 'total') { const v = await prompt2('Итого по чеку', String(r.total || '')); if (v) { r.total = parseFloat(v.replace(/\s/g, '').replace(',', '.')) || r.total; render(); } }
    else if (act === 'additem') {
      const n = await prompt2('Позиция и сумма', '', { placeholder: 'Хлеб 350' });
      const m = n && n.match(/^(.*?)[\s:]+(-?\d+(?:[.,]\d+)?)$/);
      if (m) { r.items.push({ name: m[1], qty: '', amount: parseFloat(m[2].replace(',', '.')), category: categorize(m[1], 'exp', { only: GOODS, fallback: 'groceries', byPosition: true }) }); render(); }
      else if (n) toast('Формат: название и сумма, например «Хлеб 350»');
    } else if (act === 'save') doSave();
  });

  render();
}

export async function forgetStoreRule(id) {
  if (await confirmBox('Забыть, как записывать чеки этого магазина?', 'Забыть')) { S.storeRules = S.storeRules.filter((x) => x.id !== id); save(); }
}

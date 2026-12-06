// Сканирование чека: фото → ИИ разбирает позиции → проверка → запись.
import { S, save, cat, catsOf, fmt, addOp, acc, accCur, dateLabel, learnRule } from './store.js';
import { sheet, esc, pick, toast, compressImage, pickFile, prompt2 } from './ui.js';
import { aiReceipt } from './ai.js';
import { openEditor } from './add.js';

export async function startReceiptFlow(onSaved) {
  const how = await pick('Чек', [
    { value: 'camera', label: 'Сфотографировать', icon: '📷' },
    { value: 'gallery', label: 'Выбрать из галереи', icon: '🖼️' },
  ]);
  if (!how) return;
  const file = await pickFile('image/*', how === 'camera' ? 'environment' : undefined);
  if (!file) return;
  const img = await compressImage(file, 1600, 0.85);
  const thumb = (await compressImage(file, 480, 0.6)).dataUrl;

  if (!S.settings.aiUrl) {
    toast('Для распознавания чеков укажите ИИ-прокси в Настройках. Пока — ручной ввод с фото.');
    openEditor({ photo: thumb, source: 'receipt' }, { onSaved });
    return;
  }

  const loading = sheet({
    title: 'Сканирование чека', full: true,
    html: `<div class="scan"><img src="${img.dataUrl}" alt=""><div class="scan-line"></div></div>
      <div class="row gap pad center"><span class="spinner"></span><span>Распознаём позиции чека…</span></div>
      <button class="btn ghost wide" data-act="manual">Ввести вручную</button>`,
    onMount(body, close) {
      body.querySelector('[data-act=manual]').onclick = () => { close(); setTimeout(() => openEditor({ photo: thumb, source: 'receipt' }, { onSaved }), 260); };
    },
  });

  let r;
  try {
    r = await aiReceipt(img.base64, img.mediaType);
  } catch (err) {
    if (!document.body.contains(loading.wrap)) return;
    loading.close();
    toast(`Не удалось распознать: ${err.message}`);
    setTimeout(() => openEditor({ photo: thumb, source: 'receipt' }, { onSaved }), 260);
    return;
  }
  if (!document.body.contains(loading.wrap)) return; // пользователь отменил
  loading.close();
  if (!r.items.length) { toast('Позиции не найдены — введите вручную'); setTimeout(() => openEditor({ photo: thumb, amount: r.total || undefined, source: 'receipt' }, { onSaved }), 260); return; }
  setTimeout(() => reviewReceipt(r, thumb, onSaved), 260);
}

export function reviewReceipt(r, thumb, onSaved) {
  let account = S.accounts.find((a) => a.currency === r.currency && a.id === S.settings.defaultAccount)?.id
    || S.accounts.find((a) => a.currency === r.currency)?.id || S.settings.defaultAccount || S.accounts[0]?.id;
  const s = sheet({ title: r.store, full: true });
  const body = s.body;

  function totals() {
    const m = new Map();
    for (const i of r.items) { const top = cat(i.category)?.parent || i.category; m.set(top, (m.get(top) || 0) + i.amount); }
    return [...m].map(([id, v]) => ({ c: cat(id), v })).filter((x) => x.c).sort((a, b) => b.v - a.v);
  }

  function render() {
    const sum = r.items.reduce((a, b) => a + b.amount, 0);
    const total = r.total || sum;
    const tt = totals();
    const pos = tt.filter((x) => x.v > 0);
    const posSum = pos.reduce((a, b) => a + b.v, 0) || 1;
    const cur = accCur(account);
    body.innerHTML = `
      <div class="receipt">
        <div class="rc-store">${esc(r.store.toUpperCase())}</div>
        <div class="rc-date">${dateLabel(r.date, false)}</div>
        <div class="rc-bar">${pos.map((x) => `<i style="flex:${x.v};background:${x.c.color}"></i>`).join('')}</div>
        <div class="rc-legend">${pos.map((x) => `<div><span class="dot" style="background:${x.c.color}"></span>${esc(x.c.name)}<span class="grow"></span><span class="muted">${Math.round((x.v / posSum) * 100)}%</span>&nbsp;&nbsp;${fmt(x.v, cur)}</div>`).join('')}</div>
        <div class="rc-sep"></div>
        ${r.items.map((i, idx) => `
          <button class="rc-item" data-item="${idx}">
            <div class="rc-line"><span>${esc(i.name)}</span><b>${fmt(i.amount, cur)}</b></div>
            <div class="rc-line muted"><small>${esc(i.qty || '')}</small><small>${esc(cat(i.category)?.name || '—')}</small></div>
          </button>`).join('')}
        <div class="rc-sep"></div>
        <div class="rc-line muted"><span>позиции</span><span>${fmt(sum, cur)}</span></div>
        <div class="rc-line rc-total"><span>ИТОГО</span><span>${fmt(total, cur)}</span></div>
        ${Math.abs(total - sum) > 0.5 ? '<div class="rc-warn">Сумма позиций не совпадает с итогом — разница распределится по позициям пропорционально. Проверьте строки.</div>' : ''}
        <div class="rc-foot">распознано автоматически · нажмите строку, чтобы изменить</div>
      </div>
      <div class="field-row" data-act="account"><span class="lbl">Счёт</span><span class="val">${acc(account)?.icon || ''} ${esc(acc(account)?.name || '')}</span><span class="chev">›</span></div>
      <div class="field-row" data-act="date"><span class="lbl">Дата</span><span class="val">${dateLabel(r.date)}</span><span class="chev">›</span></div>
      <button class="btn ghost wide" data-act="additem">+ Добавить позицию</button>
      <div class="row gap mt">
        <button class="btn ghost grow" data-act="each">Каждая позиция отдельно</button>
        <button class="btn primary grow" data-act="one">Одной записью</button>
      </div>`;
  }

  async function editItem(idx) {
    const it = r.items[idx];
    const v = await pick(it.name, [
      { value: 'cat', label: 'Категория', icon: cat(it.category)?.icon, sub: cat(it.category)?.name },
      { value: 'name', label: 'Название', icon: '✏️', sub: it.name },
      { value: 'amount', label: 'Сумма', icon: '💲', sub: String(it.amount) },
      { value: 'del', label: 'Удалить строку', icon: '🗑️' },
    ]);
    if (v === 'cat') {
      const list = [...catsOf('exp'), ...S.categories.filter((c) => c.type === 'exp' && c.parent)];
      const c = await pick('Категория', list.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color })), it.category);
      if (c) { it.category = c; learnRule(it.name, c, 'exp'); }
    } else if (v === 'name') { const n = await prompt2('Название', it.name); if (n) it.name = n; }
    else if (v === 'amount') { const n = await prompt2('Сумма', String(it.amount), { type: 'text' }); if (n) it.amount = parseFloat(n.replace(',', '.')) || it.amount; }
    else if (v === 'del') r.items.splice(idx, 1);
    render();
  }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-item], [data-act]');
    if (!t) return;
    if (t.dataset.item) return editItem(+t.dataset.item);
    const act = t.dataset.act;
    if (act === 'account') {
      const v = await pick('Счёт', S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color, sub: x.currency })), account);
      if (v) { account = v; render(); }
    } else if (act === 'date') {
      const v = await prompt2('Дата (ГГГГ-ММ-ДД)', r.date, { type: 'date' });
      if (v) { r.date = v; render(); }
    } else if (act === 'additem') {
      const n = await prompt2('Позиция и сумма', '', { placeholder: 'Хлеб 350' });
      const m = n && n.match(/^(.*?)[\s:]+(\d+(?:[.,]\d+)?)$/);
      if (m) { const { categorize } = await import('./parse.js'); r.items.push({ name: m[1], amount: parseFloat(m[2].replace(',', '.')), category: categorize(m[1], 'exp') }); render(); }
    } else if (act === 'one' || act === 'each') {
      const sum = r.items.reduce((a, b) => a + b.amount, 0);
      const total = r.total || sum;
      if (act === 'one') {
        const main = totals()[0]?.c?.id || r.items[0].category;
        addOp({ type: 'exp', amount: total, account, category: main, date: r.date, note: r.store, items: r.items.map(({ name, amount, category, qty }) => ({ name, amount, category, qty })), photo: thumb, source: 'receipt' });
      } else {
        // скидки (отрицательные строки) распределяются по остальным позициям
        const pos = r.items.filter((i) => i.amount > 0);
        const sumPos = pos.reduce((a, b) => a + b.amount, 0);
        const k = sumPos ? total / sumPos : 1;
        for (const i of pos) addOp({ type: 'exp', amount: i.amount * k, account, category: i.category, date: r.date, note: i.name, tags: [r.store], source: 'receipt' });
      }
      save();
      s.close();
      toast(`Чек сохранён: ${fmt(total, accCur(account))}`);
      onSaved && onSaved();
    }
  });

  render();
}

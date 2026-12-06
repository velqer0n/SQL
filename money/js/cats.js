// Категории и подкатегории: иконки, цвета, лимиты, ключевые слова для автоподбора.
import { S, save, uid, cat, catsOf, fallbackCat, fmt } from './store.js';
import { ICONS, COLORS } from './defaults.js';
import { esc, sheet, pick, confirmBox, toast } from './ui.js';

const st = { type: 'exp' };

export function editCategory(c, { type, parent } = {}, onDone) {
  const isNew = !c;
  const d = c ? { ...c, kw: (c.kw || []).join(', ') } : { name: '', icon: '🛒', color: COLORS[0], type: type || st.type, parent: parent || null, limit: 0, kw: '' };
  const s = sheet({ title: isNew ? (d.parent ? 'Новая подкатегория' : 'Новая категория') : 'Категория', full: true });
  let iconGroup = Object.keys(ICONS)[0];
  const render = () => {
    const par = d.parent ? cat(d.parent) : null;
    s.body.innerHTML = `
      <div class="pad">
        <div class="cat-preview"><span class="cat-ic big" style="background:${d.color}">${d.icon}</span><b>${esc(d.name || 'Название')}</b></div>
        <label class="lbl-top">Название</label>
        <input class="input" data-f="name" value="${esc(d.name)}" placeholder="Например: Кофе">
        ${isNew && !parent ? `<div class="seg small-seg mt">${[['exp', 'Расход'], ['inc', 'Доход']].map(([v, l]) => `<button class="${d.type === v ? 'on' : ''}" data-type="${v}">${l}</button>`).join('')}</div>` : ''}
        <label class="lbl-top">Родительская категория</label>
        <button class="field-row" data-act="parent"><span class="val">${par ? `${par.icon} ${esc(par.name)}` : 'Нет (основная)'}</span><span class="chev">›</span></button>
        <label class="lbl-top">Иконка</label>
        <div class="chips">${Object.keys(ICONS).map((g) => `<button class="chip ${g === iconGroup ? 'on' : ''}" data-group="${g}">${g}</button>`).join('')}</div>
        <div class="icon-grid">${ICONS[iconGroup].map((i) => `<button class="ig ${d.icon === i ? 'on' : ''}" data-icon="${i}">${i}</button>`).join('')}<input class="ig ig-input" data-f="icon" maxlength="4" placeholder="✍️" value=""></div>
        <label class="lbl-top">Цвет</label>
        <div class="color-grid">${COLORS.map((col) => `<button class="cg ${d.color === col ? 'on' : ''}" data-color="${col}" style="background:${col}"></button>`).join('')}</div>
        ${d.type === 'exp' ? `
          <label class="lbl-top">Лимит в месяц (необязательно)</label>
          <input class="input" data-f="limit" inputmode="decimal" value="${d.limit || ''}" placeholder="например 80 000">` : ''}
        ${d.type === 'exp' ? `<label class="field-row mt"><span class="lbl">Чеки отсюда — одной записью<br><small class="muted">Как в кафе: позиции уйдут в комментарий. Выключено — позиции разойдутся по категориям, как в супермаркете.</small></span><input type="checkbox" class="switch" data-f="receiptSingle" ${d.receiptSingle ? 'checked' : ''}></label>` : ''}
        <label class="lbl-top">Ключевые слова для автоподбора</label>
        <textarea class="input" data-f="kw" rows="3" placeholder="magnum, small, хлеб, молоко">${esc(d.kw)}</textarea>
        <small class="muted">Если в уведомлении банка, чеке или голосе встретится одно из слов — операция сама попадёт сюда.</small>
        <button class="btn primary wide mt" data-act="save">Сохранить</button>
        ${!isNew && !d.parent ? '<button class="btn ghost wide mt" data-act="sub">＋ Подкатегория</button>' : ''}
        ${!isNew ? '<button class="btn danger-ghost wide mt" data-act="del">Удалить</button>' : ''}
      </div>`;
  };
  s.body.addEventListener('input', (e) => {
    const f = e.target.dataset.f;
    if (!f) return;
    if (f === 'icon') { if (e.target.value.trim()) { d.icon = e.target.value.trim(); s.body.querySelector('.cat-preview .cat-ic').textContent = d.icon; } return; }
    if (e.target.type === 'checkbox') return;
    d[f] = e.target.value;
    if (f === 'name') s.body.querySelector('.cat-preview b').textContent = d.name || 'Название';
  });
  s.body.addEventListener('change', (e) => { if (e.target.dataset.f === 'receiptSingle') d.receiptSingle = e.target.checked; });
  s.body.addEventListener('click', async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.icon) { d.icon = t.dataset.icon; render(); }
    else if (t.dataset.group) { iconGroup = t.dataset.group; render(); }
    else if (t.dataset.color) { d.color = t.dataset.color; render(); }
    else if (t.dataset.type) { d.type = t.dataset.type; d.parent = null; render(); }
    else if (t.dataset.act === 'parent') {
      const v = await pick('Родитель', [{ value: '', label: 'Нет (основная)' }, ...catsOf(d.type).filter((x) => !c || x.id !== c.id).map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color }))], d.parent || '');
      if (v !== undefined) { if (c && v && S.categories.some((x) => x.parent === c.id)) { toast('У категории есть подкатегории'); return; } d.parent = v || null; render(); }
    } else if (t.dataset.act === 'save') {
      if (!d.name.trim()) { toast('Введите название'); return; }
      const obj = { name: d.name.trim(), icon: d.icon, color: d.color, type: d.type, parent: d.parent, limit: parseFloat(String(d.limit || '').replace(/\s/g, '').replace(',', '.')) || 0, receiptSingle: !!d.receiptSingle, kw: String(d.kw).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) };
      if (isNew) S.categories.push({ id: uid(), order: S.categories.length, ...obj }); else Object.assign(c, obj);
      save(); s.close(); onDone && onDone();
    } else if (t.dataset.act === 'sub') {
      s.close(); setTimeout(() => editCategory(null, { type: c.type, parent: c.id }, onDone), 260);
    } else if (t.dataset.act === 'del') {
      const n = S.ops.filter((o) => o.category === c.id).length;
      const to = c.parent || fallbackCat(c.type);
      if (await confirmBox(n ? `Операций в категории: ${n}. Они перейдут в «${cat(to)?.name || 'Прочее'}». Удалить?` : 'Удалить категорию?')) {
        for (const o of S.ops) { if (o.category === c.id) o.category = to; for (const i of o.items || []) if (i.category === c.id) i.category = to; }
        for (const x of S.categories) if (x.parent === c.id) x.parent = null;
        S.rules = S.rules.filter((r) => r.category !== c.id);
        S.categories = S.categories.filter((x) => x !== c);
        save(); s.close(); onDone && onDone();
      }
    }
  });
  render();
}

export function renderCats(root) {
  const rerender = () => renderCats(root);
  const tops = catsOf(st.type);
  const used = {};
  for (const o of S.ops) used[o.category] = (used[o.category] || 0) + 1;
  root.innerHTML = `
    <header class="page-head"><h1>Категории</h1><button class="icon-btn" data-act="add">＋</button></header>
    <div class="seg tab-seg">${[['exp', 'Расходы'], ['inc', 'Доходы']].map(([v, l]) => `<button class="${st.type === v ? 'on' : ''}" data-type="${v}">${l}</button>`).join('')}</div>
    <div class="cat-groups">
      ${tops.map((c) => {
        const subs = catsOf(st.type, c.id);
        return `<div class="cat-group">
          <button class="cat-group-head" data-cat="${c.id}">
            <span class="ic" style="background:${c.color}">${c.icon}</span>
            <span class="grow"><b>${esc(c.name)}</b><small class="muted">${subs.length ? `${subs.length} подкатегор${subs.length === 1 ? 'ия' : subs.length < 5 ? 'ии' : 'ий'}` : 'без подкатегорий'}${c.limit ? ` · лимит ${fmt(c.limit)}` : ''}${c.type === 'exp' && c.receiptSingle ? ' · чек одной записью' : ''}</small></span>
            <span class="chev">›</span>
          </button>
          <div class="chips sub-chips">
            ${subs.map((x) => `<button class="chip" data-cat="${x.id}">${x.icon} ${esc(x.name)}</button>`).join('')}
            <button class="chip ghost" data-addsub="${c.id}">＋</button>
          </div>
        </div>`;
      }).join('')}
      <button class="btn ghost wide" data-act="add">＋ Новая основная категория</button>
    </div>
    <p class="muted pad-x small">Всего категорий: ${S.categories.filter((c) => c.type === st.type).length}. Операции без точной категории попадают в «Прочее».</p>`;
  root.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.type) { st.type = t.dataset.type; rerender(); }
    else if (t.dataset.cat) editCategory(cat(t.dataset.cat), {}, rerender);
    else if (t.dataset.act === 'add') editCategory(null, { type: st.type }, rerender);
    else if (t.dataset.addsub) editCategory(null, { type: st.type, parent: t.dataset.addsub }, rerender);
  };
}

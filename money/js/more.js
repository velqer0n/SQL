// «Ещё»: меню, настройки, регулярные платежи, запомненные правила, экспорт/импорт.
import { S, save, cat, acc, fmt, accCur, dateLabel, replaceState, resetAll, uid } from './store.js';
import { CURRENCIES } from './defaults.js';
import { esc, pick, prompt2, confirmBox, toast, pickFile, sheet } from './ui.js';
import { aiPing } from './ai.js';
import { parseCSV, csvToOps } from './parse.js';
import { addToInbox } from './inbox.js';
import { monthlyCost, detectSubscriptions, makeRecurring, ignoreSuggestion, suggestionsHtml } from './insights.js';

export function renderMore(root, nav) {
  const items = [
    ['stats', '📊', 'Аналитика', 'Месяцы, сравнение, топ трат'],
    ['inbox', '📲', 'Новые операции', S.inbox.length ? `Ждут разбора: ${S.inbox.length}` : 'Уведомления и выписки банков'],
    ['goals', '🎯', 'Цели и долги', S.goals.length || S.debts.length ? `Целей: ${S.goals.length} · долгов: ${S.debts.filter((d) => d.amount > (d.paid || []).reduce((a, p) => a + p.amount, 0)).length}` : 'Накопления, кто кому должен'],
    ['cats', '🗂️', 'Категории', `${S.categories.filter((c) => !c.parent).length} основных и ${S.categories.filter((c) => c.parent).length} подкатегорий`],
    ['recurring', '🔁', 'Регулярные платежи', S.recurring.length ? `${S.recurring.length} шт.` : 'Аренда, интернет, кредит'],
    ['rules', '🧠', 'Запомненные магазины', S.rules.length + S.storeRules.length ? `${S.rules.length + S.storeRules.length} правил` : 'Магазин → категория, как записывать чеки'],
    ['settings', '⚙️', 'Настройки', 'Валюта, ИИ, экспорт'],
  ];
  root.innerHTML = `
    <header class="page-head"><h1>Ещё</h1></header>
    <div class="list menu">${items.map(([r, ic, t, sub]) => `
      <button class="list-item" data-go="${r}"><span class="ic plain">${ic}</span><span class="grow"><b>${t}</b><small class="muted">${esc(sub)}</small></span><span class="chev">›</span></button>`).join('')}
    </div>
    <p class="muted center small mt">Монета · данные хранятся только на этом телефоне</p>`;
  root.onclick = (e) => { const b = e.target.closest('[data-go]'); if (b) nav(b.dataset.go); };
}

const EVERY = { week: 'каждую неделю', month: 'каждый месяц', quarter: 'каждый квартал', year: 'каждый год' };

export function renderRecurring(root, nav) {
  const rerender = () => renderRecurring(root, nav);
  const list = [...S.recurring].sort((a, b) => a.next.localeCompare(b.next));
  const sugs = detectSubscriptions();
  const monthly = S.recurring.filter((r) => r.op.type === 'exp').reduce((a, r) => a + monthlyCost(r), 0);
  root.innerHTML = `
    <header class="page-head"><button class="icon-btn" data-back>‹</button><h1>Регулярные платежи</h1></header>
    ${monthly ? `<div class="tiles"><div class="tile"><small>В месяц</small><b>${fmt(monthly)}</b></div><div class="tile"><small>В год</small><b>${fmt(monthly * 12)}</b></div></div>` : ''}
    ${sugs.length ? `<div class="sec-title pad-x">Похоже на подписки</div>${suggestionsHtml(sugs)}` : ''}
    <p class="muted pad-x small">Создаются из окна новой операции: «Повтор → каждый месяц», или из подсказок выше. Автоматические записываются сами в свой день, остальные появятся на «Обзоре» за 3 дня.</p>
    <div class="list">${list.length ? list.map((r) => {
      const c = cat(r.op.category);
      return `<div class="list-item">
        <span class="ic" style="background:${r.op.type === 'tr' ? '#546e7a' : c?.color || '#777'}">${r.op.type === 'tr' ? '⇄' : c?.icon || '🔁'}</span>
        <span class="grow"><b>${esc(r.op.note || c?.name || 'Платёж')}</b><small class="muted">${EVERY[r.every]} · след. ${dateLabel(r.next)} · ${r.auto ? 'авто' : 'напомнить'}</small></span>
        <b class="t-${r.op.type}">${fmt(r.op.amount, accCur(r.op.account))}</b>
        <button class="icon-btn" data-toggle="${r.id}" title="Авто/напоминание">${r.auto ? '⚡' : '🔔'}</button>
        <button class="icon-btn" data-del="${r.id}">✕</button>
      </div>`;
    }).join('') : '<div class="empty">Пока нет регулярных платежей</div>'}</div>`;
  root.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-back')) nav('more');
    else if (t.dataset.mkrec) { const sg = sugs.find((x) => x.key === t.dataset.mkrec); if (sg) { makeRecurring(sg); toast('Добавлено в регулярные'); rerender(); } }
    else if (t.dataset.ign) { ignoreSuggestion(t.dataset.ign); rerender(); }
    else if (t.dataset.toggle) { const r = S.recurring.find((x) => x.id === t.dataset.toggle); r.auto = !r.auto; save(); rerender(); }
    else if (t.dataset.del && await confirmBox('Перестать повторять этот платёж? Прошлые записи останутся.')) { S.recurring = S.recurring.filter((x) => x.id !== t.dataset.del); save(); rerender(); }
  };
}

export function renderRules(root, nav) {
  const rerender = () => renderRules(root, nav);
  root.innerHTML = `
    <header class="page-head"><button class="icon-btn" data-back>‹</button><h1>Запомненные магазины</h1></header>
    <p class="muted pad-x small">Когда вы меняете категорию у операции из банка или у позиции чека, приложение запоминает: этот магазин → эта категория. Правила важнее ключевых слов.</p>
    <button class="btn ghost wide" data-act="add">＋ Добавить правило</button>
    ${S.storeRules.length ? `<div class="sec-title pad-x">Как записывать чеки</div><div class="list">${S.storeRules.map((r) => `<div class="list-item"><span class="ic plain">${r.mode === 'single' ? '🧾' : '🧩'}</span><span class="grow"><b>«${esc(r.match)}»</b><small class="muted">${r.mode === 'single' ? `одной записью → ${esc(cat(r.category)?.name || '')}` : 'по категориям'}</small></span><button class="icon-btn" data-sdel="${r.id}">✕</button></div>`).join('')}</div><div class="sec-title pad-x">Магазин → категория</div>` : ''}
    <div class="list">${S.rules.length ? S.rules.map((r) => {
      const c = cat(r.category);
      return `<div class="list-item"><span class="ic" style="background:${c?.color || '#777'}">${c?.icon || '?'}</span><span class="grow"><b>«${esc(r.match)}»</b><small class="muted">→ ${esc(c?.name || 'удалена')}</small></span><button class="icon-btn" data-del="${r.id}">✕</button></div>`;
    }).join('') : '<div class="empty">Правил пока нет</div>'}</div>`;
  root.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-back')) nav('more');
    else if (t.dataset.del) { S.rules = S.rules.filter((r) => r.id !== t.dataset.del); save(); rerender(); }
    else if (t.dataset.sdel) { S.storeRules = S.storeRules.filter((r) => r.id !== t.dataset.sdel); save(); rerender(); }
    else if (t.dataset.act === 'add') {
      const m = await prompt2('Слово в названии магазина', '', { placeholder: 'например: small' });
      if (!m) return;
      const type = await pick('Тип', [{ value: 'exp', label: 'Расход' }, { value: 'inc', label: 'Доход' }], 'exp');
      if (!type) return;
      const c = await pick('Категория', S.categories.filter((x) => x.type === type).map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color })));
      if (!c) return;
      S.rules.push({ id: uid(), match: m.toLowerCase(), category: c, type }); save(); rerender();
    }
  };
}

function download(name, text, type) {
  const A = window.MonetaAndroid;
  if (A && A.saveFile) { A.saveFile(name, text, type); return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function csvExport() {
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['Дата', 'Тип', 'Сумма', 'Валюта', 'Счёт', 'Категория', 'Комментарий', 'Теги'].join(';')];
  for (const o of [...S.ops].sort((a, b) => a.date.localeCompare(b.date))) {
    const type = { exp: 'Расход', inc: 'Доход', tr: 'Перевод' }[o.type];
    const amount = o.type === 'exp' ? -o.amount : o.amount;
    rows.push([o.date, type, String(amount).replace('.', ','), accCur(o.account), q(acc(o.account)?.name), q(o.type === 'tr' ? `→ ${acc(o.toAccount)?.name || ''}` : cat(o.category)?.name), q(o.note), q((o.tags || []).join(', '))].join(';'));
  }
  download(`moneta-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.join('\n'), 'text/csv');
}

export function renderSettings(root, nav) {
  const rerender = () => renderSettings(root, nav);
  const s = S.settings;
  root.innerHTML = `
    <header class="page-head"><button class="icon-btn" data-back>‹</button><h1>Настройки</h1></header>
    <div class="sec-title pad-x">Основное</div>
    <div class="list">
      <button class="list-item" data-act="currency"><span class="grow"><b>Основная валюта</b><small class="muted">${s.currency} · ${CURRENCIES[s.currency]?.name || ''}</small></span><span class="chev">›</span></button>
      <button class="list-item" data-act="rates"><span class="grow"><b>Курсы валют</b><small class="muted">${Object.entries(s.rates).filter(([k]) => k !== 'KZT' && S.accounts.some((a) => a.currency === k)).map(([k, v]) => `1 ${k} = ${v} ₸`).join(', ') || 'для счетов в другой валюте'}</small></span><span class="chev">›</span></button>
      <button class="list-item" data-act="firstday"><span class="grow"><b>Первый день недели</b><small class="muted">${s.firstDay === 1 ? 'Понедельник' : 'Воскресенье'}</small></span><span class="chev">›</span></button>
      <button class="list-item" data-act="defacc"><span class="grow"><b>Счёт по умолчанию</b><small class="muted">${esc(acc(s.defaultAccount)?.name || '—')}</small></span><span class="chev">›</span></button>
    </div>

    <div class="sec-title pad-x">Уведомления банков</div>
    <div class="list">
      ${window.MonetaAndroid ? `<button class="list-item" data-act="notifperm"><span class="grow"><b>Доступ к уведомлениям</b><small class="${window.MonetaAndroid.isListenerEnabled() ? 'pos' : 'neg'}">${window.MonetaAndroid.isListenerEnabled() ? '✓ Включён — траты из Kaspi, Halyk и др. записываются сами' : 'Выключен — нажмите, чтобы включить'}</small></span><span class="chev">›</span></button>
      <button class="list-item" data-act="bankapps"><span class="grow"><b>Какие приложения читать</b><small class="muted">${(s.watchedApps || []).length ? `Выбрано: ${s.watchedApps.length}` : 'Автоматически: все банки'}</small></span><span class="chev">›</span></button>` : '<div class="card small muted">Автозапись из уведомлений работает в Android-приложении (APK). В браузере: «Поделиться» текстом уведомления → Монета.</div>'}
      <label class="list-item"><span class="grow"><b>Записывать сразу</b><small class="muted">${s.bankAutoSave ? 'Операция сразу появляется в истории, можно поправить' : 'Сначала в «Новые операции» на проверку'}</small></span><input type="checkbox" class="switch" data-set="bankAutoSave" ${s.bankAutoSave ? 'checked' : ''}></label>
    </div>

    <div class="sec-title pad-x">Чеки</div>
    <div class="list">
      <button class="list-item" data-act="engine"><span class="grow"><b>Распознавание чеков</b><small class="muted">${s.aiUrl && s.receiptEngine !== 'free' ? 'ИИ — точнее, ~1 цент за чек' : 'Бесплатно на телефоне'}</small></span><span class="chev">›</span></button>
    </div>
    <div class="sec-title pad-x">ИИ: чеки и сложные уведомления (по желанию)</div>
    <div class="card">
      <p class="small muted">Адрес вашего Cloudflare Worker (файл <b>ai-worker.js</b>, инструкция в README). Нужен для распознавания чеков по фото и «умного» разбора текста. Без него работает всё остальное.</p>
      <input class="input ai-url" placeholder="https://moneta-ai.ваше-имя.workers.dev" value="${esc(s.aiUrl)}">
      <div class="row gap mt"><button class="btn ghost grow" data-act="aisave">Сохранить</button><button class="btn ghost grow" data-act="aitest">Проверить</button></div>
    </div>

    <div class="sec-title pad-x">Данные</div>
    <div class="list">
      <button class="list-item" data-act="backup"><span class="ic plain">💾</span><span class="grow"><b>Резервная копия</b><small class="muted">Сохранить всё в файл .json</small></span></button>
      <button class="list-item" data-act="restore"><span class="ic plain">♻️</span><span class="grow"><b>Восстановить из копии</b><small class="muted">Заменит текущие данные</small></span></button>
      <button class="list-item" data-act="csv"><span class="ic plain">📤</span><span class="grow"><b>Экспорт в CSV</b><small class="muted">Для Excel / Google Таблиц</small></span></button>
      <button class="list-item" data-act="import"><span class="ic plain">📥</span><span class="grow"><b>Импорт из другого приложения</b><small class="muted">CSV — попадёт в «Новые операции» для проверки</small></span></button>
      <button class="list-item" data-act="reset"><span class="ic plain">🧨</span><span class="grow"><b class="neg">Удалить все данные</b></span></button>
    </div>
    <p class="muted center small mt">Операций: ${S.ops.length} · Счетов: ${S.accounts.length} · Категорий: ${S.categories.length}</p>`;

  root.onchange = (e) => { const k = e.target.dataset.set; if (k) { s[k] = e.target.checked; save(); rerender(); } };
  root.onclick = async (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-back')) return nav('more');
    const act = t.dataset.act;
    if (act === 'currency') {
      const v = await pick('Основная валюта', Object.entries(CURRENCIES).map(([k, c]) => ({ value: k, label: `${k} · ${c.name}` })), s.currency);
      if (v) { s.currency = v; save(); rerender(); }
    } else if (act === 'firstday') {
      const v = await pick('Первый день недели', [{ value: 1, label: 'Понедельник' }, { value: 0, label: 'Воскресенье' }], s.firstDay);
      if (v !== undefined) { s.firstDay = v; save(); rerender(); }
    } else if (act === 'defacc') {
      const v = await pick('Счёт по умолчанию', S.accounts.map((a) => ({ value: a.id, label: a.name, icon: a.icon, color: a.color })), s.defaultAccount);
      if (v) { s.defaultAccount = v; save(); rerender(); }
    } else if (act === 'rates') {
      sheet({
        title: 'Курсы (в тенге за 1 единицу)',
        html: `<div class="pad">${Object.keys(CURRENCIES).filter((k) => k !== 'KZT').map((k) => `<label class="field-row"><span class="lbl">1 ${k}</span><input class="input slim amt-in" data-rate="${k}" inputmode="decimal" value="${s.rates[k] ?? ''}"> ₸</label>`).join('')}
          <button class="btn ghost wide mt" data-a="fetch">🌐 Обновить курсы из интернета</button>
          <button class="btn primary wide mt" data-a="ok">Сохранить</button></div>`,
        onMount(body, close) {
          body.onclick = async (ev) => {
            const a = ev.target.closest('[data-a]')?.dataset.a;
            if (a === 'fetch') {
              try {
                const r = await (await fetch('https://open.er-api.com/v6/latest/KZT')).json();
                body.querySelectorAll('[data-rate]').forEach((inp) => { const x = r.rates?.[inp.dataset.rate]; if (x) inp.value = (1 / x).toFixed(inp.dataset.rate === 'UZS' ? 4 : 2); });
                toast('Курсы обновлены — нажмите «Сохранить»');
              } catch { toast('Не удалось получить курсы'); }
            } else if (a === 'ok') {
              body.querySelectorAll('[data-rate]').forEach((inp) => { const v = parseFloat(inp.value.replace(',', '.')); if (v > 0) s.rates[inp.dataset.rate] = v; });
              s.rates.KZT = 1; save(); close(); rerender();
            }
          };
        },
      });
    } else if (act === 'notifperm') {
      window.MonetaAndroid.openNotificationSettings();
    } else if (act === 'bankapps') {
      const apps = JSON.parse(window.MonetaAndroid.getInstalledApps() || '[]');
      const sel = new Set(s.watchedApps || []);
      sheet({
        title: 'Приложения банков', full: true,
        html: `<p class="small muted pad-x">Ничего не выбрано — читаем все приложения, похожие на банки и кошельки. Отметьте нужные, чтобы читать только их.</p><div class="list">${apps.map((p) => `<label class="list-item"><span class="grow"><b>${esc(p.label)}</b><small class="muted">${esc(p.pkg)}${p.bank ? ' · банк' : ''}</small></span><input type="checkbox" class="switch" data-pkg="${esc(p.pkg)}" ${sel.has(p.pkg) ? 'checked' : ''}></label>`).join('')}</div><button class="btn primary wide mt" data-act="ok">Готово</button>`,
        onMount(body, close) {
          body.addEventListener('change', (e) => { const p = e.target.dataset.pkg; if (p) { if (e.target.checked) sel.add(p); else sel.delete(p); } });
          body.querySelector('[data-act=ok]').onclick = () => { s.watchedApps = [...sel]; window.MonetaAndroid.setWatchedApps(JSON.stringify(s.watchedApps)); save(); close(); rerender(); };
        },
      });
    } else if (act === 'engine') {
      const v = await pick('Распознавание чеков', [
        { value: 'free', label: 'Бесплатно на телефоне', icon: '📱', sub: 'Без интернета после первой загрузки. Хорошо читает ровные чёткие фото' },
        { value: 'ai', label: 'ИИ (Claude)', icon: '✨', sub: s.aiUrl ? 'Точнее, понимает мятые чеки и сокращения. Платно, ~1 цент за чек' : 'Сначала укажите адрес ИИ-прокси ниже' },
      ], s.aiUrl && s.receiptEngine !== 'free' ? 'ai' : 'free');
      if (v === 'ai' && !s.aiUrl) toast('Сначала укажите адрес ИИ-прокси');
      if (v) { s.receiptEngine = v; save(); rerender(); }
    } else if (act === 'aisave') {
      s.aiUrl = root.querySelector('.ai-url').value.trim(); save(); toast('Сохранено');
    } else if (act === 'aitest') {
      s.aiUrl = root.querySelector('.ai-url').value.trim(); save();
      t.textContent = '…';
      try { await aiPing(); toast('ИИ-прокси работает ✓'); } catch (err) { toast(`Ошибка: ${err.message}`); }
      t.textContent = 'Проверить';
    } else if (act === 'backup') {
      download(`moneta-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(S), 'application/json');
    } else if (act === 'restore') {
      const f = await pickFile('.json,application/json');
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (!data.v || !Array.isArray(data.ops)) throw new Error('не похоже на копию Монеты');
        if (await confirmBox(`В копии ${data.ops.length} операций. Заменить текущие данные?`, 'Заменить')) replaceState(data);
      } catch (err) { toast(`Ошибка: ${err.message}`); }
    } else if (act === 'csv') csvExport();
    else if (act === 'import') {
      const f = await pickFile('.csv,.txt,text/csv');
      if (!f) return;
      const ops = csvToOps(parseCSV(await f.text()));
      const { added, skipped } = addToInbox(ops, 'import');
      toast(`В «Новые операции»: ${added}${skipped ? `, дублей пропущено: ${skipped}` : ''}`);
      if (added) nav('inbox');
    } else if (act === 'reset') {
      if (await confirmBox('Удалить ВСЕ операции, счета и настройки? Сначала сделайте резервную копию.', 'Удалить всё')) resetAll();
    }
  };
}

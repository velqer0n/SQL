// Голосовой ввод: «кофе 1500, такси 2000» → две записи.
import { S, save, cat, catsOf, fmt, addOp, accCur, acc, today } from './store.js';
import { catPickItems, catFullName } from './store.js';
import { parseSpeech } from './parse.js';
import { sheet, esc, pick, toast, vibrate } from './ui.js';
import { aiParse } from './ai.js';

// В Android-приложении — системное распознавание Google (WebView его не умеет).
const NATIVE = window.MonetaAndroid && window.MonetaAndroid.startVoice ? window.MonetaAndroid : null;
const SR = NATIVE ? null : window.SpeechRecognition || window.webkitSpeechRecognition;
export const voiceSupported = !!SR || !!NATIVE;

export function startVoiceFlow(onSaved, { autoStart = false } = {}) {
  let rec = null, listening = false, finalText = '', interim = '';
  let items = [];
  let account = S.settings.defaultAccount && acc(S.settings.defaultAccount) ? S.settings.defaultAccount : S.accounts[0]?.id;

  const s = sheet({ title: 'Запись голосом', full: true });
  const body = s.body;

  function render() {
    body.innerHTML = `
      <div class="voice-box">
        <p class="muted center">${NATIVE ? 'Нажмите на микрофон и говорите.<br>Например: «кофе 1500, такси 2000, продукты в Магнуме 8 тысяч»' : SR ? 'Удерживайте кнопку и говорите, отпустите — готово.<br>Например: «кофе 1500, такси 2000, продукты в Магнуме 8 тысяч»' : 'Браузер не поддерживает распознавание речи. Используйте Chrome на Android — или напишите текстом ниже.'}</p>
        ${SR || NATIVE ? `<button class="mic ${listening ? 'on' : ''}" aria-label="Говорить">🎤</button>` : ''}
        <div class="transcript ${listening ? 'live' : ''}">${esc(finalText)} <span class="muted">${esc(interim)}</span></div>
        <textarea class="input" rows="2" placeholder="…или напишите: обед 2500, бензин 10000">${esc(finalText)}</textarea>
        <div class="row gap"><button class="btn ghost grow" data-act="parse">Распознать</button>${S.settings.aiUrl ? '<button class="btn ghost grow" data-act="ai">✨ Умный разбор</button>' : ''}</div>
      </div>
      ${items.length ? `
        <div class="field-row" data-act="account"><span class="lbl">Счёт</span><span class="val">${acc(account)?.icon || ''} ${esc(acc(account)?.name || '')}</span><span class="chev">›</span></div>
        <div class="sec-title">Будет записано · ${items.length}</div>
        <div class="list">${items.map((it, i) => {
          const c = cat(it.category);
          return `<div class="v-item">
            <button class="ic" data-cat="${i}" style="background:${c?.color || '#777'}">${c?.icon || '❔'}</button>
            <div class="grow"><input class="input slim" data-name="${i}" value="${esc(it.name)}" placeholder="Название"><small class="muted">${esc(c?.name || '')} · ${it.type === 'inc' ? 'доход' : 'расход'}</small></div>
            <input class="input slim amt-in" data-amt="${i}" inputmode="decimal" value="${it.amount}">
            <button class="icon-btn" data-del="${i}">✕</button>
          </div>`;
        }).join('')}</div>
        <button class="btn primary wide mt" data-act="save">Сохранить все · ${items.length}</button>` : ''}`;
    const mic = body.querySelector('.mic');
    if (mic && NATIVE) mic.onclick = () => { vibrate(25); NATIVE.startVoice(); };
    else if (mic) {
      mic.onpointerdown = (e) => { e.preventDefault(); start(); };
      mic.onpointerup = mic.onpointerleave = mic.onpointercancel = () => { if (listening) stop(); };
      mic.oncontextmenu = (e) => e.preventDefault();
    }
  }

  function start() {
    if (!SR || listening) return;
    rec = new SR();
    rec.lang = 'ru-RU';
    rec.interimResults = true;
    rec.continuous = true;
    finalText = ''; interim = '';
    rec.onresult = (e) => {
      interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += `${e.results[i][0].transcript} `;
        else interim += e.results[i][0].transcript;
      }
      const tr = body.querySelector('.transcript');
      if (tr) tr.innerHTML = `${esc(finalText)} <span class="muted">${esc(interim)}</span>`;
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') toast('Разрешите доступ к микрофону'); };
    rec.onend = () => {
      listening = false;
      finalText = `${finalText} ${interim}`.trim(); interim = '';
      if (finalText) { items = parseSpeech(finalText); if (!items.length) toast('Не нашёл сумм — скажите, например, «кофе 1500»'); }
      render();
    };
    try {
      rec.start(); listening = true; vibrate(25);
      body.querySelector('.mic')?.classList.add('on');
      body.querySelector('.transcript')?.classList.add('live');
    } catch (err) { console.warn(err); }
  }
  function stop() { try { rec && rec.stop(); } catch { /* уже остановлен */ } }

  body.addEventListener('click', async (e) => {
    const t = e.target.closest('button, [data-act]');
    if (!t) return;
    if (t.dataset.del) { items.splice(+t.dataset.del, 1); render(); return; }
    if (t.dataset.cat) {
      const it = items[+t.dataset.cat];
      const v = await pick('Категория', catPickItems(it.type), it.category);
      if (v) { it.category = v; render(); }
      return;
    }
    const act = t.dataset.act;
    if (act === 'parse') {
      finalText = body.querySelector('textarea').value.trim();
      items = parseSpeech(finalText);
      if (!items.length) toast('Не нашёл сумм. Пример: «обед 2500»');
      render();
    } else if (act === 'ai') {
      finalText = body.querySelector('textarea').value.trim();
      if (!finalText) return;
      t.disabled = true; t.textContent = '…думаю';
      try {
        const ops = await aiParse(finalText);
        items = ops.map((o) => ({ name: o.merchant, amount: o.amount, type: o.type, category: o.category }));
      } catch (err) { toast(`Ошибка ИИ: ${err.message}`); }
      render();
    } else if (act === 'account') {
      const v = await pick('Счёт', S.accounts.map((x) => ({ value: x.id, label: x.name, icon: x.icon, color: x.color })), account);
      if (v) { account = v; render(); }
    } else if (act === 'save') {
      body.querySelectorAll('[data-name]').forEach((inp) => { items[+inp.dataset.name].name = inp.value.trim(); });
      body.querySelectorAll('[data-amt]').forEach((inp) => { items[+inp.dataset.amt].amount = parseFloat(inp.value.replace(',', '.')) || 0; });
      const ok = items.filter((i) => i.amount > 0);
      for (const it of ok) addOp({ type: it.type, amount: it.amount, account, category: it.category, date: today(), note: it.name, source: 'voice' });
      save();
      s.close();
      toast(`Записано: ${ok.length} · ${fmt(ok.reduce((a, b) => a + b.amount, 0), accCur(account))}`);
      onSaved && onSaved();
    }
  });

  if (NATIVE) {
    window.Moneta.onVoice = (text) => {
      if (!document.body.contains(body)) return;
      finalText = String(text || '').trim();
      items = parseSpeech(finalText);
      if (finalText && !items.length) toast('Не нашёл сумм — скажите, например, «кофе 1500»');
      render();
    };
  }
  render();
  if (autoStart && SR) setTimeout(start, 300);
  if (autoStart && NATIVE) setTimeout(() => NATIVE.startVoice(), 300);
}

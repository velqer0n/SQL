// Маленькие помощники интерфейса: экранирование, тосты, нижние шторки.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function toast(msg, action) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  document.body.appendChild(el);
  if (action) el.querySelector('button').onclick = () => { action.fn(); el.remove(); };
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, action ? 5000 : 2600);
}

// Нижняя шторка. Кнопка «Назад» на телефоне закрывает верхнюю шторку.
const stack = [];
window.addEventListener('popstate', () => { const top = stack.pop(); if (top) top(); });

export function sheet({ title = '', html = '', onMount, full = false, cls = '' } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-bg"></div>
    <div class="sheet ${full ? 'full' : ''} ${cls}">
      <div class="sheet-head">
        <button class="icon-btn sheet-close" aria-label="Закрыть">✕</button>
        <div class="sheet-title">${esc(title)}</div>
      </div>
      <div class="sheet-body">${html}</div>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('no-scroll');
  const close = () => {
    wrap.classList.remove('open');
    setTimeout(() => { wrap.remove(); if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('no-scroll'); }, 220);
  };
  history.pushState({ sheet: stack.length + 1 }, '');
  stack.push(close);
  let closing = false;
  const closeAndBack = () => {
    if (closing) return; closing = true;
    if (stack[stack.length - 1] === close && history.state && history.state.sheet) history.back();
    else { const i = stack.indexOf(close); if (i >= 0) stack.splice(i, 1); close(); }
  };
  wrap.querySelector('.sheet-bg').onclick = closeAndBack;
  wrap.querySelector('.sheet-close').onclick = closeAndBack;
  requestAnimationFrame(() => wrap.classList.add('open'));
  const body = wrap.querySelector('.sheet-body');
  if (onMount) onMount(body, closeAndBack, wrap);
  return { body, close: closeAndBack, wrap };
}

export function confirmBox(text, okLabel = 'Удалить') {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet({
      title: 'Подтвердите',
      html: `<p class="muted pad">${esc(text)}</p><div class="row gap pad"><button class="btn ghost grow" data-a="no">Отмена</button><button class="btn danger grow" data-a="yes">${esc(okLabel)}</button></div>`,
      onMount(body, close) {
        body.onclick = (e) => {
          const a = e.target.closest('[data-a]')?.dataset.a;
          if (!a) return;
          done = true; resolve(a === 'yes'); close();
        };
      },
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(s.wrap)) { obs.disconnect(); if (!done) resolve(false); } });
    obs.observe(document.body, { childList: true });
  });
}

// Выбор из списка: items = [{value, label, icon, color, sub}]
export function pick(title, items, current) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet({
      title,
      html: `<div class="list">${items.map((it) => `
        <button class="list-item ${it.value === current ? 'sel' : ''}" data-v="${esc(it.value)}">
          ${it.icon ? `<span class="ic" style="background:${it.color || 'var(--surface2)'}">${it.icon}</span>` : ''}
          <span class="grow"><b>${esc(it.label)}</b>${it.sub ? `<small class="muted">${esc(it.sub)}</small>` : ''}</span>
          ${it.value === current ? '<span class="check">✓</span>' : ''}
        </button>`).join('')}</div>`,
      onMount(body, close) {
        body.onclick = (e) => {
          const b = e.target.closest('[data-v]');
          if (!b) return;
          done = true; resolve(items.find((i) => String(i.value) === b.dataset.v)?.value); close();
        };
      },
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(s.wrap)) { obs.disconnect(); if (!done) resolve(undefined); } });
    obs.observe(document.body, { childList: true });
  });
}

export function prompt2(title, value = '', { placeholder = '', type = 'text' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet({
      title,
      html: `<div class="pad"><input class="input" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"><button class="btn primary wide mt">Готово</button></div>`,
      onMount(body, close) {
        const inp = body.querySelector('input');
        setTimeout(() => inp.focus(), 250);
        const ok = () => { done = true; resolve(inp.value.trim()); close(); };
        body.querySelector('button').onclick = ok;
        inp.onkeydown = (e) => { if (e.key === 'Enter') ok(); };
      },
    });
    const obs = new MutationObserver(() => { if (!document.body.contains(s.wrap)) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

export function vibrate(ms = 12) { try { navigator.vibrate && navigator.vibrate(ms); } catch { /* нет вибро */ } }

// Сжать фото до maxSide и вернуть {dataUrl, base64, mediaType}
export function compressImage(file, maxSide = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL('image/jpeg', quality);
      URL.revokeObjectURL(url);
      resolve({ dataUrl, base64: dataUrl.split(',')[1], mediaType: 'image/jpeg' });
    };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

export function pickFile(accept, capture) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = accept;
    if (capture) inp.capture = capture;
    inp.onchange = () => resolve(inp.files[0] || null);
    inp.click();
  });
}

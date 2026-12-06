// Роутер, нижняя навигация, кнопка «＋», приём текста из «Поделиться».
import { S, save, processRecurring, onChange } from './store.js';
import { renderHome } from './home.js';
import { renderOps } from './ops.js';
import { renderAccounts } from './accounts.js';
import { renderStats } from './stats.js';
import { renderCats } from './cats.js';
import { renderInbox, ingestText } from './inbox.js';
import { renderMore, renderSettings, renderRecurring, renderRules } from './more.js';
import { openEditor } from './add.js';
import { renderGoals } from './goals.js';
import { toast, vibrate } from './ui.js';

const ROUTES = {
  home: renderHome, ops: renderOps, accounts: renderAccounts, more: renderMore,
  stats: renderStats, cats: renderCats, inbox: renderInbox,
  settings: renderSettings, recurring: renderRecurring, rules: renderRules, goals: renderGoals,
};
const TAB_OF = { goals: 'more', stats: 'more', cats: 'more', inbox: 'more', settings: 'more', recurring: 'more', rules: 'more' };
const BACK_TO_MORE = new Set(['stats', 'cats', 'inbox']);

let current = 'home';

function nav(route, { push = true } = {}) {
  if (!ROUTES[route]) route = 'home';
  current = route;
  const fresh = document.createElement('main');
  fresh.id = 'view';
  fresh.className = `view view-${route}`;
  document.getElementById('view').replaceWith(fresh);
  ROUTES[route](fresh, nav);
  if (BACK_TO_MORE.has(route)) {
    const head = fresh.querySelector('.page-head');
    if (head && !head.querySelector('[data-back]')) {
      const b = document.createElement('button');
      b.className = 'icon-btn'; b.textContent = '‹';
      b.onclick = () => nav('more');
      head.prepend(b);
    }
  }
  document.querySelectorAll('.nav-btn').forEach((b) => b.classList.toggle('on', b.dataset.route === (TAB_OF[route] || route)));
  const badge = document.querySelector('.nav-badge');
  if (badge) { badge.textContent = S.inbox.length; badge.hidden = !S.inbox.length; }
  if (push && location.hash !== `#${route}`) history.replaceState(history.state, '', `#${route}`);
  window.scrollTo(0, 0);
}

export const rerender = () => {
  const y = window.scrollY;
  nav(current, { push: false });
  window.scrollTo(0, y);
};

// нижняя навигация
document.querySelectorAll('.nav-btn').forEach((b) => { b.onclick = () => nav(b.dataset.route); });

// ＋ : нажатие — новая операция, удержание — голос
const fab = document.getElementById('fab');
let pressTimer = null, longPressed = false;
fab.addEventListener('pointerdown', () => {
  longPressed = false;
  pressTimer = setTimeout(async () => {
    longPressed = true; vibrate(30);
    const { startVoiceFlow } = await import('./voice.js');
    startVoiceFlow(rerender, { autoStart: false });
  }, 450);
});
['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => fab.addEventListener(ev, () => clearTimeout(pressTimer)));
fab.addEventListener('click', () => { if (!longPressed) openEditor({}, { onSaved: rerender }); });
fab.addEventListener('contextmenu', (e) => e.preventDefault());

// Мост для будущей Android-обёртки: она будет вызывать window.Moneta.addNotification(text, packageName)
// Android-приложение вызывает window.Moneta.addNotification(text, packageName, postTime).
async function notifyOps(list) {
  let saved = [], inbox = 0;
  for (const n of list) {
    const r = await ingestText(n.text, 'bank', { auto: true, when: n.time || 0 });
    if (r.saved) saved = saved.concat(r.saved); else inbox += r.added;
  }
  if (saved.length === 1) {
    const o = saved[0];
    toast(`Записано: ${o.note || 'операция'} · ${o.amount}`, { label: 'Изменить', fn: () => openEditor(o, { onSaved: rerender }) });
  } else if (saved.length) toast(`Из банка записано операций: ${saved.length}`, { label: 'Смотреть', fn: () => nav('ops') });
  else if (inbox) toast(`Новых операций из банка: ${inbox}`);
  if (saved.length || inbox) { rerender(); updateWidget(); }
}
window.Moneta = {
  addNotification(text, pkg = '', time = 0) { return notifyOps([{ text: `${text}`, pkg, time }]); },
  onVoice: null,
};

const A = window.MonetaAndroid;
export const isAndroidApp = !!A;
function pullPending() {
  if (!A) return;
  try {
    const list = JSON.parse(A.takePending() || '[]');
    if (list.length) notifyOps(list);
  } catch (e) { console.warn(e); }
}
export function updateWidget() {
  if (!A || !A.updateWidget) return;
  try {
    const now = new Date();
    const from = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const dayIso = `${from.slice(0, 8)}${String(now.getDate()).padStart(2, '0')}`;
    let month = 0, day = 0;
    for (const o of S.ops) if (o.type === 'exp' && o.date >= from) { month += o.amount; if (o.date === dayIso) day += o.amount; }
    const f = (n) => `${Math.round(n).toLocaleString('ru-RU')} ${S.settings.currency === 'KZT' ? '₸' : S.settings.currency}`;
    A.updateWidget(f(day), f(month));
  } catch (e) { console.warn(e); }
}
window.Moneta.pull = pullPending;
document.addEventListener('visibilitychange', () => { if (!document.hidden) pullPending(); else updateWidget(); });
onChange(() => { clearTimeout(updateWidget._t); updateWidget._t = setTimeout(updateWidget, 1500); });

async function handleLaunchParams() {
  const p = new URLSearchParams(location.search);
  const shared = [p.get('title'), p.get('text'), p.get('url')].filter(Boolean).join('\n').trim();
  const action = p.get('action');
  if (shared || action) history.replaceState(null, '', location.pathname + location.hash);
  if (shared) {
    const { added, skipped } = await ingestText(shared, 'bank');
    toast(added ? `Добавлено в «Новые операции»: ${added}` : skipped ? 'Эта операция уже есть' : 'Сумма не найдена в тексте');
    nav('inbox');
    return true;
  }
  if (action === 'add') openEditor({}, { onSaved: rerender });
  if (action === 'voice') { const { startVoiceFlow } = await import('./voice.js'); startVoiceFlow(rerender, { autoStart: true }); }
  if (action === 'receipt') { const { startReceiptFlow } = await import('./receipt.js'); startReceiptFlow(rerender); }
  return false;
}

window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (r !== current && ROUTES[r]) nav(r, { push: false }); });

processRecurring();
onChange(() => { const badge = document.querySelector('.nav-badge'); if (badge) { badge.textContent = S.inbox.length; badge.hidden = !S.inbox.length; } });
const startRoute = (location.hash || '#home').slice(1);
nav(ROUTES[startRoute] ? startRoute : 'home', { push: false });
handleLaunchParams();

if (!S.settings.onboarded) {
  S.settings.onboarded = true; save();
  setTimeout(() => toast('Добро пожаловать! Нажмите «＋», удерживайте его для голоса.'), 600);
}

pullPending();
updateWidget();

if ('serviceWorker' in navigator && location.protocol !== 'file:' && !A) {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
}

window.addEventListener('focus', () => { processRecurring(); });

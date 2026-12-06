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
import { toast, vibrate } from './ui.js';

const ROUTES = {
  home: renderHome, ops: renderOps, accounts: renderAccounts, more: renderMore,
  stats: renderStats, cats: renderCats, inbox: renderInbox,
  settings: renderSettings, recurring: renderRecurring, rules: renderRules,
};
const TAB_OF = { stats: 'more', cats: 'more', inbox: 'more', settings: 'more', recurring: 'more', rules: 'more' };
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
window.Moneta = {
  async addNotification(text, pkg = '') {
    const r = await ingestText(`${text}`, 'bank');
    if (r.added) { toast('Новая операция из банка'); rerender(); }
    return r;
  },
};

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

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
}

window.addEventListener('focus', () => { processRecurring(); });

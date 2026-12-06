// Всё состояние приложения — в localStorage, на телефоне.
import { defaultCategories, CURRENCIES, DEFAULTS_VERSION } from './defaults.js';

const KEY = 'moneta.v1';

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function fresh() {
  return {
    v: 1,
    settings: {
      currency: 'KZT',
      firstDay: 1,
      period: 'month',
      accountFilter: 'all',
      aiUrl: '',
      receiptEngine: 'free',
      bankAutoSave: true,
      defaultAccount: 'kaspi',
      rates: { KZT: 1, USD: 515, EUR: 545, RUB: 5.4, KGS: 5.9, UZS: 0.04, TRY: 15, CNY: 71, AED: 140, GBP: 650 },
      onboarded: false,
      defaultsVersion: DEFAULTS_VERSION,
    },
    accounts: [
      { id: 'kaspi', name: 'Kaspi Gold', icon: '💳', color: '#e53935', currency: 'KZT', start: 0, excluded: false, kw: ['kaspi', 'каспи'] },
      { id: 'cash', name: 'Наличные', icon: '💵', color: '#7cb342', currency: 'KZT', start: 0, excluded: false, kw: [] },
    ],
    categories: defaultCategories(),
    ops: [],
    inbox: [],
    rules: [],     // { id, match, category, type }
    storeRules: [], // { id, match, mode: 'single'|'split', category }
    recurring: [], // { id, every, next, auto, op }
    goals: [],     // { id, name, icon, target, saved, deadline, account }
    debts: [],     // { id, person, dir: 'they'|'me', amount, paid: [{date, amount}], due, note }
    tags: [],
  };
}

// Новые стартовые категории и слова приходят и к тем, кто уже пользуется приложением
function upgradeDefaults(s) {
  const defs = defaultCategories();
  const allDefaultKw = new Set(defs.flatMap((d) => d.kw));
  for (const d of defs) {
    const c = s.categories.find((x) => x.id === d.id);
    if (!c) { s.categories.push(d); continue; }
    // свои слова пользователя сохраняем, стандартные обновляем
    c.kw = [...new Set([...d.kw, ...(c.kw || []).filter((k) => !allDefaultKw.has(k))])];
    if (!c.parent && d.parent) c.parent = d.parent;
    if (c.receiptSingle === undefined) c.receiptSingle = d.receiptSingle;
  }
  s.settings.defaultsVersion = DEFAULTS_VERSION;
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.v) {
      const f = fresh();
      s.settings = { ...f.settings, ...s.settings, rates: { ...f.settings.rates, ...(s.settings || {}).rates } };
      for (const k of ['accounts', 'categories', 'ops', 'inbox', 'rules', 'storeRules', 'recurring', 'tags', 'goals', 'debts']) if (!Array.isArray(s[k])) s[k] = f[k];
      if ((s.settings.defaultsVersion || 1) < DEFAULTS_VERSION) upgradeDefaults(s);
      return s;
    }
  } catch (e) { console.warn(e); }
  return fresh();
}

export let S = load();

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
  } catch (e) {
    alert('Память браузера заполнена. Удалите старые фото чеков или сделайте экспорт.');
  }
  listeners.forEach((fn) => fn());
}

export function replaceState(next) {
  S = next;
  localStorage.setItem(KEY, JSON.stringify(S));
  location.reload();
}

export function resetAll() {
  localStorage.removeItem(KEY);
  location.reload();
}

// ---------- справочники ----------
export const acc = (id) => S.accounts.find((a) => a.id === id);
export const cat = (id) => S.categories.find((c) => c.id === id);
export const catsOf = (type, parent = null) =>
  S.categories.filter((c) => c.type === type && (c.parent || null) === parent).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
// Дерево для выбора: основная категория, под ней её подкатегории
export function catTree(type) {
  const out = [];
  for (const c of catsOf(type)) { out.push({ c, depth: 0 }); for (const sub of catsOf(type, c.id)) out.push({ c: sub, depth: 1 }); }
  return out;
}
export const catPickItems = (type) => catTree(type).map(({ c, depth }) => ({ value: c.id, label: depth ? `   ${c.name}` : c.name, icon: c.icon, color: c.color, sub: depth ? cat(c.parent)?.name : '' }));
export const catFullName = (id) => { const c = cat(id); if (!c) return ''; return c.parent && cat(c.parent) ? `${cat(c.parent).name} › ${c.name}` : c.name; };
export const topCat = (id) => { const c = cat(id); return c && c.parent ? cat(c.parent) || c : c; };
export const fallbackCat = (type) => (type === 'inc' ? 'other_inc' : 'other_exp');
export const curSym = (cur) => (CURRENCIES[cur] || { sym: cur }).sym;
export const accCur = (id) => (acc(id) || {}).currency || S.settings.currency;

// ---------- деньги ----------
export function toBase(amount, cur) {
  const base = S.settings.currency;
  if (!cur || cur === base) return amount;
  const r = S.settings.rates;
  return (amount * (r[cur] || 1)) / (r[base] || 1);
}

export function fmt(n, cur = S.settings.currency, { sign = false, dec } = {}) {
  const neg = n < 0;
  const abs = Math.abs(n);
  const d = dec ?? (abs % 1 > 0.004 ? 2 : 0);
  const s = abs.toLocaleString('ru-RU', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/ /g, ' ');
  const pre = neg ? '−' : sign ? '+' : '';
  return `${pre}${s} ${curSym(cur)}`;
}

export function balance(accId) {
  const a = acc(accId);
  if (!a) return 0;
  let b = +a.start || 0;
  for (const o of S.ops) {
    if (o.type === 'exp' && o.account === accId) b -= o.amount;
    else if (o.type === 'inc' && o.account === accId) b += o.amount;
    else if (o.type === 'tr') {
      if (o.account === accId) b -= o.amount;
      if (o.toAccount === accId) b += o.toAmount ?? o.amount;
    }
  }
  return b;
}

export function totalBalance() {
  return S.accounts.filter((a) => !a.excluded).reduce((s, a) => s + toBase(balance(a.id), a.currency), 0);
}

// ---------- даты ----------
export const pad = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
export const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return iso(d); };

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
export const monthName = (i) => MONTHS[i];

export function dateLabel(s, withWeekday = true) {
  const d = parseIso(s);
  const t = today();
  if (s === t) return 'Сегодня';
  if (s === addDays(t, -1)) return 'Вчера';
  const y = d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '';
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${y}${withWeekday ? `, ${WD[d.getDay()]}` : ''}`;
}

export function addPeriod(s, every, n = 1) {
  const d = parseIso(s);
  if (every === 'week') d.setDate(d.getDate() + 7 * n);
  else if (every === 'month') d.setMonth(d.getMonth() + n);
  else if (every === 'quarter') d.setMonth(d.getMonth() + 3 * n);
  else if (every === 'year') d.setFullYear(d.getFullYear() + n);
  return iso(d);
}

// Диапазон периода: kind = day|week|month|year|all, offset — сдвиг назад/вперёд.
export function periodRange(kind, offset = 0) {
  const now = new Date();
  let from, to, label;
  if (kind === 'day') {
    const d = new Date(now); d.setDate(d.getDate() + offset);
    from = to = iso(d); label = dateLabel(from);
  } else if (kind === 'week') {
    const d = new Date(now);
    const shift = (d.getDay() - S.settings.firstDay + 7) % 7;
    d.setDate(d.getDate() - shift + offset * 7);
    from = iso(d); to = addDays(from, 6);
    label = `${dateLabel(from, false)} – ${dateLabel(to, false)}`;
  } else if (kind === 'month') {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    from = iso(d); to = iso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    label = `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  } else if (kind === 'year') {
    const y = now.getFullYear() + offset;
    from = `${y}-01-01`; to = `${y}-12-31`; label = String(y);
  } else {
    from = '0000-01-01'; to = '9999-12-31'; label = 'За всё время';
  }
  return { from, to, label };
}

// ---------- операции ----------
// Части операции по категориям (чек с позициями раскладывается по своим категориям).
export function opParts(o) {
  if (o.items && o.items.length) {
    const pos = o.items.filter((i) => i.amount > 0);
    const sum = pos.reduce((s, i) => s + i.amount, 0) || 1;
    const k = o.amount / sum; // скидки распределяем по позициям пропорционально
    return pos.map((i) => ({ category: i.category || o.category, amount: i.amount * k }));
  }
  return [{ category: o.category, amount: o.amount }];
}

export function opsIn(range, { type, account } = {}) {
  const accF = account ?? S.settings.accountFilter;
  return S.ops.filter((o) => o.date >= range.from && o.date <= range.to
    && (!type || o.type === type)
    && (accF === 'all' ? !(acc(o.account) || {}).excluded || o.type === 'tr' : o.account === accF || o.toAccount === accF));
}

export function addOp(op) {
  const o = { id: uid(), created: Date.now(), tags: [], note: '', source: 'manual', ...op };
  o.amount = Math.round(o.amount * 100) / 100;
  S.ops.push(o);
  for (const t of o.tags || []) if (!S.tags.includes(t)) S.tags.push(t);
  return o;
}

export function learnRule(merchant, category, type) {
  const m = (merchant || '').toLowerCase().trim();
  if (m.length < 2) return;
  const ex = S.rules.find((r) => r.match === m && r.type === type);
  if (ex) ex.category = category;
  else S.rules.push({ id: uid(), match: m, category, type });
}

// Регулярные платежи: автоматические записываются сами, остальные ждут подтверждения.
export function processRecurring() {
  const t = today();
  let changed = false;
  for (const r of S.recurring) {
    if (!r.auto) continue;
    let guard = 0;
    while (r.next <= t && guard++ < 60) {
      addOp({ ...r.op, date: r.next, source: 'recurring', recurringId: r.id });
      r.next = addPeriod(r.next, r.every);
      changed = true;
    }
  }
  if (changed) save();
}

export function upcoming(days = 3) {
  const lim = addDays(today(), days);
  return S.recurring.filter((r) => r.next <= lim).sort((a, b) => a.next.localeCompare(b.next));
}

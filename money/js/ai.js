// Клиент к вашему ИИ-прокси (Cloudflare Worker из файла ai-worker.js).
// Ключ API хранится только в воркере, в браузер он не попадает.
import { S, cat, fallbackCat, today, acc } from './store.js';
import { categorize } from './parse.js';

function catList() {
  return S.categories.map((c) => ({ id: c.id, name: c.name, type: c.type, parent: c.parent ? cat(c.parent)?.name : undefined }));
}

async function call(payload) {
  const url = (S.settings.aiUrl || '').trim();
  if (!url) throw new Error('Не указан адрес ИИ-прокси (Ещё → Настройки)');
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) throw new Error(data.error ? String(data.error).slice(0, 200) : `HTTP ${res.status}`);
  return data;
}

const fixCat = (id, type, text) => (cat(id) && cat(id).type === type ? id : categorize(text, type) || fallbackCat(type));

export async function aiReceipt(base64, mediaType) {
  const r = await call({ task: 'receipt', image: base64, mediaType, categories: catList(), today: today() });
  return {
    store: r.store || 'Чек',
    date: /^\d{4}-\d{2}-\d{2}$/.test(r.date || '') ? r.date : today(),
    currency: (r.currency || S.settings.currency).toUpperCase(),
    total: +r.total || 0,
    items: (r.items || []).filter((i) => i && i.name).map((i) => ({
      name: i.name, qty: i.qty || '', amount: +i.amount || 0,
      category: fixCat(i.category, 'exp', i.name),
    })),
  };
}

export async function aiParse(text) {
  const r = await call({ task: 'parse', text, categories: catList(), accounts: S.accounts.map((a) => ({ id: a.id, name: a.name })), today: today() });
  return (r.operations || []).filter((o) => o && +o.amount > 0).map((o) => {
    const type = o.type === 'inc' ? 'inc' : 'exp';
    return {
      type, amount: +o.amount, currency: (o.currency || 'KZT').toUpperCase(), merchant: o.merchant || '',
      date: /^\d{4}-\d{2}-\d{2}$/.test(o.date || '') ? o.date : today(),
      account: acc(o.account) ? o.account : (S.settings.defaultAccount || S.accounts[0]?.id),
      category: fixCat(o.category, type, o.merchant),
      raw: o.raw || '',
    };
  });
}

export async function aiPing() {
  return call({ task: 'ping' });
}

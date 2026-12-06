// Разбор текста: суммы, категории, уведомления банков, выписки, голос.
import { S, cat, fallbackCat, today, iso, pad } from './store.js';

// ---------- категория по тексту ----------
// only — ограничить выбор этими категориями (и их подкатегориями), fallback — что вернуть, если не нашли
export function categorize(text, type = 'exp', { only, fallback, byPosition = false } = {}) {
  const t = ` ${(text || '').toLowerCase().replace(/ё/g, 'е')} `;
  const ok = (id) => { if (!only) return true; const c = cat(id); return c && (only.includes(c.id) || (c.parent && only.includes(c.parent))); };
  // 1) правила, которые приложение запомнило после ваших правок
  let best = null;
  for (const r of S.rules) {
    if (r.type === type && t.includes(r.match) && cat(r.category) && ok(r.category) && (!best || r.match.length > best.len)) {
      best = { id: r.category, len: r.match.length + 100 };
    }
  }
  if (best) return best.id;
  // 2) ключевые слова категорий (самое длинное совпадение побеждает)
  for (const c of S.categories) {
    if (c.type !== type || !ok(c.id)) continue;
    for (const k of c.kw || []) {
      const kk = k.toLowerCase().replace(/ё/g, 'е');
      if (!kk) continue;
      const pos = t.indexOf(kk);
      if (pos < 0) continue;
      // для позиций чека важнее первое слово («Чипсы со сметаной» — это чипсы), иначе — самое длинное совпадение
      const child = c.parent ? 1 : 0; // при равенстве точнее подкатегория
      const better = !best || (byPosition
        ? pos < best.pos || (pos === best.pos && (kk.length > best.len || (kk.length === best.len && child > best.child)))
        : kk.length > best.len || (kk.length === best.len && child > best.child));
      if (better) best = { id: c.id, len: kk.length, pos, child };
    }
  }
  return best ? best.id : (fallback || fallbackCat(type));
}

// ---------- числа ----------
export function parseNum(s) {
  if (s == null) return NaN;
  let x = String(s).replace(/[\s  ]/g, '').replace(/[₸$€₽]|kzt|тг|тенге/gi, '');
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(x)) x = x.replace(/\./g, '').replace(',', '.'); // 1.234,56
  else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(x)) x = x.replace(/,/g, '');              // 1,234.56
  else x = x.replace(',', '.');
  return parseFloat(x);
}

const CUR_RE = '(?:₸|тг\\.?|тенге|kzt|\\$|usd|€|eur|₽|rub|руб\\.?)';
const NUM_RE = '\\d{1,3}(?:[ \\u00a0\\u202f]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';

function curOf(s) {
  s = (s || '').toLowerCase();
  if (/\$|usd/.test(s)) return 'USD';
  if (/€|eur/.test(s)) return 'EUR';
  if (/₽|rub|руб/.test(s)) return 'RUB';
  return 'KZT';
}

// Найти дату в тексте: 06.12.2026, 06.12.26, 6 декабря
const MON = { янв: 1, фев: 2, мар: 3, апр: 4, мая: 5, май: 5, июн: 6, июл: 7, авг: 8, сен: 9, окт: 10, ноя: 11, дек: 12 };
export function findDate(s) {
  let m = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})\b/);
  if (m) {
    let y = +m[3]; if (y < 100) y += 2000;
    return `${y}-${pad(+m[2])}-${pad(+m[1])}`;
  }
  m = s.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.toLowerCase().match(/\b(\d{1,2})\s+(янв|фев|мар|апр|мая|май|июн|июл|авг|сен|окт|ноя|дек)[а-я]*\.?(?:\s+(\d{4}))?/);
  if (m) return `${m[3] || new Date().getFullYear()}-${pad(MON[m[2]])}-${pad(+m[1])}`;
  return null;
}

// ---------- уведомления и SMS банков ----------
const EXP_WORDS = /(покупк|оплат|списан|снят|платеж|платёж|перевод(?!\s+от)|отправлен|purchase|payment|withdraw|debit|оплачено|погашени|комисси)/i;
const INC_WORDS = /(пополнен|зачислен|поступлен|получен|перевод\s+от|вам перевел|вернули|возврат|кэшбэк|кешбэк|cashback|вознагражд|зарплат|income|credit(?!\s*card))/i;

function guessAccount(text) {
  const t = text.toLowerCase();
  let best = null;
  for (const a of S.accounts) {
    const words = [...(a.kw || []), a.name.toLowerCase()];
    for (const w of words) if (w && t.includes(w.toLowerCase()) && (!best || w.length > best.len)) best = { id: a.id, len: w.length };
    if (a.mask && t.includes(a.mask)) return a.id;
  }
  return best ? best.id : (S.settings.defaultAccount && S.accounts.some((a) => a.id === S.settings.defaultAccount) ? S.settings.defaultAccount : S.accounts[0]?.id);
}

const W = (words) => new RegExp(`(?<![\\p{L}\\d])(?:${words})(?![\\p{L}])`, 'giu');
const NOISE = W('покупка|оплата|списание|платеж|платёж|пополнение|зачисление|перевод|успешн\\p{L}*|на сумму|сумма|карт\\p{L}*|card|kaspi gold|kaspi|halyk|freedom|jusan|bcc|forte|по карте|вы получили|получен\\p{L}*|вам|с карты|на карту|тенге|тг|kzt');

function cleanMerchant(s) {
  return s
    .replace(new RegExp(`(${NUM_RE})\\s*${CUR_RE}?`, 'gi'), ' ')
    .replace(/(баланс|доступно|остаток|available|balance)[\s\S]*$/i, '')
    .replace(/\*+\d{2,4}|\d{2}:\d{2}(:\d{2})?/g, ' ')
    .replace(/\d{1,2}[./]\d{1,2}[./]\d{2,4}/g, ' ')
    .replace(NOISE, ' ')
    .replace(/^[\s:.,;—–-]+|[\s:.,;—–-]+$/g, '')
    .replace(/\s+[.,:;]+(?=\s|$)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// Одна строка уведомления → операция (или null)
export function parseBankLine(line) {
  const text = line.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const re = new RegExp(`([+\\-−]?)\\s*(${NUM_RE})\\s*(${CUR_RE})`, 'i');
  let m = text.match(re);
  let amount, cur, signCh = '';
  if (m) { signCh = m[1]; amount = parseNum(m[2]); cur = curOf(m[3]); }
  else {
    const m2 = text.match(new RegExp(`(?:сумм[аеу]|на)\\s*:?\\s*(${NUM_RE})`, 'i'));
    if (!m2) return null;
    amount = parseNum(m2[1]); cur = 'KZT';
  }
  if (!amount || amount <= 0) return null;

  let type = null;
  if (signCh === '+') type = 'inc';
  else if (signCh === '-' || signCh === '−') type = 'exp';
  else if (/перевод/i.test(text) && /\sот\s+[A-ZА-ЯЁ]/.test(text)) type = 'inc';
  else if (INC_WORDS.test(text) && !/покупк|оплат/i.test(text)) type = 'inc';
  else if (EXP_WORDS.test(text)) type = 'exp';
  else type = 'exp';

  let merchant = '';
  const from = text.match(/от\s+([A-ZА-ЯЁ][\wА-Яа-яЁё.]*(?:\s+[A-ZА-ЯЁ][\wА-Яа-яЁё.]*)?)/);
  if (type === 'inc' && from) merchant = `от ${from[1]}`;
  else merchant = cleanMerchant(text);
  if (merchant.length > 60) merchant = merchant.slice(0, 60);

  const kind = /перевод/i.test(text) ? (type === 'inc' ? 'Перевод' : 'Перевод') : /снят/i.test(text) ? 'Снятие' : '';
  if (merchant) merchant = merchant[0].toUpperCase() + merchant.slice(1);
  const title = merchant || kind || (type === 'inc' ? 'Пополнение' : 'Покупка');

  return {
    type,
    amount,
    currency: cur,
    merchant: title,
    date: findDate(text) || today(),
    account: guessAccount(text),
    category: categorize(`${text} ${title}`, type),
    raw: line.trim(),
  };
}

// Несколько уведомлений, вставленных подряд
export function parseBankText(text) {
  const blocks = text.split(/\n\s*\n/).flatMap((b) => {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    const withAmount = lines.filter((l) => new RegExp(`(${NUM_RE})\\s*${CUR_RE}`, 'i').test(l));
    // если в блоке несколько строк с суммами — это разные операции
    if (withAmount.length > 1) return lines;
    return [lines.join(' ')];
  });
  const out = [];
  for (const b of blocks) {
    const op = parseStatementLine(b) || parseBankLine(b);
    if (op) out.push(op);
  }
  return out;
}

// Строка выписки Kaspi: "06.12.26 - 4 890,00 ₸ Покупки Magnum"
export function parseStatementLine(line) {
  const m = line.match(/^(\d{2}\.\d{2}\.\d{2,4})\s+([+\-−])\s*([\d\s ]+[.,]\d{2})\s*₸?\s+(Покупки|Пополнения|Переводы|Снятия|Разное|Платежи|Покупка|Пополнение|Перевод|Снятие|Платеж)?\s*(.*)$/i);
  if (!m) return null;
  const type = m[2] === '+' ? 'inc' : 'exp';
  const amount = parseNum(m[3]);
  const kind = m[4] || '';
  const merchant = (m[5] || kind).trim() || kind;
  return {
    type, amount, currency: 'KZT',
    merchant,
    date: findDate(m[1]) || today(),
    account: guessAccount(`kaspi ${line}`),
    category: categorize(`${kind} ${merchant}`, type),
    raw: line.trim(),
  };
}

// ---------- CSV ----------
export function parseCSV(text) {
  const first = text.split('\n')[0];
  const delim = [';', ',', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch !== '\r') cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// CSV-таблица → операции (угадываем колонки даты, суммы, описания, категории)
export function csvToOps(rows) {
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.toLowerCase());
  const find = (re) => head.findIndex((h) => re.test(h));
  let iDate = find(/дата|date/), iAmt = find(/сумм|amount|сума/), iDesc = find(/описан|коммент|назнач|description|note|merchant|детал/);
  const iCat = find(/категор|category/), iType = find(/тип|type/);
  const body = head.some((h) => /[a-zа-я]/.test(h)) ? rows.slice(1) : rows;
  if (iDate < 0) iDate = body[0].findIndex((c) => findDate(c));
  if (iAmt < 0) iAmt = body[0].findIndex((c, i) => i !== iDate && !isNaN(parseNum(c)));
  if (iDesc < 0) iDesc = body[0].reduce((best, c, i) => (i !== iDate && i !== iAmt && c.length > (body[0][best] || '').length ? i : best), -1);
  const out = [];
  for (const r of body) {
    const raw = parseNum(r[iAmt]);
    if (!raw) continue;
    const desc = (r[iDesc] || '').trim();
    let type = raw < 0 ? 'exp' : 'inc';
    if (iType >= 0) { const t = (r[iType] || '').toLowerCase(); if (/расх|exp|спис/.test(t)) type = 'exp'; else if (/дох|inc|попол/.test(t)) type = 'inc'; }
    else if (raw > 0 && !/попол|зачисл|возврат|от /i.test(desc) && body.every((x) => parseNum(x[iAmt]) >= 0)) type = 'exp';
    const catName = iCat >= 0 ? (r[iCat] || '').trim().toLowerCase() : '';
    const byName = catName && S.categories.find((c) => c.type === type && c.name.toLowerCase() === catName);
    out.push({
      type, amount: Math.abs(raw), currency: 'KZT', merchant: desc || 'Без описания',
      date: findDate(r[iDate] || '') || today(),
      account: guessAccount(desc),
      category: byName ? byName.id : categorize(`${desc} ${catName}`, type),
      raw: r.join(' | '),
    });
  }
  return out;
}

// ---------- голос: «кофе 1500, такси 2000» ----------
const UNITS = { ноль: 0, один: 1, одна: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15, шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20, тридцать: 30, сорок: 40, пятьдесят: 50, шестьдесят: 60, семьдесят: 70, восемьдесят: 80, девяносто: 90, сто: 100, двести: 200, триста: 300, четыреста: 400, пятьсот: 500, шестьсот: 600, семьсот: 700, восемьсот: 800, девятьсот: 900, полторы: 1.5, полтора: 1.5 };

function wordsToDigits(s) {
  // «две тысячи пятьсот» → «2500», «3 тысячи» → «3000», «1,5к» → «1500»
  const tokens = s.split(/(\s+)/);
  const out = [];
  let acc = null; // {total, cur}
  const flush = () => { if (acc) { out.push(String(acc.total + acc.cur)); acc = null; } };
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) { if (!acc) out.push(tok); continue; }
    const w = tok.toLowerCase();
    const num = /^\d+([.,]\d+)?$/.test(w) ? parseFloat(w.replace(',', '.')) : UNITS[w];
    if (num !== undefined) {
      if (!acc) acc = { total: 0, cur: 0 };
      if (/^\d/.test(w) && acc.cur && acc.cur % 1000 !== 0 && num < 1000) { flush(); out.push(' '); acc = { total: 0, cur: 0 }; }
      acc.cur += num;
    } else if (/^тысяч/.test(w) || w === 'тыс' || w === 'тыс.' || w === 'к') {
      if (!acc) acc = { total: 0, cur: 1 };
      acc.total += (acc.cur || 1) * 1000; acc.cur = 0;
    } else if (/^миллион/.test(w) || w === 'млн') {
      if (!acc) acc = { total: 0, cur: 1 };
      acc.total += (acc.cur || 1) * 1e6; acc.cur = 0;
    } else { flush(); if (out.length && !/\s$/.test(out[out.length - 1])) out.push(' '); out.push(tok); }
  }
  flush();
  return out.join('').replace(/(\d)\s+(\d{3})(?!\d)/g, '$1$2').replace(/(\d+(?:[.,]\d+)?)\s*к\b/gi, (_, n) => String(parseFloat(n.replace(',', '.')) * 1000));
}

export function parseSpeech(text) {
  const norm = wordsToDigits(text.replace(/₸|тенге|тг/gi, ' '));
  const chunks = norm.split(/[,;\n]|\s+и\s+|\s+плюс\s+|\s+ещ[её]\s+|\.\s+/i).map((c) => c.trim()).filter(Boolean);
  const out = [];
  let pendingName = '';
  const clean = (n) => n.replace(W('за|на|потратил\\p{L}*|купил\\p{L}*|заплатил\\p{L}*|рублей|долларов|ещё|еще'), ' ').replace(/\s+/g, ' ').trim();
  const push = (name, amount) => {
    name = clean(`${pendingName} ${name}`); pendingName = '';
    const type = /зарплат|получил|доход|кэшбэк|кешбэк|вернули|возврат|перевели мне|аванс|преми/i.test(name) ? 'inc' : 'exp';
    if (amount > 0) out.push({ name: name ? name[0].toUpperCase() + name.slice(1) : '', amount, type, category: categorize(name, type) });
  };
  for (const ch of chunks) {
    const parts = [...ch.matchAll(/(\D*?)\s*(\d+(?:[.,]\d+)?)/g)];
    if (!parts.length) { pendingName = `${pendingName} ${ch}`.trim(); continue; }
    const tail = ch.slice(parts[parts.length - 1].index + parts[parts.length - 1][0].length).trim();
    if (parts.length === 1 && !parts[0][1].trim()) { push(tail, parseFloat(parts[0][2].replace(',', '.'))); continue; }
    parts.forEach((m, i) => push(i === parts.length - 1 && tail ? `${m[1]} ${tail}` : m[1], parseFloat(m[2].replace(',', '.'))));
  }
  return out;
}

// ---------- калькулятор ----------
export function calc(expr) {
  const s = String(expr).replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '.').replace(/\s/g, '');
  if (!s) return 0;
  if (!/^[\d.+\-*/]+$/.test(s)) return NaN;
  const toks = s.match(/\d*\.?\d+|[+\-*/]/g) || [];
  // сначала * и /, потом + и -
  const st = [];
  let op = '+';
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (/[+\-*/]/.test(t)) { op = t; continue; }
    const n = parseFloat(t);
    if (op === '+') st.push(n);
    else if (op === '-') st.push(-n);
    else if (op === '*') st.push(st.pop() * n);
    else if (op === '/') st.push(st.pop() / n);
  }
  const r = st.reduce((a, b) => a + b, 0);
  return Math.round(r * 100) / 100;
}

// ---------- дубли ----------
export function opKey(o) {
  return `${o.date}|${o.type}|${Math.round(o.amount * 100)}|${(o.merchant || o.note || '').toLowerCase().slice(0, 12)}`;
}
export function isDuplicate(o) {
  const k = opKey(o);
  return S.ops.some((x) => opKey({ ...x, merchant: x.note }) === k) || S.inbox.some((x) => opKey(x) === k);
}

export const nowDate = () => iso(new Date());

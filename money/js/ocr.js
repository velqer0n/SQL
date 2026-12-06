// Бесплатное распознавание чека прямо на телефоне (Tesseract.js, без сервера и без ключей).
// Первый раз скачивает ~15 МБ (программа + русский и английский словари), дальше берёт из кэша.
import { parseNum, findDate } from './parse.js';
import { today } from './store.js';

const CFG = window.MONETA_TESS || {
  script: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js',
  workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
};

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Нет интернета для первой загрузки распознавания'));
    document.head.appendChild(s);
  });
}

// Подготовка фото: крупнее, в оттенках серого, с усиленным контрастом — так буквы читаются лучше.
function prepare(dataUrl) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(2.2, 2000 / Math.max(img.width, img.height)) || 1;
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height);
      const px = d.data;
      let min = 255, max = 0;
      for (let i = 0; i < px.length; i += 4) {
        const v = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
        px[i] = v; if (v < min) min = v; if (v > max) max = v;
      }
      const range = Math.max(40, max - min);
      for (let i = 0; i < px.length; i += 4) {
        let v = ((px[i] - min) / range) * 255;
        v = v < 110 ? v * 0.6 : Math.min(255, v * 1.15); // тёмный текст темнее, фон светлее
        px[i] = px[i + 1] = px[i + 2] = v;
      }
      g.putImageData(d, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.src = dataUrl;
  });
}

let workerPromise = null;
async function getWorker(onProgress) {
  await loadScript(CFG.script);
  if (!workerPromise) {
    workerPromise = window.Tesseract.createWorker(['rus', 'eng'], 1, {
      workerPath: CFG.workerPath,
      corePath: CFG.corePath,
      ...(CFG.langPath ? { langPath: CFG.langPath } : {}),
      logger: (m) => onProgress && onProgress(m),
    });
  }
  return workerPromise;
}

export async function ocrImage(dataUrl, onProgress) {
  const worker = await getWorker(onProgress);
  await worker.setParameters({ preserve_interword_spaces: '1' });
  const { data } = await worker.recognize(await prepare(dataUrl));
  return data.text || '';
}

// ---------- текст чека → позиции ----------
const SERVICE = /(итог|всего|к оплате|сумма|ндс|налог|сдача|наличн|безнал|карт[аоы]|оплат|кассир|смена|чек|фиск|рнм|знм|инн|бин|ккм|ккт|тел\.?|www|http|спасибо|благодар|добро пожал|адрес|г\.\s|ул\.|номер|дата|время|оператор|терминал|банк|visa|master|код|qr|ofd|офд|покупк[аи]\s*$|продаж[аи]\s*$|приход|возврат прихода)/i;
const MONEY = /(-?\d{1,3}(?:[  ]\d{3})*(?:[.,]\d{1,2})|-?\d+(?:[.,]\d{1,2})?)\s*(?:₸|тг|т|kzt|eur|€|руб|р)?\.?\s*$/i;
const QTY = /(\d+(?:[.,]\d+)?)\s*(?:шт|кг|л|г|уп)?\.?\s*[xх*×]\s*(\d[\d  ]*(?:[.,]\d{1,2})?)(?:\s*=\s*(\d[\d  ]*(?:[.,]\d{1,2})?))?/i;

function cleanName(s) {
  return s
    .replace(/^\s*\d{1,3}[.)]\s+/, '')            // «1. »
    .replace(/^\s*\d{6,14}\s+/, '')               // штрихкод
    .replace(/[|_~=*#"«»]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s.,:;-]+|[\s.,:;-]+$/g, '')
    .trim();
}

const looksLikeName = (s) => (s.match(/[A-Za-zА-Яа-яЁё]/g) || []).length >= 3;

export function parseReceiptText(text) {
  const lines = text.split('\n')
    .map((l) => l.replace(/\s+/g, ' ').replace(/(\d)[,.]\s+(\d{2})(?!\d)/g, '$1,$2').replace(/-\s+(\d)/g, '-$1').trim())
    .filter(Boolean);
  // если в чеке суммы с копейками («450,00»), то «0,3» или «2» в конце строки — не цена
  const strict = lines.filter((l) => /\d[.,]\d{2}\s*\S{0,3}$/.test(l)).length >= 3;
  const moneyOf = (l) => { const m = l.match(MONEY); return m && (!strict || /[.,]\d{2}$/.test(m[1])) ? m : null; };
  let store = '';
  for (const l of lines.slice(0, 6)) {
    const n = l.replace(/^(тоо|ип|ао|too|llp)\s+/i, '').replace(/["«»]/g, '').trim();
    if (looksLikeName(n) && !/(чек|касс|бин|инн|адрес|тел|ул\.|фиск)/i.test(n)) { store = n; break; }
  }
  let total = 0;
  for (const l of lines) {
    if (/(итог|к оплате|всего)/i.test(l)) { const m = moneyOf(l); if (m) total = Math.abs(parseNum(m[1])); }
  }

  const items = [];
  let pendingName = '';
  for (const raw of lines) {
    const l = raw.replace(/\s*=\s*/g, ' = ');
    const isDiscount = /скидк|discount/i.test(l);
    if (SERVICE.test(l) && !isDiscount) { pendingName = ''; continue; }

    const q = l.match(QTY);
    if (q) {
      const before = cleanName(l.slice(0, q.index));
      const qty = parseNum(q[1]);
      const price = parseNum(q[2]);
      const lineSum = q[3] ? parseNum(q[3]) : null;
      const tail = moneyOf(l.slice(q.index + q[0].length));
      const amount = lineSum || (tail ? parseNum(tail[1]) : Math.round(qty * price * 100) / 100);
      const name = looksLikeName(before) ? before : pendingName;
      if (name && amount > 0) {
        // строка «2 x 4,72» после названия с уже записанной суммой — уточняем количество
        const last = items[items.length - 1];
        if (!looksLikeName(before) && last && last.name === pendingName && Math.abs(last.amount - amount) < 0.02) last.qty = `${q[1]} × ${q[2]}`;
        else if (!(last && last.name === name && Math.abs(last.amount - amount) < 0.02)) items.push({ name, qty: `${q[1]} × ${q[2]}`, amount });
      }
      pendingName = '';
      continue;
    }

    const m = moneyOf(l);
    const namePart = m ? cleanName(l.slice(0, m.index)) : cleanName(l);
    if (m && looksLikeName(namePart)) {
      let amount = parseNum(m[1]);
      if (isDiscount && amount > 0) amount = -amount;
      if (amount && Math.abs(amount) < 10_000_000) items.push({ name: namePart, qty: '', amount });
      pendingName = namePart;
    } else if (!m && looksLikeName(namePart)) {
      pendingName = pendingName && !/\d/.test(pendingName) && pendingName.length < 30 ? `${pendingName} ${namePart}` : namePart;
    } else if (m && pendingName) {
      // название на одной строке, сумма на следующей
      let amount = parseNum(m[1]);
      // «Шампунь … 2» + «400мл 450,00» — касса перенесла «2 450,00» на две строки
      const split = pendingName.match(/\s(\d{1,3})$/);
      if (split && /^\d{3}[.,]\d{2}$/.test(m[1].replace(/\s/g, ''))) { amount += +split[1] * 1000; pendingName = pendingName.slice(0, split.index); }
      if (isDiscount && amount > 0) amount = -amount;
      if (amount) items.push({ name: pendingName, qty: '', amount });
      pendingName = '';
    }
  }
  return {
    store: store || 'Чек',
    date: findDate(text) || today(),
    currency: /eur|€/i.test(text) ? 'EUR' : /руб|₽/i.test(text) ? 'RUB' : /\$|usd/i.test(text) ? 'USD' : 'KZT',
    total,
    items: items.filter((i) => i.name.length > 1).slice(0, 120),
  };
}

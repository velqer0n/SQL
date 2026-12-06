// QR-код фискального чека (ОФД Казахстана и др.): из ссылки берём сумму и дату,
// а в Android-приложении ещё и скачиваем страницу чека с позициями.
import { parseReceiptText } from './ocr.js';

const JSQR = 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.js';

function loadJsQR() {
  return new Promise((resolve, reject) => {
    if (window.jsQR) return resolve(window.jsQR);
    const s = document.createElement('script');
    s.src = JSQR; s.onload = () => resolve(window.jsQR); s.onerror = reject;
    document.head.appendChild(s);
  });
}

function toImage(dataUrl) {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
}

export async function findQR(dataUrl) {
  const img = await toImage(dataUrl);
  if ('BarcodeDetector' in window) {
    try {
      const codes = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(img);
      if (codes[0]?.rawValue) return codes[0].rawValue;
    } catch { /* нет поддержки — пробуем jsQR */ }
  }
  try {
    const jsQR = await loadJsQR();
    for (const side of [1200, 800, 1800]) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, c.width, c.height);
      const d = g.getImageData(0, 0, c.width, c.height);
      const code = jsQR(d.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
      if (code?.data) return code.data;
    }
  } catch (e) { console.warn('QR', e); }
  return null;
}

// Параметры из ссылки ОФД: t=20241105T153000 (дата), s=2450.00 (сумма).
export function parseQrUrl(text) {
  let u;
  try { u = new URL(text.trim()); } catch { return null; }
  const p = u.searchParams;
  const out = { url: u.href, host: u.hostname };
  const t = p.get('t') || p.get('date');
  const m = t && t.match(/(\d{4})-?(\d{2})-?(\d{2})/);
  if (m) out.date = `${m[1]}-${m[2]}-${m[3]}`;
  const s = p.get('s') || p.get('sum');
  if (s && +s.replace(',', '.') > 0) out.total = +s.replace(',', '.');
  return out;
}

function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,noscript').forEach((n) => n.remove());
  doc.querySelectorAll('br,p,div,tr,li,h1,h2,h3,h4,table').forEach((n) => n.append('\n'));
  doc.querySelectorAll('td,th,span').forEach((n) => n.append(' '));
  return doc.body ? doc.body.textContent : '';
}

// Пытаемся получить чек с позициями. null — если не вышло.
export async function receiptFromQR(dataUrl) {
  const raw = await findQR(dataUrl);
  if (!raw) return null;
  const q = parseQrUrl(raw) || {};
  let r = null;
  const A = window.MonetaAndroid;
  if (q.url && A && A.httpGet) {
    try {
      const html = A.httpGet(q.url);
      if (html && html.length > 200) {
        r = parseReceiptText(htmlToText(html));
        if (!r.items.length) r = null;
      }
    } catch (e) { console.warn('OFD', e); }
  }
  return { qr: q, raw, receipt: r };
}

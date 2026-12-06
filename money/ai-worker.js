// Cloudflare Worker: ИИ-прокси для «Монеты».
// Распознаёт фото чеков и разбирает сложный текст уведомлений/выписок.
// Ключ Anthropic хранится только здесь (в секрете воркера), в браузер не попадает.
//
// НАСТРОЙКА (5 минут, с телефона тоже можно):
// 1. https://dash.cloudflare.com → Workers & Pages → Create → Worker → Deploy.
// 2. Edit code → вставьте весь этот файл → Deploy.
// 3. Settings → Variables and Secrets:
//      ANTHROPIC_API_KEY = sk-ant-...        (тип Secret; ключ: console.anthropic.com → API Keys)
//      ALLOWED_ORIGIN    = https://ВАШ-ЛОГИН.github.io   (пока тестируете можно "*")
// 4. Скопируйте адрес воркера (https://....workers.dev) в Монете: Ещё → Настройки → ИИ.

const MODEL = 'claude-opus-5-5';

const RECEIPT_SCHEMA = {
  type: 'object',
  properties: {
    store: { type: 'string' },
    date: { type: 'string', description: 'YYYY-MM-DD или пустая строка' },
    currency: { type: 'string', description: 'ISO-код: KZT, USD, EUR, RUB…' },
    total: { type: 'number' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          qty: { type: 'string', description: 'например "2 шт × 350" или пусто' },
          amount: { type: 'number', description: 'итоговая сумма строки; скидка — отрицательная' },
          category: { type: 'string', description: 'id категории из списка' },
        },
        required: ['name', 'qty', 'amount', 'category'],
        additionalProperties: false,
      },
    },
  },
  required: ['store', 'date', 'currency', 'total', 'items'],
  additionalProperties: false,
};

const PARSE_SCHEMA = {
  type: 'object',
  properties: {
    operations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['exp', 'inc'] },
          amount: { type: 'number' },
          currency: { type: 'string' },
          merchant: { type: 'string', description: 'магазин или от кого/кому, коротко' },
          date: { type: 'string', description: 'YYYY-MM-DD или пусто' },
          category: { type: 'string', description: 'id категории из списка' },
          account: { type: 'string', description: 'id счёта из списка или пусто' },
          raw: { type: 'string', description: 'исходная строка' },
        },
        required: ['type', 'amount', 'currency', 'merchant', 'date', 'category', 'account', 'raw'],
        additionalProperties: false,
      },
    },
  },
  required: ['operations'],
  additionalProperties: false,
};

function catText(categories = []) {
  return categories.map((c) => `${c.id} — ${c.name}${c.parent ? ` (в «${c.parent}»)` : ''} [${c.type === 'inc' ? 'доход' : 'расход'}]`).join('\n');
}

async function askClaude(env, content, schema) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'server-side-fallback-2026-07-01',
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
      fallbacks: 'default',
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  if (data.stop_reason === 'refusal') throw new Error('Модель отказалась обрабатывать этот запрос');
  const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    // ALLOWED_ORIGIN может быть списком через запятую; Android-приложение всегда разрешено.
    const allowed = (env.ALLOWED_ORIGIN || '*').split(',').map((s) => s.trim()).concat('https://appassets.androidplatform.net');
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : allowed[0],
      Vary: 'Origin',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };
    const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
    if (!env.ANTHROPIC_API_KEY) return json({ error: 'В воркере не задан ANTHROPIC_API_KEY' }, 500);

    let p;
    try { p = await request.json(); } catch { return json({ error: 'Bad JSON' }, 400); }

    try {
      if (p.task === 'ping') return json({ ok: true });

      if (p.task === 'receipt') {
        if (!p.image || p.image.length > 8_000_000) return json({ error: 'Нет фото или слишком большое' }, 400);
        const result = await askClaude(env, [
          { type: 'image', source: { type: 'base64', media_type: p.mediaType || 'image/jpeg', data: p.image } },
          { type: 'text', text:
`Это фото кассового чека. Перепиши каждую позицию отдельной строкой.
- name: понятное название товара по-русски (исправь сокращения кассы: "МОЛ 2.5% 1Л" → "Молоко 2,5%, 1 л").
- amount: итоговая сумма строки (цена × количество). Скидки — отдельные строки с отрицательной суммой.
- qty: количество и цена, если видно ("2 шт × 350"), иначе пусто.
- category: id самой подходящей категории расходов из списка ниже.
- total: ИТОГО по чеку. date: дата чека в формате YYYY-MM-DD (сегодня ${p.today}), если не видно — пусто.
- store: название магазина. currency: валюта чека (в Казахстане обычно KZT).
Если это не чек — верни пустой список items.

Категории:
${catText(p.categories)}` },
        ], RECEIPT_SCHEMA);
        return json(result);
      }

      if (p.task === 'parse') {
        const text = String(p.text || '').slice(0, 60000);
        if (!text.trim()) return json({ operations: [] });
        const accounts = (p.accounts || []).map((a) => `${a.id} — ${a.name}`).join('\n');
        const result = await askClaude(env, [{ type: 'text', text:
`Ниже текст: уведомления банков, SMS, строки выписки или фраза пользователя о тратах ("кофе 1500, такси 2000").
Найди все денежные операции. type: exp — расход/покупка/перевод другому, inc — пополнение/зачисление/перевод от кого-то/кэшбэк/зарплата.
Не считай операцией строки баланса/остатка. merchant — коротко: магазин, сервис или "от Имя".
category — id из списка категорий нужного типа. account — id счёта, если понятно по названию банка/карты, иначе пусто.
date — YYYY-MM-DD (сегодня ${p.today}), если не указана — пусто.

Категории:
${catText(p.categories)}

Счета:
${accounts}

Текст:
${text}` }], PARSE_SCHEMA);
        return json(result);
      }

      return json({ error: 'Неизвестная задача' }, 400);
    } catch (e) {
      return json({ error: String(e.message || e) }, 502);
    }
  },
};

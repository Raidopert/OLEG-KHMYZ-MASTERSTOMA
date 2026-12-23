/* ============================================================================
 * worker.js — Cloudflare Worker для отправки заявок с сайта.
 *
 * Когда использовать: если сайт размещён как статический на GitHub Pages,
 * PHP недоступен. Тогда этот Worker становится серверной частью формы:
 * в js/form.js меняете FORM_ENDPOINT на адрес задеплоенного Worker, например
 *   var FORM_ENDPOINT = 'https://khmyz-form.ваш-аккаунт.workers.dev/';
 *
 * Что делает: та же логика, что php/send.php — антиспам (honeypot +
 * задержка + лимит с одного IP), валидация, уведомление в Telegram-бот.
 *
 * Про почту: у Workers нет SMTP, письмо напрямую не отправить. Варианты:
 *   а) не отправлять письмо — уведомления Telegram достаточно (по умолчанию);
 *   б) подключить сервис рассылки, например Resend (https://resend.com) —
 *      бесплатный тариф покрывает потребности небольшой формы; код для него
 *      оставлен ниже в sendResend() с комментариями.
 *
 * Деплой: см. README, раздел «Cloudflare Worker».
 * Зависимости: нет (Workers запускают стандартный JS; wrangler только для
 * публикации из консоли).
 * ========================================================================== */

/* ============================================================================
 * НАСТРОЙКИ — заполните перед деплоем
 * ========================================================================== */

/** Токен Telegram-бота от @BotFather. */
const TELEGRAM_BOT_TOKEN = 'ВСТАВЬТЕ_ТОКЕН_БОТА';

/** Chat_id владельца (узнать у @userinfobot). */
const TELEGRAM_CHAT_ID = 'ВСТАВЬТЕ_CHAT_ID';

/** Домен(ы) вашего сайта — защита от чужих форм, отправляющих на ваш Worker. */
const ALLOWED_ORIGINS = [
  'https://ваш-домен.ru',           // основной домен
  'https://ваш-логин.github.io',    // технический домен GitHub Pages (до привязки своего)
];

/** Минимальное время заполнения формы, сек. */
const MIN_FILL_SECONDS = 3;

/** Лимит заявок с одного IP за 30 минут (Worker KV не нужен — считаем в памяти
 *  процесса; при перезапуске счётчик обнуляется, для небольшой формы этого
 *  достаточно как «грубый» фильтр). */
const RATE_LIMIT_PER_30MIN = 5;

/** Ключ API Resend — заполните, если хотите дублировать заявки письмом. */
const RESEND_API_KEY = ''; // например 're_XXXXXXXX'
/** Куда дублировать письмо (Яндекс-почта владельца). */
const OWNER_EMAIL = 'ВСТАВЬТЕ_EMAIL_ВЛАДЕЛЬЦА';
/** От кого шлёт Resend — домен нужно подтвердить в панели Resend. */
const RESEND_FROM = 'Сайт лаборатории <no-reply@ваш-домен.ru>';

/* ========================================================================== */

/** Ставки ограничения частоты: ip -> массив timestamp (сек). */
const rateHits = new Map();

/** CORS-заголовок для одного запроса. */
function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allow = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(data, request, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...corsHeaders(request) },
  });
}

async function handleRequest(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return json({ ok: false, message: 'Метод не поддерживается.' }, request, 405);
  }

  // Проверяем источник — чужие сайты слать заявки не должны
  const origin = request.headers.get('Origin') || '';
  if (ALLOWED_ORIGINS.length && !ALLOWED_ORIGINS.includes(origin)) {
    return json({ ok: false, message: 'Запрос с недопустимого домена.' }, request, 403);
  }

  /* ---------------------------------------------------- разбор данных */
  let form;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, message: 'Некорректный запрос.' }, request, 400);
  }

  const field = (name, max = 2000) =>
    String(form.get(name) || '')
      .trim()
      .slice(0, max);

  const data = {
    name: field('name', 100),
    phone: field('phone', 30),
    email: field('email', 120),
    message: field('message', 2000),
    page: field('page', 200),
    website: String(form.get('website') || ''), // honeypot
    ts: parseInt(String(form.get('ts') || '0'), 10) || 0,
  };

  /* ------------------------------------------------------- антиспам */
  // honeypot
  if (data.website !== '') {
    return json({ ok: true, message: 'Заявка отправлена. Мы свяжемся с вами в рабочее время.' }, request);
  }

  // минимальная задержка заполнения (ts приходит от js/form.js)
  if (data.ts > 0 && Date.now() / 1000 - data.ts < MIN_FILL_SECONDS) {
    return json({ ok: false, message: 'Форма заполнена слишком быстро. Попробуйте ещё раз.' }, request);
  }

  // лимит частоты
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now() / 1000;
  const hits = (rateHits.get(ip) || []).filter((t) => now - t < 1800);
  if (hits.length >= RATE_LIMIT_PER_30MIN) {
    return json({ ok: false, message: 'Слишком много заявок подряд. Попробуйте позже.' }, request, 429);
  }
  hits.push(now);
  rateHits.set(ip, hits);

  /* ------------------------------------------------------ валидация */
  if (data.name.length < 2) return json({ ok: false, message: 'Укажите имя (минимум 2 символа).' }, request);
  if (data.phone.replace(/\D/g, '').length < 10) return json({ ok: false, message: 'Укажите корректный телефон.' }, request);
  if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(data.email)) {
    return json({ ok: false, message: 'Проверьте адрес email.' }, request);
  }
  if (data.message.length < 5) return json({ ok: false, message: 'Опишите задачу (минимум 5 символов).' }, request);

  /* ----------------------------------------------- уведомление в TG */
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const date = new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' });
  const text =
    '🦷 <b>Новая заявка с сайта</b>\n' +
    '——————————————\n' +
    `<b>Имя:</b> ${esc(data.name)}\n` +
    `<b>Телефон:</b> ${esc(data.phone)}\n` +
    `<b>Email:</b> ${esc(data.email || '—')}\n` +
    '——————————————\n' +
    `<b>Сообщение:</b>\n${esc(data.message)}\n` +
    '——————————————\n' +
    `Страница: ${esc(data.page || 'index.html')}\n` +
    `Время: ${date}`;

  const tgOk = await sendTelegram(text);

  /* ------------------------------------------- письмо (опционально) */
  let mailOk = false;
  if (RESEND_API_KEY) {
    mailOk = await sendResend(data, date);
  }

  if (tgOk || mailOk) {
    return json({ ok: true, message: 'Заявка отправлена. Мы свяжемся с вами в рабочее время.' }, request);
  }
  return json({ ok: false, message: 'Не удалось отправить заявку. Позвоните нам или напишите в Telegram.' }, request, 502);
}

/** Отправка в Telegram Bot API. */
async function sendTelegram(text) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    const result = await response.json();
    return result.ok === true;
  } catch {
    return false;
  }
}

/**
 * Письмо через Resend (https://resend.com). Активируется заполнением
 * RESEND_API_KEY. Домен отправителя подтверждается в панели Resend (DNS-записи).
 */
async function sendResend(data, date) {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: RESEND_FROM,
        to: OWNER_EMAIL,
        reply_to: data.email || undefined,
        subject: `Новая заявка с сайта — ${data.name}`,
        text:
          `Получена новая заявка с сайта лаборатории.\n\n` +
          `Имя:      ${data.name}\n` +
          `Телефон:  ${data.phone}\n` +
          `Email:    ${data.email || '—'}\n` +
          `Страница: ${data.page || 'index.html'}\n` +
          `Дата:     ${date}\n\n` +
          `Сообщение:\n----------------------------------------\n${data.message}\n`,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export default {
  async fetch(request) {
    return handleRequest(request);
  },
};

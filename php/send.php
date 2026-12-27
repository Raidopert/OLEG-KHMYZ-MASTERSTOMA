<?php
/* ============================================================================
 * send.php — серверный обработчик формы обратной связи.
 *
 * Логика: заявка уходит (1) уведомлением в Telegram-бот владельцу и
 * (2) письмом на Яндекс-почту владельца.
 *
 * Размещение: вместе с сайтом на хостинге с поддержкой PHP (Reg.ru —
 * тариф с PHP, каталог сайта). Файл должен быть доступен по адресу
 * https://stoma-master.ru/php/send.php — именно туда его вызывает js/main.js.
 *
 * Требования: PHP 7.4+; расширение curl ИЛИ allow_url_fopen = On (для
 * отправки в Telegram); функция mail() (на Reg.ru включена по умолчанию).
 * Внешних библиотек не требуется.
 * ========================================================================== */

/* ============================================================================
 * НАСТРОЙКИ — ЗАПОЛНИТЕ ПЕРЕД ПУБЛИКАЦИЕЙ
 * ========================================================================== */

/** Токен Telegram-бота. Получается у @BotFather (см. README, раздел «Telegram»).
 *  Пример вида: 7123456789:AAH-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx */
const TELEGRAM_BOT_TOKEN = 'ВСТАВЬТЕ_ТОКЕН_БОТА';

/** Chat_id владельца — кому приходят уведомления (см. README).
 *  Свой chat_id можно узнать у бота @userinfobot. Пример: 123456789 */
const TELEGRAM_CHAT_ID = 'ВСТАВЬТЕ_CHAT_ID';

/** ЯНДЕКС-ПОЧТА ВЛАДЕЛЬЦА — куда дублируется письмо с заявкой.
 *  Пример: oleg.khmyz@yandex.ru */
const OWNER_EMAIL = 'Ole-Khmyz@yandex.ru';

/** Адрес отправителя (From). Практика для shared-хостинга: создавать в панели
 *  Reg.ru ящик на домене сайта, например no-reply@ваш-домен.ru, и указывать
 *  его здесь. Письма «с самих себя» (в пределах домена) доставляются без
 *  проблем со SPF/DKIM. */
const FROM_EMAIL = 'no-reply@stoma-master.ru';

/** Имя отправителя в письме. */
const FROM_NAME = 'Сайт лаборатории Oleg Khmyz';

/** Минимальное время заполнения формы, сек (антиспам, дублирует проверку JS). */
const MIN_FILL_SECONDS = 3;

/** Лимит заявок с одного IP за интервал (простая защита от флуда). */
const RATE_LIMIT_PER_30MIN = 5;

/* ========================================================================== */
/* --------------------------- дальше код можно не менять ------------------ */

header('Content-Type: application/json; charset=utf-8');
header('X-Content-Type-Options: nosniff');

/** Единый JSON-ответ клиенту. */
function respond(bool $ok, string $message): void
{
    echo json_encode(['ok' => $ok, 'message' => $message], JSON_UNESCAPED_UNICODE);
    exit;
}

/* ------------------------------------------------------- 0. метод запроса */
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respond(false, 'Метод не поддерживается.');
}

/* --------------------------------------------------- 1. данные и очистка */
$post = [
    'name'    => trim((string)($_POST['name']    ?? '')),
    'phone'   => trim((string)($_POST['phone']   ?? '')),
    'email'   => trim((string)($_POST['email']   ?? '')),
    'message' => trim((string)($_POST['message'] ?? '')),
    'page'    => trim((string)($_POST['page']    ?? '')),
];

foreach ($post as $key => $value) {
    // обрезаем всё сверх разумной длины и убираем управляющие символы
    $post[$key] = mb_substr(preg_replace('/[\x00-\x1F\x7F]/u', '', $value), 0, 2000);
}

$honeypot = (string)($_POST['website'] ?? '');
$ts       = (int)($_POST['ts'] ?? 0); // секунды загрузки формы от js/form.js
$ip       = $_SERVER['REMOTE_ADDR'] ?? 'unknown';

/* --------------------------------------------------------- 2. антиспам */

// 2а. honeypot: невидимое поле «website» люди не заполняют
if ($honeypot !== '') {
    // боту отвечаем «успехом», ничего не отправляя
    respond(true, 'Заявка отправлена. Мы свяжемся с вами в рабочее время.');
}

// 2б. скорость заполнения: честный ts приходит только от нашего form.js
if ($ts > 0 && (time() - $ts) < MIN_FILL_SECONDS) {
    respond(false, 'Форма заполнена слишком быстро. Пожалуйста, попробуйте ещё раз.');
}

// 2в. частота с одного IP — файл-счётчик во временном каталоге
$rateFile = sys_get_temp_dir() . '/lb_rate_' . md5($ip);
$now = time();
$hits = [];
if (is_file($rateFile)) {
    $hits = json_decode((string)file_get_contents($rateFile), true) ?: [];
    $hits = array_values(array_filter($hits, static fn($t) => ($now - (int)$t) < 1800));
}
if (count($hits) >= RATE_LIMIT_PER_30MIN) {
    respond(false, 'Слишком много заявок подряд. Попробуйте позже или позвоните нам.');
}
$hits[] = $now;
@file_put_contents($rateFile, json_encode($hits), LOCK_EX);

/* ------------------------------------------------------- 3. валидация */

if (mb_strlen($post['name']) < 2) {
    respond(false, 'Укажите имя (минимум 2 символа).');
}

$digits = preg_replace('/\D/', '', $post['phone']);
if (mb_strlen($digits) < 10 || mb_strlen($digits) > 15) {
    respond(false, 'Укажите корректный телефон.');
}

if ($post['email'] !== '' && !filter_var($post['email'], FILTER_VALIDATE_EMAIL)) {
    respond(false, 'Проверьте адрес email.');
}

if (mb_strlen($post['message']) < 5) {
    respond(false, 'Опишите задачу (минимум 5 символов).');
}

/* ------------------------------------- 4. подготовка текста уведомления */

/** Экранирование для Telegram (parse_mode=HTML). */
function tgEsc(string $s): string
{
    return htmlspecialchars($s, ENT_QUOTES, 'UTF-8');
}

$date = date('d.m.Y H:i');
$page = $post['page'] !== '' ? $post['page'] : 'index.html';

$telegramText =
    "🦷 <b>Новая заявка с сайта</b>\n" .
    "——————————————\n" .
    "<b>Имя:</b> " . tgEsc($post['name']) . "\n" .
    "<b>Телефон:</b> " . tgEsc($post['phone']) . "\n" .
    "<b>Email:</b> " . tgEsc($post['email'] !== '' ? $post['email'] : '—') . "\n" .
    "——————————————\n" .
    "<b>Сообщение:</b>\n" . tgEsc($post['message']) . "\n" .
    "——————————————\n" .
    "Страница: " . tgEsc($page) . "\n" .
    "Время: {$date}";

$subject = 'Новая заявка с сайта — ' . $post['name'];

$emailBody =
    "Получена новая заявка с сайта лаборатории.\n\n" .
    "Имя:      {$post['name']}\n" .
    "Телефон:  {$post['phone']}\n" .
    "Email:    " . ($post['email'] !== '' ? $post['email'] : '—') . "\n" .
    "Страница: {$page}\n" .
    "Дата:     {$date}\n" .
    "IP:       {$ip}\n\n" .
    "Сообщение:\n----------------------------------------\n{$post['message']}\n";

/* --------------------------------------- 5. отправка: Telegram + письмо */

// Если токен/чат-ид ещё не заполнены (заглушки), Telegram пропускаем —
// заявка всё равно уходит письмом на почту владельца.
$telegramConfigured = strpos(TELEGRAM_BOT_TOKEN, 'ВСТАВЬТЕ') !== 0
    && strpos(TELEGRAM_CHAT_ID, 'ВСТАВЬТЕ') !== 0;
$telegramSent = $telegramConfigured ? sendTelegram($telegramText) : false;
$emailSent    = sendEmail($subject, $emailBody, $post['email']);

/* --------------------------------------------------------------------------------
 * Каждая отправка обёрнута в own-функцию, чтобы сбой одного канала не ломал другой.
 * ------------------------------------------------------------------------------ */

/**
 * Уведомление в Telegram. Возвращает true при успехе.
 * Работает через cURL; если cURL недоступен — через file_get_contents.
 */
function sendTelegram(string $text): bool
{
    $apiUrl = 'https://api.telegram.org/bot' . TELEGRAM_BOT_TOKEN . '/sendMessage';

    $payload = json_encode([
        'chat_id'    => TELEGRAM_CHAT_ID,
        'text'       => $text,
        'parse_mode' => 'HTML',
        'disable_web_page_preview' => true,
    ], JSON_UNESCAPED_UNICODE);

    if (function_exists('curl_init')) {
        $ch = curl_init($apiUrl);
        curl_setopt_array($ch, [
            CURLOPT_POST           => true,
            CURLOPT_POSTFIELDS     => $payload,
            CURLOPT_HTTPHEADER     => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT        => 10,
        ]);
        $response = curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        curl_close($ch);
        return $response !== false && $httpCode === 200;
    }

    // Резервный вариант — через allow_url_fopen
    $context = stream_context_create([
        'http' => [
            'method'  => 'POST',
            'header'  => "Content-Type: application/json\r\n",
            'content' => $payload,
            'timeout' => 10,
        ],
    ]);
    $result = @file_get_contents($apiUrl, false, $context);
    return $result !== false && strpos($result, '"ok":true') !== false;
}

/**
 * Письмо владельцу (Яндекс-почта) через mail() хостинга.
 * Reply-To ставится на email посетителя, чтобы отвечать одним кликом.
 * Возвращает true при успешной передаче письма в mail-агент.
 */
function sendEmail(string $subject, string $body, string $replyTo): bool
{
    $headers = [
        'From: ' . mb_encode_mimeheader(FROM_NAME, 'UTF-8') . ' <' . FROM_EMAIL . '>',
        'Reply-To: ' . ($replyTo !== '' ? $replyTo : FROM_EMAIL),
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        'X-Mailer: PHP/' . PHP_VERSION,
    ];

    $encodedSubject = mb_encode_mimeheader($subject, 'UTF-8');

    // Тема письма в 70-байтовые строки (RFC 2047)
    return @mail(OWNER_EMAIL, $encodedSubject, $body, implode("\r\n", $headers));
}

/* ------------------------------------------------------------- 6. ответ */

if ($telegramSent || $emailSent) {
    // Пользователю не сообщаем технические детали — просто успех.
    respond(true, 'Заявка отправлена. Мы свяжемся с вами в рабочее время.');
}

respond(false, 'Не удалось отправить заявку. Позвоните нам или напишите на почту — контакты на странице «Контакты».');

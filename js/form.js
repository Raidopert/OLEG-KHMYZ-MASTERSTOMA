/* ============================================================================
   form.js — обработка формы обратной связи на клиенте.

   Что делает:
   1. Валидация полей (имя, телефон, email, сообщение).
   2. Антиспам: honeypot-поле «website» + минимальное время заполнения.
   3. Отправка fetch-запросом на серверный обработчик (PHP или Cloudflare
      Worker — адрес настраивается в FORM_ENDPOINT ниже).

   Подключается на страницах с формой: index.html и contacts.html.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------------------------------- НАСТРОЙКИ ---- */

  // Куда отправлять данные:
  //   - PHP на хостинге Reg.ru (основной вариант): 'php/send.php'
  //   - Cloudflare Worker (для GitHub Pages): 'https://<имя-worker>.<аккаунт>.workers.dev/'
  var FORM_ENDPOINT = 'php/send.php';

  // Минимальное время заполнения формы (мс). Быстрее заполняют только боты.
  var MIN_FILL_TIME_MS = 3000;

  /* ----------------------------------------------------------------- --- */
  var forms = Array.prototype.slice.call(document.querySelectorAll('.js-form'));
  if (forms.length === 0) return;

  forms.forEach(function (form) {
    var openedAt = Date.now(); // когда форма попала в поле зрения пользователя
    var status = form.querySelector('.form-status');
    var submitBtn = form.querySelector('button[type="submit"]');

    /* --- валидация одного поля, возвращает текст ошибки или null --- */
    function validateField(input) {
      var value = (input.value || '').trim();
      var name = input.name;

      if (name === 'name') {
        if (value.length < 2) return 'Укажите имя (минимум 2 символа)';
      }
      if (name === 'phone') {
        var digits = value.replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 15) return 'Укажите корректный телефон';
      }
      if (name === 'email' && value !== '') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) return 'Проверьте адрес email';
      }
      if (name === 'message') {
        if (value.length < 5) return 'Опишите задачу (минимум 5 символов)';
      }
      return null;
    }

    function setFieldError(input, message) {
      var field = input.closest('.field');
      if (!field) return;
      var errEl = field.querySelector('.field__error');
      field.classList.toggle('is-error', Boolean(message));
      if (errEl && message) errEl.textContent = message;
    }

    /* --- показать статус-сообщение (ok=true — зелёное, иначе красное) --- */
    function showStatus(message, ok) {
      if (!status) return;
      status.textContent = message;
      status.classList.add('is-visible');
      status.classList.toggle('form-status--ok', Boolean(ok));
      status.classList.toggle('form-status--err', !ok);
    }

    function clearStatus() {
      if (!status) return;
      status.textContent = '';
      status.classList.remove('is-visible', 'form-status--ok', 'form-status--err');
    }

    /* --- снятие ошибки при вводе --- */
    form.addEventListener('input', function (event) {
      if (event.target.matches('input, textarea')) setFieldError(event.target, null);
    });

    /* --- отправка --- */
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      clearStatus();

      /* 1. Honeypot: если невидимое поле заполнено — это бот.
            Pretend-успех, чтобы бот не делал повторных попыток. */
      var hp = form.querySelector('input[name="website"]');
      if (hp && hp.value !== '') {
        showStatus('Заявка отправлена. Мы свяжемся с вами в рабочее время.', true);
        form.reset();
        return;
      }

      /* 2. Валидация всех полей */
      var inputs = form.querySelectorAll('input[name], textarea[name]');
      var firstError = null;
      Array.prototype.forEach.call(inputs, function (input) {
        var err = validateField(input);
        setFieldError(input, err);
        if (err && !firstError) firstError = input;
      });
      if (firstError) {
        firstError.focus();
        return;
      }

      /* 3. Минимальная задержка заполнения */
      if (Date.now() - openedAt < MIN_FILL_TIME_MS) {
        showStatus('Форма заполнена слишком быстро. Подождите пару секунд и нажмите «Отправить» ещё раз.', false);
        return;
      }

      /* 4. Отправка на сервер */
      if (submitBtn) submitBtn.disabled = true;

      // ts — момент загрузки формы (сек). Сервер проверяет задержку ещё раз.
      var payload = new FormData(form);
      payload.append('ts', Math.floor(openedAt / 1000));
      payload.append('page', window.location.pathname.replace(/^\//, '') || 'index.html');

      fetch(FORM_ENDPOINT, {
        method: 'POST',
        body: payload,
        headers: { 'Accept': 'application/json' }
      })
        .then(function (response) {
          return response.json().catch(function () {
            throw new Error('bad-json');
          });
        })
        .then(function (data) {
          if (data && data.ok) {
            showStatus(data.message || 'Заявка отправлена. Мы свяжемся с вами в рабочее время.', true);
            form.reset();
            openedAt = Date.now(); // заново отсчитываем время для следующей заявки
          } else {
            showStatus(data && data.message
              ? data.message
              : 'Не удалось отправить заявку. Попробуйте позже или свяжитесь с нами по телефону.', false);
          }
        })
        .catch(function () {
          showStatus('Сервер недоступен. Позвоните нам или напишите в Telegram — контакты в подвале сайта.', false);
        })
        .then(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
    });
  });
})();

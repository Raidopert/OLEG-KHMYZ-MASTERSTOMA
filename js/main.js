/* ============================================================================
   main.js — единственный скрипт лёгкой версии сайта лаборатории Oleg Khmyz:
   мобильное меню, тень шапки, год в футере и форма заявки (php/send.php).
   Зависимостей нет. В демо-режиме (файл открыт локально) форма не отправляет.
   ========================================================================== */
(function () {
  'use strict';

  /* ---------------------------------------------------- мобильное меню --- */
  var header = document.getElementById('header');
  var burger = document.getElementById('burger');
  var nav = document.getElementById('nav');

  function closeMenu() {
    if (!header) return;
    header.classList.remove('nav-open');
    if (burger) burger.setAttribute('aria-expanded', 'false');
  }

  if (header && burger && nav) {
    burger.addEventListener('click', function () {
      var isOpen = header.classList.toggle('nav-open');
      burger.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    });

    // после выбора пункта меню закрываем панель
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) closeMenu();
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 960) closeMenu();
    });
  }

  /* -------------------------------------------- тень шапки при скролле --- */
  if (header) {
    var onScroll = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 8);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  /* -------------------------------------------------- год в подвале --- */
  var yearEl = document.getElementById('year');
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ------------------------------------------------------ форма заявки --- */
  var form = document.querySelector('.js-form');
  if (!form) return;

  var formLoadedAt = Date.now();
  var statusEl = form.querySelector('.form-status');

  function setStatus(type, text) {
    if (!statusEl) return;
    statusEl.className = 'form-status ' + (type === 'ok' ? 'is-ok' : 'is-err');
    statusEl.textContent = text;
  }

  function validate(values) {
    var errors = [];
    if (values.name.length < 2) errors.push({ field: 'name' });
    var digits = values.phone.replace(/\D/g, '');
    if (digits.length < 10 || digits.length > 15) errors.push({ field: 'phone' });
    if (values.email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(values.email)) errors.push({ field: 'email' });
    if (values.message.length < 5) errors.push({ field: 'message' });
    return errors;
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();

    var fields = {
      name: form.querySelector('[name="name"]'),
      phone: form.querySelector('[name="phone"]'),
      email: form.querySelector('[name="email"]'),
      message: form.querySelector('[name="message"]')
    };

    var values = {
      name: fields.name ? fields.name.value.trim() : '',
      phone: fields.phone ? fields.phone.value.trim() : '',
      email: fields.email ? fields.email.value.trim() : '',
      message: fields.message ? fields.message.value.trim() : ''
    };

    // подсветка ошибок
    form.querySelectorAll('.field').forEach(function (f) { f.classList.remove('is-invalid'); });
    var errors = validate(values);
    if (errors.length) {
      errors.forEach(function (e) {
        var input = form.querySelector('[name="' + e.field + '"]');
        if (input) input.closest('.field').classList.add('is-invalid');
      });
      var firstInvalid = form.querySelector('.field.is-invalid input, .field.is-invalid textarea');
      if (firstInvalid) firstInvalid.focus();
      setStatus('err', 'Проверьте выделенные поля.');
      return;
    }

    // демо-режим: файл открыт локально, PHP недоступен
    if (window.location.protocol === 'file:') {
      setStatus('ok', 'Демо-режим: заявка не отправляется. На хостинге форма отправит письмо владельцу лаборатории.');
      return;
    }

    // антиспам: honeypot и время заполнения
    var hp = form.querySelector('[name="website"]');
    var payload = new FormData(form);
    payload.set('page', 'index.html');
    payload.set('ts', Math.floor(formLoadedAt / 1000));
    if (hp) payload.set('website', hp.value);

    var submitBtn = form.querySelector('[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    fetch(form.action, { method: 'POST', body: payload })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data && data.ok) {
          form.reset();
          setStatus('ok', data.message || 'Заявка отправлена. Мы свяжемся с вами в рабочее время.');
        } else {
          setStatus('err', (data && data.message) || 'Не удалось отправить заявку. Позвоните нам: +7 (918) 502-45-45.');
        }
      })
      .catch(function () {
        setStatus('err', 'Сервер недоступен. Позвоните нам: +7 (918) 502-45-45 или напишите на Ole-Khmyz@yandex.ru.');
      })
      .finally(function () {
        if (submitBtn) submitBtn.disabled = false;
      });
  });
})();

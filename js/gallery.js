/* ============================================================================
   gallery.js — лайтбокс на чистом JS (без библиотек).
   Используется на страницах «Галерея работ» и «Сертификаты».

   Правило: любой <figure class="gallery__item js-lightbox-item"> внутри
   страницы становится кликабельным элементом галереи. Источник картинки —
   тег <img> внутри figure, подпись — текст <figcaption>.
   ========================================================================== */
(function () {
  'use strict';

  var lightbox = document.getElementById('lightbox');
  var items = Array.prototype.slice.call(document.querySelectorAll('.js-lightbox-item'));
  if (!lightbox || items.length === 0) return;

  var lbImg = lightbox.querySelector('.lightbox__img');
  var lbCaption = lightbox.querySelector('.lightbox__caption');
  var btnClose = lightbox.querySelector('[data-lb-close]');
  var btnPrev = lightbox.querySelector('[data-lb-prev]');
  var btnNext = lightbox.querySelector('[data-lb-next]');

  var current = -1;   // индекс открытого элемента
  var lastFocus = null; // куда вернуть фокус после закрытия
  var touchX = null;  // стартовая точка свайпа

  /* --------------------------------------------------------- управление -- */
  function show(index) {
    current = (index + items.length) % items.length; // зацикливание
    var item = items[current];
    var img = item.querySelector('img');
    var cap = item.querySelector('.gallery__caption, figcaption');

    lbImg.src = img.getAttribute('src');
    lbImg.alt = img.alt || (cap ? cap.textContent.trim() : '');
    lbCaption.textContent = cap ? cap.textContent.trim() : '';
    btnPrev.hidden = items.length < 2;
    btnNext.hidden = items.length < 2;
  }

  function open(index) {
    lastFocus = document.activeElement;
    show(index);
    lightbox.hidden = false;
    lightbox.classList.add('is-open');
    document.body.style.overflow = 'hidden'; // блокируем прокрутку страницы
    if (btnClose) btnClose.focus();
  }

  function close() {
    lightbox.classList.remove('is-open');
    lightbox.hidden = true;
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    current = -1;
  }

  function move(step) {
    if (current >= 0) show(current + step);
  }

  /* ------------------------------------------------------------ события -- */
  items.forEach(function (item, index) {
    item.addEventListener('click', function () { open(index); });
    // Доступность: открытие с клавиатуры (Enter/Пробел)
    item.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open(index);
      }
    });
  });

  if (btnClose) btnClose.addEventListener('click', close);
  if (btnPrev) btnPrev.addEventListener('click', function () { move(-1); });
  if (btnNext) btnNext.addEventListener('click', function () { move(1); });

  // Клик по затемнению (не по картинке и не по кнопкам) — закрыть
  lightbox.addEventListener('click', function (event) {
    if (event.target === lightbox) close();
  });

  // Клавиатура: Esc — закрыть, стрелки — листать
  document.addEventListener('keydown', function (event) {
    if (current < 0) return;
    if (event.key === 'Escape') close();
    else if (event.key === 'ArrowLeft') move(-1);
    else if (event.key === 'ArrowRight') move(1);
  });

  // Свайпы на сенсорных экранах
  lightbox.addEventListener('touchstart', function (event) {
    if (event.touches.length === 1) touchX = event.touches[0].clientX;
  }, { passive: true });

  lightbox.addEventListener('touchend', function (event) {
    if (touchX === null) return;
    var dx = event.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 40) move(dx > 0 ? -1 : 1);
    touchX = null;
  }, { passive: true });
})();

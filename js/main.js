/* ============================================================================
   main.js — общее поведение сайта: мобильное меню, тень шапки, год в футере.
   Зависимостей нет. Подключается на всех страницах.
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

    // Закрываем меню после выбора пункта (плавный переход по якорю не прерывается)
    nav.addEventListener('click', function (event) {
      if (event.target.closest('a')) closeMenu();
    });

    // Закрываем меню при уходе на другой размер экрана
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
})();

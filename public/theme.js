// Colour theme: Light, Dark or System (follows the device). Runs in <head>, before the page is
// drawn, so there is no flash of the wrong theme. The choice is kept per browser (a convenience;
// if storage is blocked the page simply follows the device).
'use strict';
(function () {
  var KEY = 'kolektivni-odgovor-theme';
  var root = document.documentElement;
  function read() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(choice) {
    if (choice === 'light' || choice === 'dark') root.setAttribute('data-theme', choice);
    else root.removeAttribute('data-theme');
  }
  apply(read());

  document.addEventListener('DOMContentLoaded', function () {
    var buttons = document.querySelectorAll('[data-theme-set]');
    function mark() {
      var current = root.getAttribute('data-theme') || 'system';
      buttons.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-theme-set') === current ? 'true' : 'false'); });
    }
    var ORDER = ['light', 'dark', 'system'];
    var compact = window.matchMedia ? window.matchMedia('(max-width: 480px)') : { matches: false };
    buttons.forEach(function (b) {
      b.addEventListener('click', function () {
        var choice = b.getAttribute('data-theme-set');
        // On phones only the current choice is shown: tapping it moves to the next one.
        if (compact.matches && b.getAttribute('aria-pressed') === 'true') {
          choice = ORDER[(ORDER.indexOf(choice) + 1) % ORDER.length];
        }
        apply(choice);
        try { if (choice === 'system') localStorage.removeItem(KEY); else localStorage.setItem(KEY, choice); } catch (e) { /* ignore */ }
        mark();
      });
    });
    mark();
  });
})();

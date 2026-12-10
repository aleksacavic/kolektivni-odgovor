// Landing page: how many people have answered so far (GET /api/overview). Only the total: no
// answers, emails or times, and no fixed group size (the survey is shared with a broader group).
(function () {
  'use strict';
  // Serbian plural: 1 osoba je odgovorila, 2 osobe su odgovorile, 5 osoba je odgovorilo.
  function answeredLabel(n) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'osoba je do sada odgovorila';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'osobe su do sada odgovorile';
    return 'osoba je do sada odgovorilo';
  }
  function loadGlance() {
    fetch('/api/overview', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('x'); return r.json(); }).then(function (d) {
      var n = d.overview.total;
      document.getElementById('glance-total').textContent = String(n);
      document.getElementById('glance-lbl').textContent = answeredLabel(n);
      document.getElementById('glance').hidden = false;
    }).catch(function () { /* the count is optional */ });
  }

  document.addEventListener('DOMContentLoaded', loadGlance);
})();

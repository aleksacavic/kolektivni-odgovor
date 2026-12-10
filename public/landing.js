// Landing page: "Anketa ukratko", how many group members have filled in the survey (GET /api/overview).
(function () {
  'use strict';
  // "Anketa ukratko": only how many people have filled in the survey.
  function filledLabel(n) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return 'je do sada odgovorio/la';
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'su do sada odgovorila';
    return 'je do sada odgovorilo';
  }
  function membersGen(n) { // "od 321 člana", "od 300 članova"
    var m10 = n % 10, m100 = n % 100;
    return (m10 === 1 && m100 !== 11) ? 'člana' : 'članova';
  }
  function loadGlance() {
    fetch('/api/overview', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('x'); return r.json(); }).then(function (d) {
      var n = d.overview.total, m = d.overview.members;
      document.getElementById('glance-total').textContent = String(n);
      document.getElementById('glance-of').textContent = m ? ' / ' + m : '';
      document.getElementById('glance-lbl').textContent = m ? (n === 1 ? 'član grupe ' : 'članova grupe ') + filledLabel(n) : filledLabel(n);
      var pct = m ? Math.min(100, Math.round(n / m * 100)) : 0;
      document.getElementById('donut-pct').textContent = m ? pct + '%' : String(n);
      document.getElementById('donut-val').setAttribute('stroke-dasharray', (m ? Math.min(327, n / m * 327) : 0).toFixed(1) + ' 327');
      document.getElementById('donut-val').style.opacity = n > 0 ? '1' : '0';
      document.getElementById('glance-donut').setAttribute('aria-label', m ? n + ' od ' + m + ' ' + membersGen(m) + ' grupe (' + pct + '%) do sada je odgovorilo' : n + ' odgovora do sada');
      document.getElementById('glance-members').textContent = m ? 'Broj članova grupe: ' + m : '';
      document.getElementById('glance').hidden = false;
    }).catch(function () { /* the count is optional */ });
  }

  document.addEventListener('DOMContentLoaded', loadGlance);
})();

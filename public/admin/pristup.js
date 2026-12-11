// "Zatraži pristup": the signed-in person (email proven by the Cloudflare one-time PIN) asks for
// access; an administrator must approve. Built with DOM APIs only (no innerHTML), as the CSP requires.
(function () {
  function $(id) { return document.getElementById(id); }
  function show(id) { ['req-form', 'req-pending', 'req-rejected'].forEach(function (x) { $(x).hidden = x !== id; }); }
  function err(msg) { var e = $('req-error'); e.textContent = msg || ''; e.hidden = !msg; }
  function api(opts) {
    opts = opts || {};
    opts.credentials = 'same-origin';
    opts.headers = Object.assign({ 'X-Admin-Action': '1' }, opts.headers || {});
    return fetch('/admin/api/request', opts).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (b) { if (!r.ok) throw new Error(b.error || ('Greška ' + r.status)); return b; });
    });
  }
  function render(d) {
    $('who').textContent = d.email;
    if (!d.request) return show('req-form');
    if (d.request.status === 'rejected') return show('req-rejected');
    $('req-at').textContent = 'Poslato ' + new Date(d.request.requested_at).toLocaleString('sr-Latn-RS', { dateStyle: 'medium', timeStyle: 'short' }) + '.';
    show('req-pending');
  }
  function load() { return api().then(render).catch(function (e) { err(e.message); }); }
  $('req-form').addEventListener('submit', function (ev) {
    ev.preventDefault(); err('');
    var btn = $('req-form').querySelector('button'); btn.disabled = true;
    api({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ note: $('req-note').value }) })
      .then(load).catch(function (e) { err(e.message); }).then(function () { btn.disabled = false; });
  });
  load();
})();

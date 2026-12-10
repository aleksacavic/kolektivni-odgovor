// Owners' panel. Every value is written with textContent / DOM APIs, never innerHTML.
(function () {
  'use strict';
  var FORM = null, QUESTIONS = [], ROWS = [], selected = null, STATUS_FILTER = '';
  var STATUS = { new: 'Novi', included: 'Uključen', excluded: 'Isključen' };

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') el.textContent = v;
      else if (k === 'className') el.className = v;
      else if (k === 'onclick') el.addEventListener('click', v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    (children || []).forEach(function (c) { if (c !== null && c !== undefined) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function fmt(iso) { if (!iso) return ''; var d = new Date(iso); return d.toLocaleString('sr-Latn-RS', { dateStyle: 'medium', timeStyle: 'short' }); }
  function flash(msg) { var f = document.getElementById('flash'); f.textContent = msg; f.hidden = !msg; if (msg) setTimeout(function () { f.hidden = true; }, 5000); }

  function api(path, opts) {
    opts = opts || {};
    opts.headers = Object.assign({ 'X-Admin-Action': '1' }, opts.headers || {});
    opts.credentials = 'same-origin';
    return fetch(path, opts).then(function (r) {
      if (r.status === 403) throw new Error('Nemate pristup (prijava je istekla?). Osvežite stranicu.');
      var ct = r.headers.get('Content-Type') || '';
      if (ct.indexOf('application/json') < 0) { if (!r.ok) throw new Error('Greška ' + r.status); return r; }
      return r.json().then(function (b) { if (!r.ok) throw new Error(b.error || ('Greška ' + r.status)); return b; });
    });
  }

  // ---- tabs
  document.querySelectorAll('[role=tab]').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('[role=tab]').forEach(function (x) { x.setAttribute('aria-selected', x === t ? 'true' : 'false'); });
      document.querySelectorAll('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== t.getAttribute('data-tab'); });
      var tab = t.getAttribute('data-tab');
      if (tab === 'countries') renderCollective();
      if (tab === 'stats') renderStats();
      if (tab === 'audit') loadAudit();
    });
  });

  // ---- data
  function answerList(v) { return v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]; }
  function emailCounts() { var m = {}; ROWS.forEach(function (r) { m[r.email] = (m[r.email] || 0) + 1; }); return m; }
  function groups() { var s = {}; ROWS.forEach(function (r) { s[r.group_key] = (s[r.group_key] || 0) + 1; }); return Object.keys(s).sort(function (a, b) { return a.localeCompare(b, 'sr'); }).map(function (g) { return { g: g, n: s[g] }; }); }

  function load() {
    return api('/admin/api/responses').then(function (d) {
      ROWS = d.responses;
      fillGroupSelects();
      renderList();
      if (selected) { var r = ROWS.filter(function (x) { return x.id === selected; })[0]; if (r) renderDetail(r); else renderEmptyDetail(); }
    }).catch(function (e) { flash(e.message); });
  }

  function fillGroupSelects() {
    ['f-group', 'c-group'].forEach(function (id) {
      var sel = document.getElementById(id), keep = sel.value;
      clear(sel);
      if (id === 'f-group') sel.appendChild(h('option', { value: '', text: 'Sve države' }));
      groups().forEach(function (x) { sel.appendChild(h('option', { value: x.g, text: x.g + ' (' + x.n + ')' })); });
      if (keep && Array.prototype.some.call(sel.options, function (o) { return o.value === keep; })) sel.value = keep;
    });
  }

  // ---- list + detail ("Odgovori")
  function matches(r) {
    var g = document.getElementById('f-group').value, st = STATUS_FILTER, q = document.getElementById('q').value.trim().toLowerCase();
    if (g && r.group_key !== g) return false;
    if (st && r.status !== st) return false;
    if (q) {
      var hay = [r.email, r.group_key, r.admin_note || ''].concat(Object.keys(r.answers).map(function (k) { return answerList(r.answers[k]).join(' '); })).join(' ').toLowerCase();
      if (hay.indexOf(q) < 0) return false;
    }
    return true;
  }

  function renderList() {
    var ul = document.getElementById('list'), dups = emailCounts();
    clear(ul);
    var shown = ROWS.filter(matches);
    var c = { new: 0, included: 0, excluded: 0 };
    ROWS.forEach(function (r) { c[r.status]++; });
    document.getElementById('ov-total').textContent = String(ROWS.length);
    document.getElementById('ov-new').textContent = String(c.new);
    document.getElementById('ov-included').textContent = String(c.included);
    document.getElementById('ov-excluded').textContent = String(c.excluded);
    document.getElementById('ov-new-note').textContent = c.new ? 'za pregled' : 'sve pregledano';
    var badge = document.getElementById('badge-new'); badge.textContent = String(c.new); badge.hidden = c.new === 0;
    document.getElementById('count').textContent = 'Prikazano ' + shown.length + ' od ' + ROWS.length + ' odgovora.';
    shown.forEach(function (r) {
      var t = h('span', { className: 't' }, ['#' + r.id + ' · ' + (r.answers.emirat || '—'), h('span', { className: 'status status-' + r.status, text: STATUS[r.status] })]);
      if (dups[r.email] > 1) t.appendChild(h('span', { className: 'status status-dup', text: 'isti email ×' + dups[r.email] }));
      var b = h('button', { type: 'button', 'aria-current': r.id === selected ? 'true' : 'false', onclick: function () { selected = r.id; renderList(); renderDetail(r); } }, [
        t, h('span', { className: 's', text: fmt(r.created_at) }), h('span', { className: 's', text: r.email }),
      ]);
      ul.appendChild(h('li', null, [b]));
    });
  }

  function renderEmptyDetail() { var d = document.getElementById('detail'); clear(d); d.appendChild(h('p', { className: 'muted', text: 'Izaberite odgovor sa liste da vidite sve odgovore te osobe.' })); }

  function valueNode(v) {
    var list = answerList(v);
    if (list.length === 0) return h('p', { className: 'qv empty', text: 'bez odgovora' });
    if (list.length === 1) return h('p', { className: 'qv', text: list[0] });
    return h('ul', null, list.map(function (x) { return h('li', { className: 'qv', text: x }); }));
  }

  function renderDetail(r) {
    var d = document.getElementById('detail');
    clear(d);
    d.appendChild(h('h2', { text: 'Odgovor #' + r.id }));
    d.appendChild(h('p', { className: 'muted', text: 'Poslato ' + fmt(r.created_at) + ' · verzija upitnika ' + r.form_version + ' · grupa: ' + (r.group_key || '—') }));
    // Every question of the form, in order, with this person's answer (or "bez odgovora").
    FORM.sections.forEach(function (s) {
      d.appendChild(h('h3', { text: s.title }));
      s.questions.forEach(function (q) {
        d.appendChild(h('div', { className: 'qa' }, [h('p', { className: 'ql', text: q.label }), valueNode(r.answers[q.id])]));
      });
    });
    // Answers to questions no longer in the form (older version) are still shown.
    var known = {}; QUESTIONS.forEach(function (q) { known[q.id] = true; });
    Object.keys(r.answers).filter(function (k) { return !known[k]; }).forEach(function (k) {
      d.appendChild(h('div', { className: 'qa' }, [h('p', { className: 'ql', text: k + ' (pitanje iz starije verzije)' }), valueNode(r.answers[k])]));
    });

    // Review: include in / exclude from the country's collective answer.
    var note = h('input', { type: 'text', className: 'input', id: 'rv-note', maxlength: 2000, placeholder: 'Beleška (vidljiva samo administratorima)' });
    note.value = r.admin_note || '';
    var grp = h('input', { type: 'text', className: 'input', id: 'rv-group', maxlength: 80, 'aria-label': 'Država (grupa)' });
    grp.value = r.group_key;
    function save(status) {
      api('/admin/api/responses/' + r.id + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: status, note: note.value, group: grp.value }) })
        .then(function () { flash('Sačuvano.'); return load(); }).catch(function (e) { flash(e.message); });
    }
    var rev = h('div', { className: 'review' }, [
      h('p', { className: 'muted', text: 'Status: ' + STATUS[r.status] + (r.reviewed_by ? ' · ' + r.reviewed_by + ', ' + fmt(r.reviewed_at) : '') }),
      h('div', { className: 'row', hidden: true }, [grp]),
      h('div', { className: 'row' }, [note]),
      h('div', { className: 'row' }, [
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'included' ? ' on' : ''), text: 'Uključi u zajednički odgovor', onclick: function () { save('included'); } }),
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'excluded' ? ' on' : ''), text: 'Isključi', onclick: function () { save('excluded'); } }),
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'new' ? ' on' : ''), text: 'Vrati na „Novi”', onclick: function () { save('new'); } }),
        h('button', { type: 'button', className: 'button button-small button-danger-outline', text: 'Obriši', onclick: function () {
          if (!confirm('Trajno obrisati odgovor #' + r.id + '? Ovo se ne može poništiti.')) return;
          api('/admin/api/responses/' + r.id, { method: 'DELETE' }).then(function () { selected = null; renderEmptyDetail(); flash('Obrisano.'); return load(); }).catch(function (e) { flash(e.message); });
        } }),
      ]),
    ]);
    d.appendChild(rev);
  }

  ['q', 'f-group'].forEach(function (id) { document.getElementById(id).addEventListener('input', renderList); });
  document.querySelectorAll('[data-status]').forEach(function (b) {
    b.addEventListener('click', function () {
      STATUS_FILTER = b.getAttribute('data-status');
      document.querySelectorAll('[data-status]').forEach(function (x) { x.setAttribute('aria-pressed', x === b ? 'true' : 'false'); });
      renderList();
    });
  });
  document.getElementById('reload').addEventListener('click', load);

  function download(group) {
    var url = '/admin/api/export.csv' + (group !== undefined ? '?group=' + encodeURIComponent(group) : '');
    api(url).then(function (r) { return r.blob(); }).then(function (b) {
      var a = h('a', { href: URL.createObjectURL(b), download: group ? 'odgovori-' + group + '.csv' : 'odgovori.csv' });
      document.body.appendChild(a); a.click(); a.remove();
    }).catch(function (e) { flash(e.message); });
  }
  document.getElementById('export').addEventListener('click', function () { download(); });
  document.getElementById('c-export').addEventListener('click', function () { download(document.getElementById('c-group').value); });

  // ---- collective answer per country
  function collectiveRows() {
    var g = document.getElementById('c-group').value, withNew = document.getElementById('c-new').checked;
    return ROWS.filter(function (r) { return r.group_key === g && (r.status === 'included' || (withNew && r.status === 'new')); });
  }

  function aggregate(rows) {
    // For each question: counts per option (choice questions) or the list of texts.
    return QUESTIONS.filter(function (q) { return q.type !== 'email' && !q.groupBy; }).map(function (q) {
      var counts = {}, texts = [], answered = 0;
      rows.forEach(function (r) {
        var list = answerList(r.answers[q.id]);
        if (list.length) answered++;
        list.forEach(function (v) { if (q.type === 'text' || q.type === 'textarea') texts.push(v); else counts[v] = (counts[v] || 0) + 1; });
      });
      var ordered = [];
      if (q.options) q.options.forEach(function (o) { ordered.push([o, counts[o] || 0]); delete counts[o]; });
      Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; }).forEach(function (k) { ordered.push([k, counts[k]]); });
      return { q: q, answered: answered, counts: ordered, texts: texts };
    });
  }

  function bars(counts) {
    var max = Math.max.apply(null, counts.map(function (c) { return c[1]; }).concat([1]));
    return h('ul', { className: 'hbars-list' }, counts.map(function (c) {
      var fill = h('span', { className: 'bar-fill' }); fill.style.width = Math.round(c[1] / max * 100) + '%';
      return h('li', { className: 'hbar' }, [h('span', { className: 'bar-name', text: c[0] }), h('span', { className: 'bar-track' }, [fill]), h('span', { className: 'bar-value', text: String(c[1]) })]);
    }));
  }

  function renderCollective() {
    var box = document.getElementById('collective'), rows = collectiveRows(), g = document.getElementById('c-group').value;
    clear(box);
    box.className = 'card coll';
    if (!g) { box.appendChild(h('p', { className: 'muted', text: 'Još nema odgovora.' })); return; }
    box.appendChild(h('h2', { text: 'Zajednički odgovor: ' + g }));
    box.appendChild(h('p', { className: 'muted', text: 'Zasnovano na ' + rows.length + ' pojedinačnih odgovora.' }));
    aggregate(rows).forEach(function (a) {
      box.appendChild(h('h3', { text: a.q.label }));
      if (a.q.type === 'text' || a.q.type === 'textarea') {
        if (!a.texts.length) { box.appendChild(h('p', { className: 'muted', text: 'bez odgovora' })); return; }
        box.appendChild(h('ol', { className: 'texts' }, a.texts.map(function (t) { return h('li', { text: t }); })));
      } else {
        box.appendChild(bars(a.counts));
      }
    });
  }

  function collectiveText() {
    var g = document.getElementById('c-group').value, rows = collectiveRows(), out = [];
    out.push('Zajednički odgovor za državu: ' + g);
    out.push('(objedinjeno iz ' + rows.length + ' pojedinačnih odgovora)');
    aggregate(rows).forEach(function (a) {
      out.push('', a.q.label);
      if (a.q.type === 'text' || a.q.type === 'textarea') {
        if (!a.texts.length) out.push('  – bez odgovora');
        a.texts.forEach(function (t) { out.push('  – ' + t.replace(/\n/g, '\n    ')); });
      } else {
        a.counts.filter(function (c) { return c[1] > 0; }).forEach(function (c) { out.push('  – ' + c[0] + ': ' + c[1]); });
      }
    });
    return out.join('\n');
  }

  document.getElementById('c-group').addEventListener('change', renderCollective);
  document.getElementById('c-new').addEventListener('change', renderCollective);
  document.getElementById('c-copy').addEventListener('click', function () {
    navigator.clipboard.writeText(collectiveText()).then(function () { flash('Zajednički odgovor je kopiran.'); }, function () { flash('Kopiranje nije uspelo.'); });
  });

  // ---- stats
  function renderStats() {
    var box = document.getElementById('stats');
    clear(box);
    var by = {};
    ROWS.forEach(function (r) { var x = by[r.group_key] = by[r.group_key] || { new: 0, included: 0, excluded: 0 }; x[r.status]++; });
    var tbody = h('tbody');
    var tot = { new: 0, included: 0, excluded: 0 };
    groups().forEach(function (x) {
      var s = by[x.g]; tot.new += s.new; tot.included += s.included; tot.excluded += s.excluded;
      tbody.appendChild(h('tr', null, [h('td', { text: x.g }), h('td', { text: String(x.n) }), h('td', { text: String(s.new) }), h('td', { text: String(s.included) }), h('td', { text: String(s.excluded) })]));
    });
    tbody.appendChild(h('tr', null, [h('th', { text: 'Ukupno' }), h('th', { text: String(ROWS.length) }), h('th', { text: String(tot.new) }), h('th', { text: String(tot.included) }), h('th', { text: String(tot.excluded) })]));
    box.appendChild(h('h2', { text: 'Odgovori po statusu' }));
    box.appendChild(h('div', { className: 'table-wrap stats-table' }, [h('table', { className: 'data' }, [h('thead', null, [h('tr', null, ['Grupa', 'Ukupno', 'Novi', 'Uključeni', 'Isključeni'].map(function (t) { return h('th', { text: t }); }))]), tbody])]));
    box.appendChild(h('h2', { text: 'Izbori (bez isključenih odgovora)' }));
    var all = aggregate(ROWS.filter(function (r) { return r.status !== 'excluded'; }));
    all.filter(function (a) { return a.q.type !== 'text' && a.q.type !== 'textarea'; }).forEach(function (a) {
      box.appendChild(h('h3', { text: a.q.label }));
      box.appendChild(bars(a.counts));
    });
    box.className = 'card coll';
  }

  // ---- audit
  function loadAudit() {
    api('/admin/api/audit').then(function (d) {
      var tb = document.querySelector('#audit tbody'); clear(tb);
      d.entries.forEach(function (e) { tb.appendChild(h('tr', null, [h('td', { text: fmt(e.at) }), h('td', { text: e.actor }), h('td', { text: e.action }), h('td', { text: e.target_id === null ? '' : String(e.target_id) }), h('td', { text: e.detail || '' })])); });
    }).catch(function (e) { flash(e.message); });
  }

  // ---- start
  Promise.all([api('/admin/api/me'), api('/admin/api/form')]).then(function (res) {
    document.getElementById('me').textContent = res[0].email;
    FORM = res[1].form;
    QUESTIONS = []; FORM.sections.forEach(function (s) { s.questions.forEach(function (q) { QUESTIONS.push(q); }); });
    return load();
  }).catch(function (e) { flash(e.message); });
})();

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
      if (tab === 'ai') { loadAi(); loadSummary(); }
      if (tab === 'admins') loadAdmins();
      if (window.matchMedia('(max-width: 720px)').matches) window.scrollTo(0, 0); // bottom bar: start each tab at the top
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
      fillEmiratSlicer();
      renderList();
      if (!document.querySelector('[data-panel=stats]').hidden) renderStats();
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

  function cellText(v) {
    var list = answerList(v);
    return list.join('; ');
  }

  function renderList() {
    var table = document.getElementById('resp-table'), thead = table.tHead, tbody = table.tBodies[0], dups = emailCounts();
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

    clear(thead); clear(tbody);
    var head = h('tr', null, [h('th', { text: '#' }), h('th', { text: 'Poslato' }), h('th', { text: 'Status' })]);
    QUESTIONS.forEach(function (q) { head.appendChild(h('th', { text: q.short || q.label, title: q.label })); });
    head.appendChild(h('th', { text: 'Beleška' }));
    thead.appendChild(head);
    if (!shown.length) { tbody.appendChild(h('tr', null, [h('td', { colspan: String(QUESTIONS.length + 4), className: 'empty', text: ROWS.length ? 'Nijedan odgovor ne odgovara pretrazi.' : 'Još nema odgovora.' })])); return; }
    shown.forEach(function (r) {
      var st = h('td', { className: 'nowrap' }, [h('span', { className: 'status status-' + r.status, text: STATUS[r.status] })]);
      if (dups[r.email] > 1) { st.appendChild(document.createTextNode(' ')); st.appendChild(h('span', { className: 'status status-dup', text: 'isti email ×' + dups[r.email] })); }
      var tr = h('tr', { tabindex: '0', 'aria-selected': r.id === selected ? 'true' : 'false' }, [
        h('td', { className: 'num nowrap', text: String(r.id) }),
        h('td', { className: 'nowrap', text: fmt(r.created_at) }),
        st,
      ]);
      QUESTIONS.forEach(function (q) {
        var t = cellText(r.answers[q.id]);
        var long = q.type === 'textarea' || q.type === 'checkbox' || (t.length > 40);
        var td = h('td', { className: long ? 'cell-text' : '' }, [t ? h('span', { text: t }) : h('span', { className: 'empty', text: '—' })]);
        tr.appendChild(td);
      });
      tr.appendChild(h('td', { className: 'cell-text' }, [h('span', { text: r.admin_note || '' })]));
      function open() { selected = r.id; renderList(); renderDetail(r); openDrawer(); }
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
      tbody.appendChild(tr);
    });
  }

  function openDrawer() { document.getElementById('drawer').hidden = false; document.getElementById('drawer-backdrop').hidden = false; document.getElementById('drawer-close').focus(); }
  function closeDrawer() { document.getElementById('drawer').hidden = true; document.getElementById('drawer-backdrop').hidden = true; selected = null; renderList(); }
  document.getElementById('drawer-close').addEventListener('click', closeDrawer);
  document.getElementById('drawer-backdrop').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !document.getElementById('drawer').hidden) closeDrawer(); });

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
    function save(status) {
      api('/admin/api/responses/' + r.id + '/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: status, note: note.value }) })
        .then(function () { flash('Sačuvano.'); return load(); }).catch(function (e) { flash(e.message); });
    }
    var rev = h('div', { className: 'review' }, [
      h('p', { className: 'muted', text: 'Status: ' + STATUS[r.status] + (r.reviewed_by ? ' · ' + r.reviewed_by + ', ' + fmt(r.reviewed_at) : '') }),
      h('div', { className: 'row' }, [note]),
      h('div', { className: 'row' }, [
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'included' ? ' on' : ''), text: 'Uključi u zajednički odgovor', onclick: function () { save('included'); } }),
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'excluded' ? ' on' : ''), text: 'Isključi', onclick: function () { save('excluded'); } }),
        h('button', { type: 'button', className: 'button button-small button-secondary' + (r.status === 'new' ? ' on' : ''), text: 'Vrati na „Novi”', onclick: function () { save('new'); } }),
        h('button', { type: 'button', className: 'button button-small button-danger-outline', text: 'Obriši', onclick: function () {
          if (!confirm('Trajno obrisati odgovor #' + r.id + '? Ovo se ne može poništiti.')) return;
          api('/admin/api/responses/' + r.id, { method: 'DELETE' }).then(function () { closeDrawer(); flash('Obrisano.'); return load(); }).catch(function (e) { flash(e.message); });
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
  // The collective answer's own export: no emails, notes, ids or times; only the responses in it.
  document.getElementById('c-export').addEventListener('click', function () {
    var url = '/admin/api/collective.csv' + (document.getElementById('c-new').checked ? '?new=1' : '');
    api(url).then(function (r) { return r.blob(); }).then(function (b) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'zajednicki-odgovor-uae.csv'; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }).catch(function (e) { flash(e.message); });
  });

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

  function bars(counts, base) {
    var max = Math.max.apply(null, counts.map(function (c) { return c[1]; }).concat([1]));
    return h('ul', { className: 'hbars-list' + (base ? ' with-pct' : '') }, counts.map(function (c) {
      var fill = h('span', { className: 'bar-fill' }); fill.style.width = Math.round(c[1] / max * 100) + '%';
      var val = String(c[1]) + (base ? ' · ' + Math.round(c[1] / base * 100) + '%' : '');
      return h('li', { className: 'hbar' }, [h('span', { className: 'bar-name', text: c[0] }), h('span', { className: 'bar-track' }, [fill]), h('span', { className: 'bar-value', text: val })]);
    }));
  }

  // Collapsible questions (Zajednički, Statistika, Predlog): a click on the header folds the block
  // down to its title and the answer count. The choice is kept while the page is open.
  var COLLAPSED = {};
  function qHead(key, title, subNodes, extra) {
    var btn = h('button', { type: 'button', className: 'q-toggle', 'aria-expanded': COLLAPSED[key] ? 'false' : 'true' }, [
      h('span', { className: 'q-chev', 'aria-hidden': 'true' }),
      h('span', { className: 'q-titles' }, [h('span', { className: 'q-title', text: title }), h('span', { className: 'q-sub' }, subNodes)]),
    ]);
    var head = h('div', { className: 'q-head' }, [h('h3', { className: 'q-h' }, [btn]), extra || null]);
    head.addEventListener('click', function (e) {
      if (e.target.closest('.ai-actions')) return; // the action buttons do their own thing
      COLLAPSED[key] = !COLLAPSED[key];
      head.parentNode.classList.toggle('is-collapsed', COLLAPSED[key]);
      btn.setAttribute('aria-expanded', COLLAPSED[key] ? 'false' : 'true');
    });
    return head;
  }
  function qBlock(tag, className, key, head, body) {
    return h(tag, { className: className + ' q-block' + (COLLAPSED[key] ? ' is-collapsed' : ''), 'data-key': key }, [head].concat(body));
  }
  function answeredText(n, base) { return 'Odgovorilo ' + n + ' od ' + base + (base ? ' (' + Math.round(n / base * 100) + '%)' : ''); }

  function renderCollective() {
    var box = document.getElementById('collective'), rows = collectiveRows(), g = document.getElementById('c-group').value;
    clear(box);
    box.className = 'card coll';
    if (!g) { box.appendChild(h('p', { className: 'muted', text: 'Još nema odgovora.' })); return; }
    box.appendChild(h('h2', { text: 'Zajednički odgovor: ' + g }));
    box.appendChild(h('p', { className: 'muted', text: 'Zasnovano na ' + rows.length + ' pojedinačnih odgovora.' }));
    aggregate(rows).forEach(function (a) {
      var body;
      if (a.q.type === 'text' || a.q.type === 'textarea') {
        body = a.texts.length ? h('ol', { className: 'texts' }, a.texts.map(function (t) { return h('li', { text: t }); })) : h('p', { className: 'muted', text: 'bez odgovora' });
      } else body = bars(a.counts, rows.length);
      var key = 'c:' + a.q.id;
      box.appendChild(qBlock('section', 'coll-q', key, qHead(key, a.q.label, [answeredText(a.answered, rows.length)]), [body]));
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

  // ---- stats: every question, every registered answer
  function statRows() {
    var em = document.getElementById('s-emirat').value, st = document.getElementById('s-status').value;
    return ROWS.filter(function (r) {
      if (em && r.answers.emirat !== em) return false;
      if (st === 'notexcluded' && r.status === 'excluded') return false;
      if (st === 'included' && r.status !== 'included') return false;
      return true;
    });
  }

  function fillEmiratSlicer() {
    var sel = document.getElementById('s-emirat'), keep = sel.value;
    var q = QUESTIONS.filter(function (x) { return x.id === 'emirat'; })[0];
    clear(sel);
    sel.appendChild(h('option', { value: '', text: 'Svi emirati' }));
    ((q && q.options) || []).forEach(function (o) { sel.appendChild(h('option', { value: o, text: o })); });
    sel.value = keep;
  }

  function words(texts) {
    var STOP = ' i u na za da se je su od do sa ili ne a o to kao što sto koji koja koje kod ali bi biti smo ste sam još jos više vise po iz ih im ga mu nas vas li će ce ova ovo taj ta te tj itd npr the and of to '.split(' ');
    var m = {};
    texts.forEach(function (t) { (t.toLowerCase().match(/[\p{L}]{3,}/gu) || []).forEach(function (w) { if (STOP.indexOf(' ' + w + ' ') < 0 && STOP.indexOf(w) < 0) m[w] = (m[w] || 0) + 1; }); });
    return Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }).slice(0, 12).map(function (w) { return [w, m[w]]; });
  }

  function renderStats() {
    var box = document.getElementById('stats');
    clear(box);
    var rows = statRows(), n = rows.length;
    box.appendChild(h('div', { className: 'kpis' }, [
      h('div', { className: 'ov-card' }, [h('p', { className: 'ov-label', text: 'Osoba u izboru' }), h('p', { className: 'ov-value', text: String(n) })]),
      h('div', { className: 'ov-card' }, [h('p', { className: 'ov-label', text: 'Svih odgovora' }), h('p', { className: 'ov-value', text: String(ROWS.length) })]),
    ]));
    if (!n) { box.appendChild(h('p', { className: 'muted', text: 'Nema odgovora u ovom izboru.' })); return; }
    QUESTIONS.forEach(function (q, idx) {
      var answered = rows.filter(function (r) { return answerList(r.answers[q.id]).length > 0; });
      var key = 's:' + q.id;
      var card = qBlock('article', 'card q-stat', key, qHead(key, (idx + 1) + '. ' + q.label, [answeredText(answered.length, n) + (q.required ? '' : ' · opciono')]), []);
      if (q.type === 'email') {
        var uniq = {}; answered.forEach(function (r) { uniq[r.email] = 1; });
        card.appendChild(h('p', { text: Object.keys(uniq).length + ' različitih email adresa; ' + (answered.length - Object.keys(uniq).length) + ' ponovljenih.' }));
      } else if (q.type === 'text' || q.type === 'textarea') {
        var texts = answered.map(function (r) { return cellText(r.answers[q.id]); });
        var lens = texts.map(function (t) { return (t.match(/\S+/g) || []).length; });
        var avg = lens.length ? Math.round(lens.reduce(function (a, b) { return a + b; }, 0) / lens.length) : 0;
        card.appendChild(h('p', { className: 'small', text: 'Prosečna dužina odgovora: ' + avg + ' reči.' }));
        var w = words(texts);
        if (w.length) { card.appendChild(h('p', { className: 'small muted', text: 'Najčešće reči:' })); card.appendChild(bars(w)); }
        var det = h('details', null, [h('summary', { text: 'Svi odgovori (' + texts.length + ')' }), h('ol', { className: 'texts' }, answered.map(function (r) { return h('li', { text: cellText(r.answers[q.id]) + '  (#' + r.id + ')' }); }))]);
        card.appendChild(det);
      } else {
        var counts = {}, others = [];
        (q.options || []).forEach(function (o) { counts[o] = 0; });
        answered.forEach(function (r) {
          answerList(r.answers[q.id]).forEach(function (v) {
            if (v.indexOf('Drugo: ') === 0) { others.push({ id: r.id, t: v.slice(7) }); counts['Drugo'] = (counts['Drugo'] || 0) + 1; }
            else counts[v] = (counts[v] || 0) + 1;
          });
        });
        var list = Object.keys(counts).map(function (k) { return [k, counts[k]]; });
        card.appendChild(bars(list, n));
        if (others.length) card.appendChild(h('details', null, [h('summary', { text: 'Odgovori pod „Drugo” (' + others.length + ')' }), h('ol', { className: 'texts' }, others.map(function (o) { return h('li', { text: o.t + '  (#' + o.id + ')' }); }))]));
      }
      box.appendChild(card);
    });
  }
  document.getElementById('s-emirat').addEventListener('change', renderStats);
  document.getElementById('s-status').addEventListener('change', renderStats);

  // ---- audit
  // Every admin sees the changes; logins/views and downloads reach only AUDIT_VIEWERS (the server
  // decides). On those rows an orange dot follows the time: "visible to you only".
  var CAN_VIEW_AUDIT = false;
  var ACTION_LABEL = { view: 'Prijava / pregled odgovora', export: 'Preuzimanje (CSV)', review: 'Pregled odgovora', delete: 'Brisanje', admin: 'Administratori' };
  var PRIVATE_KINDS = { view: true, export: true };
  function privateDot() { return h('span', { className: 'private-dot', role: 'img', 'aria-label': 'Vidljivo samo vama', title: 'Vidljivo samo vama' }); }
  function loadAudit() {
    api('/admin/api/audit').then(function (d) {
      var tb = document.querySelector('#audit tbody'); clear(tb);
      d.entries.forEach(function (e) {
        var when = h('td', null, [fmt(e.at), PRIVATE_KINDS[e.action] ? privateDot() : null]);
        tb.appendChild(h('tr', null, [when, h('td', { text: e.actor }), h('td', { text: ACTION_LABEL[e.action] || e.action }), h('td', { text: e.target_id === null ? '' : String(e.target_id) }), h('td', { text: e.detail || '' })]));
      });
    }).catch(function (e) { flash(e.message); });
  }

  // ---- administrators
  var ME = '';
  function decide(email, approve) {
    if (!approve && !confirm('Odbiti zahtev za ' + email + '?')) return;
    api('/admin/api/admins/requests/' + (approve ? 'approve' : 'reject'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email }) })
      .then(function () { flash((approve ? 'Odobren pristup: ' : 'Odbijen zahtev: ') + email); loadAdmins(); }).catch(function (e) { flash(e.message); });
  }
  function renderRequests(list) {
    var pending = list.filter(function (r) { return r.status === 'pending'; });
    var badge = document.getElementById('badge-req'); badge.textContent = String(pending.length); badge.hidden = pending.length === 0;
    var card = document.getElementById('requests-card'), ul = document.getElementById('request-list'); clear(ul);
    card.hidden = list.length === 0;
    list.forEach(function (r) {
      var isPending = r.status === 'pending';
      ul.appendChild(h('li', null, [
        h('span', { className: 'admin-email', text: r.email }),
        h('span', { className: 'tag', text: isPending ? 'čeka odobrenje' : 'odbijen' }),
        h('span', { className: 'small muted', text: isPending ? fmt(r.requested_at) : (r.decided_by + ', ' + fmt(r.decided_at)) }),
        r.note ? h('span', { className: 'request-note', text: '„' + r.note + '”' }) : null,
        isPending ? h('span', { className: 'request-actions' }, [
          h('button', { type: 'button', className: 'button button-small', text: 'Odobri', onclick: function () { decide(r.email, true); } }),
          h('button', { type: 'button', className: 'button button-small button-danger-outline', text: 'Odbij', onclick: function () { decide(r.email, false); } }),
        ]) : null,
      ]));
    });
  }
  // The activity log sits under "Admini" as a collapsible section, only for AUDIT_VIEWERS.
  var auditBox = document.getElementById('audit-box');
  auditBox.addEventListener('toggle', function () { if (auditBox.open) loadAudit(); });
  function loadAdmins() {
    auditBox.hidden = !CAN_VIEW_AUDIT;
    if (CAN_VIEW_AUDIT && auditBox.open) loadAudit();
    api('/admin/api/admins').then(function (d) {
      renderRequests(d.requests || []);
      var ul = document.getElementById('admin-list'); clear(ul);
      var last = d.lastActivity || null; // only for AUDIT_VIEWERS
      function lastNode(email) {
        if (!last) return null;
        return h('span', { className: 'small muted last-activity' }, ['Poslednja aktivnost: ' + (last[email] ? fmt(last[email]) : 'nikad'), privateDot()]);
      }
      d.founders.forEach(function (e) {
        ul.appendChild(h('li', null, [h('span', { className: 'admin-email', text: e }), h('span', { className: 'tag', text: 'osnovni' }), e === ME ? h('span', { className: 'small muted', text: '(vi)' }) : null, lastNode(e)]));
      });
      d.added.forEach(function (a) {
        ul.appendChild(h('li', null, [
          h('span', { className: 'admin-email', text: a.email }),
          h('span', { className: 'small muted', text: 'dodao/la ' + a.added_by + ', ' + fmt(a.added_at) }),
          lastNode(a.email),
          a.email === ME ? h('span', { className: 'small muted', text: '(vi)' }) : h('button', { type: 'button', className: 'button button-small button-danger-outline', text: 'Ukloni', onclick: function () {
            if (!confirm('Ukloniti ' + a.email + ' iz administratora?')) return;
            api('/admin/api/admins/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: a.email }) })
              .then(function () { flash('Uklonjen: ' + a.email); loadAdmins(); }).catch(function (e) { flash(e.message); });
          } }),
        ]));
      });
    }).catch(function (e) { flash(e.message); });
  }
  document.getElementById('admin-add').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var input = document.getElementById('admin-email'), email = input.value.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { flash('Unesite ispravnu email adresu.'); input.focus(); return; }
    api('/admin/api/admins', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email }) })
      .then(function () { input.value = ''; flash('Dodat administrator: ' + email); loadAdmins(); }).catch(function (e) { flash(e.message); });
  });

  // ---- AI predlog: a proposed collective answer per question (Workers AI), with filters.
  // Proposals and running requests belong to one filter choice (status|emirat). A result that comes
  // back after the filters changed is never shown under the new choice.
  var AI = { key: '', proposals: {}, stats: {}, answered: null, total: 0, links: 0, busy: {}, seq: 0, loadedSeq: -1 };
  // Mirrors questionKind in src/recommend.ts: choice questions are counted (no AI), open text goes to the AI.
  var PROFILE_IDS = { emirat: true, usaglasavanje: true };
  function questionKind(q) {
    if (q.type === 'email') return null;
    if (q.type === 'radio' || q.type === 'checkbox') return PROFILE_IDS[q.id] ? 'profile' : 'stat';
    return q.type === 'textarea' ? 'ai' : 'links';
  }
  var KIND_LABEL = { stat: 'Statistika · bez AI', ai: 'Tekst · AI', profile: 'Podaci o uzorku · bez AI', links: 'Linkovi · bez AI' };
  function aiFilters() { return { status: document.getElementById('ai-status').value, emirat: document.getElementById('ai-emirat').value }; }
  function aiKey(f) { return f.status + '|' + f.emirat; }
  function aiQuestions() { return QUESTIONS.filter(function (q) { return questionKind(q) === 'ai'; }); }
  function aiCount() { return aiRows().length; }
  function aiRows() {
    var f = aiFilters();
    return ROWS.filter(function (r) {
      var okStatus = f.status === 'included' ? r.status === 'included' : (r.status === 'included' || r.status === 'new');
      return okStatus && (!f.emirat || answerList(r.answers.emirat).indexOf(f.emirat) >= 0);
    });
  }
  function fillAiEmirat() {
    var sel = document.getElementById('ai-emirat'); if (sel.options.length > 1) return;
    var q = QUESTIONS.filter(function (x) { return x.id === 'emirat'; })[0];
    ((q && q.options) || []).forEach(function (o) { sel.appendChild(h('option', { value: o, text: o })); });
  }
  function setUsage(d) {
    document.getElementById('ai-limit').textContent = String(d.limit);
    document.getElementById('ai-used').textContent = String(d.usedToday);
    AI.left = Math.max(0, d.limit - d.usedToday);
  }
  function loadAi() {
    fillAiEmirat();
    var f = aiFilters(), key = aiKey(f), seq = ++AI.seq;
    if (AI.key !== key) { AI.key = key; AI.proposals = {}; AI.stats = {}; AI.answered = null; renderAi(); }
    document.getElementById('ai-count').textContent = 'U izboru: ' + aiCount() + ' odgovora.';
    return api('/admin/api/ai?status=' + encodeURIComponent(f.status) + '&emirat=' + encodeURIComponent(f.emirat)).then(function (d) {
      if (seq !== AI.seq || key !== AI.key) return; // a newer load or another filter choice won
      AI.proposals = {}; d.proposals.forEach(function (p) { AI.proposals[p.question_id] = p; });
      AI.stats = {}; d.stats.forEach(function (r) { AI.stats[r.question_id] = r; });
      AI.total = d.total; AI.links = d.links; AI.answered = d.answered || {};
      document.getElementById('ai-count').textContent = 'U izboru: ' + d.total + ' odgovora.';
      AI.loadedSeq = seq; setUsage(d); renderAi();
    }).catch(function (e) { flash(e.message); });
  }
  // f: the filters captured when the run was asked for (not read again later).
  function runAi(q, f) {
    var key = aiKey(f), busyKey = key + '#' + q.id;
    // A run already going for this question and filter is joined, not started again (the PNG waits for it).
    if (AI.busy[busyKey]) return AI.busy[busyKey];
    AI.busy[busyKey] = true; aiRefresh(q);
    var run = api('/admin/api/ai/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q.id, status: f.status, emirat: f.emirat }) })
      .then(function (d) { setUsage(d); if (AI.key === key) AI.proposals[q.id] = d.proposal; })
      .catch(function (e) { flash(q.short + ': ' + e.message); throw e; })
      .then(function () { delete AI.busy[busyKey]; aiRefresh(q); }, function (e) { delete AI.busy[busyKey]; aiRefresh(q); throw e; });
    AI.busy[busyKey] = run;
    return run;
  }
  function pctText(p) { return Math.round(p) + '%'; }
  function copyText(t, done) { navigator.clipboard.writeText(t).then(function () { flash(done); }, function () { flash('Kopiranje nije uspelo.'); }); }
  // The text copied for a counted question: the recommendation, the numbers and how it was decided.
  function statText(num, q, r) {
    var out = [num + '. ' + q.label, r.summary];
    r.options.forEach(function (o) { out.push('– ' + o.label + ': ' + o.count + ' (' + pctText(o.pct) + ')'); });
    out.push('Kako je izvedeno: ' + r.explanation.join(' '));
    return out.join('\n');
  }
  function statBlock(q, r) {
    var picked = {}; r.picks.forEach(function (p) { picked[p] = true; });
    var profile = r.kind === 'profile';
    var table = h('table', { className: 'rec-table' }, [
      h('thead', null, [h('tr', null, [h('th', { text: 'Odgovor' }), h('th', { className: 'num', text: 'Broj' }), h('th', { className: 'num', text: '% od ' + r.answered })])]),
      h('tbody', null, r.options.slice().sort(function (a, b) { return (a.other ? 1 : 0) - (b.other ? 1 : 0) || b.count - a.count; }).map(function (o) {
        return h('tr', { className: picked[o.label] ? 'picked' : (o.other ? 'other' : '') }, [h('td', { text: o.label }), h('td', { className: 'num', text: String(o.count) }), h('td', { className: 'num', text: pctText(o.pct) })]);
      })),
    ]);
    return [
      h('div', { className: 'rec' + (profile ? ' rec-profile' : '') }, [
        h('p', { className: 'rec-title', text: profile ? 'Raspodela (bez odluke)' : 'Statistička preporuka' }),
        h('p', { className: 'rec-text', text: r.summary }),
      ]),
      r.answered ? table : null,
      h('details', { open: profile ? null : true }, [
        h('summary', { className: 'small', text: 'Kako su izračunati procenti i odluka' }),
        h('ul', { className: 'rec-how' }, r.explanation.map(function (e) { return h('li', { text: e }); })),
      ]),
    ];
  }
  // One card per question. A run updates only its own card (aiRefresh), so the page never jumps.
  function aiCard(q, idx) {
      var kind = questionKind(q); if (!kind) return null;
      var num = idx + 1, body = [], actions = [];
      if (kind === 'stat' || kind === 'profile') {
        var r = AI.stats[q.id];
        if (!r) body.push(h('p', { className: 'muted small', text: 'Računam…' }));
        else {
          body = statBlock(q, r);
          if (kind === 'stat' && r.answered) actions.push(h('button', { type: 'button', className: 'button button-small button-secondary', text: 'Kopiraj', onclick: function () { copyText(statText(num, q, r), 'Preporuka je kopirana.'); } }));
        }
      } else if (kind === 'links') {
        body.push(h('p', { className: 'small', text: AI.links + ' od ' + AI.total + ' odgovora u izboru ima priložen link. Linkovi se ne šalju AI-ju; otvorite ih u tabu Odgovori.' }));
      } else {
        var p = AI.proposals[q.id], busy = AI.busy[AI.key + '#' + q.id];
        if (p) actions.push(h('button', { type: 'button', className: 'button button-small button-secondary', text: 'Kopiraj', onclick: function () { copyText(p.output, 'Predlog je kopiran.'); } }));
        actions.push(h('button', { type: 'button', className: 'button button-small' + (p ? ' button-secondary' : ''), disabled: busy ? true : null, text: busy ? 'AI radi…' : (p ? 'Ponovi' : 'Napravi AI predlog'), onclick: function () {
          if (p && !confirm('Ponoviti AI predlog za ovo pitanje? Troši jedan od preostalih ' + AI.left + ' današnjih AI predloga.')) return;
          runAi(q, aiFilters()).catch(function () {});
        } }));
        body.push(p ? h('p', { className: 'ai-output', text: p.output }) : h('p', { className: 'muted small', text: busy ? 'AI piše predlog…' : 'Još nema AI predloga za ovaj izbor odgovora.' }));
        if (p) body.push(h('p', { className: 'caption muted', text: 'AI predlog od ' + fmt(p.at) + ' · ' + p.responses + ' odgovora · pokrenuo/la ' + p.actor }));
      }
      // Text questions use the server's counts (the same as the statistics and the PNG); the list
      // loaded with the page is only a fallback until they arrive.
      var inSel = aiRows(), fromServer = AI.answered && Object.prototype.hasOwnProperty.call(AI.answered, q.id);
      var ans = fromServer ? AI.answered[q.id] : inSel.filter(function (r) { return answerList(r.answers[q.id]).length > 0; }).length;
      var base = fromServer ? AI.total : inSel.length;
      var key = 'p:' + q.id, card = qBlock('article', 'card ai-card', key, qHead(key, num + '. ' + q.label, [
        h('span', { className: 'kind kind-' + kind, text: KIND_LABEL[kind] }), answeredText(ans, base),
      ], h('div', { className: 'ai-actions' }, actions)), body);
      card.setAttribute('data-q', q.id);
      return card;
  }
  function renderAi() {
    var box = document.getElementById('ai-list'), frag = document.createDocumentFragment();
    QUESTIONS.forEach(function (q, idx) { var c = aiCard(q, idx); if (c) frag.appendChild(c); });
    clear(box); box.appendChild(frag);
  }
  function aiRefresh(q) {
    var old = document.querySelector('#ai-list [data-q="' + q.id + '"]');
    if (!old) return renderAi();
    var wasFocused = old.contains(document.activeElement);
    var card = aiCard(q, QUESTIONS.indexOf(q));
    old.replaceWith(card);
    if (wasFocused) { var b = card.querySelector('.ai-actions button:last-child'); if (b && !b.disabled) b.focus({ preventScroll: true }); }
  }
  ['ai-status', 'ai-emirat'].forEach(function (id) { document.getElementById(id).addEventListener('change', loadAi); });
  document.getElementById('ai-all').addEventListener('click', function () {
    var todo = aiQuestions().filter(function (q) { return !AI.proposals[q.id]; });
    if (todo.length === 0) { flash('Sva tekstualna pitanja već imaju AI predlog. Za novi koristite „Ponovi” kod pitanja.'); return; }
    if (todo.length > AI.left) { flash('Za ' + todo.length + ' pitanja treba ' + todo.length + ' AI predloga, a danas je preostalo ' + AI.left + '.'); return; }
    if (!confirm('Napraviti AI predlog za ' + todo.length + ' tekstualna pitanja bez predloga? To troši ' + todo.length + ' od preostalih ' + AI.left + ' današnjih AI predloga.')) return;
    var f = aiFilters(), key = aiKey(f);
    todo.reduce(function (chain, q) {
      return chain.then(function () { return AI.key === key ? runAi(q, f) : undefined; }); // stop if the filters changed
    }, Promise.resolve()).catch(function () {});
  });
  document.getElementById('ai-copy').addEventListener('click', function () {
    var out = [];
    QUESTIONS.forEach(function (q, i) {
      var kind = questionKind(q), r = AI.stats[q.id], p = AI.proposals[q.id];
      if (kind === 'stat' && r && r.answered) out.push(statText(i + 1, q, r));
      else if (kind === 'ai' && p) out.push((i + 1) + '. ' + q.label + '\n' + p.output);
    });
    if (!out.length) { flash('Još nema predloga za kopiranje.'); return; }
    navigator.clipboard.writeText(out.join('\n\n')).then(function () { flash('Svi predlozi su kopirani.'); }, function () { flash('Kopiranje nije uspelo.'); });
  });

  // ---- PNG sažetak: one phone-friendly image of the whole proposal, drawn on a canvas in this
  // browser (no third-party code), stored on the server for all admins until a new one is made.
  var SUMMARY = { meta: null, blobs: null, pdf: null };
  var PNG_W = 1080, PNG_P = 48, CARD_P = 36;
  var C = { bg: '#F7F6F2', card: '#FFFFFF', ink: '#171717', muted: '#4D4D49', line: '#E8E6E1', track: '#EFEDE8', bar: '#9E9B94',
    pick: '#2C5E78', pickSoft: '#DFEBF1', ai: '#7A4F08', aiSoft: '#FAEFD8', head: '#0F1A21', headInk: '#EEE8DE', gold: '#E0B04A' };
  var FONT_T = 'Figtree, system-ui, sans-serif', FONT_D = '"Bricolage Grotesque", Figtree, system-ui, sans-serif';

  function statusLabel(f) {
    return (f.status === 'included' ? 'Samo odgovori uključeni u zajednički odgovor' : 'Svi odgovori (uključeni i još nepregledani)') + ' · ' + (f.emirat || 'svi emirati');
  }
  function filterFromKey(k) { var i = k.indexOf('|'); return { status: k.slice(0, i), emirat: k.slice(i + 1) }; }
  function uaeStamp(d) {
    var p = {}; new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dubai', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false })
      .formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.day + '.' + p.month + '.' + p.year + '. u ' + p.hour + ':' + p.minute + ' (vreme UAE)';
  }

  // A tiny layout engine: every draw call is skipped in a dry run, which only measures heights.
  function Painter(ctx, dry) { this.ctx = ctx; this.dry = dry; }
  Painter.prototype.font = function (w, size, fam) { this.ctx.font = w + ' ' + size + 'px ' + (fam || FONT_T); };
  Painter.prototype.lines = function (text, maxW) {
    var ctx = this.ctx, out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        while (ctx.measureText(w).width > maxW && w.length > 1) { // a very long word: break it
          var cut = w.length - 1; while (cut > 1 && ctx.measureText(w.slice(0, cut)).width > maxW) cut--;
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, cut)); w = w.slice(cut);
        }
        var t = line ? line + ' ' + w : w;
        if (ctx.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
      });
      out.push(line);
    });
    return out;
  };
  Painter.prototype.text = function (text, x, y, maxW, size, weight, color, lh, fam) {
    this.font(weight, size, fam);
    var ls = this.lines(text, maxW), self = this;
    ls.forEach(function (l, i) { if (!self.dry) { self.ctx.fillStyle = color; self.ctx.fillText(l, x, y + size + i * lh); } });
    return y + ls.length * lh + (lh - size) / 2;
  };
  // AI text with Markdown bold (**…**), which the model sometimes writes although the prompt asks for
  // plain text. Each word carries its own markers, so the text can be cut between any two lines.
  function plainAi(text) {
    return String(text).split('\n').map(function (para) {
      para = para.replace(/^\s*#{1,6}\s+/, '').replace(/^(\s*)[-*•]\s+/, '$1– ');
      var bold = false, out = '';
      para.split('**').forEach(function (seg, i) {
        if (i) bold = !bold;
        out += bold ? seg.replace(/\S+/g, function (w) { return '**' + w + '**'; }) : seg;
      });
      return out.replace(/\*\*\*\*/g, '');
    }).join('\n');
  }
  function runsOf(word) { return word.split('**').map(function (t, i) { return { t: t, b: i % 2 === 1 }; }).filter(function (r) { return r.t; }); }
  Painter.prototype.richWidth = function (word, size, weight, bw) {
    var self = this, wd = 0;
    runsOf(word).forEach(function (r) { self.font(r.b ? bw : weight, size); wd += self.ctx.measureText(r.t).width; });
    return wd;
  };
  Painter.prototype.richLines = function (text, maxW, size, weight, bw) {
    var self = this, out = [];
    String(text).split('\n').forEach(function (para) {
      var words = para.split(/\s+/).filter(Boolean), line = '';
      if (!words.length) { out.push(''); return; }
      words.forEach(function (w) {
        while (self.richWidth(w, size, weight, bw) > maxW && w.replace(/\*\*/g, '').length > 1) { // a very long word: break it
          w = w.replace(/\*\*/g, ''); var cut = w.length - 1;
          while (cut > 1 && self.richWidth(w.slice(0, cut), size, weight, bw) > maxW) cut--;
          if (line) { out.push(line); line = ''; }
          out.push(w.slice(0, cut)); w = w.slice(cut);
        }
        var t = line ? line + ' ' + w : w;
        if (line && self.richWidth(t, size, weight, bw) > maxW) { out.push(line); line = w; } else line = t;
      });
      out.push(line);
    });
    return out;
  };
  Painter.prototype.richText = function (text, x, y, maxW, size, weight, bw, color, lh) {
    var ls = this.richLines(text, maxW, size, weight, bw), self = this;
    if (!this.dry) ls.forEach(function (l, i) {
      var cx = x; self.ctx.fillStyle = color;
      l.split(' ').forEach(function (w, j) {
        if (j) { self.font(weight, size); cx += self.ctx.measureText(' ').width; }
        runsOf(w).forEach(function (r) { self.font(r.b ? bw : weight, size); self.ctx.fillText(r.t, cx, y + size + i * lh); cx += self.ctx.measureText(r.t).width; });
      });
    });
    return y + ls.length * lh + (lh - size) / 2;
  };
  Painter.prototype.rect = function (x, y, w, hh, r, color) {
    if (this.dry || hh <= 0 || w <= 0) return;
    var c = this.ctx; c.fillStyle = color; c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, hh, r); else c.rect(x, y, w, hh);
    c.fill();
  };
  Painter.prototype.rightText = function (text, xRight, y, size, weight, color) {
    this.font(weight, size); if (this.dry) return; this.ctx.fillStyle = color; this.ctx.textAlign = 'right'; this.ctx.fillText(text, xRight, y + size); this.ctx.textAlign = 'left';
  };

  function sortedOptions(r) { return r.options.slice().sort(function (a, b) { return (a.other ? 1 : 0) - (b.other ? 1 : 0) || b.count - a.count; }); }
  function paintOptionBars(P, r, opts, x, y, w) {
    var picked = {}; r.picks.forEach(function (p) { picked[p] = true; });
    opts.forEach(function (o) {
      var isPick = !!picked[o.label], valW = 170;
      var label = (isPick ? '✓ ' : '') + o.label;
      var y2 = P.text(label, x, y, w - valW, 28, isPick ? 600 : 400, o.other ? C.muted : C.ink, 36);
      P.rightText(o.count + ' · ' + Math.round(o.pct) + '%', x + w, y, 28, 600, isPick ? C.pick : C.ink);
      P.rect(x, y2 + 4, w, 14, 7, C.track);
      P.rect(x, y2 + 4, Math.max(o.count ? 10 : 0, w * Math.min(o.pct, 100) / 100), 14, 7, isPick ? C.pick : C.bar);
      y = y2 + 34;
    });
    return y;
  }

  function paintCard(P, item, y) {
    var x = PNG_P + CARD_P, w = PNG_W - 2 * PNG_P - 2 * CARD_P, cy = y + CARD_P;
    // A continuation (a card too tall for one phone screen goes on over the next page) repeats only the title.
    cy = P.text(item.num + '. ' + item.label + (item.cont ? ' (nastavak)' : ''), x, cy, w, 34, 700, C.ink, 44);
    if (!item.cont) cy = P.text(item.tag + '  ·  Odgovorilo ' + item.answered + ' od ' + item.base + (item.base ? ' (' + Math.round(item.answered / item.base * 100) + '%)' : ''), x, cy + 4, w, 26, 400, C.muted, 34);
    cy += 18;
    if (item.stat && item.cont) {
      cy = paintOptionBars(P, item.stat, item.opts, x, cy, w);
    } else if (item.stat) {
      var r = item.stat, profile = r.kind === 'profile';
      var boxTop = cy, innerW = w - 48;
      var title = profile ? 'RASPODELA (BEZ ODLUKE)' : 'STATISTIČKA PREPORUKA';
      // measure the recommendation box first
      var dryP = new Painter(P.ctx, true);
      var bh = dryP.text(r.summary, x + 24, dryP.text(title, x + 24, boxTop + 20, innerW, 22, 600, C.pick, 30) + 6, innerW, 28, 600, C.ink, 38) - boxTop + 20;
      P.rect(x, boxTop, w, bh, 16, profile ? C.track : C.pickSoft);
      var ty = P.text(title, x + 24, boxTop + 20, innerW, 22, 600, profile ? C.muted : C.pick, 30);
      P.text(r.summary, x + 24, ty + 6, innerW, 28, 600, C.ink, 38);
      cy = boxTop + bh + 28;
      if (r.answered) cy = paintOptionBars(P, r, item.opts || sortedOptions(r), x, cy, w);
    } else if (item.text !== undefined) {
      var aTop = cy, aW = w - 48;
      var dP = new Painter(P.ctx, true);
      var aTitle = 'SAŽETAK ODGOVORA (AI NACRT)' + (item.cont ? ' · NASTAVAK' : '');
      var ah = dP.richText(item.text, x + 24, dP.text(aTitle, x + 24, aTop + 20, aW, 22, 600, C.ai, 30) + 6, aW, 28, 400, 700, C.ink, 40) - aTop + 20;
      P.rect(x, aTop, w, ah, 16, C.aiSoft);
      var t2 = P.text(aTitle, x + 24, aTop + 20, aW, 22, 600, C.ai, 30);
      P.richText(item.text, x + 24, t2 + 6, aW, 28, 400, 700, C.ink, 40);
      cy = aTop + ah + 12;
    }
    // The first part of a split card says plainly that it goes on, so a page never ends mid-thought.
    if (item.more) cy = P.text('nastavak na sledećoj strani →', x, cy + 4, w, 24, 600, C.muted, 32) + 4;
    return cy + CARD_P - 12;
  }

  function summaryData(f) {
    var now = new Date(), items = [];
    QUESTIONS.forEach(function (q, idx) {
      var kind = questionKind(q); if (!kind || kind === 'links') return;
      // Only server counts, fetched just before (the same request as the statistics).
      var answered = (AI.answered && AI.answered[q.id]) || 0;
      var it = { num: idx + 1, label: q.label, tag: KIND_LABEL[kind], answered: answered, base: AI.total };
      if (kind === 'ai') it.text = AI.proposals[q.id] && answered ? plainAi(AI.proposals[q.id].output) : 'Još nema odgovora na ovo pitanje u ovom izboru.';
      else { it.stat = AI.stats[q.id]; if (!it.stat) return; it.answered = it.stat.answered; it.base = it.stat.total; }
      items.push(it);
    });
    var total = AI.total;
    return { title: (FORM && FORM.title) || 'Kolektivni odgovor', total: total, totalLabel: plural(total, 'osoba je odgovorila', 'osobe su odgovorile', 'osoba je odgovorilo'),
      filter: statusLabel(f), stamp: uaeStamp(now), deadline: FORM && FORM.deadline ? FORM.deadline.split('-').reverse().join('.') + '.' : '', items: items };
  }
  function plural(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
    return many;
  }

  // Pages of 1080x1920 (9:16, one phone screen): messaging apps shrink tall photos until the text is
  // unreadable, but keep a phone-screen page nearly whole. The first page has the big header; the
  // others a slim one; every page has a footer with the date and the page number.
  var PAGE_H = 1920, FOOT_H = 84, SLIM_H = 128, GAP = 24;
  function headerBig(P, d) {
    var inner = PNG_W - 2 * PNG_P;
    var lines = function (Q) {
      var hy = Q.text('KOLEKTIVNI ODGOVOR · UAE', PNG_P, 56, inner, 24, 600, C.gold, 32);
      hy = Q.text(d.title, PNG_P, hy + 10, inner, 44, 700, C.headInk, 54, FONT_D);
      hy = Q.text(String(d.total), PNG_P, hy + 24, inner, 120, 700, C.headInk, 124, FONT_D);
      hy = Q.text(d.totalLabel, PNG_P, hy - 4, inner, 32, 600, C.headInk, 42);
      hy = Q.text(d.filter, PNG_P, hy + 12, inner, 24, 400, C.headInk, 32);
      return Q.text('Stanje na dan ' + d.stamp, PNG_P, hy + 4, inner, 24, 600, C.gold, 32);
    };
    var hH = lines(new Painter(P.ctx, true)) + 48;
    P.rect(0, 0, PNG_W, hH, 0, C.head);
    lines(P);
    return hH;
  }
  function headerSlim(P, d) {
    P.rect(0, 0, PNG_W, SLIM_H, 0, C.head);
    var y = P.text('KOLEKTIVNI ODGOVOR · UAE', PNG_P, 30, PNG_W - 2 * PNG_P, 24, 600, C.gold, 32);
    P.text(d.total + ' ' + d.totalLabel + ' · stanje na dan ' + d.stamp, PNG_P, y + 2, PNG_W - 2 * PNG_P, 24, 400, C.headInk, 32);
    return SLIM_H;
  }
  function footer(P, d, k, n, H) {
    P.rect(PNG_P, H - FOOT_H, PNG_W - 2 * PNG_P, 2, 1, C.line);
    P.text('kolektivni-odgovor.pages.dev · ' + d.stamp, PNG_P, H - FOOT_H + 22, PNG_W - 2 * PNG_P - 200, 22, 400, C.muted, 30);
    P.rightText('strana ' + k + '/' + n, PNG_W - PNG_P, H - FOOT_H + 22, 24, 600, C.ink);
  }
  function cardBlock(item) {
    var inner = PNG_W - 2 * PNG_P;
    function part(o) { var c = {}; Object.keys(item).forEach(function (k) { c[k] = item[k]; }); Object.keys(o).forEach(function (k) { c[k] = o[k]; }); return c; }
    return {
      paint: function (P, y) {
        var h2 = paintCard(new Painter(P.ctx, true), item, y) - y;
        P.rect(PNG_P, y, inner, h2, 28, C.card); paintCard(P, item, y); return y + h2;
      },
      // The largest first part that fits in avail px, and the rest as a continuation; null if not even
      // one line (or one option) fits. Statistics split between options. Text splits where a paragraph
      // or bullet ends if that keeps most of the space used, else after a sentence, else between lines.
      split: function (probe, avail) {
        var units, make, rank = function () { return 0; };
        if (item.text !== undefined) {
          units = probe.richLines(item.text, PNG_W - 2 * PNG_P - 2 * CARD_P - 48, 28, 400, 700);
          var paraEnd = [], src = String(item.text).split('\n'), li = 0;
          src.forEach(function (para) { li += probe.richLines(para, PNG_W - 2 * PNG_P - 2 * CARD_P - 48, 28, 400, 700).length; paraEnd[li] = true; });
          // rank of a cut before line k: 2 = between paragraphs, 1 = after a sentence, 0 = mid-sentence
          rank = function (k) { return paraEnd[k] || units[k - 1] === '' || units[k] === '' ? 2 : /[.!?:;)](\*\*)?$/.test(units[k - 1]) ? 1 : 0; };
          // Lines of one paragraph are joined back with spaces, so a continuation keeps its paragraphs
          // (and wraps into the same lines again).
          make = function (a, b, cont, more) {
            var t = ''; for (var j = a; j < b; j++) t += units[j] + (j === b - 1 ? '' : paraEnd[j + 1] ? '\n' : ' ');
            return part({ text: t.replace(/^\n+/, '').replace(/\n+$/, ''), cont: cont, more: more });
          };
        } else if (item.stat && item.stat.answered) {
          units = item.opts || sortedOptions(item.stat);
          make = function (a, b, cont, more) { return part({ opts: units.slice(a, b), cont: cont, more: more }); };
        } else return null;
        var fit = [];
        for (var k = 1; k < units.length; k++) {
          if (paintCard(probe, make(0, k, item.cont, true), 0) <= avail) fit.push(k); else break;
        }
        if (!fit.length) return null;
        var best = fit[fit.length - 1], top = fit[fit.length - 1];
        for (var r = 2; r >= 1; r--) {
          var c = fit.filter(function (k) { return rank(k) >= r; }).pop();
          if (c && c >= top * 0.6) { best = c; break; }
        }
        return [cardBlock(make(0, best, item.cont, true)), cardBlock(make(best, units.length, true, false))];
      },
    };
  }
  function summaryBlocks(d) {
    var inner = PNG_W - 2 * PNG_P, blocks = d.items.map(cardBlock);
    blocks.push({ paint: function (P, y) {
      y = P.text('Procenti: udeo onih koji su odgovorili na to pitanje (kod pitanja sa više izbora zbir prelazi 100%). ✓ označava statističku preporuku. Tekstualni delovi su AI sažeci odgovora (nacrt), bez imena i ličnih podataka; pojedinačni odgovori nisu prikazani.', PNG_P, y, inner, 22, 400, C.muted, 32);
      return P.text('Rok za odgovore: ' + d.deadline, PNG_P, y + 6, inner, 22, 600, C.muted, 32);
    } });
    return blocks;
  }
  // Every page stays exactly 1080x1920: a card that does not fit goes to the next page, and a card
  // taller than a whole page is split into continuation cards.
  var MIN_SPLIT = 360; // below this much free space a card is not started, it moves to the next page
  function paginate(d) {
    var probe = new Painter(document.createElement('canvas').getContext('2d'), true);
    var top1 = headerBig(probe, d) + 32, bodyTop = SLIM_H + 32, limit = PAGE_H - FOOT_H - GAP;
    var pages = [], cur = { items: [], y: top1 }, queue = summaryBlocks(d), guard = 0;
    function place(b, h2) { cur.items.push({ b: b, y: cur.y }); cur.y += h2 + GAP; }
    function next() { pages.push(cur); cur = { items: [], y: bodyTop }; }
    while (queue.length && guard++ < 500) {
      var b = queue.shift(), h2 = b.paint(probe, 0), avail = limit - cur.y;
      if (h2 <= avail) { place(b, h2); continue; }
      // Doesn't fit here: move it whole to a fresh page if it fits there, or if little space is left.
      if (cur.items.length && (h2 <= limit - bodyTop || avail < MIN_SPLIT)) { next(); queue.unshift(b); continue; }
      var parts = b.split ? b.split(probe, avail) : null;
      if (parts) { place(parts[0], parts[0].paint(probe, 0)); next(); queue.unshift(parts[1]); continue; }
      if (cur.items.length) { next(); queue.unshift(b); continue; }
      place(b, h2); // cannot happen with real data (one line or one option always fits); kept within the page
    }
    if (cur.items.length || !pages.length) pages.push(cur);
    return pages;
  }
  function renderPages(d) {
    var pages = paginate(d), n = pages.length;
    return Promise.all(pages.map(function (pg, i) {
      var H = PAGE_H;
      var canvas = document.createElement('canvas'); canvas.width = PNG_W; canvas.height = H;
      var ctx = canvas.getContext('2d'); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, PNG_W, H);
      var P = new Painter(ctx, false);
      if (i === 0) headerBig(P, d); else headerSlim(P, d);
      pg.items.forEach(function (it) { it.b.paint(P, it.y); });
      footer(P, d, i + 1, n, H);
      return new Promise(function (res, rej) { canvas.toBlob(function (b) { if (b) res(b); else rej(new Error('PNG nije napravljen.')); }, 'image/png'); });
    }));
  }

  // A minimal PDF (no library): one page per image, each image embedded as JPEG. Shared as a document,
  // a PDF keeps full quality in WhatsApp and Viber.
  function jpegOf(blob) {
    return createImageBitmap(blob).then(function (bmp) {
      var c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      c.getContext('2d').drawImage(bmp, 0, 0);
      return new Promise(function (res, rej) { c.toBlob(function (b) { if (b) res(b); else rej(new Error('PDF nije napravljen.')); }, 'image/jpeg', 0.92); })
        .then(function (j) { return j.arrayBuffer(); }).then(function (buf) { return { data: new Uint8Array(buf), w: bmp.width, h: bmp.height }; });
    });
  }
  function buildPdf(imgs) {
    var enc = new TextEncoder(), parts = [], len = 0, offs = [];
    function push(x) { var b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; }
    function obj(id, write) { offs[id] = len; push(id + ' 0 obj\n'); write(); push('\nendobj\n'); }
    push('%PDF-1.4\n'); push(new Uint8Array([0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A]));
    var kids = imgs.map(function (_, i) { return (3 + 3 * i) + ' 0 R'; }).join(' ');
    obj(1, function () { push('<< /Type /Catalog /Pages 2 0 R >>'); });
    obj(2, function () { push('<< /Type /Pages /Kids [' + kids + '] /Count ' + imgs.length + ' >>'); });
    imgs.forEach(function (im, i) {
      var pid = 3 + 3 * i, w = im.w / 2, hh = im.h / 2, s = 'q ' + w + ' 0 0 ' + hh + ' 0 0 cm /Im0 Do Q';
      obj(pid, function () { push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + hh + '] /Resources << /XObject << /Im0 ' + (pid + 2) + ' 0 R >> >> /Contents ' + (pid + 1) + ' 0 R >>'); });
      obj(pid + 1, function () { push('<< /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream'); });
      obj(pid + 2, function () {
        push('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.data.length + ' >>\nstream\n');
        push(im.data); push('\nendstream');
      });
    });
    var count = 3 + 3 * imgs.length, xref = len, x = 'xref\n0 ' + count + '\n0000000000 65535 f \n';
    for (var id = 1; id < count; id++) x += ('0000000000' + offs[id]).slice(-10) + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + count + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }

  function pngStatus(t) { var el = document.getElementById('png-status'); el.textContent = t || ''; el.hidden = !t; }
  function summaryName(m, ext, page) { return 'kolektivni-odgovor-uae-' + m.at.slice(0, 10) + (page ? '-' + page : '') + '.' + ext; }
  function loadSummary(retry) {
    return api('/admin/api/summary').then(function (d) {
      SUMMARY.meta = d.summary; SUMMARY.blobs = null; SUMMARY.pdf = null;
      var box = document.getElementById('png-current'), make = document.getElementById('png-make');
      make.textContent = d.summary ? 'Napravi novi PNG sažetak' : 'Napravi PNG sažetak';
      if (!d.summary) { box.hidden = true; return; }
      var m = d.summary, thumbs = document.getElementById('png-thumbs'); clear(thumbs);
      document.getElementById('png-meta').textContent = 'Poslednji sažetak: ' + uaeStamp(new Date(m.at)) + ' · ' + m.pages + (m.pages === 1 ? ' strana' : (m.pages < 5 ? ' strane' : ' strana')) + ' · napravio/la ' + m.actor + ' · ' + statusLabel(filterFromKey(m.filter_key));
      for (var k = 1; k <= m.pages; k++) {
        var src = '/admin/api/summary.png?v=' + m.id + '&page=' + k;
        thumbs.appendChild(h('a', { href: src, target: '_blank', rel: 'noopener', className: 'png-thumb-link', title: 'Strana ' + k }, [h('img', { src: src, className: 'png-thumb', alt: 'PNG sažetak, strana ' + k + ' od ' + m.pages, loading: 'lazy' })]));
      }
      box.hidden = false;
      // Fetched and turned into a PDF now, so "Podeli" opens the share sheet right on the tap.
      var urls = []; for (var i = 1; i <= m.pages; i++) urls.push('/admin/api/summary.png?v=' + m.id + '&page=' + i);
      return Promise.all(urls.map(function (u) {
        return fetch(u, { credentials: 'same-origin' }).then(function (r) {
          if (r.status === 409) { var e = new Error('PNG sažetak je u međuvremenu zamenjen.'); e.replaced = true; throw e; }
          if (!r.ok) throw new Error('PNG strana nije učitana.'); return r.blob();
        });
      }))
        .then(function (blobs) {
          if (!SUMMARY.meta || SUMMARY.meta.id !== m.id) return;
          SUMMARY.blobs = blobs;
          return Promise.all(blobs.map(jpegOf)).then(function (imgs) { if (SUMMARY.meta && SUMMARY.meta.id === m.id) SUMMARY.pdf = buildPdf(imgs); });
        }, function (e) {
          // Another admin made a new summary while these pages loaded: load the new one as a whole.
          if (e.replaced && !retry) return loadSummary(true);
          throw e;
        });
    }).catch(function (e) { flash(e.message); });
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  function shareFiles(files, fallback) {
    var m = SUMMARY.meta;
    var data = { files: files, title: 'Kolektivni odgovor UAE', text: 'Presek odgovora – stanje na dan ' + uaeStamp(new Date(m.at)) };
    if (navigator.canShare && navigator.canShare(data)) navigator.share(data).catch(function (e) { if (e && e.name !== 'AbortError') flash('Deljenje nije uspelo.'); });
    else { flash('Ovaj pregledač ne podržava deljenje fajlova; fajl se preuzima, pa ga podelite iz preuzetih fajlova.'); fallback(); }
  }
  function ready(what) { if (!SUMMARY.meta) return false; if (!SUMMARY[what]) { flash('Sažetak se još priprema; pokušajte ponovo za trenutak.'); return false; } return true; }
  function downloadImages() { SUMMARY.blobs.forEach(function (b, i) { setTimeout(function () { saveBlob(b, summaryName(SUMMARY.meta, 'png', i + 1)); }, i * 400); }); }
  function downloadPdf() { saveBlob(SUMMARY.pdf, summaryName(SUMMARY.meta, 'pdf')); }
  document.getElementById('png-share').addEventListener('click', function () {
    if (!ready('blobs')) return;
    shareFiles(SUMMARY.blobs.map(function (b, i) { return new File([b], summaryName(SUMMARY.meta, 'png', i + 1), { type: 'image/png' }); }), downloadImages);
  });
  document.getElementById('png-share-pdf').addEventListener('click', function () {
    if (!ready('pdf')) return;
    shareFiles([new File([SUMMARY.pdf], summaryName(SUMMARY.meta, 'pdf'), { type: 'application/pdf' })], downloadPdf);
  });
  document.getElementById('png-download').addEventListener('click', function () { if (ready('blobs')) downloadImages(); });
  document.getElementById('png-pdf').addEventListener('click', function () { if (ready('pdf')) downloadPdf(); });

  var PNG_BUSY = false;
  document.getElementById('png-make').addEventListener('click', function () {
    if (PNG_BUSY) return;
    var f = aiFilters(), key = aiKey(f), btn = this;
    PNG_BUSY = true; btn.disabled = true; pngStatus('Učitavam najnovije odgovore…');
    var need = [], i = 0;
    // Fresh counts first (new responses may have come in since the tab was opened): the drafts needed
    // and every number in the image come from this one server answer.
    var load = loadAi(), mySeq = AI.seq;
    load.then(function () {
      if (AI.key !== key || AI.loadedSeq !== mySeq) throw new Error('Podaci nisu učitani; PNG nije napravljen.');
      // AI drafts are reused when they were made from the same number of responses; otherwise redone.
      // A question nobody answered in this selection gets no AI run (the image says so instead).
      need = aiQuestions().filter(function (q) {
        var p = AI.proposals[q.id];
        return AI.answered[q.id] > 0 && (!p || p.responses !== AI.total);
      });
      if (need.length > AI.left) throw new Error('Za PNG treba ' + need.length + ' novih AI predloga, a danas je preostalo ' + AI.left + '.');
      var msg = (need.length ? 'Prvo će se napraviti ' + need.length + ' AI predlog(a) za tekstualna pitanja (troši ' + need.length + ' od preostalih ' + AI.left + ' današnjih). ' : 'Svi AI predlozi su ažurni, novi se ne prave. ')
        + 'Zatim ćete pregledati AI sažetke, pa se pravi PNG sažetak za izbor „' + statusLabel(f) + '” koji zamenjuje prethodni. Nastaviti?';
      pngStatus('');
      if (!confirm(msg)) throw new Error('PNG sažetak nije napravljen.');
    }).then(function () {
      return need.reduce(function (chain, q) {
        return chain.then(function () {
          i++;
          var p = AI.proposals[q.id]; // a run that finished in the meantime (e.g. started by hand) is enough
          if (AI.key === key && p && p.responses === AI.total && !AI.busy[key + '#' + q.id]) return;
          pngStatus('AI predlog ' + i + ' od ' + need.length + ': ' + q.short + '…'); return runAi(q, f);
        });
      }, Promise.resolve());
    }).then(function () {
      // Also wait for any other run still going for this selection (e.g. a "Ponovi" clicked before).
      return Promise.all(Object.keys(AI.busy).filter(function (k) { return k.indexOf(key + '#') === 0; }).map(function (k) { return AI.busy[k]; }));
    }).then(function () {
      if (AI.key !== key) throw new Error('Filteri su promenjeni; PNG nije napravljen.');
      // Read the counts again and check every draft against them, so the image never mixes a draft
      // made from more (or fewer) responses with the statistics next to it.
      var again = loadAi(), s2 = AI.seq;
      return again.then(function () {
        if (AI.key !== key || AI.loadedSeq !== s2) throw new Error('Podaci nisu učitani; PNG nije napravljen.');
        var stale = aiQuestions().filter(function (q) { var p = AI.proposals[q.id]; return AI.answered[q.id] > 0 && (!p || p.responses !== AI.total); });
        if (stale.length) throw new Error('U međuvremenu su stigli novi odgovori, pa AI predlozi više ne odgovaraju broju odgovora. Kliknite ponovo na PNG sažetak; biće dopunjeni samo predlozi koji fale.');
      });
    }).then(function () {
      // Everything the image shows is frozen now, for the captured filters; nothing is read again later.
      var d = summaryData(f);
      pngStatus('');
      showReview(d, f);
    }).catch(function (e) { pngStatus(''); flash(e.message); })
      .then(function () { PNG_BUSY = false; btn.disabled = false; });
  });

  // Privacy gate: the AI drafts go into an image meant for sharing, and the model can still slip in a
  // name or quote someone. An admin reads (and may edit) every draft and confirms before anything is drawn.
  var REVIEW = null;
  function showReview(d, f) {
    var box = document.getElementById('png-review'), list = document.getElementById('png-review-list'), ok = document.getElementById('png-review-ok');
    clear(list); ok.checked = false; document.getElementById('png-render').disabled = true;
    REVIEW = { d: d, f: f, fields: [] };
    d.items.forEach(function (it) {
      if (it.text === undefined) return;
      var ta = h('textarea', { className: 'textarea png-review-text', rows: '6', maxlength: '4000', 'aria-label': 'AI sažetak: ' + it.label });
      ta.value = it.text;
      REVIEW.fields.push({ item: it, ta: ta });
      list.appendChild(h('div', { className: 'png-review-item' }, [h('p', { className: 'small', text: it.num + '. ' + it.label }), ta]));
    });
    box.hidden = false;
    box.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function hideReview() { REVIEW = null; document.getElementById('png-review').hidden = true; clear(document.getElementById('png-review-list')); }
  document.getElementById('png-review-ok').addEventListener('change', function () { document.getElementById('png-render').disabled = !this.checked; });
  document.getElementById('png-review-cancel').addEventListener('click', function () { hideReview(); flash('PNG sažetak nije napravljen.'); });
  document.getElementById('png-render').addEventListener('click', function () {
    if (!REVIEW || !document.getElementById('png-review-ok').checked || PNG_BUSY) return;
    var d = REVIEW.d, f = REVIEW.f, btn = this;
    REVIEW.fields.forEach(function (x) { x.item.text = x.ta.value.trim() || '(bez sažetka)'; });
    PNG_BUSY = true; btn.disabled = true; pngStatus('Crtam PNG…');
    (document.fonts && document.fonts.load ? Promise.all(['400 28px Figtree', '600 28px Figtree', '700 34px Figtree', '700 44px "Bricolage Grotesque"'].map(function (x) { return document.fonts.load(x); })) : Promise.resolve())
      .then(function () { return renderPages(d); }).then(function (blobs) {
        pngStatus('Čuvam PNG (' + blobs.length + ' strane)…');
        var form = new FormData(); blobs.forEach(function (b, i) { form.append('page', b, 'strana-' + (i + 1) + '.png'); });
        return api('/admin/api/summary?status=' + encodeURIComponent(f.status) + '&emirat=' + encodeURIComponent(f.emirat), { method: 'POST', body: form });
      }).then(function () { hideReview(); pngStatus(''); flash('PNG sažetak je napravljen.'); return loadSummary(); })
      .catch(function (e) { pngStatus(''); flash(e.message); })
      .then(function () { PNG_BUSY = false; btn.disabled = !document.getElementById('png-review-ok').checked; });
  });

  // ---- start
  Promise.all([api('/admin/api/me'), api('/admin/api/form')]).then(function (res) {
    ME = res[0].email;
    CAN_VIEW_AUDIT = !!res[0].canViewAudit;
    document.getElementById('me').textContent = res[0].email;
    FORM = res[1].form;
    QUESTIONS = []; FORM.sections.forEach(function (s) { s.questions.forEach(function (q) { QUESTIONS.push(q); }); });
    loadAdmins();
    return load();
  }).catch(function (e) { flash(e.message); });
})();

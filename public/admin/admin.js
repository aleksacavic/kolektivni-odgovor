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
      if (tab === 'ai') loadAi();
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
  var AI = { key: '', proposals: {}, stats: {}, total: 0, links: 0, busy: {}, seq: 0 };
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
    if (AI.key !== key) { AI.key = key; AI.proposals = {}; AI.stats = {}; renderAi(); }
    document.getElementById('ai-count').textContent = 'U izboru: ' + aiCount() + ' odgovora.';
    return api('/admin/api/ai?status=' + encodeURIComponent(f.status) + '&emirat=' + encodeURIComponent(f.emirat)).then(function (d) {
      if (seq !== AI.seq || key !== AI.key) return; // a newer load or another filter choice won
      AI.proposals = {}; d.proposals.forEach(function (p) { AI.proposals[p.question_id] = p; });
      AI.stats = {}; d.stats.forEach(function (r) { AI.stats[r.question_id] = r; });
      AI.total = d.total; AI.links = d.links;
      setUsage(d); renderAi();
    }).catch(function (e) { flash(e.message); });
  }
  // f: the filters captured when the run was asked for (not read again later).
  function runAi(q, f) {
    var key = aiKey(f), busyKey = key + '#' + q.id;
    if (AI.busy[busyKey]) return Promise.resolve();
    AI.busy[busyKey] = true; aiRefresh(q);
    return api('/admin/api/ai/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ question: q.id, status: f.status, emirat: f.emirat }) })
      .then(function (d) { setUsage(d); if (AI.key === key) AI.proposals[q.id] = d.proposal; })
      .catch(function (e) { flash(q.short + ': ' + e.message); throw e; })
      .then(function () { delete AI.busy[busyKey]; aiRefresh(q); }, function (e) { delete AI.busy[busyKey]; aiRefresh(q); throw e; });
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
      var inSel = aiRows(), ans = inSel.filter(function (r) { return answerList(r.answers[q.id]).length > 0; }).length;
      var key = 'p:' + q.id, card = qBlock('article', 'card ai-card', key, qHead(key, num + '. ' + q.label, [
        h('span', { className: 'kind kind-' + kind, text: KIND_LABEL[kind] }), answeredText(ans, inSel.length),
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

// Public questionnaire: renders the questions from /api/form on one page and sends the answers to
// /api/submit. Everything is built with DOM APIs (no innerHTML), as the CSP and the review rules require.
(function () {
  'use strict';
  var widgetId = null;
  var turnstileReady = false;
  var FORM = null;

  window.onTurnstileLoad = function () {
    var el = document.getElementById('turnstile');
    if (!el || !window.turnstile) return;
    widgetId = window.turnstile.render(el, {
      sitekey: el.getAttribute('data-sitekey'),
      action: 'submit',
      language: 'sr',
      theme: document.documentElement.getAttribute('data-theme') || 'auto',
      size: 'flexible',
      callback: function () { setError('turnstileToken', ''); },
      'error-callback': function () { setError('turnstileToken', 'Sigurnosna provera nije mogla da se učita. Osvežite stranicu.'); },
    });
    turnstileReady = true;
  };

  function h(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) for (var k in attrs) {
      if (attrs[k] === null || attrs[k] === undefined || attrs[k] === false) continue;
      if (k === 'text') el.textContent = attrs[k];
      else if (k === 'className') el.className = attrs[k];
      else el.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    }
    (children || []).forEach(function (c) { if (c) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }

  function setError(id, msg) {
    var el = document.getElementById(id + '-error');
    if (!el) return;
    el.textContent = msg || '';
    el.hidden = !msg;
    var card = document.getElementById('q-' + id);
    if (card) card.classList.toggle('has-error', !!msg);
    if (id === 'consent') document.getElementById('consent').setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function renderQuestion(q) {
    var otherLabel = FORM.otherLabel;
    var labelId = 'label-' + q.id;
    var choice = q.type === 'radio' || q.type === 'checkbox' || q.type === 'scale';
    var card = h('div', { className: 'question', id: 'q-' + q.id });
    var title = h(choice ? 'p' : 'label', { className: 'q-label', id: labelId, 'for': choice ? null : 'f-' + q.id }, [q.label]);
    if (q.required) title.appendChild(h('span', { className: 'req', 'aria-hidden': 'true', text: ' *' }));
    card.appendChild(title);
    if (q.help) card.appendChild(h('p', { className: 'help', id: 'help-' + q.id, text: q.help }));
    var described = (q.help ? 'help-' + q.id + ' ' : '') + q.id + '-error';

    if (q.type === 'email' || q.type === 'text') {
      card.appendChild(h('input', { className: 'input', id: 'f-' + q.id, name: q.id, type: q.type === 'email' ? 'email' : 'text', inputmode: q.type === 'email' ? 'email' : null, maxlength: q.maxLength || (q.type === 'email' ? 254 : 200), autocomplete: q.type === 'email' ? 'email' : 'off', required: !!q.required, 'aria-describedby': described, placeholder: q.type === 'email' ? 'ime@primer.com' : 'Vaš odgovor' }));
    } else if (q.type === 'textarea') {
      card.appendChild(h('textarea', { className: 'input textarea', id: 'f-' + q.id, name: q.id, rows: 5, maxlength: q.maxLength || 4000, required: !!q.required, 'aria-describedby': described, placeholder: 'Vaš odgovor' }));
    } else if (q.type === 'radio' || q.type === 'checkbox') {
      var group = h('div', { className: 'options', role: q.type === 'radio' ? 'radiogroup' : 'group', 'aria-labelledby': labelId, 'aria-describedby': described });
      var opts = (q.options || []).slice();
      if (q.allowOther) opts.push(otherLabel);
      opts.forEach(function (opt, i) {
        var id = 'f-' + q.id + '-' + i;
        var input = h('input', { type: q.type, id: id, name: q.id, value: opt });
        var row = h('div', { className: 'check' }, [input, h('label', { 'for': id, text: opt === otherLabel ? otherLabel + ':' : opt })]);
        group.appendChild(row);
        if (opt === otherLabel) {
          var other = h('input', { type: 'text', id: 'f-' + q.id + '-other', className: 'input other', maxlength: 200, 'aria-label': otherLabel + ' – upišite odgovor', placeholder: 'Upišite odgovor' });
          other.addEventListener('input', function () { if (other.value.trim() && !input.disabled) input.checked = true; limitChecks(q); });
          row.appendChild(other);
        }
        if (q.type === 'checkbox') input.addEventListener('change', function () { limitChecks(q); });
      });
      card.appendChild(group);
    } else if (q.type === 'select') {
      var sel = h('select', { className: 'select', id: 'f-' + q.id, name: q.id, 'aria-describedby': described }, [h('option', { value: '', text: 'Izaberite…' })]);
      (q.options || []).forEach(function (o) { sel.appendChild(h('option', { value: o, text: o })); });
      if (q.allowOther) sel.appendChild(h('option', { value: otherLabel, text: otherLabel }));
      card.appendChild(sel);
      if (q.allowOther) card.appendChild(h('input', { type: 'text', id: 'f-' + q.id + '-other', className: 'input other', maxlength: 200, placeholder: 'Upišite odgovor' }));
    } else if (q.type === 'scale') {
      var scale = h('div', { className: 'options', role: 'radiogroup', 'aria-labelledby': labelId });
      for (var n = q.min || 1; n <= (q.max || 5); n++) {
        var sid = 'f-' + q.id + '-' + n;
        var lbl = String(n) + (n === (q.min || 1) && q.minLabel ? ' – ' + q.minLabel : '') + (n === (q.max || 5) && q.maxLabel ? ' – ' + q.maxLabel : '');
        scale.appendChild(h('div', { className: 'check' }, [h('input', { type: 'radio', id: sid, name: q.id, value: String(n) }), h('label', { 'for': sid, text: lbl })]));
      }
      card.appendChild(scale);
    }
    card.appendChild(h('p', { className: 'error', id: q.id + '-error', hidden: true }));
    return card;
  }

  // "Izaberite do 3": once the limit is reached, the other boxes are disabled.
  function limitChecks(q) {
    if (q.type !== 'checkbox' || !q.maxChoices) return;
    var boxes = document.querySelectorAll('input[type=checkbox][name="' + q.id + '"]');
    var n = 0;
    boxes.forEach(function (b) { if (b.checked) n++; });
    boxes.forEach(function (b) { b.disabled = !b.checked && n >= q.maxChoices; });
  }

  // Draft: what the person has typed is kept in this browser until the answer is sent, so a reload,
  // a lost connection or a failed send never loses it. Removed as soon as the answer is registered.
  var DRAFT_KEY = 'kolektivni-odgovor-draft';
  function saveDraft() {
    try {
      var c = collect();
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ answers: c.answers, other: c.other }));
    } catch (e) { /* storage blocked: nothing to do */ }
  }
  function restoreDraft() {
    var d;
    try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { d = null; }
    if (!d || typeof d !== 'object') return;
    FORM.sections.forEach(function (s) { s.questions.forEach(function (q) {
      var v = d.answers && d.answers[q.id];
      if (v !== undefined) {
        if (q.type === 'radio' || q.type === 'checkbox' || q.type === 'scale') {
          var list = Array.isArray(v) ? v : [v];
          document.querySelectorAll('input[name="' + q.id + '"]').forEach(function (b) { b.checked = list.indexOf(b.value) >= 0; });
          limitChecks(q);
        } else {
          var el = document.getElementById('f-' + q.id);
          if (el && typeof v === 'string') el.value = v;
        }
      }
      var o = d.other && d.other[q.id];
      var oe = document.getElementById('f-' + q.id + '-other');
      if (oe && typeof o === 'string') oe.value = o;
    }); });
  }
  function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ } }

  function render() {
    var root = document.getElementById('sections');
    FORM.sections.forEach(function (s) {
      var sec = h('section', { className: 'card section-card' }, [h('h2', { text: s.title })]);
      if (s.description) sec.appendChild(h('p', { className: 'help', text: s.description }));
      s.questions.forEach(function (q) { sec.appendChild(renderQuestion(q)); });
      root.appendChild(sec);
    });
  }

  function collect() {
    var answers = {}, other = {}, errors = {};
    FORM.sections.forEach(function (s) { s.questions.forEach(function (q) {
      var v;
      if (q.type === 'email' || q.type === 'text' || q.type === 'textarea' || q.type === 'select') {
        v = document.getElementById('f-' + q.id).value.trim();
        if (v) answers[q.id] = v;
      } else if (q.type === 'radio' || q.type === 'scale') {
        var c = document.querySelector('input[name="' + q.id + '"]:checked');
        if (c) answers[q.id] = c.value;
      } else if (q.type === 'checkbox') {
        var list = [];
        document.querySelectorAll('input[name="' + q.id + '"]:checked').forEach(function (b) { list.push(b.value); });
        if (list.length) answers[q.id] = list;
      }
      if (q.allowOther) {
        var o = document.getElementById('f-' + q.id + '-other');
        var picked = answers[q.id] === FORM.otherLabel || (Array.isArray(answers[q.id]) && answers[q.id].indexOf(FORM.otherLabel) >= 0);
        if (picked) {
          if (o && o.value.trim()) other[q.id] = o.value.trim();
          else errors[q.id] = 'Upišite odgovor pod „' + FORM.otherLabel + '”.';
        }
      }
      if (q.required && answers[q.id] === undefined) errors[q.id] = 'Ovo pitanje je obavezno.';
      if (q.type === 'email' && answers[q.id] && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(answers[q.id])) errors[q.id] = 'Unesite ispravnu email adresu.';
    }); });
    return { answers: answers, other: other, errors: errors };
  }

  function showErrors(errors) {
    var first = null;
    Object.keys(errors).forEach(function (k) {
      setError(k, errors[k]);
      if (!first) first = document.getElementById('q-' + k) || document.getElementById(k + '-error');
    });
    if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); var f = first.querySelector && first.querySelector('input, textarea, select'); if (f) f.focus({ preventScroll: true }); }
  }

  function clearErrors() {
    document.querySelectorAll('.error').forEach(function (e) { e.hidden = true; e.textContent = ''; });
    document.querySelectorAll('.has-error').forEach(function (e) { e.classList.remove('has-error'); });
  }

  function onSubmit(ev) {
    ev.preventDefault();
    clearErrors();
    var c = collect();
    var errors = c.errors;
    var consent = document.getElementById('consent').checked;
    if (!consent) errors.consent = 'Potrebna je vaša saglasnost sa obaveštenjem o privatnosti.';
    var token = turnstileReady && widgetId !== null ? window.turnstile.getResponse(widgetId) : '';
    if (!token && Object.keys(errors).length === 0) errors.turnstileToken = 'Završite sigurnosnu proveru.';
    if (Object.keys(errors).length) { showErrors(errors); return; }

    var btn = document.getElementById('submit');
    btn.disabled = true;
    btn.textContent = 'Šaljem…';
    fetch('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ answers: c.answers, other: c.other, consent: true, formVersion: FORM.version, turnstileToken: token }),
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) { return { status: res.status, body: body }; });
    }).then(function (r) {
      if (r.status === 201) {
        clearDraft();
            document.getElementById('survey').hidden = true;
        var done = document.getElementById('done');
        done.hidden = false;
        done.focus();
        done.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (r.body && r.body.errors) showErrors(r.body.errors);
      else { setError('form', (r.body && r.body.error) || 'Slanje nije uspelo. Pokušajte ponovo.'); }
      if (widgetId !== null) window.turnstile.reset(widgetId);
    }).catch(function () {
      setError('form', 'Nema veze sa serverom. Proverite internet i pokušajte ponovo.');
      if (widgetId !== null) window.turnstile.reset(widgetId);
    }).then(function () {
      btn.disabled = false;
      btn.textContent = 'Pošalji odgovor';
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    document.getElementById('privacy-link').addEventListener('click', function () { document.getElementById('privacy').open = true; });
    fetch('/api/form').then(function (r) { if (!r.ok) throw new Error('load'); return r.json(); }).then(function (d) {
      FORM = d.form;
      if (d.closed) { document.getElementById('closed').hidden = false; return; }
      render();
      restoreDraft();
      var form = document.getElementById('survey');
      form.hidden = false;
      form.addEventListener('input', saveDraft);
      form.addEventListener('change', saveDraft);
      form.addEventListener('submit', onSubmit);
    }).catch(function () { document.getElementById('load-error').hidden = false; });
  });
})();

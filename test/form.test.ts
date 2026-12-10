import assert from 'node:assert/strict';
import { test } from 'node:test';
import { csvCell } from '../src/csv.ts';
import { allQuestions, COUNTRY, FORM, isClosed, normalizeGroup, validateSubmission } from '../src/form.ts';

function valid(extra: Record<string, unknown> = {}) {
  return {
    answers: {
      email: 'Ana@Example.com',
      emirat: 'Dubai',
      oblasti: [FORM.sections[1]!.questions[0]!.options![0], 'Drugo'],
      problemi: 'Dugo čekanje na pasoš.',
      predlozi: 'Mobilni konzularni dani.',
      kanali: FORM.sections[2]!.questions[1]!.options![0],
      ukljucivanje: FORM.sections[2]!.questions[2]!.options![1],
      komentar: 'Sve pohvale.',
    },
    other: { oblasti: 'Sport' },
    consent: true,
    formVersion: FORM.version,
    turnstileToken: 'tok',
    ...extra,
  };
}

test('a complete individual answer is accepted and normalised', () => {
  const r = validateSubmission(valid());
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.email, 'ana@example.com');
  assert.equal(r.group, COUNTRY);
  assert.deepEqual(r.answers.filter((a) => a.questionId === 'oblasti').map((a) => [a.value, a.isOther]), [
    [FORM.sections[1]!.questions[0]!.options![0], false],
    ['Sport', true],
  ]);
});

test('required questions, consent and Turnstile are enforced', () => {
  const r = validateSubmission({ answers: {}, consent: false, formVersion: FORM.version });
  assert.equal(r.ok, false);
  if (r.ok) return;
  for (const q of allQuestions().filter((q) => q.required)) assert.ok(r.errors[q.id], q.id);
  assert.ok(r.errors.consent);
  assert.ok(r.errors.turnstileToken);
});

test('at most 3 areas, only listed options, "Drugo" needs text', () => {
  const opts = FORM.sections[1]!.questions[0]!.options!;
  const four = valid();
  (four.answers as Record<string, unknown>).oblasti = opts.slice(0, 4);
  assert.equal(validateSubmission(four).ok, false);
  const bad = valid();
  (bad.answers as Record<string, unknown>).kanali = 'Nešto treće';
  assert.equal(validateSubmission(bad).ok, false);
  const noOther = valid({ other: {} });
  assert.equal(validateSubmission(noOther).ok, false);
});

test('unexpected fields and unknown questions are refused', () => {
  assert.equal(validateSubmission(valid({ admin: true })).ok, false);
  const extra = valid();
  (extra.answers as Record<string, unknown>).hack = 'x';
  assert.equal(validateSubmission(extra).ok, false);
});

test('only the "talked with others" question and the report link are optional', () => {
  const optional = allQuestions().filter((q) => !q.required).map((q) => q.id);
  assert.deepEqual(optional, ['usaglasavanje', 'prilog']);
});

test('emirate must be one of the seven', () => {
  const bad = valid();
  (bad.answers as Record<string, unknown>).emirat = 'Doha';
  assert.equal(validateSubmission(bad).ok, false);
});

test('country names group regardless of case', () => {
  assert.equal(normalizeGroup('  srbija '), 'Srbija');
  assert.equal(normalizeGroup('BOSNA I HERCEGOVINA'), 'Bosna I Hercegovina');
  assert.equal(normalizeGroup('Velika Britanija'), 'Velika Britanija');
});

test('the form closes after the deadline day (Belgrade time)', () => {
  assert.equal(isClosed(new Date('2026-12-20T22:00:00Z')), false);
  assert.equal(isClosed(new Date('2026-12-20T23:30:00Z')), true);
});

test('CSV cells are quoted and formula-safe', () => {
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
  assert.equal(csvCell('a"b'), `"a""b"`);
  assert.equal(csvCell(['a', 'b']), `"a; b"`);
});

test('"Anketa ukratko" withholds small numbers and never shows written answers', async () => {
  const { buildOverview } = await import('../src/overview.ts');
  const now = new Date('2026-12-12T10:00:00Z');
  assert.equal(buildOverview(4, [], now).total, null);
  const opts = FORM.sections[1]!.questions[0]!.options!;
  const o = buildOverview(20, [
    { question_id: 'emirat', value: 'Dubai', n: 12 },
    { question_id: 'emirat', value: 'Abu Dabi', n: 8 },
    { question_id: 'oblasti', value: opts[0]!, n: 15 },
    { question_id: 'oblasti', value: opts[1]!, n: 3 },
    { question_id: 'oblasti', value: 'Moj tajni tekst', n: 9 },
  ], now);
  assert.equal(o.total, 20);
  assert.equal(o.emirates, 2);
  assert.deepEqual(o.priorities, [{ label: opts[0], pct: 75 }]);
  assert.ok(!JSON.stringify(o).includes('Moj tajni tekst'));
});

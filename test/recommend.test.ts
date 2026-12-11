import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allQuestions } from '../src/form.ts';
import { questionKind, recommend } from '../src/recommend.ts';

const Q = (id: string) => allQuestions().find((q) => q.id === id)!;
// one answer row per [response id, option index or typed text]
function rows(id: string, list: [number, number | string][]) {
  const opts = Q(id).options!;
  return list.map(([r, v]) => (typeof v === 'number' ? { response_id: r, value: opts[v]!, is_other: 0 } : { response_id: r, value: v, is_other: 1 }));
}
const seq = (n: number, from: number, opt: number) => Array.from({ length: n }, (_, i) => [from + i, opt] as [number, number]);

test('each question is marked statistical, sample profile, AI text or link', () => {
  const kinds = Object.fromEntries(allQuestions().map((q) => [q.id, questionKind(q)]));
  assert.deepEqual(kinds, { email: null, emirat: 'profile', usaglasavanje: 'profile', oblasti: 'stat', problemi: 'ai', predlozi: 'ai', kanali: 'stat', ukljucivanje: 'stat', komentar: 'ai', prilog: 'links' });
});

test('single choice: more than half is an absolute majority', () => {
  const r = recommend(Q('kanali'), 12, rows('kanali', [...seq(7, 1, 0), ...seq(3, 8, 1), ...seq(2, 11, 2)]));
  assert.equal(r.rule, 'absolute');
  assert.deepEqual(r.picks, [Q('kanali').options![0]]);
  assert.equal(r.answered, 12);
  assert.equal(Math.round(r.options[0]!.pct), 58);
  assert.match(r.summary, /58%, 7 od 12/);
});

test('single choice: a lead of 10+ points without a majority is a relative majority', () => {
  const r = recommend(Q('kanali'), 20, rows('kanali', [...seq(9, 1, 0), ...seq(5, 10, 1), ...seq(6, 15, 2)]));
  assert.equal(r.rule, 'relative'); // 45% vs 30%: 15 points
  assert.deepEqual(r.picks, [Q('kanali').options![0]]);
});

test('single choice: options within 10 points of the leader are named together', () => {
  const r = recommend(Q('ukljucivanje'), 20, rows('ukljucivanje', [...seq(8, 1, 0), ...seq(7, 9, 1), ...seq(5, 16, 2)]));
  assert.equal(r.rule, 'close'); // 40%, 35%, 25%
  assert.deepEqual(r.picks, [Q('ukljucivanje').options![0], Q('ukljucivanje').options![1]]);
});

test('checkbox: % is per person, top 3 picked, ties at the cut-off kept, Drugo never picked', () => {
  const list: [number, number | string][] = [];
  for (let p = 1; p <= 10; p++) { list.push([p, 0]); if (p <= 6) list.push([p, 1]); if (p <= 4) list.push([p, 2]); if (p > 6) list.push([p, 3]); }
  list.push([1, 'Nešto drugo'], [2, 'Još nešto']);
  const r = recommend(Q('oblasti'), 10, rows('oblasti', list));
  assert.equal(r.rule, 'top');
  assert.equal(r.answered, 10);
  assert.equal(r.options[0]!.pct, 100);
  // option 2 and option 3 both have 4 votes at 3rd place: both kept
  const o = Q('oblasti').options!;
  assert.deepEqual(r.picks.slice(0, 2), [o[0], o[1]]);
  assert.deepEqual(new Set(r.picks.slice(2)), new Set([o[2], o[3]]));
  assert.ok(!r.picks.some((p) => /Drugo/.test(p)));
  assert.equal(r.options.find((o) => o.other)!.count, 2);
  assert.ok(r.explanation.some((e) => /zbir prelazi 100%/.test(e)));
});

test('profile questions show the distribution only, with no decision', () => {
  const r = recommend(Q('emirat'), 5, rows('emirat', [...seq(4, 1, 1), [5, 0]]));
  assert.equal(r.rule, 'profile');
  assert.deepEqual(r.picks, []);
  assert.ok(r.explanation.some((e) => /Mali uzorak/.test(e)));
});

test('no answers gives no recommendation', () => {
  assert.equal(recommend(Q('kanali'), 3, []).rule, 'none');
});

test('exact thresholds are decided on whole counts, not floating-point percentages', () => {
  // 10, 7, 7, 6 of 30: the leader is exactly 10 points ahead → relative majority
  const r = recommend(Q('kanali'), 30, rows('kanali', [...seq(10, 1, 0), ...seq(7, 11, 1), ...seq(7, 18, 2), ...seq(6, 25, 3)]));
  assert.equal(r.rule, 'relative');
  assert.deepEqual(r.picks, [Q('kanali').options![0]]);
  // 10, 8, 7, 5 of 30: 6.7 points → close; an option exactly 10 points behind (7 vs 10) is not close
  const c = recommend(Q('kanali'), 30, rows('kanali', [...seq(10, 1, 0), ...seq(8, 11, 1), ...seq(7, 19, 2), ...seq(5, 26, 3)]));
  assert.equal(c.rule, 'close');
  assert.deepEqual(c.picks, [Q('kanali').options![0], Q('kanali').options![1]]);
  // exactly half is not a majority
  const h = recommend(Q('kanali'), 10, rows('kanali', [...seq(5, 1, 0), ...seq(5, 6, 1)]));
  assert.notEqual(h.rule, 'absolute');
  assert.equal(h.rule, 'close');
});

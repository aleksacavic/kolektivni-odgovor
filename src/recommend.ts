// Statistical recommendation for the choice questions (radio and checkbox): no AI, only counting.
// Every number and the rule that turned it into a decision are returned, so the admins can check
// and explain the result. Text questions are summarised by Workers AI instead (src/ai.ts).
import { allQuestions, type Question } from './form.ts';

// Questions that describe who answered rather than what the community wants: they get the
// distribution only, never a "decision".
export const PROFILE_QUESTIONS = new Set(['emirat', 'usaglasavanje']);
// Within this many percentage points of the leading option there is no clear winner.
export const CLOSE_GAP_PP = 10;
// Decisions compare whole vote counts, never rounded or floating-point percentages:
// "more than half" is 2·count > answered; "at least 10 points ahead" is 100·(a − b) ≥ 10·answered.
const isMajority = (count: number, answered: number) => 2 * count > answered;
const gapAtLeast = (a: number, b: number, answered: number) => 100 * (a - b) >= CLOSE_GAP_PP * answered;
// Below this many answers the percentages are shown with a small-sample warning.
export const SMALL_SAMPLE = 10;

export type QuestionKind = 'stat' | 'profile' | 'ai' | 'links';

export function questionKind(q: Question): QuestionKind | null {
  if (q.type === 'email') return null;
  if (q.type === 'radio' || q.type === 'checkbox') return PROFILE_QUESTIONS.has(q.id) ? 'profile' : 'stat';
  if (q.type === 'textarea') return 'ai';
  return 'links'; // the attachment link: shown as a count, never sent to the AI
}

export function statQuestions(): Question[] {
  return allQuestions().filter((q) => q.type === 'radio' || q.type === 'checkbox');
}

export interface OptionStat { label: string; count: number; pct: number; other?: boolean }
export interface Recommendation {
  question_id: string;
  kind: 'stat' | 'profile';
  multi: boolean; // checkbox: several choices per person
  maxChoices: number | null;
  total: number; // responses in the chosen filter
  answered: number; // of those, how many answered this question (the base of every %)
  options: OptionStat[]; // offered options in form order, then "Drugo"
  rule: 'none' | 'profile' | 'absolute' | 'relative' | 'close' | 'top';
  picks: string[]; // the recommended options, in order
  summary: string; // one line, ready to paste
  explanation: string[]; // how the numbers and the decision were derived
}

export const OTHER = 'Drugo (upisan odgovor)';

const pct = (n: number, base: number) => (base ? (n / base) * 100 : 0);
export const fmtPct = (p: number) => `${Math.round(p)}%`;
const q = (s: string) => `„${s}”`;

// values: one entry per stored answer row of this question: [responseId, value, isOther].
export function recommend(question: Question, total: number, values: { response_id: number; value: string; is_other: number }[]): Recommendation {
  const multi = question.type === 'checkbox';
  const kind = PROFILE_QUESTIONS.has(question.id) ? 'profile' : 'stat';
  const people = new Set(values.map((v) => v.response_id));
  const answered = people.size;
  const counts = new Map<string, number>();
  for (const o of question.options ?? []) counts.set(o, 0);
  // "Drugo" counts each person once, even if a legacy answer stored several typed texts.
  const otherPeople = new Set<number>();
  for (const v of values) {
    if (v.is_other || !counts.has(v.value)) otherPeople.add(v.response_id);
    else counts.set(v.value, (counts.get(v.value) ?? 0) + 1);
  }
  const options: OptionStat[] = [...counts].map(([label, count]) => ({ label, count, pct: pct(count, answered) }));
  if (otherPeople.size) options.push({ label: OTHER, count: otherPeople.size, pct: pct(otherPeople.size, answered), other: true });

  const base: Omit<Recommendation, 'rule' | 'picks' | 'summary' | 'explanation'> = {
    question_id: question.id, kind, multi, maxChoices: question.maxChoices ?? null, total, answered, options,
  };
  const explanation: string[] = [];
  explanation.push(
    `Osnova: na ovo pitanje je odgovorilo ${answered} od ${total} odgovora u izboru; svaki procenat je broj ljudi koji su izabrali opciju podeljen sa ${answered}.`,
  );
  if (multi) {
    explanation.push(
      `Svako je mogao da izabere do ${question.maxChoices ?? 'više'} odgovora, pa procenat znači „koliko ljudi je izabralo ovu opciju”, a zbir prelazi 100%.`,
    );
  }
  if (otherPeople.size) explanation.push(`„Drugo” (${otherPeople.size}) su upisani odgovori; nisu jedna opcija, pa nikad ne ulaze u preporuku (pročitajte ih u Statistici).`);

  if (answered === 0) {
    return { ...base, rule: 'none', picks: [], summary: 'Još nema odgovora na ovo pitanje u ovom izboru.', explanation };
  }
  const ranked = options.filter((o) => !o.other).slice().sort((a, b) => b.count - a.count);
  if (ranked.length === 0 || ranked[0]!.count === 0 && kind === 'stat') {
    return { ...base, rule: 'none', picks: [], summary: 'Svi odgovori su upisani pod „Drugo”; pročitajte ih u Statistici.', explanation };
  }
  if (answered < SMALL_SAMPLE) explanation.push(`Mali uzorak (manje od ${SMALL_SAMPLE} odgovora): jedan odgovor menja procente za ${fmtPct(100 / answered)}, pa preporuku uzmite sa rezervom.`);

  if (kind === 'profile') {
    explanation.push('Ovo pitanje opisuje ko je odgovorio, a ne stav zajednice, pa se ne donosi odluka; prikazana je samo raspodela.');
    const top = ranked.filter((o) => o.count > 0).slice(0, 3).map((o) => `${o.label} ${fmtPct(o.pct)}`);
    return { ...base, rule: 'profile', picks: [], summary: `Raspodela odgovora (${answered}): ${top.join(', ')}.`, explanation };
  }

  if (multi) {
    const k = question.maxChoices ?? 3;
    const cut = ranked[k - 1]?.count ?? 0;
    // The top k by votes; an option tied with the k-th is kept too, so nothing is cut by order alone.
    const picks = ranked.filter((o, i) => o.count > 0 && (i < k || o.count === cut));
    const majority = picks.filter((o) => isMajority(o.count, answered));
    explanation.push(
      `Pravilo: zajednički odgovor navodi ${k} opcije sa najviše glasova, redom po broju glasova` +
        (picks.length > k ? `; na ${k}. mestu je nerešeno (${cut} glasova), pa su navedene sve izjednačene opcije.` : '.'),
    );
    explanation.push(
      majority.length
        ? `Više od polovine ljudi podržava: ${majority.map((o) => `${q(o.label)} (${fmtPct(o.pct)})`).join(', ')}.`
        : 'Nijednu opciju nije izabralo više od polovine ljudi.',
    );
    const summary = `Prioriteti zajednice:\n${picks.map((o, i) => `${i + 1}. ${o.label} (${fmtPct(o.pct)}, ${o.count} od ${answered})`).join('\n')}`;
    return { ...base, rule: 'top', picks: picks.map((o) => o.label), summary, explanation };
  }

  const first = ranked[0]!, second = ranked[1];
  const lead = first.pct - (second?.pct ?? 0);
  if (isMajority(first.count, answered)) {
    explanation.push(`Pravilo: opcija koju bira više od polovine (apsolutna većina) postaje zajednički stav. ${q(first.label)} ima ${fmtPct(first.pct)} (${first.count} od ${answered}).`);
    return { ...base, rule: 'absolute', picks: [first.label], summary: `Većina (${fmtPct(first.pct)}, ${first.count} od ${answered}) bira: ${first.label}.`, explanation };
  }
  if (gapAtLeast(first.count, second?.count ?? 0, answered)) {
    explanation.push(
      `Pravilo: nijedna opcija nema više od polovine, ali ${q(first.label)} vodi ${Math.round(lead)} procentnih poena ispred sledeće (${q(second!.label)}, ${fmtPct(second!.pct)}); ` +
        `razlika od najmanje ${CLOSE_GAP_PP} poena znači relativnu većinu.`,
    );
    return { ...base, rule: 'relative', picks: [first.label], summary: `Najviše glasova (${fmtPct(first.pct)}, ${first.count} od ${answered}; relativna većina): ${first.label}.`, explanation };
  }
  const close = ranked.filter((o) => o.count > 0 && !gapAtLeast(first.count, o.count, answered));
  explanation.push(
    `Pravilo: nijedna opcija nema više od polovine, a ove su na manje od ${CLOSE_GAP_PP} procentnih poena od prve, pa nema jasnog pobednika; ` +
      'zajednički odgovor ih navodi zajedno kao podjednako važne.',
  );
  return {
    ...base,
    rule: 'close',
    picks: close.map((o) => o.label),
    summary: `Nema jasne većine; podjednako važno: ${close.map((o) => `${o.label} (${fmtPct(o.pct)})`).join('; ')}.`,
    explanation,
  };
}

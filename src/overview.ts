// GET /api/overview: "Anketa ukratko", anonymous totals for the public page (as "Ansam at a glance").
// Nothing here can point at a person:
//   - totals and percentages of choice questions only, never a written answer, an email or a time;
//   - responses an administrator excluded (duplicates, spam) are not counted;
//   - below MIN_SHOWN responses nothing is shown, and an option chosen by fewer than MIN_SHOWN people
//     shows no percentage, so a single new answer cannot be picked out;
//   - the numbers are recomputed at most every CACHE_MS per Worker instance, so nobody can submit and
//     watch a number move.
import type { Env } from './env.ts';
import { allQuestions } from './form.ts';
import { json } from './http.ts';

export const MIN_SHOWN = 5;
const CACHE_MS = 15 * 60 * 1000;

export interface OptionShare {
  label: string;
  pct: number | null; // whole percent of respondents; null = fewer than MIN_SHOWN people
}

export interface Overview {
  updatedAt: string;
  total: number | null; // null = fewer than MIN_SHOWN responses
  emirates: number | null; // how many emirates answers came from
  priorities: OptionShare[]; // top 3 areas
  channel: OptionShare | null; // the most chosen communication channel
  engagement: OptionShare | null; // the most chosen way to take part
}

interface CountRow {
  question_id: string;
  value: string;
  n: number;
}

// Pure: turns the counts into what the page may show.
export function buildOverview(total: number, rows: CountRow[], now: Date): Overview {
  const empty: Overview = { updatedAt: now.toISOString(), total: null, emirates: null, priorities: [], channel: null, engagement: null };
  if (total < MIN_SHOWN) return empty;
  const byQ = new Map<string, CountRow[]>();
  for (const r of rows) byQ.set(r.question_id, [...(byQ.get(r.question_id) ?? []), r]);
  const options = new Map(allQuestions().map((q) => [q.id, q.options ?? []]));
  // Only the form's own options are ever shown ("Drugo" texts are written by people: never public).
  const share = (qid: string): OptionShare[] =>
    (byQ.get(qid) ?? [])
      .filter((r) => (options.get(qid) ?? []).includes(r.value))
      .sort((a, b) => b.n - a.n)
      .map((r) => ({ label: r.value, pct: r.n >= MIN_SHOWN ? Math.round((r.n / total) * 100) : null }));
  const top = (qid: string): OptionShare | null => share(qid).find((o) => o.pct !== null) ?? null;
  return {
    updatedAt: now.toISOString(),
    total,
    emirates: (byQ.get('emirat') ?? []).length,
    priorities: share('oblasti').filter((o) => o.pct !== null).slice(0, 3),
    channel: top('kanali'),
    engagement: top('ukljucivanje'),
  };
}

let cache: { at: number; value: Overview } | null = null;

export async function handleOverview(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Metoda nije dozvoljena.' }, 405);
  const now = Date.now();
  if (!cache || now - cache.at > CACHE_MS) {
    const [t, c] = await env.DB.batch<Record<string, unknown>>([
      env.DB.prepare(`SELECT COUNT(*) AS n FROM responses WHERE status <> 'excluded'`),
      env.DB.prepare(
        `SELECT a.question_id, a.value, COUNT(DISTINCT a.response_id) AS n
           FROM answers a JOIN responses r ON r.id = a.response_id
          WHERE r.status <> 'excluded' AND a.is_other = 0 AND a.question_id IN ('emirat', 'oblasti', 'kanali', 'ukljucivanje')
          GROUP BY a.question_id, a.value`,
      ),
    ]);
    const total = Number((t?.results?.[0] as { n?: number } | undefined)?.n ?? 0);
    cache = { at: now, value: buildOverview(total, (c?.results ?? []) as unknown as CountRow[], new Date(now)) };
  }
  return json({ overview: cache.value });
}

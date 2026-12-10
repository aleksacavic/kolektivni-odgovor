// GET /api/overview: "Anketa ukratko" on the public page (as "Ansam at a glance"): only how many
// people have filled in the survey, against the number of group members (GROUP_MEMBERS). No answers, emails or times are ever shown publicly.
import type { Env } from './env.ts';
import { json } from './http.ts';

const CACHE_MS = 60 * 1000;
let cache: { at: number; total: number } | null = null;

export async function handleOverview(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'GET') return json({ error: 'Metoda nije dozvoljena.' }, 405);
  const now = Date.now();
  if (!cache || now - cache.at > CACHE_MS) {
    const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM responses`).first<{ n: number }>();
    cache = { at: now, total: Number(row?.n ?? 0) };
  }
  const members = Number(env.GROUP_MEMBERS) > 0 ? Math.floor(Number(env.GROUP_MEMBERS)) : null;
  return json({ overview: { total: cache.total, members, updatedAt: new Date(cache.at).toISOString() } });
}

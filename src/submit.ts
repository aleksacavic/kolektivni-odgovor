// POST /api/submit: the public form's only write. It never returns stored data.
import type { Env } from './env.ts';
import { FORM, isClosed, validateSubmission } from './form.ts';
import { isSameOrigin, json, readBodyLimited } from './http.ts';
import { verifyTurnstile } from './turnstile.ts';

const GENERIC_ERROR = 'Došlo je do greške na našoj strani. Pokušajte ponovo za nekoliko minuta.';
const UNREADABLE = 'Formular nije mogao da se pročita. Osvežite stranicu i pokušajte ponovo.';
const MAX_BODY = 64 * 1024;

export async function handleSubmit(req: Request, env: Env): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405);
  if (!isSameOrigin(req)) return json({ error: 'Pošaljite formular sa stranice upitnika.' }, 403);
  if (isClosed(new Date())) return json({ error: 'Rok za popunjavanje je istekao.' }, 410);

  const ip = req.headers.get('CF-Connecting-IP');
  // Per-IP limit (Workers Rate Limiting binding); the IP address itself is never stored.
  const { success } = await env.SUBMIT_LIMITER.limit({ key: `submit:${ip ?? 'unknown'}` });
  if (!success) {
    const res = json({ error: 'Previše pokušaja sa vaše mreže. Sačekajte minut i pokušajte ponovo.' }, 429);
    res.headers.set('Retry-After', '60');
    return res;
  }

  const ct = req.headers.get('Content-Type') ?? '';
  if (!/^application\/json(;\s*charset=utf-8)?$/i.test(ct.trim())) return json({ error: UNREADABLE }, 415);
  let raw: string | null;
  try {
    raw = await readBodyLimited(req, MAX_BODY);
  } catch {
    raw = null;
  }
  if (raw === null) return json({ error: UNREADABLE }, 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: UNREADABLE }, 400);
  }

  // Every answer must be registered: a page opened before the questions changed is still accepted
  // (validateSubmission validates a known older version leniently and keeps answers to questions
  // that have since been removed), and the version the page showed is stored with the response.
  const sentVersion =
    typeof body === 'object' && body !== null && typeof (body as Record<string, unknown>).formVersion === 'string'
      ? String((body as Record<string, unknown>).formVersion).slice(0, 40)
      : 'unknown';

  const v = validateSubmission(body);
  if (!v.ok) return json({ errors: v.errors }, 400);

  const host = new URL(req.url).hostname;
  if (!(await verifyTurnstile(v.turnstileToken, ip, env.TURNSTILE_SECRET_KEY, host, 'submit'))) {
    return json({ errors: { turnstileToken: 'Sigurnosna provera nije prošla. Pokušajte ponovo.' } }, 403);
  }

  const now = new Date().toISOString();
  const answersJson = JSON.stringify(Object.fromEntries(groupAnswers(v.answers)));
  try {
    // The response row and all its answer rows in ONE batch. A D1 batch is a single transaction:
    // either every row is stored or none is. The answers refer to the response just inserted as
    // (SELECT MAX(id) FROM responses): ids only grow (AUTOINCREMENT) and the transaction runs alone,
    // so that is this response's id.
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO responses (created_at, form_version, email, group_key, answers_json, consent_at, status)
         VALUES (?1, ?2, ?3, ?4, ?5, ?1, 'new')`,
      ).bind(now, sentVersion === FORM.version ? FORM.version : `${sentVersion}→${FORM.version}`, v.email, v.group, answersJson),
      ...v.answers.map((a) =>
        env.DB.prepare(
          `INSERT INTO answers (response_id, question_id, value, is_other)
           VALUES ((SELECT MAX(id) FROM responses), ?1, ?2, ?3)`,
        ).bind(a.questionId, a.value, a.isOther ? 1 : 0),
      ),
    ]);
  } catch (e) {
    // The kind of failure only, never the submitted values.
    console.error('submit: database error', e instanceof Error ? e.name : 'unknown');
    return json({ error: GENERIC_ERROR }, 500);
  }
  return json({ ok: true }, 201);
}

function groupAnswers(list: { questionId: string; value: string; isOther: boolean }[]): Map<string, string | string[]> {
  const m = new Map<string, string | string[]>();
  for (const a of list) {
    const v = a.isOther ? `Drugo: ${a.value}` : a.value;
    const prev = m.get(a.questionId);
    if (prev === undefined) m.set(a.questionId, v);
    else m.set(a.questionId, Array.isArray(prev) ? [...prev, v] : [prev, v]);
  }
  return m;
}

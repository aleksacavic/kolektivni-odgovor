// Who may use the owners' panel: the founding administrators (the ADMIN_EMAILS secret) plus the
// administrators other admins added in the panel (D1 table `admins`). Cloudflare Access only proves
// that a person owns an email (one-time PIN); this list decides who gets in.
import { parseAllowedEmails } from './access.ts';
import type { Env } from './env.ts';
import { isSameOrigin, json, readBodyLimited } from './http.ts';
import { decideRequest, forgetRequest, listRequests } from './requests.ts';

export const MAX_ADDED_ADMINS = 50;

// Who sees when each administrator logged in / looked at the answers ('view' lines), downloads
// ('export') and each admin's last activity: only the addresses in the AUDIT_VIEWERS secret (owner
// request 2026-12-10). Unset means nobody: it fails closed. The server filters; the page only shows.
export function canViewAudit(actor: string, env: Env): boolean {
  return parseAllowedEmails(env.AUDIT_VIEWERS).has(actor);
}
const ADMIN_EMAIL_RE = /^[a-z0-9.!#$%&'+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

// One exact address, lower-cased; null when it is not a plain email address.
export function normalizeAdminEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().toLowerCase();
  if (e.length < 3 || e.length > 254 || !ADMIN_EMAIL_RE.test(e)) return null;
  return e;
}

// Founders plus added admins. Fails closed: with no founders configured (ADMIN_EMAILS missing or
// empty) nobody gets in, added admins included; if the table cannot be read, only the founders do.
export async function allowedAdminEmails(env: Env): Promise<Set<string>> {
  const set = parseAllowedEmails(env.ADMIN_EMAILS);
  if (set.size === 0) return set;
  try {
    const { results } = await env.DB.prepare(`SELECT email FROM admins`).all<{ email: string }>();
    for (const r of results ?? []) {
      const e = normalizeAdminEmail(r.email);
      if (e) set.add(e);
    }
  } catch (e) {
    console.error('admins: list unavailable', e instanceof Error ? e.name : 'unknown');
  }
  return set;
}

function csrfOk(req: Request): boolean {
  return isSameOrigin(req) && req.headers.get('X-Admin-Action') === '1';
}

async function readEmail(req: Request): Promise<string | null | 'bad'> {
  const raw = await readBodyLimited(req, 2 * 1024).catch(() => null);
  if (raw === null) return 'bad';
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return 'bad';
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'bad';
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'email') return 'bad';
  return normalizeAdminEmail((body as { email: unknown }).email);
}

// GET /admin/api/admins, POST /admin/api/admins {email}, POST /admin/api/admins/remove {email}.
export async function handleAdmins(req: Request, env: Env, actor: string, path: string): Promise<Response> {
  const founders = parseAllowedEmails(env.ADMIN_EMAILS);

  if (path === '/admin/api/admins') {
    if (req.method === 'GET') {
      const { results } = await env.DB.prepare(`SELECT email, added_at, added_by FROM admins ORDER BY added_at`).all();
      const out: Record<string, unknown> = { founders: [...founders].sort(), added: results ?? [], requests: await listRequests(env), max: MAX_ADDED_ADMINS };
      if (canViewAudit(actor, env)) {
        const last = await env.DB.prepare(`SELECT actor, MAX(at) AS last_at FROM audit_log GROUP BY actor`).all<{ actor: string; last_at: string }>();
        out.lastActivity = Object.fromEntries((last.results ?? []).map((r) => [r.actor, r.last_at]));
      }
      return json(out, 200, 'admin');
    }
    if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!csrfOk(req)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const email = await readEmail(req);
    if (email === 'bad') return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    if (email === null) return json({ error: 'Unesite ispravnu email adresu.' }, 400, 'admin');
    if (founders.has(email)) return json({ error: 'Ova adresa je već administrator.' }, 409, 'admin');
    const now = new Date().toISOString();
    // One batch: the insert only happens while there is room and the address is new; the audit line
    // is written only if a row was inserted.
    const [ins] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO admins (email, added_at, added_by)
           SELECT ?1, ?2, ?3
            WHERE (SELECT COUNT(*) FROM admins) < ?4
              AND NOT EXISTS (SELECT 1 FROM admins WHERE email = ?1)`,
      ).bind(email, now, actor, MAX_ADDED_ADMINS),
      env.DB.prepare(
        `INSERT INTO audit_log (at, actor, action, target_id, detail)
           SELECT ?1, ?2, 'admin', NULL, 'dodat: ' || ?3 WHERE changes() > 0`,
      ).bind(now, actor, email),
      forgetRequest(env, email), // settles a request for this address, only once it is an admin
    ]);
    if (!ins?.meta.changes) {
      const exists = await env.DB.prepare(`SELECT 1 FROM admins WHERE email = ?1`).bind(email).first();
      return exists
        ? json({ error: 'Ova adresa je već administrator.' }, 409, 'admin')
        : json({ error: `Najviše ${MAX_ADDED_ADMINS} dodatih administratora.` }, 409, 'admin');
    }
    return json({ ok: true }, 200, 'admin');
  }

  // Requests for access ("Zatraži pristup"): an administrator approves or rejects them.
  if (path === '/admin/api/admins/requests/approve' || path === '/admin/api/admins/requests/reject') {
    if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!csrfOk(req)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const email = await readEmail(req);
    if (email === 'bad' || email === null) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    return decideRequest(env, actor, email, path.endsWith('/approve'), MAX_ADDED_ADMINS);
  }

  if (path === '/admin/api/admins/remove') {
    if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!csrfOk(req)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const email = await readEmail(req);
    if (email === 'bad' || email === null) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    if (founders.has(email)) return json({ error: 'Osnovni administratori se ne mogu ukloniti iz panela.' }, 409, 'admin');
    if (email === actor) return json({ error: 'Ne možete ukloniti sami sebe.' }, 409, 'admin');
    const now = new Date().toISOString();
    const [del] = await env.DB.batch([
      env.DB.prepare(`DELETE FROM admins WHERE email = ?1`).bind(email),
      env.DB.prepare(
        `INSERT INTO audit_log (at, actor, action, target_id, detail)
           SELECT ?1, ?2, 'admin', NULL, 'uklonjen: ' || ?3 WHERE changes() > 0`,
      ).bind(now, actor, email),
    ]);
    if (!del?.meta.changes) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
    return json({ ok: true }, 200, 'admin');
  }

  return json({ error: 'Nije pronađeno.' }, 404, 'admin');
}

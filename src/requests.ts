// "Zatraži pristup": a person who signed in with the Cloudflare Access one-time PIN but is not an
// administrator may ask for access. The email is the verified one from the Access JWT, never typed
// into a form, so nobody can ask in someone else's name. An administrator must approve the request
// (src/admins.ts); until then the person sees only this request page and gets no data.
import type { Env } from './env.ts';
import { isSameOrigin, json, readBodyLimited, text, withSecurityHeaders } from './http.ts';
import { serveStatic } from './static.ts';

export const MAX_PENDING_REQUESTS = 100;

// Only these paths are open to a signed-in person who is not an administrator.
export async function handleNonAdmin(req: Request, env: Env, email: string, path: string): Promise<Response> {
  const p = path.toLowerCase();
  if ((p === '/admin' || p === '/admin/') && (req.method === 'GET' || req.method === 'HEAD')) {
    if (p === '/admin') return withSecurityHeaders(new Response(null, { status: 308, headers: { Location: '/admin/' } }), 'admin');
    const u = new URL(req.url);
    u.pathname = '/admin/pristup';
    return withSecurityHeaders(serveStatic(new Request(u.toString(), { method: req.method })), 'admin');
  }
  if (p === '/admin/pristup.js' && req.method === 'GET') return withSecurityHeaders(serveStatic(req), 'admin');

  if (p === '/admin/api/request') {
    if (req.method === 'GET') {
      const row = await env.DB.prepare(`SELECT requested_at, status FROM access_requests WHERE email = ?1`).bind(email).first();
      return json({ email, request: row ?? null }, 200, 'admin');
    }
    if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!isSameOrigin(req) || req.headers.get('X-Admin-Action') !== '1') return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const raw = await readBodyLimited(req, 2 * 1024).catch(() => null);
    let body: unknown = null;
    try {
      body = raw === null ? null : JSON.parse(raw);
    } catch {
      body = null;
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    const b = body as Record<string, unknown>;
    if (Object.keys(b).some((k) => k !== 'note')) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    let note: string | null = null;
    if (b.note !== undefined && b.note !== null) {
      if (typeof b.note !== 'string') return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
      // eslint-disable-next-line no-control-regex
      const t = b.note.normalize('NFC').replace(/[\u0000-\u001F\u007F‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim();
      if ([...t].length > 300) return json({ error: 'Poruka je predugačka (najviše 300 znakova).' }, 400, 'admin');
      note = t || null;
    }
    const now = new Date().toISOString();
    // One request per email; a rejected request stays rejected. At most MAX_PENDING_REQUESTS wait.
    // The request itself is the record (access_requests): the person is not an administrator, so
    // their email is never written to the audit log.
    const ins = await env.DB.prepare(
      `INSERT INTO access_requests (email, requested_at, note, status)
         SELECT ?1, ?2, ?3, 'pending'
          WHERE NOT EXISTS (SELECT 1 FROM access_requests WHERE email = ?1)
            AND (SELECT COUNT(*) FROM access_requests WHERE status = 'pending') < ?4`,
    )
      .bind(email, now, note, MAX_PENDING_REQUESTS)
      .run();
    if (!ins.meta.changes) {
      const exists = await env.DB.prepare(`SELECT 1 FROM access_requests WHERE email = ?1`).bind(email).first();
      return exists
        ? json({ ok: true }, 200, 'admin')
        : json({ error: 'Trenutno ima previše zahteva na čekanju. Pokušajte kasnije.' }, 429, 'admin');
    }
    return json({ ok: true }, 200, 'admin');
  }

  if (p.startsWith('/admin/api/')) return json({ error: 'Zabranjeno.' }, 403, 'admin');
  return text('Pristup nije dozvoljen. Otvorite /admin/ da zatražite pristup.', 403, 'admin');
}

// Administrators' side: list, approve, reject. Called from src/admins.ts (admin rules already checked).
export async function listRequests(env: Env): Promise<unknown[]> {
  const { results } = await env.DB.prepare(
    `SELECT email, requested_at, note, status, decided_at, decided_by FROM access_requests ORDER BY status, requested_at DESC LIMIT 200`,
  ).all();
  return results ?? [];
}

export async function decideRequest(env: Env, actor: string, email: string, approve: boolean, maxAdmins: number): Promise<Response> {
  const now = new Date().toISOString();
  if (approve) {
    // All in one batch (one transaction), every condition inside the statements themselves: the
    // insert happens only for a pending request while there is room; the audit line only if it
    // inserted; the request is removed only once the address is an administrator.
    const [ins, , del] = await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO admins (email, added_at, added_by)
           SELECT ?1, ?2, ?3
            WHERE EXISTS (SELECT 1 FROM access_requests WHERE email = ?1 AND status = 'pending')
              AND NOT EXISTS (SELECT 1 FROM admins WHERE email = ?1)
              AND (SELECT COUNT(*) FROM admins) < ?4`,
      ).bind(email, now, actor, maxAdmins),
      env.DB.prepare(
        `INSERT INTO audit_log (at, actor, action, target_id, detail) SELECT ?1, ?2, 'admin', NULL, 'odobren zahtev: ' || ?3 WHERE changes() > 0`,
      ).bind(now, actor, email),
      env.DB.prepare(
        `DELETE FROM access_requests WHERE email = ?1 AND status = 'pending' AND EXISTS (SELECT 1 FROM admins WHERE email = ?1)`,
      ).bind(email),
    ]);
    if (ins?.meta.changes || del?.meta.changes) return json({ ok: true }, 200, 'admin');
    const pending = await env.DB.prepare(`SELECT 1 FROM access_requests WHERE email = ?1 AND status = 'pending'`).bind(email).first();
    return pending
      ? json({ error: `Najviše ${maxAdmins} dodatih administratora.` }, 409, 'admin')
      : json({ error: 'Nije pronađeno.' }, 404, 'admin');
  }
  // A rejected applicant is not an administrator: the audit line has a fixed detail, without their
  // email; who was rejected stays only in access_requests (decided_by, decided_at).
  const [upd] = await env.DB.batch([
    env.DB.prepare(`UPDATE access_requests SET status = 'rejected', decided_at = ?2, decided_by = ?3 WHERE email = ?1 AND status = 'pending'`).bind(email, now, actor),
    env.DB.prepare(
      `INSERT INTO audit_log (at, actor, action, target_id, detail) SELECT ?1, ?2, 'admin', NULL, 'odbijen zahtev za pristup' WHERE changes() > 0`,
    ).bind(now, actor),
  ]);
  if (!upd?.meta.changes) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
  return json({ ok: true }, 200, 'admin');
}

// Used when an administrator adds an address directly: its request (pending or rejected) is settled,
// but only if the address really is an administrator now, so a failed add never loses a request.
export function forgetRequest(env: Env, email: string): D1PreparedStatement {
  return env.DB.prepare(`DELETE FROM access_requests WHERE email = ?1 AND EXISTS (SELECT 1 FROM admins WHERE email = ?1)`).bind(email);
}

// The owners' API under /admin/api/. index.ts has already validated the Access JWT and the
// allow-list before any of this runs; `actor` is the verified email.
import type { Env } from './env.ts';
import { allQuestions, COUNTRY, FORM } from './form.ts';
import { canViewAudit, handleAdmins } from './admins.ts';
import { handleAi } from './ai.ts';
import { handleSummary } from './summary.ts';
import { csvCell } from './csv.ts';
import { isSameOrigin, json, readBodyLimited, securityHeaders } from './http.ts';

const ID_RE = /^[1-9][0-9]{0,9}$/;
const STATUSES = ['new', 'included', 'excluded'] as const;

interface ResponseRow {
  id: number;
  created_at: string;
  form_version: string;
  email: string;
  group_key: string;
  answers_json: string;
  status: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  admin_note: string | null;
}

// State-changing requests must come from our own admin page: same Origin, and a custom header that a
// cross-site form or image cannot send without a CORS preflight (which is never granted).
function csrfOk(req: Request): boolean {
  return isSameOrigin(req) && req.headers.get('X-Admin-Action') === '1';
}

function audit(env: Env, at: string, actor: string, action: string, target: number | null, detail: string | null): D1PreparedStatement {
  return env.DB.prepare(`INSERT INTO audit_log (at, actor, action, target_id, detail) VALUES (?1, ?2, ?3, ?4, ?5)`).bind(
    at,
    actor,
    action,
    target,
    detail,
  );
}

export async function handleAdminApi(req: Request, env: Env, actor: string, path: string): Promise<Response> {
  const now = new Date().toISOString();
  const url = new URL(req.url);

  if (path === '/admin/api/me' && req.method === 'GET') {
    return json({ email: actor, canViewAudit: canViewAudit(actor, env) }, 200, 'admin');
  }

  if (path === '/admin/api/ai' || path.startsWith('/admin/api/ai/')) {
    return handleAi(req, env, actor, path);
  }

  if (path === '/admin/api/summary' || path === '/admin/api/summary.png') {
    return handleSummary(req, env, actor, path);
  }

  if (path === '/admin/api/admins' || path.startsWith('/admin/api/admins/')) {
    return handleAdmins(req, env, actor, path);
  }

  if (path === '/admin/api/form' && req.method === 'GET') {
    return json({ form: FORM }, 200, 'admin');
  }

  if (path === '/admin/api/responses' && req.method === 'GET') {
    const [list] = await env.DB.batch<ResponseRow>([
      env.DB.prepare(
        `SELECT id, created_at, form_version, email, group_key, answers_json, status, reviewed_at, reviewed_by, admin_note
           FROM responses ORDER BY id DESC`,
      ),
      env.DB.prepare(
        `INSERT INTO audit_log (at, actor, action, target_id, detail)
           SELECT ?1, ?2, 'view', NULL, COUNT(*) || ' rows' FROM responses`,
      ).bind(now, actor),
    ]);
    const rows = (list?.results ?? []).map((r) => ({ ...r, answers: safeParse(r.answers_json), answers_json: undefined }));
    return json({ responses: rows }, 200, 'admin');
  }

  // Aggregates straight from SQL: the starting point for the statistics analyser.
  if (path === '/admin/api/stats' && req.method === 'GET') {
    const group = url.searchParams.get('group');
    const statusParam = url.searchParams.get('status') ?? 'all';
    const statuses = statusParam === 'all' ? ['new', 'included'] : statusParam.split(',').filter((s) => (STATUSES as readonly string[]).includes(s));
    if (statuses.length === 0) return json({ error: 'Neispravan status.' }, 400, 'admin');
    const ph = statuses.map((_, i) => `?${i + 2}`).join(', ');
    const groupClause = group === null ? '' : `AND r.group_key = ?1`;
    const [totals, counts] = await env.DB.batch<Record<string, unknown>>([
      env.DB.prepare(
        `SELECT group_key, status, COUNT(*) AS n FROM responses GROUP BY group_key, status ORDER BY group_key`,
      ),
      env.DB.prepare(
        `SELECT a.question_id, a.value, a.is_other, COUNT(*) AS n
           FROM answers a JOIN responses r ON r.id = a.response_id
          WHERE r.status IN (${ph}) ${groupClause}
          GROUP BY a.question_id, a.value, a.is_other
          ORDER BY a.question_id, n DESC`,
      ).bind(group ?? '', ...statuses),
    ]);
    return json({ byGroup: totals?.results ?? [], answers: counts?.results ?? [] }, 200, 'admin');
  }

  const review = path.match(/^\/admin\/api\/responses\/([0-9]+)\/review$/);
  if (review) {
    if (req.method !== 'POST') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!csrfOk(req)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const id = review[1]!;
    if (!ID_RE.test(id)) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
    const raw = await readBodyLimited(req, 8 * 1024).catch(() => null);
    if (raw === null) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    const b = body as Record<string, unknown>;
    // The country is fixed (UAE): an administrator cannot move a response to another group.
    if (Object.keys(b).some((k) => !['status', 'note'].includes(k))) return json({ error: 'Neispravan zahtev.' }, 400, 'admin');
    const status = b.status;
    if (typeof status !== 'string' || !(STATUSES as readonly string[]).includes(status)) return json({ error: 'Neispravan status.' }, 400, 'admin');
    let note: string | null = null;
    if (b.note !== undefined && b.note !== null) {
      if (typeof b.note !== 'string' || [...b.note].length > 2000) return json({ error: 'Beleška je predugačka.' }, 400, 'admin');
      note = b.note.trim() || null;
    }
    const idNum = Number(id);
    const [upd] = await env.DB.batch([
      env.DB.prepare(
        `UPDATE responses SET status = ?2, admin_note = ?3, reviewed_at = ?4, reviewed_by = ?5 WHERE id = ?1`,
      ).bind(idNum, status, note, now, actor),
      audit(env, now, actor, 'review', idNum, status),
    ]);
    if (!upd?.meta.changes) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
    return json({ ok: true }, 200, 'admin');
  }

  const one = path.match(/^\/admin\/api\/responses\/([0-9]+)$/);
  if (one) {
    if (req.method !== 'DELETE') return json({ error: 'Metoda nije dozvoljena.' }, 405, 'admin');
    if (!csrfOk(req)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const id = one[1]!;
    if (!ID_RE.test(id)) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
    const idNum = Number(id);
    const [, del] = await env.DB.batch([
      env.DB.prepare(`DELETE FROM answers WHERE response_id = ?1`).bind(idNum),
      env.DB.prepare(`DELETE FROM responses WHERE id = ?1`).bind(idNum),
      audit(env, now, actor, 'delete', idNum, null),
    ]);
    if (!del?.meta.changes) return json({ error: 'Nije pronađeno.' }, 404, 'admin');
    return json({ ok: true }, 200, 'admin');
  }

  if (path === '/admin/api/export.csv' && req.method === 'GET') {
    // A download, so not a state change, but it is logged. Fetched by our own script (custom header).
    if (req.headers.get('X-Admin-Action') !== '1') return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const group = url.searchParams.get('group');
    const [list] = await env.DB.batch<ResponseRow>([
      group === null
        ? env.DB.prepare(`SELECT * FROM responses ORDER BY group_key, id`)
        : env.DB.prepare(`SELECT * FROM responses WHERE group_key = ?1 ORDER BY id`).bind(group),
      audit(env, now, actor, 'export', null, group === null ? 'all' : 'group'),
    ]);
    const body = '﻿' + toCsv(list?.results ?? []);
    const h = new Headers({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="odgovori.csv"',
    });
    securityHeaders(h, 'admin');
    return new Response(body, { status: 200, headers: h });
  }

  // The collective answer for forwarding: only the UAE responses that are part of it ('included', and
  // 'new' when asked), and no email, administrator note, id or time: nothing that identifies a person.
  if (path === '/admin/api/collective.csv' && req.method === 'GET') {
    if (req.headers.get('X-Admin-Action') !== '1') return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const withNew = url.searchParams.get('new') === '1';
    const [list] = await env.DB.batch<ResponseRow>([
      env.DB.prepare(
        `SELECT * FROM responses WHERE group_key = ?1 AND status IN ('included', ?2) ORDER BY id`,
      ).bind(COUNTRY, withNew ? 'new' : 'included'),
      audit(env, now, actor, 'export', null, withNew ? 'collective+new' : 'collective'),
    ]);
    const h = new Headers({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="zajednicki-odgovor-uae.csv"',
    });
    securityHeaders(h, 'admin');
    return new Response('\ufeff' + toCollectiveCsv(list?.results ?? []), { status: 200, headers: h });
  }

  if (path === '/admin/api/audit' && req.method === 'GET') {
    // The whole activity log is for AUDIT_VIEWERS only (owner request 2026-12-10: it sits under
    // "Admini" as a section only the owner sees). Everyone else gets 403; unset means nobody.
    if (!canViewAudit(actor, env)) return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const { results } = await env.DB.prepare(`SELECT id, at, actor, action, target_id, detail FROM audit_log ORDER BY id DESC LIMIT 300`).all();
    return json({ entries: results, scope: 'all' }, 200, 'admin');
  }

  return json({ error: 'Nije pronađeno.' }, 404, 'admin');
}

function safeParse(s: string): Record<string, unknown> {
  try {
    const v = JSON.parse(s);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// Questions that identify the person (the email) are never part of the collective answer.
export function collectiveQuestions() {
  return allQuestions().filter((q) => q.type !== 'email');
}

export function toCollectiveCsv(rows: Pick<ResponseRow, 'answers_json'>[]): string {
  const qs = collectiveQuestions();
  const lines = [['Br.', ...qs.map((q) => q.label)].map(csvCell).join(',')];
  rows.forEach((r, i) => {
    const a = safeParse(r.answers_json);
    lines.push([i + 1, ...qs.map((q) => a[q.id])].map(csvCell).join(','));
  });
  return lines.join('\r\n') + '\r\n';
}

export function toCsv(rows: ResponseRow[]): string {
  const qs = allQuestions();
  const head = ['ID', 'Vreme', 'Država (grupa)', 'Status', 'Beleška', ...qs.map((q) => q.label)];
  const lines = [head.map(csvCell).join(',')];
  for (const r of rows) {
    const a = safeParse(r.answers_json);
    lines.push([r.id, r.created_at, r.group_key, r.status, r.admin_note, ...qs.map((q) => a[q.id])].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

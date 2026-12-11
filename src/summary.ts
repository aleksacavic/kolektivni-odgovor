// "PNG sažetak": a phone-friendly image of the current proposal (statistics for the choice questions,
// AI drafts for the text questions), drawn in the admin's browser and kept here so that every admin
// can open, download and share the latest one until a new one is made. It contains no email, name or
// answer text: only counts and the AI drafts (built from masked answers).
import type { Env } from './env.ts';
import { filterKey, parseFilters } from './ai.ts';
import { isSameOrigin, json, readBytesLimited, securityHeaders } from './http.ts';

export const MAX_PNG_BYTES = 8_000_000;
const CHUNK = 512 * 1024; // well under D1's limit for one value
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function isPng(b: Uint8Array): boolean {
  if (b.length < 33) return false;
  for (let i = 0; i < 8; i++) if (b[i] !== PNG_SIGNATURE[i]) return false;
  // The first chunk must be IHDR.
  return b[12] === 0x49 && b[13] === 0x48 && b[14] === 0x44 && b[15] === 0x52;
}

export function chunk(b: Uint8Array, size = CHUNK): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < b.length; i += size) out.push(b.subarray(i, Math.min(i + size, b.length)));
  return out;
}

export const MAX_PAGES = 20;
const MAX_PAGE_BYTES = 3_000_000;

type Meta = { id: number; at: string; actor: string; filter_key: string; pages: number; bytes: number };

async function latest(env: Env): Promise<Meta | null> {
  return env.DB.prepare(`SELECT id, at, actor, filter_key, pages, bytes FROM summary_png ORDER BY id DESC LIMIT 1`).first<Meta>();
}
const metaOut = (m: Meta | null) => (m ? { id: m.id, at: m.at, actor: m.actor, filter_key: m.filter_key, pages: m.pages, bytes: m.bytes } : null);

// The upload: multipart/form-data with only "page" files, in order, each a PNG.
export async function readPages(req: Request): Promise<Uint8Array[] | null> {
  const ct = req.headers.get('Content-Type') ?? '';
  if (!/^multipart\/form-data;\s*boundary=/i.test(ct)) return null;
  const raw = await readBytesLimited(req, MAX_PNG_BYTES + 64 * 1024).catch(() => null);
  if (!raw) return null;
  let form: FormData;
  try {
    form = await new Request('https://upload.invalid/', { method: 'POST', headers: { 'Content-Type': ct }, body: raw }).formData();
  } catch {
    return null;
  }
  const pages: Uint8Array[] = [];
  let total = 0;
  for (const [name, v] of form.entries()) {
    if (name !== 'page' || typeof v === 'string') return null;
    const b = new Uint8Array(await (v as unknown as Blob).arrayBuffer());
    if (b.length > MAX_PAGE_BYTES || !isPng(b)) return null;
    total += b.length;
    pages.push(b);
  }
  if (pages.length < 1 || pages.length > MAX_PAGES || total > MAX_PNG_BYTES) return null;
  return pages;
}

function replaced(): Response {
  return json({ error: 'PNG sažetak je u međuvremenu zamenjen novim; osvežite stranu.' }, 409, 'admin');
}

export async function handleSummary(req: Request, env: Env, actor: string, path: string): Promise<Response> {
  const url = new URL(req.url);

  if (path === '/admin/api/summary' && req.method === 'GET') {
    return json({ summary: metaOut(await latest(env)) }, 200, 'admin');
  }

  if (path === '/admin/api/summary.png' && req.method === 'GET') {
    const m = await latest(env);
    if (!m) return json({ error: 'Još nema PNG sažetka.' }, 404, 'admin');
    // Pages are asked for by summary id (v): a page of a replaced summary is refused, never swapped for a
    // page of the newer one, so one set of pages (and its PDF) is always from one generation.
    const vRaw = url.searchParams.get('v') ?? '';
    if (!/^[0-9]{1,15}$/.test(vRaw) || Number(vRaw) !== m.id) return replaced();
    const pageRaw = url.searchParams.get('page') ?? '1';
    const page = /^[0-9]{1,2}$/.test(pageRaw) ? Number(pageRaw) : 0;
    if (page < 1 || page > m.pages) return json({ error: 'Nema te strane.' }, 404, 'admin');
    const [info, rows] = await env.DB.batch<Record<string, unknown>>([
      env.DB.prepare(`SELECT bytes, chunks FROM summary_png_pages WHERE summary_id = ?1 AND page = ?2`).bind(m.id, page),
      env.DB.prepare(`SELECT data FROM summary_png_chunks WHERE summary_id = ?1 AND page = ?2 ORDER BY idx`).bind(m.id, page),
    ]);
    const meta = info?.results?.[0] as { bytes: number; chunks: number } | undefined;
    const parts = ((rows?.results ?? []) as { data: ArrayBuffer | number[] }[]).map((r) =>
      r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data),
    );
    const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { body.set(p, o); o += p.length; }
    if (!meta) return replaced(); // its pages are gone: replaced between the two reads
    if (!meta || parts.length !== meta.chunks || body.length !== meta.bytes) return json({ error: 'PNG sažetak nije potpun; napravite novi.' }, 500, 'admin');
    const name = `kolektivni-odgovor-uae-${m.at.slice(0, 10)}-${page}.png`;
    const h = new Headers({
      'Content-Type': 'image/png',
      'Content-Disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    });
    securityHeaders(h, 'admin');
    return new Response(body, { status: 200, headers: h });
  }

  if (path === '/admin/api/summary' && req.method === 'POST') {
    if (!isSameOrigin(req) || req.headers.get('X-Admin-Action') !== '1') return json({ error: 'Zabranjeno.' }, 403, 'admin');
    const f = parseFilters(url.searchParams.get('status'), url.searchParams.get('emirat') ?? '');
    if (!f) return json({ error: 'Neispravan filter.' }, 400, 'admin');
    const pages = await readPages(req);
    if (!pages) return json({ error: 'Očekuju se PNG strane (najviše 20, ukupno do 8 MB).' }, 400, 'admin');
    const total = pages.reduce((n, p) => n + p.length, 0);
    const at = new Date().toISOString();
    const NEW = `(SELECT MAX(id) FROM summary_png)`;
    // One batch (one transaction): the old summary goes, the new one with all its pages arrives.
    const stmts = [
      env.DB.prepare(`DELETE FROM summary_png_chunks`),
      env.DB.prepare(`DELETE FROM summary_png_pages`),
      env.DB.prepare(`DELETE FROM summary_png`),
      env.DB.prepare(`INSERT INTO summary_png (at, actor, filter_key, pages, bytes) VALUES (?1, ?2, ?3, ?4, ?5)`)
        .bind(at, actor, filterKey(f.status, f.emirat), pages.length, total),
    ];
    pages.forEach((p, i) => {
      const parts = chunk(p);
      stmts.push(env.DB.prepare(`INSERT INTO summary_png_pages (summary_id, page, bytes, chunks) VALUES (${NEW}, ?1, ?2, ?3)`).bind(i + 1, p.length, parts.length));
      parts.forEach((c, j) => stmts.push(env.DB.prepare(`INSERT INTO summary_png_chunks (summary_id, page, idx, data) VALUES (${NEW}, ?1, ?2, ?3)`).bind(i + 1, j, c)));
    });
    await env.DB.batch(stmts);
    return json({ summary: metaOut(await latest(env)) }, 200, 'admin');
  }

  return json({ error: 'Nije pronađeno.' }, 404, 'admin');
}

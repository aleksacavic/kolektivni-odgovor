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

type Meta = { id: number; at: string; actor: string; filter_key: string; bytes: number; chunks: number };

async function latest(env: Env): Promise<Meta | null> {
  return env.DB.prepare(`SELECT id, at, actor, filter_key, bytes, chunks FROM summary_png ORDER BY id DESC LIMIT 1`).first<Meta>();
}

export async function handleSummary(req: Request, env: Env, actor: string, path: string): Promise<Response> {
  const url = new URL(req.url);

  if (path === '/admin/api/summary' && req.method === 'GET') {
    const m = await latest(env);
    return json({ summary: m ? { id: m.id, at: m.at, actor: m.actor, filter_key: m.filter_key, bytes: m.bytes } : null }, 200, 'admin');
  }

  if (path === '/admin/api/summary.png' && req.method === 'GET') {
    const m = await latest(env);
    if (!m) return json({ error: 'Još nema PNG sažetka.' }, 404, 'admin');
    const { results } = await env.DB.prepare(`SELECT data FROM summary_png_chunks WHERE summary_id = ?1 ORDER BY idx`).bind(m.id).all<{ data: ArrayBuffer | number[] }>();
    const parts = (results ?? []).map((r) => (r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : Uint8Array.from(r.data)));
    const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { body.set(p, o); o += p.length; }
    if (parts.length !== m.chunks || body.length !== m.bytes) return json({ error: 'PNG sažetak nije potpun; napravite novi.' }, 500, 'admin');
    const name = `kolektivni-odgovor-uae-${m.at.slice(0, 10)}.png`;
    const h = new Headers({
      'Content-Type': 'image/png',
      'Content-Disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${name}"`,
    });
    securityHeaders(h, 'admin');
    return new Response(body, { status: 200, headers: h });
  }

  if (path === '/admin/api/summary' && req.method === 'POST') {
    if (!isSameOrigin(req) || req.headers.get('X-Admin-Action') !== '1') return json({ error: 'Zabranjeno.' }, 403, 'admin');
    if ((req.headers.get('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase() !== 'image/png') return json({ error: 'Očekuje se PNG.' }, 415, 'admin');
    const f = parseFilters(url.searchParams.get('status'), url.searchParams.get('emirat') ?? '');
    if (!f) return json({ error: 'Neispravan filter.' }, 400, 'admin');
    const png = await readBytesLimited(req, MAX_PNG_BYTES).catch(() => null);
    if (!png) return json({ error: 'PNG je prevelik.' }, 413, 'admin');
    if (!isPng(png)) return json({ error: 'Očekuje se PNG.' }, 400, 'admin');
    const parts = chunk(png);
    const at = new Date().toISOString();
    // One batch (one transaction): the old summary goes, the new one and all its chunks arrive.
    const insert = env.DB.prepare(`INSERT INTO summary_png (at, actor, filter_key, bytes, chunks) VALUES (?1, ?2, ?3, ?4, ?5)`)
      .bind(at, actor, filterKey(f.status, f.emirat), png.length, parts.length);
    await env.DB.batch([
      env.DB.prepare(`DELETE FROM summary_png_chunks`),
      env.DB.prepare(`DELETE FROM summary_png`),
      insert,
      ...parts.map((p, i) =>
        env.DB.prepare(`INSERT INTO summary_png_chunks (summary_id, idx, data) VALUES ((SELECT MAX(id) FROM summary_png), ?1, ?2)`).bind(i, p),
      ),
    ]);
    const m = await latest(env);
    return json({ summary: m ? { id: m.id, at: m.at, actor: m.actor, filter_key: m.filter_key, bytes: m.bytes } : null }, 200, 'admin');
  }

  return json({ error: 'Nije pronađeno.' }, 404, 'admin');
}

// Response helpers and the security headers every response carries.

const TURNSTILE = 'https://challenges.cloudflare.com';

// Public pages: only our own files plus the Turnstile script and its iframe.
const CSP_PUBLIC = [
  "default-src 'none'",
  `script-src 'self' ${TURNSTILE}`,
  `frame-src ${TURNSTILE}`,
  "connect-src 'self'",
  "img-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "manifest-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

// Committee pages: our own files only, no third parties at all.
const CSP_ADMIN = [
  "default-src 'none'",
  "script-src 'self'",
  "connect-src 'self'",
  "img-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  'upgrade-insecure-requests',
].join('; ');

export function securityHeaders(h: Headers, kind: 'public' | 'admin' | 'api'): void {
  h.set('Content-Security-Policy', kind === 'public' ? CSP_PUBLIC : CSP_ADMIN);
  h.set('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Frame-Options', 'DENY');
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set(
    'Permissions-Policy',
    'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()',
  );
  if (kind !== 'public') {
    // Personal data must never sit in a shared or browser cache.
    h.set('Cache-Control', 'no-store');
    h.set('X-Robots-Tag', 'noindex, nofollow');
  }
  noTransform(h);
}

// "no-transform" stops Cloudflare's proxy from changing our responses: no Web Analytics beacon
// injected into pages (on by default for new zones), no email obfuscation, no other rewriting.
// Documented in Cloudflare Web Analytics "Get started".
export function noTransform(h: Headers): void {
  const cc = h.get('Cache-Control');
  if (!cc) h.set('Cache-Control', 'no-transform');
  else if (!/\bno-transform\b/i.test(cc)) h.set('Cache-Control', cc + ', no-transform');
}

export function json(body: unknown, status = 200, kind: 'api' | 'admin' = 'api'): Response {
  const h = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  securityHeaders(h, kind);
  h.set('Cache-Control', 'no-store, no-transform');
  return new Response(JSON.stringify(body), { status, headers: h });
}

export function text(body: string, status: number, kind: 'public' | 'admin' | 'api' = 'api'): Response {
  const h = new Headers({ 'Content-Type': 'text/plain; charset=utf-8' });
  securityHeaders(h, kind);
  h.set('Cache-Control', 'no-store, no-transform');
  return new Response(body, { status, headers: h });
}

export function withSecurityHeaders(res: Response, kind: 'public' | 'admin' | 'api'): Response {
  const out = new Response(res.body, res);
  securityHeaders(out.headers, kind);
  return out;
}

// Reads a request body up to `limit` bytes; null if larger.
export async function readBodyLimited(req: Request, limit: number): Promise<string | null> {
  const all = await readBytesLimited(req, limit);
  if (all === null) return null;
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(all);
}

// The same limit for a binary body (the MoM upload): the bytes, or null if larger.
export async function readBytesLimited(req: Request, limit: number): Promise<Uint8Array | null> {
  const len = req.headers.get('Content-Length');
  if (len !== null && (!/^[0-9]+$/.test(len) || Number(len) > limit)) return null;
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    all.set(c, off);
    off += c.byteLength;
  }
  return all;
}

// A same-origin check for state-changing requests: the browser always sends Origin on
// POST/DELETE, and Sec-Fetch-Site where supported. Both must say "us".
export function isSameOrigin(req: Request): boolean {
  const url = new URL(req.url);
  const origin = req.headers.get('Origin');
  if (origin !== url.origin) return false;
  const site = req.headers.get('Sec-Fetch-Site');
  if (site !== null && site !== 'same-origin') return false;
  return true;
}

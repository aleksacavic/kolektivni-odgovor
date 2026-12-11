// Every path whose lower-cased form starts with "/admin" (including "/administrator",
// "/admin-old", "/admin.html") must pass the Access check, whatever exists behind it.
export function isAdminPath(path: string): boolean {
  return path.toLowerCase().startsWith('/admin');
}

// Every hostname other than the canonical one is sent to the same path on the canonical host.
// Only the path and query are carried over, onto a fixed host, so this can never redirect anywhere else.
export function canonicalRedirect(url: URL, method: string, canonical: string | undefined): Response | null {
  if (!canonical || url.hostname === canonical) return null;
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return null; // local development
  const status = method === 'GET' || method === 'HEAD' ? 301 : 308;
  return new Response(null, { status, headers: { Location: `https://${canonical}${url.pathname}${url.search}` } });
}

export function headerKindFor(path: string): 'admin' | 'api' | 'public' {
  if (isAdminPath(path)) return 'admin';
  if (path.toLowerCase().startsWith('/api/')) return 'api';
  return 'public';
}

// The public pages rewritten per request (the Turnstile site key is filled in).
export const PAGE_PATHS: ReadonlySet<string> = new Set(['/', '/anketa']);

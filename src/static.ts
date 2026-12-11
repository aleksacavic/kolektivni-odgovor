// Serves the files from public/, embedded into the Worker at build time
// (scripts/build-assets.mjs). Nothing is served that is not in that list.
import { ASSETS } from './generated/assets.ts';

const decoded = new Map<string, Uint8Array>();

function body(path: string): Uint8Array {
  let b = decoded.get(path);
  if (!b) {
    const bin = atob(ASSETS[path]!.b64);
    b = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    decoded.set(path, b);
  }
  return b;
}

// "/" → "/index.html", "/privacy" → "/privacy.html", "/admin/" → "/admin/index.html".
// "/privacy.html" → redirect to "/privacy"; "/admin" → redirect to "/admin/".
export function resolve(path: string): { file: string } | { redirect: string } | null {
  if (path.endsWith('/')) {
    const f = path + 'index.html';
    return ASSETS[f] ? { file: f } : null;
  }
  if (path.endsWith('/index.html')) return ASSETS[path] ? { redirect: path.slice(0, -'index.html'.length) } : null;
  if (path.endsWith('.html')) return ASSETS[path] ? { redirect: path.slice(0, -'.html'.length) } : null;
  if (ASSETS[path]) return { file: path };
  if (ASSETS[path + '.html']) return { file: path + '.html' };
  if (ASSETS[path + '/index.html']) return { redirect: path + '/' };
  return null;
}

export function serveStatic(req: Request): Response {
  const url = new URL(req.url);
  const r = resolve(url.pathname);
  if (r && 'redirect' in r) return new Response(null, { status: 308, headers: { Location: r.redirect + url.search } });
  const file = r ? r.file : '/404.html';
  const asset = ASSETS[file]!;
  const page = file.endsWith('.html');
  const h = new Headers({ 'Content-Type': asset.type });
  // Pages are never cached (the form page is rewritten per request). Styles and scripts are
  // revalidated on every load (a cheap 304 via the ETag) so changes reach everyone at once; images
  // and fonts may be cached for a day (renamed when they change, e.g. og-v1 → og-v2).
  const code = /\.(css|js|webmanifest)$/.test(file);
  h.set('Cache-Control', page ? 'no-store' : code ? 'no-cache' : 'public, max-age=86400');
  const status = r ? 200 : 404;
  if (!page) {
    h.set('ETag', asset.etag);
    if (status === 200 && req.headers.get('If-None-Match') === asset.etag) return new Response(null, { status: 304, headers: h });
  }
  return new Response(req.method === 'HEAD' ? null : body(file), { status, headers: h });
}

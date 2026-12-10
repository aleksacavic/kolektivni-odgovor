// Kolektivni odgovor: a public questionnaire (individual answers) and a small owners' panel.
// The static files are embedded in the Worker (src/static.ts), so every request, including for a
// static file, runs through this code: the security headers and the Access check cannot be skipped.
import { verifyAccessJwt } from './access.ts';
import { handleAdminApi } from './admin.ts';
import { allowedAdminEmails } from './admins.ts';
import { handleNonAdmin } from './requests.ts';
import type { Env } from './env.ts';
import { isClosed, publicForm } from './form.ts';
import { json, text, withSecurityHeaders } from './http.ts';
import { handleOverview } from './overview.ts';
import { canonicalRedirect, headerKindFor, isAdminPath, PAGE_PATHS } from './paths.ts';
import { serveStatic } from './static.ts';
import { handleSubmit } from './submit.ts';

function servePage(req: Request, env: Env): Response {
  const res = serveStatic(req);
  const out = new HTMLRewriter()
    .on('#turnstile', {
      element(el) {
        el.setAttribute('data-sitekey', env.TURNSTILE_SITE_KEY ?? '');
      },
    })
    .transform(res);
  return withSecurityHeaders(out, 'public');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname;

    // Our paths are plain. Refuse encoded, doubled or dotted paths so that no decoding step
    // anywhere can turn them into a protected path.
    if (/%|\\|\/\/|\/\./.test(path)) return text('Bad request.', 400, 'public');

    const moved = canonicalRedirect(url, req.method, env.CANONICAL_HOST);
    if (moved) return withSecurityHeaders(moved, headerKindFor(path));

    if (isAdminPath(path)) {
      // Cloudflare Access (email one-time PIN) guards /admin and proves who the person is; the Worker
      // checks the Access JWT again on every request and decides who is an administrator: the
      // ADMIN_EMAILS secret plus the admins added in the panel (src/admins.ts).
      const token = req.headers.get('Cf-Access-Jwt-Assertion');
      const auth = await verifyAccessJwt(token, {
        teamDomain: env.ACCESS_TEAM_DOMAIN,
        aud: env.ACCESS_AUD,
        allowedEmails: token ? await allowedAdminEmails(env) : new Set<string>(),
      });
      if (!auth.ok && auth.reason === 'not-allowed' && auth.email) {
        // Signed in (email proven by the one-time PIN) but not an administrator: only the
        // "request access" page and its two API calls. An administrator must approve the request.
        try {
          return await handleNonAdmin(req, env, auth.email, path);
        } catch (e) {
          console.error('admin: request error', e instanceof Error ? e.name : 'unknown');
          return json({ error: 'Došlo je do greške. Pokušajte ponovo.' }, 500, 'admin');
        }
      }
      if (!auth.ok) {
        console.warn('admin: access denied', auth.reason);
        return text('Pristup nije dozvoljen: ova email adresa nije na listi administratora. Forbidden.', 403, 'admin');
      }
      const p = path.toLowerCase();
      if (p.startsWith('/admin/api/')) {
        try {
          return await handleAdminApi(req, env, auth.email, p);
        } catch (e) {
          console.error('admin: error', e instanceof Error ? e.name : 'unknown');
          return json({ error: 'Došlo je do greške. Pokušajte ponovo.' }, 500, 'admin');
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return text('Method not allowed.', 405, 'admin');
      return withSecurityHeaders(serveStatic(req), 'admin');
    }

    if (path === '/api/form') {
      if (req.method !== 'GET') return json({ error: 'Metoda nije dozvoljena.' }, 405);
      return json({ form: publicForm(), closed: isClosed(new Date()) });
    }
    if (path === '/api/overview') {
      try {
        return await handleOverview(req, env);
      } catch (e) {
        console.error('overview: error', e instanceof Error ? e.name : 'unknown');
        return json({ error: 'Trenutno nije dostupno.' }, 503);
      }
    }
    if (path === '/api/submit') {
      try {
        return await handleSubmit(req, env);
      } catch (e) {
        console.error('submit: error', e instanceof Error ? e.name : 'unknown');
        return json({ error: 'Došlo je do greške na našoj strani. Pokušajte ponovo za nekoliko minuta.' }, 500);
      }
    }
    if (path.startsWith('/api/')) return json({ error: 'Nije pronađeno.' }, 404);

    if (req.method !== 'GET' && req.method !== 'HEAD') return text('Method not allowed.', 405, 'public');
    if (PAGE_PATHS.has(path)) return servePage(req, env);
    return withSecurityHeaders(serveStatic(req), 'public');
  },
} satisfies ExportedHandler<Env>;

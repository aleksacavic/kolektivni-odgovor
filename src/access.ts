// Cloudflare Access JWT validation (defence in depth).
//
// Cloudflare Access sits in front of /admin and adds a signed JWT in the
// Cf-Access-Jwt-Assertion header. The Worker does not trust path routing alone: on every
// admin request it checks that JWT's RS256 signature against the team's published keys,
// and its issuer, audience (this Access application's AUD tag), expiry and email claim.
// Only then is the email compared with the Worker's own allow-list.

export interface AccessConfig {
  teamDomain: string; // e.g. https://example.cloudflareaccess.com (no trailing slash)
  aud: string; // the Access application's Application Audience (AUD) tag
  allowedEmails: ReadonlySet<string>;
  fetchFn?: typeof fetch; // for tests
  now?: () => number; // seconds since epoch, for tests
}

// On 'not-allowed' the token is fully valid, so `email` is the person's verified address: it is used
// only to let them ask for access (src/requests.ts), never to show them any data.
export type AccessResult = { ok: true; email: string } | { ok: false; reason: string; email?: string };

interface Jwk {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

const KEY_TTL_MS = 60 * 60 * 1000;
let keyCache: { team: string; at: number; keys: Map<string, CryptoKey> } | null = null;

export function resetKeyCacheForTests(): void {
  keyCache = null;
}

function b64urlToBytes(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('bad base64url');
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function decodeJson(segment: string): Record<string, unknown> {
  const v = JSON.parse(new TextDecoder().decode(b64urlToBytes(segment)));
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('bad json');
  return v as Record<string, unknown>;
}

async function loadKeys(cfg: AccessConfig, force: boolean): Promise<Map<string, CryptoKey>> {
  const fresh = keyCache && keyCache.team === cfg.teamDomain && Date.now() - keyCache.at < KEY_TTL_MS;
  if (keyCache && fresh && !force) return keyCache.keys;
  const f = cfg.fetchFn ?? fetch;
  // The public keys are cached at Cloudflare's edge for an hour, shared by every isolate in the
  // data centre, so a cold start does not wait for Access. A key-rotation refresh bypasses it.
  const res = await f(`${cfg.teamDomain}/cdn-cgi/access/certs`, force ? { cache: 'no-store' } : { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!res.ok) throw new Error('certs fetch failed');
  const body = (await res.json()) as { keys?: Jwk[] };
  const keys = new Map<string, CryptoKey>();
  for (const k of body.keys ?? []) {
    if (k.kty !== 'RSA' || typeof k.kid !== 'string') continue;
    const key = await crypto.subtle.importKey(
      'jwk',
      { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify'],
    );
    keys.set(k.kid, key);
  }
  if (keys.size === 0) throw new Error('no keys');
  keyCache = { team: cfg.teamDomain, at: Date.now(), keys };
  return keys;
}

export async function verifyAccessJwt(token: string | null, cfg: AccessConfig): Promise<AccessResult> {
  if (!cfg.teamDomain || !cfg.aud || cfg.allowedEmails.size === 0) return { ok: false, reason: 'not-configured' };
  if (!token) return { ok: false, reason: 'missing' };
  if (token.length > 8192) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  const [h, p, s] = parts as [string, string, string];

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  let sig: Uint8Array;
  try {
    header = decodeJson(h);
    payload = decodeJson(p);
    sig = b64urlToBytes(s);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  // Pin the algorithm: never let the token choose (no "none", no HS256 key confusion).
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return { ok: false, reason: 'bad-alg' };

  let key: CryptoKey | undefined;
  try {
    key = (await loadKeys(cfg, false)).get(header.kid);
    if (!key) key = (await loadKeys(cfg, true)).get(header.kid); // key rotation
  } catch {
    return { ok: false, reason: 'certs-unavailable' };
  }
  if (!key) return { ok: false, reason: 'unknown-kid' };

  const data = new TextEncoder().encode(`${h}.${p}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data);
  if (!valid) return { ok: false, reason: 'bad-signature' };

  const now = cfg.now ? cfg.now() : Math.floor(Date.now() / 1000);
  const skew = 60;
  if (payload.iss !== cfg.teamDomain) return { ok: false, reason: 'bad-iss' };
  const aud = payload.aud;
  const audOk = Array.isArray(aud) ? aud.includes(cfg.aud) : aud === cfg.aud;
  if (!audOk) return { ok: false, reason: 'bad-aud' };
  if (typeof payload.exp !== 'number' || payload.exp + skew < now) return { ok: false, reason: 'expired' };
  if (typeof payload.nbf === 'number' && payload.nbf - skew > now) return { ok: false, reason: 'not-yet-valid' };
  if (typeof payload.iat === 'number' && payload.iat - skew > now) return { ok: false, reason: 'issued-in-future' };
  // Service tokens carry no email; only people are allowed here.
  if (typeof payload.email !== 'string') return { ok: false, reason: 'no-email' };
  const email = payload.email.trim().toLowerCase();
  if (!cfg.allowedEmails.has(email)) return { ok: false, reason: 'not-allowed', email };
  return { ok: true, email };
}

export function parseAllowedEmails(raw: string | undefined): Set<string> {
  const set = new Set<string>();
  for (const part of (raw ?? '').split(/[\s,;]+/)) {
    const e = part.trim().toLowerCase();
    // Exact addresses only: no wildcards, no bare domains.
    if (e && /^[^@\s*]+@[^@\s*]+\.[^@\s*]+$/.test(e)) set.add(e);
  }
  return set;
}

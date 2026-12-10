// Server-side Turnstile check: the token from the page's widget is sent to Cloudflare with our
// secret. The hostname and action must be ours, so a token solved on another site is refused.
export async function verifyTurnstile(
  token: string,
  ip: string | null,
  secret: string | undefined,
  expectedHost: string,
  expectedAction: string,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!secret) return false;
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  try {
    const res = await fetchFn('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    if (!res.ok) return false;
    const out = (await res.json()) as { success?: boolean; hostname?: string; action?: string };
    if (out.success !== true) return false;
    // Cloudflare's test keys report hostname "example.com"; real keys report ours.
    const testKey = secret.startsWith('1x0000000000000000000000000000000');
    if (!testKey && out.hostname !== expectedHost) return false;
    if (!testKey && out.action !== expectedAction) return false;
    return true;
  } catch {
    return false;
  }
}

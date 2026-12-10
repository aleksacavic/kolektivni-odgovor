export interface Env {
  DB: D1Database;
  SUBMIT_LIMITER: RateLimit;
  // Plain configuration (wrangler.toml [vars]); nothing secret.
  TURNSTILE_SITE_KEY: string;
  ACCESS_TEAM_DOMAIN: string; // https://<team>.cloudflareaccess.com
  ACCESS_AUD: string; // the Access application's AUD tag
  GROUP_MEMBERS?: string; // how many members the group has ("Anketa ukratko": X of N)
  CANONICAL_HOST?: string; // the one public hostname; every other host redirects to it
  // Secrets (wrangler secret put): never committed.
  TURNSTILE_SECRET_KEY: string;
  ADMIN_EMAILS: string; // comma-separated exact addresses allowed into /admin
  AUDIT_VIEWERS?: string; // who sees logins/views and downloads in the activity log; unset = nobody
}

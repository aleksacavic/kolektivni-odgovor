export interface Env {
  DB: D1Database;
  AI: Ai;
  AI_MODEL?: string; // Workers AI model for "AI predlog"
  AI_DAILY_LIMIT?: string; // AI runs per day (UTC), all admins together
  SUBMIT_LIMITER: RateLimit;
  // Plain configuration (wrangler.toml [vars]); nothing secret.
  TURNSTILE_SITE_KEY: string;
  ACCESS_TEAM_DOMAIN: string; // https://<team>.cloudflareaccess.com
  ACCESS_AUD: string; // the Access application's AUD tag
  CANONICAL_HOST?: string; // the one public hostname; every other host redirects to it
  // Secrets (wrangler secret put): never committed.
  TURNSTILE_SECRET_KEY: string;
  ADMIN_EMAILS: string; // comma-separated exact addresses allowed into /admin
  AUDIT_VIEWERS?: string; // who sees logins/views and downloads in the activity log; unset = nobody
}

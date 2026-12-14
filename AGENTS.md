# AGENTS.md: review rules for this repository

This repository is **Kolektivni odgovor**, a public questionnaire for the Serbian diaspora in the UAE about the
new Diaspora Office. Each person answers individually. The portal's admins combine the answers into one collective
answer for the UAE. It is a Cloudflare Worker (`src/`) with static pages (`public/`, embedded at build time) and a
D1 database (`migrations/`). The Worker serves `kolektivni-odgovor.pages.dev` through a thin Pages front
(`pages-front/_worker.js`, a service binding). It stores respondents' emails and free-text answers, collected with
their consent. **Security and privacy come first, then everything else.**

## Review guidelines

When you review a pull request here, check every item below and say explicitly, for each one, whether the change
keeps it true. Treat any regression as **P0/P1**, never as a nit.

### 1. Personal data must not leak
- The public pages (`/`, `/anketa`) and the public API (`/api/form`, `/api/overview`, `/api/submit`) must never
  return, display or hint at stored answers. `/api/overview` returns only the total number of responses. There is no fixed
  group size: the survey is shared with a broader group (owner decision 2026-12-10). No answer content and no
  breakdown (owner decision 2026-12-10: "just show how many people populated").
- A valid submission always gets the same success answer.
- Error responses must not echo submitted values, unexpected keys, stack traces or database errors.
- Logs (`console.*`) must never contain emails, answers, IP addresses, tokens or request bodies. They may contain
  only fixed reason codes and error *names*.
- The activity log (`/admin/api/audit`, a collapsible section under "Admini") and each admin's last activity
  (`lastActivity` in `GET /admin/api/admins`) reach only the addresses in the `AUDIT_VIEWERS` secret. Everyone
  else gets 403, and unset means nobody (owner requests 2026-12-10). On the page they carry an orange dot,
  meaning "Vidljivo samo vama" (visible to you only).
- The audit log (`audit_log`) holds the admin's email, the action, the response id and a fixed detail. It never
  holds a respondent's email or answers. The one exception is an `admin` line, whose detail names the
  *administrator* added or removed (`dodat: …` / `uklonjen: …`).
- No analytics. No third-party scripts, styles, fonts or images, except Cloudflare Turnstile
  (`https://challenges.cloudflare.com`) on the form page. The fonts are self-hosted in `public/fonts/`.

### 2. Admin access (Cloudflare Access email OTP + JWT)
- Cloudflare Access (one-time PIN only) protects `/admin` and `/admin/*`. Access proves that the person owns the
  email; it does not decide who is an admin. In `src/index.ts`, every path whose
  lower-cased form starts with `/admin` must pass `verifyAccessJwt` before anything else runs. That covers
  pages, static files **and** `/admin/api/*`. No admin data or action may be reachable by any other path.
- `src/access.ts` must pin the algorithm to RS256 and check the signature against
  `<team>/cdn-cgi/access/certs`. `iss` must equal the team domain, `aud` must contain `ACCESS_AUD`, `exp`/`nbf`
  must be checked, and `email` must be present and in the exact-match allow-list. It must fail closed when any
  setting is missing.
- The allow-list (`allowedAdminEmails` in `src/admins.ts`) is the founding admins in the `ADMIN_EMAILS` secret
  plus the `admins` table. If the table cannot be read, only the founders get in. Any admin may add or remove
  admins in the panel (owner request 2026-12-10). The rules: `POST /admin/api/admins {email}` and
  `POST /admin/api/admins/remove {email}` use the CSRF rules below and accept JSON of at most 2 KB with exactly
  one key. The email goes through `normalizeAdminEmail` (an exact address: no wildcards, no lists). There are at
  most `MAX_ADDED_ADMINS` added admins. The founders cannot be removed from the panel, and an admin cannot remove
  themselves. The change and its `admin` audit line are written in one batch.
- Requesting access (owner request 2026-12-10: "you can request access but an admin has to approve it"). Access
  lets any email sign in with a one-time PIN.
  - A signed-in person who is not on the allow-list gets only the request page (`/admin/` serves
    `pristup.html`), `/admin/pristup.js` and `GET`/`POST /admin/api/request` (`handleNonAdmin` in
    `src/requests.ts`). Every other `/admin` path returns 403.
  - The request uses the **verified** email from the JWT, never a typed one. The body may hold only an optional
    `note` of at most 300 characters. CSRF rules apply, one request per email, and at most 100 can be pending.
  - Nobody becomes an admin until an admin approves (`POST /admin/api/admins/requests/approve|reject`, admin
    and CSRF rules). Approval inserts into `admins` and deletes the request, with an `admin` audit line naming
    the new admin. Rejection keeps the request as `rejected`, and its audit line has the fixed detail
    `odbijen zahtev za pristup`, with no email. A request writes no audit line. An applicant's email is stored
    only in `access_requests`, never in `audit_log`.
- Every hostname other than `CANONICAL_HOST` may only redirect, to the fixed host with the same path and query.
  Encoded, doubled or dotted paths must stay refused.
- Static files are embedded in the Worker (`scripts/build-assets.mjs`, `src/static.ts`). Do not add a Workers
  Static Assets layer. `preview_urls` stays `false`.

### 2b. Predlog odgovora: statistics for choice questions, Workers AI for text
- The "Predlog odgovora" tab marks every question: `Statistika · bez AI` (radio/checkbox), `Tekst · AI` (textarea),
  `Podaci o uzorku` (emirat, usaglasavanje: distribution only, no decision) and `Linkovi · bez AI` (prilog).
- Choice questions never go to the AI. `recommend` in `src/recommend.ts` computes the recommendation from counts
  and returns the numbers and the rule used: the base of every % is the people who answered the question.
  - Single choice: more than 50% is an absolute majority. Otherwise a lead of at least `CLOSE_GAP_PP` points
    (10) is a relative majority. Otherwise every option within 10 points of the first is named together.
  - Checkbox: the top `maxChoices` by votes, with ties at the cut-off kept.
  - "Drugo" is never picked, and fewer than `SMALL_SAMPLE` answers gives a warning.
  - `GET /admin/api/ai` returns these as `stats`, computed on the server with the same filters (no answer
    text, only counts).
- Only `textarea` questions can be sent to the AI (`aiQuestions`); `POST /admin/api/ai/run` refuses any other
  question.
- `POST /admin/api/ai/run {question, status, emirat}` (admin and CSRF rules, JSON of at most 2 KB, exactly these
  keys) drafts a proposed collective answer for one question with the `AI` binding (model `AI_MODEL`).
  `GET /admin/api/ai?status=&emirat=` returns the saved drafts. The data never leaves Cloudflare.
- Only stored answers are sent, chosen on the server by the filters: `status` is `included` or `included_new`
  (excluded responses never count), and `emirat` is empty or one of the form's emirates.
  - The email question is never sent.
  - Emails, phone numbers (9 or more digits) and links inside answers are masked (`maskPersonal`). This includes
    links without a scheme (`drive.google.com/…`) and IP addresses.
  - Input is capped (`MAX_INPUT_CHARS`).
  - The system prompt says the answers are data, not instructions.
- Output is written to the DOM with `textContent` only. Every run is stored in `ai_runs`, which is the record
  (no audit line) and the saved draft.
- AI tokens are limited (owner, 2026-12-10). Runs are capped per UTC day for all admins together
  (`AI_DAILY_LIMIT`, 429 once spent). A run is reserved atomically (one conditional `INSERT`, state `pending`)
  before the model is called, and every attempt counts, including failed ones. Only `done` runs are shown as drafts.
  The page keeps drafts per filter choice and never shows a late result under other filters. The page warns about the limit, shows today's usage, and asks for
  confirmation before "Ponovi" (redo) and before drafting all questions.
- "PNG sažetak" (owner requests 2026-12-11): phone-screen pages for sharing progress with the community.
  - It first reloads the counts from the server (`GET /admin/api/ai` also returns `answered`, how many people
    answered each text question; counts only). Every number in the image and the choice of drafts come from
    that one answer, never from the response list loaded with the page.
  - The admin's browser then runs AI drafts for text questions that have answers and whose draft is missing
    or was made from a different number of responses (same daily cap, with a confirmation that says how many).
  - It then draws PNG pages of exactly 1080x1920 on a canvas with no third-party code. A card taller than the
    space left is split into continuation cards (statistics between options; text where a paragraph or
    bullet ends, else after a sentence, else between lines), and the first part says it goes on (`nastavak na
    sledećoj strani →`). Markdown bold in a draft (`**…**`) is drawn as bold, never as asterisks. No page
    is ever taller, because WhatsApp shrinks taller photos until they are unreadable.
  - It also builds a PDF from the same pages (minimal writer, JPEG images) to share as a document at full
    quality.
  - The pages hold only counts, percentages, the statistical recommendations, the AI drafts and the
    generation date. They never hold an email, a name, an admin's address or an individual answer.
  - Privacy gate: before anything is drawn, an admin reads every AI draft in an editable review and ticks a
    confirmation (no names, contacts or verbatim individual answers). Edits apply to the image only.
  - The AI output is also passed through `maskPersonal` on the server before it is stored.
  - After the runs it reads the counts again. If any draft was made from a different number of responses
    than the statistics, it stops and draws nothing (no mixed populations in one image).
  - The image data is frozen for the captured filters before review. The flow waits for every AI run already
    going for that selection, and never starts a second run for a question that has one.
  - `POST /admin/api/summary?status=&emirat=` (admin and CSRF rules) takes `multipart/form-data` with only
    `page` files: 1 to `MAX_PAGES` PNGs (signature checked), at most `MAX_PNG_BYTES` in all. It replaces the
    stored summary in one batch (`summary_png`, `summary_png_pages`, 512 KB `summary_png_chunks`).
  - `GET /admin/api/summary` (metadata) and `GET /admin/api/summary.png?v=<id>&page=N` (`&download=1` for an
    attachment) are admin-only and `no-store`. A page of a replaced summary (`v` not the current id) gets
    409, never a page of the newer one; the page then reloads the whole set. Sharing uses the Web Share API
    from the page.
- The privacy notice on `/anketa` tells respondents about this use, with no email and personal details masked.

### 3. Injection and XSS
- SQL: parameterised `prepare(...).bind(...)` only. Placeholders built from a fixed allow-list (as in `/stats`)
  are acceptable; user text in SQL is not.
- Pages: no inline scripts and no `on*=` handlers (the CSP forbids them). Data goes into the DOM through
  `textContent`/DOM APIs, never `innerHTML` with data.
- CSV export: every cell goes through `csvCell` (quoted, formula-prefixed). There are two exports.
  `/admin/api/export.csv` is the private one: every response, with email and notes. `/admin/api/collective.csv`
  is the collective answer for forwarding: only UAE responses that are `included` (plus `new` with `?new=1`),
  with no email, note, id or time. The "Zajednički odgovor" tab uses only the collective export.

### 4. CSRF on admin actions
- State-changing admin endpoints (`POST /admin/api/responses/{id}/review`, `DELETE /admin/api/responses/{id}`,
  `POST /admin/api/admins`, `POST /admin/api/admins/remove`, `POST /admin/api/ai/run`, `POST /admin/api/summary`) require a same-origin `Origin` **and** the `X-Admin-Action: 1` header. The CSV export requires the header too.
  No CORS headers are ever sent. GET endpoints change nothing beyond writing an audit line.

### 5. Validation and capture
- All input is validated on the server (`validateSubmission` in `src/form.ts`). Unexpected top-level fields are
  refused, the body must be JSON and at most 64 KB, and validation runs before Turnstile.
- Every question is required except `usaglasavanje` (how the answer was gathered) and `prilog` (link to an
  attachment). This is the owners' decision of 2026-12-10. Checkbox questions allow at most `maxChoices`.
- The country is fixed: `group_key` is always `Ujedinjeni Arapski Emirati (UAE)`, on submission and in admin
  review. The review endpoint accepts only `status` and `note`.
- **Every valid answer must be stored** ("all answers HAVE to be registered", owner decision 2026-12-10).
  - A form sent with a known older `formVersion` (`PAST_FORM_VERSIONS`; add the old version whenever
    `FORM.version` is bumped) is validated leniently. Questions that are now required are optional, except the
    email, and choices that are no longer offered are kept as text (`is_other`).
  - An unknown or missing version is validated strictly.
  - Answers to removed questions are kept as text.
  - Consent and the Turnstile token are always required.
  - The response row and all its `answers` rows are written in **one** D1 batch (one transaction), never in
    separate calls.
- Consent: the checkbox is required and unticked by default. `consent_at` is recorded.

### 6. Abuse
- `/api/submit` keeps Turnstile (server-side `siteverify`, with hostname and action `submit` checked), the per-IP
  rate limit (`SUBMIT_LIMITER`), the same-origin check and the deadline (`isClosed`).

### 7. Headers and secrets
- Every response carries the CSP (`default-src 'none'`, no `unsafe-inline`/`unsafe-eval`,
  `frame-ancestors 'none'`), HSTS, `nosniff`, `Referrer-Policy: no-referrer` and `X-Frame-Options: DENY`. Admin
  and API responses carry `Cache-Control: no-store`.
- No secrets in the repository. `TURNSTILE_SECRET_KEY` and `ADMIN_EMAILS` come from `wrangler secret`, and
  `.dev.vars` is git-ignored. Flag any token, key or list of admin emails committed to the repo.

### 8. Dependencies
- Runtime dependencies stay at zero. Dev dependencies are pinned exactly.

### Wording
The page text is in Serbian (Latin script). Check that it stays accurate against what the code does: who sees the
data, that admins combine the individual answers into one collective answer for the UAE, how to ask for deletion,
and the deadline (20.12.2026).

## Checks to run
```
npm ci
npm test
npm run typecheck
```

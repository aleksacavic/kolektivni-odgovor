// The questionnaire: the one place where questions are defined. The public page renders it
// (GET /api/form) and the server validates every submission against it (validateSubmission), so
// changing a question here changes both. Answers are stored per question id (table `answers`), so
// keep ids stable once responses exist; add new ids for new questions.
//
// Country: fixed to the UAE (COUNTRY below).
//
// Source: the Google Form "Vaš glas iz dijaspore: Kako treba da izgleda nova Kancelarija za
// dijasporu?", which asked for one collective answer per country. This version collects one
// answer per person; the portal's administrators combine them per country and pass them on as
// that country's collective answer.

export type QuestionType = 'email' | 'text' | 'textarea' | 'radio' | 'checkbox' | 'select' | 'scale';

export interface Question {
  id: string; // stable, [a-z0-9_]+
  type: QuestionType;
  label: string;
  short?: string; // column header in the owners' panel table and in the statistics
  help?: string;
  required?: boolean;
  options?: string[]; // radio, checkbox, select
  allowOther?: boolean; // radio, checkbox, select: adds "Drugo:" with a text field
  maxLength?: number; // text, textarea (default 200 / 4000)
  maxChoices?: number; // checkbox
  min?: number; // scale
  max?: number; // scale
  minLabel?: string; // scale
  maxLabel?: string; // scale
  groupBy?: boolean; // the answer the admin panel groups responses by (the country)
}

export interface Section {
  id: string;
  title: string;
  description?: string;
  questions: Question[];
}

export interface FormDefinition {
  version: string; // bump when the wording of questions or the privacy notice changes
  title: string;
  deadline: string; // ISO date (inclusive, Belgrade time); after it the form is closed
  sections: Section[];
}

export const OTHER_LABEL = 'Drugo';

// Versions that were live before the current one. A page opened under one of them may not show a
// question that is now required, or may offer a choice that has since changed. Its answers are
// still registered: validateSubmission runs in lenient mode for these versions (see below).
// When FORM.version is bumped, add the old version here.
export const PAST_FORM_VERSIONS: readonly string[] = ['2026-12-10.2'];

export function isPastVersion(v: unknown): boolean {
  return typeof v === 'string' && v !== FORM.version && PAST_FORM_VERSIONS.includes(v);
}

// The portal collects answers from one country only: every response belongs to this group, and the
// administrators combine them into this country's collective answer.
export const COUNTRY = 'Ujedinjeni Arapski Emirati (UAE)';

export const FORM: FormDefinition = {
  version: '2026-12-10.3',
  title: 'Vaš glas iz dijaspore: Kako treba da izgleda nova Kancelarija za dijasporu?',
  deadline: '2026-12-20',
  sections: [
    {
      id: 'osnovno',
      title: 'Osnovni podaci',
      questions: [
        {
          id: 'email',
          short: 'Email',
          type: 'email',
          label: 'Email',
          help: 'Služi samo da administratori prepoznaju dupli odgovor i da vas po potrebi kontaktiraju. Ne prosleđuje se dalje.',
          required: true,
        },
        {
          id: 'emirat',
          short: 'Emirat',
          type: 'radio',
          label: 'U kom emiratu živite?',
          required: true,
          options: ['Abu Dabi', 'Dubai', 'Šardža', 'Adžman', 'Um el Kuvejn', 'Ras el Hajma', 'Fudžejra'],
        },
        {
          id: 'usaglasavanje',
          short: 'Razgovor sa drugima',
          type: 'radio',
          label: 'Da li ste o ovim temama razgovarali i sa drugima iz naše zajednice u UAE? (opciono)',
          options: [
            'Ne, ovo je moje lično mišljenje',
            'Sastanak / dogovor lokalne grupe ili inicijative',
            'Razgovor / anketa unutar naše Viber / WhatsApp / Telegram grupe',
            'Kroz udruženje / klub u UAE',
          ],
          allowOther: true,
        },
      ],
    },
    {
      id: 'prioriteti',
      title: 'Prioriteti i problemi dijaspore u UAE',
      questions: [
        {
          id: 'oblasti',
          short: 'Prioritetne oblasti',
          type: 'checkbox',
          label:
            'Na koje 3 oblasti nova Kancelarija za dijasporu treba prvo da se fokusira kada je reč o potrebama ljudi u UAE?',
          help: 'Izaberite do 3 odgovora.',
          required: true,
          maxChoices: 3,
          options: [
            'Olakšavanje administrativnih i konzularnih procedura (dokumenta, državljanstvo, matične knjige)',
            'Očuvanje srpskog jezika, kulture i identiteta (dopunske škole, kulturni centri, manifestacije)',
            'Ekonomsko povezivanje i ulaganje u maticu (podrška preduzetnicima, investicioni vodiči, umrežavanje)',
            'Informisanje i bolja komunikacija sa dijasporom (digitalne platforme, redovni bilteni, pravni saveti)',
            'Podrška povratnicima (informacije o zapošljavanju, nostrifikaciji diploma, pokretanju posla u Srbiji)',
            'Povezivanje akademske zajednice, naučnika i mladih stručnjaka',
            'Saradnja sa udruženjima i klubovima u dijaspori (projekti i sufinansiranje)',
          ],
          allowOther: true,
        },
        {
          id: 'problemi',
          short: 'Problemi',
          type: 'textarea',
          label:
            'Koji su najveći specifični problemi ili izazovi sa kojima se vi i naši građani u UAE suočavate u odnosu sa institucijama u Srbiji?',
          required: true,
        },
      ],
    },
    {
      id: 'predlozi',
      title: 'Konkretne ideje i predlozi',
      questions: [
        {
          id: 'predlozi',
          short: 'Predlozi',
          type: 'textarea',
          label: 'Koje konkretne usluge, projekte ili inicijative predlažete da Kancelarija za dijasporu pokrene u narednih godinu dana?',
          required: true,
        },
        {
          id: 'kanali',
          short: 'Kanal informisanja',
          type: 'radio',
          label: 'Koji kanali komunikacije najbolje funkcionišu za informisanje naše dijaspore u UAE?',
          required: true,
          options: [
            'Viber / WhatsApp / Telegram grupe zajednice',
            'Društvene mreže (Instagram, Facebook, LinkedIn)',
            'E-mail bilten (newsletter)',
            'Lokalna udruženja, klubovi i crkvene opštine',
            'Zvanični veb-sajt / portal za dijasporu',
            'Onlajn sastanci i vebinari',
          ],
        },
        {
          id: 'ukljucivanje',
          short: 'Uključivanje',
          type: 'radio',
          label: 'Na koji način ste vi (i naša zajednica u UAE) spremni da se uključite u rad i projekte buduće Kancelarije?',
          required: true,
          options: [
            'Pomoć u organizaciji događaja i informisanju ljudi na lokalu',
            'Prenos znanja, mentorstvo i stručna podrška (akademci, profesionalci)',
            'Privredno umrežavanje i podrška investicijama',
            'Redovna koordinacija i učešće predstavnika države u radu Kancelarije',
            'Trenutno samo želim da budem redovno informisan/a',
          ],
        },
        {
          id: 'komentar',
          short: 'Komentar',
          type: 'textarea',
          label: 'Imate li još neki komentar, kritiku, sugestiju ili dodatne napomene koje želite da podelite sa nama?',
          required: true,
        },
        {
          id: 'prilog',
          short: 'Prilog (link)',
          type: 'text',
          label: 'Ukoliko želite da priložite izveštaj, ovde nalepite link do njega (opciono)',
          help: 'Na primer link ka Google Drive, Dropbox ili OneDrive fajlu kome se može pristupiti putem linka.',
          maxLength: 500,
        },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------------------------
// Validation (the server is the authority; the page's checks are only a convenience).

export interface StoredAnswer {
  questionId: string;
  value: string;
  isOther: boolean;
}

export type SubmissionResult =
  | { ok: true; answers: StoredAnswer[]; email: string; group: string; turnstileToken: string }
  | { ok: false; errors: Record<string, string> };

const ID_RE = /^[a-z0-9_]+$/;
const EMAIL_RE =
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
// Control characters (except tab and newline in long answers) and bidi overrides are removed.
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F‪-‮⁦-⁩]/g;

export function allQuestions(form: FormDefinition = FORM): Question[] {
  return form.sections.flatMap((s) => s.questions);
}

export function groupQuestion(form: FormDefinition = FORM): Question | undefined {
  return allQuestions(form).find((q) => q.groupBy);
}

function cleanText(raw: string, multiline: boolean): string {
  let s = raw.normalize('NFC').replace(CTRL_RE, '').replace(/\r\n?/g, '\n');
  if (!multiline) s = s.replace(/\s+/g, ' ');
  else s = s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

// Country names typed in different ways should still group together: "srbija ", "SRBIJA" → "Srbija".
export function normalizeGroup(v: string): string {
  const s = v.trim().replace(/\s+/g, ' ');
  if (!s) return s;
  if (s === s.toUpperCase() || s === s.toLowerCase()) {
    return s.toLowerCase().replace(/(^|[\s-])(\p{Ll})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
  }
  return s;
}

function chars(s: string): number {
  return [...s].length;
}

export const SUBMISSION_FIELDS = ['answers', 'other', 'consent', 'formVersion', 'turnstileToken'] as const;

// Lenient mode (a page from a known older version, isPastVersion): a question the old page may not
// have shown is not required (except the email), and a choice that is no longer offered is kept as
// text (is_other) instead of being refused. Everything else (types, lengths, consent, Turnstile
// token) is checked as usual. An unknown or missing version is validated strictly.
export function validateSubmission(body: unknown, form: FormDefinition = FORM): SubmissionResult {
  const errors: Record<string, string> = {};
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  const b = body as Record<string, unknown>;
  const lenient = form === FORM && isPastVersion(b.formVersion);
  for (const k of Object.keys(b)) {
    if (!(SUBMISSION_FIELDS as readonly string[]).includes(k)) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  }
  const answers = b.answers ?? {};
  const other = b.other ?? {};
  if (typeof answers !== 'object' || answers === null || Array.isArray(answers)) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  if (typeof other !== 'object' || other === null || Array.isArray(other)) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  const a = answers as Record<string, unknown>;
  const o = other as Record<string, unknown>;
  const questions = allQuestions(form);
  const byId = new Map(questions.map((q) => [q.id, q]));
  if (Object.keys(a).length > 100 || Object.keys(o).length > 100) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  for (const k of Object.keys(a)) if (!ID_RE.test(k) || k.length > 60) return { ok: false, errors: { form: 'Neispravan zahtev.' } };
  for (const k of Object.keys(o)) if (!ID_RE.test(k) || k.length > 60) return { ok: false, errors: { form: 'Neispravan zahtev.' } };

  const out: StoredAnswer[] = [];
  let email = '';
  const group = COUNTRY;
  const REQUIRED = 'Ovo pitanje je obavezno.';

  for (const q of questions) {
    const raw = a[q.id];
    const otherRaw = o[q.id];
    const otherText = typeof otherRaw === 'string' ? cleanText(otherRaw, false) : '';
    if (otherRaw !== undefined && typeof otherRaw !== 'string') { errors[q.id] = 'Neispravan odgovor.'; continue; }
    if (chars(otherText) > 200) { errors[q.id] = 'Odgovor pod „Drugo” je predugačak (najviše 200 znakova).'; continue; }

    const required = q.required && (!lenient || q.type === 'email');
    switch (q.type) {
      case 'email': {
        if (raw === undefined || raw === null || raw === '') { if (required) errors[q.id] = REQUIRED; break; }
        if (typeof raw !== 'string') { errors[q.id] = 'Neispravan odgovor.'; break; }
        const v = raw.trim().toLowerCase();
        if (v.length > 254 || !EMAIL_RE.test(v)) { errors[q.id] = 'Unesite ispravnu email adresu.'; break; }
        out.push({ questionId: q.id, value: v, isOther: false });
        if (!email) email = v;
        break;
      }
      case 'text':
      case 'textarea': {
        if (raw !== undefined && raw !== null && typeof raw !== 'string') { errors[q.id] = 'Neispravan odgovor.'; break; }
        const v = typeof raw === 'string' ? cleanText(raw, q.type === 'textarea') : '';
        if (!v) { if (required) errors[q.id] = REQUIRED; break; }
        const max = q.maxLength ?? (q.type === 'textarea' ? 4000 : 200);
        if (chars(v) > max) { errors[q.id] = `Odgovor je predugačak (najviše ${max} znakova).`; break; }
        const stored = q.groupBy ? normalizeGroup(v) : v;
        out.push({ questionId: q.id, value: stored, isOther: false });
        break;
      }
      case 'radio':
      case 'select': {
        if (raw !== undefined && raw !== null && typeof raw !== 'string') { errors[q.id] = 'Neispravan odgovor.'; break; }
        const v = typeof raw === 'string' ? raw : '';
        if (!v) { if (required) errors[q.id] = REQUIRED; break; }
        if (v === OTHER_LABEL && q.allowOther) {
          if (!otherText) { errors[q.id] = 'Upišite odgovor pod „Drugo”.'; break; }
          out.push({ questionId: q.id, value: otherText, isOther: true });
        } else if ((q.options ?? []).includes(v)) {
          out.push({ questionId: q.id, value: v, isOther: false });
        } else if (lenient && v !== OTHER_LABEL) {
          const t = cleanText(v, false);
          if (!t || chars(t) > 200) { errors[q.id] = 'Neispravan odgovor.'; break; }
          out.push({ questionId: q.id, value: t, isOther: true });
        } else { errors[q.id] = 'Izaberite jednu od ponuđenih opcija.'; break; }
        break;
      }
      case 'checkbox': {
        if (raw === undefined || raw === null) { if (required) errors[q.id] = REQUIRED; break; }
        if (!Array.isArray(raw) || raw.some((x) => typeof x !== 'string')) { errors[q.id] = 'Neispravan odgovor.'; break; }
        const picked = [...new Set(raw as string[])];
        if (picked.length === 0) { if (required) errors[q.id] = REQUIRED; break; }
        const opts = q.options ?? [];
        const isKnown = (x: string) => opts.includes(x) || (x === OTHER_LABEL && q.allowOther);
        // Choices an older page offered and this version does not: kept as text in lenient mode.
        const dropped = lenient ? picked.filter((x) => !isKnown(x) && x !== OTHER_LABEL) : [];
        if (picked.some((x) => !isKnown(x) && !dropped.includes(x))) { errors[q.id] = 'Izaberite od ponuđenih opcija.'; break; }
        const limit = lenient ? 20 : q.maxChoices;
        if (limit && picked.length > limit) { errors[q.id] = `Izaberite najviše ${limit}.`; break; }
        if (picked.includes(OTHER_LABEL) && !otherText) { errors[q.id] = 'Upišite odgovor pod „Drugo”.'; break; }
        const droppedText = dropped.map((x) => cleanText(x, false));
        if (droppedText.some((t) => !t || chars(t) > 200)) { errors[q.id] = 'Neispravan odgovor.'; break; }
        for (const x of opts) if (picked.includes(x)) out.push({ questionId: q.id, value: x, isOther: false });
        if (picked.includes(OTHER_LABEL)) out.push({ questionId: q.id, value: otherText, isOther: true });
        for (const t of droppedText) out.push({ questionId: q.id, value: t, isOther: true });
        break;
      }
      case 'scale': {
        if (raw === undefined || raw === null || raw === '') { if (required) errors[q.id] = REQUIRED; break; }
        const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?[0-9]{1,3}$/.test(raw) ? Number(raw) : NaN;
        if (!Number.isInteger(n) || n < (q.min ?? 1) || n > (q.max ?? 5)) { errors[q.id] = 'Izaberite vrednost na skali.'; break; }
        out.push({ questionId: q.id, value: String(n), isOther: false });
        break;
      }
    }
  }

  // Answers to questions that are no longer in the form (the page was opened before a change) are
  // still registered, as plain text, so no answer is ever lost.
  for (const [k, raw] of Object.entries(a)) {
    if (byId.has(k)) continue;
    const list = Array.isArray(raw) ? raw : [raw];
    for (const x of list.slice(0, 20)) {
      if (typeof x !== 'string' && typeof x !== 'number') continue;
      const v = cleanText(String(x), true);
      if (v) out.push({ questionId: k, value: [...v].slice(0, 4000).join(''), isOther: false });
    }
  }
  for (const [k, raw] of Object.entries(o)) {
    if (byId.get(k)?.allowOther || typeof raw !== 'string') continue;
    const v = cleanText(raw, false);
    if (v) out.push({ questionId: k, value: [...v].slice(0, 200).join(''), isOther: true });
  }

  if (b.consent !== true) errors.consent = 'Potrebna je vaša saglasnost sa obaveštenjem o privatnosti.';
  const token = b.turnstileToken;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) errors.turnstileToken = 'Završite sigurnosnu proveru.';
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, answers: out, email, group, turnstileToken: token as string };
}

// The form as the public page needs it (no server-only fields).
export function publicForm(form: FormDefinition = FORM): unknown {
  return { version: form.version, title: form.title, deadline: form.deadline, country: COUNTRY, otherLabel: OTHER_LABEL, sections: form.sections };
}

// The form closes at the end of the deadline day, Belgrade time (UTC+1 in December).
export function isClosed(now: Date, form: FormDefinition = FORM): boolean {
  const end = new Date(`${form.deadline}T23:59:59+01:00`);
  return now.getTime() > end.getTime();
}

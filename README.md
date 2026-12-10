# Kolektivni odgovor

Javni upitnik **„Vaš glas iz dijaspore: Kako treba da izgleda nova Kancelarija za dijasporu?”**, kao
**individualni** odgovori (svako za sebe), sa malim panelom za vlasnike u kome administratori pojedinačne
odgovore spajaju u **zajednički odgovor po državi** i prosleđuju ga dalje.

- Javni link: https://kolektivni-odgovor.pages.dev (početna strana), upitnik: https://kolektivni-odgovor.pages.dev/anketa
- Panel vlasnika: https://kolektivni-odgovor.pages.dev/admin/ (Cloudflare Access, email one-time PIN)

Arhitektura je preuzeta iz Ansam projekta: Cloudflare Worker (`src/`), statičke stranice ugrađene u Worker
(`public/`, `scripts/build-assets.mjs`), D1 baza (`migrations/`), Turnstile na javnoj formi, Cloudflare Access +
provera JWT-a u Workeru za sve `/admin` putanje.

## Pitanja

Sva pitanja su na jednom mestu: `src/form.ts` (`FORM`). Javna stranica ih crta iz `GET /api/form`, a server
svaki odgovor proverava prema istoj definiciji. Kada menjate tekst pitanja, povećajte `FORM.version`; id pitanja
ne menjajte kada već postoje odgovori (dodajte novo pitanje sa novim id-jem).

## Podaci

- `responses`: jedan red po osobi (email, država = `group_key`, svi odgovori kao JSON, status pregleda
  `new` / `included` / `excluded`, beleška administratora).
- `answers`: jedan red po odgovoru (`question_id`, `value`, `is_other`): osnova za budući analizator statistike
  (`GET /admin/api/stats` već vraća zbirne brojeve po pitanju i opciji, iz SQL-a).
- `audit_log`: ko je u panelu šta pregledao, uključio/isključio, obrisao ili izvezao.

IP adrese se ne čuvaju; ograničenje broja slanja po IP-u radi preko Workers Rate Limiting bindinga.

## Panel vlasnika

- **Odgovori**: lista svih odgovora (pretraga, filter po državi i statusu, oznaka „isti email”), a za svaki odgovor
  sva pitanja i odgovori te osobe; uključi/isključi iz zajedničkog odgovora, ispravka države, beleška, brisanje.
- **Zajednički odgovor po državi**: pojedinačni odgovori izabrane države spojeni u jedan (brojevi za izbore,
  spisak svih tekstualnih predloga), „Kopiraj kao tekst” i CSV izvoz. Email adrese nisu deo zajedničkog odgovora.
- **Statistika**: odgovori po državama i zbir izbora za sve odgovore.
- **Aktivnost**: dnevnik radnji administratora.

## Podešavanje (jednom)

```bash
npm ci
npx wrangler d1 migrations apply kolektivni-odgovor --remote
npx wrangler secret put TURNSTILE_SECRET_KEY   # tajni ključ Turnstile widgeta "kolektivni-odgovor"
npx wrangler secret put ADMIN_EMAILS           # osnovni administratori: tačne adrese, odvojene zarezom
npx wrangler deploy
```

Cloudflare Access aplikacija „kolektivni-odgovor” štiti samo `/admin` i `/admin/*`, prijava emailom
(one-time PIN). Access samo potvrđuje da osoba poseduje email; ko je administrator odlučuje Worker:
osnovni administratori iz `ADMIN_EMAILS` plus oni koje administratori dodaju u panelu
(kartica „Administratori”, tabela `admins`). Osnovni se ne mogu ukloniti iz panela.

Lokalno: kopirajte `.dev.vars.example` u `.dev.vars`, `npm run db:migrate:local`, `npm run dev`. Testovi: `npm test`.

## Javna adresa (pages.dev)

`kolektivni-odgovor.pages.dev` je Cloudflare Pages projekat (`pages-front/_worker.js`) koji svaki zahtev
prosleđuje Workeru preko service bindinga `APP`. Worker ima `CANONICAL_HOST = "kolektivni-odgovor.pages.dev"`,
pa stara workers.dev adresa samo preusmerava na novu. Ponovno postavljanje fronta (samo ako se `_worker.js` menja):

```bash
curl -X POST "https://api.cloudflare.com/client/v4/accounts/<ACCOUNT_ID>/pages/projects/kolektivni-odgovor/deployments" \
  -H "Authorization: Bearer <TOKEN>" -F "manifest={}" -F "branch=main" \
  -F "_worker.js=@pages-front/_worker.js;filename=_worker.js;type=application/javascript+module"
```

`GROUP_MEMBERS` u `wrangler.toml` (321) je broj članova grupe za „Anketa ukratko” na početnoj strani.

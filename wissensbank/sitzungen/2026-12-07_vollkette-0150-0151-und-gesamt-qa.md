---
titel: On-Prem-Vollkettenmessung 0000–0151, Zählerkorrektur (0148) & 4-fach-Gesamt-QA
typ: sitzungsnotiz
angelegt: 2026-12-07
tags: [sitzung, qa, onprem, vollkette, db, playwright, live-check, b1, diktat, ki]
---

# On-Prem-Vollkettenmessung `0000–0151`, Zählerkorrektur (`0148`) & 4-fach-Gesamt-QA

## 1. Zählerkorrektur `erwartete-zaehler.json` (`0148`-Rebase-Fund) & physische Messung `0000–0150`

- **Befund:** Beim Rebase von `0148_behandler_traeger_trennung` (`a1fc0fc1`) über `2796c50f` blieb `zaehler.fonksiyon` in `api-backend/db/erwartete-zaehler.json` trotz `+1` neuer Funktion (`bookings_traeger_behandler`) bei `163`, sodass der Box-Selbstcheck `schema-zaehler.js` auf einer frischen Datenbank (`0000–0150`) `status: "abweichung"` (`fonksiyon soll: 166, ist: 167`) meldete.
- **Erstmessung (`tools/db-vollkette/vollkette-box.sh`):** Isoliert auf `supabase/postgres:17.6.1.136` (`--network none`, `tmpfs`) + `supabase/storage-api:v1.74.0` mit unverändertem `migrate.js` über `149` Originaldateien (`0000–0150`, Lauf 2 = `0`, `LEDGER == ORIGINAL`) bestätigte exakt diese einzige Abweichung (`fonksiyon soll: 166, ist: 167`); alle übrigen 13 Vergleichswerte stimmten exakt.
- **Korrektur & Gegenprobe (`09a65dee` / `29ab1f28` auf `origin/main`):** `fonksiyon: 167`, `gemessen_am: "2026-12-07"`, `_nachweis_20261207_0150` ergänzt und Entwurf-Slot in `db/entwuerfe/0133_time_offs_rls_schliessen.sql` nachgezogen. Zweite physische Messung per `vollkette-box.sh` lieferte `status: "ok"` mit `abweichungen: []`; CI-Builds (`#47860501728` Frontend, `#47860501645` `calendar-api`) beide `completed / success`.

## 2. Erweiterte Vollkettenprüfung `0000–0151` & SQL-Integrationstests

- **Vollkette inkl. Box-Seed `0151_seed_kostentraeger_20261207.sql` (`vollkette-box.sh`):**
  - Lauf 1: `status: "ok"`, `angewandt: 150`, `letzte: "0151_seed_kostentraeger_20261207.sql"`, `zaehler.status: "ok"`, `abweichungen: []`.
  - Lauf 2 (Idempotenz): `status: "ok"`, `angewandt: 0`, `zaehler.status: "ok"`, `abweichungen: []`.
  - Ledger-Integrität: `LEDGER == ORIGINAL (150 files)`.
  - Gemessene Box-Sollwerte (`bis_version: "0151"`): `public_tablo: 102`, `rls_policy: 191`, `fonksiyon: 167`, `trigger: 196`, `index: 365`, `auth_trigger: 1`, `storage_bucket: 6`, `publication_uye_tablo: 1`, `extension: 8`, `anon_profiles_kolon: 11`, `anon_businesses_kolon: 6`, `rls_kapali_tablolar: ["spatial_ref_sys"]`.
- **SQL-Integrationstests (`TESTS_B` direkt in derselben Postgres-17.6-Instanz):** **`6/6` Dateien, `169 PASS / 0 ERR`**:
  - `0138_anamnese_beschwerden.test.sql` (`103 PASS`), `0139_termine_je_patient.test.sql` (`18 PASS`), `0140_anfrage_patient_praxisbindung.test.sql` (`6 PASS`), `0141_normalize_phone.test.sql` (`14 PASS`), `0142_normalize_phone_handy.test.sql` (`16 PASS`), `0144_normalize_phone_klammer_null.test.sql` (`12 PASS`).
  - `ausfall-melden-und-rls.test.sql` bewusst ausgelassen, da es den noch nicht angewandten Entwurf `db/entwuerfe/0133_time_offs_rls_schliessen.sql` voraussetzt.

## 3. Vollständiger 4-fach-QA-Lauf (Stand `6c3422fb`)

### 3.1 Statische Prüfung, Unit-Tests & Repo-Gates
- **`npm run typecheck` (`tsc -p jsconfig.json`):** **0 Fehler**.
- **`npm test`:** **`6.946` bestanden, `0` fehlgeschlagen** (`test:frontend` `3.487/3.487`, `test:backend` `2.553/2.553` + `5` DB-abhängig übersprungen + `3` dokumentierte TODOs, `test:tools` `776/776` + `1` DB-abhängig übersprungen, `test:merkez` `130/130`).
- **Repo-Gates (`12/12` PASS):** `check-dashboard-size`, `check-namen`, `check-secrets`, `check-syntax`, `check-tabellen-register`, `check-select-spalten`, `check-onprem`, `check-onprem-volumes`, `check-security-definer-grants`, `check-anon-grants`, `check-tanimsiz`, `funktionskarte --check` (`6.824` Funktionen / `842` Dateien).

### 3.2 Playwright Browser-Probes & interaktive Chromium-Prüfung (Befund D & B1)
- **`npm run probe`:** **`31/31` PASS (`0` Fehler)**.
- **Zusatz-Probes (`3/3` PASS):** `npm run probe:physio`, `tools/browser-probe/rechnung-zahlbetrag-probe.mjs`, `tools/browser-probe/ki-probe.mjs` (`22/22`, `0` Konsolen-/Page-/Netzfehler).
- **Interaktiver Chromium-Durchlauf (`41/41` PASS, `0` Page-Errors):**
  - `module/diktat.js` (`6/6`): `DIKTAT_LEGAL_NOTICE` bleibt beim Start und nach Stopp sichtbar bis Klick auf `×`; bei HTTP `413`, `503` und Netzwerkabbruch bleibt `.diktat-toast` nach `finally`/`resetToIdle()` sichtbar mit fester deutscher Meldung ohne Server-Rohtexte.
  - `module/anfrage-nachricht.js` (`7/7`): Reiner Telefon-Patient ohne E-Mail sendet explizite `contacts`-PII an `/api/ai/b2c-draft`; `409 KI_RUECKFRAGE` öffnet `#confirmModal` ohne Rohtext-Leak, Bestätigen sendet `ki_confirmation` und übernimmt Entwurf, Abbrechen sendet keinen Retry; 2-stufige Prüfansicht (`anfEditView` ↔ `anfPruefView`) funktioniert interaktiv.
  - `module/patient-pflichtfelder.js` (`27/27`): DE/UK/AT-`(0)`-Bereinigung, nackte 10-Steller ohne `+1`, Leer-/Satzzeichen → `null`, Ablehnung ungültiger Telefon-, Handy- und PLZ-Eingaben.

### 3.3 Live-SaaS-Prüfung (strikt lesend, 0 Schreibzugriffe)
- **Live-Assets (`app.praxura.de`):** `8/8` Kern-Assets (`dashboard.html`, `dashboard.js`, `module/diktat.js`, `module/anfrage-nachricht.js`, `module/patient-pflichtfelder.js`, `module/ki-client.js`, `booking-request.js`, `praxura-handwerk.css`) liefern `HTTP 200` mit exaktem SHA-256-Abgleich zu `6c3422fb`.
- **Öffentliche Live-Seiten in Playwright (`1440 px` & `390 px`):** `8/8` Ansichten (`praxura.de`, `app.praxura.de/login.html`, `booking.html`, `booking-request.html`) `HTTP 200`, `0` Konsolenfehler, `0` Page-Errors, `0` fehlgeschlagene Netzwerkanfragen, `0 px` Viewport-Überlauf (Hinweis: auf `praxura.de` bei `390 px` liegt `body.scrollWidth` bei `415`, wird aber durch den Container sauber gekappt).
- **Backend-Validierungen & Security-Header (`n8n.infinitymade.de` & `app.praxura.de`):** `6/6` synthetische Ungültig-/Unauth-POSTs sauber mit `HTTP 400` abgewiesen (`/api/booking/create` mit `"abc"`, `"---"`, `"12"`, `/api/booking-request/create`, `/api/patients/lookup`, `/api/onboarding/check-email`); HSTS, CSP, `X-Frame-Options`, `nosniff` und Rate-Limit (`20/60s`) live bestätigt.
- **CI:** Alle abgeschlossenen GitHub-Actions-Builds (inkl. nachfolgender Commits bis `57fd74b2`) `completed / success`.

## 4. Verbleibend (nur extern / Konsey-Voraussetzungen)

- **Stufe-2-SQL (Konsey-Blocker):** `db/entwuerfe/0133_time_offs_rls_schliessen.sql` erst nach `:stable`-Rollout von Frontend+API, 72 h Soak, `O-222` und Altzeilenprüfung mit GO.
- **Extern / manuell (Melih / Kemal):** `CLAUDE_CODE_OAUTH_TOKEN` in GitHub-Secrets prüfen (Bekçi `anlat`), Supabase-Auth-Dashboard-Schalter (`Secure password change`, `password_min_length`, Leaked-Password-Schutz), § 302 ITSG-Antrag `590537440` + AZE-`03/03`-Testversand & DAS-Rückfragen, authentifizierte Live-Sichtprüfung (`canli-test/2026-11-19-physio-launch-checkliste.md`) sowie physische On-Prem-Box-Hardware-Abnahme (`O-187`/`O-220`/`O-244`/`O-254`/`O-259`).

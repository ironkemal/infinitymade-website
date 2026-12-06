---
titel: Goal-Abschluss — Live-Deploy-Check, Befunde B1 (Telefonformat) & D (KI-Maskierung/Diktat), Bekçi-Test 46 & Entwurfs-Slots
typ: sitzungsnotiz
angelegt: 2026-12-06
tags: [sitzung, sicherheit, b1, ki, diktat, telefon, bekci, entwuerfe, live-check]
---

# Goal-Abschluss: Live-Deploy-Check, Befunde B1 & D, Bekçi-Test 46 & Entwurfs-Slots

## 1. Live-Deploy-Prüfung (`9f4e62ad`, rein lesend)

- **GitHub Actions:** `Build and Publish frontend` (`#46953708551`) und `Build and Publish calendar-api` (`#46953708379`) beide `completed/success`.
- **Vercel (`app.praxura.de`):** `7/7` ausgelieferte Dateien (`dashboard.js`, `dashboard.html`, `booking-request.js`, `onboarding.js`, `module/patient-termine.js`, `module/kiosk.js`, `module/abrechnung-empfaenger.js`) mit `HTTP 200` und exakter SHA-256-Übereinstimmung bestätigt; `POST /api/onboarding/check-email` (`{"email":"ungueltig"}`) antwortet `HTTP 400` (P5 POST aktiv).
- **Backend / Watchtower (`n8n.infinitymade.de`):** Nachlaufprüfung bestätigt `POST /api/patients/lookup` mit `HTTP 400` (`{"error":"Ungültige Angaben zur Patientensuche"}`) — P5-POST-Endpunkt ist live ausgerollt.

## 2. Podologie Nagelspangen-Stichtag (Abgleich)

- Bereits durch Commit `d943d7ae` (auf `origin/main`) vollständig gelöst (`vo_gueltig_bis: '2025-09-30'` für `78210–78400`, `vo_gueltig_ab: '2025-10-01'` für `78610`/`78620`, 2025er-Preisfenster lückenlos bis `2026-06-30`, `resolvePreis()` + `GET /api/billing/positions/podologie?verordnungsdatum=` + `SPEC-RULES.md`). Kein Doppel-Edit vorgenommen.

## 3. Befund B1 — Einheitliche Telefon-Normalisierung & Formatprüfung (`0aae5448`)

- **Einheitliche Logik (Backend + Frontend):** `normalisiereTelefon()`, `telefonVergleichsschluessel()` und `pruefeTelefon()` in `api-backend/lib/telefon.js` (samt `api-backend/lib/telefon.test.js`, im Typecheck) sowie spiegelgleich `normalisiereTelefon()` / `pruefeTelefonFormat()` in `module/patient-pflichtfelder.js` (ebenfalls in `jsconfig.json` aufgenommen; `module/globals.d.ts` ergänzt).
  - Bereinigt deutsche Verkehrsausscheidungsziffer `(0)` nach `+49`/`0049`/`49` (z. B. `+49 (0) 170 1234567` → `+491701234567`).
  - Leerstrings und reine Satzzeichen liefern `null` statt `""` (schützt DB-Abgleiche).
  - Vorwahlfreie 10-stellige Nummern erhalten kein erfundenes `+1`-Präfix mehr.
- **Backend-Härtung:**
  - `api-backend/server.js` (`POST /api/booking/create` Lead-Upsert): nutzt `normalisiereTelefon(customerPhone)` statt nackter Ziffern (`.replace(/\D/g, '')`), sodass bestehende Leads (`+49...` aus DB-Trigger) gefunden werden und keine Dubletten entstehen.
  - `api-backend/booking/widget-guards.js`: `pruefeOeffentlichePatientAngaben()` und `pruefeWidgetAnfrage()` prüfen Telefonnummern einheitlich über `pruefeTelefon()`.
- **Frontend-Härtung:**
  - `dashboard.js`: doppelte `normalize_phone_js` entfernt (`17.131 → 17.122` Zeilen, `-9` Zeilen, Baseline dauerhaft gesenkt); Patienten-Dialog (`phone` + `handy`) und Schnellerfassung (`sfTelefon`) prüfen das Telefonformat über `patientKontaktFehler()`.
- **Altdaten-SQL-Entwurf (`O-129`, nicht live angewandt):** `db/entwuerfe/b1_telefon_normalisierung_altdaten.sql` aktualisiert `public.normalize_phone(text)`, ergänzt `handy_normalized` im `leads`-Trigger `trg_normalize_lead_phone_fn()` und gleicht abgeleitete `*_normalized`-Spalten auf `leads`/`bookings` idempotent ab (Rohfelder unangetastet).

## 4. Befund D — KI-Maskierung & Diktat-Absicherung (`0aae5448`)

- **KI-Maskierung bei Terminanfragen (`module/anfrage-nachricht.js`):**
  - `erstelleAnfrageKiEntwurf()` routet nun über `requestKiTask('b2c-draft', ...)` aus `module/ki-client.js` inkl. `getKiConfig()`-Prüfung, `createKiSourceGuard`, `409 KI_RUECKFRAGE`-Dialog (`zeigeKiRueckfrageDialog`) und fester deutscher Fehlermeldungen ohne Server-Rohtexte.
  - `baueAnfrageKiKontakte()` übergibt Name, E-Mail und Telefonnummer immer als explizite `contacts`-Entität an das M4-Gateway — auch bei reinen Telefon-Anfragen ohne E-Mail.
- **Diktat (`module/diktat.js`):**
  - Fehler behoben, bei dem `closeNotice()` unmittelbar nach `notice.hidden = false` aufgerufen wurde (der DSGVO-Hinweis `DIKTAT_LEGAL_NOTICE` war bisher nie sichtbar). Der Hinweis bleibt jetzt sichtbar, bis er bewusst über `×` geschlossen wird.
  - Kollision zwischen `catch` (`setUnavailable`) und `finally` (`resetToIdle`) behoben: nach sauberem Reset erscheint bei Fehlern ein sichtbarer `.diktat-toast` mit fester deutscher Meldung (413/503/allgemein, keine Rohfehler) und konsistentem 3-Sekunden-Status.
- **Cache-Buster synchronisiert:** `?v=20261203d1`, `?v=20261202b1`, `?v=20261203b1` in `dashboard.html`, `dashboard.js`, `module/ki-*.js`, `module/patienten-einwilligung.js`, `module/anfrage-nachricht.js` und den Browser-Probes (`import-versionen.test.js` grün).

## 5. Bekçi-Test 46, Bekçi-CI-Diagnose & Entwurfs-Slots (`15099761`)

- **Deterministischer Test (`tools/bekci-ajan/cli.test.js`):** Test 46 (`rapor-gonder`) übergibt jetzt `--simdi=2026-11-25T12:00:00Z` (wie Test 47 in `edcef0af`), damit der Wochenbericht-Test nicht nach 7 Tagen rot wird.
- **Entwurfs-Slots nach Live-`0140`:** Kopfkommentare in `db/entwuerfe/ausfall_melden_additiv.sql` (`0140 → 0141`) und `db/entwuerfe/0133_time_offs_rls_schliessen.sql` (`0134–0140`) aktualisiert.
- **Diagnose Bekçi-CI `anlat` (`#46657967379`, 01.12.2026):** Kein YAML- oder Modellfehler im Repo (`claude-opus-5-5` / `claude-sonnet-5-5` in allen drei Workflows identisch). Der Lauf scheiterte nach `1.118 ms` mit `is_error: true`, `total_cost_usd: 0`, `modelUsage: {}` — typisches externes OAuth-Token-/Kontingent-Problem (`secrets.CLAUDE_CODE_OAUTH_TOKEN`). Der deterministische `bildir`-Fallback lief sauber durch (`✓ 28s`).
- **`dfu_email` im Kostenträger-Loader (`ZINCIR`):** Gemäß Pflichtberatung (`onprem`/`db-ustasi`, [[2026-12-02_302-das-onboarding-und-rueckfragen]]) bewusst nicht vorgezogen; folgt erst nach Kemals Freigabe für `20261201-kostentraeger-1` vor Q1/2027.

## 6. Lokale Gesamtprüfung (nach Rebase auf `origin/main` `04d7243d`)

- `npm run typecheck`: **0 Fehler**
- `npm test`: **6.705 bestanden, 0 fehlgeschlagen** (`test:frontend` `3.382/3.382`, `test:backend` `2.423/2.423` + 5 übersprungen + 3 bewusste TODOs, `test:tools` `770/770` + 1 übersprungen, `test:merkez` `130/130`)
- `npm run probe`: **28/28 Playwright-Probes grün** (gegen `dev_server.cjs`)
- Gates: `check-dashboard-size.sh` (`17.131 → 17.122`), `check-onprem.sh`, `check-select-spalten.mjs`, `check-namen.sh`, `check-secrets.sh`, `funktionskarte.mjs --check` (`6.601` Funktionen / `815` Dateien) alle grün.

## 7. Offen (extern / wartet auf GO)

- **Push & Live-Deploy** der lokalen Commits (inkl. `0aae5448`, `15099761`, Doku-Commit sowie zweier vorgefundener lokaler Commits) — wartet auf Push-GO.
- **Live-SQL (GO erforderlich):** `db/entwuerfe/b1_telefon_normalisierung_altdaten.sql`, `db/entwuerfe/ausfall_melden_additiv.sql`, `db/entwuerfe/0133_time_offs_rls_schliessen.sql` (erst nach `:stable`-Rollout).
- **Extern:** `CLAUDE_CODE_OAUTH_TOKEN` in GitHub Secrets prüfen (Bekçi `anlat`), ITSG-Zertifikatsantrag `590537440` + AZE-`03/03`-Testversand, DAS-Rückfragen, Kemals Freigabe `20261201-kostentraeger-1` → `0135`/`dfu_email` in `ZINCIR`, Hardware-/Box-Abnahmen (`O-187`/`O-220`/`O-244`/`O-254`/`O-259`).

---
titel: Redesign-Wachen-Fix, Backend-CI-Blocker & Live-Abnahme Frontend/Backend
datum: 2026-11-29
typ: sitzung
tags: [css, redesign-wachen, ci, github-actions, watchtower, live-test, backend]
---

# Redesign-Wachen-Fix, Backend-CI-Blocker & Live-Abnahme (29.11.2026)

## 1. Letzter roter Repo-Test behoben (`a256f02c`)
- **Problem:** `tools/redesign-wachen.test.js` schlug fehl (`714/715` in `test:tools`), weil `design/termin-picker-karte.css` unter `design/` lag, aber ohne `[data-design="neu"]`-Scope geschrieben war (da die 3-Spalten-Terminkarte sowohl im Standard- als auch im Neu-Design geladen wird).
- **Lösung:** Analog zu `dashboard-ueberblick.css` (`b4009e27`) nach `termin-picker-karte.css` verschoben; `dashboard.html` (`?v=20261129tpk2`), `onprem/frontend.Dockerfile` und `.github/workflows/publish-frontend.yml` nachgezogen.
- **Nachweis:** `tools/redesign-wachen.test.js` (`9/9` PASS), `npm run test:tools` (`715/715` PASS, `0` Fehler), `render-probe.mjs` (`0` Konsolenfehler), `check-onprem.sh` / `check-dashboard-size.sh` / `check-namen.sh` / `funktionskarte --check` alle grün.

## 2. Backend-CI-Blocker in `publish-calendar-api.yml` behoben (`f8d3d4b0`, `e325887f`)
- **Befund aus Live-Backend-Test:** `POST https://n8n.infinitymade.de/api/billing/abrechnung/:id/annahme-bestaetigen` antwortete zunächst mit HTTP `404` statt `401`, obwohl die Route seit `7a57ca10` auf `main` lag.
- **Ursachenanalyse (`gh run list` / `46200404205`):** Der spätere Lauf `46200404205` scheiterte im Testjob an `routes/cockpit-merkez.test.js` (`ERR_MODULE_NOT_FOUND: Cannot find package 'express' imported from merkez/server.js`), weil `merkez/` kein `npm ci` erhielt. Beim ersten Fix (`46289411662`) zeigte `npm ci` zudem `Missing: nodemailer@10.6.1 from lock file` in `merkez/package-lock.json`. Die fünf Abrechnungsfehler aus den beiden früheren Läufen sind in Abschnitt 5 erfasst.
- **Lösung:**
  - `.github/workflows/publish-calendar-api.yml` (`f8d3d4b0`): Schritt `Install merkez dependencies` (`working-directory: ./merkez`, `npm ci --no-audit --no-fund`) vor den Backend-Tests ergänzt.
  - `merkez/package-lock.json` (`e325887f`): per `npm install --package-lock-only` mit `nodemailer@10.6.1` synchronisiert.
- **CI-Nachweis:** `publish-calendar-api.yml` Run `46289520078` → `test` (`42 s`) + `build-and-push` inkl. aller 3 Docker-Smoke-Tests (`1 m 33 s`) **100 % grün**, neues Image nach GHCR veröffentlicht.

## 3. Live-Abnahme Frontend & Backend (strikt lesend, 29.11.2026)
- **Frontend (`https://app.praxura.de` & `https://praxura.de`):**
  - `dashboard.html` HTTP `200` mit `termin-picker-karte.css?v=20261129tpk2` (alter Pfad `design/termin-picker-karte.css` → HTTP `404`).
  - `termin-picker-karte.css?v=20261129tpk2` (`13.690` B), `praxis-logo-upload.js?v=20261127pf2` (`listeTeamfotoDateien`, maskiertes `\.jpg`, `Ungültiger Benutzerordner`), `mein-profil.js?v=20261127pf2`, `mail-signatur-anbindung.js?v=20261127pf2`, `abrechnung-empfaenger.js` alle HTTP `200`.
  - Alle 5 aktualisierten SEO-Seiten auf `praxura.de` HTTP `200` mit `<title>` ≤ 60 und `<meta name="description">` ≤ 158 Zeichen.
  - Playwright-Live-Smoke (`1440×900`) auf `praxura.de/`, `booking.html`, `booking-request.html`, `login.html`: jeweils `0` Konsolenfehler, `0` Page-Errors, `0` HTTP ≥ 400, `0 px` Überlauf.
- **Backend (`https://n8n.infinitymade.de/api`, nach Watchtower-Pull):**
  - `POST /api/billing/abrechnung/:id/annahme-bestaetigen` (ohne Token) → **HTTP `401`** (`{"error":"Missing bearer token"}`, neues Image live aktiv).
  - `GET /api/attendance/report` (ohne Token) → **HTTP `401`** (`{"error":"Missing bearer token"}`, kein `503`/`500`).
  - `GET /api/krankenkassen` → **HTTP `200`** (`8.761` Bytes).

## 4. Repo-Aufräumen (`3416d478`)
- Veralteten Entwurf `db/entwuerfe/0135_kostentraeger_dfu_email.sql` entfernt (Migration `0135` läuft bereits live unter `api-backend/db/migrations/0135_kostentraeger_dfu_email.sql`) und Kommentarverweis in `module/abrechnung-empfaenger.js` aktualisiert (`abrechnung-empfaenger.test.js` `21/21` PASS, Gates grün). `capture_flows.py` bewusst unverändert belassen (geschützte Demo-Namen, bestehende Screenshots intakt).

## 5. Abrechnungstests und Entwurfsprüfung (29.11.2026)

- Die GitHub-Läufe [46058356580](https://github.com/ironkemal/infinitymade-website/actions/runs/46058356580) und [46070756701](https://github.com/ironkemal/infinitymade-website/actions/runs/46070756701) scheiterten an denselben fünf Tests. Nach `7a57ca10` fehlte den isolierten Routen-Tests der Stub für `ladePraxisBundeslandVkg`. T12, T12b und T12f zählten die neue Umschlagübersicht als Begleitzettel mit. `de4f4b9e` ergänzte den Stub und kennzeichnete die Übersicht separat. [Lauf 46289520078](https://github.com/ironkemal/infinitymade-website/actions/runs/46289520078) bestätigt alle fünf Tests, die Image-Smokes und den Image-Push. Die öffentliche Versionsabfrage bestätigte `0.7.1+e325887` live.
- Der Folgefix `c0680bf2` verschiebt in `/abrechnung/create` den bestehenden Upsert für eine alte Profil-IK ohne Zertifikat hinter die Entwurfsprüfung. Der synthetische Regressionstest zeigte vorher einen Schreibzugriff trotz HTTP 409. Danach liefern beide Routen mit und ohne Zertifikat HTTP 409 ohne Schreibzugriffe. Der bestehende Fallback für gültige Physio-Verordnungen wurde synthetisch gegengeprüft.
- Vor dem Push von `c0680bf2` bestand die lokale Gesamtsuite mit 6.421 bestandenen Tests, 0 Fehlern, 6 übersprungenen Tests und 3 bekannten TODOs. Die Backend-Suite über den CI-Einstieg meldete lokal 2.370 bestandene Tests und 0 Fehler.

## 6. Azure-Modellwechsel O-260

- Das live bestätigte Image `0.7.1+e325887` enthält den Umstellungscode `2426c414`. Die aktive Modellwahl auf dem VPS bleibt ungeprüft. Nach separater Freigabe prüft der SaaS-Betrieb die Aktivierung von `gpt-5-mini` für Text und `gpt-4o-transcribe` fürs Diktat mit synthetischen App-Anfragen und bestätigt Modell und Region im Audit. Bei Fehlern lässt sich die gesicherte Konfiguration wiederherstellen. Die Rollout-Bedingungen für Boxen stehen bei [O-260 im On-Prem-Register](../../onprem/REGISTER.md).

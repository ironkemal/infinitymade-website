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
- **Ursachenanalyse (`gh run list` / `46200404205`):** Die letzten 5 `publish-calendar-api.yml`-Läufe seit dem 27.11. scheiterten im Testjob an `routes/cockpit-merkez.test.js` (`ERR_MODULE_NOT_FOUND: Cannot find package 'express' imported from merkez/server.js`), weil `merkez/` kein `npm ci` erhielt. Beim ersten Fix (`46289411662`) zeigte `npm ci` zudem `Missing: nodemailer@10.6.1 from lock file` in `merkez/package-lock.json`.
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

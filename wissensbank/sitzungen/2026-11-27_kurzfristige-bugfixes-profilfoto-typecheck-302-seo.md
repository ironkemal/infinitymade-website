---
titel: Kurzfristige Bugfixes — Profilfoto-Randbefunde, Typecheck, §302-Tests & SEO-Meta
datum: 2026-11-27
typ: sitzung
tags: [profilfoto, typecheck, abrechnung, 302, seo, bugfix, qa]
---

# Kurzfristige Bugfixes — Profilfoto-Randbefunde, Typecheck, §302-Tests & SEO-Meta

## Ausgangslage

Auftrag nach Abgleich der offenen Punkte vom 27.11.2026 ([[2026-11-27_profilfoto-und-zeitbericht]], [[2026-11-27_profilfoto-live-nachtest]], `fortschritte/2026-11-24.md`–`27.md`): alle kurzfristigen Code- und Bugfix-Punkte präzise gegen den aktuellen Code prüfen, beheben und tief testen.

## Erledigt (`1db8dc6e`, `10a76794` auf `origin/main`)

### 1. Profilfoto-Randbefunde & Härtung (`module/praxis-logo-upload.js`, `module/mein-profil.test.js`)
Alle 4 Befunde aus [[2026-11-27_profilfoto-live-nachtest]] sowie 2 zusätzliche Edge Cases behoben:
- **Dateinamensfilter:** Punkt vor `.jpg` in `TEAMFOTO_NAME_RE` maskiert (`/^(?:profilfoto|[0-9]+)\.jpg$/i`), sodass z. B. `123xjpg` nicht mehr in den Löschauftrag gelangt.
- **Pagination über 100 Einträge:** Neue Hilfsfunktion `listeTeamfotoDateien()` listet den Nutzerordner seitenweise in 100er-Schritten (`offset`, max. 50 Seiten, Duplikat-Schutz) bis Position > 100.
- **Unvollständige Liste / `list()`-Fehler:** Meldet `bucket.list()` einen Fehler oder erreicht das 50-Seiten-Limit ohne Ende der Liste, meldet `listeTeamfotoDateien()` `fehler: true` und `entferneProfilfoto()` bricht ab, statt Altbestände still im Storage zu belassen.
- **Wiederholungsversuch bei bereits entfernten Dateien:** Ist der Ordner laut `list()` bereits leer von Profil-/Zeitstempelfotos (z. B. nach erfolgreichem Storage-Remove mit anschließend fehlgeschlagenem `profiles.update`), gelingt der Wiederholungsversuch sauber. Stille HTTP-200-Fehlschläge bei noch vorhandener Datei blockieren unverändert.
- **UUID-Schutz:** `entferneProfilfoto()` weist ungültige `uid`-Werte (z. B. `../fremd`) vor jedem Storage-Zugriff ab.
- **Cache-Buster:** Einheitlich auf `?v=20261127pf2` in `dashboard.html`, `dashboard.js` (+0 Bytes), `module/mein-profil.js` und `module/mail-signatur-anbindung.js` nachgezogen.
- **Tests:** 6 neue Unit-Tests in `module/mein-profil.test.js` (alle 4 Randbefunde + 2 Härtungen).

### 2. Typecheck-Fehler (`5 → 0`)
- `api-backend/billing/kostentraeger/parser.js`: `@property {string | null} [dfu_email]` im JSDoc-Typ `KotrRecord` ergänzt (3 Fehler behoben).
- `module/abrechnung-empfaenger.js`: `profile?: any` im `@param`-Typ von `openDasGuideModalController` und `/** @type {Record<string, string>} */` für `DAS_DFU_EMAIL_FALLBACK` ergänzt (2 Fehler behoben).

### 3. §302-Backend-Testregressionen (`5 → 0`)
- `api-backend/billing/api/verordnung-entwurf-routes.test.js`: fehlenden `ladePraxisBundeslandVkg: async () => null`-Stub ergänzt (2 Fehler behoben).
- `api-backend/billing/pdf/begleitzettel.template.js`: `renderUmschlagListe()` nutzt `<section class="blatt umschlag-uebersicht">` statt `<section class="blatt">`; CSS `.blatt + .blatt` behält den Seitenumbruch, und `T12`/`T12b`/`T12f` in `begleitzettel.test.js` laufen zusammen mit `f6-f8-f11-nacharbeiten.test.js` grün (`16/16`).

### 4. SEO-Meta-Kürzungen & Gegenprüfung alter Audit-Reste
- `<title>` (≤ 60 Zeichen) und `<meta name="description">` (≤ 158 Zeichen) gekürzt in `index.html`, `praxissoftware-physiotherapie.html`, `praxissoftware-ergotherapie.html`, `pvs-heilmittelerbringer.html` und `demo-booking.html`. Alle 11 Haupt-HTML-Seiten liegen im Zielbereich.
- **Bereits aktuell (kein Eingriff nötig):** `praxis.html` (kein EU-Cloud-/„kein Server“-Widerspruch mehr), Fachbereichs-Karten auf `index.html` (bereits verlinkt), Chatbot-Wissen (kein „KI-Assistent in Kürze“ mehr), `tools/kostentraeger-kutu-seed.test.js` (`8/8` grün).

## Lokale Nachweise (gemessen)
- `npm run typecheck`: **0 Fehler**
- `npm run test:frontend`: **3.197 / 3.197 PASS**
- `npm run test:backend`: **2.308 / 2.308 PASS** (`0` Fehler; 3 bekannte `# TODO`, 5 skipped)
- `npm run test:merkez`: **109 / 109 PASS**
- `npm run probe` (Playwright): **22 / 22 PASS**
- Alle 11 Repo-Gates (`check-onprem`, `check-select-spalten`, `check-tabellen-register`, `check-security-definer-grants`, `check-dashboard-size`, `check-namen`, `funktionskarte --check`, `check-secrets`, `check-syntax`, `check-anon-grants`, `check-tanimsiz`): **11 / 11 grün**

## Offen / bewusst nicht angefasst
- `agb.html`: verbindlicher Rechtstext — wartet auf finalen `legal-de`-Text / Freigabe (Kemal).
- `GET /api/attendance/report`: kein Code-Bug gefunden (`503`/`AUTH_UNAVAILABLE` entsteht im Code nur bei temporärer Nichterreichbarkeit von Supabase Auth `/auth/v1/user`); angemeldete Live-Prüfung auf der betroffenen Installation bleibt offen.
- Vorbestehender Fehler in `tools/redesign-wachen.test.js` (`design/termin-picker-karte.css` ohne `[data-design="neu"]`-Scope aus paralleler 3-Spalten-Terminkarten-Arbeit) bewusst außerhalb dieses Scopes belassen.

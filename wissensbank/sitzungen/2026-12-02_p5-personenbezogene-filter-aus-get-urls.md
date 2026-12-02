---
titel: P5 — Personenbezogene Filter aus GET-URLs entfernt (Audit, Umsetzung & Regressionswächter)
typ: sitzung
angelegt: 2026-12-02
tags: [sitzung, datenschutz, sicherheit, p5, postgrest, api, frontend]
---

# P5 — Personenbezogene Filter aus GET-URLs entfernt

## Ausgangslage

Nach Behebung von Befund A1 (`c7675d65`, Migration `0139_termine_je_patient.sql`, `sentry-init.js` Query-Scrubbing) war **P5** („weitere personenbezogene Filter in URLs“) als Entscheidungspunkt offen. Nach Freigabe durch Melih am 02.12.2026 wurde das gesamte Frontend (`dashboard.js`, `module/`, `widget/`, `booking-request.js`, `onboarding.js`, `booking.js`) sowie die Express-/Vercel-Routen systematisch auditiert.

Alle **15 identifizierten Stellen** konnten vollständig im Code **ohne neue Live-DB-Migration** behoben werden (sofort lauffähig auf SaaS und On-Prem-Box).

## Umgesetzte Änderungen

### 1. Öffentliche / Onboarding-Endpunkte: GET-Query → POST-Body
- **`/api/patients/lookup`** ([api-backend/server.js](../../api-backend/server.js), [booking-request.js](../../booking-request.js), [booking-request.html](../../booking-request.html)):
  - Gemeinsamer `patientenLookupHandler` auf `POST /api/patients/lookup` (primär, liest `req.body`) mit demselben `patientLookupLimiter` und der literalen `patientenNameMuster`-Validierung; `GET /api/patients/lookup` bleibt vorerst als Übergangs-Alias für bereits geöffnete Browser-Tabs.
  - `booking-request.js` sendet `owner_id`, `nachname`, `geburtsdatum` und ggf. `vorname` nur noch als JSON-Body per `POST`.
  - [api-backend/booking/patienten-lookup-security.test.js](../../api-backend/booking/patienten-lookup-security.test.js) prüft jetzt primär `POST` inkl. Wildcard- & Typ-Schutz.
- **`/api/onboarding/check-email`** ([api/onboarding/check-email.js](../../api/onboarding/check-email.js), [onboarding.js](../../onboarding.js), [onboarding.html](../../onboarding.html)):
  - Akzeptiert `POST` mit JSON-Body `{ email }` (Übergangs-Fallback `GET` für gecachte Onboarding-Tabs); `onboarding.js` sendet keine `?email=...`-URL mehr.

### 2. Frontend-Module: Keine PII-Filter mehr in PostgREST-GET-URLs
- **[module/termin-patient-bezug.js](../../module/termin-patient-bezug.js):**
  - `findeLeadIdZuTermin()` lädt Mandanten-`leads` jetzt seitenfest (1.000er-Seiten, ohne PII-Filter).
  - Neu: `findeLeadIdNachEmail(sb, email, ownerId, { leads })` — vergleicht E-Mails Case-Insensitive im Speicher, eindeutig (`treffer.length === 1`), ohne `.ilike('email', ...)` in der GET-URL.
- **[module/fahrt-beenden.js](../../module/fahrt-beenden.js):** `leadIdFuerFahrt()` delegiert an `findeLeadIdZuTermin()` statt `.eq('phone', b.customer_phone)`.
- **[module/patient-dublette.js](../../module/patient-dublette.js):** `bestaetigePatientNeuanlage()` lädt über `bizScope` seitenfest nur nach `owner_id` statt `.or('geburtsdatum.eq...,metadata->>geburtsdatum.eq...')` in der URL.
- **[module/patient-termine.js](../../module/patient-termine.js):** `ladePatientTermine()` nutzt mit `lead.id` (ohne Stornos) die live vorhandene POST-RPC `termine_je_patient` (`0139`) + UUID-Detailabfrage (`id=in.(...)`); für Stornos / Fallback / Aufrufe ohne `lead.id` werden `lead_id` bzw. unzugeordnete Alttermine (`lead_id IS NULL`) ohne Telefon/Name in der URL geladen und lokal abgeglichen (geteilte Telefonnummern greifen weiterhin nie fremde `lead_id`).
- **[module/rechnung-editor.js](../../module/rechnung-editor.js):** `terminAuswahlLaden()` lädt verknüpfte Termine über `id.in.(...)` / `lead_id.eq.<uuid>` und gleicht unzugeordnete Alttermine (`lead_id IS NULL`) lokal nach Name/Telefon/E-Mail ab statt eines kombinierten `.or(customer_name...,customer_phone...,customer_email...)`.
- **[module/podologie-abrechnung.js](../../module/podologie-abrechnung.js):** `podPatientBehandlungen()` filtert Alt-Verordnungen ohne `lead_id` über `.is('patient_id', null)` + lokalen `patient_name`-Abgleich statt `.eq('patient_name', ...)`.

### 3. `dashboard.js` (8 Stellen bereinigt, `-31` Zeilen auf `17.144` Zeilen)
- `calculateSessionInfo()` umgestellt auf `ladeTermineJePatient()` (POST-RPC `0139` via `leadId`) statt `customer_name`/`customer_phone`-GET-Filter.
- Termin-Seitenbereich (`openBkActionPanel`), Hausbesuch-Adresse (`renderBkActionFahrtState`), Fahrtabschluss (`saveFahrtEndHandler`) und Termin-Modal (`besondere_wuensche`/`geschlecht`) auf `findeLeadIdZuTermin(..., { leads: leadsCache })` + UUID-Lookup umgestellt.
- `loadPatientDetailMails()`: `email_logs` über `contact_id = leadId` + separate `contact_id IS NULL`-Abfrage mit lokalem `to_email`-Abgleich (kein `to_email.ilike.<email>` in der URL; Legacy-Backfill bleibt erhalten).
- Mail-Versand `contact_id`-Auflösung auf `findeLeadIdNachEmail()` umgestellt.
- Schnellerfassung-Dublettencheck lädt `leads` nach `owner_id` statt `.ilike('title', '<Vorname Nachname>')`.
- Alle Cache-Buster synchronisiert (`?v=20261202p5` bzw. `dashboard.js?v=20261202p5b` nach `807dd535`).

### 4. Geprüft & bewusst ausgenommen (keine Patienten-PII)
- `module/lead-suche.js` (`scraper_data`): reine B2B-Akquise-Suchbegriffe (öffentliche Firmen-/Ärzte-Suche, auf der On-Prem-Box vollständig entfernt).

### 5. Dauerhafter P5-Regressionswächter
- **[tools/p5-url-pii-guard.test.js](../../tools/p5-url-pii-guard.test.js)** (in `jsconfig.json`):
  - Prüft alle produktiven Frontend-JS-Dateien statisch auf `0` PostgREST-GET-Filter mit PII-Spalten (`customer_phone*`, `customer_name`, `customer_email`, `phone*`, `first_name`, `last_name`, `geburtsdatum`, `to_email`, `patient_name`, `versichertennummer`, `email`, `.ilike('title', ...)`).
  - Prüft `booking-request.js` & `onboarding.js` auf `POST` ohne Query-String.
  - Unit-Testet den `POST`-Handler von `api/onboarding/check-email.js` (`200`/`400`/`405`).

## Lokale Verifikation

- `npm run typecheck`: **0 Fehler**
- `npm test`: **6.641 bestanden, 0 fehlgeschlagen** (`test:frontend` `3.373/3.373`, `test:backend` `2.407` pass / `5` skipped / `3` TODOs, `test:tools` `731` pass / `1` skipped, `test:merkez` `130/130`)
- Gates: `node tools/check-select-spalten.mjs`, `sh tools/check-onprem.sh`, `node tools/funktionskarte.mjs --check` (`6.331` Funktionen / `796` Dateien) alle grün
- Browser-Probes gegen `node dev_server.cjs`: `modul-probe.mjs` (`93/93`), `v702-akte.mjs` (`ok`), `widget-probe.mjs` (`55/55`)
- **Offen / nicht geprüft:** Push & Live-Prüfung auf `app.praxura.de` / `n8n.infinitymade.de` (wartet auf Push-GO).

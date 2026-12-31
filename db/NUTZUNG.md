# Tabellen-Nutzung — wer liest, wer schreibt

> ÜRETİLEN DOSYA — elle düzenleme. `node tools/tabellenkarte.mjs`
> NİYE açıldıkları: `db/REGISTER.md` · YAPILARI: `db/SCHEMA.sql`

**Erzeugt:** 2026-12-31 · 123 Tabellen · Quelle: db/SCHEMA.sql (Stand 2026-12-29), funktionen/INDEX.json (erzeugt 2026-12-31)

## Kayıt durumu

- Register kaydı olan: **123/123**

## Kodda hiç çağrılmayan tablolar

`.from()` ile hiçbir dosyadan erişilmiyor. **Ölü demek değildir** — trigger, RPC,
view veya backend raw SQL üzerinden beslenebilir. `SQL-Treffer` sütunu SCHEMA-RLS.sql
içindeki geçiş sayısıdır: 0 ise gerçekten şüphelidir.

| Tabelle | SQL-Treffer | Register-Status |
|---|---|---|
| `abrechnung_artefakt_freeze` | 21 | aktiv |
| `accommodations` | 40 | fremd |
| `anamnese_beschwerden` | 60 | aktiv |
| `applications` | 42 | fremd |
| `dta_schluessel` | 42 | Referenz, im Code ungenutzt |
| `einheiten_korrekturen` | 48 | aktiv (Entwurf; SaaS-Anwendung nach Sammelfreigabe) |
| `heilmittel_catalog` | 38 | veraltet |
| `heilmittel_position` | 51 | veraltet |
| `heilmittel_tarif` | 43 | **veraltet** (13.09.2026, O-96 — siehe `onprem/REGISTER.md`) |
| `icd_sector_ranges` | 39 | aktiv (Referenz) |
| `nummernkreise` | 39 | aktiv |
| `patient_notes_historie` | 30 | aktiv nach Anwendung |
| `physio_storage_legacy_allowlist` | 14 | geplant, leer. Wird erst gebraucht, wenn `abrechnungen_owner_read` für den ganzen Bucket durch `physio_storage_readable` ersetzt wird (separater, noch nicht freigegebener Schritt). |
| `praxura_migrations` | 21 | aktiv |
| `referral_drafts` | 52 | verdächtig |
| `scraper_data` | 43 | aktiv (Randmodul) |
| `spatial_ref_sys` | 46 | System |
| `trip_history` | 39 | fremd |
| `trip_plans` | 39 | fremd |
| `user_credits` | 43 | fremd |
| `zaa_import` | 16 | geplant — Schema fertig und getestet, Backendpfad hinter Flag (Standard aus). |
| `zuzahlung_befreiung_historie` | 30 | aktiv |

## DSGVO-Abdeckung (`api-backend/dsgvo/klassifikation.js`)

Auskunft (Art. 15): **90** · Löschung (Art. 17): **41** · anonymisiert statt gelöscht: **2**

⚠️ Personenbezug (FK auf `leads`/`profiles`/`auth.users`) aber **nicht** in der Auskunftsliste:

`accommodations`, `admin_users`, `applications`, `datenaustausch_zaehler`, `employee_scope_overrides`, `kiosk_pins`, `trip_history`, `trip_plans`, `user_credits`

Prüfen, nicht blind nachtragen: manche davon sind Konfigurations- oder
Referenztabellen ohne Personendaten. Die Entscheidung gehört ins Register.

## En çok yazılan tablolar

| Tabelle | Schreiber | Leser | Dateien | Module |
|---|---|---|---|---|
| `profiles` | 38 | 97 | 98 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `prescriptions` | 26 | 88 | 80 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `bookings` | 23 | 88 | 68 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `leads` | 13 | 78 | 56 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `prescription_sessions` | 10 | 32 | 32 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `services` | 9 | 22 | 20 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `businesses` | 7 | 29 | 31 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `data_access_log` | 6 | 4 | 9 | — |
| `document_vorlagen` | 6 | 5 | 5 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `praxis_aufgaben` | 6 | 3 | 2 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `abrechnung` | 5 | 11 | 11 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `employee_business_assignments` | 5 | 15 | 15 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `employee_services` | 5 | 5 | 10 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `messreihen` | 5 | 4 | 3 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `time_offs` | 5 | 12 | 11 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `box_lizenz_status` | 4 | 4 | 5 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `mitarbeiter_anstellung` | 4 | 2 | 4 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `patient_consents` | 4 | 4 | 5 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `patient_dokumente` | 4 | 2 | 4 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `prescription_documents` | 4 | 2 | 6 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `aerzte` | 3 | 7 | 9 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `breaks` | 3 | 5 | 5 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `employee_standort_plan` | 3 | 5 | 6 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `invoices` | 3 | 16 | 17 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |
| `podologie_behandlungen` | 3 | 26 | 23 | abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste |

## Alle Tabellen

### `abrechnung`

51 Spalten · Status: aktiv
Warum: Der Abrechnungslauf als Ganzes: eine Sammelrechnung an einen Kostenträger, mit DTA-Datei, Signaturzustand, Upload- und Zahlungsdatum. Ohne diesen Kopfsatz gäbe es keinen Bezugspunkt für Absetzungen.

**Schreibt (5):** `aktualisiereArtefaktVersion()` [update] — api-backend/billing/api/artefakt-version.js:150 · `createZuzahlungsforderungRouter()` [insert/update] — api-backend/billing/api/zuzahlungsforderung.routes.js:118 · `downloadAbrechnungFile()` [update] — module/abrechnung-detail.js:936 · `mountBegleitzettelNeuRoutes()` [update] — api-backend/billing/api/begleitzettel-neu.routes.js:62 · `verworfeneNummerFesthalten()` [insert] — api-backend/billing/api/verworfen.js:127

**Liest (11):** `csvZelle()`, `handleEmpfaengerPruefung()`, `ladeAbrechnungVerlauf()`, `ladeHeader()`, `ladeKopfStand()`, `mandantUndAbrechnung()`, `openDasGuideModalController()`, `physioPublikationV1Create()`, `schreibeAbrechnungsdateienExport()`, `verarbeiteVerschluesselungsSchritt()`, `verwirfEntwurf()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/artefakt-export.js`, `api-backend/billing/api/artefakt-historie.js`, `api-backend/billing/api/artefakt-version.js`, `api-backend/billing/api/begleitzettel-neu.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/verworfen.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `module/abrechnung-detail.js`, `module/abrechnung-empfaenger.js`, `module/abrechnung-verlauf.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `abrechnung_artefakt_freeze`

2 Spalten · Status: aktiv
Warum: Marker, den der DSGVO-Löschlauf (`api-backend/dsgvo/loeschen.js`) zu Beginn setzt: ab dann entstehen für den Owner keine NEUEN Registry-Reservierungen mehr; bereits laufende Uploads dürfen abgeschlossen werden. Verhindert, dass während der Kontolöschung noch neue Dateien im Bucket `abrechnungen` entstehen.

### `abrechnung_artefakt_version`

21 Spalten · Status: aktiv. Schreiber im Code: Signed-/Encrypted-Upload (reserve → upload → publish, 05.10.2026) und Nachregistrierung der Erzeugungsdateien (`artefakt_registriere_veroeffentlicht`, 0063). Bestand: am 05.10.2026 per Backfill 30 Zeilen (12 DTA, 9 Auftragsdateien, 9 Begleitzettel) als `legacy` aufgenommen (Hash nur, wo der Header einen kennt). Unbekannte historische Bucketobjekte bleiben im Löschlauf konservativ erhalten.
Warum: Registry aller Dateien im Bucket `abrechnungen` (DTA, Auftragsdatei, Begleitzettel, Signatur, verschlüsselte Datei): unveränderlicher Pfad/Owner/Abrechnung/SHA-256/Art/Rolle und Lebenszyklus reserved → published → retire_pending → retired. Schützt Dateien vor Löschung durch Orphan-Bereinigung und DSGVO-Löschlauf; ersetzt NICHT die Rechnungs-Zustandsmaschine (Header-CAS bleibt in `abrechnung`).

**Liest (7):** `csvZelle()`, `entferneUnsignierteDta()`, `kontoLoeschenIntern()`, `ladeArtefaktVersion()`, `listeArtefaktVersionen()`, `schreibeAbrechnungsdateienExport()`, `wiederholeAusmusterung()`

**Dateien:** `api-backend/billing/api/artefakt-ausmustern.js`, `api-backend/billing/api/artefakt-export.js`, `api-backend/billing/api/artefakt-historie.js`, `api-backend/dsgvo/loeschen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `abrechnung_uebermittlung`

25 Spalten · Status: aktiv, aber **noch nicht angeschlossen** — ✅ Migration am 20.09.2026 live angewandt (MCP); der Versandweg selbst entsteht erst in Faz 2, die Tabelle ist deshalb leer. Die Tabelle und ihre Schreibfunktion existieren vorab, damit niemand die Dokumentation später rückwirkend erfinden muss.
Warum: Anlage 1 TP5 Kap. 3(2) schreibt vor: *„Über den Datenaustausch ist eine Dokumentation zu führen … mindestens **2 Jahre** aufzubewahren … **alle Schritte von der Initiierung bis ggf. zur Quittierung**."* Anhang 1 § 4.5(2) zählt zehn Mindestfelder auf (physikalischer Dateiname, Erstellungsdatum, lfd. Nr., Kommunikationspartner, Beginn/Ende, Dateigröße, Verarbeitungshinweise, Senden/Empfangen, Verarbeitungskennzeichen, Fehlerstatus). **Diese Dokumentation lässt sich nicht nachträglich erzeugen** — deshalb entsteht die Tabelle, bevor der Versandschritt gebaut wird, und nicht danach.

**Schreibt (1):** `uebermittlungProtokollieren()` [insert] — api-backend/billing/api/uebermittlung.js:79

**Dateien:** `api-backend/billing/api/uebermittlung.js`

### `abrechnung_zahlung`

12 Spalten · Status: aktiv
Warum: Geldeingang je Sammelabrechnung, tranchenweise. Bis dahin gab es `abrechnung.paid_at`

**Liest (1):** `createDatevRouter()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/datev.routes.js`

### `abrechnung_zeile`

27 Spalten · Status: aktiv
Warum: Was in EINER Datei tatsächlich an die Kasse ging — eingefroren. Vorher wurde die

**Schreibt (2):** `createZuzahlungsforderungRouter()` [insert] — api-backend/billing/api/zuzahlungsforderung.routes.js:118 · `markiereNachgereicht()` [update] — api-backend/billing/utils/absetzung-sperre.js:275

**Liest (6):** `bereichFuerAbrechnung()`, `ladeBelege()`, `ladeOffenePosten()`, `ladeVorrangquellen()`, `loadPodologieBilling()`, `mountBegleitzettelNeuRoutes()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/begleitzettel-neu.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/billing/utils/absetzung-sperre.js`, `api-backend/billing/zuzahlung/verordnung-soll.js`, `module/podologie-abrechnung.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `accommodations`

7 Spalten · Status: fremd
Warum: Fremdprojekt (Unterkünfte). Nie Teil von Praxura.

### `admin_users`

3 Spalten · Status: aktiv
Warum: Trennt das interne Admin-Panel (`admin.praxura.de`) von den Kundenrollen. Ein Kunde soll nie durch Setzen eines Feldes in `profiles` Admin werden können.

**Liest (5):** `init()`, `isAdmin()`, `isAdmin()`, `isAdminUser()`, `neuerBkKanal()`

**Dateien:** `admin-login.js`, `admin.js`, `api/_lib/auth.js`, `dashboard.js`, `login.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `aerzte`

17 Spalten · Status: aktiv
Warum: Arztregister je Inhaber. Wird beim Erfassen einer Verordnung automatisch befüllt: LANR-Treffer reichert den vorhandenen Datensatz an, sonst wird neu angelegt. Grundlage der Auswertung „welcher Arzt überweist wie viel".

**Schreibt (3):** `deleteAerzte()` [delete] — dashboard.js:11740 · `editAerzte()` [update] — dashboard.js:11748 · `resolveOrCreateArzt()` [insert/update] — api-backend/lib/arzt-registry.js:84

**Liest (7):** `downloadDmrzForInvoice()`, `erstelleRezeptPatientenkopf()`, `ladeErgoSnapshot()`, `ladeSnapshot()`, `load()`, `loadAerzte()`, `oeffneBerichtDialog()`

**Dateien:** `api-backend/lib/arzt-registry.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/lib/therapiebericht.js`, `api-backend/server.js`, `dashboard.js`, `module/loeschen-geprueft.js`, `module/rechnung-dmrz.js`, `module/rezept-patientenkopf.js`, `module/therapiebericht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `ai_audit_log`

17 Spalten · Status: aktiv
Warum: Protokoll jedes KI-Aufrufs (Rezept-OCR, Entwürfe, Diktat-Transkription): Modell, Kosten, Ergebnis. Nachweis gegenüber dem EU AI Act und Kostenkontrolle.

**Schreibt (1):** `logCall()` [insert] — api-backend/ai/audit.js:113

**Liest (6):** `createAiRouter()`, `fetchAuditLogsForMonth()`, `fetchMonthPages()`, `makeUsageAggregateSupplier()`, `runPageQuery()`, `runQuery()`

**Dateien:** `api-backend/ai/audit.js`, `api-backend/ai/router.js`, `api-backend/routes/cockpit.js`, `api/admin/data.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `anamnese`

37 Spalten · Status: aktiv
Warum: Erstaufnahme und Vorgeschichte. Eigene Tabelle, weil sie nicht bei jedem Termin neu geschrieben wird. (Bis 30.09.2026 stand hier „weil sie versioniert entsteht" — das war falsch: es gab eine Zeile je Patient, die per UPDATE überschrieben wurde. Versioniert ist sie erst seit `0047`.)

**Schreibt (2):** `markiereGeprueft()` [update] — module/anamnese-daten.js:89 · `speichereNeu()` [insert] — module/anamnese-daten.js:70

**Liest (7):** `hatAnamnese()`, `ladeBeschwerden()`, `ladeFassung()`, `ladeFuerTerminkarte()`, `ladeVerlauf()`, `ladeVersionen()`, `q()`

**Dateien:** `module/anamnese-beschwerden.js`, `module/anamnese-daten.js`, `module/anamnese-verlauf.js`, `module/podo-tag-zusatz.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `anamnese_beschwerden`

16 Spalten · Status: aktiv
Warum: Physio-Beschwerden (z. B. Knie links, Schulter rechts) einzeln mit eigenen Daten speichern. Eigene Tabelle, weil der verworfene Weg (Liste in `anamnese.felder`) bei jeder Beschwerde die ganze Anamnese kopierte; in der Simulation verschwand so bei gleichzeitigem Speichern eine neue Allergie aus dem gültigen Stand. `anamnese` wird für eine Beschwerde nicht geschrieben.

### `anfrage_pow_verbrauch`

2 Spalten · Status: aktiv
Warum: Die öffentliche Terminanfrage (Buchungsseite, Widget) verlangt eine gelöste Rechenaufgabe gegen Anfrage-Fluten (Ops #394, S-06). Jede Lösung zählt nur einmal — das muss über alle Node-Prozesse gelten, die Box hat kein Redis.

**Schreibt (1):** `verbraucheLoesung()` [delete/insert] — api-backend/lib/anfrage-pow.js:113

**Dateien:** `api-backend/lib/anfrage-pow.js`

### `applications`

6 Spalten · Status: fremd
Warum: Fremdprojekt (Bewerbungen). Nie Teil von Praxura.

### `attendance`

13 Spalten · Status: aktiv
Warum: Kommen/Gehen der Mitarbeiter (Arbeitszeiterfassung), getrennt von der Sollarbeitszeit in `working_hours`.

**Schreibt (1):** `schliesse()` [update] — api-backend/server.js:4302

**Liest (7):** `fetchHistory()`, `finde()`, `laden()`, `name()`, `nochNieEingestempelt()`, `zeigeAnwesenheit()`, `zeigeAnwesenheitsVerlauf()`

**Dateien:** `api-backend/server.js`, `attendance.js`, `module/erst-checkin.js`, `module/team-anwesenheit.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `aufbewahrung_sperre`

8 Spalten · Status: aktiv (Tabelle live; der Schreiber steht in `api-backend/dsgvo/loeschen.js`, Schritt 3. Live 11.10.2026: 0 Zeilen — es lief noch keine Kontolöschung)
Warum: Sperrvermerk für die DSGVO-Löschung. Bei Kontolöschung (Fall B, SaaS) und später beim Löschantrag eines Patienten (Fall A) darf aufbewahrungspflichtiges Material nicht gelöscht werden (Art. 17 Abs. 3 lit. b DSGVO; § 630f Abs. 3 BGB, § 147 AO, § 14b UStG) — es wird **gesperrt** statt gelöscht. Die Tabelle hält fest, **was** gesperrt ist (Kategorie), **für wen** (ganzes Konto oder ein Patient), **seit wann, bis wann frühestens und warum** (Fundstelle). Ohne sie gäbe es keinen Nachweis der Einschränkung, keinen Antworttext „gesperrt bis …“ und später keinen engen Purge-Weg („DELETE nur wenn `gesperrt_bis` < heute“). Eigene Tabelle statt Spalten an `profiles`/`leads`, weil jede Kategorie eine eigene Frist hat (8 J. Belege, 10 J. Behandlung/Grundaufzeichnungen, 6 J. Geschäftsbriefe) und Fall A Patienten-Granularität braucht.

**Schreibt (1):** `kontoLoeschenIntern()` [upsert] — api-backend/dsgvo/loeschen.js:116

**Liest (1):** `exportErstellen()`

**Dateien:** `api-backend/dsgvo/export.js`, `api-backend/dsgvo/loeschen.js`

### `ausfallrechnungen`

18 Spalten · Status: aktiv
Warum: Ausfallhonorar bei No-Show oder kurzfristiger Absage. Rechtlich **Schadensersatz**, damit umsatzsteuerfrei und keine GKV-Leistung — deshalb keine Zeile in `invoices`.

**Liest (2):** `ladeOffenePosten()`, `ladeStornoVorschau()`

**Dateien:** `api-backend/billing/api/ausfall.routes.js`, `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/booking/cancel-request.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `b2b_contacts`

16 Spalten · Status: aktiv (Randmodul)
Warum: B2B-Akquise: Ärzte und Partner anschreiben, um Zuweisungen zu bekommen. Aus der Zeit, als Praxura noch selbst Kunden für die Praxis gewinnen wollte.

**Schreibt (1):** `renderB2B()` [delete] — dashboard.js:9337

**Liest (1):** `loadB2B()`

**Dateien:** `dashboard.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `behandlungsnotizen`

18 Spalten · Status: aktiv
Warum: Behandlungsdokumentation als eine Zeitleiste je Patient (Physio, Ergo, Logo; § 630f BGB). Vorher gab es je Einheit eine freie Notiz ohne Verfasser (`prescription_sessions.notes`) und je Patient einen Sammeltext (`patient_notes`); „mehrere Einträge je Termin, von wem, wozu“ passte in keine der beiden. Kategorie (`behandlung`, `befund`, `ziel`, `eigenuebung`, `besonderheit`, `absprache`) und „wichtig“ sind getrennt.

**Schreibt (2):** `speichereEintrag()` [insert] — module/behandlungsdoku-daten.js:310 · `stornoAbfrage()` [update] — module/behandlungsdoku-daten.js:329

**Liest (7):** `dokuTabelleDa()`, `frag()`, `ladeDoku()`, `ladeOffeneDoku()`, `ladeVerlauf()`, `nimmAbschlussZurueck()`, `offen()`

**Dateien:** `module/behandlungsdoku-daten.js`, `module/patientenkarte.js`, `module/sitzung-zuruecknehmen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `belegliste`

15 Spalten · Status: aktiv
Warum: GoBD-Belegjournal: jeder Geldvorgang lückenlos und unveränderlich.

**Liest (8):** `createDatevRouter()`, `createZuzahlungsforderungRouter()`, `ladeErhaltenenBetrag()`, `ladeGeldDaten()`, `ladeOffenePosten()`, `loadPatientDetailRezepte()`, `saldoFuerRezept()`, `storniereZuzahlung()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/belegliste.routes.test.js`, `api-backend/billing/api/datev.routes.js`, `api-backend/billing/api/ergo-hausbesuch.test.js`, `api-backend/billing/api/ergo-pausen-e8a.test.js`, `api-backend/billing/api/ergo-sperren-wege.test.js`, `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/zuzahlung.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/billing/utils/extern-betrieb.test.js`, `api-backend/billing/zuzahlung/quittung-betrag.js`, `api-backend/lib/paket302.test.js`, `dashboard.js`, `module/rezeptinfo-geld.js`, `tools/browser-probe/offene-posten-probe.mjs`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `betriebsart_empfaenger`

7 Spalten · Status: aktiv — ✅ **am 20.09.2026 live angewandt** (MCP). Die Tabelle ist leer, und das ist der Normalzustand: eine Zeile entsteht erst, wenn für eine bestimmte Datenannahmestelle vom Vorgabewert abgewichen wird.
Warum: §302-Abrechnung: Erprobung und Zulassung zum Echtverfahren laufen nach Spezifikation (Anlage 1 TP5 V21 Kap. 2 (1)(2), Kap. 3 (1) + Kap. 8, Anhang 2 zur Anlage 1 Kap. 9 § 1/§ 5/§ 6) **zwischen Absender und Empfänger**. Ein praxisweites Einzel-Flag ist in beide Richtungen still falsch: zu früh `echt` schickt eine Echtdatei an eine Datenannahmestelle ohne Zulassung; zu spät `echt` schickt eine Testdatei an eine Datenannahmestelle mit Zulassung („löst keine Zahlungen aus" — das Geld bleibt einfach aus, es kommt keine Fehlermeldung). `gkv-302` hat deshalb am 20.09.2026 entschieden, dass die Betriebsart je Paar (Praxis-Inhaber × Datenannahmestelle) gilt. Migration 0028 (`terapeut_zertifikat.betriebsart`) bleibt als Vorgabewert erhalten, diese Tabelle ist die Ausnahme je Empfänger.

**Schreibt (2):** `_speichereAusnahme()` [upsert] — module/abrechnung-einstellungen.js:866 · `wireAbrechnungSettings()` [delete] — module/abrechnung-einstellungen.js:302

**Liest (2):** `_renderAusnahmenBlock()`, `ladeBetriebsart()`

**Dateien:** `api-backend/billing/api/betriebsart.js`, `module/abrechnung-einstellungen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `booking_leistungen`

7 Spalten · Status: aktiv
Warum: Ein Termin trägt in der Podologie fast immer mehr als eine Leistung — „Podologische Behandlung + Eingangsbefundung" ist der Normalfall, nicht die Ausnahme (Beta-1, 31.08.2026: „wenn man es nicht vollstopfen will, kann man auch einfach nur [ein] Pluszeichen drücken … und die Anzahl"). `bookings.service_id` konnte genau eine halten; der Kalenderblock war deshalb systematisch zu kurz und die zweite Leistung fiel aus der Abrechnung.

**Schreibt (1):** `speichereLeistungen()` [delete/upsert] — module/termin-leistungen.js:491

**Liest (3):** `gelernteDauer()`, `ladeZeilen()`, `oeffneFolgetermin()`

**Dateien:** `module/termin-dauer.js`, `module/termin-folge.js`, `module/termin-leistungen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `booking_requests`

39 Spalten · Status: aktiv
Warum: Termin-**Anfrage** statt Sofortbuchung: der Patient bittet um einen Termin, der Inhaber bestätigt oder lehnt ab. Ein bestätigter Antrag wird zu einem `bookings`-Eintrag.

**Liest (4):** `anfragenMitBehandlung()`, `ladeUeberblickAnsicht()`, `scope()`, `unbekannt()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/server.js`, `module/ueberblick-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `booking_status_korrekturen`

9 Spalten · Status: aktiv
Warum: Beta-2 (05.09.2026, Ops #270): der Status eines vergangenen Termins (v.a. `no_show`) muss nachträglich korrigierbar sein — z.B. wenn der Patient doch noch behandelt wurde und nachträglich unterschreibt. Freie Korrektur ist erlaubt, aber niemals stillschweigend: diese Tabelle hält je Änderung fest, wer wann von welchem zu welchem Status gewechselt hat und warum. Gleicher Grund wie bei `zuzahlung_korrekturen` — eine Spalte an `bookings` hätte bei der zweiten Korrektur die erste Begründung überschrieben.

**Schreibt (1):** `korrigiereNoShow()` [insert] — module/booking-status-korrektur.js:97

**Liest (1):** `ladeStornoVorschau()`

**Dateien:** `api-backend/booking/cancel-request.js`, `module/booking-status-korrektur.js`

### `bookings`

40 Spalten · Status: aktiv
Warum: Der Termin selbst. Alles andere im Kalender hängt daran.

**Schreibt (23):** `akteNachAnnahme()` [update] — api-backend/booking/lead-aus-anfrage.js:126 · `bindeTermin()` [update] — module/verordnung-termine.js:196 · `createBookingsFromRequestFactory()` [insert] — api-backend/booking/from-request.js:28 · `entferneBreite()` [insert] — module/warteliste-einbuchen.js:204 · `entfernen()` [delete] — module/kalender-blocker.js:427 · `handleSessionDrop()` [insert] — dashboard.js:2824 · `handleTerminStarten()` [update] — dashboard.js:3258 · `initBkGroupPatientAutocomplete()` [insert] — dashboard.js:3725 · `insertBooking()` [insert] — api-backend/booking/from-request.js:107 · `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `korrigiereNoShow()` [update] — module/booking-status-korrektur.js:97 · `loadGroupParticipants()` [update] — dashboard.js:3614 · `loeseTermin()` [update] — module/verordnung-termine.js:232 · `markArrivedHandler()` [update] — dashboard.js:3124 · `montiereKalenderBlocker()` [delete/insert/update] — module/kalender-blocker.js:271 · `oeffneAbwesenheitAssistent()` [update] — module/abwesenheit-termine.js:329 · `oeffneWartelisteEinbuchen()` [insert] — module/warteliste-einbuchen.js:153 · `openBookingActionModal()` [update] — dashboard.js:2354 · `render()` [update] — module/abwesenheit-termine.js:425 · `saveFahrtEndHandler()` [update] — dashboard.js:3168 · `saveFahrtStartHandler()` [update] — dashboard.js:3046 · `speichern()` [insert/update] — module/kalender-blocker.js:393 · `uebernimmSlot()` [insert] — module/warteliste-nachruecker.js:295

**Liest (88):** `_terminBearbeiten()`, `abwesenheitFreigeben()`, `anfragenMitBehandlung()`, `ausgefalleneEinheiten()`, `bearbeiten()`, `bindeAnTerminNachAnlage()`, `bindeBlankoAnTermin()`, `bindeSitzungenAnTermin()`, `clientFuerToken()`, `fahrtBeendenKlick()`, `frag()`, `fragFolgetermin()`, `gelernteDauer()`, `getAvailableSlots()`, `heuteAktualisieren()`, `holeDaten()`, `horizonDays()`, `inArbeitszeit()`, `ladeAbrechnungAuswahl()`, `ladeAnrufliste()` … +68

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/ausfall.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/warteliste.routes.js`, `api-backend/billing/statistik/therapeuten.js`, `api-backend/booking/cancel-request.js`, `api-backend/booking/from-request.js`, `api-backend/booking/lead-aus-anfrage.js`, `api-backend/booking/termin-planung.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/lib/terminerinnerung-job.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/sondertag-mitteilung.js`, `api-backend/server.js`, `api/admin/data.js`, `dashboard.js`, `module/abrechnung-auswahl.js`, `module/abrechnungsstatus.js`, `module/abwesenheit-termine.js`, `module/abwesenheit.js`, `module/behandlungsbestaetigung.js`, `module/behandlungsdoku-daten.js`, `module/booking-status-korrektur.js`, `module/ergo-gruppe-abschluss.js`, `module/feiertage-knopf.js`, `module/frequenz-pruefung.test.js`, `module/fussbefund.js`, `module/kalender-blocker.js`, `module/kalender-monat.js`, `module/kalender-status.js`, `module/kalender-woche.js`, `module/mitarbeiter-tagesplan.js`, `module/naechste-termine.js`, `module/patient-stammdaten.js`, `module/patient-termine.js`, `module/patientenkarte.js`, `module/planung-bruecke.js`, `module/podo-tag-zusatz.js`, `module/podologie-abrechnung.js`, `module/raum-auswahl.js`, `module/raum-tagesansicht.js`, `module/rechnung-editor.js`, `module/rechnung-editor.test.js`, `module/rechnung-verordnung.js`, `module/signal.js`, `module/sitzung-bindung.js`, `module/sondertag.js`, `module/standort-plan.js`, `module/tagesplan-druck.js`, `module/tageszentrale-ansicht.js`, `module/termin-aktionen.js`, `module/termin-dauer.js`, `module/termin-folge.js`, `module/termin-heute.js`, `module/termin-laden.js`, `module/termin-leistungen.js`, `module/termin-nicht-erschienen.js`, `module/termin-patient-bezug.js`, `module/termin-verordnung.js`, `module/ueberblick-ansicht.js`, `module/verordnung-anlegen.js`, `module/verordnung-detail.js`, `module/verordnung-einheiten.js`, `module/verordnung-termine.js`, `module/verordnung-uebersicht.js`, `module/warteliste-einbuchen.js`, `module/warteliste-nachruecker.js`, `tools/browser-probe/ergo-blanko-behandlung-probe.mjs`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `box_lizenz_status`

11 Spalten · ⛔ kein Register-Eintrag

**Schreibt (4):** `erzeugeLizenzDienst()` [upsert] — api-backend/merkez-istemci/lizenz.js:254 · `inDbSchreiben()` [upsert] — api-backend/merkez-istemci/lizenz.js:317 · `vorlaeufigSichern()` [upsert] — api-backend/merkez-istemci/lizenz.js:342 · `zaehlerAbgleichen()` [update] — api-backend/merkez-istemci/lizenz-zaehler.js:54

**Liest (4):** `bekannteNr()`, `createEntitlementsRouter()`, `createKutuNurLesenGate()`, `modus()`

**Dateien:** `api-backend/lib/nur-lesen.js`, `api-backend/merkez-istemci/lizenz-zaehler.js`, `api-backend/merkez-istemci/lizenz.js`, `api-backend/routes/entitlements.js`, `api-backend/routes/mitarbeiter-zugang.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `breaks`

7 Spalten · Status: aktiv
Warum: Pausen sind keine Arbeitszeit und keine Abwesenheit — sie wiederholen sich täglich und müssen Slots blockieren.

**Schreibt (3):** `loadEmpHours()` [delete/insert] — dashboard.js:9057 · `neuePause()` [insert] — module/verfuegbarkeit-ansicht.js:179 · `verdrahten()` [delete] — module/verfuegbarkeit-ansicht.js:222

**Liest (5):** `horizonDays()`, `ladeVerfuegbarkeit()`, `ladeWoche()`, `planungLaden()`, `scope()`

**Dateien:** `api-backend/booking/termin-planung.js`, `api-backend/server.js`, `dashboard.js`, `module/kalender-verfuegbarkeit.js`, `module/verfuegbarkeit-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `businesses`

28 Spalten · Status: aktiv
Warum: Zweiter Standort und aufwärts. Ohne Standortbegriff ließen sich Öffnungszeiten, Team und Leistungen nicht trennen, sobald eine Praxis mehr als eine Adresse hat.

**Schreibt (7):** `bindBusiness()` [insert/update] — onboarding.js:436 · `createCockpitSalesRouter()` [insert] — api-backend/routes/cockpit-sales.js:355 · `deleteBusiness()` [delete] — dashboard.js:12461 · `kontoLoeschenIntern()` [update] — api-backend/dsgvo/loeschen.js:116 · `legeStandardStandortAn()` [insert] — api-backend/setup/standard-standort.js:20 · `setzeOeffnungstag()` [update] — module/verfuegbarkeit-ansicht.js:207 · `wireBusinessModal()` [insert/update] — dashboard.js:12377

**Liest (29):** `aktiv()`, `bootBusinessSwitcher()`, `clientFuerToken()`, `createCockpitPraxenRouter()`, `createOffenePostenRouter()`, `erzeugeLizenzDienst()`, `fetchBusinesses()`, `fetchBusinessesMeta()`, `getAvailableSlots()`, `hausbesuchAnPraxis()`, `ladeAnfrageKontext()`, `ladeKennung()`, `ladeKontext()`, `ladeNutzung()`, `ladePraxisAngabenMitStandort()`, `ladeStandorte()`, `mandantLauf()`, `nur()`, `planungLaden()`, `praxenFuerPruefung()` … +9

**Dateien:** `api-backend/billing/api/ausfall.routes.js`, `api-backend/billing/api/offene-posten.routes.js`, `api-backend/billing/api/rechnung-zahlung-security.test.js`, `api-backend/billing/api/rechnung-zahlung.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/booking/termin-planung.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/lib/praxis-nutzung.js`, `api-backend/lib/terminerinnerung-job.js`, `api-backend/merkez-istemci/lizenz.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/cockpit-praxen.js`, `api-backend/routes/cockpit-sales.js`, `api-backend/routes/cockpit.js`, `api-backend/routes/mitarbeiter-zugang.js`, `api-backend/routes/support.js`, `api-backend/server.js`, `api-backend/setup/standard-standort.js`, `api/admin/data.js`, `api/stripe/webhook.js`, `attendance.js`, `booking.js`, `dashboard.js`, `module/anfrage-nachricht.js`, `module/datev-einstellungen.js`, `module/ergo-hausbesuch-praxis.js`, `module/public-owner.js`, `module/termin-rechtstexte.js`, `module/verfuegbarkeit-ansicht.js`, `module/warteliste-zusatzfelder.js`, `onboarding.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `calendar_integrations`

9 Spalten · Status: aktiv
Warum: Google-Kalender-Anbindung je Nutzer: Tokens, Kalender-ID, Synchronisationszustand.

**Schreibt (2):** `clientFuerToken()` [upsert] — api-backend/server.js:740 · `loadSettings()` [delete] — dashboard.js:9691

**Liest (2):** `getAvailableSlots()`, `openEmpDetail()`

**Dateien:** `api-backend/server.js`, `api/admin/data.js`, `dashboard.js`, `module/ki-dashboard-contract.test.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `chatbot_usage`

15 Spalten · Status: verdächtig
Warum: Token- und Kostenprotokoll des Website-Chatbots.

**Dateien:** `api/admin/data.js`

### `consent_log`

9 Spalten · Status: aktiv
Warum: Nachweis der Einwilligung des **Praxisinhabers** (AVV, AGB, Datenschutz, Cookies) — DSGVO/TTDSG. Ohne Protokoll ist die Zustimmung nicht belegbar.

**Dateien:** `api/onboarding/pending.js`

### `custom_days`

9 Spalten · Status: aktiv
Warum: Der Einzelfall, der vom Wochenraster abweicht — verkürzter Freitag, Sondertermin am Samstag.

**Schreibt (2):** `feiertageKnopf()` [upsert] — module/feiertage-knopf.js:39 · `saveSpecialDays()` [upsert] — dashboard.js:8191

**Liest (16):** `berechneTage()`, `entferneBreite()`, `entferneModalBreite()`, `formularHtml()`, `horizonDays()`, `initTerminModalPicker()`, `ladeLage()`, `ladeMonat()`, `ladeMonatsTage()`, `ladeMonatsTage()`, `ladeSondertage()`, `oeffneAnfrageBearbeiten()`, `oeffneWartelisteEinbuchen()`, `planungLaden()`, `renderHoursMiniCal()`, `scope()`

**Dateien:** `api-backend/booking/termin-planung.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/sondertag-mitteilung.js`, `api-backend/server.js`, `dashboard.js`, `module/anfrage-bearbeiten.js`, `module/feiertage-knopf.js`, `module/sondertag.js`, `module/termin-modal-picker.js`, `module/warteliste-einbuchen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `data_access_log`

15 Spalten · Status: aktiv
Warum: Zugriffsprotokoll nach DSGVO Art. 32 — wer hat wann welche Patientendaten angefasst. Aufbewahrung 12 Monate.

**Schreibt (6):** `createAusfallMeldenRouter()` [insert] — api-backend/routes/ausfall-melden.js:190 · `createCockpitPraxenRouter()` [insert] — api-backend/routes/cockpit-praxen.js:340 · `createVerordnungScanRouter()` [insert] — api-backend/routes/verordnung-scan.js:27 · `logAccess()` [insert] — api-backend/_lib/access-log.js:109 · `markiereErgebnis()` [update] — api-backend/routes/cockpit-praxen.js:309 · `schreibeProtokoll()` [insert] — api-backend/routes/cockpit-praxen.js:297

**Liest (4):** `createDsgvoRouter()`, `db()`, `exportErstellen()`, `noopMiddleware()`

**Dateien:** `api-backend/_lib/access-log.js`, `api-backend/dsgvo/export-mitarbeiter.test.js`, `api-backend/dsgvo/export.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/cockpit-praxen.js`, `api-backend/routes/dsgvo.js`, `api-backend/routes/verordnung-scan.js`, `api/admin/data.js`, `tools/ops-praxen-ansicht.test.js`

### `data_sharing_settings`

8 Spalten · Status: aktiv
Warum: Ein Inhaber mit mehreren Standorten muss je Datenkategorie entscheiden: gemeinsam oder getrennt. Fehlende Zeile = alles getrennt (bewusst als sichere Vorgabe).

**Schreibt (1):** `saveDataSharing()` [upsert] — dashboard.js:12265

**Liest (2):** `createBookingsFromRequestFactory()`, `loadDataSharing()`

**Dateien:** `api-backend/booking/from-request.js`, `dashboard.js`

### `datenaustausch_zaehler`

6 Spalten · Status: aktiv — ✅ **am 20.09.2026 live angewandt** (MCP, zusammen mit 0026–0034). Die Tabelle ist noch leer: die erste Zeile entsteht, sobald die erste Datei unter dem neuen Verfahren erzeugt wird. Ein rückwirkender Backfill aus dem Bestand wurde bewusst **nicht** gemacht — die Altzeilen tragen keinen `empfaenger_ik`, eine je Paar aufgebaute Folge wäre geraten, nicht gewusst. Wer den Zähler vor dem ersten Lauf setzen will, nimmt `datenaustausch_zaehler_vorstellen()`.
Warum: Die zwei dauerhaften Zähler des §302-Datenaustauschs. Bis zum 20.09.2026 rechneten alle drei Erzeugungsrouten `COUNT(*) + 1` über `abrechnung` — je `owner_id`, mit `created_at >= 1. Januar`. Daran war dreierlei falsch: die **Datenaustauschreferenz** (UNB 0020) läuft laut Anlage 1 TP5 V21 Kap. 5.4/7.2 je **Paar (Absender-IK, Empfänger-IK)** fort, nicht je Konto; ein Neustart ist nur beim Überlauf von 99999 erlaubt, nicht jedes Jahr; und ein `COUNT(*)` gibt eine gelöschte Nummer wieder her und kollidiert bei zwei gleichzeitigen Einreichungen. Belegter Schaden: die Reihenfolge im Korrekturverfahren bricht — eine Korrektur, die vor ihrer Erstrechnung verarbeitet wird, weist die Kasse ab (Kap. 7.2), und der Fehler ist von außen kaum zu erkennen. Rechtlich (`legal-de`, 20.09.2026) ist eine doppelte Einreichung eine **Fehlfunktion**, kein Anwenderfehler — über AGB § 9(2) haften wir dafür. Die **Transfernummer** ist ausdrücklich etwas anderes („keinen Bezug zur lfd. Nr. des Vorlaufsatzes", Anhang 1 § 4.3) und wurde bis dahin per Modulo aus genau dieser Nummer abgeleitet.

**Liest (1):** `sammleAbrechnungStand()`

**Dateien:** `api-backend/billing/api/abrechnung-stand.js`

### `demo_bookings`

11 Spalten · Status: aktiv
Warum: Demo-Termine von der Marketing-Seite. Die dürfen die echte Terminverwaltung nicht anfassen.

**Liest (1):** `createCockpitSalesRouter()`

**Dateien:** `api-backend/routes/cockpit-sales.js`, `api/demo-booking.js`

### `diagnosegruppen`

20 Spalten · Status: aktiv (Referenz)
Warum: Diagnosegruppen der Heilmittel-Richtlinie samt ICD-Regeln — die Brücke zwischen Diagnose und zulässigem Heilmittel.

**Schreibt (1):** `main()` [update] — api-backend/check_diagnosegruppen_icd.js:101

**Liest (3):** `loadDgIcdRules()`, `podRegelnLaden()`, `regelsatzLaden()`

**Dateien:** `api-backend/check_diagnosegruppen_icd.js`, `module/diagnosegruppen-regeln.js`, `module/verordnung-podo.js`, `module/verordnung-regelsatz-cache.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `document_vorlagen`

9 Spalten · Status: aktiv
Warum: Druckvorlagen je Inhaber (Rechnung, Mahnung, Bericht) als JSON. Sonst müsste jede Layoutänderung deployt werden.

**Schreibt (6):** `_enterAnsichtEditMode()` [update] — dashboard.js:10200 · `deleteVorlage()` [delete] — dashboard.js:10400 · `kopiere()` [insert] — module/vorlagen-ansicht.js:105 · `saveVorlage()` [insert/update] — dashboard.js:10370 · `seedDefaultVorlagen()` [insert] — dashboard.js:10408 · `seedeVorlagen()` [insert] — module/vorlagen-seed.js:40

**Liest (5):** `lade()`, `oeffneVorlagen()`, `openVorlagenEdit()`, `setzeStandard()`, `tabelle()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/ausfall.routes.js`, `dashboard.js`, `module/vorlagen-ansicht.js`, `module/vorlagen-seed.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `dta_schluessel`

10 Spalten · Status: Referenz, im Code ungenutzt
Warum: Schlüsselverzeichnisse aus Anlage 3 TP5 (Kennzeichen, Gruppen, Codes) als Datenbestand.

### `einheiten_korrekturen`

10 Spalten · Status: aktiv (Entwurf; SaaS-Anwendung nach Sammelfreigabe)
Warum: Der Arzt kürzt eine Verordnung oder der Patient bricht ab — die verordnete Einheitenzahl (`prescriptions.anzahl_einheiten`) muss sinken können, aber nicht stillschweigend (GoBD, gleiche Logik wie `zuzahlung_korrekturen`). Je Korrektur: wer, wann, alt, neu, Grund (min. 5 Zeichen).

### `email_logs`

11 Spalten · Status: aktiv
Warum: Welche Mail ging wann an wen raus. Bei Terminbestätigungen ist „ist die Mail angekommen?" die häufigste Rückfrage.

**Schreibt (1):** `loadPatientDetailMails()` [update] — dashboard.js:7143

**Dateien:** `api/admin/data.js`, `dashboard.js`, `module/box-nur-saas-tabellen.test.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `empfaenger_zertifikate`

9 Spalten · Status: aktiv (Referenz) — Migration `0038` live seit 21.09.2026 (Ledger `20260921182622`), Tabelle leer (live 11.10.2026: 0 Zeilen). Befüllung erfolgt manuell über das Admin-CLI-Werkzeug `tools/empfaenger-zertifikat-laden.mjs`.
Warum: Für die §302 CMS EnvelopedData-Verschlüsselung (GGT Anlage 16 §5.1, SECON) wird der öffentliche X.509-Schlüssel der zuständigen Annahmestelle benötigt. Anders als bei `terapeut_zertifikat` (wo nur Metadaten des Therapeuten-Signaturschlüssels gespeichert werden) muss hier das echte Zertifikat (DER-Bytes) der Empfänger-Annahmestellen im System hinterlegt sein.

**Liest (1):** `ladeEmpfaengerZertifikat()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`

### `employee_business_assignments`

5 Spalten · Status: aktiv
Warum: Ein Angestellter kann an mehreren Standorten arbeiten. Die Zuordnung passt weder in `profiles` (1:n) noch in `businesses`.

**Schreibt (5):** `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `renderEmpStandortList()` [delete/upsert] — dashboard.js:8687 · `renderOtherStandortEmps()` [upsert] — dashboard.js:8557 · `saveEmpPermissions()` [upsert] — dashboard.js:8780 · `standortZuordnen()` [upsert] — module/mitarbeiter-zugang.js:537

**Liest (15):** `clientFuerToken()`, `getAvailableSlots()`, `init()`, `ladeKontext()`, `ladePraxisAngabenMitStandort()`, `loadEmpPermissions()`, `loadTeam()`, `mehrereStandorte()`, `mitarbeiterDarfStandort()`, `mountStandortplanReiter()`, `oeffneAbwesenheitAssistent()`, `planungLaden()`, `praxenFuerPruefung()`, `scope()`, `standorteFuerNutzer()`

**Dateien:** `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/booking/termin-planung.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/lib/standort-zuordnung.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/mitarbeiter-zugang-routen.test.js`, `api-backend/routes/mitarbeiter-zugang.js`, `api-backend/server.js`, `booking.js`, `dashboard.js`, `module/abwesenheit-termine.js`, `module/mitarbeiter-zugang.js`, `module/planung-bruecke.js`, `module/standort-zuordnung.js`, `module/termin-rechtstexte.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `employee_groups`

5 Spalten · Status: aktiv
Warum: Rollen oberhalb von „Inhaber/Angestellter" — Rezeption, Therapeut, Leitung. Wird beim Anlegen eines Standorts automatisch vorbefüllt.

**Schreibt (1):** `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116

**Liest (4):** `loadEmpPermissions()`, `renderEmpStandortList()`, `renderOtherStandortEmps()`, `standortZuordnen()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/routes/mitarbeiter-zugang.js`, `dashboard.js`, `module/mitarbeiter-zugang.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `employee_scope_overrides`

5 Spalten · Status: aktiv
Warum: Ausnahme für eine einzelne Person, ohne dafür eine neue Gruppe zu erfinden („die eine Rezeptionskraft darf zusätzlich Rechnungen sehen").

**Schreibt (2):** `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `saveEmpPermissions()` [delete/insert] — dashboard.js:8780

**Liest (2):** `ladeKontext()`, `renderEmpPermGrid()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/routes/ausfall-melden.js`, `dashboard.js`

### `employee_services`

4 Spalten · Status: aktiv
Warum: Nicht jeder Therapeut macht jede Leistung. Ohne diese Zuordnung bietet die Buchungsseite Termine bei Leuten an, die sie nicht durchführen dürfen.

**Schreibt (5):** `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `loadEmpServices()` [delete/insert] — dashboard.js:9158 · `normName()` [insert] — onboarding.js:659 · `syncServices()` [insert] — onboarding.js:678 · `zuordnungSpeichern()` [delete/insert] — module/leistung-zuordnung.js:18

**Liest (5):** `freieZeitenFuerEintrag()`, `loadServices()`, `oeffneAbwesenheitAssistent()`, `openBookingFromRxPreset()`, `stammdatenLaden()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/server.js`, `api/stripe/webhook.js`, `booking.js`, `dashboard.js`, `module/abwesenheit-termine.js`, `module/anfrage-bearbeiten.js`, `module/leistung-zuordnung.js`, `module/warteliste-einbuchen.js`, `onboarding.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `employee_standort_plan`

11 Spalten · Status: aktiv · Regel/Filter (S4/S6) lesen, Pflege-UI (S5) folgt
Warum: An welchem Standort ein Mitarbeiter an welchem Tag arbeitet (Physio-Pilot M4, zweiter Standort). Wochenmuster („montags A") und Einzeltag („am 09.11. in B") in **einer** Tabelle. Seit 0109 (04.11.2026) optional mit **Zeitfenster** je Wochenmuster-Zeile („Mo 8–12 A, 14–18 B“, Melih). Bewusst **nicht** `working_hours.business_id`: `working_hours` ist anonym lesbar (guvenlik-Veto, Physio/PLANUNG-UMSETZUNG.md Entscheidung 5). Abgrenzung zu `employee_business_assignments`: dort steht, an welchen Standorten jemand **überhaupt** arbeiten darf (statisch, Rechte/Gruppe); hier, **an welchem Tag** wo (Einsatzplan). Kein zweiter Begriff desselben Dings.

**Schreibt (3):** `mountStandortPlan()` [delete/insert/update] — module/standort-plan.js:511 · `speichern()` [delete/insert/update] — module/standort-plan.js:606 · `standortplanAufraeumen()` [delete] — api-backend/routes/mitarbeiter-zugang.js:365

**Liest (5):** `berechneTage()`, `ladeStandortPlan()`, `ladeStandortPlan()`, `name()`, `oeffneAbwesenheitAssistent()`

**Dateien:** `api-backend/lib/standort-plan-laden.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/mitarbeiter-zugang.js`, `module/abwesenheit-termine.js`, `module/standort-plan-laden.js`, `module/standort-plan.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `fahrten`

21 Spalten · Status: aktiv
Warum: Fahrtenbuch für Hausbesuche, finanzamtstauglich (Zweck, Start-/Zielort, Kilometer).

**Schreibt (2):** `saveFahrtEndHandler()` [upsert] — dashboard.js:3168 · `saveFahrtStartHandler()` [upsert] — dashboard.js:3046

**Liest (2):** `ladeStornoVorschau()`, `loadActivityFeed()`

**Dateien:** `api-backend/booking/cancel-request.js`, `dashboard.js`, `module/fahrtenbuch-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `fahrten_aenderungen`

10 Spalten · Status: aktiv
Warum: Fahrtenbuch-Änderungsprotokoll (BMF-Schreiben 18.11.2009): nachträgliche Änderungen abgeschlossener Fahrten und jede Löschung bleiben mit altem (und neuem) Wert, Benutzer und Zeitpunkt nachvollziehbar. Append-only, nur per Trigger beschrieben; ohne FK, damit die Spur Fahrt und Benutzerkonto überlebt.

**Liest (1):** `ladeFahrtenAenderungen()`

**Dateien:** `module/fahrtenbuch-export.js`

**Module:** fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz

### `feedbacks`

12 Spalten · Status: aktiv
Warum: Rückmeldung aus dem Produkt heraus. Ein Trigger schickt jeden neuen Eintrag per Telegram — sonst liest sie niemand rechtzeitig.

**Liest (1):** `loadFeedbacks()`

**Dateien:** `api/admin/feedbacks.js`, `dashboard.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `group_scopes`

4 Spalten · Status: aktiv
Warum: Was eine Gruppe darf. Trennt die Rechtematrix von der Gruppendefinition, damit Rechte änderbar sind ohne Gruppen anzufassen.

**Schreibt (1):** `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116

**Liest (2):** `renderEmpPermGrid()`, `saveEmpPermissions()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `dashboard.js`

### `heilmittel_catalog`

10 Spalten · Status: veraltet
Warum: Erster Podologie-Katalog (nur HPNR 78xxx), aus der Zeit vor der Vereinheitlichung.

### `heilmittel_katalog`

20 Spalten · Status: aktiv (Referenz)
Warum: Der **aktive**, vereinheitlichte und zeitversionierte Heilmittelkatalog aller vier Fachbereiche. Löste die beiden Vorgänger ab, weil abgelöste Positionen sonst als unbegrenzt gültig erschienen.

**Schreibt (1):** `main()` [delete/upsert] — api-backend/sync_heilmittel_katalog.js:208

**Dateien:** `api-backend/sync_heilmittel_katalog.js`

### `heilmittel_position`

19 Spalten · Status: veraltet
Warum: §302-Abrechnungspositionen mit Preisen und Zuzahlung, Physio-Seed aus der A2-Phase.

### `heilmittel_tarif`

10 Spalten · Status: **veraltet** (13.09.2026, O-96 — siehe `onprem/REGISTER.md`)
Warum: Preise je Bundesland × Kostenträger × Stichtag — die Tarifseite zum Katalog, aus der A2-Phase. 928 Zeilen. Die Annahme dahinter (Physio-Preise unterscheiden sich regional und je Kasse) hat sich als falsch erwiesen.

### `icd10_titles`

7 Spalten · Status: aktiv (Referenz)
Warum: ICD-10-GM 2026, 16.905 Kodes. Der Anwender soll suchen können, ohne den Code zu kennen.

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`

### `icd_sector_ranges`

5 Spalten · Status: aktiv (Referenz)
Warum: Welcher ICD-Bereich zu welchem Fachbereich gehört. Grundlage des `strict`-Filters, der fachfremde Diagnosen ganz aus der Auswahl nimmt.

### `invoices`

40 Spalten · Status: aktiv
Warum: Die Rechnung an Privatzahler und Selbstzahler (GKV läuft über `abrechnung`).

**Schreibt (3):** `frageZahlungsstatus()` [update] — module/rechnung-zahlung.js:339 · `markiereRechnungBezahlt()` [update] — module/rechnung-zahlung.js:84 · `saveInvoice()` [insert/update] — dashboard.js:11352

**Liest (16):** `createDatevRouter()`, `createDokumentMailRouter()`, `downloadDmrzForInvoice()`, `faelligeRechnungen()`, `ladeAktivenZuBeleg()`, `ladeLetztePreise()`, `ladeOffenePosten()`, `ladeOffeneRechnung()`, `ladeRechnungZurVerordnung()`, `loadActivityFeed()`, `loadPatientDetailRechnungen()`, `loadRechnungen()`, `markiereZuBelegBezahlt()`, `rechnungFuer()`, `rechnungsartRechnungen()`, `snapshotSperreVorZahlung()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/datev.routes.js`, `api-backend/billing/api/ergo-begonnen-wege.test.js`, `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/rechnung-zahlung-security.test.js`, `api-backend/billing/api/rechnung-zahlung.routes.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/billing/zuzahlung/zu-beleg.js`, `api-backend/lib/beleg-art.js`, `api-backend/routes/dokument-mail.js`, `api-backend/server.js`, `dashboard.js`, `module/rechnung-dmrz.js`, `module/rechnung-zahlung.js`, `module/rechnung-zur-verordnung.js`, `module/selbstzahler-stufen.js`, `module/verordnung-maske.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `kiosk_pins`

6 Spalten · Status: aktiv
Warum: Der Kiosk-Modus (Tablet im Wartezimmer) braucht eine Anmeldung, die kein Passwort ist. Die PIN liegt als scrypt-Hash, geprüft wird ausschließlich im Backend.

**Dateien:** `api-backend/server.js`

### `kostentraeger`

16 Spalten · Status: aktiv — **Echtdaten**, seit 02.10.2026 ohne Mock-Reste (`0056_db_aufraeumen`, siehe unten; live 11.10.2026: 1.043 Zeilen)
Warum: Die §302-Seite der Kassen. Seit dem 06.09.2026 trägt sie zwei Dinge, die vorher gefehlt haben: die **echten** IK-Nummern aus der TP5-Kostenträgerdatei — und die **n:1-Beziehung**, ohne die eine IK allein nichts wert ist. Eine Versichertenkarte nennt fast nie die Stelle, die am Ende abrechnet: die DAK-Karte trägt `100167999`, das Geld holt man aber bei `105830016`. Genau diese Auflösung steckt in `abrechnender_kt_ik` / `ist_abrechnender_kt` (VKG-Verknüpfungsart 01).

**Liest (10):** `_loeseEmpfaengerNameAuf()`, `baueBegleitzettel()`, `createZuzahlungsforderungRouter()`, `ermittleDasDfuEmail()`, `kostentraegerAbfrage()`, `ladeAnnahmestelle()`, `ladeKostentraegerNamen()`, `ladePapierannahmestelle()`, `mountBegleitzettelNeuRoutes()`, `sammleAbrechnungStand()`

**Dateien:** `api-backend/billing/api/abrechnung-stand.js`, `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/begleitzettel-neu.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/billing/kostentraeger/annahmestelle.js`, `api-backend/lib/rezept-felder.js`, `dashboard.js`, `module/abrechnung-einstellungen.js`, `module/abrechnung-empfaenger.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `kostentraeger_annahmestellen`

14 Spalten · Status: aktiv (Referenz) — **vollständig geladen**, Stand **Q4/2026** (01.10.2026). Der frühere Zeitfehler ist erledigt, siehe unten. Seit 01.10.2026 mit Gültigkeitsfenster `valid_from`/`valid_to` (`0046`, siehe „Gültigkeitsfenster“ unten).
Warum: Beantwortet die Frage, an der der §302-Versand sonst scheitert: **wohin geht diese Datei?** Der Empfänger ist nicht die Kasse, sondern ihre Datenannahmestelle — und die hängt am Viererschlüssel (Kostenträger, Abrechnungscode, Art der Datenlieferung, Bundesland). Eine einzelne Spalte an `kostentraeger` (`das_ik`) konnte das nie abbilden; deshalb eine eigene Tabelle statt weiterer Spalten. Sie ist damit auch die Antwort auf „hätte eine Spalte gereicht?" — nein, es ist eine echte 1:n-Beziehung.

**Liest (4):** `_loeseEmpfaengerNameAuf()`, `ladeAnnahmestelle()`, `ladePapierannahmestelle()`, `sammleAbrechnungStand()`

**Dateien:** `api-backend/billing/api/abrechnung-stand.js`, `api-backend/billing/kostentraeger/annahmestelle.js`, `module/abrechnung-einstellungen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `kostentraeger_anschriften`

11 Spalten · Status: aktiv (Referenz) — ✅ **am 20.09.2026 live angewandt** (MCP). Seit 01.10.2026 mit Gültigkeitsfenster `valid_from`/`valid_to` (`0046`) — gleiches Modell wie bei `kostentraeger_annahmestellen` (NULL = offen, inklusive, kein Backfill, UNIQUE unverändert, der Lader schliesst mit `valid_to` statt zu löschen), Einzelheiten dort. Befüllt wird sie von `tools/kostentraeger-annahmestellen-laden.mjs --write` (derselbe Lauf wie die VKG-Zeilen); die Seed-Migration für die Kundenbox entsteht daraus über `tools/seed-generieren.mjs`.
Warum: Die Urbelege (Verordnungen im Original) gehen **per Post** an die **Papierannahmestelle** (Verknüpfungsart **09**), nicht an die Datenannahmestelle (02/03) — Richtlinien-Text § 2(1) und § 4. Der Begleitzettel trug bis zum 20.09.2026 **keine Empfängeradresse**, weil es in der Datenbank keinen Ort dafür gab: `kostentraeger` hat nur IK und Name. Im Echtbetrieb muss der Podologe wissen, wohin der Umschlag geht.

**Liest (1):** `ladePapierannahmestelle()`

**Dateien:** `api-backend/billing/kostentraeger/annahmestelle.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `krankenkassen`

6 Spalten · Status: aktiv (Referenz) — `ik_number` ist eine **Vorbelegung, nur wenn eindeutig**, keine Abrechnungswahrheit (Ops #301, Konsey 21.09.2026). Live 21.09.2026: 76 von 94 gefüllt, 18 NULL. Migration `0041_krankenkassen_ik_nachtrag`: ✅ **Live seit 27.09.2026** (MCP, Freigabe Melih) — 74 gefüllt, 20 NULL, alle drei Selbstprüfungen bestanden, 0 Mock-IKs übrig.
Warum: Die Kassenliste für das Auswahlfeld in der Oberfläche. 94 Zeilen (live 21.09.2026), gesetzt am 02.06.2026.

**Liest (2):** `ladeKassen()`, `loadKkList()`

**Dateien:** `api-backend/server.js`, `booking-request.js`, `dashboard.js`, `module/krankenkasse-suche.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `leads`

65 Spalten · Status: aktiv
Warum: **Das ist die Patientenakte.** Der Name stammt aus der Akquise-Zeit (daher `title`, `google_url`, `reviews_count`) und ist geblieben, weil ein Umbenennen jede Abfrage im Projekt anfasst.

**Schreibt (13):** `$()` [update] — module/podo-vorgeschichte-form.js:88 · `beantworteAltbestand()` [update] — module/verordnung-podo.js:859 · `handleDirectAusfallrechnung()` [update] — dashboard.js:3363 · `importiere()` [insert] — module/patienten-import.js:609 · `initSchnellerfassung()` [insert] — dashboard.js:13954 · `kontoLoeschenIntern()` [delete/update] — api-backend/dsgvo/loeschen.js:116 · `leadAlsGebuchtMarkieren()` [update] — api-backend/booking/lead-aus-anfrage.js:95 · `leadAusAnfrage()` [insert] — api-backend/booking/lead-aus-anfrage.js:57 · `maybeOfferAppointmentConfirmEmail()` [update] — dashboard.js:6001 · `montiereVorgeschichte()` [update] — module/podo-vorgeschichte-form.js:79 · `oeffnePatientenImport()` [delete/insert] — module/patienten-import.js:461 · `schritt3()` [delete] — module/patienten-import.js:630 · `verordnungPatientenAbgleich()` [update] — module/verordnung-patient-abgleich.js:19

**Liest (78):** `aktiv()`, `altbestandAusLeads()`, `ausfallVereinbarungDatum()`, `bestaetigePatientNeuanlage()`, `createDokumentMailRouter()`, `createFormularSignierenRouter()`, `downloadDmrzForInvoice()`, `druckeErgoBefund()`, `druckeKva()`, `erstelle()`, `erstelleNotizenController()`, `erstelleRezeptPatientenkopf()`, `faelligeRechnungen()`, `findeLeadIdNachEmail()`, `findeLeadIdZuTermin()`, `findeLeadNachNameGeburt()`, `findePatientPerTelefon()`, `frage()`, `frageText()`, `handleSessionDrop()` … +58

**Dateien:** `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/warteliste.routes.js`, `api-backend/booking/auth-handlers.test.js`, `api-backend/booking/lead-aus-anfrage.js`, `api-backend/booking/public-guards.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/lib/patient-per-telefon.js`, `api-backend/lib/support-phi-sperre.js`, `api-backend/lib/system-mails.js`, `api-backend/lib/terminerinnerung-job.js`, `api-backend/lib/therapiebericht.js`, `api-backend/routes/dokument-mail.js`, `api-backend/routes/formular-signieren.js`, `api-backend/routes/sondertag-mitteilung.js`, `api-backend/server.js`, `dashboard.js`, `module/anamnese-beschwerden.js`, `module/anamnese.js`, `module/arzt-register.js`, `module/ausfallrechnung.js`, `module/ergo-blanko-plan.js`, `module/ergo-hausbesuch-praxis.js`, `module/ergo-schiene.js`, `module/fussbefund.js`, `module/krankenkasse-suche.js`, `module/mahnwesen-ansicht.js`, `module/notizen-ansicht.js`, `module/patient-dublette.js`, `module/patient-notizen.js`, `module/patienten-einwilligung.js`, `module/patienten-import.js`, `module/physio-befund.js`, `module/podo-einheiten.js`, `module/podo-vorgeschichte-form.js`, `module/podo-vorgeschichte.js`, `module/rechnung-ansicht.js`, `module/rechnung-dmrz.js`, `module/rechnung-editor.js`, `module/rechnung-editor.test.js`, `module/rechnung-mail.js`, `module/rechnung-snapshot.js`, `module/rechnungsempfaenger.js`, `module/rezept-patientenfeld.js`, `module/rezept-patientenkopf.js`, `module/rezeptinfo-geld.js`, `module/start-aufgaben.js`, `module/startseite-handlungsbedarf-karte.js`, `module/termin-patient-bezug.js`, `module/ueberblick-ansicht.js`, `module/verordnung-patient-abgleich.js`, `module/verordnung-podo.js`, `module/verordnung-uebersicht.js`, `tools/browser-probe/verwerfen-probe.mjs`, `tools/check-select-spalten.test.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `mahnungen`

14 Spalten · Status: aktiv
Warum: Mahnstufen zu offenen Rechnungen, mit eigenem Nummernkreis.

**Liest (2):** `createZuzahlungsforderungRouter()`, `mahnungenZu()`

**Dateien:** `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`

### `mail_versandprotokoll`

16 Spalten · Status: aktiv.
Warum: Technisches Versand- und Idempotenzprotokoll für ausgehende E-Mails (Schritte A4 & A5, `POST /api/mail/senden` sowie feste Systemmails) ohne Klartext-E-Mail-Adresse, Betreff oder Nachrichtentext. Verhindert Doppelversand bei Doppelklick/2-Worker-Rennen (`in_arbeit -> angenommen | abgelehnt | unklar`) und setzt 24-Stunden-Kontingente für Eingangsbestätigungen atomar über `public.reserviere_eingangsbestaetigung(...)` durch.

**Schreibt (2):** `reserviereMailVersand()` [insert] — api-backend/lib/mail-protokoll.js:108 · `schliesseMailVersandAb()` [update] — api-backend/lib/mail-protokoll.js:162

**Liest (1):** `bereinigeMailPruefwerte()`

**Dateien:** `api-backend/dsgvo/fristen.js`, `api-backend/lib/mail-protokoll.js`

### `messreihen`

17 Spalten · Status: aktiv
Warum: Messwerte im Verlauf (Blankoverordnung: der Therapeut muss den Behandlungserfolg belegen).

**Schreibt (5):** `refreshMessreihen()` [update] — dashboard.js:6938 · `renderFormular()` [insert] — module/physio-befund.js:1068 · `saveMessung()` [insert] — dashboard.js:7059 · `speichern()` [insert] — module/physio-befund.js:1210 · `zeigeWiederholenDialog()` [insert] — module/physio-befund.js:1313

**Liest (4):** `ladeBefundStand()`, `ladeSnapshot()`, `physioStartZustand()`, `zeigeLesemodus()`

**Dateien:** `api-backend/lib/therapiebericht.js`, `dashboard.js`, `module/physio-befund.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `mitarbeiter_anstellung`

8 Spalten · Status: aktiv
Warum: Vertragsrahmen je Mitarbeiter (Vollzeit/Teilzeit, Wochenstunden, Urlaubsanspruch in Tagen) für Teamplanung und Resturlaub. Bewusst **nicht** in `profiles`: `profiles` ist im Team lesbar, Vertragsdaten sollen Kollegen nicht sehen (Physio/PLANUNG-UMSETZUNG.md Entscheidung 7: legal-de, guvenlik, db-ustasi).

**Schreibt (4):** `austrittAufheben()` [update] — api-backend/routes/mitarbeiter-zugang.js:413 · `austrittVermerken()` [upsert] — api-backend/routes/mitarbeiter-zugang.js:389 · `mountEhemalige()` [delete] — module/ehemalige-mitarbeiter.js:102 · `speichereAnstellung()` [upsert] — module/anstellung.js:344

**Liest (2):** `ladeAnstellung()`, `ladeKontext()`

**Dateien:** `api-backend/routes/ausfall-melden.js`, `api-backend/routes/mitarbeiter-zugang.js`, `module/anstellung.js`, `module/ehemalige-mitarbeiter.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `module_visibility`

6 Spalten · Status: aktiv
Warum: Nicht jede Praxis braucht jedes Sidebar-Modul. Hier liegt der **zentrale** Schalter je **Fachbereich × Rolle × Modul** (`sector`, `role`, `module_id`, `enabled`); die Modulliste selbst steht im Code (`nav-registry.js`).

**Schreibt (2):** `loadVisibility()` [upsert] — admin.js:300 · `saveVisToggle()` [upsert] — admin.js:386

**Liest (1):** `loadVisibilityMatrix()`

**Dateien:** `admin.js`, `dashboard.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `nummernkreise`

4 Spalten · Status: aktiv
Warum: Lückenlose, race-freie Nummernvergabe je Inhaber und Kreis. Vorher zählte man mit `MAX+1` hoch — bei zwei gleichzeitigen Nutzern gibt das dieselbe Nummer zweimal. Seit 11.09.2026 laufen **alle vier** Kreise hierüber: `rechnung` (→ `invoices.rechnung_nr`, jahresweise), `beleg` (→ `belegliste.beleg_nr`), `mahnung` (→ `mahnungen.mahnung_nr`), `ausfallrechnung` (→ `ausfallrechnungen.rechnung_nr`).

### `pat_fussbefund`

20 Spalten · Status: aktiv
Warum: Der podologische Fußbefund samt Fußkarte. Ersetzt fachlich `fußstatus`. Seit 30.08.2026 hält die Tabelle nicht mehr nur den *aktuellen* Befund, sondern seinen **Verlauf**.

**Schreibt (2):** `befundStornieren()` [update] — module/fussbefund.js:1196 · `speichern()` [insert] — module/fussbefund.js:837

**Liest (10):** `frag()`, `ladeAltrisiken()`, `ladeLetzterBefund()`, `ladePatientenkontext()`, `ladeSnapshot()`, `ladeStornoVorschau()`, `ladeVerlauf()`, `ladeWagnerRozet()`, `renderFussbefundArchiv()`, `verdrahteFussbefundKnopf()`

**Dateien:** `api-backend/booking/cancel-request.js`, `api-backend/lib/therapiebericht.js`, `module/anamnese-daten.js`, `module/fussbefund-archiv.js`, `module/fussbefund.js`, `module/patientenkarte.js`, `module/podo-tag-zusatz.js`, `module/podo-wagner.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `patient_bezugspersonen`

10 Spalten · Status: aktiv
Warum: Eltern, gesetzliche Vertretung und Ansprechpersonen eines Patienten (Kind, Heim, Betreuung) mit Nummer. Vorher standen sie nur in Notizen, am Termin war niemand anrufbar.

**Schreibt (1):** `zeigeBezugspersonen()` [delete] — module/bezugspersonen.js:90

**Liest (2):** `lade()`, `speichere()`

**Dateien:** `module/bezugspersonen.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `patient_consents`

18 Spalten · Status: aktiv
Warum: Digitale Einwilligung des Patienten mit einfacher elektronischer Signatur. Vorher gab es dafür nur Papier, und der Nachweis fehlte bei Praxisübergabe.

**Schreibt (4):** `createFormularSignierenRouter()` [insert] — api-backend/routes/formular-signieren.js:125 · `noopMiddleware()` [insert] — api-backend/routes/formular-signieren.js:129 · `speichereEinwilligung()` [insert] — module/patienten-einwilligung.js:368 · `widerrufen()` [update] — module/patienten-einwilligung.js:617

**Liest (4):** `kopieOeffnen()`, `ladeLage()`, `mandantLauf()`, `renderEinwilligungListe()`

**Dateien:** `api-backend/lib/terminerinnerung-job.js`, `api-backend/routes/formular-signieren.js`, `api-backend/routes/sondertag-mitteilung.js`, `module/patienten-einwilligung.js`, `module/rechnungsempfaenger.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `patient_dokumente`

18 Spalten · Status: aktiv
Warum: K7 Akte-Dokumente: Externe Befunde, Arztbriefe, Bildgebung, Fotos und signierte Formulare direkt an der Patientenakte ablegen (§ 630f BGB Behandlungsdokumentation). Physisches DELETE verboten (`patient_dokumente_delete_gesperrt`), nur Soft-Delete mit Pflichtangabe eines Löschgrunds (`geloescht_at`, `geloescht_von`, `loeschgrund`). Inhaltsspalten sind nach Anlage unveränderlich (`patient_dokumente_unveraenderlich`).

**Schreibt (4):** `createFormularSignierenRouter()` [insert] — api-backend/routes/formular-signieren.js:125 · `ladeDateiHoch()` [insert] — module/patient-dokumente.js:146 · `ladeDokumente()` [update] — module/patient-dokumente.js:332 · `noopMiddleware()` [insert] — api-backend/routes/formular-signieren.js:129

**Liest (2):** `kontoLoeschenIntern()`, `ladeDoku()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/routes/formular-signieren.js`, `module/behandlungsdoku-daten.js`, `module/patient-dokumente.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `patient_notes`

11 Spalten · Status: aktiv
Warum: Freitext-Notizen zum Patienten, die weder Anamnese noch Behandlungsdokumentation sind.

**Schreibt (2):** `erstelleNotizenController()` [insert/update] — module/patient-notizen.js:14 · `save()` [insert/update] — module/patient-notizen.js:70

**Liest (6):** `ladeStand()`, `load()`, `loadActivityFeed()`, `loadPatientDetailNotes()`, `openBookingActionModal()`, `zeigeNotiz()`

**Dateien:** `dashboard.js`, `module/notizen-ansicht.js`, `module/patient-notizen.js`, `module/patientenliste.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `patient_notes_historie`

12 Spalten · Status: aktiv nach Anwendung
Warum: `patient_notes` führt je Patient eine Zeile, die überschrieben wird. § 630f Abs. 1 S. 2 BGB verlangt, dass der ursprüngliche Inhalt erkennbar bleibt und erkennbar ist, wann geändert wurde (DSGVO-Audit B-01).

### `patients`

8 Spalten · Status: aktiv
Warum: Der Anfragende ist noch kein Patient der Praxis. Er darf nicht in die echte Akte (`leads`) geschrieben werden, bevor jemand die Anfrage angenommen hat.

**Liest (2):** `patientenLookupHandler()`, `validatePatient()`

**Dateien:** `api-backend/booking/public-guards.js`, `api-backend/lib/access-log-ausnahmen.test.js`, `api-backend/lib/nur-lesen.test.js`, `api-backend/server.js`

### `pending_signups`

6 Spalten · Status: aktiv
Warum: Zwischen „Formular ausgefüllt" und „bezahlt" existiert der Account noch nicht. Die Anmeldedaten müssen solange irgendwo liegen — inklusive Passwort, und das darf nicht im Klartext stehen.

**Liest (1):** `kontoLoeschenIntern()`

**Dateien:** `api-backend/dsgvo/loeschen.js`, `api-backend/server.js`, `api/stripe/create-checkout-session.js`, `api/stripe/webhook.js`, `tools/stripe-url-contract.test.js`

### `physio_befunde`

16 Spalten · Status: aktiv
Warum: K8 Physio-Befund: Strukturierte Erst-, Zwischen- und Abschlussbefunde in der Physiotherapie (§ 630f BGB). Versioniert und append-only (`eintrag_id`, `version`, `ist_aktuell` über `physio_befunde_versionieren`), physisches DELETE verboten (`physio_befunde_delete_gesperrt`), inhaltlich unveränderlich (`physio_befunde_unveraenderlich`). Messwerte verbleiben bewusst in `messreihen` (Verbindung über `messreihen.befund_id`).

**Schreibt (2):** `renderFormular()` [insert] — module/physio-befund.js:1068 · `speichern()` [insert] — module/physio-befund.js:1210

**Liest (3):** `ladeBefundStand()`, `ladeErgoSnapshot()`, `ladeSnapshot()`

**Dateien:** `api-backend/lib/ergo-bericht.js`, `api-backend/lib/therapiebericht.js`, `module/physio-befund.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `physio_storage_legacy_allowlist`

5 Spalten · Status: geplant, leer. Wird erst gebraucht, wenn `abrechnungen_owner_read` für den ganzen Bucket durch `physio_storage_readable` ersetzt wird (separater, noch nicht freigegebener Schritt).
Warum: Ausdrücklich geprüfte Altpfade im Bucket `abrechnungen`, die `physio_storage_readable()` für Altköpfe (ohne Protokoll) zusätzlich zur Registry freigibt. Bewusst **leer** angelegt: kein geratener Backfill, keine Wildcard.

### `podologie_behandlungen`

17 Spalten · Status: aktiv
Warum: Die Behandlung zur podologischen Verordnung — das Gegenstück zu `prescription_sessions`. `verordnung_id` zeigt seit 04.09.2026 auf `prescriptions` (Zusammenlegung der Verordnungstöpfe, ids unverändert) — vorher auf die eigene Tabelle `verordnungen`.

**Schreibt (3):** `behandlungenVerknuepfen()` [update] — module/rechnung-bruecke.js:194 · `behandlungStornieren()` [update] — module/podo-storno.js:91 · `loadPodologieBilling()` [insert] — module/podologie-abrechnung.js:530

**Liest (26):** `beimTermin()`, `createExternAbgerechnetRouter()`, `createPodoEmpfangsnachweisRouter()`, `frag()`, `ladeAbrechnungAuswahl()`, `ladeAktiveVerordnungen()`, `ladeBehandlungen()`, `ladeErbrachteSitzungen()`, `ladeErsteErbrachteEinheiten()`, `ladeLetzteErbrachteEinheiten()`, `ladePodoZuzahlung()`, `ladeSnapshot()`, `ladeStornoVorschau()`, `ladeVerlauf()`, `ladeVerordnungsBehandlungen()`, `leiteBehandlungsbeginnAb()`, `oeffneStatusDialogFuer()`, `offeneBehandlungen()`, `patientenBehandlungen()`, `podBehandlungenDerVerordnung()` … +6

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/extern-abgerechnet.routes.js`, `api-backend/billing/api/podo-empfangsnachweis.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/billing/zuzahlung/erbrachte-sitzungen.js`, `api-backend/booking/cancel-request.js`, `api-backend/lib/therapiebericht.js`, `module/abrechnung-auswahl.js`, `module/abrechnungsstatus.js`, `module/behandlungsbeginn.js`, `module/patientenkarte.js`, `module/podo-behandlungen-oeffnen.js`, `module/podo-einheiten.js`, `module/podo-storno.js`, `module/podologie-abrechnung.js`, `module/rechnung-bruecke.js`, `module/rechnung-verordnung.js`, `module/rezeptinfo-geld.js`, `module/termin-leistungen.js`, `module/verordnung-fristen-laden.js`, `module/verordnung-podo.js`, `module/verordnung-termine.js`, `module/verordnung-uebersicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `podologie_empfangsnachweise`

13 Spalten · Status: aktiv
Warum: Nachträgliche Prüfung des originalen Papier-Empfangsnachweises für die podologische Eingangsbefundung 78040 dokumentieren, ohne die bereits unveränderliche Behandlung umzuschreiben. Eigener append-only Ereignisverlauf, weil Bestätigung, Widerruf und erneute Prüfung einen anderen Lebenszyklus als die Behandlung haben. Ein Vermerk ersetzt weder Patientenunterschrift noch Originalpapier; technische DAS-Quittungen gehören weiterhin zur Übermittlung, nicht hierher.

**Liest (2):** `createPodoEmpfangsnachweisRouter()`, `pruefePodologieEmpfangsnachweise()`

**Dateien:** `api-backend/billing/api/podo-empfangsnachweis.routes.js`, `api-backend/billing/utils/podo-empfangsnachweis.js`

### `praxis_aufgaben`

11 Spalten · Status: aktiv
Warum: K10 Aufgaben auf der Startseite: Schnelle praxisteam-interne Aufgaben und Erinnerungen ohne Abrechnungsbindung. Freitext (1–500 Zeichen), optional mit Fälligkeitsdatum (`faellig_am`) und optional mit Patientenbezug (`lead_id`, Mandantenschutz über RLS WITH CHECK `l.owner_id = praxis_aufgaben.owner_id`).

**Schreibt (6):** `erledigeAufgabe()` [update] — module/ueberblick-ansicht.js:1205 · `fuegeAufgabeHinzu()` [insert] — module/start-aufgaben.js:404 · `loescheAufgabe()` [delete] — module/start-aufgaben.js:507 · `macheRueckgaengig()` [update] — module/start-aufgaben.js:485 · `markiereErledigt()` [update] — module/start-aufgaben.js:462 · `mountStartAufgaben()` [delete/insert/update] — module/start-aufgaben.js:143

**Liest (3):** `laden()`, `ladeUeberblickAnsicht()`, `scope()`

**Dateien:** `module/start-aufgaben.js`, `module/ueberblick-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `praxis_formulare`

13 Spalten · Status: aktiv
Warum: K6 Eigene Formulare & Signatur: Praxiseigene PDF-Vorlagen mit Signaturfeldern (z. B. Behandlungsvertrag, DSGVO, Aufklärungsbogen). PDF-Datei und Identitätsmetadaten sind nach dem Upload fest (`praxis_formulare_pdf_fest`); eine geänderte Vorlage ist immer eine neue Zeile (`version`). Nach Verwendung in der Akte sind auch Signaturfelder und Einwilligungs-Flags gesperrt.

**Schreibt (3):** `ladeFormulareListe()` [update] — module/formular-editor.js:264 · `oeffneFormularEditor()` [update] — module/formular-editor.js:512 · `zeigeUploadModal()` [insert] — module/formular-editor.js:384

**Liest (3):** `createFormularSignierenRouter()`, `noopMiddleware()`, `oeffneFormularAuswahl()`

**Dateien:** `api-backend/routes/formular-signieren.js`, `module/formular-editor.js`, `module/formular-unterschreiben.js`

### `praxis_mailversand`

17 Spalten · Status: aktiv (SaaS live seit 10.11.2026, noch leer). Der Code (`lib/mail.js`, `routes/mailversand.js`) behandelt eine fehlende Tabelle wie „keine Einstellung" — Boxen ohne 0118 laufen weiter.
Warum: Die Praxis verbindet ihr eigenes Postfach **nach** der Installation, optional, unter Einstellungen → E-Mail-Versand (AUFTRAG-MAILVERSAND, Kemal 09.11.2026). Eine Zeile je Inhaber: SMTP-Zugang (Anbieter-Vorlage oder „Andere"), Absender, Verbindungsstatus, letzter Test. Alle Patientenmails wählen ihren Weg über `api-backend/lib/mail.js` `mailKanal()` (Einstellung → `SMTP_*` → kein Versand). **Nicht** in `profiles`: der Inhaber liest seine Profilzeile im Browser, das Passwort ginge mit (guvenlik S-42).

**Schreibt (3):** `createMailversandRouter()` [update/upsert] — api-backend/routes/mailversand.js:141 · `meldeVerbindungsfehler()` [update] — api-backend/lib/mail.js:346 · `speichereGmailMailversand()` [upsert] — api-backend/lib/mail.js:195

**Liest (5):** `irgendeinPraxisPostfach()`, `ladeMailEinstellung()`, `ladePostfach()`, `tabelleDa()`, `versuch()`

**Dateien:** `api-backend/lib/mail.js`, `api-backend/lib/terminerinnerung-job.js`, `api-backend/routes/mailversand.js`, `api-backend/setup/update-alarm-mail.mjs`

### `praxis_ueberschreibung`

7 Spalten · Status: aktiv (SaaS); in der Box bleibt sie leer und ungelesen (Cockpit laeuft nur im SaaS, Boxgrenzen kommen aus der Lizenz)
Warum: Der Betreiber soll pro SaaS-Praxis die Mitarbeitergrenze und die Standort-Freigabe setzen koennen, ohne den Plan zu aendern (Plan „Betreiber-Verwaltung“, Schritt 4). Bisher war `SAAS_MITARBEITER_LIMITS` fest im Code, eine Ausnahme ging nur per SQL.

**Schreibt (1):** `createCockpitPraxenRouter()` [delete/upsert] — api-backend/routes/cockpit-praxen.js:340

**Liest (2):** `ladeAlleUeberschreibungen()`, `ladeUeberschreibung()`

**Dateien:** `api-backend/lib/praxis-ueberschreibung.js`, `api-backend/routes/cockpit-praxen.js`

### `praxura_betrieb`

2 Spalten · Status: aktiv (SaaS: eine Zeile `saas`, einmal von Hand gesetzt); in der Box leer und das ist Absicht
Warum: Marker „dies ist das SaaS“. Die Datenbank kann SaaS und Box ohne Lizenz sonst nicht unterscheiden (Box-Inhaber ist fest `professional/active`). Ohne Marker wuerde eine Standort-Sperre entweder die Box treffen oder nie das SaaS (Antwort `onprem` 07.12.2026).

**Liest (1):** `betriebsmarkerTest()`

**Dateien:** `api-backend/setup/pruefungen.js`

### `praxura_migrations`

6 Spalten · Status: aktiv
Warum: Das Buch der Schemakette — eine Zeile je angewandter Migrationsdatei. Bis

### `praxura_setup`

7 Spalten · Status: aktiv in der Box — **im SaaS bewusst inert** (siehe Achtung)
Warum: Der Einrichtungsassistent der Kundenbox (On-Premise Faz 2.2) braucht eine

**Schreibt (1):** `billigePruefungenLaufen()` [update] — api-backend/setup/router.js:154

**Liest (5):** `istAbgeschlossen()`, `kutuInEinrichtung()`, `ladePostfach()`, `ownerAngelegt()`, `versuch()`

**Dateien:** `api-backend/server.js`, `api-backend/setup/owner-passwort-reset.mjs`, `api-backend/setup/router.js`, `api-backend/setup/update-alarm-mail.mjs`

### `prescription_diagnostik`

8 Spalten · Status: aktiv, noch ohne Oberfläche
Warum: Diagnostik oder Analyse zu einer Verordnung, die keine verordnete Einheit verbraucht (Logopädie Erst- und Bedarfsdiagnostik, Ergotherapie Analyse). In `prescription_sessions` würde sie als Einheit zählen.

**Schreibt (1):** `setzeAnalyse()` [delete/insert/update] — api-backend/lib/ergo-analyse.js:99

**Liest (3):** `analyseErinnerung()`, `leseAnalyseStand()`, `warnungOhneAnalyse()`

**Dateien:** `api-backend/lib/ergo-analyse.js`, `module/ergo-blanko-behandlung.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `prescription_documents`

13 Spalten · Status: aktiv
Warum: Nachweise und Anhänge zu einer Verordnung — Befreiungsausweis, LHB-Genehmigung, korrigierte Verordnung, Therapiebericht. Als Spalten in `prescriptions` wären es beliebig viele.

**Schreibt (4):** `createVerordnungScanRouter()` [delete] — api-backend/routes/verordnung-scan.js:27 · `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `ladeLhbNachweisHoch()` [insert] — module/verordnung-nachweis.js:119 · `speichereBeleg()` [insert] — module/rezept-beleg.js:120

**Liest (2):** `createZuzahlungsforderungRouter()`, `ladeBelege()`

**Dateien:** `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/routes/verordnung-scan.js`, `module/rezept-beleg.js`, `module/verordnung-belege.js`, `module/verordnung-nachweis.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `prescription_session_abrechnungsanspruch`

5 Spalten · Status: geplant — Backend hinter `PHYSIO_PUBLIKATION_V1` (Standard aus).
Warum: Dauerhafter Abrechnungsanspruch je Physio-Sitzung: eine `prescription_sessions`-Zeile kann genau **einmal** in eine Physio-Erstabrechnung eingehen (PK = Sitzung). Ohne diesen Claim könnten zwei parallele Aufträge dieselbe Sitzung abrechnen — Doppelabrechnung. Lease-Ablauf gibt einen Claim nie frei.

**Liest (1):** `ladeStornoVorschau()`

**Dateien:** `api-backend/booking/cancel-request.js`

### `prescription_sessions`

14 Spalten · Status: aktiv
Warum: Die einzelne Behandlungseinheit auf der Verordnung. Ohne sie ließe sich nicht sagen, wie viele der verordneten Einheiten schon geleistet sind.

**Schreibt (10):** `_verdrahteSitzungsHeilmittelTausch()` [update] — module/verordnung-detail.js:1196 · `bindeBlankoAnTermin()` [insert] — module/sitzung-bindung.js:238 · `bindeSitzungenAnTermin()` [update] — module/sitzung-bindung.js:52 · `bucheErgaenzendMit()` [update] — module/ergaenzend-mitbuchen.js:35 · `gespeicherteItems()` [update] — module/verordnung-maske.js:913 · `gleicheSitzungenAb()` [upsert] — module/sitzung-abgleich.js:596 · `korrigiereNoShow()` [update] — module/booking-status-korrektur.js:97 · `linkBookingsToPrescriptionSessions()` [insert/update] — dashboard.js:5912 · `rebindeNoShowSitzungen()` [update] — module/termin-nicht-erschienen.js:229 · `schreibeVerordnung()` [update] — module/verordnung-maske.js:915

**Liest (32):** `abgeleiteterBeginn()`, `blankoBuchbar()`, `createSitzungsabschluss()`, `decorateBookingTitleWithSession()`, `fehlendeZeilen()`, `handleSessionDrop()`, `ladeBerichtDoku()`, `ladeBlankoLeistungen()`, `ladeDoku()`, `ladeErgoSnapshot()`, `ladeErsteErbrachteEinheiten()`, `ladeFreieSitzungen()`, `ladeGruppenKinder()`, `ladeLetzteErbrachteEinheiten()`, `ladeOffeneDoku()`, `ladePrivatSumme()`, `ladeSnapshot()`, `ladeStornoVorschau()`, `ladeVerknuepfteVerordnungsdaten()`, `leseAnalyseStand()` … +12

**Dateien:** `api-backend/billing/api/statistik.routes.js`, `api-backend/booking/cancel-request.js`, `api-backend/booking/sitzung-abschliessen.js`, `api-backend/lib/behandlungsbeginn.js`, `api-backend/lib/ergo-analyse.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/lib/mengen-klaerung.js`, `api-backend/lib/therapiebericht.js`, `api-backend/server.js`, `dashboard.js`, `module/behandlungsdoku-daten.js`, `module/booking-status-korrektur.js`, `module/ergaenzend-mitbuchen.js`, `module/ergo-blanko-behandlung.js`, `module/ergo-gruppe-abschluss.js`, `module/frequenz-pruefung.js`, `module/rechnung-ansicht.js`, `module/rechnung-editor.js`, `module/rechnung-editor.test.js`, `module/rezeptinfo-geld.js`, `module/sitzung-abgleich.js`, `module/sitzung-bindung.js`, `module/sitzungsfortschritt.js`, `module/termin-aktionen.js`, `module/termin-nicht-erschienen.js`, `module/termin-verordnung.js`, `module/ueberblick-ansicht.js`, `module/verordnung-detail.js`, `module/verordnung-einheiten.js`, `module/verordnung-fristen-laden.js`, `module/verordnung-maske.js`, `module/verordnung-serie.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `prescription_unterbrechungen`

7 Spalten · Status: aktiv, noch ohne Oberfläche (Scheibe E8b)
Warum: Dokumentierter Grund einer Behandlungspause über 14 Tage (T, K, F, U), wie auf der Rückseite der Verordnung. Ohne Grund ist die Verordnung nach der Pause nicht mehr abrechenbar.

**Schreibt (2):** `pausengrundEintragen()` [delete/insert] — module/ergo-pausengrund.js:93 · `pausengrundEntfernen()` [delete] — module/ergo-pausengrund.js:105

**Dateien:** `module/ergo-pausengrund.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `prescription_validations`

13 Spalten · Status: aktiv
Warum: Prüfergebnis der Rezeptvalidierung samt Übersteuerung. Getrennt von `prescriptions`, weil es ein Protokoll ist: wer hat wann welche Warnung überstimmt.

**Schreibt (1):** `bestaetigeMenge()` [insert] — api-backend/lib/mengen-klaerung.js:124

**Liest (2):** `ladeAbrechnungAuswahl()`, `mitGespeicherterBestaetigung()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/lib/mengen-klaerung.js`, `api-backend/server.js`, `module/abrechnung-auswahl.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `prescriptions`

106 Spalten · Status: aktiv
Warum: Die Verordnung (Muster 13) für ALLE vier Fachbereiche — Physio, Ergo, Logopädie UND (seit 04.09.2026) Podologie. `therapie_bereich` unterscheidet; Podologie-Zeilen tragen zusätzlich neun aus `verordnungen` übernommene Spalten (`patient_name`, `wagner_grad`, `versichertennummer`, `behandlungsanlass`, `absetzung_*`, `storno_*`, `rezeptart`).

**Schreibt (26):** `bestaetigeMenge()` [update] — api-backend/lib/mengen-klaerung.js:124 · `betragNullsetzen()` [update] — module/zuzahlung-befreiung.js:455 · `createDokumentMailRouter()` [update] — api-backend/routes/dokument-mail.js:129 · `createExternAbgerechnetRouter()` [update] — api-backend/billing/api/extern-abgerechnet.routes.js:86 · `downloadDmrzForInvoice()` [update] — module/rechnung-dmrz.js:114 · `flipAbrechnungStatus()` [update] — dashboard.js:6812 · `kassiereZuzahlung()` [update] — dashboard.js:5754 · `kontoLoeschenIntern()` [delete] — api-backend/dsgvo/loeschen.js:116 · `kostentraegerIkZurueckschreiben()` [update] — api-backend/billing/utils/kostentraeger-frisch.js:154 · `loeseVerknuepfung()` [update] — api-backend/billing/api/abrechnung.routes.js:1102 · `mountBlankoSteuerung()` [update] — module/ergo-blanko-behandlung.js:372 · `nimmZurueck()` [update] — api-backend/billing/api/abrechnung.routes.js:5427 · `oeffneVerordnungImport()` [update] — module/verordnung-import.js:829 · `pruefeVerordnungsfortschritt()` [update] — module/sitzungsfortschritt.js:135 · `rechneMengeNeu()` [update] — api-backend/lib/mengen-klaerung.js:221 · `schreibeBelegnummernFest()` [update] — api-backend/billing/utils/belegnummer-festschreiben.js:18 · `senden()` [update] — module/verordnung-import.js:1034 · `speichereBlankoHeilmittel()` [update] — api-backend/lib/blanko-heilmittel.js:22 · `speichereEinheiten()` [update] — module/verordnung-einheiten.js:194 · `speichereFrequenzAenderung()` [update] — api-backend/lib/frequenz-aenderung.js:31 · `speichereSchienen()` [update] — module/ergo-schiene.js:288 · `speichereTherapieplan()` [update] — api-backend/lib/blanko-plan.js:67 · `storniereZuzahlung()` [update] — dashboard.js:5829 · `triggerStorno()` [update] — dashboard.js:13649 · `verknuepfeVerordnungen()` [update] — api-backend/billing/api/abrechnung.routes.js:1087 · `zaehler()` [update] — module/sitzungsfortschritt.js:138

**Liest (88):** `alle()`, `analyseErinnerung()`, `aufEuro()`, `baueRxAbfrage()`, `baueVoAbfrage()`, `bereichFuerAbrechnung()`, `bgSperreBeimSpeichern()`, `bindeBlankoAnTermin()`, `bindePodoSerieVonRezept()`, `bindeSitzungenAnTermin()`, `bindeTermin()`, `bucheErgaenzendMit()`, `createDatevRouter()`, `createSitzungsabschluss()`, `createZuzahlungsforderungRouter()`, `datumKurz()`, `entlassMaskeAktualisieren()`, `frag()`, `frageZahlungsstatus()`, `geldsperreZurVerordnung()` … +68

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/belegliste.routes.test.js`, `api-backend/billing/api/datev.routes.js`, `api-backend/billing/api/extern-abgerechnet.routes.js`, `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/billing/api/zuzahlung.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/billing/codes/ergo-hausbesuch-tag.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/billing/utils/belegnummer-festschreiben.js`, `api-backend/billing/utils/kostentraeger-frisch.js`, `api-backend/billing/zaa/anwenden.js`, `api-backend/billing/zuzahlung/mahn-stand.js`, `api-backend/billing/zuzahlung/verordnung-soll.js`, `api-backend/booking/cancel-request.js`, `api-backend/booking/sitzung-abschliessen.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/lib/behandlungsbeginn.js`, `api-backend/lib/blanko-heilmittel.js`, `api-backend/lib/blanko-plan.js`, `api-backend/lib/ergo-analyse.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/lib/frequenz-aenderung.js`, `api-backend/lib/mengen-klaerung.js`, `api-backend/lib/rezept-felder.js`, `api-backend/lib/therapiebericht.js`, `api-backend/routes/dokument-mail.js`, `api-backend/server.js`, `dashboard.js`, `module/abrechnung-auswahl.js`, `module/anamnese.js`, `module/arzt-register.js`, `module/behandlungsdoku-daten.js`, `module/booking-status-korrektur.js`, `module/ergaenzend-mitbuchen.js`, `module/ergo-beiblatt.js`, `module/ergo-blanko-behandlung.js`, `module/ergo-schiene.js`, `module/extern-abgerechnet.js`, `module/frequenz-pruefung.js`, `module/frequenz-pruefung.test.js`, `module/patientenkarte.js`, `module/physio-befund.js`, `module/podo-behandlungen-oeffnen.js`, `module/podo-einheiten.js`, `module/podo-wagner.js`, `module/rechnung-ansicht.js`, `module/rechnung-dmrz.js`, `module/rechnung-editor.js`, `module/rechnung-snapshot.js`, `module/rechnung-verordnung.js`, `module/rechnung-zahlung.js`, `module/rechnung-zur-verordnung.js`, `module/rechnungsempfaenger.js`, `module/rezept-entlass.js`, `module/rezeptinfo-geld.js`, `module/sitzung-abgleich.js`, `module/sitzung-bindung.js`, `module/sitzung-bindung.test.js`, `module/sitzungsfortschritt.js`, `module/sitzungsfortschritt.test.js`, `module/termin-aktionen.js`, `module/termin-folge.js`, `module/termin-leistungen.js`, `module/termin-panel.js`, `module/termin-verordnung.js`, `module/verordnung-detail.js`, `module/verordnung-einheiten.js`, `module/verordnung-fristen-laden.js`, `module/verordnung-import.js`, `module/verordnung-klaerung.js`, `module/verordnung-serie.js`, `module/verordnung-termine.js`, `module/verordnung-uebersicht.js`, `module/verordnung-uebersicht.test.js`, `module/warteliste-zusatzfelder.js`, `module/zuzahlung-befreiung.js`, `module/zuzahlung-korrektur.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `profiles`

100 Spalten · Status: aktiv
Warum: Der Dreh- und Angelpunkt der Mandantentrennung. Jeder Account — Inhaber wie Angestellter — hat genau eine Zeile; `role` und `owner_id` entscheiden, wer wessen Daten sieht. Weil Einzelstandort-Inhaber gar keinen `businesses`-Datensatz haben, liegen **Inhaber-Einstellungen hier**, nicht in `businesses`.

**Schreibt (38):** `bindBilling()` [update] — onboarding.js:506 · `bindBusiness()` [update] — onboarding.js:436 · `bindHours()` [update] — onboarding.js:873 · `bindOwner()` [update] — onboarding.js:569 · `bindPlan()` [update] — onboarding.js:930 · `clientFuerToken()` [update] — api-backend/server.js:740 · `createCockpitPraxenRouter()` [update] — api-backend/routes/cockpit-praxen.js:340 · `createCockpitSalesRouter()` [update/upsert] — api-backend/routes/cockpit-sales.js:355 · `createMailversandRouter()` [update] — api-backend/routes/mailversand.js:141 · `ensureBookingSlug()` [update] — dashboard.js:10607 · `ensureClinicLocation()` [update] — dashboard.js:4437 · `ensureCompanyCode()` [update] — dashboard.js:10590 · `handleSave()` [update] — onboarding.js:510 · `kontoLoeschenIntern()` [update] — api-backend/dsgvo/loeschen.js:116 · `loadProfile()` [insert] — onboarding.js:144 · `mountAutoAnnahme()` [update] — module/anfragen-auto-annahme.js:33 · `mountBrandingExtras()` [update] — module/branding-ui.js:27 · `nur()` [update] — module/datev-einstellungen.js:49 · `openEmpDetail()` [update] — dashboard.js:8820 · `openStripePortal()` [update] — dashboard.js:1676 · `renderDatevSettings()` [update] — module/datev-einstellungen.js:93 · `renderLegendeSettings()` [update] — module/fussbefund.js:1874 · `renderMeinProfil()` [update] — module/mein-profil.js:48 · `saveAusfallSettings()` [update] — module/ausfall-einstellungen.js:76 · `saveStepProgress()` [update] — onboarding.js:313 · `speichere()` [update] — module/anfragen-auto-annahme.js:47 · `speichere()` [update] — module/extern-abgerechnet.js:211 · `speichereKonten()` [update] — module/buchungskonten.js:323 · `speichereSchalter()` [update] — module/terminerinnerung-einstellung.js:29 · `speichereStufen()` [update] — module/selbstzahler-stufen.js:287 · `speichern()` [update] — module/fax-einstellungen.js:112 · `speichern()` [update] — module/praxis-rechtslinks-einstellungen.js:102 · `stempelEntfernen()` [update] — module/stempel.js:70 · `stempelHochladen()` [update] — module/stempel.js:55 · `tabelleHtml()` [update] — module/extern-abgerechnet.js:39 · `verbindeMailSignaturen()` [update] — module/mail-signatur-anbindung.js:3 · `wireAbrechnungSettings()` [update] — module/abrechnung-einstellungen.js:302 · `zaehlerAbgleichen()` [update] — api-backend/merkez-istemci/lizenz-zaehler.js:54

**Liest (97):** `_speichereBetriebsart()`, `ablehnen()`, `aktiv()`, `anwesenheitZiel()`, `behandlerZahl()`, `bereichFuerAbrechnung()`, `createAusfallMeldenRouter()`, `createDatevRouter()`, `createDokumentMailRouter()`, `createEntitlementsRouter()`, `createExternGate()`, `createMailSendenRouter()`, `createManifestRouter()`, `createPaket302Gate()`, `createZuzahlungsforderungRouter()`, `druckeErgoBefund()`, `druckeKva()`, `erinnerungsLauf()`, `ersatzBereichLaden()`, `erzeugeLizenzDienst()` … +77

**Dateien:** `api-backend/ai/auth.js`, `api-backend/ai/ki-woerterbuch.js`, `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/ausfall.routes.js`, `api-backend/billing/api/begleitzettel-neu.routes.js`, `api-backend/billing/api/datev.routes.js`, `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/podo-empfangsnachweis.routes.js`, `api-backend/billing/api/rechnung-zahlung-security.test.js`, `api-backend/billing/api/rechnung-zahlung.routes.js`, `api-backend/billing/api/statistik.routes.js`, `api-backend/billing/api/verordnung-status.routes.js`, `api-backend/billing/api/warteliste.routes.js`, `api-backend/billing/api/zuzahlung.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `api-backend/billing/offene-posten/offene-posten.js`, `api-backend/billing/statistik/therapeuten.js`, `api-backend/billing/utils/extern-betrieb.js`, `api-backend/booking/auth-guards.js`, `api-backend/booking/cancel-request.js`, `api-backend/booking/public-guards.js`, `api-backend/booking/termin-planung.js`, `api-backend/dsgvo/loeschen.js`, `api-backend/fix_db.js`, `api-backend/lib/anwesenheit-ziel.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/lib/gmail-senden.js`, `api-backend/lib/nur-lesen.js`, `api-backend/lib/paket302.js`, `api-backend/lib/praxis-nutzung.js`, `api-backend/lib/rezept-felder.js`, `api-backend/lib/status.js`, `api-backend/lib/terminerinnerung-job.js`, `api-backend/lib/therapiebericht.js`, `api-backend/merkez-istemci/lizenz-zaehler.js`, `api-backend/merkez-istemci/lizenz.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/cockpit-praxen.js`, `api-backend/routes/cockpit-sales.js`, `api-backend/routes/cockpit.js`, `api-backend/routes/dokument-mail.js`, `api-backend/routes/entitlements.js`, `api-backend/routes/mail-senden.js`, `api-backend/routes/mailversand.js`, `api-backend/routes/manifest.js`, `api-backend/routes/mitarbeiter-zugang.js`, `api-backend/routes/sondertag-mitteilung.js`, `api-backend/routes/support.js`, `api-backend/server.js`, `api-backend/setup/owner-passwort-reset.mjs`, `api-backend/setup/pruefungen.js`, `api-backend/setup/router.js`, `api-backend/test_schema.js`, `api/admin/data.js`, `api/onboarding/check-email.js`, `api/stripe/create-checkout-session.js`, `api/stripe/portal-session.js`, `api/stripe/webhook.js`, `attendance.js`, `dashboard.js`, `login.js`, `module/abrechnung-einstellungen.js`, `module/abwesenheit-termine.js`, `module/anamnese.js`, `module/anfrage-bearbeiten.js`, `module/anfrage-nachricht.js`, `module/anfragen-auto-annahme.js`, `module/ausfall-einstellungen.js`, `module/behandlungsdoku-daten.js`, `module/beleg-druck.js`, `module/branding-ui.js`, `module/buchungskonten.js`, `module/datev-einstellungen.js`, `module/ehemalige-mitarbeiter.js`, `module/ergo-beiblatt.js`, `module/ergo-blanko-plan.js`, `module/ergo-hausbesuch-praxis.js`, `module/ergo-schiene.js`, `module/extern-abgerechnet.js`, `module/fahrtenbuch-ansicht.js`, `module/fahrtenbuch-export.js`, `module/fax-einstellungen.js`, `module/fussbefund.js`, `module/mail-signatur-anbindung.js`, `module/mein-profil.js`, `module/physio-befund.js`, `module/praxis-rechtslinks-einstellungen.js`, `module/rezept-ik.js`, `module/selbstzahler-stufen.js`, `module/stempel.js`, `module/tagesplan-druck.js`, `module/terminerinnerung-einstellung.js`, `module/ueberblick-ansicht.js`, `module/verfuegbarkeit-ansicht.js`, `module/verordnung-detail.js`, `onboarding.js`, `tools/ops-praxen-ansicht.test.js`, `tools/stripe-url-contract.test.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `rechnung_zahlungen`

13 Spalten · Status: aktiv
Warum: Eine Privatrechnung wird nicht immer in einem Zug bezahlt — Teilzahlung, Nachzahlung, Ausbuchung eines Restbetrags, Storno einer Fehlbuchung. Vorher trug `invoices.payment_status` allein die Antwort und konnte genau eine davon abbilden: bezahlt oder nicht. Wer zweimal kassierte, überschrieb die erste Buchung; nach einer Korrektur war nicht mehr feststellbar, was wann tatsächlich geflossen war. Diese Tabelle ist die Zahlungshistorie als Hauptbuch — jede Bewegung eine eigene Zeile. Gleiches Muster und gleicher Grund wie `zuzahlung_korrekturen` und `belegliste`.

**Liest (2):** `gezahltJeRechnung()`, `ladeOffenePosten()`

**Dateien:** `api-backend/billing/api/rechnung-zahlung-security.test.js`, `api-backend/billing/api/rechnung-zahlung.routes.js`, `api-backend/billing/mahnwesen/rechnung-forderung.js`, `api-backend/billing/offene-posten/offene-posten.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `referral_drafts`

21 Spalten · Status: verdächtig
Warum: Erster Rezept-Fluss: Foto einer Verordnung → KI-Auszug (`raw_ai_data`, `seans_sayisi`, `tedavi_turu`) → Bestätigung → Terminserie (`booking_series_id`). Der Vorläufer von `prescriptions` + `/booking/ai-suggest-series`.

### `rooms`

11 Spalten · Status: aktiv
Warum: Physio-Praxen planen Räume mit. Erste Frage des Pilotkunden: „Welcher Therapeut ist gerade in welchem Raum?" Ein Termin trägt optional einen Raum (`bookings.room_id`).

**Schreibt (3):** `loescheRaum()` [delete] — module/raum-verwaltung.js:314 · `setzeRaumAktiv()` [update] — module/raum-verwaltung.js:292 · `speichereRaum()` [insert/update] — module/raum-verwaltung.js:209

**Liest (7):** `ladeRaeume()`, `ladeRaumliste()`, `oeffneLeistungsRaum()`, `planungLaden()`, `raumFelderFuerTermin()`, `raumNameFuerBuchung()`, `scope()`

**Dateien:** `api-backend/booking/termin-planung.js`, `api-backend/lib/raum-automatik.js`, `api-backend/lib/raum-zuordnung.js`, `module/leistungs-raum.js`, `module/raum-auswahl.js`, `module/raum-verwaltung.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `scraper_data`

14 Spalten · Status: aktiv (Randmodul)
Warum: Ergebnisse der Apify-Suche (Google-Maps-Praxen) als Akquiseliste — die Zulieferung für `b2b_contacts`.

### `services`

21 Spalten · Status: aktiv
Warum: Was die Praxis anbietet, mit Dauer und Preis. Grundlage für Slot-Berechnung und Abrechnung.

**Schreibt (9):** `anlegen()` [insert/update] — module/kalender-blocker.js:79 · `autoSeedGkvServices()` [insert] — dashboard.js:7612 · `ensureBlankoBonusServices()` [insert/update] — dashboard.js:6098 · `loescheLeistung()` [delete] — module/leistungen-feinschliff.js:51 · `migratePodologieLegacyServices()` [update] — dashboard.js:7766 · `migrierePhysioAltlast()` [update] — module/physio-katalog-migration.js:99 · `normName()` [delete/insert/update] — onboarding.js:659 · `syncServices()` [delete/insert/update] — onboarding.js:678 · `wireBusinessModal()` [insert] — dashboard.js:12377

**Liest (22):** `anfrageKorrekturenPruefen()`, `anfragenMitErgoDauer()`, `createBookingsFromRequestFactory()`, `findMatchingServiceId()`, `hydrateTenantLinks()`, `ladeStornoVorschau()`, `leistungen()`, `lese()`, `leseLeistungsStandort()`, `loadEmpServices()`, `loadProfile()`, `loadServices()`, `oeffneLeistungsRaum()`, `onlineSpalteVorhanden()`, `planungLaden()`, `scope()`, `service()`, `sondiere()`, `stammdatenLaden()`, `updateBkDuration()` … +2

**Dateien:** `api-backend/billing/api/warteliste.routes.js`, `api-backend/booking/auth-guards.js`, `api-backend/booking/cancel-request.js`, `api-backend/booking/from-request.js`, `api-backend/booking/public-guards.js`, `api-backend/booking/termin-planung.js`, `api-backend/check_db.js`, `api-backend/server.js`, `api/stripe/webhook.js`, `dashboard.js`, `module/anfrage-bearbeiten.js`, `module/kalender-blocker.js`, `module/kostentraeger-spalte.js`, `module/kostentraeger-spalte.test.js`, `module/leistung-beschreibung.js`, `module/leistungen-feinschliff.js`, `module/leistungs-raum.js`, `module/physio-katalog-migration.js`, `module/warteliste-einbuchen.js`, `onboarding.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `spatial_ref_sys`

5 Spalten · Status: System
Warum: Systemtabelle der PostGIS-Erweiterung (Koordinatensysteme). Kam mit `enable_postgis` für die Geocodierung im Fahrtenbuch.

### `standort_ops_konfiguration`

2 Spalten · Status: angelegt, **inaktiv** (`aktiv = false`)
Warum: Geschuetzter Installationsschalter fuer die einzelne Standortfreigabe im SaaS (Live-Kommentar der Tabelle). Eine Zeile `id = true`, Spalte `aktiv` (heute `false`). Ist er an, duerfen Clients nur den ersten Standort anlegen; weitere Standorte kommen nur ueber `ops_standort_anlegen` (Betreiber-Freigabe).

**Liest (1):** `ladeStandortverwaltung()`

**Dateien:** `api-backend/routes/cockpit-praxen.js`

### `terapeut_zertifikat`

15 Spalten · Status: aktiv
Warum: Das **Signaturzertifikat** für die §302-Einreichung (PKCS#7). Ohne gültiges Zertifikat lässt sich keine DTA-Datei signieren.

**Schreibt (2):** `_speichereBetriebsart()` [upsert] — module/abrechnung-einstellungen.js:541 · `wireAbrechnungSettings()` [upsert] — module/abrechnung-einstellungen.js:302

**Liest (7):** `createZuzahlungsforderungRouter()`, `mountBegleitzettelNeuRoutes()`, `praxisIk()`, `renderAbrechnungSettings()`, `renderOverview()`, `renderOwnerCertExpiryBanner()`, `sammleAbrechnungStand()`

**Dateien:** `api-backend/billing/api/abrechnung-stand.js`, `api-backend/billing/api/abrechnung.routes.js`, `api-backend/billing/api/begleitzettel-neu.routes.js`, `api-backend/billing/api/zuzahlungsforderung.routes.js`, `dashboard.js`, `module/abrechnung-einstellungen.js`, `module/abrechnung-empfaenger.js`, `module/rezept-ik.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `termin_mitteilungen`

11 Spalten · Status: aktiv · Mail nur an Patienten mit Datenschutz-Einwilligung ab v6 (`datenschutz-v6-2026-11-02`, Kemal 02.11.), alle anderen Anrufliste
Warum: Protokoll versandter Terminabsagen per E-Mail bei geschlossenem Sondertag (Physio-Pilot M6b/S8). Dient dem Doppelversand-Schutz und dem Nachweis, wer wann freigegeben hat. Anlass `sondertag_geschlossen`: nie automatisch (Vorschau → Praxis gibt frei → Versand). Anlass `erinnerung_vortag` (0110, Terminerinnerung O-206 Phase A): automatisch durch den Zeitjob, `freigegeben_von` bleibt NULL.

**Schreibt (2):** `abschliessen()` [update] — api-backend/routes/sondertag-mitteilung.js:98 · `sendeLauf()` [insert/update] — api-backend/routes/sondertag-mitteilung.js:82

**Liest (2):** `ladeLage()`, `mandantLauf()`

**Dateien:** `api-backend/lib/terminerinnerung-job.js`, `api-backend/routes/sondertag-mitteilung.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `therapieberichte`

19 Spalten · Status: aktiv
Warum: Der Therapiebericht an den verordnenden Arzt — so, wie er hinausging (Mail/Fax/Druck). Vorher gab es nur das Flag `prescriptions.bericht_angefordert`/`bericht_status`, aber keinen Ort für den Bericht selbst. Eigene Tabelle statt Spalten in `prescriptions`, weil es je VO mehrere Berichte geben kann (Zwischen-/Abschlussbericht). `prescription_documents` passt nicht: Datei-Anhang mit `storage_path NOT NULL`, ohne Text, Empfänger, Versandweg und Festschreibung.

**Schreibt (1):** `createDokumentMailRouter()` [insert/update] — api-backend/routes/dokument-mail.js:129

**Liest (2):** `haengeBerichtVersandAn()`, `zeichneListe()`

**Dateien:** `api-backend/dsgvo/export-mitarbeiter.test.js`, `api-backend/lib/ergo-bericht.js`, `api-backend/routes/dokument-mail.js`, `module/therapiebericht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `therapist_certificates`

5 Spalten · Status: aktiv
Warum: Fachliche Qualifikationen des Therapeuten (MT, MLD, KGG, seit 0090 KG-ZNS je Methode). Bestimmte Leistungen darf nur abrechnen, wer die Qualifikation nachweist.

**Schreibt (1):** `loadEmpCertificates()` [delete/insert] — dashboard.js:9249

**Liest (5):** `ladeAbrechnungAuswahl()`, `loadEmpServices()`, `oeffneAbwesenheitAssistent()`, `planungLaden()`, `scope()`

**Dateien:** `api-backend/billing/api/abrechnung.routes.js`, `api-backend/booking/termin-planung.js`, `dashboard.js`, `module/abrechnung-auswahl.js`, `module/abwesenheit-termine.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `time_offs`

14 Spalten · Status: aktiv
Warum: Urlaub, Krankheit, Fortbildung. Anders als `custom_days` personenbezogen und mehrtägig.

**Schreibt (5):** `createAusfallMeldenRouter()` [update] — api-backend/routes/ausfall-melden.js:190 · `loadTeam()` [insert] — dashboard.js:8295 · `loescheAbwesenheit()` [delete] — module/abwesenheit-team.js:66 · `mountEhemalige()` [delete] — module/ehemalige-mitarbeiter.js:102 · `openEmpDetail()` [insert] — dashboard.js:8820

**Liest (12):** `aktuell()`, `ausTabelle()`, `bereinigeAusfallMelder()`, `horizonDays()`, `ladeAbwesenheitenMitStatus()`, `ladeAbwesenheitenUndTeam()`, `laden()`, `loadEmpUrlaubSection()`, `mountMeinUrlaub()`, `planungLaden()`, `scope()`, `zeigeAnstellungImInfo()`

**Dateien:** `api-backend/booking/termin-planung.js`, `api-backend/dsgvo/fristen.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/server.js`, `dashboard.js`, `module/abwesenheit-team.js`, `module/abwesenheit.js`, `module/ehemalige-mitarbeiter.js`, `module/mein-urlaub.js`, `module/planung-bruecke.js`, `module/ueberblick-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `trip_history`

8 Spalten · Status: fremd
Warum: Fremdprojekt, Gegenstück zu `trip_plans`.

### `trip_plans`

15 Spalten · Status: fremd
Warum: Fremdprojekt (Reiseplanung). Nicht mit dem Fahrtenbuch (`fahrten`) verwechseln — das ist unseres.

### `ueberweisungen`

9 Spalten · Status: aktiv
Warum: Überweisung an einen anderen Behandler, dokumentiert an der Akte.

**Schreibt (3):** `current()` [insert] — module/patient-ueberweisung-upload.js:23 · `erstelleUeberweisungUpload()` [insert] — module/patient-ueberweisung-upload.js:15 · `upload()` [insert] — module/patient-ueberweisung-upload.js:21

**Liest (1):** `loadPatientDetailUeberweisung()`

**Dateien:** `dashboard.js`, `module/patient-ueberweisung-upload.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `user_credits`

6 Spalten · Status: fremd
Warum: Fremdprojekt (Guthabenmodell). Praxura rechnet über Stripe ab, nicht über Credits.

### `user_preferences`

5 Spalten · Status: aktiv
Warum: Pro Nutzer merkbare Oberflächen-Zustände (gewählter Standort, Kalenderansicht, Mitarbeiterfilter) gehören nicht in `profiles` — das ist die fachliche Stammdatentabelle.

**Schreibt (2):** `saveUserPref()` [upsert] — dashboard.js:10852 · `switchBusiness()` [upsert] — dashboard.js:12538

**Liest (2):** `bootBusinessSwitcher()`, `bootScheduleViewToggle()`

**Dateien:** `api-backend/server.js`, `api/stripe/webhook.js`, `dashboard.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `vehicles`

11 Spalten · Status: aktiv
Warum: Fahrzeugstamm zum Fahrtenbuch; Kilometerstände und Kennzeichen gehören nicht an die einzelne Fahrt.

**Schreibt (2):** `loescheFahrzeug()` [delete] — dashboard.js:13523 · `saveVehicleEditCore()` [insert/update] — dashboard.js:13585

**Liest (3):** `loadVehiclesForPicker()`, `saveFahrtEndHandler()`, `saveFahrtStartHandler()`

**Dateien:** `dashboard.js`, `module/fahrtenbuch-ansicht.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `warteliste`

19 Spalten · Status: aktiv
Warum: Wenn nichts frei ist, soll der Wunsch nicht verlorengehen. Wird beim Freiwerden eines Slots gegen die Wunschzeiten gematcht.

**Schreibt (2):** `initWlModal()` [insert/update] — dashboard.js:14258 · `loescheWlEintrag()` [delete] — dashboard.js:14294

**Liest (4):** `ladeUeberblickAnsicht()`, `loadWarteliste()`, `lueckeAbgleichen()`, `scope()`

**Dateien:** `api-backend/billing/api/warteliste.routes.js`, `dashboard.js`, `module/ueberblick-ansicht.js`, `module/warteliste-nachruecker.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `working_hours`

9 Spalten · Status: aktiv
Warum: Regelarbeitszeit je Mitarbeiter und Standort — die Grundlage jeder Slot-Berechnung.

**Schreibt (3):** `bindHours()` [delete/insert] — onboarding.js:873 · `loadEmpHours()` [upsert] — dashboard.js:9057 · `speichere()` [upsert] — module/verfuegbarkeit-ansicht.js:163

**Liest (23):** `berechneTage()`, `entferneBreite()`, `entferneModalBreite()`, `ersatz()`, `formularHtml()`, `horizonDays()`, `inArbeitszeit()`, `initTerminModalPicker()`, `ladeArbeitstage()`, `ladeMonat()`, `ladeMonatsTage()`, `ladeMonatsTage()`, `ladeVerfuegbarkeit()`, `ladeWoche()`, `oeffneAbwesenheitAssistent()`, `oeffneAnfrageBearbeiten()`, `oeffneVerfuegbarkeit()`, `oeffneWartelisteEinbuchen()`, `planungLaden()`, `renderBookingCalendar()` … +3

**Dateien:** `api-backend/booking/termin-planung.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/routes/mitarbeiter-zugang.js`, `api-backend/server.js`, `api/stripe/webhook.js`, `booking.js`, `dashboard.js`, `module/abwesenheit-termine.js`, `module/anfrage-bearbeiten.js`, `module/anstellung.js`, `module/kalender-verfuegbarkeit.js`, `module/termin-folge.js`, `module/termin-modal-picker.js`, `module/verfuegbarkeit-ansicht.js`, `module/warteliste-einbuchen.js`, `onboarding.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `zaa_fehler`

11 Spalten · Status: aktiv
Warum: Absetzungen und Fehlermeldungen der Kasse aus der ZAA-Rückmeldung, samt Übersetzung und Lösungshinweis. Roh sind die Codes für einen Therapeuten unlesbar.

**Liest (1):** `ladeZaaZeilen()`

**Dateien:** `module/zaa-fehler.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `zaa_import`

3 Spalten · Status: geplant — Schema fertig und getestet, Backendpfad hinter Flag (Standard aus).
Warum: Dieselbe ZAA-Datei zweimal hochgeladen darf nichts ändern. `zaa_fehler_anwenden` ersetzt den Fehlerbestand vollständig; ein Wiederholungsupload verschob bisher `absetzung_am` und `zaa_uploaded_at`. Eine Zeile = „diese Datei (SHA-256) ist für diese Abrechnung angewandt". Eine andere, spätere Datei wird normal angewandt.

### `zuzahlung_befreiung`

15 Spalten · Status: aktiv
Warum: Befreiungsausweise. Ob ein Patient zuzahlungsfrei ist, entscheidet über den abrechenbaren Betrag und darf nicht als Häkchen an der Verordnung hängen — es gilt zeitraumbezogen.

**Schreibt (1):** `oeffneBefreiungsFormular()` [update/upsert] — module/zuzahlung-befreiung.js:175

**Liest (6):** `haengeBefreiungenAn()`, `ladeBefreiungen()`, `ladeVorjahresBefreiungHinweis()`, `loadPatientDetailRezepte()`, `openBookingActionModal()`, `patient()`

**Dateien:** `api-backend/billing/zuzahlung/tagesstatus.js`, `dashboard.js`, `module/zuzahlung-befreiung.js`

**Module:** abrechnung, anamnese, anfragen, b2b, b2c, bkActionArrivedBtn, bkActionFahrtEndBtn, bkActionFahrtStartBtn, bkActionHbCopyBtn, doctors, fahrtenbuch, fbFahrtenExportCsv, fbFahrtenExportProt, fbFahrtenExportVerz, fbVehicleAddBtn, feSaveBtn, feedback, fsAddVehicleBtn, fsSaveBtn, fussstatus, hours, kim, kunden, mahnwesen, notizen, overview, patientDetailModal, podologie-billing, rechnungen, rezeptModal, services, settings, statistik, team, vehEditSaveBtn, verordnungen, vorlagen, warteliste

### `zuzahlung_befreiung_historie`

17 Spalten · Status: aktiv
Warum: `zuzahlung_befreiung` ist ein Beleg und wird überschrieben (eine Zeile je Patient und Jahr). Jede alte Fassung muss mit Verfasser und Zeitpunkt erhalten bleiben (DSGVO-Audit B-02b).

### `zuzahlung_guthaben`

13 Spalten · Status: aktiv
Warum: Hat der Patient im Voraus für 6 Einheiten gezahlt und bricht nach 3 ab, liegt Geld zuviel in der Praxis. Statt es auszuzahlen, soll es auf die nächste Verordnung angerechnet werden. Das Guthaben gehört dem Patienten, nicht der Verordnung — deshalb eigene Tabelle mit `patient_id` und nicht eine Spalte am Rezept.

**Liest (1):** `ladeVorrangquellen()`

**Dateien:** `api-backend/billing/api/zuzahlung.routes.js`, `api-backend/billing/zuzahlung/verordnung-soll.js`

### `zuzahlung_korrekturen`

15 Spalten · Status: aktiv
Warum: Der geforderte Zuzahlungsbetrag darf sich ändern (Patient bricht nach 3 von 6 Einheiten ab), aber nicht stillschweigend — es ist Geld und es ist GoBD. Diese Tabelle hält je Änderung fest: wer, wann, alter Wert, neuer Wert, Grund. Eine Spalte an `prescriptions` hätte bei der zweiten Korrektur die erste Begründung überschrieben, also genau das, was hier verhindert werden soll.

**Liest (2):** `ladeKorrekturen()`, `ladeVorrangquellen()`

**Dateien:** `api-backend/billing/api/mahnwesen.routes.js`, `api-backend/billing/api/zuzahlung.routes.js`, `api-backend/billing/zuzahlung/verordnung-soll.js`


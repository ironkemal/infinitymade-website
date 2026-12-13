# `db/entwuerfe/` — Statuskarte & Duplikatschutz (Stand 13.12.2026)

Dieser Ordner enthält historische oder vorgemerkte SQL- und Konzept-Entwürfe. **Er ist keine aktive Schemaquelle.**

- **Aktive Migrationskette:** ausschließlich `api-backend/db/migrations/` (Stand `13.12.2026`: bis `0179_paket2b_storno_und_zahlung.sql`).
- **Aktueller Strukturstand:** `db/SCHEMA.sql` und `db/SCHEMA-RLS.sql` (Zweck und Historie in `db/REGISTER.md`).
- **Regel gegen Doppelarbeit:** Bereits übernommene Entwürfe nicht erneut einbauen. Löschen oder Archivieren dieser Dateien erfolgt ausschließlich nach ausdrücklichem Melih-GO.

## Status-Übersicht aller 10 Dateien (`db-ustasi`-Abgleich 13.12.2026)

| Dateiname | Thema | Status (13.12.2026) | Aktive Migration / Blocker | Hinweis für Agenten |
| :--- | :--- | :--- | :--- | :--- |
| `0112_prescriptions_entlassmanagement.sql` | Entlassmanagement-Felder auf `prescriptions` | ✅ **erledigt & live** | `api-backend/db/migrations/0112_prescriptions_entlassmanagement.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `0180_rechnung_abschluss_e6.sql` | Ops #419 B-08/B-10 Phase 1: Abschluss-RPC `rechnung_abschliessen`, Rechnungsnummer erst beim Abschluss (E6, privat/selbstzahler/bg), Ausstellungsdatum + Snapshot-Pflicht im Trigger, Journaltext mit Nummer | 🟡 **OFFEN (wartet auf Live-SQL-GO)** | Test `api-backend/db/tests/0180_rechnung_abschluss.test.sql`; Berater db-ustasi/fonksiyon-ustasi/onprem (O-285)/guvenlik (K-0180) 13.12.2026 | Vor Anwendung Vollkette grün; danach nach `migrations/` verschieben, `run_t`-Zeile in `tools/db-vollkette/vollkette-pg17.sh`, Zähler messen. |
| `0133_time_offs_rls_schliessen.sql` | Strenge RLS-Policies auf `time_offs` (Stufe 2; ersetzt `time_offs_mandant` in `db/SCHEMA-RLS.sql`) | 🔴 **OFFEN (akuter Datenschutz-/RLS-Fix)** | Nummer `0133` übersprungen → bei Übernahme nächste freie Nr. (`0181+`, 0180 vergeben an #419) vergeben. **Harte Konsey-Auflagen** (`konsey/tutanak/2026-11-29-ausfall-melden.md`): `:stable`-Rollout Frontend+API derselben Revision, 72 h Soak, `O-222`, Altzeilenprüfung mit GO. | **Einziger echter offener Entwurf!** Nicht als erledigt behandeln und nicht vor Erfüllung aller Auflagen live anwenden. |
| `2026-11-07-physio-abrechnung.md` | Konzeptnotiz Physio-Abrechnung | ✅ **erledigt / überholt** | Umgesetzt durch `0112`–`0115` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `2026-11-07-physio-publikation.md` | Konzeptnotiz Physio-Publikation | ✅ **erledigt / überholt** | Umgesetzt durch `0113_physio_publikation_v1.sql` + `0160_physio_publikation_40001_entkopplung.sql` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `physio-publikation-v1.sql` | SQL-Entwurf Physio-Publikation | ✅ **erledigt & live** | `api-backend/db/migrations/0113_physio_publikation_v1.sql` (erweitert durch `0160`) | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `physio-storage-direktzugriff.sql` | Storage-Policy Physio-Direktzugriff | ✅ **erledigt & live** | `api-backend/db/migrations/0115_physio_storage_direktzugriff.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil1.sql` | Rechnungsrechte Teil 1 (inaktive Mitarbeitende / Sperren) | ✅ **erledigt & live** | `api-backend/db/migrations/0120_rechnungsrechte_teil1.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil2-modulrecht.sql` | Rechnungsrechte Teil 2 (Modulrecht `abrechnung`) | ✅ **erledigt & live** | `api-backend/db/migrations/0121_rechnungen_modulrecht.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `zaa-import-idempotenz.sql` | Idempotenz für ZAA-Import | ✅ **erledigt & live** | `api-backend/db/migrations/0114_zaa_import_idempotenz.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |

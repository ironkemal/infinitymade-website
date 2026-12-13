# `db/entwuerfe/` — Statuskarte & Duplikatschutz (Stand 13.12.2026)

Dieser Ordner enthält historische oder vorgemerkte SQL- und Konzept-Entwürfe. **Er ist keine aktive Schemaquelle.**

- **Aktive Migrationskette:** ausschließlich `api-backend/db/migrations/` (Stand `13.12.2026`: bis `0178_leistung_online_buchbar.sql`).
- **Aktueller Strukturstand:** `db/SCHEMA.sql` und `db/SCHEMA-RLS.sql` (Zweck und Historie in `db/REGISTER.md`).
- **Regel gegen Doppelarbeit:** Bereits übernommene Entwürfe nicht erneut einbauen. Löschen oder Archivieren dieser Dateien erfolgt ausschließlich nach ausdrücklichem Melih-GO.

## Status-Übersicht aller 10 Dateien (`db-ustasi`-Abgleich 13.12.2026)

| Dateiname | Thema | Status (13.12.2026) | Aktive Migration / Blocker | Hinweis für Agenten |
| :--- | :--- | :--- | :--- | :--- |
| `0179_paket2b_storno_und_zahlung.sql` | Ops #419 Paket 2B: GoBD-Rechnungsstorno (`rechnung_stornieren`), atomares Zahlungsstorno (`rechnung_zahlung_stornieren`), `rechnung_zahlung_buchen` `draft->sent` + `beleg_id` | 🟡 **OFFEN (bereit für Live-SQL-GO)** | O-129: wartet auf Live-SQL-GO; danach Umzug nach `api-backend/db/migrations/0179_paket2b_storno_und_zahlung.sql` + `erwartete-zaehler.json` (`fonksiyon` 194→196) + `db/SCHEMA*.sql`. | Konsey-freigegeben (`konsey/KARARLAR.md`, 13.12.2026). Nach Live-Apply in aktive Kette übernehmen. |
| `0112_prescriptions_entlassmanagement.sql` | Entlassmanagement-Felder auf `prescriptions` | ✅ **erledigt & live** | `api-backend/db/migrations/0112_prescriptions_entlassmanagement.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `0133_time_offs_rls_schliessen.sql` | Strenge RLS-Policies auf `time_offs` (Stufe 2; ersetzt `time_offs_mandant` in `db/SCHEMA-RLS.sql`) | 🔴 **OFFEN (akuter Datenschutz-/RLS-Fix)** | Nummer `0133` übersprungen → bei Übernahme nächste freie Nr. (`0179+`) vergeben. **Harte Konsey-Auflagen** (`konsey/tutanak/2026-11-29-ausfall-melden.md`): `:stable`-Rollout Frontend+API derselben Revision, 72 h Soak, `O-222`, Altzeilenprüfung mit GO. | **Einziger echter offener Entwurf!** Nicht als erledigt behandeln und nicht vor Erfüllung aller Auflagen live anwenden. |
| `2026-11-07-physio-abrechnung.md` | Konzeptnotiz Physio-Abrechnung | ✅ **erledigt / überholt** | Umgesetzt durch `0112`–`0115` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `2026-11-07-physio-publikation.md` | Konzeptnotiz Physio-Publikation | ✅ **erledigt / überholt** | Umgesetzt durch `0113_physio_publikation_v1.sql` + `0160_physio_publikation_40001_entkopplung.sql` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `physio-publikation-v1.sql` | SQL-Entwurf Physio-Publikation | ✅ **erledigt & live** | `api-backend/db/migrations/0113_physio_publikation_v1.sql` (erweitert durch `0160`) | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `physio-storage-direktzugriff.sql` | Storage-Policy Physio-Direktzugriff | ✅ **erledigt & live** | `api-backend/db/migrations/0115_physio_storage_direktzugriff.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil1.sql` | Rechnungsrechte Teil 1 (inaktive Mitarbeitende / Sperren) | ✅ **erledigt & live** | `api-backend/db/migrations/0120_rechnungsrechte_teil1.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil2-modulrecht.sql` | Rechnungsrechte Teil 2 (Modulrecht `abrechnung`) | ✅ **erledigt & live** | `api-backend/db/migrations/0121_rechnungen_modulrecht.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `zaa-import-idempotenz.sql` | Idempotenz für ZAA-Import | ✅ **erledigt & live** | `api-backend/db/migrations/0114_zaa_import_idempotenz.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |

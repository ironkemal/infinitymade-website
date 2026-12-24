# `db/entwuerfe/` — Statuskarte & Duplikatschutz (Stand 13.12.2026)

Dieser Ordner enthält historische oder vorgemerkte SQL- und Konzept-Entwürfe. **Er ist keine aktive Schemaquelle.**

- **Aktive Migrationskette:** ausschließlich `api-backend/db/migrations/` (Stand `14.12.2026`: bis `0185_nicht_erschienen_atomar.sql`).
- **Aktueller Strukturstand:** `db/SCHEMA.sql` und `db/SCHEMA-RLS.sql` (Zweck und Historie in `db/REGISTER.md`).
- **Regel gegen Doppelarbeit:** Bereits übernommene Entwürfe nicht erneut einbauen. Löschen oder Archivieren dieser Dateien erfolgt ausschließlich nach ausdrücklichem Melih-GO.

## Status-Übersicht aller 9 Dateien (`db-ustasi`-Abgleich 13.12.2026)

| Dateiname | Thema | Status (13.12.2026) | Aktive Migration / Blocker | Hinweis für Agenten |
| :--- | :--- | :--- | :--- | :--- |
| `0112_prescriptions_entlassmanagement.sql` | Entlassmanagement-Felder auf `prescriptions` | ✅ **erledigt & live** | `api-backend/db/migrations/0112_prescriptions_entlassmanagement.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `0133_time_offs_rls_schliessen.sql` | Strenge RLS-Policies auf `time_offs` (Stufe 2; ersetzt `time_offs_mandant` in `db/SCHEMA-RLS.sql`) | 🔴 **OFFEN (akuter Datenschutz-/RLS-Fix)** | Nummer `0133` übersprungen → bei Übernahme nächste freie Nr. (`0186+`, 0180 bis 0185 vergeben) vergeben. **Harte Konsey-Auflagen** (`konsey/tutanak/2026-11-29-ausfall-melden.md`): `:stable`-Rollout Frontend+API derselben Revision, 72 h Soak, `O-222`, Altzeilenprüfung mit GO. | **Einziger echter offener Entwurf!** Nicht als erledigt behandeln und nicht vor Erfüllung aller Auflagen live anwenden. |
| `2026-11-07-physio-abrechnung.md` | Konzeptnotiz Physio-Abrechnung | ✅ **erledigt / überholt** | Umgesetzt durch `0112`–`0115` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `2026-11-07-physio-publikation.md` | Konzeptnotiz Physio-Publikation | ✅ **erledigt / überholt** | Umgesetzt durch `0113_physio_publikation_v1.sql` + `0160_physio_publikation_40001_entkopplung.sql` | Nur noch historische Kontextnotiz; keine offenen SQL-Aufgaben. |
| `physio-publikation-v1.sql` | SQL-Entwurf Physio-Publikation | ✅ **erledigt & live** | `api-backend/db/migrations/0113_physio_publikation_v1.sql` (erweitert durch `0160`) | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `physio-storage-direktzugriff.sql` | Storage-Policy Physio-Direktzugriff | ✅ **erledigt & live** | `api-backend/db/migrations/0115_physio_storage_direktzugriff.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil1.sql` | Rechnungsrechte Teil 1 (inaktive Mitarbeitende / Sperren) | ✅ **erledigt & live** | `api-backend/db/migrations/0120_rechnungsrechte_teil1.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `rechnungsrechte-teil2-modulrecht.sql` | Rechnungsrechte Teil 2 (Modulrecht `abrechnung`) | ✅ **erledigt & live** | `api-backend/db/migrations/0121_rechnungen_modulrecht.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `zaa-import-idempotenz.sql` | Idempotenz für ZAA-Import | ✅ **erledigt & live** | `api-backend/db/migrations/0114_zaa_import_idempotenz.sql` | Nicht erneut anwenden; Löschen/Archivieren nur nach GO. |
| `0190_seed_heilmittel_katalog_ergo_logo.sql` | 59 Katalogzeilen Ergotherapie/Logopädie für `heilmittel_katalog` (nur Daten) | 🟡 **OFFEN (Stand 23.12.2026)** | Wartet auf GO für die Live-Anwendung; Nummer `0190` ist dafür reserviert. | In Wegwerf-PostgreSQL zweimal angewandt (Kette bis 0190 grün). Übernahmeschritte im Dateikopf. |
| `0193_ergo_befund_schiene_ort.sql` | Befund-Bereich (`physio_befunde.fachbereich`), Ergo-Angaben an Verordnung, Patient und Sitzung | 🟡 **OFFEN (Stand 24.12.2026)** | Wartet auf GO für die Live-Anwendung; Nummer beim Einsortieren neu vergeben. Texte und Reihenfolge unten. | ⛔ **Code der Scheibe E4b erst pushen, wenn 0193 live ist** (die Leser filtern auf `fachbereich`). |

## 0193: beim Einsortieren mitnehmen

Vorlage: `onprem-1` (24.12.2026). Jetzt bewusst nicht geändert, sonst würde `klassifikation.test.js` rot.

**Reihenfolge:** Migration live → `SCHEMA.sql`/`SCHEMA-RLS.sql` neu erzeugen → erst dann den Code pushen.
Migrationsdatei mit eigener Zeile `-- SaaS: angewandt TT.MM.JJJJ` am Zeilenanfang (O-129).

**`api-backend/dsgvo/klassifikation.js`, `TABELLEN`, Eintrag `physio_befunde`, `anmerkung`:**

> Befund (Erst/Zwischen/Abschluss) der Bereiche Physio, Ergo und Logo (Spalte `fachbereich`; der Tabellenname ist historisch), versioniert und unveraenderlich; Ergo-Befunde enthalten Anliegen, Betaetigungsprobleme, Ziele und ggf. Angaben zur Psyche als Freitext; Physio-Messwerte liegen in messreihen

`LEAD_BEZUEGE` bleibt (`physio_befunde`, `lead_id`). Neue Spalten an `prescriptions`, `leads` und
`prescription_sessions` sind über `select *` im Export enthalten.
`api-backend/dsgvo/loeschen.js`: `behandlungsort: null` in den Minimalsatz des Patienten.

**`db/REGISTER.md`, neue „Achtung“-Zeilen:**

- `physio_befunde`: **Bereich (0193):** `fachbereich` = `physio | ergo | logo`, Vorgabe `physio` (Altzeilen und alte Programmstände). Jeder Leser filtert darauf (`module/physio-befund.js` `ordneBefunde`, `api-backend/lib/therapiebericht.js` über `befundBereich`), der Schreiber setzt ihn ausdrücklich. `eintrag_id` gehört fest zu Mandant, Patient und Bereich; die Prüfung steht hinter `pg_advisory_xact_lock` auf `eintrag_id`. Grenze: die Funktion ist `SECURITY INVOKER`, unter RLS sieht sie fremde Mandanten nicht; dieselbe `eintrag_id` in zwei Mandanten wird dort nicht abgelehnt (ohne Folgen für die Daten, alle Leser und Indizes gehen über `owner_id`).
- `prescriptions`: **0193:** `therapieplan` (nur Blanko, geplant, nie Abrechnungsmenge), `schienen` (Rechnungsgrundlage), `verordner_art`, `vorbehandlung_extern`; nach Belegnummer bzw. externer Abrechnung festgeschrieben (`prescriptions_zusatz_festschreibung`).
- `leads`: **0193:** `behandlungsort` = abweichender Behandlungsort als Freitext (keine Personen, kein Telefon).
- `prescription_sessions`: **0193:** `unterschrift_durch`, `unterschrift_name` = Vermerk zur Papierunterschrift.

**Außerdem:** `erwartete-zaehler.json` (0193 allein: +1 Funktion, +1 Trigger; zusammen mit 0194/0210 laut `onprem-1`),
`db/NUTZUNG.*`, DB-Test nach `api-backend/db/tests/`, Eintrag in `onprem/REGISTER.md`.

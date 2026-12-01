---
titel: Pakete 1–3B umgesetzt — Typecheck, On-Prem-Härtung, Abwesenheit/Serien & Ausfall melden (Option B klein)
typ: sitzung
angelegt: 2026-12-01
tags: [sitzung, typecheck, onprem, abwesenheit, ausfall-melden, konsey, dsgvo, pg17]
---

# Pakete 1–3B: Typecheck, On-Prem-Härtung, Abwesenheit/Serien & Ausfall melden

Ausgangspunkt war der Abgleich der lokal lösbaren offenen Aufgaben aus [[2026-11-11_offene-punkte-wiederaufnahme]], `onprem/REGISTER.md` und dem Konsey-Beschluss `konsey/tutanak/2026-11-29-ausfall-melden.md`. Alle vier Pakete (1, 2, 3A, 3B) wurden lokal auf `main` umgesetzt, mit Unit-, Browser- und PostgreSQL-17.11-Nachweisen geprüft und lokal committet. **Es erfolgte kein `git push`, kein Deploy und keine Änderung an der Live-Datenbank.**

## Status-Trennung (ehrlich)

| Bereich | Stand | Nachweis |
|---|---|---|
| Paket 1 (Typecheck & Bekçi-Test 47) | **lokal umgesetzt & lokal geprüft** | `npm run typecheck` `0` Fehler; `tools/bekci-ajan/cli.test.js` `56/56` |
| Paket 2 (On-Prem `O-222`, `O-247`–`O-249`, `O-254`, `O-259`) | **lokal umgesetzt & lokal geprüft** | `tools/onprem-*.test.js` + `api-backend/tools/*.test.js` `161/161`; `lizenzen-erzeugen.mjs --nur-lock` `172` Pakete ok; `onprem/manifest.json` aktualisiert |
| Paket 3A (Serienvorschlag `abwesendAm`, Typ `abwesend`/Dialog, Standort-Vertretung) | **lokal umgesetzt & lokal geprüft** | `termin-pruefung.test.js` `15/15`; Frontend- & Browser-Probe `abwesenheit-rechte-probe.mjs` `15/15` |
| Paket 3B (Ausfall melden Option B klein, DSGVO, TOM/VVT, SQL-Entwürfe) | **lokal umgesetzt & lokal geprüft** (DB-Funktion bewusst bis RLS-Schließung gesperrt) | PG 17.11 Vollkette `0000`..`0138` + Entwürfe `PASS 0..10`; Backend/DSGVO `50/50`; Frontend `21/21` |
| Gesamtverifikation | **lokal geprüft** | `npm test` `6.583` bestanden (`0` Fehler, `6` skipped, `3` bewusste TODOs); `npm run typecheck` `0` Fehler; `8/8` Playwright-Probes grün; `funktionen/INDEX.*` `6.281` Funktionen / `789` Dateien |
| Push, Deploy, Live-SQL, Box-/Geräteabnahmen | **offen (wartet auf GO / Hardware / extern)** | siehe Abschnitt „Bewusst offen“ |

---

## Paket 1 — Typecheck auf 0 & Bekçi-Test 47 (`edcef0af`)

- **Ursache:** 11 Typecheck-Fehler in `api-backend/ai/router.js`, `api-backend/booking/approve-handler.test.js`, `module/app-installieren.js` und `module/support-kontakt.js`; dazu ein wochentagsabhängiger Test 47 in `tools/bekci-ajan/cli.test.js` (schlug montags fehl, weil `new Date()` ohne deterministische Uhrzeit lief).
- **Umsetzung:**
  - Fehlende DOM-/Event-Typen in `module/globals.d.ts` ergänzt und JSDoc-/Signaturfehler in den 4 Dateien korrigiert.
  - `tools/bekci-ajan/cli.mjs` um den optionalen Testparameter `--simdi=<ISO>` erweitert; Test 47 auf festen Mittwoch (`2026-11-25T10:00:00Z`) fixiert und Test 47b für die explizite Montags-Randlage ergänzt.

## Paket 2 — On-Prem-Härtung (`ab1a597d`)

- **`O-222` (Revisions-Paarprüfung & Lizenz-Gate):**
  - `.github/workflows/publish-calendar-api.yml` und `.github/workflows/publish-frontend.yml` schreiben `org.opencontainers.image.revision` konsistent.
  - `onprem/update.sh` vergleicht nach dem Pull die OCI-Revisionen beider Images; bei Abweichung folgt automatischer Rollback und Meldung `revision_abweichung` (ergänzt in `onprem/lib-ip.sh` und `api-backend/setup/update-alarm-mail.mjs`).
  - `api-backend/tools/lizenzen-erzeugen.mjs` erhielt `paketeAusLock()` + `--nur-lock`; `tools/check-onprem.sh` prüft damit im Pre-Commit-Gate die gestagte `api-backend/package-lock.json` gegen die Lizenzliste (`172` Pakete auf dem realen Lockfile geprüft).
- **`O-248` (Postgres-Major-Laufzeitprüfung):**
  - Das Repo-Gate in `tools/check-onprem.sh` bestand bereits; neu hinzugekommen ist Schritt 7b in `onprem/update.sh`, der zur Laufzeit die Hauptversion des laufenden Containers mit der Zielversion abgleicht und vor einem fremden Major-Sprung stoppt.
- **`O-249` (Docker-/Compose-Mindestversionen):**
  - `onprem/install.sh` und `onprem/update.sh` prüfen Docker `>= 24.0.0` und Compose `>= 2.20.0`; `onprem/lib-ip.sh` meldet `docker_version` und `compose_version` in `praxura-stand.json`.
- **`O-254` & `O-259` & Registerabgleich:**
  - `onprem/KURULUM.md` für Weg C auf Hetzner CPX22 (`2 vCPU / 4 GB RAM + 2 GB Swap`) und ausdrückliche Standortwahl `NBG1`/`FSN1` (kein stilles `HEL1`) präzisiert.
  - `onprem/.env.template` setzt `AI_BYOK_ALLOWED=0` standardmäßig.
  - `onprem/manifest.json` per `node tools/onprem-manifest.mjs` erneuert; `onprem/REGISTER.md` für `O-222`, `O-247` (Logging-Limits waren in `onprem/docker-compose.yml` bereits auf allen 9 Diensten aktiv), `O-248`, `O-249`, `O-254` und `O-259` synchronisiert; neue Tests in `tools/onprem-haertung.test.js` (in `jsconfig.json`).

## Paket 3A — Abwesenheiten, Serienvorschlag & Vertretung (`afc9ace5`, `69fb6af8`)

- **Serienvorschlag (`api-backend/server.js`, `api-backend/booking/termin-pruefung.js`):** Beide rohen String-Vergleiche (`t.start_date <= dateStr`) durch `abwesendAm()` ersetzt und `abwesendAm()` gegen `NaN`/ungültige Datumsangaben gehärtet.
- **Anzeige & Dialog (`module/abwesenheit.js`, `module/ueberblick-listen.js`, `dashboard.html`, `dashboard.js`):** Einheitlicher Helfer `abwesenheitTypLabel()` ergänzt (`abwesend` → `Abwesend`, leer/unbekannt defensiv behandelt); `#leaveType`-Auswahl im Kalender-Abwesenheitsdialog statt stillschweigendem Default `urlaub`; Cache-Buster `?v=20261201ab1` synchron in allen Importstellen (inkl. Browser-Probe) nachgezogen.
- **Vertretungssuche (`module/abwesenheit-termine.js`):** Standort-Filter und `imZeitfenster()`-Standortplanprüfung in `findeFreieVertreter()` ergänzt; im Zuge von Paket 3B wurde zusätzlich der Tabellenname `employee_businesses` auf die echte Schema-Tabelle `employee_business_assignments` korrigiert.
- **Nachzug aus Vollsuite (`69fb6af8`):** `module/anstellung-inhaber.test.js` injiziert nun `abwesenheitTypLabel` in den VM-Kontext für `loadEmpUrlaubSection`.

## Paket 3B — Ausfall melden (Option B klein, Konsey 29.11.2026) (`143d2184`)

Umgesetzt strikt nach `konsey/tutanak/2026-11-29-ausfall-melden.md` (inkl. harter Vetos von `legal-de` und `guvenlik`):

- **SQL-Entwürfe in `db/entwuerfe/` (O-129 gewahrt — nichts in `api-backend/db/migrations/`):**
  - `db/entwuerfe/ausfall_melden_additiv.sql`: erweitert `time_offs_type_check` um `'abwesend'`, ergänzt `gemeldet_von`/`gemeldet_am`, partiellen Unique-Index `idx_time_offs_ausfall_meldung_tag` und die atomare `SECURITY DEFINER`-Funktion `public.ausfall_melden_speichern(...)` (`SET search_path = ''`, Advisory Lock, Aktiv-/Austrittsprüfung über `mitarbeiter_anstellung.austritt_am`, Einzelfreigabe über `employee_scope_overrides` an **allen** Standorten der Zielperson ohne Gruppenvererbung, Berliner Tagesgrenzen, Wiederholungssperre aus `data_access_log`, 24h-Limits `5/Melder` & `15/Mandant`, atomarer Eintrag in `time_offs` + datensparsames `data_access_log`). **`REVOKE ALL` inkl. `service_role` hält die Funktion technisch gesperrt.**
  - `db/entwuerfe/0133_time_offs_rls_schliessen.sql`: Kommentar an Stand `0138` angepasst; erteilt erst nach Schließung der `time_offs`-RLS bedingt `GRANT EXECUTE` ausschließlich an `service_role`.
  - **PG-17.11-Nachweis (`api-backend/db/tests/ausfall-melden-und-rls.test.sql`):** Offline gegen Wegwerf-`postgres:17.11` (`--pull=never --network none`) nach vollständiger Migrationskette `0000`..`0138` (`137` Migrationen) gelaufen — **`PASS 0`** (Sperre für `service_role`/`authenticated`/`anon` vor RLS-Schließung) sowie **`PASS 1`..`PASS 10`** (RLS-Grenzen, 9 Negativfälle, atomarer Positivfall, Wiederholungssperre nach Löschen, Sperre-Aufhebung durch Inhaber, 24h-Melder-Limit) vollständig bestanden.
- **Backend (`api-backend/lib/ausfall-melden.js`, `api-backend/routes/ausfall-melden.js`, `api-backend/server.js`):**
  - Berliner Tagberechnung (`berechneAusfallTage`, `pruefeArbeitstag` inkl. Schließ-/Sondertage, DST, Zwei-Standorte-Szenario und Fail-Closed ohne Inhaber-Fallback), Anrufliste ab jetzt mit Markierung laufender Termine.
  - Endpunkte `GET /berechtigung`, `GET /tage`, `POST /ausfall-melden` (strikt RPC-only, bei gesperrter Funktion HTTP `503` ohne Direkt-Insert-Fallback), `GET /offen`, `POST /:id/pruefen`, `POST /sperre-aufheben`.
  - **Architektur-Erkenntnis (`check-select-spalten`):** `GET /ausfall-melden/offen` liest ausschließlich bereits live vorhandene Spalten aus `time_offs` (`type='abwesend'`, `approved_at IS NULL`) und verknüpft sie über `data_access_log` (`resource='ausfall_melden'`, `action='INSERT'`). Vorteil: keine `42703`-Fehler vor Anwendung der additiven Migration, manuelle Inhaber-Einträge mit `type='abwesend'` erscheinen nicht fälschlich als Prüfhinweis, und `tools/check-select-spalten.mjs` läuft ohne Ausnahme grün.
- **Frontend (`module/ausfall-melden.js`, `dashboard.html`, `dashboard.js`):**
  - `RBAC_MODULES` (mit `ausfall_melden` als reiner Einzelfreigabe `einzelfreigabe: true`) aus `dashboard.js` ausgelagert — **`dashboard.js` schrumpfte insgesamt von `17.255` auf `17.221` Zeilen** (`tools/.dashboard-baseline` automatisch auf `17221` gesenkt).
  - Ausfall-Dialog, Anrufliste ohne Absage-/Vertretungsknöpfe und Inhaber-Prüfbanner mit striktem `legal-de`-Wortlaut (automatisch geprüft in `module/ausfall-melden.test.js`).
- **DSGVO & Compliance (`api-backend/dsgvo/klassifikation.js`, `export.js`, `fristen.js`, `compliance/TOM.md`, `compliance/VVT.md`):**
  - Mitarbeiter-Auskunft nach Art. 15 DSGVO enthält `ausfall_meldungen_protokoll` mandantengefiltert sowohl als Melder als auch als Betroffener (ohne fremde Personen-IDs).
  - Tägliche Bereinigung `bereinigeAusfallMelder` leert `time_offs.gemeldet_von` nach 12 Monaten (separat im `starteFristen`-Tick, ohne die bestehende `fristenSchritt`-Signatur zu brechen).
  - Alle 6 neuen JS-Dateien fehlerfrei in `jsconfig.json` aufgenommen.

---

## Verifikation (lokal)

- `npm run typecheck`: `0` Fehler (inkl. aller 7 neuen Dateien in `jsconfig.json`).
- `npm test`:
  - `test:frontend`: `3.335` bestanden, `0` fehlgeschlagen
  - `test:backend`: `2.396` bestanden, `0` fehlgeschlagen (`5` übersprungen, `3` bewusste TODOs)
  - `test:tools`: `723` bestanden, `0` fehlgeschlagen (`1` übersprungen)
  - `test:merkez`: `129` bestanden, `0` fehlgeschlagen
- Playwright-Browser-Probes gegen `node dev_server.cjs` (`8/8` grün): `abwesenheit-rechte-probe.mjs`, `modul-probe.mjs` (`93/93` Module), `render-probe.mjs`, `layout-probe.mjs`, `teamnamen-probe.mjs`, `standort-plan-probe.mjs` (`28/28`, `0 px` Überlauf bei `390 px`), `anwesenheit-probe.mjs`, `einstellungen-nav-probe.mjs`.
- PG 17.11 offline Vollkette: `137` Migrationen (`0000`..`0138`) + `ausfall_melden_additiv.sql` (`PASS 0`) + `0133_time_offs_rls_schliessen.sql` + `ausfall-melden-und-rls.test.sql` (`PASS 1..10`).
- Alle Pre-Commit-Gates inkl. `check-dashboard-size`, `check-namen`, `check-secrets`, `check-select-spalten`, `check-onprem`, `check-security-definer-grants`, `check-anon-grants` und `funktionskarte --check` (`6.281` Funktionen / `789` Dateien) bestanden.

## Bewusst offen (nicht lokal lösbar / wartet auf GO oder Hardware)

1. **Git Push & Live-Deploys:** Alle Commits sind rein lokal auf `main` (`edcef0af`, `ab1a597d`, `afc9ace5`, `143d2184`, `69fb6af8` + dieser Doku-Commit). Push erst nach ausdrücklichem GO von Melih.
2. **Live-SQL (SaaS & Box) für Ausfall melden:** `db/entwuerfe/ausfall_melden_additiv.sql` und `db/entwuerfe/0133_time_offs_rls_schliessen.sql` erst nach Rollout-Plan (Stufe 2 nach `:stable`-Abnahme) und GO in `api-backend/db/migrations/` überführen, anwenden und `db/SCHEMA.sql` / `db/SCHEMA-RLS.sql` / `erwartete-zaehler.json` aktualisieren.
3. **On-Prem-Hardware / echte Dienste:** 72h-`:stable`-Soak (`O-187`), K3-Abnahme, echter SMTP-Test (`O-244`), echter Azure-BYOK-Test (`O-259`), reale `docker stats`-Messung auf CPX22 (`O-254`), VPS-`.env` (`O-260`).
4. **Externe / sonstige Stränge:** ITSG-/AZE-Liveversand, physische Kamera-/Tablet-Abnahmen (Rezeptscanner/Anamnese), `praxura-app` (Play Store), Ops-Dashboard-Datenbank (`farkaejociddtgqkusvm`), Cloudflare-Pages-Umzug, TI/eVO/KIM, TP5 V22 erst zum Stichtag `01.02.2027`, Feinschliff Physio/Ergo/Logo.

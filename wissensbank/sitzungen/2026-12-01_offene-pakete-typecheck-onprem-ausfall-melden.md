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

1. **Git Push & Live-Deploys:** Pakete 1–3B (`edcef0af`..`1c460677`) wurden nach ausdrücklichem GO als `47320746` auf `origin/main` gepusht. Die Nachmittags-Commits (`51759c0d`, `79e789e5`, `cfea1330` + dieser Doku-Commit) liegen rein lokal auf `main` und warten auf Push-GO.
2. **Live-SQL (SaaS & Box) für Ausfall melden:** `db/entwuerfe/ausfall_melden_additiv.sql` und `db/entwuerfe/0133_time_offs_rls_schliessen.sql` erst nach Rollout-Plan (Stufe 2 nach `:stable`-Abnahme) und GO in `api-backend/db/migrations/` (nächste freie Nummern nach `0139` sind `0140`/`0141`) überführen, anwenden und `db/SCHEMA.sql` / `db/SCHEMA-RLS.sql` / `erwartete-zaehler.json` aktualisieren.
3. **On-Prem-Hardware / echte Dienste:** 72h-`:stable`-Soak (`O-187`), K3-Abnahme, echter SMTP-Test (`O-244`), echter Azure-BYOK-Test (`O-259`), reale `docker stats`-Messung auf CPX22 (`O-254`), VPS-`.env` (`O-260`), `O-258`/`O-257` Faz 4 (KE3-Seed / TK-DAS-Vaka durch `bekci-kostentraeger.yml` + Kemal-Freigabe), `O-123` (b) Göç-Runbook Faz 5.1 & Box-Restore-Messung, `O-220` Supabase-Stack-Bump + Box-Abnahme, `O-221` SaaS-VPS, `O-226` WSL-Ausgang, `O-262` Box-Update/Restore `0138`.
4. **Externe / sonstige Stränge:** ITSG-/AZE-Liveversand, physische Kamera-/Tablet-Abnahmen (Rezeptscanner/Anamnese), `praxura-app` (Play Store, `O-261`), Ops-Dashboard-Datenbank (`farkaejociddtgqkusvm`), Cloudflare-Pages-Umzug, TI/eVO/KIM, TP5 V22 erst zum Stichtag `01.02.2027`, Feinschliff Physio/Ergo/Logo, Entscheidung Melih zu P5/D/B1 aus `c7675d65`.

---

## Nachtrag 01.12.2026 (Nachmittag) — Widget-Probe, §302-Stand & Datenaustauschzähler, Registerabgleich

Auf Basis des aktuellen `origin/main`-Stands `85b0eb30` (inkl. Parallel-Commits `c7675d65` / `85b0eb30` mit Migration `0139_termine_je_patient.sql`) wurden alle noch lokal im Code lösbaren Restpunkte abgearbeitet:

- **`widget-probe.mjs` von `53/55` auf `55/55` repariert (`51759c0d`):**
  - `tools/browser-probe/widget-probe.mjs`: Podologie-Anliegen-Zählung an die 5 Karten aus `module/anfrage-anliegen.js` (`02e5c9f7` ergänzte `Erstgespräch`) angepasst; globale `vercel.json`-Headerprüfung an die getrennte globale `X-Frame-Options`- (`v.headers[0]`) und `Content-Security-Policy`-Regel (`v.headers[1]`, nach Einführung von `/vendor/rezept-ocr/worker.js`) angepasst.
- **§302-Datenstand & Datenaustauschzähler read-only (`O-118`, `O-120`, `O-123`, `79e789e5`):**
  - **Backend (`api-backend/billing/api/abrechnung-stand.js`, `abrechnung-stand.test.js`, `abrechnung.routes.js`):** Neuer, rein lesender Inhaber-Endpunkt `GET /api/billing/abrechnung/stand` (vor `/abrechnung/:id/...` eingehängt, geschützt über `nurInhaber`, strikt mandantengefiltert nach `owner_id = tenantId`, tolerant bei fehlender `datenaustausch_zaehler`-Tabelle). Liefert:
    - aktuellstes `quelle_stand` & `quelle` aus `kostentraeger` und `kostentraeger_annahmestellen` (`O-118`),
    - ITSG-Zertifikatsstatus inkl. `<= 60`-Tage-Vorwarnung und Ablaufstatus (`O-120`),
    - Status der lokal gebündelten ITSG-Empfängerzertifikate über `pruefeTrustAnchorFrische()` (`O-116` / `O-132`),
    - rein lesende `datenaustausch_zaehler`-Zeilen (`absender_ik`, `empfaenger_ik`, `letzte_referenz`, `letzte_transfernummer`, `aktualisiert_am`, ohne Schreib-/Zurücksetzen-Weg, `O-123`).
  - **Frontend (`module/abrechnung-stand.js`, `abrechnung-stand.test.js`, `module/abrechnung-einstellungen.js`, `dashboard.js`):** Kompakte, XSS-maskierte, Emoji-freie, rein lesende Anzeige unter *Einstellungen → Kassenabrechnung (§ 302)* (nur Inhaber, ohne fest codierte Hosts per G1/G8, `dashboard.js` wuchs um `0` Zeilen und liegt bei `17.179` Zeilen). Alle 4 neuen JS-Dateien fehlerfrei in `jsconfig.json`.
- **Register- & Entwurfsabgleich (`cfea1330`):**
  - `onprem/REGISTER.md`: Code-geprüfte Altstände ehrlich aktualisiert — `O-218 (b)` (`4ad90750`), `O-125` (`0a6b3a85`) und `O-132` (F3 Variante b `ladeEmpfaengerZertifikat` + `findeEmpfaengerZertifikatInTrustAnchors`) waren im Code bereits umgesetzt; `O-118` (`0a6b3a85` + `79e789e5`), `O-120` und `O-123` (Teil c) entsprechend nachgezogen.
  - `db/entwuerfe/ausfall_melden_additiv.sql` & `0133_time_offs_rls_schliessen.sql`: Kopfkommentare auf die nächsten freien Slots (`0140`/`0141` nach live `0139`) aktualisiert.
- **Vollverifikation Nachmittag (lokal):**
  - `npm run typecheck`: `0` Fehler.
  - `npm test`: `6.625` bestanden, `0` fehlgeschlagen (`test:frontend` `3.366/3.366`, `test:backend` `2.407` bestanden / `5` übersprungen / `3` bewusste TODOs, `test:tools` `723` bestanden / `1` übersprungen, `test:merkez` `129/129`).
  - **Alle `27/27` Browser-Probes** (`npm run probe` komplett gegen `dev_server.cjs`) grün, inkl. `widget-probe.mjs` (`55/55`), `tz-button-kontrast-probe.mjs` und `zuweiser-layout-probe.mjs`.
  - Funktionskarte frisch (`6.313` Funktionen / `794` Dateien).
  - **Nicht geprüft (offen):** Live-Deploy dieser Nachmittags-Commits, Live-Sichtprüfung auf `app.praxura.de` und auf der On-Prem-Box.

---

## Nachtrag 01.12.2026 (Abend) — Lokale On-Prem-Reste (Punkt 4: O-200/O-201, O-203, O-213 c/d, O-123 b)

Nach Push des Nachmittagsblocks (`a39a966b`) wurden die verbleibenden lokal umsetzbaren On-Prem-Reste sauber in vier Einzelcommits umgesetzt, verifiziert und in `onprem/REGISTER.md` nachgeführt:

- **`O-200` / `O-201` — Pre-Commit-Gate für Windows-Starter (`637518a1`):**
  - `tools/check-install-ps1.mjs` (auch in `jsconfig.json`) + Einbindung in `tools/check-onprem.sh` (Taban `0`): prüft gestagte `installieren/install.ps1` und `installieren/Praxura-Einrichtung.cmd` gegen UTF-8-BOM, Nicht-ASCII-Bytes (`> 127`), fehlendes `<#` sowie ungeschützte Fehlerumleitungen (`2>`) bei allen externen Programmen unter `$ErrorActionPreference = 'Stop'` (erlaubt bleiben nur die zwei `wsl.exe @args`-Helfer `WslLeise`/`WslMitFehlertext` bzw. direkt durch `Continue` + `try/finally` geklammerte Einzelaufrufe wie `powercfg`).
  - Tests in `tools/install-ps1-ascii.test.js` und Temp-Git-Repo-Gate-Test in `tools/onprem-haertung.test.js`.
- **`O-203` (2)+(3) — Merkez `admin.js liste` & Abbruch-Support-Hinweis (`63f87fa6`):**
  - `merkez/admin.js` (`formatiereIpAlter`, `bewerteBoxAktivitaet`): `node admin.js liste [--tage=14] [--nur-auffaellig]` zeigt `ip_alter` (`nie` / `<1h` / `Nh` / `Nd`) und markiert aktive Boxen ohne je gemeldete IP (`KEINE_IP(Nd)`) oder seit `>= N` Tagen still (`STILL(>=Nd)`). **Nur Markierung, keine automatische Sperrung (`iptal`), keine DB-Schemaänderung.**
  - `merkez/README.md`, `merkez/test/admin.test.js` und Support-Hinweis bei abgebrochener Einrichtung in `onprem/KURULUM.md` (§ 2.1 und § 10).
- **`O-213` (c)/(d) — Absolutes 6-GB-Speicherminimum in `update.sh` & Doku-Abgleich (`1a7d93b6`):**
  - Code-Bestandsprüfung ergab: `O-213 (b)` (zielgerichtetes `docker rmi` + `docker image prune -f` im `ok`-Pfad) und `O-213 (e)` (`speicher_voll`-Status + gedrosselte Alarm-Mail) waren bereits seit 23.11.2026 im Code.
  - Neu ergänzt: `speicher_ausreichend()` in `onprem/update.sh` erzwingt nun **mindestens 8 % UND mindestens 6 GB frei** (`df -Pk`, POSIX-portabel), `api-backend/setup/update-alarm-mail.mjs` nennt `unter 8 % oder unter 6 GB`, `onprem/manifest.json` per `node tools/onprem-manifest.mjs` erneuert, `onprem/RELEASE-STANDARD.md` und `ONPREM_MIGRATION_PLAYBOOK.md` abgeglichen, Grenzwerttests in `tools/onprem-haertung.test.js`.
- **`O-123` (b) — §302-Datenaustauschzähler-Migrations-Runbook (`47bcabe5`):**
  - Neues Runbook `onprem/DATENAUSTAUSCH-ZAEHLER-RUNBOOK.md` (Altsoftware-Wechsel, SaaS → Praxis-Box, `restore.sh`, Erprobung-Vorbereitung, Vorbedingungen, `psql`/`supabase_admin` + `service_role` Aufrufe von `datenaustausch_zaehler_vorstellen(...)`, Nachkontrolle über *Einstellungen → Abrechnung*, Sonderfall `999 → 0`) und Verweis in `onprem/KURULUM.md` § 5.
- **`O-220` bewusst zurückgestellt (kein ungetesteter Pin-Bump):**
  - Gemäß `onprem/REGISTER.md` O-220 und dem Vertrag in `onprem/.env.template:22-25` dürfen die Supabase-Stack-Versionen (`VERSION_POSTGRES` etc.) nicht ohne gemeinsame Leer- + Upgrade-Abnahme auf einer echten WSL-/x86_64-Testbox (inkl. `pg_extension`-Prüfung) hochgezogen werden, da `:beta`-Boxen `.env.template` automatisch übernehmen.
- **Vollverifikation Abend (lokal):**
  - `npm run typecheck`: `0` Fehler.
  - `npm test`: **`6.630` bestanden, `0` fehlgeschlagen** (`test:frontend` `3.366/3.366`, `test:backend` `2.407` bestanden / `5` übersprungen / `3` bewusste TODOs, `test:tools` `727` bestanden / `1` übersprungen, `test:merkez` `130/130`).
  - `sh tools/check-onprem.sh` grün; `node tools/funktionskarte.mjs --check` frisch (`6.319` Funktionen / `795` Dateien).
  - **Stand:** Alle Abend-Commits liegen lokal auf `main` (noch nicht gepusht — wartet auf Push-GO). Live-Deploy-Check, Box-Abnahmen (inkl. `O-213 (a)` `docker system df`, `O-200`/`O-201` T17 (b), `O-203 (1)` Kemal-Ops, `O-220` WSL-Stack-Upgrade) bleiben offen.

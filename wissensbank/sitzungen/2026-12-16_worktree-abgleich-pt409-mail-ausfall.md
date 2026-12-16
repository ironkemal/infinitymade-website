---
titel: Worktree-Abgleich 16.12. — PT409, Mail A1–A5, Ausfall-Nacharbeit; Prüflauf auf main
typ: sitzungsnotiz
angelegt: 2026-12-16
tags: [sitzung, aufraeumen, worktrees, pt409, migration-0160, migration-0161, migration-0162, migration-0163, migration-0143, ausfall-melden, mail, tests]
---

# Worktree-Abgleich 16.12.2026

> **Anlass:** Frage „Was ist noch offen?“. Drei lokale Worktrees galten als „fertig, nicht gepusht“. Geprüft wurde, ob ihr Inhalt inzwischen auf `origin/main` (`76ed5fbc`) und live ist.
> Keine Kundendaten, keine Secrets. Live-DB nur lesend abgefragt.
> **Kennzeichnung:** *live* = auf `origin/main` und ausgeliefert · *lokal* = committet, nicht gepusht.

## 1. Ergebnis je Worktree

| Worktree | Ergebnis | Beleg |
|---|---|---|
| `physio-40001` (`3d0dc99b`) | **überholt, live** | Entwurf = `0160_physio_publikation_40001_entkopplung.sql` (ohne Kommentare zeilengleich); Backend-Expand `PT409:<code>` in `artefakt-registry.js`; Annahme-Konflikt heute in `booking/anfrage-commit.js` (`PT409` + `40001`). O-268 steht auf „SaaS live“. |
| `mail-a1` (9 Commits bis `1e246ea8`) | **überholt, live** | Zusammengefasst in `134826bf` (07.12.). Entwürfe → `0161`–`0163`; `0162`/`0163` zeilengleich, `0161` bewusst neu auf Basis `0146` (Standort-Logik erhalten). Restliche Abweichungen nur `?v=`-Stände, Doku-Status, Weiterentwicklungen (`mail-protokoll.js` nutzt jetzt `deriveSubkey`). |
| `ausfall-nacharbeit` (`ef7059ab` + `f610c067`) | **NICHT auf main** | Live ist die andere Fassung (`143d2184`, Migration `0143` live seit 06.12.). Die Härtungen der Nacharbeit fehlen. `f610c067` ist überholt (S-73 per `0140` live). |

Methode: Für jede vom Worktree hinzugefügte Zeile geprüft, ob sie in `origin/main` vorkommt; Abweichungen einzeln gelesen. Entwürfe gegen Migrationen ohne Kommentarzeilen verglichen.

## 2. Live-Prüfung (lesend, Supabase-MCP)

- Migrationsbuch: `0160`–`0163` am 07.12., `0143` am 06.12. angewandt; höchste live `0186`.
- Alle 11 Konfliktfunktionen (9 × Physio-Publikation, `approve_booking_request_atomic`, `cancel_booking_request_atomic`) melden `PT409`, keine mehr `40001`.
- `40001` nur noch in `reserviere_eingangsbestaetigung` und `termin_mitteilungen_tagesdeckel` — reine Isolationsstufen-Wächter („braucht READ COMMITTED“), unter PostgREST nicht ausgelöst. Kein Handlungsbedarf.
- „Ausfall melden“ ist live **ausgeschaltet**: `ausfall_melden_speichern` hat für keine Rolle EXECUTE, 0 vergebene Rechte `ausfall_melden`, 0 gemeldete Zeilen in `time_offs`.

## 3. Ausfall melden — was vor dem Einschalten fehlt

Die Nacharbeit enthielt Härtungen an Route, DB-Funktion und Dialog, die auf `main` nicht enthalten sind. Einzelheiten (Rechte-/Mandantenprüfungen) stehen bewusst **nicht** hier (Repo öffentlich), sondern in der lokalen Prüfnotiz und im privaten Register. Fachlich unkritisch beschreibbar:

- **Zeitzone:** `0143` speichert den Tag als Berliner Mitternacht. Die Oberfläche speichert Abwesenheiten als `T00:00:00Z`, und `module/abwesenheit.js` (`trifftTag`) wertet in UTC aus — für alle bestehenden Einträge richtig. Von `0143` geschriebene Zeilen würden im Kalender auch den Vortag als abwesend zeigen. **Korrektur gehört in eine neue Migration (00:00 UTC), nicht in `abwesenheit.js`** (sonst verschieben sich alle Bestandsdaten). `termin-pruefung.js` (`abwesendAm`, Berlin) ist mit beiden Formaten korrekt. Live heute ohne Folge (0 Zeilen).
- **Reihenfolge der Sperre** in der DB-Funktion und Zielrollenprüfung: Nacharbeit-Entwurf ist strenger.
- Zentrale Aus-Sperre, `PGRST202` → 503, Fehler der Anrufliste sichtbar machen, Zugriffsprotokoll-Ausnahme, Race-Schutz im Dialog, Recht im Rechte-Tab nur bei eingeschalteter Funktion.
- Voraussetzung laut Beschluss weiterhin: RLS-Schließung `time_offs` (Entwurf `0133_…`, nicht live).

**Empfehlung:** nicht rebasen (Beschluss 01.12.), sondern gezielt übernehmen — als neues Paket mit neuer Migration (≥ `0188`; `0143` ist unveränderlich), Berater guvenlik, db-ustasi, onprem, fonksiyon-ustasi; Einschalten erst mit legal-de und Melihs GO. Arbeit kann warten, solange die Funktion aus ist.

## 4. Prüflauf auf sauberem `origin/main` (`76ed5fbc`)

Eigener Worktree, `node_modules` verlinkt, Port der Proben in der Wegwerfkopie auf 18093 umgestellt (Hauptordner-Server lief auf 8081).

| Suite | bestanden | fehlgeschlagen |
|---|---|---|
| typecheck | Exit 0 | 0 |
| frontend | 3.740 | 0 |
| backend | 2.979 | 0 (3 bewusste `todo` im Prüfstand) |
| tools | 819 | 0 |
| merkez | 141 | 0 |
| gezielt (ausfall/mail/anfrage/approve/physio-publikation/cancel, 33 Dateien) | 204 | 0 |
| `npm run probe` (alle Proben, inkl. 231/231 Module im Browser) | „ALLE PROBEN OK“ | 0 |

Nachgezogen nach dem Lauf: `origin/main` steht inzwischen auf `405f9840` (4 Commits einer anderen Sitzung, u. a. Rollen R1/R2). Keiner berührt Ausfall melden, Abwesenheiten, Migrationen oder Schema — Befund unverändert; der Testlauf gilt für `76ed5fbc`.

Hinweis: Mehrere Proben haben Port 8081 fest eingebaut (`layout-`, `render-`, `icd-dg-probe` u. a.) und ignorieren `REDESIGN_PORT`; ohne `.env.local` liefert `/api/config` 500 → `APP_CONFIGURATION_UNAVAILABLE` (Umgebungsfehler, kein Codefehler). Für Läufe in einer Kopie: `.env.local` verlinken und Port nur dort umstellen; `widget-probe` (18081) und `redesign-harness` (Standard 18081) dabei nicht anfassen.

## 5. Aufgeräumt

- Worktrees `physio-40001` und `mail-a1` entfernt (keine losen Dateien). Stände gesichert: `refs/sicherung/physio-40001-ende-2026-12-16`, `refs/sicherung/mail-a1-ende-2026-12-16`, zusätzlich `refs/sicherung/ausfall-nacharbeit-ende-2026-12-16`.
- `ausfall-nacharbeit` bleibt liegen (Quelle für das spätere Paket).

## 6. Parallel aktiv (nicht angefasst)

- Hauptordner: „Nicht erschienen“ für Mitarbeiter mit Kalenderrecht (uncommittet, andere Sitzung).
- Worktree `zuzahlung-rezeptart`: Zuzahlung bei Privat/Selbstzahler/BG + Migration **`0187`** (lokal). **Nächste freie Migration: `0188`.**

## Nachtrag 17.12.2026 — Ausfall-Härtung umgesetzt

Die fehlenden Punkte sind in `618ba9d3` nachgezogen (Route, Oberfläche, Zugriffsprotokoll-Ausnahme, Tests). Der SQL-Teil liegt als Entwurf ohne Nummer in `db/entwuerfe/ausfall_melden_haertung.sql`; `0188` ist inzwischen von der Zuzahlung belegt. Prüfung: `RLS=1 bash tools/db-vollkette/ausfall-melden-entwurf.sh`. Live-Anwendung, Nummer und Schema-Abbild erst vor dem Freischalten, mit GO. Funktion bleibt live aus.

# Übergabe: SaaS-Standortfreigabe

## Auftrag und Freigabe

Melih hat Migration 0153, Push und Live-Test ausdrücklich freigegeben. Scope: ausschließlich Physio-Testkonto `TEST-Physio QA`. Teststandorte nach Abschluss archivieren, nicht endgültig löschen. Keine echten Kundendaten verwenden.

## Belegter Stand

- SaaS-DB-Projekt `njvuclullotbksskpwgk` erhielt Migration `0153_standort_ops_freigabe` nach GO. Supabase-Ledger-Eintrag: `20261207195613`; eingereichte SQL-Prüfsumme: `5b1e639a6fd1eb8823ed72b506c13ef3b9591e801133efc7a23cda988c397891`.
- Direkter Post-Migration-Katalog bestätigte Schutzobjekte und Zustand: Standortkonfiguration inaktiv, RLS an, keine Client-Konfiguration, Anlage nur über Ops, geschützte Anfrage. Schemaexport und Register liegen im lokalen Feature-Commit.
- Feature-Commit `f8dcbb8e46e582732d83722e3ef5ca150a6e5354`, Eltern `007ecf37f4e81ed1200f1bc983d177ee8deab3aa`, liegt im isolierten Worktree `/tmp/praxura-release-0153.9LsCmP` auf detached HEAD. Frühere Dokumentations-Commits: `007ecf37`, `d3675d93`.
- Push, Deploy, Aktivierung des Featureschalters und Live-Abnahmetest sind **noch nicht erfolgt**. Beim letzten bekannten DB-Stand war `standort_ops_konfiguration.aktiv=false`.
- Aktuelle Worktree-Änderungen außerhalb des Commits: generierte `db/NUTZUNG.json` und `db/NUTZUNG.md`. Nicht verwerfen; auf dem integrierten Stand neu erzeugen und prüfen.
- `origin/main` ist inzwischen `9c93784d7b52e9e04a1065cb50c6f96c1b08516e`, nicht die Basis des Feature-Commits. Es enthält nachfolgende Standortmigrationen `0154`, `0155` und `0158`–`0164`. `0154`/`0155` beziehen sich auf das Ops-RPC aus 0153; im aktuellen `origin/main`-Baum fehlt aber `0153_standort_ops_freigabe.sql`. `0154` wurde laut Header live unter Ledgername `0153_standort_grenze_saas` geführt. Migrationen nicht blind sortieren, doppelt anwenden oder entfernen.
- Die Tagesnotiz `fortschritte/2026-12-07.md` hält bisherige lokale Tests fest. Diese Nachweise stammen vom älteren Feature-Stand und ersetzen keine Tests auf dem integrierten aktuellen `main`.

## Prompt für übernehmenden Agenten

> Übernimm Abschluss der bereits autorisierten Praxura-SaaS-Standortfreigabe. Lies zuerst `AGENTS.md`, `fortschritte/2026-12-07.md`, diese Übergabe und den Konsey-Plan `konsey/tutanak/2026-12-07-standortfreigabe-ops.md`. Frage nicht erneut nach Freigabe für Migration 0153, Push oder Live-Test; GO liegt vor. Zielkonto bleibt ausschließlich `TEST-Physio QA`.
>
> **Git-/Migrations-Gate zuerst:** Prüfe frischen `git fetch` und Status in Hauptrepo und Release-Worktree. `origin/main` steht inzwischen auf `9c93784d`; der Feature-Commit sitzt auf älterer Basis. Integriere nur die Feature-Commits und erhalte alle fremden Änderungen. Untersuche insbesondere `0153_standort_ops_freigabe.sql` gegen aktuelle `0154`, `0155`, `0159` und `0164`: 0153 ist bereits live angewandt; 0154/0155 nutzen die Ops-Freigabe. Stelle eine einzige konsistente Box-Migrationskette und den korrekten SaaS-Ledgerstand sicher. Migration 0153 nicht nochmals live anwenden. Vor SQL-Arbeit `db-ustasi`, vor Funktionsänderungen `fonksiyon-ustasi` konsultieren. Schema-Dokumente, Register, Nutzungs- und Funktionskarten nach den Projektregeln aktualisieren.
>
> **Release-Gates:** Kläre Konflikte gezielt; prüfe Version-Busting, Sicherheits-/Rollenregeln, Migrationsvollkette und aktuelle Typecheck-Fehler. Führe vorgeschriebene Tests und Hooks auf integriertem Stand aus. Push nur im Hauptkontext/Vordergrund und erst bei grünen Release-Gates. Danach Frontend- und Backend-Deploy getrennt nachweisen. Den Ops-Schalter erst nach beiden Deploy-Nachweisen aktivieren.
>
> **Live-Abnahme:** Vor Änderung read-only Zustand erneut prüfen. Alle Writes ausschließlich für `TEST-Physio QA` und nur synthetische Werte. Prüfe Ops-Anlage mit Begründung und Bestätigung derselben Rechtsperson, Berechtigungsgrenzen, Bearbeiten, Standortwechsel, Kundensperre, Audit, Archivieren und Reaktivieren; prüfe außerdem Standardstandort-Invariante und Datenbestand. Den eigens erzeugten Teststandort zum Schluss archivieren, nie hard-deleten. Danach Live-Zustand read-only nachweisen. Lokale Tests, Push, beide Deploys, Feature-Aktivierung und Live-Abnahme getrennt berichten. Keine Behauptung ohne Beleg.

## Noch offen

1. Neue `origin/main`-Commits mit Feature-Commit konfliktfrei und migrationssicher integrieren.
2. `db/NUTZUNG.*` aus integriertem Quellstand erzeugen und `--check` ausführen.
3. Typecheck, vorgeschriebene Tests, Sicherheitschecks und Hooks auf integriertem Stand grün bekommen.
4. Release committen und nach bestandenen Gates nach `origin/main` pushen.
5. Frontend-/Backend-Deploy nachweisen; dann Schalter aktivieren und Live-Test ausschließlich im Physio-Testkonto durchführen.


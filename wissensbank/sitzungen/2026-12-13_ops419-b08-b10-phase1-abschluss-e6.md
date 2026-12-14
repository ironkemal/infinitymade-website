---
titel: Ops #419 B-08/B-10 Phase 1 — Rechnung abschließen atomar, Nummer erst beim Abschluss (0180)
typ: sitzungsnotiz
angelegt: 2026-12-13
tags: [sitzung, ops-419, rechnung, gobd, migration-0180, physio]
---

# Ops #419 B-08/B-10 Phase 1 — Abschluss atomar & Nummer erst beim Abschluss (13.12.2026)

> Einstieg für Folgesitzungen zur Selbstzahler-/Privatrechnung. Keine echten Kundendaten, keine Secrets.
> Grundlage: Live-Gesamttest Teil 2 (`Claude outputs/2026-12-12-gesamttest-teil2/bericht-teil2.md`, B-08–B-10),
> Plan `plan-b08-b10.md` (gleicher Ordner), Konsey-Beschluss 13.12.2026 Paket 2 (`konsey/KARARLAR.md`).

## Ausgangslage

Paket 2B (`0179`, `57da09a7`/`bede479a`) war schon live. Abgleich gegen Melihs Entscheidungen vom 13.12. ergab sechs Lücken:

| # | Lücke | Stand |
|---|---|---|
| L1 | Abschließen = Browser-UPDATE, Ausstellungsdatum blieb Entwurfsdatum | ✅ 0180 + Route |
| L2 | E6 fehlte: Entwürfe bekamen sofort eine INV-Nummer | ✅ 0180 |
| L3 | Kein „ENTWURF – keine Rechnung“ im Druck; native `confirm` | ✅ UI |
| L4 | Keine Erstattung (`art='erstattung'`), Fehlbuchung/Erstattung nicht getrennt | offen → Phase 2 |
| L5 | `rechnung_stornieren` storniert Zahlungen automatisch mit statt Ablehnung bei Saldo ≠ 0 (widerspricht E2) | offen → Phase 3 |
| L6 | §14c-Hinweis, „Als neuen Entwurf kopieren“ fehlen | offen → Phase 3 |

Phase 2/3 laufen laut Restplan (`Claude outputs/2026-12-13-physio-restplan/plan.md`) als **Schritt 8 in Chat 5**. `0181` ist **nicht** reserviert.

## Entscheidungen (mit Begründung)

- **E6 nur für `invoice_type` privat/selbstzahler/bg.** gkv/NULL bekommen die Nummer weiter beim Anlegen, weil der DMRZ-Export eine Nummer voraussetzt (`module/rechnung-dmrz.js`, `setzeDmrzKnopf` sperrt den Export genau für die drei E6-Typen).
- **Vergabe im Trigger `set_invoice_nummer`, nicht nur in einer RPC.** Vier Wege verlassen den Entwurf (Knopf, `markiereRechnungBezahlt` im Browser, `rechnung_zahlung_buchen`, alte Route). Nur der Trigger deckt alle ab, auch gecachte `:stable`-Clients.
- **Snapshot-Pflicht im Trigger.** Die in 0075 angekündigte DB-Pflicht wurde nie gebaut (db-ustasi). Ohne `aussteller_snapshot` + `empfaenger_snapshot` (JSON-Objekte) → 23514.
- **Erste Zahlung schließt VOR dem Journalbeleg ab**, sonst stünde „Zahlungseingang Rechnung “ ohne Nummer für immer in der unveränderlichen `belegliste`.
- **Kein Daten-UPDATE am Altbestand.** Live: 31 Entwürfe, 2 davon mit Zahlung (u. a. QA `INV-2026-0008`). `issued_at` wäre sonst je Box der Update-Tag (onprem O-285). Sie schließt der Knopf oder die nächste Zahlung regulär ab.
- **Browser-Härtung (guvenlik K-0180 + Review):** Browser darf nur Entwürfe einfügen (42501), setzt nie eine Nummer (INSERT und UPDATE), Jahr/Kreis nie aus Client-Datum.

## Umsetzung

- Migration `api-backend/db/migrations/0180_rechnung_abschluss_e6.sql` — SaaS live 13.12.2026, Ledger `20261213215410` (Management-API, Melih-GO).
  - `set_invoice_nummer()` Vollersatz, ZU- und Gegenbeleg-Prüfungen aus 0179 1:1.
  - Neue RPC `rechnung_abschliessen(p_invoice_id, p_owner_id, p_user_id)`, EXECUTE nur `service_role`.
  - `rechnung_zahlung_buchen()` gleiche Signatur, Schritt 3b „Entwurf zuerst abschließen“.
- Route `POST /api/billing/rechnungen/:id/abschliessen` (`api-backend/billing/api/rechnung-zahlung.routes.js`); redundantes `draft→sent`-PATCH der Zahlungsroute entfernt.
- Frontend: `schliesseRechnungAb()` über die Route, App-Dialog (`bestaetige: showConfirmModal`), Aufdruck `#invvEntwurfHinweis`, Nummer „wird beim Abschluss vergeben“, Ansicht nach Abschluss neu gezeichnet, Toast „Entwurf gespeichert“. Cache-Version `20261213e6`.
- Commits: `8b54cb53` (Code + Entwurf + Test), `254ce137` (Live-SQL, Umzug nach `migrations/`, Dumps, Zähler).

## Nachweise

- Vollkette (`tools/db-vollkette/vollkette-pg17.sh`): Ledger `177|0180`, `0180_rechnung_abschluss.test.sql` 17/17, `0081_security_boundaries` 16/16 (Fixture um Snapshots ergänzt), alle übrigen grün; `fonksiyon` 197 gemessen.
- Typecheck grün; Frontend 3661/3661, Backend 2891/2891, Tools 819/820 (1 übersprungen). Routentests am alten Code nachweislich rot.
- Live (SaaS): Funktionen auf 0180-Stand, `rechnung_abschliessen` nur `service_role`, keine festgeschriebene Rechnung ohne Nummer. Probelauf in zurückgerollter Transaktion: Selbstzahler-Entwurf mit Client-Nummer → ohne Nummer; Abschluss → `INV-JJJJ-nnnn`, `issued_at` = heute, `sent`; 0 Reste.
- Berater: db-ustasi, fonksiyon-ustasi, onprem (O-285 GEÇER KAYITLA), guvenlik (K-0180, kein Veto). Review: Sitzung „typecheck-and-physio-test-plan“ (5 Befunde, alle umgesetzt).

## Offen

- Live-Abnahme im QA-Konto nach Deploy: Entwurf ohne Nummer → Abschließen → Nummer + Datum von heute; Teilzahlung auf Entwurf; Druck mit „ENTWURF – keine Rechnung“.
- 23 von 31 Live-Entwürfen haben keine Snapshots: Abschluss/Zahlung darauf ergibt eine Meldung („öffnen und speichern“). Das Frontend warnt vorher, kein stiller Fehler. Die Trigger-Meldung hat ASCII-Umlaute (kosmetisch).
- Phase 2 (Erstattung) und Phase 3 (Storno nur bei Saldo 0, §14c-Hinweis, Kopie als Entwurf): Restplan Schritt 8.
- Steuerberater-Durchsicht (~0,5 h) zu Storno/Erstattung offen.
- Abschluss-Review 13.12. (cavecrew-reviewer, 0 kritisch) — Folgepunkte für die Storno-Migration in Schritt 8 (eigene Datei, 0180 bleibt unverändert):
  - ✅ 14.12. behoben mit **0184** (Ledger `20261214144310`): Browser kann keinen Entwurf mit `storno_von` mehr einfügen und `storno_von` nicht mehr ändern (42501). Im Rotlauf vor 0184 nachgewiesen.
  - ❎ 14.12. kein Fehler: `invoice_festschreibung` (0078/0179) lehnt jeden Wechsel zu `zuzahlung` ab (23514), für jede Rolle. Als Regression im 0184-Test (F2).
  - Latent, bewusst offen: Nicht-Entwurf-INSERT durch `service_role` ohne Snapshot-Prüfung (heute kein Weg ohne Snapshots; eine Sperre könnte Server-Wege wie GKV/0181 brechen).
  - Frage an legal-de: Alt-Entwurf mit Nummer aus 2026, abgeschlossen 2027 → `INV-2026-…` mit Datum 2027. Laut legal-de 10.10. sind Lücken zulässig und die Nummer muss eindeutig sein; das Jahr in der Nummer ist kein Pflichtbezug. Bitte bestätigen lassen.
  - ❎ 14.12. kein toter Code: `markiereRechnungBezahlt` wird für ZU-Belege dreimal intern aufgerufen (`module/rechnung-zahlung.js`). Nicht entfernen.
- Box: 0180 kommt mit dem nächsten Image über `migrate.js`.

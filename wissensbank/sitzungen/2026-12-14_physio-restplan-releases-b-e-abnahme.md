---
titel: Physio-Restplan Releases B–E und QA-Abnahme (0181–0183)
typ: sitzungsnotiz
angelegt: 2026-12-14
tags: [sitzung, ops-419, physio, zuzahlung, theorg, offene-posten, ruecknahme, erstattung, migration-0181, migration-0182, migration-0183]
---

# Physio-Restplan: Releases B–E und QA-Abnahme (14.12.2026)

> Einstieg für Folgesitzungen zum Physio-Pilot (Stufe 1). Keine echten Kundendaten, keine Secrets.
> **Neuer Gesamtstand (Release F, `0184`, Zahlungsjournal, Tests):** [[2026-12-14_ops-419_physio-gesamtstand-chats-tests-journal]].
> Ausführlich: `fortschritte/2026-12-14.md`. Stand für den Start: `Physio/LAUNCH-P1.md`.

## Was live ist
- **B:** Rückfrage vor Datenverlust (Verordnung, Befund), Fokus und Tastatur, Physio-/Ergo-Zuzahlung voll ab Termin 1 (`api-backend/billing/zuzahlung/verordnung-soll.js`).
- **C:** `0181` Kassenabrechnung/Zuzahlung extern (Sperren in `api-backend/billing/utils/extern-betrieb.js`), Markierung „extern abgerechnet“, eine Offene-Posten-Quelle `GET /api/billing/offene-posten`.
- **D:** `0182` Sitzungsabschluss zurücknehmen (RPC `sitzung_zuruecknehmen`, E2-Rechte), `line_items[].sitzung_ids`.
- **E:** `0183` Erstattung als Buchungsart (DATEV Haben), Rechnungsstorno nur bei Zahlungssaldo 0 mit § 14c-Hinweis, Entwurf mit zurückgenommener Sitzung nicht abschließbar; Zahlungsvermerk auf ZU/AF, ZU-Rücksetzung bei Zahlungsstorno; F5-Race in `module/verordnung-detail.js`; M-23/M-25/M-32/M-34/V-09/V-12.

## Abnahme
- Zwei Durchgänge als Inhaber im QA-Konto (Belege lokal unter `Claude outputs/2026-12-14-physio-abnahme/`).
- Urteil `qa-realitaetscheck`: Start nur mit Auflagen — Rollen Empfang/Therapeut, echtes Handy 390 px, Testbox.

## Fallen
- Live-DATEV-Export braucht Berater-/Mandantennummer, sonst `DATEV_ANGABEN_FEHLEN`.
- „Anzahl“ in der Terminmaske ist ohne Schalter „Serie“ keine Serie.
- „Quittung drucken“ öffnet `about:blank` mit `print()`; der Druckdialog blockiert in Browser-Automatisierung den Haupt-Tab.

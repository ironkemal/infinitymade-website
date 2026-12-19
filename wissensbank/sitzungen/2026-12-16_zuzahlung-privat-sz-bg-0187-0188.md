---
titel: Keine Zuzahlung bei Privat-, Selbstzahler- und BG-Verordnung (0187, 0188, Nacharbeit)
typ: sitzungsnotiz
angelegt: 2026-12-16
tags: [sitzung, ops-419, physio, zuzahlung, privat, selbstzahler, bg, belegliste, ausbuchung, migration-0187, migration-0188, gkv-302]
---

# Keine Zuzahlung bei Privat-, Selbstzahler- und BG-Verordnung (16.12.2026)

> Einstieg für Folgesitzungen zu Zuzahlung, Belegtyp und Ausbuchen. Keine echten Kundendaten, keine Secrets.
> Vorher: [[2026-12-14_ops-419_physio-gesamtstand-chats-tests-journal]] (Befund F-J1 und Privatrezept-Soll aus dem Gesamttest).
> Ausführlich: `fortschritte/2026-12-16.md`.

## Regel (gkv-302, 16.12.2026)
- Eine gesetzliche Zuzahlung gibt es nur **je Verordnung zulasten der GKV** (§ 32 Abs. 2, § 61 S. 3 SGB V).
  `prescriptions.rezeptart` `privat`, `selbstzahler`, `bg` → **keine** Zuzahlung, Abrechnung per Rechnung.
  BG läuft über SGB VII, nicht § 302.
- `NULL` und `kassen` gelten als Kasse (Altzeilen). Ein Helfer für den Server:
  `hatGesetzlicheZuzahlung(rx)` in `api-backend/lib/rezept-felder.js`, Meldung `KEINE_GESETZLICHE_ZUZAHLUNG` ebenda.
- Rechnungsseite: Eine Rechnung ist **Zuzahlungsrechnung**, wenn sie eine Verordnung trägt UND
  `invoice_type` nicht `privat`/`selbstzahler`/`bg` ist (DB `v_ist_zz`, `api-backend/lib/beleg-art.js`
  `RECHNUNGSARTEN`, Frontend `belegTypFuer`). `invoice_type` NULL zählt dort als Zuzahlung.

## Was gebaut wurde (vier Commits, Reihenfolge wie im Verlauf)
| Commit (nach Rebase) | Inhalt |
|---|---|
| `04636a5e` | Soll 0 (`verordnung-soll.js`, Quelle `keine_gesetzliche`), `POST /billing/belegliste` type `zuzahlung` → 422, beide Druckwege → 422, Offene Posten ohne Privat-VO |
| `b267e5ec` | **Migration 0187** (live, Ledger `20261216124451`): Zahlung auf Privat-/SZ-/BG-Rechnung = Beleg `rechnung` ohne `prescription_id`, kein Kassiervermerk; Erstattung/Storno passend |
| `32812441` | Zuzahlung ohne Verordnung → 400; `/zuzahlung/korrektur` und `/zuzahlung/guthaben/:id/verrechnen` auf Privat-/SZ-/BG-VO → 422; vier §302-Handprüfungen nutzen den Helfer |
| `163658ff` | **Migration 0188** (live, Ledger `20261216133030`): „Restbetrag ausbuchen“ nur bei Zuzahlungsrechnung gesperrt; Privat-/SZ-/BG-Rechnung mit VO ausbuchbar (Konto 8700, kein Beleg). `hat_rezeptbezug` in `GET /rechnungen/:id/zahlungen` kennt die Rechnungsart |

Gespeicherte Altbelege bleiben unverändert (GoBD). Anzeige, CSV, Statistik und DATEV leiten die Art weiter aus der Rechnungsart ab.

## Prüfung
- PG17-Kette 41 Tests grün, `0187` 16/16, `0188` 9/9. Gegenprobe: mit der alten Funktion werden T2–T4 von 0188 rot.
- Backend 3001/0 (6 bewusst übersprungen), Frontend 3745/0, Tools 819/0, Typecheck 0.
- Jede neue Sperre einmal entfernt → zugehöriger Test rot (Kassieren ohne VO, Korrektur, Verrechnen).
- Live: md5 der Funktionen = Dump, ACL nur `service_role`, `prosecdef` false.
- Berater: gkv-302 (fachlich), db-ustasi (0187, 0188 freigegeben), onprem (Box-verträglich), Code-Review, qa-realitaetscheck.

## Bewusst so gelassen (gkv-302)
- `rezeptart` NULL: Server = Kasse, Oberfläche fällt auf `leads.insurance_type` zurück. Live 71 Verordnungen,
  keine davon privat/selbstzahler versichert; Neuanlagen setzen `kassen`. **Auflage:** vor einer Box-Datenübernahme
  dieselbe Zählung machen.
- `invoice_type` NULL: DB wertet Zahlung mit VO als Zuzahlung, Offene Posten zeigen die Rechnung als eigene
  Forderung. Live genau eine offene Rechnung (Demokonto). Sichtbare Forderung ist die sichere Seite.
  **Vormerken (Ops):** beide Seiten gleich behandeln.
- `dashboard.js` startet den Kassieren-Ablauf nach dem Speichern nur bei `invoice_type === 'gkv'`. Bei unbekanntem
  Zahler ist der Rechnungsbetrag die Forderung.
- Storno eines Altbelegs (vor 0187) auf Privatrechnung nimmt den Kassiervermerk nicht zurück: live 0 Fälle.
- DB entscheidet nach `invoice_type` der Rechnung, die Server-Sperren nach `rezeptart` der Verordnung. Eine `gkv`-Rechnung
  auf einer Privat-/SZ-/BG-Verordnung würde die DB als Zuzahlung buchen: live 0 Fälle (qa-realitaetscheck, 16.12.).
  `invoice_type` hat einen CHECK (`gkv|privat|selbstzahler|bg|zuzahlung`), Groß-/Kleinschreibung ist damit kein Thema.

## Fallen
- **Reihenfolge:** 0188 muss vor dem Backend-Push live sein, sonst bietet die Oberfläche „Ausbuchen“ an und die
  Datenbank lehnt ab. Ist erfüllt.
- **Rebase-Konflikte** traten in `belegliste.routes.test.js` (vm-Kontext: neue Namen ergänzen), `erwartete-zaehler.json`
  (`gemessen_am` = Box-Messung, nicht anheben) und `dashboard.js` (`?v` neu, nie wiederverwenden) auf.
  `funktionen/INDEX.*`: Seite egal, dann `tools/harita-tazele.sh`.
- **Testattrappen:** `state.invoiceType ?? 'privat'` macht aus NULL „privat“. Für NULL-Fälle `Object.hasOwn` nehmen.

## Offen
- ~~Push und Live-Test~~ erledigt: gepusht 17.12. (`fb893410..1df699f6`), live geprüft 17./19.12.
  (Ablehnungen, Ausbuchen, Journal, offene Posten, Mahnwesen, DATEV, Storno-Wege) — `fortschritte/2026-12-19.md`.
  Nicht im Browser durchgeklickt.
- Ops-Karte: NULL-`invoice_type` einheitlich (DB / `beleg-art.js` vs. `offene-posten.js`).
- Druckweg-Test prüft per Regex den Quelltext statt den Handler (Nit).

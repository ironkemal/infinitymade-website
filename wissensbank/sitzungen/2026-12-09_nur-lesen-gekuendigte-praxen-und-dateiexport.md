---
titel: Nur-Lesen für gekündigte Praxen, S-80 Punkt 4, ZIP-Export der Abrechnungsdateien
typ: sitzungsnotiz
angelegt: 2026-12-09
tags: [sitzung, nur-lesen, s-80, 302, export, avv, saas, security]
---

# Nur-Lesen gekündigter Praxen, S-80 Punkt 4, Dateiexport (09.12.2026)

Status: alles **live und auf `origin/main` gepusht**. Live-Probe mit QA-Konto bestanden (Nur-Lesen, Starter-Gate `PAKET_302`, ZIP mit synthetischen Dateien).

## Entscheidungen (Melih)
- Gekündigte Praxen (`plan_status` canceled/expired/deleted) dürfen **nur ansehen und exportieren**, nichts schreiben.
- Stripe-Löschfrist **30 Tage bleibt**; Banner zeigt Löschdatum + Export-/Reaktivierungs-Hinweis.
- Export der Abrechnungsdateien als **eigene Route** (ZIP), keine Ops-Karte.
- Box (`istKutu()`) wird **nie** gesperrt; Sperre nur mit SaaS-Marker `praxura_betrieb='saas'` (0154).

## Gebaut
| Teil | Ort | Commit |
|---|---|---|
| DB-Sperre `nur_lesen_sperre` (Statement-Trigger, 69 Tabellen, `to_regclass`-Wächter, `mandant_schreibbar()`, RESTRICTIVE storage-Policies) | `0170_nur_lesen_gekuendigt.sql` + Test | `55e9b3b9` |
| Client-INSERT/DELETE/TRUNCATE auf `abrechnung`, `abrechnung_zeile`, `belegliste` entzogen (nur `UPDATE(status)` erstellt→heruntergeladen) | `0169_abrechnung_client_schreibrechte.sql` | `55e9b3b9` |
| Server-Tor 403 `PRAXIS_NUR_LESEN`, fail-closed 503, offene Pfade (Support, Cockpit, Setup, Lizenz, `/dsgvo/loeschen`) | `api-backend/lib/nur-lesen.js`, `lib/dagitim.js`, `server.js` | `55e9b3b9` |
| Banner statt Reaktivierungswand | `module/nur-lesen.js`, `dashboard.js` | `55e9b3b9`, `19420c55` |
| ZIP-Export (eigener Stored-ZIP-Writer, Registry `abrechnung_artefakt_version`, Rollen dta/auftrag/begleit/signed, Ordner je Abrechnung, UEBERSICHT.csv, FEHLER.txt, 5/h je Worker) | `billing/api/zip-store.js`, `artefakt-export.js`, `GET /abrechnungsdateien/export` | `63d7ff44` |
| §302-Paketgate: Pfad normalisiert (Gross-/Kleinschreibung, Schrägstrich) – Umgehung gefunden und behoben | `lib/paket302.js` | `7fe80fb8` |
| Box-Selbstcheck meldet gesetzten SaaS-Marker; Statuslisten-Drift-Test | `setup/pruefungen.js`, `lib/nur-lesen.test.js` | `7f4e8bc9` |
| Ops-400-Ursache: Grund-Feld (5–300 Zeichen) wurde erst vom Server geprüft → Client prüft vorab | `ops/praxen.js` | `2137ddd0` |
| Register / Doku | `onprem/REGISTER.md` O-279, `compliance/AVV.md` §8, `compliance/TOM.md`, `docs/AUFTRAG-ABRECHNUNGSDATEIEN-EXPORT.md`, `docs/ENTSCHEIDUNG-S68-S80.md` | `00c3b8f1`, `62e75cb9`, `06b0816a`, `8e8ad2ea`, `d3da6daa` |

Live-Ledger: `0169` = 20261209112840, `0170` = 20261209112917.

## Rechtsgrundlagen
- AVV Art. 28 Abs. 3 lit. g DSGVO: Rückgabe der Daten → Export.
- S-31-Lebenszyklus: signierte `.p7m` 8 Jahre (§ 147 AO).
- Heilmittelverträge § 18: 9 Monate Anspruch + 9 Monate Widerspruch (Physio/Ergo/Logo/Podo) → Dateien müssen nach Kündigung noch abrufbar sein.
- Ergebnis legal-de und gkv-302 siehe `docs/AUFTRAG-ABRECHNUNGSDATEIEN-EXPORT.md`.

## Befunde ohne Änderung
- Trigger `pruefe_abrechnung_clientrechte` / `sperre_clientschreibzugriff` schützten `abrechnung`/`abrechnung_zeile` schon vorher; 0169 ist Defense-in-Depth. Echte Restlücke war `belegliste`-INSERT und TRUNCATE.
- Abgelaufene Trials werden bewusst **nicht** gesperrt (`expired` setzt niemand).
- Nur 2 gekündigte Inhaber live, 0 Mitarbeitende dran.
- Test `billing-loader-503` rot auf `origin/main` (andere Sitzung); cockpit-praxen-Test flaky.
- Ops-400: Ursache aus Code abgeleitet, nicht live reproduziert.

## Offen
- Ops-Ausnahme „§302 freigeben" und Sperre nach Rechnungseingang: nur auf Wunsch.
- Planende-Datum + legal-de (9-Monats-Sperre nach Leistungsdatum).
- HIBP/Supabase-Passwort-Schalter + Support-Ticket: nur Melih.
- Rest `SYNTHQA01` in QA-Praxis; Fehlertext `nurInhaber` nennt „Einreichen" (klein).
- Nächste freie Migration ab `0175`; vor jedem Push auf `origin/main` rebasen.

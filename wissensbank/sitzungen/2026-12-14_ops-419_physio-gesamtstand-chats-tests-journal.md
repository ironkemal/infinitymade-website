---
titel: Physio-Gesamtstand 13./14.12. — sieben Chats, Tests, Zahlen, Zahlungsjournal (Ops #419)
typ: sitzungsnotiz
angelegt: 2026-12-14
aktualisiert: 2026-12-17
tags: [sitzung, ops-419, physio, offene-punkte, zahlungsjournal, datev, tests, migration-0180, migration-0181, migration-0182, migration-0183, migration-0184, migration-0185, migration-0186, migration-0187, migration-0188]
---

# Physio-Gesamtstand 13./14.12.2026

> **Einstieg bei „Was ist bei der Physio offen?“.** Stand **17.12.2026** (Nachtrag direkt darunter). Vor dem Weiterbauen `git log origin/main` prüfen.
> Keine echten Kundendaten, keine Secrets. Alle Beträge stammen aus dem QA-Konto mit erfundenen Patienten.
> Tagesprotokolle: `fortschritte/2026-12-13.md`, `fortschritte/2026-12-14.md`, `fortschritte/2026-12-16.md`. Startliste: `Physio/LAUNCH-P1.md`.
> Vorgänger: [[2026-12-14_physio-restplan-releases-b-e-abnahme]], [[2026-12-13_ops419-b08-b10-phase1-abschluss-e6]], [[2026-12-13_ops419-abschluss-und-offene-aufgaben]].

## 0a. Nachtrag 16./17.12.2026 (Software für Physio Stufe 1 komplett live)

- **Pakete A–D live (`366c7511`, `5519ea93`):**
  - **Rollen R1 + R2 Option B:** Empfang (Kalenderrecht) darf „Nicht erschienen“ / „Doch behandelt“ auch auf fremden Terminen bedienen (`darfNichtErschienen`). Kassieren bleibt für Therapeuten offen; Belegliste/Export, Zuzahlungs-Storno und Ausfallrechnung (`create`/`list`/`print`) erfordern Modulrecht `abrechnung` (`hatAbrechnungsRecht`).
  - **Neue Browser-Proben (`npm run probe`):** `physio-rollen-probe.mjs` (Empfang vs. Therapeut), `physio-390-probe.mjs` (390 px Therapeutenweg + `booking.html`, 0 px Überlauf), `390 px` in `widget-probe.mjs` und `anfrage-leistung-probe.mjs`.
  - **Restfixes B1–B7:** Rechnungseditor prüft gegen Server-Soll (E1), Zahlungsdialog-Button springt nicht mehr weg (`#_zeRestSlot`), Abschlussdialog prüft zurückgenommene Sitzungen vorab, Offene-Posten-Liste lädt parallel mit sofortigem Zeilen-Feedback, Startseiten-Untertitel im Extern-Modus, `mahnwesen.routes.js` blättert Ausfallrechnungen über 1000 Zeilen, `abrechnung-verlauf.js` zeigt Lesefehler mit Retry, B2-Benchmark-Flake bereinigt.
  - **Box & § 302-Hygiene:** `vollkette-box.sh` gemessen (`erwartete-zaehler.json`), Docker-M3-Test `tools/box-abnahme-m3/abnahme.mjs` (`ok: true`), ITSG-Workflow bereinigt alte `.der`-Dateien, `RELEASE-STANDARD.md` auf 6 Buckets nachgezogen.
- **F-J2 & DATEV live bestanden (16.12., QA-Konto):** Gleichzeitiges Kassieren `0186` (2×/4× parallel → 1×201, Rest 422) und DATEV-Export (getrennte Erlöskonten 8100–8106, Privat-VO auf 8102, Mitarbeiter 403) live verifiziert; Testwerte wieder auf `{}` zurückgesetzt.
- **Privatrezept-Soll, F-J1 (`0187`) und Ausbuchen (`0188`) komplett live (`fb893410`, `d637712b`, `6f9b26be`, `8eb418c8`, Wissensbank `1df699f6`):**
  - Keine gesetzliche Zuzahlung bei Privat-, Selbstzahler- und BG-Verordnungen (`hatGesetzlicheZuzahlung`, Soll 0, POST `/belegliste` und Druckwege 422, Korrektur/Verrechnen/Kassieren ohne VO gesperrt).
  - Migration `0187_rechnungszahlung_belegtyp.sql` live (Ledger `20261216124451`): Privat-/SZ-/BG-Rechnungszahlungen laufen als `type = 'rechnung'` ohne `prescription_id` und ohne `zuzahlung_kassiert_am`.
  - Migration `0188_ausbuchen_ohne_zuzahlung.sql` live (Ledger `20261216133030`): Privat-/SZ-/BG-Rechnungen mit Rezept bleiben ausbuchbar; Schema-Dumps und `erwartete-zaehler.json` bis `0188` nachgezogen. Nächste freie Migration: **`0189`**.
- **Noch offen vor Physio-Start (rein extern/manuell — kein offener Software-Blocker):**
  1. ~15-Min-Live-Check im QA-Konto (Melih): Empfang aktivieren, Empfang & Therapeut klicken, echtes 390-px-Handy, Abrechnungsverlauf + Hinweistext prüfen.
  2. Box-Start L1–L7 mit Kemal + 4 Partnerfragen (`#1`, `#13`, `#14`, `#22` in `Physio/PARTNER-FRAGEN.md`).

## 0. Nachtrag 16.12.2026

- **Alles aus Abschnitt 5 ist live:** Zahlungsjournal, DATEV, Mahnliste, Rechnungsliste und DATEV-Erlöskonto (`c075ff68`), `0185` (`340c9b68`), `0186` gleichzeitiges Doppel-Kassieren gesperrt (`1f98929e`, andere Sitzung), dazu `6ea07c53`, `e00798bc`, `36dd1773`. Nächste freie Migration: **`0187`**.
- **Live-Klicktest `0185` bestanden** (14.12., 21:11–21:16, QA-Konto, Inhaber): „Nicht erschienen“ → „Doch behandelt“ → „Abschluss zurücknehmen“ in zwei Runden; Testtermin wieder im Ausgangsstand. Erstattung netto 0 → die Rückfrage nennt keinen kassierten Betrag. Protokollregel (fremder Name, Rückdatierung, fremder Termin → `42501`) per Rollback geprüft. Journal und CSV Dezember: 23 Belege, 328,38 € = Datenbank.
- **Zwei Funde daraus behoben und live (`9b9a3631`):** (1) Terminpanel zeigte bei Privat-, Selbstzahler- und BG-Verordnungen „Zuzahlung offen · Kassieren“; jetzt nicht mehr, bereits Gebuchtes bleibt sichtbar und stornierbar. Live nachgesehen: Privatrezept ohne Zeile, zwei Kassenrezepte mit „Zuzahlung kassiert“. (2) „Doch behandelt“ warf `Cannot set properties of null (setting 'hidden')` (`e.currentTarget` nach `await`), ohne Datenfolge; nur lokal per `probe:physio` bestätigt.
- **`npm run probe` wieder ganz grün (`f70f8c6b`):** Die Attrappe von `abrechnung-verlauf-layout-probe.html` kannte `.in()`/`.range()` aus `7adc17d3` nicht; der Lauf brach dort ab, alle späteren Proben liefen nicht.
- **Weiter offen:** DATEV-Export live (im QA-Konto fehlen Berater- und Mandantennummer), Rollen Empfang und Therapeut live (Anmeldung durch Melih), echtes Handy, Testbox; Liste in Abschnitt 6 sonst unverändert.

**Kennzeichnung:** *live* = auf `origin/main` und ausgeliefert · *lokal* = committet, nicht gepusht · *in Arbeit* = nicht committet.

## 1. Kurzfassung

- **Live:** alles bis `fcf14926`, Oberfläche `v=20261214n1`, Migrationen bis `0184`.
- **Lokal:** Zahlungsjournal samt DATEV, Mahnliste und Rechnungsliste und DATEV-Erlöskonto (9 Commits, `00ab7a12`…`bb44d846`). **In Arbeit:** Migration `0185`.
- **Urteil `qa-realitaetscheck` (14.12., nach Release E):** Start nur mit Auflagen. Es fehlen Rollen Empfang/Therapeut, echtes Handy 390 px, Testbox.

## 2. Die sieben Chats der Physio-Kette

| Chat | Aufgabe | Ergebnis | Commits |
|---|---|---|---|
| **1** | Rechnungsabschluss (B-08/B-10) | `0180`: Nummer und Datum erst beim Abschluss, Druck „ENTWURF – keine Rechnung“. Später `0184`: Browser kann keine Storno-Belege anlegen | `8b54cb53`, `254ce137`, `ccce67c9`, `00c5e912`, `61cc9713` |
| **2** | Release B: Eingaben, Zuzahlung | Rückfrage vor Datenverlust, Fokus/Tastatur, Physio- und Ergo-Zuzahlung ab Termin 1 voll | `d262a520`, `ddf12e67`, `d078ffeb`, `0f1c8d53` |
| **3** | Release C: THEORG, Offene Posten | `0181`: „Kassenabrechnung extern“, „Zuzahlung extern“; eine Offene-Posten-Quelle. Nacharbeit: Erstattung zählt im Saldo, Auswertung über 1000 Zeilen | `e83d483c`, `1f14893d`, `1acc3f5a`, `eda0f7ae` |
| **4** | Release D: Abschluss zurücknehmen | `0182`; Nachzug: Leistungszeitraum auf Rechnungen, Knopf nur mit Verordnung, Rechte-Referenz | `4a5cba1f`, `fcf14926` |
| **5** | Release E: Alltag, Erstattung | `0183`, M-23, M-25, M-32, M-34, V-09, V-12, F5, F7–F10 (gebaut mit Gemini; Live-SQL durch den eigenen Claude-Chat „Migration 0183 live“) | `e300e01b`…`0a0b2652`, `5c16e8f4` |
| **6a / 6b** | Zwei Abnahmen live | 16 Funde F1–F16, alle behoben. 6b: Release F Teil 1. 6a: Ausfallrechnung nennt nur hinterlegte Vereinbarung | `84b52f61`, `5b2524d6`, `b815ea98` |
| **7** | Release F Teil 2: Restfunde | F1–F4, F6, F11–F13, F16-Rest, F3-Nachtrag | `b67d14c4`…`511d21b4`, `9e5d8cb5`, `a864b1ea`, `a3c990ad` |

**Neu seit 18 Uhr:** „Zahlungsjournal abschließen“ (Abschnitt 4) und „Gesamttest 13./14.12.“ (Abschnitt 3).

**Davor am 13.12. live, außerhalb der Kette:** Mail-KI mit Maskierung und Pflichtvorschau (`e1c64c3b`, `26f5fb54`, `3584112b`), Paket 1 (`bf6df373`, `f5b8dfa6`), Paket 2A (`6d3cc6f8`), Paket 2B mit `0179` (`57da09a7`, `bede479a`, `5cd13dac`), B-15/M-19/M-24/M-27 (`7bd4e38b`), CI-Typecheck (`757321dc`).

### Migrationen (SaaS)

| Nr. | Inhalt | Ledger |
|---|---|---|
| `0179` | Zahlungs- und Rechnungsstorno, Ausfallvereinbarung | `20261213203234` |
| `0180` | Rechnung abschließen atomar | `20261213215410` |
| `0181` | Kassenabrechnung/Zuzahlung extern | `20261214090550` |
| `0182` | Sitzungsabschluss zurücknehmen | `20261214095311` |
| `0183` | Erstattung, Storno nur bei Saldo 0 | `20261214114502` |
| `0184` | `invoice_client_grenzen` | `20261214144310` |
| `0185` | „Nicht erschienen“ atomar, Korrekturprotokoll, kassierter Betrag nach Erstattung | `20261214195747` |
| `0186` | Zuzahlung: gleichzeitiges Doppel-Kassieren sperren | `20261214205518` |

Nächste freie Nummer: **`0187`**.

### Feste Entscheidungen
- **E1:** Physio und Ergo schulden die Zuzahlung ab dem ersten Termin voll (Physio § 8 Abs. 4, Ergo § 8 Abs. 3 der Verträge). Logopädie: keine Regel gefunden, dort nach Erbrachtem (Annahme).
- **E2:** Zurücknehmen: Therapeut eigene Termine am selben Tag, Inhaber bis zur Abrechnung.
- **E3:** Bei externer Kassenabrechnung ist auch kein §302-Testlauf möglich.
- Storno erst bei Zahlungssaldo 0; Erstattung ist eine eigene Buchungsart mit Pflichtgrund.
- „Empfang bucht Ausfallrechnung als bezahlt“: nach dem Start. `guvenlik` stimmt unter Bedingungen zu, eine Migration ist nötig.

## 3. Tests und Zahlen

### Automatische Tests auf dem Live-Stand `fcf14926`

| Prüfung | Ergebnis |
|---|---|
| Frontend | 3745 bestanden, 0 Fehler |
| Backend | 2958 von 2967 bestanden, 0 Fehler, 6 übersprungen, 3 bewusst offene Regelfälle (BLK-012, BLK-013, POD-STD-039) |
| Werkzeuge | 819 von 820 bestanden, 1 übersprungen |
| Merkez | 141 bestanden |
| Typprüfung, Browser-Proben | grün |
| Vollkette PG17 und Box-Kette (181 Migrationen bis `0184`) | grün, Zähler stimmen |

Zwei unabhängige Läufe (Koordination und Gesamttest). Im Gesamttest fiel der B2-Benchmark unter Volllast einmal durch (26,7 s), einzeln 3 von 3 grün: Zeitgrenze, kein Produktfehler.

SQL-Tests je Migration: `0180` 17/17 · `0182` 61 Fälle · `0183` 14/14 · `0184` 6/6 · `0185` 33 Fälle plus Paralleltest (lokal).

### Live im Browser (QA-Konto, als Inhaber)
- **Zwei Abnahmen (Chat 6a/6b):** Wege 1–6 und 8–12 bestanden, Weg 4 nach dem Fix. Weg 7 nur bis 455 px Breite.
- **Gesamttest (läuft, Stand 20:20):** bisher kein schwerer Fehler, noch kein Fix nötig. Bestanden: F1–F4, F6, F13, F3-Nachtrag, F16 (Storno-Beleg), F11, Zuzahlung, Storno und erneutes Kassieren, Journal-Summen, Rechnungsentwurf und Abschluss, Überzahlungssperre, Erstattung, Storno-Sperre, Ausfallrechnung mit und ohne Vereinbarung, „Jetzt drucken?“.

| Nachgerechnet | Wert |
|---|---|
| 6 × KG, Start 2026 | 177,78 €; Zuzahlung **27,76 €** (6 × 2,96 + 10,00), nicht 27,78 € |
| 6 × KG über den Jahreswechsel (1 × 2026, 5 × 2027) | 181,98 €; Zuzahlung **28,21 €** |
| 3 × KG, Start 2027 | Zuzahlung **24,15 €** (3 × 3,05 + 15,00) |
| Journal 14.12. im Gesamttest | 157,88 € aus 16 Belegen = Datenbank |
| Journal Dezember zum selben Zeitpunkt | 303,38 € aus 19 Belegen, davon bar 222,41 € = Datenbank |
| Offene Posten nach Storno und erneutem Kassieren | 102,24 → 130,00 → 102,24 € |
| Offene Posten, 5000 Verordnungen (nachgestellt) | 1,2 s statt 1,9 s; im echten Betrieb nicht gemessen |

### Kleine Auffälligkeiten aus dem Gesamttest (niedrig, noch nicht behoben)
- Offene-Posten-Liste zeigt einen gebuchten Posten noch etwa 3 Sekunden.
- ~~Terminpanel zeigt bei Privatverordnungen „Zuzahlung offen · Kassieren“.~~ Behoben 14.12. (`9b9a3631`).
- Zahlungsdialog wächst beim Eintippen, „Buchen“ rutscht nach unten.
- Rechnungseditor zeigt bei GKV-Zuzahlung nur den Anteil der erbrachten Sitzungen; das Speichern ist bei Abweichung gesperrt.
- Abschlussdialog öffnet auch bei einem Entwurf mit zurückgenommener Sitzung; der Server lehnt richtig ab.

### Nicht geprüft
Rollen Empfang und Therapeut im Browser (im QA-Konto ist **kein Empfang-Konto aktiv**), echtes Handy 390 px, Versand der Rechnungsmail (PDF nur lokal erzeugt), DATEV-Export live (`DATEV_ANGABEN_FEHLEN`), echte KI-Aufrufe, Testbox.

## 4. Zahlungsjournal und die stille 1000-Zeilen-Grenze

**Ursache:** PostgREST liefert höchstens 1000 Zeilen und meldet das nicht. Auch `.limit(20000)` hilft nicht. Die größte Praxis hatte am 14.12. nur 17 Belege; live ist also noch nichts falsch gewesen.

| Stelle | Folge ab 1001 Zeilen | Stand |
|---|---|---|
| Auswertung, Offene Posten | Summen zu niedrig | **live** `eda0f7ae` |
| Journal und CSV | älteste (Anzeige) bzw. **neueste** (CSV) Belege fehlen, Summe falsch, „bereits storniert“ falsch | **live** (`c075ff68`), `00ab7a12` |
| DATEV-Export | Buchungen fehlen beim Steuerberater | **live** (`c075ff68`), `462b8301` |
| Mahnliste | bezahlte Verordnungen gelten als offen, **falsche Mahnung** möglich | **live** (`c075ff68`), `bdbbbcbd` |
| Rechnungsliste, Abrechnungsverlauf | Einträge fehlen | **live** (`c075ff68`), `7adc17d3` |
| Mahnliste: offene Ausfallrechnungen | nur theoretisch | offen (gesichert in `refs/sicherung/datev-mahnliste-doppelt`) |

- **Bausteine:** Backend `alleSeiten` und `inBloecken` (`api-backend/lib/praxis-nutzung.js`), Frontend `ladeAlleSeiten` (`module/alle-seiten.js`, lokal).
- **Regeln daraus:** aufsteigend nach einer eindeutigen Spalte blättern (`beleg_nr`), sonst verschiebt eine neue Buchung die Seiten. Lange ID-Listen in Blöcke teilen. Bei einem Lesefehler abbrechen, nie eine Teilliste oder Teildatei liefern.
- **Geprüft (lokal):** 0, 1000, 1001 und 3000 Belege, alle Filter, Summe Journal = CSV = Datenbank, Fehler auf Seite 2 ergibt 500.
- **Hinweistext „Zuzahlung extern“:** `legal-de` ohne Veto, ein Satz zu § 43c und § 61 SGB V ergänzt (`8ab4b1b0`, lokal).
- **DATEV-Erlöskonto (`bb44d846`, lokal):** Zahlungen zu Privat-, Selbstzahler- und BG-Rechnungen **mit Verordnung** landeten im DATEV-Export auf dem Zuzahlungskonto. Jetzt entscheidet die Rechnungsart (`api-backend/lib/datev.js`).

## 5. Was gerade läuft (14.12., 20:30) — überholt, siehe Abschnitt 0

| Chat | Arbeitsstand | Nächster Schritt |
|---|---|---|
| Physio 3 | `bb44d846` fertig und getestet (`~/praxura-worktrees/datev-konto`), sitzt auf allen Commits des Journal-Chats; Zusammenführung mit `main` konfliktfrei geprobt | fragt Melih nach Zusammenführung und Push-GO |
| Zahlungsjournal abschließen | 7 Commits `462b8301`…`a8b26dbd` fertig, in `bb44d846` enthalten | nach dem Push Übergabe an den Gesamttest |
| Physio 4 | `0185` geschrieben und lokal getestet (`~/praxura-worktrees/nicht-erschienen-0185`, Sicherung `refs/sicherung/physio4-0185`) | Review, dann GO: **erst Migration, dann Push** |
| Gesamttest | Teil B läuft, Ergebnisse lokal in `Claude outputs/2026-12-14-gesamttest/ergebnis.md` | testet Journal, DATEV und `0185`, sobald sie live sind |

## 6. Offen

**Vor dem Start**
1. ~~Journal, DATEV und Mahnliste pushen; `0185` einspielen und pushen; danach live nachtesten.~~ Erledigt bis auf DATEV live (Abschnitt 0).
2. Rollen Empfang und Therapeut (Melih aktiviert im QA-Konto ein Empfang-Konto und meldet sich an).
3. Echtes Handy 390 px: Termin, Notiz, Abschluss, Buchungsseite (Melih).
4. Testbox aktualisieren, Migrationen `0180`–`0185` und Selbstcheck prüfen, Abnahme mit zwei Standorten.
5. Box-Installation, Backup-Übung, Vertrag: siehe `Physio/LAUNCH-P1.md` (Stand dort 19.11., nicht neu geprüft).

**Steuerberater**
- Steuerzeile der Ausfallrechnung ohne Vereinbarung („Schadensersatz“ oder Vergütung nach § 615 BGB).
- Kleinunternehmer-Regel (§ 34a UStDV).
- DATEV-Belegdatum: heute Tag der Buchung, nicht das eingetragene Zahlungsdatum (wichtig zum Jahreswechsel).

**Nach dem Start**
- Empfang bucht Ausfallrechnung als bezahlt; Mahnstufen für Privatrechnungen (M-28); §302-Detail (M-20); Termin- und Patientenmaske fragen vor dem Verwerfen noch nicht nach.

**Ops-Karten:** Texte liegen lokal in `Claude outputs/2026-12-14-physio-abnahme/ops-karten.md`, sind nicht eingetragen und teils überholt (F1–F16 sind behoben). Die offene Arbeit gehört ins Ops-Dashboard.

## 7. Lernpunkte
- **Ein Thema, ein Chat.** Physio 3 und der Journal-Chat haben DATEV und Mahnliste doppelt gebaut, weil Physio 3 nach dem Journal weiterarbeitete.
- **Nur ein Chat räumt auf.** Am 14.12. löschten mehrere Chats gleichzeitig Worktrees und trafen den aktiven von Physio 4. Verloren ging nichts. Neue Worktrees sofort mit `git worktree lock` sperren.
- **Nächsten Chat erst öffnen, wenn der Vorgänger gepusht hat.** Wartende Chats nehmen ein „Start“ von anderen Chats nicht an.
- **Gates sehen neue Migrationen erst nach `git add`.** Vor Live-SQL stagen und `check-security-definer-grants` laufen lassen.
- **Testattrappen antworten nie im selben Tick.** Die Physio-Attrappe antwortete synchron, deshalb fiel `e.currentTarget` nach `await` keiner Probe auf. Seit `9b9a3631` antwortet sie beim Schreiben verzögert.
- **Eine rote Probe stoppt `npm run probe`.** Danach liefen alle weiteren Proben nicht; ein grüner Teil-Lauf ist kein grüner Gesamtlauf.
- **Neue Belegart heißt: alle Summen prüfen.** Nach `0183` zählten neun Stellen die Erstattung nicht mit. Deshalb gibt es jetzt `SALDO_BELEGARTEN` an einer Stelle.

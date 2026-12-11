---
titel: Live-Gesamttest 10.12.2026 (TEST-Physio QA) — B-01 bis B-06, Vorschläge, Neutest und Endprüfung
typ: sitzung
angelegt: 2026-12-11
tags: [sitzung, qa, live-test, physio, sicherheit, xss, verordnung, einheiten, befund, validierung]
commits: [e0ff95ed, bfb64230, e7cad82b, 59be156a, 5b63eccb, ac3e83d2, 0bc33e04, e04d88e9, 5ffe8de7, 3b245d82, 7b45e1e6, b5c5cfc5]
---

# Live-Gesamttest 10.12.2026 — Physio-QA-Praxis

Auslöser: Browser-Gesamttest einer Tester-Sitzung (Claude in Chrome, Inhaber-Sicht) in der
QA-Praxis „TEST-Physio QA“ auf app.praxura.de. Auftrag Melih: Fehler prüfen, Ursache im Code
finden, nach Schwere beheben und testen; Vorschläge erst bewerten. Danach GO für Push und
„selbst entscheiden, welche Vorschläge Mehrwert bringen“. Am 11.12. vollständige Endprüfung.
Ausführlich: `fortschritte/2026-12-10.md` (Abschnitte „Live-Gesamttest …“) und `2026-12-11.md`.

## Fehler, Ursache, Fix

| Nr. | Schwere | Ursache | Fix |
|---|---|---|---|
| B-01 | kritisch | Gespeichertes XSS: `renderB2B` (Zuweiser), `renderB2C` (Patientenpost), Sondertag-Notiz und alte Feedback-Liste setzten Freitext roh in `innerHTML`. `leads.title` kommt auch aus dem öffentlichen `POST /api/booking/create` → von außen ausnutzbar. | `escapeHtml` an allen Stellen (`e0ff95ed`), Probe `html-escape-probe.mjs` |
| B-02 | mittel | `berlinZuIso` warf bei Teildatum (Jahr „0002“ beim Tippen) `RangeError`. | Jahr < 1900 oder NaN → `null` (`e7cad82b`) |
| B-03 | mittel | Leistung speichern ohne Doppelsende-Schutz → zweite Zeile. | `createPendingGuard` (`bfb64230`), Probe `doppelklick-probe.mjs` |
| B-04 | niedrig | Globaler Reset `* { margin: 0 }` hob die Zentrierung modaler `<dialog>` auf (Serien-Prüfdialog, Datenschutz-Dialog der Buchungsseiten). | `margin: auto` (`59be156a`) |
| B-05 | mittel | Arzt-/ICD-Vorschläge hingen über der Maske: Code löst `input` aus, `katalog-suche.js` öffnete die Liste auch ohne Fokus. | Liste nur für das fokussierte Feld (`5b63eccb`), Probe `katalog-fokus-probe.mjs` |
| B-06 | hoch | 136 Einheiten gespeichert. `PATCH /api/rezept/:id` mit `heilmittel_items: null` übernahm `anzahl_einheiten`/`vorrangig_einheiten` getrennt und ungeprüft; ein dritter Zweig ohne `heilmittel_items` ebenso. Ursache per `data_access_log` belegt. | Grenze 1–60 in allen Zweigen (`ac3e83d2`, `e04d88e9`), Routentest |

## Beim Neutest gefunden (11.12.)

- **Abgelehnte Verordnung legte Patient und Arzt an** (`7b45e1e6`): `POST /api/rezept/confirm`
  schrieb Patient (`patient_neu`) und Arzt-Register **vor** der Art- und Einheitenprüfung.
  Eine 422 hinterließ den Patienten. Die Maske meldet danach weiter „Neuer Patient“, also legte
  jeder neue Versuch einen weiteren an. Über die normale Oberfläche erreichbar, denn die Maske
  begrenzt die Einheiten nicht selbst. `PATCH` legte den Arzt vor der Prüfung an.
  **Regel:** Erst alle reinen Eingabeprüfungen, dann schreiben. Der Routentest prüft
  „abgelehnt = gar kein Schreiben, kein Arzt“ (alter Stand rot: `insert leads`).
- **V-06 sprang im häufigsten Fall nicht** (`b5c5cfc5`): Beim leeren Erstbefund ist
  „Region fehlt“ der erste Fehler, dafür gab es kein Sprungziel. Jetzt springen Region, Datum
  und Schmerzwert genau der genannten Region (Anzeigename → id, „OSG/Fuß“ → OSG) an die
  richtige Stelle.

## Vorschläge

- **Gebaut** (`3b245d82`):
  - V-01: „+ Arzt anlegen“ im Ärzte-Register.
  - V-02/M-01: Ladezeile mit `aria-busy`.
  - V-06/M-15: Befundfehler springt zum Feld.
  - M-02: 31.02. meldet „ungültiges Datum“ (`validity.badInput`).
  - M-07: Arbeitszeiten ab Montag.
  - M-08: Absagegrund-Auswahl folgt dem Theme.
  - M-12: Verordnungs-Detail scrollt ins Bild.
- **Bewusst nicht gebaut:**
  - V-03: Die eigene Person ist schon vorausgewählt.
  - V-04: Löschdialog-Umbau bringt wenig, Zuweiser ist erledigt.
  - V-05: Grenze 1–60 plus Höchstmengen-Warnung reicht.
  - M-06: „Anderer Termin“ ist seit `66af11fb` bewusst so.
  - M-13: beabsichtigt.
  - M-04/M-05/M-16: kosmetisch.
- **Nicht nachstellbar:**
  - M-14: Die Fußgrafik-Legende ist für Physio verborgen.
  - M-09: Das Formular startet ohne Arzt, die Testeingabe ist die wahrscheinliche Ursache.
- **M-10 geklärt (Melih 10.12.):** In der QA-Praxis gibt es keine echten Personen.

## Vorfall bei der Live-Prüfung (eigener Fehler)

Erster Live-Test von B-06 mit Minimalrumpf `{anzahl_einheiten:136}` lief noch gegen den alten
Zweig und gab 200. `PATCH /api/rezept/:id` **ersetzt alle Felder**: Was im Rumpf fehlt, wird
NULL. Dabei wurden 18 Felder der QA-Entwurfsverordnung „30-1“ des Testers geleert (Arzt, ICD,
Heilmittel, Frequenz …). Nicht wiederherstellbar, weil `data_access_log` nur Spaltennamen
speichert. Einheiten 5/5 und Patient wurden zurückgesetzt. Nur synthetische QA-Daten betroffen.
**Regel:** Live-Schreibtests nur mit vorher gesicherter Zeile und auf einem Weg, der
nachweislich vor dem Schreiben ablehnt. Danach Zeile und Zählungen vergleichen.

## Endprüfung 11.12. (alles grün)

- **Live = Code:** 28/28 ausgelieferte Frontend-Dateien per SHA-256 gleich `HEAD`. Backend
  meldet den letzten Backend-Commit (`/api/ueber`).
- **Live-Backend (QA-Physio, Supabase-REST + API):**
  - PATCH mit 136, 136/6 (`heilmittel_items: null`) und 0 → 422.
  - POST mit bestehendem Patienten und 136 → 422.
  - POST „neuer Patient“ mit 136, mit 136 je Position und mit doppelter Position → 422.
  - Zeile unverändert, Zahl der Patienten/Ärzte/Verordnungen unverändert, kein Testpatient angelegt.
- **Browser** (`tools/redesign-harness.mjs`, Physio-Fixture):
  - B-02, B-04, V-01, M-07, M-08 (hell und dunkel), M-02, M-12, M-01 und V-06 (3 Fälle) bestanden.
  - Keine Seitenfehler.
- **Testsuiten:** frontend 3634/0, backend 2856/0, tools 817/0, merkez 141/0.
  `npm run probe`: „ALLE PROBEN OK“.
- **Nicht geprüft:** Durchklicken direkt auf app.praxura.de. Der Vercel-Checkpoint blockt
  automatische Browser und wird nicht umgangen. Ausgleich ist der Hashvergleich mit dem lokal
  geprüften Code.

## Offen

- QA-Testdaten „QA-GT 10.12.“ (Patienten 30/31, Arzt, Leistung, Sondertag 17.12., Termine,
  Verordnung 30-1, Notiz, Befund): bleiben liegen bis Melihs Signal. Löschen nur mit GO.
- Vom Tester nicht geprüfte Bereiche: 11, 13, 14, 17–26, 28, 29 (am wichtigsten 17, 18, 22).
- §302-Signatur braucht die PIN, also Melih selbst.

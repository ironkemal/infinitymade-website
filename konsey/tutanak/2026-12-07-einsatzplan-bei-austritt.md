# Einsatzplan bei Austritt: löschen, behalten oder 30 Tage Frist?

Datum: 2026-12-07 · Stand origin/main `23d371ba` · Status: **Empfehlung, Entscheidung von Melih offen**
Befragt: db-ustasi, legal-de, physio (kein volles Konsey; Rechtsstand von legal-de nur teilweise geprüft, ohne Websuche)

## Ausgangslage
`POST /team/mitarbeiter/:id/entfernen` löscht über `standortplanAufraeumen` den Einsatzplan (`employee_standort_plan`: Wochenmuster, Einzeltage, Zeitfenster) der Person an **allen** Standorten (`mitarbeiter-zugang.js` ca. `:361-380`, Aufrufe `:477`, `:514`). `/reaktivieren` stellt ihn nicht wieder her. Folge: Wer reaktiviert wird, fällt auf "alle zugeordneten Standorte, jeden Tag" zurück (Regel: kein Plan = alles erlaubt, `db/REGISTER.md` `employee_standort_plan`). Beim Reaktivieren gibt es dazu keinen Hinweis. Die Löschung ist die eigene Festlegung von db-ustasi vom 01.11.2026.

## Stimmen
| Berater | Votum | Kern |
|---|---|---|
| db-ustasi | **B**: Plan beim Entfernen stehen lassen, erst in der Frist-Löschung (31.12. des 3. Jahres nach Austritt) mit `time_offs` und `mitarbeiter_anstellung` entfernen | Plan einer inaktiven Person bewirkt nachweislich nichts (schränkt nur ein, erzeugt nie Slots/Zähler); alle Löschwege (Standort-CASCADE, DSGVO `loeschen.js:571`, Export `klassifikation.js:470`) decken ihn ab; keine Migration, nur die zwei Aufrufe entfallen + eine Löschzeile in `module/ehemalige-mitarbeiter.js:141-143`. C (Sicherung) braucht Migration, unnötig |
| legal-de | **A + 30 Tage Rücknahmefrist**, B/C mit 3 Jahren **abgelehnt** | Plan hat nach Austritt keinen Zweck (Art. 5 Abs. 1 lit. c, e); keine gesetzliche Aufbewahrung für geplante Einsätze (ArbZG/MiLoG betreffen Ist-Zeiten); Behandlungen belegen Wer-wann-wo ohnehin (§ 630f BGB). 30 Tage sperren, dann automatisch löschen; Eintrag in `klassifikation.js` + VVT. Elternzeit/Saison = kein Austritt → eigene Funktion "pausieren" |
| physio | Plan nicht löschen, bei Reaktivierung fragen | Reaktivierung 0–3 Mal/Jahr (Elternzeit, Honorarkraft, Versehen). Gefährlich ist stilles Zurückfallen bei Online-Buchung und Serien (sechs Termine am falschen Standort). Nach langer Pause stimmt der alte Plan oft nicht mehr. Ein bloßer Hinweis reicht nicht, automatisches Zurückholen auch nicht: Plan vorschlagen und bestätigen lassen. Annahmen, nicht mit Partner geprüft |

## Fakten, die die Optionen begrenzen
- Der Aufräumweg ist **manuell** (Inhaber löscht Ehemalige in der Ehemaligen-Liste nach Fristablauf, `module/ehemalige-mitarbeiter.js`). Einen automatischen Job auf `austritt_am` gibt es nicht. Eine automatische 30-Tage-Löschung braucht einen neuen Job (onprem prüfen: Box-Zeitplaner, G8) oder eine andere Auslösung.
- Die Löschung von B bis zum Ablauf der Frist (3 Jahre) widerspricht legal-de. B scheidet damit aus, solange legal-de nicht anders entscheidet.
- `/entfernen` lässt `working_hours`, `employee_business_assignments` und `employee_services` stehen; A ist also schon heute asymmetrisch.

## Optionen
1. **A + Hinweis (kleinster Weg, empfohlen):** Löschen bleibt, wie heute. Beim `/reaktivieren` kommt ein deutlicher Hinweis in Antwort und Oberfläche: "Der Einsatzplan wurde beim Austritt gelöscht, bitte neu prüfen. Bis dahin ist die Person an allen zugeordneten Standorten buchbar." Kein Schema, kein Job, rechtlich sauber. Kleiner Eingriff in `mitarbeiter-zugang.js` + Client-Meldung, mit Handler-Test (Testbasis seit `23d371ba` vorhanden).
2. **A + 30 Tage Frist (legal-de):** Plan bleibt 30 Tage gesperrt/stehen und wird dann automatisch gelöscht; Reaktivierung innerhalb der Frist stellt ihn wieder her (idealerweise mit Rückfrage wie physio). Braucht einen neuen Aufräumjob (onprem-Prüfung), `klassifikation.js`/VVT-Eintrag, Tests. Mittlerer Aufwand, dient dem Versehen-Fall.
3. **B (db-ustasi, 3 Jahre):** am wenigsten Code, aber von legal-de abgelehnt (Vorratshaltung ohne Zweck). Nicht empfohlen.
4. **C (Sicherungstabelle):** Migration, Unique-Konflikte bei Rückschreiben (`gueltig_ab`-Versionen), nicht empfohlen.

Getrennt davon, die häufigste echte Lage (Elternzeit/Saison): Funktion **"pausieren"** statt "entfernen" (Plan bleibt, Konto bleibt, nur Sperre/Pause). Eigenes Feature, nicht Teil dieser Entscheidung.

## Empfehlung
**Option 1 jetzt.** Sie trifft den realen Schaden (stilles Zurückfallen) mit dem kleinsten Eingriff und verletzt legal-de nicht. Option 2, falls Melih die Wiederherstellung innerhalb von 30 Tagen will. "Pausieren" als Produktpunkt vormerken.

## Neuer Fund (unabhängig vom Plan, nicht geändert)
`POST /api/booking/ai-suggest-series` (`api-backend/server.js` ca. `:1750-1766`) filtert `is_active` weder bei der Team-Rückfalllogik noch bei der Kandidatenliste. Nach `/entfernen` bleiben `working_hours` und `employee_services` bestehen, entfernte Personen können deshalb als Kandidat für Serienvorschläge auftauchen. Von db-ustasi als Nebenbefund gemeldet, hier durch Lesen bestätigt (nicht live geprüft, nicht getestet). Schwere mittel (Terminvorschlag auf ein gesperrtes Konto). Fix klein: `.not('is_active','is',false)` bei beiden Abfragen, mit Test; eigene Entscheidung.

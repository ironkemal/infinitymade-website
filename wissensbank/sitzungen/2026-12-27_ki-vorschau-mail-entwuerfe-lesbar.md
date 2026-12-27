---
titel: KI-Vorschau zeigt Mail-Entwürfe lesbar, Live-Test und Fund „lasse/Kasse“
typ: sitzung
datum: 2026-12-27
tags: [sitzung, ki, mail-ki, live-test, offene-punkte]
---

# KI-Vorschau: Mail-Entwürfe lesbar, Live-Test (27.12.2026)

Vorgeschichte: [[2026-12-23_ki-vorschau-push-und-offene-punkte]].

## Live (GO Melih, 27.12.2026)

`22cc75ee`: Der Prüfdialog zeigt bei Entwürfen aus dem Mail-Assistenten (Patienten und Geschäftspartner) und aus dem Nachrücker-Fenster nicht mehr den langen Auftragstext. Er trennt „Ihr Auftrag“, geprüfte freie Termine, Angaben und Hinweise der Praxis und Kontakte. Der wortgenaue Text bleibt unter „Technische Details“. Gesendeter Inhalt und Maskierung sind unverändert. Einzelheiten: `fortschritte/2026-12-27.md`.

Regel für später: Wer den Auftragstext in `api-backend/ai/tasks/b2c-draft.js` oder `b2b-draft.js` ändert, muss `leseEntwurfFelder` in `module/ki-vorschau-dialog.js` mitziehen. Sonst zeigt der Dialog wieder Rohtext. `api-backend/ai/ki-vorschau-lesbar.test.js` meldet das.

## Live geprüft (Testkonto, nur erfundene Daten, keine E-Mail verschickt)

| Prüfung | Ergebnis |
|---|---|
| 24 geänderte JS-Dateien auf app.praxura.de gleich dem Commit | ja |
| Neue Ansicht auf der Live-Seite, mit eingespieltem Beispieltext | lesbar, kein Rohtext |
| „Verbessern“ im E-Mail-Fenster mit echter KI | Vorschau, Senden, Entwurf nach rund 7 Sekunden; Name und Telefonnummer in der Vorschau maskiert |
| Animation dabei | Schritte „gesendet“, „verbessert“, „Fertig“ gemessen, kein Bild davon |
| **Mail-Assistent im Chat (Patientenpost)** | **gesperrt, siehe Fund** |

Nicht geprüft: Entwurf aus dem Chat und Nachrücker-Fenster mit echter KI.

## Fund 1: Mail-Assistent im Chat gesperrt (Korrektur im Code, Live-Prüfung offen)

- **Anzeige:** „KI-Entwurf derzeit nicht verfügbar. Bitte manuell schreiben.“ Der Server antwortet `403 KI_REST_BLOCKIERT`, auch ohne Kontakte und bei neutralem Auftrag.
- **Ursache:** Die letzte Prüfung vor dem Senden sucht Wörter, die einem Patientennamen ähneln. Der feste Vorlagentext enthält „sonst lasse to_name/to_email leer“. Drei Testpatienten heißen „… Kasse“, und „lasse“ gilt als Vertipper davon. Lokal nachgestellt mit denselben erfundenen Namen.
- **Wen es trifft:** jede Praxis mit einem Patienten, dessen Name einem Wort im Vorlagentext ähnelt, etwa Kasse, Wahle oder Liste. Dann sind alle Chat-Entwürfe dieser Praxis gesperrt.
- **Nicht durch `22cc75ee` ausgelöst:** Dieser Commit ergänzt im Backend nur einen Test.
- **Korrektur:** `b2c-draft.js` und `b2b-draft.js` übergeben ihre festen Vorlagensätze als `vertrauteTexte`, wie `mail-assist.js` und `notiz-korrektur.js`. Eingaben der Praxis werden weiter vollständig geprüft.
- **Rest:** Patienten namens Stadt, Branche, Praxis oder Kontext sperren weiter, weil diese Wörter allein als Feldname stehen. Ebenso, wenn neben „Kasse“ ein weiterer Patient genau wie ein Wort im Schlusssatz heißt, etwa Liste.
- **Prüfung `guvenlik`:** kein Veto. Freitext wird vorher unabhängig geprüft und maskiert. Nebenwirkung: Ein hohes Alter ohne Ort sperrt nicht mehr, mit Ort weiterhin; ein Test hält das fest.
- **Lehre:** Neue KI-Aufgaben mit festem Vorlagentext immer mit ähnlich klingenden Patientennamen testen, nicht nur mit leerem Namensverzeichnis.

## Fund 2: Rohtext bei einem Patienten „Max“ (Korrektur im Code, Live-Prüfung offen)

- **Ursache:** Die Maskierung ersetzt den Namen auch in „Verfügbare Kunden (max. 30)“. `leseEntwurfFelder` erkannte den Aufbau dann nicht und zeigte wieder den Rohtext. Der Fehler kam mit `22cc75ee`.
- **Korrektur:** In festen Texten darf jedes Wort auch ein Platzhalter sein (`festMuster`). Klartext wird dadurch nie ausgeblendet.

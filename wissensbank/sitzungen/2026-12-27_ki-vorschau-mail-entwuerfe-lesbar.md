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

Die Tabelle zeigt den Stand vor der Korrektur `5a042069`. Nach der Korrektur: siehe Fund 3. Nachrücker-Fenster mit echter KI: am 28.12. geprüft, siehe unten.

## Fund 1: Mail-Assistent im Chat gesperrt (behoben mit `5a042069`, live geprüft)

- **Anzeige:** „KI-Entwurf derzeit nicht verfügbar. Bitte manuell schreiben.“ Der Server antwortet `403 KI_REST_BLOCKIERT`, auch ohne Kontakte und bei neutralem Auftrag.
- **Ursache:** Die letzte Prüfung vor dem Senden sucht Wörter, die einem Patientennamen ähneln. Der feste Vorlagentext enthält „sonst lasse to_name/to_email leer“. Drei Testpatienten heißen „… Kasse“, und „lasse“ gilt als Vertipper davon. Lokal nachgestellt mit denselben erfundenen Namen.
- **Wen es trifft:** jede Praxis mit einem Patienten, dessen Name einem Wort im Vorlagentext ähnelt, etwa Kasse, Wahle oder Liste. Dann sind alle Chat-Entwürfe dieser Praxis gesperrt.
- **Nicht durch `22cc75ee` ausgelöst:** Dieser Commit ergänzt im Backend nur einen Test.
- **Korrektur:** `b2c-draft.js` und `b2b-draft.js` übergeben ihre festen Vorlagensätze als `vertrauteTexte`, wie `mail-assist.js` und `notiz-korrektur.js`. Eingaben der Praxis werden weiter vollständig geprüft.
- **Rest:** Patienten namens Stadt, Branche, Praxis oder Kontext sperren weiter, weil diese Wörter allein als Feldname stehen. Ebenso, wenn neben „Kasse“ ein weiterer Patient genau wie ein Wort im Schlusssatz heißt, etwa Liste.
- **Prüfung `guvenlik`:** kein Veto. Freitext wird vorher unabhängig geprüft und maskiert. Nebenwirkung: Ein hohes Alter ohne Ort sperrt nicht mehr, mit Ort weiterhin; ein Test hält das fest.
- **Lehre:** Neue KI-Aufgaben mit festem Vorlagentext immer mit ähnlich klingenden Patientennamen testen, nicht nur mit leerem Namensverzeichnis.

## Fund 2: Rohtext bei einem Patienten „Max“ (behoben mit `5a042069`, live geprüft)

- **Ursache:** Die Maskierung ersetzt den Namen auch in „Verfügbare Kunden (max. 30)“. `leseEntwurfFelder` erkannte den Aufbau dann nicht und zeigte wieder den Rohtext. Der Fehler kam mit `22cc75ee`.
- **Korrektur:** In festen Texten darf jedes Wort auch ein Platzhalter sein (`festMuster`). Klartext wird dadurch nie ausgeblendet.

## Fund 3: KI-Antwort wird manchmal verworfen (behoben mit `0f04b6e2`, live geprüft 28.12.)

Live nach `5a042069`, echte KI, Testkonto, erfundene Aufträge. Die Vorschau kam jedes Mal und war lesbar. Danach:

| Auftrag | Entwurf | verworfen (`502 KI_ANTWORT_UNGUELTIG`) |
|---|---|---|
| Patienten, normaler Auftrag | 5 | 2 |
| Patienten, mit Zusatz „Platzhalter unverändert übernehmen“ im Auftrag | 0 | 6 |
| Geschäftspartner | 1 | 1 |

- Zwei der fünf Patienten-Entwürfe kamen ohne Namen: „Sehr geehrte Frau,“ und „Sehr geehrte Frau [Name]“.
- **Nicht durch die Commits von heute:** Vorlagentext und Antwortprüfung sind unverändert. In diesem Konto war vorher alles schon in Schritt 1 gesperrt.
- **Lokal belegt:** Exakt kopierte Platzhalter gehen durch. Verworfen werden gekürzte Platzhalter und Alltagswörter, die ein Patientenname sind (Kasse, Test).
- **Ursache live nicht belegt:** Der Server nennt den Grund nicht. Verdacht: Die KI verändert Platzhalter. `b2c-draft.js` und `b2b-draft.js` sind die einzigen Mail-Aufgaben ohne Regel dazu, `mail-assist.js` hat sie im Systemprompt. Der Zusatz im Auftrag half aber nicht.
- **Erste Maßnahme (`337cf960`, live):** Beide Systemprompts verlangen, Platzhalter genau zu übernehmen und keine zu erfinden. `ai_audit_log.error` nennt den Grund als festen Code, nie den Text. Der Browser bekommt weiter nur `KI_ANTWORT_UNGUELTIG`.
- **Gemessen danach:** 8 von 10 gut, alle 8 mit richtigem Namen. 2 von 10 verworfen mit `KI_ANTWORT_KLARTEXT`. Der Platzhalter-Verdacht ist damit widerlegt: Die Prüfung hält ein Wort der KI für einen Namen.
- **Lokal belegt:** Eine Patientin „Kurz“ sperrt jeden Entwurf mit „rufen Sie uns kurz an“; ebenso Montag, Freitag, Frei, Gut, Fest, Früh, Recht. „Melder“ sperrt „melden“ (ähnlich). Enthält der Praxisname „Physio“, sperrt „Ihr Physio-Team“.
- **Eigener Fehler:** Das Muster `⟦...⟧` in der Vorlage wurde selbst maskiert und landete einmal im Gruß. Jetzt steht dort „Platzhalter in Doppelklammern“. `mail-assist.js` und `notiz-korrektur.js` haben dasselbe Muster noch, dort nicht beobachtet.
- **Zweite Maßnahme:** Nach bestätigter Vorschau schickt der Server bei verworfener Antwort denselben Text genau einmal erneut. Je Aufruf eine Protokollzeile mit Verbrauch. Der Code nennt jetzt die Regel: `_KLARTEXT_NAME`, `_AEHNLICH`, `_ANREDE`, `_KONTAKT`.
- **guvenlik (27.12.):** Zweiter Versuch erlaubt mit Auflagen (umgesetzt). Alltagswörter von der Namensprüfung auszunehmen: Veto in der einfachen Form. Möglich nur mit fester Liste, wenn das Wort weder im gesendeten Text noch in der Zuordnung steht und kein Name, Platzhalter oder keine Anrede daneben steht. Das Restrisiko muss Melih annehmen.
- **Gemessen nach `596bee90` (28.12., 16 Entwürfe):** 15 gut, 1 verworfen, alle mit richtigem Namen, kein `⟦...⟧` mehr. Ohne zweiten Versuch wären 5 verworfen worden. Alle 6 Ablehnungen heißen `_KLARTEXT_KONTAKT`: **nicht** Namen, sondern Kontaktdaten. Verdacht: Die KI erfindet eine E-Mail-Adresse.
- **Zweiter eigener Fehler:** 2 Entwürfe begannen mit „ohne sie.“. Ein Testpatient heißt „Ohne“, das Wort wurde in der Vorlage maskiert, die KI schrieb den Rest ab. Satz entfernt, dafür sind nicht vorgegebene Kontaktdaten verboten. Der Code trennt jetzt `_EMAIL`, `_NUMMER`, `_ADRESSE`, `_KONTAKT`.
- **Gemessen nach `c7abf7cb` (28.12., 16 Entwürfe):** 15 gut, 1 verworfen, keine abgeschriebenen Vorlagenreste mehr. Alle 7 Ablehnungen heißen `_KLARTEXT_ADRESSE`. Der E-Mail-Verdacht war falsch.
- **Ursache (lokal nachgestellt):** Die Ortsregel in `pii-mask.js` las „in Kürze“ als „in <Ort>“, sobald in den 100 Zeichen davor „Frau“ oder „Herr“ steht. Das trifft jede kurze Mail in jeder Praxis.
- **Behoben:** Zehn feste Wendungen (Kürze, Absprache, Rücksprache, Behandlung, Ordnung, Zukunft, Verbindung, Kontakt, Anspruch, Bearbeitung) gelten nach „in“ nicht als Ort. „aus X“, „wohnhaft in X“, echte Orte und Patientennamen bleiben gesperrt. `guvenlik`: erlaubt, Auflagen umgesetzt; Liste nur nach neuem Befund und Rückfrage erweitern.
- **Gemessen nach `0f04b6e2` (28.12., 20 Entwürfe mit echter KI):** 20 gut, 0 Ablehnungen, kein zweiter Versuch nötig, alle mit richtigem Namen. „in Kürze“ stand in 8 Entwürfen.
- **Nachrücker-Fenster (28.12., Testkonto, echte KI):** Testtermin angelegt und abgesagt, Fenster öffnet sich mit KI-Knopf. Vorschau lesbar, der freie Termin steht unter „Geprüfte freie Termine“, Name und E-Mail nur als Platzhalter. 15 KI-Aufrufe, 0 Ablehnungen, kein zweiter Versuch; alle Texte nennen nur diesen einen Termin, ohne Platzhalterreste und Gesundheitsangaben. Anrede und Gruß setzt die Mail selbst dazu. Nichts verschickt; Testtermin abgesagt, Wartelisten-Eintrag storniert.
- **KI-Knopf bei freier Lücke (28.12. behoben):** Den Knopf „Nachricht mit KI“ gab es nur nach einer Absage. Er steht jetzt auch im Fenster über „1 Person auf der Warteliste passt in diese Lücke → Anzeigen“ (Maske „Neuer Termin“); derselbe Knopf, von `dashboard.js` als `nachrueckerKi` an `module/kalender-luecke-warteliste.js` übergeben. Über „Warteliste“ in „Termin bearbeiten“ bleibt er bewusst weg: Der Termin steht dort noch, es gibt nichts anzubieten.
- **Zweiter Versuch bei Notizen (geklärt):** Er gilt für alle fünf Aufgaben mit Pflichtvorschau, auch für die Notiz-Überarbeitung. `guvenlik` und `legal-de` (28.12.): kein Veto, der Hinweistext deckt ihn (gleicher Text, Zweck und Empfänger). Nachgetragen in `compliance/VVT.md` Nr. 10 und `compliance/LEGAL_DECISIONS.md`. Nie „höchstens zweimal gesendet“ zusagen, bei 401/429 gibt es technische Wiederholungen. Vor der Freigabe für echte Patienten fehlt `notiz-korrektur` noch in der DSFA.
- **Bleibt offen:** Heißt ein Patient wie ein Alltagswort (Kurz, Montag, Frei), wird ein Entwurf mit diesem Wort weiter verworfen; der zweite Versuch hilft nur, wenn die KI anders formuliert. „in Ruhe“ gilt weiter als Ort. Vor einer Lockerung `ai_audit_log.error` auswerten (`_KLARTEXT_NAME`, `_AEHNLICH`, `_ADRESSE`).
- **Lehre:** Auch die Vorlage wird maskiert. Neue Sätze dort kurz halten und keine Wörter nehmen, die ein Patient heißen kann.
- **Grenze:** Der zweite Versuch hilft nicht, wenn das Wort immer vorkommt (Patient „Montag“, Auftrag für Montag).
- **Lehre:** Nach einem Backend-Push rund eine Minute nach dem Image-Build warten. Der erste Versuch traf noch den alten Server. `n8n.infinitymade.de/health` beantwortet n8n, nicht unser Backend.

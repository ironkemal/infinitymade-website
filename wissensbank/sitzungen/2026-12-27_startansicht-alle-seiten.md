---
titel: Startansicht statt Vorauswahl auf allen geteilten Seiten, E-Mail am Patienten
typ: sitzung
datum: 2026-12-27
tags: [sitzung, design, seiten, startansicht, mail-ki, live-test, offene-punkte]
---

# Startansicht auf allen geteilten Seiten (27.12.2026)

Vorgeschichte: [[2026-12-23_seiten-umbau-geteilt-phase-1-3]].

## Beschluss (Melih)

- Die Liste links soll nicht wie ein Balken wirken, die Fläche rechts nie leer sein.
- Beim Öffnen wird kein Patient und kein Eintrag vorgeschlagen.
- E-Mails lassen sich direkt am Patienten mit KI-Hilfe schreiben.
- Suche statt Statusfilter bleibt. Die Einstellungen bleiben eine eigene Seite.

## Live (GO Melih, `7b34fbd7`)

| Seite | Beim Öffnen |
|---|---|
| Patienten, Termin-Anfragen, Warteliste, Verordnungen, Notizen, Leistungen, Fahrtenbuch, Vorlagen | Startansicht mit Anzahlen, Klick filtert die Liste, „Übersicht“ führt zurück |
| Anamnese | Ablauf in drei Schritten, nie im Kiosk |
| Zuweiser, Patientenpost | Mail-Assistent wie bisher, neue Zeile „Ohne E-Mail-Adresse“ |
| Einstellungen | Startseite mit allen Bereichen, für Inhaber auch, was in der Einrichtung fehlt |

„E-Mail schreiben“ steht auf der Patientenseite und in der Akte, nur mit Recht Patientenpost. Reine Oberfläche: keine Migration, kein neuer Serverweg.

## Regeln für neue Seiten

- Baustein `module/start-ansicht.js` nutzen (`zeigeStart`, `zeigeFilter`, `verdrahteStart`).
- Nur Anzahlen, keine Patientennamen in der Startansicht.
- Lädt noch, nicht geladen und null sind drei verschiedene Zustände. Unbekannt nie als 0 zeigen.
- Zählregeln stehen in `module/start-lagen.test.js` und `module/leistungen-lagen.test.js`.

## Geprüft

- Lokal: Oberflächentests 4018 und Werkzeugtests 969 ohne Fehler, Typprüfung grün, acht Browser-Proben grün. Zwei davon liefen unter Last in die Zeitgrenze und waren im zweiten Lauf grün.
- Live ohne Anmeldung: alle 32 geänderten Dateien auf app.praxura.de gleich dem Commit, alle 26 geänderten Module laden ohne Fehler.
- Live angemeldet (Testkonto Physio, Inhaber, Orca-Browser, Schreibzugriffe gesperrt): alle 12 Seiten am Rechner und bei 390 px, vier davon auch dunkel. Nichts vorgewählt, kein Querscrollen, keine Fehler. Filter und „Alle zeigen“ geprüft. Eintrag öffnen und „Übersicht“ geprüft bei Patienten, Verordnungen, Notizen, Anamnese, Leistungen, Vorlagen.
- „E-Mail schreiben“ live mit echter KI an erfundener Patientin: Anlass „Termin abstimmen“ startet nichts selbst, Vorschau ohne Namen, Entwurf nach rund 5 Sekunden, übernommen und verworfen. Keine E-Mail verschickt.

## Nachbesserung 28.12.2026 (GO Melih, `ebacd1c1`, `ba42cac5`, `c8cfc1e6`)

| Fund aus dem Live-Test | Jetzt |
|---|---|
| Patienten: bei Ladefehler rechts leer | Rechts steht, was nicht geladen ist, ohne falsche 0 |
| Einstellungen bei 769 bis 960 px mit Liste über dem Inhalt | Liste und Inhalt nebeneinander |
| Leistungen: Karte schrumpfte nach einem Filter | Höhe bleibt, Karte endet im Bildschirm |
| KI-Mail schrieb aus Sicht des Patienten („Rückruf in Ihrer Praxis“) | Absender ist immer die Praxis, keine erfundenen Namen |
| Blöcke endeten auf großen Bildschirmen bei 780 px, Einstellungen bei 820 px (Wunsch Melih: breiter) | Startansicht nutzt die volle Breite, Einstellungen bis 1640 px insgesamt |

**Eigener Fehler dabei:** Die neue KI-Vorgabe enthielt „ohne Personennamen“. Im Testkonto heißt ein Patient „Ohne“, das Wort wurde maskiert, und die KI schrieb es hinter den Gruß („Ihr Praxisteam ohne“, 6 von 8 Entwürfen). Behoben mit `c8cfc1e6`, Test in `api-backend/ai/mail-assist.test.js`. **Regel:** Feste KI-Vorgaben mit einem Patienten testen, der wie ein Füllwort heißt. Gleiche Falle: [[2026-12-27_ki-vorschau-mail-entwuerfe-lesbar]].

**Live geprüft (Testkonto Physio, echte KI, keine E-Mail verschickt):**

- 1920 px: Blöcke 962 statt 700 px, Einstellungen 1151 statt 762 px, kein Querscrollen auf sieben Seiten. Einstellungen bei 820 px nebeneinander. Leistungen gefiltert 684 statt 686 px hoch.
- Ladefehler bei Patienten im Browser nachgestellt: Text rechts und „Erneut laden“ links sind da.
- KI-Mail nach `c8cfc1e6`: 11 von 11 Entwürfen gut, alle aus Sicht der Praxis, kein „ohne“. Zweimal verwarf die Prüfung den ersten Versuch (Grund: Name im Klartext), der automatische zweite Versuch gelang.

## Offen

- Echter Versand, echtes Handy, Mitarbeiter-Konto live, Startansichten von Termin-Anfragen, Warteliste und Fahrtenbuch mit Einträgen (im Testkonto leer).
- VVT Nr. 9 um „organisatorische Einzelnachrichten“ ergänzen (`legal-de`).
- `anamnese-ablauf-probe` ist bei 390 px rot, schon vor diesem Umbau. Sie gehört nicht zu `npm run probe`.
- Beim Anlass „Unterlagen fehlen“ schreibt die KI manchmal die Vorgabe mit („Eine Zusendung per E-Mail möchten wir nicht erbitten“). Sachlich richtig, klingt holprig.
- Ist links jemand gewählt, bleiben die Angaben rechts bei höchstens 780 px. Melih hat dazu noch nicht entschieden.

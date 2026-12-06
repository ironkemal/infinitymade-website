---
titel: Terminkalender · Tages- und Wochenansicht
typ: sitzungsnotiz
angelegt: 2026-12-06
status: lokal geprüft, Kalender-Commit auf origin/main, Live-Abnahme offen
tags: [kalender, physio, frontend, qa]
---

# Terminkalender · Tages- und Wochenansicht

## Umsetzung

In der Tagesansicht stehen Behandler in getrennten Spalten. Die Zeitachse bleibt beim seitlichen Scrollen sichtbar. Karten zeigen Patientenname, Uhrzeit und vorhandenes Leistungskürzel. Der Status „Nicht erschienen“ ist auch auf kurzen Karten als Text sichtbar.

Die Wochenansicht ordnet Karten nebeneinander an, wenn sie sich durch ihre Mindesthöhe verdecken würden. Startzeit, Dauer und Klickziele für freie Rasterfelder bleiben erhalten. Termine lassen sich mit Enter oder Leertaste öffnen. Escape schließt das Terminpanel und gibt den Fokus an die Karte zurück.

[Kalender-Commit `9c67bd24`](https://github.com/ironkemal/infinitymade-website/commit/9c67bd24) liegt auf `origin/main`. Die Darstellung sitzt in `dashboard-feinschliff.css`, der Karteninhalt in `module/kalender-block.js` und die Spurenverteilung der Woche in `module/kalender-woche.js`.

## Prüfergebnisse

- Typprüfung und `npm test` bestanden mit 6.708 erfolgreichen Tests, 0 Fehlern, 6 übersprungenen Tests und 3 TODOs.
- Chromium mit synthetischen Daten bei 360, 390, 768, 1280 und 1440 px in Hell- und Dunkelmodus. Die Kalenderproben zeigten keinen horizontalen Seitenüberlauf.
- Ansichtswechsel, Behandlerfilter, kurze Folgetermine, leerer Tag, Terminpanel, Fokusrückkehr, Verschiebevorschau und Abbruch geprüft. Bei vier Behandlern blieb die Zeitachse beim internen Scrollen fixiert. Der synthetische A5-Terminzettel enthielt den vollständigen Leistungstitel.
- Wiederholbare Browserproben: `tools/browser-probe/v505-kalender.mjs`, `tools/browser-probe/kalender-name-390-probe.mjs` und `tools/browser-probe/physio-p1-probe.mjs`.

## Offene Abnahme

Die Live-Abnahme der Tages- und Wochenansicht in einem freigegebenen Praxiskonto steht aus. Die Tastaturprüfung deckt Öffnen und Schließen ab. Verschieben wurde mit der Maus bis zur Vorschau und zum Abbruch geprüft.

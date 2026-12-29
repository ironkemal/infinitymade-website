---
titel: Seiten-Umbau „Geteilt“ Phase 1–3 (14 Dashboard-Seiten) und offene Punkte
typ: sitzungsnotiz
angelegt: 2026-12-23
tags: [sitzung, dashboard, design, geteilte-ansicht, abrechnung-302, anamnese, patienten, mobil, offen]
---

# Seiten-Umbau „Geteilt“, Phase 1–3 (21.–23.12.2026)

> Einstieg für Folgesitzungen zum Aufbau der Dashboard-Seiten. Keine echten Kundendaten, keine Secrets.
> Ausführlich je Seite: `fortschritte/2026-12-22.md`. Push-GO von Melih am 23.12.2026.

## Was gilt
- **Aufbau:** links eine ruhige Liste (Name, eine Zahl, ein Satz), rechts die gewählte Person oder Sache mit wenigen Angaben, **einem** Hauptknopf und höchstens zwei Nebenknöpfen. Seltenes liegt unter „Mehr“. Handy: erst die Liste, dann die Person.
- **Gilt für alle Kunden**, im alten und im neuen Design, hell und dunkel.
- **Umgebaut:** Termin-Anfragen, Verordnungen (Phase 1) · Warteliste, Mahnwesen, Patienten (Phase 2) · Notizen, Verfügbarkeit, Vorlagen, Zuweiser, Patientenpost, Leistungen, Fahrtenbuch, Anamnese, §302-Abrechnung (Phase 3).
- **Nur Oberfläche:** keine Migration, keine neuen Server-Wege. Schreibwege, Rechte und Dateierzeugung sind die bisherigen.
- **Bausteine:** `geteilte-ansicht.css`, `module/geteilte-ansicht.js` (Liste, Angaben, Knöpfe, Menü „Mehr“). Neue Seiten damit bauen, nicht daneben.
- **Melih lehnt ab:** Tabelle mit Filterchips und Seitenpanel, drei Spalten, Papierblatt, Brief, Zeitstrahl, Kacheln als Seitenaufbau. Im Zweifel weniger zeigen.

## Was dabei weggefallen ist
- Status-Knöpfe über der Patienten- und der Verordnungsliste → Suche nach demselben Wort („Bereit“, „Teilabsetzung“). Von Melih am 27.12.2026 bestätigt: Die Suche bleibt, die Knöpfe kommen nicht zurück.
- §302: klickbare Spaltenköpfe → Auswahl „Sortieren“ mit Richtungspfeil. Leistungen: Gruppenchips → Suche.
- Abgesetzte Belege sind für die Korrekturrechnung nicht mehr vorausgewählt (Abrechnungsrelevantes wird nie vorausgewählt).

## Geprüft
- `gkv-302`: kein Veto, Hinweise eingebaut. `mobil-ui`: 360 bis 820 px gemessen, Funde behoben. `qa-realitaetscheck`: drei Funde, alle behoben, je mit Klicktest.
- Klickwege: `tools/browser-probe/geteilte-ansicht-probe.mjs` und `geteilte-ansicht-rest-probe.mjs` (beide in `npm run probe`).
- **Nicht geprüft:** echtes iPhone/iPad, echtes Speichern im angemeldeten Konto, §302 mit echter Datei (Signieren, ZAA, Zahlung), Druck, Mailversand.

## Für später: was gemeint ist
1. ✅ **Erledigt 27.12.2026: „Annahme bestätigt“ fragt nach dem Eingangsdatum.** Pflichtfeld, nicht vorbelegt; einzutragen ist der Tag, an dem Daten **und** Papierunterlagen vollständig vorlagen. Frist an einer Stelle: `module/abrechnung-frist.js` (21 Kalendertage, am Wochenende oder bundesweiten Feiertag der nächste Arbeitstag, überfällig ab dem Tag danach). Offen: Landesfeiertage zählen nicht mit, weil die Verträge kein Bundesland nennen; ein bestätigtes Datum lässt sich nicht mehr ändern.
2. ✅ **Erledigt 27.12.2026: Die §302-Liste lädt alle Dateien**, auch für die Summe „offen“.
3. **Kein Weg „Anfrage auf die Warteliste“.** Im Entwurf vorgesehen, es gibt dafür noch keine Funktion. Eine Anfrage ohne passenden Termin muss von Hand auf die Warteliste.
4. **28-Tage-Frist auch bei Privat und BG.** Der Prüfmotor meldet die GKV-Beginnfrist auch dort, wo sie nicht gilt. Für BG fehlt das Original in der Wissensbank.
5. **Physio-Absetzung erscheint in der Verordnungsübersicht als „Abgerechnet“.** Man sieht dort nicht, dass die Kasse gekürzt hat.
6. **Mahnwesen ohne Physio-Zuzahlungen.** Offene Physio-Zuzahlungen stehen in den Offenen Posten, aber nicht in der Mahnliste.
7. **Vorlage „Als Standard setzen“** zeigt bei schon vorhandenem Standard einen rohen Datenbankfehler (Index `uniq_default_vorlage`).
8. **Patientenpost** lädt höchstens 1000 Patienten.
9. **Muster-13-Maske** ist auf schmalen Bildschirmen eng: `#rzAnzahl`, `#rzAusstDate`, `#rzHm`.

## Stolperstellen
- `tools/check-redesign-ids.mjs`: IDs und JS-Klassen in `dashboard.html` nicht umbenennen oder löschen; Baselines nur mit Melihs OK ändern.
- Proben nie zu mehreren mit demselben Hilfsport starten (`anfrage-leistung`, `teamnamen`): sonst `EADDRINUSE` statt eines echten Ergebnisses.
- Nach einem Rebase müssen alle `?v=` je Modul gleich sein (`module/import-versionen.test.js`).

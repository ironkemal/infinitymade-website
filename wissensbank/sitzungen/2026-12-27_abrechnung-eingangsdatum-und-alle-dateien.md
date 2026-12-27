---
titel: §302 — Zahlungsfrist ab Eingangsdatum, Liste ohne 50er-Grenze, Stand nach dem Seiten-Umbau
typ: sitzungsnotiz
angelegt: 2026-12-27
tags: [sitzung, abrechnung-302, zahlungsfrist, eingangsdatum, geteilte-ansicht, gkv-302, offen]
---

# §302: Eingangsdatum und vollständige Liste (27.12.2026)

> Folgesitzung zu [[2026-12-23_seiten-umbau-geteilt-phase-1-3]]. Keine echten Kundendaten, keine Secrets.
> Tagesprotokoll: `fortschritte/2026-12-27.md`.

## Veröffentlicht (jeweils mit GO von Melih)
- **23.12.:** Seiten-Umbau „Geteilt“, 14 Seiten, 20 Commits bis `19174834`.
- **27.12.:** `3cc948f1` — Eingangsdatum bei „Annahme bestätigt“ und §302-Liste mit allen Dateien.

## Entscheidungen
- **Statusknöpfe über Patienten und Verordnungen kommen nicht zurück** (Melih, 27.12.). Gesucht wird nach dem Wort, z. B. „Teilabsetzung“.
- **Das Eingangsdatum ist Pflicht und nicht vorbelegt.** Mit „heute“ vorbelegt würde es weggeklickt, und die Frist wäre wieder falsch.

## Fristregel (`gkv-302`, 27.12.2026, kein Veto)
- § 18 der Verträge nach § 125 Abs. 1 SGB V: Podologie Abs. 14, Physio Abs. 12, Ergo Abs. 12, Logo Abs. 13.
- 21 Kalendertage ab dem Tag, an dem Daten **und** rechnungsbegründende Unterlagen bei den benannten Annahmestellen vorliegen; es zählt der spätere der beiden Tage. Der Eingangstag zählt nicht mit.
- Fällt das Ende auf Samstag, Sonntag oder einen gesetzlichen Feiertag, gilt der nächste Arbeitstag. Überfällig ist die Datei erst am Tag danach.
- Einzige Rechenstelle: `module/abrechnung-frist.js`. Keine zweite Kopie anlegen.
- `zaa_uploaded_at` ist nach dem Versand der Versandtag, nach der Annahme der Eingangstag. Deshalb heißt das Feld bei angenommenen und bezahlten Dateien „Zahlungsfrist ab“.

## Offen
1. Landesfeiertage zählen nicht mit, weil die Verträge kein Bundesland nennen. „Überfällig“ kann dort einen Tag zu früh erscheinen.
2. Ein bestätigtes Eingangsdatum lässt sich nicht mehr ändern (die Server-Route kennt keine Korrektur).
3. Der Server prüft das Datum schwächer als der Dialog: bis 24 Stunden Zukunft erlaubt, der Erstelltag wird nicht geprüft.
4. Nicht geprüft: echtes iPhone/iPad, echtes Speichern im angemeldeten Konto, §302 mit echter Datei.
5. Auf main rot, unabhängig von dieser Arbeit (Stand 27.12.): `tools/probe-konsole.test.js` (`mobil-ansicht-probe.mjs`), `tools/redesign-wachen.test.js` (`design/mobil-seiten.css`) und der ID-Wächter (`pdKopfTerminBtn`, `pdKopfVerordnungBtn`). Mit Kemal klären.
6. Punkte 3 bis 9 aus der Notiz vom 23.12. wurden seitdem nicht erneut gegen main geprüft; dort kamen über 100 Commits dazu.

## Lehren
- `module/feiertage.js` und `module/berlin-datum.js` werden ohne `?v=` geladen. Neue Exporte dort können bei alter Browserkopie das ganze Dashboard anhalten; Neues in ein eigenes Modul mit Version legen.
- Das Testgerüst `redesign-fixture.js` reichte Zeilengrenzen nicht an `__rsAntwort` weiter. Jetzt gibt es `max`; Proben zu Listenlängen müssen es beachten.
- `raum-probe` ist an dem Tag rot, auf den ihre festen Testtermine fallen (23.12.2026).
- Eigene Testläufe nur per PID beenden, nie mit `pkill -f` auf den Probenpfad: andere Sitzungen starten dieselben Befehle.
- Browserproben nicht gleichzeitig mit den vollen Tests starten, sonst entstehen Zeitüberschreitungen statt Ergebnisse.

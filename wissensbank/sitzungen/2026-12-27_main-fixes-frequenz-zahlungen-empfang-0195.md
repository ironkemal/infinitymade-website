---
titel: Fehler auf main behoben, Therapiefrequenz in der Kassendatei, Gruppe „Empfang“ (0195)
typ: sitzung
datum: 2026-12-27
tags: [sitzung, abrechnung, physio, zahlungen, migration, tests, offene-punkte]
---

# Fehler auf main behoben, Gruppe „Empfang“ (27.12.2026)

Auftrag Melih: Fehler auf `main` beheben. Push und Migration mit GO vom 27.12.2026. Kurzfassung: `fortschritte/2026-12-27.md`.

## Live

| Commit | Inhalt |
|---|---|
| `c73b0280` | Physio-Therapiefrequenz wird streng gelesen, BG/Privat/Selbstzahler in allen Wegen zur Kassendatei gesperrt |
| `e9189666` | zwei verlorene Zahlungs-Fixes (`41165067`) nachgeholt, rote Tests und fünf Browserproben behoben |
| `dd9411ce` | Migration 0195: Vorgabegruppe „Sekreter“ heißt „Empfang“ |

## Therapiefrequenz (ZHE Feld 17, einstellig)

Maßgeblich ist `therapiefrequenzAusText` in `api-backend/billing/dta/zhe-kennzeichen.js`. Grundlage: Anlage 1 TP5 V21, Kap. 5.5.3.3.

| Text in der Verordnung | früher | jetzt | Beleg |
|---|---|---|---|
| „1-3x pro Woche“ | – | 3 | Anlage 1: höchster Wert der Spanne |
| ohne Angabe | – | 0 mit Hinweis V:01020 | Anlage 1 |
| „1x alle 4–6 Wochen“ | 6 | 1 | **Annahme** |
| „Flex (1–8 Wochen)“ | 8 | 1 | **Annahme** |
| „Täglich“ | – | 7 | **Annahme** |
| „2x täglich“ | 9 | hält an (`THERAPIEFREQUENZ_MEHRMALS_TAEGLICH`) | kein Wert festgelegt |
| nicht lesbar | 1 | hält an (`THERAPIEFREQUENZ_UNLESBAR`) | nicht raten |

„–“: früherer Wert hier nicht festgehalten. Podologie sendet immer 0.

Der Riegel für BG, Privat und Selbstzahler (`NICHT_GKV_ABRECHENBAR`, 422) sitzt im Mapper `mapPrescriptionToDtaShape`. Vorher ließen Vorprüfung und Korrekturrechnung (VKZ 04) sie in der Physio durch.

## Migration 0195

- Live am 27.12.2026, Ledger `20261227201929`. 18 Vorgabegruppen umbenannt, keine „Sekreter“ übrig, Funktion prüfsummengleich mit der Datei.
- Nur der Name ändert sich. IDs, Rechte und Zuordnungen bleiben. Selbst angelegte Gruppen bleiben unberührt.
- Nächste freie Nummer: **0196**. Die Entwürfe von Ergo/Logo rücken weiter.

## Geprüft

- Frontend 4004, Backend 3214, Tools 969, Merkez 151 ohne Fehler, Typprüfung grün, 60 von 60 Browserproben, 48 von 48 Läufen der Migrationskette.
- Sieben Frontend-Dateien auf app.praxura.de gleich dem Commit, alle Builds grün.
- **Nicht geprüft:** laufende Backend-Version (kein öffentlicher Versionsabruf), Kassendatei mit echter Annahmestelle, Altfälle im Bestand, Box.

## Offen

1. Annahmen zur Frequenz (Abstände = 1, „Täglich“ = 7) bei einer Datenannahmestelle klären.
2. Beim Zusammenführen mit Ergo/Logo: `therapiefrequenzErgoLogo` durch `therapiefrequenzAusText` ersetzen und die Physio-Ausnahme am BG-Riegel entfernen.

## Lehren

- Browserproben nie gleichzeitig mit den Testsuiten starten. Unter Überlast fielen sechs Proben aus, einzeln waren alle grün.
- Feste Wartezeiten in Tests brechen unter Last (Kundenbereich, Passwort-Hash). Auf das Ergebnis warten, nicht auf die Uhr.
- Sortierte Textvergleiche in Datenbanktests mit `COLLATE "C"` schreiben, sonst hängt das Ergebnis am Datenbank-Image.
- Fertige Korrekturen können in einem Branch liegen bleiben: Vor „behoben“ prüfen, ob der Commit auf `main` ist.

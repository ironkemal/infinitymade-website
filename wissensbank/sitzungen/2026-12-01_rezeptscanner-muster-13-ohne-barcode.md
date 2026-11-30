---
titel: Rezeptscanner · Muster 13 ohne Barcode
typ: sitzungsnotiz
angelegt: 2026-12-01
status: live geprüft, Praxisabnahme offen
tags: [rezeptscanner, muster-13, pdf417, ocr, qa]
---

# Rezeptscanner · Muster 13 ohne Barcode

## Ablauf

Der PDF417-Barcode hat Vorrang. Ohne lesbaren Barcode übernimmt der Scanner eindeutig beschriftete Angaben aus der PDF-Textschicht oder aus gedrucktem Text in Scans und Fotos. Die Erkennung läuft im Browser. Der lokale OCR-Worker lädt seine Bibliothek und Sprachdatei über die App-Domain und verarbeitet die Bildpixel mit gesperrtem Netzwerkzugriff.

Die bestehende Muster-13-Maske zeigt die erkannten Felder und die Vorlage. Die Praxis wählt den Patienten und bestätigt den Abgleich vor dem Speichern. Änderungen setzen die Bestätigung zurück. Handschrift, Unterschrift und unklare Kästchen brauchen den menschlichen Abgleich.

## Prüfergebnisse

| Testdatei | Lokal beobachtetes Ergebnis |
|---|---|
| 01 · digitales PDF und 02 · Scan mit 220 dpi | Import über PDF417 |
| 03 · schräger Scan mit 150 dpi | Import über Texterkennung |
| 04 · unscharfer Scan mit 60 dpi | Verständliche Meldung und manuelle Erfassung |
| 05 · digitales PDF ohne Barcode | Import über die Textschicht |

Die fünf Dateien wurden in Chromium, WebKit und Firefox geprüft. Fall 03 benötigte in Firefox unter lokaler Last bis zu 42 Sekunden. Die aus Fall 05 gerenderte PNG-Datei ergab ebenfalls einen Entwurf. Am öffentlichen AOK-Vordruck wurden ein leerer Negativfall und eine fiktiv befüllte Variante geprüft. Letztere lieferte in Chromium ICD-10, Heilmittel und Einheiten.

Der lokale Prüflauf des Dateidialogs bestand 54 von 54 Fällen. Er deckte Vorschau, Abbruch, erneute Bestätigung nach Änderung und die Speichersperre ab. 34 gezielte Modultests bestanden. In der projektweiten Werkzeugsuite scheiterte der bestehende wochentagsabhängige Bekçi-Test 47.

## Veröffentlichung und Restabnahme

Am 01.12.2026 auf `origin/main` veröffentlicht. Scanner-Commits `0143b956` und `24ef43a0`. Der freigegebene Push enthielt außerdem Anamnese-Fix `d709f2af`.

Vercel hat den Deploy für `app.praxura.de` abgeschlossen. Acht ausgelieferte Dateien stimmten per SHA-256 mit dem Git-Stand überein. Der OCR-Worker lieferte eine eigene Content Security Policy mit WASM-Freigabe und gesperrtem Netzwerk.

Mit den ausgelieferten Modulen und der Live-Policy hat Chromium drei synthetische PDF-Fälle geprüft. Die Fälle 03 und 05 lieferten die erwarteten Felder und die Vorschau. Fall 04 zeigte den Hinweis auf manuelle Erfassung. Der Test lief ohne Login, ohne Schreibaufrufe und ohne Konsolen- oder Netzwerkfehler.

Die physische Kamera und der Speichervorgang in einer angemeldeten Live-Praxis bleiben eigene Abnahmeschritte. Für die Praxisabnahme ausschließlich freigegebene QA-Daten und -Konten verwenden.

## Fundstellen

- Scanner und PDF-Import `module/rezept-barcode-scan.js`, lokale Texterkennung `module/rezept-text-scan.js`.
- Browserprobe `tools/browser-probe/rezept-barcode-probe.mjs`, synthetische Eingaben `tools/browser-probe/fixtures/m3/`.
- Öffentliche Prüfmuster W-31 in [[REGISTER]].
- [Umsetzung und vollständiger lokaler Prüfumfang](../../fortschritte/2026-11-30.md#rezeptscanner--muster-13-ohne-barcode)

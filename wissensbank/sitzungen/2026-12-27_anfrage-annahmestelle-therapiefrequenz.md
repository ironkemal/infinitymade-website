---
titel: Anfrage an die Datenannahmestelle zur Therapiefrequenz (Antwort erwartet)
typ: sitzung
datum: 2026-12-27
status: wartet-auf-antwort
tags: [sitzung, abrechnung, 302, annahmestelle, therapiefrequenz, offene-punkte]
---

# Anfrage zur Therapiefrequenz: Antwort erwartet

**Stand 27.12.2026:** Am 27.12.2026 von Melih verschickt, vorgesehener Empfänger IQVIA HSS (`info302@iqvia-hss.de`). Zusätzlich empfohlen: GKV-Spitzenverband, weil er die Anlage herausgibt.

**So geht es weiter:** Melih gibt die Antwort an Claude. Wer in einer Sitzung zu § 302 oder zur Therapiefrequenz arbeitet, fragt Melih kurz, ob sie da ist. Vorgeschichte: [[2026-12-27_main-fixes-frequenz-zahlungen-empfang-0195]].

## Fragen und heutiges Verhalten

Feld „Therapiefrequenz“, Segment ZHE, Anlage 1 TP5 V21 und V22, Kap. 5.5.3.3, einstellig. Geregelt sind nur Spanne (höchster Wert) und fehlende Angabe („0“).

| Nr. | Frage | Heute im Code | Antwort |
|---|---|---|---|
| 1 | Abstände über eine Woche („1x alle 4-6 Wochen“, „1x monatlich“) | 1, Annahme | offen |
| 2 | „Täglich“: 7 oder 5? | 7, Annahme | offen |
| 3 | „2x täglich“: passt nicht in ein Zeichen | hält an, keine Datei | offen |
| 4 | Folge eines abweichenden Werts: Abweisung, Absetzung oder nichts? | – | offen |
| 5 | Gilt das auch für V22 ab 01.02.2027 und für alle angenommenen Kassen? | – | offen |

## Wenn die Antwort da ist

1. Antwort mit Datum, Absenderstelle und Fundstelle in die Tabelle eintragen, ohne Namen von Sachbearbeitern. Festhalten, für welche Kassen sie gilt.
2. `gkv-302` prüfen lassen. Eine Annahmestelle ersetzt nicht die Anlage; widersprechen sich zwei Stellen, entscheidet Melih mit Kemal.
3. Bei Abweichung `therapiefrequenzAusText` und `haltBeiMehrmalsTaeglich` in `api-backend/billing/dta/zhe-kennzeichen.js` samt `therapiefrequenz.test.js` anpassen. Beim Ergo/Logo-Bau dieselbe Fassung verwenden.
4. Status oben auf `erledigt` setzen und den Eintrag in `SITZUNGEN.md` nachziehen.

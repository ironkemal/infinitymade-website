# Ergotherapie und Logopädie: Inventur (07.12.2026)

> Nur aus dem Code gelesen (Stand `origin/main` 07.12.2026), nichts live geprüft. Erstellt mit den Beratern `physio` (Oberfläche, Ablauf) und `gkv-302` (Abrechnung). Zahlen in Katalogen gehören `gkv-302` und brauchen die Zweifach-Prüfung nach K-A1. Keine Preise.

**Kurzfassung:** Eine Ergo- oder Logo-Praxis kann heute keine Kassenleistung über Praxura abrechnen. Die Positionsdaten liegen im Backend, kommen aber weder im Katalog noch in der Preisauflösung an. Vor dem ersten Ergo-/Logo-Kunden mit Kassenabrechnung ist das ein Veto von `gkv-302`.

## Blockierend

| Nr | Befund | Beleg | Aufwand |
|---|---|---|---|
| 1 | Leistungskatalog leer: `ergotherapie: []`, `logopaedie: []`; `autoSeedGkvServices` bricht ab | `dashboard.js:7858-7860`, `:7717`, `:7943` | mittel |
| 2 | Preisauflösung kennt nur Physio-Positionen; Ergo (54xxx) und Logo (33xxx) laufen in 422 `PREIS_POSITION_UNBEKANNT` | `api-backend/billing/preise/resolver.js:85-95`; `ergo_positions.js`/`logo_positions.js` nur von `preise_pruefen.mjs` gelesen | mittel |
| 3 | Katalog-Sync schreibt nur Physio und Podologie | `sync_heilmittel_katalog.js:28-29` | klein bis mittel |
| 4 | Präfix-Übersetzung kennt nur die Abrechnungscodes 21/22/27/28; Anlage 3 V21 nennt zusätzlich 23/24/25 (Logo) und 26 (Ergo) | `physio_positions.js:163`, Anlage 3 V21 Z. 464-469 | klein |

## Nötig vor dem ersten Ergo-/Logo-Kunden

| Nr | Befund | Beleg | Aufwand |
|---|---|---|---|
| 5 | Behandlungsbeginn und Sitzungsplan nur für Physio; `fristen.js` überspringt die Beginnfrist still, ein zu später Beginn wird nicht erkannt. **Falle:** Logo wird als `'stimme'` gespeichert, der geplante Fix `IN ('physio','ergo','logo')` würde Logo verfehlen | Migration 0124 (Z. 11/42/56), 0128 (Z. 82), `module/sitzungsfortschritt.js:164/172`, `fristen.js:106`, `db/SCHEMA.sql:3507`, `dashboard.js:12909` | klein |
| 6 | Ergo-Blanko-Fehlermeldung ist falsch: behauptet, es gebe keinen Vertrag nach §125a (gilt seit 01.04.2024); die §125a-Vergütung (W-36) fehlt in `ergo_positions.js`; Verordnungsart 05 nicht abgebildet. Die Tests BLK-012/013 sind als „bewusst" markiert | `validate.js:128`, `:144-149` | mittel bis groß |
| 7 | Ergo-Preise (Anlage 2, Quelle W-32) liegen nicht im Repo, zweite unabhängige Lesung fehlt | K-A1, `tools/bekci-ajan/SPEC.md` | Kemal |

## Störend

| Nr | Befund | Beleg | Aufwand |
|---|---|---|---|
| 8 | Akte zeigt Ergo/Logo den Physio-Befund (Gelenkmessung, Kraftgrad, Schmerzskala) und „Messreihen"; ein eigener Ergo-/Logo-Befund fehlt, die Anamnese ist nur ein Entwurf | `dashboard.js:542`, `akte-podo.js:58-60`, `anamnese-formulare.js:243-244` | Ausblenden klein, eigener Befund groß |
| 9 | Verordnungs-Import: Logo wird als „Podologie" beschriftet, Vorlagen nur für Physio und Podologie | `verordnung-import.js:702-703` | klein |
| 10 | Kein Abgleich ICD zu Diagnosegruppe für Ergo/Logo; `legs.js:35` verweist noch auf die abgelaufene Ergo-Anlage 2 von 2024 | `standardRules.js:125`, `legs.js:35` | mittel |

## Kosmetisch

- Ergo/Logo bekommen das komplette Physio-Menü inklusive „Anatomiekarten" (`nav-registry.js:147`); die Akte sagt „Rezepte" statt „Verordnungen" (`akte-podo.js:64`).

## Geprüft und in Ordnung (belegt)

- Diagnosegruppen-Codes sind vollständig: Ergo 10 (SB1-3, EN1-3, PS1-4), Logo 14 (ST1-4, SP1-6, RE1-2, SF, SC), abgeglichen mit der HeilM-RL (`diagnosegruppen.json`).

## Nicht geprüft

- Vermutet, nicht gelesen: ob das Heilmittel-Feld der Verordnung (`dashboard.js:12810`) für Ergo/Logo nichts findet (Suchfunktion in der DB nicht gelesen); ob Patientenrechnungen außerhalb der Kassenabrechnung still mit 0 € entstehen; Preise der Logo-Positionen Zeile für Zeile; Mengen je Diagnosegruppe (nur Stichprobe).

## Fragen an einen echten Ergo-/Logo-Partner (nichts erfinden)

1. Welche fünf Positionen rechnet ihr am häufigsten ab, mit welcher Standarddauer?
2. Was dokumentiert ihr im Erst- und Verlaufsbefund? Gibt es Pflichtformulare?
3. Passt der Anamnese-Entwurf? Was fehlt, was ist überflüssig?
4. Anteil Hausbesuche und Besuche in Einrichtungen (Kita, Schule, Heim)? Gruppenbehandlungen?
5. Prüft der Empfang die Frist für den Behandlungsbeginn schon bei der Annahme der Verordnung?
6. Logo: Mit wem sprecht ihr Termine und Bescheide ab, mit Patient oder Eltern?
7. Intern „Rezept" oder „Verordnung"?

Fragen an Kemal: Wie viele Blanko-Verordnungen haben Ergo-Interessenten tatsächlich? Welche Qualifikation (Schlüssel 23/24/25) haben die Logo-Kunden? Bekommt die Ergo-Anlage 2 (W-32) die zweite unabhängige Lesung?

## Empfehlung

Nichts davon wird ohne Antwort von `physio`/Partner und Freigabe von `gkv-302` gebaut. Reihenfolge, sobald ein Ergo-/Logo-Kunde ansteht: 1-4 zusammen als ein Block (Katalog, Sync, Preisauflösung, Präfix, mit Tests), dann 5, dann 6. Bis dahin Ergo/Logo ohne Kassenabrechnung über Praxura onboarden (externes Abrechnungszentrum) oder gar nicht, so wie in `CLAUDE.md` (Vertikal-Reihenfolge: erst Podologie).

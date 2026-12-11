---
titel: Online-Terminanfrage — Leistungsauswahl patientenfreundlich (Kurzinfo, Suche, Gruppen, „Praxis wählt“, online buchbar)
typ: sitzung
angelegt: 2026-12-11
tags: [sitzung, terminanfrage, booking-request, leistungen, hwg, legal-de, migration-0178, onprem, barrierearm, mobil]
commits: [ca15d3e2, 732cc633, a491729f, a42725f2]
---

# Online-Terminanfrage: Leistungsauswahl patientenfreundlich

Auslöser: Melih (10.12.) mit zwei Screenshots der öffentlichen Anfrageseite: Leistungen durchsuchbar
machen, unter jedem Namen eine kurze Zusammenfassung, Klick zeigt mehr; Seite allgemein für
Patient:innen verbessern, Design bleibt. Danach Vorschläge 1–5 einzeln mit GO gebaut.

## Befunde vor dem Bau

- **Jede Leistung doppelt:** Praxis mit zwei Standorten hat jede Leistung je `business_id` kopiert;
  die Seite hat keinen Standortschritt und zeigte beide Zeilen.
- **Absenden ohne E-Mail und Telefon möglich** (beide „optional“); das Widget verlangte schon eins.
- **Abrechnungspositionen buchbar:** „Hausbesuchszuschlag“, „Therapiebericht“ u. ä. standen in der
  Auswahl. `is_internal` passt nicht (bedeutet Kalender-Blocker und nimmt aus der Therapeutenstatistik).
- **Fehlerfelder:** roter Text statt roter Rahmen (`design/oeffentlich.css` färbt `.error`, und die
  `body.br-page`-Rahmenregel überdeckte `.br-field input.error`).

## Was live ist

| Commit | Inhalt |
|---|---|
| `ca15d3e2` | `/api/services/public` fasst gleiche Leistungen zusammen (`api-backend/lib/leistungen-einmalig.js`; Zeile mit eigener Beschreibung gewinnt). Kurzinfo + „Mehr erfahren“ (`module/leistung-info.js`), Suche ab 6 Leistungen (Umlaute egal, Alltagswörter wie „Rücken“). Feld „Beschreibung für Patient:innen“ im Leistungsformular (`module/leistung-beschreibung.js`, Spalte `services.description`). E-Mail oder Telefon Pflicht (Client + Server, `pruefeKontaktNeuePerson`). |
| `732cc633` | Karte „Weiß ich nicht, die Praxis wählt“ (GKV/BG oben, sonst unten; Anfrage ohne `service_id`, Praxis wählt beim Bestätigen). Server nimmt ohne Leistung nie automatisch an. Geburtsdatum als TT/MM/JJJJ (`module/datum-dreiteilig.js`, Datenschritt + Patientensuche). Roter Fehlerrahmen. |
| `a491729f` | Migration `0178_leistung_online_buchbar` (SaaS live 11.12., Ledger `20261211212842`): `services.online_buchbar` + Vorbelegung false für Zuschlag/Aufschlag/Therapiebericht/Wegegeld (14 Zeilen). Schalter „In der Online-Terminanfrage anzeigen“. Feste Zurück/Weiter-Leiste bis 720 px. |
| `a42725f2` | Ab 10 Leistungen Zwischenüberschriften (Fußbehandlung, Krankengymnastik, Manuelle Therapie, Massage und Lymphdrainage, Wärme und Kälte, Strom/Ultraschall/Geräte, Weitere Leistungen); beim Suchen flach. |

## Entscheidungen und Prüfer

- **legal-de (HWG):** Freigabe mit Änderungen, kein Veto. Texte beschreiben nur den Ablauf, ohne
  Wirkungsversprechen; unter jedem Standardtext „Allgemeine Beschreibung, keine medizinische
  Beratung …“. Auflage: Praxis sieht den aktiven Standardtext und kann ihn ersetzen → Feld im
  Leistungsformular mit Anzeige des Standardtexts. Eigene Beschreibung der Praxis hat Vorrang.
- **onprem zu 0178:** OK mit drei Bedingungen, alle umgesetzt — B1 Ausweichabfrage ohne
  `online_buchbar` bei 42703, B2 nur `=== false` ablehnen, B3 Migration live vor Push und Schalter
  nur, wenn die Spalte da ist. Hinweis: Namensregel ist wackelig → nur einmalige Vorbelegung,
  danach entscheidet der Schalter.
- **Unbekannte Namen** bekommen keinen Text statt eines geratenen; Abrechnungspositionen keinen Text.
- **Gruppen** nur über den Namen, gegen alle Live-Titel geprüft; Massage wird zuerst erkannt
  („Fußreflexzonenmassage“), „beide Füße“ wird als `fuesse` normalisiert.

## Geprüft

- Testsuiten je Schritt grün (frontend zuletzt 3640/0, backend ohne neue Fehler, tools 0 Fehler),
  Typfehler unverändert, `dashboard.js` nicht gewachsen.
- Browserprobe `tools/browser-probe/anfrage-leistung-probe.mjs` (1280 + 390 px, synthetische Praxis):
  keine Doppelten, Suche, Aufklappen ohne Auswahl, „Praxis wählt“, Geburtsdatum (leer, 31.02.,
  Zukunft, Korrektur), Kontaktpflicht, Sticky-Leiste, Gruppen.
- **Live (QA-Praxen, synthetisch):** öffentliche Liste ohne Doppelte (40 Zeilen → 21) und ohne
  Abrechnungspositionen; Schalter im Dashboard aus → DB false → aus der Liste, an → zurück;
  Anfrage mit ausgeblendeter Leistung → 400, keine Anfrage, kein Patient.
- **Nicht live geprüft:** Sticky-Leiste auf echtem Handy (nur 390 px lokal).

## Stolperstellen

- Messung der Sticky-Leiste in Playwright erst nach der Einblend-Animation (`translateY(8px)`).
- Cache-Version in **jedem** Importeur nachziehen: `leistung-info.js` ← `leistung-beschreibung.js`
  ← `leistungs-raum.js` ← `dashboard.js` ← `dashboard.html`.
- Neue Migration: `api-backend/db/erwartete-zaehler.json` (`bis_version`) mitziehen, sonst lehnt das
  Pre-commit-Gate ab; `-- SaaS:`-Kopfzeile erst nach dem Live-Einspielen (O-129-Test).
- Alte Probe `termin-anfrage-bis-liste-probe.mjs` scheitert schon vorher nach dem Absenden (Drift).

## Offen

- Nichts aus diesem Auftrag. Nächste freie Migration: `0179`.

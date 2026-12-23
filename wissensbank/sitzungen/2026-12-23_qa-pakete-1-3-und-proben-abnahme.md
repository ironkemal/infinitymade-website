---
titel: QA-Prüfbericht 20.12. — Fix-Pakete 1–3, Browser-Proben & Lizenz-Gate
typ: sitzung
angelegt: 2026-12-23
tags: [qa, physio, browser-probe, mailversand, onprem]
---

# QA-Prüfbericht 20.12. — Fix-Pakete 1–3, Browser-Proben & Lizenz-Gate

## Anlass
Auswertung des Browser-Prüfberichts vom 20.12.2026 (Physio-Testkonto) gegen Code und Backend, anschließende Umsetzung aller drei Fix-Pakete, Aufbau einer Browser-Regressionsprobe sowie Gesamtprüfung aller 43 Playwright-Proben und der Testsuite.

## Erledigt (lokal getestet & gepusht)
- **Paket 1 (`99eeb5d9`, gepusht `dba9be52`):**
  - `GET /api/mailversand/status` (`api-backend/routes/mailversand.js`) für alle Praxismitglieder ohne Secrets; dynamische Versand-Badges (`aktualisiereVersandBadge` in `module/mailversand.js`) ersetzen festes „✓ Bereit“ in Patientenpost & Zuweiser.
  - `POST /api/booking-request/create` (`api-backend/server.js`) liefert `mail_aktiv`; `booking-request.js` zeigt den E-Mail-Bestätigungssatz nur bei aktivem Versand.
  - Automatischen Zahlungsdialog nach Entwurfsspeichern aus `saveInvoice()` entfernt (`dashboard.js` um 9 Zeilen geschrumpft: `16.494 → 16.485`).
  - GKV-Patient verlangt beim Speichern eine Krankenkasse (`module/patient-pflichtfelder.js`).
- **Paket 2 (`11d7255e`, gepusht `dba9be52`):**
  - `naechsterWunschtag()` (`module/serien-vorschlag.js`) setzt in `module/anfrage-bearbeiten.js` den nächsten passenden Wunschtag statt heute.
  - Therapeuten-Dropdown lädt `employee_services`, markiert/deaktiviert nicht zugeordnete Personen (`therapeutenOptionenHtml`) und aktualisiert beim Leistungswechsel.
  - Online-Anfrage-Zusammenfassung (`booking-request.js`) zeigt `full_name || name` statt „Gewählt“.
  - Rechnungsliste (`module/rechnung-ansicht.js`, `betragZelleHtml`) zeigt bei GKV Gesamtbetrag und Patientenanteil getrennt.
  - Stammdatennotiz (`leads.notes`) erscheint im Notizmodul (`module/patient-notizen.js`, `dashboard.html`).
- **Paket 3 (`f4ab2b0e`, gepusht `dba9be52`) + Boot-Fix (`adde14cc`, gepusht `c28a5f1a`):**
  - Eigenes Feld „Praxis-E-Mail“ unter Praxisdaten (`dashboard.html`/`dashboard.js` → `profiles.email`).
  - Tastaturfreundliche 24h-Zeitauswahl neben `#bkStart` (`module/termin-zeitauswahl.js`), beim Dashboard-Start initialisiert (Bug-Fund durch neue Browser-Probe).
  - Klare Hinweistexte für Zahlungsjournal (GoBD), Auswertungen (Verordnungssitzungen vs. Therapeuten-Auslastung) und Impressum/Anschrift (`module/praxis-rechtslinks-einstellungen.js`).
- **Browser-Proben & Lizenz-Gate (`adde14cc`, `0b642f3f`, `19494fc6`):**
  - Neue Playwright-Probe `tools/browser-probe/qa-pakete-probe.mjs` in `npm run probe`.
  - `tools/browser-probe/physio-ablauf-probe.mjs` + `tools/redesign-harness.mjs`: fehlende Stubs für `GET /api/ausfall-melden/berechtigung` und `GET /api/mailversand/status` ergänzt → `probe:physio` 7/7 grün.
  - `tools/browser-probe/raum-probe.html`: festes Datum `'2026-12-22'` auf relatives Folgedatum (+7 Tage) umgestellt → `75/75` grün (alle **43/43** Browser-Proben grün).
  - `tools/lizenz-daten-offen.test.js`: an den per Konsey 21.12.2026 beschlossenen 0189-Lesemodus (`api-backend/lib/nur-lesen.js`, `public.mandant_schreibbar`, `public.services_oeffentlich_buchbar`) angepasst → `4/4` grün.

## Beleg (lokal geprüft)
- `npm test`: **7.789 bestanden, 0 fehlgeschlagen** (`frontend` 3.779, `backend` 3.036 / 5 übersprungen / 3 geplante TODOs, `tools` 830 / 1 übersprungen, `merkez` 144).
- `npm run typecheck`: **0 Fehler**.
- `npm run probe`: **43/43 bestanden** + `npm run probe:physio`: **7/7 bestanden**; **0** `?v=`-Cache-Busting-Drift.

## Offen
- Live-Browser-Nachtest der Fix-Pakete 1–3 auf der Testbox nach CI-Build und Box-Update.
- Rezept-OCR bleibt bewusst deaktiviert (`503 AI_OCR_DISABLED`, `AI_MODE=aus`).

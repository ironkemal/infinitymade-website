---
titel: 3-Spalten-Terminkarten (6 Bereiche, ohne Fotos, 24h) & Live-Migration 0135
typ: sitzungsnotiz
angelegt: 2026-11-29
quelle: Umsetzung, Rebase, Live-Migration & Live-Abnahme auf app.praxura.de (27.–29.11.2026)
tags: [sitzung, ui, terminkarte, booking, widget, anfragen, warteliste, arbeitszeiten, migration-0135, live-test]
---

# 3-Spalten-Terminkarten (6 Bereiche) & Live-Migration `0135` (27.–29.11.2026)

> **Hinweis:** Interne Sitzungs- und Abnahmenotiz, keine amtliche Quelle (siehe [[README]] und [[SITZUNGEN]]).

## 1. Gemeinsame 3-Spalten-Terminkarte & 6 angebundene Bereiche

- **Design-Vorgaben:** Ruhige Drei-Spalten-Struktur (Links: textbasiertes Monogramm & Kontext **ohne Fotos**, Mitte: Monatskalender `MO–SO` mit dezent hinterlegten freien Tagen, Rechts: klickbare 24-Stunden-Zeitslots `>= 44 px` ohne `12 Std / 24 Std`-Umschalter), Praxura-Anthrazit/Weiß, Light & Dark Mode, responsive ab `320 px`.
- **Umgesetzte Dateien & Commits (auf `origin/main`):**
  1. **Kernkomponente (`5349edef`):** `design/termin-picker-karte.css`, `module/termin-picker-karte.js`, `module/termin-picker-karte.test.js`
  2. **Öffentliche Buchungsseite (`a9135d94`):** `booking.html`, `booking.js`, `design/oeffentlich.css` — `avatar_url`-`<img>` entfernt, 3-Spalten-Karte bis `920 px`, helle 24h-Slot-Buttons, kein Doppel-Schatten unter `data-design="neu"`.
  3. **Einbettbares Buchungs-Widget (`55fb5fe3`):** `widget/booking-widget.html`, `widget/booking-widget.css` — Desktop-3-Spalten-Layout in Schritt 2 (`>= 860 px`), strikt CSP-konform (`widget-probe.mjs` `55/55`).
  4. **Termin-Anfragen „Bearbeiten & bestätigen“ (`3f20fd5e`):** `module/anfrage-bearbeiten.js`, `module/anfrage-nachricht.js`, `dashboard.html`, `dashboard.js` — 3-Spalten-Karte mit freien 24h-Slots direkt im Dialog.
  5. **„Neuer Termin / Verschieben“ (`12c16cae`):** `module/termin-modal-picker.js`, `module/termin-modal-picker.test.js`, `dashboard.html`, `dashboard.js` — über `#bkTerminPickerToggle` an `#bkStart` aufklappbar, bidirektional synchronisiert.
  6. **Warteliste → Nachrücker einbuchen (`ca266d5d`):** `module/warteliste-einbuchen.js`, `module/warteliste-einbuchen.test.js`, `module/warteliste-ansicht.js`, `dashboard.js` — neuer „Einbuchen“-Knopf mit Wunschtag-/Wunschzeit-Abgleich und `matched`-Übergang.
  7. **Verfügbarkeit & Sondertage (`52b4694a`):** `module/arbeitszeiten-kalender.js`, `module/arbeitszeiten-kalender.test.js`, `dashboard.html`, `dashboard.js` — 3-Spalten-Verfügbarkeitskarte ab Montag (`MO–SO`) mit Tagesdetails.
- **Dashboard-Gate:** `dashboard.js` durch Auslagerung von `17.431` auf `17.327` Zeilen geschrumpft (`-104` Zeilen).
- **Abstimmung:** Parallel-Agent „Design Verbesserung“ hat `booking-request.html/.css/.js` (`942babe8`, `81b85fde`, `96ff3cc3`, [[2026-11-29_booking-request-v4-redesign]]) an denselben Tokens ausgerichtet.

## 2. Live-Migration `0135_kostentraeger_dfu_email` (`537e5879`)

- Versioniert unter `api-backend/db/migrations/0135_kostentraeger_dfu_email.sql` (`-- SaaS: angewandt 27.11.2026`).
- Live auf Produkt-Supabase ausgeführt (Migrations-Ledger `20261127220212`) und verifiziert: **`35`** Kostenträger mit `dfu_email` auf **`14`** eindeutige Ziele (Stichprobe: AOK `100295017 → da@dta.aok.de`, AZE `107436557 → inbox@tp5.arz-emmendingen.de`, DDG `660510336 → dta302@ddg-online.de`).
- Beim Rebase auf `origin/main` sauber mit `0136_ai_audit_reasoning_and_audio` in `db/SCHEMA.sql`, `db/SCHEMA-RLS.sql` (`table_columns: 1599`) und `api-backend/db/erwartete-zaehler.json` (`bis_version: "0136"`, Kural 6 zählerneutral) zusammengeführt; `funktionen/INDEX.*` (`5947` Funktionen / `769` Dateien) und `db/NUTZUNG.*` (`110/110`) aktualisiert (`942babe8`).

## 3. Prüf- und Live-Abnahme-Ergebnisse

- **Lokal:** `61/61` Modul-/Widget-/AZE-Pipeline-Tests, `55/55` `widget-probe.mjs`, `render-probe.mjs` (0 Konsolenfehler), Playwright `1440/768/390/320 px` Light & Dark (`0 px` Überlauf, `0` Fotos, Slot-Buttons `>= 44 px`), `tabellenkarte --check` (`110/110`), `check-namen.sh` & `check-dashboard-size.sh` grün.
- **Live (`https://app.praxura.de` & `https://n8n.infinitymade.de`, 29.11.2026):** Alle 8 neuen/aktualisierten Assets HTTP `200`, `dashboard.html` auf `?v=20261129tpk1`, `booking.html` / `widget/booking-widget.html` / `booking-request.html` bei `1440 px` & `390 px` ohne Überlauf, ohne Fotos, ohne JS-Fehler, Live-Widget-CSP aktiv, Backend `/health` HTTP `200`.

## 4. Weiterhin extern offen (Melih)

- Echter ITSG-Zertifikatsantrag (`590537440`) + POSTIDENT + Freischaltbrief.
- Echter AZE-E2E-Versand (`TSOL0001` + `TSOL0001.AUF` `03/03`) an `inbox@tp5.arz-emmendingen.de` (Betreff `590537440`), sobald die echte `.p12` vorliegt.

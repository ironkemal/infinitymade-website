# 2026-11-29 — Redesign Online-Terminanfrage (`booking-request.html`, v4)

## Anlass & Abstimmung
- Überarbeitung von `booking-request.html`, `booking-request.css` und `booking-request.js` in direkter Abstimmung mit dem parallelen Kalender-Redesign (`design/termin-picker-karte.css`, `booking.html`, Commits `5349edef..f914ed95`).
- Leitlinien aus Nutzer-Feedback:
  1. **Vertraute, einfache Struktur erhalten** (einspaltiger zentrierter Fokus, 2×2-Auswahlraster, keine ablenkende Seitenleiste).
  2. **Maximale Verständlichkeit für alle Patienten** (Alltagssprache statt Fachkürzel-Ballast, große Klickflächen, `52 px`-Buttons, eindeutiger `24 px`-Auswahlkreis mit Haken).
  3. **Keine Emojis** (durch monochrome 1,8–2 px SVG-Icons bzw. Text-Monogramm `Alle` ersetzt).
  4. **Strikt kein Blau** (auf `body.br-page` werden blaue Fokus-/Hover-/Link-Regeln aus `design/oeffentlich.css` gezielt durch `#0B0F17` überschrieben).

## Geänderte Dateien & Commits
- `942babe8`: `booking-request.html`, `booking-request.css`, `booking-request.js` (v4-Redesign, Cache-Buster `?v=20261128v4`).
- `81b85fde`: `booking-request.css` (Spaltenbreite `.br-scheduler-prefs` in Schritt 4 auf `200px 1fr 220px` gegen einwortige Umbrüche).

## Verifikation
- **Unit-Tests:** `node --test module/anfrage-anliegen.test.js` → 14/14 PASS.
- **Browser-Probes:** `p08-oeffentlich.mjs` PASS (`ueberlauf: 0`, `kleinesZiel: 0` bei 1440 px & 390 px); `termin-anfrage-bis-liste-probe.mjs` 7-Schritte-Flow mit `routingFehler: []`, `browserFehler: []`.
- **Statische & visuelle Prüfungen:** 0 Emojis, 0 Blau-Treffer (`rgb(37, 99, 235)`), 0 Überlauf auf Desktop & Mobile, alle Repo-Gates grün.
- **Live-Abnahme (`https://app.praxura.de/booking-request.html`):** PASS — HTTP 200, `?v=20261128v4` und `.br-scheduler-prefs` live ausgeliefert, 0 Emojis, 0 Blau, 0 Überlauf, 0 Konsolen-/Seitenfehler.

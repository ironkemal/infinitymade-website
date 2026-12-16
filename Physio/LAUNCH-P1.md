# Physio-Launch P1 — kritischer Pfad

## Stand 16.12.2026: Lokale Restarbeiten A–D abgeschlossen (bereit für Push-GO & 15-Min-Live-Abnahme)

Zusätzlich zum Stand 14.12.2026 (Migrationen `0180`–`0186` live) sind lokal umgesetzt, geprüft und committet (noch **nicht** gepusht — wartet auf Push-GO):
- **Rollen-Korrekturen R1 + R2 Option B:** Empfang (Mitarbeiter mit Kalenderrecht) darf „Nicht erschienen“ / „Doch behandelt“ auch auf fremden Terminen bedienen (`darfNichtErschienen`). Kassieren bleibt für Therapeuten offen, aber Belegliste/Export, Zuzahlungs-Storno und Ausfallrechnung erfordern Modulrecht `abrechnung` (`hatAbrechnungsRecht`).
- **Neue Browser-Proben (`npm run probe`):** `physio-rollen-probe.mjs` (Empfang vs. Therapeut) und `physio-390-probe.mjs` (390 px Therapeutenweg + `booking.html`, 0 px Überlauf), plus `390 px` in `widget-probe.mjs` und `anfrage-leistung-probe.mjs` eingehängt.
- **7 migrationsfreie Restfixes (B1–B7):** Rechnungseditor prüft GKV-Zuzahlung gegen Server-Soll (E1), Zahlungsdialog-Button springt nicht mehr weg, Abschlussdialog prüft zurückgenommene Sitzungen vorab, Offene-Posten-Liste aktualisiert parallel + sofortiges Zeilen-Feedback, Startseite-Untertitel im Extern-Modus korrigiert, `mahnwesen.routes.js` blättert Ausfallrechnungen über 1000 Zeilen, `abrechnung-verlauf.js` zeigt Lesefehler mit Retry, B2-Benchmark-Flake bereinigt.
- **Box-Verifikation & § 302-Hygiene:** `vollkette-box.sh` physisch auf `0186` gemessen (`183` Migrationen, 0 Abweichungen, `erwartete-zaehler.json` aktualisiert), lokaler Docker-Stack-Test für M3 (`tools/box-abnahme-m3/abnahme.mjs`), ITSG-Trust-Anchor-Workflow bereinigt alte `.der`-Dateien vor dem Kopieren, `RELEASE-STANDARD.md` auf 6 Buckets nachgezogen.

### Kompakte Live-Checkliste für Melih (~15 Min., nach Push-GO)
1. **QA-Konto vorbereiten:** 1 Empfang-Konto aktivieren + Test-Berater-/Mandantennummer (getrennte Erlöskonten Privat/Zuzahlung) eintragen.
2. **Rollen live:** Als **Empfang** (fremder Termin → „Nicht erschienen“, Ausfallrechnung, Zuzahlung-Storno, Rechnungen) und als **Therapeut** (eigener Termin → Abschluss + Rücknahme heute, kein Rechnungen-Zugriff, kein Storno/Ausfall) kurz gegenprüfen.
3. **Echtes Smartphone (390 px):** Therapeutenweg (Termin, Notiz, Abschluss, Rücknahme) und Buchungsseite einmal ohne Querscrollen bestätigen.
4. **3 offene Stichproben:** F-J2 (`0186`) an neuer GKV-VO, DATEV-Export (Privat-Beleg 21 auf Privat-Konto), Abrechnungsverlauf + Hinweistext *Einstellungen → Zuzahlung kassieren*.
5. **Box-Start (L1–L7):** Hetzner CX33 Probeinstallation, Backup+Restore, Alarm/Uptime, Update-Kanal, SSH-Übergabe, Vertrag + „Kassenabrechnung extern“ einschalten.

## Stand 14.12.2026: Software für Stufe 1

Physio-Restplan (13.12.) Releases A–E live, Migrationen `0180`–`0183` live, alles auf `main`:
Rechnungsabschluss mit Nummer erst beim Abschluss · Rückfrage statt stillem Datenverlust ·
Physio-Zuzahlung ab Termin 1 (Vertrag § 8) · Schalter „Kassenabrechnung extern“ / „Zuzahlung extern“
für den Parallelbetrieb mit THEORG · eine Offene-Posten-Liste · Sitzungsabschluss zurücknehmen ·
Erstattung, Storno nur bei Saldo 0, Zahlungsvermerk auf bezahlten Belegen.

QA-Abnahme (Belege in `fortschritte/2026-12-14.md`): Wege 1–6 und 8–12 als **Inhaber** bestanden,
Weg 4 und F5 nach Fix erneut bestanden. Urteil `qa-realitaetscheck`: **Start nur mit Auflagen.**

Vor dem ersten Praxistag noch offen (Software):
1. Rollen **Empfang** und **Therapeut** einmal durchklicken (Wege 1–9, Rechte) — Melih meldet an.
2. **Echtes Handy 390 px**: Therapeutenweg (Termin, Notiz, Abschluss) und Buchungsseite — Melih.
3. **Testbox** auf den aktuellen Stand bringen, Migrationen `0180`–`0183` und Selbstcheck prüfen,
   dann Box-Abnahme inkl. M3 (zwei Standorte) — kein SSH aus den Claude-Sitzungen.
4. In der Praxis „Kassenabrechnung extern“ einschalten; „Zuzahlung extern“ nach Partnerfrage #12.

Bewusst nach dem Start: M-20, M-28 (Mahnstufen), Kosmetik (Restplan „Bewusst nach dem Start“) und
die niedrigen Funde F2–F4, F11–F13, F16.

> Stand 19.11.2026 (Rest dieser Datei, nicht nachgeführt). Ziel: P1 arbeitet vor Eröffnung des zweiten Standorts (Ende Dez / Anfang
> Jan) im Alltag mit Praxura. Depo public → kein Kundenname, keine Stadt, kein Preis.
> Detailplan und Kemal-Entscheidungen: `PILOT-PLAN.md` (nicht hier wiederholt).

## Grundsatz: Launch in zwei Stufen

| Stufe | Inhalt | Abrechnung |
|---|---|---|
| **1 — Praxisalltag** | Kalender, Räume, Standorte, Team/Urlaub, Serien, Verordnung, Sitzungsabschluss, Befund/E-Akte, Vorlagen, Privat-/Zuzahlungsrechnung | GKV-Abrechnung bleibt in THEORG (PILOT-PLAN §1, Kemal 30.10.) |
| **2 — §302 in Praxura** | Physio-DTA, Entlassmanagement-Freigabe, Tages-Zuzahlung (#22) | parallel testen, dann umstellen |

Folge: **§302 liegt NICHT auf dem kritischen Pfad.** AZE 03.11.: Freigabe hängt am IK, nicht an
der Software → **wenn** P1 heute schon selbst elektronisch abrechnet, braucht es kein neues
Erprobungsverfahren, nur valide Dateien. Rechnet P1 über ein Abrechnungszentrum ab (Partnerfrage
#1), gilt das nicht automatisch.

Stand Stufe 2 (19.11.): Erste Physio-Testdateien (TSOL0101–0105, synthetisch) an das AZE-Testpostfach
geschickt. Die erste Runde wurde formal abgelehnt, weil der Betreff **nur** die Absender-IK enthalten
darf. Um 20:50/21:16 Uhr wurde mit Betreff `590537440` erneut geschickt. Zwei Runden lang kam keine
Ablehnung. **19.11., 22:25: Annahmebestätigung für alle 5 Dateien** („entspricht dem geforderten Aufbau,
an die nachgelagerten Prüfverfahren weitergegeben“, Referenz z. B. `590537440_20261119210004_85`). Das
Ergebnis der nachgelagerten Prüfung steht aus (geht an Melih + CC Kemal). Erzeugung: `node api-backend/billing/dta/ta-validator-satz-physio.mjs <ordner> --aze`.

## Kritischer Pfad Stufe 1 (ohne diese Punkte kein Start)

| # | Was | Wer | Braucht |
|---|---|---|---|
| L1 | Box-Probeinstallation Hetzner CX33 (I1) — Abnahme = 14 Prüfungen `onprem/RELEASE-STANDARD.md` §5.4, Anleitung `onprem/KURULUM.md` Weg C | Kemal | Hetzner-Zugang |
| L2 | Backup in Storage Box + **Wiederherstellung geübt** + Schlüssel an Praxis (I2, KURULUM §5) | Kemal | L1 |
| L3 | Alarm-Mail + externer Uptime-Check (I3) | Kemal | L1 |
| L4 | Update-Kanal einmal Ende-zu-Ende (I4) | Kemal | L1 |
| L5 | Mehrstandort in installierter Box (M3, `tools/box-standort-abnahme.md`) — Melih 19.11.: „später“, am liebsten zusammen mit L1 | Melih/Kemal | GO + VM oder L1-Box |
| L6 | Zugangsübergabe: unser Schlüssel gelöscht, Praxis bestätigt (I5) — **vor** dem ersten Patientendatum | Kemal + P1 | L1–L5 |
| L7 | Vertrag inkl. KI-Anlage unterschrieben (PILOT-PLAN §1) | Kemal | Preis (offen) |

Nicht blockierend, wenn KI zum Start aus bleibt (Box-Standard `AI_MODE=aus`): K4/K5 KI in der Box.
→ **Vorschlag: mit KI aus starten, KI nachschalten.** Spart Azure-/Merkez-Deploy auf dem kritischen Pfad.

## Vor dem Start bei P1 erfragen (Kemal)

Nur diese vier beeinflussen den Start, Rest von `PARTNER-FRAGEN.md` später:

1. **#13 THEORG-Export** — ohne Datei Datenübernahme von Hand (Aufwand für P1 bei 2 Standorten)
2. **#14 eigenes IK für Standort 2** — bestimmt Abrechnungs-/Nummernkreis-Einrichtung
3. **#1 eigene DTA oder Abrechnungszentrum** — bestimmt, ob Stufe 2 DTA oder Export braucht
4. **#22 Zuzahlung Alter 18 / Befreiung** — erst danach Tages-Zuzahlung einschalten

## Abnahmen im SaaS-QA-Konto (Melih)

- Gerätetests: Passwort, Google-Kalender, Kamera, GPS
- F9/F11 Urlaub als Inhaber und als Mitarbeiter, S5/S6 Standortplanung, F2 Widget im bestätigten QA-Mandanten
- Kompakte Checkliste: `canli-test/2026-11-19-physio-launch-checkliste.md` (Gemini, 19.11.)
- Rechnungsrechte (0081): ✅ alle drei Teilpunkte seit 11.11. live — inaktive Mitarbeiter +
  Modulrecht (0120/0121) sowie Storno-/Wartelistenreferenzen (Trigger
  `rechnung_zahlung_storno_referenz_pruefen` / `warteliste_referenzen_pruefen`,
  `api-backend/db/migrations/0120_rechnungsrechte_teil1.sql:24–82`)

## Wer arbeitet woran (19.11.2026, ohne Überschneidung)

| Agent | Bereich | Dateien |
|---|---|---|
| Codex „Physio-QA-Bericht prüfen“ | Raum/Sondertag/Serie-Fixes im Working Tree | module/raum-*, sondertag*, serien-*, dashboard.* |
| Gemini „Offene Punkte 1“ | Rechnungsrechte 0081, signOut lokal, Fehlertexte, Launch-Probe + Live-Checkliste | auth-/booking-request-Seiten, Probe-Tools |
| Claude „Offene Punkte 2“ | Stufe 2 vorbereiten: Physio-Testsatz für TA-Validator/AZE; diese Datei | api-backend/billing/**, Physio/*.md |

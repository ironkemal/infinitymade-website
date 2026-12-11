---
titel: Recherche „bessere Physio-Software“ auf GitHub und im Netz — was es gibt, was wir lernen
typ: sitzung
angelegt: 2026-12-11
tags: [sitzung, recherche, physio, wettbewerb, open-source, github, heimuebungsprogramm, ki-doku]
---

# Recherche: Physio-Software auf GitHub und im Netz (11.12.2026)

Auslöser: Melihs Aufgabenzettel (Punkt „Suche nach besserer Software auf GitHub oder im Internet für
Physio“), am 10.12. als einziger Punkt noch gar nicht begonnen. Ergänzt — ersetzt nicht — die
Wettbewerbsanalyse vom 04./05.11. (`Claude outputs/2026-11-04-dashboard-analyse-physio/ANALYSE.md`,
Matrix THEORG/STARKE/buchnerFLOW/thevea/…) und die Preisrecherche vom 25.10.
(`Claude outputs/2026-10-25-wettbewerber-preise.md`). Hier neu: der **Open-Source-/GitHub-Teil** und
der Stand der KI-/Heimübungs-Funktionen Ende 2026.

## Ergebnis in einem Satz

Es gibt **keine** gepflegte Open-Source-Physio-Software, die wir übernehmen oder forken sollten; der
Abstand der Großen liegt in KI-Dokumentation und Heimübungsprogrammen — nicht in etwas, das auf GitHub
fertig herumliegt.

## Open Source / GitHub

| Projekt | Was | Bewertung für Praxura |
|---|---|---|
| Frifisio (SourceForge) | einzige physio-spezifische Web-App (CakePHP: Patienten, Behandlungen, Kalender, Rechnungen) | Git-Stand 2014, praktisch tot; kein §302, kein Heilmittelrecht — nichts zu übernehmen |
| OpenEMR | großes allgemeines EHR (GPL-3.0, aktiv), Termine + Abrechnung | US-zentriert (HIPAA, US-Abrechnung), kein Heilmittel/§302; GPL verträgt sich nicht mit dem Box-Paket (K8/NOTICE) |
| my-practice (dholbach) | Django/PostgreSQL, selbst gehostet, Privatpraxen (Therapie/Coaching), DSGVO-Tags | klein, Privatzahler; höchstens Anregung für einfache Selbstzahler-Abläufe |
| Odoo-Module (physiotherapy_management u. a.) | Klinikbetrieb inkl. Terminanfragen und Heimübungen auf Odoo | Plattformbindung an Odoo, Lizenz je Modul unklar — nicht passend |
| HospitalRun (Wiki „Physio Events“) | Datenmodell: Physio-Termin ↔ Therapeut, klinische Notiz, Besuch, Patient | haben wir bereits so (Termin ↔ `behandelt_von` ↔ Befund/Doku) |
| wger | Fitness-Workout-Manager mit Übungsdatenbank + REST-API | Code **AGPL-3.0** (nicht ins Box-Paket); Übungsdaten **CC je Eintrag** (früher CC-BY-SA 3.0) → Namensnennung + Weitergabe unter gleichen Bedingungen je Übung; fitness-, nicht reha-orientiert |

Ein offenes Heimübungsprogramm oder eine reha-validierte offene Übungsdatenbank wurde **nicht** gefunden.

## Was die kommerziellen Anbieter Ende 2026 vorne haben

- **KI-Dokumentation** ist der reifste KI-Bereich (Zeitersparnis messbar, Verantwortung bleibt beim
  unterschreibenden Therapeuten). buchnerFLOW: Doku-Assistent „Sprachnotiz → strukturierter
  Behandlungsbericht“, dazu automatische Verordnungsprüfung und automatische GKV-Preislisten. THEORG und
  STARKE bauen seit 2025/2026 eigene KI-Module (laut Vergleichsartikeln, keine Herstellerbelege).
- **Heimübungsprogramm (HEP)** ist Standard im Ausland und dringt ein: Physitrack (≈ 18.000 Videos,
  nach Eigenangabe 7.752 deutschsprachige Übungen und 32 PROMs, abgerechnet je aktivem Patient),
  Wibbi (> 23.000 Übungen), Rehab Guru (> 4.500). Alle proprietär.
- **Regulatorik als Kaufkriterium:** Vergleichsartikel nennen TI-Pflicht und DSGVO als Prüfpunkte.
- Quellenlage: viele Vergleiche stammen von Physitrack selbst (Eigenwerbung); Dezember-Release-Notes
  der Hersteller nicht gefunden.

## Was das für Praxura heißt (Vorschläge, nichts davon gebaut)

1. **Eigenbau bleibt richtig.** Unser Vorsprung — §302/Heilmittelrecht, Podologie-/Physio-Regeln,
   Box vor Ort — existiert in keinem offenen Projekt. Kein Fork, keine Code-Übernahme (Lizenzen GPL/AGPL
   wären zudem mit dem Box-Paket unvereinbar).
2. **KI-Doku (Diktat → Bericht)** ist der Punkt, an dem uns Kunden mit buchnerFLOW vergleichen werden.
   Passt zum vorhandenen Plan „Diktat vor B1“ und zum KI-Gateway; Box-Modus `AI_MODE` bleibt Opt-in.
3. **Heimübungsprogramm:** nicht selbst eine Übungsdatenbank aufbauen. Wenn Kunden danach fragen
   (Physio-Partnerfragen P1), erst Partnerschaft/Verlinkung prüfen. Eine eigene kleine Lösung nur mit
   praxiseigenen Inhalten; wger-Daten nur nach `legal-de` (CC-BY-SA je Eintrag) und Medizinprodukt-Frage
   (MDR) — Konsey-Thema, kein Schnellbau.
4. **Automatische Verordnungsprüfung und Preislisten** haben wir (Validator, Bekçi-Wächter für
   Kostenträger/Preise) — im Vertrieb sichtbar machen statt nachbauen.
5. **SOAP-Gliederung** (Physio-pedia als offene Referenz) als optionale Vorlage für Physio-Befund/Verlauf
   prüfen lassen (`physio`-Agent), nicht als Pflichtformat.

## Quellen (abgerufen 11.12.2026)

- Frifisio: https://sourceforge.net/projects/frifisio/
- OpenEMR/Vergleich: https://practicebetter.io/compare/practice-better-vs-openemr
- my-practice: https://awesome.ecosyste.ms/projects/github.com%2Fdholbach%2Fmy-practice
- Odoo-Modul: https://apps.odoo.com/apps/modules/19.0/physiotherapy_management
- HospitalRun „Physio Events“: https://github.com/captain-enjoyable/hospitalrun-frontend/wiki/Requirements:-Physio-Events
- wger (Lizenzen): https://pypi.org/project/wger/ · https://github.com/exercemus/exercises
- Physitrack (KI, HEP, DE-Vergleich): https://www.physitrack.com/de/insights/ai-in-physical-therapy-real-vs-hype · https://www.physitrack.com/insights/beste-praxissoftware-physiotherapie-deutschland
- buchnerFLOW/THEORG-Vergleich: https://alloq.digital/de/blog/software-physiotherapie-praxis-vergleich/
- Wibbi / Rehab Guru: https://apps.apple.com/us/app/id1207145038 · https://apps.apple.com/us/app/rehab-guru-pro/id976636351
- SOAP-Referenz: https://www.physio-pedia.com/SOAP_Notes

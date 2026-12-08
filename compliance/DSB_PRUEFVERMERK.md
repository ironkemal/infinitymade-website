# Prüfvermerk: Bestellung eines Datenschutzbeauftragten (DSB)

**Art. 37 DSGVO — Schwellenwertprüfung**

| | |
|---|---|
| **Unternehmen** | InfinityMade (Einzelunternehmen) |
| **Inhaber** | Yavuz Kemal Demir |
| **Geprüft am** | 2026-06-11 |
| **Version** | 1.0 |

---

## Prüfung der Bestellpflicht

### Kriterium 1 — Art. 37 Abs. 1 lit. a DSGVO
> Öffentliche Stelle — **nicht zutreffend** (Privatunternehmen)

### Kriterium 2 — Art. 37 Abs. 1 lit. b DSGVO
> Kerntätigkeit = umfangreiche regelmäßige und systematische Überwachung von Personen

**Bewertung:** Praxura ist eine Praxis-Verwaltungssoftware (Terminmanagement, Abrechnung). Keine Verhaltensüberwachung, kein Tracking von Personenbewegungen. **Nicht zutreffend.**

### Kriterium 3 — Art. 37 Abs. 1 lit. c DSGVO
> Kerntätigkeit = umfangreiche Verarbeitung besonderer Kategorien (Art. 9) oder Daten über strafrechtliche Verurteilungen

**Bewertung:** Praxura verarbeitet als Auftragsverarbeiter Gesundheitsdaten (KVNR, ICD-10, Diagnosen) im Auftrag angeschlossener Praxen. Die Verarbeitung erfolgt jedoch:
- Als **Auftragsverarbeiter** (nicht Verantwortlicher) für Patientendaten
- Im **Einzelbetrieb** (1 Mitarbeiter, Stand: 2026-06-11)
- Für aktuell **wenige Praxen** (Beta-Phase, unter 10 aktive Kunden)
- Ohne Massendatenverarbeitung ("umfangreich" im Sinne der DSGVO-Erwägungsgrund 91 nicht erfüllt)

**Bewertung Erwägungsgrund 91:** "Umfangreich" liegt typischerweise vor bei regionalem/nationalem Maßstab, sehr großen Datenmengen oder großer Anzahl Betroffener. Ein Einzelbetrieb in der Betaphase mit unter 10 Praxen und jeweils überschaubaren Patientenzahlen erreicht diesen Schwellenwert nicht.

**Ergebnis: Kriterium 3 aktuell nicht erfüllt.**

---

## Ergebnis der Prüfung

**Eine Bestellpflicht nach Art. 37 Abs. 1 DSGVO besteht zum Prüfzeitpunkt nicht.**

Begründung: Keines der drei Pflichtkriterien ist erfüllt. Der Betrieb befindet sich in der Betaphase mit wenigen Kunden; die Schwelle zur "umfangreichen" Verarbeitung im Sinne des Erwägungsgrundes 91 ist nicht erreicht.

---

## Freiwillige Maßnahmen (trotz fehlender Pflicht)

Auch ohne Bestellpflicht wurden folgende datenschutzrechtliche Maßnahmen umgesetzt:

- Ansprechpartner für Datenschutzfragen: **info@praxura.de** (Yavuz Kemal Demir)
- Datenschutzerklärung mit vollständiger Rechtsgrundlage ✅
- VVT (Art. 30) gepflegt ✅
- DSFA (Art. 35) durchgeführt ✅
- TOM (Art. 32) dokumentiert ✅
- Datenpannen-Runbook vorhanden ✅

---

## Wiederholungsprüfung

Diese Prüfung ist zu wiederholen, wenn:
- Die Anzahl aktiver Kunden **50 überschreitet**
- Ein weiterer Mitarbeiter mit Datenzugriff eingestellt wird
- Die Kerntätigkeit sich wesentlich ändert

---

*Gezeichnet: Yavuz Kemal Demir, InfinityMade, Siegburg — 2026-06-11*

---

## Nachtrag 2026-12-08 — Neuprüfung angestoßen (DSGVO-Gesamtaudit)

Quelle: `compliance/legal-reviews/2026-12-08-dsgvo-gesamt.md` (B-10). Die Prüfung vom 11.06.2026 ist in drei
Punkten überholt; das Ergebnis oben gilt nur noch unter Vorbehalt.

1. **§ 38 Abs. 1 S. 2 BDSG:** Unterliegt eine Verarbeitung einer Pflicht-DSFA nach Art. 35 DSGVO, ist ein DSB
   **unabhängig von der Zahl der beschäftigten Personen** zu benennen. Praxura führt eine DSFA (`DSFA.md`, v1.3).
   Offen ist, ob sie verpflichtend ist (Art. 35 Abs. 1/3, Liste der Aufsichtsbehörde) oder freiwillig geführt
   wird. → Rechtliche Klärung vor dem ersten zahlenden Kunden (Anwaltsfrage, Ops #387).
2. **Kriterium 2 (Überwachung):** Seit Juni kamen Anwesenheitserfassung mit Standortabgleich und Fahrtenbuch
   hinzu (Beschäftigtendaten, im Auftrag der Praxis). Eine systematische Überwachung als Kerntätigkeit von
   Praxura liegt weiterhin nicht vor; die Bewertung ist mit dieser Begründung neu zu dokumentieren.
3. **Kriterium 3 (Umfang):** „unter 10 aktive Kunden“ beschreibt den Beta-Stand. Verkauft wird die Box, in deren
   Dauerbetrieb Praxura weder Verantwortlicher noch Auftragsverarbeiter ist (`AVV-DATENUEBERNAHME.md`, Entwurf);
   im SaaS bleibt die Rolle Auftragsverarbeiter. Schwelle bei Wachstum erneut prüfen.

**Status:** Neuprüfung offen, Verantwortlich: Inhaber. Bis dahin keine Aussage „kein DSB erforderlich“ nach außen.

> **Abgelöst durch `compliance/ANWALT-FRAGEN.md` (21.12.2026).** Fragen 1–12 stehen dort als AF-01 bis AF-12 mit
> Prognose, Entscheidung und Umsetzungsstand. Diese Datei bleibt als Nachweis unverändert.

# Fragenkatalog für die anwaltliche Prüfung (Ops #387, DSGVO-Audit B-05/B-06)

**Stand:** 09.12.2026 · **Status:** Entwurf zur Mandatsanfrage. Die Beauftragung erfolgt durch Melih/Kemal; Claude
legt nur einen Outlook-**Entwurf** an. Ohne Preisangaben. Vertragspartei: Yavuz Kemal Demir (Kleingewerbe, Siegburg,
Geschäftsbezeichnung Praxura).

## Ziel der Anfrage
Angebot für eine begrenzte Prüfung (Festpreis oder Stundenkontingent) eines Vertrags- und Datenschutzpakets für eine
Praxissoftware für Heilmittelpraxen (Physio-, Ergo-, Logopädie, Podologie). Zwei Betriebsarten:
**SaaS** (wir hosten, Praxis ist Verantwortliche, wir Auftragsverarbeiter) und **Box „Praxura Lokal“** (Server in der
Praxis, Patientendaten verlassen die Praxis nicht; wir liefern Software, Lizenz- und Namensdienst).

## Unterlagen (werden nach Mandat übergeben)
- `compliance/AVV.md` (AVV-Entwurf SaaS, §§ 1–11, Unterauftragsverarbeiter §6)
- `compliance/AVV-DATENUEBERNAHME.md` (AVV nur für das Datenübernahme-Paket, eine Sitzung per Fernzugriff)
- `compliance/ROLLENMATRIX-SAAS-BOX.md` (Rollen je Funktion, aus dem Code abgeleitet)
- `compliance/TOM.md` v1.5 (Teil A beide, Teil SaaS, Teil Box), `compliance/VVT.md`, `compliance/DSFA.md` v1.3
- `datenschutz.html`, `dpa.html` (öffentlich), Lizenzvertrag-Entwurf der Box
- `compliance/legal-reviews/2026-12-08-dsgvo-gesamt.md` (internes Audit, 18 Befunde, keine anwaltliche Freigabe)

## Fragen

### A. AVV SaaS (B-05)
1. Ist der AVV-Entwurf nach Art. 28 Abs. 3 DSGVO vollständig und für Heilmittelpraxen tragfähig (Weisungen, Unterstützung
   bei Betroffenenrechten, Löschung/Rückgabe, Kontrollrechte, Haftung)?
2. Ab wann muss er unterschrieben vorliegen: ab dem ersten echten Patientendatensatz in einer Beta-Praxis, auch ohne
   Zahlung? Reicht Annahme per Klick (Textform) oder ist eine andere Form zu empfehlen?
3. Genügt die Liste der Unterauftragsverarbeiter mit Widerspruchsrecht (Art. 28 Abs. 2 S. 2) in der jetzigen Form?

### B. § 203 StGB — Kette der mitwirkenden Personen (B-04/B-05)
4. Unser Mailhosting transportiert Terminmails der Praxen (Name des Patienten, Termin). Welche Vereinbarung mit dem
   Anbieter ist nach § 203 Abs. 4 S. 2 Nr. 1 StGB nötig (Verschwiegenheitsverpflichtung, AVV), und reicht ein
   Standard-DPA eines US-Anbieters mit DPF?
5. Fehlerüberwachung (Sentry): Inhalte werden vor dem Versand bereinigt. Ist trotzdem eine Verpflichtung nach
   § 203 Abs. 4 nötig, oder genügt die technische Bereinigung?
6. Eigene Mitarbeitende/Freelancer mit Zugriff auf SaaS-Systeme: Muster der Verpflichtung nach § 203 Abs. 4 StGB.

### C. Box „Praxura Lokal“ (B-06, Verkaufssperre bis geklärt)
7. Rollen: Software-Lieferant, Lizenz- und Namensdienst (nur B2B-Daten), Support-Relay (Tickets ohne Patientendaten:
   die Software weist KVNR, als Geburtsdatum markiertes Datum sowie Vor- und Nachname aus der Patientenkartei
   technisch zurück — Schutz gegen Versehen, kein vollständiger Filter; im Übrigen vertraglich ausgeschlossen). Ist Praxura hier **kein** Auftragsverarbeiter, solange keine Patientendaten übermittelt werden und Fernwartung nur ohne Datenzugriff (Bildschirmfreigabe mit anwesender Praxis)
   stattfindet? Was muss dazu in Lizenzvertrag/AGB/Support-Bedingungen stehen?
8. Datenübernahme-Paket (einmalige Sitzung mit Fernzugriff auf Altdaten): Ist der separate AVV-Entwurf ausreichend,
   und braucht es zusätzlich eine Verpflichtung nach § 203 Abs. 3 S. 2 StGB?
9. KI im Modus „Jeton“ (Inhalte gehen von der Box an eine Azure-Ressource von Praxura, Namen maskiert): AVV-Weg und
   Drittlandbewertung (Microsoft EU-Rechenzentrum, US-Mutter).
10. Information nach Art. 13 für die B2B-Daten des Lizenz- und Namensdienstes: im Lizenzvertrag ausreichend?

### D. Transparenz und Werbung
11. Wir haben eine falsche Hosting-Angabe (Frankfurt statt Irland, beides EU) in Datenschutzerklärung und AVV-Liste
    korrigiert. Besteht eine Informationspflicht gegenüber Praxen, die den AVV angenommen haben (unsere Einschätzung:
    keine Pflicht, Empfehlung einer kurzen Mitteilung)? UWG-Risiko der früheren Angabe?
12. Aufbewahrung: Support-Tickets löschen wir drei Jahre nach Ende des Jahres der letzten Aktivität (§§ 195, 199 BGB).
    Gibt es für Kleingewerbe (kein Kaufmann) eine längere Pflicht (z. B. § 147 AO für Geschäftsbriefe)?

## Gewünschtes Ergebnis
Kurze schriftliche Stellungnahme je Block (A–D) mit konkreten Änderungen am Wortlaut, Muster für § 203-Verpflichtungen,
und Freigabe oder Änderungsliste für das Box-Vertragsset.

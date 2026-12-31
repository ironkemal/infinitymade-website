# Anwalts- und Steuerberater-Fragen — laufendes Register

**Stand:** 21.12.2026 · **Vertragspartei:** Yavuz Kemal Demir (Kleingewerbe, Einzelunternehmer, Siegburg; Geschäftsbezeichnung
„Praxura“ bzw. „InfinityMade“ nur neben dem Namen) · **Ersetzt:** `compliance/legal-reviews/2026-12-09-anwalt-fragen.md`
(dort: Fragen 1–12 = hier AF-01 bis AF-12, gleicher Inhalt).

## Arbeitsweise (Inhaberentscheidung 21.12.2026, verbindlich)
Wo eine anwaltliche Bestätigung nötig ist, warten wir nicht. Wir schätzen die wahrscheinliche Antwort des Anwalts
(„Unsere Prognose“, mit Sicherheit hoch/mittel/niedrig), handeln **jetzt** danach und halten hier fest, was wir
entschieden und umgesetzt haben. Der Inhaber bespricht die Fragen **gesammelt** mit dem Anwalt bzw. Steuerberater;
weicht die Antwort ab, ändern wir nach „Falls Anwalt abweicht“. Ausnahme: Was eindeutig verboten ist, wird nicht per
Prognose freigegeben. Neue Fragen bekommen die nächste freie Nummer; Nummern werden nie neu vergeben.

**Hinweis für die Kanzlei:** Die Prognosen sind interne, KI-gestützte Einschätzungen, keine Rechtsberatung. Gesucht
ist je Frage eine kurze Bestätigung oder Korrektur, bei AGB/AVV mit konkretem Wortlaut. Unterlagen: `compliance/AVV.md`,
`compliance/AVV-DATENUEBERNAHME.md`, `compliance/ROLLENMATRIX-SAAS-BOX.md`, `compliance/TOM.md`, `compliance/VVT.md`,
`compliance/DSFA.md`, `agb.html`, `dpa.html`, `datenschutz.html`, `api-backend/merkez-istemci/LIZENZ-VERTRAG.md`,
`LEGAL_ONPREM_REQUIREMENTS.md`.

**Geschäftsmodell in einem Satz:** Verkauft wird nur die Box „Praxura Lokal“ (Software auf einem Server der Praxis,
Patientendaten bleiben dort, Praxura ohne Rolle außer bei Opt-in-Zusatzfunktionen). Der Cloud-Betrieb
`app.praxura.de` dient nur der Beta, wird nicht verkauft und wird abgeschaltet. Fragen zum Cloud-Betrieb (Block A, Teile
von B) sind deshalb **nachrangig** und entfallen mit der Abschaltung.

**Legende Umsetzung:** umgesetzt · teilweise · nicht umgesetzt · in Arbeit.

---

## Block A — AVV Cloud-Betrieb (nur Beta, nachrangig)

### AF-01 — AVV-Entwurf vollständig?
- **Frage:** Ist der AVV-Entwurf nach Art. 28 Abs. 3 DSGVO vollständig und für Heilmittelpraxen tragfähig (Weisungen,
  Unterstützung bei Betroffenenrechten, Löschung/Rückgabe, Kontrollrechte, Haftung)?
- **Kontext:** `compliance/AVV.md` §§ 1–11; öffentliche Fassung `dpa.html` (Stand 09.12.2026) mit § 8a § 203 StGB.
- **Unsere Prognose:** Im Kern tragfähig; erwartet werden Detailkorrekturen (Kontrollrechte konkreter, Rückgabe/Löschung
  mit Sperrbestand für Aufbewahrungspflichten als Standardweisung, Haftung nicht über den Hauptvertrag hinaus).
  Sicherheit: **mittel**.
- **Unsere Entscheidung:** AVV bleibt in der jetzigen Form für die Beta. Keine weitere Arbeit am Cloud-AVV, weil der
  Cloud-Betrieb nicht verkauft wird.
- **Umsetzung:** umgesetzt (Entwurf + `dpa.html`); Klausel „Bereitstellung 30 Tage vor Sperrung“ (LEGAL_DECISIONS
  02.10.2026 Nachtrag) nicht geprüft, ob im Text.
- **Falls Anwalt abweicht:** Korrekturen nur übernehmen, solange die Beta läuft; mit Abschaltung entfällt die Frage.
- **Kosten-Hinweis:** Frage kann ganz gestrichen werden, wenn die Beta vor dem Termin endet.
- **Ergebnis Anwalt:**

### AF-02 — Ab wann und in welcher Form muss der AVV vorliegen?
- **Frage:** Muss der AVV ab dem ersten echten Patientendatensatz in einer Beta-Praxis vorliegen, auch ohne Zahlung?
  Reicht die Annahme per Klick bzw. E-Mail (Textform)?
- **Kontext:** Beta-Praxen arbeiten unentgeltlich im Cloud-Betrieb; Audit B-05 (`legal-reviews/2026-12-08-dsgvo-gesamt.md`).
- **Unsere Prognose:** Ja, ab dem ersten echten Datensatz, unabhängig von Zahlung. Elektronisches Format genügt
  (Art. 28 Abs. 9 DSGVO), Klick/E-Mail mit Nachweis reicht. Sicherheit: **hoch**.
- **Unsere Entscheidung:** Jede Beta-Praxis mit echten Daten bestätigt den AVV in Textform; Nachweis wird aufbewahrt.
- **Umsetzung:** teilweise — Text öffentlich (`dpa.html`); ob jede Beta-Praxis mit echten Daten bestätigt hat, ist
  nicht nachgewiesen (Inhaber prüft).
- **Falls Anwalt abweicht:** Bei strengerer Form: unterschriebene PDF-Fassung nachholen.
- **Ergebnis Anwalt:**

### AF-03 — Liste der Unterauftragsverarbeiter ausreichend?
- **Frage:** Genügt die Liste der Unterauftragsverarbeiter mit Widerspruchsrecht (Art. 28 Abs. 2 S. 2 DSGVO) in der
  jetzigen Form?
- **Kontext:** `dpa.html` nennt Name, Sitz/Region und Zweck je Anbieter, keine vollständige Anschrift.
- **Unsere Prognose:** Form und Widerspruchsweg genügen; erwartet wird die Ergänzung der vollständigen Anschrift je
  Anbieter. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Anschriften ergänzen, sonst unverändert.
- **Umsetzung:** nicht umgesetzt (kleine Textänderung `dpa.html` + `compliance/AVV.md` §6).
- **Falls Anwalt abweicht:** Weitere Pflichtangaben nachtragen.
- **Ergebnis Anwalt:**

---

## Block B — § 203 StGB: Kette der mitwirkenden Personen

### AF-04 — Mailhosting (US-Anbieter) für Terminmails
- **Frage:** Unser Mailhosting transportiert Terminmails der Praxen (Name des Patienten, Termin). Welche Vereinbarung mit
  dem Anbieter ist nach § 203 Abs. 4 S. 2 Nr. 1 StGB nötig (Verschwiegenheitsverpflichtung, AVV), und reicht ein
  Standard-DPA eines US-Anbieters mit Data Privacy Framework?
- **Kontext:** Nur Cloud-Betrieb (`dpa.html`: E-Mail/SMTP-Anbieter USA, SCC/DPF). In der Box versendet die Praxis über
  ihr eigenes Postfach — dort keine Rolle Praxuras.
- **Unsere Prognose:** Ein Standard-DPA mit Vertraulichkeitsklausel wird formal als ausreichend angesehen, der Anwalt
  empfiehlt aber einen EU-Anbieter mit ausdrücklicher § 203-Klausel. Sicherheit: **niedrig** (Streitstand zur
  Reichweite von Abs. 4 bei Standardanbietern).
- **Unsere Entscheidung:** Bis zur Abschaltung der Beta bleibt der Anbieter; Terminmails enthalten nur Praxis, Datum,
  Uhrzeit. Kein Anbieterwechsel für die Beta.
- **Umsetzung:** teilweise (Inhaltsminimierung; `dpa.html` § 8a Abs. 3 regelt Standardanbieter).
- **Falls Anwalt abweicht:** Wechsel zu EU-Mailanbieter mit § 203-Zusage (geringe Monatskosten) oder Terminmails im
  Cloud-Betrieb abschalten.
- **Ergebnis Anwalt:**

### AF-05 — Fehlerüberwachung mit Bereinigung
- **Frage:** Fehlerüberwachung (Sentry): Inhalte werden vor dem Versand bereinigt. Ist trotzdem eine Verpflichtung nach
  § 203 Abs. 4 StGB nötig, oder genügt die technische Bereinigung?
- **Kontext:** `dpa.html` (EU-Region, PII-Scrubbing); betrifft den Cloud-Betrieb.
- **Unsere Prognose:** Bei wirksamer Bereinigung gelangen keine Geheimnisse zum Anbieter, eine eigene Verpflichtung ist
  nicht zwingend; die Vertraulichkeitszusage im DPA genügt vorsorglich. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Bereinigung bleibt Pflicht; keine Zusatzvereinbarung.
- **Umsetzung:** umgesetzt.
- **Falls Anwalt abweicht:** Fehlerüberwachung im Cloud-Betrieb auf reine Technikdaten beschränken oder abschalten.
- **Ergebnis Anwalt:**

### AF-06 — Muster der Verpflichtung für eigene Mitwirkende
- **Frage:** Eigene Mitarbeitende/Freelancer mit Zugriff auf Systeme: Muster der Verpflichtung nach § 203 Abs. 4 StGB.
- **Kontext:** Vertraulichkeits- und Verpflichtungserklärung Mitgründer (06.08.2026, Schriftform, getrennte Abschnitte
  GeschGehG / § 53 BDSG / § 203 StGB). Weitere Mitwirkende gibt es heute nicht.
- **Unsere Prognose:** Textform genügt; Inhalt: Belehrung über § 203, Geheimhaltung auch nach Vertragsende, Bezug auf
  konkrete Tätigkeit. Unser Muster wird im Wesentlichen bestätigt. Sicherheit: **hoch**.
- **Unsere Entscheidung:** Bestehendes Muster wird für jede neue mitwirkende Person verwendet.
- **Umsetzung:** umgesetzt (Mitgründer).
- **Falls Anwalt abweicht:** Muster anpassen und neu unterschreiben lassen.
- **Ergebnis Anwalt:**

---

## Block C — Box „Praxura Lokal“

### AF-07 — Keine Auftragsverarbeitung im Dauerbetrieb der Box?
- **Frage:** Rollen: Software-Lieferant, Lizenz- und Namensdienst (nur B2B-Daten), Support-Relay (Tickets ohne
  Patientendaten: die Software weist KVNR, als Geburtsdatum markiertes Datum sowie Vor- und Nachname aus der
  Patientenkartei technisch zurück — Schutz gegen Versehen, kein vollständiger Filter; im Übrigen vertraglich
  ausgeschlossen). Ist Praxura hier **kein** Auftragsverarbeiter, solange keine Patientendaten übermittelt werden und
  Fernwartung nur ohne Datenzugriff (Bildschirmfreigabe mit anwesender Praxis) stattfindet? Was muss dazu in
  Lizenzvertrag/AGB/Support-Bedingungen stehen?
- **Kontext:** `compliance/ROLLENMATRIX-SAAS-BOX.md`; `api-backend/lib/support-phi-sperre.js`; AGB § 8 Abs. 3, § 10 Abs. 2.
- **Unsere Prognose:** Ja, keine Auftragsverarbeitung im Dauerbetrieb. Einschränkung: Eine Bildschirmfreigabe, bei der
  Patientendaten sichtbar sind, ist eine Verarbeitung — dann gilt sie als Auftragsverarbeitung für die Sitzung.
  Empfohlen: Support-Bedingungen „keine Patientendaten in Tickets“, Bildschirmfreigabe nur mit ausgeblendeten
  Patientendaten oder unter einem vorgehaltenen Sitzungs-AVV. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Box ohne AV-Rolle. Bildschirmfreigabe im Support nur ohne sichtbare Patientendaten; wo das
  nicht geht, Sitzungs-AVV wie beim Datenübernahme-Paket.
- **Umsetzung:** teilweise — technische Sperre umgesetzt (09.12.2026); AGB § 8 Abs. 3 / § 10 Abs. 2 nennen
  gesonderten AVV; eigene Support-Bedingungen nicht geschrieben.
- **Falls Anwalt abweicht:** Rahmen-AVV „Support“ für alle Box-Kunden als Anlage zum Lizenzvertrag.
- **Ergebnis Anwalt:**

### AF-08 — Datenübernahme-Paket: AVV ausreichend?
- **Frage:** Datenübernahme-Paket (einmalige Sitzung mit Fernzugriff auf Altdaten): Ist der separate AVV-Entwurf
  ausreichend, und braucht es zusätzlich eine Verpflichtung nach § 203 Abs. 3 S. 2 StGB? Teilfragen aus dem Entwurf:
  (a) Trägt „nur Ansicht, Praxis bedient“ die Einordnung als Auftragsverarbeitung mit dieser schmalen AVV, oder genügt
  die § 203-Verpflichtung mit Art.-28-Kurzklausel? (b) Ist die Haftungsklausel § 4 ohne Summenbegrenzung für einen
  Dienstvertrag dieses Umfangs angemessen, oder ist eine wirksame Höchstgrenze möglich? (c) Reicht die Abgrenzung in
  § 1 Abs. 4, damit die Begleitung beim Import teilweise erbrachter Verordnungen nicht als Mitwirkung an der Abrechnung
  (§ 302 SGB V) oder als Rechtsdienstleistung gewertet wird?
- **Kontext:** `compliance/AVV-DATENUEBERNAHME.md` (mit § 203-Verpflichtungsklausel, Sitzungsprotokoll), VVT 7;
  LEGAL_DECISIONS 20./21.10.2026.
- **Unsere Prognose:** Schmale AVV mit eingebauter § 203-Verpflichtung genügt, eine zusätzliche Urkunde ist nicht nötig
  (a). Eine Summengrenze ist im B2B möglich, wenn sie den vertragstypischen Schaden deckt; ohne Grenze bleibt die Klausel
  wirksam, nur ungünstiger für uns (b). Abgrenzung § 1 Abs. 4 reicht, solange die Praxis selbst bedient und entscheidet
  (c). Sicherheit: **mittel**.
- **Unsere Entscheidung:** AVV wie Entwurf verwenden, Haftung ohne Summengrenze lassen, bis ein Festpreis feststeht.
- **Umsetzung:** teilweise — Entwurf freigabefähig (21.10.2026); Freigabe Inhaber, TeamViewer-Lizenz/DPA in
  `vertraege/` offen.
- **Falls Anwalt abweicht:** (a) eigene Verpflichtungserklärung ergänzen; (b) Summengrenze nach Vorschlag des Anwalts;
  (c) § 1 Abs. 4 nach Wortlaut des Anwalts.
- **Ergebnis Anwalt:**

### AF-09 — KI im Modus „Jeton“: AVV-Weg, Drittland, § 393 SGB V, § 203 StGB
- **Frage:** KI im Modus „Jeton“ (Inhalte gehen von der Box direkt an eine Azure-Ressource von Praxura, Namen maskiert;
  Praxura stellt nur kurzlebige Zugriffstoken aus): AVV-Weg und Drittlandbewertung (Microsoft EU-Rechenzentrum,
  US-Mutter). Mitzuklären: (a) Ist ein Anbieter, der nur Token ausstellt und keine Inhalte verarbeitet, Einsetzender
  eines Cloud-Systems i. S. d. § 393 Abs. 3 Nr. 2 SGB V, und genügt Microsofts C5-Bericht samt Bridge Letter?
  (b) Liegt ein „Offenbaren“ nach § 203 StGB vor, wenn pseudonymisierte Inhalte — seit 30.10.2026 bewusst auch
  maskierter Freitext — an Microsoft gehen, das markierte Prompts durch EWR-Personal prüfen lassen kann?
- **Kontext:** LEGAL_DECISIONS Nachtrag (4) 05.10.2026 und Inhaber-Risikoübernahme 30.10.2026 (Anwaltsauflage damals
  aufgehoben, hier nur zur Bestätigung); `ROLLENMATRIX-SAAS-BOX.md` Zeile KI `jeton`; Modus in der Box standardmäßig aus.
- **Unsere Prognose:** Praxura ist für das KI-Modul Auftragsverarbeiter, Microsoft Unterauftragsverarbeiter; Drittland
  über Microsoft-DPA (SCC + DPF) mit kurzer TIA vertretbar (**mittel**). (a) Eingesetztes Cloud-System ist nur Azure,
  Praxura braucht kein eigenes Testat; C5 muss aber den Dienst und Zeitraum abdecken (**niedrig**, nirgends
  entschieden). (b) Bei Freitext ist ein Offenbaren nicht sicher ausgeschlossen; Anwalt verlangt eine
  Verschwiegenheitszusage von Microsoft (Professional-Secrecy-Zusatz) oder Verzicht auf Freitext (**niedrig**).
- **Unsere Entscheidung:** Inhaber trägt das Risiko (30.10.2026). Modus bleibt in der Box standardmäßig aus und nur als
  Opt-in; vor Aktivierung bei einer Kundenpraxis: AVV „KI-Zusatzmodul“ mit Microsoft als Unterauftragsverarbeiter.
- **Umsetzung:** teilweise — Code und Maskierung vorhanden, Patienteninformation `datenschutz-v5-2026-10-30`;
  AVV KI-Zusatzmodul nicht geschrieben; Microsoft-Bestätigungen (C5-Scope, Bridge Letter, Professional Secrecy) fehlen.
- **Falls Anwalt abweicht:** Jeton nur für Strukturfelder ohne Freitext; oder KI in der Box nur mit eigenem Zugang der
  Praxis (Modus `direkt`, Praxura ohne Rolle, LEGAL_DECISIONS 24.11.2026).
- **Kosten-Hinweis:** Teil (a)/(b) ist der teuerste Teil des Gesprächs; bei knapper Zeit zuerst (b).
- **Ergebnis Anwalt:**

### AF-10 — Art.-13-Information für Lizenz- und Namensdienst
- **Frage:** Information nach Art. 13 DSGVO für die B2B-Daten des Lizenz- und Namensdienstes: im Lizenzvertrag
  ausreichend?
- **Kontext:** Merkez verarbeitet Box-Kennung, interne IP, ACME-Konto, Lizenznummer (`ROLLENMATRIX-SAAS-BOX.md`).
- **Unsere Prognose:** Ja, ein Abschnitt im Lizenzvertrag oder ein Verweis auf einen Abschnitt der Datenschutzerklärung
  genügt, wenn er bei Vertragsschluss zugänglich ist. Sicherheit: **hoch**.
- **Unsere Entscheidung:** Kurzer Abschnitt „Datenschutz Lizenz- und Namensdienst“ im Kundenvertrag + Verweis auf
  `datenschutz.html`.
- **Umsetzung:** nicht umgesetzt.
- **Falls Anwalt abweicht:** Eigene Datenschutzhinweise für Box-Kunden.
- **Ergebnis Anwalt:**

---

## Block D — Transparenz und Werbung

### AF-11 — Korrigierte Hosting-Angabe
- **Frage:** Wir haben eine falsche Hosting-Angabe (Frankfurt statt Irland, beides EU) in Datenschutzerklärung und
  AVV-Liste korrigiert. Besteht eine Informationspflicht gegenüber Praxen, die den AVV angenommen haben? UWG-Risiko der
  früheren Angabe?
- **Kontext:** `dpa.html` und `datenschutz.html` nennen heute Irland.
- **Unsere Prognose:** Keine Pflicht (kein neuer Unterauftragsverarbeiter, Ort bleibt EU); kurze Mitteilung empfohlen;
  UWG-Risiko gering und durch Korrektur erledigt. Sicherheit: **hoch**.
- **Unsere Entscheidung:** Kurze formlose Mitteilung an die Beta-Praxen beim nächsten Kontakt.
- **Umsetzung:** teilweise (Korrektur umgesetzt; Mitteilung offen).
- **Falls Anwalt abweicht:** Förmliche Mitteilung nachholen.
- **Ergebnis Anwalt:**

### AF-12 — Aufbewahrung von Support-Tickets
- **Frage:** Support-Tickets löschen wir drei Jahre nach Ende des Jahres der letzten Aktivität (§§ 195, 199 BGB). Gibt
  es für Kleingewerbe (kein Kaufmann) eine längere Pflicht (z. B. § 147 AO für Geschäftsbriefe)?
- **Kontext:** Umgesetzt 09.12.2026 (`compliance/DATENPANNEN_RUNBOOK.md` Abschnitt Löschfrist Support-Tickets).
- **Unsere Prognose:** Drei Jahre reichen für normale Tickets. Tickets, die einen Vertrag, eine Rechnung oder eine
  Zahlung betreffen, können Geschäftsbriefe sein (6 Jahre). Sicherheit: **mittel**.
- **Unsere Entscheidung:** Drei Jahre bleiben; vertrags- oder zahlungsbezogene Korrespondenz wird nicht über das
  Ticketsystem, sondern per Mail/Beleg abgelegt.
- **Umsetzung:** umgesetzt (Frist); Ablage-Regel nicht schriftlich festgehalten.
- **Falls Anwalt abweicht:** Ticket-Kategorie „Vertrag/Zahlung“ mit 6 Jahren. Gleiche Frage auch an den Steuerberater
  (ST-03).
- **Ergebnis Anwalt:**

---

## Block E — Box-Vertrag und AGB

### AF-13 — Lesemodus statt Sperre bei Vertragsende und Zahlungsverzug (§ 307 BGB)
- **Frage:** Hält im B2B (§ 307 BGB) folgende Regel: Bei Zahlungsverzug nach Mahnung in Textform nur Sperre neuer
  Behandler:innen/Standorte, Updates laufen weiter; nach Vertragsende wechselt die Box auf ihrer eigenen Uhr in einen
  zeitlich unbegrenzten Lesemodus (Ansehen, Drucken, vollständiger Export, Datenschutz-Auskunft bleiben möglich, neue
  Einträge nicht)? Und: Darf bei Missbrauch (kopierte Lizenz, gestohlene Box) nach außerordentlicher Kündigung der
  zentrale Namens-/Zertifikatsdienst abgeschaltet werden, wenn die Praxis ihre Daten über die eigene verschlüsselte
  Sicherung weiter erhält?
- **Kontext:** Konsey 21.12.2026 (`konsey/tutanak/2026-12-21-kutu-vertragsende.md`); `LEGAL_ONPREM_REQUIREMENTS.md` §4
  (Rechtsprechung Programmsperre); `api-backend/merkez-istemci/LIZENZ-VERTRAG.md`. Heutiger Text `agb.html` § 5 Abs. 7
  erlaubt noch „Updates und Support aussetzen“ — widerspricht dem Konsey (Updates werden nie gekürzt).
- **Unser Entwurf (AGB):**
  - § 5 Abs. 7 neu: „Gerät der Kunde mit einer fälligen Zahlung in Verzug, erinnern wir ihn in Textform und setzen eine
    Zahlungsfrist von mindestens 14 Tagen. Nach fruchtlosem Ablauf können wir bis zum Ausgleich die Erweiterung des
    Nutzungsumfangs (z. B. zusätzliche Behandler:innen oder Standorte) sowie Support, der nicht Sicherheit, Datenexport
    oder Datenschutzanfragen betrifft, aussetzen. Sicherheitsupdates, der Zugriff auf die eigenen Daten und deren
    Export bleiben davon unberührt. Das Recht zur außerordentlichen Kündigung bleibt unberührt.“
  - § 6 Abs. 3 neu: „Mit Vertragsende wechselt die Software in einen Lesemodus: Die Daten können weiter angesehen,
    gedruckt und vollständig exportiert werden; neue Einträge sind nicht mehr möglich. Der Lesemodus steht ohne weitere
    Vergütung zur Verfügung, solange der Kunde den Server betreibt, mindestens für die Dauer seiner gesetzlichen
    Aufbewahrungsfristen. Sicherheitsupdates und die für den Betrieb nötigen zentralen Dienste (z. B. Zertifikat)
    stellen wir in dieser Zeit im Rahmen der technischen Möglichkeiten weiter bereit. Auf Wunsch stellen wir einen
    vollständigen Export in gängigen, maschinenlesbaren Formaten bereit.“
  - Neu (Missbrauch): „Bei einer außerordentlichen Kündigung wegen unberechtigter Vervielfältigung oder Weitergabe der
    Lizenz können wir die zentralen Dienste für die betroffene Installation beenden. Der Zugriff des Kunden auf seine
    Daten über die eingerichtete Datensicherung bleibt möglich; auf Anforderung unterstützen wir beim Export.“
- **Unsere Prognose:** Hält. Der Lesemodus vermeidet den Haupteinwand der Rechtsprechung (Daten als Druckmittel); Mahnung
  + Frist + Verhältnismäßigkeit sind erfüllt. Die Missbrauchs-Regel hält, wenn der Datenweg erhalten bleibt.
  Sicherheit: **hoch** (Lesemodus) / **mittel** (Missbrauchs-Abschaltung).
- **Unsere Entscheidung (Inhaber 21.12.2026):** Die Anwaltsbedingung für `SPERREN_SCHARF` gilt durch diese Prognose als
  erfüllt. Keine zahlenden Kunden → neue AGB gilt ab dem ersten Vertrag; Mahnung bis zum ersten Fall per Hand mit
  Protokoll in Ops. `SPERREN_SCHARF` am 21.12.2026 eingeschaltet.
- **Umsetzung:** umgesetzt — `agb.html` § 5 Abs. 7 und § 6 Abs. 3 neu (live 21.12.2026; Abweichung vom Entwurf oben:
  „Updates“ → „Funktionserweiterungen“, dazu der Satz „Sicherheitsupdates stellen wir während des Lesemodus weiterhin
  bereit“ — bindende Zusage, bitte mitprüfen). Box: Schreibtor im Backend (`api-backend/lib/nur-lesen.js`) und in der
  Datenbank (Migration `0189_lesemodus_box.sql`), Gesamtexport `GET /api/praxis-export`, `SPERREN_SCHARF=true`.
  Lesemodus nach Zeitablauf nur, wenn Merkez das Vertragsende bestätigt hat (Box-Uhr allein sperrt nur das Hinzufügen).
  Missbrauchs-Abschaltung („Sperren“) technisch vorhanden, AGB-Satz dazu noch nicht im Text.
- **Falls Anwalt abweicht:** Wortlaut nach Anwalt; schlimmstenfalls Missbrauchs-Abschaltung streichen und nur Vertrag
  beenden (Lesemodus) verwenden.
- **Ergebnis Anwalt:**

### AF-14 — Softwaremiete: Umfang der Update-Pflicht, Mitwirkung, Nutzungsrechte
- **Frage:** (a) Wie weit reicht bei Softwaremiete mit integrierter Pflege die Update-Pflicht (Fehler, Sicherheit,
  gesetzliche Änderungen wie § 302-Spezifikationen), und darf die Gewährleistung entfallen, wenn der Kunde Updates nicht
  einspielt bzw. den automatischen Kanal abschaltet? (b) Wie formulieren wir ein wirksames einfaches, nicht
  übertragbares Nutzungsrecht (Weitergabe an Praxisnachfolger?)
- **Kontext:** `LEGAL_ONPREM_REQUIREMENTS.md` §3 Nr. 2–3; AGB § 8 Abs. 2, § 11 Abs. 1; LEGAL_DECISIONS 06.07.2026
  (Softwaremiete).
- **Unsere Prognose:** (a) Pflicht zur Mangelfreiheit über die Laufzeit inkl. nötiger Anpassungen an Pflichtformate;
  Gewährleistungsausschluss nur für Mängel, die ein bereitgestelltes Update behoben hätte. (b) Übertragungsverbot im
  B2B wirksam; Praxisübergabe mit unserer Zustimmung, die nicht unbillig verweigert wird. Sicherheit: **mittel**.
- **Unsere Entscheidung:** So in den nächsten AGB-Stand aufnehmen.
- **Umsetzung:** nicht umgesetzt (heutige AGB: „Updates in der Regel automatisch“, Nutzungsrecht nicht übertragbar,
  Nachfolge nicht geregelt).
- **Falls Anwalt abweicht:** Wortlaut des Anwalts übernehmen.
- **Ergebnis Anwalt:**

### AF-15 — Haftung für Datenverlust
- **Frage:** Ist der Ausschluss der Haftung „insbesondere für … Datenverluste“ (AGB § 9 Abs. 3) bei leichter
  Fahrlässigkeit wirksam, oder ist die übliche Formel nötig (Haftung begrenzt auf den Wiederherstellungsaufwand bei
  ordnungsgemäßer Datensicherung durch den Kunden)?
- **Kontext:** `agb.html` § 9 Abs. 3; `LEGAL_ONPREM_REQUIREMENTS.md` §3 Nr. 6; Sicherung richtet der Kunde mit uns ein
  (AGB § 8 Abs. 2).
- **Unsere Prognose:** Pauschaler Ausschluss ist angreifbar, weil er auch Kardinalpflichten erfassen kann; die
  Wiederherstellungs-Formel hält. Sicherheit: **hoch**.
- **Unsere Entscheidung:** § 9 Abs. 3 umformulieren: „Für den Verlust von Daten haften wir nur in Höhe des Aufwands, der
  bei ordnungsgemäßer und regelmäßiger Datensicherung durch den Kunden zur Wiederherstellung erforderlich gewesen wäre.“
- **Umsetzung:** nicht umgesetzt.
- **Falls Anwalt abweicht:** Wortlaut des Anwalts.
- **Ergebnis Anwalt:**

### AF-16 — Angabe des Unterstützungszeitraums (Cyber Resilience Act)
- **Frage:** Welche Mindestangabe zum Unterstützungszeitraum (Sicherheitsupdates) müssen AGB und Produktseite ab
  Geltung der CRA-Herstellerpflichten enthalten, und passt dazu unsere Zusage „Sicherheitsupdates auch im Lesemodus“?
- **Kontext:** VO (EU) 2024/2847; Herstellerpflichten ab 11.12.2027 (`LEGAL_ONPREM_REQUIREMENTS.md` §6); Konsey
  21.12.2026 (Updates nie gekürzt).
- **Unsere Prognose:** Unterstützungszeitraum regelmäßig mindestens fünf Jahre, außer die erwartete Nutzungsdauer ist
  kürzer; Angabe zum Zeitpunkt des Kaufs mit Enddatum (Fundstelle Art. 13 CRA, Absatz vom Anwalt zu bestätigen). Unsere
  Zusage geht darüber hinaus und passt. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Aufnahme in AGB/Produktseite im CRA-Paket (spätestens Mitte 2027), nicht jetzt.
- **Umsetzung:** nicht umgesetzt (bewusst später).
- **Falls Anwalt abweicht:** Angabe nach Anwalt.
- **Ergebnis Anwalt:**

### AF-17 — Open-Source-Hinweise in der Box
- **Frage:** Genügen eine eigene `LICENSE` (alle Rechte vorbehalten, Drittkomponenten ausgenommen) und eine
  THIRD-PARTY-NOTICES-Datei im Image, um die Lizenzpflichten der mitgelieferten Komponenten zu erfüllen?
- **Kontext:** LEGAL_DECISIONS 05.10.2026 (B6); n8n ist nicht im Paket (K8); Images werden vom Kunden aus der Registry
  gezogen.
- **Unsere Prognose:** Ja, bei vollständigen Hinweisen und Lizenztexten; bei GPL/LGPL-Komponenten zusätzlich
  Quellcode-Angebot. Sicherheit: **hoch**.
- **Unsere Entscheidung:** NOTICES-Datei vor erster Auslieferung, automatisch aus den Abhängigkeiten erzeugt.
- **Umsetzung:** teilweise (`LICENSE` im Repo vorhanden; NOTICES-Datei nicht gefunden).
- **Falls Anwalt abweicht:** Ergänzungen nach Anwalt.
- **Ergebnis Anwalt:**

### AF-18 — Gerichtsstandsklausel (neu, legal-de 21.12.2026)
- **Frage:** Ist „Gerichtsstand für Streitigkeiten mit Unternehmern ist Siegburg“ (AGB § 13 Abs. 2) wirksam, wenn weder
  wir (Kleingewerbe, kein Kaufmann) noch die meisten Kunden (Freiberufler) Kaufleute sind?
- **Kontext:** `agb.html` § 13 Abs. 2; § 38 Abs. 1 ZPO setzt Kaufleute voraus.
- **Unsere Prognose:** Unwirksam, aber folgenlos (es gelten die gesetzlichen Gerichtsstände). Sicherheit: **hoch**.
- **Unsere Entscheidung:** Satz streichen oder ersetzen durch „Ist der Kunde Kaufmann, juristische Person des
  öffentlichen Rechts oder öffentlich-rechtliches Sondervermögen, ist Gerichtsstand Siegburg, soweit gesetzlich
  zulässig.“ — wir bevorzugen streichen.
- **Umsetzung:** nicht umgesetzt (mit dem nächsten AGB-Stand).
- **Falls Anwalt abweicht:** Klausel behalten.
- **Ergebnis Anwalt:**

### AF-19 — AGB-Änderung durch Schweigen (neu, legal-de 21.12.2026)
- **Frage:** Ist die Änderungsklausel (AGB § 12: Mitteilung 30 Tage vorher, Schweigen gilt als Zustimmung) im B2B
  wirksam, und für welche Änderungen (nicht für Preis/Hauptleistung)?
- **Kontext:** `agb.html` § 12; wird gebraucht, um die neue Fassung (AF-13) in späteren Verträgen nachzuziehen.
- **Unsere Prognose:** Im B2B für untergeordnete Änderungen tragfähig; für Hauptleistungen und Preise nicht. Sicherheit:
  **mittel**.
- **Unsere Entscheidung:** § 12 auf Änderungen beschränken, die das Verhältnis von Leistung und Gegenleistung nicht
  berühren; wesentliche Änderungen nur mit Zustimmung. Heute ohne Folgen, weil es keine zahlenden Bestandskunden gibt.
- **Umsetzung:** nicht umgesetzt.
- **Falls Anwalt abweicht:** Wortlaut des Anwalts.
- **Ergebnis Anwalt:**

---

## Block F — Organisation

### AF-20 — Datenschutzbeauftragter nach § 38 Abs. 1 S. 2 BDSG?
- **Frage:** Löst die von uns geführte DSFA eine Pflicht zur Benennung eines DSB nach § 38 Abs. 1 S. 2 BDSG aus — ist
  sie für Praxura als Auftragsverarbeiter verpflichtend oder freiwillig? Ändert sich das, wenn nur noch die Box verkauft
  wird?
- **Kontext:** `compliance/DSB_PRUEFVERMERK.md` Nachtrag 08.12.2026; `compliance/DSFA.md` v1.3; LEGAL_DECISIONS
  11.06.2026 (kein DSB).
- **Unsere Prognose:** Die DSFA-Pflicht trifft den Verantwortlichen; für uns als Auftragsverarbeiter im kleinen
  Beta-Umfang ist sie freiwillig, daher keine DSB-Pflicht. In der Box ohne Rolle erst recht nicht. Sicherheit:
  **mittel**.
- **Unsere Entscheidung:** Kein DSB. Nach außen keine Aussage „kein DSB erforderlich“, bis die Frage bestätigt ist.
- **Umsetzung:** umgesetzt (kein DSB, Prüfvermerk offen).
- **Falls Anwalt abweicht:** Externen DSB benennen (Kosten laufend, Angebot einholen).
- **Ergebnis Anwalt:**

### AF-21 — Rechte am Code: künftige Beiträge des Mitgründers
- **Frage:** Deckt die Mitarbeits- und Rechteübertragungsvereinbarung vom 06.08.2026 (ausschließliche Nutzungsrechte inkl.
  § 31a UrhG, schriftliche Gegenleistung, ausdrücklicher GbR-Ausschluss) auch alle **künftigen** Beiträge des
  Mitgründers bis zu einem Beteiligungsvertrag? Reicht sie für den Vermerk „Yavuz Kemal Demir, Inhaber der
  ausschließlichen Nutzungsrechte“ in `LICENSE`?
- **Kontext:** LEGAL_DECISIONS 06.08.2026 und 05.10.2026 (B6: „Abdeckung künftiger Beiträge zu prüfen“);
  `konsey/tutanak/2026-08-06-esk-kurucu-asama1-belgeleri.md` (Prüfung zusammen mit dem Beteiligungsvertrag vorgesehen).
- **Unsere Prognose:** Ja, wenn die Vereinbarung künftige Werke ausdrücklich nennt (Vorausverfügung zulässig);
  andernfalls jährlicher Nachtrag. GbR-Risiko bleibt gering, solange der Ausschluss gelebt wird. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Vermerk in `LICENSE` bleibt; Beteiligungsvertrag kommt mit der späteren Gesellschaftsgründung.
- **Umsetzung:** umgesetzt (Vereinbarung unterschrieben, `LICENSE` vorhanden).
- **Falls Anwalt abweicht:** Nachtrag „künftige Beiträge“ unterschreiben lassen (Schriftform).
- **Ergebnis Anwalt:**

---

## Block G — Zurückgestellt (nur fragen, wenn der Auslöser eintritt)

### AF-22 — Online-Terminanfrage über zentrales Chiffrat-Postfach (Y3)
- **Frage:** (a) Fallen Metadaten (IP, Praxis, Zeit) eines zentralen Postfachs, das nur Chiffrate speichert, unter
  § 393 SGB V? (b) Berührt die Weitergabe eines eVO-Tokens über diesen Kanal ein Zuweisungs- oder Makelverbot
  (Fundstelle durch Anwalt)? (c) Genügt eine schmale Portal-AVV, oder ist der Dienst als reiner Transportdienst
  vertretbar?
- **Kontext:** LEGAL_DECISIONS 05.10.2026; Konsey 05.10.2026; nicht gebaut (`merkez/README.md` nennt Y3 als später).
- **Unsere Prognose:** (a) nein, kein Cloud-System mit Gesundheitsdaten im Sinne der Norm, Metadaten aber Art.-9-nah →
  Portal-AVV nötig; (b) nein, solange der Patient die Praxis selbst wählt und nichts vermittelt wird; (c) Portal-AVV mit
  § 203-Klausel. Sicherheit: **niedrig**.
- **Unsere Entscheidung:** Nicht gebaut; Patientenanfragen in der Box laufen über die eigene Seite der Praxis.
- **Umsetzung:** nicht umgesetzt (bewusst).
- **Auslöser:** Bau von Y3 wird beschlossen.
- **Ergebnis Anwalt:**

### AF-29 — Kontolöschung: Beilage einer Terminanfrage behalten?
- **Frage:** Genügt es, bei der Kontolöschung nur Terminanfragen **mit** hochgeladener Verordnung oder Arztmeldung zu
  sperren, wenn behandelt wurde, und Anfragen ohne Beilage (nur Eigenangaben des Patienten) zu löschen?
- **Kontext:** § 630f Abs. 3 BGB; `api-backend/dsgvo/loeschen.js` (`anfragenMitBehandlung`); LEGAL_DECISIONS.
- **Unsere Prognose:** Ja, maßgeblich ist, was die Praxis in Verordnung und Akte übernommen hat. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Nur mit Beilage sperren, im Zweifel behalten.
- **Umsetzung:** umgesetzt 25.12.2026.
- **Falls Anwalt abweicht:** auch Anfragen ohne Beilage sperren.
- **Ergebnis Anwalt:**

### AF-23 — Partner-Schnittstelle
- **Frage:** Rolle eines Partners (eigener Verantwortlicher oder Auftragsverarbeiter der Praxis), nötige
  Partner-Nutzungsbedingungen und AVV-Anhang für eine nur eingehende Schnittstelle.
- **Kontext:** LEGAL_DECISIONS 09.12.2026, `konsey/tutanak/2026-12-09-partner-api.md`.
- **Unsere Prognose:** Partner ist eigener Verantwortlicher oder AV der Praxis, nie unser AV; nur eingehend ohne
  Rückmeldung von Patientendaten vertretbar. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Keine Partner-API, keine öffentliche Doku.
- **Umsetzung:** nicht umgesetzt (bewusst).
- **Auslöser:** erster konkreter Partner.
- **Ergebnis Anwalt:**

### AF-24 — Kündigung während der Mindestlaufzeit (AGB § 6 Abs. 1)
- **Frage:** Wirkt eine Kündigung, die während der Mindestlaufzeit eingeht, zu deren Ende oder erst zum folgenden Monatsende?
- **Kontext:** Der Kundenbereich auf praxura.de nimmt Kündigungen an und nennt das Vertragsende (`api-backend/kundenbereich/fristen.js`).
- **Unsere Prognose:** Auslegung zugunsten des Kunden, also zum Ende der Mindestlaufzeit. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Der Kundenbereich rechnet kundenfreundlich.
- **Umsetzung:** umgesetzt, noch nicht veröffentlicht.
- **Falls Anwalt abweicht:** `fristen.js` und AGB § 6 anpassen.
- **Ergebnis Anwalt:**

### AF-25 — KI-Mail: genügt die Einzelfreigabe?
- **Frage:** Entfällt der Hinweis nach Art. 50 Abs. 1 KI-VO, wenn der Inhaber jede KI-verfasste E-Mail vor dem Versand einzeln liest und freigibt?
- **Kontext:** Geplantes internes KI-System für Vertrieb und Support. Selbstständig versandte E-Mails sind immer als KI gekennzeichnet.
- **Unsere Prognose:** ja. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Unter dem Namen des Inhabers nur einzeln freigegebene E-Mails, keine Sammelfreigabe.
- **Umsetzung:** nicht umgesetzt.
- **Falls Anwalt abweicht:** Hinweis in jede KI-verfasste E-Mail.
- **Ergebnis Anwalt:**

### AF-26 — Werbung an Inhaber eines leistungslosen Gratis-Kontos
- **Frage:** Trägt § 7 Abs. 3 UWG Werbe-E-Mails an Praxen, die nur ein kostenloses Konto ohne Leistung angelegt haben (EuGH C-654/23)?
- **Kontext:** Geplante freie Registrierung im Kundenbereich.
- **Unsere Prognose:** nein. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Keine Werbung ohne getrennte Einwilligung mit Double-Opt-in.
- **Umsetzung:** nicht umgesetzt.
- **Falls Anwalt abweicht:** Bestandskundenwerbung mit Widerspruchshinweis möglich.
- **Ergebnis Anwalt:**

### AF-27 — Lokales Sprachdiktat: kein Medizinprodukt, kein Auftragsverarbeiter?
- **Frage:** Bleibt ein Diktat, das auf dem Server der Praxis Sprache in Text umwandelt und Schreibweisen von Fachwörtern angleicht, außerhalb der MDR? Trifft es zu, dass Praxura dafür kein Auftragsverarbeiter ist?
- **Kontext:** Optionaler Teil der Box, Standard aus. Kein Empfänger außerhalb der Praxis, keine Speicherung des Tons; der Text muss vor dem Speichern gelesen werden. Korrekturen sind sichtbar und ändern nie Zahlen, Seiten, Verneinungen oder Diagnosen.
- **Unsere Prognose:** ja, beides (reine Texterfassung ohne medizinische Zweckbestimmung; Verarbeitung allein durch die Praxis). Sicherheit: **mittel**.
- **Unsere Entscheidung:** Anbieten, als Beta gekennzeichnet; keine Aussage wie „verlässt die Praxis nicht“ und keine medizinische Auswertung des Textes.
- **Umsetzung:** umgesetzt (24.12.2026), Standard aus.
- **Falls Anwalt abweicht:** Fachwort-Korrektur abschalten bzw. Teil nicht mehr anbieten.
- **Ergebnis Anwalt:**

### AF-28 — Scan-Kopie der Verordnung und lokaler Feldabgleich
- **Frage:** (a) Darf die Praxis die Bildkopie der Verordnung nach der Bestätigung automatisch in der Patientenakte
  speichern und 10 Jahre halten (§ 630f Abs. 3 BGB), obwohl das Papier maßgeblich bleibt? (b) Ist der lokale Abgleich
  „Barcode gegen gedruckten Text“ kein Medizinprodukt, weil er nur Unterschiede in Verwaltungsangaben anzeigt?
- **Kontext:** LEGAL_DECISIONS 25.12.2026; Migration 0193; `module/rezept-beleg.js`, `module/verordnung-belege.js`.
- **Unsere Prognose:** Beides ja. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Speichern nach Bestätigung, vorher abwählbar; Abgleich entscheidet nie, das Papier gilt.
- **Umsetzung:** umgesetzt 25.12.2026 (Abgleich: `module/rezept-abgleich.js`).
- **Falls Anwalt abweicht:** Ablage standardmäßig aus oder kürzere Frist; Abgleich entfernen.
- **Ergebnis Anwalt:**

### AF-30 — Fernhilfe mit Steuerung und eigener Vermittlung
- **Frage:** (a) Ist ein selbst betriebener Vermittlungsserver, der Ende-zu-Ende-verschlüsselte Sitzungsdaten ohne
  Speicherung durchleitet, ein Cloud-Computing-Dienst nach §§ 384 Nr. 5, 393 SGB V? (b) Genügt eine einmalige
  Rahmen-AVV mit § 203-Klausel per Klick des Inhabers plus Freigabe je Sitzung?
- **Kontext:** `onprem/REGISTER.md` O-305; Praxura bedient dabei Maus und Tastatur, die Praxis ist anwesend.
- **Unsere Prognose:** (a) nein, Sicherheit: **mittel**; (b) ja, Sicherheit: **hoch**.
- **Unsere Entscheidung:** Kein Kundeneinsatz, bis die Bedingungen in O-305 erfüllt sind; danach nach Prognose.
- **Umsetzung:** nicht umgesetzt, nur interner Test ohne Patientendaten.
- **Falls Anwalt abweicht:** (a) nur Direktverbindung ohne Relay oder TeamViewer; (b) unterschriebene PDF-Fassung.
- **Ergebnis Anwalt:**

---

### AF-31 — Rechnung an eine andere Person oder Firma
- **Frage:** (a) Reicht für Rechnungen an eine Firma (z. B. Arbeitgeber) die unterschriebene Entbindung mit genauem
  Empfänger und Datenumfang, trotz des Ungleichgewichts im Arbeitsverhältnis? (b) Genügt bei Angehörigen die mündliche,
  von der Praxis mit Datum vermerkte Zustimmung? (c) Darf die Praxis nach einem Widerruf eine schon ausgestellte
  Rechnung noch einmal an die Firma schicken? (d) Dürfen Eltern einsichtsfähiger Jugendlicher die Diagnose auf der
  Rechnung sehen?
- **Kontext:** LEGAL_DECISIONS 31.12.2026; Migration 0211; `module/rechnungsempfaenger.js`; § 203 StGB, Art. 7, 9 DSGVO.
- **Unsere Prognose:** (a) ja, wenn freiwillig und ohne Diagnose, (b) ja, (c) nein, (d) ja, solange der Jugendliche nicht
  widerspricht. Sicherheit: **mittel**, bei (c) **niedrig**.
- **Unsere Entscheidung:** (a), (b) und (d) wie Prognose; (c) gesperrt.
- **Umsetzung:** umgesetzt 31.12.2026.
- **Falls Anwalt abweicht:** (a) Firma als Empfänger abschalten; (b) Unterschrift auch bei Personen; (d) Diagnose bei
  Vertretung weglassen.
- **Ergebnis Anwalt:**

### AF-32 — Diktat und Rohtext in der Behandlungsdokumentation
- **Frage:** (a) Ist eine nur im Arbeitsspeicher verarbeitete Sprachaufnahme eine „Aufnahme“ nach § 201 StGB?
  (b) Darf der Rohtext eines Diktats nach der Freigabe gelöscht werden, ohne gegen § 630f BGB zu verstoßen?
  (c) Bleibt eine Kürzung, die nur Gesagtes zusammenfasst, außerhalb der MDR?
- **Kontext:** LEGAL_DECISIONS 31.12.2026 „Behandlung mitschneiden“; `module/diktat.js`.
- **Unsere Prognose:** (a) Ja, deshalb kein Mitschnitt von Patienten. (b) Ja, der Rohtext ist ein Entwurf, Dokumentation ist der freigegebene Text. (c) Ja, solange nichts bewertet oder ergänzt wird. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Wie Prognose. Diktiert wird nur die eigene Stimme nach der Behandlung.
- **Umsetzung:** Hinweis am Mikrofon 31.12.2026. Gesprächsaufnahme gesperrt.
- **Falls Anwalt abweicht:** (b) Rohtext mit aufbewahren; (c) Kürzung abschalten.
- **Ergebnis Anwalt:**

## Für Steuerberater

### ST-01 — Kleinunternehmer § 19 UStG und Steuer auf Auslandsleistungen
- **Frage:** (a) Bestätigung des Status § 19 UStG und der Grenzen (Vorjahr 25.000 €, laufendes Jahr 100.000 €) mit
  Blick auf die ersten Box-Verträge. (b) Müssen wir als Kleinunternehmer die Steuer auf Leistungen ausländischer
  Anbieter (Azure, Stripe, Mailhosting, Domain/Cloud) nach § 13b UStG anmelden und abführen — wie oft, welche
  Erklärung? (c) Ist der Hinweis auf unseren eigenen Rechnungen („Gemäß § 19 UStG wird keine Umsatzsteuer berechnet“)
  ausreichend (§ 34a UStDV)? (d) Preisklausel für den Wegfall der Regelung (AGB/Kundenvertrag) richtig?
- **Kontext:** LEGAL_DECISIONS 11.10.2026 und 14.12.2026; `LEGAL_ONPREM_REQUIREMENTS.md` §3 Nr. 9.
- **Unsere Prognose:** Status besteht; § 13b-Steuer ist trotz § 19 anzumelden und zu zahlen (ohne Vorsteuerabzug);
  Hinweistext reicht. Sicherheit: **hoch**.
- **Unsere Entscheidung:** Status wird geführt; kein „zzgl. MwSt.“ in Texten.
- **Umsetzung:** teilweise (Texte korrigiert 21.10.2026; § 13b-Anmeldung nicht geprüft).
- **Falls Steuerberater abweicht:** Anmeldungen nachholen, Texte anpassen.
- **Ergebnis Steuerberater:**

### ST-02 — Keine Kassenfunktion im Sinne von § 146a AO?
- **Frage:** Die Software führt ein Zahlungsjournal (bar/Bank/EC) zu Rechnungen und Zuzahlungsbelegen, hat aber keine
  freie Barverkaufs-Erfassung und keinen Kassenbon mehr. Ist sie damit kein elektronisches Aufzeichnungssystem mit
  Kassenfunktion (keine TSE-Pflicht für die Praxis, kein Vertriebsverbot nach § 146a Abs. 1 S. 5 AO für uns)?
- **Kontext:** LEGAL_DECISIONS 17.09.2026 (offener Schritt C), Commit `f388ea2`; AEAO zu § 146a Nr. 1.2 („Kassenfunktion“
  = Fähigkeit zur Erfassung barer Zahlungsvorgänge).
- **Unsere Prognose:** Steuerberater sieht kein Kassensystem, solange nur Zahlungseingänge zu bereits erstellten
  Belegen nachgehalten werden. Sicherheit: **niedrig** — der Fähigkeits-Test des AEAO kann auch das Erfassen barer
  Zuzahlungen erfassen.
- **Unsere Entscheidung:** Keine TSE; „Kasse/Kassenbuch“-Begriffe bleiben entfernt; Bareingänge nur zu einem Beleg.
- **Umsetzung:** umgesetzt (Teil B); schriftliche Bestätigung offen.
- **Falls Steuerberater abweicht:** Barzahlungs-Erfassung entfernen (nur „bezahlt am“ ohne Zahlungsart bar) statt TSE
  einzubauen.
- **Ergebnis Steuerberater:**

### ST-03 — Aufbewahrungsfristen je Belegart
- **Frage:** Bestätigung der Fristen, die die Software für die Praxis sperrt: Rechnungen/Zuzahlungsbelege/Ausfallrechnungen
  8 Jahre; Zahlungsaufzeichnungen (`rechnung_zahlungen`) 10 Jahre als Grundaufzeichnung oder 8 als Beleg?; Fahrtenbuch 8
  oder 10?; Zahlungseingänge zur GKV-Sammelabrechnung 8 oder 10?; Mahnungen 6 Jahre (Geschäftsbrief); signierte
  § 302-Datei 8 Jahre. Dazu: Gilt § 147 AO für Support-Korrespondenz eines Kleingewerbes (vgl. AF-12)?
- **Kontext:** LEGAL_DECISIONS 08.09., 02.10. (K1.4 + Nachtrag), 10.10.2026.
- **Unsere Prognose:** Fristen wie eingestellt; Fahrtenbuch und Zahlungsaufzeichnungen 10 Jahre. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Sperrfristen wie in K1.4 umgesetzt; im Zweifel die längere Frist.
- **Umsetzung:** umgesetzt (Sperrlogik `aufbewahrung_sperre`).
- **Falls Steuerberater abweicht:** Fristen in der Sperrlogik ändern.
- **Ergebnis Steuerberater:**

### ST-04 — Rechnungsvorlagen der Software für Praxen
- **Frage:** Durchsicht der Rechnungstexte, die die Software für Praxen erzeugt: (a) Pflichtangaben (Name/Anschrift,
  Steuernummer oder USt-IdNr., Steuerhinweis § 4 Nr. 14 bzw. § 19 UStG); (b) Zuzahlungsbeleg als Kleinbetragsrechnung
  ohne Steuernummer (§ 33 UStDV); (c) Privat-/Selbstzahlerrechnung ohne Versichertennummer; (d) welcher USt-Hinweis auf
  Ausfallgebühr (Schadensersatz) und auf nicht ärztlich verordnete Wellness-/Kosmetikleistungen (Risiko § 14c UStG);
  (e) Rechnung bleibt bis „bezahlt“ änderbar (Sperre danach) — genügt das GoBD?; (f) Nummer aus 2026 mit
  Ausstellungsdatum 2027 bei Alt-Entwürfen.
- **Kontext:** LEGAL_DECISIONS 05.10. (F7), 09.10. (Snapshot, Variante a), 10.10., 14.12.2026;
  `konsey/tutanak/2026-08-12-belge-vorlage-zinciri.md` Backlog.
- **Unsere Prognose:** (a)–(c), (f) zulässig wie umgesetzt; (d) Ausfallgebühr ohne USt-Ausweis mit Hinweis „nicht
  steuerbar“, Wellness ist steuerpflichtig (Praxis muss Steuersatz wählen); (e) wird als Restrisiko toleriert, besser
  Sperre ab Übergabe. Sicherheit: **mittel**.
- **Unsere Entscheidung:** Stand wie umgesetzt; Steuerstatus wählt die Praxis selbst, nie automatisch.
- **Umsetzung:** umgesetzt (außer eigener Schritt „Rechnung ausstellen“).
- **Falls Steuerberater abweicht:** Vorlagen bzw. Sperrzeitpunkt ändern.
- **Ergebnis Steuerberater:**

### ST-05 — Eigene Buchhaltung für Box-Verträge
- **Frage:** Was brauchen wir für die ersten Box-Verträge: Rechnungsstellung (Einrichtung einmalig + Lizenz monatlich/
  jährlich), SEPA-Lastschrift (Gläubiger-ID), einfaches Buchhaltungswerkzeug, Verfahrensdokumentation nach GoBD,
  Behandlung erhaltener Vorauszahlungen bei EÜR?
- **Kontext:** `konsey/tutanak/2026-12-05-musteri-lisans-portal-sunucu.md` (Zahlung über Bank + Buchhaltungswerkzeug);
  AGB § 4 (60-Tage-Erstattung), § 5.
- **Unsere Prognose:** EÜR mit einfachem Werkzeug genügt; kurze Verfahrensdokumentation; Vorauszahlungen im Zuflussjahr.
  Sicherheit: **mittel**.
- **Unsere Entscheidung:** Erst mit dem ersten Vertrag einrichten.
- **Umsetzung:** nicht umgesetzt.
- **Falls Steuerberater abweicht:** nach Empfehlung.
- **Ergebnis Steuerberater:**

### ST-06 — Rechnung an eine Firma mit allgemeiner Leistungsbezeichnung
- **Frage:** Genügen auf einer Rechnung an eine Firma „Physiotherapeutische Behandlung“, Behandlungsmonat und Anzahl als
  Leistungsbeschreibung und Leistungszeitpunkt (§ 14 Abs. 4 Nr. 5, 6 UStG), wenn Tage und einzelne Heilmittel aus
  Datenschutzgründen fehlen? Schuldner bleibt der Patient, er steht als Leistungsempfänger auf der Rechnung.
- **Kontext:** LEGAL_DECISIONS 31.12.2026; `api-backend/lib/rechnung-pdf.js`.
- **Unsere Prognose:** Ja, der Kalendermonat genügt (§ 31 Abs. 4 UStDV). Sicherheit: **mittel**.
- **Unsere Entscheidung:** Wie Prognose.
- **Umsetzung:** umgesetzt 31.12.2026.
- **Falls Steuerberater abweicht:** Behandlungstage ergänzen, dafür neue Fassung des Einwilligungstextes.
- **Ergebnis Steuerberater:**

### ST-07 — Buchungstag im DATEV-Export
- **Frage:** Ist im Export der Tag des Geldeingangs richtig, auch wenn die Zahlung erst später eingegeben wurde und der frühere
  Zeitraum dafür noch einmal exportiert werden muss? Und: Darf eine steuerpflichtige Zeile auf einer Firmenrechnung allgemein
  „Podologische Behandlung“ heißen (Ergänzung zu ST-06)?
- **Kontext:** `api-backend/billing/api/datev.routes.js`; § 11 EStG, § 14 UStG.
- **Unsere Prognose:** ja; ja. Sicherheit: **hoch** beim Zahlungstag, **mittel** bei der Bezeichnung.
- **Unsere Entscheidung:** Zahlungstag zählt; Hinweis zum erneuten Export steht in den Einstellungen.
- **Umsetzung:** umgesetzt 31.12.2026.
- **Falls der Steuerberater abweicht:** Buchungstag nehmen und den Zahlungstag in den Buchungstext schreiben.
- **Ergebnis Steuerberater:**

---

## Prognosen mit Sicherheit „niedrig“ (vor dem Termin besonders beachten)
- AF-04 Mailhosting US-Anbieter / § 203 Abs. 4 (nur Beta-Cloud)
- AF-09 (a) § 393 SGB V für Token-Aussteller und (b) § 203 StGB bei maskiertem Freitext an Microsoft
- AF-22 Y3-Postfach (zurückgestellt)
- ST-02 § 146a AO — Zahlungsjournal mit Barzahlungen

# Verzeichnis von Verarbeitungstätigkeiten (VVT)

**Art. 30 DSGVO — Verzeichnis nach Verarbeitungstätigkeiten des Verantwortlichen / Auftragsverarbeiters**

| | |
|---|---|
| **Verantwortliche Stelle** | Yavuz Kemal Demir – InfinityMade (Einzelunternehmer) |
| **Inhaber / DSB** | Yavuz Kemal Demir, ironkemal5@gmail.com |
| **Adresse** | Industriestraße 33, 53721 Siegburg, Deutschland |
| **Aufsichtsbehörde** | Landesbeauftragter für Datenschutz NRW |
| **Letzte Aktualisierung** | 2026-12-30 (Verarbeitungen 2, 3 und 11: Ergotherapie, Bezugspersonen; Verarbeitung 10: Überarbeitung von Behandlungsnotizen, gesperrt; Regionsangaben der Text-KI berichtigt); davor 2026-12-08 (Verarbeitungen 9–14 und Sub-Prozessoren nach DSGVO-Gesamtaudit, `legal-reviews/2026-12-08-dsgvo-gesamt.md`) |
| **Version** | 1.6 |

Yavuz Kemal Demir – InfinityMade tritt **doppelt** in Erscheinung:
- als **Verantwortlicher** für eigene Geschäftskunden-Daten (B2B-Stammdaten, Login, Abrechnung)
- als **Auftragsverarbeiter** im Auftrag der angeschlossenen Praxen für deren Patient*innen-Daten

---

## Verarbeitung 1 — B2B Kundenkonto (Praxisinhaber)

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Kontoverwaltung & Vertragsabwicklung Praxiskunden |
| **Rolle** | Verantwortlicher |
| **Zwecke** | Vertragserfüllung, Rechnungsstellung, Support, Produktverbesserung |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b DSGVO (Vertrag); lit. f (berechtigtes Interesse — Produktstats) |
| **Datenkategorien** | Name, E-Mail, Telefon, Geschäftsname, Adresse, Sektor, IK-Nummer, Stripe-Kunden-ID, IP, Login-Zeitstempel |
| **Betroffene** | Geschäftsinhaber, Mitarbeiter mit eigenem Login |
| **Empfänger** | Stripe Payments Europe (EU, AVV), Vercel (DPF-zertifiziert, EU-Region), Supabase (EU, Irland); DNS-Hosting: Cloudflare (nur DNS, kein Proxy) — Zuordnung Box-Subdomain ↔ Praxis (K-18, ab K2b.2) |
| **Drittland-Übermittlung** | Stripe verarbeitet primär in EU; Sub-Prozessoren in USA über SCC |
| **Speicherdauer** | Vertragslaufzeit; danach Rechnungen 8 Jahre (§ 147 AO, § 14b UStG), Verträge und Geschäftsbriefe 6 Jahre, jeweils ab Ende des Kalenderjahres |
| **Löschkonzept** | Nach Vertragsende: Stammdaten anonymisiert; Rechnungen 8 Jahre, übrige Geschäftsunterlagen 6 Jahre archiviert |
| **TOM-Verweis** | siehe TOM.md §1, §2, §4 |

## Verarbeitung 2 — Patient*innen-Stammdaten (im Auftrag)

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Patientenverwaltung & Terminbuchung |
| **Rolle** | Auftragsverarbeiter (gem. AVV mit Praxis) |
| **Zwecke** | Terminbuchung, Behandlungsdokumentation, Rezept-Verwaltung — ausschließlich nach Weisung des Verantwortlichen |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b + Art. 9 Abs. 2 lit. h DSGVO (Gesundheitsversorgung) — durch den Verantwortlichen |
| **Datenkategorien** | Name, Geburtsdatum, Kontakt, **Versichertennummer (KVNR)**, **Versichertenstatus**, Adresse. **Ergänzung 30.12.2026 (Ergotherapie):** Bezugspersonen (Name, Beziehung zur behandelten Person, Kontakt), z. B. Eltern, Angehörige, gesetzliche Vertretung, Kita, Schule, Heim |
| **Besondere Kategorien (Art. 9)** | ja — Gesundheitsdaten (siehe Verarbeitung 3) |
| **Betroffene** | Patient*innen der angeschlossenen Praxen, darunter Kinder; seit 30.12.2026 auch deren Bezugspersonen |
| **Empfänger** | Keine — Daten verbleiben in der Mandantenisolation des Verantwortlichen |
| **Drittland-Übermittlung** | Keine |
| **Speicherdauer** | Nach Weisung des Verantwortlichen, max. gesetzliche Aufbewahrung Heilberufe (10 Jahre) |
| **Löschkonzept** | Praxis löscht über Dashboard; Auftragsverarbeiter führt Löschung binnen 30 Tagen aus |
| **TOM-Verweis** | siehe TOM.md §3, §5, §6 |

## Verarbeitung 3 — Gesundheitsdaten (Rezepte / Verordnungen / Abrechnung)

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Heilmittel-Abrechnung nach § 302 SGB V |
| **Rolle** | Auftragsverarbeiter |
| **Zwecke** | EDIFACT-Dateierstellung für DMRZ, OCR-gestützte Datenerfassung aus Verordnungen, Diagnose-Plausibilitätsprüfung |
| **Rechtsgrundlage** | Art. 9 Abs. 2 lit. h + § 22 Abs. 1 Nr. 1 lit. b BDSG (Gesundheitsvorsorge) |
| **Datenkategorien** | ICD-10-Diagnose, Diagnosetext, Diagnosegruppe, Heilmittel-Positionsnummern, Verordnungsart, Leitsymptomatik, Therapiefrequenz, Behandlungssitzungen mit Datum. **Ergänzung 25.12.2026 (Migration 0193):** Bildkopie der Verordnungsvorderseite (Muster 13, mit Name, Anschrift, Kassendaten und Unterschrift der verordnenden Person), abgelegt nach der Bestätigung durch die Praxis, abwählbar. **Ergänzung 30.12.2026 (Ergotherapie):** Diagnostik- und Analysetermine (`prescription_diagnostik`), Therapieplan und Zeitintervalle der Blankoverordnung, temporäre Schienen (Art, Körperteil, Material, Betrag), Unterbrechungen mit Grund, Behandlungsort |
| **Betroffene** | Patient*innen |
| **Zugriff innerhalb der Praxis** | Inhaber*in vollständig; angestellte Therapeut*innen derselben Praxis **lesend** auf Verordnungen und Behandlungsdokumentation, im Umfang der Behandlungsdurchführung (Art. 9 Abs. 3 DSGVO — Personal unter Geheimhaltungspflicht; § 203 Abs. 1 Nr. 1 und Abs. 3 StGB). Technisch über RLS erzwungen, nicht über die Oberfläche. Entscheidung 03.09.2026, siehe LEGAL_DECISIONS.md. **Ergänzung 17.09.2026:** ebenfalls **lesend** freigegeben sind die Patientennotizen (`patient_notes`) — Schreiben bleibt beim Inhaber, solange die Tabelle keine Verfasserspalte und keine Versionierung führt (§ 630f Abs. 1 S. 2 BGB); die Warteliste (`warteliste`, Terminorganisation) ist für Angestellte **lesend und schreibend** freigegeben, **ohne Löschrecht** (Art. 5 Abs. 1 lit. d — Stornieren über `status`). Entscheidung 17.09.2026, siehe LEGAL_DECISIONS.md. **Ergänzung 24.12.2026 (Migration 0190):** Die Behandlungsdokumentation Physio/Ergo/Logo (`behandlungsnotizen` samt Anhängen) dürfen angestellte Therapeut*innen mit dem Modulrecht `notes` lesen **und schreiben**; Verfasser und Fassungen führt die Datenbank, korrigieren und stornieren können nur die Verfasser*in und die Inhaber*in |
| **Empfänger** | Microsoft Azure OpenAI (Ressource Germany West Central, Data Zone EU) — nur für OCR/Strukturierung (derzeit abgeschaltet); Verarbeitung in Deutschland oder einem anderen EU-Mitgliedstaat, Unterauftragsverarbeiter gemäß AVV; Datenannahmestelle (DMRZ o.ä.) als gesetzlich vorgesehener Empfänger |
| **Drittland-Übermittlung** | Planmäßig keine; Zugriff der US-Mutter im Einzelfall (DPF/SCC) |
| **Speicherdauer** | Behandlung + 10 Jahre (Heilberufe-Aufbewahrung); EDIFACT-Rohfiles 90 Tage nach Annahme-Bestätigung durch DMRZ, dann automatisch gelöscht |
| **TOM-Verweis** | siehe TOM.md §3, §5, §7 |

## Verarbeitung 4 — Server-Logs / Audit

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Sicherheits- und Zugriffsprotokollierung |
| **Rolle** | Verantwortlicher (Server-Logs) bzw. Auftragsverarbeiter (Patient-Access-Logs) |
| **Zwecke** | Missbrauchserkennung, Datensicherheit, Nachweispflicht (Art. 5 Abs. 2 DSGVO Rechenschaftspflicht) |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. f DSGVO; Art. 32 DSGVO |
| **Datenkategorien** | IP, User-Agent, User-ID, Endpunkt, Zeitstempel, HTTP-Status |
| **Betroffene** | Alle Systemnutzer |
| **Speicherdauer** | Server-Access-Logs 14 Tage; Audit-Trail Patient-Zugriff 12 Monate; AI-Aufrufprotokoll 24 Monate |

## Verarbeitung 5 — Einwilligungserfassung (digitale Patienten-Einwilligung)

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Erfassung und Nachweis von Patienten-Einwilligungen mit elektronischer Unterschrift |
| **Rolle** | Auftragsverarbeiter (im Auftrag der Praxis) |
| **Zwecke** | Nachweis der Behandlungs-Einwilligung (§ 630d BGB) und der datenschutzrechtlichen Einwilligung (Art. 7 Abs. 1 DSGVO Nachweispflicht) |
| **Rechtsgrundlage** | Behandlungsteil: Art. 6 Abs. 1 lit. b i. V. m. Art. 9 Abs. 2 lit. h DSGVO, § 630d BGB. Datenschutzteil: Art. 6 Abs. 1 lit. a i. V. m. Art. 9 Abs. 2 lit. a DSGVO. Nachweisspeicherung: Art. 7 Abs. 1 DSGVO, § 630f BGB |
| **Datenkategorien** | Patienten-ID, unterschriebener Name, Unterschrift als **Rasterbild (PNG)**, Volltext-Snapshot der Erklärung, Textversion, SHA-256-Prüfsumme, Zeitstempel, erfassender Nutzer, grobe Gerätebezeichnung (Plattform + Bildschirmauflösung), ggf. Widerrufszeitpunkt und -grund |
| **Ausdrücklich NICHT erhoben** | **IP-Adresse** — bei einer Unterschrift von Angesicht zu Angesicht auf dem Praxis-Tablet ist die IP der Praxisrouter; der Beweiswert ist null, die Erhebung daher ein Verstoß gegen Art. 5 Abs. 1 lit. c (Datenminimierung). Das Muster aus `consent_log` wird bewusst nicht übernommen. — **Signaturdynamik** (Druck, Geschwindigkeit, Strichzeiten): nicht erhoben, damit das Rasterbild kein biometrisches Datum i. S. v. Art. 4 Nr. 14 DSGVO wird |
| **Betroffene** | Patient*innen der angeschlossenen Praxen |
| **Empfänger** | Keine externen Empfänger. Speicherung Supabase (EU, Irland) (Tabelle `patient_consents`, privater Storage-Bucket `patient-documents`) |
| **Drittland-Übermittlung** | Keine |
| **Speicherdauer** | 10 Jahre ab Unterschrift (§ 630f Abs. 3 BGB, zusammen mit der Behandlungsdokumentation) |
| **Löschkonzept** | Löschung vor Fristablauf ist per DB-Trigger `trg_patient_consents_immutable` blockiert; derselbe Trigger verhindert nachträgliche Änderungen am Nachweis. Nach Fristablauf Löschung zusammen mit der Patientenakte |
| **Widerruf** | Art. 7 Abs. 3 DSGVO: die Datenschutz-Einwilligung ist jederzeit formlos widerruflich, der Widerrufsweg steht im unterschriebenen Text. Ein Widerruf **löscht den Nachweis nicht**, er markiert ihn (`revoked_at`). Die Behandlungs-Einwilligung nach § 630d BGB ist davon getrennt erfasst — Kopplung beider Wäre ein Verstoß gegen das Koppelungsverbot |
| **TOM-Verweis** | siehe TOM.md § 1.2, § 1.3, § 2.1 |

> **Verarbeitung 6** ist für die Privatliquidation reserviert (offener Punkt, LEGAL_DECISIONS.md 08.09.2026; erscheint mit Version 1.3).

## Verarbeitung 7 — Begleitete Datenübernahme („Datenübernahme-Paket", Box)

> **Entwurf legal-de 21.10.2026** — wirksam mit dem ersten verkauften Paket. Grundlage:
> LEGAL_DECISIONS.md 20.10.2026, Vertrag `compliance/AVV-DATENUEBERNAHME.md`.
> Eintrag nach **Art. 30 Abs. 2 DSGVO** (Verzeichnis des Auftragsverarbeiters). Die Box selbst
> bleibt rollenlos; diese Tätigkeit ist die einzige im Box-Modell, bei der Praxura Patientendaten
> zu sehen bekommt.

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Begleitung der Praxis bei der Übernahme von Daten aus ihrer bisherigen Praxissoftware in Praxura (CSV-/Excel-Import) per Bildschirmfreigabe |
| **Rolle** | Auftragsverarbeiter (Art. 28 DSGVO), je gebuchter Sitzung; zugleich mitwirkende Person nach § 203 Abs. 3 S. 2 StGB |
| **Verantwortliche (Art. 30 Abs. 2 lit. a)** | Die jeweils beauftragende Praxis. Die Liste der Auftraggeber mit Datum der Vereinbarung und der Sitzung(en) wird **außerhalb dieses öffentlichen Repositorys** geführt (gemeinsamer Ablageordner, `vertraege/`) und ist Bestandteil dieses Verzeichnisses. Ein Datenschutzbeauftragter ist bei Praxura nicht benannt (DSB_PRUEFVERMERK.md) |
| **Kategorien von Verarbeitungen (lit. b)** | Ausschließlich **Einsehen** (Abfragen, Art. 4 Nr. 2) des von der Praxis freigegebenen Bildschirminhalts in Echtzeit. Kein Erheben, Speichern, Kopieren, Übermitteln, Eingeben oder Löschen durch Praxura; die Praxis bedient ihre Systeme selbst |
| **Datenkategorien (sichtbar)** | Patientenstamm (Name, Geburtsdatum, Anschrift, Kontakt, Krankenkasse/IK, Versichertennummer, Versichertenstatus, Zuzahlungsbefreiung); offene und teilweise erbrachte, nicht abgerechnete Verordnungen (Ausstellungsdatum, LANR/BSNR/Arztname, ICD-10, Diagnose, Diagnosegruppe, Leitsymptomatik, Heilmittel, Anzahl, Frequenz; Podologie zusätzlich Nagel, Wagner-Grad); bereits erbrachte Behandlungstage (Datum, Leistung); Vorgeschichte (Daten früherer Leistungen); Zuzahlungs-Vermerk (Betrag, Datum, Beleg-Nr. des Altsystems); beiläufig sichtbare Inhalte der bisherigen Software |
| **Besondere Kategorien (Art. 9)** | ja — Gesundheitsdaten |
| **Betroffene** | Patient*innen der Praxis; verordnende Ärzt*innen; Beschäftigte der Praxis, soweit sichtbar |
| **Empfänger** | Keine Empfänger von Inhalten. Fernsitzungswerkzeug: TeamViewer über Praxura-Lizenz — **Unterauftragsverarbeiter nur für Verbindungsdaten** (Geräte-IDs, IP-Adressen, Zeitpunkte, Konto des Praxura-Teilnehmers): TeamViewer Germany GmbH, Bahnhofsplatz 2, 73033 Göppingen; Auftragsverarbeitungsvertrag des Anbieters (Stand 02.02.2026, gilt mit der Nutzung, EULA A.4) mit Anlagen 1–3 abgelegt im gemeinsamen Ordner (`vertraege/`). Bildschirminhalte Ende-zu-Ende verschlüsselt, für den Anbieter nicht lesbar. Nutzt die Praxis ausnahmsweise ihr eigenes Werkzeug, ist dessen Anbieter ihr Dienstleister |
| **Drittland-Übermittlung (lit. c)** | Inhalte: keine (Ende-zu-Ende-Verschlüsselung). Verbindungsdaten: Standort der Vermittlungsserver vom Anbieter nicht auf die EU festgelegt; Übermittlung in Drittländer nach dessen Auftragsverarbeitungsvertrag (Ziff. 2.13, 3.3) nur unter den Voraussetzungen der Art. 44 ff. DSGVO. Keine US-Konferenzdienste |
| **Speicherdauer** | Patientendaten: keine Speicherung bei Praxura. Sitzungsprotokoll (enthält keine Patientendaten): bis Ende des dritten Jahres nach dem Jahr der Sitzung. Versehentlich eingegangene Dateien: unverzügliche Löschung, Vermerk im Protokoll |
| **TOM (lit. d, Art. 32)** | Nur-Ansicht-Modus, im Praxura-Client fest eingestellt (Zugriffssteuerung ausgehend „View and show"); Verbindung nur mit Sitzungs-ID und Einmal-Kennwort der Praxis (QuickSupport), kein unbeaufsichtigter Zugang, Gerät der Praxis nicht gespeichert; keine Aufzeichnung, keine Dateiübertragung, keine Zwischenablage; KI-Zusatzfunktionen des Werkzeugs aus; Endgerät mit Festplattenverschlüsselung, Bildschirmsperre, ohne Hintergrund-Aufzeichnung; geschlossener Raum, Kopfhörer; nur schriftlich verpflichtete Teilnehmende (§ 203 Abs. 4 S. 2 Nr. 2 StGB, Art. 28 Abs. 3 lit. b); Sitzung auf gebuchte Dauer begrenzt; Protokoll je Sitzung (`compliance/vorlagen/SITZUNGSPROTOKOLL-DATENUEBERNAHME.md`). Einzelheiten: AVV-DATENUEBERNAHME.md § 6 Abs. 3 |
| **DSFA** | Nicht gesondert erforderlich: keine Speicherung, kein neuer Empfänger, zeitlich eng begrenzt; Bewertung liegt beim Verantwortlichen (Praxis) |

---

## Verarbeitung 6 — Online-Terminanfragen (Widget und Anfrageseite)

| Feld | Inhalt |
|---|---|
| **Bezeichnung** | Online-Terminanfrage von Patient*innen und Interessent*innen (`booking-request.html`, einbettbares Widget `widget/`) |
| **Rolle** | Auftragsverarbeiter (SaaS) · in der Kundenbox keine Rolle des Herstellers |
| **Zwecke** | Entgegennahme einer Terminanfrage, Terminvereinbarung, Vorbereitung der Behandlung |
| **Rechtsgrundlage** | Art. 6 Abs. 1 lit. b DSGVO; Gesundheitsbezug (Anliegen, Freitext): Art. 9 Abs. 2 lit. h, Abs. 3 DSGVO i. V. m. § 22 Abs. 1 Nr. 1 lit. b BDSG. Keine Einwilligung (legal-de 09.10.2026, K2b.15) |
| **Datenkategorien** | Vor- und Nachname, Geburtsdatum, Telefon und/oder E-Mail, Versicherungsart, Anliegen (feste Auswahl), Hausbesuch ja/nein, Wochentage und Tageszeiten der Verfügbarkeit, Dringlichkeit, Erstbesuch ja/nein, zwei freiwillige Kurztexte (höchstens 140 und 80 Zeichen), Hinweis „für andere Person". Bei Anfragen über die Anfrageseite zusätzlich, soweit angegeben: Krankenkasse bzw. Versicherung, verordnende Ärztin/verordnender Arzt, Verordnungsdatum, Diagnose (ICD-10), Diagnosegruppe, Angaben zu Arbeitsunfall/BG sowie eine freiwillig hochgeladene Beilage (Verordnung oder ärztliche Mitteilung, Bild oder PDF) mit Dateiname; Gesundheitsdaten nach Art. 9 DSGVO |
| **Betroffene** | Anfragende Personen (Patient*innen, Interessent*innen), ggf. gesetzliche Vertreter; Besucher von Webseiten der Praxis mit eingebettetem Formular (Verbindungsdaten) |
| **Empfänger** | Die Praxis. Benachrichtigungs-E-Mail an die Praxis enthält bei Widget-Anfragen keinen Freitext, nur einen Hinweis auf das Dashboard |
| **Drittland-Übermittlung** | Keine. Das Widget lädt keine Drittanbieter-Inhalte, setzt keine Cookies, nutzt keinen Tracker |
| **Speicherdauer** | Nicht angenommene oder vollständig stornierte Anfragen werden einschließlich ihrer Beilage gelöscht, sobald sie nicht mehr erforderlich sind, spätestens 6 Monate nach Eingang (`api-backend/dsgvo/fristen.js`). Kommt eine Behandlung zustande, wird die Beilage als Teil der Behandlungsdokumentation der Praxis 10 Jahre nach Abschluss der Behandlung aufbewahrt (§ 630f Abs. 3 BGB). Bei einer Kontolöschung wird sie dafür mit den zur Zuordnung nötigen Angaben gesperrt; angenommene Anfragen ohne Behandlung oder ohne Beilage werden gelöscht (`loeschen.js`). Im Browser nur Anfrage-ID und Token in `sessionStorage` bis zum Schließen des Fensters |
| **TOM-Verweis** | siehe TOM.md; guvenlik S-52 bis S-56 (Header, Mail-Escaping, Tagesdeckel, Token) |
| **Offen** | Ob der Löschjob auf dem Produktivsystem läuft, ist nicht geprüft (legal-de 12.10.2026). Für angenommene Anfragen ohne Behandlung besteht im laufenden Betrieb noch keine automatische Löschfrist (legal-de 25.12.2026) |

## Verarbeitung 8 — Mitarbeiter-Planung (im Auftrag, 01.11.2026)

| Feld | Inhalt |
|---|---|
| Zweck | Dienst- und Standortplanung, Urlaubsübersicht und Resturlaub im Praxisteam (Physio-Pilot M4/M5) |
| Betroffene | Mitarbeiter der Praxis |
| Daten | Beschäftigungsumfang, Wochenstunden, Urlaubsanspruch (`mitarbeiter_anstellung`), Abwesenheiten inkl. Krankheitstage ohne Diagnose (`time_offs`), ggf. kurzfristige Ausfallmeldungen (`type = 'abwesend'`, `gemeldet_von`/`gemeldet_am`, ohne Grund/Freitext; Minimalprotokoll in `data_access_log` ohne IP/UA/Name), Einsatzplan je Standort (`employee_standort_plan`), Austrittsdatum |
| Rechtsgrundlage (Praxis) | Art. 6 Abs. 1 lit. b DSGVO, § 26 BDSG; Krankheitstage Art. 9 Abs. 2 lit. b DSGVO i. V. m. § 26 Abs. 3 BDSG |
| Rolle Praxura | Auftragsverarbeiter (SaaS); in der Box keine Rolle |
| Zugriff | Inhaber alles; Mitarbeiter nur eigene Anstellung/Planzeilen (RLS); Kollegen sehen keine Vertragsdaten; kurzfristige Ausfallmeldungen erst nach RLS-Schließung und nur per ausdrücklicher Einzelfreigabe je Standort (Auskunft nach Art. 15 für Melder und Betroffene) |
| Löschung | Einsatzplan beim Entfernen des Mitarbeiters automatisch. `time_offs.gemeldet_von`: bei Inhaber-Prüfung, spätestens nach 12 Monaten (`fristen.js`); `data_access_log`: nach 12 Monaten automatisch. Anstellung + Abwesenheiten: empfohlen 31.12. des dritten Kalenderjahres nach dem Austrittsjahr (§§ 195, 199 BGB, Urlaubsabgeltung § 7 Abs. 4 BUrlG; legal-de 01.11.2026), Löschung durch den Inhaber in „Ehemalige Mitarbeiter"; Kontolöschung über `loeschen.js` |
| Hinweis | Praxura ist kein Lohn- oder Arbeitszeiterfassungssystem; gesetzliche Aufbewahrung erfolgt in der Lohnbuchhaltung der Praxis. Kurzfristige Ausfallmeldungen ersetzen keine Krankmeldung; bei Praxen mit Betriebsrat ggf. § 87 Abs. 1 Nr. 6 BetrVG vor Aktivierung beachten. |

## Verarbeitung 9 — E-Mail-Versand aus der Praxis (im Auftrag, 0118–0121, 0163)

| Feld | Inhalt |
|---|---|
| Zweck | Rechnungen, Terminerinnerungen, Sondertag-Hinweise und Antworten auf Terminanfragen per E-Mail an Patient*innen |
| Betroffene | Patient*innen |
| Daten | E-Mail-Adresse, Name, Termin-/Rechnungsangaben, Nachrichtentext; Versandprotokoll `mail_versandprotokoll` (Empfänger, Betreff, Zeitpunkt, Prüfwert HMAC) |
| Rechtsgrundlage (Praxis) | Art. 6 Abs. 1 lit. b DSGVO; Terminerinnerung und Sondertag-Mails nur mit Einwilligung (Art. 6 Abs. 1 lit. a, Einwilligungstext v6) und Praxis-Schalter |
| Rolle Praxura | Auftragsverarbeiter (SaaS); in der Box keine Rolle |
| Übermittlungsweg | SMTP-Postfach der Praxis (Zugangsdaten der Praxis) bzw. Gmail-Verbindung der Praxis (opt-in); Systemmails über das Praxura-Mailhosting (siehe Sub-Prozessoren, ⚠️ AVV/Drittland offen) |
| Löschung | Versandprotokoll nach 30 Tagen (`api-backend/dsgvo/fristen.js`); Inhalte nur im Postfach der Praxis |

## Verarbeitung 10 — KI-Entwurfshilfe für Antworten (im Auftrag)

| Feld | Inhalt |
|---|---|
| Zweck | Textentwurf für Antworten auf Terminanfragen und Nachrücker-Vorschläge; die Praxis prüft und versendet selbst |
| Betroffene | Patient*innen, Anfragende |
| Daten | Stichwort der Praxis, freie Terminvorschläge; Namen werden vor dem Aufruf maskiert (`api-backend/ai/ki-gateway.js`), Restnamen blockieren den Aufruf |
| Rechtsgrundlage (Praxis) | Art. 6 Abs. 1 lit. b, Art. 9 Abs. 2 lit. h DSGVO soweit Gesundheitsbezug |
| Rolle Praxura | Auftragsverarbeiter (SaaS); Box: standardmäßig aus (`AI_MODE=aus`) |
| Empfänger | Microsoft Azure OpenAI, EU-Region (siehe Sub-Prozessoren). Verwirft die Ausgabeprüfung eine Antwort, wird der freigegebene maskierte Text unverändert erneut an denselben Empfänger übermittelt; die Inhaber-Freigabe wird davor erneut geprüft |
| Kennzeichnung | „KI-Entwurf — bitte vor Versand prüfen“ fest am Entwurf (KI-VO Art. 50) |
| Protokoll | `ai_audit_log` (Nutzer-ID, Aufgabe, Modell, Tokens, Status, Hash der Anfrage) — keine Prompt-Inhalte |

### Entwurfsergänzung (Stand 13.12.2026 — vor Scharfschaltung `AI_MAIL_READY=1`, Teil B)

| Feld | Inhalt (Entwurf — noch nicht scharfgeschaltet, `AI_MAIL_READY=0`) |
|---|---|
| Erweiterung Mail-KI (`mail-assist`) | Organisatorische Textunterstützung (`schreiben`, `verbessern`, `kuerzen`, `zusammenfassen`) in Compose-Dialog, Anfrage-Nachricht und Ablehnungs-/Angebotsbegründung; keine Kontakte/Empfänger im Payload; MDR-Grenze (keine Diagnosen/Therapieempfehlungen); automatische Maskierung (inkl. `patients`-Wörterbuch, ICD-10, GKV/PKV) + verpflichtende Vorschau (`409 KI_VORSCHAU_ERFORDERLICH`) mit manueller Nachschwärzung vor jeder Übertragung; Ergebnis-Banner „KI-Entwurf — bitte vor dem Versand prüfen.“ |
| Ausdrückliche Ausnahme: Sprachdiktat (`transkribieren`) | Sprachdiktat überträgt Audio ohne vorherige Text-Vorschau und ohne Textmaskierung direkt an Microsoft Azure (EU, Schweden) hinter den K4-Freigaben (`AI_MODE`, `AI_ACTIVATION_READY`, `AI_MAIL_READY`, Inhaber-Opt-in `2026-12-13-v2`, Aufgabengruppe `diktat`). Permanenter Hinweis (nicht über `localStorage` unterdrückbar): keine Patientennamen, Diagnosen oder sensiblen Personendaten diktieren; keine Speicherung der Audiodatei bei Praxura. |
| Alternative nur auf der Box: lokales Sprachdiktat (24.12.2026, optional, Standard aus) | Ist `DIKTAT_LOKAL=1` gesetzt, wandelt ein eigener Dienst auf dem Server der Praxis Sprache in Text um. **Kein Empfänger, kein Auftragsverarbeiter, keine Übermittlung an Praxura oder Microsoft;** fällt der Dienst aus, gibt es kein Diktat (kein Ausweichen auf Azure). Ton nur im Arbeitsspeicher für die Dauer der Umwandlung, keine Speicherung, kein Inhalt in Protokollen. Rechtsgrundlage der Praxis: Art. 6 Abs. 1 lit. b, Art. 9 Abs. 2 lit. h DSGVO. Protokoll: `ai_audit_log` (Nutzer-ID, Aufgabe, Modell `lokal`, Dauer, Status). |
| Behandlungsnotizen sprachlich überarbeiten (`notiz-korrektur`, seit 27.12.2026, **für echte Patient*innen gesperrt**) | Heute nur Testkonten und eine befristete Testbox des Betreibers, jeweils nur mit erfundenen Patient*innen, also keine Verarbeitung im Auftrag einer Praxis; Eintrag für den Fall einer Freigabe. Zweck: Rechtschreibung, Zeichensetzung, Grammatik und Satzbau, keine Deutung oder Therapieempfehlung. Daten: Notiztext mit Gesundheitsangaben; Namen, Kontaktdaten, ICD-Codes und Kasse werden, soweit erkannt, maskiert, Diagnosen und Beschwerden in Worten bleiben lesbar. Pflichtvorschau mit manueller Schwärzung, automatische Inhaltsprüfung der Antwort, Übernahme und Speichern nur durch die Praxis. Rechtsgrundlage der Praxis: Art. 6 Abs. 1 lit. b, Art. 9 Abs. 2 lit. h, Abs. 3 DSGVO. Empfänger und Protokoll wie oben. Sperre: Server-Liste `AI_NOTIZ_MANDANTEN`, leer = zu; daneben ist bis 31.01.2027 genau eine Testbox des Betreibers über ihre feste Adresse frei (Nachtrag 30.12.2026 in `LEGAL_DECISIONS.md`). Vor dem ersten Lauf bestätigt die Person am Knopf, dass nur erfundene Patient*innen erfasst sind. Seit 31.12.2026 kann dieselbe Aufgabe ein Diktat kürzen und Abschnitten zuordnen (nur Weglassen); für die Schwärzung liest der Server dabei Name, Anschrift, Telefon, E-Mail, Geburtsdatum und Versichertennummer der ausgewählten Person, übermittelt sie aber nicht. Risiken R25/R26 und Freigabebedingungen in `DSFA.md`. |
| Status | Technisch im Worktree umgesetzt (`AI_MAIL_READY=0` Default); Freigabe und Übernahme in produktive AVV/Kundenunterlagen (`dpa.html`) erst nach separater Prüfung und Freischaltung. |

## Verarbeitung 11 — Anamnese und Unterschrift am Tablet (im Auftrag)

| Feld | Inhalt |
|---|---|
| Zweck | Anamnesebogen und Einwilligungen digital erfassen, auch durch Patient*innen am Praxistablet (Kiosk-Modus) |
| Daten | Gesundheitsangaben, Unterschrift (Bild), Zeitpunkt. **Ergänzung 30.12.2026 (Ergotherapie):** Angaben zu Kindern und ihrem Umfeld (Familie, Kita, Schule), Notizen zu Gesprächen mit dem Umfeld; damit auch Angaben über Dritte |
| Rechtsgrundlage (Praxis) | Art. 9 Abs. 2 lit. h DSGVO, § 630f BGB |
| Rolle Praxura | Auftragsverarbeiter (SaaS); in der Box keine Rolle |
| Löschung | Behandlungsdokumentation, 10 Jahre (§ 630f Abs. 3 BGB), Sperre über `aufbewahrung_sperre` |
| TOM | Kiosk-PIN als Irrtumssperre (TOM 1.6); DSFA R13 |

## Verarbeitung 12 — Patientendokumente und Fotos (im Auftrag)

| Feld | Inhalt |
|---|---|
| Zweck | Ablage von Dokumenten und Fotos zur Behandlung (Kamera, Upload), z. B. Befunde, Arztbriefe, Fußfotos |
| Daten | Dateien mit Gesundheitsbezug, Metadaten (Patient, Zeitpunkt, Ersteller) |
| Rechtsgrundlage (Praxis) | Art. 9 Abs. 2 lit. h DSGVO, § 630f BGB |
| Rolle Praxura | Auftragsverarbeiter (SaaS, Supabase Storage); Box: lokale Ablage, keine Rolle |
| Löschung | 10 Jahre (§ 630f Abs. 3 BGB) |

## Verarbeitung 13 — Fahrtenbuch und Anwesenheit mit Standortabgleich (im Auftrag)

| Feld | Inhalt |
|---|---|
| Zweck | Fahrtenbuch für Hausbesuche (§ 147 AO), Kommen/Gehen der Mitarbeitenden, optionaler Standortabgleich beim Check-in |
| Betroffene | Mitarbeitende der Praxis; bei Hausbesuchen mittelbar Patient*innen (Zieladresse) |
| Rechtsgrundlage (Praxis) | Art. 6 Abs. 1 lit. b, c DSGVO, § 26 BDSG, § 147 AO |
| Rolle Praxura | Auftragsverarbeiter (SaaS); in der Box keine Rolle |
| Hinweis | Textvorschläge für das Praxis-VVT unten („Anwesenheitserfassung mit Standortabgleich“, „Hausbesuchsroute“); Transparenz gegenüber Mitarbeitenden, ggf. § 87 Abs. 1 Nr. 6 BetrVG |
| Löschung | Fahrtenbuch nach § 147 AO; Anwesenheit nach den Fristen der Praxis |

## Verarbeitung 14 — Support-Tickets und Plan-Anfragen (Verantwortlicher)

| Feld | Inhalt |
|---|---|
| Zweck | Support-Anfragen und Anfragen zur Erweiterung des Pakets („Plan erweitern anfragen“) bearbeiten |
| Rolle Praxura | **Verantwortlicher** (Kommunikation mit Geschäftskunden) |
| Betroffene | Praxisinhaber*innen und Mitarbeitende, die ein Ticket anlegen |
| Daten | Name/E-Mail des Kontos, Praxis-ID, Betreff, Text, technische Angaben (App-Version, Ansicht, Browser). **Keine Patientendaten** — Hinweis im Dialog und in `api-backend/routes/support.js`; eine technische Sperre gegen Patientendaten im Freitext gibt es nicht (offen, Audit B-06) |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b DSGVO (Praxis als Vertragspartei); für Anfragen von Mitarbeitenden der Praxis Art. 6 Abs. 1 lit. f DSGVO (legal-de 08.12.2026) |
| Weg | SaaS: Backend schreibt in ein separates Supabase-Projekt (Ops); Box: signiertes Relay an Praxura, ohne Verbindung Mail-Rückfall |
| Empfänger | Praxura-Team (Rollen founder/tech/support/sales im Ops-Cockpit) |
| Löschung | ⚠️ Frist noch festzulegen (Audit B-09); Auskunft und Löschung nach Art. 15/17 schließen Tickets ein (manuell, siehe `DATENPANNEN_RUNBOOK.md`) |

## Verarbeitung 15 — Kundenbereich (Verantwortlicher)

| Feld | Inhalt |
|---|---|
| Zweck | Selbstbedienung für Geschäftskunden: Vertrag, Rechnungen, Dokumente, Support, Kündigung; Missbrauchsschutz |
| Betroffene | Praxisinhaber*innen, benannte Ansprechpersonen; Interessenten mit kostenlosem Konto (gebaut 25.12.2026, noch ausgeschaltet: `ops/SETUP.md`, „Kostenloses Konto einschalten“) |
| Daten | Wie Datenschutzerklärung „Kundenbereich“. Kostenloses Konto: Name, Praxisname, E-Mail, Passwort-Hash, freiwillig Fachbereich, Personenzahl, bisheriges Programm, Telefon; Stand der angenommenen Nutzungsbedingungen. Keine Patientendaten, keine vollständige IBAN, keine IP im Aktionsprotokoll |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, c (§ 147 AO, § 14b UStG), f DSGVO |
| Empfänger | Supabase (Ops-Projekt, eu-west-3), Hetzner (DE + FI), GoDaddy (Mail). Intern Rollen founder/sales, Tickets auch tech/support |
| Drittland | Speicherung EU; Zugriff aus Singapur/USA möglich, SCC (GoDaddy zusätzlich DPF, Nachweis offen) |
| Löschung | Sitzungen +7 Tage · Einmal-Links +30 Tage · Protokoll 12 Monate (täglicher Job `ops-kundenbereich-aufraeumen`) · Zugang spätestens 6 Monate nach Vertragsende · Kostenloses Konto: unbestätigt 7 Tage, ungenutzt 12 Monate nach letzter Anmeldung (Job `ops-konten-aufraeumen`) · Rechnungen 8 Jahre · Verträge, Mandate, Kündigungen 6 Jahre · Tickets 3 Jahre |
| TOM | scrypt, HttpOnly/Secure/SameSite=Strict, Einmal-Token (nur Hash), Kontosperre, Kundenfilter aus der Sitzung, RLS ohne Browserzugriff, privater Speicher, Patientendaten-Sperre im Freitext |
| DSFA | Nicht erforderlich: keine besonderen Kategorien, keine systematische Bewertung |

## Verarbeitung 15a — Interessenten (Verantwortlicher)

| Feld | Inhalt |
|---|---|
| Zweck | Anfragen über Formulare und Terminbuchung auf praxura.de beantworten, Anschlussfragen, Vertragsanbahnung, Auswertung der Werbewege in Summe |
| Betroffene | Personen, die über praxura.de schreiben, sich vormerken oder einen Termin buchen |
| Daten | Name, Praxis, E-Mail, Fachbereich, Nachricht, Formular, Kampagnenkennung des Links (aus dem HTTP-Referer), freiwillig „Wie aufmerksam geworden“. Texte mit erkennbaren Gesundheitsangaben werden nicht gespeichert, sie bleiben im Postfach. Kein Zugriff auf das Endgerät (§ 25 TDDDG) |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, sonst lit. f DSGVO; Widerspruch gegen die Auswertung jederzeit |
| Empfänger | Supabase (Ops-Projekt, eu-west-3), Hetzner (DE + FI), Vercel, GoDaddy (Mail). Intern alle Cockpit-Rollen |
| Drittland | Wie Verarbeitung 15 |
| Löschung | 24 Monate nach letztem Kontakt ohne Vertrag (täglicher Job `ops-interessenten-aufraeumen`). ⚠️ Offen: `demo_bookings` in der Produkt-Datenbank hat noch keine Frist |
| TOM | Rechenaufgabe statt Captcha, Mengengrenzen in der Datenbank, das Formular ändert nie einen bestehenden Kontakt, RLS |
| DSFA | Nicht erforderlich |

## Verarbeitung 16 — Geschäftliche E-Mails und Büroaufgaben mit KI-Unterstützung (Verantwortlicher)

| Feld | Inhalt |
|---|---|
| Zweck | Zuordnung und Antwortentwürfe zu E-Mails und Support-Anfragen, Wiedervorlage, Eingangsrechnungen; Terminvorschläge, Gesprächsvorbereitung; Rechnungsangaben, Zahlungs- und Unterlagenerinnerung (fester Text, ohne KI); interne Kundenübersicht (ohne Scoring); Qualitätssicherung (max. 5 Textpaare/Woche) |
| Betroffene | Interessenten, Kunden und deren Beschäftigte, Partner, Lieferanten, Bewerber; für das Bedienprotokoll Personen mit der Rolle founder |
| Daten | Name, Adresse, Praxis, Nachrichtentext; Buchungsangaben, Gesprächsnotizen, Bearbeitungsstand, Vertrags-, Rechnungs- und Zahlungsstatus, versendete Endfassung ohne Zitat; Rechnungsdaten von Lieferanten. Patientendaten: nicht vorgesehen, Filter vor KI, manuelle Prüfung, Löschung spätestens nach 7 Tagen |
| Steuerung im Ops-Cockpit | Vorgangsnummer, Art, Stand, Frist, Zeitpunkte, Postfach-Link; Kontaktadresse, Kundenzuordnung, gefilterte Zusammenfassung (max. 200 Zeichen), Betreff und Text eigener Entwürfe und Endfassungen, Warnhinweise, interne Berichte. Kein Text eingehender E-Mails. Bei Quarantäne, Bewerbungen und gesperrten Arten (Kündigung, Erstattung, Streitfall, Vertrag, Datenschutz, Recht, Behörde) nur Nummer, Art, Stand, Frist, Zeitpunkte, Postfach-Link. Lesezugriff nur Rolle founder. Bedienprotokoll: wer hat wann welchen Knopf gedrückt |
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b, f DSGVO; Rechnungen lit. c |
| Empfänger | Microsoft Ireland (Azure OpenAI), Hetzner, Supabase (Ops-Projekt), GoDaddy (Postfach), Telegram (nur Vorgangsnummer, Art, Stand, Frist, feste Hinweise und Link in das eigene Postfach); Steuerberatung (eigener Verantwortlicher), sobald beauftragt |
| Drittland | Microsoft, Supabase und GoDaddy wie Datenschutzerklärung Abschnitt 6; Telegram erhält keine Angaben zu Absendern |
| Löschung | Texte 30, höchstens 90 Tage · Endfassung 30 Tage ab Versand · Protokolle und Bedienprotokoll 90 Tage · Ops-Cockpit: Texte 30 Tage ab Versand, nicht versendete 30, höchstens 90 Tage ab Erstellung; Vorgang 90 Tage nach Abschluss, offene werden spätestens 90 Tage nach Eingang abgeschlossen; Berichte 90 Tage · Nachweise Jahresende + 3 Jahre · Gesprächsnotizen Jahresende + 3 Jahre nach letztem Kontakt · Rechnungen 8 Jahre |
| TOM | Eigener Container ohne offenen Port, Zugriff auf ein Postfach ohne Senderecht, Freigabe jeder Antwort durch einen Menschen, getrennte Datenbankrolle nur mit Funktionsrechten, Filter vor Speicherung und vor KI, Platzhalter für Namen und Kontaktdaten, bei unklarer Zitatgrenze keine Speicherung, verschlüsselte Sicherung, Abschalttaste (Telegram und Cockpit, nur Rolle founder) |

## Auftragsverarbeiter / Sub-Prozessoren

| Anbieter | Zweck | Sitz / Region | AVV vorhanden | Drittland |
|---|---|---|---|---|
| Supabase Inc. | Datenbank, Auth, Storage | EU (Irland, eu-west-1) | ✅ | Speicherung EU; Zugriff außerhalb der EU möglich (SCC) |
| Supabase Inc. (Ops-Projekt, Praxura Verantwortlicher) | Support-Tickets, Plan-Anfragen, Kundenverwaltung, Kundenbereich (Verarbeitung 14, 15) | EU (Paris, eu-west-3) | ✅ | Speicherung EU; Zugriff außerhalb der EU möglich (SCC) |
| Microsoft Azure | OCR, KI-Strukturierung Verordnungen (derzeit abgeschaltet) | EU (Ressource Germany West Central, Data Zone EU) | ✅ (EU-Region, Unterauftragsverarbeiter gemäß AVV) | planmäßig nein; Zugriff der US-Mutter im Einzelfall (DPF/SCC) |
| Hetzner Online GmbH | VPS für Calendar-API & n8n; Webserver praxura.de | DE + FI (Helsinki, Website) — ISO 27001 | ✅ | nein |
| Vercel Inc. | App-Oberfläche und Formularfunktionen | EU + DPF-zertifiziert | ✅ | (USA via DPF) |
| Stripe Payments Europe | Zahlungsabwicklung | EU (Irland) | ✅ | (USA via SCC + DPF) |
| GoDaddy (Mailhosting `praxura.de`) | Transaktions-E-Mails über SMTP (nodemailer) sowie Supabase-Auth-Mails | ⚠️ **offen** | ⚠️ **offen** | ⚠️ **zu prüfen** |
| Google LLC | OAuth + Calendar (nur opt-in) | DPF-zertifiziert | (Google Workspace DPA) | (USA via DPF) |
| Functional Software Inc. (Sentry) | Fehlerüberwachung App und Buchungsseite, Daten vor dem Versand bereinigt | ⚠️ Region prüfen | ⚠️ Nachweis ablegen | (USA, Grundlage prüfen) |
| Microsoft Azure OpenAI | KI-Entwurfshilfe (Verarbeitung 10), Website-Chatbot | EU: Text Ressource Germany West Central, Data Zone EU; Diktat Sweden Central; Chatbot EU (bestätigt 30.12.2026) | ✅ (wie OCR) | planmäßig nein; Zugriff der US-Mutter über DPF/SCC (DSE 12/2026) |
| TeamViewer Germany GmbH | Verbindungsaufbau Bildschirmfreigabe — **nur** Verarbeitung 7 (Datenübernahme-Paket), nur Verbindungsdaten, Inhalte E2E | DE (Göppingen); Vermittlungsserver nicht auf EU festgelegt | ⚠️ mit Lizenzkauf (DPA Stand 02.02.2026, gilt mit Nutzung) | nur nach Art. 44 ff. (DPA Ziff. 2.13, 3.3) |

> **Korrektur 14.08.2026:** In diesem Verzeichnis stand bis dahin „Resend (geplant) — Transaktions-E-Mails". **Resend wird nicht eingesetzt und ist nicht vorgesehen.** Der Versand läuft über `nodemailer` gegen den SMTP-Server des Mailhostings (`SMTP_HOST`/`SMTP_USER`, siehe `api/contact.js`); belegt in `ONPREM_MIGRATION_PLAYBOOK.md` und `ON_PREMISE_ANALYSE.md`. Ein Verzeichnis, das einen nicht existierenden Auftragsverarbeiter nennt und den tatsächlichen verschweigt, ist nach Art. 30 unvollständig — deshalb korrigiert.
>
> **Offener Punkt:** Für das Mailhosting liegen AVV-Status, Sitz der vertragspartnerischen Gesellschaft und Drittlandbewertung noch nicht geprüft vor. Das ist vor Go-Live zu klären und im AVV (DPA.html) nachzuführen.

### Nicht-Auftragsverarbeiter: entfallene CDN-Abrufe (14.08.2026)

`esm.sh` und `cdn.jsdelivr.net` lieferten bis 14.08.2026 **Programmbibliotheken** an den Browser der Praxis (kein Zugriff auf Patientendaten, aber Übermittlung der IP-Adresse und potenzieller Codeausführungskontext). Sie waren **nie** als Auftragsverarbeiter geführt.

Die richtige Antwort war nicht, sie nachzutragen, sondern die Abrufe **abzustellen**: Die Bibliotheken werden seit 14.08.2026 von der eigenen Domain ausgeliefert, die Content-Security-Policy sperrt beide Hosts. Damit entfällt der Übermittlungsvorgang; ein AVV bzw. Garantien nach Art. 44 ff. werden für sie gegenstandslos. Einzelheiten: TOM.md § 2.3, DSFA.md R14/R15.

Verbleibende externe Abrufe im Anwendungskontext — Sentry-Loader, Cropper.js (cdnjs), Google Fonts — sind als Aufgaben erfasst; Stripe (`js.stripe.com`) bleibt aus PCI-DSS-Gründen bewusst extern.

Alle Sub-Prozessoren sind im AVV (DPA.html) aufgeführt; Änderungen werden 30 Tage vor Inkrafttreten kommuniziert.

### Textvorschlag (legal-de 30.09.2026) — Anwesenheitserfassung mit Standortabgleich

> **Status: Vorschlag, noch nicht übernommen.** Wirksam erst, wenn die Funktion im Browser
> freigeschaltet ist (`Permissions-Policy` für `/dashboard.html`/`/attendance.html`,
> Sicherheitsregister A-19, Kemals Freigabe offen). Technik seit 30.09.2026 bereit
> (Migration 0047, `api-backend/lib/gps-checkin.js`).
>
> **Stand 10.12.2026: gegenstandslos.** Der GPS-Check-in wurde am 20.11.2026 abgelöst (`55fccc22`).
> Der Server setzt `check_in_valid` seitdem immer `null`, die App fragt keinen Standort mehr ab.
> `gps-checkin.js` und `module/praxis-standort.js` wurden am 10.12.2026 gelöscht.

„Anwesenheitserfassung: Standortabgleich zum Zeitpunkt des Check-ins; gespeichert wird
ausschließlich das Ergebnis (innerhalb/außerhalb 150 m), keine Koordinaten. Funktion
standardmäßig deaktiviert, Aktivierung durch den Auftraggeber."

Ergänzend für die Verarbeitungsbeschreibung: ohne Standort (Funktion aus, Einwilligung im
Gerät verweigert, keine Praxiskoordinate) wird der Check-in trotzdem erfasst und als
„nicht geprüft" gekennzeichnet — die Zeiterfassung hängt nicht am Standort.

### Interner Ergänzungsbedarf für das Praxis-VVT — Hausbesuchsroute (18.10.2026)

**Status: technische Bestandsaufnahme für die Kundenbox.** Die Praxis entscheidet
über den Einsatz des Kartenanbieters. Dieser Abschnitt ist keine zusätzliche
Verarbeitungstätigkeit von InfinityMade als Verantwortlichem und ergänzt nicht
die Hersteller-Subprozessorenliste. Er ist kein fertiger Datenschutzhinweis.

Bei „Route öffnen“ öffnet erst der Klick des Praxisnutzers eine externe Google-Maps-Seite.
Die Zieladresse wird dabei als URL-Parameter übertragen. Das Modul ergänzt weder
Patientenname noch Diagnose oder Startpunkt. Vor dem Klick stellt dieses Modul keine
Verbindung zu Google Maps her. Kilometer werden weiterhin manuell im Fahrtenbuch erfasst.

Technische Nachweise: `module/hausbesuch-route.js`, `routeLink()` und Klick-Handler;
bestehende Produktentscheidung K-19(c), KHS §5 ORG. Der frühere Codekommentar
„Die Adresse verlässt die Box nicht“ wurde berichtigt; das Laufzeitverhalten blieb gleich.

Vor Nutzung mit echten Patientenadressen bleibt durch die Praxis mit ihrer
Datenschutzberatung zu klären: Rechtsgrundlage und Gesundheitsbezug, Empfänger und
Drittlandbezug, Information der Betroffenen und Anpassung des Praxis-VVT.
Die technische Dokumentation schließt diese Prüfung nicht ab.

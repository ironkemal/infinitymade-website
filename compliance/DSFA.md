# Datenschutz-Folgenabschätzung (DSFA)

**Art. 35 DSGVO**

Eine DSFA ist erforderlich, weil InfinityMade besondere Kategorien personenbezogener Daten (Art. 9 DSGVO — Gesundheitsdaten) in **umfangreicher Weise** und in **automatisierter Form** verarbeitet (Bundesweiter Praxis-SaaS, KI-gestützte OCR, Mandantenisolation).

| | |
|---|---|
| Verantwortlicher | InfinityMade |
| Stand | 2026-12-30, Version 1.7 (Regionsangaben der Text-KI berichtigt); davor 2026-12-30, Version 1.6 (R27: Angaben über Kinder und Bezugspersonen in der Ergotherapie); davor 2026-12-30, Version 1.5 (R25–R26: befristete Testbox-Ausnahme nachgetragen); davor 2026-12-28, Version 1.4 (Addendum R25–R26, KI-Überarbeitung von Behandlungsnotizen); davor 2026-12-08, Version 1.3 (Addendum R18–R22 nach DSGVO-Gesamtaudit, `legal-reviews/2026-12-08-dsgvo-gesamt.md`) |
| Bezug | VVT.md Verarbeitung 2 + 3 + 5 |

---

## 1. Beschreibung der Verarbeitung

Eine SaaS-Plattform für Praxen (Physiotherapie, Heilmittelerbringer) zur:
- Online-Terminbuchung durch Patient*innen
- Verwaltung der Patient*innen-Stammdaten und Verordnungen
- OCR-Erkennung handschriftlich/digital ausgestellter Verordnungen
- Erstellung der § 302 SGB V Abrechnungsdateien (EDIFACT) für DMRZ
- Ablage einer Bildkopie der Verordnung in der Patientenakte (seit 25.12.2026): Lesen lokal im Browser ohne KI-Dienst, Upload erst nach Bestätigung, vorher abwählbar, nur die gelesene Seite. Kein neuer Speicherort (`patient-documents`), Zugriff über den Mandanten; die Papierverordnung bleibt maßgeblich
- Sprachliche KI-Überarbeitung von Behandlungsnotizen (`notiz-korrektur`, seit 27.12.2026, **für echte Patient*innen gesperrt**, nur Testkonten und eine befristete Testbox des Betreibers mit erfundenen Patient*innen): korrigiert auf Knopfdruck Rechtschreibung, Zeichensetzung, Grammatik und Satzbau, keine Deutung, Diagnose oder Therapieempfehlung. Der maskierte Text geht an Microsoft Azure OpenAI (Ressource Germany West Central, Data Zone: Verarbeitung in Deutschland oder einem anderen EU-Staat); Diagnosen und Beschwerden in Worten bleiben lesbar. Risiken R25 und R26

**Datenarten:** Name, Geburtsdatum, Adresse, Kontaktdaten, **KVNR**, **Versichertenstatus**, **ICD-10-Diagnose**, **Diagnosetext**, Heilmittel-Positionen, Behandlungssitzungen, ggf. Notizen aus Therapieberichten. Seit 30.12.2026 in der Ergotherapie auch Bezugspersonen (Name, Beziehung, Kontakt), Notizen zu Gesprächen mit Familie, Kita, Schule oder Heim, Diagnostik- und Analysetermine sowie Schienen.

**Umfang:** Pro Praxis ~50–500 Patient*innen, geplant 100–1.000 Praxen.

**Technologien:** PostgreSQL + RLS, Node.js Backend, Microsoft Azure OpenAI: Text und OCR (OCR abgeschaltet) über die Ressource Germany West Central, Data Zone EU; Sprachdiktat über Sweden Central.

---

## 2. Notwendigkeit und Verhältnismäßigkeit

| Prüfpunkt | Bewertung |
|---|---|
| Rechtsgrundlage | Art. 6 Abs. 1 lit. b + Art. 9 Abs. 2 lit. h DSGVO; § 22 BDSG |
| Zweckbindung | Erfüllt — Verarbeitung ausschließlich zur Patient*innenversorgung & gesetzlicher Abrechnung |
| Datenminimierung | Erfüllt — Booking-Page sammelt minimal; OCR sendet nur strukturierten Inhalt, keine Klartextnamen mehr nach PII-Masking |
| Speicherbegrenzung | Erfüllt — 10-Jahres-Aufbewahrung Heilberufe; alles andere ≤ 24 Monate |
| Transparenz | Erfüllt — Datenschutzerklärung, AVV, VVT öffentlich/auf Anfrage |

---

## 3. Risikoanalyse

### Risikomatrix

| ID | Risiko | Eintrittsw. (1-5) | Schaden (1-5) | Score | Status |
|----|--------|-----|-----|----|----|
| R1 | RLS-Bypass — Praxis A sieht Daten Praxis B | 2 | 5 | 10 | **mitigiert** |
| R2 | Service-Role-Key kompromittiert | 2 | 5 | 10 | mitigiert |
| R3 | OCR-Daten an externe KI mit Re-Identifizierungs-Risiko | 3 | 4 | 12 | **teilweise mitigiert (PII-Masking; Verarbeitung in der EU, Ressource Germany West Central mit Data Zone EU, Unterauftragsverarbeiter gemäß AVV)** |
| R4 | Account-Übernahme Praxisinhaber (kein MFA) | 4 | 4 | 16 | **offen — MFA nicht umgesetzt und rechtlich nicht vorgeschrieben (K-12, 02.10.2026); Ausgleich: Rate Limiting auf Login, Mindestlänge Passwort; Neubewertung vor ersten realen Patientendaten im SaaS** |
| R5 | Doppelbuchung führt zu falschem Abrechnungsdatum | 1 | 2 | 2 | mitigiert (EXCLUDE GIST Constraint) |
| R6 | Backup-Verlust / Wiederherstellbarkeit nicht getestet | 2 | 4 | 8 | **offen → P1 (Drill vor Go-Live)** |
| R7 | Datenpanne ohne 72h-Meldung | 3 | 5 | 15 | **offen → P0 (Runbook)** |
| R8 | DMRZ-Datei mit fehlerhaften Patient-Daten → Rückläufer | 3 | 2 | 6 | mitigiert (Preflight-Validator) |
| R9 | KVNR im Server-Log durch ungeschickte Fehlermeldung | 2 | 4 | 8 | **offen → P1 (Log-Filter)** |
| R10 | Drittländer-Übermittlung über Sub-Prozessor | 2 | 3 | 6 | mitigiert (Azure EU, Stripe SCC) |
| R11 | Mitarbeiter-Konto behält Zugriff nach Kündigung | 2 | 3 | 6 | mitigiert (Owner-Deaktivierungsflow) |
| R12 | Klartext-Diagnose in DB-Spalte → Datenbankleck enthüllt Gesundheitsdaten | 3 | 5 | 15 | **offen → P1 (Column-Encryption pgcrypto)** |
| R13 | Unterschriftenerfassung auf einem an Patient*innen übergebenen Gerät — Einblick in andere Patientendaten über den Kiosk-Modus hinweg | 2 | 4 | 8 | **teilmitigiert → siehe Maßnahmen R13** |
| R14 | Fremdes CDN liefert Programmcode in den Anwendungskontext → bei Kompromittierung beliebiger Code im Browser der Praxis mit Zugriff auf die gesamte Sitzung (Lieferkette) | 2 | 5 | 10 | **mitigiert (14.08.2026) → Restpunkte siehe Maßnahmen R14** |
| R15 | Ausfall eines fremden CDN macht die Anwendung startunfähig (Verfügbarkeit) | 3 | 3 | 9 | **mitigiert (14.08.2026)** |
| R16 | Angestellte lesen Verordnungen und Behandlungsdokumentation aller Patient*innen ihrer Praxis, nicht nur der selbst behandelten | 2 | 3 | 6 | **bewertet und akzeptiert (03.09.2026)** — siehe unten |
| R17 | Direktzugriffe des Dashboards auf die Datenbank erscheinen in keinem Zugriffsprotokoll | 2 | 3 | 6 | **offen** — Umfang in TOM.md §1.3 richtiggestellt, lückenlose Protokollierung erfasst |
| R18 | Behandlungsdokumentation (Patientennotiz, Fußbefund) lässt sich überschreiben oder endgültig löschen, auch über das Löschen der Patientenakte — Verstoß gegen § 630f BGB, Beweisverlust (§ 630h Abs. 3 BGB) | 3 | 4 | 12 | **offen → Audit B-01/B-02, Migration 0165 (Historie der Notiz, Löschsperre für Client-Rollen)** |
| R19 | KI-Entwurfshilfe: Patientenbezug gelangt zum KI-Dienst oder ein fehlerhafter Entwurf wird ungeprüft versendet | 2 | 3 | 6 | teilweise mitigiert (Namensmaskierung im Gateway, EU-Region, Kennzeichnung „KI-Entwurf — bitte vor Versand prüfen“ fest am Text, Versand nur durch die Praxis); **Entwurf 13.12.2026 (Teil B, `AI_MAIL_READY=0`):** verschärft durch serverseitige Pflichtvorschau vor Jeton/Transport mit bis zu 30 manuellen Nachschwärzungen, `patients`-Wörterbuch, ICD-10-/Kassen-Maskierung, MDR-Grenze & Output-URL-/Kontaktprüfung |
| R20 | E-Mail mit Gesundheitsbezug an falsche Adresse oder über Mailhosting im Drittland | 3 | 3 | 9 | teilweise mitigiert (Einwilligung für Erinnerungen, Versand über das Postfach der Praxis, Versandprotokoll 30 Tage); **offen:** AVV/Drittland des Praxura-Mailhostings |
| R21 | Standortabgleich beim Check-in und Fahrtenbuch werden als Verhaltenskontrolle der Mitarbeitenden empfunden oder genutzt | 2 | 3 | 6 | teilweise mitigiert (Standortabgleich nur beim Check-in; Transparenztext legal-de 30.09.2026; § 87 Abs. 1 Nr. 6 BetrVG Hinweis); **offen:** Umfang der Ortung im Fahrtenbuch dokumentieren |
| R22 | Online-Termin mit Google Meet überträgt Patientenbezug an Google (Drittland) | 2 | 4 | 8 | **mitigiert lokal (Audit B-03):** Titel/Beschreibung ohne Name, Kontakt, Leistung; offen: Entscheidung, Meet nicht für GKV-Videotherapie anzubieten |
| R23 | **Entwurf (13.12.2026, Teil B — `AI_MAIL_READY=0`):** Sprachdiktat (`transkribieren`) überträgt gesprochene Inhalte als ausdrückliche Ausnahme **ohne** vorherige Text-Vorschau und ohne Textmaskierung direkt an Microsoft Azure (EU, Schweden) — Risiko versehentlich diktierter Patientennamen oder Diagnosen | 2 | 4 | 8 | **teilweise mitigiert (Entwurf):** gesonderte K4-Freigaben + eigener Aufgabenschalter `diktat`, keine Speicherung bei Praxura, EU-Region Schweden, permanenter und nicht dauerhaft unterdrückbarer Hinweis vor/während jeder Aufnahme + differenzierte Information in den KI-Einstellungen (`2026-12-13-v2`); **Restrisiko organisatorisch bei der Praxis** (keine Namen/Diagnosen diktieren) |
| R24 | **Lokales Sprachdiktat auf der Box (24.12.2026, optional, Standard aus):** falsch erkannte Wörter (Diagnosen, Seitenangaben, Zahlen) gelangen ungeprüft in die Behandlungsdokumentation; Sprache mit Gesundheitsdaten liegt kurzzeitig im Arbeitsspeicher des Praxisservers | 2 | 3 | 6 | **mitigiert:** Text erscheint im Eingabefeld und wird nie selbsttätig gespeichert; Hinweis auf Prüfpflicht; Fachwort-Korrekturen werden angezeigt und ändern nur Schreibweisen, nie Zahlen, Seiten, Verneinungen, Dosierungen oder Abkürzungen; Aufnahme nur nach Knopfdruck, höchstens 3 Minuten; Dienst ohne Internetzugang, ohne Schreibrecht, ohne Inhalt im Protokoll; kein Ausweichen auf einen Cloud-Dienst. **Restrisiko bei der Praxis:** Text vor dem Speichern lesen |
| R25 | **KI-Überarbeitung von Behandlungsnotizen (28.12.2026, für echte Patient*innen gesperrt):** Gesundheitsangaben gehen an Microsoft Azure OpenAI. Diagnosen und Beschwerden bleiben absichtlich lesbar, die Maskierung kann Namen oder besondere Umstände übersehen; auch ohne Namen bleiben es personenbezogene Gesundheitsdaten, weil die Praxis sie zuordnen kann (Art. 4 Nr. 5, Art. 9 DSGVO) | 3 | 4 | 12 | **offen, deshalb gesperrt** — bewertet für den Fall einer Freigabe, die unten genannten Maßnahmen eingerechnet; nach der Vorgabe vom 27.12.2026 werden heute keine echten Patientendaten so verarbeitet. Freigabebedingungen siehe unten |
| R26 | **KI-Überarbeitung von Behandlungsnotizen:** Der Vorschlag verändert den Inhalt (links/rechts, Verneinung, Zahl, ähnlich geschriebenes Fachwort) und gelangt unbemerkt in die Behandlungsdokumentation (§ 630f BGB, Art. 5 Abs. 1 lit. d DSGVO) | 2 | 4 | 8 | **teilweise mitigiert** (automatische Inhaltsprüfung, jede Änderung markiert, nie automatisch gespeichert; Einheiten seit 28.12.2026 vollständig geprüft); ebenfalls gesperrt, solange R25 offen ist. **Restrisiko bei der Praxis:** Vorschlag vor dem Übernehmen mit dem Original vergleichen |
| R27 | **Ergotherapie (30.12.2026):** Angaben über Kinder und Dritte (Familie, Kita, Schule, Heim) werden umfangreicher als nötig erfasst, zu lange gespeichert oder bei einer Auskunft mit herausgegeben | 2 | 4 | 8 | **teilweise mitigiert:** freiwillige Felder, Hinweis am Eingabefeld („Nur Behandlungsrelevantes, möglichst ohne Namen Dritter“), Gespräche mit dem Umfeld erscheinen nicht im Arztbericht, Bezugspersonen werden bei der Löschung mit entfernt; **offen:** Prüfhinweis für Bezugspersonen nach dem Behandlungsende, Auskunft je Patient*in mit Schwärzung Dritter (Art. 15 Abs. 4 DSGVO, bis dahin von Hand), Leserechte des Empfangs (R16) |

Score-Skala: 1-4 niedrig · 5-9 mittel · 10-14 hoch · 15-25 sehr hoch.

**R16 — Begründung der Annahme.** Der Zugriff bleibt strikt innerhalb desselben
Auftraggebers (RLS-Vergleich gegen `profiles.owner_id`), die Mandantentrennung ist
unberührt. Rechtsgrundlage trägt (Art. 9 Abs. 3 DSGVO, § 203 Abs. 1 Nr. 1 und Abs. 3
StGB — Therapeut*innen sind über ihr Berufsgesetz selbst Geheimnisträger). Eine
Einschränkung auf „nur selbst behandelte Patient*innen" wäre datensparsamer, ist aber
in einer kleinen Praxis nicht praktikabel: Vertretung bei Krankheit und Urlaub ist der
Normalfall, und der Physio-Verordnungstopf (`prescriptions`) arbeitet seit jeher so.
Gegenrechnung: die vorherige Sperre führte dazu, dass die behandelnde Person ihre eigene
Behandlung **nicht** dokumentieren konnte — mit Blick auf § 630f Abs. 2 BGB (Zeitnähe)
und § 630h Abs. 3 BGB (Beweislast) war das das größere Risiko.
**Stand 08.12.2026:** Seit Ops Standorte je Praxis freigeben kann (`praxis_ueberschreibung`, Phase A), ist der Auslöser „mehrere Standorte“ technisch erreichbar. Bis zur Neubewertung gilt: kein Verkauf an Praxen mit mehreren Standorten ohne RLS-Lösung (Audit B-16).

**Neubewertung 09.12.2026 (Konsey, `konsey/tutanak/2026-12-09-lesegrenze-standort.md`):** Standorttrennung bleibt ein Anzeigefilter (gleicher Verantwortlicher, Art. 32 Abs. 4; § 203 Abs. 3 StGB). Die Regel „kein Verkauf an Praxen mit mehreren Standorten ohne RLS-Lösung (B-16)“ **bleibt** — mit einer **Pilotausnahme**: unbezahlter Pilot mit einer Praxis, deren Standorte alle demselben Inhaber gehören, und unterschriebener Vorlage `compliance/vorlagen/STANDORT-SICHTBARKEIT-ENTSCHEIDUNG.md`. Die Ausnahme **endet am 30.06.2027** oder vorher mit dem ersten zahlenden Vertrag dieser Praxis; dann ist B-16 (RLS-Standortgrenze) vor Unterschrift fertig oder neu zu bewerten. Empfangskonten (Rolle `employee`, `ist_behandler = false`) sind **kein** Standort-Auslöser (sie betreffen Rollen, nicht Standorte): Sie sind nur mit der Empfangsregel der Vorlage (Abschnitt 5) zulässig; die Frage „Empfang liest klinische Dokumentation“ (Art. 5 Abs. 1 lit. c) bleibt als eigener Neubewertungspunkt unten bestehen.
**Neubewertung ausgelöst durch:** ersten Kunden mit mehreren Standorten (die
Standorttrennung ist keine RLS-Zusicherung, siehe TOM.md §1.3), oder wenn die Rolle
`employee` auch an nicht-klinisches Personal (Empfang) vergeben wird.

### Maßnahmen zu offenen Risiken

- **R4 / MFA**: Eine MFA-Pflicht ist nicht umgesetzt und rechtlich nicht vorgeschrieben (K-12, 02.10.2026). Ausgleich: Rate Limiting auf Login, Mindestlänge Passwort. Das SaaS trägt derzeit keine realen Patientendaten; vor den ersten realen Patientendaten im SaaS wird das Restrisiko neu bewertet (Optionen: TOTP für Owner-Konten oder bewusst getragenes Restrisiko). In der On-Premise-Box gibt es keine Zwei-Faktor-Authentifizierung; die Absicherung der Zugänge liegt dort bei der Praxis.
- **R6 / Backup-Drill**: 1× vollständiger Restore-Test vor Go-Live, Protokoll in `compliance/BACKUP_DRILL_LOG.md`.
- **R7 / Datenpannen-Runbook**: Erstellung `compliance/DATAPANNE_RUNBOOK.md` mit Eskalations-Flowchart, Meldetemplate Aufsichtsbehörde, Kommunikationsvorlage Auftraggeber.
- **R9 / Log-Filter**: Custom Logger der bekannte PII-Felder (KVNR-Regex, ICD-10) durch `[REDACTED]` ersetzt — bereits in `api-backend/_log.js` einplanen.
- **R12 / Column-Encryption**: `pgp_sym_encrypt` auf `prescriptions.icd10`, `prescriptions.diagnosetext`, `patients.kvnr`. Schlüssel über Supabase Vault. P1 vor Go-Live.
- **R13 / Kiosk-Modus und Einwilligung** (neu 14.08.2026, Konsey-Beschluss `konsey/tutanak/2026-08-14-patienten-uebergabe-einwilligung.md`): PIN serverseitig als scrypt-Hash mit Rate Limit und Sperre; „PIN vergessen“ beendet die Sitzung statt den Kiosk; Vollbild-Wächter; Abmeldung des Termin-Realtime-Kanals; Protokollierung von Ein- und Austritt in `data_access_log` (vorher gab es **keine**). Einwilligungsnachweise unveränderlich per DB-Trigger, Unterschriften nur über Signed URLs (300 s), **keine IP-Adresse**, **keine Signaturdynamik**. Details: TOM.md § 1.6 und § 1.7.
  **Verbleibendes Risiko, bewusst akzeptiert:** der Kiosk-Modus ist eine Irrtumssperre, keine Sicherheitsgrenze — die Sitzung der Therapeut*in bleibt auf dem Gerät offen. Der Gegenentwurf (sitzungslose Seite mit Einmal-Token) wäre ein zweiter Code- und Deployment-Pfad und wurde vertagt. Organisatorische Kompensation: das Gerät wird nicht unbeaufsichtigt überlassen.
  **Art. 33 DSGVO:** Aus dem bis 14.08.2026 bestehenden Zustand ergibt sich **keine Meldepflicht** — es liegt kein Nachweis eines tatsächlichen unbefugten Zugriffs vor, nur ein Risiko (siehe `compliance/LEGAL_DECISIONS.md`, 2026-08-14).
- **R14 / R15 — Lieferkette und Verfügbarkeit fremder CDN** (neu 14.08.2026, Konsey-Beschluss `konsey/tutanak/2026-08-13-frontend-mimari-katman.md`):

  *Zustand vorher:* Die Anwendung lud `@supabase/supabase-js` an 14 Stellen sowie `node-forge` (PKCS#7-Signatur § 302) und FullCalendar **zur Laufzeit von `esm.sh` bzw. `cdn.jsdelivr.net`**. Damit hätte eine Kompromittierung dieser Anbieter beliebigen Code in der angemeldeten Sitzung ausführen können — mit Zugriff auf sämtliche dort sichtbaren Patientendaten. Ein Ausfall hätte die Anwendung nicht nur gestört, sondern **gar nicht erst starten lassen**. Dieses Risiko war in dieser DSFA bis dahin **nicht erfasst**.

  *Maßnahme:* Alle betroffenen Bibliotheken werden seit 14.08.2026 von der eigenen Domain ausgeliefert (`/vendor/`). Die Content-Security-Policy erlaubt `esm.sh` und `cdn.jsdelivr.net` nicht mehr, die Sperre ist also technisch erzwungen. Einzelheiten TOM.md § 2.3.

  *Nachweis:* Sperrtest am 14.08.2026 — mit blockierten Drittanbieter-Hosts starten Anmeldung und Dashboard unverändert; Supabase-Client, `node-forge` und FullCalendar werden lokal geladen. Wiederholbare Anleitung in `vendor/README.md`; der Test ist Pflichtpunkt der On-Premise-Freigabe.

  **Verbleibendes Risiko, benannt und terminiert:** Der Sentry-Loader (`js-de.sentry-cdn.com`) ist die **letzte externe Laufzeit-Abhängigkeit im Startpfad**; im Sperrtest bestätigt, dass sein Ausfall die Anwendung nicht funktionsunfähig macht. Ebenfalls offen: Cropper.js über `cdnjs.cloudflare.com` (Logo-Zuschnitt, kein Patientendatenbezug, aber gleicher Anwendungskontext) und Google Fonts (rein gestalterisch). **Bewusst extern bleibt Stripe** (`js.stripe.com`) — PCI-DSS verlangt das Laden aus der Stripe-Domain; kein Patientendatenbezug.

  *Rechtlicher Nebenaspekt:* Das Nachladen aus fremden CDN übermittelte zugleich die IP-Adresse der Praxis an Dritte (Analogie LG München I, 20 O 14368/19 — Google Fonts). Mit der Umstellung entfällt dieser Übermittlungsvorgang für die betroffenen Bibliotheken; ein Vertrag nach Art. 28 bzw. Garantien nach Art. 44 ff. werden für sie damit gegenstandslos.

- **R25 / R26 — KI-Überarbeitung von Behandlungsnotizen** (neu 28.12.2026, Entscheidungen vom 27. und 28.12.2026 in `compliance/LEGAL_DECISIONS.md`):

  *Sperre:* Der Server lässt die Aufgabe nur für Mandanten der Betreiberliste `AI_NOTIZ_MANDANTEN` zu. Ist die Liste leer oder enthält sie einen ungültigen Eintrag, ist über sie niemand freigegeben; Lizenz und Freitext-Schalter öffnen die Aufgabe nicht. Seit 30.12.2026 gibt es einen zweiten Weg: genau eine Testbox des Betreibers, fest über ihre Adresse im Code, befristet bis 31.01.2027 (Nachtrag in `compliance/LEGAL_DECISIONS.md`, `guvenlik` ohne Veto). Alle anderen Boxen bleiben gesperrt. In Testkonten und Testbox sind nur erfundene Patient*innen erlaubt, keine umbenannten echten Fälle; das bestätigt die Person am Knopf vor dem ersten Lauf. Diese Bestätigung prüft nur die Oberfläche, nicht der Server.

  *Vertraulichkeit (R25):* Namen, Kontaktdaten, ICD-Codes und Kassenangaben werden, soweit erkannt, vor der Übermittlung maskiert. Die Praxis sieht den maskierten Text in einer Pflichtvorschau, kann weitere Wörter schwärzen und gibt ihn ausdrücklich frei; bei Abbruch wird nichts an den KI-Dienst übermittelt. Die Freigabe der Inhaber*in wird vor jeder Übermittlung geprüft. Verwirft die Ausgabeprüfung eine Antwort, geht derselbe freigegebene Text unverändert erneut an denselben Empfänger. `ai_audit_log` enthält Nutzer, Aufgabe, Modell, Verbrauch, Status und festen Fehlercode, keinen Notiztext.

  *Richtigkeit (R26):* Der Server verwirft einen Vorschlag, wenn Zahlen, Einheiten, Seiten- und Lageangaben oder Verneinungen abweichen oder ein Inhaltswort dazukommt oder fehlt. Die Oberfläche zeigt Original und Vorschlag nebeneinander und markiert jede Änderung. Übernehmen und Speichern sind zwei getrennte Schritte. Seit 28.12.2026 gilt das auch für Einheiten nach ausgeschriebenen Zahlen und ohne Zahl („drei Wochen“ → „drei Tage“, „pro Woche“ → „pro Tag“); vorher kamen solche Änderungen durch. Grenze: Ähnlich geschriebene Wörter mit anderer Bedeutung kann die Prüfung übersehen.

  *Kürzen und Gliedern (31.12.2026, gleiche Aufgabe und gleiche Sperre):* Die KI ordnet einen diktierten Text Abschnitten zu und kürzt nur durch Weglassen. Der Server prüft jeden Punkt ohne KI: Wörter und Reihenfolge müssen aus den genannten Sätzen stammen, Zahlen, Seiten und Verneinungen eines benutzten Satzteils müssen mitkommen. Ungültige Punkte fallen weg. Sätze mit fehlenden kritischen Angaben stehen unter „Nicht oder nur teilweise übernommen“. Der Rohtext steht neben dem Entwurf und wird nicht gespeichert, solange die Praxis ihn nicht selbst als Notiz sichert. Grenze: Ein Punkt kann im falschen Abschnitt stehen.
  Für diesen Weg liest der Server die ausgewählte Patientin oder den Patienten selbst (eigener Mandant, Recht „Notizen“) und schwärzt zusätzlich ähnlich klingende Namen, Angehörige, Orte, Straßen, gesprochene Nummern, Geburtsangaben und Arbeitgeber. Gemessen mit erfundenen Sätzen: vorher gingen 12 von 22 Angaben durch, mit den neuen Regeln 5 von 20 (erster Lauf mit neuen Sätzen), nach Nachbesserung 3 von 16 (zweiter Lauf mit wieder neuen Sätzen). Die Maskierung bleibt damit lückenhaft; R25 bleibt offen und gesperrt.

  *Offen:* Microsoft kann auffällige Anfragen in der Region der Ressource speichern und durch eigenes Personal prüfen lassen; eine Speicherdauer ist nicht amtlich bestätigt (`MEMO-2026-09-28-onprem-ai-azure-modell.md`).

  **Vor einer Freigabe für echte Patient*innen nötig:** im SaaS ein C5-Nachweis für die Datenbank (bis dahin Veto von `legal-de`); in der Box eine neue ausdrückliche Risikoentscheidung des Inhabers von Praxura, ein unterschriebener AVV „KI-Zusatzmodul“ und eine neue Information für Patient*innen und Inhaber*in; außerdem die Neubewertung von R25 und R26. Anzupassen sind VVT, TOM, AVV, `dpa.html`, Unterauftragsverarbeiter-Liste, Rollenmatrix und `module/einwilligung-texte.js`; die Pflicht zur Benennung einer oder eines Datenschutzbeauftragten ist zu klären (§ 38 Abs. 1 S. 2 BDSG). Bleibt R25 oder R26 trotz Maßnahmen hoch (ab 10), konsultiert die Praxis vorher die Aufsichtsbehörde (Art. 36 DSGVO); Praxura unterstützt sie dabei (Art. 28 Abs. 3 lit. f DSGVO). Langfristziel ist ein lokales Modell in der Box, dann entfällt die Übermittlung.

---

## 4. Konsultation des / der Betroffenen

Konsultation erfolgt indirekt über:
- Datenschutzerklärung mit klarer Information über Verarbeitungszwecke
- Möglichkeit zur Auskunft (Art. 15 DSGVO) und Löschung (Art. 17) über Praxis als Verantwortliche
- Beschwerdemöglichkeit über `support@praxura.de` und Aufsichtsbehörde

---

## 5. Ergebnis

Die Verarbeitung ist nach Umsetzung aller offenen P0/P1-Maßnahmen aus TODO.md §2 **mit den Anforderungen der DSGVO und § 22 BDSG vereinbar**.

Eine erneute DSFA ist erforderlich, wenn:
- KI-Modelle ausgetauscht werden (z. B. Anbieterwechsel von Azure auf US-only Provider)
- Neue Datenkategorien eingeführt werden (z. B. genetische Daten, biometrische Auth, Signaturdynamik statt Rasterbild)
- Geschäftsmodell sich grundlegend ändert (z. B. Anbindung an gesetzliche Krankenkassen direkt)
- Die KI-Überarbeitung von Behandlungsnotizen für echte Patient*innen freigegeben werden soll (R25, R26)

| Verantwortlicher | Unterschrift | Datum |
|---|---|---|
| Yavuz Kemal Demir, InfinityMade | _______ | 2026-06-08 |

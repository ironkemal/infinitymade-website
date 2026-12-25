# Technische und Organisatorische Maßnahmen (TOM)

**Art. 32 DSGVO — Sicherheit der Verarbeitung**

Anhang 2 zum Auftragsverarbeitungsvertrag (AVV) zwischen InfinityMade und den Auftraggebern (Praxen).

| | |
|---|---|
| Anbieter | InfinityMade |
| Stand | 2026-12-08, Version 1.5 (DSGVO-Gesamtaudit, `legal-reviews/2026-12-08-dsgvo-gesamt.md`) |
| Geltungsbereich | Alle Verarbeitungen gemäß VVT.md |
| SaaS / Box | Wo nichts anderes steht, gilt eine Maßnahme für beide Betriebsformen. **[SaaS]** = nur Cloud-Betrieb (Hetzner, Supabase, Vercel, Uptime-Monitoring). **[Box]** = nur „Praxura Lokal“; dort betreibt die Praxis die Box als Verantwortliche, Praxura ist im Dauerbetrieb nicht Auftragsverarbeiter (siehe `AVV-DATENUEBERNAHME.md`, Entwurf). |

---

## § 1 Vertraulichkeit (Art. 32 Abs. 1 lit. b DSGVO)

### 1.1 Zutrittskontrolle (physisch)
- Hosting Hetzner Online GmbH, Falkenstein/Vogtland — **ISO 27001-zertifiziertes Rechenzentrum**
- Hosting Supabase, AWS-Region eu-west-1 (Irland); physische Sicherheit beim Rechenzentrumsbetreiber.
  (Korrigiert 09.12.2026: vorher „Frankfurt, ISO 27001 + C5“. Ein AWS-Testat ist kein Supabase-Testat;
  ISO 27001 erst wieder nennen, wenn der Nachweis mit Geltungsbereich eu-west-1 abgelegt ist.)
- Keine eigenen Server, kein physischer Zutritt durch InfinityMade-Mitarbeiter

### 1.2 Zugangskontrolle (Systemzugang)
- E-Mail/Passwort + Supabase Auth (Passwort-Hash mit bcrypt; Mindestlänge bei Einrichtung und Änderung geprüft: 12 Zeichen für Inhaber:innen, 8 für Mitarbeitende, `api-backend/lib/passwort-regel.js`; [Box] GoTrue erzwingt serverseitig mindestens 8)
- **Zwei-Faktor-Authentifizierung:** nicht umgesetzt und rechtlich nicht vorgeschrieben (Entscheidung K-12, 02.10.2026). Ausgleich: Mindestlänge des Passworts (siehe oben) und Rate Limiting auf Login (siehe unten). In der On-Premise-Box gibt es keine Zwei-Faktor-Authentifizierung; die Absicherung des Rechners und der Zugänge liegt dort bei der Praxis als Verantwortliche (Art. 32 DSGVO). Für das SaaS wird vor den ersten realen Patientendaten neu bewertet (siehe DSFA R4).
- SSH-Zugang zum VPS: nur Public-Key-Auth, root-Login deaktiviert, Port abweichend von 22, `fail2ban` aktiv
- Service-Role-Keys nur serverseitig (Vercel/VPS Env Vars), niemals im Browser
- Brute-Force-Schutz: Begrenzung der Anmeldeversuche durch den Authentifizierungsdienst (Supabase Auth); Rate Limiting auf `/booking/*`, `/verify-code`
- Konto-Aufzählung am Auth-Endpunkt (S-77, Restrisiko akzeptiert 07.12.2026): Für entfernte (gesperrte) Konten antwortet `/auth/v1/token` bei direktem Aufruf mit `user_banned`; die Anmeldemaske zeigt dieselbe Meldung wie bei falschem Passwort. Ausgleich: Rate Limit des Authentifizierungsdienstes — Box: `GOTRUE_RATE_LIMIT_TOKEN_REFRESH=30` je 5 Minuten und Client-IP (`onprem/docker-compose.yml`), Endpunkt nur im Praxisnetz erreichbar (Abnahmepunkt `onprem/RELEASE-STANDARD.md` §5.4a); SaaS: Standardlimits von Supabase Auth, Konfiguration nicht geprüft (offen). Keine Beta-Praxis wird öffentlich als Referenz genannt, solange S-77 offen ist. Rechtliche Bewertung: `compliance/LEGAL_DECISIONS.md` 07.12.2026.

### 1.3 Zugriffskontrolle (Datenzugriff)
- **PostgreSQL Row Level Security (RLS)** auf jeder Tabelle mit Patientendaten
  - Auftraggeber A kann nie auf Daten von Auftraggeber B zugreifen, technisch erzwungen
  - Filter `auth.uid() = owner_id` — die **Mandantentrennung** (Auftraggeber gegen
    Auftraggeber) ist damit auf Datenbankebene erzwungen
  - ⚠️ **Trennung mehrerer Standorte EINES Auftraggebers ist keine RLS-Zusicherung**,
    sondern eine Einstellung des Verantwortlichen (`data_sharing_settings`), die in der
    Anwendungsschicht über `business_id` umgesetzt wird. Sie greift nur dort, wo die
    Tabelle diese Spalte führt; der Podologie-Verordnungstopf leitet den Standort
    stattdessen über den Patienten ab (Konsey 2026-08-28, siehe LEGAL_DECISIONS.md)
- Role-Based Access Control: `owner` / `employee` mit Modul-Berechtigungen (Faz Multi-Business)
  - Angestellte (`employee`) sehen die Daten **ihres** Inhabers, nie die eines anderen
    Auftraggebers — auch die Rollentrennung läuft innerhalb der RLS-Policy, nicht in der
    Oberfläche
  - Die Modul-Berechtigungen (z. B. `anamnese`, `abrechnung`) steuern die **Anzeige** in der Oberfläche, nicht den Datenzugriff; der Zugriff läuft über die RLS
    nach Mandant. Sie sind deshalb keine Zugriffskontrolle im Sinne von Art. 32 DSGVO (legal-de 11.11.2026). Die Rechnungen (Migration 0121) und seit Migration 0131 auch alle fünf §302-Abrechnungstabellen (`abrechnung`, `abrechnung_zeile`, `abrechnung_uebermittlung`, `abrechnung_zahlung`, `zaa_fehler`) sind die Ausnahmen: dort erzwingt die RLS das Modulrecht `abrechnung` zusätzlich.
  - Rechte der Angestellten desselben Mandanten an Behandlungsdaten (RLS, live geprüft
    11.11.2026, siehe LEGAL_DECISIONS.md):
    - Nur lesend: podologische Behandlungseinträge (`podologie_behandlungen`).
      Anlegen, Ändern und Löschen bleiben beim Inhaber.
    - Lesen und Schreiben einschließlich Löschen: Fußbefund (`pat_fussbefund`), weil die
      behandelnde Therapeutin ihn erhebt. Es gibt keine Beschränkung auf eigene Einträge.
      Die Anwendung führt Korrekturen als neue Version (`eintrag_id`/`version`,
      `erfasst_von`); die Datenbank erzwingt das nicht.
    - Lesen und Schreiben: Verordnungen (`prescriptions`, alle Fachbereiche). Abrechnungs-,
      Storno-, BG- und Mandantenfelder sowie der Status „abgerechnet" sind für jeden
      Browser-Zugriff gesperrt und nur über das Backend änderbar. Abgerechnete
      Verordnungen sind nicht löschbar (GoBD).
    - Rechnungen und §302-Abrechnungstabellen (`invoices`, `abrechnung`, `abrechnung_zeile`, `abrechnung_uebermittlung`, `abrechnung_zahlung`, `zaa_fehler`): zusätzlich an das Modulrecht `abrechnung` gebunden (Migrationen 0121 und 0131).
    - Team-Abwesenheiten (`time_offs`, Art. 9 DSGVO): seit Migration 0131 steht die datensparsame RPC `team_abwesenheiten()` ohne Grund-/Krankheitsfelder bereit; das Dashboard nutzt sie für Mitarbeiter-Kalenderansichten (Stufe 1), die vollständige RLS-Schließung der Basistabelle folgt nach `:stable`-Rollout (Entwurf `0133`).
    - Kurzfristige Ausfallmeldungen (`ausfall_melden`, Konsey 29.11.2026, Option B klein — lokal vorbereitet, technisch gesperrt bis RLS-Schließung): ausschließlich über explizite Einzelfreigabe je Standort (`employee_scope_overrides`, keine Gruppenfreigabe, standardmäßig aus), nur für aktive Kollegen an allen deren Standorten, ganztägig mit `type = 'abwesend'` ohne Grund/Freitext, atomar über DB-Funktion (`SECURITY DEFINER`, `SET search_path = ''`, kein `EXECUTE` für `PUBLIC`/`anon`/`authenticated`; `service_role` erst zusammen mit der RLS-Schließungs-Migration freigeschaltet). Minimalprotokoll in `data_access_log` (Zeit, Melder-, Inhaber-, Standort-, Eintrags- und Betroffenen-ID, Aktion, Zieltag; kein Grund, Typ, Name, Freitext, keine IP, kein User-Agent; 12 Monate Rotation, ausschließlich für Nachweis, Wiederholungssperre und Missbrauchsprüfung ohne Auswertung). `gemeldet_von` wird bei Inhaber-Prüfung (`approved_at`), spätestens nach 12 Monaten im täglichen Fristenlauf geleert; Auskunft nach Art. 15 umfasst Melder und Betroffene. Hinweis für Praxen mit Betriebsrat: Einführung der Einzelfreigabe vor Freischaltung ggf. nach § 87 Abs. 1 Nr. 6 BetrVG abstimmen.
  - Patientennotizen (`patient_notes`) sind für Angestellte **lesend** freigegeben, die
    Warteliste (`warteliste`) **lesend und schreibend, aber ohne Löschrecht**
    (17.09.2026, siehe LEGAL_DECISIONS.md). `patient_notes` führt je Patient eine Zeile. Seit
    Migration 0165 (DSGVO-Audit B-01/B-02) setzt die Datenbank Verfasser (`geaendert_von`) und
    Zeitpunkt; jede überschriebene Fassung bleibt mit Verfasser und Zeitpunkt in
    `patient_notes_historie` erhalten (§ 630f Abs. 1 S. 2 BGB). Aus dem Browser lassen sich weder
    Notiz noch Fußbefund noch ein Patient mit Dokumentation löschen; die Fristlöschung läuft nur
    serverseitig (`aufbewahrung_sperre`). Seit Migration 0166 (B-02b) gilt das auch für Messreihen
    (Storno mit Grund statt Löschen) und Zuzahlungsbefreiungen (Aufheben mit Grund, jede alte Fassung
    in `zuzahlung_befreiung_historie`). Wartelisteneinträge werden
    über `status = 'cancelled'` storniert statt gelöscht (Art. 5 Abs. 1 lit. d)
  - Behandlungsdokumentation (`behandlungsnotizen`, Migration 0190, 24.12.2026): Lesen und Schreiben nur mit dem
    Modulrecht `notes`, von der Datenbank geprüft (RLS), ebenso die Anhänge (`patient_dokumente.notiz_id`). Jede Änderung
    ist eine neue Fassung mit Verfasser und Zeitpunkt, Löschen aus dem Browser ist gesperrt, Storno braucht einen Grund
    (§ 630f Abs. 1 S. 2 BGB). Korrigieren und stornieren dürfen nur Erstverfasser und Inhaber
  - ⚠️ Wo eine Backend-Route mit `service_role` arbeitet, sieht sie RLS nicht — dort steht
    die Rollenprüfung im Code (z. B. `DELETE /api/warteliste/:id`). Neue Routen dieser Art
    prüfen die Rolle selbst, sonst hängt die Zusicherung in der Luft
- Zugriffsprotokoll `data_access_log` (≥ 12 Monate)
  - ⚠️ **Umfang, damit die Zusicherung stimmt (geprüft 03.09.2026):** protokolliert werden
    die Zugriffe über die Backend-API (`api-backend`, Middleware `accessLogger` auf allen
    `/api`-Routen — Rezept-Upload und OCR, § 302-Abrechnung, Terminanfragen, Export) die DSGVO-Vorgänge aus `api/dsgvo.js` sowie seit Migration 0131 automatisch alle Änderungen an Rollen-/Modul-/Standortrechten (`employee_scope_overrides`, `group_scopes`, `employee_business_assignments`) über DB-Trigger (`audit_rechte_log()`, Minimaldaten ohne Patientendaten).
  - **Nicht** protokolliert sind die Lesezugriffe, die das Dashboard direkt gegen die
    Datenbank fährt (Supabase/PostgREST aus dem Browser) — das ist der überwiegende Teil
    der Anzeige im Alltag. Ein Satz wie „Audit-Log jedes Patient-Datenzugriffs" stand hier
    bis 03.09.2026 und war in diesem Umfang **nicht zutreffend**; eine zu weit gefasste
    Zusicherung in einem TOM-Dokument ist selbst ein Mangel.
  - Der Schutz gegen fremden Zugriff liegt an dieser Stelle bei RLS (§ 1.3 oben), nicht
    beim Protokoll. Lückenlose Zugriffsprotokollierung auch für die Direktzugriffe ist
    offen und als Aufgabe erfasst.
- AI-Aufrufe protokolliert in `ai_audit_log` mit User-ID, Modell, Tokens, Kosten

### 1.4 Trennungskontrolle
- Mandantentrennung **je Praxis** über `owner_id` + RLS Policies (auf Datenbankebene erzwungen)
- Trennung mehrerer **Standorte** einer Praxis über `business_id` nur in der Anwendungsschicht, keine RLS-Zusicherung (siehe 1.3); vor dem Einsatz bei Praxen mit mehreren Standorten wird das neu bewertet (DSFA)
- Separate Storage-Buckets pro Praxis möglich (Pro-Plan-Feature)
- Logische, nicht physische Trennung — durch Row-Level-Security verifiziert

### 1.5 Pseudonymisierung

**Stand 08.10.2026: lokale M4-Umsetzung und Tests abgeschlossen; Freitextqualität und externe Aktivierung nicht freigegeben.**
Die früheren pauschalen Zusicherungen dieser Sektion sind ersetzt: Der historische
Maskierer allein belegte weder vollständige Identitätsentfernung noch eine ausschließliche
Übertragung von Strukturfeldern. Aktuelle Nachweise und ihre Grenzen stehen in
`wissensbank/sitzungen/2026-10-08_m4-qa-bericht.md`; lokale Fakes beweisen keine
Eigenschaften der echten Azure-Ressource, des Ausstellers oder der produktiven Box.

- **Pseudonymisiert, nicht anonymisiert.** Zuordnung bleibt lokal möglich; auch zulässige
  Strukturfelder können im Gesundheitskontext personenbezogen sein. Die Maskierung ist
  zusätzliche technische Schutzmaßnahme, keine Rechtsgrundlage oder allgemeine Leckgarantie.
- **Datenklassen:** A = taskbezogen freigegebene Strukturfelder mit lokalen Platzhaltern;
  Jeton ausschließlich A. B = Freitext, standardmäßig gesperrt; Ausnahme ausschließlich
  innerhalb freigegebener direkt-Taskregeln mit Maskierung/Restscan/gebundener Rückfrage.
  C = Bilder/PDF/OCR, gesperrt. Der M3-Barcodepfad verarbeitet lokal. Seit 25.12.2026 wird der Scan
  nach der Bestätigung im Speicher der Praxis abgelegt (`patient-documents`, nicht an einen KI-Dienst).
- **NER nicht ausgeliefert:** Kandidat scheitert mit 4/139 Restlecks und 6/7 negativen
  Fehlalarmen sowie ONNX-Importfehler auf Alpine ARM64/AMD64. Die Messung gilt für die
  synthetischen Korpora; sie belegt keine allgemeine Sicherheitsquote der Runtime.
- **Runtime-Messung ohne NER:** Korpus1 0/151, Korpus2 15/139 effektive Restlecks;
  unabhängiger dritter Korpus 36/156 (23,08 %, Qualitätsgate FAIL), 0/14 negative
  Fehlalarme. Kein Nachtrainieren an diesem Satz. A-Strukturprüfung 42/42 mit
  synthetischem Transport ohne Rohdatenlecks; Jeton-Freitext 42/42 vor Transport
  gesperrt. Diese separaten Gates heben den Freitext-FAIL nicht auf. Eine tatsächliche
  Freitextfreigabe ist aus diesen Ergebnissen ausdrücklich ausgeschlossen.
- **Freigabe:** Boxstandard aus; Owner-Opt-in und Operator-/Mailfreigaben sind getrennt.
  Ownerentscheidung im eigenen privaten Volume `ki_freigaben`, außerhalb Webroot,
  box-/praxis-/owner-/textversionsgebunden. `kimlik` bleibt read-only. Fehlender oder
  beschädigter Zustand sperrt die Nutzung. Frischer Widerruf, konkurrierender
  Einmalverbrauch und Replay nach Neustart wurden mit echten Kindprozessen geprüft:
  je zehn Läufe lokal und im Node-22-Alpine-ARM64-Container; keine reale PM2-/Boxabnahme.
- **Speichergrenzen:** Zuordnungsmaps und Azure-/Entra-Tokens nur aufruf-/prozessbezogen
  im RAM. Persistente Freigabemetadaten und kurzlebige verbrauchte HMAC-/Expiry-Marker
  enthalten keine Patientendaten, Prompts, Maps oder Zugriffstokens. Logs/Sentry/Audit
  dürfen nur freigegebene Metadaten und Fehlercodes enthalten; lokale Negativtests werden
  im QA-Bericht ausgewiesen.
- **Transport:** lokal implementierte Boxgrenze direkt Box → Azure, kein Inhaltsrelay.
  Exakte Ressourcen-/Deployment-Hostliste, `chat/completions`, `store:false`; übrige
  stateful Features sind nicht freigegeben. `store:false` ist **keine ZDR-Garantie**;
  Abuse Monitoring, Anbieter-Retention und Microsoft-Vertragsnachweise bleiben extern.
  Region/RBAC/TTL der tatsächlichen Ressource sind noch nicht geprüft.
- **Vor Praxisaktivierung:** Nachtrag (4) in `LEGAL_DECISIONS.md` bleibt maßgeblich,
  einschließlich Microsoft-/Anwalts-/Dokumentauflagen. VVT/AVV sind mit dieser technischen
  Aktualisierung nicht automatisch freigegeben oder geändert.
- **Stand 13.12.2026 — Mail-KI-Pflichtvorschau & B2/B3 (lokal umgesetzt, `AI_MAIL_READY=0` Standard, nicht scharfgeschaltet):**
  - **Serverseitige Pflichtvorschau (B1, `O-283`):** Alle Mail-KI-Aufgaben (`b2c-draft`, `b2b-draft`, `appointment-confirm-draft`, `mail-assist`) erzwingen serverseitig `409 KI_VORSCHAU_ERFORDERLICH` (`Cache-Control: no-store`, Audit-Status `vorschau`, `dry_run: true`) **vor** Jeton-Abruf und Modell-Transport. Der Client erhält die exakt maskierten Nachrichten inkl. Anbieter, EU-Region, Jeton-Modellhinweis, Pflichthinweis (keine Anonymitätsgarantie) und Abbruchgarantie und kann bis zu 30 Begriffe manuell nachschwärzen. Erst eine zeitlich begrenzte, HMAC-SHA256-signierte Einmal-Kennung (`O_EXCL`-Marker in `ki_freigaben`, 2-Worker-/Neustart-fest) schaltet genau diese Vorschau frei; `ki_confirmation` / „kein Name“-Freigaben sind auf Mail-KI-Aufgaben hart gesperrt, `QUASI_REIDENTIFIKATION` und Rest-PII-Treffer blockieren mit `403 KI_REST_BLOCKIERT`.
  - **Erweiterte Maskierung (B2):** Mandanten-Wörterbuch um `patients(vorname, nachname)` erweitert (mandantengefiltert `owner_id`, begrenzt auf 20.000 Zeilen, fail-closed, nur RAM); zusätzliche Erkennung von Begrüßungs-, Selbstvorstellungs- und Signatur-Namen sowie ICD-10-Codes und GKV/PKV-Krankenkassen im Mail-KI-Pfad (bei unverändert geschütztem klinischem Pfad für `rezept-normalize`).
  - **`mail-assist` & Diktat-Ausnahme (B3, `O-284`):** Neuer organisatorischer E-Mail-Assistent (`schreiben`, `verbessern`, `kuerzen`, `zusammenfassen`) ohne Kontakte/Empfänger im Payload, mit OWASP-LLM01-Datenisolation, MDR-Grenze (Verbot von Diagnosen/Therapieempfehlungen) und Output-Prüfung gegen neu eingeführte URLs/E-Mails/Telefonnummern. **Ausdrückliche Ausnahme ohne vorherige Text-Vorschau:** Das Sprachdiktat (`transkribieren`) überträgt Audio weiterhin direkt und ohne vorherige Text-Vorschau an Microsoft Azure (EU, Schweden) hinter den bestehenden K4-Freigaben; dauerhafter Ausnahme-Hinweis in `module/diktat.js` und `module/ki-einstellungen.js` (nicht dauerhaft unterdrückbar). Einwilligungsversion angehoben (`2026-12-13-v2`). Standard im Repo und Box-Template bleibt `AI_MAIL_READY=0`.
  - **Lokales Sprachdiktat (nur Box, optional, Standard aus, 24.12.2026):** Container `diktat` im eigenen Netz ohne Internetzugang, nur vom Backend erreichbar; schreibgeschützt und ohne Linux-Sonderrechte; kein Speicherabbild bei Abstürzen (`diktat`, `api`), keine Auslagerung im Container `diktat`; Ton nur im Arbeitsspeicher, weder Ton noch Text in Protokollen, Fehlerberichten oder Sicherungen; feste Zieladresse im Code, nur innerhalb der Docker-Netze der Box, keine Weiterleitung, kein Ausweichen auf Azure (`503`). Modell und Pakete mit Prüfsumme festgelegt. Sperre durch den Inhaber über die Aufgabengruppe `diktat`.


### 1.6 Kiosk-/Tablet-Modus („Tablet an Patient übergeben")

Wird das Praxis-Tablet zur Anamnese oder zur Unterschrift an Patient*innen gereicht,
sperrt ein Kiosk-Modus die Oberfläche auf den vorgesehenen Inhalt.

- Kiosk-PIN wird als **scrypt-Hash serverseitig** gespeichert (Tabelle `kiosk_pins`).
  Die Tabelle hat **keine RLS-Policy** — nur die `service_role` des Backends erreicht sie;
  der Hash verlässt den Server nie.
- Die PIN-Prüfung läuft ausschließlich serverseitig (`POST /api/kiosk/pin/verify`),
  **rate-limited** (20 Versuche / 10 Minuten) und mit **Sperre nach 5 Fehlversuchen** (5 Minuten).
  Ohne hinterlegte PIN startet der Kiosk-Modus nicht.
- „PIN vergessen“ beendet die **Sitzung** (Abmeldung), es verlässt nicht den Kiosk-Modus.
- Verlassen des Vollbildmodus (ESC/F11) wird erkannt; das Vollbild wird erneut angefordert,
  andernfalls wird die PIN-Abfrage erzwungen.
- Der Realtime-Kanal für Termine wird während des Kiosk-Modus abgemeldet, damit keine
  Termindaten anderer Patient*innen eingeblendet werden.
- **Ein- und Austritt werden protokolliert** (`data_access_log`, Ressource `kiosk`), ebenso
  fehlgeschlagene PIN-Versuche. Bis 14.08.2026 fehlte diese Protokollierung vollständig.

**Ehrliche Einordnung der Schutzwirkung.** Der Kiosk-Modus ist eine **Irrtumssperre, keine
Sicherheitsgrenze**: die angemeldete Sitzung der Therapeut*in bleibt auf dem Gerät bestehen
(gleicher Origin, gleiches Token). Gegen einen entschlossenen Angreifer mit physischem Zugriff
auf das entsperrte Gerät schirmt er nicht vollständig ab; Bildschirmfotos werden nicht
verhindert. Organisatorisch gilt daher: **das Tablet wird Patient*innen nicht unbeaufsichtigt
überlassen.** Diese Grenze ist bewusst dokumentiert statt überzeichnet — eine zu weit
gefasste TOM-Zusage wäre eine Verletzung des AVV.

### 1.7 Einwilligungsnachweise

- Unterschriften liegen als Rasterbild im **privaten** Bucket `patient-documents`;
  Zugriff ausschließlich über zeitlich befristete Signed URLs (300 Sekunden).
- Einwilligungsnachweise sind **unveränderlich**: ein DB-Trigger
  (`trg_patient_consents_immutable`) blockiert Änderungen an Text, Unterschrift und
  Zeitstempel sowie das Löschen innerhalb der 10-Jahres-Frist (§ 630f Abs. 3 BGB).
  Änderbar sind nur die Widerrufsfelder.
- Dasselbe gilt für die **Dateien**: Sobald ein Eintrag (Einwilligung, Aktendokument, Formular, Verordnungsnachweis,
  Befreiungsbeleg) auf eine Datei in `patient-documents` zeigt, kann ein Browser-Konto sie weder ersetzen noch löschen
  (Migration 0191, 24.12.2026). Die Fristlöschung läuft nur serverseitig.
- Einträge zu Verordnungsnachweisen kann ein Browser-Konto anlegen und lesen, nicht ändern oder löschen. Anhänge der
  Behandlungsdokumentation öffnen nur Konten mit dem Recht auf Behandlungsnotizen. Dateipfade in Einträgen müssen im
  Ordner der eigenen Praxis liegen (Migration 0192, 24.12.2026).
- Es werden **keine IP-Adressen** und **keine Signaturdynamik** erhoben (Art. 5 Abs. 1 lit. c;
  Vermeidung eines biometrischen Datums nach Art. 4 Nr. 14).


---

## § 2 Integrität (Art. 32 Abs. 1 lit. b DSGVO)

### 2.1 Eingabekontrolle
- Server-seitige Input-Validierung auf jedem API-Endpunkt
- Preflight-Validator (Anlage 1 V21 § 302 SGB V) vor jedem EDIFACT-Versand: KVNR-Format, IK-Prüfziffer, ICD-10, Datumskonsistenz
- Stripe Webhook Signaturvalidierung (`stripe-signature` Header)
- Supabase JWT-Validierung in jedem authentifizierten Request

### 2.2 Weitergabekontrolle
- TLS 1.2 / 1.3 erzwungen auf allen öffentlichen Endpunkten (Traefik + Let's Encrypt)
- HSTS-Header aktiv
- DTA-Dateien für DMRZ werden ab Sprint 9 mit ITSG-Zertifikat PKCS#7 signiert
- Storage-Bucket `abrechnungen` nur über Signed URLs (Gültigkeit ≤ 15 Min) zugänglich

### 2.3 Lieferketten-Integrität des Anwendungscodes (seit 2026-08-14)

**Alle JavaScript-Bibliotheken, die im Anwendungskontext (angemeldete Sitzung
mit Patientendaten) ausgeführt werden, werden von der eigenen Domain
ausgeliefert.** Kein Programmcode wird zur Laufzeit von einem fremden CDN
nachgeladen.

Hintergrund: Ein fremdes CDN, das Programmcode in den Anwendungskontext liefert,
kann bei Kompromittierung beliebigen Code im Browser der Praxis ausführen und
damit auf **sämtliche Daten der laufenden Sitzung** zugreifen. Dieses Risiko
war in der DSFA zuvor nicht adressiert.

Umgesetzt:

| Bibliothek | vorher | jetzt |
|---|---|---|
| `@supabase/supabase-js` (14 Aufrufstellen) | `esm.sh`, teils `cdn.jsdelivr.net` | `/vendor/supabase-js.js` |
| `node-forge` (PKCS#7-Signatur § 302) | `esm.sh` | `/vendor/node-forge.js` |
| FullCalendar (Terminkalender) | `cdn.jsdelivr.net` | `/vendor/fullcalendar/` |

Die Content-Security-Policy (`vercel.json`) erlaubt `esm.sh` und
`cdn.jsdelivr.net` seit 2026-08-14 **nicht mehr** — die Sperre ist technisch
erzwungen, nicht nur organisatorisch.

**Nachweis:** Sperrtest am 2026-08-14 — bei blockierten Drittanbieter-Hosts
starten Anmeldung und Dashboard unverändert. Wiederholbare Anleitung:
`vendor/README.md`.

**Noch offen** (Stand 2026-08-14, jeweils als Aufgabe erfasst):

| Ressource | Kontext | Bewertung |
|---|---|---|
| Sentry-Loader (`js-de.sentry-cdn.com`) | Fehlerdiagnose, alle Seiten | Letzte externe Laufzeit-Abhängigkeit im Startpfad. Ausfall ist **nicht** funktionskritisch (im Sperrtest bestätigt). |
| Cropper.js (`cdnjs.cloudflare.com`) | Logo-Zuschnitt, `dashboard.html` | Kein Patientendatenbezug, aber gleicher Anwendungskontext → wird nachgezogen. |
| Google Fonts | Darstellung | Rein gestalterisch; Selbst-Hosting vorgesehen. |
| Stripe (`js.stripe.com`) | Bezahlung | **Bleibt bewusst extern.** PCI-DSS verlangt das Laden aus der Stripe-Domain; Selbst-Hosting wäre ein Verstoß. Kein Patientendatenbezug. |

---

## § 3 Verfügbarkeit & Belastbarkeit (Art. 32 Abs. 1 lit. b/c DSGVO)

### 3.1 Verfügbarkeit
- Supabase: tägliche Backups und Point-in-Time-Recovery **erst mit dem Pro-Tarif**. ⚠️ **Ist 09.12.2026:** Die
  Organisation des Produktprojekts läuft im Free-Tarif — keine Supabase-Sicherung (Management-API: Backup-Liste leer,
  PITR aus). Upgrade vor dem ersten echten Patientendatensatz bzw. ersten Kunden (Entscheidung Melih, Kosten);
  bis dahin ist die SaaS-Datenbank **nicht** gesichert. Eine Sicherung per Dump auf ein Arbeitsgerät ist kein Ersatz (PHI).
- Hetzner VPS: tägliche Snapshots, Aufbewahrung 7 Tage
- Cloudflare/Vercel CDN für statisches Frontend → globale Edge-Verfügbarkeit
- **Keine Abhängigkeit von fremden CDN für Programmcode** (§ 2.3): der Ausfall
  eines Drittanbieters kann die Anwendung nicht mehr startunfähig machen.
  Vor dem 14.08.2026 hätte ein Ausfall von `esm.sh` das Dashboard vollständig
  blockiert — es wäre gar nicht erst geladen worden.
- Status-Monitoring (Uptime Kuma) ab Go-Live
- Die genannten Snapshots und das CDN gelten nur **[SaaS]**.
- **[Box]** `onprem/backup.sh`: Sicherung von Datenbank und Dateiablage mit Rotation; jede Sicherung wird vor dem Schreiben auf das Ziel verschlüsselt (Schlüssel nur bei der Praxis). Vor jedem Update läuft eine Sicherung, ohne Sicherung kein Update. `onprem/restore.sh` prüft vor der Wiederherstellung die Schlüssel-Fingerabdrücke.

### 3.2 Wiederherstellbarkeit
- Backup-Wiederherstellungs-Drill mindestens 1× pro Jahr dokumentiert — **Stand 12/2026:** [Box] Ende-zu-Ende-Wiederherstellung auf einer echten Box am 12.09.2026 geprüft (onprem O-26); ein Drill-Protokoll mit Datum, Dauer und Ergebnis wird ab dem Pilot je Lauf abgelegt; [SaaS] Drill am 09.12.2026 nicht möglich — keine Supabase-Sicherung vorhanden (Free-Tarif, siehe 3.1 und `BACKUP_DRILL_LOG.md`).
- Recovery Time Objective (RTO): ≤ 24 h
- Recovery Point Objective (RPO): [Box] ≤ 24 h (nächtliche Sicherung). [SaaS] **derzeit nicht erreichbar** (keine
  Sicherung, siehe 3.1); Ziel nach Pro-Tarif ≤ 24 h (tägliches Backup), ≤ 5 Min mit PITR (Zusatzoption).

### 3.3 Verschlüsselung
- Transport: TLS für alle Verbindungen (Browser, API, Datenbank)
- Patientenfelder zusätzlich feldverschlüsselt im Backend (`DATA_ENCRYPTION_KEY`); ohne diesen Schlüssel sind die Felder auch aus einer vollständigen Sicherung nicht lesbar
- Ruhende Daten: **[SaaS]** Verschlüsselung der Speicher durch die Anbieter (Supabase, Hetzner); **[Box]** Plattenverschlüsselung (BitLocker/LUKS) liegt bei der Praxis, Praxura empfiehlt sie in der Installationsanleitung (`onprem/KURULUM.md`)

### 3.4 Belastbarkeit / DoS-Schutz
- Cloudflare/Vercel-CDN absorbiert Layer-7-Angriffe
- Rate Limiting auf öffentlichen Endpunkten (60/min Slots, 20/min Booking, 5/10min Verify)

---

## § 4 Verfahren regelmäßiger Überprüfung (Art. 32 Abs. 1 lit. d DSGVO)

- Vierteljährliche Überprüfung der RLS-Policies durch Code-Review
- Penetration-Self-Test bei jedem Major-Release (RLS-Bypass-Versuche)
- TLS-Bewertung über `ssllabs.com` mindestens halbjährlich (Ziel: A+)
- Dependency-Scan via GitHub Dependabot (wöchentlich)
- Jährliche TOM-Aktualisierung
- **Stand 12/2026 (ehrlich):** Die Punkte oben sind als Verfahren festgelegt, Nachweise einzelner Durchläufe sind bisher **nicht** abgelegt. Laufend nachweisbar sind: Pre-commit-Prüfungen (Secrets, Rechte von SECURITY-DEFINER-Funktionen, anon-Spaltenrechte, Tabellenregister), automatische Tests je Änderung, Sicherheitsregister mit Befunden und Status, DSGVO-Gesamtaudit vom 08.12.2026. Ab dem Pilot wird je Durchlauf ein kurzer Nachweis in `compliance/` abgelegt.

### 4.1 Änderungs- und Patchmanagement
- **[SaaS]** Änderungen gehen nach automatischen Tests per Push live (Frontend über Vercel, Backend als Container-Image, Austausch nach ca. 60 Sekunden); eine eigene Staging-Umgebung gibt es nicht. Schemaänderungen nur als nummerierte Migration mit Test in einer Wegwerf-Datenbank.
- **[Box]** Updates automatisch nachts (`praxura-update.timer`, 02:00–04:00) aus den Kanälen `:beta`/`:stable`; vorher Sicherung, bei fehlender Sicherung kein Update; Migrationen laufen vor dem Start der Anwendung, eine fehlgeschlagene Migration verhindert den Start.

---

## § 5 Auftragskontrolle (Art. 28 DSGVO)

- Schriftlicher AVV mit jedem Auftraggeber (siehe `dpa.html`)
- Schriftlicher AVV mit jedem Sub-Prozessor (siehe VVT.md Übersicht)
- Weisungen des Auftraggebers werden ausschließlich über das Dashboard oder per E-Mail an `support@praxura.de` entgegengenommen und schriftlich dokumentiert

---

## § 6 Datenschutz durch Voreinstellungen (Art. 25 DSGVO)

- Privacy-by-Default: Kunden-Booking-Page sammelt nur die für Terminbuchung minimal erforderlichen Felder (Name, Kontakt, Service)
- Standard-Speicherdauer ist **kurz**; Verlängerung nur durch aktive Konfiguration durch den Verantwortlichen
- Kein Tracking-Cookie ohne Consent (TTDSG)

---

## § 7 Löschkonzept

| Datentyp | Speicherdauer | Löschmechanismus |
|---|---|---|
| Session/JWT | bis Logout, max. 7 Tage | Supabase Auto-Expire |
| Server-Access-Log | 14 Tage | Logrotate-Cron |
| `data_access_log` (Patient-Zugriffe) | 12 Monate | tägl. Cron, hardlöschen |
| `ai_audit_log` | 24 Monate | monatl. Cron |
| Patient-Stammdaten | Vertrag + 10 Jahre (Heilberufe) | Soft-Delete + Cron-Hard-Delete nach 10J |
| Abrechnungsdateien (§ 302): Entwurf, unsignierte Datei, verschlüsselte Datei | Entwurf bei Neuerstellung/Storno; unsignierte Datei nach Signatur; verschlüsselte Datei nach Annahme/Quittung | Abrechnungslauf (S-31) |
| Abrechnungsdateien (§ 302): signierte Datei | 8 Jahre ab 31.12. des Einreichungsjahres (§ 147 AO) | gesperrt, danach Löschung |
| Rezept-Scans behandelter Verordnungen (auch Kopie `verordnung_scan`) | 10 Jahre (§ 630f Abs. 3 BGB) | gesperrt, danach Löschung (Löschkonzept); falsch zugeordnete Scans einzeln durch Inhaber oder hochladende Person, mit Grund protokolliert |
| Abrechnungs-PDF (Begleitzettel) | 8 Jahre (§ 14b UStG, § 147 AO) | manuelle Archivierung |
| Inaktives Kundenkonto | Anonymisierung nach 6 Monaten Inaktivität ab Vertragsende | Quartals-Cron |

---

## § 8 Meldepflichten bei Datenpannen (Art. 33 DSGVO)

- Erkennung über Sentry + Server-Log-Anomalien (ab Go-Live)
- Eskalationsweg: Erkennung → interne Bewertung (< 4 h) → Risikoeinstufung → bei Risiko für Betroffene: Meldung an Aufsichtsbehörde **innerhalb 72 h** + Information der Auftraggeber
- Vorlagen und Ablauf siehe `compliance/DATENPANNEN_RUNBOOK.md`

---

### Textvorschlag (legal-de 30.09.2026) — Standortabgleich beim Check-in

> **Status: Vorschlag, noch nicht übernommen** (siehe VVT.md, gleicher Abschnitt).

„Koordinaten werden nicht persistiert und nicht protokolliert."

Technischer Beleg: `POST /api/attendance/check-in` (`api-backend/server.js`) berechnet nur
die Entfernung und schreibt `attendance.check_in_valid` (true/false/NULL); Koordinaten
stehen in keiner Tabelle und in keiner Log-Zeile (kein `console.*` mit lat/lng).

# DSGVO-Gesamtaudit Praxura — 08.12.2026 (Phase B)

> Auftrag Melih (Zettel 07.12., Punkt 3): Datenschutz bewerten, weitere Maßnahmen finden, DSGVO zuerst.
> Methode: sechs Fachagenten nacheinander, nur lesend — `datenschutz-technik` (Code), `datenschutz-dsb`
> (VVT/DSFA/Löschkonzept), `datenschutz-nachweis` (TOM), `datenschutz-recht` (AVV/Drittland/DSE/Werbung/KI-VO),
> `guvenlik` (Sicherheits-Triage, Veto), `legal-de` (juristische Schluss-Ampel). Stichproben selbst nachgeprüft.
> Code-Stand `origin/main` 4373d543. **Keine anwaltliche Freigabe.** Nicht geprüft: Live-Policies (`pg_policies`),
> Proxy-Logs, Azure-Region im Detail, Wirkung der Lösch-Cronläufe, `datenschutz-app.html` vollständig.
> Öffentliches Repo: Sicherheitslücken stehen hier nur als Verweis auf das private Register (`S-xx`).

## Ergebnis in drei Sätzen

Zwei Befunde sind heute Rechtsverstöße: Patientennotizen und Fußbefunde lassen sich überschreiben bzw. endgültig
löschen, obwohl sie Behandlungsdokumentation mit zehnjähriger Aufbewahrungspflicht sind (§630f BGB). Der Rest sind
Nachweis- und Vertragslücken (VVT, DSFA, TOM, AVV, Datenschutzerklärung), die vor dem Pilot bzw. vor dem ersten
Box-Verkauf zu schließen sind. Die technische Basis ist ordentlich: Einwilligungsprüfung beim Mailversand,
KI-Maskierung, Löschung mit Aufbewahrungssperre, Datenexport nach Art. 15/20 sind vorhanden.

Ampel: 🔴 Verstoß im heutigen Betrieb · 🟡 vor erstem zahlenden Kunden / erstem Box-Verkauf · 🟢 später/nur Doku.

## Befunde

| # | Ampel | Befund | Beleg | Norm | Maßnahme | Aufwand |
|---|---|---|---|---|---|---|
| B-01 | 🔴 | `patient_notes`: eine Zeile je Patient, wird überschrieben (keine Historie, kein Verfasser); Inhaber:in kann löschen. TOM 1.3 sichert das sogar zu. | `db/SCHEMA-RLS.sql:1371`, `compliance/TOM.md:60-65` | §630f Abs. 1 S. 2–3, Abs. 3 BGB | Notiz versionieren (Muster Fußbefund) + Verfasser; Löschrecht entziehen; TOM 1.3 im selben Commit anpassen | M |
| B-02 | 🔴 | Fußbefund: alle Versionen eines Eintrags endgültig löschbar, von jeder Praxisrolle; zusätzlich ein zweiter Löschweg (Details privat, **S-82**) | `module/fussbefund.js:1120`, `db/SCHEMA-RLS.sql:1298` | §630f Abs. 3, §630h Abs. 3 BGB; Art. 32 | Löschen durch Storno mit Grund ersetzen; Patienten mit Dokumentation nicht löschbar; `loeschen.js` + `aufbewahrung_sperre` bleiben maßgeblich | S–M |
| B-03 | 🟡 (🔴 falls eine Praxis es nutzt) | Google-Kalender/Meet: Titel und Beschreibung tragen Patientenname, Kontakt und Leistung an Google (nur bei Online-Leistung + verbundenem Google-Konto) | `api-backend/server.js:1216-1234` | Art. 9, 28, 44 ff.; §203 StGB | Titel/Beschreibung ohne Klarnamen, Kontakt, Leistung — nur Terminnummer | S |
| B-04 | 🟡 | AVV-Unterauftragsverarbeiter unvollständig (u. a. Fehlerüberwachung, SMTP-Anbieter, Ops-Projekt), Drittlandangaben zwischen AVV und Datenschutzerklärung widersprüchlich; DSE-Satz „AVV mit allen abgeschlossen“ unbelegt | `compliance/AVV.md:159-166`, `datenschutz.html:97,103,119,127` | Art. 28 Abs. 2–4, Art. 13, 44 ff.; §5 UWG | Liste je Funktion angleichen, Drittlandgrundlage nennen, Satz belegen oder streichen | S |
| B-05 | 🟡 | AVV-Entwurf ohne anwaltliche Prüfung/Unterschrift; gilt ab echten Daten, nicht erst ab Zahlung | `compliance/AVV.md:5-6` | Art. 28 Abs. 3 | Klären, ob Beta-Praxen echte Daten haben; Anwaltsprüfung vor erstem Kunden | M |
| B-06 | 🟡 Verkaufssperre Box | Rollen in der Box (Support-Relay, Updates, Lizenzprüfung, Fernwartung) in keinem Vertrag abgebildet; Datenübernahme-AVV nicht freigegeben | `compliance/AVV-DATENUEBERNAHME.md:5,9` | Art. 26/28; §203 Abs. 3–4 StGB | Rollenmatrix SaaS/Box; Relay technisch ohne Patientendaten erzwingen | M |
| B-07 | 🟡 | VVT fehlt: Mailversand, KI-Antwortentwurf, Fahrtenbuch/GPS, Anamnese/Unterschrift, Terminerinnerung, Kamera/Dokumente, Support-Tickets/Plan-Anfrage (Ops-Projekt) | `compliance/VVT.md` | Art. 30 | Verarbeitungen ergänzen, Ops-Projekt in Prozessorliste | M |
| B-08 | 🟡 | DSFA v1.2 (05.10.) veraltet: KI-Entwurf, Mail mit Gesundheitsbezug, GPS (Beschäftigte), Anamnese-Unterschrift; Mehrstandort-Neubewertung ausgelöst | `compliance/DSFA.md:10,17-27,79-80` | Art. 35 | DSFA v1.3 mit Addendum | M |
| B-09 | 🟡 | Support-Tickets (Ops-Projekt): keine Löschfrist, nicht in Auskunft/Löschung | `api-backend/dsgvo/loeschen.js`, `routes/support.js` | Art. 5 Abs. 1 e, 15, 17 | Löschfrist + Ablauf im Runbook | S–M |
| B-10 | 🟡 | DSB-Prüfvermerk (11.06.) veraltet; DSFA-Pflicht kann DSB-Pflicht auslösen | `compliance/DSB_PRUEFVERMERK.md` | §38 Abs. 1 BDSG | Neu prüfen | S |
| B-11 | 🟡 | TOM: nicht nach SaaS/Box getrennt; Box-Backup, Verschlüsselung at rest, Patch-Prozess fehlen; Standortaussage 1.4 widerspricht 1.3; Prüfverfahren §4 ohne Nachweise | `compliance/TOM.md:34-38,84,231-257` | Art. 5 Abs. 2, 32 | TOM in Teil A (beide) / B (SaaS) / C (Box); Nachweise ablegen oder als „geplant“ führen | M |
| B-12 | 🟡 | Fehlende Nachweisdokumente: Rechtekonzept (Rolle × Tabelle × Recht), Wiederherstellungsprotokoll, Schlüsselverzeichnis, Sub-Prozessor-Liste mit AVV-Stand | `compliance/` | Art. 5 Abs. 2, 32 | Je eine Seite; Rechtekonzept zuerst | M |
| B-13 | 🟡 | Öffentliche Patientensuche nimmt Name/Geburtsdatum noch über einen GET-Übergangsweg an (URL-Logs) — **S-84** | `api-backend/server.js:3966` | Art. 32 | GET-Weg entfernen, POST bleibt (Frontend nutzt nur POST) | S |
| B-14 | 🟡 | KI-Antwortentwurf: Kennzeichnung erscheint erst nach dem Einfügen | `module/anfrage-nachricht.js:172,245`, `module/ki-client.js:204` | Art. 50 Abs. 2 KI-VO | Etikett „KI-Entwurf“ fest am Textfeld | S |
| B-15 | 🟡 | Eigene B2B-Akquise (Lead-Suche): Praxura ist Verantwortlicher für gefundene Geschäftskontakte; Zugangsfrage privat **S-83** | `api-backend/server.js:817` | Art. 14, 30; §7 UWG | VVT-Eintrag + Art.-14-Information oder Funktion einstellen | S |
| B-16 | 🟡 (entschieden) | Standort-Trennung nur in der Anwendung, RLS trennt je Praxis | `db/SCHEMA-RLS.sql:1363-1369`, `dashboard.js:1473` | Art. 25, 32 | Kein Verkauf an Mehrstandort-Praxen vor RLS-Lösung (Phase I) | L |
| B-17 | 🟢 (entschieden) | Lesezugriffe direkt aus dem Browser erscheinen nicht im Zugriffsprotokoll (als DSFA-Risiko R17 geführt) | `api-backend/_lib/access-log.js:109-160` | Art. 5 Abs. 2 | Optional Ereignis „Akte geöffnet“ übers Backend (nur IDs); in TOM als Nachweis, nicht als Kontrolle | M |
| B-18 | 🟢 | Kleinigkeiten: Anmeldetoken beim OAuth-Start in der URL (bewusster Restpunkt), ungenutzter Rezept-Zwischenspeicher im `sessionStorage`, TOM nennt Passwortlänge nicht (umgesetzt: 12 Inhaber / 8 Mitarbeitende, `api-backend/lib/passwort-regel.js:8-9`), falscher Runbook-Verweis, Blog-Formulierung „DSGVO-konform“ im Kontext prüfen | — | Art. 32; §5 UWG | Doku/Aufräumen | S |

**Bestehende offene Sicherheitspunkte mit Datenschutzbezug** (Details privat): S-54, S-55, S-68 (Modulrechte außer
Abrechnung), S-72, S-74, S-75, S-80. Sie werden im Register geführt, nicht hier.

## Widerlegt bzw. erledigt

- Token-Vergleich der Patientenlinks: nutzt `crypto.timingSafeEqual` mit Längenprüfung (`api-backend/booking/status.js:24-28`).
- Widerspruch TOM ↔ Modulrechte bei Abrechnung: TOM stimmt; die §302-Tabellen hängen am Modulrecht `abrechnung`
  (`db/SCHEMA-RLS.sql:346-397`). Der Registereintrag ist an dieser Stelle veraltet.
- `praxura_betrieb` ohne Personenbezug (nur Marker), kein Eintrag in `klassifikation.js` nötig.
- `index-old.html` wird nicht ausgeliefert (`.vercelignore`).

## Positiv

Einwilligungsprüfung bei Terminerinnerung/Sondertag (`api-backend/lib/terminerinnerung.js`), Mail-Versandprotokoll
mit HMAC, Server-Logs ohne Patientendaten, Sentry-Scrub-Test, KI-Gateway mit Namensmaskierung, Löschung mit
`aufbewahrung_sperre` und Bann statt Löschen von Konten, Export nach Art. 15/20 (`/api/dsgvo/export`).

## Fix-Reihenfolge (jede Stufe eigene Phase mit GO)

1. **Beta-Fakten klären** (Kemal): echte Patientendaten in Beta-Praxen? unterschriebener AVV? Google verbunden?
   → entscheidet, ob B-03/B-04/B-05 rot werden.
2. **B-02 / S-82**: Löschen von Fußbefund und dokumentierten Patienten sperren (nicht umkehrbarer Schaden zuerst).
3. **B-01**: Notiz versionieren + Verfasser, TOM 1.3 im selben Commit.
4. **B-03**: Kalender/Meet ohne Klarnamen, Kontakt, Leistung.
5. **B-04**: Datenschutzerklärung und AVV-Liste korrigieren.
6. **B-13 + B-14**: GET-Weg entfernen, KI-Etikett fest.
7. **B-07 … B-12**: VVT, DSFA v1.3, DSB-Vermerk, Ticket-Löschfrist, TOM-Gliederung, Nachweisdokumente — vor dem Pilot.
8. **B-06**: Box-Paket vor erstem Verkauf (Rollenmatrix, AVV-Set, TOM Teil C).

## Offene Entscheidungen

- **Kemal**: AVV-Datenübernahme freigeben; Beta-Fakten (Stufe 1).
- **Melih/Kemal**: Support-Relay der Box technisch ohne Patientendaten erzwingen (dann keine Auftragsverarbeitung, K10)
  oder Freitext zulassen und AVV schließen — Empfehlung: technisch erzwingen.
- **Melih/Kemal**: Google Meet für GKV-Videotherapie nicht anbieten (nur gelistete Videodienste nach den
  §125-Verträgen; Listung von Meet ungeprüft). Für Privat/Selbstzahler nur mit Workspace-AVV der Praxis.
- **Melih/Kemal**: Notiz als Behandlungsdokumentation führen (Empfehlung).
- **Melih**: Lead-Suche (B-15) weiterführen? Dann VVT + Art.-14-Information, keine Kaltmails.
- **Anwalt** (Angebot einholen): AVV-Set der Box, Tragfähigkeit des AVV-Entwurfs für die Beta,
  §203-Abs.-4-Kette für SMTP und Fehlerüberwachung.

**Neu geöffnet (eng):** Die Aufbewahrungsentscheidung in `compliance/LEGAL_DECISIONS.md` ging davon aus, dass Trigger
die Dokumentation vor Änderung schützen. Tatsächlich gibt es nur einen Versionier-Trigger beim Einfügen
(`db/SCHEMA-RLS.sql:9646`). Diese neue Tatsache trägt B-01 und B-02.

## Zu aktualisierende Dokumente

`compliance/VVT.md` · `compliance/DSFA.md` (v1.3) · `compliance/DSB_PRUEFVERMERK.md` · `compliance/TOM.md`
(Teil A/B/C, 1.3/1.4, §3, §4) · `compliance/AVV.md` · `datenschutz.html` · `compliance/DATENPANNEN_RUNBOOK.md`
(Art. 15/17 inkl. Tickets) · `compliance/LEGAL_DECISIONS.md` (Neuöffnung, KI-Etikett, Meet) · privates
Sicherheitsregister (S-82 … S-84, S-68-Nachtrag) nach Freigabe.

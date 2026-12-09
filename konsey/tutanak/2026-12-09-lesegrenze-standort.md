# Konsey Kararı — Lesegrenze zwischen Standorten vor Physio-Pilot P1 (Ops #403)
Tarih: 2026-12-09 · Oturan üyeler: legal-de, guvenlik, db-ustasi, fonksiyon-ustasi, onprem, deger-mi, muhalif
(nacheinander, Budget). Kör-nokta-Runde mit legal-de (Widerspruch muhalif ↔ Bedingung 5).

## Rahmen
SORU: Vor dem Start der ersten Praxis mit zwei Standorten (Physio-Pilot P1, ein Inhaber): Dürfen Mitarbeitende von
Standort A Patient:innen/Termine/Verordnungen von Standort B lesen — und wie wird die Grenze gezogen?
BAĞLAM: Standorttrennung ist ein Anwendungsfilter (`bizScope` + Teilen-Schalter `data_sharing_settings`, Zeilen ohne
Standort überall sichtbar; Kalender Woche/Monat filtert immer auf den aktiven Standort über `termineDesStandorts`).
RLS für Mitarbeitende prüft nur „selber Inhaber“. Neubewertung war am 28.08.2026 an „erster Kunde mit mehreren
Standorten“ gebunden — P1 ist dieser Fall (Beta, unbezahlt).
SEÇENEKLER: A) Anzeigefilter bleibt, Praxis dokumentiert ihre Entscheidung. B) RESTRICTIVE-RLS für `employee` auf
allen Tabellen mit Patientenbezug. C) RLS nur auf `leads`/`bookings`/`prescriptions`.
ON-PREM ETKİSİ (onprem): A hayır. B/C: Schema per Migration, Box gleich.
GERİ DÖNÜŞ: A falsch → Mitarbeitende lesen per direkter API-Abfrage andere Standorte; B falsch → Listen leer,
Fristwarnungen fallen aus (Fehlerklasse 12.08.).

## KARAR
**A — Anzeigefilter bleibt, keine RLS-Standortgrenze, keine Schatten-Policy.** Für P1 jetzt: (1) Vorlage
`compliance/vorlagen/STANDORT-SICHTBARKEIT-ENTSCHEIDUNG.md` (Kenntnisnahme „nur Anzeigefilter, technisch gesperrt ist
nur die Grenze zu anderen Praxen“, Teilen-Schalter je Bereich mit Grund, Dienstanweisung, Empfangsregel); legal-de
prüft vor erster Nutzung, P1 unterschreibt vor Start. (2) Kalenderbeschreibung vereinheitlicht: Kalender zeigt immer
den gewählten Standort (der Einstellungs-Hinweis behauptete das Gegenteil). (3) `compliance/DSFA.md`: Regel „kein
Verkauf an Mehrstandort-Praxen ohne RLS (B-16)“ bleibt, Pilotausnahme für P1 bis **30.06.2027** bzw. bis zum ersten
zahlenden Vertrag. (4) Ops-Karte „B-16 RLS-Standortgrenze“ mit den db-ustasi-Fakten. (5) Auslöser dort prüfbar
machen, wo sie entstehen (muhalif): Ops-Schalter „mehrere Standorte“ nur mit Vermerk zur unterschriebenen Vorlage;
Warnung im SaaS-Cockpit bei „mehrere Standorte + Empfangskonto“; Hinweis in der App (SaaS und Box) beim Anlegen
eines Empfangskontos in einer Praxis mit mehreren Standorten — als eigene Karte, fertig vor P1-Start.
**B wird Pflicht (fertig vor Unterschrift)** bei: erstem zahlenden Mehrstandort-Vertrag (auch P1), Wunsch einer Praxis
nach echter Trennung, oder Standorten mit verschiedenen Inhabern unter einem Konto (dann eher getrennte Konten).
C wird nicht gebaut. Unsere Texte (TOM, AVV, Leistungsbeschreibung, Onboarding) versprechen nie „Daten getrennt“.

## Gerekçe
Entscheidend war legal-de: Alle Standorte gehören einem Verantwortlichen; Lesen über Standorte ist weder Übermittlung
noch Offenbaren (§ 203 Abs. 3 StGB), die Zugriffsordnung ist Organisationsentscheidung der Praxis (Art. 32 Abs. 4).
Das echte Risiko ist ein falsches Versprechen, nicht die fehlende Sperre. db-ustasi/deger-mi: B heißt ~40 Tabellen,
21 davon mit zweiter, widersprüchlicher Standortquelle — 4–6 Tage mitten in der Pilotarbeit, ohne Kundenbedarf.

## Ödün verilenler
Mitarbeitende von P1 können mit eigenem Zugang per direkter API-Abfrage Daten des anderen Standorts lesen; das fällt
nicht auf (Direktzugriffe nicht in `data_access_log`, DSFA R17). Wir tragen das bewusst bis zum ersten zahlenden
Mehrstandort-Vertrag.

## Uzlaşma
A für den Pilot (alle Sitze). C ist Scheinsicherheit (legal-de, guvenlik, deger-mi). Mandantengrenze Praxis↔Praxis
unberührt (guvenlik). Schatten-Policy nicht bauen: auf der Box blind (`log_min_messages=fatal`), niemand liest das Log
(K10), Kosten je gelesener Zeile (onprem, db-ustasi).

## Anlaşmazlık
Bedingung „Empfang darf nicht `employee` sein“ (legal-de, 1. Runde) ↔ muhalif: Seit O-33 ist ein Empfangskonto
(`employee`, `ist_behandler = false`) ein freigegebenes, kostenloses Merkmal — der Auslöser entsteht per Klick.
Aufgelöst in der Kör-nokta-Runde: legal-de ändert die Bedingung — ein Empfangskonto macht B **nicht** zur Pflicht
(B trennt Standorte, nicht Rollen); stattdessen Empfangsregel in der Vorlage + Hinweise an der Entstehungsstelle.

## Kör noktalar
- `compliance/DSFA.md:84` verbot Verkauf an Mehrstandort-Praxen ohne RLS — ohne Pilotausnahme hätte P1 der eigenen
  DSFA widersprochen (fonksiyon-ustasi, deger-mi).
- Der Einstellungs-Hinweis behauptete „Kalender immer standortübergreifend“; der Code filtert immer auf den Standort.
- Nebenfund guvenlik: bookings-Altpolicy ohne Mandantenbezug (fremde Kalender beschreibbar) → Ops #414, am selben Tag
  mit `0171` behoben und live geprüft.
- Auslöser „Einzelstandort-Kunde bekommt später zweiten Standort“ war nicht abgedeckt (muhalif) → Punkt (5).

## Uygulama — builder'a
- [x] Vorlage `compliance/vorlagen/STANDORT-SICHTBARKEIT-ENTSCHEIDUNG.md` — K1 (legal-de geprüft 09.12.2026, sechs Textänderungen eingearbeitet)
- [x] Einstellungs-Hinweis Kalender + Beschreibung „Aktivitäten“ korrigiert (`dashboard.html`, `dashboard.js`) — K0
- [x] `compliance/DSFA.md` Pilotausnahme mit Ablauf 30.06.2027 — K0
- [x] `compliance/LEGAL_DECISIONS.md` Eintrag — K0
- [ ] Ops-Karte B-16 RLS-Standortgrenze (Fakten db-ustasi) — K0
- [ ] Ops-Karte „Auslöser an der Entstehungsstelle“ (Ops-Schalter-Vermerk, Cockpit-Warnung, App-Hinweis Empfangskonto), vor P1-Start — K2
- [ ] P1: Vorlage vor Start ausfüllen und unterschreiben lassen (Kemal/Melih) — K0

## Backlog (karara dahil DEĞİL)
- Kalender (`termineDesStandorts`) und Warteliste-Seite folgen nicht dem Teilen-Schalter → Ops #411 (6b).
- „Empfang liest klinische Dokumentation“ (Art. 5 Abs. 1 lit. c) — eigene Rollenfrage, DSFA-Neubewertungspunkt.
- owner_id auf `bookings` NOT NULL (zweistufig) — db-ustasi-Vorschlag aus #414.

## Sert veto varsa
Keins. guvenlik: keines der vier Veto-Themen berührt (Mandantengrenze bleibt). onprem: G1/G2/G3/G8 nicht berührt.

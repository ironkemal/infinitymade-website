# Konsey Kararı — Partner-API für Drittanbieter (Phase H)
Tarih: 2026-12-09 · Oturan üyeler: onprem, guvenlik, legal-de, deger-mi, muhalif (nacheinander, Budget).
`fonksiyon-ustasi` nicht einzeln befragt: Bestandsfakten kamen von onprem/deger-mi (kein iCal-Feed im Code, nur
`api/demo-booking.js` erzeugt .ics; öffentliche Buchungsseite, Widget und `booking_requests`-Ablauf vorhanden).

## Rahmen
SORU: Partner-API jetzt bauen, verkleinert bauen oder zurückstellen?
SEÇENEKLER: A) SaaS-v1 voll (API-Schlüssel je Praxis, Profil/Leistungen, freie Slots, Terminanfrage, Rate-Limit,
Audit, iCal). B) Nur iCal-Feed „belegt“ je Behandler. C) Zurückstellen bis erster konkreter Partner.
ON-PREM ETKİSİ (onprem): A evet (Box-Pfad über Merkez) · B şartlı hayır · C hayır.

## KARAR
**C — zurückgestellt, nichts gebaut.** Weder A noch B. Auslöser zum Wiederöffnen: **erste schriftliche
Partneranfrage, die eine Praxis haben will** → neuer Konsey mit Scope-Liste und Abnahmekriterien (fremde Praxis →
403, Schlüssel-Widerruf wirkt sofort). Bindende Leitplanken für diesen Fall: (1) Box-Pfad nur über das verschlüsselte
Anfrage-Postfach O-166 — kein zweiter Relay, kein eigener Klartext-Endpunkt am Merkez; die Partner-API wird ein
weiterer Nutzer von O-166; (2) Vorbedingung S-54 und S-55 (Eingangstür Terminanfrage) geschlossen; (3) nur inbound
(Anfrage an die Praxis), keine Rückmeldung von Patientendaten an den Partner; (4) keine öffentliche API-Dokumentation
vorab (wäre ein Versprechen an Dritte), Bedrohungsmodell nur in `guvenlik/`.

## Gerekçe
Alle fünf Stimmen C. Entscheidend: onprem ⛔ G1 für den Box-Pfad von A (Patientendaten durch Merkez; einzige legitime
Leitung O-166 ist noch offen), und A wäre für SaaS gebaut, das laut K1 nicht verkauft wird. deger-mi: A 8–12 Tage
builder + 300–900 € Anwalt (legal-de), verdrängt die Box-Abnahmen, die einzige Strecke zum ersten zahlenden Kunden.

## Ödün verilenler
Kein Partner kann sich heute technisch anbinden. Interessenten bekommen Buchungsseite/Widget — das gilt **nur für
SaaS**; ein Box-Kunde ist von außen heute gar nicht buchbar, solange O-166 offen ist (muhalif).

## Uzlaşma
C von allen; A nicht auf Vorrat; B nur, wenn jemand es konkret will.

## Anlaşmazlık
Klein, nicht entscheidungsrelevant: deger-mi würde beim Auslöser zuerst B „über Merkez“ bauen; onprem/legal-de: ein
iCal-Feed wird nur von der Box selbst ausgeliefert (nie über Merkez), funktioniert nur bei internetfähiger Box.
guvenlik erlaubt eine Schnittstellenbeschreibung im öffentlichen Repo, legal-de nicht → strengere Fassung gilt (keine).

## Kör noktalar
muhalif: Das Gesamt-GO vom 08.12. listet Phase H „ohne Rückfrage“ — ohne Eintrag hier hätte die nächste Goal-Sitzung
A trotzdem gebaut. Deshalb Eintrag in KARARLAR, Plan und Ops. Und: O-166 blockiert Box-Kunden schon heute, mit oder
ohne Partner.

## Uygulama — builder'a
- [ ] Nichts bauen. Eintrag KARARLAR + Plan (Abschnitt GESAMTABSCHLUSS) + Ops-Karte mit Auslöser — K0

## Backlog (karara dahil DEĞİL)
- O-166 (verschlüsseltes Anfrage-Postfach): Entscheidung/G1-Ausnahme mit Kemal — blockiert öffentliche Buchung für
  Box-Kunden (onprem-Register „offen“). Ob vorziehen: deger-mi beim nächsten Box-Sprint.
- S-54/S-55 schließen (Terminanfrage: Herkunft vom Client gemeldet; Limit nur pro IP/Prozess).

## Sert veto varsa
onprem ⛔ G1 nur gegen den Box-Pfad von A. Umweg: O-166 als einzige Leitung (siehe KARAR).

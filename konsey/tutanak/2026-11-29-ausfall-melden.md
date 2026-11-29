# Konsey Kararı — Kurzfristigen Ausfall melden, wenn die Praxisleitung nicht erreichbar ist
Tarih: 2026-11-29 · Oturan üyeler: guvenlik · legal-de · db-ustasi · onprem · physio · fonksiyon-ustasi · muhalif · deger-mi (Runde 2: guvenlik, legal-de, onprem, db-ustasi)

**Frage:** Wie erfasst eine Physio-Praxis einen kurzfristigen Ausfall, wenn die Leitung nicht erreichbar ist? Optionen: A nur Inhaber (mobil) · B enge Funktion „Ausfall melden“ · C eigene Meldetabelle · D allgemeines Schreibrecht auf `time_offs`.
**Anlass:** Melih delegiert die Entscheidung; Vorgaben: an den Öffnungszeiten der Praxis orientieren, Datenbank und alle anderen Systeme schützen. Kein Praxispartner verfügbar, der Ablauf ist eine **Annahme**.
**ON-PREM ETKİSİ (onprem):** Nein. Personaldaten bleiben in der jeweiligen Datenbank, keine Patientendaten an uns, kein neuer Dienst, keine neue Env (G1/G8 eingehalten).
**Verhältnis zum 24.11.2026:** Der Beschluss bleibt unverändert (`owner_all` + `self_select`). B ist kein Tabellenrecht, sondern eine einzelne geprüfte Serveraktion.

## KARAR
**B in kleiner Version, ausgeschaltet ausgeliefert und erst nach der RLS-Schließung freigeschaltet. Bis dahin gilt A.** C und D werden nicht gebaut.

1. **Wer:** eigenes Modulrecht, standardmäßig aus, nur als ausdrückliche Einzelfreigabe durch den Inhaber (keine Gruppenfreigabe). Melder und Zielperson sind aktiv, nicht ausgetreten und gehören zum selben Mandanten. Weil `time_offs` personenweit sperrt, braucht der Melder das Recht an **allen** zugeordneten Standorten der Zielperson. Ohne Standortzuordnung wird abgelehnt. V1: Inhaber ist kein Ziel, keine Selbstmeldung.
2. **Welcher Tag (Öffnungszeiten):** Der Server bietet höchstens zwei Tage an: **heute**, solange das Arbeitsfenster der Person noch läuft oder bevorsteht, und ihren **nächsten Arbeitstag**. Beides nur an offenen Praxistagen. Grundlage sind Arbeitsfenster der Person, Standortplan, `closed_days` und `custom_days` in `Europe/Berlin`. Die Arbeitszeiten des Inhabers gelten **nicht** als Öffnungszeiten. Feiertage wirken nur, wenn sie eingetragen sind. Suche begrenzen; bei unklaren Daten abbrechen („Nicht gespeichert, Leitung anrufen“). Der Melder bestätigt Name, Datum und betroffene Standorte. Die Uhrzeit begrenzt den Schaden, sie ist **keine Sicherheitsgrenze**.
3. **Was:** ganzer Tag, `type='abwesend'` ausdrücklich gesetzt (additive CHECK-Erweiterung), `reason` und `note` leer. Nie der Standardwert `urlaub`. Die Anzeige in Urlaubsliste und Überblick wird vorher angepasst. Der Inhaber kann später korrigieren, muss aber nichts einordnen.
4. **Wie:** Eine Express-Route prüft die Anmeldung (Akteur nie aus dem Body) und berechnet die Tage. Eine DB-Funktion prüft Akteur, Mandant, Status, Standorte, Recht, Tagesgrenzen und Limits **erneut**. Sie schreibt Eintrag und Protokoll in **einer** Transaktion; scheitert das Protokoll, wird nichts gespeichert. `search_path=''`, kein EXECUTE für `PUBLIC`/`anon`/`authenticated`. Lock vor den Prüfungen, partieller UNIQUE nur für Meldungen, Limits je Melder und Mandant. Die Wiederholungssperre kommt aus dem Protokoll, gilt auch nach dem Löschen, und nur der Inhaber kann sie aufheben. Kein Direktschreiben als Rückfall.
5. **Technische Freischaltung:** Die additive Migration (derzeit frei: 0137) entzieht EXECUTE auch `service_role`. Erst die spätere RLS-Migration erteilt es, zusammen mit den geschlossenen Policies.
6. **Nach der Meldung:** Die Person ist sofort online nicht mehr buchbar. Danach erscheint eine Anrufliste nur mit Terminen **ab jetzt**, laufende sind markiert. Keine automatische Absage, kein Vertretungsvorschlag, kein Umplanungs-Assistent für Nicht-Inhaber.
7. **Inhaber:** Der Hinweis „Abwesenheit prüfen“ mit Person, Tag, Melder und Uhrzeit bleibt bis `approved_at`. Der Text heißt „geprüft“, nicht „genehmigt“. Neue Spalten `gemeldet_von` (FK SET NULL) und `gemeldet_am`; `gemeldet_von` wird bei der Prüfung, spätestens nach 12 Monaten geleert. **Korrigieren und löschen kann nur der Inhaber.**
8. **Protokoll:** Zeit, Melder-, Inhaber-, Standort-, Eintrags- und Betroffenen-ID, Aktion, Zieltag und technische Pflichtwerte. Kein Grund, Typ, Name, Freitext, keine IP, kein User-Agent. 12 Monate, nur für Nachweis, Sperre und Missbrauchsprüfung, ohne Auswertung; Einsicht nur Inhaber. Auskunft an Melder und Betroffene, Löschlauf, VVT und TOM vor der Freischaltung ergänzen.
9. **Wortlaut:** „Abwesenheit eintragen“, „Für Termine gesperrt“, „Ersetzt keine Krankmeldung. Bitte keine Gründe erfassen.“ Nicht: „krankgemeldet“, „Ausfallquote“, „unentschuldigt“, „Fehlzeit“.

**Bis zur Freischaltung (A):** Die Leitung trägt mobil ein. Die Praxis legt eine Telefonkette mit Vertretung fest. **Das Inhaberkonto wird nie geteilt.** Auf der Box geht das unterwegs nur per VPN oder im Internetmodus. Ist niemand erreichbar, bleibt der Tag online buchbar; diese Restlücke ist der Praxis zu nennen. `68cb1733` wird nicht zurückgerollt.

## Gerekçe
B schließt als einzige Option die Lücke, ohne das Schreibrecht zu öffnen. `guvenlik`, `legal-de` und `db-ustasi` wollen B erst nach der RLS-Schließung freischalten, weil sich die Regeln sonst umgehen ließen; für `legal-de` ist eine frühere Freischaltung ein Veto. Express + DB-Funktion statt direkter RPC: `guvenlik` und `onprem` bestätigen diesen Weg als vetofrei. Er vermeidet eine zweite Öffnungszeitenlogik in SQL und bleibt trotzdem atomar. `abwesend` statt `NULL`: Der Wert ist eindeutig, ältere Oberflächen zeigen sonst „null“ oder „frei“, und `db-ustasi` bestätigt die Verträglichkeit. Höchstens zwei Tage zur Auswahl lösen auch den Anruf am Nachmittag für den nächsten Tag.

## Ödün verilenler
- Bis zur RLS-Schließung gibt es keinen Meldeweg für den Empfang.
- V1 ohne mehrtägige, halbe oder „ab jetzt“-Ausfälle, ohne Selbstmeldung und ohne Vertretungsvorschlag.
- Eine Fehlmeldung bleibt bis zur Korrektur durch den Inhaber online wirksam.
- Geschätzter Aufwand (`deger-mi`): 2–3 Tage plus 0,5 Tage Melih; die Auflagen der zweiten Runde sind darin nicht neu geschätzt.

## Uzlaşma
Niemand will D oder C. Der Typ wird ausdrücklich gesetzt, nie `urlaub`. Kein Grund. Die personenweite Sperre über Standorte muss geprüft werden. Der Inhaber prüft nach, und vor der Freischaltung braucht es Negativtests.

## Anlaşmazlık
- **Rücknahme:** `muhalif` wollte 15 Minuten für den Melder; `guvenlik` (V1 nein, kein Veto), `physio` und `deger-mi` wollen nur den Inhaber. → nur Inhaber, dafür Bestätigung mit Name und Datum.
- **Typ:** `muhalif`, `physio` und `guvenlik` hielten `NULL` für ausreichend, `legal-de` nach Korrektur der Anzeigen ebenfalls. → `abwesend` erfüllt alle rechtlichen Auflagen und ist robuster.
- **Schnittstelle:** `db-ustasi` übernahm in Runde 2 die direkte RPC, `guvenlik` hält sie nicht mehr für nötig. → Kombination; die DB prüft Tagesgrenzen trotzdem erneut.
- **Zeitpunkt von `68cb1733`:** `muhalif` wollte den Push erst mit B, `deger-mi` unabhängig davon. Der Commit war während der Beratung bereits ohne ausdrückliches GO auf `origin/main`. Laut `onprem` nicht zurückrollen.

## Kör noktalar
- Der RLS-Entwurf ließ die Mandantenprüfung von `owner_id` fallen; auch `business_id` war nicht geprüft. Entwurf korrigiert (siehe unten).
- Das Speichern der Berechtigungen entfernt Einzelfreigaben, die nicht in `RBAC_MODULES` stehen. Ein altes `:stable`-Frontend würde das neue Recht entziehen.
- Die Verfügbarkeitssuche des Serienvorschlags erkennt eintägige Abwesenheiten möglicherweise nicht (`server.js`, Vergleich Zeitstempel/Datum). `abwesendAm()` nutzen.
- Ausgabe von Teamdaten in der Oberfläche musste vor B gehärtet werden (siehe unten).

## Uygulama — builder'a
- [ ] Ausgabe von Teamdaten: Abschlussprüfung durch `guvenlik`, **Voraussetzung für B** — K2
- [x] RLS-Entwurf korrigieren, isolierter Policy-Test — K3 (von `guvenlik` bestätigt, keine Live-Freigabe; vor Live: volle Kette und Altzeilenprüfung mit GO)
- [ ] Serienvorschlag: Abwesenheit über `abwesendAm()` prüfen, Test für eintägigen Ausfall — K1
- [ ] Anzeigen für Typ `abwesend` und leeren Typ (Urlaubsliste, Überblick) — K1
- [ ] Additive Migration (0137): CHECK, Spalten, partieller UNIQUE, DB-Funktion **ohne** EXECUTE; volle Kette, Negativtests, Zähler; Live nur mit GO — K4
- [ ] Express-Route und Tagesberechnung; Tests für Schließ-/Sondertage, Sommerzeit, Mitternacht, zwei Standorte — K3
- [ ] Modulrecht inkl. `RBAC_MODULES` und Speichertest; Oberfläche, Anrufliste, Prüfhinweis — K3
- [ ] DSGVO: Klassifikation, Auskunft, Löschlauf, VVT, TOM, Informationstexte; ggf. Betriebsrat der Praxis — K3
- [ ] O-222 (Revisionsabgleich) — K3, **zwingend vor der RLS-Migration**
- [ ] `:stable` mit Frontend und API derselben Revision, 72 h Soak, danach RLS-Migration mit EXECUTE (nächste freie Nummer, eigenes Release, GO) — K4
- [ ] Erst danach das Recht vergeben; vorher Mitarbeitertest auf SaaS und Box, auch mit RPC-Ausfall

## Backlog (karara dahil DEĞİL)
- Partnerfrage zu #25: „Wer darf morgens Ausfälle melden, wenn Sie nicht erreichbar sind?“
- Der Dialog „Abwesenheit eintragen“ im Kalender setzt keinen Typ und zählt dadurch als Urlaub (von `muhalif` und `db-ustasi` am Code belegt).
- Umplanungs-Assistent: Standort- und Jetzt-Filter.
- Mehrtägige Ausfälle und Erinnerung „Morgen weiter abwesend?“, wenn P1 sie braucht.

## Sert veto varsa
- **guvenlik:** RLS-Entwurf ohne `owner_id`-Prüfung → korrigiert, Veto aufgehoben. D → nicht gebaut.
- **legal-de:** D und jede Freischaltung von B vor der RLS-Schließung → technisch über EXECUTE gesperrt.
- **onprem:** kein Veto.

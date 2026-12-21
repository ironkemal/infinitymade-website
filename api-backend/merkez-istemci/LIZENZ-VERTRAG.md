# Lizenz v1 — Schnittstellenvertrag Merkez ↔ Box ↔ Ops

**Stand:** 06.12.2026 · **Status:** Melih hat abgenommen (08.12.2026), Abnahme Kemal offen · **Grundlage:** Konsey `konsey/tutanak/2026-12-05-musteri-lisans-portal-sunucu.md` (+ Nachtrag SEPA)

Eine Seite, damit Merkez (Kemal/Claude) und Box (Melih) unabhängig bauen können. Was hier steht, gilt für beide Seiten; Änderung nur über diese Datei.

## 1. Wer besitzt was
| Daten | Eigentümer | Andere Seiten |
|---|---|---|
| Lizenz (Paket, Behandler-Grenze, Laufzeit, Stand) | **Merkez `boxes`** | Ops liest/schreibt nur über die Admin-Brücke, Box nur lesend über §3 |
| Kunde, Vertrag, Angebot, Rechnung | Ops | Merkez kennt nur `box_id` |
| Patientendaten, Anzahl Behandler:innen | Box | **verlassen die Box nie** (G4) |
| Zahlung | Bank (SEPA-Lastschrift) + Buchhaltung | kein Stripe, kein Webhook in v1 |

## 2. Das Lizenzdokument
Merkez signiert mit eigenem **Ed25519-Schlüssel** (neu, nur für Lizenzen; privat nur auf Merkez, Datei 0600, verschlüsselte Offline-Kopie). Der öffentliche Schlüssel wird als **Code-Konstante ins Box-Image eingebaut** (`api-backend/merkez-istemci/lizenz-schluessel.js`, Format `kid=base64url(SPKI-DER)`, mehrere kommagetrennt erlaubt → Schlüsselwechsel ohne Ausfall). **Keine Umgebungsvariable** (onprem 06.12.2026): was die Praxis per `.env`/Compose ändern kann, würde ihr erlauben, sich selbst eine Lizenz zu signieren; `tools/check-onprem.sh` lehnt `LIZENZ_PUBKEY`/`LIZENZ_SPERREN` in Compose/`.env.template` ab.

```json
{
  "v": 1,
  "box_id": "<aus dem Box-Schlüssel, wie heute>",
  "paket": "solo | praxis | team",
  "max_behandler": 3,
  "stand": "aktiv | mahnung | beendet",
  "gueltig_bis": 1767225600,
  "ausgestellt": 1764547200,
  "pruefen_bis": 1767139200,
  "lizenz_nr": 7
}
```
- Zeiten = Unix-Sekunden (wie überall in Merkez).
- `gueltig_bis` = **Vertragsende** (aus Ops, von Hand gesetzt). Nicht das Ende einer bezahlten Periode: Zahlungsverzug läuft nur über `stand=mahnung`, nie über `gueltig_bis` (Kemal 06.12.2026: „komplett nur lesen erst nach Vertragsende“).
- `max_behandler` im Beispiel ist nur ein Beispielwert; die Zahl je Paket (Solo 1 · Praxis bis 5 · Team bis 10) setzt Merkez.
- `pruefen_bis` = `ausgestellt + 30 Tage`. Danach 14 Tage Toleranz (§4).
- `lizenz_nr` steigt bei jeder Änderung; die Box nimmt nie eine kleinere Nummer an (kein Zurückspielen alter Lizenzen).
- Übertragung als Umschlag, damit nicht kanonisiert werden muss:
  `{ "lizenz": "<base64url der JSON-Bytes>", "sig": "<base64url Ed25519 über genau diese Bytes>", "kid": "<Schlüssel-ID>" }`
- Unbekannte Felder ignoriert die Box; unbekanntes `v` → Lizenz verwerfen, alte behalten.

## 3. Endpunkt `POST /v1/lizenz/erneuern`
- Signierte Anfrage der Box wie `/v1/ki/jeton` (`signiereAnfrage`, `X-Praxura-*`-Kopf, Nonce). Body: `{ "lizenz_nr": <aktuell bekannte> }`. **Keine** Behandler-Zahl, keine Nutzerdaten.
- Antwort 200: Umschlag aus §2. 401 = Signatur, 404 = Box unbekannt/storniert, 503 = Merkez-Problem (Box behält alte Lizenz).
- Box ruft nachts einmal auf (Zufallsminute 01–05 Uhr) und zusätzlich auf Knopfdruck „Lizenz aktualisieren“. Rate-Limit wie `ki/jeton`.
- Lizenz wird in der Box als Datei gespeichert (Volume), nicht nur im RAM — Neustart ohne Internet muss gehen.

## 4. Verhalten der Box
| Lage | Was die Box tut |
|---|---|
| Lizenz gültig, `stand=aktiv` | normal. Neue:r Behandler:in nur bis `max_behandler` |
| Behandler-Grenze erreicht | **nur** „neue:n Behandler:in anlegen“ gesperrt, mit Hinweis + Kontakt. Bestehende Konten, Termine, Abrechnung laufen weiter |
| `pruefen_bis` überschritten, < 14 Tage | normal + gelbes Banner „Lizenz konnte nicht geprüft werden“ |
| > 14 Tage ohne Prüfung | wie `mahnung` |
| `stand=mahnung` | keine neuen Behandler:innen/Standorte. Arbeiten, Lesen, Export **und Updates** offen (siehe unten) |
| `stand=beendet` oder `gueltig_bis` überschritten | nur lesen. **Export immer offen** |
| Keine gültige Lizenz (Erststart, Datei gelöscht/kaputt) und keine DB-Zeile | Einrichtung läuft; **vorläufige Grenze**: Behandler:innen und Standorte auf dem heutigen Stand eingefroren, Modus voll, gelber Hinweis. Abruf sofort und dann alle 30 min, bis die Lizenz da ist (Schritt 3e) |
| Keine gültige Lizenzdatei, aber DB-Zeile vorhanden | DB-Zeile bleibt, wie sie ist (nie gelöscht); Abruf sofort und alle 30 min |

Nie gesperrt, in keiner Lage: Lesen, Export, Datenschutz-Auskunft. Die Sperren `mahnung`/`beendet` gehen erst live, wenn Mahn-Mail und AGB-Klausel stehen (Konsey).

**Keine Update-Pause (guvenlik-Veto 07.12.2026, `K-O33-BOX`):** Updates sind eine Sicherheitskontrolle für eine Box mit Gesundheitsdaten. Eine Pause bei `mahnung` hielte auch Sicherheitsfixes zurück, träfe über „> 14 Tage ohne Prüfung“ auch Boxen, deren Merkez-Abruf nur gestört ist, und gäbe einem Angreifer im Container einen Hebel, alle künftigen Updates einzufrieren. Bei Zahlungsverzug wird daher **nur das Hinzufügen** (Behandler:innen, Standorte) gesperrt. Eine spätere Variante „Funktions-Updates pausieren, Sicherheits-Images immer“ bräuchte ein Image-Label in der Build-Pipeline und eine Höchstdauer; sie ist bewusst nicht gebaut.

## 5. Merkez-Seite (Kemal/Claude)
- `boxes` + Spalten `paket`, `max_behandler`, `gueltig_bis`, `lizenz_stand`, `lizenz_nr` (Migration wie `ki_status`).
- Admin-Befehl + Brückenweg `lizenz-setzen` (Ops-Box-Tab ruft ihn auf); jede Änderung in `adminlog`.
- Ops: `ops_customer_billing` + `paket` (CHECK solo/praxis/team), `seats`, Mandatsreferenz SEPA. Ops zeigt die Lizenz aus Merkez, hält keine eigene Wahrheit.

## 6. Box-Seite (Melih)
- Ein einziger Helfer `entitlements()` (liest Lizenzdatei, liefert Paket, Grenze, Stand); `KUTU_OWNER_PLAN` in `lib/dagitim.js` hängt daran.
- Zähler = Anzahl aktiver Behandler:innen (alle, die Patienten behandeln, inkl. Owner). **Empfang/Verwaltung zählt nicht** (Branchenstandard, Website-Zusage) — Entscheidung Kemal 06.12.2026, O-33 neu. Umgehung (Behandler als Empfang anlegen) muss die Box verhindern; Lösung bei Melih.
- Ansicht „Paket & Abo“: Paket, Behandler x/y, gültig bis, Kontakt (kein Kundenportal in v1).

## 7. Offen vor Code
1. ~~Kemal: O-33 + Definition~~ → erledigt 06.12.2026: nur Behandler:innen zählen, Empfang frei.
2. Paketgrenzen je Paket (Zahlen) — mit der Preisentscheidung.
3. Melih: Abnahme dieses Vertrags — **erledigt 08.12.2026**.

## 8. Stand der Box-Seite (06.12.2026) — was Merkez genau liefern muss
Geschrieben und lokal getestet (Unit, Race-Test, Browserprobe); **Schlüssel seit 09.12.2026 eingetragen** (`lizenz-schluessel.js`, kid `lYSLJirOFfyv`) → Prüfer aktiv; Box ohne gesetzte Lizenz = weiterhin keine Grenze.
- **Schlüssel:** Merkez erzeugt das Ed25519-Paar; Melih trägt den öffentlichen Teil als `kid=base64url(SPKI-DER)` in `lizenz-schluessel.js` ein (ein Commit, Image-Update). Privat nur auf Merkez.
- **Umschlag:** `lizenz` = base64url der JSON-Bytes, `sig` = base64url Ed25519 genau über diese Bytes, `kid`. Die Box prüft: Signatur, `v=1`, `box_id` = eigene Box, `paket` ∈ solo/praxis/team, `stand` ∈ aktiv/mahnung/beendet, `max_behandler` ≥ 1 (ganzzahlig), `gueltig_bis`/`ausgestellt`/`pruefen_bis`/`lizenz_nr` ganzzahlig, optional `max_standorte` ≥ 1 (fehlt = 1). Fehlt etwas oder passt etwas nicht → Lizenz wird verworfen, die alte bleibt.
- **`lizenz_nr`:** beginnt bei **1** (0 ist die vorläufige Box-Zeile, §4) und muss bei jeder Änderung steigen; gleiche Nummer wird angenommen (erneute Ausstellung), kleinere nie (verglichen mit Datei **und** DB-Stand).
- **Antwort `POST /v1/lizenz/erneuern`:** 200 + Umschlag als JSON-Körper; 401/404/503 lassen die Box-Lizenz unverändert. Request-Körper der Box: nur `{ "lizenz_nr": <zuletzt bekannt> }`.
- **`stand` entscheidet über Sperren:** `mahnung` → keine neuen Behandler:innen/Standorte, `beendet` → nur Lesen (Export immer offen). **Diese Sperren schreibt die Box erst, wenn `SPERREN_SCHARF = true` im Code steht** (Mahn-Mail + AGB-Klausel, Konsey). Bis dahin zeigt sie nur einen gelben Hinweis. Ebenfalls zeitgesteuert (Box rechnet selbst): `gueltig_bis` überschritten → nur Lesen; `pruefen_bis` + 14 Tage ohne erfolgreiche Prüfung → wie `mahnung` — beides ebenfalls erst mit `SPERREN_SCHARF`.
- **Uhr:** die Box rechnet mit `max(Systemzeit, höchste je gesehene Zeit, ausgestellt)`; eine zurückgedrehte Uhr verlängert nichts.
- **Datei:** `/var/lib/praxura/lizenz/lizenz.json` (eigenes Volume `lizenz`, 0600) plus `zeit.json` (Uhr-Hochwasserstand; eine frisch angenommene Lizenz setzt ihn auf die signierte Ausstellungszeit zurück). Eine beschädigte oder manipulierte Datei wird nicht übernommen und löscht den DB-Stand (`box_lizenz_status`) nie.
- **Offen:** ~~Merkez-Endpunkt und `boxes`-Spalten~~ (→ §8a), Abnahme dieses Vertrags (Kemal hat am 07.12.2026 mit drei Ergänzungen zugesagt). Paketgrenzen als Zahlen: `api-backend/lib/pakete.js`.

### 8a. Merkez-Seite gebaut (08.12.2026, lokal getestet, noch nicht auf Merkez ausgerollt)
- `merkez/lizenz.js` (Ausstellung, Signatur), `boxes` + `paket`, `max_behandler`, `max_standorte`, `gueltig_bis`, `lizenz_stand`, `lizenz_nr`, `lizenz_abgerufen_am` (NULL = keine Lizenz).
- `POST /v1/lizenz/erneuern`: 200 Umschlag · **404 `keine_lizenz`** = für diese Box noch keine Lizenz gesetzt · 503 `lizenz_aus` (kein Schlüssel) / `dienst` / Rate-Limit · **401** auch für unbekannte/stornierte Box (der Signatur-Wächter gibt kein Orakel; §3 sagte dort 404). Box behält bei jedem Nicht-200 ihre Lizenz — für die Box gleich.
- Immer im Dokument: `max_standorte` (Standard 1). `kid` = `l` + 11 Zeichen base64url(SHA-256(SPKI)) — in `lizenz-schluessel.js` als `kid=…` eintragen, genau wie `admin.js lizenz-schluessel-neu` es ausgibt.
- Verwaltung: `admin.js lizenz-setzen | lizenz-stand | lizenz-schluessel-neu`, Ops-Brücke `POST /internal/admin/boxes/:name/lizenz`. Ohne `--behandler` gilt bei Paketwechsel der Standard aus `lib/pakete.js`.
- Test: `merkez/test/lizenz.test.js` prüft die Ausstellung gegen `pruefeUmschlag` der Box (beide Seiten in einem Test).

## 9. Abgrenzung zur SaaS-Standortsperre (Notiz 07.12.2026 für die Session "Betreiber-Verwaltung")

Zwei Trigger laufen `BEFORE INSERT` auf `public.businesses`. Sie sind absichtlich getrennt und dürfen sich nie überschneiden:

| | Box-Lizenz (Migration 0149) | SaaS-Plan (Migration 0154/0155) |
|---|---|---|
| Trigger / Funktion | `businesses_standort_grenze` | `businesses_standort_saas` |
| Fehlercode | `STANDORT_LIMIT` (Limit), `LIZENZ_GESPERRT` (Modus `ohne_neue`/`nur_lesen`) | `STANDORT_PLAN` |
| Schaltet scharf durch | **Zeile in `box_lizenz_status`** (nur das Backend schreibt sie, nach gültiger Merkez-Lizenz). Ohne Zeile: No-op | **Zeile `saas` in `praxura_betrieb`** (von Hand, nur SaaS). Ohne Zeile: No-op |
| Grenze | `box_lizenz_status.max_standorte` | Plan `enterprise` (trial/active/past_due) oder `praxis_ueberschreibung.mehrere_standorte` |
| Rollen | **alle**, auch `service_role` (die Lizenz gilt für jeden Weg) | nur `authenticated`/`anon`; `service_role` und `ops_standort_anlegen` ausgenommen |

Gelesen aus `origin/main` `a11d2259` (0154/0155); **nicht live gegeneinander geprüft**.

- **Beide Trigger nehmen denselben Advisory-Lock** `pg_advisory_xact_lock(hashtext('standorte_' || owner_id))`. In derselben Transaktion ist das wiederholbar (kein Deadlock). Feuerreihenfolge nach Namen: `..._grenze` vor `..._saas`.
- **Normalfall:** SaaS hat keine `box_lizenz_status`-Zeile, die Box hat keine `praxura_betrieb`-Zeile → je Umgebung gilt genau einer.
- **Gefahr 1: Box mit `saas`-Marker** (Dump-Restore, Schema-Update, Umzug einer SaaS-Praxis auf eine Box). Dann gilt zusätzlich der Plan-Check, und eine Praxis ohne `enterprise` bekommt `STANDORT_PLAN`, unabhängig von der Lizenz. Der Marker darf nie in ein Box-Paket oder einen Restore kopiert werden.
- **Gefahr 2: SaaS mit `box_lizenz_status`-Zeile** (z. B. Testzeile). Dann gilt die Lizenzgrenze **auch für `service_role`**, also auch für Erstanlage, Cockpit und `ops_standort_anlegen`. Keine Lizenzzeile im SaaS anlegen.
- **Bitte prüfen (Rollback-Probe der Gegenseite):** beide Trigger auf einer Testdatenbank gleichzeitig aktiv → erster Standort frei, zweiter nach Regel, Fehlercodes wie oben, kein Deadlock.
- **Fehlercodes im Client:** Meldungen für `STANDORT_PLAN` (SaaS) und `STANDORT_LIMIT`/`LIZENZ_GESPERRT` (Box) sind getrennt zu behandeln; `STANDORT_PLAN` darf auf der Box nie erscheinen.
- Migration `0153_standort_ops_freigabe` ist nicht Teil der Behandler-Lizenz (Behandler-Lizenz endet bei 0150).

## 10. Umgehung und Fairness (Schritt 3e, 07.12.2026, Antwort auf Kemals Mail vom 06.12.2026)

Grundsatz: Die Grenze ist eine **Vertragsgrenze, keine Festung** (onprem K10/G2: wer root auf der Box hat, kann jede Sperre umgehen). Ziel ist, dass Umgehung Arbeit macht und auffällt, während ehrliche Praxen nichts merken. Gesperrt wird immer nur das **Hinzufügen**, nie Daten, Lesen, Export oder Updates.

| Umgehung | Was die Box dagegen tut | Stand |
|---|---|---|
| Behandler:in als Empfang anlegen | Empfangskonto kann kein Terminträger sein (0148), nicht als behandelnde Person in Podologie-Behandlung/Physio-Befund stehen (0150) und ab 0156 auch keine Behandlung **ohne** Person speichern, auch nicht als „Altsystem“-Nachtrag. Online-Buchung, Slot-Suche und Terminplanung bieten Empfangskonten nicht an. | 0148/0150 live; 0156 wartet auf Live-GO |
| Rolle hin- und herschalten | Behandler → Empfang nur nach 30 Tagen ohne Behandlung oder nach Austritt und ohne künftige Termine; Empfang → Behandler zählt sofort gegen die Grenze (0145/0148, Audit in `data_access_log`) | live |
| Ein Login für mehrere | Ein Konto kann keine zwei bestätigten Einzeltermine zur selben Zeit haben (Exclusion-Constraint `no_overlapping_bookings`); mehrere Therapeut:innen unter einem Login können also nicht parallel arbeiten. Gruppentermine bleiben erlaubt. Rest: Vertragsklausel (personengebundene Zugänge, auch berufsrechtlich wegen Dokumentation) | live |
| Behandler:in ohne Konto (Raum, Name) | `bookings.user_id` ist Pflicht und muss eine Behandler:in sein; es gibt keinen Termin ohne Konto | live |
| Konten im Wechsel deaktivieren | Reaktivieren zählt wie Neuanlage gegen die Grenze (atomar, Race-Test). Bewusst **keine** Wartefrist: echte Teilzeit-/Saisonwechsel bleiben möglich, dauerhaftes Rotieren lohnt sich wegen der 30-Tage-Regel kaum | live |
| Mehrere Standorte / zweite Box mit Solo-Lizenz | Standorte zählen gegen `max_standorte` (0149). Eine zweite Box hat eigene `box_id` und braucht eine eigene Lizenz von Merkez; das Erkennen „zwei Boxen, ein Kunde“ ist Sache von Ops/Merkez (Kundenzuordnung), die Box kann es nicht sehen (G4: keine Praxisdaten nach außen) | Merkez/Ops (Kemal) |
| Eingriff vor Ort (DB, Uhr, Datei) | Signatur (Ed25519, Schlüssel im Image), `lizenz_nr` nie rückwärts, Uhr-Hochwasserstand; DB-Zeile wird stündlich aus der Datei wiederhergestellt; **Datei + Zeile löschen** ergibt ab Schritt 3e eine vorläufige Grenze auf dem heutigen Stand (§4). Erkennung auf Merkez-Seite: Box ohne erfolgreiche Prüfung fällt auf | Box: gebaut; Merkez-Meldung: Kemal |

**Fairness-Fälle**
- **Inhaber:in, die nicht behandelt:** darf ab 0156 auf „keine Behandlung“ wechseln (gleiche Regeln: 30 Tage ohne Behandlung, keine künftigen Termine). Wer selten behandelt, behandelt und zählt.
- **Azubis/Praktikant:innen/Schüler:innen** (Kemal 07.12.2026, ab `0176`): eigenes Merkmal „Azubi“, das Konto darf Termine tragen und zählt höchstens 90 Tage je Konto nicht; die Frist startet beim ersten Setzen und lässt sich nie neu starten. Nur ein solches Konto gleichzeitig. Danach zählt es normal (Wechsel nur bei freiem Platz). Wer nur zusieht, bleibt einfach „keine Behandlung“.
- **Honorarkräfte:** behandeln → zählen wie Angestellte.
- **Urlaubs-/Krankheitsvertretung** (Kemal 07.12.2026, ab `0176`, nur Box, ohne Merkez): die Inhaber:in schaltet unter „Paket & Abo“ selbst +1 Behandler:in für 14 Tage frei, höchstens 2-mal je Kalenderjahr (Berliner Zeit). Das in dieser Zeit über der Grenze angelegte Konto wird markiert; nach Ablauf bekommt es keine **neuen** Termine, solange die Praxis über der Grenze ist (bestehende Termine bleiben). Uhr: alle Fristen rechnen mit dem Hochwasserstand (`box_lizenz_status.uhr_stand`); Zähler stehen in DB und `zaehler.json`, es gilt der strengere Wert. Plan: `onprem/PLAN-VERTRETUNG-AZUBI.md`.

## 11. Vertragsende, Sperren und Lesemodus (Konsey 21.12.2026)

Quelle: `konsey/tutanak/2026-12-21-kutu-vertragsende.md`. **Vertragsende ≠ Sperren.**

| | Vertrag beenden (Normalfall) | Sperren (nur Missbrauch) |
|---|---|---|
| Ops | Praxen → Box → „Vertrag beenden …“ (Datum, Vorschlag Ende nächster Monat; schreibt nur `gueltig_bis`, `stand` bleibt `aktiv`) | Boxen → „Sperren (Missbrauch)“, Box-Name von Hand tippen |
| Merkez | Identität bleibt offen: Lizenz-Erneuerung, IP, CAA, acme-dns laufen weiter. Nur `/v1/ki/jeton` → **403 `vertrag_beendet`**, wenn `lizenz_stand='beendet'` oder `gueltig_bis` vorbei | `status='iptal'`: alle vier signierten Wege 401, `_acme-challenge`-CNAME gelöscht |
| Box | rechnet am Stichtag selbst `nur_lesen` (`modusBerechnen`); Zertifikat und Updates (GHCR-Timer) laufen weiter, auch Sicherheitsupdates | läuft weiter, verliert Merkez-Anbindung und Zertifikatserneuerung |

- **Lesemodus auf der Box:** `lib/nur-lesen.js` `createKutuNurLesenGate` (in `server.js` nach dem SaaS-Tor) weist alle schreibenden `/api`-Anfragen mit `403 LIZENZ_NUR_LESEN` ab, wenn `box_lizenz_status.modus='nur_lesen'`. Offen: GET (Lesen, Export), `/dsgvo/*`, `/lizenz`, `/support`, `/setup`, rein lesende POSTs (Slots, Patienten-Suche, Kiosk-PIN-Prüfung). Lesefehler der Zeile = Tor offen (Daten nie sperren). SaaS: Tor aus.
- **Gesamtexport:** `GET /api/praxis-export` (nur Inhaber, 3/Stunde): ZIP mit CSV je Tabelle (Quelle `dsgvo/klassifikation.js`), vorhandenen Dokumenten, `manifest.json`, `LIESMICH.txt`; bei Lücken `FEHLER.txt` und `vollstaendig:false`.
- **Offene Grenze:** Das Tor schützt nur den Express-Weg. Direkte PostgREST-Schreibzugriffe der Oberfläche sind auf der Box **nicht** gesperrt (SaaS: DB-Trigger 0170). Vor `SPERREN_SCHARF = true` entweder DB-Trigger für die Box (Migration, Konsey/db-ustasi) oder bewusst als Vertragsgrenze akzeptieren.

### Bedingungen für `SPERREN_SCHARF = true` (alle, nicht vorher)
1. Neue AGB (§ 6 Abs. 3, § 5 Abs. 7) bei jedem bestehenden Vertrag angenommen.
2. Zweistufige Mahn-Mail samt Protokoll steht.
3. Schreibtor und Gesamtexport auf der Box Ende-zu-Ende getestet (Lesemodus herbeiführen, schreiben → 403, Export → ZIP vollständig, DB-Zugriffsweg geklärt, siehe oben).
4. Zertifikatserneuerung einer Box mit `beendet` getestet.
5. Anwaltsprüfung: „Lesemodus statt Sperre bei Zahlungsverzug — § 307 BGB B2B haltbar?“ (Kemal entscheidet über die Kosten).

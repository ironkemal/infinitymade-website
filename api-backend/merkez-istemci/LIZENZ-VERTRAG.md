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
- `gueltig_bis` = Ende der bezahlten/vertraglichen Laufzeit (aus Ops, von Hand gesetzt).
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
| `stand=mahnung` | keine Updates, keine neuen Behandler:innen. Arbeiten, Lesen, Export offen |
| `stand=beendet` oder `gueltig_bis` überschritten | nur lesen. **Export immer offen** |
| Keine gültige Lizenz beim Erststart | Einrichtung läuft; Lizenz kommt mit dem ersten Abruf |

Nie gesperrt, in keiner Lage: Lesen, Export, Datenschutz-Auskunft. Die Sperren `mahnung`/`beendet` gehen erst live, wenn Mahn-Mail und AGB-Klausel stehen (Konsey).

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
- **`lizenz_nr`:** muss bei jeder Änderung steigen; gleiche Nummer wird angenommen (erneute Ausstellung), kleinere nie (verglichen mit Datei **und** DB-Stand).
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

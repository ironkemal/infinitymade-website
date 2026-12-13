---
titel: §302-Abrechnung — Live-SaaS-Abgleich (07.12.2026) & Durchführungsplan Phase 2–3
typ: sitzungsnotiz
angelegt: 2026-12-07
aktualisiert: 2026-12-13
quelle: Amtliche Kostenträgerdateien Q4/2026 (AO05Q426_KE3, BK05Q426_KE0, IK05Q426_KE0, EK05Q426_KE3, BN050526_KE0, LK05Q226_KE0) + Q1/2027 kommend (AO05Q127_KE0, AO05Q127_KE1) + Box-Seed 0151 + Live-SaaS-Synchronisation + Vollaudit 08./13.12.2026
tags: [sitzung, 302, abrechnung, kostentraeger, live-sync, itsg, aze, das, podologie, plan, wiederaufnahme]
---

# §302-Abrechnung — Stand nach Phase 1 & Wiederaufnahme-Plan Phase 2–3 (07.12.2026)

> ⚠️ **Hinweis:** Interne Arbeits-, Übergabe- und Planungsnotiz, keine amtliche Quelle (siehe [[README]] und [[SITZUNGEN]]). Verbindlich sind ausschließlich die amtlichen Dokumente in `wissensbank/` (geführt in [[REGISTER]] und [[SPEC-RULES]]). **Keine E-Mails an Datenannahmestellen wurden versendet; alle externen Schritte warten auf ausdrückliche Freigabe.**

---

## 0. Kurzüberblick: Phasen, Status & Zeitbedarf

| Phase | Inhalt | Status (13.12.2026) | Aktive Arbeitszeit | Externe Wartezeit (Kalender) |
|---|---|---|---|---|
| **Phase 1** | Live-SaaS-Sync, Wissensbank, `AO05Q127_KE1`, Podologie-§302-Vollaudit & Push | ✅ **abgeschlossen & geprüft** (Phase 1 + `KE1` gepusht `e998d2ae`..`9c93784d`; Vollaudit + `13.12.`-Nachprüfung lokal verifiziert) | 0 Min. offen | — |
| **Phase 2** | **2.1** 3 DAS-Rückfragen (IQVIA, BITMARCK, AOK) · **2.2** ITSG-Antrag `590537440.p10` + POSTIDENT → `.p7c`/`.p12` · **2.3** Echter signierter/verschlüsselter AZE-`03/03`-Test (`TSOL0001`) | ⏳ **offen** (externe Tore bei Melih) | **~45–60 Min.** *(Melih ~35–45 Min., Agent ~10–15 Min.)* | **~1–2 Wochen** *(ITSG-Ausstellung `.p7c` nach POSTIDENT; 2.1 läuft parallel)* |
| **Phase 3** | **3.1** Podologie-Pilotpraxis Ende-zu-Ende bis Zahlungseingang · **3.2** Q1/2027-Nachzügler (`BK`/`IK`/`EK`) & Stichtagsumschaltung `01.01.2027` · **3.3** `01.02.2027` TP5 V22/V10 *(Auto-Switch)* | ⏳ **offen** (termin- & praxisgebunden) | **~1,5–2,5 Std.** *(Pilot ~1–2 Std., Q1/2027-Sync ~20–30 Min., optionaler Jan.-Test ~15 Min.)* | **~4–5 Wochen** ab Pilotstart *(1–2 Wo. Praxis-ITSG + bis 21 Kalendertage GKV-Zahlungsfrist)* |

- **Reine offene Arbeitszeit gesamt (Phase 2 + 3):** ~**2,5–3,5 Stunden** (davon ~30–45 Min. Agentenzeit).
- **Kalenderdauer bis AZE-`03/03`-Abnahme (Ende Phase 2):** ~**1–2 Wochen** ab Start des ITSG-Antrags.
- **Kalenderdauer bis zum ersten Zahlungseingang (Ende 3.1):** ~**5–7 Wochen** (~**4–5 Wochen**, wenn die Pilotpraxis ihr eigenes ITSG-Zertifikat parallel zu Phase 2 beantragt).

---

## 1. Abgeschlossener & live geprüfter Stand (Phase 1 — ✅ erledigt)

1. **`dfu_email`-Dauerpflege & `0135` in `ZINCIR` (gepusht `d70caf11`..`29ab1f28`, live auf `app.praxura.de` geprüft):**
   - `besteDfuEmailJeIk()` in `api-backend/billing/kostentraeger/lade-plan.js` (Vorrang `AO/BK/IK/BN/LK` vor `EK` + Non-Null-Schutz → schützt `661430046 = da302@iqvia-hss.de` gegen `EK`-Legacy `da302@davaso.de`).
   - 2 fehlende DFU-070-Adressen ergänzt (`35 → 37`): **Knappschaft (`109905003`, `BN050526_KE0.txt`)** und **BITMARCK/SVLFG (`102109128`, `LK05Q226_KE0.txt`)**, beide `le@bitmarck-daten.de`, im Lader, Kutu-Seed (`tools/kostentraeger-kutu-seed.mjs`), `tools/seed-generieren.mjs` und Frontend-Fallback (`module/abrechnung-empfaenger.js?v=20261206f2`).
2. **Erste Q1/2027-Kostenträgerdatei `AO05Q127_KE0.txt` + 2 `lade-plan.js`-Bugfixes + Box-Seed `0151` (gepusht `dce426ff`, CI & Bekçi-Dry-Run grün):**
   - `wissensbank/gemeinsam/kostentraeger/AO05Q127_KE0.txt` (gültig ab `01.01.2027`, `66.313` Bytes, ISO-8859-1/CRLF, SHA-256 `ee44a891ab6329f8b7b0c7778461bcba63851a7ff3b3b1d3cfbc7efaa165206c`, `IDK=UNZ=187`, `VKG=711`, `U+FFFD=0`) als „kommend“ (Adim-2-konform) aufgenommen.
   - `planKostentraeger()` korrigiert: (a) historisches Enddatum einer einzelnen kommenden Kassenart (`661400051` in `AO05Q127_KE0`) schließt keine IK mehr, die in `BK/IK/EK` offen ist; (b) Vorab-Enddaten (`106198626` kubus IT DAV `valid_to = 2026-12-31`) bleiben im zweiten Lauf idempotent.
   - Deterministischer Box-Seed `api-backend/db/migrations/0151_seed_kostentraeger_20261207.sql` (box-only, Kural 6 zählerneutral) auf Postgres 16 erzeugt und 2× `dogrula()` + Trigger-geprüft (`6/6` Integrationstests `a–e`, `55/55` Kostenträger-Unit-Tests, `24/24` `migrate.test.js`).
   - GitHub Actions: Backend CI & Image Publish (`47862307183`) grün; Bekçi-Dry-Run (`47862404513`, `prova=true`) → `degisiklik: false`, `karar: sessiz`.
3. **Live-SaaS-Synchronisation (07.12.2026, GO Melih, live ausgeführt & verifiziert):**
   - `synchronisiere({ write: true })` aus `tools/kostentraeger-annahmestellen-laden.mjs` (Stichtag `2026-12-07`) gegen Live-SaaS (`njvuclullotbksskpwgk`) ausgeführt:
     - `kostentraeger`: `0` neu, `446` geändert, `0` gelöscht → **`1.043` Zeilen**, davon **`37/37` `dfu_email`** (vorher `35`).
     - `kostentraeger_annahmestellen`: `+8` neu, `~1.471` aktualisiert, `2` beendet (`valid_to = 2026-11-30`, kein DELETE) → **`11.447` Zeilen** (inkl. AOK BW Podologie `108018007 → 661400222` `VKG 09` Codes `71, 72, 73, 74` aktiv).
     - `kostentraeger_anschriften`: `+1` neu, `~576` aktualisiert, `1` beendet (`valid_to`, kein DELETE) → **`1.589` Zeilen**.
   - **Idempotenzprüfung (2. Dry-Run):** `0` Reständerungen über alle drei Tabellen.
   - **Live-Stichproben bestätigt (100 % identisch zu Box-Seed `0151`):** `109905003` (`le@bitmarck-daten.de`), `102109128` (`le@bitmarck-daten.de`), `106198626` (`valid_to = 2026-12-31`), `661400051` (`valid_to = null`, offen), `661430046` (`da302@iqvia-hss.de`).
4. **Phase-1-Abschluss, Push & technische Vorab-Verifikation Phase 2/3 (07.12.2026):**
   - Q1/2027-RSS-Check (`node tools/kostentraeger-check.mjs`): `Nichts Neues — keine Nachricht.` (`BK05Q127`, `IK05Q127`, `EK05Q127` noch nicht erschienen).
   - AZE-`03/03`- & ITSG-Referenztests: **`38/38` grün (`0` Fehler)**; Kostenträger-/Seed-Unit-Tests: **`106/106` grün (`0` Fehler)**; `check-namen.sh`, `check-dashboard-size.sh`, `funktionskarte.mjs --check` grün.
   - Zusätzlicher Phase-2/3-Vorab-Audit (`07.12.2026` abends):
     - **Live-Frontend-Module** auf `https://app.praxura.de` (`itsg-zertifikat-assistent.js`, `abrechnung-empfaenger.js`, `dta-signatur.js`): alle `HTTP/2 200`.
     - **ITSG Trust-Anchors** (`api-backend/billing/dta/trust-anchors/meta.json` + heutiger CI-Lauf `itsg-trust-anchor-check.yml`, `2026-12-07 19:03 UTC`): `Keine Änderung` (alle `65` Anker aktuell). Alle relevanten DAS-Empfängerzertifikate — u. a. AZE (`107436557`), IQVIA (`661430035`, `661430046`, …), BITMARCK (`104027544`, `109900019`, `109905003`, `102109128`, `104593971`), DDG (`660510336`) und AOK-Anker — gültig bis **`31.12.2027`**.
     - **Test-Suites Phase 2/3 (alle grün, `0` Fehler):** `tp5-version.test.js` + `dta-signatur.test.js` + `abrechnung-stand*.test.js` + `software-hersteller-ik.test.js` (`12/12`), `signed-upload.test.js` + `artefakt-routes.test.js` (`22/22`), `itsg-trust-anchor.test.js` (`7/7`).
     - **Trust-Anchor-Frische-Simulation (`pruefeTrustAnchorFrische`):** Ein älteres ITSG-Sub-CA-Zertifikat läuft am **`05.01.2027 23:59:59Z`** ab. Simulation für `07.12.2026`, `25.12.2026` und `06.01.2027` bestätigt **`ok: true`** (kein Betriebsstopp; Nachfolge-CAs bis `2029`/`2031`/`2033` liegen bereits vor), ab `07.12.2026` erscheint aber die 30-Tage-Vorwarnung im Serverlog bis zum regulären ITSG-Annahmelisten-Update im Januar 2027.
   - Auf `origin/main` gepusht (Phase 1): `e998d2ae` (`db/REGISTER.md`, `onprem/REGISTER.md`), `0e4edba8` (Wissensbank), `e6f14a12` (`fortschritte/2026-12-07.md`), `25ef12d5`/`4cea2886` (Phase-2/3-Vorab-Audit), `9c93784d` (`AO05Q127_KE1.txt`).
5. **Tiefen-Vollaudit Podologie-§302 (`08.12.2026`) & Nachprüfung auf Tages-HEAD (`13.12.2026` — `0` Bugs gefunden):**
   - **Gesamte §302-/Podologie-/Kostenträger-/ITSG-/DTA-Testsuite (`13.12.2026` auf `HEAD`, mit `--import ./tools/test-browser-config.mjs`):** **`1.406` Tests (`1.405` bestanden, `0` Fehler, `1` übersprungen)** *(am `08.12.` `1.337/1.337` vor den Zuzahlungs-/ZIP-Export-Commits)*; zusätzlich `api-backend/db/migrate.test.js`: **`24/24` bestanden (`0` Fehler)**.
   - **Statische & On-Prem-Gates (`13.12.2026`):** `npm run typecheck` (`0` Fehler), `node tools/check-select-spalten.mjs` (Exit `0`), `bash tools/check-onprem.sh` (Exit `0`).
   - **Transitives 3-Hop-Routing-, Zertifikats-, DFU-E-Mail- & `VKG 09`-Vollaudit über alle GKV-Kassen × 16 Bundesländer (`10.720` Routen, `08.12.2026`):**
     - `api-backend/lib/rezept-felder.js` (`kostentraegerEndzieleAufloesen`, `MAX_VERWEIS_SPRUENGE = 3`) löst alle realen 2-Hop-`VKG 01`-Ketten (30 Kassen, u. a. AOK Rhein-Neckar-Odenwald `107018414 → 107018425 → 108018007`) sauber auf.
     - **`664/664` aktive Kassenketten (`08.12.2026`)** und **`663/663` (`01.01.2027`)** über alle 16 Bundesländer fehlerfrei: **`0` fehlende Podologie-DAS**, **`0` fehlende ITSG-Trust-Anchor-Zertifikate**, **`0` fehlende `dfu_email`**, **`0` fehlende `VKG 09`**, **`0` fehlende Papier-Anschriften**, **`0` veraltete `106198626`-Treffer (`kubus IT`) ab `01.01.2027`**.
     - Die `6` inaktiven Alt-Einträge (`104101146`, `104401161`, `104501264`, `104801234`, `104901291`, `104901315`) sind historische `IKK Nordrhein`-Regionalverweise auf `104001441`, die laut amtlicher `IK05Q426_KE0.txt` Zeile 1011 zum `30.09.2026` beendet ist (`VDT+19950801+20260930`) — kein Softwarefehler.
   - **Podologie-Preise, `15 €` Blattgebühr (`01.01.2027`), V21→V22 (`01.02.2027`) & `03/03`-E2E (`13.12.2026`):**
     - Alle **`10/10` Podologie-Positionsnummern** (`78010`, `78020`, `78030`, `78040`, `78100`, `78510`, `78520`, `78610`, `79933`, `79934`) über `2026-12-13`, `2027-01-05`, `2027-02-05` und `2027-07-01` lückenlos auflösbar (`78020 = 51,92 €`, `10 % Zuzahlung = 5,19 €`).
     - `buildDtaFile()` + `verschluesseleFuerEmpfaenger()` (AZE `107436557`, `65` Trust-Anchors) + `aktualisiereAuftragsdateiFuerVerschluesselung()` frisch geprüft: `2026-12-13` → `SLGA:21:0:0` / `SLLA:21:0:0` (`GES+00+36,73+51,92+15,19`), `2027-01-05` → `21:0:0` (`GES+00+31,73+51,92+20,19`, neue `15 €` Blattgebühr aktiv), `2027-02-05` → `SLGA:22:0:0` / `SLLA:22:0:0` (`GES+00+31,73+51,92+20,19`), jeweils gültige `TSOL0001` (`1.372` verschlüsselte Bytes) + 348-Byte-`.AUF` mit Flags `0303` (Positionen 207–210).
   - **Tages-Checks `13.12.2026` (RSS & ITSG):**
     - `node tools/kostentraeger-check.mjs`: `Nichts Neues — keine Nachricht.` (`BK05Q127`, `IK05Q127`, `EK05Q127` und `AO05Q127_KE2` noch nicht veröffentlicht).
     - Live-Abgleich `https://trustcenter-data.itsg.de/dale/annahme-rsa4096.key` (`141.629` Bytes, SHA-256 `a2e9ce1ff4905b93a0d5718369730edec0f91a401e3bad95f3541edb2a54e587`): **`65/65` Zertifikate identisch** (`0` neu, `0` entfernt).
   - **Trockenläufe Phase 2.3 / 3.1 / 3.2 / 3.3 (`13.12.2026` — alle technisch machbaren Vorabprüfungen grün):**
     - **Playwright-Browser-Probes (Podologie & Abrechnung, gegen lokalen `dev_server.cjs`):** `podo-maske-probe.mjs` (`32/32`), `podo-einheiten-probe.mjs` (`29/29`), `icd-dg-probe.mjs` (`15/15`), `abrechnung-probe.mjs` (100 %, `0` Konsolenfehler), `abrechnung-verlauf-layout-probe.mjs` (`12/12` Viewports `360–1440 px`, `0` Konsolenfehler).
     - **Pilotpraxis-Kette & TA-Validatorsatz:** `module/abrechnung-detail.js` + `module/abrechnung-empfaenger.js` (`openDasGuideModalController`) + `begleitzettel.template.js` (`renderBegleitzettelBundle`/`renderUmschlagListe`) vollständig geprüft (`03/03`-Versand, `annahme-bestaetigen` → 21-Tage-Frist, ZAA-Import, `VKZ 04`-Korrektur & getrennte `VKZ 01`-Ausnahme); `node api-backend/billing/dta/ta-validator-satz.mjs` erzeugt **`8/8`** Normaldateien + **`7/7`** `--aze`-Dateien fehlerfrei.
     - **`01.01.2027`-Stichtagssimulation (`synchronisiere()` In-Memory mit `AO05Q127_KE1.txt`):** `kostentraeger` `0` neu / `185` aktualisiert / `0` gelöscht (`106198626` kubus IT DAV planmäßig beendet `valid_to = 2026-12-31`, `36` aktive `dfu_email` inkl. `661430046`, `109905003`, `102109128`, `107299005` intakt); `kostentraeger_annahmestellen` `+2` neu (`105998018`), `~709` aktualisiert, `53` beendet (`valid_to = 2026-12-31`, kein DELETE); `kostentraeger_anschriften` `+0` neu / `~319` aktualisiert / `0` beendet; 2. Dry-Run am `01.01.2027` **`0` Reständerungen (100 % idempotent)**.
     - **Release-Check `R6`:** Aktuelle `VERSION` ist `0.7.1` → nächster manueller Release mindestens **`0.8.0`** (`MINOR`).

---

## 2. Restplan Phase 2 — Externe Tore (Melih) + direkte Agenten-Anschlüsse

> **Sicherheitsgrenzen (`AGENTS.md` & K2):**
> - Externe E-Mails nur durch Melih bzw. nach ausdrücklichem GO versenden.
> - Privater ITSG-Schlüssel (`.key.pem`), Passwort und `.p12` verlassen **niemals** den Browser (K2) und dürfen **niemals** in Repo, Chat oder Logs landen.
> - POSTIDENT erfordert persönliche Identitätsprüfung.

### Schritt 2.1 — 3 DAS-Rückfragen absenden (parallel zu Schritt 2.2 möglich)
- **Vorlagen:** [[2026-12-02_302-das-onboarding-und-rueckfragen]] (Abschnitt 3 — Platzhalter `[Name / Praxura / Telefon / Antwort-E-Mail]` füllen).
- **⚠️ Wichtig:** **Niemals** an die automatisierten `DFU`-Einreichungspostfächer (`edi302@…`, `da302@…`, `le@…`, `da@dta.aok.de`) schreiben!
- **Checkliste Melih:**
  - [ ] **IQVIA HSS:** Entwurf 1 an `info302@iqvia-hss.de` senden.
  - [ ] **BITMARCK (inkl. Knappschaft `109905003` & SVLFG `102109128`):** Entwurf 2 an `servicedesk@bitmarck.de` senden *(optional Tel. `0800-24862725`, Bereich § 302 SGB V)*.
  - [ ] **AOK-Rechenzentren:** Kurzer Anruf bei einer der 3 DTA-§302-Hotlines (`069-66813-2202` IT-Services, `0202/69582852` gkv informatik oder `0921 7871 50300` kubus IT) → offizielle Auskunfts-Mailadresse erfragen → Fragen 1–4 aus Entwurf 3 senden.
- **Checkliste Agent (sobald Antworten vorliegen):**
  - [ ] Antworten in [[2026-12-02_302-das-onboarding-und-rueckfragen]] (Abschnitte 2 & 4) eintragen.
  - [ ] Falls eine DAS abweichende Betreff-/Registrierungsregeln meldet: Hinweise in `module/abrechnung-detail.js` / `module/abrechnung-empfaenger.js` nachziehen (ohne Wachstum von `dashboard.js`), Cache-Buster hochzählen, Tests + Commit.

### Schritt 2.2 — ITSG-Zertifikatsantrag für Hersteller-IK `590537440` + POSTIDENT
- **Ort:** Browser auf `https://app.praxura.de` → *Abrechnung → Einstellungen* → **ITSG-Zertifikats-Assistent** (`#itsgAssistentMount`, Code: `module/itsg-zertifikat-assistent.js`).
- **Checkliste Melih (Klick für Klick):**
  - [ ] Felder ausfüllen:
    - **IK:** `590537440`
    - **Praxis-/Institutionsname (`OU`):** PrintableString, z. B. `InfinityMade Softwaretest`
    - **Ansprechpartner (`CN`):** vollständiger Name der natürlichen Person gemäß Ausweis für POSTIDENT
    - **Passwort:** starkes Passwort aus Passworttresor
  - [ ] 4096-Bit-RSA-Schlüsselpaar + `590537440.p10` (RSASSA-PSS) lokal im Browser erzeugen.
  - [ ] **Sofort sichern:** heruntergeladene `.key.pem` + Passwort im Passworttresor ablegen *(ohne diese Datei ist die spätere `.p7c` wertlos!)*.
  - [ ] `590537440.p10` auf `https://www.itsg-trust.de/zap/upload-request` hochladen und den **SHA-256-Hash einmalig** zwischen Assistent und ITSG-Portal abgleichen.
  - [ ] **POSTIDENT** abschließen und `.p7c`-Zertifikatskette (ca. 1–2 Wochen) abwarten.
  - [ ] Nach Eingang der `.p7c`: im selben Assistenten (Schritt 2) `.p7c` + `.key.pem` + Passwort lokal zur **`.p12`** bündeln und in Praxura importieren.
- **Checkliste Agent (nach Import):**
  - [ ] Prüfen, dass `module/abrechnung-stand.js` gültigen Status und Ablaufwarnung (45/30/14 Tage) korrekt anzeigt (ohne jemals Schlüssel/Passwort anzufassen).

### Schritt 2.3 — Echter signierter + verschlüsselter AZE-`03/03`-Testversand
- **Vorab-Prüfung (sofort im Postfach möglich, unabhängig von `.p12`):**
  - [ ] Prüfen, ob das fachliche Prüfprotokoll zu den 5 unverschlüsselten Physio-Testdateien vom `19.11.2026` (`TSOL0101–0105`, AZE-Ref. `590537440_20261119210004_85`) eingetroffen ist; etwaige Befunde an den Agenten geben → Fix + Regressionstest.
- **Echter `03/03`-Versand (sobald `590537440.p12` aus Schritt 2.2 vorliegt — geprüfter App-Pfad in `dashboard.js` + `api-backend/billing/api/abrechnung.routes.js`):**
  - [ ] Im Testkonto auf **`https://app.praxura.de`** unter *Abrechnung → Einstellungen* Betriebsart **`Testdaten` (`test`)** *(erzeugt `TSOL0nnn` + UNB Testindikator `0`)* und Absender-IK **`590537440`** prüfen *(Software-Guard `software-hersteller-ik.js` erlaubt `590537440` ausdrücklich für `test`/`erprobung` und sperrt nur `echt`)*.
  - [ ] Synthetische Podologie-Verordnung auf **mhplus BKK (`108035612`)** abrechnen → erzeugt DTA (`TSOL0001`, Empfänger **AZE Emmendingen `107436557`**) + Roh-Auftragsdatei (`00/00`). *(Hinweis: Das CLI-Skript `node api-backend/billing/dta/ta-validator-satz.mjs --aze` erzeugt nur lokale unverschlüsselte `00/00`-Dateien ohne Browser-Upload; für den echten `03/03`-Test die App-Pipeline nutzen.)*
  - [ ] In der Abrechnung **„✍ Signieren“** klicken → Browser signiert die DTA **lokal** mit `590537440.p12` (**RSASSA-PSS**, `entschluesseleP12UndSigniere`; `.p12`/PIN verlassen niemals den Browser, K2) → `POST /billing/abrechnung/:id/upload-signed` prüft Signatur + Original-Hash, verschlüsselt serverseitig gegen das öffentliche AZE-Empfängerzertifikat aus `trust-anchors/` (`anchor-dc5d1604b7f639e5.der`, gültig bis `31.12.2027`, **RSA-OAEP / CMS EnvelopedData**) und aktualisiert die 348-Byte-`TSOL0001.AUF` fail-closed auf **`03/03`** + verschlüsselte Bytegröße.
  - [ ] Über die Versandhilfe exakt **2 Dateien** herunterladen (`TSOL0001` ohne Endung + `TSOL0001.AUF`) und per E-Mail aus Melihs Postfach senden an `inbox@tp5.arz-emmendingen.de`:
    - **Betreff:** exakt `590537440` *(kein Zusatztext!)*
    - **Anhänge:** exakt **2 Dateien** — `TSOL0001` *(ohne Dateiendung)* + `TSOL0001.AUF`
    - **Verboten:** ZIP, HTML-Signatur-Grafiken, Logos, vCard.
- **Checkliste Agent (nach AZE-Antwort):**
  - [ ] Empfangsbestätigung & fachliches Prüfprotokoll auswerten.
  - [ ] Bei `0` Fehlern: offiziellen E2E-Abnahmenachweis in `fortschritte/` und `wissensbank/` dokumentieren → **technische Freigabe für Podologie-Pilotpraxis**.
  - [ ] Bei Fehlercode: sofort beheben + Regressionstest + Nachtest (`TSOL0002`).

---

## 3. Restplan Phase 3 — Live-Erprobung & Stichtagswartung (Dez 2026 – Feb 2027)

### Schritt 3.1 — Podologie-Pilotpraxis Ende-zu-Ende bis Zahlungseingang
- **Voraussetzungen:** relevante DAS der Pilotpraxis aus Schritt 2.1 geklärt + AZE-`03/03`-Nachweis aus Schritt 2.3 grün.
- **Checkliste:**
  - [ ] **Praxis-Stammdaten:** echte 9-stellige Praxis-IK *(Software-Guard sperrt `590537440` automatisch für Echtläufe)*, PLZ (`bundeslandVkg`), Fachbereich Podologie (`abrechnungscode 71`), Bankverbindung, Steuernummer.
  - [ ] **Eigenes Praxis-ITSG-Zertifikat:** Praxis durchläuft Schritt 2.2 einmalig mit eigener IK (`.p10` → POSTIDENT → `.p7c` → `.p12`) — *kann zur Zeitersparnis parallel zu Phase 2 gestartet werden*.
  - [ ] **DAS-Anmeldung / Erprobung:** falls laut Schritt 2.1 nötig, Kommunikationspartner-Anmeldung + Erprobungslauf (`UNB`-Testindikator `1`).
  - [ ] **Erste echte Podologie-Abrechnung:**
    1. Echte Muster-13-Verordnung (`78xxx`, `befundpauschale-regeln.js` aktiv) → Preflight `0` Blocker → DTA erzeugen.
    2. Lokal im Browser mit Praxis-`.p12` signieren & verschlüsseln (`03/03`).
    3. 2 Dateien (`ESOL0nnn` + `ESOL0nnn.AUF`) per Praxis-E-Mail senden (Betreff = 9-stellige Praxis-IK, kein ZIP, keine Signatur-Grafik) → in Praxura **„Als gesendet markieren“**.
    4. Begleitzettel + Original-Muster-13 per **Einwurfeinschreiben** an ausgewiesene `VKG 09`-Papierannahmestelle senden (Ausschlussfrist **9 Monate**).
    5. Nach DAS-Quittung **„Annahme bestätigt“** setzen → **21-Kalendertage-Zahlungsfrist** überwachen.
    6. Zahlungseingang auf dem Praxiskonto bestätigen *(bei Absetzung: ZAA-Import + Korrektur `VKZ 04` prüfen)*.

### Schritt 3.2 — Q1/2027-Nachzügler (`BK`, `IK`, `EK`) & Stichtagsumschaltung `01.01.2027`
- **Bereits eingepflegt (`08.12.2026`):** `AO05Q127_KE1.txt` (gültig ab `01.01.2027`, `66.305` Bytes, SHA-256 `06b67a2cbb9ac2c2b43609a4566b1ecb1495a149e6bb80a5cc501e78f0189743`, `IDK=UNZ=187`, `VKG=711`, `U+FFFD=0`) in `wissensbank/gemeinsam/kostentraeger/`, `tools/kostentraeger-ausgaben.json`, `tools/kostentraeger-laden.test.js`, `wissensbank/INDEX.md` und `wissensbank/REGISTER.md` (#17) aufgenommen. Diff gegen `AO05Q127_KE0.txt` ausschließlich Namenskürzung bei `107299005` (`DAV AOK Plus Sachsen und Thüringen` → `DAV AOK Plus Sachsen/Thüringen`, `-8` Bytes); rechnerisch geprüft `0` Änderungen am Stichtag `2026-12-08` (Box-Seed `0151` und Live-SaaS bleiben unverändert gültig).
- **Trigger A — Sobald `BK05Q127_*`, `IK05Q127_*` oder `EK05Q127_*` erscheinen:**
  - [ ] Prüfen mit `node tools/kostentraeger-check.mjs --out=/tmp/praxura-kt-check`.
  - [ ] Byte-exakt nach `wissensbank/gemeinsam/kostentraeger/` laden (`curl --fail`), `sha256` + `IDK=UNZ` + `U+FFFD=0` + `VKG`/`DFU 070`-Diff prüfen.
  - [ ] Eintragen in `tools/kostentraeger-ausgaben.json` (`gueltigAb: "2027-01-01"`), `tools/kostentraeger-laden.test.js`, `wissensbank/INDEX.md`, `wissensbank/REGISTER.md`.
  - [ ] Deterministischen Box-Seed (`0152+`) auf disposable Postgres 16 via `tools/kostentraeger-kutu-seed.mjs` erzeugen (`--tmpfs /var/lib/postgresql/data -c fsync=off -c synchronous_commit=off`), `api-backend/db/erwartete-zaehler.json`, `db/REGISTER.md`, `onprem/REGISTER.md` aktualisieren.
  - [ ] Volltest: Kostenträger-Unit-Tests (`106+`), `api-backend/db/migrate.test.js` (`24`), Postgres-16-Integrationstest `tools/kostentraeger-kutu-seed.integration.test.js` (`6/6` inkl. Trigger & 2. Lauf `degisiklik: false`), CI-Bekçi-Dry-Run (`karar: sessiz`).
- **Trigger B — Am/ab `01.01.2027` (Aktivierung `AO05Q127_KE1` + alle Q1/2027-Dateien):**
  - [ ] Postgres-16 Box-Seed (`stichtag = 2027-01-01`) erzeugen + 2× `dogrula()` + Tests + Push (nach GO).
  - [ ] Nach Live-Write-GO: Live-SaaS-Sync (`synchronisiere({ write: true })` gegen `njvuclullotbksskpwgk` via `SUPABASE_ACCESS_TOKEN` In-Memory-PostgREST oder Host mit `api-backend/.env`) + 2. Dry-Run (`0` Reständerungen) → deaktiviert u. a. `106198626` (kubus IT DAV) ab `01.01.2027` sauber und schaltet alle Q1/2027-Dateien scharf.
- **Release-Regel (`R6`):**
  - [ ] Beim nächsten manuellen Release in `VERSION` mindestens **`MINOR`** (nicht `PATCH`) erhöhen, da Migration `0151` (bzw. neue Q1/2027-Seed-Migration) hinzugekommen ist.
- **Trigger C — Ab `05.01.2027` (ITSG-Sub-CA-Rollover in `annahme-rsa4096.key`):**
  - [ ] Ein älteres ITSG-Sub-CA-Zertifikat in `api-backend/billing/dta/trust-anchors/meta.json` läuft am `05.01.2027 23:59:59Z` ab (kein Stopp — Nachfolge-CAs bis `2029`/`2031`/`2033` und alle DAS-Zertifikate bis `31.12.2027` sind bereits vorhanden; `pruefeTrustAnchorFrische()` meldet lediglich eine Warnung). Sobald `itsg-trust-anchor-check.yml` im Januar 2027 `changed=true` meldet, die bereinigte ITSG-Annahmeliste übernehmen, damit die Ablaufwarnung im Serverlog verschwindet.

### Schritt 3.3 — Stichtag `01.02.2027` (TP5 V22 / Anlage 3 V22 / Anhang 03 V10)
- **Stand:** Code-Umstellung ist abgeschlossen und am Original belegt (`api-backend/billing/dta/tp5-version.js` schaltet am `01.02.2027` automatisch von `:21:0:0` auf `:22:0:0`, Übergangsfrist bis `30.04.2027`; [[REGISTER]] Anlage 3 V22 & Anhang 03 V10 `✅ abgedeckt`).
- **Optionaler Check (Januar 2027):**
  - [ ] Freiwilliger Probelauf mit Test-IK `590537440` und Stichtag `>= 2027-02-01` gegen AZE (`:22:0:0`).

---

## 4. Schnellstart-Wiederaufnahme für eine neue Agenten-Sitzung

Wenn diese Arbeit in einer neuen Sitzung fortgesetzt wird, reicht folgender Einstieg für den nächsten Agenten:

> *„Lies `wissensbank/sitzungen/2026-12-07_302-live-saas-sync-und-restpunkte-plan.md` und `wissensbank/sitzungen/2026-12-02_302-das-onboarding-und-rueckfragen.md` und setze ab dem nächsten offenen Punkt in Phase 2/3 fort.“*

**Wichtige technische Anker für den nächsten Agenten:**
- **Pflicht-Testpaket § 302 / Kostenträger:**
  - `node --test api-backend/billing/kostentraeger/*.test.js tools/kostentraeger-laden.test.js tools/kostentraeger-check.test.js tools/kostentraeger-kutu-seed.test.js`
  - `node --test api-backend/billing/dta/aze-e2e-pipeline.test.js api-backend/billing/dta/ta-validator-satz.test.js api-backend/billing/dta/empfaenger-trust-anchor-f3.test.js module/itsg-zertifikat-assistent.test.js module/abrechnung-empfaenger.test.js`
  - `node --test api-backend/db/migrate.test.js`
- **RSS-Prüfung auf neue Kostenträgerdateien:** `node tools/kostentraeger-check.mjs --out=/tmp/praxura-kt-check`
- **Live-SaaS-Sync (nur nach ausdrücklichem Live-Write-GO!):** `synchronisiere({ db, stichtag, write: true })` aus `tools/kostentraeger-annahmestellen-laden.mjs` gegen Produkt-Supabase `njvuclullotbksskpwgk` — immer **vorher** Dry-Run (`write: false`) und **nachher** 2. Dry-Run (`0` Reständerungen) + Live-Zählung (`kostentraeger`, `dfu_email`, `kostentraeger_annahmestellen`, `kostentraeger_anschriften`) prüfen; niemals Schlüssel/Tokens auf Platte schreiben oder ausgeben.
- **Pflichtberatung vor Änderungen an Code/Schema/Seeds:** `fonksiyon-ustasi`, `db-ustasi`, `onprem`, `gkv-302`.

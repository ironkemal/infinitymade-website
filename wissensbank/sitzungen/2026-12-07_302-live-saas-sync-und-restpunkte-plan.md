---
titel: §302-Abrechnung — Live-SaaS-Abgleich (07.12.2026) & Durchführungsplan der Restpunkte
typ: sitzungsnotiz
angelegt: 2026-12-07
quelle: Amtliche Kostenträgerdateien Q4/2026 (AO05Q426_KE3, BK05Q426_KE0, IK05Q426_KE0, EK05Q426_KE3, BN050526_KE0, LK05Q226_KE0) + Q1/2027 kommend (AO05Q127_KE0) + Box-Seed 0151 + Live-SaaS-Synchronisation
tags: [sitzung, 302, abrechnung, kostentraeger, live-sync, itsg, aze, das, podologie, plan]
---

# §302-Abrechnung — Live-SaaS-Abgleich & Durchführungsplan (07.12.2026)

> ⚠️ **Hinweis:** Interne Arbeits- und Planungsnotiz, keine amtliche Quelle (siehe [[README]] und [[SITZUNGEN]]). Verbindlich sind ausschließlich die amtlichen Dokumente in `wissensbank/` (geführt in [[REGISTER]] und [[SPEC-RULES]]). **Keine E-Mails an Datenannahmestellen wurden versendet; alle externen Schritte warten auf ausdrückliche Freigabe.**

---

## 1. Abgeschlossener & live geprüfter Stand (07.12.2026)

1. **`dfu_email`-Dauerpflege & `0135` in `ZINCIR` (gepusht `d70caf11`..`29ab1f28`, live auf `app.praxura.de` geprüft):**
   - `besteDfuEmailJeIk()` in `api-backend/billing/kostentraeger/lade-plan.js` (Vorrang `AO/BK/IK/BN/LK` vor `EK` + Non-Null-Schutz → schützt `661430046 = da302@iqvia-hss.de` gegen `EK`-Legacy `da302@davaso.de`).
   - 2 bisher fehlende DFU-070-Adressen ergänzt (`35 → 37`): **Knappschaft (`109905003`, `BN050526_KE0.txt`)** und **BITMARCK/SVLFG (`102109128`, `LK05Q226_KE0.txt`)**, beide `le@bitmarck-daten.de`, im Lader, Kutu-Seed (`tools/kostentraeger-kutu-seed.mjs`), `tools/seed-generieren.mjs` und Frontend-Fallback (`module/abrechnung-empfaenger.js?v=20261206f2`).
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
   - Dokumentiert in `db/REGISTER.md` und `onprem/REGISTER.md` (lokaler Commit `e3f9241e`).

---

## 2. Sequenzieller Durchführungsplan für alle übrigen Punkte

### Phase 1 — Sofort im Agenten-Durchgang ausführbar (autonom nach „Go Phase 1 + Push“)

#### Schritt 1.1 — Wissensbank- & Fortschrittsdokumentation abgleichen
- **Wer:** Agent
- **Status:** Wissensbank-Notizen ([[2026-12-02_302-das-onboarding-und-rueckfragen]], [[SITZUNGEN]] und diese Notiz) werden bereits vorab gespeichert. Im Phase-1-Durchgang wird zusätzlich `fortschritte/2026-12-07.md` sauber um den Live-SaaS-Sync ergänzt (ohne fremde Abschnitte aus Parallelsitzungen zu berühren).
- **Prüfkriterium:** `.githooks/pre-commit` (inkl. `tools/check-namen.sh`) läuft grün.

#### Schritt 1.2 — Q1/2027-Kostenträger-RSS-Check (`BK`, `IK`, `EK`)
- **Wer:** Agent
- **Befehl:** `node tools/kostentraeger-check.mjs --out=/tmp/praxura-kt-check`
- **Ablauf je Ergebnis:**
  - *0 neue Dateien:* Ergebnis dokumentieren → weiter zu Schritt 1.3.
  - *Neue Q1/2027-Dateien (`BK05Q127_*`, `IK05Q127_*`, `EK05Q127_*`) vorhanden:*
    1. Byte-exakter Download nach `wissensbank/gemeinsam/kostentraeger/`.
    2. Deterministische Prüfung: `sha256`, `IDK=UNZ`, `U+FFFD=0`, `VKG`-Diff gegen aktive Q4-Datei, `DFU 070`-Diff.
    3. Eintragung in `tools/kostentraeger-ausgaben.json` (`gueltigAb: "2027-01-01"`), `tools/kostentraeger-laden.test.js`, `wissensbank/INDEX.md` und `wissensbank/REGISTER.md`.
    4. Pflichtberatung (`db-ustasi` / `onprem`) bei Auffälligkeiten.
    5. Deterministischer Box-Seed (`0152+`) auf disposable Postgres 16 via `tools/kostentraeger-kutu-seed.mjs` + Aktualisierung von `api-backend/db/erwartete-zaehler.json`, `db/REGISTER.md`, `onprem/REGISTER.md`.
    6. Testpaket:
       - `node --test api-backend/billing/kostentraeger/*.test.js tools/kostentraeger-*.test.js`
       - `node --test api-backend/db/migrate.test.js`
       - `tools/kostentraeger-kutu-seed.integration.test.js` (Postgres 16 `tmpfs`, inkl. Trigger & 2. Lauf `degisiklik: false`).
    7. Bei Vorab-Enddaten aus neuen Q1/2027-Dateien: Live-SaaS-Dry-Run ausweisen und erst nach Live-Write-GO ausführen.

#### Schritt 1.3 — Lokale AZE-`03/03`- & ITSG-Referenzprobe
- **Wer:** Agent
- **Befehl:**
  `node --test api-backend/billing/dta/aze-e2e-pipeline.test.js api-backend/billing/dta/ta-validator-satz.test.js api-backend/billing/dta/empfaenger-trust-anchor-f3.test.js module/itsg-zertifikat-assistent.test.js module/abrechnung-empfaenger.test.js`
- **Prüfkriterium:** 100 % grün (`0` Fehler) — sichert Trust-Anchor der AZE (`107436557`), `03/03`-Auftragsdatei, `TSOL0001`-Benennung und den Browser-ITSG-Assistenten vor den externen Schritten ab.

#### Schritt 1.4 — Rebase & Push (nur mit ausdrücklichem Push-GO)
- **Wer:** Agent (im Hauptkontext, Vordergrund)
- **Ablauf:** `git fetch && git pull --rebase` (fremde ungestagte Änderungen bewahren) → gezielte Nachprüfung → `git push origin main` → CI-Status verifizieren.

---

### Phase 2 — Externe Tore (Melih) + direkte Agenten-Anschlussschritte

> **Sicherheitsgrenzen (`AGENTS.md` & K2):** Externe E-Mails nur durch Melih bzw. nach ausdrücklichem GO; privater ITSG-Schlüssel (`.key.pem`), Passwort und `.p12` verlassen niemals den Browser und landen niemals im Repo oder Agenten-Protokoll; POSTIDENT erfordert persönliche Identitätsprüfung.

#### Schritt 2.1 — 3 DAS-Rückfragen absenden (parallel zu Schritt 2.2 möglich)
- **Wer:** Melih (Versand aus geschäftlichem Postfach) → Agent (Auswertung & Doku-/UI-Nachzug)
- **Vorlagen:** [[2026-12-02_302-das-onboarding-und-rueckfragen]] (Abschnitt 3)
- **Ziele (⚠️ niemals an automatisierte `DFU`-Einreichungspostfächer `edi302@…`, `da302@…`, `le@…`, `da@dta.aok.de` mailen!):**
  1. **IQVIA HSS:** `info302@iqvia-hss.de` (Entwurf 1, Platzhalter füllen).
  2. **BITMARCK:** `servicedesk@bitmarck.de` (Entwurf 2 inkl. Knappschaft `109905003` & SVLFG `102109128`; optional Tel. `0800-24862725`, Bereich § 302 SGB V).
  3. **AOK-Rechenzentren:** Kurzer Anruf bei einer der 3 DTA-§302-Hotlines (`069-66813-2202` IT-Services, `0202/69582852` gkv informatik oder `0921 7871 50300` kubus IT) → offizielle Auskunfts-E-Mail-Adresse erfragen, dann Fragen 1–4 aus Entwurf 3 senden.
- **Agenten-Anschluss nach Rückmeldung:** Antworten in [[2026-12-02_302-das-onboarding-und-rueckfragen]] (Abschnitte 2 & 4) festhalten; etwaige DAS-spezifische Betreff-/Anmeldehinweise in `module/abrechnung-detail.js` / `module/abrechnung-empfaenger.js` ergänzen (ohne Wachstum von `dashboard.js`), Cache-Buster hochzählen, testen & committen.

#### Schritt 2.2 — ITSG-Zertifikatsantrag für Hersteller-IK `590537440` + POSTIDENT
- **Wer:** Melih (im Browser auf `https://app.praxura.de`) → Agent (Metadaten-/Status-Check nach Import)
- **Klick-für-Klick-Ablauf (`module/itsg-zertifikat-assistent.js`):**
  1. In `https://app.praxura.de` einloggen → *Abrechnung → Einstellungen* → **ITSG-Zertifikats-Assistent** (`#itsgAssistentMount`).
  2. Ausfüllen: **IK** `590537440`, **Praxis-/Institutionsname (`OU`)** als PrintableString (z. B. `InfinityMade Softwaretest`), **Ansprechpartner (`CN`)** = natürliche Person gemäß Ausweis für POSTIDENT, starkes Passwort aus Passworttresor.
  3. 4096-Bit-RSA-Schlüsselpaar + `590537440.p10` (RSASSA-PSS) lokal im Browser erzeugen → **`.key.pem` + Passwort sofort im Passworttresor sichern**.
  4. `590537440.p10` auf `https://www.itsg-trust.de/zap/upload-request` hochladen und den **SHA-256-Hash einmalig** zwischen Praxura-Assistent und ITSG-Portal vergleichen.
  5. **POSTIDENT** abschließen und `.p7c`-Zertifikatskette (ca. 1–2 Wochen) abwarten.
  6. Nach Eingang der `.p7c`: im selben Assistenten (Schritt 2) `.p7c` + `.key.pem` + Passwort lokal zur **`.p12`** bündeln und importieren.
- **Agenten-Anschluss:** Prüfen, ob `module/abrechnung-stand.js` gültigen Status und Ablaufwarnung sauber ausweist (ohne Schlüssel/Passwort zu berühren).

#### Schritt 2.3 — Echter signierter + verschlüsselter AZE-`03/03`-Testversand
- **Vorab-Prüfung (sofort im Postfach möglich):** Prüfen, ob das fachliche Prüfprotokoll zu den 5 unverschlüsselten Physio-Testdateien vom `19.11.2026` (`TSOL0101–0105`, AZE-Ref. `590537440_20261119210004_85`) eingetroffen ist; etwaige Beanstandungen sofort durch den Agenten beheben + Regressionstest.
- **Echter `03/03`-Versand (sobald `590537440.p12` aus Schritt 2.2 vorliegt):**
  1. Synthetischen Podologie-Testsatz `TSOL0001` erzeugen (Absender `590537440`, Kasse mhplus BKK `108035612`, Empfänger AZE `107436557`, Testindikator `0`; via Testkonto in `app.praxura.de` oder `node api-backend/billing/dta/ta-validator-satz.mjs --aze`).
  2. Lokal im Browser mit `590537440.p12` signieren (RSASSA-PSS) und gegen AZE-Trust-Anchor-Zertifikat verschlüsseln (RSA-OAEP) → automatische 348-Byte-`TSOL0001.AUF` mit Kennung **`03/03`** und verschlüsselter Bytegröße.
  3. Versand per E-Mail an `inbox@tp5.arz-emmendingen.de`:
     - **Betreff:** exakt `590537440` *(kein Zusatztext)*
     - **Anhänge:** exakt **2 Dateien** — `TSOL0001` *(ohne Dateiendung)* + `TSOL0001.AUF`
     - **Strikt ohne:** ZIP, HTML-Signatur-Grafiken, Logos, vCard.
  4. **Agenten-Anschluss nach AZE-Antwort:** Eingangsbestätigung & fachliches Prüfprotokoll auswerten; bei `0` Fehlern E2E-Abnahme dokumentieren, bei Fehlercode sofort fixen + Regressionstest + Nachtest (`TSOL0002`).

---

### Phase 3 — Live-Erprobung & Stichtagswartung (Dez 2026 – Feb 2027)

#### Schritt 3.1 — Podologie-Pilotpraxis Ende-zu-Ende bis Zahlungseingang
- **Voraussetzungen:** relevante DAS aus Schritt 2.1 geklärt + AZE-`03/03`-Abnahme aus Schritt 2.3 grün.
- **Ablauf:**
  1. Praxis-Stammdaten prüfen (echte 9-stellige Praxis-IK ≠ `590537440`, PLZ, `abrechnungscode 71`, Bankverbindung, Steuernummer).
  2. Eigenes Praxis-ITSG-Zertifikat nach Schritt 2.2 erstellen (`.p10` → POSTIDENT → `.p7c` → `.p12`).
  3. Falls laut Schritt 2.1 erforderlich: DAS-Kommunikationspartner-Anmeldung + Erprobungslauf (`UNB`-Testindikator `1`).
  4. Erste echte Podologie-Abrechnung: Muster 13 (`78xxx`, `befundpauschale-regeln.js` aktiv) → Preflight `0` Blocker → DTA → Browser-Signatur & -Verschlüsselung (`03/03`) → 2-Datei-E-Mail → Begleitzettel + Muster 13 per Einwurfeinschreiben an `VKG 09`-Papierannahmestelle (9-Monats-Ausschlussfrist) → „Als gesendet markieren“ → nach DAS-Quittung „Annahme bestätigt“ (startet 21-Tage-Frist) → Zahlungseingang prüfen (bei Absetzung: ZAA-Import + Korrektur `VKZ 04`).

#### Schritt 3.2 — Stichtag `01.01.2027` (Q1/2027 Kostenträger + `VERSION` MINOR-Regel)
- **Nachzügler `BK`, `IK`, `EK`:** Sobald `tools/kostentraeger-check.mjs` neue Q1/2027-Dateien meldet, führt der Agent Schritt 1.2 erneut deterministisch aus.
- **Stichtagsumschaltung am/ab `01.01.2027`:**
  1. Postgres-16 Box-Seed (`stichtag = 2027-01-01`) erzeugen (`AO05Q127_KE0` inkl. Deaktivierung `106198626` + alle Q1/2027-Dateien aktiv), 2× `dogrula()` + CI-Bekçi-Dry-Run (`karar: sessiz`).
  2. Nach GO: Live-SaaS-Sync (`synchronisiere({ write: true })`) + Idempotenzcheck (`0` Reständerungen).
- **Release-Regel (`R6`):** Beim nächsten manuellen Release in `VERSION` mindestens **`MINOR`** (nicht `PATCH`) erhöhen, da Migration `0151` (bzw. Q1/2027-Seed) hinzugekommen ist.

#### Schritt 3.3 — Stichtag `01.02.2027` (TP5 V22 / Anlage 3 V22 / Anhang 03 V10)
- **Stand:** Code-Umstellung ist abgeschlossen und am Original belegt (`api-backend/billing/dta/tp5-version.js` schaltet am `01.02.2027` automatisch von `:21:0:0` auf `:22:0:0`, Übergangsfrist bis `30.04.2027`; [[REGISTER]] Einträge zu Anlage 3 V22 & Anhang 03 V10 `✅ abgedeckt`).
- **Optionaler Probelauf (Januar 2027):** Testlauf mit Hersteller-IK `590537440` und Stichtag `>= 2027-02-01` gegen AZE (`:22:0:0`).

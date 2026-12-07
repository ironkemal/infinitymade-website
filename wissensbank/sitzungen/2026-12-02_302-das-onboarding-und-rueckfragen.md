---
titel: §302-Abrechnung — DAS-Onboarding-Checkliste, Rückfrage-Entwürfe & TP5-V22-Abgleich
typ: sitzungsnotiz
angelegt: 2026-12-02
quelle: Amtliche Kostenträgerdateien Q4/2026 (AO05Q426_KE2, BK05Q426_KE0, IK05Q426_KE0, EK05Q426_KE3, BN050526_KE0, LK05Q226_KE0) + Anhang 01/02/03 V10 + Anlage 1 V22
tags: [sitzung, 302, abrechnung, das, onboarding, iqvia, bitmarck, aok, v22, emailweg]
---

# §302-Abrechnung — DAS-Onboarding, Rückfrage-Entwürfe & V22-Stand (02.12.2026)

> ⚠️ **Hinweis:** Dies ist eine interne Arbeits- und Vorbereitungsnotiz, keine amtliche Quelle (siehe [[README]] und [[SITZUNGEN]]). Verbindliche Vorgaben ergeben sich ausschließlich aus den amtlichen Dokumenten in `wissensbank/` sowie den schriftlichen Auskünften der jeweiligen Datenannahmestellen (DAS). **Keine der E-Mail-Vorlagen in diesem Dokument wurde versendet.**

---

## 1. Technische Einordnung (Stand 02.12.2026, Nachtrag 07.12.2026)

> **Nachtrag 07.12.2026 (siehe [[2026-12-07_302-live-saas-sync-und-restpunkte-plan]]):** `0135` ist inzwischen in `ZINCIR` aufgenommen, `dfu_email` wird über `besteDfuEmailJeIk()` dauerhaft im Lader/Kutu-Seed/Seed-Generator mitgeführt (`37/37` DFU-070-E-Mails inkl. Knappschaft `109905003` & BITMARCK/SVLFG `102109128`, beide `le@bitmarck-daten.de`), der gemeinsame Box-Seed `0151_seed_kostentraeger_20261207.sql` (inkl. `AO05Q426_KE3`, `EK05Q426_KE3` und Vorab-Enddatum `106198626` aus `AO05Q127_KE0`) ist gepusht/CI-geprüft (alter Bekçi-Fall `20261201-kostentraeger-1` damit abgelöst) und der **Live-SaaS-Sync** wurde am `07.12.2026` live ausgeführt und idempotent verifiziert (`0` Reständerungen).

- **Dynamischer DB-Lookup für `dfu_email` (Commit `36351d81`, gepusht & live):** `ermittleDasDfuEmail()` in `module/abrechnung-empfaenger.js` liest bevorzugt `public.kostentraeger.dfu_email` (Migration `0135`) und fällt auf `DAS_DFU_EMAIL_FALLBACK` zurück (kompatibel mit älteren On-Prem-Boxen ohne `0135`, geschützt gegen Race Conditions und ungültige Adresswerte).
  - *Abgeschlossen 06./07.12.2026:* `tools/kostentraeger-annahmestellen-laden.mjs`, `api-backend/billing/kostentraeger/lade-plan.js` und `tools/kostentraeger-kutu-seed.mjs` (`ZINCIR`) führen `dfu_email` nun vollständig mit (`d70caf11`..`29ab1f28` + `0151`).
- **Kostenträger-Nachlieferung `EK05Q426_KE3.txt` (Stichtag 01.12.2026):**
  - Direkter Diff gegen `EK05Q426_KE2.txt` bestätigt: Der TK-DAS-Wechsel betrifft nur Abrechnungscodes `75` (SAPV) und `76` (§ 132g SGB V) — **Heilmittel (`71` Podologie, `22` Physio, `23` Logo, `26` Ergo) sind nicht betroffen.** Die aktualisierte IQVIA-E-Mail `edi302@iqvia-hss.de` für `661430035` ist in Migration `0135` und im Frontend-Fallback bereits enthalten.
  - Der Bekçi-Lauf (`46657967379`) hat Fall `20261201-kostentraeger-1` auf `origin/bekci-vakalar` angelegt und per Telegram zugestellt (`mesajId: 32`, Status `acik`, wartet auf Freigabe).
- **Stichtag 01.02.2027 — TP5 V22 / Anlage 3 V22 / Anhang 03 V10 (am Original geprüft):**
  - **Anlage 1 TP5 V22** (`Anlage_1_TP5_V22_20260521.txt`, Deckblatt + Kap. 5.5.3.3): fachliche Änderungen betreffen nur Hebammen (`5.5.3.7`). Der Stichtagsschalter `api-backend/billing/dta/tp5-version.js` schaltet am `01.02.2027` automatisch von `:21:0:0` auf `:22:0:0` (Übergangsfrist bis `30.04.2027`).
  - **Anlage 3 V22** (`api-backend/billing/codes/anlage3_v22.js`, verifiziert 13.09.2026, `O-80`): für Heilmittel inhaltlich identisch zu V21 (einzige Änderung § 8.1.5.1 Haushaltshilfe). Keine Code-Umstellung erforderlich.
  - **Anhang 03 V10** (`Anhang_03_Anlage_1_TP5_V10_20260414.txt`, Z. 26–27): einzige Änderung gegenüber V09 ist Abschnitt 8.14 (Haushaltshilfe). Der Parser `api-backend/billing/kostentraeger/parser.js` verarbeitet V10 ohne Anpassung.
  - **Restpunkt 01.02.2027:** Lediglich ein freiwilliger Probelauf mit Test-IK (`590537440`) im Januar 2027.

---

## 2. Amtliche DAS-Kontakte & Klärungsstatus (Q4/2026)

Alle Adressen und Funktionskontakte stammen deterministisch aus den aktiven Q4/2026-Kostenträgerdateien in `wissensbank/gemeinsam/kostentraeger/` (`DFU`-Segment Protokoll `070` und `ASP`-Segment; ohne persönliche Sachbearbeiternamen).

| Betreiber / DAS | Beispiel-IKs | DFU-E-Mail (`070`) | Offizieller Funktionskontakt (`ASP`) | Klärungsstatus |
|---|---|---|---|---|
| **AZE Emmendingen** | `107436557` | `inbox@tp5.arz-emmendingen.de` | Bereits direkt geklärt | ✅ Schriftl. Bestätigung 03.11.2026 (E-Mail-Weg, Betreff = 9-stellige IK, 2 Anhänge ohne ZIP, 348-B-`.AUF`) |
| **IQVIA HSS GmbH** *(ehem. DAVASO)* | `661430035`, `661400233`, `661400051`, `661430046` | `edi302@iqvia-hss.de` (`661430035`/`…233`) · `da302@iqvia-hss.de` (`661400051`/`…046`) | `info302@iqvia-hss.de` · Tel. `0341/25920-0` / `-37` (Abrechnungsverfahren) / `-66` (Datenaustausch) | ⏳ **Offen** (Entwurf 1 unten) |
| **BITMARCK GmbH** *(inkl. Knappschaft & SVLFG)* | `104027544`, `109900019`, `109905003` *(Knappschaft)*, `102109128` *(SVLFG)*, `104593971` | `le@bitmarck-daten.de` (`104027544`/`109900019`/`109905003`/`102109128`) · `le-ek@bitmarck-daten.de` (`104593971`) | `servicedesk@bitmarck.de` · Tel. `0800-24862725` (`§ 302 SGB V`) | ⏳ **Offen** (Entwurf 2 unten) |
| **AOK-Datenannahme** *(gkv informatik, IT-Services, kubus IT)* | 18 AOK-IKs (u. a. `100295017`, `105810615`, `108018007`, `108310400`, `109519005`) | `da@dta.aok.de` | IT-Services Team Leistungserbringer DTA § 302: `069-66813-2202` · gkv informatik Datenannahme: `0202/69582852` · kubus IT DTA § 302: `0921 7871 50300` | ⏳ **Offen** (Entwurf 3 unten) |
| **DDG Essen** | `660510336` | `dta302@ddg-online.de` | — *(laut Q4-Datei ohne `ASP`-E-Mail)* | 🟡 Nachzug nach Pilotbedarf |
| **vdek (TK / BARMER)** | `101575519`, `104940005` | `dav001@vdek-dav.de` · `dav-le@vdek-dav.de` | Fachliche Betreuung laut Datei u. a. IQVIA HSS (`0341/25920-37`) | 🟡 Nachzug (Heilmittel TK/BARMER laufen i. d. R. über IQVIA) |
| **Mobil ISC / CONDATESTA / GFS / CONVEMA / KV Service Plus** | `102193212`, `661400073`, `661420011`, `590301867`, `590311426` | `dav@mobil-isc.de`, `dta302@condatesta.de`, `datenservice@gfs-web.de`, `dta302@convema.com`, `dta@kv-service-plus-gmbh.de` | `dav-service@mobil-isc.de` · `clearing@condatesta.de` · `info@gfs-web.de` | 🟡 Nachzug bei Bedarf |

**Spezifikationsgrundlage der Rückfragen:**
- `Anhang_02_Anlage_1_TP5_Kapitel_9_Pruefverfahren_20031110.txt` **§ 3.1 (Prüfstufe 1, Z. 99–101):** Prüft, „ob der Leistungserbringer bzw. die Abrechnungsstelle als Kommunikationspartner für den Datenaustausch bereits angemeldet wurde.“
- `Anhang_02` **§ 6 (Erprobungsverfahren, Z. 156–160):** Übergang von Erprobung (`UNB` Testindikator `1`) zum Echtverfahren nach Zulassung durch die Krankenkasse/DAS.
- `Anhang_01_Anlage_1_TP5_Kapitel_4_Datenuebermittlung_20170831.txt` **§ 4.1 (Z. 80):** E-Mail-Übermittlung gemäß GGT Anlage 7; **§ 4.3:** Physikalischer Dateiname `ESOL0nnn` / `TSOL0nnn` + `.AUF`.

---

## 3. Versandfertige Rückfrage-Entwürfe (Vorlagen für Melih — nicht gesendet)

> Vor dem Versand Platzhalter in `[eckigen Klammern]` ausfüllen. Nicht an die `DFU`-Einreichungsadressen (`edi302@…`, `le@…`, `da@dta.aok.de`) senden — diese sind automatisierte Datenannahme-Postfächer!

### Entwurf 1 — IQVIA HSS GmbH (ehem. DAVASO)
- **An:** `info302@iqvia-hss.de`
- **Betreff:** Anfrage § 302 SGB V (Heilmittel) – Voraussetzungen für E-Mail-Übermittlung (Protokoll 070) & Anmeldung als Kommunikationspartner

```text
Sehr geehrte Damen und Herren,

wir entwickeln die Praxissoftware Praxura für Heilmittelpraxen (Podologie, Physiotherapie, Ergotherapie, Logopädie). Unsere Kunden möchten als Selbstabrechner ihre §-302-SGB-V-Abrechnungsdateien direkt aus dem eigenen Praxis-E-Mail-Postfach (DFÜ-Protokoll 070, gemäß GGT Anlage 7 & SECON ab 01.01.2026: RSASSA-PSS-Signatur, RSA-OAEP-Verschlüsselung, Auftragsdatei 348 Byte mit Kennung 03/03) an Ihre Datenannahmestellen (u. a. IK 661430035 / edi302@iqvia-hss.de sowie IK 661400051 / da302@iqvia-hss.de) übermitteln.

Für unsere Onboarding-Anleitung bitten wir um eine kurze Auskunft zu folgenden Punkten:

1. Anmeldung / Absender-Registrierung: Muss sich eine selbstabrechnende Heilmittelpraxis vor der ersten E-Mail-Einreichung bei Ihnen als Kommunikationspartner anmelden bzw. ihre Absender-E-Mail-Adresse vorab registrieren? Falls ja, welches Formular oder welchen Weg nutzen Praxen dafür?
2. Formale Mail-Vorgaben: Gibt es spezielle Vorgaben für den E-Mail-Betreff (z. B. ausschließlich die 9-stellige Absender-IK) und die Dateianhänge (verschlüsselte Nutzdatei ESOL0nnn ohne Endung + ESOL0nnn.AUF als zwei getrennte Anhänge ohne ZIP)?
3. Test- und Erprobungsverfahren: Ist für eine neue Praxis ein Erprobungslauf (UNB-Testindikator 1) erforderlich, und besteht vorab die Möglichkeit, mit unserer Software-Hersteller-IK 590537440 eine synthetische Testdatei (TSOL, Testindikator 0) technisch prüfen zu lassen?
4. Rückmeldungen: Erfolgen Eingangsbestätigungen und etwaige Fehler-/Abweisungsprotokolle automatisch per E-Mail an die jeweilige Absenderadresse der Praxis?

Vielen Dank vorab für Ihre Unterstützung.

Mit freundlichen Grüßen
[Name]
[Unternehmen / Praxura]
[Telefonnummer]
[Antwort-E-Mail-Adresse]
```

### Entwurf 2 — BITMARCK GmbH
- **An:** `servicedesk@bitmarck.de` *(Rückfrage ggf. telefonisch unter `0800-24862725`, Bereich § 302 SGB V)*
- **Betreff:** Anfrage § 302 SGB V (Heilmittel) – Anmeldung als Kommunikationspartner & E-Mail-Einreichung (le@bitmarck-daten.de / le-ek@bitmarck-daten.de)

```text
Sehr geehrte Damen und Herren,

wir betreuen Heilmittelpraxen (Podologie, Physiotherapie, Ergotherapie, Logopädie), die als Selbstabrechner ihre §-302-SGB-V-Daten direkt aus ihrem eigenen E-Mail-Postfach (DFÜ-Protokoll 070, SECON ab 01.01.2026: RSASSA-PSS-Signatur, RSA-OAEP-Verschlüsselung, 348-Byte-Auftragsdatei 03/03) an Ihre Datenannahmestellen (IK 104027544 / 109900019 / 109905003 / 102109128 an le@bitmarck-daten.de sowie IK 104593971 an le-ek@bitmarck-daten.de) übermitteln möchten.

Könnten Sie uns bitte kurz mitteilen:

1. Ist bei BITMARCK vor der ersten E-Mail-Übermittlung eine vorherige Anmeldung der Praxis als Kommunikationspartner (inkl. Registrierung der Absender-E-Mail-Adresse und IK) erforderlich? Falls ja, wo finden Praxen das Anmeldeformular bzw. den Kontakt?
2. Welche Vorgaben gelten für E-Mail-Betreff (z. B. nur die 9-stellige Absender-IK) und Anhänge (verschlüsselte Datei ESOL0nnn ohne Endung + ESOL0nnn.AUF, getrennt, kein ZIP)?
3. Ist vor Echtdaten ein Erprobungsverfahren (UNB-Testindikator 1) vorgesehen, und können wir als Softwarehersteller vorab eine synthetische Testdatei (TSOL, Testindikator 0) mit unserer Hersteller-IK 590537440 einreichen?
4. Gehen Annahmebestätigungen und Fehlerprotokolle automatisch an die Absender-E-Mail-Adresse der Praxis?

Vielen Dank im Voraus für Ihre kurze Rückmeldung.

Mit freundlichen Grüßen
[Name]
[Unternehmen / Praxura]
[Telefonnummer]
[Antwort-E-Mail-Adresse]
```

### Entwurf 3 — AOK-Datenannahmestellen (`da@dta.aok.de`)
- **Kontaktweg:** In `AO05Q426_KE2.txt` sind für die AOK-Rechenzentren telefonische DTA-§302-Hotlines hinterlegt (u. a. IT-Services Team Leistungserbringer DTA § 302: `069-66813-2202`, gkv informatik Datenannahme: `0202/69582852`, kubus IT DTA § 302: `0921 7871 50300`). Dort kurz eine offizielle Auskunfts-E-Mail-Adresse erfragen (nicht an `da@dta.aok.de` schreiben!) und denselben Fragenkatalog senden oder telefonisch klären:
  1. Gilt für `da@dta.aok.de` eine einheitliche Anmeldung als Kommunikationspartner für alle AOK-Regionen oder je regionaler AOK / Rechenzentrum (gkv informatik, IT-Services, kubus IT)?
  2. Muss die Absender-E-Mail-Adresse der Praxis vorher freigeschaltet werden (Whitelist / Anmeldeformular)?
  3. Betreff-Konvention (nur 9-stellige Absender-IK?) und Anhangsformat (`ESOL0nnn` ohne Endung + `ESOL0nnn.AUF`, kein ZIP).
  4. Vorab-Test mit Hersteller-IK `590537440` (`TSOL`, Testindikator `0`) und Erprobungsverfahren für neue Praxen (`UNB` `1`).

---

## 4. Onboarding-Checkliste für eine neue Praxis (§ 302 E-Mail-Weg ohne dakota.le)

Diese Checkliste wird nach Eingang der Antworten von IQVIA, BITMARCK und AOK final geschärft:

### Phase 1 — Einmalige Vorbereitung der Praxis (2–3 Wochen vor erster Abrechnung)
- [ ] **Stammdaten prüfen:** 9-stellige Praxis-IK, korrekte PLZ (wichtig für landesspezifische DAS via `bundeslandVkg`), Fachbereich/Abrechnungscode (`71` Podologie, `22` Physio, `23` Logo, `26` Ergo), Bankverbindung und Steuernummer in Praxura vollständig hinterlegt.
- [ ] **ITSG-Zertifikat beantragen (ohne dakota.le):**
  1. In Praxura unter *Abrechnung → Einstellungen* den ITSG-Assistenten öffnen.
  2. 4096-Bit-Schlüsselpaar lokal im Browser erzeugen → **privaten Schlüssel (`.key.pem`) verschlüsselt sichern** (Passwort im Passwortmanager ablegen — ohne diese Datei ist das spätere Zertifikat nicht nutzbar!).
  3. Erzeugte `.p10`-Antragsdatei bei `https://www.itsg-trust.de/zap/upload-request` hochladen und den angezeigten SHA-256-Hash mit dem Antrag abgleichen.
  4. Identitätsprüfung per **POSTIDENT** abschließen und Freischaltbrief / `.p7c`-Zertifikatskette abwarten (ca. 1–2 Wochen).
  5. Erhaltene `.p7c` im Praxura-Assistenten lokal mit dem gesicherten privaten Schlüssel zur `.p12` bündeln und in Praxura importieren (Ablauf-Erinnerung erscheint automatisch ab 45 / 30 / 14 Tagen vor Ablauf).
- [ ] **Praxis-E-Mail-Postfach für § 302 vorbereiten:**
  - Ein festes, gut überwachtes Praxis-Postfach wählen (damit Eingangsbestätigungen und Fehlerprotokolle nicht übersehen werden).
  - Für Abrechnungs-Mails **HTML-Signatur-Grafiken, Logos und vCards deaktivieren** (manche Annahmestellen werten zusätzliche Anhänge als Abweisungsgrund).
- [ ] **Kommunikationspartner-Anmeldung / Erprobung (je Kassenart):**
  - *AZE Emmendingen (`107436557`):* Freigabe hängt an der Praxis-IK; E-Mail-Weg für Test- und Echtbetrieb bestätigt.
  - *IQVIA HSS, BITMARCK, AOK:* Vor erster Abrechnung gemäß finaler Auskunft aus Abschnitt 3 anmelden / ggf. Erprobungsdatei einreichen.

### Phase 2 — Ablauf pro Abrechnungslauf
- [ ] **1. Erstellen & Prüfen:** Verordnungen auswählen, Preflight ohne Blocker prüfen, DTA erzeugen.
- [ ] **2. Lokal signieren & verschlüsseln:** Mit der eigenen `.p12` im Browser signieren (RSASSA-PSS; privater Schlüssel verlässt den Rechner nicht) → Praxura verschlüsselt gegen das ITSG-Empfängerzertifikat der DAS und baut die 348-Byte-Auftragsdatei automatisch auf `03/03` + verschlüsselte Bytegröße neu.
- [ ] **3. Zwei Dateien per Praxis-E-Mail senden:**
  - Versandhilfe in Praxura öffnen → **Ziel-E-Mail-Adresse** und **Betreff (exakt die 9-stellige Praxis-IK, kein Zusatztext!)** kopieren.
  - Genau **2 Dateien** herunterladen und als getrennte Anhänge senden:
    1. Verschlüsselte Nutzdatei (`ESOL0nnn`, **ohne Dateiendung**)
    2. Auftragsdatei (`ESOL0nnn.AUF`)
  - **Kein ZIP**, keine weiteren Anhänge, keine Signatur-Grafik, keine vCard.
  - Danach in Praxura als **„Als gesendet markieren“** bestätigen.
- [ ] **4. Urbelege (Muster 13) + Begleitzettel per Post senden:**
  - Druckbare Umschlag-Übersichtsliste & Begleitzettel aus Praxura ausdrucken, Urbelege beilegen und per **Einwurfeinschreiben** an die ausgewiesene Papierannahmestelle (`VKG 09`) senden.
  - Ausschlussfrist im Blick behalten (Podologie: **9 Monate**, Rahmenvertrag § 18 Abs. 5).
- [ ] **5. Eingangsbestätigung & Zahlungseingang verfolgen:**
  - Sobald die positive Empfangsbestätigung der DAS per E-Mail eingeht, in Praxura **„Annahme bestätigt“** setzen → startet die Überwachung der **21-Kalendertage-Zahlungsfrist** (ab vollständigem Eingang von Daten **und** Urbelegen).
  - Bei Fehler-/Absetzungsprotokoll: Datei importieren bzw. Absetzung an der Verordnung erfassen (synchronisiert automatisch auf `abrechnung_zeile` für Korrektur VKZ `04`).

---

## 5. Was noch extern offen ist

1. Rückfrage-Entwürfe (Abschnitt 3) durch Melih absenden und Antworten hier in Abschnitt 2 & 4 nachtragen.
2. Echter ITSG-Zertifikatsantrag für Hersteller-IK `590537440` + POSTIDENT + einmaliger SHA-256-Hash-Vergleich im ITSG-Portal.
3. Echter signierter + verschlüsselter AZE-Testversand (`TSOL0001` + `TSOL0001.AUF`, `03/03`) an `inbox@tp5.arz-emmendingen.de` (sowie Prüfung, ob für `TSOL0101–0105` vom 19.11. die finale AZE-Prüfantwort im Postfach liegt).
4. Pilotpraxis-Echtlauf (Podologie) bis zum Zahlungseingang auf dem Praxiskonto.
5. ~~Nach `0135`-Aufnahme in `ZINCIR`: `dfu_email`-Mitführung im Kostenträger-Loader/Kutu-Seed für Q1/2027~~ — ✅ **erledigt am 06./07.12.2026** (`0151` + Live-SaaS-Sync `37/37` `dfu_email`, Details in [[2026-12-07_302-live-saas-sync-und-restpunkte-plan]]).

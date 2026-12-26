# Praxura Merkez

Zentraler Namensdienst für Kunden-Boxen (Sprint K2b.2 / K2b.17, Register `onprem/REGISTER.md` O-161).
Läuft **nur in der Zentrale** (eigene kleine VPS, nicht auf dem n8n-/calendar-api-Server).
**Nicht für Boxen:** dieser Ordner gehört nicht in das Box-Image (`api-backend/Dockerfile` kopiert
Verzeichnisse einzeln) und nicht ins Web (`.vercelignore`).

**Auf der VPS (07.10.2026):** Sparse-Checkout reicht mit `/merkez/` allein NICHT — `server.js`/`admin.js`
importieren zwei Dateien aus `api-backend/`. Muster (`git sparse-checkout set --no-cone`):
`/merkez/` · `/api-backend/routes/mitarbeiter-zugang-code.js` · `/api-backend/merkez-istemci/signatur.js` · `/api-backend/merkez-istemci/ki-bericht-schema.js` · `/api-backend/lib/berlin-tag.js` · `/api-backend/ai/ki-config.js` (KI-Jeton, 3b.4) · `/api-backend/ai/ki-preise.js` · `/api-backend/lib/pakete.js` (Lizenz O-33, 08.12.2026 — **fehlt sie, startet Merkez nicht**).
Kommt ein neuer `../api-backend/`-Import dazu, muss das Muster auf der VPS mitwachsen.

Was es tut: Einrichtungscode → zufälliger Name (`wort-wort-NN`) → DNS-Einträge bei Cloudflare
(`_acme-challenge`-CNAME, CAA, später A) + ein acme-dns-Konto. Die Box beweist ihre Identität mit
einem Ed25519-Schlüssel (`api-backend/merkez-istemci/`); Merkez speichert nur den öffentlichen Teil.
Dieselbe Identität gilt später für Postfach-Abruf (Y3) und KI-Jeton (3b.4).

## Umgebung

| Variable | Zweck |
|---|---|
| `BOX_DOMAIN` | Zone der Box-Namen (Pflicht, im Code kein Standardwert) |
| `CF_ZONE_ID`, `CF_API_TOKEN` | Cloudflare — Token nur DNS:Edit, eine Zone, IP-Filter = diese VPS (O-161 (6)) |
| `ACME_DNS_INTERN_URL` | lokales acme-dns (`/register`, nur von hier erreichbar) |
| `ACME_DNS_URL` | öffentliche acme-dns-Adresse (`/update`), wird der Box mitgegeben |
| `MERKEZ_DB` | SQLite-Datei (Standard `./merkez.sqlite`) |
| `MERKEZ_HOST` | erwarteter Host-Header — **Pflicht** (Start bricht sonst ab) |
| `MERKEZ_TRUST_PROXY` | ganze Zahl: Proxy-Stufen für die Quell-IP (`/v1/ip` Modus `internet`, Rate-Limits). Bei Bindung an Loopback **Pflicht** |
| `MERKEZ_DEV` | `1` = nur lokale Entwicklung: hebt die beiden Pflichten oben auf |
| `PORT`, `HOST` | Standard `8788`, `127.0.0.1` |
| `KI_ENTRA_TENANT_ID`, `KI_ENTRA_CLIENT_ID` | Entra-App für die KI-Jeton-Ausgabe (UUID). Optional: fehlt etwas oder ist ungültig, antwortet `/v1/ki/jeton` 503 `ki_aus` (eine Warnzeile beim Start, der Dienst läuft weiter). **`KI_ENTRA_CLIENT_ID` darf NICHT die Identität der SaaS-VPS sein** (O-169 (4)) |
| `KI_ENTRA_CLIENT_SECRET` | Secret dieser App — **nur** in der Merkez-Umgebung (O-169 (8), G2), nie in einer Box, nie im Log |
| `KI_ENDPOINT` | `https://<host>/` — nur Host, Port 443, kein Pfad/Query |
| `KI_DEPLOYMENT`, `KI_REGION` | Deployment-Name (`[a-zA-Z0-9_-]{1,64}`); Region aus der EU-Liste von `ai/ki-config.js` |
| `KI_API_VERSION` | Standard `2024-10-21` (gpt-5 / gpt-4o-transcribe: `2025-03-01-preview`) |
| `KI_DEPLOYMENT_TRANSCRIBE` | optional: Diktat-Deployment (z. B. `gpt-4o-transcribe`) |
| `KI_ENDPOINT_TRANSCRIBE`, `KI_REGION_TRANSCRIBE` | optional (O-260): eigene Transkriptions-Ressource; Region dann Pflicht, nie vom Text geerbt. Host muss in `VERIFIED_AZURE_HOSTS` des Box-Images stehen |
| `KI_MODEL_FAMILY` | optional (O-260): `standard` (gpt-4o/4.1) oder `reasoning` (gpt-5) — geht mit dem Jeton an die Box |
| `KI_MONATS_LIMIT` | Standard-Kontingent je Box und Berliner Kalendermonat (Standard `600`); je Box übersteuerbar per CLI |
| `LIZENZ_PRIVKEY_DATEI` | O-33: Pfad zum privaten Ed25519-Lizenzschlüssel (PKCS#8-PEM, Besitzer = Dienstbenutzer, 0600), erzeugt mit `admin.js lizenz-schluessel-neu`. Optional: fehlt sie, antwortet `/v1/lizenz/erneuern` 503 `lizenz_aus` (Box behält ihre Lizenz). Gesetzt, aber unlesbar → Start scheitert |
| `MERKEZ_ADMIN_PUBKEY`, `MERKEZ_ADMIN_ALLOWED_IPS` | interne Admin-Bridge: Ed25519-Prüfschlüssel (SPKI/Base64URL) und kommagetrennte erlaubte Quell-IPs für signierte Ops-Brückenanfragen |

Der Reverse-Proxy muss Pfad und Query **unverändert** durchreichen (sie sind Teil der Signatur)
und TLS terminieren. Node ≥ 22.13 (`node:sqlite`).

## Schnittstelle KI-Jeton (3b.4)

`POST /v1/ki/jeton` — signiert (wie `/v1/ip`), Body `{antragsteller:"praxura-box", report:null|{reportId,windowStart,windowEnd,taskTotals}}`.
Antwort 200: `{token, exp, endpoint, deployment, region, apiVersion, acknowledgedReportId?, rejectedReportId?}` (`exp − jetzt ≤ 3600`). `rejectedReportId` = Bericht dauerhaft abgelehnt (abweichender Inhalt unter bekannter ID oder ungültig) → Box verwirft ihn statt ihn ewig mitzusenden (O-169 γ; Client-Seite M4.11 offen).

| Status | Bedeutung |
|---|---|
| 402 `{code:"AI_QUOTA_EXCEEDED", resetAt}` | Monatskontingent der Box erschöpft; `resetAt` = UNIX-Sek. des Monatsanfangs Europe/Berlin. Box soll KI bis `resetAt` pausieren (⚠️ heutiger Client `api-backend/ai/ki-jeton.js` sperrt bis zum Neustart und wertet auch 429 als Kontingent — offen für M4.11, onprem O-169 α/β) |
| 503 `ki_aus` / `ki_nicht_freigeschaltet` / `dienst` | global aus oder Konfiguration unvollständig / Box nicht freigeschaltet / Entra-Fehler. **Nie 429** (der Client würde 429 als Kontingent-Ende lesen); auch das Rate-Limit antwortet 503 |
| 401 | Signatur, unbekannte oder gesperrte Box (kein Orakel) |

Zählung = Merkez-Wahrheit: ein ausgegebenes Jeton = ein Zähler-Eintrag (`ki_ausgabe`, Monat Europe/Berlin). Erhält dieselbe Box dasselbe noch gültige Jeton erneut (zwei Worker), wird nicht doppelt gezählt. Das Entra-Token wird im RAM wiederverwendet, solange die Restlaufzeit ≥ 45 min ist; es landet nie in DB oder Log. Berichte (nur Summen) werden idempotent je (Box, reportId) gespeichert und quittiert.
Eine gesperrte Box (`iptal`) kommt nur über `entsperren <name> ENTSPERREN-<name>` (CLI) bzw. Ops → Boxen → „Entsperren …“ zurück: einmaliger Code (72 h), neuer Schlüssel, KI danach aus. `kod-rebind` gilt nur für aktive Boxen; Sperren beendet offene Wiederverbindungs-Codes.
Neu-Bindung (`kod-rebind`) überträgt Zähler und Berichte auf die neue Box-ID (sonst wäre sie eine Kontingent-Umgehung).

KI-Verwaltung (CLI, alles im adminlog): `ki-an <name>` · `ki-aus <name>` · `ki-limit <name> <n|standard>` · `ki-global an|aus` · `ki-stand [name]`.
Bestehende Boxen sind nach dem Update `aus` (Opt-in, K-20); der globale Schalter ist standardmäßig `aus`.
⚠️ **`ki-global an` erst nach O-169 Bedingung 7 + ORG-Freigabe.** Nicht zum Ausprobieren auf der Produktiv-VPS.

**Nächtlicher Abgleich (O-169 Bed. 7):** `node admin.js ki-abgleich <JJJJ-MM-TT> <azure_tokens> [--abschalten] [--toleranz-prozent=N] [--toleranz-tokens=N]`
— UTC-Tag (nicht Berlin), nur abgeschlossene Tage; Azure-Summe ↔ letzter Bericht je Box (Standard +10 % +20 000).
Exit **0** = im Rahmen · **2** = überschritten · **1** = ungültige Eingabe (nie still „ok"). `--abschalten` setzt dann
`ki_global=aus` (Akteur `ki-abgleich-auto`), nie `an` — **erst nach O-186** (Box meldet den letzten Tagesstand nicht
nach). Azure-Zahl nur aus der Box-eigenen Ressource (S-55 A/B); Timer 02–03 UTC für den Vortag, Optionen in der
Unit-Datei im Repo (keine Env, Drift).

**Automatisierter Dual-Resource-Läufer (`ki-abgleich-nacht.js`):**
`node ki-abgleich-nacht.js [JJJJ-MM-TT] [--abschalten] [--toleranz-prozent=N] [--toleranz-tokens=N] [--toleranz-audio-sek=N]`
— Prüft automatisch den abgeschlossenen Vortag (UTC) getrennt für **DE Text** (Standardtoleranz +10 % +20 000 Tokens) und **SE Audio** (Standardtoleranz +10 % +180 s), zieht bei gesetztem `SAAS_ABGLEICH_URL` verifizierte SaaS-Summen ab, schätzt die EUR-Kosten über `api-backend/ai/ki-preise.js`, protokolliert in `adminlog` (`ki-abgleich-nacht` / `ki-abgleich-fehler`) und sendet bei Überschreitung oder Abruffehler eine Alarm-Mail (ohne PHI/Secrets). Vorübergehende Azure-/Abruffehler schalten `ki_global` **nie** automatisch aus.

| Variable (`abgleich.env`) | Zweck |
|---|---|
| `AZURE_MONITOR_TENANT_ID`, `AZURE_MONITOR_CLIENT_ID`, `AZURE_MONITOR_CLIENT_SECRET` | Entra-App (Reader) für `management.azure.com/.default` (Fallback: `AZURE_TENANT_ID`/`KI_ENTRA_*`) |
| `AZURE_TEXT_RESOURCE_ID` | vollständige ARM-Ressourcen-ID der DE-Text-Ressource (Pflicht) |
| `AZURE_TEXT_METRICS`, `AZURE_TEXT_DEPLOYMENT`, `AZURE_TEXT_MODEL` | Metriknamen (Standard `ProcessedPromptTokens,GeneratedTokens`), optionaler Deployment-Filter, Modellname (Standard `gpt-5-mini`) |
| `AZURE_AUDIO_RESOURCE_ID`, `AZURE_AUDIO_METRICS`, `AZURE_AUDIO_DEPLOYMENT`, `AZURE_AUDIO_MODEL` | optional: ARM-Ressourcen-ID der SE-Audio-Ressource, Metriknamen (Standard `ProcessedAudioSeconds`), Filter, Modellname (Standard `gpt-4o-transcribe`) |
| `SAAS_ABGLEICH_URL`, `SAAS_ABGLEICH_SECRET` | optional: HTTPS-Endpunkt für verifizierte SaaS-Tagessummen `{ textTokens, audioSeconds }` bei geteilter Ressource |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, `ALERT_EMAIL_TO` | SMTP-Versand und Empfängeradresse für Überschreitungs-/Fehler-Alarme |

Systemd-Vorlagen unter `merkez/systemd/`: `praxura-ki-abgleich.service` (`Type=oneshot`, `EnvironmentFile=/etc/praxura-merkez/abgleich.env`, Härtungsdirektiven, `--abschalten` standardmäßig auskommentiert) und `praxura-ki-abgleich.timer` (`OnCalendar=*-*-* 02:30:00 UTC`, `RandomizedDelaySec=120`, `Persistent=true`).
Für den SMTP-Versand ist `nodemailer` direkt in `merkez/package.json` enthalten (`cd merkez && npm install`).

## Schnittstelle Lizenz (O-33)

Vertrag: `api-backend/merkez-istemci/LIZENZ-VERTRAG.md`. Merkez ist Eigentümer der Lizenz (Spalten in `boxes`).

`POST /v1/lizenz/erneuern` — signiert, Body nur `{lizenz_nr}` (zuletzt bekannte). Antwort 200: Umschlag
`{lizenz, sig, kid}` (`lizenz` = base64url der JSON-Bytes, `sig` = Ed25519 über genau diese Bytes);
`pruefen_bis` = Ausstellung + 30 Tage.

| Status | Bedeutung |
|---|---|
| 404 `keine_lizenz` | für diese Box ist noch keine Lizenz gesetzt |
| 503 `lizenz_aus` / `dienst` / `zu_viele_anfragen` | kein Lizenzschlüssel geladen / interner Fehler / Rate-Limit (30/min) |
| 401 | Signatur, unbekannte oder stornierte Box (kein Orakel) |

Bei jedem Nicht-200 behält die Box ihre alte Lizenz. Kennt die Box eine höhere `lizenz_nr` als Merkez (z. B. nach
Wiederherstellung aus altem Backup), gibt es `[ALARM] lizenz` im Log: dann `lizenz-setzen` so oft, bis die Nummer drüber liegt.

Verwaltung (CLI, alles im adminlog; Ops-Brücke: `POST /internal/admin/boxes/:name/lizenz`, `/status` zeigt `lizenz`):
- `lizenz-schluessel-neu /etc/praxura-merkez/lizenz-ed25519.pem` — einmalig; überschreibt nie. Die letzte Ausgabezeile
  (`kid=base64url(SPKI-DER)`) kommt in `api-backend/merkez-istemci/lizenz-schluessel.js` der Box. Verschlüsselte Offline-Kopie anlegen.
- `lizenz-setzen <name> --paket=solo|praxis|team --bis=JJJJ-MM-TT [--behandler=N] [--standorte=N] [--stand=aktiv|mahnung|beendet]`
  — erstes Setzen braucht `--paket` und `--bis` (Tagesende Europe/Berlin). Ohne `--behandler` gilt bei Paketwechsel der
  Paketstandard aus `api-backend/lib/pakete.js`. Jede Änderung erhöht `lizenz_nr`.
- `lizenz-stand [name]` — Paket, Grenzen, Laufzeit, Stand, Nummer, letzter Abruf.

## Lokal

```
cd merkez && npm install
npm test                      # Fakes für Cloudflare und acme-dns, kein Netz
node admin.js kod-neu         # Einrichtungscode erzeugen (erscheint einmal)
node admin.js liste [--tage=14] [--nur-auffaellig]  # inkl. IP-Alter & Hinweis (O-203; nur Markierung, keine Auto-Sperre)
node admin.js kod-rebind <name>
node admin.js iptal <name>
node admin.js adresse-loeschen <name>   # nur nach iptal
node admin.js ki-stand [name]            # KI-Zähler/Berichte (ki-an/ki-aus/ki-limit/ki-global: siehe oben)
BOX_DOMAIN=… CF_ZONE_ID=… CF_API_TOKEN=… ACME_DNS_INTERN_URL=… ACME_DNS_URL=… node server.js
```

## Lokal testen

1. Dev-Server mit Fake-DNS und In-Memory-acme-dns starten:
```bash
MERKEZ_DEV=1 node test/dev-server.js
```
Der Server gibt beim Start einen gültigen Einrichtungscode aus.

2. `kayit.js` lokal gegen den Dev-Server ausführen:
```bash
MERKEZ_URL=http://127.0.0.1:8788 KIMLIK_DIR=/tmp/test-kimlik ACMEDNS_DIR=/tmp/test-acmedns node api-backend/merkez-istemci/kayit.js --code <CODE> --auto --lan-ip 192.168.2.111
```

3. Für Docker: gitignoriertes `onprem/docker-compose.override.yml` anlegen:
```yaml
services:
  kayit:
    network_mode: host
```

## Schnittstellen

`POST /v1/vorschlag` (Code) · `POST /v1/register` (mit neuem Schlüssel signiert) ·
`POST /v1/ip` · `POST /v1/caa` · `POST /v1/ki/jeton` · `POST /v1/lizenz/erneuern` (alle signiert). Kein Admin-Endpunkt — Verwaltung nur per CLI,
Protokoll im nur anhängbaren `adminlog`. Signaturformat: Kopf von `api-backend/merkez-istemci/signatur.js`.

## Bekannte Grenzen v1

- **Verwaister acme-dns-Konto / nicht wiederholbare Antwort:** `/v1/register` legt erst das acme-dns-Konto und die DNS-Einträge an, dann die Box.
  Scheitert Merkez dazwischen (oder geht die Antwort verloren), bleibt ein ungenutztes acme-dns-Konto zurück (harmlos, ohne Zuordnung),
  der Code wird freigegeben (bei Fehler auf unserer Seite), aber die Antwort mit dem acme-dns-Passwort ist nicht erneut abrufbar —
  die Box muss neu registrieren. Nach erfolgreichem Eintrag, aber verlorener Antwort: Admin gibt `kod-rebind <name>`, die Box ruft `kayit.js --neuer-schluessel`.
  Aufräumen verwaister acme-dns-Konten ist nicht automatisiert.
- **Globale Register-Sperre:** über 20 abgelehnte `/v1/register`-Anfragen pro Stunde (alle Quellen) → 503 bis Fensterende und Logzeile `[ALARM]`. Ein Angreifer kann Registrierungen so bis zu eine Stunde blockieren; bestehende Boxen (`/v1/ip`, `/v1/caa`) sind nicht betroffen.
- Rate-Limits liegen im Arbeitsspeicher (ein Prozess, Neustart setzt zurück).

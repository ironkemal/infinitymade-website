# Konsey Kararı — Automatische Ops→Box-KI-Freigabe über signierte Lizenz
Tarih: 2026-12-21 · Oturan üyeler: `onprem`, `legal-de`, `guvenlik`, `fonksiyon-ustasi`, `muhalif`, `deger-mi`

## KARAR
**Schlankes B (signierte `lizenz.json` mit genau einem optionalen Vertrags-Bit `ki_aktiv: boolean`, Standard `false`)** — **nicht** A (kein pauschales `AI_MODE=jeton` + `READY=1` als Box-Default) und **nicht** C (kein SSH/`.env`-Eingriff für Upsell/Abschaltung nach Übergabe, K10).

1. **Merkez (`merkez/lizenz.js`, `merkez/db.js`, `merkez/admin.js`, `merkez/admin-bridge.js`):**
   - `lizenzDokument` (`v: 1`) erhält das optionale Feld `ki_aktiv: box.ki_status === 'aktiv'` (Standard `false`, rückwärtskompatibel für ältere Box-Images).
   - Ändert Ops/CLI (`ki-an` / `ki-aus`) den `ki_status` einer Box mit vorhandener Lizenz (`lizenz_nr >= 1`), wird `lizenz_nr` um 1 erhöht, damit die Box die geänderte Lizenz sofort annimmt (kein Rollback-Konflikt).
   - `POST /v1/ki/jeton` prüft `ki_global === 'an'` und `box.ki_status === 'aktiv'` weiterhin in Echtzeit als sofortigen Not-Aus.
2. **Box — Lizenzdienst (`api-backend/merkez-istemci/lizenz.js`):**
   - `pruefeUmschlag` liest optionales `ki_aktiv` (`Boolean`, Default `false`) aus der Ed25519-signierten Lizenz; `zustand()` liefert `ki_aktiv` mit.
3. **Box — KI-Konfiguration & Jeton (`api-backend/ai/ki-config.js`, `ki-jeton.js`, `router.js`, `ki-gateway.js`):**
   - **Vorrang-Regel (löst bestehende `.env`-Falle ohne SSH):**
     - `AI_MODE=direkt` (BYOK, 24.11.2026) hat **immer** Vorrang — Lizenz überschreibt es nie.
     - `AI_MODE=gesperrt` (neu) = expliziter lokaler Admin-Hard-Kill — Lizenz überschreibt es nie.
     - Bei `istKutu()` und neutralem/Standard-`.env` (`AI_MODE=aus` aus Template, `auto` oder leer): trägt die signierte Lizenz `ki_aktiv: true`, schaltet `createAiConfig` dynamisch auf `mode='jeton'`, `provider='azure'`, `activationReady=true`, `mailReady=true`, `allowFreeText=true`; bei `ki_aktiv: false` bleibt alles `aus`/`false` (fail-closed).
   - **Zwei-Schlüssel-Prinzip bleibt unberührt:** Die signierte Lizenz öffnet ausschließlich die **Betreiber-Bereitschaft** (`activationReady`). Das lokale Praxisinhaber-Opt-In (`ki-einwilligung.js`, Standard `false`, nur `owner`) und `VERIFIED_AZURE_HOSTS` bleiben unverändert Pflicht.
   - **Sofortige RAM-Token-Invalidierung (`guvenlik`):** Antwortet `merkez` auf `POST /v1/ki/jeton` mit `403` oder `503` (`ki_aus` / `ki_nicht_freigeschaltet`), wird `currentToken = null` gesetzt (kein 60-Min.-Rest-Token im RAM).
4. **Sofortige Synchronisation im Browser (`module/ki-einstellungen.js`):**
   - In **Einstellungen → KI-Unterstützung** zeigt die Box eine Schaltfläche zum sofortigen Abgleich (nutzt den vorhandenen Lizenz-Abruf `POST /api/entitlements/aktualisieren` bzw. `POST /api/lizenz/aktualisieren`), sodass nach Umschalten in Ops kein Warten bis zur Nacht und kein SSH nötig ist.

## Gerekçe
`legal-de`, `guvenlik` und `onprem` lehnten Option A übereinstimmend ab: Ein pauschales `AI_ACTIVATION_READY=1` / `AI_ALLOW_FREETEXT=1` auf allen Boxen weicht Fail-Closed auf, bricht das UWG-§-5-Versprechen („standardmäßig deaktiviert“) und erzeugt bei Praxen ohne KI-AVV eine defekte UI (Schalter sichtbar, erster Aufruf liefert 503). Gleichzeitig verletzt Option C (SSH/`.env`-Edit) das K10-Prinzip (kein SSH nach Übergabe). Das schlanke B nutzt den bereits bestehenden, Ed25519-signierten Lizenzkanal (`lizenz.json`) mit genau einem optionalen Bit `ki_aktiv`, schützt bestehende Boxen ohne SSH und trennt Vertragsrecht (`lizenz.json`) sauber von Sofort-Kill (`/v1/ki/jeton`) und Praxis-Weisung (`ki-einwilligung.js`).

## Ödün verilenler
- Eine Änderung in Ops braucht neben dem Box-Image-Update auch ein Deploy des `merkez`-Services (damit `lizenzDokument` `ki_aktiv` signiert und `ki-an`/`ki-aus` `lizenz_nr` hochzählt).
- Ohne Klick auf „Aktualisieren“ übernimmt die Box den geänderten UI-Status erst beim nächsten automatischen Lizenzabruf; der tatsächliche KI-Aufruf wird durch `/v1/ki/jeton` jedoch sofort freigegeben/gesperrt.

## Uzlaşma
- Alle 6 Mitglieder stimmten gegen C (K10-Konflikt) und für die strikte Trennung von Betreiber-Bereitschaft und lokalem Praxisinhaber-Opt-In (`ki-einwilligung.js`).
- `legal-de`, `guvenlik`, `onprem` und `muhalif` trafen sich unabhängig auf dem schlanken B-Modell (ein optionales Bit in `lizenz.json`, `AI_MODE=direkt` unangetastet, Sofort-Kill in `/v1/ki/jeton`).

## Anlaşmazlık
- `deger-mi` präferierte wegen geringerem Aufwand zunächst A, stimmte aber ausdrücklich dem schlanken B zu, falls `legal-de`/`guvenlik`/`onprem` A ablehnen (eingetreten).
- `guvenlik`/`muhalif` wollten `.env` `AI_MODE=aus` als Hard-Kill behalten; `onprem` wies nach, dass bestehende Boxen bereits `AI_MODE=aus` als Template-Default tragen und dann wieder SSH bräuchten. Gelöst über neuen expliziten Hard-Kill `AI_MODE=gesperrt`.

## Kör noktalar
- **Bestehende `.env`-Falle (`onprem`):** Watchtower aktualisiert `.env` auf laufenden Boxen nie; deshalb darf der Template-Default `AI_MODE=aus` auf der Box kein Hard-Kill sein (`AI_MODE=gesperrt` übernimmt diese Rolle).
- **60-Min.-RAM-Token (`guvenlik`):** Bei `403`/`503` vom Zentrum muss `ki-jeton.js` den zwischengespeicherten RAM-Token sofort löschen.

## Uygulama — builder'a
- [ ] `merkez/lizenz.js`, `merkez/db.js`, `merkez/admin.js`, `merkez/admin-bridge.js`: `ki_aktiv` in `lizenzDokument`, `lizenz_nr`-Inkrement bei `ki-an`/`ki-aus` + Tests — karmaşıklık: K2
- [ ] `api-backend/merkez-istemci/lizenz.js`: optionales `ki_aktiv` lesen & in `zustand()` bereitstellen + Tests — karmaşıklık: K1
- [ ] `api-backend/ai/ki-config.js`, `ki-jeton.js`, `router.js`, `ki-gateway.js`, `server.js`: dynamische Lizenz-Auflösung (`gesperrt`/`direkt` Vorrang, `aus`/`auto` + `lizenz.ki_aktiv` → `jeton` + `READY=1`), RAM-Token-Reset bei `403`/`503` + Tests — karmaşıklık: K2
- [ ] `module/ki-einstellungen.js` & `onprem/.env.template`: Status-Aktualisieren-Button (Lizenz-Pull) + Doku `AI_MODE=gesperrt` — karmaşıklık: K1

## Backlog (karara dahil DEĞİL)
- Automatischer Push von Merkez an die Box (nicht nötig; Pull + „Aktualisieren“ wahrt K10/Firewall-Modell).
- Feingranulare KI-Paketstufen in `lizenz.json` (erst bei mehreren kostenpflichtigen KI-Tarifen).

## Sert veto varsa
Kein ungelöstes Veto: Alle Auflagen von `legal-de` (KI-AVV vor `ki-an`, lokales Inhaber-Opt-In Pflicht, fail-closed Standard), `guvenlik` (Hard-Kill `gesperrt`, BYOK-Vorrang, sofortiger RAM-Token-Reset) und `onprem` (bestehende `.env`-Boxen ohne SSH, `v: 1` rückwärtskompatibel, Offline-Festigkeit) sind vollständig im Beschluss verankert.

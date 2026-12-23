---
titel: Testbox-Abnahme schnee-strand-29 — Zähler, Dashboard-Start, Update-Paar (O-222)
typ: sitzungsnotiz
angelegt: 2026-12-16
tags: [sitzung, testbox, box, onprem, o-33, o-222, zaehler, lizenz, update, hetzner]
---

# Testbox-Abnahme `schnee-strand-29` (16./17.12.2026)

> Einstieg für Folgesitzungen zur Box-Abnahme. Keine Secrets, keine Kundendaten, keine Server-IP.
> Ausführlich: `fortschritte/2026-12-16.md`. Testplan (Phasen A/B/C) liegt nur lokal.

## Befunde und Fixes

| # | Befund | Ursache | Stand |
|---|---|---|---|
| 1 | Box-Status `schema: warnung`, Log `Zaehler-Selbstcheck: abweichung publication_uye_tablo soll 1 ist 8` | Realtime legt `supabase_realtime_messages_publication` für `realtime.messages` an; deren Tagespartitionen (7) zählten mit. Box gesund, Zähler zu streng; auf frischer Box unsichtbar | Fix `c244d1c6` gepusht: Schema `realtime` wird nicht gezählt (`api-backend/db/schema-zaehler.js`, `tools/db-vollkette/zaehler.sql`), Regressionstest; Postgres-17-Nachbau: alt 8 / neu 1 / eigene Tabelle in fremder Publikation weiter erkannt (2) |
| 2 | Dashboard „Praxura konnte nicht geladen werden“ für den Inhaber (`[boot] APP_START_FAILED`) | `c7668604` (10.12., O-33) entfernt auf der Box `setPlanValue`/`setStatusValue`/`accPlanBadge`; `renderOverview` schrieb ungeprüft hinein → `TypeError` → Startabbruch. Jede Box seit dem Update danach; SaaS nicht betroffen | Fix `405f9840` auf `origin/main`: drei Null-Prüfungen + Wächtertest (`module/subscription-ui.test.js`, rot ohne / grün mit Fix). Frontend 3744/3744; statischer Abgleich: 30 entfernte Elemente, keine weitere ungeprüfte Stelle |
| 3 | Box hat sich in der Nacht 16./17.12. **nicht** aktualisiert (bleibt `0.7.1+36dd177`) | `update.sh` Schritt 9 (O-222): API- und Frontend-Image müssen dieselbe OCI-Revision tragen. Die Workflows haben getrennte `paths:`-Filter → letzter API-Build `5519ea93`, letzter Frontend-Build `405f9840` → `revision_abweichung`, Update angehalten. Jeder Push, der nur eine Seite ändert, blockiert damit alle Box-Updates | **offen** — braucht Entscheidung (onprem): z. B. beide Workflows bei jedem Box-relevanten Push bauen, oder Paar-Build per `workflow_dispatch` auf demselben Commit. Ein API-Build geht über Watchtower auch auf den SaaS-VPS → nur mit GO |

## Live geprüft (Box, Browser; Fix nur im eigenen Tab eingespielt, Box unverändert)

- **A1 Lizenz bestanden:** `/api/entitlements` `quelle: lizenz`, Praxis · Behandler 3/5 · Standorte 1/1 · gültig bis 10.12.2027 · zuletzt geprüft 16.12. 02:39.
- Mit Fix: Start fehlerfrei; alle 24 Menüseiten, 16 Einstellungs-Unterseiten, Kalender-Woche mit Team, Patientenakte (nur lesend): 0 Konsolenfehler.
- Systemseite: Zertifikat bis 20.02.2027, Realtime verbunden, 83 % Platte frei, NTP synchron; Hinweise: Schema (= Befund 1), Sicherung nur auf dem Server, alte DB `postgres_onceki_20261122…` (51 MB, bekannter Restore-Rest).
- Server: 8/8 Dienste `healthy`.

## Fallen

- **Fehler im Start sichtbar machen:** `dashboard.js` fängt alles in `catch` und loggt nur `[boot] APP_START_FAILED` ohne Ursache. `localStorage.praxura_debug='1'` zeigt die `[init] …`-Schritte; die eigentliche Meldung kam erst, indem `dashboard.js` im Tab mit geänderter `catch`-Zeile als Inline-Modul neu geladen wurde (CSP erlaubt `unsafe-inline`). Vorschlag (nicht gebaut): `e.message` im Boot-Fehler mitloggen.
- **Hetzner-Web-Konsole verschluckt die Umschalttaste** (auch beim Tippen): `_ | & > " *` kommen falsch an. Befehle nur aus ungeshifteten Zeichen, z. B. `sudo grep -rhi zaehler /var/lib/docker/containers/` oder `sudo docker compose exec -u postgres db psql -d postgres -c '\dRp' -c '\d realtime.messages'`.
- **SSH `Operation timed out`:** Hetzner-Firewall lässt 22/tcp nur von einer Admin-IP; Telekom-IP wechselt → Quelle in der Firewall neu setzen (Automatik später).
- `psql -U supabase_admin` per Socket scheitert (Peer-Auth); `-u postgres` am Container nehmen.

## Nachprüfung 19.12.2026 (Box auf `0.7.1+856141c`)

- Alle drei Befunde oben **auf der Box bestätigt behoben:** Schema `0188`, Selbstcheck `zaehler: ok`; Dashboard lädt
  ohne Eingriff, 40 Seiten/Unterseiten ohne Konsolenfehler; API- und Frontend-Image aus demselben Paar-Build.
  O-222 wurde von einer parallelen Sitzung umgesetzt (`7c5f18f7`, `856141c4`, Option B laut `onprem`).
- Lizenz nachts erneuert (19.12. 03:18 UTC); nächtliche Sicherung ok; von außen nur 80/443 offen, ohne Anmeldung 401.
- Neuer, alter Befund (niedrig): Menü „Zuweiser“ ruft auf der Box `b2b_contacts` (bewusst nicht in der Box-Baseline) → 404,
  leere Seite. Vorschlag: Menüpunkt in der Box ausblenden.

## O-290: Box fragt Tabellen ab, die sie bewusst nicht hat (19.12.2026, `ab2a1fd7`)

- **Methode, wiederverwendbar:** alle Tabellen aus `.from('…')` im Frontend (72) mit eigener Sitzung gegen die Box
  abfragen: `/rest/v1/<t>?select=*&limit=0` (nur lesend). RPCs über die OpenAPI-Liste `/rest/v1/` (Accept
  `application/openapi+json`) prüfen statt aufrufen — einige RPCs schreiben.
- **Ergebnis:** nur `b2b_contacts` und `email_logs` fehlten (beide in `NUR_SAAS`, `api-backend/dsgvo/klassifikation.js`;
  `0000_baseline.sql` Kopf). Alle 12 RPCs und die 3 Buckets `abrechnungen`/`avatars`/`patient-documents` vorhanden.
  Falscher Alarm: `abrechnungen` ist ein Storage-Bucket, keine Tabelle.
- **Kein Fehler:** DSGVO-Kontolöschung (`dsgvo/loeschen.js:584-586`) löscht auch aus diesen Tabellen, die Route ist
  in der Box aber gesperrt (`routes/dsgvo.js:100`, 404).
- **Entscheidung `onprem`:** ausblenden, keine Migration. Das B2B-Modul ist Akquise der Zentrale; in `email_logs`
  schreibt niemand mehr (`routes/mail-senden.js:13`). Zuweisende Ärzte deckt in der Box das Ärzte-Register ab.
- **Umsetzung:** in der Box ist das Menü „Zuweiser“ aus (`reason: 'kutu'`), `loadB2B` bricht ab, der Mail-Verlauf liest
  `email_logs` nicht, und der Arztbericht ohne B2B-Konto springt nicht ins Panel. `dashboard.js` ist nicht gewachsen.
- **Wächter:** `module/box-nur-saas-tabellen.test.js` zählt jede Frontend-Lesung einer `NUR_SAAS`-Tabelle. Eine neue
  Stelle wird rot; dann in der Box abfangen und mit Grund in `BEKANNT` eintragen.
- **Geprüft vor dem Push:** Fix im eigenen Tab auf der Testbox eingespielt (Box selbst unverändert). Menü 23 statt 24
  Punkte, `#b2b` direkt und Mail-Verlauf ohne 404, 39 Seiten ohne Konsolen- oder HTTP-Fehler. Frontend-Suite 3751/3751.

## Stand 21.12.2026 abends

- `c0d2ff75` und `ab2a1fd7` sind auf `origin/main` (mit dem Push einer parallelen Sitzung hochgegangen).
- **Kein Fehler:** `schnee-strand-29` antwortete per HTTPS mit TLS-Alarm 80, weil der Server am 21.12. gegen 21:10 neu
  installiert wurde und jetzt **`zaun-ameise-69`** heißt (neues ACME-Konto, Zertifikat per dns-01 erhalten). Der alte
  Name zeigt per DNS weiter auf denselben Server, Caddy kennt ihn aber nicht mehr → TLS-Alarm. Merke: TLS-Alarm 80
  auf einem Boxnamen zuerst mit `docker compose logs caddy` auf den aktuell konfigurierten Namen prüfen.
- Neue Box: 8/8 Dienste healthy, `0.7.1+dba9be5`, API- und Frontend-Image mit gleicher Revision. Der Commit enthält
  `ab2a1fd7`, die drei O-290-Schutzstellen werden in `dashboard.js` ausgeliefert. Klick-Abnahme mit Anmeldung auf der
  neuen Box steht noch aus.

## Neue Box `zaun-ameise-69` — Abnahme 21.12.2026 abends

- Box `0.7.1+6b6505c`, API und Frontend gleiche Revision. Mit Anmeldung von Melih geprüft, ohne Eingriff:
  39 Seiten ohne Konsolen-/HTTP-Fehler, „Zuweiser“ weg (O-290 bestätigt), 65/65 Tabellen, Schema `0188`,
  Zähler ok, Sicherheit von außen wie bei der alten Box.
- **Lizenz:** Ops lehnt die neu installierte Box ab, solange sie dort keiner Lizenz zugeordnet ist → in Ops
  „Box-Praxen: Plätze & Lizenz“ zuordnen, dann „Lizenz aktualisieren“. Vorher sind neue Behandler/Standorte gesperrt.
- **Fehler aus `6b6505ce`, behoben in `77b1ee3c`:** `mountKiEinstellungen` bekommt `apiBase = API + '/ai'`; der neue
  Lizenzabgleich hängte `/api/lizenz/aktualisieren` an → `/api/ai/api/…` → 404. Lehre: Module, die eine KI-Basis
  bekommen, bilden Nicht-KI-URLs nie durch Anhängen. Fund über `docker compose logs api` (Pfad im Zugriffslog).
- **Cache:** Box-Caddy liefert `module/*.js` ohne `Cache-Control` (nur ETag/Last-Modified) → Browser cachen
  heuristisch. Darum bei jeder Moduländerung `?v=` in allen Importeuren hochziehen.

## Gesamtüberblick dieser Sitzung (16.–21.12.2026)

| Was | Commit | Stand |
|---|---|---|
| Zähler-Selbstcheck zählt Realtime-Publikation nicht mehr | `c244d1c6` | live, auf Box bestätigt |
| Dashboard-Start auf der Box (Null-Wächter Paketzeilen) | `405f9840` | live, auf Box bestätigt |
| O-222 Paar-Build (umgesetzt von paralleler Sitzung, eigene Fassung verworfen) | `7c5f18f7`, `856141c4` | live, Paar je Push geprüft |
| O-290 Box ohne `b2b_contacts`/`email_logs` (Menü, Mail-Verlauf, Arztbericht) + Wächtertest | `ab2a1fd7` | live, auf neuer Box bestätigt |
| KI-Knopf „Status aktualisieren“ → richtige Lizenz-URL | `77b1ee3c` | live (SaaS), Box ab nächstem Update |
| Doku | `00432993`, `c0d2ff75`, `430673af`, `cc9e520a`, `51b5973e` | gepusht |

Phase C (Neuinstallation) ist gelaufen: neue Box `zaun-ameise-69`, abgenommen am 21.12.

## Live-Prüfung 23.12.2026 (SaaS)

`app.praxura.de` liefert `dashboard.js?v=20261222h1` mit allen 4 O-290-Schutzstellen und den 3 Null-Wächtern
(`405f9840`) aus, `ki-einstellungen.js?v=20261221kl1` mit `lizenzAktualisierenUrl`; Backend `/api/config` 200;
`calendar-api:beta` = `frontend:beta` = `3326a69b`, CI grün. Zähler-Filter (`schemaname <> 'realtime'`) auf `main`.

## Lehren (wiederverwendbar)

- **Box-Abnahme ohne SSH:** im angemeldeten Browser `/api/status` (Felder schema/zaehler/backup/zertifikat),
  `/api/entitlements` (Lizenz), alle Frontend-Tabellen per `/rest/v1/<t>?select=*&limit=0`, RPCs über die OpenAPI-Liste.
  Menügruppen können zugeklappt sein → fehlende Panels per `location.hash` nachklicken (sonst nur halber Lauf).
- **Fix vor dem Push auf der echten Box prüfen:** Box-`dashboard.js` holen, Änderungen per String-Ersatz einspielen,
  Seite per `document.write` ohne Original-Skript neu schreiben und den Code als Inline-Modul anhängen — nur im eigenen
  Tab, die Box bleibt unverändert.
- **Fehler im Box-Zugriffslog finden:** `docker compose logs --since 15m api` zeigt jeden Pfad; doppelte Präfixe
  (`/api/ai/api/…`) fallen dort sofort auf.
- **TLS-Alarm 80 „internal error“** auf einem Boxnamen = Caddy hat für diesen Namen kein Zertifikat → zuerst prüfen,
  welcher Name im Caddy-Log steht (Neuinstallation vergibt einen neuen Namen).
- **`iptal` ist in Ops eine Einbahnstraße:** zurück nur über Merkez-CLI `kod-rebind` + `kayit --neuer-schluessel` auf der
  Box; „Vertrag beenden“ (Lesemodus) ist etwas anderes.
- **Hetzner-Webkonsole verschluckt Shift** (`_ | & > " *`) → nur ungeshiftete Befehle; alles andere per SSH. SSH-Timeout
  heißt fast immer: Firewall-Regel 22/tcp hat die alte Heim-IP.
- **Parallel arbeitende Agenten:** Doku und Fixes in einem eigenen Worktree auf `origin/main` committen und nur
  `origin/main..HEAD` pushen; der Hauptordner kann mitten in einem fremden Rebase stecken. Neue Worktrees: leeren Index
  löschen + `git reset --hard`.
- **Image-Paar prüfen:** `docker buildx imagetools inspect …:beta --format '{{ index .Image.Config.Labels "org.opencontainers.image.revision" }}'`
  für `calendar-api` und `frontend` — müssen gleich sein, sonst bricht `update.sh` ab (O-222).

## Offen (Stand 21.12.2026, 23 Uhr)

1. **Melih — Lizenz in Ops zuordnen:** `zaun-ameise-69` unter „Box-Praxen: Plätze & Lizenz“ einer Lizenz zuordnen.
   Danach auf der Box „Lizenz aktualisieren“ (A1) → erwartet `quelle: lizenz`, Grenzen sichtbar.
2. ✅ **22.12. geprüft:** Box hat sich nachts ohne Eingriff auf `04569ca` aktualisiert (API und Frontend gleiche
   Revision, enthält `77b1ee3c`; ausgelieferte `ki-einstellungen.js?v=20261221kl1` mit `lizenzAktualisierenUrl`) →
   O-222 auf der Box bewiesen. Sicherung/KI-Log nicht mehr geprüft (SSH: IP gewechselt).
   **23.12.:** `zaun-ameise-69` war in Ops gekündigt (`iptal`) — Ops kann das nicht zurücknehmen; Weg: Merkez-CLI
   `node admin.js kod-rebind <name>` + auf der Box `kayit --neuer-schluessel` (KURULUM.md „Fall B“). Melih hat einen
   neuen Testserver aufgesetzt; Punkte 1, 3–6 gelten für ihn, Abnahme wie am 21.12. wiederholen.
3. **A2 Sperrtest:** Ops-Grenze Behandler unter die Nutzung senken → Box lehnt neuen Behandler mit 409 ab → zurücksetzen.
4. **Phase A Rest:** A3 Vertretung/Azubi, A4 Physio 0180–0186, A5–A9 Update/Log-Limit/Images/Disk-Alarm/Neustart,
   A10 Mehrstandort, A14–A16 Sicherung auf den Mac + Snapshot.
5. **Phase B:** Snapshot, Neuinstallation mit Wiederverbindungs-Code, Restore der Sicherung.
6. **Sicherung nur lokal:** externes Sicherungsziel einrichten (Statusseite meldet sonst dauerhaft „warnung“).
7. **`onprem` fragen:** Caddy liefert `module/*.js` ohne `Cache-Control` → Browser cachen heuristisch; bewusst oder
   `no-cache` setzen? Bis dahin `?v=` in allen Importeuren hochziehen.
8. **DNS aufräumen:** `schnee-strand-29.box.praxura.de` zeigt noch auf den Server (TLS-Alarm) — Eintrag entfernen oder
   bewusst stehen lassen.
9. **Später (Melih):** Hetzner-Firewall-Regel 22/tcp automatisch auf die aktuelle IP setzen.

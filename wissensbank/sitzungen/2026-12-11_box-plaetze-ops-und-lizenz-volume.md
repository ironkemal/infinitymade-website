---
titel: Behandler-Plätze je Box über Ops freigeben (O-33/O-282) und Lizenz-Volume-Fehler der Box
typ: sitzung
angelegt: 2026-12-11
tags: [sitzung, box, lizenz, o-33, o-282, ops, merkez, behandler, docker, volume, befund]
commits: [b5b8ff1c, 8fef2a68, 336a0f18, 09fac682, 4f9b03ee, 99d2c8ef, d1fca32e, bb0411bc, ddfe303e]
---

# Behandler-Plätze je Box über Ops — und warum die Box die Lizenz nicht speichern konnte

Auslöser: Melih (10.12.): „Bei einem neuen Kunden gebe ich in Ops zuerst z. B. zehn Mitarbeiter frei,
danach sperrt es; über Ops kann ich auch sagen, dass er noch einen hinzufügen kann — am besten bei Praxen.“
Ausführlich: `fortschritte/2026-12-10.md` (Abschnitt „Ops: Behandler-Plätze je Box freigeben“) und
`fortschritte/2026-12-11.md` (Abschnitt „Box: Lizenz ließ sich nicht speichern“).

## Entscheidung (vor dem Bau)

- **Kontingent statt Einzelfreigabe:** Wir legen die Zahl fest, die Praxis wählt die Personen. Keine
  Freigabe je Person (Recherche 10.12.: übliches Modell bei Praxis-/Sitzlizenzen).
- **Wahrheit nur in Merkez** (`LIZENZ-VERTRAG.md` §5): Ops speichert keine Platzzahl, sondern lässt
  Merkez neu signieren (`lizenz_nr + 1`). onprem **O-282 ✅** mit sechs Auflagen, alle umgesetzt
  (kein Grund und kein Stand an Merkez — neu ist „aktiv“, ein bestehender Stand bleibt —, kein Datum in der Vergangenheit,
  Hinweis Vertretung/Azubi beim Senken, keine Belegung an Merkez, Rollen-/Fehlertests).

## Bedienung

**Box-Praxis:** Ops → Praxen → Abschnitt „Box-Praxen: Plätze & Lizenz“ → aktive Box anklicken (nur
founder) → Paket (solo 1 · praxis 5 · team 10), Behandler-Plätze mit −1/+1 (1–500), Standorte (1–50),
„Gültig bis“ (frühestens heute, Vorschlag +1 Jahr) → „Freigeben“.

- Gezählt: Behandler:innen **inkl. Inhaber:in**; Empfang ist frei (Konsey 05.12.).
- Über der Grenze wird nur das **Hinzufügen** gesperrt (neu anlegen, reaktivieren, Empfang → Behandlung).
  Ausnahme: Vertretungs- und abgelaufene Azubi-Konten bekommen keine neuen Termine (0176). Daten werden
  nie gesperrt. Beim Senken zeigt der Dialog diesen Hinweis.
- Die Box übernimmt die Lizenz nachts, sofort über „Lizenz aktualisieren“ (Einstellungen → Paket & Abo)
  oder — ohne Lizenz — alle 30 Minuten. Spalte „Von der Box abgerufen“ zeigt den letzten Abruf.
- Gekündigte Boxen sind ausgeblendet (Schalter). Der Praxisname kommt aus Ops → Kunden → „Box-Name“.

**SaaS-Praxis:** Praxis öffnen → „Ausnahme“ → „+1 Mitarbeiter:in“. Ausgangswert: Zahl im Feld, sonst
max(Grenze, Nutzung). Bei unbegrenztem Plan und leerem Feld gesperrt.

## Technik

- Route `POST /api/cockpit/merkez/boxes/:name/lizenz` (`api-backend/routes/cockpit-merkez.js`): nur
  founder, Feld-Whitelist `lizenzPayload()`, weiter an Merkez `POST /boxes/:name/lizenz` (Ed25519-signiert).
- Oberfläche `ops/praxen-box.js` (Prüfung `lizenzBody()` wie Merkez), eingebunden in `ops/praxen.js`.
- Tests: `api-backend/routes/cockpit-merkez.test.js` (Rollen 401/403, 400 ohne Upstream, 503 ohne
  Brücke, Round-Trip gegen echten Merkez), `tools/ops-praxen-box.test.js`.

## Befunde und Fixes

| Nr. | Befund | Ursache | Fix |
|---|---|---|---|
| 1 | „+1 Mitarbeiter:in“ setzte bei unbegrenztem SaaS-Plan die Grenze auf **1** | Detailabruf liefert `max_mitarbeiter = null`, Rechnung ab 0 | gesperrt bei unbegrenzt + leerem Feld, sonst max(Grenze, Nutzung) (`d1fca32e`) |
| 2 | Box blieb trotz „von Merkez abgerufen“ auf `ohne_lizenz`, „Lizenz aktualisieren“ → **500** | Volume `lizenz:/var/lib/praxura/lizenz` ohne Ordner im Image → Docker legt Mountpunkt als root an, Dienst läuft als `app` → EACCES beim Schreiben der Lizenzdatei. Betrifft jede Box seit 06.12. | Ordner in `mkdir -p` + `chmod 700` (`ddfe303e`); bestehendes leeres Volume übernimmt die Rechte beim Update (Docker-Copy-up) |

## Lehren

- **„Abgerufen“ bei Merkez heißt nicht „übernommen“.** Immer auf der Box prüfen: `/api/entitlements`
  bzw. Einstellungen → Paket & Abo.
- **Neues beschreibbares Volume → Ordner im Dockerfile anlegen** (Muster O-161). Wächter:
  `tools/onprem-volume-rechte.test.js` prüft alle Dienste mit API-Image (`api`, `kayit`); Gegenprobe mit
  altem Dockerfile rot.
- Ops-Vorschau ohne Deploy: Modul im eingeloggten Tab einspielen, Speichern abklemmen — fand zwei
  Bedienmängel vor dem Push (gekündigte Boxen, fehlender Praxisname).

## Geprüft

- Lokal: alle Suiten grün (11.12. auf `origin/main`: frontend 3638, backend 2858, tools 819, merkez 141).
- Live (Ops, 10.12.): echter Code geladen, keine Konsolenfehler; SaaS-+1 bei unbegrenzt gesperrt,
  3/15 → 16; **Testbox `schnee-strand-29`: praxis · 5 · 1 Standort · bis 10.12.2027 gesetzt**, Merkez
  übernimmt, Box holte um 21:59 UTC ab (Speichern scheiterte an Befund 2).
- Typcheck: 48 Meldungen nur in fremden Dateien (Union-Typen in Tests, Warteliste), kein Gate, keine
  Laufzeitfehler.

## Offen

- Nach dem Box-Update (12.12., 02:00 Berlin): „Lizenz aktualisieren“ → erwartet 200, praxis/5; danach
  Sperrtest ohne neue Konten (Empfangskonto „QA Sperrtest“ → Behandlung, Grenze in Ops kurz senken,
  zurücksetzen).
- Testbox-Status `schema: warnung, zaehler: abweichung` — welcher Zähler, steht nur im Box-Log
  (`[migrate] Zaehler-Selbstcheck`); nicht von O-282.
- Erledigt 11.12. abends: WSL-Testbox `hafer-turm-9` bekam in Ops die Lizenz team · 10 · 1 Standort · bis
  11.12.2027 (zuletzt online 30.11.; übernimmt sie beim nächsten Start mit dem neuen Image).
- Box-Namen in Ops-Kunden: bewusst nicht eingetragen (keine Kundendatensätze; beide aktiven Boxen sind
  interne Testboxen).

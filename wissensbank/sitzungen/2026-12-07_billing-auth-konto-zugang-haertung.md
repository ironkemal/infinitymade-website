---
titel: Kontozugangs-Prüfung in allen Billing- und Auth-Routen vereinheitlicht
typ: sitzungsnotiz
angelegt: 2026-12-07
tags: [sitzung, sicherheit, billing, auth, konto-zugang, onprem]
---

# Kontozugangs-Prüfung in allen Billing- und Auth-Routen vereinheitlicht

## 1. Anlass & Entscheidung

In den bestehenden Billing-Routern unter `api-backend/billing/api/` lagen uneinheitliche lokale `resolveAuth`- bzw. Inline-Profilprüfungen vor. Dabei wurden `is_active` und `plan_status` nicht durchgängig mitgeladen und geprüft, und `nurInhaber` in `abrechnung.routes.js` schloss fehlende oder fehlerhafte Profilabfragen nicht fail-closed aus.

Nach Pflichtberatung mit `fonksiyon-ustasi`, `onprem` und `guvenlik` (jeweils ohne Veto) wurde statt weiterer lokaler Kopien ein zentrales, reines Modul ohne Top-Level-Supabase-Client eingeführt.

## 2. Umsetzung (Commit `991b353a`)

- **Neues reines Modul:** `api-backend/lib/konto-zugang.js` (in `jsconfig.json` und `funktionen/INDEX.json` aufgenommen):
  - `KONTO_ZUGANG_FELDER` (`'id, role, owner_id, is_active, plan_status'`)
  - `kontoZugangSelect(extraFelder)` (verbindet Pflicht- und Zusatzspalten ohne Dubletten, typisiert per JSDoc-Template-Literal für Supabase-`.select()`)
  - `leseBearerToken(req)` (strenge `Bearer `-Header-Prüfung)
  - `pruefeKontoZugang(profile, expectedUserId)` — einheitliche Fail-Closed-Regeln:
    - fehlendes Profil oder abweichende `id` → `403`
    - `plan_status === 'deleted'` → `403` für alle Rollen (Inhaber und Mitarbeitende)
    - `role === 'owner'` → `tenantId = profile.id` (abweichende `owner_id` biegt den Mandanten nie um); `is_active === false` bleibt für Inhaber bewusst zulässig, damit nach einer Abo-Kündigung der Lese-/GoBD-Zugang erhalten bleibt
    - `role === 'employee'` → strikt `is_active === true` (fail-closed bei `false`/`null`/`undefined`) und gültige `owner_id !== profile.id`
    - unbekannte Rollen → `403`
- **Vollständige Abdeckung aller 11 Billing-Router & Auth:**
  - `api-backend/ai/auth.js` (`requireAuth`, deckt u. a. `datev.routes.js` mit ab)
  - alle 10 Router mit eigener Profilprüfung unter `api-backend/billing/api/`:
    `abrechnung.routes.js` (alle 18 `profiles`-Prüfstellen inkl. Fail-Closed-Korrektur für `nurInhaber`, unter Wahrung des bestehenden 401/503-Plaintext-Vertrags auf den 3 Altrouten), `ausfall.routes.js`, `mahnwesen.routes.js`, `podo-empfangsnachweis.routes.js` (inkl. beibehaltener `owner_id !== null`-Prüfung), `rechnung-zahlung.routes.js`, `statistik.routes.js` (inkl. `NUR_INHABER`), `verordnung-status.routes.js`, `warteliste.routes.js`, `zuzahlung.routes.js` und `zuzahlungsforderung.routes.js`.
- **On-Premise-Kompatibilität:** Keine neuen Cloud-Abhängigkeiten, keine DB-Migration erforderlich (`profiles.is_active` und `profiles.plan_status` bestehen seit `0000_baseline.sql`), `api-backend/Dockerfile` kopiert `lib/` bereits vollständig.

## 3. Prüfungen & Nachweise

- **Unit- und Router-Sicherheitstests:**
  - `api-backend/lib/konto-zugang.test.js` (`6/6` bestanden)
  - `api-backend/billing/api/konto-zugang-routes.test.js` (`42/42` bestanden gegen die echten Express-Router: `is_active: false`, `is_active: null`, `owner_id: null`, `plan_status: 'deleted'`, `nurInhaber`-Fail-Closed bei fehlendem Profil / DB-Fehler sowie `Basic`-Auth-Ablehnung)
  - Bestehende Billing-Router-Tests aktualisiert (`539/539` bestanden, `0` fehlgeschlagen)
- **Qualitäts- und Gesamtprüfung:** Vor Rebase `npm test` komplett grün (`6.827` bestanden, `0` fehlgeschlagen) und `npm run typecheck` `0` Fehler; nach Rebase auf `origin/main` erneut geprüft: Frontend `3.487/3.487`, Backend `2.550/2.550` (`0` Fehler), Merkez `130/130`, `tools/check-select-spalten.mjs`, `tools/check-onprem.sh`, `tools/check-dashboard-size.sh`, `tools/funktionskarte.mjs --check` sowie `.githooks/pre-commit` grün (`0` Typecheck-Fehler in allen von uns geänderten/neuen Dateien).
- **Nachmeldung `fonksiyon-ustasi`:** Erfolgt und ohne Dubletten/Einsprüche bestätigt.

## 4. Was offen bleibt

- **Live-Deploy & Nachkontrolle:** Nach Push auf `origin/main` baut GitHub Actions das neue `calendar-api`-Image (Watchtower-Rollout auf `n8n.infinitymade.de`); danach lesende Live-Prüfung, dass Billing-Endpunkte weiterhin sauber antworten.
- **Unabhängige fachliche Punkte:** Die modulrechtliche Frage, ob aktive Angestellte den manuellen Abrechnungsstatus podologischer Verordnungen ohne `abrechnung`-Modulrecht schalten dürfen, bleibt eine separate fachliche Entscheidung (nicht Teil dieser Kontozugangs-Härtung).

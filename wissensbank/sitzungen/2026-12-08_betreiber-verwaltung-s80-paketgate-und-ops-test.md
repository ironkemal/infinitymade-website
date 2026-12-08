---
titel: Betreiber-Verwaltung Praxen, S-80 §302-Paketgate, Ops-Oberflächentest
typ: sitzungsnotiz
angelegt: 2026-12-08
tags: [sitzung, betreiber, ops, entitlements, s-80, 302, jwt, security]
---

# Betreiber-Verwaltung Praxen, S-80 §302-Paketgate, Ops-Oberflächentest

Stand-Begriffe getrennt: **geplant / geschrieben / lokal getestet / live geprüft**.

## 1. Betreiber-Verwaltung (Schritte 1–5, live)

Der Betreiber sieht Praxen im Ops-Dashboard (Tab „Praxen") und setzt Paket, Status und Ausnahmen (nur Rolle `founder`, Pflichtfeld „Grund", Protokoll je Änderung). Commits auf `origin/main`: `3ac46bf5` (Ansicht lesend), `1ca47a6e` (Ops + admin.html), `c3167d75` (Paket/Status setzen), `c002f30c` (Ausnahmen Mitarbeitergrenze/Standorte), `093e69bc` (Protokoll markiert Ergebnis), `e2ed2bd5` (SaaS-Zusatzstandorte). Backend: `api-backend/routes/cockpit-praxen.js`, UI: `ops/praxen.js`.

## 2. Entscheidung S-80 (§302 nach Paket) — geschrieben in `docs/ENTSCHEIDUNG-S68-S80.md`

- professional, klinik, enterprise bekommen §302; trial/active/past_due erlauben alles.
- canceled/expired/pending sperren nur **neue** Leistungen, nach Leistungsdatum, nicht pauschal (9-Monats-Regel nach Monatsende, Podologie-Rahmenvertrag §18 Abs. 5/11/12; für Physio/Ergo/Logo **nicht geprüft**).
- Box ohne Lizenz immer erlaubt (`istKutu` vor DB-Zugriff). Gate fail-closed, Plan nur aus `pruefeKontoZugang().tenantId`.
- Folge-Routen (korrektur, upload-signed, upload-zaa, mark-sent, zahlung, absetzung, GETs) bleiben offen.
- Umsetzung auf `origin/main` durch andere Sitzung: `501c74b7`, `552ca8c4` (`api-backend/lib/paket302.js`, `entitlements.js` Feld `abrechnung302`, `has302Access()` im Dashboard). **Nicht geprüft**, ob dort die Status-/Leistungsdatum-Regel vollständig umgesetzt ist, und nicht geprüft, ob der Server deployed ist.
- Eigenes Duplikat-Gate (`87d80050`) verworfen, nur lokal gesichert unter `refs/sicherung/s80-gate-eigen`.

## 3. Tests

- **`jwt_exp` 900, live geprüft:** `expires_in` 900, `exp−iat` 900, Refresh-Rotation an, abgelaufener Token 401, Refresh nach Ablauf ok, Logout ok.
- **Ops-Oberfläche, live geprüft** (headless Playwright, `ops.infinitymade.de`, temporärer Founder, QA-Praxis, nur synthetische Daten): 10 von 11 Prüfungen ok (Login, Liste, Drawer ohne Klartext-Geheimnisse, Speichern ohne Grund ändert nichts, Paket setzen und zurück, Ausnahme max. 5 setzen und zurück). Rote Prüfung: Konsolenmeldung „400". Vermutet: absichtliches Speichern ohne Grund, **nicht belegt**. Endzustand `professional/active`, ohne Ausnahme, temporäre Nutzer gelöscht.
- **S-68-Textaudit:** nur `pvs-heilmittelerbringer.html:884` übertrieb, korrigiert (`d29ba8b3`, über Vercel live).

## 4. Offen

1. Planende-/Kündigungsdatum-Quelle (Stripe oder Ops) und legal-de-Prüfung der 9-Monats-Regel für Physio/Ergo/Logo.
2. Ops-Ausnahme „§302 freigeben": braucht Migration (Spalte in `praxis_ueberschreibung`), eigene Freigabe.
3. Reaktivierungswand (`dashboard.js` ca. Z. 15888) sperrt gekündigte Inhaber auch von Restforderungen.
4. guvenlik-Befund PostgREST-Umgehung (`abrechnung_owner_all`, INSERT für `authenticated` auf `abrechnung`, `abrechnung_zeile`, `belegliste`); `anon`-INSERT auf `abrechnung_zeile` und Storage-Upload noch zu prüfen; Eintrag in `guvenlik/REGISTER.md` (gitignored) fehlt.
5. Nur Melih: Supabase „Secure password change" und HIBP (S-57).
6. Ergo/Logo-Abrechnung zurückgestellt; S-78-Rest `/api/team/public` bei anderer Sitzung; S-68 Option C später.

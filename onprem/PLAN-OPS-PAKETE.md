# Plan: Pakete und Kunden in Ops steuern (Stand 08.12.2026)

Status: **geplant, nichts gebaut.** Quellen: `konsey/tutanak/2026-12-05-musteri-lisans-portal-sunucu.md`, `docs/PLAN-MATRIX.md`,
`api-backend/lib/entitlements.js`, `api-backend/merkez-istemci/LIZENZ-VERTRAG.md`, `ops/boxes.js`, `ops/customers.js`, `api-backend/routes/cockpit-praxen.js`.
Preisrechnungen gehören nicht in dieses Dokument (Projektregel: Preis nicht festgelegt).

## 1. Ist-Stand: zwei Paketsysteme nebeneinander
| | Verkauft (praxura.de, Lizenzvertrag) | Bestehender Code (SaaS) |
|---|---|---|
| Namen | Solo · Praxis · Team (+ ab 11 Behandler:innen individuell) | starter · professional · klinik · enterprise |
| Maß | Anzahl Behandler:innen, Empfang/Verwaltung frei | Mitarbeiterkonten ohne Inhaber:in (`SAAS_MITARBEITER_LIMITS`) |
| Wo erzwungen | Box: signierte Lizenz (`lizenz.js`, Verifier inaktiv bis Schlüssel), Trigger 0145–0150 | SaaS: `profiles.plan`, `businesses_standort_saas` |
| Wo sichtbar | Webseite, "Paket & Abo" in der Box | Onboarding-Seite, Paket-Karten in `dashboard.js`, Stripe-Preise, Ops-Praxenansicht |
Konsey 05.12. nannte das als Kör-Nokta-Befund: Codenamen passen nicht zu den verkauften Paketen. SaaS wird nicht verkauft (K1); es bleibt Demo/Test.

## 2. Was Ops heute kann
- **SaaS-Praxen** (`ops/praxen.js`, `cockpit-praxen.js`): ansehen, Paket+Status setzen (nur founder), Ausnahmen (Mitarbeitergrenze, Standorte), Standortsperre. Funktioniert, betrifft aber die Altpakete.
- **Kunden/Verträge** (`ops_customers`, `ops_customer_billing`): `plan_label` ist **Freitext** ("Pilot / Solo / Praxis / Team"). Keine Prüfung, keine Verbindung zur Lizenz.
- **Boxen** (`ops/boxes.js`): Flotte, Zustand. Keine Lizenzanzeige, keine Lizenzvergabe.

## 3. Entscheidung aus Konsey 05.12. (gilt, nicht neu aufgemacht)
Lizenz-Autorität = **merkez `boxes`** (`paket`, `max_behandler`, `gueltig_bis`, `lizenz_stand`), signiert; Ops zeigt und stößt an; Kundendaten/Vertrag in Ops (`ops_customers.box_id = boxes.box_id`); Zahlung per SEPA + Rechnung (kein Stripe für Box); Lizenzvergabe anfangs **manuell** aus Ops; Behandlerzahl verlässt die Box nicht (G4).

## 4. Bausteine (Reihenfolge, was wovon abhängt)
| # | Baustein | Wer | Abhängigkeit | Berater |
|---|---|---|---|---|
| A | **Paketkatalog einmalig definieren** (`solo`/`praxis`/`team`/`individuell` ↔ Grenzen) in einer Datei; `docs/PLAN-MATRIX.md` daraus erzeugen; Altnamen als Mapping (starter→solo …) nur für SaaS-Demo | ich | Zahlen von Kemal (Grenzen, `max_standorte`) | onprem, db-ustasi |
| B | `ops_customer_billing.plan_label` → `paket` mit CHECK (`pilot`/`solo`/`praxis`/`team`/`individuell`), Migration additiv ab Slot ≥ 0164 (vor Anlage ls migrations prüfen), `db/REGISTER.md` + Dump im selben Commit; Ops-Formular als Auswahlfeld | ich | A | db-ustasi, fonksiyon-ustasi |
| C | Ops "Boxen": Lizenzfelder je Box **nur lesen** (Paket, Gültig bis, Stand), aus merkez | ich | merkez-Spalten (Kemal) | onprem, guvenlik |
| D | Ops "Boxen": Lizenz **vergeben/ändern/entziehen** (Bridge `lizenz-setzen`, nur founder, Audit-Eintrag) | Kemal (merkez) + ich (Ops-Seite) | `POST /v1/lizenz/erneuern`, Ed25519-Schlüssel | guvenlik (Veto-Thema) |
| E | Erinnerung "Gültig bis in 30 Tagen" / "Zahlung offen aber Lizenz aktiv" im Ops-Cockpit | ich | B, C | physio nicht nötig |
| F | SaaS-Altpakete in Ops ausblenden oder als "Demo/Alt" kennzeichnen, sobald B steht | ich | Entscheidung Melih | — |
Sofort ohne Kemal baubar: **A (Entwurf), B, F**. C braucht merkez-Daten; D braucht Kemals Endpunkt und Schlüssel.

## 5. Offene Fragen an Melih/Kemal
1. Heißen die verkauften Pakete endgültig Solo / Praxis / Team? ("Starter/Professional/Enterprise" sind die SaaS-Altnamen aus Onboarding/Stripe.)
2. Zahlen je Paket (`max_behandler`, `max_standorte`) und Verhalten bei 11+ ("individuell").
3. Darf Ops die Lizenz wirklich selbst vergeben (manuell, nur founder), oder nur Kemal über merkez?
4. SaaS-Altpakete: abschalten, nur Demo, oder bis 01.03.2027 unverändert lassen?

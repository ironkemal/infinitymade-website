---
titel: Stand 13.12.2026 — Ops #419 (Pakete 1–2B live) & Offene Aufgaben für Folgesitzungen
typ: sitzungsnotiz
angelegt: 2026-12-13
tags: [sitzung, offene-punkte, ops-419, 302, paket-3, uebergabe]
---

# Stand 13.12.2026 — Abgeschlossene Pakete & Offene Aufgaben

> **Zweck dieser Notiz:** Einstiegspunkt für neue KI-Sitzungen, wenn Melih fragt „was ist offen?“ oder „mach weiter“. Alle Punkte hier sind gegen Repo, Live-DB und `origin/main` (Stand `5a5903af` lokal / `bede479a` gepusht) abgeglichen. **Keine echten Kundendaten, keine Secrets.**

---

## 1. Was bereits erledigt, live & gepusht ist (nicht erneut bauen!)
- **§302 Podologie-Vollaudit & Trockenläufe (`7265fdc0`, `b6b578b7`):** gepusht. Detailplan für externe Phase 2–3 in [[2026-12-07_302-live-saas-sync-und-restpunkte-plan]].
- **Phase A1 (CI-Typecheck-Gate `.github/workflows/typecheck.yml`) & Phase A3 (`db/entwuerfe/README.md`, `757321dc`):** gepusht. **Phase A2 (`N8N_WEBHOOK_URL`) wurde auf Nutzerwunsch übersprungen.**
- **Ops #419 Paket 1 (`bf6df373`):** B-01 (VO-Termine in Selbstzahlerrechnung sperren), C-02 (Zukunfts-No-Show), I-01 (Entlass-Vorabcheck), K-01 (No-Show-Statistik) — gepusht.
- **Ops #419 Paket 2A (`6d3cc6f8`):** C-01 (Inhaber-Abschluss), K-4/E-01 (Rezept-Konfliktschutz `expected_updated_at`), K-2/F-01 (Rechnungs-Abschluss & `draft -> sent`), Q-01/K-6 (Einstellungen-Dirty-Schutz) — gepusht (`konsey/KARARLAR.md` 13.12.2026).
- **Ops #419 Paket 2B + Live-SQL `0179` (`57da09a7`, `bede479a`):**
  - Migration `0179_paket2b_storno_und_zahlung.sql` **live** auf Produkt-Supabase (`njvuclullotbksskpwgk`, Ledger `20261213203234`) angewandt und verifiziert (`invoices_storno_von_nicht_selbst`, `rechnung_zahlungen.beleg_id`, `leads.ausfallvereinbarung_am`, `rechnung_zahlung_stornieren()`, `rechnung_stornieren()` mit `EXECUTE` nur `service_role`).
  - `db/SCHEMA.sql`, `db/SCHEMA-RLS.sql`, `api-backend/db/erwartete-zaehler.json` (`bis_version: "0179"`, `fonksiyon: 196`), `db/REGISTER.md`, `compliance/RECHTEKONZEPT.md` aktualisiert und **gepusht**.
  - `db/NUTZUNG.json` + `db/NUTZUNG.md` (`119/119` Tabellen) lokal committet (`5a5903af`).

---

## 2. Sofort umsetzbare Code-Aufgaben (wenn Melih „mach weiter“ sagt)

### A. Kleiner Git-Rest (optional vorab mitpushen)
- Lokaler Doku-Commit `5a5903af` (`db/NUTZUNG.*`, `fortschritte/2026-12-13.md`) + diese Wissensdatenbank-Notiz liegen lokal auf `main` vor `origin/main` → beim nächsten Push-GO einfach mitpushen.

### B. Ops #419 — **Paket 3** (mittlere/niedrige UI/UX-Funde aus Physio-Gesamttest Teil 2)
Quelle: `Claude outputs/2026-12-12-gesamttest-teil2/notizen-lauf.md` (ungetrackt, lokal lesen). Keine Migration nötig (außer Punkt 5 erfordert fachliche Prüfung):
1. **H-01 / P (Überblick & Mahnwesen):** Kachel „Offene Posten“ (`module/ueberblick-ansicht.js:1640-1648`) zählt nur `status='sent'` und übersieht `AF-0001` sowie Teilzahlungs-Reste (`offen_gesamt_summe`); Mahnwesen auf Privat-/Selbstzahler- und Ausfallrechnungen prüfen.
2. **M-01 (Therapiebericht-Zugang):** Erstellung eines Therapieberichts für Inhaber/Therapeut nicht nur hinter Read-only-Ansicht verstecken (`module/verordnung-detail.js:898`).
3. **K-7 (Modal-Fokusfalle & Esc-Schutz):** Fokusfalle (`inert`/`role="dialog"`) für Kalender-/Rezept-Modals (`bookingModal`); Esc-Abfrage, wenn Verordnungsformular ungespeicherte Eingaben enthält, bzw. Esc schließt nicht Menü + Modal gleichzeitig.
4. **Kleine UI-Funde:**
   - Arzt-Umbenennung auf bestehender LANR warnen/bestätigen (ändert sonst fremde Verordnungen mit).
   - Anamnese/Befund-Vorauswahl: Entwurfs-VO (`draft`) nicht als „Aktive Verordnung“ vorauswählen.
   - Rezept-Fristen: bereits gestartete Verordnungen aus „Beginn innerhalb 28 Tagen“ ausblenden.
   - § 302-Detailansicht (`module/abrechnung-detail.js`): Verordnungsdatum vs. Behandlungszeitraum und Statuslabel „eingereicht“ bei unversendeter Testdatei prüfen (`gkv-302` fragen!).

---

## 3. Bewusst zurückgestellte oder übersprungene Aufgaben
- **Phase A2 (`N8N_WEBHOOK_URL` entfernen):** auf ausdrücklichen Wunsch von Melih (13.12.2026) **übersprungen**. Nur anfassen, wenn explizit neu beauftragt.
- **`db/entwuerfe/0133_time_offs_rls_schliessen.sql`:** einziger noch offener SQL-Entwurf (nächste freie Nr. `0180+`). **Harte Konsey-Auflagen (`konsey/tutanak/2026-11-29-ausfall-melden.md`):** erst nach `:stable`-Rollout + 72 h Soak + `O-222` + Altzeilenprüfung + ausdrücklichem Live-SQL-GO.

---

## 4. Externe Aufgaben & Termine (warten auf Melih / Kalender)
1. **§ 302 Phase 2** (Details & E-Mail-Entwürfe in [[2026-12-07_302-live-saas-sync-und-restpunkte-plan]] & [[2026-12-02_302-das-onboarding-und-rueckfragen]]):
   - **2.2:** ITSG-Antrag (`590537440.p10`) + POSTIDENT → `.p7c` / `.p12`.
   - **2.1:** Die 3 vorbereiteten DAS-Rückfragen (IQVIA, BITMARCK, AOK) absenden.
   - **2.3:** Postfach `TSOL0101–0105` prüfen + echte signierte/verschlüsselte `03/03`-`TSOL0001` an AZE (`inbox@tp5.arz-emmendingen.de`) senden.
2. **Ops #420 (QA-Testdaten):** Testdaten `QA-GT 10.12.` / `QA-GT 12.12.` auf Produkt-DB bereinigen — **nur nach ausdrücklichem Lösch-GO**.
3. **Box `O-33`:** Physischer Box-Lizenztest (`praxis/5`, Übernahme + Sperrtest nach Update).
4. **§ 302 Phase 3 (Q1 2027):**
   - **3.1:** Podologie-Pilotpraxis Ende-zu-Ende bis Zahlungseingang.
   - **3.2:** `01.01.2027` Q1-Kostenträger-Nachzügler (`BK`/`IK`/`EK`) + Box-Seed + Live-SaaS-Sync; `05.01.2027` ITSG-Sub-CA + Verordnungsblattgebühr `10 € → 15 €`; manuelles Release `VERSION >= 0.8.0`.
   - **3.3:** `01.02.2027` TP5 V21 → V22 / V10 (Auto-Switch).

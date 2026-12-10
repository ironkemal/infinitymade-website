# Einstellungen-Landkarte (aus dem Code erhoben)

Stand: 07.12.2026, Worktree `praxen-verwaltung`. Alles aus dem Quellcode gelesen, **nichts live geprüft**
(keine Datenbank-Abfrage). Status: **geschrieben**, nicht abgenommen.

Lesehilfe:
- **BELEGT** = steht im Code, mit `Datei:Zeile`. **VERMUTET** = Schluss aus dem Code, nicht direkt belegt.
- Owner-Einstellungen stehen in `profiles` (Zeile des Inhabers), nicht in `businesses` (Projektregel,
  `CLAUDE.md`, Abschnitt Şema). `getOwnerId()` liefert für Mitarbeiter die Zeile des Inhabers (`dashboard.js:534`).
- Zeilenangaben ohne Pfad: Spalte „Ort" = `dashboard.html`, Spalte „Speicherort" = Quelldatei des Speicherns,
  `nav` = `module/einstellungen-nav.js`, `SCHEMA.sql` = `db/SCHEMA.sql`, `RLS` = `db/SCHEMA-RLS.sql`.
- „Wer darf ändern" trennt **UI** (Abschnitt ausgeblendet / Handler prüft Rolle) und **Server** (RLS bzw.
  Backend-Rolle). Ohne Server-Beleg gilt: nur UI.

---

## Teil 1 — Einstellungen: Ort, Speicherort, Fachbereich, Berechtigung

Die Gruppen entsprechen `data-einst` in `dashboard.html:2745-3289`; die Navigation baut
`module/einstellungen-nav.js` (Bereiche, Suche, Deep-Link `#settings/<bereich>`).
Mitarbeiter sehen nur fünf Abschnitte: Mein Profil, Passwort, Kiosk-PIN, Google, Quellen
(`nav:135`, Schutz **nur in der UI**; Kommentar `nav:128-134`: die Formulare haben keine eigene Rollenprüfung).

Fachbereich-Spalte: „alle" = alle vier (Physio/Ergo/Logo/Podologie), „Praxis-Sektoren" =
`PRAXIS_SECTORS` = physiotherapy, logopaedie, ergotherapie, podologie, praxis (`dashboard.js:542`).

### Gruppe Mein Konto (`dashboard.html:2745`)

| Einstellung | Ort in der Oberfläche | Speicherort (Tabelle.Spalte) | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Passwort | Mein Konto > Passwort (`:2749`) | Supabase Auth, keine `profiles`-Spalte (`dashboard.js:11221`) | alle | jeder für sich (`nav:135`) | Regel `pruefePasswort(role, …)` `mitarbeiter-zugang.js:685` |
| Kiosk-PIN | Mein Konto > Kiosk-PIN (`:2764`) | `kiosk_pins.pin_hash` (scrypt, nur service_role, `server.js:3508-3540`, `module/kiosk.js:21-22`); `profiles.tablet_kiosk_pin_set` nur Anzeige-Flag (`SCHEMA.sql:3704`, „vom Backend gepflegt") | alle | jeder angemeldete Nutzer (`requireAuthAI`, `server.js:3510`) | Klartext-Spalte `tablet_kiosk_pin` ist gedroppt (`kiosk.js:21`) |
| Google-Kalender | Mein Konto > Integrationen (`:2772`) | `calendar_integrations` (`user_id`, `provider='google'`, Tokens; `dashboard.js:10189`) | alle, auf der Box ausgeblendet (`dashboard.js:10192`) | jeder für sich | Pro Benutzer, nicht pro Praxis |
| Mein Profil | Mein Konto (per JS nachgeladen, `nav:102-108`) | Owner: `profiles.owner_first_name`, `owner_last_name`; Mitarbeiter: `profiles.business_name` (Anzeigename) (`module/mein-profil.js:27,32,122`) | alle | jeder für die eigene Zeile (RLS `profiles_update_own`, `RLS:1527`) | `business_name` bedeutet je nach Rolle Praxisname oder Personenname |
| Quellenangaben | Datenschutz-Gruppe (`:3232`) | keine (statischer Text) | alle | — | — |

### Gruppe Praxisdaten (`dashboard.html:2788`)

| Einstellung | Ort | Speicherort | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Unternehmensname, Straße, PLZ, Stadt, Telefon | Praxisdaten > Profil (`:2792`); Speichern `dashboard.js:11171-11183` | `profiles.business_name`, `street`, `plz` **und** `zip`, `city`, `phone` | alle | UI: nur Inhaber (nicht in `nav:135`). Server: nur eigene Zeile (`RLS:1527`) | **Doppelt:** `plz`/`zip` werden bewusst gleich geschrieben (`dashboard.js:11174`). `house_number` hat im Profil-Formular kein Feld (nur `businesses`, `dashboard.js:13431`) |
| Fachbereich (nur Anzeige) | Profil (`:2801`) | liest `profiles.sector` (`loadSettings`, `dashboard.js:10146ff`) | alle | nicht änderbar in der UI (kein Schreibzugriff gefunden) | **Doppelt:** `businesses.sector` (`SCHEMA.sql:1325`); Standort-Anlage kopiert `profiles.sector` (`dashboard.js:13456`). Mitarbeiter erben ihn vom Inhaber (`dashboard.js:536-540`) |
| Impressum-URL, Datenschutz-URL | Praxisdaten (nachgeladen, `nav:103`) | `profiles.praxis_impressum_url`, `praxis_datenschutz_url` (`module/praxis-rechtslinks-einstellungen.js:40-43,115`) | alle | UI: Inhaber (`:89`) | Nur https, ≤500 Zeichen (Spaltenkommentar `SCHEMA.sql`) |
| App für Mitarbeiter | Team-Gruppe (nachgeladen) | keine Speicherung (QR/Link, `module/mitarbeiter-app-einstellungen.js:65-100`) | alle | UI: Inhaber (`:120`) | — |
| Standorte (Anlegen/Bearbeiten) | Praxisdaten > Standorte (`:2830`) | `businesses.business_name`, `street`, `house_number`, `zip`, `city`, `phone`, `booking_slug` (`dashboard.js:13431-13435,13441,13458`); `closed_days` (`dashboard.js:8414`) | alle, nur Paket Enterprise (`dashboard.js:13313`) | UI: Inhaber + Enterprise. Server: RLS Insert/Update/Delete nur `owner_id = auth.uid()` (`RLS:746-771`) | **Doppelt:** siehe Tabelle „Doppelte Spalten" |
| Datenfreigabe zwischen Standorten | Praxisdaten (`:2843`) | `data_sharing_settings` (`owner_id`, Kategorien; `dashboard.js:13288`) | alle, nur Enterprise mit >1 Standort (`dashboard.js:13241`) | UI: Inhaber | — |

### Gruppe Termine & Online-Buchung (`dashboard.html:2858`)

| Einstellung | Ort | Speicherort | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Terminerinnerung per E-Mail | Termine (`:2864`) | `profiles.terminerinnerung_aktiv` (`module/terminerinnerung-einstellung.js:31`) | alle | UI: Inhaber, nur wenn die Spalte im Profil vorhanden ist (`:24-25`) | Spalte stammt aus `0110_terminerinnerung_vortag.sql`, **fehlt in `db/SCHEMA.sql`** dieses Standes (Grep leer). Projektnotiz „box-only": VERMUTET, im Code nicht belegt |
| Ausfallgebühr (an/aus, Modus, Betrag/Prozent, Frist, Hinweistext) | Termine (`:2871`) | `profiles.ausfall_enabled`, `ausfall_mode`, `ausfall_amount_eur`, `ausfall_percent`, `ausfall_cutoff_hours`, `ausfall_hinweis` (`module/ausfall-einstellungen.js:90-95,102-104`) | alle | UI: Inhaber (`:38-40`) | **Doppelt:** `businesses.ausfall_*` (`SCHEMA.sql:1342-1347`). Gelesen wird nur `profiles` (`dashboard.js:519-521`, `api-backend/billing/api/ausfall.routes.js:188-190`); Schreibstelle auf `businesses.ausfall_*` nicht gefunden. VERMUTET: ungenutzter Spaltensatz |
| Termin-Anfragen automatisch annehmen (+ Arten) | „Auch hier einstellen" > Panel Anfragen (`nav:122-128`) | `profiles.booking_auto_approve`, `booking_auto_approve_types` (`module/anfragen-auto-annahme.js:48,57,72`) | alle | UI: Panel `anfragen` nur Inhaber (`nav-registry.js`, roles `['owner']`) | Schreibt auf `ownerId`; Mitarbeiter scheitern an RLS (eigene Zeile nur) |
| Öffnungszeiten, Pausen, Räume | Verweis > Panel Verfügbarkeit (`nav:122`) | `working_hours` (`RLS:1814-1826`); `businesses.closed_days` (`dashboard.js:8414`) | alle | siehe Teil 2 (Modul `hours`) | Liegt nicht im Settings-Panel |
| Online-Buchungsadresse | kein Eingabefeld auf Inhaberebene | `profiles.booking_slug` = **vollständige URL** `origin/booking.html?u=<slug>` (automatisch, `dashboard.js:11243-11256`); `businesses.booking_slug` = **nur Slug** (Eingabe Standortformular `:13435`, Link-Bau `:13341`) | alle | automatisch / Standortformular (Inhaber) | **Zwei Formate in zwei Tabellen.** `profiles.booking_slug` laut Spaltenkommentar `DEPRECATED 2026-05-22` (`SCHEMA.sql:3723`), wird aber weiter geschrieben und gelesen (`dashboard.js:727`, `server.js:3325`) |

### Gruppe Leistungen, Dokumentation, Briefkopf

| Einstellung | Ort | Speicherort | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Selbstzahler-Preisstufen | Leistungen (`:2918`) | `profiles.selbstzahler_stufen` jsonb (`module/selbstzahler-stufen.js:298-302`) | alle | UI: Inhaber (`:195`) | Keine Beträge in diesem Dokument |
| Formulare und Vorgaben | Verweis auf Notizen > Dokumentation (`:2939`) | `praxis_formulare` (`module/formular-editor.js:281,358,476,877`) | alle | UI: Inhaber (`:194`). **Server: Team darf einfügen und lesen** (`RLS:1455-1469`) | UI strenger als RLS |
| Legende der Fußgrafik | `dashboard.html:2059` (`settingsLegendeSection`, vor der Gruppierung ab `:2745`) | `profiles.fussbefund_legende` jsonb (`module/fussbefund.js:1852`) | **nur Podologie** (`fussbefund.js:1809`) | UI: Inhaber | Genauer Menüpfad VERMUTET: Notizen/Dokumentation |
| Briefkopf & Logo, Fußzeile | Briefkopf (`:2953`); Speichern `dashboard.js:10398-10402`, Logo `:10368,10384` | `profiles.praxis_logo_url`, `invoice_footer_text` | alle | UI: Inhaber. Server: nur eigene Zeile | — |
| Inhabername für Rechnungen, Praxisstempel | Briefkopf (`module/branding-ui.js:91`, `module/stempel.js:65,75`) | `profiles.praxis_inhaber`; `profiles.praxis_stempel_path` + privater Bucket `praxis-stempel` | alle | UI: Inhaber (`branding-ui.js:32`); Bucket-Policy: nur Inhaber schreibt (`stempel.js:1`) | Nur die Inhaberzeile zählt (Spaltenkommentar `praxis_stempel_path`) |

### Gruppe Team, Krankenkasse, Rechnung, Buchhaltung

| Einstellung | Ort | Speicherort | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Mitarbeiter, Rechte, Zertifikate | Verweis > Panel Team (`nav:125`) | siehe Teil 2 | alle | siehe Teil 2 | — |
| IK-Nummer | Krankenkasse (`:3017`) | `profiles.ik_number` (`module/abrechnung-einstellungen.js:317-321`) **und** `terapeut_zertifikat.ik_nummer` (Upsert `:339-342`) | Praxis-Sektoren (`:93-96`) | UI: Inhaber. Server: Policy `zertifikat_owner_all` erlaubt **jedem Teammitglied** ALL (`RLS:1639-1644`) | **Drei Quellen:** zusätzlich `businesses.ik_number` (`SCHEMA.sql:1335`), nur beim Einrichten gesetzt (`server.js:3341`), keine UI-Schreibstelle gefunden. Format 9 Ziffern (`abrechnung-einstellungen.js:306`) |
| Betriebsart Test/Echt (§302) | Krankenkasse (`:3017`) | `terapeut_zertifikat.betriebsart`, `betriebsart_geaendert_am`, `betriebsart_geaendert_von` (`abrechnung-einstellungen.js:636-648`) | Praxis-Sektoren | UI: Inhaber; Server wie oben (Team-ALL) | Ohne IK nicht umstellbar (`:575-578`) |
| TI: KIM-Adresse, Telematik-ID | Krankenkasse (`:3032`); `dashboard.js:11210-11219` | `profiles.kim_adresse`, `telematik_id` | Praxis-Sektoren (`dashboard.js:10236`) | UI: Inhaber | Eigener Speichern-Knopf, getrennt von Profil und IK |
| Bank, Steuernummer, USt-Id, Steuerbefreiungshinweis | Rechnung (`:3054`); `dashboard.js:11190-11204` | `profiles.bank_name`, `iban`, `bic`, `steuernummer`, `ust_id`, `tax_exempt_note` | alle | UI: Inhaber | Handler selbst ohne Rollenprüfung (`nav:128-134`) |
| DATEV-Kopf und Erlöskonten | Buchhaltung (`:3104`) | `profiles.datev_einstellungen` jsonb (`module/datev-einstellungen.js:114`) | alle | UI: Inhaber (`:62`) | — |
| Buchungskonten | Buchhaltung (`:3111`) | `profiles.buchungskonten` jsonb (`module/buchungskonten.js:337`) | alle | UI: Inhaber (`:198`) | — |

### Gruppe Kommunikation, KI, Datenschutz, Paket, System

| Einstellung | Ort | Speicherort | Fachbereich | Wer darf ändern | Hinweis |
|---|---|---|---|---|---|
| Mailversand (Postfach, SMTP/Gmail) | E-Mail & Fax (nachgeladen) | Backend `GET/PUT/DELETE /mailversand` (`api-backend/routes/mailversand.js:185,218,337`); Tabelle **nicht ermittelt** | alle | **Server: Inhaber** (`owner`-Middleware an allen Routen); UI `module/mailversand.js:181` | Passwort verlässt den Server nicht (`mailversand.js:7`) |
| Mail-Signaturen | Patientenpost/Mail | `profiles.mail_signatur_einstellungen` jsonb (`module/mail-signatur-anbindung.js:7`) | alle | VERMUTET: jeder für die eigene Zeile (RLS own) | Kein Rollencheck im Handler gefunden |
| Fax-to-Mail-Muster | E-Mail & Fax | `profiles.fax_mail_muster` (`module/fax-einstellungen.js:124`) | alle, nur Box (`:105`) | UI: Inhaber (`:97`) | — |
| Absender Patientenpost / Zuweiser, System-Prompt | Panels b2c/b2b | `profiles.b2b_sender_name`, `b2b_setup_done`, `system_prompt` (`dashboard.js:9847,9923,9949`) | alle | jeder, schreibt auf `currentSession.user.id` | Zeile des Angemeldeten, nicht der Inhaberzeile (VERMUTET: Mitarbeiter-Absender getrennt) |
| Ärzte | Ärzte (`:3141`) | Tabelle `aerzte` (`dashboard.js:12624,12681,12722`) | alle | UI: Panel `doctors` für Inhaber + Mitarbeiter (Physio/Ergo/Logo und Praxis, **nicht Podologie**, `nav-registry.js`) | — |
| KI-Freischaltung, KI-Aufgaben | KI-Unterstützung (`:3193`) | Backend `PATCH /ai/_config` (`enabled`, `informationVersion`), `PATCH /ai/_aufgaben` (`api-backend/ai/router.js:352-372,408`); Tabelle **nicht ermittelt** | alle | **Server: nur Inhaber** (`role==='owner' && userId===tenantId`, `router.js:353,409`) | — |
| Datenauskunft (Export), Konto löschen | Datenschutz (`:3205`) | Backend `GET /dsgvo/export`, `POST /dsgvo/loeschen` (`api-backend/routes/dsgvo.js:53,98`) | alle | Löschung **Server: nur Inhaber** (`:108`) | Auth-Nutzer werden nicht gelöscht, sondern gesperrt (Projektregel) |
| Konto/Plan, Paket | Paket & Abo (`:3254,3275`) | `profiles.plan`, `plan_status`, Stripe-Spalten: nur serverseitig änderbar (Trigger `profiles_privilegierte_spalten_schuetzen`, `RLS:6847-6900`) | alle | Abschnitt für Mitarbeiter ausgeblendet (`dashboard.js:10181`) | Änderung nur über Stripe-Portal/Backend |
| Systemstatus | System (`:3289`) | keine (Anzeige, `module/systemstatus.js`) | nur Box + Inhaber (Kommentar `:3286`) | — | — |
| Praxisstandort (GPS-Check-in) | **Entfernt:** GPS-Check-in am 20.11.2026 abgelöst (`55fccc22`), Modul `module/praxis-standort.js` am 10.12.2026 gelöscht. Keine Oberfläche mehr; der Server setzt `check_in_valid` immer `null`. Bisher: | `profiles.clinic_lat`, `clinic_lng`, `gps_checkin_pruefen` (`:143,159`); zusätzlich `businesses.clinic_lat/lng` (`:163`); Geocoding schreibt `profiles.clinic_geocoded_at` (`dashboard.js:4480`) | alle | UI: Inhaberansicht (`#anwOwnerView`) | **Doppelt:** Koordinaten in beiden Tabellen |

### Doppelte Spalten (profiles vs. businesses)

| Spalte | profiles | businesses | Schreibt heute | Risiko |
|---|---|---|---|---|
| `booking_slug` | `SCHEMA.sql:3637` (volle URL) | `:1333` (nur Slug, UNIQUE) | beide: `dashboard.js:11255` und `:13435` | Zwei Formate; `profiles` laut Kommentar deprecated (`:3723`) |
| `ik_number` | `:3669` | `:1335` | `profiles` via `ikSaveBtn`; `businesses` nur Einrichtung (`server.js:3341`); dazu `terapeut_zertifikat.ik_nummer` | Drei Quellen; Abgleich nur beim Speichern über `ikSaveBtn` |
| `sector` | `:3634` | `:1325` | `businesses` kopiert `profiles` beim Anlegen (`dashboard.js:13456`) | Kein Pfad gefunden, der beide nachzieht (VERMUTET) |
| `ausfall_*` (6 Spalten) | `:3697-3702` | `:1342-1347` | nur `profiles` (`ausfall-einstellungen.js:102`) | `businesses`-Satz ungenutzt (Grep ohne Schreibstelle) |
| `clinic_lat/lng/geocoded_at` | `:3680-3683` | `:1336-1338` | keiner mehr (Schreiber `praxis-standort.js` am 10.12.2026 entfernt) | Lesequelle unterschiedlich |
| `plz` / `zip` | `:3670` / `:3662` | nur `zip` | beide gleich (`dashboard.js:11174`) | `plz` ist Altlast (Kommentar `dashboard.js:11174`) |
| `city`, `phone`, `street`, `house_number` | ja | ja | beide, getrennte Formulare | Inhalt kann auseinanderlaufen (VERMUTET) |

---

## Teil 2 — Rollen und Rechte

### Rollenmodell (BELEGT)

- Rollen in `profiles.role`: `owner` (Inhaber) und `employee` (Mitarbeiter). Mitarbeiter hängen über
  `profiles.owner_id` am Inhaber (`SCHEMA.sql:3654-3656`; Backend `mitarbeiter-zugang.js:84,127`).
- Gruppen: `employee_groups` (je Standort) mit `group_scopes (group_id, module, has_access)`
  (`SCHEMA.sql:1763,1994`). Zuordnung Person-Standort-Gruppe: `employee_business_assignments`
  (`SCHEMA.sql:1736`). Einzel-Overrides: `employee_scope_overrides (employee_id, business_id, module, has_access)`
  (`SCHEMA.sql:1782`).
- Standardgruppen je neuem Standort: „Mitarbeiter" = dashboard, calendar, customers, services, hours,
  notes, anamnese, prescriptions, team; „Sekreter" = dashboard, calendar, customers, services, hours,
  b2c, team (`api-backend/db/migrations/0130_mitarbeiter_standort_zuordnung.sql:33-34`, ebenso `0000_baseline.sql:1883-1884`).
  Neue Mitarbeiter bekommen die Gruppe „Mitarbeiter" (`mitarbeiter-zugang.js:297-309`).
- Modulliste (15): dashboard, calendar, customers, services, hours, team, notes, anamnese,
  prescriptions, abrechnung, fahrtenbuch, b2b, b2c, feedback, ausfall_melden (`module/ausfall-melden.js:26-42`;
  die Inhaber-Liste in `get_my_permissions` enthält 14 Module, ohne `ausfall_melden`, `RLS:4857-4859`).
- Auflösung: Override schlägt Gruppe; fehlt beides, gilt `false`; Inhaber immer `true`
  (`get_my_permissions`, `RLS:4815-4868`). `ausfall_melden` erbt nie von der Gruppe
  (`ausfall-melden.js:6,70-72`; Server prüft nur Override, `RLS:3143-3153`).
- Weitere Merkmale pro Mitarbeiter: `is_active` (Deaktivierung durch Inhaber über Backend, sperrt das
  Auth-Konto, `mitarbeiter-zugang.js:481-505`) und `ist_behandler` (Lizenzzählung; Änderung nur über
  Backend `…/behandler` bzw. Trigger `profiles_behandler_grenze`, `RLS:6795-6845,9213`).

### Tabelle 2 — Rolle | Rechte

Spalte „Durchsetzung": **Server** = RLS/Backend belegt; **nur UI** = Schutz nur in der Oberfläche belegt.

| Rolle | Rechte (sehen / ändern) | Durchsetzung | Beleg |
|---|---|---|---|
| **owner** | Alle Module, alle Einstellungen, Team, Standorte, Rechte | Teils Server, teils UI | `hasModuleAccess` gibt für owner true (`dashboard.js:580-584`); `RLS:4857` |
| owner: Mitarbeiter anlegen, Code erneuern, entfernen, reaktivieren, Behandler-Merkmal | Nur Inhaber | **Server** (403 sonst) | `mitarbeiter-zugang.js:84,446,551,763,871` |
| owner: Rechte (Gruppe + Overrides) vergeben | Reiter „Berechtigungen" | **Server** (RLS: nur Standort-Inhaber schreibt) + UI | UI `dashboard.js:9162-9199,9209`; RLS `eso_inhaber :948`, `group_scopes_inhaber :1074`, `employee_groups_inhaber :927`, `eba_*_owner_only :888-925` |
| owner: Standorte | `businesses` INSERT/UPDATE/DELETE nur Inhaber | **Server** | `RLS:746-771` |
| **employee** allgemein | Sidebar zeigt nur Panels mit Modulrecht; Panelwechsel ohne Recht wird abgewiesen | **nur UI** | `dashboard.js:667,769`; Zuordnung `:615-634` |
| employee: Einstellungen | Nur 5 persönliche Abschnitte; Modul `settings` ist immer erlaubt | **nur UI** | `dashboard.js:582`; `nav:135` |
| employee: Registry-Beschränkung | `anfragen`, `vorlagen`, `abrechnung` (§302), `belegliste`, `mahnwesen`, `statistik`, `podologie-billing` sind nur für `owner` eingetragen | **nur UI** (Registry-Standard; Admin-Schalter `module_visibility` kann es verschieben) | `nav-registry.js` (roles), `dashboard.js:663-668` |
| employee: Abrechnung (Rechnungen, §302-Daten) | Nur mit Modul `abrechnung` am Standort, nur aktive Mitarbeiter derselben Praxis | **Server** (RLS über `abrechnungszugriff_erlaubt`) | `RLS:344,361,1146,1555,2095-2121` (`abrechnung*`, `invoices`, `zaa_fehler`) |
| employee: Abwesenheit eintragen | Nur mit Einzelfreigabe `ausfall_melden` an **allen** Standorten der Zielperson | **Server** (RPC prüft Override) | `RLS:3143-3160`; `api-backend/routes/ausfall-melden.js:44-47` |
| employee: eigene Rechte | Eigene Overrides lesen, nicht schreiben | **Server** | `eso_lesen RLS:961`; `0107_modulrechte_nur_inhaber.sql:1-14` (vorher konnten sich Mitarbeiter selbst freischalten) |
| employee: eigene Profilzeile | Anzeigename, Absender usw. ja; **nicht** role, owner_id, plan, is_active, ist_behandler, Stripe-Spalten | **Server** (Trigger) | `profiles_update_own RLS:1527`; Trigger `RLS:6847-6900,9215` |
| owner → Mitarbeiterzeile | Inhaber darf nur `anrede` und `avatar_url` eines Mitarbeiters ändern | **Server** (Trigger) | `profiles_update_team RLS:1534`; `RLS:6860-6868` |
| employee: Praxisdaten lesen | Mitarbeiter lesen die Inhaberzeile (Bank, IK, …) | **Server** (bewusst offen) | `"Profiles tenant read" RLS:1521-1525` |
| employee: Patienten (`leads`) | Lesen, Einfügen, Ändern, **Löschen** für alle Mitarbeiter der Praxis, **unabhängig vom Modul `customers`** | RLS nur Mandant; Modul nur UI | `RLS:1175-1205` |
| employee: Verordnungen (`prescriptions`) | FOR ALL für alle Teammitglieder, unabhängig vom Modul `prescriptions` | RLS nur Mandant; Modul nur UI | `RLS:1513-1519` |
| employee: Leistungen (`services`) | Update für jeden Mitarbeiter des Inhabers, unabhängig vom Modul `services` | RLS nur Mandant | `RLS:1631-1636` |
| employee: Zertifikat/IK/Betriebsart | ALL für jedes Teammitglied | RLS nur Mandant | `RLS:1639-1644` |
| employee: deaktiviert (`is_active=false`) | Auth-Konto gesperrt, Sitzungen beendet; Abrechnungs-RLS verlangt `is_active` | **Server** | `mitarbeiter-zugang.js:481-505`; `RLS:2105-2109` |
| **anon** (öffentliche Buchung) | Liest Profile mit `booking_slug` und `accepts_bookings` (nur freigegebene Spalten) und Standorte mit Slug, nicht archiviert | **Server** | `RLS:1541-1545,773-777`; Spaltenrechte `RLS:10255-10265` |

### BELEGT vs. VERMUTET (Rechte)

**BELEGT**
- Modulrechte werden **serverseitig nur für `abrechnung` und `ausfall_melden`** per RLS bzw. RPC durchgesetzt
  (`RLS:2095-2121`, `3143-3160`; Migration `0121_rechnungen_modulrecht`).
- Alle anderen Module (customers, prescriptions, services, notes, anamnese, hours, team, b2b, b2c, feedback,
  fahrtenbuch, dashboard, calendar) sind in den geprüften Tabellen **nur in der UI** gesperrt; die RLS prüft dort
  nur die Mandantenzugehörigkeit (Belege: `leads :1175-1205`, `prescriptions :1513`, `services :1631`).
- Rechte-Schreibtabellen sind Inhaber-only (`0107_modulrechte_nur_inhaber.sql`, Policies oben).
- Rolle, Plan, Stripe, `is_active`, `ist_behandler` sind vom Client nicht änderbar (Trigger `RLS:6847-6900`).
- Die Rechte-UI ist nur für Inhaber und nur für Mitarbeiter-Ziele sichtbar (`dashboard.js:9209-9214`); ohne
  Standort zeigt sie einen Hinweis statt des Formulars (`module/rechte-ohne-standort.js`).

**VERMUTET (nicht belegt)**
- Ein Mitarbeiter mit direktem API-Zugriff (am Dashboard vorbei) könnte per RLS Patienten, Rezepte und
  Leistungen auch ohne Modulrecht lesen oder ändern (Schluss aus den Policies oben; nicht getestet).
- Die Registry-Beschränkung `owner` (z. B. `abrechnung`, `statistik`) wird nicht zusätzlich serverseitig
  erzwungen, außer wo RLS-Tabellen eigene Prüfungen haben. Nicht für alle Tabellen geprüft.
- `data_sharing_settings` wirkt vermutlich nur in Client-Abfragen (`dashboard.js:13293-13300`); Durchsetzung auf
  dem Server nicht untersucht.
- Schreibschutz und Pflege der Sichtbarkeitsmatrix `module_visibility` (`dashboard.js:590-610`) nicht geprüft.
- Wer Mail-Signaturen und Absender/System-Prompt für die ganze Praxis (statt nur für sich) ändern darf.
- Nicht geprüft: Backend-Routen außerhalb `mitarbeiter-zugang.js`, `mailversand.js`, `ai/router.js`, `dsgvo.js`,
  `ausfall-melden.js` auf Rollenprüfung (z. B. §302-Abrechnungsrouten).

---

## Fachbereiche: was ist anders

Fachbereich = `profiles.sector` des Inhabers; Mitarbeiter erben ihn (`dashboard.js:536-540`). Ergo und Logo
laufen in Navigation und Registry wie Physio (`SECTOR_ALIASES`, `nav-registry.js:147`; `resolveSector`
`:153-159`; `getSidebarItems` `dashboard.js:546-549`). „praxis" ist der interdisziplinäre Sektor.

**Sidebar** (`nav-registry.js`, per Skript gegen `NAV_REGISTRY` ausgewertet)

| Eintrag | Physio, Ergo, Logo | Podologie | Praxis (interdisziplinär) |
|---|---|---|---|
| Warteliste, Notizen, Verordnungen, Anatomiekarten | ja | ja | ja |
| Fahrtenbuch, Anamnese | ja | ja | nein |
| Fußbefund (`fussstatus`, Recht `anamnese`) | nein | **ja** (nur hier) | nein |
| Behandlungen (`podologie-billing`, nur Inhaber) | nein | **ja** (nur hier) | nein |
| §302-Abrechnung, Zahlungsjournal, Mahnwesen, Auswertungen | ja, nur Inhaber | ja, nur Inhaber | ja, nur Inhaber |
| Ärzte | ja | **nein** | ja |
| Feedback & Support | ja | ja | nein |

Die §302-Abrechnung hängt zusätzlich am Paket (`has302Access`, `dashboard.js:552-555`) für alle vier
Fachbereiche (Kommentar bei `abrechnung` im Eintrag `podologie`, `nav-registry.js`).

**Patientenakte (Reiter)**, `module/akte-podo.js:36-62`
- Podologie: sechs Reiter (Verlauf, Anamnese, Fußbefund, Verordnungen, Dokumente, Rechnungen); die
  Physio-Rezeptliste bleibt versteckt (`:99-106`), der Reiter heißt „Verordnungen" (`:62`).
- Andere Sektoren: Rezepte, Befund, Messreihen nur bei Praxis-Sektor (`:55-57`), Fußbefund aus (`:58`).
  Das Befund-Modul `module/physio-befund.js` (Erst-/Zwischen-/Abschlussbefund, Tabelle `physio_befunde`,
  Messwerte `messreihen`, `:1-9`) ist physiotherapeutisch, hängt aber am Reiter `befund` für alle
  Nicht-Podologie-Praxis-Sektoren, also auch Ergo und Logo (VERMUTET: für Ergo/Logo fachlich nicht
  angepasst; kein eigenes Ergo/Logo-Befundmodul gefunden).
- Podologie lädt Fußbefund-Archiv und Vorgeschichte (`dashboard.js:6607-6609`), Physio-Sektoren laden Rezepte
  und Messreihen (`:6603-6606`).

**Anamnese-Formulare**, `module/anamnese-formulare.js:30-45,240-244`: je Fachbereich ein Formular (physio,
podo, ergo, logo); `ergo` und `logo` sind Entwurf (`entwurf: true`, Hinweis „fachlich noch nicht abgestimmt",
`:45`). Unbekannte/interdisziplinäre Sektoren bekommen das Physio-Formular (`:35-42`).

**Leistungskatalog (GKV)**, `dashboard.js:7859-7861`: `ergotherapie: []` und `logopaedie: []` sind leer
(frühere Einträge wurden entfernt, weil erfunden); Physio und Podologie haben Einträge, `praxis` zeigt auf den
Physio-Katalog (`:7861`). Podologie nutzt Positionen 78xxx/79xxx (z. B. Hausbesuch, Therapiebericht UI2,
`:7840-7855`); Preisstufen tragen ein Gültigkeitsdatum (`applyGueltigePreise`, `:7864-7870`).

**Verordnungsregeln**, `module/verordnung-regeln.js:28-32,160-182`: Physio Höchstmenge gepflegt, Podologie
ICD-Zuordnung gepflegt, Ergo und Logo „noch nicht erfasst" (`hoechstmengeRueckfall: null`,
`stand: 'noch nicht erfasst'`). Alle Verordnungen liegen in einer Tabelle (`prescriptions`); Podologie
unterscheidet über `therapie_bereich = 'podo'` (`module/abrechnung-auswahl.js:525-533`,
`module/abrechnungsstatus.js:283-284`).

**Einstellungen**: nur Podologie: Fußgrafik-Legende (`fussbefund.js:1809`). Praxis-Sektoren: Krankenkasse
(IK, Betriebsart) und TI (`abrechnung-einstellungen.js:93-96`, `dashboard.js:10236`). Alle übrigen Abschnitte
sind nicht fachbereichsabhängig.

**Lücken**
- Ergo/Logo: kein GKV-Katalog, keine Verordnungsregeln, Anamnese nur Entwurf, Befund ist das Physio-Modul.
- Fachbereichsabhängigkeit von Mailtexten, Dokumentvorlagen und Formularen nicht untersucht.

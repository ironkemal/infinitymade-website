# Datenbank — Praxura

> **Vor jedem SQL zuerst hier lesen.** Diese Datenbank hat Fallen, die man
> nicht errät. Wer sie nicht kennt, schreibt Code gegen Tabellen, die es so
> nicht gibt — oder gegen die falsche von zwei fast gleich heißenden.

| Datei | Inhalt | Beantwortet |
|---|---|---|
| `SCHEMA.sql` | alle Tabellen, Spalten, Constraints, Views (Zahlen: Kopf der Datei) | **was** |
| `SCHEMA-RLS.sql` | RLS-Policies, eigene Funktionen, Trigger, Indizes (Zahlen: Kopf der Datei) | **wer darf** |
| `REGISTER.md` | warum jede Tabelle angelegt wurde, seit wann, ob noch gebraucht | **warum** |
| `NUTZUNG.json` / `.md` | wer liest und schreibt (erzeugt: `node tools/tabellenkarte.mjs`) | **wer nutzt** |
| `README.md` | dieses Dokument — Orientierung + Auffrischungsregel | |

> **Neue Tabelle → Eintrag in `REGISTER.md`, im selben Commit.** Der pre-commit-Hook
> (`tools/check-tabellen-register.sh`) bricht sonst ab. Gepflegt vom Agenten `db-ustasi`.

**Exportstand:** `2026-12-09T11:32:44.651Z`, SaaS-Supabase nach `20261209112917 0170_nur_lesen_gekuendigt` (09.12.2026; davor `20261209112840 0169_abrechnung_client_schreibrechte`, `20261209060853 0168_fussbefund_storno`, `20261209054915 0167_warteliste_standort_behandler`, `20261209005150 0166_messreihen_befreiung_schutz`, `20261208205359 0165_dokumentation_630f_schutz`, `20261208144830 0164_reaktivieren_und_standort_loeschschutz`, `20261207224504 0163_mail_versandprotokoll`, `20261207224503 0162_cancel_booking_request_atomic`, `20261207224502 0161_request_approve_pt409`, `20261207224501 0160_physio_publikation_40001_entkopplung`, `20261207213954 0159_services_leseregel`, `20261207212812 0158_zertifikat_schreibrechte_inhaber`, `20261207200737 0155_standort_saas_nur_clients`, `20261207195817 0153_standort_grenze_saas` / `0154_standort_grenze_saas`, `20261207195613 0153_standort_ops_freigabe`, `20261207175228 0152_praxis_ueberschreibung`, `20261206203800 0150_behandelt_von_trennung`). Gemessen wurden 118 Tabellen, 198 Funktionen, 282 Trigger, 206 RLS-Policies und 1703 Tabellenspalten. Export mit `tools/schema-export-katalog.sql` und `tools/schema-dokumente.mjs`. Freigaben und Tabellenhistorie stehen in `REGISTER.md`. Migration `0110` bleibt Box-only.
**Projekt:** Supabase `njvuclullotbksskpwgk` (Produkt).
Das Ops-Dashboard liegt in einem **anderen** Projekt (`farkaejociddtgqkusvm`) — nicht verwechseln.

---

## ⚠️ Das hier ist eine Momentaufnahme

Diese Dateien sind aus der Live-DB introspiziert, also **strukturell korrekt** —
aber sie sind ein Foto, keine Leitung. Nach jeder Migration werden sie falsch,
ohne dass jemand etwas merkt. Ein veraltetes Schema ist schlimmer als gar
keines, weil man ihm glaubt.

**Regel: jede Schemaänderung → Dateien neu erzeugen, im selben Commit.**

Ablauf (Claude Code hat den MCP-Zugang, also einfach sagen):

> „Schema aktualisieren"

Dann werden `SCHEMA.sql` und `SCHEMA-RLS.sql` neu aus der DB gezogen und
Datum + letzte Migration im Kopf beider Dateien fortgeschrieben.

Wer die Datei liest: **zuerst das Datum oben prüfen.** Liegt es weit zurück und
sind seither Migrationen gelaufen, dem Inhalt nicht blind trauen.

Was hier **nicht** drinsteht: Daten. Kein einziger Patientendatensatz, keine
Zeile aus einer Tabelle — nur Struktur. Das ist Absicht: das Repo ist öffentlich,
und Gesundheitsdaten haben in keinem Repo etwas verloren.

---

## Die sieben Fallen

### 1. `leads` ist die Patiententabelle — nicht `patients`

Der Name täuscht. `leads` entstand als Akquise-Tabelle (daher `title`,
`google_url`, `reviews_count`) und ist heute die **reale Patientenakte**.
Daran hängen: `anamnese`, `prescriptions`, `invoices`, `messreihen`,
`pat_fussbefund`, `fahrten`, `ausfallrechnungen`,
`zuzahlung_befreiung`, `ueberweisungen`, `patient_notes`, `warteliste`.

`patients` existiert parallel und wird **nur vom Termin-Anfrage-Flow** benutzt
(`booking_requests.patient_id` → `patients.id`).

Beide Töpfe bestehen bewusst nebeneinander. **Nicht zusammenlegen** — das bricht
laufende Abläufe.

### 2. Ein Verordnungstopf: `prescriptions`

Seit 04.09.2026 liegen die Verordnungen **aller** Fachbereiche in `prescriptions`
(`therapie_bereich` unterscheidet). Die frühere Podologie-Tabelle `verordnungen`
wurde gedroppt. Behandlungen laufen weiter getrennt:

| Fachbereich | Verordnung | Behandlung |
|---|---|---|
| Physio · Ergo · Logopädie | `prescriptions` | `prescription_sessions` |
| **Podologie** | `prescriptions` (`therapie_bereich = 'podo'`) | `podologie_behandlungen` + `bookings.verordnung_id` |

Die Übersetzung zwischen den beiden Wortschätzen (podologische Feldnamen ↔
Spalten von `prescriptions`) macht `module/verordnung-topf.js`. Eine zweite
Verordnungstabelle wird **nicht** mehr angelegt — Begründung im Eintrag
`verordnungen` in `REGISTER.md`.

### 3. Drei Heilmittel-Tabellen

| Tabelle | Rolle |
|---|---|
| `heilmittel_katalog` | ★ **aktiv** — vereinheitlicht, zeitversioniert, von `search_heilmittel()` gelesen |
| `heilmittel_catalog` | alt, nur Podologie-HPNR (78xxx) |
| `heilmittel_position` | §302-Abrechnungspositionen (Preise, Zuzahlung) |

`katalog` mit K ist das Aktive. Ein Buchstabe Unterschied.

Ebenso doppelt: `krankenkassen` (UI-Dropdown) vs. `kostentraeger`
(§302-Seite, echte Kostenträgerdatei, quartalsweise geladen; Ladestand und Reste: `REGISTER.md`, Eintrag `kostentraeger`).

### 4. Owner-Einstellungen gehören nach `profiles`, nicht nach `businesses`

Einzelstandort-Inhaber haben **keinen** `businesses`-Datensatz. Eine Einstellung,
die dort landet, ist für sie unsichtbar und wird nicht gespeichert. Deshalb liegen
z. B. die `ausfall_*`-Felder in **beiden** Tabellen — maßgeblich ist `profiles`.

### 5. Doppelbuchung wird von der DB verhindert, nicht vom Code

```sql
EXCLUDE USING gist (user_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&)
  WHERE (status = 'confirmed' AND group_parent_id IS NULL)
```

Nicht in der Anwendung nachbauen. Wer einen überlappenden Termin einfügt,
bekommt einen Constraint-Fehler — den abfangen und übersetzen, nicht umgehen.

### 6. `belegliste` ist unveränderlich (GoBD)

`UPDATE` und `DELETE` sind per Trigger blockiert und es gibt keine passende
RLS-Policy. Korrektur läuft **ausschließlich** über einen neuen Beleg mit
`type = 'storno'`. Gleiches Prinzip bei den Nummernkreisen
(`beleg_nr`, `mahnung_nr`, `rechnung_nr`): lückenlos je Inhaber, per Trigger vergeben,
nie im Code selbst hochzählen.

Seit 16.08.2026 gilt das auch für **`invoices`** — die einzige Rechnungstabelle, die
bis dahin daran vorbeilief und im Frontend mit `MAX+1` hochzählte. Neu:

- `invoices.rechnung_nr` + `invoice_number` kommen vom Trigger `set_invoice_nummer()`,
  gezählt über die Tabelle **`nummernkreise`** (`naechste_nummer(owner, kreis, jahr)`,
  `INSERT .. ON CONFLICT DO UPDATE .. RETURNING` — echte Sperre, keine Race).
- Einmal vergeben ändert sich die Nummer nie wieder, auch nicht beim `UPDATE`.
- `invoice_festschreibung()` sperrt ab `status <> 'draft'` die inhaltlichen Felder.
  Offen bleiben `status`, `payment_*`, `paid_at`, `notes` — daran hängt das Kassieren.
  Korrektur einer festgeschriebenen Rechnung = **Storno + Neuausstellung**.

Wer eine Rechnung speichert, setzt also **weder** `invoice_number` **noch**
`rechnung_nr` selbst.

### 7. `patient_consents` blockiert das Löschen von Patient und Inhaber

Seit 2026-08-14. `patient_id -> leads(id)` und `owner_id -> profiles(id)` sind beide
`ON DELETE RESTRICT`, dazu blockt `trg_patient_consents_immutable` jedes `DELETE`
innerhalb von **10 Jahren** ab `consented_at` (§ 630f Abs. 3 BGB) und lässt beim
`UPDATE` nur `revoked_at` / `revoke_reason` durch.

Praktisch heißt das: **sobald ein Patient einmal unterschrieben hat, ist er nicht
mehr löschbar — und der Praxisinhaber auch nicht.** Wer einen Lösch- oder
Offboarding-Flow baut (DSGVO Art. 17, Kontoschließung, Testdaten aufräumen), läuft
sonst in einen nackten FK-Fehler.

Richtig ist **nicht**, das RESTRICT zu lockern — die Aufbewahrungspflicht schlägt
das Löschverlangen. Richtig ist Anonymisierung: personenbezogene Felder in `leads`
leeren, die Einwilligungszeile stehen lassen (sie ist der Nachweis, nicht die
Patientenakte). Und: `patient_consents` ist **nicht** `consent_log` — letzteres
gehört dem Praxisinhaber (B2B, AVV/AGB), andere betroffene Person, andere Frist.

Hintergrund: `konsey/tutanak/2026-08-14-patienten-uebergabe-einwilligung.md`,
`compliance/LEGAL_DECISIONS.md` (2026-08-14).

---

## Mandantentrennung

```
profiles.role      → 'owner' | 'employee'
profiles.owner_id  → Mitarbeiter zeigt auf seinen Inhaber (bei Inhabern NULL)
```

Das Standardmuster jeder Policy:

```sql
auth.uid() = owner_id
OR auth.uid() IN (SELECT id FROM profiles WHERE owner_id = <tabelle>.owner_id)
```

Es gibt drei Schreibweisen derselben Absicht (historisch gewachsen, siehe
`SCHEMA-RLS.sql` §1). Beim Anlegen neuer Policies eine davon übernehmen,
nichts Neues erfinden.

**RLS ist auf allen Tabellen aktiv** außer `spatial_ref_sys` (PostGIS-System, unkritisch).

Bewusst öffentlich lesbar (Buchungsseite): `services`, `working_hours`,
`employee_services`, `custom_days`, sowie `profiles`/`businesses`
nur bei gesetztem `booking_slug` und `auth.uid() IS NULL`.

Bekannte Schwachstellen, dokumentiert statt stillschweigend gepatcht:
- ~~`employee_services` und `time_offs`: jeder eingeloggte Nutzer darf schreiben, mandantenübergreifend.~~ **Geschlossen 02.10.2026** (`0054`, S-07): beide nur noch innerhalb des eigenen Mandanten; `time_offs` ist seitdem auch **nicht mehr öffentlich lesbar**. Details: `db/REGISTER.md`.
- Team-Zugriff je Tabelle: massgeblich ist der jeweilige Eintrag in `db/REGISTER.md`
  (`patient_notes`/`warteliste`: Teamzugriff seit 17.09.2026, Migration `0022`). Ob
  angestellte Therapeuten eine Tabelle sehen sollen, ist eine offene **Produktfrage** —
  nicht nebenbei „korrigieren".
- Weitere bekannte Lücken: `guvenlik/REGISTER.md` (nicht öffentlich) und `db/REGISTER.md`.

---

## Namensfallen

| Sieht aus wie | Ist aber |
|---|---|
| `leads` | Patienten |
| `patients` | nur Termin-Anfragen |
| `heilmittel_katalog` / `heilmittel_catalog` | K = aktiv, c = alt |
| `terapeut_zertifikat` | §302-Signaturzertifikat (türkische Schreibweise) |
| `therapist_certificates` | MT/MLD/KGG-Qualifikationen |
| `fußstatus` | **gedroppt 02.10.2026** (`0056`). Das Panel heisst weiter `fussstatus` und liest `pat_fussbefund` — ein Treffer auf „fussstatus“ ist kein Hinweis auf eine Tabelle |
| `pat_fussbefund` | aktueller Podologie-Fußbefund |
| `referral_drafts.seans_sayisi` / `tedavi_turu` | Sitzungsanzahl / Behandlungsart (türkisch) |

---

## Tote Spalten und Tabellen

Vorhanden, aber ohne Funktion — nicht als Vorlage nehmen, nicht bespielen:

- `profiles.whatsapp_*`, `system_prompt`, `faq`, `message_templates` — WhatsApp-Strang 2026-05-20 eingestellt
- `business_lookup_for_twilio()`, `business_lookup_for_inbound()` — dito, zugehörige Tabellen gedroppt
- `profiles.has_dta_pro`, `dta_pro_subscription_item_id` — Add-on 2026-06-08 abgeschafft, §302 steckt in Professional
- `profiles.sector` erlaubt noch `barber`, `beauty`, `nails`, `tattoo`, `spa`, `gym`, `massage` — Reste der alten KMU-Ausrichtung, im Onboarding nicht mehr wählbar
- `accommodations`, `trip_plans`, `trip_history`, `applications`, `user_credits` — Fremdkörper aus älteren Projekten im selben Supabase-Projekt

Der Supabase **Vault** hat heute genau eine Aufgabe: das temporäre
Onboarding-Passwort (`pending_signups.password_secret_id`, Zugriff nur über
`pending_signup_store/consume/delete`).

---

## Suchfunktionen (die das Frontend aufruft)

**`search_diagnosen(p_q, p_bereich, p_kind, p_limit)`**
Liefert Diagnosegruppen (`kind = 'dg'`) und ICD-Codes (`kind = 'icd'`) in einer
Liste. `in_sector` kommt aus `icd_sector_ranges` und ist die Grundlage des
`strict`-Filters im Picker. Leere Eingabe → nur Diagnosegruppen (das
„Leerklick zeigt Diagnosegruppen"-Verhalten).

**`search_heilmittel(p_q, p_bereich, p_diagnosegruppe, p_datum, p_limit)`**
Liest `heilmittel_katalog`, filtert auf Stichtag und schließt `deprecated`
sowie abgelöste Positionen aus.

Beide sind bewusst LIKE + Trigram-Index, kein `tsvector`.

`icd_sector_ranges` ist für **alle vier** Fachbereiche gefüllt. Der strict-Modus
ist heute nur in der Podologie eingeschaltet — für die anderen Bereiche ist
datenseitig nichts mehr zu tun, es fehlt nur der Schalter im Frontend.

---

## Migrationen

Im Repo liegen unter `supabase/migrations/` nur **10** Dateien; die Datenbank
kennt **195**. Der Rest wurde direkt über MCP oder den SQL-Editor angewendet.
`supabase/migrations/` ist deshalb **keine** verlässliche Quelle für den
Schemastand — diese Dateien hier sind es.

## Lokal vorbereitete Migrationen (16.10.2026, noch nicht SaaS-angewandt)

`0079_ausfall_zahlung_faelligkeit.sql` ergänzt ein bei Ausstellung festgeschriebenes `ausfallrechnungen.faellig_am` und atomare Status-/Journalbuchung. `0080_request_approve_atomic.sql` ergänzt die atomare manuelle Anfragebestätigung. Beide RPCs sind ausschließlich für `service_role` freigegeben. Lokale PostgreSQL-Nachweise und Releasevoraussetzungen stehen im Prüfbericht unter `Claude outputs/2026-10-16-sechs-fixes/`.

Die obigen Live-Snapshots bleiben auf dem ausgewiesenen Stand; sie behaupten keine bereits angewandte Änderung. Vor SaaS-Backend-Release müssen neue Migrationen autorisiert angewandt, PostgREST aktualisiert und beide Strukturdokumente aus der tatsächlichen Datenbank neu erzeugt werden. Aktuelles `/health/ready` allein weist neue RPCs nicht nach. Keine manuelle Änderung historischer Migrationsdateien.

`0081_warteliste_referenzen_abrechnungsrechte.sql` ergänzt die Mandantenprüfung verknüpfter Wartelistendaten und standortbezogene Abrechnungsrechte für Rechnungen und Zahlungszeilen. Änderungen an Gruppenrechten und individuellen Freigaben bleiben dem Inhaber vorbehalten; Stornos werden an die Originalbuchung derselben Rechnung gebunden. Ebenfalls nur lokal vorbereitet: Die SaaS-Snapshots oben bleiben unverändert. Aktive Mitarbeiter benötigen ein ausdrücklich bestätigtes Abrechnungsrecht am Rechnungsstandort; Rechnungen ohne Standortzuordnung bleiben dem Inhaber zugänglich. Anwendung auf SaaS und anschließender Schemaexport sind eigene Releaseschritte.
Die ausführbare Kette liegt in `api-backend/db/migrations/` (`0000_baseline` bis
heute; Regeln: `api-backend/db/migrations/README.md`). Reihenfolge bei jeder
Schemaänderung: **erst Datei, dann Dump, dann live** — wer nur per MCP anwendet,
erreicht die Kundenboxen nie; der Hook `tools/check-onprem.sh` bricht ab, wenn
der Dump ohne neue Kettendatei aktualisiert wird.

`supabase/migrations/` gibt es nicht mehr (archiviert 04.09.2026 nach
`archive/supabase-migrations-vor-baseline/`). Für den Schemastand maßgeblich sind
diese Dateien hier.

## Migrationen 0081/0082 — SaaS-angewandt 17.10.2026

`0081_ausfall_zahlung_faelligkeit.sql` (MCP-Version `20261017202834`) und `0082_request_approve_atomic.sql` (`20261017202847`) ergänzen Fälligkeitssnapshot/atomare Ausfallzahlung und atomare Anfragebestätigung. Beide rein expansiv (`:stable` läuft weiter). Live geprüft: Spalte `ausfallrechnungen.faellig_am` vorhanden, die RPCs `ausfall_status_buchen` und `approve_booking_request_atomic` nur für `service_role` ausführbar (anon/authenticated: nein). Schemaexports `SCHEMA.sql`/`SCHEMA-RLS.sql` am 17.10.2026 gezielt fortgeschrieben (Spalte, 3 Funktionen, ACLs, Zähler 1398 Spalten / 110 Funktionen); kein vollständiger Katalogexport.

## Migrationen 0112–0115 — in der Kette, NICHT SaaS-angewandt (07.11.2026)

`0112_prescriptions_entlassmanagement`, `0113_physio_publikation_v1` (inkl. neuer RPC `abrechnung_physio_abort`), `0114_zaa_import_idempotenz`, `0115_physio_storage_direktzugriff` liegen in `api-backend/db/migrations/` (Melih GO 07.11.2026; Inhalt aus `db/entwuerfe/`, dort nur noch Verweis). Nachweis: vollständige Kette 0000–0115 in Wegwerf-PostgreSQL (postgres:17.11 mit Plattform-Stubs **und** box-nah supabase/postgres + storage-api mit echtem `migrate.js`), danach SQL-Tests. Die Live-Exports oben enthalten diese Objekte **nicht**; nach Live-Anwendung `SCHEMA.sql`/`SCHEMA-RLS.sql` neu erzeugen. Warum je Objekt: `REGISTER.md`; Boxfolgen: `onprem/REGISTER.md` O-243.

### Historie: lokal vorbereitet am 07.11.2026: Entlassmanagement

`db/entwuerfe/0112_prescriptions_entlassmanagement.sql` ergänzt zwei nullable Angaben mit Konsistenzprüfung und erweitert den vorhandenen Festschreibungstrigger. Kein Backfill, keine Live-Anwendung. PostgreSQL-Minimalprobe unter `api-backend/db/tests/0112_prescriptions_entlassmanagement.test.sql`; keine vollständige Ketten-/RLS-Abnahme. Live-Exports bleiben unverändert. Vor Verwendung der neuen Felder müssen Schemaanwendung und Erfassungs-/Ladekette gesondert nachgewiesen werden.

### Historie: Lokaler Entwurf: Physio-Publikation (jetzt Migration 0113)

`db/entwuerfe/2026-11-07-physio-publikation.md` beschreibt den Konsey-geprüften
Datenvertrag für atomare Erstabrechnung, Wiederholung und Dateifreigabe.
`db/entwuerfe/physio-publikation-v1.sql` ist ein nicht aktivierter SQL-Prototyp,
keine Migration. Globale Quelltabellensperren sind ausdrücklich ein Betriebs-
und Skalierungsblocker. Storage-Policy-Aktivierung, DSGVO-Klassifikation,
vollständige Migrations-/Upgradeprüfung und Backendintegration bleiben offen.
Keine Live-Exports aus diesem Entwurf ableiten, keine Bestandsdaten umschreiben.

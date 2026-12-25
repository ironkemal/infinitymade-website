import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  KATEGORIEN,
  TABELLEN,
  AUSNAHMEN,
  LEAD_BEZUEGE,
} from './klassifikation.js';
import {
  KATEGORIE_TABELLEN,
  KATEGORIE_AUSNAHMEN,
  FRIST_KATEGORIEN,
} from './loeschen.js';

test('DSGVO Drift-Test: Alle Tabellen mit Personenbezug in SCHEMA.sql sind klassifiziert', () => {
  const schemaUrl = new URL('../../db/SCHEMA.sql', import.meta.url);
  const schemaText = readFileSync(schemaUrl, 'utf8');

  // Parse alle CREATE TABLE Bloecke
  const tableRegex = /CREATE TABLE\s+(?:public\.)?([a-zA-Z0-9_]+)\s*\(([\s\S]*?)\n\);/g;
  const klassifizierteTabellen = new Set(TABELLEN.map(t => t.table));
  const ausnahmenSet = new Set(AUSNAHMEN);
  const gefundeneTabellen = new Set();

  let match;
  while ((match = tableRegex.exec(schemaText)) !== null) {
    const tableName = match[1];
    const columnsBlock = match[2];
    gefundeneTabellen.add(tableName);

    // Pruefen, ob die Tabelle eine Spalte mit Personenbezug enthaelt
    const hatPersonenSpalte = /\b(owner_id|user_id|employee_id|owner_user_id)\b/.test(columnsBlock);

    if (hatPersonenSpalte) {
      const istErfasst = klassifizierteTabellen.has(tableName) || ausnahmenSet.has(tableName);
      assert.ok(
        istErfasst,
        `Tabelle "${tableName}" enthaelt Personenbezug, fehlt aber in TABELLEN oder AUSNAHMEN: neue Tabelle → dsgvo/klassifikation.js`
      );
    }
  }

  // Jede Tabelle in TABELLEN muss in SCHEMA.sql existieren
  for (const { table } of TABELLEN) {
    assert.ok(
      gefundeneTabellen.has(table),
      `Tabelle "${table}" aus TABELLEN existiert nicht in SCHEMA.sql`
    );
  }

  // Jede Kategorie mit Frist muss in KATEGORIEN existieren
  const fristKategorien = new Set(['behandlung', 'einwilligung', 'beleg', 'grundaufzeichnung', 'geschaeftsbrief']);
  for (const { table, kategorie } of TABELLEN) {
    if (fristKategorien.has(kategorie)) {
      assert.ok(
        KATEGORIEN[kategorie],
        `Kategorie "${kategorie}" von Tabelle "${table}" existiert nicht in KATEGORIEN`
      );
      assert.ok(typeof KATEGORIEN[kategorie].jahre === 'number', `Jahre fuer "${kategorie}" muss Zahl sein`);
      assert.ok(typeof KATEGORIEN[kategorie].grundlage === 'string', `Grundlage fuer "${kategorie}" fehlt`);
    }
  }
});

// ── Wachtest: Umfang der Auskunft für angestellte Personen ───────────────────

const SCHEMA_TEXT = readFileSync(new URL('../../db/SCHEMA.sql', import.meta.url), 'utf8');

/** Von hier aus zählt ein Fremdschlüssel als Patientenbezug, auch über Zwischentabellen. */
const PATIENTEN_TABELLEN = ['leads', 'patients', 'prescriptions', 'bookings', 'podologie_behandlungen'];

/** Zweites Netz neben den Fremdschlüsseln: Spalten, die nur dem Namen nach auf Patienten zeigen. */
const PATIENTENBEZUG = /^(lead_id|patient_id|prescription_id|verordnung_id|behandlung_id|booking_id|session_id|customer_\w+)$/;

/**
 * Nur nach Person gefiltert, weil die Tabelle keine `owner_id` hat. Neue Tabelle hier eintragen
 * heißt: geprüft, dass die Angaben an der Person hängen und nicht an einer Praxis.
 */
const OHNE_OWNER_ID = [
  'ai_audit_log', 'breaks', 'calendar_integrations', 'consent_log', 'employee_business_assignments',
  'employee_scope_overrides', 'employee_services', 'user_preferences',
];

/**
 * Spalten der Tabellen, die ganz in die Auskunft kommen. Eine neue Spalte ginge sonst ungeprüft mit
 * hinaus. Hier eintragen heißt: geprüft, dass sie die Person selbst betrifft und keine Dritten.
 */
const VOLLSTAENDIGE_SPALTEN = /** @type {Record<string, string>} */ ({
  ai_audit_log: `
    audio_seconds completion_tokens created_at deployment dry_run error id latency_ms model prompt_tokens reasoning_tokens
    request_hash status task tenant_id total_tokens user_id`,
  attendance: `
    business_id check_in_at check_in_valid check_out_at created_at date employee_id id note owner_id pause_minuten status
    updated_at`,
  breaks: 'business_id created_at day_of_week end_time id start_time user_id',
  calendar_integrations: 'access_token business_id calendar_id created_at id provider refresh_token updated_at user_id',
  consent_log: 'accepted_at consent_type created_at id ip_address pending_id user_agent user_id version',
  employee_business_assignments: 'business_id created_at employee_id group_id id',
  employee_scope_overrides: 'business_id employee_id has_access id module',
  employee_services: 'business_id employee_id id service_id',
  employee_standort_plan: 'bis business_id created_at datum employee_id gueltig_ab id owner_id updated_at von weekday',
  feedbacks: 'admin_notes business_id created_at description id owner_id priority status title type updated_at user_id',
  mitarbeiter_anstellung: 'austritt_am beschaeftigung created_at employee_id owner_id updated_at urlaub_jahrestage wochenstunden',
  profiles: `
    accepts_bookings activated_at agb_accepted_at airtable_link anrede ausfall_amount_eur ausfall_cutoff_hours ausfall_enabled
    ausfall_hinweis ausfall_mode ausfall_percent avatar_url avv_accepted_at azubi azubi_bis b2b_from_email b2b_gmail_refresh_token
    b2b_sender_name b2b_setup_done bank_name bic billing billing_interval booking_auto_approve booking_auto_approve_types
    booking_request_link_enabled booking_slug buchungskonten business_name city clinic_geocoded_at clinic_lat clinic_lng
    clinic_location company_code country created_at current_period_end datev_einstellungen deletion_consent_at deletion_consent_ip
    deletion_scheduled_at dta_pro_subscription_item_id email faq fax_mail_muster fussbefund_legende gps_checkin_pruefen
    has_dta_pro house_number iban id ik_number invoice_footer_text is_active ist_behandler ist_behandler_geaendert_am
    kassenabrechnung_extern kim_adresse language mail_signatur_einstellungen message_templates onboarding_step owner_first_name
    owner_id owner_last_name phone physio_source_revision plan plan_status plz praxis_datenschutz_url praxis_impressum_url
    praxis_inhaber praxis_logo_url praxis_stempel_path role sector selbstzahler_stufen steuernummer street stripe_customer_id
    stripe_price_id stripe_subscription_id system_prompt tablet_kiosk_pin_set tax_exempt_note telematik_id trial_ends_at
    updated_at urlaub_jahrestage ust_id vertretung_seit whatsapp_access_token_secret_id whatsapp_number whatsapp_phone_number_id
    whatsapp_waba_id working_hours zip zuzahlung_kasse`,
  therapist_certificates: 'certificate created_at id owner_id profile_id',
  user_preferences: 'id preference_key preference_value updated_at user_id',
  vehicles: 'business_id created_at created_by id is_active is_default kennzeichen kind label owner_id updated_at',
  working_hours: 'business_id created_at day_of_week end_time id is_active owner_id start_time user_id',
});

/** Tabellen, für die der Umfang schon vor dem Anlegen feststeht: Filterspalte oder null (nie). */
const VORAB_FESTGELEGT = /** @type {Record<string, string | null>} */ ({
  logo_zulassung: 'profile_id',
  prescription_diagnostik: null,
  prescription_unterbrechungen: null,
  sitzungsnotiz_historie: null,
  prescription_sessions: null,
  verordnung_vermerke: null,
});

/**
 * @param {string} schema
 * @param {string} table
 * @returns {Map<string, string> | null} Spalte -> Rest der Definition
 */
function spaltenAus(schema, table) {
  const block = schema.match(new RegExp(`CREATE TABLE\\s+(?:public\\.)?${table}\\s*\\(([\\s\\S]*?)\\n\\);`));
  if (!block) return null;
  return new Map([...block[1].matchAll(/^\s*([a-z_][a-z0-9_]*)\s+([a-z].*?),?$/gm)].map((m) => [m[1], m[2]]));
}

/**
 * Alle Fremdschlüssel aus dem Schema, ob per ALTER TABLE, als Tabellenregel oder direkt an der Spalte.
 * @param {string} schema
 * @returns {Array<{ table: string, spalte: string, ziel: string }>}
 */
function fremdschluessel(schema) {
  /** @type {Array<{ table: string, spalte: string, ziel: string }>} */
  const fks = [];
  const dazu = (/** @type {string} */ table, /** @type {string} */ namen, /** @type {string} */ ziel) => {
    for (const spalte of namen.split(',')) fks.push({ table, spalte: spalte.trim(), ziel });
  };
  for (const m of schema.matchAll(/ALTER TABLE\s+(?:ONLY\s+)?(?:public\.)?(\w+)\s+ADD CONSTRAINT\s+\w+\s+FOREIGN KEY\s*\(([^)]+)\)\s*REFERENCES\s+(?:public\.)?([\w.]+)/g)) dazu(m[1], m[2], m[3]);
  for (const t of schema.matchAll(/CREATE TABLE\s+(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/g)) {
    for (const m of t[2].matchAll(/FOREIGN KEY\s*\(([^)]+)\)\s*REFERENCES\s+(?:public\.)?([\w.]+)/g)) dazu(t[1], m[1], m[2]);
    for (const m of t[2].matchAll(/^\s*([a-z_][a-z0-9_]*)\s+[a-z][^\n]*?\sREFERENCES\s+(?:public\.)?([\w.]+)/gm)) dazu(t[1], m[1], m[2]);
  }
  return fks;
}

/**
 * Spalten, die direkt oder über Zwischentabellen auf Patienten, Verordnungen, Termine oder
 * Behandlungen zeigen, als "tabelle.spalte".
 * @param {string} schema
 * @returns {Set<string>}
 */
function patientenVerweise(schema) {
  const fks = fremdschluessel(schema);
  const tabellen = new Set(PATIENTEN_TABELLEN);
  for (let vorher = 0; vorher !== tabellen.size;) {
    vorher = tabellen.size;
    for (const f of fks) if (tabellen.has(f.ziel)) tabellen.add(f.table);
  }
  return new Set(fks.filter((f) => tabellen.has(f.ziel)).map((f) => `${f.table}.${f.spalte}`));
}

/**
 * @param {any[]} tabellen
 * @param {string} schema
 * @param {Record<string, string>} [festgehalten]
 * @returns {string[]} Mängel, leer = in Ordnung
 */
function umfangMaengel(tabellen, schema, festgehalten = VOLLSTAENDIGE_SPALTEN) {
  /** @type {string[]} */
  const maengel = [];
  const verweise = patientenVerweise(schema);
  for (const t of tabellen) {
    const u = t.mitarbeiterUmfang;
    if (!t.mitarbeiterFilter) {
      if (u) maengel.push(`${t.table}: mitarbeiterUmfang ohne mitarbeiterFilter`);
      continue;
    }
    const spalten = spaltenAus(schema, t.table);
    if (!spalten) { maengel.push(`${t.table}: fehlt in SCHEMA.sql`); continue; }
    if (!spalten.has(t.mitarbeiterFilter)) maengel.push(`${t.table}: Filterspalte ${t.mitarbeiterFilter} gibt es nicht`);
    if (!u) { maengel.push(`${t.table}: mitarbeiterUmfang fehlt (alles, spalten oder anzahl)`); continue; }

    const hatBezug = (/** @type {string} */ s) => verweise.has(`${t.table}.${s}`) || PATIENTENBEZUG.test(s);
    const bezug = [...spalten.keys()].filter(hatBezug);
    if (u.inhalt === 'alles') {
      if (bezug.length) maengel.push(`${t.table}: "alles" trotz Patientenbezug (${bezug.join(', ')})`);
      const bekannt = new Set((festgehalten[t.table] || '').split(/\s+/).filter(Boolean));
      const neu = [...spalten.keys()].filter((s) => !bekannt.has(s));
      const weg = [...bekannt].filter((s) => !spalten.has(s));
      if (neu.length) maengel.push(`${t.table}: neue Spalte ${neu.join(', ')} prüfen, dann in VOLLSTAENDIGE_SPALTEN eintragen`);
      if (weg.length) maengel.push(`${t.table}: ${weg.join(', ')} gibt es nicht mehr, aus VOLLSTAENDIGE_SPALTEN nehmen`);
    } else if (u.inhalt === 'spalten') {
      if (!u.bezeichnung && !u.hinweis) maengel.push(`${t.table}: bezeichnung oder hinweis fehlt`);
      if (!Array.isArray(u.spalten) || !u.spalten.length) maengel.push(`${t.table}: spalten fehlt`);
      for (const s of u.spalten || []) {
        if (!spalten.has(s)) maengel.push(`${t.table}: Spalte ${s} gibt es nicht`);
        if (hatBezug(s)) maengel.push(`${t.table}: Spalte ${s} hat Patientenbezug`);
      }
    } else if (u.inhalt === 'anzahl') {
      if (!u.bezeichnung) maengel.push(`${t.table}: bezeichnung fehlt`);
      if (!/^(date|timestamp)\b/.test(spalten.get(u.datum) || '')) maengel.push(`${t.table}: datum ${u.datum} ist keine Datumsspalte`);
    } else {
      maengel.push(`${t.table}: unbekannter inhalt ${u.inhalt}`);
    }

    // Der Praxisfilter folgt aus dem Schema, nicht aus dem Gedächtnis.
    const owner = spalten.get('owner_id');
    const soll = owner === undefined ? 'nur_person' : /NOT NULL/.test(owner) ? 'pflicht' : 'oder_leer';
    if (u.praxis !== soll) maengel.push(`${t.table}: praxis muss "${soll}" sein, ist "${u.praxis}"`);
    if (soll === 'nur_person' && !OHNE_OWNER_ID.includes(t.table)) maengel.push(`${t.table}: ohne owner_id, in OHNE_OWNER_ID eintragen`);
  }
  for (const [table, filter] of Object.entries(VORAB_FESTGELEGT)) {
    if (!spaltenAus(schema, table)) continue; // Tabelle gibt es noch nicht
    const ist = tabellen.find((t) => t.table === table)?.mitarbeiterFilter ?? null;
    if (ist !== filter) maengel.push(`${table}: mitarbeiterFilter muss ${filter ?? 'fehlen'}, ist ${ist ?? 'keiner'}`);
  }
  return maengel;
}

test('Wachtest Mitarbeiter-Umfang: jede Tabelle mit mitarbeiterFilter sagt ausdrücklich, was sie herausgibt', () => {
  assert.deepEqual(umfangMaengel(TABELLEN, SCHEMA_TEXT), []);
  assert.equal(TABELLEN.filter((t) => t.mitarbeiterFilter).length, 26, 'Neue Tabelle? Umfang bewusst festlegen, dann Zahl anpassen');
  // Festgehalten ist nur, was auch ganz hinausgeht.
  assert.deepEqual(Object.keys(VOLLSTAENDIGE_SPALTEN).sort(),
    TABELLEN.filter((t) => t.mitarbeiterUmfang?.inhalt === 'alles').map((t) => t.table).sort());
});

test('Wachtest Mitarbeiter-Umfang: liest jeden Fremdschlüssel aus SCHEMA.sql', () => {
  // Ändert sich die Schreibweise im Dump, fiele die Ableitung sonst still aus.
  const gelesen = new Set(fremdschluessel(SCHEMA_TEXT).map((f) => `${f.table}.${f.spalte}`));
  const soll = [...SCHEMA_TEXT.matchAll(/ADD CONSTRAINT\s+\w+\s+FOREIGN KEY/g)].length;
  assert.equal([...SCHEMA_TEXT.matchAll(/FOREIGN KEY\s*\(/g)].length, soll);
  assert.ok(soll > 250 && gelesen.size >= 250, `${gelesen.size} von ${soll}`);
  const verweise = patientenVerweise(SCHEMA_TEXT);
  for (const v of ['messreihen.befund_id', 'warteliste.matched_booking_id', 'zuzahlung_guthaben.quelle_prescription_id', 'physio_befunde.lead_id', 'bookings.group_parent_id']) {
    assert.ok(verweise.has(v), v);
  }
  for (const v of ['fahrten.vehicle_id', 'time_offs.gemeldet_von', 'profiles.owner_id']) assert.ok(!verweise.has(v), v);
});

test('Wachtest Mitarbeiter-Umfang: die festgelegte Einteilung', () => {
  const nach = (/** @type {string} */ inhalt) => TABELLEN.filter((t) => t.mitarbeiterUmfang?.inhalt === inhalt);
  assert.deepEqual(nach('anzahl').map((t) => t.table).sort(), [
    'behandlungsnotizen', 'booking_requests', 'physio_befunde', 'podologie_behandlungen', 'podologie_empfangsnachweise', 'praxis_aufgaben', 'therapieberichte',
  ]);
  assert.deepEqual(Object.fromEntries(nach('spalten').map((t) => [t.table, t.mitarbeiterUmfang?.spalten])), {
    bookings: ['start_time', 'end_time', 'status'],
    time_offs: ['id', 'employee_id', 'start_date', 'end_date', 'reason', 'created_at', 'business_id', 'type', 'owner_id', 'note', 'approved_at', 'gemeldet_am'],
    fahrten: ['fahrt_started_at', 'fahrt_arrived_at', 'fahrt_ended_at', 'start_km', 'end_km', 'distance_km', 'vehicle_id', 'kennzeichen_snapshot', 'kind_snapshot'],
  });
  // Abwesenheiten: alles ausser den Kennungen anderer Personen. Eine neue Spalte braucht eine Entscheidung.
  const abwesenheit = TABELLEN.find((t) => t.table === 'time_offs')?.mitarbeiterUmfang?.spalten || [];
  assert.deepEqual([...abwesenheit, 'approved_by', 'gemeldet_von'].sort(), [...(spaltenAus(SCHEMA_TEXT, 'time_offs') || new Map()).keys()].sort());
  assert.deepEqual(TABELLEN.filter((t) => t.mitarbeiterUmfang?.praxis === 'nur_person').map((t) => t.table).sort(), OHNE_OWNER_ID);
});

test('Wachtest Mitarbeiter-Umfang: schlägt bei jeder vergessenen oder falschen Angabe an', () => {
  const schema = `CREATE TABLE logo_zulassung (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    profile_id uuid NOT NULL,
    umfang text NOT NULL
);
CREATE TABLE sitzungsnotiz_historie (
    id uuid NOT NULL,
    owner_id uuid NOT NULL,
    notiz_von uuid,
    prescription_id uuid
);`;
  const historie = { table: 'sitzungsnotiz_historie' };
  const gut = { table: 'logo_zulassung', mitarbeiterFilter: 'profile_id', mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' } };
  const fest = { logo_zulassung: 'id owner_id profile_id umfang', sitzungsnotiz_historie: 'id owner_id notiz_von prescription_id' };
  assert.deepEqual(umfangMaengel([gut, historie], schema, fest), []);
  assert.match(umfangMaengel([gut, historie], schema, {}).join('\n'), /logo_zulassung: neue Spalte id, owner_id, profile_id, umfang prüfen/);

  /** @type {Array<[any[], RegExp]>} */
  const faelle = [
    [[historie], /logo_zulassung: mitarbeiterFilter muss profile_id/],
    [[{ ...gut, mitarbeiterFilter: undefined, mitarbeiterUmfang: undefined }, historie], /logo_zulassung: mitarbeiterFilter muss profile_id/],
    [[{ ...gut, mitarbeiterUmfang: undefined }, historie], /logo_zulassung: mitarbeiterUmfang fehlt/],
    [[{ ...gut, mitarbeiterUmfang: { inhalt: 'viel', praxis: 'pflicht' } }, historie], /unbekannter inhalt viel/],
    [[{ ...gut, mitarbeiterUmfang: { inhalt: 'alles', praxis: 'nur_person' } }, historie], /praxis muss "pflicht" sein/],
    [[{ ...gut, mitarbeiterUmfang: { inhalt: 'alles' } }, historie], /praxis muss "pflicht" sein/],
    [[{ ...gut, mitarbeiterUmfang: { inhalt: 'anzahl', datum: 'umfang', bezeichnung: 'x', praxis: 'pflicht' } }, historie], /keine Datumsspalte/],
    [[gut, { ...historie, mitarbeiterFilter: 'notiz_von', mitarbeiterUmfang: { inhalt: 'alles', praxis: 'pflicht' } }], /"alles" trotz Patientenbezug \(prescription_id\)/],
    [[gut, { ...historie, mitarbeiterFilter: 'notiz_von', mitarbeiterUmfang: { inhalt: 'spalten', spalten: ['id'], bezeichnung: 'x', praxis: 'pflicht' } }], /sitzungsnotiz_historie: mitarbeiterFilter muss fehlen/],
    [[gut, { ...historie, mitarbeiterFilter: 'notiz_von', mitarbeiterUmfang: { inhalt: 'spalten', spalten: ['prescription_id'], bezeichnung: 'x', praxis: 'pflicht' } }], /Spalte prescription_id hat Patientenbezug/],
  ];
  for (const [tabellen, muster] of faelle) assert.match(umfangMaengel(tabellen, schema, fest).join('\n'), muster);

  const vermerke = `CREATE TABLE verordnung_vermerke (\n    owner_id uuid NOT NULL,\n    erfasst_von uuid\n);`;
  assert.deepEqual(umfangMaengel([], vermerke), []);
  assert.match(umfangMaengel([{ table: 'verordnung_vermerke', mitarbeiterFilter: 'erfasst_von' }], vermerke).join('\n'), /verordnung_vermerke: mitarbeiterFilter muss fehlen/);
});

test('Wachtest Mitarbeiter-Umfang: erkennt Patientenbezug am Fremdschlüssel, egal wie die Spalte heißt', () => {
  const grund = `CREATE TABLE leads (\n    id uuid NOT NULL\n);
CREATE TABLE vehicles (\n    id uuid NOT NULL\n);
CREATE TABLE physio_befunde (\n    id uuid NOT NULL,\n    lead_id uuid NOT NULL\n);
ALTER TABLE ONLY public.physio_befunde
  ADD CONSTRAINT physio_befunde_lead_id_fkey FOREIGN KEY (lead_id) REFERENCES leads(id) ON DELETE RESTRICT;
`;
  const neu = (/** @type {any} */ umfang) => [{ table: 'beispiel', mitarbeiterFilter: 'user_id', mitarbeiterUmfang: { praxis: 'pflicht', ...umfang } }];
  const fest = { beispiel: 'owner_id user_id befund_id fahrzeug_id' };
  const kopf = 'CREATE TABLE beispiel (\n    owner_id uuid NOT NULL,\n    user_id uuid NOT NULL,\n    fahrzeug_id uuid REFERENCES public.vehicles(id),\n    befund_id uuid';
  // Drei Schreibweisen desselben Verweises, jede über die Zwischentabelle physio_befunde.
  for (const [art, sql] of Object.entries({
    'ALTER TABLE': `${kopf}\n);\nALTER TABLE ONLY public.beispiel\n  ADD CONSTRAINT x FOREIGN KEY (befund_id) REFERENCES physio_befunde(id);\n`,
    Tabellenregel: `${kopf},\n    CONSTRAINT x FOREIGN KEY (befund_id) REFERENCES public.physio_befunde(id)\n);\n`,
    Spalte: `${kopf} REFERENCES public.physio_befunde(id)\n);\n`,
  })) {
    assert.deepEqual(umfangMaengel(neu({ inhalt: 'alles' }), grund + sql, fest), ['beispiel: "alles" trotz Patientenbezug (befund_id)'], art);
    assert.deepEqual(umfangMaengel(neu({ inhalt: 'spalten', spalten: ['fahrzeug_id', 'befund_id'], bezeichnung: 'x' }), grund + sql, fest), ['beispiel: Spalte befund_id hat Patientenbezug'], art);
  }
  // Ohne Fremdschlüssel greift das Namensmuster.
  const ohne = kopf.replace('befund_id', 'lead_id');
  assert.match(umfangMaengel(neu({ inhalt: 'alles' }), `${grund}${ohne}\n);`, fest).join('\n'), /Patientenbezug \(lead_id\)/);
});

test('Wachtest Mitarbeiter-Umfang: eine neue Spalte in einer vollständigen Tabelle fällt auf', () => {
  const erweitert = SCHEMA_TEXT.replace(/(CREATE TABLE\s+(?:public\.)?attendance\s*\()/, '$1\n    begleitperson text,');
  assert.notEqual(erweitert, SCHEMA_TEXT);
  assert.deepEqual(umfangMaengel(TABELLEN, erweitert), ['attendance: neue Spalte begleitperson prüfen, dann in VOLLSTAENDIGE_SPALTEN eintragen']);
});

test('DSGVO Drift-Test: LEAD_BEZUEGE deckt alle Fremdschluessel auf leads in SCHEMA.sql ab', () => {
  const schemaUrl = new URL('../../db/SCHEMA.sql', import.meta.url);
  const schemaText = readFileSync(schemaUrl, 'utf8');

  // Teile SCHEMA.sql in Abschnitte je CREATE TABLE
  const sections = schemaText.split(/CREATE TABLE\s+(?:public\.)?/);
  const schemaFks = [];

  for (let i = 1; i < sections.length; i++) {
    const section = sections[i];
    const tableMatch = section.match(/^([a-zA-Z0-9_]+)/);
    if (!tableMatch) continue;
    const tableName = tableMatch[1];

    // Nur bis zum naechsten Block oder Ende
    const bodyAndComments = section.split(/\n-- =+/)[0];

    // Suche nach Referenzen auf leads(id)
    // z. B. "FK patient_id -> leads(id)", "lead_id -> leads(id)", "patient_id uuid REFERENCES public.leads(id)"
    const fkMatches = bodyAndComments.matchAll(/(?:FK\s+)?([a-zA-Z0-9_]+)\s*->\s*leads(?:\(id\))?|([a-zA-Z0-9_]+)\s+uuid\s+REFERENCES\s+(?:public\.)?leads/gi);
    for (const fm of fkMatches) {
      const colName = fm[1] || fm[2];
      if (colName && colName !== 'id') {
        schemaFks.push([tableName, colName]);
      }
    }
  }

  assert.ok(schemaFks.length > 0, 'Mindestens ein FK auf leads sollte in SCHEMA.sql existieren');

  for (const [table, col] of schemaFks) {
    const vorhanden = LEAD_BEZUEGE.some(([t, c]) => t === table && c === col);
    assert.ok(
      vorhanden,
      `LEAD_BEZUEGE deckt Fremdschluessel ${table}.${col} auf leads nicht ab`
    );
  }
});

test('Export blendet Zugangsgeheimnisse aus (guvenlik S-42)', async () => {
  const { geheimnisseAusblenden } = await import('./export.js');
  const r = geheimnisseAusblenden({ id: 1, refresh_token: 'x', access_token: 'y', b2b_gmail_refresh_token: 'z', smtp_passwort: '\\x00ff', oauth_refresh_token: 'synthetisch', provider: 'google', token_expires_at: '2026', leer_token: null });
  assert.equal(r.provider, 'google');
  assert.equal(r.token_expires_at, '2026');
  assert.equal(r.leer_token, null);
  for (const k of ['refresh_token', 'access_token', 'b2b_gmail_refresh_token', 'smtp_passwort', 'oauth_refresh_token']) assert.match(r[k], /nicht exportiert/);
});

test('Löschen-Drift: jede Fristkategorie-Tabelle steht in KATEGORIE_TABELLEN oder ist begründet ausgenommen', () => {
  // guvenlik S-61, CLAUDE_SYNC_AUDIT_REPORT §1.3
  for (const t of TABELLEN) {
    if (FRIST_KATEGORIEN.includes(t.kategorie)) {
      const inKategorieTabellen = Array.isArray(/** @type {Record<string, string[]>} */ (KATEGORIE_TABELLEN)[t.kategorie]) && /** @type {Record<string, string[]>} */ (KATEGORIE_TABELLEN)[t.kategorie].includes(t.table);
      const inAusnahmen = t.table in KATEGORIE_AUSNAHMEN;
      assert.ok(
        inKategorieTabellen || inAusnahmen,
        `Tabelle "${t.table}" (Kategorie: ${t.kategorie}) fehlt: in loeschen.js KATEGORIE_TABELLEN eintragen oder in KATEGORIE_AUSNAHMEN begründen`
      );
    }
  }

  // Und umgekehrt: jede Tabelle in KATEGORIE_TABELLEN[kat] ist in TABELLEN mit derselben kategorie klassifiziert
  const tabellenKategorieMap = new Map(TABELLEN.map(t => [t.table, t.kategorie]));
  for (const [kat, tabellenListe] of Object.entries(KATEGORIE_TABELLEN)) {
    for (const table of tabellenListe) {
      assert.ok(
        tabellenKategorieMap.has(table),
        `Tabelle "${table}" aus KATEGORIE_TABELLEN[${kat}] existiert nicht in TABELLEN: in klassifikation.js eintragen`
      );
      assert.equal(
        tabellenKategorieMap.get(table),
        kat,
        `Tabelle "${table}" ist in KATEGORIE_TABELLEN unter "${kat}", in TABELLEN jedoch unter "${tabellenKategorieMap.get(table)}"`
      );
    }
  }
});

test('Löschen-Drift: jede Tabelle der Kategorie „loeschen" wird in loeschen.js gelöscht (guvenlik S-103)', () => {
  const quelle = readFileSync(new URL('./loeschen.js', import.meta.url), 'utf8');
  // Fallen mit ihrem Termin per CASCADE; die der bleibenden Termine bleiben (Schritt 4b).
  const ausnahmen = ['booking_leistungen'];
  const fehlt = TABELLEN.filter((t) => t.kategorie === 'loeschen' && !ausnahmen.includes(t.table)
    && !quelle.includes(`'${t.table}'`)).map((t) => t.table);
  assert.deepEqual(fehlt, [], 'neue Tabelle → in dsgvo/loeschen.js löschen');
});

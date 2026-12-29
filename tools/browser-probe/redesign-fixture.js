/** Synthetischer Supabase-Ersatz für die Redesign-Werkzeuge (redesign/AUFTRAG.md, T4/T5).
 *
 * Wird nie von Produktcode importiert. `tools/redesign-harness.mjs` tauscht
 * `/vendor/supabase-js.js` an der Netzwerkgrenze gegen diese Datei aus. Damit
 * laufen Screenshots und Smoke-Tests ohne Login, ohne Zugangsdaten und ohne
 * echte Datenbank — und sind reproduzierbar, weil die Daten feststehen.
 *
 * Anders als die strengen Fixtures einzelner Proben ist dieser Ersatz
 * NACHSICHTIG: unbekannte Tabellen liefern eine leere Liste, unbekannte RPCs
 * `null`. Schreibzugriffe liefern einen Fehler (nie eine Ausnahme), damit ein
 * Smoke-Klick die Seite nicht abstürzen lässt. Alles wird in
 * `window.__rsFixture` protokolliert und vom Harness ausgewertet.
 *
 * Szenarien (window.__rsSzenario): 'voll' = gefüllte Praxis, 'leer' = neue Praxis,
 * 'gross' = große Praxis (viele Patienten, Termine, Verordnungen: Umbruch, Überlauf, Tempo),
 * 'fehler' = jede Leseabfrage scheitert (Fehlerzustände), 'langsam' = wie voll, jede Abfrage
 * antwortet erst nach 2,5 s (Ladezustände). 'voll' und 'leer' bleiben unverändert, weil die
 * Alt-Referenzbilder darauf beruhen.
 * Rolle (window.__rsRolle): 'owner' (Standard) oder 'employee'.
 * Alle Daten sind erfunden. Kein Patientendatensatz, kein Schlüssel.
 */
const TAG = window.__rsDay || '2026-10-23';
const SZENARIO = window.__rsSzenario || 'voll';
const ROLLE = window.__rsRolle || 'owner';

const OWNER = '10000000-0000-4000-8000-000000000001';
const MITARB = '10000000-0000-4000-8000-000000000002';
const BIZ = '10000000-0000-4000-8000-000000000003';
// V9.04 (16.11.2026): echte UUID (8 Zeichen im ersten Block), sonst verwerfen strenge Lader (Handlungsbedarf, Dokumentsuche) jede Zeile.
const uid = (gruppe, n) => `${gruppe}0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const log = window.__rsFixture = { reads: [], writes: [], rpc: [], storage: [], functions: [], unbekannt: [], tag: TAG };
const clone = (v) => (v === undefined ? undefined : structuredClone(v));
// Berliner Versatz des jeweiligen Tages (Sommerzeit endet So 25.10.2026): mit festem +02:00
// stünden Termine nach der Umstellung eine Stunde zu früh (--uhr 2026-10-26…).
const berlinVersatz = (tag) => {
  const teil = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'shortOffset' })
    .formatToParts(new Date(`${tag}T12:00:00Z`)).find((p) => p.type === 'timeZoneName')?.value || 'GMT+2';
  const m = teil.match(/GMT([+-]\d+)/);
  const h = m ? Number(m[1]) : 2;
  return `${h < 0 ? '-' : '+'}${String(Math.abs(h)).padStart(2, '0')}:00`;
};
const zeit = (tag, hm) => new Date(`${tag}T${hm}:00${berlinVersatz(tag)}`).toISOString();
const plusTage = (n) => {
  const d = new Date(TAG + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const ichId = ROLLE === 'employee' ? MITARB : OWNER;
const user = { id: ichId, email: ROLLE === 'employee' ? 'mitarbeiterin@example.invalid' : 'inhaberin@example.invalid',
  user_metadata: { full_name: ROLLE === 'employee' ? 'Mia Mitarbeiterin' : 'Ines Inhaberin' } };
const session = { user, access_token: 'synthetisch-nur-redesign', token_type: 'bearer', expires_at: 4102444800 }; // secret-scan: ignore — erfundener Platzhalter, kein Token

const ownerProfil = {
  id: OWNER, owner_id: null, role: 'owner', sector: 'podologie', plan: 'professional', plan_status: 'active',
  is_active: true, business_name: 'Podologie Musterpraxis', company_code: 'TEST23', booking_slug: 'musterpraxis',
  email: 'inhaberin@example.invalid', full_name: 'Ines Inhaberin', owner_first_name: 'Ines', owner_last_name: 'Inhaberin',
  first_name: 'Ines', last_name: 'Inhaberin', created_at: '2026-01-05T09:00:00Z', ik_nummer: '999999999',
  street: 'Musterweg 1', postal_code: '00000', city: 'Musterstadt', language: 'de', onboarding_completed: true,
  trial_ends_at: '2099-01-01T00:00:00Z', betriebsart: 'test', avatar_url: null,
};
const mitarbProfil = {
  ...ownerProfil, id: MITARB, owner_id: OWNER, role: 'employee', email: 'mitarbeiterin@example.invalid',
  full_name: 'Mia Mitarbeiterin', first_name: 'Mia', last_name: 'Mitarbeiterin', business_id: BIZ, business_name: null,
};

const PATIENTEN = [
  ['Erika', 'Musterfrau', 'AOK Synthetisch', '1951-03-14'], ['Hans', 'Beispiel', 'TK Synthetisch', '1948-11-02'],
  ['Petra', 'Probe', 'DAK Synthetisch', '1960-07-21'], ['Karl', 'Testmann', 'BARMER Synthetisch', '1939-01-30'],
  ['Maria', 'Muster', 'AOK Synthetisch', '1957-05-09'], ['Jonas', 'Beispielmann', 'privat', '1972-09-17'],
  ['Greta', 'Fiktiv', 'IKK Synthetisch', '1944-12-24'], ['Otto', 'Platzhalter', 'TK Synthetisch', '1955-06-06'],
];
const leads = PATIENTEN.map(([vn, nn, kk, geb], i) => ({
  id: uid('2', i + 1), user_id: OWNER, owner_id: OWNER, business_id: null, first_name: vn, last_name: nn,
  name: `${vn} ${nn}`, title: `${vn} ${nn}`, phone: '+49 000 00000' + i, email: `patient${i + 1}@example.invalid`,
  geburtsdatum: geb, birth_date: geb, krankenkasse: kk, insurance_type: kk === 'privat' ? 'privat' : 'gkv',
  // Erfunden, aber mit gültiger Prüfziffer (module/kvnr.js) — sonst meldet jede Verordnung „Bitte prüfen“ (21.12.2026).
  versichertennummer: ['M123456785', 'T234567893', 'P345678906', 'B456789019', 'K567890129', 'F678901231', 'W789012347', 'N890123451'][i], krankenkasse_ik: '99999999' + i, kostentraeger_ik: '99999999' + i,
  patientennummer: 'P-' + String(1001 + i), status: i % 3 ? 'booked' : 'new', source: 'manuell', // V9.04: leads_status_check is_active: true,
  street: 'Musterweg ' + (i + 2), postal_code: '00000', city: 'Musterstadt', created_at: '2026-0' + (1 + (i % 8)) + '-10T09:00:00Z',
  notes: null, tags: [],
}));

const LEISTUNGEN = [
  ['78010', 'Podologische Komplexbehandlung', 45, 46.5, '#4F4136'], ['78020', 'Hornhautabtragung', 30, 30.2, '#A48565'],
  ['78030', 'Nagelbearbeitung', 25, 28.4, '#5B7A8C'], ['PRIV1', 'Medizinische Fußpflege (privat)', 45, 42, '#7A8F6B'],
];
const services = LEISTUNGEN.map(([code, titel, dauer, preis, farbe], i) => ({
  id: uid('3', i + 1), user_id: OWNER, owner_id: OWNER, business_id: null, title: titel, name: titel, code,
  gkv_position_nr: code.startsWith('7') ? code : null, duration_minutes: dauer, duration: dauer, price: preis,
  color: farbe, is_active: true, sort_order: i, category: code.startsWith('7') ? 'GKV' : 'Privat',
}));

const TERMINE = [ // [patient, leistung, start, ende, status, mitarbeiter?]
  [0, 0, '08:00', '08:45', 'completed'], [1, 1, '09:00', '09:30', 'completed'], [2, 2, '09:45', '10:10', 'confirmed'],
  [3, 0, '10:30', '11:15', 'confirmed'], [4, 3, '13:00', '13:45', 'confirmed'], [5, 1, '14:00', '14:30', 'cancelled'],
  [6, 0, '15:00', '15:45', 'confirmed'], [7, 2, '11:00', '11:25', 'confirmed', MITARB], [1, 0, '13:30', '14:15', 'confirmed', MITARB],
  [0, 1, '11:00', '11:25', 'cancelled', MITARB], // Platz ist schon neu vergeben (Zeile darüber)
];
const bookingRow = ([p, s, von, bis, status, mitarb], i, tag = TAG) => ({
  // V9.04: user_id = Behandlerin wie in der DB (no_overlapping_bookings gilt je user_id); vorher lagen Mitarbeiterinnen-Termine in der Inhaberspalte und überdeckten sich.
  id: uid('4', i + 1 + (tag === TAG ? 0 : 100)), user_id: mitarb || OWNER, owner_id: OWNER, business_id: null,
  employee_id: mitarb || OWNER, staff_id: mitarb || OWNER, lead_id: leads[p].id, service_id: services[s].id,
  services: clone(services[s]), leads: clone(leads[p]), customer_name: leads[p].name, customer_phone: leads[p].phone,
  customer_email: leads[p].email, start_time: zeit(tag, von), end_time: zeit(tag, bis), status,
  verordnung_id: null, prescription_id: null, hausbesuch: false, notes: null, created_at: plusTage(-7) + 'T08:00:00Z',
  color: services[s].color, source: 'manual',
});
const bookings = [
  ...TERMINE.map((t, i) => bookingRow(t, i)),
  ...TERMINE.slice(0, 5).map((t, i) => bookingRow(t, i, plusTage(1))),
  ...TERMINE.slice(2, 6).map((t, i) => bookingRow(t, i + 20, plusTage(-3))),
];

// V9.04: Status/Abrechnungsstatus/Formfelder nur mit Werten, die db/SCHEMA.sql (prescriptions_*_check) zulässt.
const VO = [ // [patient, gueltig_bis-Offset, einheiten gesamt, erledigt, status]
  [0, -2, 6, 5, 'in_therapy'], [1, 4, 6, 3, 'in_therapy'], [2, 6, 3, 1, 'in_therapy'],
  [3, 21, 6, 0, 'confirmed'], [4, 40, 6, 6, 'completed'], [6, 12, 4, 2, 'in_therapy'],
];
const prescriptions = VO.map(([p, off, ges, erl, status], i) => ({
  id: uid('5', i + 1), owner_id: OWNER, user_id: OWNER, patient_id: leads[p].id, lead_id: leads[p].id,
  patient_name: leads[p].name, therapie_bereich: 'podo', status, abrechnung_status: status === 'completed' ? 'bereit' : null,
  // Seiten-Feinschliff 06.12.2026: Nummer wie in der DB (Trigger vergibt sie mit lead_id), sonst zeigte jede Zeile „ohne Akte“.
  verordnungsnummer: i + 1,
  rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: false,
  rezeptart: 'kassen', ausstellungsdatum: plusTage(off - 60), gueltig_bis: plusTage(off), behandlungsbeginn: erl ? plusTage(off - 55) : null,
  heilmittel: 'Podologische Komplexbehandlung', heilmittel_position: '78010', heilmittel_items: [],
  anzahl_einheiten: ges, behandlungseinheiten: ges, einheiten_erledigt: erl, sessions_done: erl, frequenz: '1x alle 4 Wochen',
  diagnosegruppe: 'DF', icd10: 'E11.74', leitsymptomatik: 'a', hausbesuch: false, is_dringend: false,
  zuzahlung_befreit: false, krankenkasse: leads[p].krankenkasse, krankenkasse_ik: leads[p].krankenkasse_ik,
  kostentraeger_ik: leads[p].kostentraeger_ik, doctor_name: 'Dr. med. Erfunden',
  // Nur die erste Verordnung bleibt lückenhaft (Prüfbefund), die übrigen zeigen die anderen Lagen.
  doctor_lanr: i ? '999901701' : null, doctor_bsnr: i ? '999901700' : null, aerzte: i ? { arzt_name: 'Dr. med. Erfunden', lanr: '999901701', bsnr: '999901700' } : null,
  versichertennummer: leads[p].versichertennummer, created_at: plusTage(off - 58) + 'T09:00:00Z',
  leads: clone(leads[p]), podologie_behandlungen: [], prescription_sessions: [],
}));

// Künftige Termine an einer Verordnung (21.12.2026): Greta ganz geplant, Hans nur zum Teil.
bookings.push(...[[5, 6, 5], [5, 6, 33], [1, 1, 12]].map(([vo, p, tag], i) => ({
  ...bookingRow([p, 0, '09:20', '10:05', 'confirmed'], 60 + i, plusTage(tag)), verordnung_id: prescriptions[vo].id,
})));

// Seiten-Feinschliff 06.12.2026: dokumentierte Einheiten je Verordnung (sonst stand überall „0 / n“).
const podologie_behandlungen = VO.flatMap(([, off, , erl], i) => Array.from({ length: erl }, (_, k) => ({
  id: uid('8', (i + 1) * 10 + k), owner_id: OWNER, user_id: OWNER, verordnung_id: prescriptions[i].id,
  behandlungsdatum: plusTage(off - 50 + k * 7), hpnr_codes: ['78010'], storniert_am: null,
})));

// Seiten-Feinschliff 06.12.2026: alle Zustände, die die Liste unterscheidet (bezahlt mit paid_at im Monat,
// offen, teilweise bezahlt, Entwurf, storniert) — nur Werte aus invoices_*_check; kein due_date (gibt es nicht).
const RE = [ // [betrag, status, payment_status, tageZurueck, typ]
  [42, 'paid', 'paid', 10, 'privat'], [84, 'sent', 'pending', 20, 'privat'], [28.4, 'sent', 'pending', 30, 'privat'],
  [126, 'sent', 'partial', 40, 'privat'], [65, 'draft', 'pending', 2, 'privat'], [42, 'cancelled', 'pending', 50, 'privat'],
];
const invoices = RE.map(([betrag, status, zahl, tage, typ], i) => ({
  id: uid('6', i + 1), owner_id: OWNER, user_id: OWNER, lead_id: leads[(i + 2) % leads.length].id, patient_name: leads[(i + 2) % leads.length].name,
  invoice_number: status === 'draft' ? null : 'RE-2026-' + String(101 + i), rechnungsnummer: 'RE-2026-' + String(101 + i),
  // V9.04: invoices_status_check (draft|sent|paid|cancelled) + payment_status; Beträge in total_patient/brutto_gesamt wie die App sie liest.
  total: betrag, amount: betrag, total_patient: betrag, brutto_gesamt: betrag, invoice_type: typ,
  status, payment_status: zahl, paid_at: zahl === 'paid' ? plusTage(-3) + 'T09:00:00Z' : null,
  issued_at: plusTage(-tage), invoice_date: plusTage(-tage), created_at: plusTage(-tage) + 'T10:00:00Z',
}));

const workingHours = Array.from({ length: 7 }, (_, d) => ({
  id: uid('7', d + 1), user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null, day_of_week: d,
  start_time: '08:00:00', end_time: d === 5 ? '13:00:00' : '17:00:00', is_active: d >= 1 && d <= 5, is_open: d >= 1 && d <= 5,
}));

// Spalten und Werte nach db/SCHEMA.sql `warteliste` (22.12.2026); Leistung und Patient wie im Join der Listenabfrage.
const warteliste = [ // [patient, leistung, Tage, von, bis, Priorität, wartet seit n Tagen, sonst]
  [5, 0, ['Mo', 'Mi'], '08:00', '12:00', 3, 36, { notes: 'Bitte vormittags anrufen.' }],
  [2, 1, [], '08:00', '18:00', 2, 9, { behandler_id: MITARB, dauer_min: 40 }],
  [7, 2, ['Di'], '14:00', '18:00', 1, 80, { gueltig_bis: plusTage(-5) }],
  [6, null, [], null, null, 1, 1, {}],
  [1, 0, ['Fr'], '08:00', '12:00', 1, 60, { status: 'matched', notified_at: plusTage(-1) + 'T09:30:00Z' }],
].map(([p, s, tage, von, bis, prio, seit, sonst], i) => ({
  id: uid('9', 20 + i), owner_id: OWNER, lead_id: leads[p].id, service_id: s === null ? null : services[s].id,
  preferred_days: tage, preferred_time_from: von && von + ':00', preferred_time_to: bis && bis + ':00', priority: prio,
  notes: null, status: 'waiting', matched_booking_id: null, notified_at: null, created_at: plusTage(-seit) + 'T09:00:00Z',
  business_id: null, behandler_id: null, dauer_min: null, gueltig_bis: null, prescription_id: null,
  leads: clone(leads[p]), services: s === null ? null : clone(services[s]), businesses: null, ...sonst,
}));

// 22.12.2026: erfundene Notizen, eine Zeile je Patient (patient_notes_owner_id_lead_id_key).
const patient_notes = [[0, 'Verträgt Druck am Vorfuß schlecht.'], [6, 'Neue Einlagen, Kontrolle in vier Wochen.']].map(([p, text], i) => ({
  id: uid('9', 40 + i), owner_id: OWNER, lead_id: leads[p].id, doctor_notes: null, therapist_notes: text, ai_summary: null,
  created_at: plusTage(-20) + 'T09:00:00Z', updated_at: plusTage(-3) + 'T09:00:00Z', leads: clone(leads[p]),
}));

const voll = {
  profiles: [ownerProfil, mitarbProfil], businesses: [{ id: BIZ, owner_id: OWNER, name: 'Podologie Musterpraxis', business_name: 'Podologie Musterpraxis', is_default: true, is_active: true }],
  leads, services, bookings, prescriptions, podologie_behandlungen, invoices, working_hours: workingHours,
  employee_business_assignments: [{ id: uid('8', 1), employee_id: MITARB, business_id: BIZ, owner_id: OWNER, is_active: true }],
  aerzte: [{ id: uid('9', 1), owner_id: OWNER, name: 'Dr. med. Erfunden', lanr: '999999900', bsnr: '999999900', fachgebiet: 'Allgemeinmedizin' }],
  terapeut_zertifikat: [{ id: uid('9', 3), owner_id: OWNER, ik_nummer: '999999999', valid_until: '2099-12-31', gueltig_bis: '2099-12-31' }],
  warteliste, patient_notes,
};
const leer = {
  profiles: [ownerProfil, mitarbProfil], businesses: voll.businesses, working_hours: workingHours,
  employee_business_assignments: voll.employee_business_assignments,
};
// Große Praxis: dieselben Bausteine, vervielfacht und deterministisch benannt.
function grossePraxis() {
  const VN = ['Anna', 'Bernd', 'Clara', 'Dieter', 'Elke', 'Frank', 'Gisela', 'Heinz', 'Ilse', 'Jürgen', 'Karin', 'Lothar'];
  const NN = ['Albrecht', 'Brandt', 'Conrad', 'Dorn', 'Engel', 'Fuchs', 'Graf', 'Hahn', 'Ihle', 'Jansen', 'Krüger', 'Lange', 'Mertens', 'Nowak', 'Ott', 'Peters', 'Quast', 'Roth', 'Seidel', 'Thiel'];
  const viele = Array.from({ length: 240 }, (_, i) => ({ ...clone(leads[i % leads.length]), id: uid('2', 100 + i),
    first_name: VN[i % VN.length], last_name: NN[(i * 7) % NN.length], name: `${VN[i % VN.length]} ${NN[(i * 7) % NN.length]}`,
    patientennummer: 'P-' + String(2001 + i) }));
  const termine = Array.from({ length: 30 }, (_, i) => {
    const min = 7 * 60 + 30 + (i % 10) * 50, mitarb = i % 3 === 0 ? OWNER : MITARB;
    const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    return { ...bookingRow([i % 8, i % 4, hm(min), hm(min + 40), i < 9 ? 'completed' : 'confirmed', mitarb], 200 + i),
      lead_id: viele[i].id, leads: clone(viele[i]), customer_name: viele[i].name };
  });
  const vos = Array.from({ length: 80 }, (_, i) => ({ ...clone(prescriptions[i % prescriptions.length]), id: uid('5', 100 + i),
    patient_id: viele[i].id, lead_id: viele[i].id, patient_name: viele[i].name, leads: clone(viele[i]),
    gueltig_bis: plusTage((i % 50) - 10), einheiten_erledigt: i % 7, anzahl_einheiten: 6 }));
  const rechnungen = Array.from({ length: 60 }, (_, i) => ({ ...clone(invoices[i % invoices.length]), id: uid('6', 100 + i),
    invoice_number: 'RE-2026-' + String(201 + i), rechnungsnummer: 'RE-2026-' + String(201 + i), patient_name: viele[i].name }));
  return { ...voll, leads: viele, bookings: [...bookings, ...termine], prescriptions: vos, invoices: rechnungen };
}
const FEHLER = SZENARIO === 'fehler';
const BOOT_TABELLEN = new Set(['profiles', 'businesses', 'employee_business_assignments', 'module_visibility', 'user_preferences', 'working_hours']);
const LANGSAM_MS = SZENARIO === 'langsam' ? 2500 : 0;
const tabellen = SZENARIO === 'leer' ? leer : SZENARIO === 'gross' ? grossePraxis() : voll;

const wertAn = (row, key) => key.split('.').reduce((o, k) => o?.[k], row);
function vergleiche(row, key, op, value) {
  const got = wertAn(row, key);
  switch (op) {
    case 'eq': return got === value || (got != null && String(got) === String(value));
    case 'neq': return got !== value;
    case 'is': return value === null ? got == null : got === value;
    case 'in': return (Array.isArray(value) ? value : String(value).replace(/^\(|\)$/g, '').split(',')).map(String).includes(String(got));
    case 'gt': return got != null && got > value;
    case 'gte': return got != null && got >= value;
    case 'lt': return got != null && got < value;
    case 'lte': return got != null && got <= value;
    case 'like': case 'ilike': {
      const re = String(value).split('%').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp('^' + re + '$', op === 'ilike' ? 'i' : '').test(String(got ?? ''));
    }
    default: return true; // unbekannter Operator: nachsichtig, nicht filtern
  }
}

class Abfrage {
  constructor(tabelle) { this.tabelle = tabelle; this.filter = []; this.roh = []; this.sort = []; this.art = 'liste'; this.schreib = null; }
  select(sp = '*', opts = {}) { this.opts = opts; return this; }
  _f(op, k, v, neg = false) { this.roh.push(`${neg ? 'not.' : ''}${k}.${op}.${v}`); this.filter.push((r) => (neg ? !vergleiche(r, k, op, v) : vergleiche(r, k, op, v))); return this; }
  eq(k, v) { return this._f('eq', k, v); } neq(k, v) { return this._f('neq', k, v); } is(k, v) { return this._f('is', k, v); }
  in(k, v) { return this._f('in', k, v); } gt(k, v) { return this._f('gt', k, v); } gte(k, v) { return this._f('gte', k, v); }
  lt(k, v) { return this._f('lt', k, v); } lte(k, v) { return this._f('lte', k, v); }
  like(k, v) { return this._f('like', k, v); } ilike(k, v) { return this._f('ilike', k, v); }
  not(k, op, v) { return this._f(op, k, v, true); }
  // V9.04: or() wertet die einfache Form „feld.op.wert,…“ aus (z. B. therapie_bereich.is.null,therapie_bereich.neq.podo);
  // ohne das kamen Heilmittel- und Podologie-Liste beide ungefiltert und jede Verordnung stand doppelt. Klammern bleiben nachsichtig.
  or(s) {
    this.roh.push(`or(${s})`);
    const teile = typeof s === 'string' && !/[()]/.test(s) ? s.split(',').map((t) => t.match(/^([\w.]+)\.(eq|neq|is|gt|gte|lt|lte|like|ilike)\.(.*)$/)) : null;
    if (!teile || teile.some((m) => !m)) return this;
    const wert = (v) => (v === 'null' ? null : v === 'true' ? true : v === 'false' ? false : v);
    this.filter.push((r) => teile.some(([, k, op, v]) => (op === 'neq' ? wertAn(r, k) != null && String(wertAn(r, k)) !== v : vergleiche(r, k, op, op === 'is' ? wert(v) : v))));
    return this;
  }
  // filter/match/contains/textSearch: nicht ausgewertet, nachsichtig
  filter() { return this; } match() { return this; } contains() { return this; }
  containedBy() { return this; } overlaps() { return this; } textSearch() { return this; } abortSignal() { return this; }
  order(k, o = {}) { this.sort.push([k, o]); return this; }
  limit(n) { this.max = n; return this; } range(a, b) { this.ab = a; this.max = b - a + 1; return this; }
  single() { this.art = 'single'; return this; } maybeSingle() { this.art = 'maybeSingle'; return this; }
  csv() { return this; } returns() { return this; }
  insert(d) { this.schreib = ['insert', d]; return this; } upsert(d) { this.schreib = ['upsert', d]; return this; }
  update(d) { this.schreib = ['update', d]; return this; } delete() { this.schreib = ['delete']; return this; }
  then(ok, fail) {
    // Szenario 'langsam' bremst nur Fachdaten; Start-Tabellen antworten sofort (sonst startet die App nie).
    const bremsen = LANGSAM_MS && !this.schreib && !BOOT_TABELLEN.has(this.tabelle);
    const warten = bremsen ? new Promise((r) => setTimeout(r, LANGSAM_MS)) : Promise.resolve();
    return warten.then(() => this.lauf()).then(ok, fail);
  }
  lauf() {
    // Test-Haken für Einzelfälle (z. B. nur ein Topf scheitert): eine Probe setzt
    // `window.__rsAntwort = (abfrage) => antwort | undefined`. Ohne Haken unverändert.
    const ersatz = typeof globalThis.__rsAntwort === 'function'
      ? globalThis.__rsAntwort({ tabelle: this.tabelle, roh: [...this.roh], schreib: this.schreib?.[0] || null, daten: this.schreib?.[1], art: this.art, ab: this.ab || 0, max: this.max })
      : undefined;
    if (ersatz) return ersatz;
    if (this.schreib) {
      log.writes.push({ tabelle: this.tabelle, art: this.schreib[0] });
      return { data: null, error: { message: 'Redesign-Fixture: nur lesend', code: 'RS_READONLY' } };
    }
    log.reads.push(this.tabelle);
    // Szenario 'fehler': Fachdaten scheitern, Start-Tabellen nicht (sonst lädt die App gar nicht).
    if (FEHLER && !BOOT_TABELLEN.has(this.tabelle)) return { data: null, error: { message: 'Redesign-Fixture: Szenario fehler', code: 'RS_FEHLER' } };
    if (!Object.hasOwn(tabellen, this.tabelle)) log.unbekannt.push(this.tabelle);
    let rows = clone(tabellen[this.tabelle] || []).filter((r) => this.filter.every((f) => f(r)));
    const anzahl = rows.length;
    for (const [k, o] of [...this.sort].reverse()) {
      rows.sort((a, b) => {
        const x = wertAn(a, k), y = wertAn(b, k);
        if (x === y) return 0;
        if (x == null) return 1; if (y == null) return -1;
        return (x < y ? -1 : 1) * (o.ascending === false ? -1 : 1);
      });
    }
    rows = rows.slice(this.ab || 0, this.max == null ? undefined : (this.ab || 0) + this.max);
    if (this.opts?.head) return { data: null, error: null, count: anzahl };
    if (this.art === 'single' && rows.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'Fixture: keine Zeile' } };
    const data = this.art === 'liste' ? rows : rows[0] || null;
    return { data, error: null, ...(this.opts?.count ? { count: anzahl } : {}) };
  }
}

const kanal = () => { const k = { on: () => k, subscribe: (cb) => { try { cb?.('SUBSCRIBED'); } catch { /* egal */ } return k; },
  unsubscribe: async () => 'ok', send: async () => 'ok', track: async () => 'ok' }; return k; };

export function createClient() {
  const auth = {
    getSession: async () => ({ data: { session: clone(session) }, error: null }),
    getUser: async () => ({ data: { user: clone(user) }, error: null }),
    onAuthStateChange: (cb) => { setTimeout(() => { try { cb?.('INITIAL_SESSION', clone(session)); } catch { /* egal */ } }, 0);
      return { data: { subscription: { unsubscribe() {} } } }; },
    refreshSession: async () => ({ data: { session: clone(session), user: clone(user) }, error: null }),
    signOut: async () => ({ error: null }),
    updateUser: async () => ({ data: null, error: { message: 'Redesign-Fixture: nur lesend' } }),
    mfa: { listFactors: async () => ({ data: { all: [], totp: [] }, error: null }),
      getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' }, error: null }) },
  };
  return {
    auth,
    from: (t) => new Abfrage(t),
    // Wie supabase-js: das Ergebnis ist ein Builder (u. a. .range()), der sich awaiten lässt.
    rpc(name, args = {}) { const p = this._rpcLauf(name, args); p.range = () => p; return p; },
    _rpcLauf: async (name, args = {}) => {
      log.rpc.push(name);
      // 0139 (Befund A1): Termine je Patient, gleiche Regeln wie die SQL-Funktion — lead_id zuerst,
      // nur Alttermine ohne lead_id über die normalisierte Nummer, ohne Abgesagte, Standortgrenze.
      if (name === 'termine_je_patient' && !FEHLER) {
        const ids = new Set(args.p_lead_ids || []);
        const leads = (tabellen.leads || []).filter((l) => ids.has(l.id) && l.owner_id === args.p_owner_id);
        const zeilen = [];
        for (const l of leads) for (const b of tabellen.bookings || []) {
          const passt = b.lead_id === l.id || (!b.lead_id && l.phone_normalized && b.customer_phone_normalized === l.phone_normalized);
          if (passt && b.owner_id === l.owner_id && b.status !== 'cancelled' && b.status != null
            && (!args.p_business_id || !b.business_id || b.business_id === args.p_business_id)) {
            zeilen.push({ lead_id: l.id, booking_id: b.id, start_time: b.start_time, status: b.status, via_telefon: !b.lead_id });
          }
        }
        zeilen.sort((x, y) => String(x.start_time).localeCompare(String(y.start_time)));
        return { data: zeilen, error: null };
      }
      // 0131: Kollegen-Abwesenheiten ohne type/reason/note (wie die echte Funktion).
      if (name === 'team_abwesenheiten') return { data: [{ id: uid('9', 901), employee_id: OWNER, start_date: `${TAG}T00:00:00Z`, end_date: `${TAG}T00:00:00Z` }], error: null };
      const start = ['get_default_business', 'get_my_permissions'].includes(name);
      if (LANGSAM_MS && !start) await new Promise((r) => setTimeout(r, LANGSAM_MS));
      // Auch im Szenario 'fehler' muss die App starten können (Rechte, Standort); sonst gibt es nichts zu prüfen.
      if (FEHLER && !start) return { data: null, error: { message: 'Redesign-Fixture: Szenario fehler' } };
      if (name === 'get_default_business') return { data: BIZ, error: null };
      // Mitarbeiter-Rechte: alles außer Abrechnung (so wie eine typische Therapeutin eingerichtet ist).
      if (name === 'get_my_permissions') {
        return { data: ['dashboard', 'calendar', 'customers', 'services', 'hours', 'team', 'notes', 'anamnese', 'prescriptions',
          'fahrtenbuch', 'b2b', 'b2c', 'feedback', 'settings', 'abrechnung']
          .map((module) => ({ module, has_access: module !== 'abrechnung' })), error: null };
      }
      return { data: null, error: null };
    },
    channel: () => kanal(), removeChannel: async () => 'ok', removeAllChannels: async () => [], getChannels: () => [],
    storage: { from: (b) => ({
      getPublicUrl: (p) => ({ data: { publicUrl: 'data:,' + encodeURIComponent(String(p)) } }),
      createSignedUrl: async () => { log.storage.push(b); return { data: null, error: { message: 'Fixture' } }; },
      download: async () => { log.storage.push(b); return { data: null, error: { message: 'Fixture' } }; },
      list: async () => ({ data: [], error: null }),
      upload: async () => { log.storage.push(b); return { data: null, error: { message: 'Redesign-Fixture: nur lesend' } }; },
      remove: async () => { log.storage.push(b); return { data: null, error: { message: 'Redesign-Fixture: nur lesend' } }; },
    }) },
    functions: { invoke: async (n) => { log.functions.push(n); return { data: null, error: { message: 'Fixture' } }; } },
  };
}

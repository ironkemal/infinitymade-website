// Ersatz für ops/vendor/supabase-js.js in cockpit-probe.mjs: Tabellen im Speicher, nur erfundene Daten, kein Netz.
const tag = (n) => { const d = new Date(Date.now() + n * 864e5); return d.toISOString().slice(0, 10); };
const zeit = (n) => new Date(Date.now() + n * 36e5).toISOString();
const ich = '00000000-0000-4000-8000-000000000001', kollege = '00000000-0000-4000-8000-000000000002';
const k = (n) => `10000000-0000-4000-8000-00000000000${n}`;
const kunde = (n, o) => ({ id: k(n), tenant_id: null, box_name: null, deployment_mode: 'box', setup_variant: 'kutu_cloud', fachbereich: 'podologie', lifecycle_stage: 'lead', contact_phone: null, avv_signed: false,
  onboarding_checklist: {}, onboarding_flow: {}, infra_meta: {}, notes: '', special_notes: '', lead_source: 'website', owner_member_id: null, next_followup_at: null, created_at: zeit(-50), updated_at: zeit(-n), stage_changed_at: zeit(-50), staff_count: null, ...o });
const leer = globalThis.__cockpitLeer === true;
const DB = globalThis.__cockpitDb = {
  ops_members: [{ id: ich, email: 'a@example.invalid', display_name: 'Kemal', color: '#8a6a46', role: globalThis.__cockpitRolle || 'founder', is_active: true, preferred_lang: 'de' }, { id: kollege, email: 'b@example.invalid', display_name: 'Melih', color: '#2f6fb3', role: 'founder', is_active: true, preferred_lang: 'de' }],
  ops_customers: leer ? [] : [
    kunde(1, { display_name: 'Praxis Linde', contact_name: 'Eva Linde', contact_email: 'eva@linde.example', contact_phone: '02241 000001', address_city: 'Siegburg', staff_count: 3, next_followup_at: tag(0), herkunft: '/preise · google', bisherige_software: 'Papier' }),
    kunde(2, { display_name: 'Podologie Ahorn', contact_name: 'Jan Ahorn', contact_email: 'jan@ahorn.example', lifecycle_stage: 'demo', next_followup_at: tag(1), staff_count: 1 }),
    kunde(3, { display_name: 'Ahorn Podologie', contact_name: 'Jan Ahorn', contact_email: 'praxis@ahorn.example', next_followup_at: tag(-2) }),
    kunde(4, { display_name: 'Physio Birke mit einem sehr langen Praxisnamen am Marktplatz', contact_name: 'Mia Birke', contact_email: 'mia@birke.example', fachbereich: 'physiotherapie', lifecycle_stage: 'angebot', deal_value_eur: 90, staff_count: 6 }),
    kunde(5, { display_name: 'Podologie Eiche', contact_name: 'Ole Eiche', contact_email: 'ole@eiche.example', lifecycle_stage: 'aktiv', box_name: 'eiche-01', avv_signed: true, avv_signed_at: tag(-40), vertrag_uebergabe_am: tag(-30), itsg_cert_expires_at: tag(40), staff_count: 4 }),
    kunde(6, { display_name: 'Ergo Weide', contact_name: 'Ada Weide', contact_email: 'ada@weide.example', fachbereich: 'ergotherapie', lifecycle_stage: 'onboarding', staff_count: 2 }),
    kunde(7, { display_name: 'Logo Esche', lifecycle_stage: 'verloren', lost_reason: 'Preis', contact_email: 'x@esche.example', fachbereich: 'logopaedie' })],
  ops_anfragen: leer ? [] : [
    { id: 'a1', customer_id: k(1), art: 'kontakt', name: 'Eva Linde', email: 'eva@linde.example', praxis: 'Praxis Linde', fachbereich: 'podologie', nachricht: 'Guten Tag, können wir unsere alten Daten übernehmen?', seite: '/preise', herkunft: 'google', created_at: zeit(-3), erledigt_at: null, vorschlag_customer_id: null },
    { id: 'a2', customer_id: k(3), art: 'konto', name: 'Jan Ahorn', email: 'praxis@ahorn.example', praxis: 'Ahorn Podologie', nachricht: null, seite: '/kundenbereich', herkunft: null, created_at: zeit(-26), erledigt_at: null, vorschlag_customer_id: k(2) },
    { id: 'a3', customer_id: k(2), art: 'termin', name: 'Jan Ahorn', email: 'jan@ahorn.example', praxis: 'Podologie Ahorn', nachricht: '<img src=x onerror=window.__xss=1>', termin_am: zeit(20), seite: '/demo-booking.html', herkunft: null, created_at: zeit(-30), erledigt_at: zeit(-20), vorschlag_customer_id: null }],
  ops_activities: leer ? [] : [{ id: 'v1', customer_id: k(1), kind: 'anruf', summary: 'Interesse an Datenübernahme', body: null, occurred_at: zeit(-2), created_by: ich }, { id: 'v2', customer_id: k(4), kind: 'angebot', summary: 'Angebot gesendet', occurred_at: zeit(-48), created_by: ich }],
  ops_tickets: leer ? [] : [{ id: 't1', ticket_no: 12, customer_id: k(5), subject: 'Druck der Rechnung klappt nicht', practice_name: 'Podologie Eiche', contact_email: 'ole@eiche.example', source: 'portal', category: 'support', priority: 'hoch', status: 'neu', created_at: zeit(-1), updated_at: zeit(-1), assigned_to: null, linked_todo_id: null }, { id: 't2', ticket_no: 11, customer_id: k(5), subject: 'Frage zur Lizenz', practice_name: 'Podologie Eiche', source: 'portal', category: 'abrechnung', priority: 'normal', status: 'geloest', created_at: zeit(-90), updated_at: zeit(-80) }],
  ops_ticket_messages: [{ id: 'm1', ticket_id: 't1', sender_type: 'praxis', sender_name: 'Ole Eiche', body: 'Seit heute kommt nur ein leeres Blatt.', is_internal_note: false, created_at: zeit(-1) }],
  ops_ekip_kayitlar: [], ops_ekip_durum: [], ops_ekip_komutlar: [],
  ops_todos: leer ? [] : [1, 2, 3, 4].map((n) => ({ id: `d${n}`, seq_no: 400 + n, title: ['Telefonate vorbereiten', 'Steuerunterlagen ablegen', 'Druckfehler prüfen', 'Video schneiden'][n - 1], body: '', priority: n === 1 ? 'hoch' : 'normal', category: 'Gemeinsam', assignee: n % 2 ? ich : kollege, done: false, parent_id: null, tags: [], sort: n, created_at: zeit(-n * 9), updated_at: zeit(-n), archived: false })),
  ops_meetings: [{ id: 'me1', title: 'Wochenrunde', meeting_date: tag(-3), notes: 'Punkte zur Messe.', created_at: zeit(-70) }],
  ops_decisions: [{ id: 'e1', title: 'Ein Vertrag je Praxis', context: 'Einfacher', decision: 'Ein Vertrag', decided_at: tag(-9), created_at: zeit(-200) }],
  ops_wissen: [{ id: 'w1', title: 'Hetzner anlegen', content: 'Schritte', body: 'Schritte', tags: ['server'], created_at: zeit(-300), updated_at: zeit(-300) }],
  ops_content: [{ id: 'c1', kind: 'beitrag', channel: 'linkedin', title: 'Beitrag Zuzahlung', status: 'geplant', publish_at: tag(2) }, { id: 'c2', kind: 'video', channel: 'youtube', title: 'Rundgang', status: 'idee', publish_at: null }],
  ops_events: [{ id: 'ev1', title: 'Steuerberatung', event_date: tag(1), start_time: '10:00', end_time: '11:00', kind: 'fest', location: 'Siegburg', notes: '' }],
  ops_finance_expenses: [{ id: 'f1', vendor: 'Hetzner', description: 'Server', amount: 12.5, amount_eur: 12.5, currency: 'EUR', expense_date: tag(-12), invoice_date: tag(-12), tax_category: 'software_cloud', status: 'processed', paid_by: 'kemal_business', is_recurring: true, created_at: zeit(-300) }],
  ops_customer_billing: [{ customer_id: k(5), paket: 'praxis', billing_cycle: 'monthly', payment_status: 'ok' }],
};
class Abfrage {
  constructor(t) { this.t = t; this.f = []; this.o = []; this.op = 'select'; }
  select(_s, o) { if (o?.count) this.zahl = true; if (o?.head) this.kopf = true; return this; }
  insert(v) { this.op = 'insert'; this.v = [v].flat(); return this; }
  update(v) { this.op = 'update'; this.v = v; return this; }
  upsert(v) { this.op = 'upsert'; this.v = [v].flat(); return this; }
  delete() { this.op = 'delete'; return this; }
  p(fn) { this.f.push(fn); return this; }
  eq(s, w) { return this.p((r) => r[s] === w); } neq(s, w) { return this.p((r) => r[s] !== w); } is(s, w) { return this.p((r) => (r[s] ?? null) === w); }
  in(s, w) { return this.p((r) => w.includes(r[s])); } gte(s, w) { return this.p((r) => r[s] >= w); } lte(s, w) { return this.p((r) => r[s] != null && r[s] <= w); } gt(s, w) { return this.p((r) => r[s] > w); } lt(s, w) { return this.p((r) => r[s] < w); }
  not(s, op, w) { return this.p((r) => (op === 'is' ? r[s] != null : !String(w).replace(/[()]/g, '').split(',').includes(r[s]))); }
  or() { return this; } ilike() { return this; } contains() { return this; } match(o) { return this.p((r) => Object.entries(o).every(([a, b]) => r[a] === b)); }
  order(s, o) { this.o.push([s, o?.ascending !== false]); return this; } limit(n) { this.n = n; return this; } range(a, b) { this.n = b + 1; return this; }
  maybeSingle() { this.eins = true; return this; } single() { this.eins = true; return this; } abortSignal() { return this; }
  then(ok, nok) {
    const alle = DB[this.t] ||= [];
    let r = alle.filter((x) => this.f.every((f) => f(x)));
    if (this.op === 'insert' || this.op === 'upsert') { r = this.v.map((x) => ({ id: crypto.randomUUID(), created_at: zeit(0), updated_at: zeit(0), occurred_at: zeit(0), ...x })); alle.push(...r); }
    if (this.op === 'update') r.forEach((x) => Object.assign(x, this.v));
    if (this.op === 'delete') DB[this.t] = alle.filter((x) => !r.includes(x));
    for (const [s, auf] of [...this.o].reverse()) r = [...r].sort((a, b) => (String(a[s] ?? '') < String(b[s] ?? '') ? -1 : 1) * (auf ? 1 : -1));
    const count = r.length; if (this.n) r = r.slice(0, this.n);
    return Promise.resolve({ data: this.kopf ? null : structuredClone(this.eins ? r[0] ?? null : r), error: null, count }).then(ok, nok);
  }
}
const kanal = { on() { return kanal; }, subscribe() { return kanal; }, unsubscribe() {} };
const user = { id: ich, email: 'a@example.invalid' };
export const createClient = () => ({
  from: (t) => new Abfrage(t),
  rpc: async (name, args) => {
    (globalThis.__cockpitRpc ||= []).push([name, args]);
    if (name === 'ops_kontakte_zusammenfuehren') { const q = args.p_quelle, z = args.p_ziel; for (const t of ['ops_anfragen', 'ops_activities', 'ops_tickets']) DB[t].forEach((r) => { if (r.customer_id === q) r.customer_id = z; if (r.vorschlag_customer_id) r.vorschlag_customer_id = null; }); DB.ops_customers = DB.ops_customers.filter((r) => r.id !== q); }
    if (name === 'ops_anfrage_erledigt') DB.ops_anfragen.forEach((r) => { if (r.id === args.p_id) r.erledigt_at = args.p_offen ? null : zeit(0); });
    if (name === 'ops_anfrage_vorschlag_verwerfen') DB.ops_anfragen.forEach((r) => { if (r.id === args.p_id) r.vorschlag_customer_id = null; });
    return { data: null, error: null };
  },
  channel: () => kanal, removeChannel() {}, storage: { from: () => ({ createSignedUrl: async () => ({ data: null, error: null }) }) },
  auth: { getUser: async () => ({ data: { user }, error: null }), getSession: async () => ({ data: { session: { access_token: 'synthetisch', user } } }), signOut: async () => ({}), refreshSession: async () => ({}), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signInWithPassword: async () => ({ error: null }) },
});

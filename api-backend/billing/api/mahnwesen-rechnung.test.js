// Privatrechnungen im Mahnwesen (0194). Echte Express-Route und Supabase-SDK, nur synthetische HTTP-Antworten.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://mahnwesen-rechnung.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-test-key';
const originalFetch = globalThis.fetch;
/** @type {any} */
let s;
const RE = { id: 're1', owner_id: 'owner-test', business_id: 'b1', invoice_number: 'INV-2026-0007', invoice_type: 'privat', issued_at: '2026-01-02', faellig_am: '2026-01-16',
  total_patient: 100, status: 'sent', payment_status: 'partial', storno_von: null, patient_name: 'Alt Name', lead_id: 'pat1', patient_id: null,
  empfaenger_snapshot: { art: 'patient', name: 'Alt Name', strasse: 'Altweg 1', plzOrt: '11111 Altstadt' } };
const PAT = { id: 'pat1', first_name: 'Erika', last_name: 'Testfrau', street: 'Neuweg 2', plz: '22222', city: 'Neustadt', geburtsdatum: '1980-01-01' };

globalThis.fetch = async (input, options = {}) => {
  const url = new URL(String(input)), p = url.searchParams;
  assert.equal(url.hostname, 'mahnwesen-rechnung.test', 'Kein echter Backend-Zugriff erlaubt');
  const json = (/** @type {any} */ d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  const seite = (/** @type {any[]} */ l) => l.slice(Number(p.get('offset') || 0), Number(p.get('offset') || 0) + Number(p.get('limit') || 1000));
  const einzeln = !p.has('limit') && !p.has('offset');
  if (url.pathname === '/auth/v1/user') return json({ id: s.userId, email: 'x@example.test' });
  const tabelle = url.pathname.split('/').at(-1);
  if (tabelle === 'get_my_permissions') {
    const praxis = JSON.parse(String(options.body)).p_business_id;
    return json([{ module: 'abrechnung', has_access: s.rechte.includes(praxis) }]);
  }
  if (tabelle === 'profiles') return json({ id: s.userId, role: s.role, owner_id: s.role === 'owner' ? null : 'owner-test', is_active: true, business_name: 'Testpraxis',
    bank_name: s.bank, iban: s.bank && 'DE00', ik_number: '123456789', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' });
  if (tabelle === 'prescriptions' || tabelle === 'ausfallrechnungen' || tabelle === 'belegliste') return json([]);
  if (tabelle === 'invoices') {
    assert.equal(p.get('owner_id'), 'eq.owner-test', 'immer auf den Mandanten begrenzt');
    s.lesungen++;
    if (einzeln) { const r = { ...s.inv, ...(s.lesungen > 1 ? s.frisch : {}) }; return json(r); }
    assert.equal(p.get('invoice_type'), 'in.(privat,selbstzahler)');
    assert.equal(p.get('status'), 'eq.sent');
    assert.equal(p.get('storno_von'), 'is.null');
    assert.match(String(p.get('faellig_am')), /^lt\.\d{4}-\d{2}-\d{2}$/);
    return json(seite(s.liste));
  }
  if (tabelle === 'rechnung_zahlungen') return s.zahlungFehler ? json({ message: 'kaputt', code: 'X' }, 500) : json(seite(s.zahlungen));
  if (tabelle === 'leads') return json(einzeln ? s.patient : seite([s.patient].filter(Boolean)));
  if (tabelle === 'mahnungen' && options.method === 'POST') { s.inserts.push(JSON.parse(String(options.body))); return json({ id: 'm1', mahnung_nr: 1 }); }
  if (tabelle === 'mahnungen') return json(seite(s.mahnungen.filter((/** @type {any} */ m) => einzeln || p.has('invoice_id'))));
  throw new Error('Unerwartete Testabfrage: ' + url);
};
after(() => { globalThis.fetch = originalFetch; });
const { default: router } = await import('./mahnwesen.routes.js');
const griff = (/** @type {string} */ pfad) => (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === pfad).route.stack[0].handle;

/** @param {string} pfad @param {any} [body] @param {any} [x] */
async function ruf(pfad, body = {}, x = {}) {
  s = { userId: 'owner-test', role: 'owner', rechte: [], bank: 'Testbank', inv: RE, frisch: {}, liste: [RE], zahlungen: [], patient: PAT, mahnungen: [], inserts: [], lesungen: 0, ...x };
  if (s.role === 'employee') s.userId = 'team-test';
  /** @type {any} */
  const r = { status: 200 };
  const res = { status(/** @type {number} */ c) { r.status = c; return res; }, json(/** @type {any} */ v) { r.body = v; return res; }, set() { return res; }, send(/** @type {any} */ v) { r.body = v; return res; } };
  await griff(pfad)({ headers: { authorization: 'Bearer synthetic-token' }, body }, res);
  return { ...r, inserts: s.inserts };
}
const zahlung = (/** @type {number} */ betrag_eur, invoice_id = 're1') => ({ id: 'z' + betrag_eur, invoice_id, betrag_eur });
const mahne = (/** @type {any} */ x = {}, level = 1) => ruf('/mahnwesen/create', { invoiceId: 're1', level }, x);

test('Liste: überfällige Rechnung mit Rest, Zahlungsziel und letzter Mahnung', async () => {
  const r = await ruf('/mahnwesen/offene', {}, { zahlungen: [zahlung(40)], mahnungen: [{ id: 'm9', prescription_id: null, ausfallrechnung_id: null, invoice_id: 're1', level: 1, status: 'offen', sent_at: '2026-02-01T10:00:00Z' }] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, [{ art: 'rechnung', id: 're1', patient: { first_name: 'Erika', last_name: 'Testfrau' }, zuzahlung_eur: 60, zuzahlung_gesamt: 100, bereits_gezahlt: 40,
    rechnung_nr: 'INV-2026-0007', ausstellungsdatum: '2026-01-02', faellig_am: '2026-01-16', minderjaehrig: false, verstorben: false, latest_mahnung: { id: 'm9', level: 1, status: 'offen', sent_at: '2026-02-01T10:00:00Z' } }]);
});
test('Liste: vollständig gezahlt fehlt; Lesefehler bei Zahlungen bricht ab', async () => {
  assert.deepEqual((await ruf('/mahnwesen/offene', {}, { zahlungen: [zahlung(100)] })).body, []);
  assert.equal((await ruf('/mahnwesen/offene', {}, { zahlungFehler: true })).status, 500);
});
test('Liste: Mitarbeitende sehen nur Rechnungen ihrer Praxen mit Abrechnungsrecht', async () => {
  const liste = [RE, { ...RE, id: 're2', business_id: 'b2' }, { ...RE, id: 're3', business_id: null }];
  const ids = async (/** @type {any} */ x) => (await ruf('/mahnwesen/offene', {}, { liste, ...x })).body.map((/** @type {any} */ f) => f.id);
  assert.deepEqual(await ids({}), ['re1', 're2', 're3']);
  assert.deepEqual(await ids({ role: 'employee', rechte: ['b1'] }), ['re1']);
  assert.deepEqual(await ids({ role: 'employee', rechte: [] }), []);
});
test('Brief: fordert nur den Rest, nennt Betrag und Zahlung, keine Zuzahlung, kein IK, kein Name im Verwendungszweck', async () => {
  const r = await mahne({ zahlungen: [zahlung(40)] });
  assert.equal(r.status, 200);
  const m = r.inserts[0];
  assert.deepEqual([m.invoice_id, m.prescription_id, m.ausfallrechnung_id, m.patient_id, m.amount_eur, m.level], ['re1', null, null, 'pat1', 60, 1]);
  assert.match(m.original_faelligkeit, /^2026-01-16/);
  for (const t of ['Offene Rechnung', '60,00', '100,00', '40,00', 'INV-2026-0007', 'Erika Testfrau', 'Neuweg 2', '16.1.2026', 'Verwendungszweck: INV-2026-0007</span>']) assert.ok(r.body.includes(t), t);
  assert.doesNotMatch(r.body, /Zuzahlung|IK-Nr|Inkasso|rechtliche Schritte|Kosten/);
});
test('Rechnung an Dritte (0211): Mahnung geht an den Patienten, nie an Name oder Anschrift des Dritten', async () => {
  const inv = { ...RE, empfaenger_snapshot: { art: 'dritter', typ: 'firma', name: 'Muster GmbH', strasse: 'Werkstr. 1', plzOrt: '53721 Siegburg', behandelt: 'Erika Testfrau' } };
  for (const patient of [PAT, null]) {
    const r = await mahne({ inv, patient });
    assert.equal(r.status, 200);
    assert.ok(r.body.includes('Erika Testfrau'));
    assert.doesNotMatch(r.body, /Muster GmbH|Werkstr|Siegburg/);
  }
  const uebernommen = await mahne({ inv: { ...inv, empfaenger_snapshot: { ...inv.empfaenger_snapshot, kostenuebernahme_am: '2026-01-01' } } });
  assert.notEqual(uebernommen.status, 200); assert.equal(uebernommen.inserts.length, 0);
});
test('Letzte Mahnung: gerichtliche Geltendmachung statt Inkassobüro', async () => {
  const r = await mahne({ mahnungen: [{ level: 1 }, { level: 2 }] }, 3);
  assert.equal(r.status, 200);
  assert.match(r.body, /gerichtlich geltend zu machen/);
  assert.doesNotMatch(r.body, /Inkasso/);
});
test('Minderjährige: Brief an die gesetzliche Vertretung', async () => {
  const kind = { ...PAT, geburtsdatum: '2020-05-05' };
  const r = await mahne({ patient: kind });
  assert.match(r.body, /An die gesetzliche Vertretung von/);
  assert.match(r.body, /Sehr geehrte Damen und Herren/);
  assert.equal((await ruf('/mahnwesen/offene', {}, { patient: kind })).body[0].minderjaehrig, true);
});
test('Ohne Bankdaten kein leerer Kontokasten; ohne Akte gilt der Empfänger der Rechnung', async () => {
  const r = await mahne({ bank: null, patient: null });
  assert.doesNotMatch(r.body, /auf folgendes Konto/);
  assert.ok(r.body.includes('Alt Name') && r.body.includes('Altweg 1') && r.body.includes('11111 Altstadt'));
});
test('Nichts wird geschrieben: nicht mahnbar, inzwischen bezahlt, Stufe übersprungen, zwei Quellen, kein Inhaber', async () => {
  for (const inv of [{ ...RE, invoice_type: 'bg' }, { ...RE, faellig_am: null }, { ...RE, faellig_am: '2999-01-01' }, { ...RE, status: 'cancelled' }]) {
    const r = await mahne({ inv }); assert.deepEqual([r.status, r.inserts.length], [409, 0]);
  }
  for (const x of [{ frisch: { status: 'paid' } }, { zahlungen: [zahlung(100)] }]) { const r = await mahne(x); assert.deepEqual([r.status, r.inserts.length], [409, 0]); }
  const sprung = await mahne({}, 2); assert.deepEqual([sprung.status, sprung.inserts.length], [400, 0]);
  const zwei = await ruf('/mahnwesen/create', { invoiceId: 're1', prescriptionId: 'rx', level: 1 }); assert.deepEqual([zwei.status, zwei.inserts.length], [400, 0]);
  const team = await mahne({ role: 'employee', rechte: ['b1'] }); assert.deepEqual([team.status, team.inserts.length], [403, 0]);
  const fehler = await mahne({ zahlungFehler: true }); assert.deepEqual([fehler.status, fehler.inserts.length], [500, 0]);
});
test('Verstorben: Liste kennzeichnet, Mahnung gesperrt, nichts geschrieben', async () => {
  const patient = { ...PAT, verstorben: true };
  assert.equal((await ruf('/mahnwesen/offene', {}, { patient })).body[0].verstorben, true);
  const r = await mahne({ patient });
  assert.deepEqual([r.status, r.body.code, r.inserts.length], [409, 'PATIENT_VERSTORBEN', 0]);
});

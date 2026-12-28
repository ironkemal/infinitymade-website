import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

// Import the actual Express router and Supabase SDK with synthetic configuration.
// Only SDK transport is mocked; filters and projections travel through PostgREST.
const routeUrl = new URL('./warteliste.routes.js', import.meta.url);
let importSequence = 0;
const source = fs.readFileSync(routeUrl, 'utf8')
  .replace(/from '([^']+)'/g, (_match, specifier) => {
    const resolved = specifier.startsWith('.') ? new URL(specifier, routeUrl).href : import.meta.resolve(specifier);
    return `from '${resolved}'`;
  })
  .replace('process.env.SUPABASE_URL', "'http://warteliste.synthetic.invalid'")
  .replace('process.env.SUPABASE_SERVICE_ROLE_KEY', "'synthetic-test-key'")
  .replace('{ auth: { persistSession: false } }',
    '{ auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: globalThis.__wartelisteSyntheticFetch } }');

/**
 * @param {{ employee?: boolean, dbError?: string | null, largeList?: boolean, extra?: Record<string, any[]>, sector?: string }} [opts]
 */
async function setup({ employee = false, dbError = null, largeList = false, extra = {}, sector = 'physiotherapy' } = {}) {
  /** @type {any[]} */
  const writes = [];
  /** @type {any[]} */
  const reads = [];
  /** @type {Record<string, any[]>} */
  const tables = {
    profiles: [
      {id: 'owner-a', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', sector},
      {id: 'team-a', role: 'employee', owner_id: 'owner-a', is_active: true, plan_status: 'active'},
    ],
    leads: [{id:'lead-a', owner_id:'owner-a', first_name:'Own', phone:'own-phone'}, {id:'lead-b', owner_id:'owner-b', first_name:'SECRET', phone:'SECRET'}],
    services: [
      {id:'service-a', owner_id:'owner-a', title:'Own', duration_minutes:30, is_internal:true},
      {id:'legacy-a', owner_id:null, user_id:'owner-a', title:'Legacy', duration_minutes:45},
      {id:'service-b', owner_id:'owner-b', title:'SECRET'},
      {id:'conflicting', owner_id:'owner-b', user_id:'owner-a', title:'SECRET'},
    ],
    bookings: [{id:'booking-a', owner_id:'owner-a', start_time:'2026-10-19T08:00:00Z', end_time:'2026-10-19T09:00:00Z'}, {id:'booking-b', owner_id:'owner-b'}, {id:'legacy-booking', owner_id:null, user_id:'owner-a'}, {id:'conflicting-booking', owner_id:'owner-b', user_id:'owner-a'}],
    warteliste: [
      {id:'entry-a', owner_id:'owner-a', lead_id:'lead-a', service_id:'service-a', status:'waiting'},
      {id:'forged', owner_id:'owner-a', lead_id:'lead-b', service_id:'service-b', status:'waiting'},
      {id:'legacy', owner_id:'owner-a', service_id:'legacy-a', status:'waiting'},
      {id:'conflicting', owner_id:'owner-a', service_id:'conflicting', status:'waiting'},
      {id:'entry-b', owner_id:'owner-b', lead_id:'lead-b', status:'waiting'},
    ],
  };
  for (const [t, zeilen] of Object.entries(extra)) (tables[t] ||= []).push(...zeilen);
  if (largeList) {
    tables.leads = Array.from({ length: 210 }, (_, i) => ({
      id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'), owner_id: 'owner-a', first_name: 'Synthetic',
    }));
    tables.warteliste = tables.leads.map((lead, i) => ({ id: 'entry-' + i, owner_id: 'owner-a', lead_id: lead.id, status: 'waiting' }));
  }
  /** @param {any} data @param {number} [status] */
  const response = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: {'Content-Type':'application/json'},
  });
  (/** @type {any} */ (globalThis)).__wartelisteSyntheticFetch = async (/** @type {any} */ input, /** @type {RequestInit} */ options = {}) => {
    const url = new URL(String(input));
    assert.equal(url.hostname, 'warteliste.synthetic.invalid', 'No real network allowed');
    assert.ok(String(input).length < 8000, 'IN-Abfragen müssen unter üblichen HTTP-URL-Limits bleiben');
    const headers = new Headers(options.headers);
    if (url.pathname === '/auth/v1/user') {
      return headers.get('authorization') === 'Bearer valid'
        ? response({id:employee ? 'team-a' : 'owner-a'})
        : response({message:'invalid token'}, 401);
    }
    assert.ok(url.pathname.startsWith('/rest/v1/'));
    const table = url.pathname.split('/').at(-1) || '';
    const method = options.method || 'GET';
    const projection = url.searchParams.get('select') || '*';
    reads.push({table, method, projection, url});
    if (dbError === table) return response({message:'synthetic db failure'}, 500);
    let rows = (tables[table] || []).filter(row => [...url.searchParams].every(([key, filter]) => {
      if (['select','order','limit','offset'].includes(key)) return true;
      if (filter.startsWith('eq.')) return String(row[key]) === filter.slice(3);
      if (filter === 'is.null') return row[key] == null;
      if (filter.startsWith('in.(')) return filter.slice(4, -1).split(',').map(v => v.replaceAll('"','')).includes(row[key]);
      // Lücken-Modus (#395) lädt Planungsdaten wie /booking/termin-pruefen: Bereichs- und Oder-Filter.
      const cmp = (/** @type {any} */ x, /** @type {string} */ y) => {
        const [a, b] = [Date.parse(x), Date.parse(y)];
        return Number.isFinite(a) && Number.isFinite(b) ? a - b : String(x).localeCompare(y);
      };
      for (const [op, ok] of /** @type {[string, (n: number) => boolean][]} */ ([['lt.', n => n < 0], ['lte.', n => n <= 0], ['gt.', n => n > 0], ['gte.', n => n >= 0]])) {
        if (filter.startsWith(op)) return row[key] != null && ok(cmp(row[key], filter.slice(op.length)));
      }
      if (key === 'or') return filter.slice(1, -1).split(',').some(teil => { const [k, o, ...v] = teil.split('.'); return o === 'eq' && String(row[k]) === v.join('.'); });
      assert.fail(`Unhandled SDK filter ${key}=${filter}`);
    }));
    if (method !== 'GET') {
      const mutation = options.body ? JSON.parse(String(options.body)) : {};
      writes.push({table, method, mutation, url});
      if (method === 'POST') rows = [{id:'new', ...mutation}];
      else if (method === 'PATCH') rows = rows.map(row => ({...row, ...mutation}));
      else if (method === 'DELETE') return new Response(null, {status:204});
    }
    rows = rows.map(row => {
      if (projection === '*') return {...row};
      /** @type {Record<string, any>} */
      const projected = Object.fromEntries(projection.split(',').map(k => k.trim()).filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));
      // Reproduce privileged embedded-join behavior if the regression returns.
      if (projection.includes('leads:lead_id')) projected.leads = tables.leads.find(l => l.id === row.lead_id) || null;
      if (projection.includes('services:service_id')) projected.services = tables.services.find(s => s.id === row.service_id) || null;
      return projected;
    });
    if (headers.get('accept')?.includes('application/vnd.pgrst.object+json')) {
      return rows.length === 1 ? response(rows[0]) : response({code:'PGRST116', message:'Expected one row'}, 406);
    }
    return response(rows);
  };
  /** @type {any} */
  let router;
  try {
    ({default: router} = await import('data:text/javascript;base64,' + Buffer.from(source + `\n// setup ${importSequence++}`).toString('base64')));
  } finally {
    delete (/** @type {any} */ (globalThis)).__wartelisteSyntheticFetch;
  }
  /**
   * @param {string} method
   * @param {string} path
   * @param {Record<string, any>} [body]
   * @param {string} [token]
   * @param {string} [id]
   * @returns {Promise<any>}
   */
  async function call(method, path, body = {}, token = 'valid', id = 'entry-a') {
    /** @type {any} */
    const res = {statusCode:200, status(/** @type {number} */ n) {this.statusCode=n;return this;}, json(/** @type {any} */ value) {this.body=value;return this;}};
    const req = {method:method.toUpperCase(),url:path.replace('/:id','/'+id),headers:{authorization:token ? 'Bearer '+token : undefined},body,query:{}};
    await new Promise((/** @type {(value?: void) => void} */ resolve, reject) => {
      const json = res.json;
      res.json = function(/** @type {any} */ value) {json.call(this,value);resolve();return this;};
      router.handle(req,res,(/** @type {any} */ error) => error ? reject(error) : reject(new Error('Route did not respond')));
    });
    return res;
  }
  return {call,writes,reads};
}
for (const field of ['lead_id','service_id']) test(`POST rejects foreign ${field}`, async () => {
  const {call,writes} = await setup(); const r = await call('post','/',{[field]:field === 'lead_id' ? 'lead-b' : 'service-b'});
  assert.equal(r.statusCode,400); assert.equal(writes.length,0);
});
test('PATCH rejects foreign matched booking',async()=>{
  const {call,writes}=await setup(); const r=await call('patch','/:id',{status:'matched',matched_booking_id:'booking-b'});
  assert.equal(r.statusCode,400);assert.equal(writes.length,0);
});
for (const route of ['list','match']) test(`${route} never exposes forged lead/service contacts`,async()=>{
  const {call}=await setup();const r=await call(route==='list'?'get':'post',route==='list'?'/':'/match',{booking_id:'booking-a'});
  assert.equal(r.statusCode,200);assert.ok(!JSON.stringify(r.body).includes('SECRET'));
  const rows=route==='list'?r.body:r.body.candidates;
  assert.equal(rows.find((/** @type {any} */ r)=>r.id==='forged').leads,null);
  assert.equal(rows.find((/** @type {any} */ r)=>r.id==='entry-a').leads.first_name,'Own');
  if(route==='list')assert.equal(rows.find((/** @type {any} */ r)=>r.id==='forged').services,null);
});
for(const employee of [false,true])for(const service of ['service-a','legacy-a'])test(`own refs allowed employee=${employee} service=${service}`,async()=>{
  const {call,writes}=await setup({employee});const r=await call('post','/',{lead_id:'lead-a',service_id:service});
  assert.equal(r.statusCode,201);assert.equal(writes[0].mutation.owner_id,'owner-a');
});
test('optional refs and matched booking clearing remain allowed',async()=>{
 const {call}=await setup();assert.equal((await call('post','/')).statusCode,201);
 assert.equal((await call('patch','/:id',{matched_booking_id:null})).statusCode,200);
});
test('missing and invalid auth do not write',async()=>{
 const {call,writes}=await setup();for(const token of ['', 'invalid'])assert.equal((await call('post','/',{},token)).statusCode,401);assert.equal(writes.length,0);
});
for(const table of ['leads','services'])test(`reference lookup ${table} error fails closed`,async()=>{
 const {call,writes}=await setup({dbError:table});const r=await call('post','/',{lead_id:'lead-a',service_id:'service-a'});assert.equal(r.statusCode,500);assert.equal(writes.length,0);
});
for(const field of ['lead_id','service_id'])test(`non-scalar ${field} denied`,async()=>{
 const {call,writes}=await setup();assert.equal((await call('post','/',{[field]:['lead-a']})).statusCode,400);assert.equal(writes.length,0);
});

for (const employee of [false, true]) test(`own booking PATCH and tenant write scope employee=${employee}`, async () => {
  const {call, writes} = await setup({employee});
  const result = await call('patch', '/:id', {status:'matched', matched_booking_id:'booking-a', notes:'synthetic'});
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.matched_booking_id, 'booking-a');
  assert.equal(writes[0].url.searchParams.get('owner_id'), 'eq.owner-a');
  assert.equal(writes[0].url.searchParams.get('id'), 'eq.entry-a');
});
for (const employee of [false, true]) test(`GET/match preserve own contacts and isolate reads employee=${employee}`, async () => {
  const {call, reads} = await setup({employee});
  for (const [method, path] of [['get','/'], ['post','/match']]) {
    const result = await call(method, path, {booking_id:'booking-a'});
    assert.equal(result.statusCode, 200);
    const rows = path === '/' ? result.body : result.body.candidates;
    assert.ok(!rows.some((/** @type {any} */ row) => row.id === 'entry-b'));
    assert.equal(rows.find((/** @type {any} */ row) => row.id === 'entry-a').leads.phone, 'own-phone');
    if (path === '/') {
      assert.deepEqual(rows.find((/** @type {any} */ row) => row.id === 'entry-a').services, {title:'Own',duration_minutes:30});
      assert.deepEqual(rows.find((/** @type {any} */ row) => row.id === 'legacy').services, {title:'Legacy',duration_minutes:45});
      assert.equal(rows.find((/** @type {any} */ row) => row.id === 'conflicting').services, null);
    }
  }
  for (const read of reads.filter(read => ['leads','services'].includes(read.table))) {
    if (read.table === 'services' && read.url.searchParams.get('owner_id') === 'is.null') {
      assert.equal(read.url.searchParams.get('user_id'), 'eq.owner-a');
    } else assert.equal(read.url.searchParams.get('owner_id'), 'eq.owner-a');
    assert.ok(read.url.searchParams.has('id'));
  }
  for (const read of reads.filter(read => read.table === 'warteliste')) {
    assert.ok(!read.projection.includes('leads:'));
    assert.ok(!read.projection.includes('services:'));
  }
});
test('canonical owner takes precedence over legacy user_id on POST', async () => {
  const {call,writes} = await setup();
  assert.equal((await call('post','/',{service_id:'conflicting'})).statusCode,400);
  assert.equal(writes.length,0);
});
for (const value of ['missing', '', [], {}, 42, false]) test(`PATCH rejects invalid booking reference ${JSON.stringify(value)}`, async () => {
  const {call,writes} = await setup();
  assert.equal((await call('patch','/:id',{matched_booking_id:value})).statusCode,400);
  assert.equal(writes.length,0);
});
test('booking lookup failure prevents PATCH', async () => {
  const {call,writes} = await setup({dbError:'bookings'});
  assert.equal((await call('patch','/:id',{matched_booking_id:'booking-a'})).statusCode,500);
  assert.equal(writes.length,0);
});
for (const table of ['leads','services']) test(`GET hydration ${table} failure never returns contacts`, async () => {
  const {call} = await setup({dbError:table});
  const result = await call('get','/');
  assert.equal(result.statusCode,500);
  assert.equal(result.body.candidates,undefined);
  assert.ok(!JSON.stringify(result.body).includes('own-phone'));
});
test('match hydration failure never returns contacts', async () => {
  const {call} = await setup({dbError:'leads'});
  const result = await call('post','/match',{booking_id:'booking-a'});
  assert.equal(result.statusCode,500);
  assert.equal(result.body.candidates,undefined);
});
for (const [method,path] of [['get','/'],['post','/'],['post','/match'],['patch','/:id'],['delete','/:id']]) {
  test(`${method} ${path} requires auth before database access`,async () => {
    const {call,writes,reads} = await setup();
    for (const token of ['', 'invalid']) assert.equal((await call(method,path,{},token)).statusCode,401);
    assert.equal(writes.length,0);
    assert.equal(reads.length,0);
  });
}
test('foreign entries cannot be patched or deleted; team cannot delete', async () => {
  const owner = await setup();
  for (const method of ['patch','delete']) {
    assert.equal((await owner.call(method,'/:id',{status:'cancelled'},'valid','entry-b')).statusCode,403);
  }
  assert.equal(owner.writes.length,0);
  const team = await setup({employee:true});
  assert.equal((await team.call('delete','/:id')).statusCode,403);
  assert.equal(team.writes.length,0);
  assert.equal((await owner.call('delete','/:id')).statusCode,200);
  assert.equal(owner.writes[0].url.searchParams.get('owner_id'),'eq.owner-a');
});
test('match requires own booking', async () => {
  const {call} = await setup();
  assert.equal((await call('post','/match',{booking_id:'booking-b'})).statusCode,403);
});
test('große Warteliste lädt Kontakte in begrenzten Mandantenabfragen', async () => {
  const { call, reads } = await setup({ largeList: true });
  const result = await call('get', '/');
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.length, 210);
  assert.ok(result.body.every((/** @type {any} */ row) => row.leads?.first_name === 'Synthetic'));
  assert.equal(reads.filter(read => read.table === 'leads').length, 3);
});
test('PATCH erhält eigene Legacy-Termine und bevorzugt owner_id vor user_id', async () => {
  const { call, writes } = await setup();
  assert.equal((await call('patch', '/:id', { matched_booking_id: 'legacy-booking' })).statusCode, 200);
  const before = writes.length;
  assert.equal((await call('patch', '/:id', { matched_booking_id: 'conflicting-booking' })).statusCode, 400);
  assert.equal(writes.length, before);
});

// ── Phase D (09.12.2026): atomares Vermitteln, Zusatzfelder, Abgleich nach Standort/Behandler:in/Dauer/Ablauf ──
test('PATCH mit nur_wenn_wartend: schon vermittelter Eintrag gibt 409, wartender wird beansprucht', async () => {
  const {call} = await setup({ extra: { warteliste: [{id:'schon', owner_id:'owner-a', status:'matched'}] } });
  const r1 = await call('patch', '/:id', {status:'matched', nur_wenn_wartend:true}, 'valid', 'schon');
  assert.equal(r1.statusCode, 409); assert.equal(r1.body.error, 'BEREITS_VERMITTELT');
  const r2 = await call('patch', '/:id', {status:'matched', nur_wenn_wartend:true});
  assert.equal(r2.statusCode, 200); assert.equal(r2.body.status, 'matched'); assert.ok(r2.body.notified_at);
});

test('PATCH kontaktiert setzt nur notified_at', async () => {
  const {call, writes} = await setup();
  const r = await call('patch', '/:id', {kontaktiert:true});
  assert.equal(r.statusCode, 200);
  assert.deepEqual(Object.keys(writes[0].mutation), ['notified_at']);
});

test('POST/PATCH prüfen Zusatzfelder vor dem Schreiben', async () => {
  const {call, writes} = await setup();
  assert.equal((await call('post', '/', {dauer_min: 3})).statusCode, 400);
  assert.equal((await call('post', '/', {business_id: 'kein-uuid'})).statusCode, 400);
  assert.equal((await call('patch', '/:id', {gueltig_bis: '31.01.2027'})).statusCode, 400);
  assert.equal(writes.length, 0);
  const ok = await call('post', '/', {dauer_min: 40, gueltig_bis: '2027-01-31'});
  assert.equal(ok.statusCode, 201);
  assert.equal(writes[0].mutation.dauer_min, 40); assert.equal(writes[0].mutation.gueltig_bis, '2027-01-31');
});

test('match filtert nach Standort, Behandler:in, Dauer und Ablauf', async () => {
  const B = '11111111-1111-4111-8111-111111111111', C = '22222222-2222-4222-8222-222222222222';
  const {call} = await setup({ extra: {
    bookings: [{id:'frei', owner_id:'owner-a', user_id:'team-a', business_id:B, start_time:'2026-12-08T08:30:00Z', end_time:'2026-12-08T09:00:00Z'}],
    warteliste: [
      {id:'passt', owner_id:'owner-a', status:'waiting', business_id:B, behandler_id:'team-a', dauer_min:30, gueltig_bis:'2026-12-08'},
      {id:'anderer-standort', owner_id:'owner-a', status:'waiting', business_id:C},
      {id:'andere-person', owner_id:'owner-a', status:'waiting', behandler_id:'owner-a'},
      {id:'zu-lang', owner_id:'owner-a', status:'waiting', dauer_min:45},
      {id:'abgelaufen', owner_id:'owner-a', status:'waiting', gueltig_bis:'2026-12-07'},
    ],
  } });
  const r = await call('post', '/match', {booking_id:'frei'});
  assert.equal(r.statusCode, 200);
  const ids = r.body.candidates.map((/** @type {any} */ c) => c.id);
  assert.ok(ids.includes('passt'));
  for (const nein of ['anderer-standort', 'andere-person', 'zu-lang', 'abgelaufen']) assert.ok(!ids.includes(nein), nein);
  assert.equal(r.body.booking.weekday, 'Di'); assert.equal(r.body.booking.time, '09:30');
});

// ── Lücken-Modus (#395): freie Stelle im Kalender statt abgesagtem Termin ─────────────────────────────────────────
const EMP = '0aaaaaaa-0000-4000-8000-000000000001';
const BIZ = '0bbbbbbb-0000-4000-8000-000000000001';
const BIZ_FREMD = '0bbbbbbb-0000-4000-8000-000000000002';
// Dienstag 09.02.2027, Berlin = UTC+1. Arbeitszeit 08–18 Uhr, belegt 09:40–10:30.
const LUECKE = { start_time: '2027-02-09T08:00:00.000Z', user_id: EMP, business_id: BIZ };   // 09:00, 40 Minuten frei
const planung = {
  profiles: [{ id: EMP, role: 'employee', owner_id: 'owner-a', is_active: true, plan_status: 'active' }],
  businesses: [{ id: BIZ, owner_id: 'owner-a', closed_days: [] }, { id: BIZ_FREMD, owner_id: 'owner-b', closed_days: [] }],
  working_hours: [{ user_id: EMP, day_of_week: 2, start_time: '08:00:00', end_time: '18:00:00', is_active: true }],
  bookings: [{ id: 'belegt', owner_id: 'owner-a', user_id: EMP, status: 'confirmed', start_time: '2027-02-09T08:40:00Z', end_time: '2027-02-09T09:30:00Z' }],
  warteliste: [
    { id: 'w-kurz', owner_id: 'owner-a', status: 'waiting', dauer_min: 30 },
    { id: 'w-lang', owner_id: 'owner-a', status: 'waiting', dauer_min: 60 },
    { id: 'w-standort', owner_id: 'owner-a', status: 'waiting', business_id: BIZ_FREMD },
  ],
};

test('Lücke: passt nur, wer mit der benötigten Dauer ohne Konflikt hineinpasst', async () => {
  const { call } = await setup({ extra: planung });
  const r = await call('post', '/match', { luecke: LUECKE });
  assert.equal(r.statusCode, 200);
  const ids = Object.fromEntries(r.body.candidates.map((/** @type {any} */ c) => [c.id, c.benoetigt_min]));
  // 30 Minuten (eigene Dauer, Leistungsdauer oder Vorgabe) passen in 40 freie Minuten; 45 (Altleistung) und 60 nicht;
  // ein Wunsch für einen anderen Standort nie.
  assert.deepEqual(ids, { 'entry-a': 30, forged: 30, conflicting: 30, 'w-kurz': 30 });
  assert.equal(r.body.total, 4);
  assert.equal(r.body.booking, null);
  assert.deepEqual(r.body.luecke, { start_time: LUECKE.start_time, user_id: EMP, business_id: BIZ, weekday: 'Di', time: '09:00' });
  // Fremde Kontakte bleiben auch hier verborgen.
  assert.equal(r.body.candidates.find((/** @type {any} */ c) => c.id === 'forged').leads, null);
  assert.ok(!JSON.stringify(r.body).includes('SECRET'));
});

test('Lücke: Start in einem belegten Termin oder in der Vergangenheit → niemand', async () => {
  const { call } = await setup({ extra: planung });
  for (const start_time of ['2027-02-09T08:45:00.000Z', '2026-01-06T08:00:00.000Z']) {
    const r = await call('post', '/match', { luecke: { ...LUECKE, start_time } });
    assert.equal(r.statusCode, 200, start_time);
    assert.equal(r.body.total, 0, start_time);
  }
});

test('Lücke: Mitarbeiter:in sieht dieselbe Praxis', async () => {
  const { call } = await setup({ employee: true, extra: planung });
  const r = await call('post', '/match', { luecke: LUECKE });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.total, 4);
});

test('Lücke: fremder Standort oder fremde Person liefern nichts aus der Praxis', async () => {
  const { call } = await setup({ extra: planung });
  for (const luecke of [{ ...LUECKE, business_id: BIZ_FREMD }, { ...LUECKE, user_id: '0ccccccc-0000-4000-8000-000000000001' }]) {
    const r = await call('post', '/match', { luecke });
    assert.equal(r.statusCode, 503, JSON.stringify(luecke));
    assert.equal(r.body.candidates, undefined);
  }
});

test('Lücke: ungültige Eingaben → 400 ohne Datenbankzugriff auf die Warteliste', async () => {
  const { call, reads } = await setup({ extra: planung });
  for (const luecke of [null, {}, { ...LUECKE, user_id: 'team-a' }, { ...LUECKE, start_time: 'bald' }, { ...LUECKE, business_id: 'x' }]) {
    const r = await call('post', '/match', { luecke });
    assert.equal(r.statusCode, 400, JSON.stringify(luecke));
  }
  assert.ok(!reads.some(x => x.table === 'warteliste'));
  // Ohne beides bleibt die alte Meldung.
  assert.equal((await call('post', '/match', {})).statusCode, 400);
});

const GRUPPE = {
  bookings: [{ id: 'kind', owner_id: 'owner-a', group_parent_id: 'kopf', service_id: 'service-a', start_time: '2026-10-19T08:00:00Z', end_time: '2026-10-19T09:00:00Z' },
    { id: 'kopf', owner_id: 'owner-a', is_group: true, start_time: '2026-10-19T08:00:00Z', end_time: '2026-10-19T09:00:00Z' }],
};
for (const sector of ['logopaedie', 'physiotherapy', 'ergotherapie', 'podologie']) test(`SG.1: freier Gruppenplatz in ${sector}`, async () => {
  for (const booking_id of ['kind', 'kopf']) {
    const { call } = await setup({ sector, extra: GRUPPE });
    const r = await call('post', '/match', { booking_id });
    assert.equal(r.statusCode, 200);
    if (sector === 'logopaedie') assert.deepEqual([r.body.total, r.body.candidates], [0, []]);
    else assert.ok(r.body.total > 0, booking_id);
  }
});

for (const sector of ['logopaedie', 'physiotherapy']) test(`SG.1: freie Stelle und Wunsch nach Gruppenleistung in ${sector}`, async () => {
  const extra = { ...planung, services: [{ id: 'gruppe', owner_id: 'owner-a', title: 'G', duration_minutes: 30, is_group: true }],
    warteliste: [...planung.warteliste, { id: 'w-gruppe', owner_id: 'owner-a', status: 'waiting', service_id: 'gruppe' }] };
  const { call } = await setup({ sector, extra });
  const r = await call('post', '/match', { luecke: LUECKE });
  assert.equal(r.statusCode, 200);
  assert.equal(r.body.candidates.some((/** @type {any} */ c) => c.id === 'w-gruppe'), sector !== 'logopaedie');
});

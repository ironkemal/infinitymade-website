import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { arbeitsfenster, terminPruefen } from './termin-pruefung.js';
import { slotParameter } from './slot-parameter.js';
import { istAmStandort, standorteFuerTag } from '../lib/standort-plan.js';
const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const routeSource = source.slice(source.indexOf('const UUID_RE_SLOTS'), source.indexOf("app.post('/api/booking/create'"));
const EMP = '11111111-1111-4111-8111-111111111111';
const OWNER = '22222222-2222-4222-8222-222222222222';
const BIZ = '33333333-3333-4333-8333-333333333333';
/** @param {any} [ergebnis] @param {any} [profil] */
function fixture(ergebnis = { slots: ['09:00', '09:15'] }, profil = { owner_id: OWNER }) {
  /** @type {Record<string, any>} */
  const handler = {};
  /** @type {any[][]} */
  const calls = [];
  const supabase = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profil }) }) }) }) };
  vm.runInNewContext(routeSource, {
    app: { post: (/** @type {string} */ path, /** @type {any[]} */ ...fns) => { handler[path] = fns[fns.length - 1]; } },
    slotsLookupLimiter() {}, requireAuthAI() {}, supabase,
    slotParameter, SLOT_STEP_MINUTES: 15, console: { error() {} },
    getAvailableSlots: async (/** @type {any[]} */ ...args) => { calls.push(args); return ergebnis; }
  });
  /** @param {string} path @param {any} patch @param {any} [auth] */
  const aufruf = async (path, patch, auth) => {
    const res = { code: 200, body: /** @type {any} */ (undefined), headers: /** @type {Record<string,string>} */ ({}),
      setHeader(/** @type {string} */ k, /** @type {string} */ v) { this.headers[k] = v; },
      status(/** @type {number} */ code) { this.code = code; return this; }, json(/** @type {any} */ body) { this.body = body; return this; } };
    await handler[path]({ body: { userId: 'synthetic', date: '2099-06-01', duration: 30, ...patch }, auth }, res);
    return res;
  };
  return { calls,
    run: (/** @type {any} */ patch) => aufruf('/api/booking/get-slots', patch),
    praxis: (/** @type {any} */ patch, /** @type {any} */ auth = { tenantId: OWNER }) => aufruf('/api/booking/get-slots-praxis', { userId: EMP, ...patch }, auth),
  };
}
test('S-59: öffentliche Route verschweigt Standort und standort_plan', async () => {
  const ok = await fixture({ slots: ['09:00'], businessId: BIZ }).run({});
  assert.deepEqual(JSON.parse(JSON.stringify(ok.body)), { slots: ['09:00'] });
  const plan = await fixture({ slots: [], reason: 'standort_plan', businessId: BIZ }).run({});
  assert.deepEqual(JSON.parse(JSON.stringify(plan.body)), { slots: [] });
  const zu = await fixture({ slots: [], reason: 'working_hours_inactive', businessId: BIZ }).run({});
  assert.deepEqual(JSON.parse(JSON.stringify(zu.body)), { slots: [], reason: 'working_hours_inactive' });
});
test('Praxis-Route: eigener Mandant bekommt Standort und Grund', async () => {
  const f = fixture({ slots: [], reason: 'standort_plan', businessId: BIZ });
  const r = await f.praxis({ businessId: BIZ });
  assert.equal(r.code, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(r.body)), { slots: [], reason: 'standort_plan', businessId: BIZ });
  assert.equal(r.headers['Cache-Control'], 'no-store');
});
test('Praxis-Route: fremder Mandant 403, Inhaber selbst erlaubt, kaputte IDs 400', async () => {
  const fremd = fixture();
  const r = await fremd.praxis({}, { tenantId: '44444444-4444-4444-8444-444444444444' });
  assert.equal(r.code, 403); assert.equal(fremd.calls.length, 0);
  const inhaber = fixture({ slots: ['10:00'], businessId: null }, { owner_id: null });
  assert.equal((await inhaber.praxis({ userId: OWNER })).code, 200);
  const keinProfil = fixture(undefined, null);
  assert.equal((await keinProfil.praxis({})).code, 403);
  for (const patch of [{ userId: 'x' }, { businessId: "x' or 1=1" }, { serviceId: 'abc' }]) {
    const f = fixture(); const k = await f.praxis(patch);
    assert.equal(k.code, 400); assert.equal(f.calls.length, 0);
  }
});
for (const patch of [{step:-1},{step:0},{step:'abc'},{step:0.1},{step:'5junk'},{duration:0},{duration:-30},{duration:'abc'},{buffer:-1},{buffer:'junk'}]) {
  test(`public slots rejects ${JSON.stringify(patch)} before engine call`, async () => {
    const f = fixture(); const r = await f.run(patch);
    assert.equal(r.code, 400); assert.equal(f.calls.length, 0);
  });
}
test('valid public lookup preserves slots and default cadence', async () => {
  const f = fixture(); const r = await f.run({});
  assert.equal(r.code, 200); assert.deepEqual(Array.from(r.body.slots), ['09:00','09:15']);
  assert.equal(f.calls[0][4], 0); assert.equal(f.calls[0][5], 15);
});

for (const value of [0,-1,0.1,Infinity,NaN,null,true,[],{},'', ' ', '1e2','5junk',1441,Number.MAX_SAFE_INTEGER]) {
  test(`strict step/duration reject ${String(value)}`, () => {
    assert.equal(slotParameter({duration:30,step:value}).ok,false);
    assert.equal(slotParameter({duration:value}).ok,false);
  });
}
test('minute strings and day boundaries remain supported', () => {
  assert.deepEqual(slotParameter({duration:'30',buffer:'0',step:'5'}),{ok:true,duration:30,buffer:0,step:5});
  assert.equal(slotParameter({duration:1440,buffer:1440,step:1440}).ok,true);
});
test('internal slot engine rejects invalid values before database reads', async () => {
  const start=source.indexOf('async function getAvailableSlots(');
  const end=source.indexOf('// 2. Booking Routes',start);
  let reads=0;
  const get=vm.runInNewContext(source.slice(start,end)+';getAvailableSlots',{
    slotParameter,SLOT_STEP_MINUTES:15,
    berlinDayOfWeek:()=>{reads++;throw new Error('invalid input reached calendar/DB');}
  });
  for (const args of [[30,0,-1],[0,0,15],[30,-1,15],[30,0,0],[30,0,'junk']]) {
    const result=await get('synthetic','2099-06-01',args[0],null,args[1],args[2]);
    assert.equal(result.reason,'invalid_slot_params');
  }
  assert.equal(reads,0);
});

test('actual slot engine keeps valid numeric/string lookup, buffer and bounded cadence', async () => {
  const start=source.indexOf('async function getAvailableSlots(');
  const end=source.indexOf('// 2. Booking Routes',start);
  const supabase={from(/** @type {string} */ table){
    const data=table==='profiles'?{ owner_id:null }:
      ['bookings','breaks','time_offs'].includes(table)?[]:null;
    /** @type {any} */
    const q={}; for(const key of ['select','eq','is','gte','lte','in']) q[key]=()=>q;
    q.single=q.maybeSingle=async()=>({data,error:null});
    q.then=(/** @type {any} */ resolve,/** @type {any} */ reject)=>Promise.resolve({data,error:null}).then(resolve,reject);
    return q;
  }};
  /** @type {import('./termin-pruefung.js').Planung} */
  const plan = { ownerId:'synthetic', businessId:null, team:[], bis:Infinity, zeiten:[{ user_id:'synthetic', day_of_week:1, is_active:true, start_time:'09:00', end_time:'10:00' }],
    bookings:[], leistungen:[], raeume:[], tage:[], geschlossen:[], abwesenheiten:[], pausen:[], zuordnung:[], plan:[], zertifikate:[], jetzt:0 };
  const get=vm.runInNewContext(source.slice(start,end)+';getAvailableSlots',{
    planungLaden:async()=>plan, arbeitsfenster, terminPruefen, ladeStandortPlan:async()=>[], standorteFuerTag, istAmStandort,
    berlinLocalToUTC:(/** @type {string} */ date, /** @type {string} */ time)=>new Date(date+'T'+time+':00+02:00'),
    slotParameter,SLOT_STEP_MINUTES:15,supabase,BUSINESS_TZ:'Europe/Berlin',
    berlinDayOfWeek:()=>1,berlinDayBoundsUTC:()=>({start:'2099-06-01T00:00Z',end:'2099-06-01T23:59Z'}),
    timeToMins:(/** @type {string} */ t)=>{const[h,m]=t.split(':').map(Number);return h*60+m;},
    minsToTime:(/** @type {number} */ m)=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`
  });
  assert.deepEqual(Array.from((await get('synthetic','2099-06-01',30,null)).slots),['09:00','09:15','09:30']);
  assert.deepEqual(Array.from((await get('synthetic','2099-06-01','30',null,'15','15')).slots),['09:00','09:15']);
  assert.deepEqual(Array.from((await get('synthetic','2099-06-01',30,null,0,1440)).slots),['09:00']);
  plan.leistungen.push({ id:'Chrome1911', required_certificate:'MT' });
  assert.deepEqual(Array.from((await get('synthetic','2099-06-01',30,null,0,15,'Chrome1911')).slots),[]);
  plan.zertifikate.push({ profile_id:'synthetic', certificate:'MT' });
  assert.equal((await get('synthetic','2099-06-01',30,null,0,15,'Chrome1911')).slots.length,3);
  plan.abwesenheiten.push({ employee_id:'synthetic', start_date:'2099-05-30', end_date:'2099-06-01' });
  assert.equal((await get('synthetic','2099-06-01',30,null,0,15,'Chrome1911')).slots.length,0);
});

test('Standortplan: ohne Standort gilt der geplante, mit fremdem Standort kommt reason standort_plan', async () => {
  const start=source.indexOf('async function getAvailableSlots(');
  const end=source.indexOf('// 2. Booking Routes',start);
  const supabase={from(/** @type {string} */ table){
    /** @type {any} */
    const q={}; for(const key of ['select','eq','is','gte','lte','in']) q[key]=()=>q;
    const liste=table==='businesses'?[{ id:'NORD', closed_days:[] }]:[];
    const einzel=table==='profiles'?{ owner_id:null }:table==='businesses'?{ id:'MITTE', owner_id:'synthetic', closed_days:[] }:null;
    q.single=q.maybeSingle=async()=>({data:einzel,error:null});
    q.then=(/** @type {any} */ resolve,/** @type {any} */ reject)=>Promise.resolve({data:liste,error:null}).then(resolve,reject);
    return q;
  }};
  const planZeilen=[{ employee_id:'synthetic', business_id:'NORD', datum:'2099-06-01', weekday:null }];
  /** @type {string[]} */
  const geladen=[];
  const get=vm.runInNewContext(source.slice(start,end)+';getAvailableSlots',{
    planungLaden:async(/** @type {any} */ _sb,/** @type {any} */ o)=>{ geladen.push(o.businessId); return { ownerId:'synthetic', businessId:o.businessId, team:[], bis:Infinity,
      zeiten:[{ user_id:'synthetic', day_of_week:1, is_active:true, start_time:'09:00', end_time:'10:00' }],
      bookings:[], leistungen:[], raeume:[], tage:[], geschlossen:[], abwesenheiten:[], pausen:[], zuordnung:[], plan:planZeilen, zertifikate:[], jetzt:0 }; },
    arbeitsfenster, terminPruefen, ladeStandortPlan:async()=>planZeilen, standorteFuerTag, istAmStandort,
    berlinLocalToUTC:(/** @type {string} */ date, /** @type {string} */ time)=>new Date(date+'T'+time+':00+02:00'),
    slotParameter,SLOT_STEP_MINUTES:15,supabase,BUSINESS_TZ:'Europe/Berlin',
    berlinDayOfWeek:()=>1,berlinDayBoundsUTC:()=>({start:'2099-06-01T00:00Z',end:'2099-06-01T23:59Z'}),
    timeToMins:(/** @type {string} */ t)=>{const[h,m]=t.split(':').map(Number);return h*60+m;},
    minsToTime:(/** @type {number} */ m)=>`${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`
  });
  const ohne=await get('synthetic','2099-06-01',30,null);
  assert.equal(geladen[0],'NORD');
  assert.equal(ohne.businessId,'NORD');
  assert.equal(ohne.slots.length,3);
  const fremd=await get('synthetic','2099-06-01',30,'MITTE');
  assert.equal(geladen[1],'MITTE');
  assert.equal(fremd.slots.length,0);
  assert.equal(fremd.reason,'standort_plan');
  assert.equal(fremd.businessId,'MITTE');
});

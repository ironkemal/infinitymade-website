// Execute the production handlers without importing server.js (which starts
// Express). Only external IO and the validation engine are replaced. Provenance,
// prescription field mapping and access decisions use the actual implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// Die Import-Tests laden Browsermodule; deren Kette liest /api/config.
import '../../tools/test-browser-config.mjs';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
  rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
  ermittleGueltigBis, therapieBereichAusRezept } from './rezept-felder.js';
import { itemsMitDeckel, itemsNachAenderung } from './mengendeckel.js';
import { mitGespeicherterBestaetigung } from './mengen-klaerung.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { istPraxisPfad } from './storage-pfad.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn, leitetBeginnAb } from './behandlungsbeginn.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const provenance = { quelle:'barcode', format:'PDF417', parser_version:'KBV-BFB-4.80-M13-10', bestaetigt:true };
const freshComputed = { gueltig_bis:'2026-12-01', total_bonuses_eur:0 };

/**
 * @param {'post' | 'patch' | 'get'} method
 * @param {string} route
 * @param {Record<string, unknown>} dependencies
 * @returns {(req: any, res: any) => Promise<void>}
 */
function productionHandler(method, route, dependencies) {
  const start = source.indexOf(`app.${method}('${route}',`);
  assert.ok(start >= 0, `Production route missing: ${method} ${route}`);
  const end = source.indexOf('\n});', start);
  assert.ok(end > start, 'Production handler closing boundary missing');
  /** @type {((req: any, res: any) => Promise<void>) | undefined} */
  let captured;
  const bindings = {
    ...dependencies,
    app:{ [method]:(/** @type {string} */ registeredRoute, /** @type {any[]} */ ...handlers) => {
      assert.equal(registeredRoute, route);
      for (const h of handlers) assert.equal(typeof h, 'function');
      assert.ok(handlers.length >= 2, 'Auth middleware missing');
      captured = handlers[handlers.length - 1];
    } },
    requireAuthAI:() => {},
  };
  new Function(...Object.keys(bindings), source.slice(start, end + '\n});'.length))(...Object.values(bindings));
  assert.equal(typeof captured, 'function');
  return /** @type {(req: any, res: any) => Promise<void>} */ (captured);
}

/**
 * @param {{
 *   existing?: Record<string, any> | null,
 *   foreignPatient?: boolean,
 *   validationOk?: boolean,
 *   prescriptionError?: { code?: string, message?: string } | null,
 * }} [opts]
 */
function fixture({ existing, foreignPatient=false, validationOk=true, prescriptionError=null } = {}) {
  /** @type {Array<{ table: string, operation: string, filters: unknown[], value?: Record<string, any> }>} */
  const writes = [];
  /** @type {Array<{ table: string, operation: string, filters: unknown[], value?: Record<string, any> }>} */
  const reads = [];
  /** @type {Array<{ tenantId: string, input: unknown, options: Record<string, any> }>} */
  const doctors = [];
  /** @type {unknown[]} */
  const validationInputs = [];
  /** @type {unknown[][]} */
  const unexpectedErrors = [];
  const supabase = {
    /** @param {string} table */
    from(table) {
    /** @type {{ table: string, operation: string, filters: unknown[], value?: Record<string, any> }} */
    const query = { table, operation:'select', filters:[] };
    const chain = {
      select() { return this; },
      /** @param {Record<string, any>} value */
      insert(value) { query.operation='insert';query.value=value;writes.push(query);return this; },
      /** @param {Record<string, any>} value */
      update(value) { query.operation='update';query.value=value;writes.push(query);return this; },
      /** @param {string} key @param {unknown} value */
      eq(key, value) { query.filters.push([key,value]);return this; },
      ilike() { return this; }, limit() { return this; }, or() { return this; }, in() { return this; },
      single() { return this; }, maybeSingle() { return this; },
      /** @param {(v: any) => any} resolve @param {(e: any) => any} reject */
      then(resolve, reject) {
        try {
          let data;
          if(query.operation==='select') {
            reads.push(query);
            if(table==='prescriptions') data=existing ?? null;
            else if(table==='leads') data=foreignPatient ? null : {id:'synthetic-patient'};
            // Erbrachte Sitzungen liest nur Ergo/Logo; bei Physio und Podologie bleibt es ein unerwarteter Zugriff.
            else if(table==='prescription_sessions' && leitetBeginnAb(existing?.therapie_bereich)) data=[];
            else throw new Error(`Unexpected read: ${table}`);
          } else if(table==='leads') data={id:'synthetic-patient'};
          else if(table==='prescriptions') data=query.operation==='insert' ? {id:'synthetic-rx'} : [{id:'synthetic-rx'}];
          else if(table==='prescription_validations') data=null;
          else throw new Error(`Unexpected write: ${table}`);
          return Promise.resolve({data,error:table==='prescriptions' && query.operation!=='select' ? prescriptionError : null}).then(resolve,reject);
        } catch(error) {return Promise.reject(error).then(resolve,reject);}
      },
    };
    return chain;
  } };
  const dependencies = {
    supabase, istPraxisPfad, validiereBarcodeErfassung, computedMitErfassung,
    heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
    rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
    ermittleGueltigBis, therapieBereichAusRezept,
    statusAusAbrechnungStatus, normalisiereGeschlecht, pruefeHeilmittelItems, rezeptEingabe, abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn, itemsMitDeckel, itemsNachAenderung, mitGespeicherterBestaetigung,
    kostentraegerIkAufloesen:async()=>null,
    /** @param {unknown} _db @param {string} tenantId @param {unknown} input @param {Record<string, any>} options */
    resolveOrCreateArzt:async(_db, tenantId, input, options)=>{
      doctors.push({tenantId,input,options});return {id:'synthetic-doctor'};
    },
    /** @param {unknown} input */
    validateRezept:input=>{
      validationInputs.push(input);
      return {ok:validationOk,computed:{...freshComputed},warnings:[],blockers:validationOk?[]:[{code:'MISSING_FIELD'}]};
    },
    /** @type {{ error: (...args: unknown[]) => void }} */
    console:{error:(...args)=>unexpectedErrors.push(args)},
  };
  /**
   * @param {'post' | 'patch'} method
   * @param {Record<string, any>} reqBody
   */
  async function invoke(method, reqBody) {
    const handler=productionHandler(method, method==='post'?'/api/rezept/confirm':'/api/rezept/:id', dependencies);
    /** @type {{ statusCode: number, body: any, status: (code: number) => any, json: (value: any) => any }} */
    const response={statusCode:200,body:null,status(code){this.statusCode=code;return this;},json(value){this.body=value;return this;}};
    await handler({auth:{tenantId:'synthetic-tenant',userId:'synthetic-user'},params:{id:'synthetic-rx'},body:reqBody}, response);
    assert.deepEqual(unexpectedErrors, [], 'Handler must not hide a missing stub or crash behind HTTP 500');
    return response;
  }
  return {invoke,writes,reads,doctors,validationInputs};
}

/**
 * @param {Record<string, any>} [erfassung]
 * @returns {Record<string, any>}
 */
function body(erfassung=provenance) {
  return {erfassung,patient_neu:true,parsed:{
    patient:{first_name:'Synthetic',last_name:'Fixture',geburtsdatum:'1975-03-08'},
    arzt:{ausstellungsdatum:'2026-10-07'},
    rezept:{therapiebereich:'podo',heilmittel:'Hornhautabtragung',anzahl_einheiten:6,diagnosegruppe:'DF',icd10:'E11.74'},
  }};
}

test('Production POST rejects unconfirmed or excessive provenance before any write', async () => {
  for(const erfassung of [{...provenance,bestaetigt:false},{...provenance,patient:'Do not persist'}]) {
    const f=fixture();const res=await f.invoke('post',body(erfassung));
    assert.equal(res.statusCode,400);assert.match(res.body.error,/Papier/);
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);assert.deepEqual(f.reads,[]);
    assert.deepEqual(f.validationInputs,[]);
  }
});

test('Production POST rejects an invalid image path before any read or write', async () => {
  for (const storage_path of ['another-tenant/r.jpg', 'synthetic-tenant/../another-tenant/r.jpg', 'synthetic-tenant/a%2f.jpg', 'https://example.org/r.jpg', { a:1 }]) {
    const f=fixture();const res=await f.invoke('post',{...body(),storage_path});
    assert.equal(res.statusCode,400);assert.match(res.body.error,/Dateipfad/);
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);assert.deepEqual(f.reads,[]);
  }
});

test('Production POST keeps a valid image path', async () => {
  const f=fixture();const res=await f.invoke('post',{...body(),storage_path:'synthetic-tenant/r.jpg'});
  assert.equal(res.statusCode,200);
  assert.equal(f.writes.find(q=>q.table==='prescriptions')?.value?.image_storage_path,'synthetic-tenant/r.jpg');
});

test('Production GET booking request document signs only paths in the own anfragen folder', async () => {
  for (const [dokument_pfad, status] of /** @type {Array<[string | null, number]>} */ ([
    ['synthetic-tenant/anfragen/r.pdf',200],[null,404],['another-tenant/anfragen/r.pdf',404],['synthetic-tenant/p/r.pdf',404],
    ['synthetic-tenant/anfragen/../../another-tenant/r.pdf',404],['synthetic-tenant/anfragen/%2e%2e/r.pdf',404]])) {
    /** @type {string[]} */ const signed=[];
    const supabase={
      from:(/** @type {string} */ table)=>{const q={select:()=>q,eq:()=>q,maybeSingle:async()=>({error:null,data:table==='profiles'
        ? {id:'synthetic-user',owner_id:'synthetic-tenant'} : {id:'r',owner_id:'synthetic-tenant',dokument_pfad,dokument_name:null}})};return q;},
      storage:{from:()=>({createSignedUrl:async(/** @type {string} */ p)=>{signed.push(p);return {data:{signedUrl:'signed'},error:null};}})},
    };
    const handler=productionHandler('get','/api/booking-request/:id/dokument',{supabase,istPraxisPfad,DOKUMENT_BUCKET:'patient-documents',bookingRequestApprovalLimiter:()=>{},console});
    /** @type {any} */ const res={statusCode:200,body:null,status(/** @type {number} */ c){this.statusCode=c;return this;},json(/** @type {any} */ v){this.body=v;return this;}};
    await handler({auth:{userId:'synthetic-user'},params:{id:'11111111-1111-4111-8111-111111111111'}},res);
    assert.equal(res.statusCode,status,String(dokument_pfad));
    assert.deepEqual(signed,status===200?[dokument_pfad]:[]);
  }
});

test('Production POST persists validated provenance beside fresh computed values', async () => {
  const f=fixture();const res=await f.invoke('post',body());
  assert.equal(res.statusCode,200);assert.equal(res.body.success,true);
  const row=f.writes.find(q=>q.table==='prescriptions')?.value;
  assert.ok(row);
  assert.deepEqual(row.computed,{...freshComputed,erfassung:provenance});
  assert.equal(row.owner_id,'synthetic-tenant');assert.equal(row.heilmittel_position,'78010');
  assert.equal(row.patient_id,'synthetic-patient');assert.equal(row.image_storage_path,null);
  assert.equal(f.doctors[0].options.quelle,'import');
  assert.equal(f.writes.filter(q=>q.table==='prescription_validations').length,1);
});

test('Production PATCH retains corrected provenance and replaces stale calculation', async () => {
  const old={id:'synthetic-rx',owner_id:'synthetic-tenant',rezeptart:'kassen',
    computed:{erfassung:{...provenance},gueltig_bis:'2000-01-01',obsolete_calculation:'remove me'}};
  const f=fixture({existing:old});const request=body();
  const res=await f.invoke('patch',request);
  assert.equal(res.statusCode,200);assert.equal(res.body.success,true);
  const write=f.writes.find(q=>q.table==='prescriptions');
  assert.ok(write?.value);
  assert.deepEqual(write.value.computed,{...freshComputed,erfassung:{...provenance,quelle:'barcode+korrigiert'}});
  assert.deepEqual(write.filters,[['id','synthetic-rx'],['owner_id','synthetic-tenant']]);
  assert.equal(f.doctors[0].options.quelle,'import');
  assert.equal(old.computed.erfassung.quelle,'barcode');
  assert.equal(f.writes.filter(q=>q.table==='prescription_validations').length,1);
});

test('Production PATCH rejects foreign tenant before doctor or prescription writes', async () => {
  const f=fixture({existing:{id:'synthetic-rx',owner_id:'another-tenant',computed:{erfassung:provenance}}});
  const res=await f.invoke('patch',body());
  assert.equal(res.statusCode,403);assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);
  assert.deepEqual(f.validationInputs,[]);
});

test('Production POST rejects a foreign patient before doctor or prescription writes', async () => {
  const f=fixture({foreignPatient:true});const request={...body(),patient_id:'foreign-patient'};
  const res=await f.invoke('post',request);
  assert.equal(res.statusCode,403);assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);
  assert.deepEqual(f.reads[0].filters,[['id','foreign-patient'],['owner_id','synthetic-tenant']]);
});

test('Production PATCH rejects unconfirmed metadata before doctor or prescription writes', async () => {
  const f=fixture({existing:{id:'synthetic-rx',owner_id:'synthetic-tenant'}});
  const res=await f.invoke('patch',body({...provenance,bestaetigt:false}));
  assert.equal(res.statusCode,400);assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);
});

test('Production PATCH of stored barcode rejects missing fresh confirmation before writes', async () => {
  const f=fixture({existing:{id:'synthetic-rx',owner_id:'synthetic-tenant',computed:{erfassung:provenance}}});
  const request=body();delete request.erfassung;
  const res=await f.invoke('patch',request);
  assert.equal(res.statusCode,400);assert.match(res.body.error,/erneut/);
  assert.deepEqual(f.writes,[]);assert.deepEqual(f.doctors,[]);
});

test('Production POST stores incomplete prescription as draft, never as confirmed', async () => {
  for (const validationOk of [true, false]) {
    const f=fixture({validationOk});const request={...body(),proceed_anyway:true};
    const res=await f.invoke('post',request);
    assert.equal(res.statusCode,200);assert.equal(res.body.status,'parsed');
    const row=f.writes.find(q=>q.table==='prescriptions')?.value;
  assert.ok(row);
    assert.equal(row.status,'parsed');assert.equal(row.confirmed_at,null);assert.equal(row.confirmed_by,null);
    assert.equal(row.krankenkasse_ik,null);
  }
});

test('Production POST cannot confirm a failed server validation without frontend warnings', async () => {
  const f=fixture({validationOk:false});const res=await f.invoke('post',body());
  assert.equal(res.statusCode,200);
  assert.equal(f.writes.find(q=>q.table==='prescriptions')?.value?.status,'parsed');
});

test('Production PATCH of draft confirms only a fresh clean save; warnings revoke readiness', async () => {
  for (const overridden of [true,false]) {
    const f=fixture({existing:{id:'synthetic-rx',owner_id:'synthetic-tenant',status:'parsed',abrechnung_status:'bereit'}});
    const res=await f.invoke('patch',{...body(),proceed_anyway:overridden});
    assert.equal(res.statusCode,200);
    const row=f.writes.find(q=>q.table==='prescriptions')?.value;
  assert.ok(row);
    assert.equal(row.status,overridden?'parsed':'confirmed');
    if(overridden) {assert.equal(row.abrechnung_status,null);assert.equal(row.confirmed_at,null);}
    else {assert.ok(row.confirmed_at);assert.equal(row.confirmed_by,'synthetic-user');}
  }
});

test('Production POST und PATCH validieren heilmittel_items und berechnen anzahl_einheiten neu', async () => {
  // 1. Ungültiges Format liefert 422
  const f1 = fixture();
  const b1 = body();
  const badReq = {
    ...b1,
    parsed: {
      ...b1.parsed,
      rezept: {
        ...b1.parsed.rezept,
        therapiebereich: 'podologie',
        heilmittel_items: [
          { code: '78010', einheiten: 6 },
          { code: '78020', einheiten: 6 },
        ],
      },
    },
  };
  const res1 = await f1.invoke('post', badReq);
  assert.equal(res1.statusCode, 422);
  assert.match(res1.body.error, /Physiotherapie und Ergotherapie/);

  // 2. Gültiges Format rechnet anzahl_einheiten = sum(einheiten) neu
  const f2 = fixture();
  const b2 = body();
  const goodReq = {
    ...b2,
    parsed: {
      ...b2.parsed,
      rezept: {
        ...b2.parsed.rezept,
        therapiebereich: 'physiotherapy',
        anzahl_einheiten: 999, // wird überschrieben
        heilmittel_items: [
          { code: 'X0501', einheiten: 6, doppelbehandlung: false },
          { code: 'X1201', einheiten: 6, doppelbehandlung: true },
        ],
      },
    },
  };
  const res2 = await f2.invoke('post', goodReq);
  assert.equal(res2.statusCode, 200);
  const row2 = f2.writes.find(q => q.table === 'prescriptions')?.value;
  assert.ok(row2);
  assert.equal(row2.anzahl_einheiten, 12);
  assert.equal(row2.heilmittel_items.length, 2);

  // 3. PATCH mit ungültigem Code liefert 422
  const f3 = fixture({ existing: { id: 'synthetic-rx', owner_id: 'synthetic-tenant', status: 'parsed' } });
  const b3 = body();
  const badPatchReq = {
    ...b3,
    parsed: {
      ...b3.parsed,
      rezept: {
        ...b3.parsed.rezept,
        heilmittel_items: [{ code: 'INVALID_LONG_CODE', einheiten: 6 }],
      },
    },
  };
  const res3 = await f3.invoke('patch', badPatchReq);
  assert.equal(res3.statusCode, 422);
});


// B-06 (Live-Gesamttest 10.12.2026): 136 Einheiten kamen durch — einmal mit heilmittel_items null
// (Maske, Tester-Fall: anzahl 136 / vorrangig 6), einmal ganz ohne heilmittel_items (API-Zweig).
test('Production POST und PATCH lehnen Einheiten außerhalb 1–60 ohne Schreiben ab (B-06)', async () => {
  const vorhanden = { existing: { id: 'synthetic-rx', owner_id: 'synthetic-tenant', status: 'parsed' } };
  /** @param {Record<string, any>} rezept */
  const mit = (rezept) => { const b = body(); return { ...b, parsed: { ...b.parsed, rezept: { ...b.parsed.rezept, ...rezept } } }; };
  for (const [methode, rezept] of /** @type {const} */ ([
    ['patch', { anzahl_einheiten: 136 }],
    ['patch', { anzahl_einheiten: 136, vorrangig_einheiten: 6, heilmittel_items: null }],
    ['post', { anzahl_einheiten: 136 }],
  ])) {
    const f = fixture(vorhanden);
    const res = await f.invoke(methode, mit(rezept));
    assert.equal(res.statusCode, 422, `${methode} ${JSON.stringify(rezept)}`);
    assert.match(res.body.error, /1 und 60/);
    // Neutest 10.12.: abgelehnt heißt GAR nichts geschrieben — auch kein neuer Patient
    // (body() sagt patient_neu) und kein Arzt im Register. Sonst legt jeder Speicherversuch
    // nach der 422 einen weiteren Patienten an.
    assert.deepEqual(f.writes.map(q => `${q.operation} ${q.table}`), [], `${methode} ${JSON.stringify(rezept)}`);
    assert.equal(f.doctors.length, 0, `${methode}: Arzt vor der Prüfung angelegt`);
  }
  const ok = fixture(vorhanden);
  assert.equal((await ok.invoke('patch', mit({ anzahl_einheiten: 6 }))).statusCode, 200);
  assert.equal(ok.writes.find(q => q.table === 'prescriptions')?.value?.anzahl_einheiten, 6);
});

test('Production confirm/PATCH persist explicit discharge states and preserve omitted pair', async () => {
  for (const method of /** @type {const} */ (['post', 'patch'])) {
    for (const pair of /** @type {Array<Record<string, any>>} */ ([{}, { entlassmanagement: null, entlassungsdatum: null },
      { entlassmanagement: false, entlassungsdatum: null },
      { entlassmanagement: true, entlassungsdatum: '2026-10-06' }])) {
      const f = fixture({ existing: { id:'synthetic-rx', owner_id:'synthetic-tenant', rezeptart:'kassen' } });
      const request = body(); Object.assign(request.parsed.rezept, pair);
      const response = await f.invoke(method, request);
      assert.equal(response.statusCode, 200);
      const row = f.writes.find(w => w.table === 'prescriptions')?.value;
      assert.ok(row);
      for (const key of ['entlassmanagement', 'entlassungsdatum']) {
        assert.equal(Object.hasOwn(row, key), Object.hasOwn(pair, key));
        if (Object.hasOwn(pair, key)) assert.equal(row[key], pair[key]);
      }
    }
  }
});

test('Production confirm/PATCH reject invalid discharge facts before IO', async () => {
  for (const method of /** @type {const} */ (['post', 'patch'])) {
    for (const pair of /** @type {Array<Record<string, any>>} */ ([{ entlassmanagement: 'false', entlassungsdatum: null },
      { entlassmanagement: true, entlassungsdatum: '2026-02-30' },
      { entlassmanagement: false, entlassungsdatum: '2026-10-06' }])) {
      const f = fixture(); const request = body(); Object.assign(request.parsed.rezept, pair);
      const response = await f.invoke(method, request);
      assert.equal(response.statusCode, 422);
      assert.equal(response.body.code, 'ENTLASSDATEN_UNGUELTIG');
      assert.deepEqual(f.writes, []); assert.deepEqual(f.doctors, []); assert.deepEqual(f.reads, []);
    }
  }
});


test('Production confirm/PATCH return controlled422 for effective stored discharge conflict', async () => {
  for (const method of /** @type {const} */ (['post', 'patch'])) {
    const f = fixture({ existing: {id:'synthetic-rx',owner_id:'synthetic-tenant',rezeptart:'kassen'},
      prescriptionError: {code:'23514',message:'violates check constraint prescriptions_entlassmanagement_datum_check'} });
    const response = await f.invoke(method, body());
    assert.equal(response.statusCode, 422);
    assert.equal(response.body.code, 'ENTLASSDATEN_UNGUELTIG');
    assert.equal(f.writes.some(w => w.table === 'prescription_validations'), false);
  }
});

test('Production POST und PATCH lehnen bei Ergotherapie vier vorrangige Heilmittel ab', async () => {
  const items = ['54102', '54103', '54104', '54105'].map(code => ({ code, einheiten: 2 }));
  for (const methode of /** @type {const} */ (['post', 'patch'])) {
    const f = fixture({ existing: { id: 'synthetic-rx', owner_id: 'synthetic-tenant', status: 'parsed', therapie_bereich: 'ergo' } });
    const b = body();
    const res = await f.invoke(methode, { ...b, parsed: { ...b.parsed, rezept: { ...b.parsed.rezept, therapiebereich: 'ergo', diagnosegruppe: 'EN1', heilmittel_items: items } } });
    assert.equal(res.statusCode, 422, methode);
    assert.match(res.body.error, /Maximal 3/);
    assert.deepEqual(f.writes, []);
  }
});

test('Ergo: gesperrte Positionen werden weder angelegt noch geändert, in keinem Positionsfeld', async () => {
  const ergo = (/** @type {Record<string, any>} */ felder) => {
    const b = body();
    b.parsed.rezept = { therapiebereich:'ergotherapie', heilmittel:'MFB', anzahl_einheiten:6, diagnosegruppe:'EN2', icd10:'G81.0', ...felder };
    return b;
  };
  const zeile = (/** @type {string} */ code) => [{ code, name:'Testleistung', einheiten:6 }];
  const existing = { id:'synthetic-rx', owner_id:'synthetic-tenant', status:'parsed', therapie_bereich:'ergo' };
  for (const [felder, code] of /** @type {Array<[Record<string, any>, string]>} */ ([
    [{ heilmittel_position:'X4122' }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    [{ heilmittel_position:' x4122 ' }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    [{ heilmittel_position:'54162', is_blanko:true }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    [{ heilmittel_position:'54503', is_blanko:true }, 'POSITION_54503_ALTFALL'],
    [{ heilmittel_position:'X4142' }, 'ERGO_VERTRAG_GEMISCHT'],
    [{ heilmittel_position:'X4102', is_blanko:true }, 'ERGO_VERTRAG_GEMISCHT'],
    [{ heilmittel_position:'X4102', heilmittel_items:zeile('X4122') }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    [{ heilmittel_position:'X4102', ergaenzend_position:'54122' }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    [{ therapiebereich:undefined, heilmittel_position:'X4122' }, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
  ])) for (const method of /** @type {const} */ (['post', 'patch'])) {
    if (method === 'post' && 'therapiebereich' in felder) continue;   // Neuanlage ohne Bereich fragt den Praxissektor, siehe rezept-felder.test.js
    const f = fixture({ existing });
    const res = await f.invoke(method, ergo(felder));
    assert.deepEqual([res.statusCode, res.body.code], [422, code], `${method} ${JSON.stringify(felder)}`);
    assert.deepEqual(f.writes, []); assert.equal(f.doctors.length, 0);
  }
  for (const felder of [{ heilmittel_position:'X4102' }, { heilmittel_position:'X4102', heilmittel_items:zeile('X4102') }, { is_blanko:true }, { is_blanko:true, heilmittel_position:'X4142' }]) {
    for (const method of /** @type {const} */ (['post', 'patch'])) {
      const f = fixture({ existing });
      const res = await f.invoke(method, ergo(felder));
      assert.equal(res.statusCode, 200, `${method} ${JSON.stringify(felder)}: ${JSON.stringify(res.body)}`);
    }
  }
});

test('Ergo PATCH: geprüft wird der Stand nach dem Speichern (Zeilen bleiben ohne Angabe, Position und Blanko-Haken werden ersetzt)', async () => {
  const zeile = (/** @type {string} */ code) => [{ code, name:'Testleistung', einheiten:6 }];
  const rufe = async (/** @type {Record<string, any>} */ gespeichert, /** @type {Record<string, any>} */ felder) => {
    const b = body();
    b.parsed.rezept = { therapiebereich:'ergotherapie', heilmittel:'MFB', anzahl_einheiten:6, diagnosegruppe:'EN2', icd10:'G81.0', ...felder };
    const f = fixture({ existing: { id:'synthetic-rx', owner_id:'synthetic-tenant', status:'parsed', therapie_bereich:'ergo',
      heilmittel_position:null, ergaenzend_position:null, heilmittel_items:null, is_blanko:false, ...gespeichert } });
    const res = await f.invoke('patch', b);
    if (res.statusCode !== 200) { assert.deepEqual(f.writes, []); assert.equal(f.doctors.length, 0); }
    return [res.statusCode, res.body.code];
  };
  const GEMISCHT = [422, 'ERGO_VERTRAG_GEMISCHT']; const TELE = [422, 'TELEMEDIZIN_NICHT_ABRECHENBAR']; const OK = [200, undefined];
  const faelle = /** @type {Array<[string, Record<string, any>, Record<string, any>, any[]]>} */ ([
    ['Blanko an, § 125-Zeilen bleiben', { heilmittel_items:zeile('X4102') }, { is_blanko:true }, GEMISCHT],
    ['Blanko aus, § 125a-Zeilen bleiben', { heilmittel_items:zeile('X4142'), is_blanko:true }, { is_blanko:false }, GEMISCHT],
    ['Blanko-Haken fehlt und wird geleert, § 125a-Zeilen bleiben', { heilmittel_items:zeile('X4142'), is_blanko:true }, {}, GEMISCHT],
    ['neue Position neben alter gesperrter Zeile', { heilmittel_items:zeile('X4122') }, { heilmittel_position:'X4103' }, TELE],
    ['Zeilen ausdrücklich ersetzt', { heilmittel_items:zeile('X4102') }, { is_blanko:true, heilmittel_items:zeile('X4142') }, OK],
    ['Zeilen ausdrücklich geleert', { heilmittel_items:zeile('X4102') }, { is_blanko:true, heilmittel_items:null }, OK],
    ['gespeicherte Position wird geleert, zählt also nicht', { heilmittel_position:'54102' }, { is_blanko:true }, OK],
    ['unveränderte Telemedizin-Position, nur Arzt', { heilmittel_position:'54122' }, { heilmittel_position:'X4122' }, OK],
    ['unveränderte Telemedizin-Zeile ohne Angabe, nur Arzt', { heilmittel_position:'54122', heilmittel_items:zeile('X4122') }, {}, OK],
    ['unveränderte Mischung', { heilmittel_position:'54102', heilmittel_items:zeile('X4102'), is_blanko:true }, { heilmittel_position:'54102', is_blanko:true }, OK],
    ['gleiche Position, aber Blanko-Haken neu', { heilmittel_position:'54122' }, { heilmittel_position:'54122', is_blanko:true }, TELE],
    ['andere gesperrte Position', { heilmittel_position:'54122' }, { heilmittel_position:'54503' }, [422, 'POSITION_54503_ALTFALL']],
    ['gespeicherter Bereich gilt, nicht der mitgeschickte', { heilmittel_items:zeile('X4102') }, { therapiebereich:'physio', is_blanko:true }, GEMISCHT],
    ['Physio bleibt frei', { therapie_bereich:'physio', heilmittel_items:zeile('X4122') }, { therapiebereich:'physio', is_blanko:true }, OK],
  ]);
  for (const [name, gespeichert, felder, soll] of faelle) assert.deepEqual(await rufe(gespeichert, felder), soll, name);
});

test('Ergo PATCH liest die gespeicherten Positionsfelder und den Blanko-Haken mit', () => {
  const route = source.slice(source.indexOf("app.patch('/api/rezept/:id'"));
  const select = route.match(/\.from\('prescriptions'\)\s*\.select\('([^']+)'\)/)?.[1] || '';
  for (const feld of ['heilmittel_position', 'ergaenzend_position', 'heilmittel_items', 'is_blanko', 'therapie_bereich']) assert.match(select, new RegExp(`\\b${feld}\\b`), feld);
});

// ── Therapiebereich: gespeichert wird physio|podo|stimme|ergo|ernaehrung (COMMENT in db/SCHEMA.sql) ──

/** @param {Record<string, any>} rezept */
const mitRezept = (rezept) => { const b = body(); Object.assign(b.parsed.rezept, rezept); return b; };

test('Production POST übersetzt bekannte Schreibweisen des Therapiebereichs', async () => {
  for (const [roh, erwartet] of [
    ['physio', 'physio'], ['ergo', 'ergo'], ['podo', 'podo'], ['stimme', 'stimme'], ['ernaehrung', 'ernaehrung'],
    ['logo', 'stimme'], ['logopaedie', 'stimme'], ['Logopädie', 'stimme'],
    ['physiotherapy', 'physio'], ['ergotherapie', 'ergo'], ['podologie', 'podo'],
    // Alt-Sektor der Praxis: der CSV-Import schickt ihn mit. Physio wie `fachbereichAusSektor('praxis')`.
    ['praxis', 'physio'], ['Praxis', 'physio'],
    [undefined, null], [null, null], ['', null],
  ]) {
    const f = fixture();
    // Ohne Heilmittel fragt der Weg ohne Bereich nicht nach dem Sektor der Praxis.
    const b = mitRezept({ therapiebereich: roh, heilmittel: null });
    assert.equal((await f.invoke('post', b)).statusCode, 200, String(roh));
    assert.equal(f.writes.find(q => q.table === 'prescriptions')?.value?.therapie_bereich, erwartet, String(roh));
  }
});

test('Production POST lehnt einen unbekannten Therapiebereich ab, bevor etwas geschrieben wird', async () => {
  for (const roh of ['quatsch', 'praxis2', 'constructor', 7, { a: 1 }]) {
    const f = fixture();
    const res = await f.invoke('post', mitRezept({ therapiebereich: roh }));
    assert.equal(res.statusCode, 422, String(roh));
    assert.equal(res.body.code, 'THERAPIEBEREICH_UNBEKANNT');
    assert.match(res.body.error, /Therapiebereich/);
    assert.deepEqual(f.writes, []); assert.deepEqual(f.doctors, []); assert.deepEqual(f.reads, []);
  }
});

test('Logo-Import: von der CSV-Zeile bis zum gespeicherten Datensatz', async () => {
  // Über den Pfad geladen, damit der Typecheck die Browserdateien nicht mitprüft.
  const modul = (/** @type {string} */ name) => import(new URL(`../../module/${name}`, import.meta.url).href);
  const { pruefeVerordnungen, voRumpf, voImportSchluessel, codesAusVerordnung, VO_SPALTEN } = await modul('verordnung-import.js');
  const { leseCsv, ordneSpaltenZu } = await modul('patienten-import.js');
  const { LOGO_GKV_KATALOG } = await modul('ergo-logo-gkv-katalog.js');
  const csv = 'Nachname;Vorname;Geburtsdatum;Versichertennummer;IK Krankenkasse;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Frequenz\n'
    + 'Muster;Erika;01.02.1950;A123456780;104212505;15.10.2026;123456601;123456700;SP1;F80.1;X3103;10;1x wöchentlich\n';
  const [zeile] = pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], VO_SPALTEN), {
    patienten: [{ id: 'synthetic-patient', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01' }],
    heute: '2026-10-20', bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG,
  }).zeilen;
  assert.deepEqual(zeile.fehler, []);

  const f = fixture();
  const res = await f.invoke('post', voRumpf(zeile.verordnung, '2026-10-20'));
  assert.equal(res.statusCode, 200);
  const row = f.writes.find(q => q.table === 'prescriptions')?.value;
  assert.ok(row);
  assert.equal(row.therapie_bereich, 'stimme');
  assert.equal(row.heilmittel_position, '33103');
  assert.equal(row.anzahl_einheiten, 10);
  // Der nächste Import erkennt genau diese Zeile wieder.
  assert.equal(voImportSchluessel({
    patientId: row.patient_id, ausstellungsdatum: row.ausstellungsdatum, codes: codesAusVerordnung(row),
    lanr: row.doctor_lanr, dg: row.diagnosegruppe, bereich: row.therapie_bereich,
  }), zeile.schluessel);
});

test('CSV-Import einer Praxis mit Alt-Sektor „praxis“ wird als Physio gespeichert statt mit 422 abgelehnt', async () => {
  const modul = (/** @type {string} */ name) => import(new URL(`../../module/${name}`, import.meta.url).href);
  const { pruefeVerordnungen, voRumpf, VO_SPALTEN } = await modul('verordnung-import.js');
  const { leseCsv, ordneSpaltenZu } = await modul('patienten-import.js');
  const csv = 'Nachname;Vorname;Geburtsdatum;Versichertennummer;IK Krankenkasse;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Frequenz\n'
    + 'Muster;Erika;01.02.1950;A123456780;104212505;15.10.2026;123456601;123456700;WS;M54.5;X0501;6;1x wöchentlich\n';
  const [zeile] = pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], VO_SPALTEN), {
    patienten: [{ id: 'synthetic-patient', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01' }],
    heute: '2026-10-20', bereich: 'praxis',
  }).zeilen;
  const rumpf = voRumpf(zeile.verordnung, '2026-10-20');
  assert.equal(rumpf.parsed.rezept.therapiebereich, 'physio', 'der Import schickt den Namen, der gespeichert wird');
  for (const therapiebereich of ['physio', 'praxis']) {   // 'praxis' schickt eine noch offene ältere Seite
    const f = fixture();
    assert.equal((await f.invoke('post', { ...rumpf, parsed: { ...rumpf.parsed, rezept: { ...rumpf.parsed.rezept, therapiebereich } } })).statusCode, 200);
    const row = f.writes.find(q => q.table === 'prescriptions')?.value;
    assert.equal(row?.therapie_bereich, 'physio', therapiebereich);
    assert.equal(row?.anzahl_einheiten, 6);
  }
});

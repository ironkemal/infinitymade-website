// Führt die echten Handler aus server.js mit nachgebauter Datenbank aus.
// Gemeinsam für rezept-erfassung-routes.test.js und ergo-vier-wege.test.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hinweiseFuerPatch, pruefeAltsystemVermerk } from './altsystem-vermerk.js';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
  rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
  ermittleGueltigBis, therapieBereichAusRezept } from './rezept-felder.js';
import { itemsMitDeckel, itemsNachAenderung, mengenDeckel } from './mengendeckel.js';
import { mitGespeicherterBestaetigung, passeAnTermineAn } from './mengen-klaerung.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { pruefeSchienenEingabe, istFehlendeSchienenSpalte, istFestschreibungSchienenFehler } from './ergo-schiene.js';
import { istPraxisPfad } from './storage-pfad.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn, leitetBeginnAb } from './behandlungsbeginn.js';

export const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
export const freshComputed = { gueltig_bis:'2026-12-01', total_bonuses_eur:0 };

/**
 * @param {'post' | 'patch' | 'get'} method
 * @param {string} route
 * @param {Record<string, unknown>} dependencies
 * @returns {(req: any, res: any) => Promise<void>}
 */
export function productionHandler(method, route, dependencies) {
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

/** Den neuen Stand vergibt die Datenbank (Trigger `prescriptions_updated_at`), nicht der Server. */
export const NEUER_STAND = '2026-12-27T10:00:00.654321+00:00';

/**
 * @param {{
 *   existing?: Record<string, any> | null,
 *   foreignPatient?: boolean,
 *   validationOk?: boolean,
 *   prescriptionError?: { code?: string, message?: string } | null,
 *   standBeimSchreiben?: string | null,
 *   computed?: Record<string, any>,
 * }} [opts] standBeimSchreiben: `updated_at`, wenn seit dem Lesen jemand anders gespeichert hat; 'weg' = Zeile gibt es nicht mehr
 */
export function fixture({ existing, foreignPatient=false, validationOk=true, prescriptionError=null, standBeimSchreiben=existing?.updated_at, computed=freshComputed } = {}) {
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
      /** @param {string} key @param {unknown} value */
      is(key, value) { query.filters.push([key,value]);return this; },
      ilike() { return this; }, limit() { return this; }, or() { return this; }, in() { return this; },
      single() { return this; }, maybeSingle() { return this; },
      /** @param {(v: any) => any} resolve @param {(e: any) => any} reject */
      then(resolve, reject) {
        try {
          let data;
          if(query.operation==='select') {
            reads.push(query);
            // Gelesen wird vor dem ersten Schreiben der alte Stand, danach der inzwischen gespeicherte.
            if(table==='prescriptions') data=!existing || (writes.some(w=>w.table==='prescriptions') && standBeimSchreiben==='weg') ? null
              : writes.some(w=>w.table==='prescriptions') ? {...existing,updated_at:standBeimSchreiben} : existing;
            else if(table==='leads') data=foreignPatient ? null : {id:'synthetic-patient'};
            // Erbrachte Sitzungen liest nur Ergo/Logo; bei Physio und Podologie bleibt es ein unerwarteter Zugriff.
            else if(table==='prescription_sessions' && leitetBeginnAb(existing?.therapie_bereich)) data=[];
            else throw new Error(`Unexpected read: ${table}`);
          } else if(table==='leads') data={id:'synthetic-patient'};
          else if(table==='prescriptions' && query.operation==='insert') data={id:'synthetic-rx',updated_at:NEUER_STAND};
          else if(table==='prescriptions') {
            const stand=/** @type {any[]} */ (query.filters).find(([k])=>k==='updated_at');
            data=standBeimSchreiben==='weg' || (stand && (stand[1] ?? null)!==(standBeimSchreiben ?? null)) ? [] : [{id:'synthetic-rx',updated_at:NEUER_STAND}];
          }
          else if(table==='prescription_validations') data=null;
          else throw new Error(`Unexpected write: ${table}`);
          return Promise.resolve({data,error:table==='prescriptions' && query.operation!=='select' ? prescriptionError : null}).then(resolve,reject);
        } catch(error) {return Promise.reject(error).then(resolve,reject);}
      },
    };
    return chain;
  } };
  const dependencies = {
    supabase, mengenDeckel, istPraxisPfad, hinweiseFuerPatch, pruefeAltsystemVermerk, validiereBarcodeErfassung, computedMitErfassung,
    heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
    rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
    ermittleGueltigBis, therapieBereichAusRezept,
    statusAusAbrechnungStatus, normalisiereGeschlecht, pruefeHeilmittelItems, pruefeSchienenEingabe, istFehlendeSchienenSpalte, istFestschreibungSchienenFehler, rezeptEingabe, abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn, itemsMitDeckel, itemsNachAenderung, mitGespeicherterBestaetigung, passeAnTermineAn,
    kostentraegerIkAufloesen:async()=>null,
    /** @param {unknown} _db @param {string} tenantId @param {unknown} input @param {Record<string, any>} options */
    resolveOrCreateArzt:async(_db, tenantId, input, options)=>{
      doctors.push({tenantId,input,options});return {id:'synthetic-doctor'};
    },
    /** @param {unknown} input */
    validateRezept:input=>{
      validationInputs.push(input);
      return {ok:validationOk,computed:{...computed},warnings:[],blockers:validationOk?[]:[{code:'MISSING_FIELD'}]};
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

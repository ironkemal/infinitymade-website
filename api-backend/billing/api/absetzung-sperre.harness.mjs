// Testaufbau für absetzung-sperre.route.test.js: echte Router (Abrechnung und Verordnungsstatus) und echtes
// Supabase-SDK gegen ein zustandsbehaftetes PostgREST im Speicher. Alle Daten sind erfunden.
import express from 'express';
import { once } from 'node:events';
import { createHash } from 'node:crypto';

process.env.SUPABASE_URL = 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;

/** `ohneMandant` sammelt Änderungen an Beleg oder Verordnung ohne owner_id-Filter (die Belegnummer alter Wege ausgenommen).
 * `stoerung` lässt einen Aufruf scheitern (Rückgabe = Fehlertext), `maxZeilen` ist die Antwortgrenze von PostgREST.
 * `abfragen` hält je Lesezugriff Tabelle und `select` fest (der Speicher liefert immer ganze Zeilen). `nutzer` ist angemeldet, `rpc` bildet einzelne Datenbankfunktionen nach (Rückgabe `{ fehler }` = Ablehnung).
 * @type {{ db: Record<string, any[]>, nummern: number, dateien: Record<string, Buffer>, geschrieben: string[], n: number, maxZeilen: number, ohneMandant: string[],
 *   abfragen: string[], nutzer: string, rpc: Record<string, (args: any) => any>,
 *   stoerung: null | ((methode: string, tabelle: string, daten: any) => any) }} (`stoerung` darf warten: ein Promise hält den Aufruf auf) */
export const lage = { db: {}, nummern: 0, dateien: {}, geschrieben: [], n: 0, maxZeilen: 1000, ohneMandant: [], abfragen: [], nutzer: 'inhaber', rpc: {}, stoerung: null,
  /** Vorher eingereichte Originaldateien; getrennt von `dateien`, damit „nichts hochgeladen" prüfbar bleibt. */
  originale: /** @type {Record<string, Buffer>} */ ({}) };
const KOPF_FELDER = ['storage_path', 'dta_sha256', 'signed_storage_path', 'signed_sha256', 'signed_at', 'signed_by_cert_thumbprint', 'encrypted_storage_path',
  'encrypted_sha256', 'verschluesselt_am', 'verschluesselt_fuer_fingerprint', 'verschluesselung_hinweis', 'zaa_uploaded_at', 'paid_at', 'auftragsdatei_path', 'begleitzettel_path'];

/** @param {any} body @param {number} [status] */
const json = (body, status = 200) => new Response(body === null ? 'null' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/**
 * Seit SK1 liest die Korrektur die Ursprungsangaben aus der gespeicherten Datei. Belege, die ein Test ohne Datei anlegt,
 * bekommen beim Lesen eine knappe Originaldatei (nur die Segmente, die gelesen werden). Die Kopffelder dafür hängen nur am
 * gelesenen Abbild, der gespeicherte Stand bleibt, wie der Test ihn angelegt hat.
 * @param {any} a @returns {any}
 */
function mitOriginal(a) {
  if (!a || a.storage_path || !a.rechnungsnummer) return a;
  const abId = a.id;
  const komma = (/** @type {number} */ n) => Number(n).toFixed(2).replace('.', ',');
  const datum = String(a.created_at || '2026-10-01').slice(0, 10).replaceAll('-', '');
  const text = lage.db.abrechnung_zeile.filter(z => z.abrechnung_id === abId).map((z, n) => [
    `UNH+${n + 1}+SLLA:21:0:0`, 'FKT+01++441234561+108310400+108310400+441234561', `REC+${a.rechnungsnummer}:${z.einzel_rechnungsnummer}+${datum}+1`,
    `INV+A123456780+10000++${z.belegnummer}`, 'ZHE+123456700+123456601+20260825+3',
    `EHE+${{ podo: '71', ergo: '26', logo: '23', stimme: '23' }[z.therapie_bereich] || '22'}:00501+20501+1,00+${komma(z.brutto_eur)}+20260901+0,00`, `BES+${komma(z.brutto_eur)}`, `UNT+8+${n + 1}`,
  ].map(x => `${x}'`).join('')).join('');
  const bytes = Buffer.from(text, 'latin1');
  const owner_id = a.owner_id || 'inhaber';
  const storage_path = `${owner_id}/original/${abId}.dta`;
  lage.originale[`abrechnungen/${storage_path}`] = bytes;
  return { ...a, owner_id, storage_path, dta_sha256: createHash('sha256').update(bytes).digest('hex') };
}

/** PostgREST-Filter: eq, neq, in, is — mehr brauchen diese Wege nicht. Unbekanntes fällt laut auf.
 * @param {any} z @param {string} feld @param {string} ausdruck */
function passt(z, feld, ausdruck) {
  const wert = z[feld] ?? null;
  const nicht = ausdruck.startsWith('not.');
  const a = nicht ? ausdruck.slice(4) : ausdruck;
  const op = a.slice(0, a.indexOf('.')), arg = a.slice(op.length + 1);
  /** @type {boolean} */ let r;
  if (op === 'eq') r = wert !== null && String(wert) === arg;
  else if (op === 'neq') r = wert !== null && String(wert) !== arg;
  else if (op === 'is') r = arg === 'null' ? wert === null : String(wert) === arg;
  else if (op === 'in') r = wert !== null && arg.slice(1, -1).split(',').map(x => x.replace(/^"|"$/g, '')).includes(String(wert));
  else if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte') r = true;
  else throw new Error(`Filter ${feld}=${ausdruck} nicht nachgebildet`);
  return nicht ? !r : r;
}

/** `or=(a.is.null,b.in.(x,y))`: an den Kommas außerhalb von Klammern trennen. @param {any} z @param {string} ausdruck */
const passtOder = (z, ausdruck) => ausdruck.slice(1, -1).split(/,(?![^(]*\))/).some(teil => {
  const punkt = teil.indexOf('.');
  return passt(z, teil.slice(0, punkt), teil.slice(punkt + 1));
});

/** Die Prüfregeln aus db/SCHEMA.sql, an denen dieser Umbau scheitern kann. @param {string} t @param {any} z */
function verletzt(t, z) {
  const b = z.absetzung_betrag ?? null;
  if (t === 'prescriptions' && b !== null && !(b > 0 && ['teilabsetzung', 'rejected'].includes(z.abrechnung_status))) return 'prescriptions_absetzung_betrag_check';
  if (t === 'prescriptions' && z.abrechnung_status === 'teilabsetzung' && b === null) return 'prescriptions_teilabsetzung_braucht_betrag';
  if (t === 'abrechnung_zeile') {
    const a = Number(z.absetzung_eur ?? 0);
    if (a < 0 || (z.herkunft !== 'rekonstruiert' && a > Number(z.netto_eur))) return 'abrechnung_zeile_absetzung_betrag';
    if (a !== 0 && !String(z.absetzung_grund ?? '').trim()) return 'abrechnung_zeile_absetzung_grund';
  }
  return null;
}

globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const methode = options.method || 'GET';
  const kopf = new Headers(options.headers);
  if (url.pathname === '/auth/v1/user') return json({ id: lage.nutzer, aud: 'authenticated' });
  if (url.pathname.startsWith('/rest/v1/rpc/')) {
    const name = url.pathname.split('/').pop();
    if (Object.hasOwn(lage.rpc, String(name))) {
      const r = lage.rpc[String(name)](JSON.parse(options.body || '{}'));
      return r?.fehler ? json(r.fehler, 409) : json(r);
    }
    if (/naechste_/.test(String(name))) { lage.nummern++; return json(name === 'naechste_transfernummer' ? 7 : 42); }
    return json(1);
  }
  if (url.pathname.startsWith('/storage/v1/object/')) {
    const pfad = decodeURIComponent(url.pathname.slice('/storage/v1/object/'.length));
    if (methode === 'POST' || methode === 'PUT') {
      let roh = options.body;
      if (roh instanceof FormData) roh = [...roh.values()].find(v => typeof v !== 'string');
      lage.dateien[pfad] = roh instanceof Blob ? Buffer.from(await roh.arrayBuffer()) : Buffer.from(roh);
    }
    const vorhanden = lage.dateien[pfad] || lage.originale[pfad];
    if (methode === 'GET') return vorhanden ? new Response(new Uint8Array(vorhanden)) : json({ message: 'fehlt' }, 404);
    if (methode === 'DELETE') for (const p of JSON.parse(options.body).prefixes) delete lage.dateien[`${pfad}/${p}`];
    return methode === 'DELETE' ? json([]) : json({ Key: pfad, path: pfad });
  }
  const t = url.pathname.replace('/rest/v1/', '');
  const zeilen = (lage.db[t] ||= []);
  if (methode === 'GET') lage.abfragen.push(`GET ${t} ${url.searchParams.get('select')}`);
  const filter = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'offset', 'columns', 'on_conflict', 'or'].includes(k));
  const oder = url.searchParams.getAll('or');
  const einzeln = kopf.get('accept')?.includes('vnd.pgrst.object');
  /** @param {any[]} l */
  const antwort = (l) => einzeln
    ? (l.length === 1 ? json(l[0]) : json({ code: 'PGRST116', message: 'no rows', details: `The result contains ${l.length} rows` }, 406))
    : json(l);
  const stoerung = await lage.stoerung?.(methode, t, options.body ? JSON.parse(options.body) : null);
  if (stoerung) return json({ code: 'XX000', message: stoerung }, 500);
  if (methode === 'POST') {
    const neu = [].concat(JSON.parse(options.body)).map((/** @type {any} */ z) => ({ id: `neu-${++lage.n}`, created_at: '2026-12-20T09:00:00Z', updated_at: '2026-12-20T09:00:00Z', ...z }));
    if (t === 'abrechnung') for (const z of neu) for (const f of KOPF_FELDER) z[f] ??= null;
    if (t !== 'data_access_log') lage.geschrieben.push(`POST ${t}`);
    // Primärschlüssel der Abrechnung: die Nachforderung vergibt ihre Kennung selbst.
    if (t === 'abrechnung' && neu.some((/** @type {any} */ z) => zeilen.some(x => x.id === z.id))) return json({ code: '23505', message: 'abrechnung_pkey' }, 409);
    for (const z of neu) { const v = verletzt(t, z); if (v) return json({ code: '23514', message: v }, 400); }
    zeilen.push(...neu);
    return antwort(structuredClone(neu));
  }
  const treffer = zeilen.filter(z => filter.every(([f, a]) => passt(z, f, a)) && oder.every(a => passtOder(z, a)));
  if (methode === 'PATCH') {
    const patch = JSON.parse(options.body);
    lage.geschrieben.push(`PATCH ${t}`);
    if (['prescriptions', 'abrechnung_zeile'].includes(t) && !url.searchParams.has('owner_id') && !('belegnummer' in patch)) lage.ohneMandant.push(JSON.stringify(patch));
    for (const z of treffer) { const v = verletzt(t, { ...z, ...patch }); if (v) return json({ code: '23514', message: v }, 400); }
    for (const z of treffer) Object.assign(z, patch);
    return antwort(structuredClone(treffer));
  }
  if (methode === 'DELETE') { lage.geschrieben.push(`DELETE ${t}`); lage.db[t] = zeilen.filter(z => !treffer.includes(z)); return antwort(treffer); }
  const ab = Number(url.searchParams.get('offset') || 0);
  const aus = structuredClone(treffer.slice(ab, ab + Math.min(Number(url.searchParams.get('limit') || Infinity), lage.maxZeilen)));
  if (t === 'abrechnung_zeile') for (const z of aus) z.abrechnung = structuredClone(mitOriginal(lage.db.abrechnung.find(a => a.id === z.abrechnung_id)) ?? null);
  return antwort(aus);
});

const { default: router } = await import('./abrechnung.routes.js');
const { default: statusRouter } = await import('./verordnung-status.routes.js');
const app = express();
app.use(express.json({ limit: '256kb' }), router, statusRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
export const schliessen = async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); };

/** @param {string} methode @param {string} pfad @param {any} [body] @returns {Promise<{ status: number, body: any }>} */
export async function rufe(methode, pfad, body) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, {
    method: methode, headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}

const KASSE = '108310400', KARTE = '108310400', DAS = '661430035';
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Praxis Muster',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Musterstadt', phone: '0123', ik_number: '441234561', sector: 'physiotherapy' };
const LEAD = { id: 'p', first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000',
  patientennummer: 7, street: 'Teststr. 1', plz: '12345', city: 'Musterstadt' };
const RX = { owner_id: 'inhaber', patient_id: 'p', arzt_id: 'a', status: 'billed', rezeptart: 'kassen', zuzahlung_befreit: false, entlassmanagement: false, kostentraeger_ik: KASSE,
  krankenkasse_ik: KARTE, versichertennummer: 'A123456780', ausstellungsdatum: '2026-08-25', abrechnung_id: 'ab-alt', abrechnung_status: 'rejected',
  absetzung_betrag: null, absetzung_grund: null, extern_abgerechnet_am: null, leads: LEAD, aerzte: { id: 'a', arzt_name: 'Dr. Muster', lanr: '123456601', bsnr: '123456700' } };
const TAGE = ['2026-09-01', '2026-09-08', '2026-09-15'];

/** Fall aus dem gkv-302-Befund 12.5: drei Termine KG (20501), 88,89 € brutto, 18,88 € Zuzahlung, 70,01 € Kassenanteil.
 * @param {string} id */
export const physioVerordnung = (id) => ({ ...structuredClone(RX), id, therapie_bereich: 'physio', heilmittel: 'KG', heilmittel_position: '20501', anzahl_einheiten: 3,
  icd10: 'M54.5', diagnosegruppe: 'WS', frequenz: '1x pro Woche', therapiefrequenz: '1', frequenz_min: 1, frequenz_max: 2, leitsymptomatik: 'a',
  prescription_sessions: TAGE.map((t, i) => ({ id: `${id}-s${i}`, session_number: i + 1, status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0, ergaenzend_erbracht: false, bookings: null })) });
/** @param {string} id */
export const podoVerordnung = (id) => ({ ...structuredClone(RX), id, therapie_bereich: 'podo', heilmittel: 'Podologische Komplexbehandlung', heilmittel_position: '78010', anzahl_einheiten: 3,
  icd10: 'E11.74', diagnosegruppe: 'DF', leitsymptomatik: 'c', prescription_sessions: [] });

/** Eine eingereichte und von der Kasse abgesetzte Zeile. @param {any} rx @param {any} [extra] */
export const zeileZu = (rx, extra = {}) => ({ id: `z-${rx.id}`, owner_id: 'inhaber', business_id: null, abrechnung_id: 'ab-alt', prescription_id: rx.id, therapie_bereich: rx.therapie_bereich,
  kostentraeger_ik: KASSE, karten_ik: KARTE, belegnummer: `B-${rx.id}`, einzel_rechnungsnummer: '1', herkunft: 'einreichung', status: 'abgesetzt', brutto_eur: 88.89, zuzahlung_eur: 18.88, netto_eur: 70.01,
  absetzung_eur: 0, absetzung_grund: 'Datenfehler', absetzung_am: '2026-11-02', leistungen: [], sort_order: 0, ...extra });

/** @param {any[]} verordnungen @param {any[]} zeilen */
export function stelle(verordnungen, zeilen) {
  Object.assign(lage, { nummern: 0, dateien: {}, originale: {}, geschrieben: [], n: 0, maxZeilen: 1000, ohneMandant: [], abfragen: [], nutzer: 'inhaber', rpc: {}, stoerung: null });
  lage.db = {
    profiles: [structuredClone(PROFIL)],
    terapeut_zertifikat: [{ owner_id: 'inhaber', ik_nummer: '441234561', betriebsart: 'test' }],
    kostentraeger: [{ ik: KASSE, name: 'Testkasse' }, { ik: DAS, name: 'Testannahme' }].map(k => ({ ...k, datensatz_status: 'echt', active: true, payer_type: 'gkv' })),
    kostentraeger_annahmestellen: [{ kostentraeger_ik: KASSE, partner_ik: DAS, verknuepfungsart: '03', abrechnungscode: '00', art_datenlieferung: '07', bundesland: null, quelle: 'test', valid_from: null, valid_to: null }],
    abrechnung: [{ id: 'ab-alt', owner_id: 'inhaber', rechnungsnummer: '2026-40-1', created_at: '2026-10-01T09:00:00Z', kostentraeger_ik: KASSE }],
    prescriptions: verordnungen, abrechnung_zeile: zeilen,
    podologie_behandlungen: verordnungen.filter(v => v.therapie_bereich === 'podo').flatMap(v => TAGE.map((t, i) =>
      ({ id: `${v.id}-b${i}`, owner_id: 'inhaber', verordnung_id: v.id, behandlungsdatum: t, hpnr_codes: ['78010'], herkunft: null, storniert_am: null }))),
  };
}

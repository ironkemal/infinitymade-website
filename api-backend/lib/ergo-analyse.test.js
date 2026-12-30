// E6b: Wann darf die Analyse eingetragen werden (Anlage 1 § 125, Anlage 2 § 125a), und wie läuft der Abschluss damit?
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createAnalyseStand, createSitzungsabschluss } from '../booking/sitzung-abschliessen.js';
import { DIAGNOSTIK_FELDER, leseAnalyseStand } from './ergo-analyse.js';

const T1 = '11111111-1111-4111-8111-111111111111', T0 = '11111111-1111-4111-8111-111111111110';
const RX = { id: 'r1', patient_id: 'p1', arzt_id: 'a1', status: 'confirmed', therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: false, ausstellungsdatum: '2026-10-01', diagnosegruppe: 'EN1', icd10: 'F82.1', entlassmanagement: false, hinweise: null };

/** Kleine Datenbank im Speicher: filtert, schreibt, löscht. @param {any} o */
function datenbank({ rx = {}, andere = [], sitzungen = [], analysen = [], rpcFehler = null, ohneTabelle = false, verloren = false } = {}) {
  /** @type {Record<string, any[]>} */
  const t = { prescriptions: [{ ...RX, ...rx }, ...andere], prescription_diagnostik: [...analysen],
    prescription_sessions: [{ id: 's1', prescription_id: 'r1', booking_id: T1, status: 'planned', done_at: null, bookings: { start_time: '2026-10-05T09:00:00Z' }, prescriptions: {} }, ...sitzungen] };
  /** @type {any[]} */ const rufe = [];
  const from = (/** @type {string} */ name) => {
    /** @type {any[]} */ const f = []; let art = 'lesen'; /** @type {any} */ let neu = null;
    const treffer = () => t[name].filter((z) => f.every((p) => p(z)));
    /** @type {any} */ const k = { select: () => k,
      eq: (/** @type {string} */ s, /** @type {any} */ w) => { f.push((/** @type {any} */ z) => z[s] === w); return k; },
      neq: (/** @type {string} */ s, /** @type {any} */ w) => { f.push((/** @type {any} */ z) => z[s] !== w); return k; },
      is: (/** @type {string} */ s, /** @type {any} */ w) => { f.push((/** @type {any} */ z) => (z[s] ?? null) === w); return k; },
      update: (/** @type {any} */ z) => { art = 'anders'; neu = z; return k; },
      insert: (/** @type {any} */ z) => { art = 'neu'; neu = { id: 'd-neu', ...z }; return k; },
      delete: () => { art = 'weg'; return k; },
      then: (/** @type {any} */ ok) => {
        if (ohneTabelle && name === 'prescription_diagnostik') return Promise.resolve({ data: null, error: { code: 'PGRST205', message: 'fehlt' } }).then(ok);
        let data = treffer();
        if (art === 'neu') { t[name].push(neu); data = [neu]; }
        if (art === 'anders') data.forEach((z) => Object.assign(z, neu));
        if (art === 'weg') t[name] = t[name].filter((z) => !data.includes(z));
        return Promise.resolve({ data, error: null }).then(ok);
      } };
    return k;
  };
  const rpc = async (/** @type {string} */ name, /** @type {any} */ args) => { rufe.push([name, args, t.prescription_diagnostik.map((d) => d.status)]); if (!rpcFehler && !verloren) t.prescription_diagnostik.forEach((d) => { if (d.booking_id === T1 && d.status === 'planned') d.status = 'done'; }); return rpcFehler ? { data: null, error: rpcFehler } : { data: ['r1'], error: null }; };
  return { client: { from, rpc }, t, rufe };
}
const stand = (/** @type {any} */ o) => leseAnalyseStand(datenbank(o).client, T1);
const frueher = (/** @type {any} */ mehr = {}) => ({ ...RX, id: 'r0', ausstellungsdatum: '2026-07-01', status: 'completed', ...mehr });

test('Möglich am ersten Termin der ersten Verordnung, bei Blanko je Verordnung', async () => {
  assert.deepEqual([(await stand({})).moeglich, (await stand({})).position], [true, '54002']);
  const behandelt = [{ id: 'alt', prescription_id: 'r0', booking_id: T0, status: 'done', done_at: '2026-07-03T09:00:00Z' }];
  assert.equal((await stand({ andere: [frueher()], sitzungen: behandelt })).moeglich, false);
  assert.match(String((await stand({ andere: [frueher()], sitzungen: behandelt })).grund), /Fall seit 01\.07\.2026/);
  const nieBegonnen = await stand({ andere: [frueher()] });
  assert.equal(nieBegonnen.moeglich, true);
  assert.match(String(nieBegonnen.hinweis), /ohne Behandlung in Praxura/);
  const blanko = await stand({ rx: { is_blanko: true, diagnosegruppe: 'SB1' }, andere: [frueher({ diagnosegruppe: 'SB1' })] });
  assert.deepEqual([blanko.moeglich, blanko.position], [true, '54003']);
});

test('Neuer Verordnungsfall: andere Diagnose oder mehr als sechs Monate Abstand; fehlt der Arzt, entscheidet die Praxis mit Hinweis', async () => {
  assert.equal((await stand({ andere: [frueher({ icd10: 'G80.0' })] })).moeglich, true);
  assert.equal((await stand({ andere: [frueher({ ausstellungsdatum: '2026-03-01' })] })).moeglich, true);
  const unklar = await stand({ andere: [frueher({ arzt_id: null })] });
  assert.equal(unklar.moeglich, true);
  assert.match(String(unklar.hinweis), /frühere Verordnung/);
});

test('Hausbesuch ohne Verordnung nach § 125: Hinweis, dass die Beratung im Umfeld noch nicht abrechenbar ist', async () => {
  const mit = async (/** @type {any} */ rx, hausbesuch = true) => {
    const db = datenbank({ rx });
    db.t.prescription_sessions[0].bookings.hausbesuch = hausbesuch;
    return (await leseAnalyseStand(db.client, T1)).umfeld;
  };
  assert.match(String(await mit({ hausbesuch: false })), /54107.*59932/);
  assert.equal(await mit({ hausbesuch: false }, false), null);
  assert.equal(await mit({ hausbesuch: true }), null);
  assert.equal(await mit({ is_blanko: true, diagnosegruppe: 'SB1', hausbesuch: false }), null, 'Blanko rechnet 59972 ab');
});

test('Nicht möglich: Behandlung läuft schon, schon eingetragen, aus dem alten System, privat, anderer Fachbereich', async () => {
  assert.equal((await stand({ sitzungen: [{ prescription_id: 'r1', booking_id: T0, status: 'done', done_at: '2026-10-02T09:00:00Z' }] })).moeglich, false);
  assert.equal((await stand({ sitzungen: [{ prescription_id: 'r1', booking_id: T0, status: 'done', done_at: '2026-10-05T07:00:00Z' }] })).moeglich, true);   // selber Tag
  assert.equal((await stand({ analysen: [{ id: 'd', prescription_id: 'r1', booking_id: T0, art: 'analyse', status: 'done' }] })).moeglich, false);
  for (const rx of [{ rezeptart: 'privat' }, { rezeptart: 'bg' }, { therapie_bereich: 'physio' }]) assert.equal((await stand({ rx })).moeglich, false);
  assert.equal((await stand({ analysen: [{ id: 'd', prescription_id: 'r1', booking_id: T1, art: 'analyse', status: 'planned' }] })).gesetzt, true);
});

/** @param {any} o @param {any} body */
async function abschluss(o, body) {
  const db = datenbank(o);
  let status = 200; /** @type {any} */ let json = null;
  const res = /** @type {any} */ ({ status(/** @type {number} */ s) { status = s; return res; }, json(/** @type {any} */ b) { json = b; return res; } });
  const req = /** @type {any} */ ({ params: { id: T1 }, body: { startzeit: '2026-10-05T09:00:00Z', notiz: '', ...body }, auth: { tenantId: 't', userId: 'u' }, headers: { authorization: 'Bearer x' } });
  await createSitzungsabschluss({ clientFuerToken: () => db.client })(req, res, () => {});
  return { ...db, status, json };
}

test('Abschluss: angehakt wird vorgemerkt, bevor die Datenbank abschließt', async () => {
  const r = await abschluss({}, { analyse: true });
  assert.equal(r.status, 200);
  assert.deepEqual(r.rufe[0][2], ['planned']);
  assert.deepEqual([r.t.prescription_diagnostik[0].booking_id, r.t.prescription_diagnostik[0].art], [T1, 'analyse']);
});

test('Abschluss: scheitert er, bleibt keine Vormerkung zurück; abgehakt nimmt eine alte weg; ohne Angabe bleibt sie', async () => {
  const geplant = [{ id: 'd', prescription_id: 'r1', booking_id: T1, art: 'analyse', status: 'planned' }];
  const f = await abschluss({ rpcFehler: { code: 'PT409', message: 'STATUS' } }, { analyse: true });
  assert.deepEqual([f.status, f.t.prescription_diagnostik.length], [409, 0]);
  assert.equal((await abschluss({ analysen: geplant }, { analyse: false })).t.prescription_diagnostik.length, 0);
  assert.equal((await abschluss({ analysen: geplant }, {})).t.prescription_diagnostik.length, 1);
  // zweiter Versuch nach verlorener Antwort: keine zweite Zeile
  assert.equal((await abschluss({ analysen: geplant }, { analyse: true })).t.prescription_diagnostik.length, 1);
});

test('Vormerkung eines abgesagten Termins zieht um; scheitert der Abschluss, ist sie wieder frei', async () => {
  const frei = () => [{ id: 'd', prescription_id: 'r1', booking_id: null, art: 'analyse', status: 'planned' }];
  assert.equal((await stand({ analysen: frei() })).moeglich, true);
  const r = await abschluss({ analysen: frei() }, { analyse: true });
  assert.deepEqual([r.status, r.t.prescription_diagnostik.length, r.t.prescription_diagnostik[0].booking_id, r.t.prescription_diagnostik[0].status], [200, 1, T1, 'done']);
  const f = await abschluss({ analysen: frei(), rpcFehler: { code: 'PT409', message: 'STATUS' } }, { analyse: true });
  assert.deepEqual([f.status, f.t.prescription_diagnostik[0].booking_id], [409, null]);
  assert.match(String((await stand({ analysen: [{ id: 'd', prescription_id: 'r1', booking_id: T0, art: 'analyse', status: 'planned' }] })).grund), /anderen Termin/);
});

test('Abschluss: ging die Vormerkung verloren, warnt die Antwort, statt still zu gelingen', async () => {
  assert.match(String((await abschluss({ verloren: true }, { analyse: true })).json.warnung), /nicht bestätigt/);
  assert.equal((await abschluss({}, { analyse: true })).json.warnung, undefined);
});

test('Abschluss: nicht zulässig oder ältere Praxis-Box hält an, ohne abzuschließen', async () => {
  const n = await abschluss({ andere: [frueher()], sitzungen: [{ id: 'alt', prescription_id: 'r0', booking_id: T0, status: 'done', done_at: '2026-07-03T09:00:00Z' }] }, { analyse: true });
  assert.deepEqual([n.status, n.json.code, n.rufe.length], [422, 'ANALYSE_NICHT_MOEGLICH', 0]);
  const alt = await abschluss({ ohneTabelle: true }, { analyse: true });
  assert.deepEqual([alt.status, alt.json.code, alt.rufe.length], [409, 'UPDATE_NOETIG', 0]);
  assert.equal((await abschluss({ ohneTabelle: true }, { analyse: false })).status, 200);
  assert.equal((await abschluss({}, { analyse: 'ja' })).status, 400);
});

test('Frage im Fenster: ohne Tabelle fragt sie nicht, statt zu scheitern', async () => {
  /** @type {any} */ let json = null;
  const res = /** @type {any} */ ({ status: () => res, json: (/** @type {any} */ b) => { json = b; return res; } });
  const db = datenbank({ ohneTabelle: true });
  await createAnalyseStand({ clientFuerToken: () => db.client })(/** @type {any} */ ({ params: { id: T1 }, headers: { authorization: 'Bearer x' }, auth: { tenantId: 't' } }), res, () => {});
  assert.equal(json.moeglich, false);
  // Der Hinweis zur Beratung im Umfeld kommt auch in der Antwort an, nicht nur in der Bibliothek.
  const hb = datenbank({ rx: { hausbesuch: false } });
  hb.t.prescription_sessions[0].bookings.hausbesuch = true;
  await createAnalyseStand({ clientFuerToken: () => hb.client })(/** @type {any} */ ({ params: { id: T1 }, headers: { authorization: 'Bearer x' }, auth: { tenantId: 't' } }), res, () => {});
  assert.match(String(json.umfeld), /54107/);
});

test('Jede Geldabfrage mit Pausen liest auch die Analyse, die Vorprüfung dazu den Status', () => {
  const lies = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  for (const p of ['../billing/api/abrechnung.routes.js', '../billing/api/zuzahlung.routes.js', '../billing/api/extern-abgerechnet.routes.js', '../billing/zuzahlung/verordnung-soll.js']) {
    const q = lies(p), pausen = q.split('unterbrechungen:prescription_unterbrechungen(').length, analysen = q.split('${DIAGNOSTIK_FELDER}').length;
    assert.equal(analysen, pausen, `${p}: Analyse fehlt in einer Abfrage`);
  }
  assert.match(DIAGNOSTIK_FELDER, /prescription_diagnostik\(id,art,status,done_at\)/);
  const selects = lies('../billing/api/abrechnung.routes.js').split('const ladeRx = ').slice(1).map((s) => s.slice(0, s.indexOf('.eq(')));
  assert.equal(selects.length, 2);
  for (const s of selects) assert.match(s, /\n\s+status, abrechnung_status/, 'ohne Status gilt jede beendete Blankoverordnung als laufend');
});

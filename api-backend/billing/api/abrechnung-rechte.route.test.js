// G83: Recht „Abrechnung“ auf den Wegen, die bisher jeder Mitarbeiterin offenstanden. Echte Router, erfundene Daten.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
const KASSE = '108310400';
const RECHT = 'Für die Abrechnung fehlt die Berechtigung „Abrechnung“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.';
const bereit = (/** @type {any} */ v, /** @type {string | null} */ business_id) => ({ ...v, business_id, status: 'confirmed', abrechnung_id: null, abrechnung_status: 'bereit', belegnummer: v.id });

/** Zwei Standorte (b1, b2). v1 gehört b1, v2 b2, v0 keinem, `fremd` einem anderen Inhaber. @param {boolean} podo */
function baue(podo) {
  const v = podo ? podoVerordnung : physioVerordnung;
  stelle([bereit(v('v1'), 'b1'), bereit(v('v2'), 'b2'), bereit(v('v0'), null), { ...bereit(v('fremd'), 'b9'), owner_id: 'anderer' }], []);
  lage.db.abrechnung = [];
  lage.db.belegliste = [];
  lage.db.businesses = [{ id: 'b1', owner_id: 'inhaber' }, { id: 'b2', owner_id: 'inhaber' }, { id: 'b9', owner_id: 'anderer' }];
}
/** Mitarbeit, beiden Standorten zugeordnet, mit dem Recht an `rechte`. @param {string[]} rechte */
function team(rechte) {
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = ['b1', 'b2'].map((business_id) => ({ employee_id: 'mitarbeiter', business_id }));
  lage.rpc.get_my_permissions = ({ p_business_id }) => [{ module: 'calendar', has_access: true }, { module: 'abrechnung', has_access: rechte.includes(p_business_id) }];
}

/** Je Weg: Aufruf für Verordnungen, und ob mehrere zugleich gehen.
 * @type {Record<string, { podo?: boolean, mehrere?: boolean, ok?: number, fehlt: number, ruf: (ids: string[]) => Promise<{ status: number, body: any }> }>} */
const WEGE = {
  'POST abrechnung/create': { mehrere: true, fehlt: 400, ruf: (ids) => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids }) },
  'POST abrechnung/create-podologie': { podo: true, mehrere: true, fehlt: 404, ruf: (ids) => rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ids }) },
  'POST abrechnung/preflight': { mehrere: true, fehlt: 400, ruf: (ids) => rufe('POST', '/abrechnung/preflight', { prescriptionIds: ids }) },
  'PATCH prescription/:id/position': { fehlt: 404, ruf: ([id]) => rufe('PATCH', `/prescription/${id}/position`, { position: 'X0501' }) },
  'POST belegliste rechnung': { ok: 201, fehlt: 404, ruf: ([id]) => rufe('POST', '/belegliste', { type: 'rechnung', amount_eur: 10, zahlart: 'bar', prescription_id: id }) },
  'POST belegliste ausfall': { ok: 201, fehlt: 404, ruf: ([id]) => rufe('POST', '/belegliste', { type: 'ausfall', amount_eur: 10, zahlart: 'bar', prescription_id: id }) },
};

for (const [name, w] of Object.entries(WEGE)) {
  /** @param {string[]} ids @param {string[] | null} rechte null = Inhaber @param {() => void} [vorher] */
  const lauf = async (ids, rechte, vorher) => {
    baue(!!w.podo);
    if (rechte) team(rechte);
    vorher?.();
    return w.ruf(ids);
  };
  /** @param {{ status: number, body: any }} r @param {string} fall */
  const gesperrt = (r, fall) => {
    assert.deepEqual([r.status, r.body], [403, { code: 'KEINE_BERECHTIGUNG', error: RECHT }], fall);
    assert.deepEqual([lage.geschrieben, lage.nummern, Object.keys(lage.dateien)], [[], 0, []], `${fall}: nichts geschrieben`);
  };
  test(`${name}: Inhaber und Mitarbeit mit Recht an der Praxis der Verordnung`, async () => {
    for (const [ids, rechte] of /** @type {Array<[string[], string[] | null]>} */ ([[['v1'], null], [['v0'], null], [['v1'], ['b1']], [['v0'], ['b1', 'b2']]])) {
      const r = await lauf(ids, rechte);
      assert.equal(r.status, w.ok || 200, `${ids} ${rechte}: ${JSON.stringify(r.body)}`);
    }
  });
  test(`${name}: ohne Recht, Recht nur an der anderen Praxis oder Abfragefehler: 403, nichts geschrieben`, async () => {
    gesperrt(await lauf(['v1'], []), 'ohne Recht');
    gesperrt(await lauf(['v2'], ['b1']), 'Recht nur am anderen Standort');
    gesperrt(await lauf(['v1'], ['b1'], () => { lage.rpc.get_my_permissions = () => ({ fehler: { code: 'XX000', message: 'kaputt' } }); }), 'Rechteabfrage scheitert');
    gesperrt(await lauf(['v0'], ['b1']), 'ohne Praxis: Recht an nur einem Standort');
    gesperrt(await lauf(['v0'], ['b1', 'b2'], () => { lage.stoerung = (_m, t) => (t === 'businesses' ? 'kaputt' : null); }), 'ohne Praxis: Praxen nicht lesbar');
  });
  if (w.mehrere) test(`${name}: zwei Standorte zusammen nur mit Recht an beiden`, async () => {
    gesperrt(await lauf(['v1', 'v2'], ['b1']), 'nur b1');
    gesperrt(await lauf(['v2', 'v1'], ['b1']), 'Reihenfolge egal');
    const r = await lauf(['v1', 'v2'], ['b1', 'b2']);
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
  test(`${name}: fremde Verordnung antwortet wie eine, die es nicht gibt`, async () => {
    for (const rechte of [[], ['b1', 'b2']]) {
      const fremd = await lauf(['fremd'], rechte), nichts = await lauf(['weg'], rechte);
      assert.equal(fremd.status, w.fehlt, JSON.stringify(fremd.body));
      assert.deepEqual([fremd.status, JSON.stringify(fremd.body).replaceAll('fremd', 'weg')], [nichts.status, JSON.stringify(nichts.body)]);
      assert.deepEqual(lage.geschrieben, []);
    }
  });
}

test('POST belegliste: ohne Verordnung oder mit Abrechnung zählt das Recht an allen Praxen', async () => {
  for (const body of [{ type: 'ausfall' }, { type: 'rechnung', prescription_id: 'v1', abrechnung_id: 'ab' }]) {
    for (const [rechte, status] of /** @type {Array<[string[], number]>} */ ([[['b1'], 403], [['b1', 'b2'], 201]])) {
      baue(false); team(rechte);
      const r = await rufe('POST', '/belegliste', { amount_eur: 10, zahlart: 'bar', ...body });
      assert.equal(r.status, status, JSON.stringify(r.body));
      assert.equal(lage.db.belegliste.length, status === 201 ? 1 : 0);
    }
  }
});

test('POST belegliste: Zuzahlung kassiert der Empfang weiter ohne das Recht', async () => {
  baue(false); team([]);
  /** @type {any} */ let gebucht = null;
  lage.rpc.zuzahlung_beleg_buchen = (args) => { gebucht = args; return { id: 'beleg', beleg_nr: 1, type: 'zuzahlung', amount_eur: 5 }; };
  const r = await rufe('POST', '/belegliste', { type: 'zuzahlung', amount_eur: 5, zahlart: 'bar', prescription_id: 'v1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual([gebucht.p_prescription_id, gebucht.p_betrag], ['v1', 5]);
});

// H1/H2 im Soll („Was bekommen wir?“) und in der Korrektur-Vorschau: Befreiung und Alter je Leistungstag.
//   node --test billing/zuzahlung/h1-soll.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { ermittleZuzahlungSoll } = await import('./verordnung-soll.js');
const { betragFuerEinheiten } = await import('../api/zuzahlung.routes.js');

/** @param {Record<string, any[]>} tabellen */
const db = (tabellen) => /** @type {any} */ ({ from: (/** @type {string} */ t) => {
  let von = 0;
  /** @type {any} */
  const q = new Proxy({}, { get: (_z, n) => n === 'then'
    ? (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve({ data: von ? [] : tabellen[t] || [], error: null }).then(ok, nein)
    : (/** @type {any[]} */ ...a) => { if (n === 'range') von = a[0]; return q; } });
  return q;
} });
const B26 = { id: 'b26', patient_id: 'p', jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' };
const B27 = { id: 'b27', patient_id: 'p', jahr: 2027, befreit_ab: '2027-01-01', befreit_bis: '2027-12-31' };
const DEZ = ['2026-12-15', '2026-12-22'], JAN = ['2027-01-04', '2027-01-11'];

const einheiten = (/** @type {string[]} */ tage) => tage.map((t, i) => ({ id: `s${i}`, status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0 }));
const basis = { id: 'rx', patient_id: 'p', ausstellungsdatum: '2026-12-10', zuzahlung_befreit: false, leads: { geburtsdatum: '1980-01-01' } };
/**
 * Ergo- und Logo-Positionen stehen (Stand 22.12.2026) nicht im Preisauflöser: ihr Soll meldet „unbekannt“, eine Kassendatei
 * gibt es nicht. Für sie wird deshalb nur geprüft, welche Tage frei sind (`preis: false`).
 */
const BEREICHE = /** @type {const} */ ([['physio', 'X0501', 'physiotherapy', true], ['ergo', '54102', 'ergotherapie', false], ['stimme', '33102', 'logopaedie', false], ['podo', '', 'podologie', true]]);

for (const [bereich, code, sector, preis] of BEREICHE) {
  const pauschale = (/** @type {number} */ eur) => (preis ? eur : 0);
  const rechne = async (/** @type {string[]} */ tage, /** @type {any} */ rx, /** @type {any[]} */ befreiungen, heute = '2027-01-15') => {
    const r = await ermittleZuzahlungSoll({
      supabase: db({ zuzahlung_befreiung: befreiungen, podologie_behandlungen: tage.map((t, i) => ({ id: `b${i}`, behandlungsdatum: t, hpnr_codes: ['78010'] })) }),
      rx: { ...basis, therapie_bereich: bereich, heilmittel_position: code, anzahl_einheiten: tage.length, prescription_sessions: bereich === 'podo' ? [] : einheiten(tage), ...rx },
      tenantId: 't', sector, heute,
    });
    assert.ok(r);
    const pflichtig = r.zeilen.filter((/** @type {any} */ z) => !z.tag_frei);
    assert.equal(r.unbekannt, !preis && pflichtig.length > 0);
    const zehn = Math.round(pflichtig.reduce((/** @type {number} */ a, /** @type {any} */ z) => a + z.zuzahlung_eur, 0) * 100) / 100;
    assert.equal(r.soll, Math.round((zehn + r.totals.pauschZuzahlung) * 100) / 100);
    return [pflichtig.map((/** @type {any} */ z) => String(z.session.done_at).slice(0, 10)), r.totals.pauschZuzahlung, r.totals.befreiungsgrund ?? null];
  };
  test(`${bereich}: Befreiung endet am 31.12. → nur die Januartage zählen, keine Pauschale`, async () => {
    assert.deepEqual(await rechne([...DEZ, ...JAN], { zuzahlung_befreit: true }, [B26]), [JAN, 0, null]);
  });
  test(`${bereich}: Befreiung beginnt am 01.01. → nur die Dezembertage und 10 €`, async () => {
    assert.deepEqual(await rechne([...DEZ, ...JAN], {}, [B27]), [DEZ, pauschale(10), null]);
  });
  test(`${bereich}: befreit ausgestellt, erst im Januar behandelt → 10 % und 15 €`, async () => {
    assert.deepEqual(await rechne(JAN, { zuzahlung_befreit: true }, [B26]), [JAN, pauschale(15), null]);
  });
  test(`${bereich}: durchgehend befreit → 0 € mit Grund`, async () => {
    assert.deepEqual(await rechne([...DEZ, ...JAN], { zuzahlung_befreit: true }, [B26, B27]), [[], 0, 'befreiungsausweis']);
  });
  test(`${bereich}: H2 — Beginn im alten Programm 2026, hier erst ab Januar erfasst → 10 € statt 15 €`, async () => {
    assert.deepEqual(await rechne(JAN, { behandlungsbeginn: '2026-12-15' }, []), [JAN, pauschale(10), null]);
    // unplausibel (vor der Ausstellung, in der Zukunft) → der erste erfasste Tag gilt
    for (const behandlungsbeginn of ['2026-11-01', '2027-02-01']) assert.equal((await rechne(JAN, { behandlungsbeginn }, []))[1], pauschale(15));
  });
}

test('befreiter Patient wird im Dezember nicht für geplante Januartermine zur Kasse gebeten', async () => {
  const geplant = { id: 'x', status: 'planned', done_at: null, heilmittel_index: 0, bookings: { start_time: '2027-01-04T09:00:00Z', status: 'confirmed' } };
  const rx = { ...basis, therapie_bereich: 'physio', heilmittel_position: 'X0501', anzahl_einheiten: 2, zuzahlung_befreit: true, prescription_sessions: [...einheiten(['2026-12-15']), geplant] };
  const r = await ermittleZuzahlungSoll({ supabase: db({ zuzahlung_befreiung: [B26] }), rx, tenantId: 't', sector: 'physiotherapy', heute: '2026-12-20' });
  assert.deepEqual([r?.soll, r?.totals.befreiungsgrund], [0, 'befreiungsausweis']);
});

test('Korrektur-Vorschau rechnet je Leistungstag und mit dem Beginn aus dem alten Programm', () => {
  const fall = (/** @type {string[]} */ tage, /** @type {any} */ rx) => betragFuerEinheiten({
    rx: { ...basis, heilmittel_position: 'X0501', heilmittel_items: [], prescription_sessions: einheiten(tage), befreiungen: [], ...rx },
    lead: basis.leads, sector: 'physiotherapy', einheiten: tage.length, heute: '2027-01-15',
  }).betrag;
  assert.equal(fall([...DEZ, ...JAN], { zuzahlung_befreit: true, befreiungen: [B26] }), 6.1);    // 2 × 3,05
  assert.equal(fall([...DEZ, ...JAN], { befreiungen: [B27] }), 15.92);                            // 2 × 2,96 + 10
  assert.equal(fall(JAN, { behandlungsbeginn: '2026-12-15' }), 16.1);                             // 2 × 3,05 + 10
});

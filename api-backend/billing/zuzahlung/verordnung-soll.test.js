import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ermittleZuzahlungSoll, volleMengeAbErstemTermin } from './verordnung-soll.js';

// Preise X0501 (KG): 2026 29,63 € / 2,96 € · ab 01.01.2027 30,47 € / 3,05 €. Blattgebühr 10 € bzw. 15 €.

/** @param {Record<string, any[]>} [tabellen] @param {string[]} [kaputt] Tabellen, deren Abfrage fehlschlägt */
function db(tabellen = {}, kaputt = []) {
  return /** @type {any} */ ({
    from(/** @type {string} */ table) {
      /** @type {any} */
      const q = new Proxy({}, {
        get(_t, name) {
          if (name === 'then') {
            return (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve(kaputt.includes(table)
              ? { data: null, error: { message: 'weg' } } : { data: tabellen[table] || [], error: null }).then(ok, nein);
          }
          return () => q;
        },
      });
      return q;
    },
  });
}
const sitzung = (/** @type {string} */ id, /** @type {string} */ tag, extra = {}) =>
  ({ id, status: 'done', done_at: `${tag}T09:00:00Z`, heilmittel_index: 0, bookings: { hausbesuch: false, start_time: `${tag}T09:00:00Z`, status: 'completed' }, ...extra });
const termin = (/** @type {string} */ id, /** @type {string} */ tag, extra = {}) =>
  ({ id, status: 'planned', done_at: null, heilmittel_index: 0, bookings: { hausbesuch: false, start_time: `${tag}T09:00:00Z`, status: 'confirmed', ...extra } });
const kg = (extra = {}) => ({
  id: 'rx', therapie_bereich: 'physio', heilmittel_position: 'X0501', anzahl_einheiten: 3, ausstellungsdatum: '2026-12-01',
  zuzahlung_befreit: false, leads: { geburtsdatum: '1980-01-01' }, prescription_sessions: /** @type {any[]} */ ([]), ...extra,
});
/** @param {any} rx @param {Record<string, any[]>} [tabellen] @param {string} [sector] */
const soll = (rx, tabellen = {}, sector = 'physiotherapy') =>
  ermittleZuzahlungSoll({ supabase: db(tabellen), rx, tenantId: 't', sector, heute: '2026-12-14' });

test('3 × KG: 18,88 € vor und nach jeder Sitzung', async () => {
  const tage = ['2026-12-07', '2026-12-09', '2026-12-11'];
  for (let n = 0; n <= 3; n++) {
    const r = await soll(kg({ prescription_sessions: tage.map((t, i) => (i < n ? sitzung(`s${i}`, t) : termin(`s${i}`, t))) }));
    assert.equal(r.soll, 18.88, `nach ${n} Sitzungen`);
    assert.equal(r.einheiten, 3);
    assert.equal(r.erbracht.sitzungen.filter(s => s.geplant).length, 3 - n);
  }
  assert.equal((await soll(kg())).soll, 18.88);   // ohne einen einzigen Termin
});

test('abgesagte, verpasste und überzählige Termine ändern den Betrag nicht', async () => {
  const r = await soll(kg({ prescription_sessions: [
    sitzung('a', '2026-12-07'), { ...termin('b', '2026-12-08'), status: 'no_show' }, termin('c', '2026-12-09', { status: 'cancelled' }),
    termin('d', '2026-12-10'), termin('e', '2026-12-11'), termin('f', '2026-12-12'),
  ] }));
  assert.equal(r.soll, 18.88);
});

test('Abbruch nach 1 von 3: Korrektur gilt, gezeigt wird nur Erbrachtes', async () => {
  const rx = kg({ prescription_sessions: [sitzung('a', '2026-12-07'), termin('b', '2026-12-09')] });
  const r = await soll(rx, { zuzahlung_korrekturen: [{ neu_betrag_eur: 12.96, alt_betrag_eur: 18.88, grund_code: 'abbruch' }] });
  assert.deepEqual([r.quelle, r.soll, r.einheiten, r.erbracht.sitzungen.length, r.totals.anpassung], ['korrektur', 12.96, 1, 1, undefined]);
});

test('von Hand vorzeitig auf „bereit": nur Erbrachtes; automatisch „bereit" ist kein Abbruch', async () => {
  const s = [sitzung('a', '2026-12-07')];
  assert.equal((await soll(kg({ prescription_sessions: s, abrechnung_status: 'bereit', abrechnung_status_manuell_am: '2026-12-10' }))).soll, 12.96);
  assert.equal((await soll(kg({ prescription_sessions: s, abrechnung_status: 'bereit' }))).soll, 18.88);
  assert.equal((await soll(kg({ abrechnung_status: 'bereit', abrechnung_status_manuell_am: '2026-12-10' }))).soll, 0);   // nichts erbracht
});

test('festgeschriebene Abrechnung schlägt Korrektur; Testlauf, VKZ 03 und verworfene Datei zählen nicht', async () => {
  const rx = kg({ prescription_sessions: [sitzung('a', '2026-12-07')] });
  const zeile = (/** @type {any} */ a) => ({ zuzahlung_eur: 12.96, abrechnung: { betriebsart: 'echt', verarbeitungskennzeichen: '01', status: 'gesendet', ...a } });
  const korr = [{ neu_betrag_eur: 5, alt_betrag_eur: 18.88, grund_code: 'sonstiges' }];
  assert.deepEqual(await soll(rx, { abrechnung_zeile: [zeile({})], zuzahlung_korrekturen: korr }).then(r => [r.quelle, r.soll]), ['abrechnung', 12.96]);
  for (const a of [{ betriebsart: 'test' }, { verarbeitungskennzeichen: '03' }, { status: 'verworfen' }]) {
    assert.equal((await soll(rx, { abrechnung_zeile: [zeile(a)] })).soll, 18.88, JSON.stringify(a));
  }
});

test('Guthaben und Altsystem mindern die Forderung, nicht das Soll', async () => {
  const r = await soll(kg({ zuzahlung_altsystem_eur: 3 }), { zuzahlung_korrekturen: [
    { neu_betrag_eur: 13.88, alt_betrag_eur: 18.88, grund_code: 'guthaben_verrechnung' },
  ] });
  assert.deepEqual([r.quelle, r.soll, r.abzug, r.forderung], ['verordnet', 18.88, 8, 10.88]);
});

test('Jahreswechsel: Pauschale nach dem ersten Behandlungstag, 10 % nach Leistungsdatum', async () => {
  // erster Termin 2026 → 10 €; 2,96 + 3,05 + (ohne Termin → erster Tag) 2,96
  assert.equal((await soll(kg({ prescription_sessions: [sitzung('a', '2026-12-30'), termin('b', '2027-01-05')] }))).soll, 18.97);
  // erster Termin 2027 → 15 € + 3 × 3,05
  assert.equal((await soll(kg({ prescription_sessions: [termin('a', '2027-01-04')] }))).soll, 24.15);
});

test('befreit und unter 18: 0 €, auch wenn eine ältere Korrektur einen Betrag trägt', async () => {
  const korr = { zuzahlung_korrekturen: [{ neu_betrag_eur: 12.96, alt_betrag_eur: 18.88, grund_code: 'sonstiges' }] };
  assert.equal((await soll(kg({ zuzahlung_befreit: true }), korr)).soll, 0);
  assert.equal((await soll(kg({ leads: { geburtsdatum: '2015-01-01' } }), korr)).soll, 0);
});

test('Hausbesuch, ergänzendes Heilmittel und Doppelbehandlung zählen zur vollen Menge und bleiben stabil', async () => {
  const basis = { hausbesuch: true, hausbesuch_ort: 'haeuslich', ergaenzend_position: 'X1501', ergaenzend_einheiten: 2 };
  const offen = await soll(kg(basis));
  const arten = (/** @type {any} */ r) => ['vorrangig', 'ergaenzend', 'hausbesuch'].map(a => r.erbracht.sitzungen.filter((/** @type {any} */ s) => s.art === a).length);
  assert.deepEqual(arten(offen), [3, 2, 3]);
  const eine = await soll(kg({ ...basis, prescription_sessions: [sitzung('a', '2026-12-07', { ergaenzend_erbracht: true, bookings: { hausbesuch: true } })] }));
  assert.deepEqual(arten(eine), [3, 2, 3]);
  assert.equal(eine.soll, offen.soll);
  assert.equal((await soll(kg({ anzahl_einheiten: 4, doppelbehandlung: true, prescription_sessions: [sitzung('a', '2026-12-07')] }))).erbracht.sitzungen.length, 4);
});

test('mehrere vorrangige Heilmittel: Rest je Heilmittel', async () => {
  const rx = kg({ anzahl_einheiten: 4, heilmittel_items: [{ code: 'X0501', einheiten: 2 }, { code: 'X1201', einheiten: 2 }],
    prescription_sessions: [sitzung('a', '2026-12-07', { heilmittel_index: 1 })] });
  const r = await soll(rx);
  assert.deepEqual(r.erbracht.sitzungen.map(s => s.code).sort(), ['X0501', 'X0501', 'X1201', 'X1201']);
});

test('Positivliste: Ergo ja; Logopädie und Podologie bleiben beim Erbrachten', async () => {
  assert.equal(volleMengeAbErstemTermin({ therapie_bereich: 'ergo' }), true);
  assert.equal(volleMengeAbErstemTermin({ therapie_bereich: null }, 'physiotherapy'), true);
  for (const b of ['podo', 'stimme', 'ernaehrung', null]) assert.equal(volleMengeAbErstemTermin({ therapie_bereich: b }), false, String(b));
  const r = await soll(kg({ therapie_bereich: 'podo' }), { podologie_behandlungen: [{ id: 'b', behandlungsdatum: '2026-12-07', hpnr_codes: ['78010'] }],
    zuzahlung_korrekturen: [{ neu_betrag_eur: 1, grund_code: 'abbruch' }] }, 'podologie');
  assert.deepEqual([r.quelle, r.erbracht.podo, r.erbracht.sitzungen.length], ['erbracht', true, 1]);
});

test('Position ohne Vertragspreis wird gemeldet; eine Korrektur macht den Betrag trotzdem belastbar', async () => {
  assert.equal((await soll(kg({ heilmittel_position: 'X9999' }))).unbekannt, true);
  assert.equal((await soll(kg({ heilmittel_position: 'X9999' }), { zuzahlung_korrekturen: [{ neu_betrag_eur: 12, grund_code: 'sonstiges' }] })).unbekannt, false);
});

test('Ladefehler einer Vorrangquelle wirft, statt still weiterzurechnen', async () => {
  for (const t of ['abrechnung_zeile', 'zuzahlung_korrekturen', 'zuzahlung_guthaben']) {
    await assert.rejects(ermittleZuzahlungSoll({ supabase: db({}, [t]), rx: kg(), tenantId: 't', sector: 'physiotherapy', heute: '2026-12-14' }), /weg/);
  }
});

test('Privat-, Selbstzahler- und BG-Verordnung: keine gesetzliche Zuzahlung, auch nicht über Korrektur (gkv-302 16.12.2026)', async () => {
  const korr = { zuzahlung_korrekturen: [{ neu_betrag_eur: 12.96, alt_betrag_eur: 18.88, grund_code: 'sonstiges' }] };
  for (const art of ['privat', 'selbstzahler', 'bg', 'PRIVAT']) {
    for (const tabellen of [{}, korr]) {
      const r = await soll(kg({ rezeptart: art, prescription_sessions: [sitzung('s0', '2026-12-07')] }), tabellen);
      assert.deepEqual([r.quelle, r.soll, r.forderung, r.zeilen.length, r.totals.gesZuzahlung, r.unbekannt, r.volleMenge],
        ['keine_gesetzliche', 0, 0, 0, 0, false, false], art);
    }
  }
  const podo = await soll(kg({ rezeptart: 'privat', therapie_bereich: 'podo' }), {}, 'podologie');
  assert.deepEqual([podo.quelle, podo.forderung], ['keine_gesetzliche', 0]);
  for (const art of [null, undefined, '', 'kassen', 'gkv']) assert.equal((await soll(kg({ rezeptart: art }))).soll, 18.88, String(art));
});

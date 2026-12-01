import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadAusAnfrage, leadAlsGebuchtMarkieren } from './lead-aus-anfrage.js';

/** @param {any[]} leads */
function fake(leads) {
  /** @type {any[]} */
  const inserts = [];
  return {
    inserts,
    from() {
      /** @type {Array<(r: any) => boolean>} */
      const f = [];
      const q = {
        select: () => q, limit: () => q,
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { f.push(r => r[k] === v); return q; },
        ilike: (/** @type {string} */ k, /** @type {string} */ v) => { const s = v.replace(/\\/g, '').toLowerCase(); f.push(r => String(r[k]).toLowerCase() === s); return q; },
        insert: (/** @type {any} */ row) => { inserts.push(row); const neu = { id: 'neu', ...row }; leads.push(neu); return { select: () => ({ single: async () => ({ data: { id: 'neu' }, error: null }) }) }; },
        then: (/** @type {any} */ res) => Promise.resolve({ data: leads.filter(r => f.every(x => x(r))).map(r => ({ id: r.id })), error: null }).then(res),
      };
      return q;
    },
  };
}
const P = { vorname: 'Erna', nachname: 'Import', geburtsdatum: '1955-05-05', email: 'e@x.de', telefon: '0170' };

test('vorhandene Akte (Name + Geburtsdatum, Groß/Klein egal) wird genommen', async () => {
  const sb = fake([{ id: 'l1', owner_id: 'o', first_name: 'erna', last_name: 'IMPORT', geburtsdatum: '1955-05-05' }]);
  assert.equal(await leadAusAnfrage(sb, { ownerId: 'o', patient: P }), 'l1');
  assert.equal(sb.inserts.length, 0);
});

test('fremde Praxis oder anderes Geburtsdatum → neue Akte, pkv → privat', async () => {
  const sb = fake([{ id: 'x', owner_id: 'andere', first_name: 'Erna', last_name: 'Import', geburtsdatum: '1955-05-05' },
                   { id: 'y', owner_id: 'o', first_name: 'Erna', last_name: 'Import', geburtsdatum: '1960-01-01' }]);
  assert.equal(await leadAusAnfrage(sb, { ownerId: 'o', patient: P, paymentType: 'pkv' }), 'neu');
  assert.equal(sb.inserts[0].insurance_type, 'privat');
  assert.equal(sb.inserts[0].title, 'Erna Import');
  // Befund A3 (01.12.2026): neue Akte aus einer Anfrage ist noch NICHT „Termin vereinbart“ — der
  // Status wechselt erst nach angelegtem Termin (leadAlsGebuchtMarkieren).
  assert.equal(sb.inserts[0].status, 'new');
});

test('mehrdeutig oder unvollständig → keine Akte', async () => {
  const zwei = [{ id: 'a', owner_id: 'o', first_name: 'Erna', last_name: 'Import', geburtsdatum: '1955-05-05' },
                { id: 'b', owner_id: 'o', first_name: 'Erna', last_name: 'Import', geburtsdatum: '1955-05-05' }];
  assert.equal(await leadAusAnfrage(fake(zwei), { ownerId: 'o', patient: P }), null);
  assert.equal(await leadAusAnfrage(fake([]), { ownerId: 'o', patient: { ...P, geburtsdatum: null } }), null);
  assert.equal(await leadAusAnfrage(fake([]), { ownerId: 'o', patient: null }), null);
});

test('findeLeadNachNameGeburt: ohne Vornamen kein Treffer, Platzhalter wirken nicht, mehrdeutig erkannt', async () => {
  const { findeLeadNachNameGeburt } = await import('./lead-aus-anfrage.js');
  const leads = [{ id: 'x', owner_id: 'o', first_name: 'Anna', last_name: 'Muster', geburtsdatum: '1950-01-01' }];
  assert.equal(await findeLeadNachNameGeburt(fake(leads), { ownerId: 'o', vorname: '', nachname: 'Muster', geburtsdatum: '1950-01-01' }), null);
  assert.equal(await findeLeadNachNameGeburt(fake(leads), { ownerId: 'o', vorname: '%', nachname: 'Muster', geburtsdatum: '1950-01-01' }), null);
  assert.equal((/** @type {any} */ (await findeLeadNachNameGeburt(fake(leads), { ownerId: 'o', vorname: 'anna', nachname: 'muster', geburtsdatum: '1950-01-01' }))).id, 'x');
  const zwei = [...leads, { ...leads[0], id: 'y' }];
  assert.equal(await findeLeadNachNameGeburt(fake(zwei), { ownerId: 'o', vorname: 'Anna', nachname: 'Muster', geburtsdatum: '1950-01-01' }), 'mehrdeutig');
});

test('A3 leadAlsGebuchtMarkieren: nur new/contacted -> booked, won/lost bleiben, ohne Lead nichts', async () => {
  /** @type {any[]} */
  const updates = [];
  const sb = { from: (/** @type {string} */ t) => ({ update: (/** @type {any} */ patch) => { const u = { t, patch, f: /** @type {any[]} */ ([]) }; updates.push(u);
    const q = { eq: (/** @type {string} */ k, /** @type {any} */ v) => { u.f.push(['eq', k, v]); return q; }, in: (/** @type {string} */ k, /** @type {any} */ v) => { u.f.push(['in', k, v]); return Promise.resolve({ error: null }); } };
    return q; } }) };
  await leadAlsGebuchtMarkieren(sb, 'L1');
  assert.deepEqual(updates, [{ t: 'leads', patch: { status: 'booked' }, f: [['eq', 'id', 'L1'], ['in', 'status', ['new', 'contacted']]] }]);
  await leadAlsGebuchtMarkieren(sb, null);
  assert.equal(updates.length, 1);
});

// A4 Versandprotokoll (RED -> GREEN): DEK-Subkey-HMAC, atomare Reservierung,
// Doppelklick-Idempotenz, 2-Worker-Sperre (in_arbeit -> 409), geaenderter Inhalt -> 409, keine Klartext-PHI.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const DEK = 'a'.repeat(64);

test('A4 baueMailPruefwerte: strenger 64-Hex-DEK, kein Klartext, deterministischer HMAC', async () => {
  const { baueMailPruefwerte } = await import('./mail-protokoll.js');
  assert.throws(() => baueMailPruefwerte({ art: 'frei', empfaenger: 'p@example.invalid', betreff: 'Hi', text: 'Hallo', dek: '' }), { status: 503 });
  assert.throws(() => baueMailPruefwerte({ art: 'frei', empfaenger: 'p@example.invalid', betreff: 'Hi', text: 'Hallo', dek: 'kurz' }), { status: 503 });

  const a = baueMailPruefwerte({ art: 'frei', empfaenger: 'Pat@Example.Invalid ', betreff: 'Termin', text: 'Hallo Welt', dek: DEK });
  const b = baueMailPruefwerte({ art: 'frei', empfaenger: 'pat@example.invalid', betreff: 'Termin', text: 'Hallo Welt', dek: DEK });
  const c = baueMailPruefwerte({ art: 'frei', empfaenger: 'pat@example.invalid', betreff: 'Termin', text: 'Geaendert', dek: DEK });
  assert.match(a.inhalt_hmac, /^[0-9a-f]{64}$/);
  assert.match(a.empfaenger_hmac, /^[0-9a-f]{64}$/);
  assert.equal(a.inhalt_hmac, b.inhalt_hmac, 'Empfaenger wird normalisiert');
  assert.equal(a.empfaenger_hmac, b.empfaenger_hmac);
  assert.notEqual(a.inhalt_hmac, c.inhalt_hmac);
  const raw = JSON.stringify(a);
  assert.ok(!raw.includes('example.invalid') && !raw.includes('Hallo Welt') && !raw.includes('Termin'));
});

test('A4 reserviereMailVersand & schliesseMailVersandAb: frisch, Doppelklick, in_arbeit-409, Inhaltskonflikt-409', async () => {
  const { baueMailPruefwerte, reserviereMailVersand, schliesseMailVersandAb } = await import('./mail-protokoll.js');
  /** @type {Map<string, any>} */
  const rows = new Map();
  const supabase = {
    from(/** @type {string} */ t) {
      assert.equal(t, 'mail_versandprotokoll');
      /** @type {Record<string, any>} */ const eqs = {};
      /** @type {any} */ let patch = null;
      /** @type {any} */
      const b = {
        select: () => b,
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { eqs[k] = v; return b; },
        insert: (/** @type {any} */ row) => ({
          select: () => ({
            single: async () => {
              const key = `${row.owner_id}:${row.idempotenz_schluessel}`;
              if (rows.has(key)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
              const saved = { id: `prot-${rows.size + 1}`, ...row };
              rows.set(key, saved);
              return { data: saved, error: null };
            },
          }),
        }),
        update: (/** @type {any} */ p) => { patch = p; return b; },
        maybeSingle: async () => {
          const hit = [...rows.values()].find((r) => Object.entries(eqs).every(([k, v]) => r[k] === v));
          return { data: hit ? { ...hit } : null, error: null };
        },
        then: (/** @type {any} */ res, /** @type {any} */ rej) => {
          if (patch) {
            for (const r of rows.values()) {
              if (Object.entries(eqs).every(([k, v]) => r[k] === v)) Object.assign(r, patch);
            }
          }
          return Promise.resolve({ data: null, error: null }).then(res, rej);
        },
      };
      return b;
    },
  };

  const p1 = baueMailPruefwerte({ art: 'frei', empfaenger: 'pat@example.invalid', betreff: 'Hallo', text: 'Inhalt 1', dek: DEK });
  const p2 = baueMailPruefwerte({ art: 'frei', empfaenger: 'pat@example.invalid', betreff: 'Hallo', text: 'Inhalt 2', dek: DEK });

  // 1. Erst-Reservierung -> in_arbeit
  const r1 = await reserviereMailVersand(supabase, {
    ownerId: 'o1', createdBy: 'o1', art: 'frei', idempotenzSchluessel: 'mail-key-0001',
    kanal: 'smtp', pruefwerte: p1,
  });
  assert.equal(r1.neu, true);
  assert.equal(r1.zeile.status, 'in_arbeit');

  // 2. Zweiter Worker mit gleichem Schluessel waehrend in_arbeit -> 409 VERSAND_LAEUFT
  const rBusy = await reserviereMailVersand(supabase, {
    ownerId: 'o1', createdBy: 'o1', art: 'frei', idempotenzSchluessel: 'mail-key-0001',
    kanal: 'smtp', pruefwerte: p1,
  });
  assert.equal(rBusy.neu, false);
  assert.equal(rBusy.konflikt, 'VERSAND_LAEUFT');

  // 3. Abschluss -> angenommen
  await schliesseMailVersandAb(supabase, { id: r1.zeile.id, ownerId: 'o1', status: 'angenommen', fehlerCode: null });

  // 4. Doppelklick mit gleichem Inhalt -> gespeicherter Status ohne Zweitversand
  const rDup = await reserviereMailVersand(supabase, {
    ownerId: 'o1', createdBy: 'o1', art: 'frei', idempotenzSchluessel: 'mail-key-0001',
    kanal: 'smtp', pruefwerte: p1,
  });
  assert.equal(rDup.neu, false);
  assert.equal(rDup.duplikat, true);
  assert.equal(rDup.zeile.status, 'angenommen');

  // 5. Gleicher Schluessel mit geaendertem Inhalt -> 409 IDEMPOTENZ_KONFLIKT
  const rDiff = await reserviereMailVersand(supabase, {
    ownerId: 'o1', createdBy: 'o1', art: 'frei', idempotenzSchluessel: 'mail-key-0001',
    kanal: 'smtp', pruefwerte: p2,
  });
  assert.equal(rDiff.neu, false);
  assert.equal(rDiff.konflikt, 'IDEMPOTENZ_KONFLIKT');
});

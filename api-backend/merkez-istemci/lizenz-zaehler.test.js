import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { strengereVertretung, zaehlerAbgleichen, leseZaehler } from './lizenz-zaehler.js';

test('strengereVertretung: späteres Jahr gewinnt, im selben Jahr die höhere Anzahl, immer das spätere Ende', () => {
  assert.deepEqual(strengereVertretung({ jahr: 2027, anzahl: 0 }, { jahr: 2027, anzahl: 2 }), { jahr: 2027, anzahl: 2, bis: null });
  assert.equal(strengereVertretung({ jahr: 2028, anzahl: 1 }, { jahr: 2027, anzahl: 2 }).anzahl, 1);
  assert.equal(strengereVertretung({ bis: '2027-01-10T00:00:00Z' }, { bis: '2027-01-01T00:00:00Z' }).bis, '2027-01-10T00:00:00Z');
});

/** Minimaler Client: eine Lizenzzeile, Profile mit azubi_bis; merkt sich die Updates. */
function fake(zeile, konten) {
  const updates = [];
  return {
    updates,
    from: (tabelle) => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: zeile, error: null }) }),
        not: async () => ({ data: konten, error: null }),
      }),
      update: (werte) => ({ eq: async (_s, id) => { updates.push({ tabelle, id, werte }); return { error: null }; } }),
    }),
  };
}

test('Abgleich: zurückgespielter DB-Stand setzt weder Vertretungszähler noch Azubi-Frist zurück', async () => {
  const pfad = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lz-')), 'lizenz.json');
  const erst = fake({ vertretung_jahr: 2027, vertretung_anzahl: 2, vertretung_bis: null }, [{ id: 'a', azubi_bis: '2027-03-01T00:00:00Z' }]);
  await zaehlerAbgleichen({ supabase: erst, pfad, uhrSek: 1_800_000_000 });
  assert.equal(leseZaehler(pfad).vertretung.anzahl, 2);

  const dump = fake({ vertretung_jahr: null, vertretung_anzahl: 0, vertretung_bis: null }, [{ id: 'a', azubi_bis: '2027-06-01T00:00:00Z' }]);
  await zaehlerAbgleichen({ supabase: dump, pfad, uhrSek: 1_800_000_100 });
  const lizenzZeile = dump.updates.find((u) => u.tabelle === 'box_lizenz_status').werte;
  assert.equal(lizenzZeile.vertretung_anzahl, 2);
  assert.equal(lizenzZeile.uhr_stand, new Date(1_800_000_100_000).toISOString());
  assert.deepEqual(dump.updates.find((u) => u.tabelle === 'profiles'), { tabelle: 'profiles', id: 'a', werte: { azubi_bis: '2027-03-01T00:00:00Z' } });
});

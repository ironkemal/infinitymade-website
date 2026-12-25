import test from 'node:test';
import assert from 'node:assert/strict';
import { belegMass, belegPfad, belegVorgemerkt, haengeBelegAn, merkeBeleg, speichereBeleg, verwerfeBeleg } from './rezept-beleg.js';

const IDS = { ownerId: 'o', patientId: 'p', prescriptionId: 'r', userId: 'u' };
const beleg = () => ({ blob: { size: 1234 }, kennung: 'k1' });

/** Ablage + Tabelle im Speicher. `fehler` liefert je Aufruf einen Fehler oder nichts. */
function fake(fehler = () => null) {
  const dateien = new Set(); const zeilen = []; const ablauf = [];
  const melde = (was) => { ablauf.push(was); return fehler(was, ablauf.filter((x) => x === was).length); };
  return { dateien, zeilen, ablauf,
    storage: { from: (bucket) => ({
      upload: async (pfad, _blob, opt) => {
        assert.equal(bucket, 'patient-documents'); assert.equal(opt.upsert, false); assert.equal(opt.contentType, 'image/jpeg');
        const e = melde('hoch'); if (e) return { error: e };
        if (dateien.has(pfad)) return { error: { statusCode: '409', message: 'The resource already exists' } };
        dateien.add(pfad); return { error: null };
      },
      remove: async ([pfad]) => { ablauf.push('weg'); if (!zeilen.some((z) => z.storage_path === pfad)) dateien.delete(pfad); return { error: null }; },
    }) },
    from: () => {
      const f = [];
      const q = { select: () => q, eq: (k, v) => { f.push([k, v]); return q; },
        limit: async () => ({ data: zeilen.filter((z) => f.every(([k, v]) => z[k] === v)), error: null }),
        insert: async (z) => { const e = melde('zeile'); if (e !== 'antwort-verloren') { if (e) return { error: e }; zeilen.push(z); return { error: null }; }
          zeilen.push(z); return { error: { message: 'Failed to fetch' } }; } };
      return q;
    } };
}

test('Maß: lange Kante höchstens 3000, kleine Bilder bleiben', () => {
  assert.deepEqual(belegMass(4000, 3000), { breite: 3000, hoehe: 2250 });
  assert.deepEqual(belegMass(800, 1100), { breite: 800, hoehe: 1100 });
});

test('Speichern legt Datei und Zeile an, ohne Namen aus der Quelldatei', async () => {
  const sb = fake(); await speichereBeleg(sb, IDS, beleg());
  assert.deepEqual([...sb.dateien], ['o/p/rezept/r/verordnung_scan_k1.jpg']);
  assert.equal(sb.zeilen.length, 1);
  assert.equal(sb.zeilen[0].art, 'verordnung_scan');
  assert.equal(sb.zeilen[0].uploaded_by, 'u');
  assert.match(sb.zeilen[0].dateiname, /^Verordnung_\d{4}-\d\d-\d\d\.jpg$/);
  assert.equal(belegPfad(IDS, beleg()), 'o/p/rezept/r/verordnung_scan_k1.jpg');
});

test('Scheitert die Zeile, bleibt keine Datei zurück', async () => {
  const sb = fake((was) => (was === 'zeile' ? { code: '23514' } : null));
  await assert.rejects(speichereBeleg(sb, IDS, beleg()));
  assert.equal(sb.dateien.size, 0);
});

test('Verlorene Antwort: der zweite Versuch legt nichts doppelt an', async () => {
  const sb = fake((was, n) => (was === 'zeile' && n === 1 ? 'antwort-verloren' : null));
  merkeBeleg(beleg());
  assert.equal(await haengeBelegAn(sb, IDS, undefined, 0), true);
  assert.equal(sb.zeilen.length, 1);
  assert.equal(sb.dateien.size, 1);
  assert.equal(belegVorgemerkt(), null);
});

test('Anhängen: zwei stille Wiederholungen, dann fragen; bei Nein bleibt es beim Fehler', async () => {
  let fragen = 0;
  const kaputt = fake((was) => (was === 'hoch' ? { statusCode: '500' } : null));
  merkeBeleg(beleg());
  assert.equal(await haengeBelegAn(kaputt, IDS, async () => { fragen++; return fragen < 2; }, 0), false);
  assert.equal(fragen, 2);
  assert.equal(kaputt.ablauf.filter((x) => x === 'hoch').length, 6);
  const kurz = fake((was, n) => (was === 'hoch' && n < 3 ? { code: 'PT409' } : null));
  assert.equal(await haengeBelegAn(kurz, IDS, async () => { throw new Error('darf nicht fragen'); }, 0), true);
});

test('Ohne vorgemerkten Scan passiert nichts; fehlt die Verordnung, wird es gemeldet', async () => {
  verwerfeBeleg(); const sb = fake();
  assert.equal(await haengeBelegAn(sb, IDS), true);
  assert.deepEqual(sb.ablauf, []);
  merkeBeleg(beleg());
  assert.equal(await haengeBelegAn(sb, { ...IDS, prescriptionId: undefined }), false);
  verwerfeBeleg();
});

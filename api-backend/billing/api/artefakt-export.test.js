import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { schreibeAbrechnungsdateienExport, csvZelle, ordnerName } from './artefakt-export.js';

const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const FREMD = 'bbbbbbbb-0000-0000-0000-000000000009';

/** Kleine Tabellen-Attrappe mit eq/order/range/maybeSingle + Storage. */
function fake({ abrechnungen, versionen, dateien, downloadFehler = new Set() }) {
  const tabellen = { abrechnung: abrechnungen, abrechnung_artefakt_version: versionen };
  return {
    from(/** @type {string} */ t) {
      let zeilen = [...(/** @type {any} */ (tabellen)[t] || [])];
      let von = 0; let bis = Infinity;
      const q = {
        select: () => q,
        eq: (/** @type {string} */ k, /** @type {any} */ v) => { zeilen = zeilen.filter((r) => r[k] === v); return q; },
        order: () => q,
        range: (/** @type {number} */ a, /** @type {number} */ b) => { von = a; bis = b; return q; },
        maybeSingle: async () => ({ data: zeilen[0] || null, error: null }),
        then: (/** @type {any} */ res) => res({ data: zeilen.slice(von, bis + 1), error: null }),
      };
      return q;
    },
    storage: { from: () => ({ download: async (/** @type {string} */ pfad) => (downloadFehler.has(pfad) || !(pfad in dateien) ? { data: null, error: { message: 'x' } } : { data: new Blob([dateien[pfad]]), error: null }) }) },
  };
}
const sammler = () => { /** @type {Map<string, string>} */ const m = new Map(); return { m, zip: { datei: async (/** @type {string} */ p, /** @type {Buffer} */ b) => { m.set(p, b.toString('utf8')); } } }; };

const dta = Buffer.from('UNA:+.? \'UNB+test\'');
const auf = Buffer.from('AUFTRAG');
const enc = Buffer.from('VERSCHLUESSELT');
const pfad = (/** @type {string} */ n) => `${A}/${n}`;
function basis() {
  return {
    abrechnungen: [
      { id: 'ab111111-1', owner_id: A, dateiname: 'ESOL0001', status: 'gesendet', created_at: '2026-11-03T10:00:00Z' },
      { id: 'fremd-1', owner_id: FREMD, dateiname: 'FREMD0001', status: 'gesendet', created_at: '2026-11-04T10:00:00Z' },
    ],
    versionen: [
      { id: 'v1', owner_id: A, abrechnung_id: 'ab111111-1', role: 'dta', kind: 'dta', state: 'published', sha256: sha(dta), storage_path: pfad('a.dta'), created_at: '2026-11-03T10:00:01Z' },
      { id: 'v2', owner_id: A, abrechnung_id: 'ab111111-1', role: 'auftrag', kind: 'auf', state: 'published', sha256: sha(auf), storage_path: pfad('a.auf'), created_at: '2026-11-03T10:00:02Z' },
      { id: 'v3', owner_id: A, abrechnung_id: 'ab111111-1', role: 'encrypted', kind: 'enc', state: 'published', sha256: sha(enc), storage_path: pfad('a.enc'), created_at: '2026-11-03T10:00:03Z' },
      { id: 'v4', owner_id: A, abrechnung_id: 'ab111111-1', role: 'dta', kind: 'dta', state: 'retired', sha256: 'x', storage_path: pfad('alt.dta'), created_at: '2026-11-03T09:00:00Z' },
      { id: 'vf', owner_id: FREMD, abrechnung_id: 'fremd-1', role: 'dta', kind: 'dta', state: 'published', sha256: sha(dta), storage_path: `${FREMD}/f.dta`, created_at: '2026-11-04T10:00:01Z' },
    ],
    dateien: { [pfad('a.dta')]: dta, [pfad('a.auf')]: auf, [pfad('a.enc')]: enc, [`${FREMD}/f.dta`]: dta },
  };
}

test('Export: nur eigener Mandant, DTA + Auftragsdatei im Abrechnungsordner, keine .enc, keine ausgemusterte Version', async () => {
  const s = sammler();
  const r = await schreibeAbrechnungsdateienExport({ db: fake(basis()), ownerId: A, zip: s.zip, jetzt: new Date('2026-12-09T10:00:00Z') });
  assert.deepEqual(r, { abrechnungen: 1, dateien: 2, fehler: 0 });
  const ordner = ordnerName('ab111111-1', 'ESOL0001', '2026-11-03T10:00:00Z');
  assert.deepEqual([...s.m.keys()].sort(), [`${ordner}/ESOL0001.AUF`, `${ordner}/ESOL0001.dta`, 'UEBERSICHT.csv'].sort());
  assert.equal(s.m.get(`${ordner}/ESOL0001.dta`), dta.toString());
  assert.ok(![...s.m.keys()].some((k) => k.includes('FREMD')));
  assert.match(String(s.m.get('UEBERSICHT.csv')), /ab111111-1/);
  assert.doesNotMatch(String(s.m.get('UEBERSICHT.csv')), /fremd-1/);
});

test('Fehlende Datei und Hash-Abweichung: FEHLER.txt, die übrigen Dateien bleiben', async () => {
  const b = basis();
  b.dateien[pfad('a.auf')] = Buffer.from('MANIPULIERT');
  const s = sammler();
  const r = await schreibeAbrechnungsdateienExport({ db: fake(b), ownerId: A, zip: s.zip });
  assert.equal(r.dateien, 1); assert.equal(r.fehler, 1);
  assert.match(String(s.m.get('FEHLER.txt')), /HASH_ABWEICHUNG/);
  assert.match(String(s.m.get('UEBERSICHT.csv')), /HASH_ABWEICHUNG/);
});

test('Abrechnung ohne Registerdatei wird in der Übersicht genannt, nicht verschwiegen', async () => {
  const b = basis(); b.versionen = b.versionen.filter((v) => v.owner_id !== A);
  const s = sammler();
  const r = await schreibeAbrechnungsdateienExport({ db: fake(b), ownerId: A, zip: s.zip });
  assert.equal(r.dateien, 0);
  assert.match(String(s.m.get('UEBERSICHT.csv')), /keine herunterladbare Datei im Register/);
});

test('ZIP-Grenzfehler brechen ab statt still zu kürzen', async () => {
  const zip = { datei: async (/** @type {string} */ p) => { if (p.endsWith('.dta')) throw new Error('ZIP_ZU_GROSS'); } };
  await assert.rejects(() => schreibeAbrechnungsdateienExport({ db: fake(basis()), ownerId: A, zip }), /ZIP_ZU_GROSS/);
});

test('CSV: Formelstart und Trennzeichen neutralisiert', () => {
  assert.equal(csvZelle('=1+1'), "'=1+1");
  assert.equal(csvZelle('a;b'), '"a;b"');
  assert.equal(csvZelle('x"y'), '"x""y"');
  assert.equal(csvZelle(null), '');
});

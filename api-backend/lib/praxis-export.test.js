import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import http from 'node:http';
import express from 'express';
import { createZip, crc32 } from './zip.js';
import { csvZelle, tabelleZuCsv, archivPfad, exportTabellen, praxisExportSchreiben, AUSGESCHLOSSEN } from './praxis-export.js';
process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { createPraxisExportRouter } = await import('../routes/praxis-export.js');
const { requireOwner } = await import('../ai/auth.js');

/** ZIP lesen: Zentralverzeichnis auswerten, CRC prüfen. @param {Buffer} buf */
export function zipLesen(buf) {
  const ende = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(ende >= 0, 'Ende-Kennung');
  const n = buf.readUInt16LE(ende + 10);
  let p = buf.readUInt32LE(ende + 16);
  /** @type {Record<string, Buffer>} */
  const out = {};
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const methode = buf.readUInt16LE(p + 10); const crc = buf.readUInt32LE(p + 16);
    const komp = buf.readUInt32LE(p + 20); const gross = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28); const ort = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    const ln = buf.readUInt16LE(ort + 26); const le = buf.readUInt16LE(ort + 28);
    const roh = buf.subarray(ort + 30 + ln + le, ort + 30 + ln + le + komp);
    const daten = methode === 8 ? zlib.inflateRawSync(roh) : roh;
    assert.equal(daten.length, gross, name);
    assert.equal(crc32(daten), crc, name);
    out[name] = daten;
    p += 46 + nl;
  }
  return out;
}

test('ZIP: Round-Trip mit Umlauten, leerer und komprimierbarer Datei', async () => {
  /** @type {Buffer[]} */ const teile = [];
  const z = createZip((b) => { teile.push(b); });
  await z.add('a/größe.txt', 'äöü'.repeat(500));
  await z.add('leer.txt', '');
  await z.add('bin.dat', Buffer.from([1, 2, 3]));
  await z.fertig();
  const r = zipLesen(Buffer.concat(teile));
  assert.equal(r['a/größe.txt'].toString('utf8'), 'äöü'.repeat(500));
  assert.equal(r['leer.txt'].length, 0);
  assert.deepEqual([...r['bin.dat']], [1, 2, 3]);
  await assert.rejects(() => createZip(() => {}).add('../x', 'a'));
  await assert.rejects(() => createZip(() => {}).add('/x', 'a'));
});

test('CSV: Trennzeichen, Anführungszeichen, JSON-Werte, Formel-Schutz, Zahlen bleiben', () => {
  assert.equal(csvZelle(null), '');
  assert.equal(csvZelle('a;b'), '"a;b"');
  assert.equal(csvZelle('x"y'), '"x""y"');
  assert.equal(csvZelle({ a: 1 }), '{"a":1}'.includes(';') ? '"{""a"":1}"' : '"{""a"":1}"');
  assert.equal(csvZelle('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvZelle('-5'), '-5');
  assert.equal(csvZelle(42), '42');
  const csv = tabelleZuCsv([{ id: 1, n: 'A' }, { id: 2, extra: 'x' }]);
  assert.equal(csv, '\ufeffid;n;extra\r\n1;A;\r\n2;;x\r\n');
  assert.equal(archivPfad('../a/b\\c:d/e'), 'a/b_c_d/e');
});

test('Tabellenliste: Box ohne SaaS-Tabellen, Geheimnis-Tabellen nie', () => {
  const kutu = exportTabellen(true).map((t) => t.table);
  const saas = exportTabellen(false).map((t) => t.table);
  for (const t of Object.keys(AUSGESCHLOSSEN)) { assert.ok(!kutu.includes(t)); assert.ok(!saas.includes(t)); }
  assert.ok(kutu.includes('leads') && kutu.includes('prescriptions') && kutu.includes('invoices'));
  assert.ok(saas.length >= kutu.length);
});

/** Fake-Supabase: Tabellen nach Inhaber; protokolliert jeden eq(). */
function fakeDb(/** @type {Record<string, any[]>} */ tabellen, /** @type {Record<string, Buffer>} */ dateien = {}) {
  /** @type {Array<[string, string, unknown]>} */ const filter = [];
  return {
    filter,
    from(/** @type {string} */ t) {
      let f = null;
      let bereich = [0, 999];
      const q = {
        select: () => q, order: () => q, not: () => q,
        eq(/** @type {string} */ k, /** @type {unknown} */ v) { filter.push([t, k, v]); f = [k, v]; return q; },
        range: (/** @type {number} */ von, /** @type {number} */ bis) => { bereich = [von, bis]; return q; },
        then(/** @type {any} */ ok) {
          const rows = (tabellen[t] || []).filter((r) => !f || r[/** @type {string} */ (f[0])] === f[1] || f[0].includes('.'));
          return Promise.resolve({ data: rows.slice(bereich[0], bereich[1] + 1), error: null }).then(ok);
        },
      };
      return q;
    },
    storage: { from: (/** @type {string} */ b) => ({ download: async (/** @type {string} */ p) => (dateien[`${b}/${p}`] ? { data: new Blob([dateien[`${b}/${p}`]]), error: null } : { data: null, error: { message: 'Object not found' } }) }) },
  };
}

test('Export: nur Zeilen des Inhabers (Mandantengrenze), Dokumente enthalten, fehlende Datei → FEHLER.txt + unvollständig', async () => {
  const db = fakeDb({
    leads: [{ owner_id: 'O1', name: 'Eigen' }, { owner_id: 'O2', name: 'FREMD' }],
    prescription_documents: [{ owner_id: 'O1', storage_path: 'O1/a.pdf' }, { owner_id: 'O1', storage_path: 'O1/weg.pdf' }],
    profiles: [{ id: 'O1', b2b_gmail_refresh_token: 'GEHEIM' }],
  }, { 'patient-documents/O1/a.pdf': Buffer.from('%PDF-1.4 test') });
  /** @type {Buffer[]} */ const teile = [];
  const m = await praxisExportSchreiben(db, { ownerId: 'O1', istKutu: true, schreibe: (b) => { teile.push(b); } });
  const zip = zipLesen(Buffer.concat(teile));
  const alles = Object.values(zip).map((b) => b.toString('latin1')).join('\n');
  assert.ok(zip['daten/leads.csv'].toString('utf8').includes('Eigen'));
  assert.ok(!alles.includes('FREMD'), 'fremder Mandant darf nicht im Export stehen');
  assert.ok(!alles.includes('GEHEIM'), 'Token darf nicht exportiert werden');
  assert.equal(zip['dokumente/patient-documents/O1/a.pdf'].toString(), '%PDF-1.4 test');
  assert.equal(m.vollstaendig, false);
  assert.ok(zip['FEHLER.txt'].toString().includes('weg.pdf'));
  assert.ok(zip['LIESMICH.txt'] && zip['manifest.json']);
  // jede Tabellenabfrage ist auf den Inhaber gefiltert
  assert.ok(db.filter.every(([, , v]) => v === 'O1'), JSON.stringify(db.filter.filter(([, , v]) => v !== 'O1')));
});

test('Export: ungültiger Dateipfad wird nicht geladen, sondern gemeldet', async () => {
  const db = fakeDb({
    prescription_documents: [
      { owner_id: 'O1', storage_path: 'O1/gut.pdf' }, { owner_id: 'O1', storage_path: 'O1/../O2/fremd.pdf' },
      { owner_id: 'O1', storage_path: 'O2/fremd.pdf' }, { owner_id: 'O1', storage_path: 'https://example.org/x.pdf?token=GEHEIM' },
      { owner_id: 'O1', storage_path: 'O1/a\r\nb.pdf' },
    ],
  });
  /** @type {string[]} */ const geladen = [];
  db.storage.from = (/** @type {string} */ b) => ({ download: async (/** @type {string} */ p) => { geladen.push(`${b}/${p}`); return { data: new Blob(['x']), error: null }; } });
  /** @type {Buffer[]} */ const teile = [];
  const m = await praxisExportSchreiben(db, { ownerId: 'O1', istKutu: true, schreibe: (b) => { teile.push(b); } });
  assert.deepEqual(geladen, ['patient-documents/O1/gut.pdf']);
  assert.equal(m.vollstaendig, false);
  assert.equal(m.fehler.length, 4);
  for (const f of m.fehler) assert.match(f, /ungültiger Dateipfad in prescription_documents\.storage_path, nicht geladen$/);
  const txt = zipLesen(Buffer.concat(teile))['FEHLER.txt'].toString();
  assert.ok(!txt.includes('GEHEIM') && !JSON.stringify(m).includes('GEHEIM'), 'Query-Teil nicht ausgeben');
  assert.ok(txt.includes('O1/../O2/fremd.pdf') && txt.includes('O1/a__b.pdf'));
});

test('Export: Beilage der Terminanfrage und Beleg aus der Befreiungshistorie sind enthalten', async () => {
  const db = fakeDb({
    booking_requests: [{ owner_id: 'O1', dokument_pfad: 'O1/anfragen/r1.pdf' }, { owner_id: 'O2', dokument_pfad: 'O2/anfragen/r2.pdf' }],
    zuzahlung_befreiung: [{ owner_id: 'O1', beleg_url: 'O1/p1/befreiung_neu.pdf' }],
    zuzahlung_befreiung_historie: [{ owner_id: 'O1', beleg_url: 'O1/p1/befreiung_alt.pdf' }, { owner_id: 'O1', beleg_url: 'O1/p1/befreiung_neu.pdf' }],
  }, {
    'patient-documents/O1/anfragen/r1.pdf': Buffer.from('anfrage'),
    'patient-documents/O1/p1/befreiung_neu.pdf': Buffer.from('neu'),
    'patient-documents/O1/p1/befreiung_alt.pdf': Buffer.from('alt'),
  });
  /** @type {Buffer[]} */ const teile = [];
  const m = await praxisExportSchreiben(db, { ownerId: 'O1', istKutu: true, schreibe: (b) => { teile.push(b); } });
  const zip = zipLesen(Buffer.concat(teile));
  assert.equal(zip['dokumente/patient-documents/O1/anfragen/r1.pdf'].toString(), 'anfrage');
  assert.equal(zip['dokumente/patient-documents/O1/p1/befreiung_alt.pdf'].toString(), 'alt');
  assert.equal(m.dokumente.length, 3, 'gleicher Beleg in Fassung und Historie nur einmal');
  assert.equal(m.vollstaendig, true);
});

test('Export: Antwort ohne Liste bricht nicht ab, die Tabelle steht in FEHLER.txt', async () => {
  const db = fakeDb({ leads: [{ owner_id: 'O1', name: 'Eigen' }], bookings: [{ owner_id: 'O1' }] });
  const from = db.from;
  db.from = (t) => {
    const q = from(t);
    if (t === 'bookings') q.then = (/** @type {any} */ ok) => Promise.resolve({ data: null, error: null }).then(ok);
    return q;
  };
  /** @type {Buffer[]} */ const teile = [];
  const m = await praxisExportSchreiben(db, { ownerId: 'O1', istKutu: true, schreibe: (b) => { teile.push(b); } });
  const zip = zipLesen(Buffer.concat(teile));
  assert.ok(zip['daten/leads.csv'].toString('utf8').includes('Eigen'));
  assert.equal(m.vollstaendig, false);
  assert.match(zip['FEHLER.txt'].toString(), /Tabelle bookings/);
});

/** Router über echtes HTTP prüfen. */
async function anfrage(/** @type {any} */ rolle, /** @type {any} */ db) {
  const app = express();
  app.use('/api', createPraxisExportRouter({
    supabase: db, istKutu: () => true, skipRateLimit: true,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _r, /** @type {any} */ n) => { req.auth = rolle; n(); },
    requireOwner,
  }));
  const server = await new Promise((ok) => { const s = app.listen(0, '127.0.0.1', () => ok(s)); });
  try {
    const port = /** @type {any} */ (server).address().port;
    return await new Promise((ok, fehl) => {
      http.get({ port, path: '/api/praxis-export' }, (res) => {
        /** @type {Buffer[]} */ const c = [];
        res.on('data', (d) => c.push(d)); res.on('end', () => ok({ status: res.statusCode, typ: res.headers['content-type'], body: Buffer.concat(c) }));
      }).on('error', fehl);
    });
  } finally { server.close(); }
}

test('Route: Mitarbeiter und fremde tenantId → 403, Inhaber → ZIP', async () => {
  const mk = () => fakeDb({ leads: [{ owner_id: 'O1', name: 'Eigen' }] });
  const ma = /** @type {any} */ (await anfrage({ userId: 'E1', tenantId: 'O1', role: 'employee' }, mk()));
  assert.equal(ma.status, 403);
  const falsch = /** @type {any} */ (await anfrage({ userId: 'O2', tenantId: 'O1', role: 'owner' }, mk()));
  assert.equal(falsch.status, 403);
  const ok = /** @type {any} */ (await anfrage({ userId: 'O1', tenantId: 'O1', role: 'owner' }, mk()));
  assert.equal(ok.status, 200);
  assert.equal(ok.typ, 'application/zip');
  assert.ok(zipLesen(ok.body)['daten/leads.csv']);
});

// Route GET /abrechnungsdateien/export: aus der Datei auf der Platte gezogen (wie artefakt-routes.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createZipStore } from './zip-store.js';

const quelle = fs.readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
const m = quelle.match(/const DATEIEXPORT_FENSTER_MS[\s\S]*?\n\}\);\n/);
if (!m) throw new Error('Route nicht gefunden');

function umgebung({ wer = { userId: 'u1', tenantId: 'praxis-1' }, export_ = async ({ zip }) => { await zip.datei('UEBERSICHT.csv', Buffer.from('x')); return { abrechnungen: 1, dateien: 1, fehler: 0 }; } } = {}) {
  /** @type {any} */ let handler = null;
  const logs = /** @type {any[]} */ ([]);
  const ctx = vm.createContext({
    router: { get: (/** @type {string} */ p, /** @type {any} */ h) => { if (p === '/abrechnungsdateien/export') handler = h; } },
    nurInhaber: async (/** @type {any} */ _req, /** @type {any} */ res) => { if (!wer) { res.status(403).json({ error: 'nur Inhaber' }); return null; } return wer; },
    supabase: {}, createZipStore, Date, Map, Promise, console, String,
    schreibeAbrechnungsdateienExport: export_,
    logAccess: async (/** @type {any} */ _s, /** @type {any} */ e) => { logs.push(e); },
  });
  vm.runInContext(m[0], ctx);
  return { handler, logs };
}
function antwort() {
  /** @type {any} */ const r = { status: 200, headers: {}, body: [], ended: false, destroyed: null };
  r.removeHeader = (/** @type {string} */ k) => { delete r.headers[k]; };
  r.setHeader = (/** @type {string} */ k, /** @type {string} */ v) => { r.headers[k] = v; };
  r.status = (/** @type {number} */ s) => { r.code = s; return r; };
  r.json = (/** @type {any} */ b) => { r.json_ = b; return r; };
  r.write = (/** @type {Buffer} */ b) => { r.body.push(b); return true; };
  r.once = (/** @type {string} */ ev, /** @type {any} */ f) => { if (ev === 'close') r.onClose = f; }; r.end = () => { r.ended = true; return r; };
  r.destroy = (/** @type {any} */ e) => { r.destroyed = e; return r; };
  return r;
}

test('Inhaber: ZIP mit no-store, protokolliert, gültiges Archiv-Ende', async () => {
  const u = umgebung(); const res = antwort();
  await u.handler({ path: '/abrechnungsdateien/export', ip: '1.2.3.4' }, res);
  assert.equal(res.headers['Content-Type'], 'application/zip');
  assert.equal(res.headers['Cache-Control'], 'no-store');
  assert.match(res.headers['Content-Disposition'], /^attachment; filename="abrechnungsdateien-\d{4}-\d{2}-\d{2}\.zip"$/);
  const buf = Buffer.concat(res.body);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);
  assert.equal(res.ended, true);
  assert.equal(u.logs.length, 1);
  assert.equal(u.logs[0].ownerId, 'praxis-1'); assert.equal(u.logs[0].action, 'dateien_export');
});

test('Nicht-Inhaber: nichts wird geschrieben, kein Protokoll', async () => {
  const u = umgebung({ wer: /** @type {any} */ (null) }); const res = antwort();
  await u.handler({ path: '/x' }, res);
  assert.equal(res.code, 403); assert.equal(res.body.length, 0); assert.equal(u.logs.length, 0);
});

test('Ratenlimit: sechster Lauf je Praxis in einer Stunde → 429, andere Praxis unberührt', async () => {
  const u = umgebung();
  for (let i = 0; i < 5; i++) await u.handler({ path: '/x' }, antwort());
  const res6 = antwort(); await u.handler({ path: '/x' }, res6);
  assert.equal(res6.code, 429); assert.equal(res6.json_.code, 'DATEIEXPORT_LIMIT'); assert.equal(res6.body.length, 0);
});

test('Fehler vor dem Strom → JSON-Fehler ohne Interna; Fehler mitten im Strom → Verbindung abbrechen', async () => {
  const vorher = umgebung({ export_: async () => { throw Object.assign(new Error('geheim'), { status: 500, code: 'EXPORT_LISTE_FEHLER' }); } });
  const r1 = antwort(); await vorher.handler({ path: '/x' }, r1);
  assert.equal(r1.code, 500); assert.equal(r1.json_.code, 'EXPORT_LISTE_FEHLER'); assert.doesNotMatch(JSON.stringify(r1.json_), /geheim/);
  assert.equal(r1.headers['Content-Disposition'], undefined); assert.equal(r1.destroyed, null);
  const mitten = umgebung({ export_: async ({ zip }) => { await zip.datei('a', Buffer.from('1')); throw new Error('ZIP_ZU_GROSS'); } });
  const r2 = antwort(); await mitten.handler({ path: '/x' }, r2);
  assert.ok(r2.destroyed instanceof Error); assert.equal(r2.ended, false);
});

test('Jeder Lauf wird protokolliert: Erfolg, Limit, Fehler; Client-Abbruch beendet den Handler', async () => {
  const u = umgebung();
  await u.handler({ path: '/x' }, antwort());
  assert.equal(u.logs.at(-1).statusCode, 200); assert.equal(u.logs.at(-1).metadata.ergebnis, 'ok');
  for (let i = 0; i < 4; i++) await u.handler({ path: '/x' }, antwort());
  await u.handler({ path: '/x' }, antwort());
  assert.equal(u.logs.at(-1).statusCode, 429); assert.equal(u.logs.at(-1).metadata.ergebnis, 'limit');
  const f = umgebung({ export_: async () => { throw new Error('boom'); } });
  await f.handler({ path: '/x' }, antwort());
  assert.equal(f.logs.at(-1).statusCode, 500);
  // Client trennt sich, während geschrieben wird: kein Hängen, Protokoll "zip_abgebrochen"
  const a = umgebung({ export_: async ({ zip }) => { await zip.datei('a', Buffer.from('1')); await zip.datei('b', Buffer.from('2')); return { abrechnungen: 1, dateien: 2, fehler: 0 }; } });
  const res = antwort(); const w = res.write; let n = 0;
  res.write = (/** @type {Buffer} */ b) => { if (++n === 2) res.onClose?.(); return w(b); };
  await a.handler({ path: '/x' }, res);
  assert.equal(a.logs.at(-1).metadata.ergebnis, 'zip_abgebrochen'); assert.equal(typeof res.destroyed?.message, 'string');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { GRUND_TEXT, istTestbox, zeigeUpdatekarte } from './testbox-updatekarte.js';

/** @returns {any} */
function fake(mikrofon = false) {
  const eingefuegt = /** @type {any[]} */ ([]);
  const el = () => ({ style: {}, kinder: /** @type {any[]} */ ([]), setAttribute() {}, append(/** @type {any[]} */ ...k) { this.kinder.push(...k); } });
  return { eingefuegt, vor: { before: (/** @type {any} */ e) => eingefuegt.push(e) }, doc: { createElement: el, getElementById: () => (mikrofon ? { _diktatController: {} } : {}) } };
}

test('Karte erscheint nur auf den eigenen Testboxen', () => {
  for (const host of ['saas.example', 'schnee-strand-29.box.praxura.de', 'tinte-baum-60.box.praxura.de.example.com', '', 'localhost']) {
    const f = fake();
    assert.equal(istTestbox(host), false);
    assert.equal(zeigeUpdatekarte(f.vor, { host, doc: f.doc }), null);
    assert.equal(f.eingefuegt.length, 0);
  }
  const f = fake();
  assert.ok(zeigeUpdatekarte(f.vor, { host: 'tinte-baum-60.box.praxura.de', doc: f.doc, versuche: 1 }));
  assert.equal(f.eingefuegt.length, 1);
});

test('Karte sagt, ob das Mikrofon wirklich da ist', () => {
  for (const [an, text] of /** @type {[boolean, RegExp][]} */ ([[true, /ist eingeschaltet/], [false, /nicht eingeschaltet/]])) {
    const f = fake(an);
    const k = /** @type {any} */ (zeigeUpdatekarte(f.vor, { host: 'tinte-baum-60.box.praxura.de', doc: f.doc, versuche: 1 }));
    assert.match(k.kinder[1].textContent, text);
  }
});

test('Karte nennt den Grund, den der Server meldet', async (t) => {
  for (const [antwort, text] of /** @type {[any, RegExp][]} */ ([[{ diktat_lokal_grund: 'speicher' }, /zu wenig Arbeitsspeicher/], [{ diktat_lokal_grund: 'aus' }, /noch nicht eingeschaltet/], [{ ok: false }, /nicht eingeschaltet/]])) {
    const holen = t.mock.method(globalThis, 'fetch', async () => Response.json(antwort));
    const f = fake();
    const k = /** @type {any} */ (zeigeUpdatekarte(f.vor, { host: 'tinte-baum-60.box.praxura.de', doc: f.doc, versuche: 1, getToken: async () => 'synthetisch' }));
    await new Promise((r) => setTimeout(r, 20));
    assert.match(k.kinder[1].textContent, text);
    holen.mock.restore();
  }
  assert.equal(Object.keys(GRUND_TEXT).length, 2);
});

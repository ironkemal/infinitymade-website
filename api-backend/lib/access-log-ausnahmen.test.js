import test from 'node:test';
import assert from 'node:assert/strict';
import { accessLogger } from '../_lib/access-log.js';

/** Ruft die Middleware wie unter app.use('/api', …) auf und meldet, ob sie protokollieren wollte. */
function lauf(/** @type {string} */ baseUrl, /** @type {string} */ path) {
  /** @type {Array<() => void>} */
  const finish = [];
  let weiter = false;
  const mw = accessLogger(/** @type {any} */ ({ from() { throw new Error('nicht erwartet'); } }));
  mw(/** @type {any} */ ({ method: 'POST', baseUrl, path, headers: {} }),
    /** @type {any} */ ({ statusCode: 200, on: (/** @type {string} */ ev, /** @type {() => void} */ fn) => { if (ev === 'finish') finish.push(fn); } }),
    () => { weiter = true; });
  return { weiter, protokolliert: finish.length > 0 };
}

test('accessLogger: „Ausfall melden“ unter /api wird nicht doppelt protokolliert (protokolliert selbst, ohne IP)', () => {
  for (const p of ['/ausfall-melden', '/ausfall-melden/berechtigung', '/ausfall-melden/sperre-aufheben']) {
    const r = lauf('/api', p);
    assert.equal(r.weiter, true);
    assert.equal(r.protokolliert, false, p);
  }
});

test('accessLogger: andere Pfade unter /api bleiben protokolliert (bestehendes Verhalten unverändert)', () => {
  for (const p of ['/ausfall-meldenX', '/booking/get-slots', '/patients']) {
    assert.equal(lauf('/api', p).protokolliert, true, p);
  }
});

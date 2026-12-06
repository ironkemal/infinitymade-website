import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passwortAendern } from './passwort-aendern.js';

const LANG = 'Ein-langes-Passwort-2026';
function bau({ pruefFehler = null, updateFehler = null } = {}) {
  const log = { pruef: [], update: [] };
  return {
    log,
    auth: { updateUser: async (/** @type {any} */ a) => { log.update.push(a); return { error: updateFehler }; } },
    pruefeAktuell: async (/** @type {string} */ pw) => { log.pruef.push(pw); return { error: pruefFehler }; },
  };
}

test('richtiges aktuelles Passwort: erst Prüfung, dann Änderung', async () => {
  const b = bau();
  const r = await passwortAendern({ ...b, rolle: 'owner', aktuell: 'altes-Passwort-2026', neu: LANG });
  assert.deepEqual(r, { ok: true });
  assert.deepEqual(b.log.pruef, ['altes-Passwort-2026']);
  assert.deepEqual(b.log.update, [{ password: LANG }]);
});

test('falsches aktuelles Passwort: keine Änderung', async () => {
  const b = bau({ pruefFehler: { status: 400, message: 'Invalid login credentials' } });
  const r = await passwortAendern({ ...b, rolle: 'owner', aktuell: 'falsch', neu: LANG });
  assert.deepEqual(r, { ok: false, fehler: 'Das aktuelle Passwort ist nicht korrekt.' });
  assert.equal(b.log.update.length, 0);
});

test('leeres aktuelles Passwort wird verlangt, ohne Prüfung', async () => {
  const b = bau();
  for (const leer of ['', undefined, null]) {
    const r = await passwortAendern({ ...b, rolle: 'owner', aktuell: leer, neu: LANG });
    assert.equal(r.ok, false);
  }
  assert.equal(b.log.pruef.length, 0);
  assert.equal(b.log.update.length, 0);
});

test('zu kurzes neues Passwort (Inhaber 12, Mitarbeiter 8) und gleiches Passwort', async () => {
  const b = bau();
  const kurz = await passwortAendern({ ...b, rolle: 'owner', aktuell: 'x', neu: 'zehnzeichen' });
  assert.match(kurz.ok ? '' : kurz.fehler, /mindestens 12/);
  const mit = await passwortAendern({ ...b, rolle: 'employee', aktuell: 'x', neu: 'sieben7' });
  assert.match(mit.ok ? '' : mit.fehler, /mindestens 8/);
  const gleich = await passwortAendern({ ...b, rolle: 'employee', aktuell: 'gleiches-Passwort', neu: 'gleiches-Passwort' });
  assert.match(gleich.ok ? '' : gleich.fehler, /unterscheiden/);
  assert.equal(b.log.pruef.length, 0);
  assert.equal(b.log.update.length, 0);
});

test('Ratenbegrenzung und Serverfehler werden verständlich gemeldet, nichts wird geändert', async () => {
  const a = bau({ pruefFehler: { status: 429 } });
  assert.match((await passwortAendern({ ...a, rolle: 'owner', aktuell: 'x', neu: LANG })).fehler || '', /Zu viele Versuche/);
  const s = bau({ pruefFehler: { status: 503 } });
  assert.match((await passwortAendern({ ...s, rolle: 'owner', aktuell: 'x', neu: LANG })).fehler || '', /nicht möglich/);
  assert.equal(a.log.update.length + s.log.update.length, 0);
});

test('Netzfehler bei der Prüfung ändert nichts', async () => {
  const b = { auth: { updateUser: async () => { throw new Error('darf nicht'); } }, pruefeAktuell: async () => { throw new Error('offline'); } };
  const r = await passwortAendern({ ...b, rolle: 'owner', aktuell: 'x', neu: LANG });
  assert.equal(r.ok, false);
});

test('Fehler beim Setzen wird gemeldet', async () => {
  const b = bau({ updateFehler: { message: 'weak' } });
  const r = await passwortAendern({ ...b, rolle: 'owner', aktuell: 'x', neu: LANG });
  assert.equal(r.ok, false);
});

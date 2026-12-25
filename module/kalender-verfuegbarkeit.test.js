import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baender, ganzZu, ladeVerfuegbarkeit, zeichneBaender } from './kalender-verfuegbarkeit.js';

// 2026-10-19 = Montag, 24. = Samstag, 25. = Sonntag
const MO = '2026-10-19', DI = '2026-10-20', SO = '2026-10-25';
const z = (user_id, day_of_week, start_time, end_time, is_active = true) => ({ user_id, day_of_week, start_time, end_time, is_active });
const plan = (o = {}) => ({ ownerId: 'o', zeiten: [z('o', 1, '08:00:00', '17:00:00'), z('m', 1, '10:00:00', '18:00:00')], pausen: [z('o', 1, '12:00', '13:00')], tage: [], geschlossen: [], ...o });
const kurz = (b) => b.map((x) => [x.art, x.von / 60, x.bis / 60]);
const raster = { von: 8 * 60, bis: 20 * 60 };

test('eine Person: Pause und Zeit nach Feierabend', () => {
  assert.deepEqual(kurz(baender(plan(), { empIds: ['o'], datum: MO, ...raster })), [['pause', 12, 13], ['zu', 17, 20]]);
});

test('ohne eigenen Eintrag gelten die Zeiten der Inhaberin, ihre Pause aber nicht', () => {
  const p = plan({ zeiten: [z('o', 1, '08:00', '17:00')] });
  assert.deepEqual(kurz(baender(p, { empIds: ['m'], datum: MO, ...raster })), [['zu', 17, 20]]);
});

test('eigener inaktiver Eintrag heißt frei, nicht „wie die Inhaberin“', () => {
  const p = plan({ zeiten: [z('o', 1, '08:00', '17:00'), z('m', 1, '08:00', '17:00', false)] });
  const b = baender(p, { empIds: ['m'], datum: MO, ...raster });
  assert.deepEqual(kurz(b), [['zu', 8, 20]]);
  assert.equal(b[0].text, 'Kein Arbeitstag');
});

test('mehrere Personen: zu ist nur, was für alle zu ist', () => {
  assert.deepEqual(kurz(baender(plan(), { empIds: ['o', 'm'], datum: MO, ...raster })), [['zu', 18, 20]]);
});

test('Sondertage: special ersetzt, holiday schließt, holiday mit Uhrzeit schließt nur den Abschnitt', () => {
  const mit = (tag) => baender(plan({ pausen: [], tage: [{ date: MO, ...tag }] }), { empIds: ['o'], datum: MO, ...raster });
  assert.deepEqual(kurz(mit({ type: 'special', start_time: '09:00', end_time: '12:00' })), [['zu', 8, 9], ['zu', 12, 20]]);
  assert.equal(mit({ type: 'holiday' })[0].text, 'Praxis geschlossen');
  assert.deepEqual(kurz(mit({ type: 'closed', start_time: '13:00', end_time: '20:00' })), [['zu', 13, 20]]);
});

test('special öffnet auch einen Tag ohne Arbeitszeit; Ruhetag des Standorts schlägt alles', () => {
  const tage = [{ date: SO, type: 'special', start_time: '09:00', end_time: '12:00' }];
  assert.equal(ganzZu(plan({ tage }), { empIds: ['o'], datum: SO }), false);
  assert.equal(ganzZu(plan({ tage, geschlossen: [0] }), { empIds: ['o'], datum: SO }), true);
  assert.equal(ganzZu(plan(), { empIds: ['o'], datum: DI }), true);
  assert.equal(ganzZu(plan(), { empIds: ['o'], datum: MO }), false);
});

test('ohne Plan wird nichts behauptet', () => {
  assert.deepEqual(baender(null, { empIds: ['o'], datum: MO }), []);
  assert.equal(ganzZu(null, { empIds: ['o'], datum: MO }), false);
});

test('Laden: Fehler, keine Arbeitszeiten oder altes Design ergeben keinen Plan', async (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => { if (vorher) Object.defineProperty(globalThis, 'document', vorher); else delete globalThis.document; });
  const seite = (design) => { globalThis.document = { documentElement: { dataset: { design } } }; };
  const sb = (antwort) => ({ from: (tabelle) => { const q = { select: () => q, in: () => q, eq: () => q, gte: () => q, lte: () => q, then: (f) => Promise.resolve(antwort(tabelle)).then(f) }; return q; } });
  const o = { ownerId: 'o', empIds: ['o'], von: MO, bis: SO, geschlossen: ['0'] };
  const voll = sb((tab) => ({ data: tab === 'working_hours' ? [z('o', 1, '08:00', '17:00')] : [], error: null }));
  seite('neu');
  assert.deepEqual((await ladeVerfuegbarkeit(voll, o)).geschlossen, [0]);
  assert.equal(await ladeVerfuegbarkeit(sb(() => ({ data: [], error: null })), o), null);
  assert.equal(await ladeVerfuegbarkeit(sb(() => ({ data: null, error: { message: 'x' } })), o), null);
  // Pausen nicht lesbar (RLS, Leitung): Arbeitszeit trotzdem zeigen
  assert.deepEqual((await ladeVerfuegbarkeit(sb((tab) => tab === 'breaks' ? { data: null, error: {} } : { data: [z('o', 1, '08:00', '17:00')], error: null }), o)).pausen, []);
  seite(undefined);
  assert.equal(await ladeVerfuegbarkeit(voll, o), null);
});

test('Zeichnen: Lage in Pixeln, Wort in der Pause, Tooltip auf den Feldern', (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => { if (vorher) Object.defineProperty(globalThis, 'document', vorher); else delete globalThis.document; });
  const el = () => ({ style: {}, kinder: [], append(k) { this.kinder.push(k); } });
  globalThis.document = { createElement: el };
  const felder = Array.from({ length: 24 }, () => ({ title: '' }));
  const spalte = Object.assign(el(), { querySelectorAll: () => felder });
  zeichneBaender(spalte, plan(), { empIds: ['o'], datum: MO, vonStunde: 8, bisStunde: 20, slotPx: 56 });
  assert.deepEqual(spalte.kinder.map((k) => [k.className, k.style.top, k.style.height, k.kinder[0]?.textContent]), [
    ['kv-band kv-band--pause', '448px', '112px', 'Pause'], ['kv-band kv-band--zu', '1008px', '336px', undefined]]);
  assert.deepEqual([felder[7].title, felder[8].title, felder[9].title, felder[10].title, felder[18].title], ['', 'Pause', 'Pause', '', 'Nicht verfügbar']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { eingangText, wunschText, nachrichtText, zeitenFrage, weitereAngaben, angebotOffen, anfrageName } from './anfragen-ansicht.js';
import { dreiZeiten } from './freie-zeiten-wahl.js';
import { eintragHtml, paareHtml, knoepfeHtml, kachelnHtml } from './geteilte-ansicht.js';
import { ladeFreieZeiten, ladeSlotsFuerAnfrage } from './anfrage-slots.js';

const JETZT = new Date('2026-10-23T10:15:00+02:00');

test('Eingang: Minuten, Stunden, gestern (Berliner Tag), Datum', () => {
  assert.equal(eingangText('2026-10-23T07:55:00Z', JETZT), 'vor 20 Min.');
  assert.equal(eingangText('2026-10-23T06:10:00Z', JETZT), 'vor 2 Std.');
  assert.equal(eingangText('2026-10-22T21:59:00Z', JETZT), 'gestern');       // 23:59 Uhr Berlin
  assert.equal(eingangText('2026-10-22T22:30:00Z', JETZT), 'vor 9 Std.');    // 00:30 Uhr Berlin, also heute
  assert.equal(eingangText('2026-10-20T09:00:00Z', JETZT), '20.10.');
  assert.equal(eingangText(null, JETZT), '');
});

test('Wunschzeit: festes Datum vor Formularzeile; Anliegen (Hausbesuch, Adresse) bleibt in der Nachricht', () => {
  assert.equal(wunschText({ preferred_date: '2026-10-27', preferred_time: '16:20:00', notizen: 'Zeit: Mo · Abend' }), 'Di 27.10., 16:20 Uhr');
  const notizen = 'Zeit: Di, Do · Vormittag\nWie bald: Flexibel\nAnliegen: Hausbesuch — Adresse: Musterweg 1\nBitte klingeln.';
  assert.equal(wunschText({ notizen }), 'Di, Do · Vormittag');
  assert.equal(nachrichtText({ notizen }), 'Anliegen: Hausbesuch — Adresse: Musterweg 1\nBitte klingeln.');
  assert.equal(wunschText({}), '');
});

const z = (datum, zeit, passt = true) => ({ datum, zeit, passt });
test('Drei Zeiten: die beste zuerst, sonst verschiedene Tage in zeitlicher Folge', () => {
  assert.deepEqual(dreiZeiten([z('2026-10-27', '16:20'), z('2026-10-27', '09:20'), z('2026-10-29', '09:20'), z('2026-11-03', '09:20')]).map((x) => x.datum + x.zeit),
    ['2026-10-2716:20', '2026-10-2909:20', '2026-11-0309:20']);
  assert.deepEqual(dreiZeiten([z('2026-10-27', '08:00'), z('2026-10-27', '09:00')]).length, 2);
  assert.deepEqual(dreiZeiten([]), []);
});

test('„passt zum Wunsch" nur, wenn es für jede Kachel stimmt', () => {
  const zeit = { notizen: 'Zeit: Di · Vormittag' };
  assert.match(zeitenFrage(zeit, [z('2026-10-27', '09:20')]), /zum Wunsch passen/);
  assert.equal(zeitenFrage(zeit, [z('2026-10-27', '09:20'), z('2026-10-27', '16:20', false)]), 'Nächste freie Zeiten');
  assert.equal(zeitenFrage({}, [z('2026-10-27', '09:20')]), 'Nächste freie Zeiten');
  assert.equal(zeitenFrage({ preferred_date: '2026-10-27', preferred_time: '16:20:00' }, [z('2026-10-27', '16:20'), z('2026-10-28', '16:20')]), 'Nächste freie Zeiten');
});

test('Alle Angaben: je Kassenart die Felder des früheren Detail-Dialogs, Leeres fällt weg', () => {
  const namen = (r) => weitereAngaben(r).map(([k]) => k);
  assert.deepEqual(namen({ payment_type: 'gkv', patients: { email: 'a@example.invalid' }, krankenkasse: 'K', arzt_name: 'A', verordnung_datum: '2026-10-19', behandlungsart: 'B',
    verordnung_sitzungen: 6, frequenz: '1x', verordnung_typ: 'erst', doppelbehandlung: true, icd10_diagnose: 'M54', diagnosegruppe: 'WS', notizen: 'n', created_at: '2026-10-20T09:00:00Z' }),
  ['E-Mail', 'Krankenkasse', 'Arzt', 'Verordnungsdatum', 'Behandlungsart', 'Verordnete Sitzungen', 'Frequenz', 'Verordnungsart', 'Doppelbehandlung', 'ICD-10', 'Diagnosegruppe', 'Notizen', 'Eingegangen']);
  assert.deepEqual(namen({ payment_type: 'pkv', pkv_versicherung: 'V', arzt_ueberweisung: true }), ['Versicherung', 'Ärztliche Überweisung']);
  assert.deepEqual(namen({ payment_type: 'bg', bg_aktenzeichen: '1', bg_name: 'BG', unfalldatum: '2026-10-01', durchgangsarzt: 'D', behandlungsart: 'B' }),
    ['Aktenzeichen', 'Berufsgenossenschaft', 'Unfalldatum', 'Durchgangsarzt', 'Behandlungsart']);
});

test('Bausteine escapen Eingaben aus dem öffentlichen Formular', () => {
  const boese = '<img src=x onerror=alert(1)>"\'';
  const html = eintragHtml({ id: boese, name: boese, rechts: boese, unten: boese, daten: { x: boese } })
    + paareHtml([[boese, boese]]) + kachelnHtml(boese, [[boese, boese]], 0) + knoepfeHtml({ haupt: { akt: boese, text: boese } });
  assert.doesNotMatch(html, /<img/);
  assert.equal(anfrageName({ patients: null }), 'Ohne Namen');
  assert.equal(paareHtml([['a', ''], ['b', null], ['c', { html: '' }]]), '');
});

test('angebotOffen: Feld des Servers gewinnt, sonst Zeitstempel', () => {
  assert.equal(angebotOffen({ angebot_offen: false, alternativ_angeboten_at: 'x' }), false);
  assert.equal(angebotOffen({ alternativ_angeboten_at: 'x' }), true);
});

test('Wunschzeit steht vorn, wenn sie frei ist; der KI-Entwurf bekommt weiter nur Labels', async () => {
  const fetchImpl = async () => ({ ok: true, json: async () => ({ slots: ['08:00', '09:00', '10:00', '16:20', '17:00'] }) });
  const req = { employee_id: 'e', preferred_date: '2026-10-27', preferred_time: '16:20:00', notizen: null };
  const [erste] = await ladeFreieZeiten({ req, API: '/api', fetchImpl, jetzt: JETZT, wunschZuerst: true });
  assert.deepEqual({ d: erste.datum, z: erste.zeit }, { d: '2026-10-27', z: '16:20' });
  assert.deepEqual(Object.keys((await ladeSlotsFuerAnfrage({ req, API: '/api', fetchImpl, jetzt: JETZT }))[0]), ['label']);
});

test('Freie Zeiten: ein Ladefehler ist nicht dasselbe wie „nichts frei“', async () => {
  const req = { employee_id: 'e1', preferred_date: '2026-10-27' };
  const fehler = async () => ({ ok: false }), leer = async () => ({ ok: true, json: async () => ({ slots: [] }) });
  await assert.rejects(ladeFreieZeiten({ req, API: '/api', fetchImpl: fehler, jetzt: JETZT, fehlerMelden: true }));
  assert.deepEqual(await ladeFreieZeiten({ req, API: '/api', fetchImpl: fehler, jetzt: JETZT }), [], 'KI-Entwurf bleibt beim leeren Ergebnis');
  assert.deepEqual(await ladeFreieZeiten({ req, API: '/api', fetchImpl: leer, jetzt: JETZT, fehlerMelden: true }), []);
});

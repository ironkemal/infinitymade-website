// SG-vorab: SG.1 (Logo-Gruppe wählbar), SG.7 (ehrliche Meldung), SG.10 (Hausbesuch), Fall 19 (Notiz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { umsatzRetterAufbereiten } from './ueberblick-listen.js';
import { gruppeWaehlbar, speichereGruppentermin, hausbesuchHinweis, groessenHinweis, frageGruppengroesse, zeigeGruppenHinweise } from './gruppentermin.js';

function attrappe(fehler = {}) {
  const aufrufe = [];
  const antwort = (art) => (fehler[art] ? { data: null, error: { message: art } } : { data: { id: 'kopf' }, error: null });
  const supabase = { from: () => ({
    insert: (zeilen) => {
      const art = Array.isArray(zeilen) ? 'kinderNeu' : 'kopfNeu';
      aufrufe.push([art, zeilen]);
      return Array.isArray(zeilen) ? Promise.resolve(antwort(art)) : { select: () => ({ single: async () => antwort(art) }) };
    },
    update: (werte) => ({ eq: async (spalte) => { const art = spalte === 'id' ? 'kopf' : 'kinder'; aufrufe.push([art, werte]); return antwort(art); } }),
  }) };
  return { supabase, aufrufe };
}
const kopf = { user_id: 'u', service_id: 's', start_time: 'a', end_time: 'b', notes: 'nur für die Gruppe', hausbesuch: true, group_capacity: 4 };
const teilnehmer = [{ id: 'l1', name: 'A', phone: '1' }, { id: 'l2', name: 'B' }];
const speichere = (a, mehr = {}) => speichereGruppentermin({ supabase: a.supabase, ownerId: 'o', titel: 'Sprache', kopf, teilnehmer, sector: 'physiotherapy', ...mehr });

test('SG.1: Gruppe wählbar bei Logo immer, sonst wie bisher nur mit Gruppenleistung', () => {
  assert.equal(gruppeWaehlbar({ is_group: false }, 'logopaedie'), true);
  assert.equal(gruppeWaehlbar(undefined, 'logopaedie'), false);
  for (const sector of ['physiotherapy', 'ergotherapie', 'podologie']) {
    assert.equal(gruppeWaehlbar({ is_group: false }, sector), false, sector);
    assert.equal(gruppeWaehlbar({ is_group: true }, sector), true, sector);
  }
});

test('Fall 19: die Kopfnotiz geht in kein Kind, in keinem Bereich', async () => {
  for (const sector of ['logopaedie', 'physiotherapy', 'ergotherapie', 'podologie']) {
    const a = attrappe();
    assert.equal((await speichere(a, { sector })).ok, true);
    const [kopfZeile, kinder] = a.aufrufe.map(x => x[1]);
    assert.equal(kopfZeile.notes, 'nur für die Gruppe');
    assert.equal(kopfZeile.is_group, true);
    assert.ok(kinder.every(k => !('notes' in k) && k.group_parent_id === 'kopf'), sector);
  }
});

test('SG.10: Logo-Kinder bekommen keinen Hausbesuch (keine 39901), andere Bereiche wie bisher', async () => {
  for (const [sector, erwartet] of [['logopaedie', false], ['physiotherapy', true], ['ergotherapie', true], ['podologie', true]]) {
    const neu = attrappe(), alt = attrappe();
    await speichere(neu, { sector });
    await speichere(alt, { sector, id: 'kopf' });
    assert.ok(neu.aufrufe[1][1].every(k => k.hausbesuch === erwartet), sector);
    assert.equal(alt.aufrufe[1][1].hausbesuch, erwartet, sector);
    assert.equal(neu.aufrufe[0][1].hausbesuch, true, 'der Kopf behält ihn für die Fahrt');
  }
  assert.match(hausbesuchHinweis('logopaedie', true, true), /39901.*nicht automatisch/);
  assert.equal(hausbesuchHinweis('logopaedie', false, true), '');
  assert.equal(hausbesuchHinweis('logopaedie', true, false), '');
  assert.equal(hausbesuchHinweis('physiotherapy', true, true), '');
});

test('SG.7: Erfolg nur, wenn Kopf und Kinder gespeichert sind; sonst steht da, was gespeichert wurde', async () => {
  const gut = await speichere(attrappe(), { id: 'kopf' });
  assert.deepEqual([gut.ok, gut.meldung], [true, 'Gruppentermin erfolgreich aktualisiert.']);
  const kinder = await speichere(attrappe({ kinder: true }), { id: 'kopf' });
  assert.deepEqual([kinder.ok, kinder.kopfGespeichert], [false, true]);
  assert.match(kinder.meldung, /Gruppentermin wurde geändert.*Teilnehmer.*nicht/);
  const neu = await speichere(attrappe({ kinderNeu: true }));
  assert.deepEqual([neu.ok, neu.kopfGespeichert], [false, true]);
  assert.match(neu.meldung, /angelegt.*Teilnehmer.*nicht gespeichert/);
  for (const [fehler, id] of [['kopf', 'kopf'], ['kopfNeu', undefined]]) {
    const a = attrappe({ [fehler]: true });
    const r = await speichere(a, { id });
    assert.deepEqual([r.ok, r.kopfGespeichert, a.aufrufe.length], [false, false, 1]);
  }
  const a = attrappe();
  await speichere(a, { id: 'kopf' });
  assert.ok(!('is_group' in a.aufrufe[0][1]) && !('notes' in a.aufrufe[1][1]), 'Bearbeiten lässt is_group stehen und kopiert keine Notiz');
});

test('SG.6: ein künftiger Gruppen-Kindtermin ist ein Folgetermin, in allen Bereichen', () => {
  for (const therapie_bereich of ['logo', 'physio', 'ergo', 'podo']) {
    const rx = [{ id: 'r', patient_id: 'p', behandlungsbeginn: '2026-11-18', status: 'in_therapy', therapie_bereich, anzahl_einheiten: 6, leads: { id: 'p', first_name: 'A', last_name: 'B' } }];
    const sitzungen = [{ prescription_id: 'r', status: 'done', done_at: '2026-11-20T10:00:00+01:00' }];
    const arten = (termine) => umsatzRetterAufbereiten(rx, termine, sitzungen, '2026-11-24').map(e => e.art);
    assert.ok(arten([]).includes('ohne_folgetermin'), therapie_bereich);
    assert.ok(!arten([{ verordnung_id: 'r', start_time: '2026-11-26T09:00:00+01:00', status: 'confirmed', group_parent_id: 'kopf' }]).includes('ohne_folgetermin'), therapie_bereich);
  }
  const quelle = readFileSync(new URL('./ueberblick-ansicht.js', import.meta.url), 'utf8');
  const laden = quelle.slice(quelle.indexOf('async function ladeVerknuepfteVerordnungsdaten'), quelle.indexOf('async function ladeAbwesenheitenUndTeam'));
  assert.ok(laden.length > 100 && !laden.includes(".is('group_parent_id'"));
});

/** Terminfenster nachstellen. @param {{ id?: string, gruppe?: boolean, hausbesuch?: boolean, neu?: number, gebucht?: number, kapazitaet?: string }} o */
function maske({ id = '', gruppe = true, hausbesuch = false, neu = 0, gebucht = 0, kapazitaet = '5' }, fn) {
  const felder = { 'bk-id': { value: id }, bkIsGroup: { checked: gruppe }, bkHausbesuch: { checked: hausbesuch }, bkGroupCapacity: { value: kapazitaet }, bkGroupHausbesuchHinweis: { textContent: '', hidden: true } };
  const alt = [globalThis.document, globalThis.window];
  globalThis.document = { getElementById: (k) => felder[k] || null };
  globalThis.window = { bkSelectedGroupPatients: Array(neu).fill({}), bkCurrentGroupParticipants: Array(gebucht).fill({}) };
  const zurueck = () => { [globalThis.document, globalThis.window] = alt; };
  let r;
  try { r = fn(felder.bkGroupHausbesuchHinweis); } catch (e) { zurueck(); throw e; }
  return r?.then ? r.finally(zurueck) : (zurueck(), r);
}
const LOGO = 'logopaedie', ANDERE = ['physiotherapy', 'ergotherapie', 'podologie', ''];

test('SG-Hinweis: erst ab 6 Teilnehmern, neu und beim Ändern; Kapazität allein löst nichts aus', () => {
  for (const [o, da] of [[{ neu: 0 }, false], [{ neu: 5 }, false], [{ neu: 6 }, true], [{ neu: 0, kapazitaet: '12' }, false], [{ neu: 5, kapazitaet: '12' }, false],
    [{ id: 'k', gebucht: 5 }, false], [{ id: 'k', gebucht: 6 }, true], [{ id: 'k', gebucht: 2, neu: 6 }, false], [{ gebucht: 6, neu: 2 }, false], [{ neu: 6, gruppe: false }, false]]) {
    maske(o, (p) => {
      assert.equal(!!groessenHinweis(LOGO), da, JSON.stringify(o));
      zeigeGruppenHinweise(LOGO);
      assert.equal(p.hidden, !da, JSON.stringify(o));
      if (da) assert.match(p.textContent, /6 Teilnehmern.*Krankenkasse.*nur bis 5.*aufteilen.*Selbstzahler/);
    });
  }
});

test('SG-Hinweis: verschwindet wieder und steht neben dem Hausbesuchshinweis', () => {
  maske({ neu: 6, hausbesuch: true }, (p) => {
    zeigeGruppenHinweise(LOGO);
    assert.match(p.textContent, /39901[\s\S]*nur bis 5/);
    globalThis.window.bkSelectedGroupPatients.pop();
    zeigeGruppenHinweise(LOGO);
    assert.match(p.textContent, /39901/); assert.doesNotMatch(p.textContent, /nur bis 5/);
  });
});

test('SG-Hinweis: Nachtragen fragt ab dem 6. Teilnehmer und lässt die Wahl', async () => {
  for (const [gebucht, antwort, fragen, weiter] of [[4, false, 0, true], [5, false, 1, false], [5, true, 1, true], [6, true, 1, true]]) {
    const gefragt = [];
    const r = await maske({ id: 'k', gebucht }, () => frageGruppengroesse(async (o) => { gefragt.push(o); return antwort; }, LOGO));
    assert.deepEqual([gefragt.length, r], [fragen, weiter], `${gebucht}`);
    if (fragen) { assert.equal(gefragt[0].confirmText, 'Trotzdem eintragen'); assert.match(gefragt[0].message, new RegExp(`${gebucht + 1} Teilnehmern`)); }
  }
});

test('SG-Hinweis: Physio, Ergo, Podologie unverändert, auch mit 12 Teilnehmern', async () => {
  for (const sector of ANDERE) {
    await maske({ id: 'k', gebucht: 12, hausbesuch: true }, async (p) => {
      assert.equal(groessenHinweis(sector), '', sector);
      zeigeGruppenHinweise(sector);
      assert.deepEqual([p.hidden, p.textContent], [true, ''], sector);
      assert.equal(await frageGruppengroesse(() => assert.fail(`${sector}: gefragt`), sector), true);
    });
  }
});

test('SG-Hinweis: das Terminfenster nutzt ihn beim Speichern, Nachtragen und in beiden Teilnehmerlisten', () => {
  const quelle = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const teil = (von, bis) => { const a = quelle.indexOf(von); assert.ok(a > 0, von); return quelle.slice(a, quelle.indexOf(bis, a)); };
  assert.match(quelle, /terminFreigabe\(totalBlockMin, raumWahl, groessenHinweis\(getSector\(\)\)\)/);
  assert.match(teil('const childPayload', 'insert(childPayload)'), /if \(!await frageGruppengroesse\(showConfirmModal, getSector\(\)\)\) return;/);
  for (const [von, bis] of [['async function loadGroupParticipants', 'if (count === 0)'], ['function renderLocalGroupParticipants', 'if (patients.length === 0)'], ['function refreshBkGroupPanel', 'async function loadGroupParticipants']]) {
    assert.match(teil(von, bis), /zeigeGruppenHinweise\(getSector\(\)\)/, von);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bestaetigeMenge, mitGespeicherterBestaetigung, rechneMengeNeu } from './mengen-klaerung.js';
import { itemsNachAenderung, mengenDeckel } from './mengendeckel.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { physioLeistungszeilen } from '../billing/codes/physio-leistungszeilen.js';
import { betraegeDerKassendatei } from '../billing/zuzahlung/verordnung-soll.js';
import { ergoGeldsperre, ergoSperreBeimSpeichern } from './rezept-felder.js';

/** `updated_at` nach dem Schreiben: vergibt der Trigger der Datenbank, nicht der Server. */
const DB_STAND = '2026-05-06T07:00:00.654321+00:00';
const RX = { id: 'rx', owner_id: 't', status: 'parsed', updated_at: '2026-05-05T08:00:00.123456+00:00', therapie_bereich: 'stimme', rezeptart: 'kassen',
  diagnosegruppe: 'SP1', icd10: 'R47.8', icd10_2: null, leitsymptomatik: 'a', frequenz: '1x wöchentlich', heilmittel: 'Sprachtherapie 45 Min.',
  heilmittel_position: '33103', anzahl_einheiten: 14, ausstellungsdatum: '2026-05-04', is_lhb_bvb: true, entlassmanagement: false,
  leads: { geburtsdatum: '2018-01-01' }, warnings: [] };
// Kreuz ohne gelistete Diagnose ist eine eigene Klärung; für die reine Menge braucht es ein Kreuz und eine Diagnose der Liste.
const LISTE = { ...RX, diagnosegruppe: 'SP5', icd10: 'I69.3', anzahl_einheiten: 40, frequenz: '2x wöchentlich' };

/** Wertet die Filter auf `prescriptions` aus. @param {any} rx @param {any} [bestaetigung] @param {() => void} [vorSchreiben] @param {any[]} [sitzungen] */
function db(rx, bestaetigung = null, vorSchreiben = () => {}, sitzungen = []) {
  /** @type {{ inserts: any[], updates: any[] }} */
  const spur = { inserts: [], updates: [] };
  const from = (/** @type {string} */ table) => {
    let op = 'select';
    /** Wie die echte Datenbank: nur angeforderte Spalten kommen zurück. @param {any} zeile */
    const gelesen = (zeile) => Object.fromEntries(Object.entries(zeile).filter(([k]) => new RegExp(`\\b${k}\\b`).test(spalten)));
    let spalten = '';
    /** @type {[string, unknown][]} */
    const filter = [];
    const passt = () => filter.every(([k, v]) => rx?.[k] === v);
    /** @type {any} */
    const q = { select: (/** @type {string} */ f) => { spalten = f; return q; }, eq: (/** @type {string} */ k, /** @type {unknown} */ v) => { filter.push([k, v]); return q; }, order: () => q, limit: () => q, maybeSingle: () => q,
      insert: (/** @type {any} */ v) => { op = 'insert'; spur.inserts.push({ table, ...v }); return q; },
      update: (/** @type {any} */ v) => { op = 'update'; vorSchreiben(); spur.updates.push(v); return q; },
      then: (/** @type {any} */ ok) => Promise.resolve({ error: null, data: op === 'update' ? (passt() ? [gelesen({ id: 'rx', updated_at: DB_STAND })] : []) : table === 'prescriptions' ? (passt() ? rx && gelesen(rx) : null) : table === 'prescription_sessions' ? sitzungen : bestaetigung }).then(ok) };
    return q;
  };
  return { supabase: { from }, spur };
}
/** @param {any} rx @param {any} [mehr] */
const klaere = async (rx, mehr = {}) => { const d = db(rx); return { ...await bestaetigeMenge(d.supabase, { tenantId: 't', userId: 'u', id: 'rx', ...mehr }), ...d.spur }; };
/** @param {any} rx */
const pruefe = (rx) => validateRezept(rezeptEingabe(rx, { ausstellungsdatum: rx.ausstellungsdatum }, rx.leads.geburtsdatum, rx));

test('Bestätigung: Status wird bestätigt, Nachweis mit Menge, Frequenz, Code, Person und Datum', async () => {
  const r = await klaere(LISTE, { arztInformiertAm: '2026-05-06' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.status, 'confirmed');
  assert.equal(r.body.hoechstens, 24);
  assert.equal(r.body.updated_at, DB_STAND, 'sonst meldet das nächste Speichern einen falschen Konflikt');
  const n = r.inserts[0];
  assert.equal(n.table, 'prescription_validations');
  assert.equal(n.engine, 'klaerung-bestaetigt');
  assert.deepEqual(n.input_snapshot, { anzahl_einheiten: 40, frequenz: '2x wöchentlich', icd10: 'I69.3', icd10_2: '', diagnosegruppe: 'SP5', zulaessig: 24, arzt_informiert_am: '2026-05-06' });
  assert.deepEqual(n.result, { codes: ['OVER_12_WEEKS_HEURISTIC'], hoechstens: 24 });
  assert.equal(n.validated_by, 'u');
  assert.equal('anzahl_einheiten' in r.updates[0], false, 'die verordnete Menge bleibt stehen');
});

test('14 verordnet bei Höchstmenge 10, ohne Kreuz: bestätigt, höchstens zehn', async () => {
  const r = await klaere({ ...RX, is_lhb_bvb: false });
  assert.deepEqual([r.status, r.body.status, r.body.hoechstens, r.inserts[0].result.codes], [200, 'confirmed', 10, ['OVER_HOECHSTMENGE']]);
  assert.deepEqual([r.updates[0].heilmittel_items, r.body.heilmittel_items], Array(2).fill(
    [{ code: '33103', bezeichnung: 'Sprachtherapie 45 Min.', einheiten: 14, doppelbehandlung: false, einheiten_zulaessig: 10 }]), 'alter Entwurf bekommt den Deckel für die Planung');
});

test('Doppelbehandlung im alten Entwurf bleibt erhalten: fünf Termine sind zehn Einheiten', async () => {
  const r = await klaere({ ...RX, is_lhb_bvb: false, doppelbehandlung: true, heilmittel_items: null });
  const [zeile] = r.updates[0].heilmittel_items;
  assert.deepEqual([zeile.einheiten, zeile.einheiten_zulaessig, zeile.doppelbehandlung], [14, 10, true]);
  const sitzungen = Array.from({ length: 5 }, (_, i) => ({ id: `s${i}`, done_at: `2026-06-0${i + 1}T08:00:00Z`, heilmittel_index: 0 }));
  const zeilen = physioLeistungszeilen({ ...RX, is_lhb_bvb: false, doppelbehandlung: true, heilmittel_items: [zeile] }, sitzungen, 'logo');
  assert.equal(zeilen.reduce((a, z) => a + z.anzahl, 0), 10);
});

test('Wer eine veraltete Ansicht bestätigt, bekommt den Konflikt und hinterlässt nichts', async () => {
  const alt = await klaere(LISTE, { erwartetUpdatedAt: '2026-05-05T07:00:00Z' });
  assert.deepEqual([alt.status, alt.body.code, alt.inserts.length, alt.updates.length], [409, 'KONFLIKT_VERALTET', 0, 0]);
  for (const gleich of [RX.updated_at, '2026-05-05T10:00:00.123456+02:00', null]) {
    assert.equal((await klaere(LISTE, { erwartetUpdatedAt: gleich })).status, 200, String(gleich));
  }
});

test('Fremde Praxis findet die Verordnung nicht, eine inzwischen geänderte wird nicht bestätigt', async () => {
  const fremd = await klaere(LISTE, { tenantId: 'andere' });
  assert.deepEqual([fremd.status, fremd.inserts.length, fremd.updates.length], [404, 0, 0]);
  const rx = { ...LISTE };
  const d = db(rx, null, () => { rx.updated_at = '2026-05-05T09:00:00.000000+00:00'; });
  const r = await bestaetigeMenge(d.supabase, { tenantId: 't', userId: 'u', id: 'rx' });
  assert.deepEqual([r.status, r.body.code], [409, 'KONFLIKT_VERALTET']);
});

test('Datum ist freiwillig, aber nicht in der Zukunft und nicht vor der Ausstellung', async () => {
  const ohne = await klaere(LISTE);
  assert.equal(ohne.status, 200);
  assert.equal('arzt_informiert_am' in ohne.inserts[0].input_snapshot, false);
  for (const t of ['2999-01-01', '2026-05-03', '06.05.2026', 5]) assert.equal((await klaere(LISTE, { arztInformiertAm: t })).status, 422, String(t));
});

test('Nur die Menge ist bestätigbar: verspäteter Beginn, fehlendes Kreuz und andere Fachbereiche nicht', async () => {
  const spaet = await klaere({ ...LISTE, behandlungsbeginn: '2026-06-02' });
  assert.equal(spaet.body.status, 'parsed', 'Tag 29 bleibt Entwurf');
  assert.ok(spaet.body.entwurf_gruende.some((/** @type {string} */ g) => /nach der Frist/.test(g)));
  assert.equal((await klaere({ ...LISTE, behandlungsbeginn: '2026-06-01' })).body.status, 'confirmed', 'Tag 28 ist frei');
  const nurSpaet = await klaere({ ...LISTE, anzahl_einheiten: 10, behandlungsbeginn: '2026-06-02' });
  assert.equal(nurSpaet.status, 409);
  assert.equal(nurSpaet.updates.length + nurSpaet.inserts.length, 0);
  const kreuz = await klaere({ ...LISTE, is_lhb_bvb: false });
  assert.equal(kreuz.status, 409);
  assert.match(kreuz.body.error, /ankreuzen/);
  for (const b of ['physio', 'podo']) assert.equal((await klaere({ ...LISTE, therapie_bereich: b })).status, 422, b);
  assert.equal((await klaere({ ...LISTE, belegnummer: 'B1' })).status, 409);
  assert.equal((await klaere(null)).status, 404);
});

test('Erste Behandlung nach der Frist: bleibt Entwurf wie beim Speichern, der abgeleitete Tag steht in keiner Tabelle', async () => {
  const mitSitzung = async (/** @type {string} */ done_at) => {
    const d = db(LISTE, null, undefined, [{ status: 'done', done_at }]);
    return { ...await bestaetigeMenge(d.supabase, { tenantId: 't', userId: 'u', id: 'rx', erwartetUpdatedAt: LISTE.updated_at }), ...d.spur };
  };
  const spaet = await mitSitzung('2026-06-02T09:00:00Z');
  assert.deepEqual([spaet.status, spaet.body.status], [200, 'parsed']);
  assert.ok(spaet.updates[0].warnings.some((/** @type {any} */ w) => w.code === 'START_AFTER_DEADLINE'));
  assert.doesNotMatch(JSON.stringify([spaet.inserts, spaet.updates]), /2026-06-02|02\.06\.2026/);
  assert.equal((await mitSitzung('2026-06-01T09:00:00Z')).body.status, 'confirmed', 'Tag 28 ist frei');
});

test('Ergotherapie: 12 bei SB1 ist bestätigbar, gespeichert bleiben 12, zulässig sind 10; ein Kreuz ohne Beleg nicht', async () => {
  const ERGO = { ...RX, therapie_bereich: 'ergo', diagnosegruppe: 'SB1', icd10: 'M54.5', leitsymptomatik: '1000', heilmittel: 'Motorisch-funktionelle Behandlung',
    heilmittel_position: '54102', anzahl_einheiten: 12, is_lhb_bvb: false };
  const r = await klaere(ERGO);
  assert.deepEqual([r.status, r.body.status, r.updates[0].heilmittel_items[0].einheiten, r.updates[0].heilmittel_items[0].einheiten_zulaessig], [200, 'confirmed', 12, 10]);
  assert.equal(r.inserts[0].input_snapshot.zulaessig, 10);
  // M47.02 gilt nur mit zweitem ICD-10-Code: Die Menge ist bestätigt, das Kreuz bleibt offen.
  const kreuz = await klaere({ ...ERGO, diagnosegruppe: 'EN2', icd10: 'M47.02', anzahl_einheiten: 12, is_lhb_bvb: true });
  assert.equal(kreuz.body.status, 'parsed');
  assert.ok(kreuz.body.entwurf_gruende.some((/** @type {string} */ g) => /zweite ICD-10-Code/.test(g)));
});

test('Kreuz ohne gelistete Diagnose bleibt Entwurf, auch wenn die Menge bestätigt ist', async () => {
  const r = await klaere(RX);
  assert.equal(r.body.status, 'parsed');
  assert.ok(r.body.entwurf_gruende.some((/** @type {string} */ g) => /Genehmigung/.test(g)));
});

test('Gespeicherte Bestätigung gilt nur, solange Menge, Frequenz, Diagnose und Gruppe gleich sind', async () => {
  const snapshot = { anzahl_einheiten: 40, frequenz: '2x wöchentlich', icd10: 'I69.3', icd10_2: '', diagnosegruppe: 'SP5', zulaessig: 24 };
  const offen = async (/** @type {any} */ aenderung, /** @type {any} */ s = snapshot) => {
    const rx = { ...LISTE, ...aenderung };
    const v = await mitGespeicherterBestaetigung(db(rx, { input_snapshot: s }).supabase, { id: 'rx', rx, bereich: rx.therapie_bereich, validation: pruefe(rx) });
    return v.warnings.filter((/** @type {any} */ w) => /^OVER_/.test(w.code) && !w.bestaetigt).length;
  };
  assert.equal(await offen({}), 0);
  assert.equal(await offen({ heilmittel: 'anderer Text' }), 0);
  for (const a of [{ anzahl_einheiten: 41 }, { frequenz: '1x wöchentlich' }, { icd10: 'G10' }, { diagnosegruppe: 'SP6', icd10: 'I69.3' }]) assert.equal(await offen(a), 1, JSON.stringify(a));
  assert.equal(await offen({ therapie_bereich: 'ergo' }), 1);
});

test('Gefälschte Bestätigung ändert nie Menge oder Betrag', () => {
  const sitzungen = Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, status: 'done', done_at: new Date(Date.UTC(2026, 4, 5 + 3 * i, 8)).toISOString() }));
  const ehrlich = { ...LISTE, prescription_sessions: sitzungen, befreiungen: [] };
  const gefaelscht = { ...ehrlich, status: 'confirmed', warnings: [{ code: 'OVER_12_WEEKS_HEURISTIC', msg: '', bestaetigt: true, art: 'hinweis' }], proceed_anyway: true,
    heilmittel_items: [{ code: '33103', einheiten: 40, einheiten_zulaessig: 40 }],
    prescription_validations: [{ engine: 'klaerung-bestaetigt', input_snapshot: { anzahl_einheiten: 40, zulaessig: 40 } }] };
  assert.equal(mengenDeckel(gefaelscht, 'logo')?.max, 24);
  assert.equal(physioLeistungszeilen(gefaelscht, sitzungen, 'logo').length, 24);
  assert.deepEqual(betraegeDerKassendatei({ rx: gefaelscht, sector: 'logopaedie' }), betraegeDerKassendatei({ rx: ehrlich, sector: 'logopaedie' }));
});

test('Ändern ohne Zeilen: der Deckel folgt der neuen Menge, andere Bereiche bleiben unberührt', () => {
  const gespeichert = [{ code: '33103', einheiten: 14, einheiten_zulaessig: 10 }];
  const nach = (/** @type {any} */ a, /** @type {any} */ mehr = {}) => itemsNachAenderung({ rx: { ...RX, ...a }, bereich: 'stimme', gespeichert, ...mehr });
  assert.deepEqual(nach({ anzahl_einheiten: 12 }).heilmittel_items?.map((i) => [i.einheiten, i.einheiten_zulaessig]), [[12, 10]]);
  assert.deepEqual(nach({ anzahl_einheiten: 10 }), { heilmittel_items: null });
  assert.deepEqual(itemsNachAenderung({ rx: RX, bereich: 'physio', gespeichert }), {});
  assert.deepEqual(itemsNachAenderung({ rx: RX, bereich: 'physio', gesendet: gespeichert, gespeichert: null }), { heilmittel_items: [{ code: '33103', einheiten: 14 }] });
});

test('Blankoverordnung Logopädie: weder speichern noch Geld fordern, Physio und Ergo wie bisher', async () => {
  const s = (/** @type {any} */ rezept, /** @type {any} */ mehr = {}) => ergoSperreBeimSpeichern(db({ sector: 'logopaedie' }).supabase, { tenantId: 't', rezept, ...mehr });
  for (const r of [{ is_blanko: true }, { rezept_typ: 'blanko' }, { heilmittel_feld_text: 'Blankoverordnung' }]) {
    assert.equal((await s({ ...r, therapiebereich: 'stimme' }))?.code, 'LOGO_BLANKO', JSON.stringify(r));
    assert.match((await s({ ...r, therapiebereich: 'stimme' }))?.message || '', /keinen Blankovertrag/);
  }
  assert.equal((await s({ is_blanko: true }, { gespeichert: 'stimme', vorher: { is_blanko: true } }))?.code, 'LOGO_BLANKO', 'auch unverändert nicht');
  assert.equal(await s({ is_blanko: true, therapiebereich: 'stimme', rezeptart: 'privat' }), null);
  for (const b of ['physio', 'podo']) assert.equal(await s({ is_blanko: true, therapiebereich: b }), null, b);
  assert.equal(ergoGeldsperre({ is_blanko: true, therapie_bereich: 'stimme' })?.code, 'LOGO_BLANKO');
  assert.equal(ergoGeldsperre({ is_blanko: true, therapie_bereich: 'physio' }), null);
});

test('12 plus 1 ergänzendes Heilmittel oder Bedarfsanalyse: Bestätigung und Nachweis nennen dieselben 10 wie der Befund', async () => {
  for (const code of ['54405', '54002']) {
    const items = [{ code: '54102', bezeichnung: 'Motorisch-funktionelle Behandlung', einheiten: 12 }, { code, bezeichnung: 'Zusatz', einheiten: 1 }];
    const r = await klaere({ ...RX, therapie_bereich: 'ergo', diagnosegruppe: 'SB1', icd10: 'M19.9', is_lhb_bvb: false, heilmittel: 'Motorisch-funktionelle Behandlung',
      heilmittel_position: '54102', anzahl_einheiten: 13, heilmittel_items: items });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.hoechstens, r.inserts[0].result.hoechstens], [10, 10], code);
    assert.deepEqual(r.body.heilmittel_items.map((/** @type {any} */ i) => i.einheiten_zulaessig), [10, 1], code);
    // Der Vergleich beim nächsten Speichern rechnet weiter mit allen Zeilen.
    assert.equal(r.inserts[0].input_snapshot.zulaessig, 11, code);
  }
});

// ── Neurechnen nach „Einheiten korrigieren“ (Ergotherapie) ─────────────────────
const MFB = '54102', SPB = '54103';
/** 6 + 6 bei SB1 (zulässig 5 + 5), danach in der Datenbank auf 4 + 6 korrigiert. */
const KORRIGIERT = { ...RX, status: 'confirmed', therapie_bereich: 'ergo', diagnosegruppe: 'SB1', icd10: 'M75.4', is_lhb_bvb: false, heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: MFB,
  anzahl_einheiten: 10, belegnummer: null, abrechnung_status: 'offen', warnings: [{ code: 'OVER_HOECHSTMENGE', msg: 'alt', art: 'hinweis', bestaetigt: true }, { code: 'ANDERES', msg: 'bleibt', art: 'klaerung' }],
  heilmittel_items: [{ code: MFB, einheiten: 4, einheiten_zulaessig: 5, doppelbehandlung: false }, { code: SPB, einheiten: 6, einheiten_zulaessig: 5, doppelbehandlung: false }] };
/** @param {any} rx @param {any} [mehr] @param {(() => void)} [vorSchreiben] */
const rechneNeu = async (rx, mehr = {}, vorSchreiben) => { const d = db(rx, null, vorSchreiben); return { ...await rechneMengeNeu(d.supabase, { tenantId: 't', id: 'rx', ...mehr }), ...d.spur }; };

test('Neurechnen: 4 + 6 wird voll zulässig, der Mengenbefund fällt weg, anderes und der Status bleiben', async () => {
  const r = await rechneNeu(KORRIGIERT);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const [u] = r.updates;
  assert.deepEqual(u.heilmittel_items, [{ code: MFB, einheiten: 4, doppelbehandlung: false }, { code: SPB, einheiten: 6, doppelbehandlung: false }]);
  assert.deepEqual(u.warnings, [{ code: 'ANDERES', msg: 'bleibt', art: 'klaerung' }]);
  assert.deepEqual(Object.keys(u).sort(), ['heilmittel_items', 'updated_at', 'warnings'], 'weder Status noch Mengen');
  assert.deepEqual([r.body.success, r.body.heilmittel_items, r.body.updated_at, r.inserts.length], [true, u.heilmittel_items, DB_STAND, 0]);
});

test('Neurechnen: weiter zu viel verordnet, neue Aufteilung und bestätigter Hinweis mit neuer Zahl', async () => {
  const items = [{ ...KORRIGIERT.heilmittel_items[0], einheiten: 3 }, { ...KORRIGIERT.heilmittel_items[1], einheiten: 9 }];
  const [u] = (await rechneNeu({ ...KORRIGIERT, anzahl_einheiten: 12, heilmittel_items: items })).updates;
  assert.deepEqual(u.heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig), [3, 7]);
  const w = u.warnings.filter((/** @type {any} */ x) => x.code === 'OVER_HOECHSTMENGE');
  assert.deepEqual([w.length, w[0].bestaetigt, w[0].art, w[0].msg === 'alt'], [1, true, 'hinweis', false]);
  // Nie bestätigt: bleibt eine offene Klärung.
  const [offen] = (await rechneNeu({ ...KORRIGIERT, warnings: [], anzahl_einheiten: 12, heilmittel_items: items })).updates;
  assert.deepEqual(offen.warnings.map((/** @type {any} */ x) => [x.code, x.art, x.bestaetigt]), [['OVER_HOECHSTMENGE', 'klaerung', undefined]]);
});

test('Neurechnen: fremde Praxis, abgerechnet, abgeschlossen und zwischenzeitlich geändert schreiben nichts', async () => {
  const fremd = await rechneNeu(KORRIGIERT, { tenantId: 'andere' });
  assert.deepEqual([fremd.status, fremd.updates.length], [404, 0]);
  const beleg = await rechneNeu({ ...KORRIGIERT, belegnummer: '4711' });
  assert.deepEqual([beleg.status, beleg.updates.length], [409, 0]);
  const zu = await rechneNeu({ ...KORRIGIERT, abrechnung_status: 'storniert' });
  assert.deepEqual([zu.status, zu.updates.length], [409, 0]);
  // Die Datenbankfunktion lässt `updated_at` stehen, eine zweite Korrektur dazwischen fällt nur an der Summe auf.
  const rx = { ...KORRIGIERT };
  const zweite = await rechneNeu(rx, {}, () => { rx.anzahl_einheiten = 9; });
  assert.deepEqual([zweite.status, zweite.body.code], [409, 'KONFLIKT_VERALTET']);
  const rx2 = { ...KORRIGIERT };
  const andere = await rechneNeu(rx2, {}, () => { rx2.updated_at = 'neu'; });
  assert.equal(andere.status, 409);
});

test('Neurechnen: Physiotherapie und Podologie haben keinen Mengendeckel, dort wird nichts geschrieben', async () => {
  for (const therapie_bereich of ['physio', 'podo']) {
    const r = await rechneNeu({ ...KORRIGIERT, therapie_bereich });
    assert.deepEqual([r.status, r.updates.length], [200, 0]);
  }
});

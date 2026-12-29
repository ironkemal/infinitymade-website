import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rechnungBis, rechnungsfrist, rechnungsfristZeile } from './rechnungsfrist.js';
import { fristHinweise } from './verordnung-gueltigkeit.js';
import { fristenAuswerten, rezKpiAuswerten } from './ueberblick-listen.js';
import { ladeFristenDaten } from './verordnung-fristen-laden.js';

test('9 Kalendermonate ab Ende des Abschlussmonats, auch über Jahreswechsel und Februar', () => {
  for (const [abschluss, bis] of [['2026-01-10', '2026-10-31'], ['2026-01-31', '2026-10-31'], ['2026-04-30', '2027-01-31'], ['2026-05-01', '2027-02-28'],
    ['2027-05-31', '2028-02-29'], ['2026-12-31', '2027-09-30'], ['2026-03-01', '2026-12-31'], ['2026-01-31T23:30:00Z', '2026-11-30']]) assert.equal(rechnungBis(abschluss), bis, abschluss);
  for (const leer of [null, undefined, '', 'kein Datum']) assert.equal(rechnungBis(leer), null);
});

test('Nur Kassenverordnungen ohne Rechnung haben eine Frist', () => {
  const f = (/** @type {any} */ rx) => rechnungsfrist(rx, { letzte: '2026-01-10', heute: '2026-10-01' })?.bis ?? null;
  for (const rx of [{}, { rezeptart: 'kassen' }, { rezeptart: 'gkv', abrechnung_status: 'bereit' }]) assert.equal(f(rx), '2026-10-31');
  for (const rx of [{ rezeptart: 'privat' }, { rezeptart: 'selbstzahler' }, { rezeptart: 'bg' }, { extern_abgerechnet_am: '2026-02-01' },
    ...['in_abrechnung', 'gesendet', 'accepted', 'paid', 'rejected', 'teilabsetzung', 'storniert', 'archiviert'].map((s) => ({ abrechnung_status: s }))]) assert.equal(f(rx), null, JSON.stringify(rx));
});

const einheit = (/** @type {string} */ tag) => ({ status: 'done', done_at: `${tag}T10:00:00Z` });
const RX = { id: 'a', patient_id: 'p', ausstellungsdatum: '2025-12-20', behandlungsbeginn: '2026-01-05', status: 'in_therapy', rezeptart: 'kassen', therapie_bereich: 'ergo' };
const akte = (/** @type {any} */ rx, /** @type {string} */ heute) => fristHinweise(rx, new Date(`${heute}T08:00:00Z`)).filter((h) => h.msg.startsWith('Rechnung')).map((h) => [h.level, h.msg]);

test('Akte: ab der letzten erbrachten Einheit, auch nach Abschluss, alle Bereiche', () => {
  for (const bereich of ['ergo', 'physio', 'podo', 'stimme']) for (const status of ['in_therapy', 'completed']) {
    const rx = { ...RX, therapie_bereich: bereich, status, prescription_sessions: [einheit('2026-01-05'), einheit('2026-03-20'), { status: 'planned', done_at: null }] };
    assert.deepEqual(akte(rx, '2026-10-31'), [], `${bereich} ${status}`);
    assert.deepEqual(akte(rx, '2026-12-31'), [['warning', 'Rechnung bis spätestens 31.12.2026 (Eingang bei der Annahmestelle).']], `${bereich} ${status}`);
    assert.deepEqual(akte(rx, '2027-01-01'), [['danger', 'Rechnungsfrist am 31.12.2026 abgelaufen. Ohne frühere Einreichung zahlt die Kasse nicht mehr.']], `${bereich} ${status}`);
    assert.deepEqual(akte({ ...rx, abrechnung_status: 'gesendet' }, '2027-01-01'), [], 'schon eingereicht');
    assert.deepEqual(akte({ ...rx, rezeptart: 'privat' }, '2027-01-01'), []);
  }
  assert.match(akte(RX, '2026-11-05')[0][1], /^Rechnungsfrist prüfen: Sie endet frühestens am 31\.10\.2026/);
  assert.equal(akte(RX, '2026-11-05')[0][0], 'warning', 'letzte Einheit unbekannt: nie „abgelaufen“ behaupten');
});

test('Akte Podologie: Die Behandlungen zählen, stornierte nicht', () => {
  const rx = { ...RX, therapie_bereich: 'podo', prescription_sessions: [], podologie_behandlungen: [{ behandlungsdatum: '2026-07-10', storniert_am: null }, { behandlungsdatum: '2026-08-10', storniert_am: '2026-08-11T09:00:00Z' }] };
  assert.deepEqual(akte(rx, '2026-09-15'), []);
  assert.equal(akte(rx, '2027-04-30')[0][1], 'Rechnung bis spätestens 30.04.2027 (Eingang bei der Annahmestelle).');
  assert.equal(akte({ ...rx, behandlungsbeginn: null }, '2027-05-05')[0][0], 'danger');
});

test('Überblick: letzte Einheit zählt, letzter Tag ist noch rechtzeitig, fertige Verordnungen stehen dabei', () => {
  const zeigt = (/** @type {any[]} */ rezepte, /** @type {string} */ heute, /** @type {any} */ o) => fristenAuswerten(rezepte, heute, o).filter((f) => f.artLabel.startsWith('Rechnungsfrist')).map((f) => [f.stichtagIso, f.kategorie, f.tageDiff]);
  const letzte = new Map([['a', '2026-03-20']]);
  assert.deepEqual(zeigt([RX], '2026-10-31', { letzte }), []);
  assert.deepEqual(zeigt([RX], '2026-12-31', { letzte }), [['2026-12-31', 'abrechnung', 0]]);
  assert.deepEqual(zeigt([RX], '2027-01-02', { letzte }), [['2026-12-31', 'ueberfaellig', -2]]);
  assert.deepEqual(zeigt([RX], '2026-11-02', {}), [['2026-10-31', 'abrechnung', -2]], 'nur der Beginn bekannt: nicht überfällig');
  const [unsicher] = fristenAuswerten([RX], '2026-11-02', { letzte: null });
  assert.deepEqual([unsicher.fristLabel, unsicher.artLabel], ['Bitte prüfen', 'Rechnungsfrist (frühestens)'], 'nie „abgelaufen“ ohne letzte Einheit');
  assert.deepEqual(zeigt([{ ...RX, status: 'parsed' }], '2026-10-15', { letzte }), [], 'Entwurf wie in der Akte');
  // Aus dem alten Programm übernommen: Der alte letzte Tag zählt nur, wenn feststeht, dass hier nichts dazukam.
  const alt = { ...RX, anzahl_einheiten: 10, hinweise: 'Aus Altsystem übernommen am 01.02.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 15.01.2026.' };
  assert.deepEqual(zeigt([alt], '2026-11-05', { letzte: null }), [['2026-10-31', 'abrechnung', -5]], 'Ladefehler: nicht überfällig');
  assert.deepEqual(zeigt([alt], '2026-11-05', { letzte: new Map() }), [['2026-10-31', 'ueberfaellig', -5]]);
  assert.deepEqual(zeigt([alt], '2026-11-05', { letzte: new Map([['a', '2026-04-20']]) }), []);
  const fertig = { ...RX, status: 'completed', abrechnung_status: 'bereit' };
  assert.deepEqual(zeigt([], '2026-12-20', { letzte, fertige: [fertig] }), [['2026-12-31', 'abrechnung', 11]]);
  assert.deepEqual(zeigt([], '2027-04-01', { letzte, fertige: [fertig] }), [], 'lange abgelaufen: steht nur noch in der Abrechnungsliste');
  assert.equal(rezKpiAuswerten([], '2027-01-02', { letzte, fertige: [fertig] }).overdue.length, 1, 'Startseite zählt wie der Überblick');
  // Begonnen laut Status, aber ohne Beginn und ohne Einheit: fertige Verordnungen lösen nie eine Beginnfrist aus.
  assert.deepEqual(fristenAuswerten([], '2026-12-20', { fertige: [{ ...fertig, behandlungsbeginn: null }] }), []);
});

test('Abrechnungsliste: Datum immer, Warnung erst kurz davor', () => {
  assert.deepEqual(rechnungsfristZeile(['2026-03-02', '2026-03-20'], '2026-04-01'), [{ art: 'info', text: 'Rechnung bis spätestens 31.12.2026 (Eingang bei der Annahmestelle).' }]);
  assert.equal(rechnungsfristZeile(['2026-03-20'], '2026-11-01')[0].art, 'warn');
  assert.deepEqual(rechnungsfristZeile([null], '2026-11-01'), []);
});

/** Kleine PostgREST-Attrappe: Tabellen als Zeilen, Seiten zu 1000. @param {Record<string, any[]>} tabellen @param {string} [kaputt] */
function sb(tabellen, kaputt) {
  /** @type {any[]} */ const aufrufe = [];
  return { aufrufe, from(/** @type {string} */ t) {
    /** @type {any} */ const a = { t, filter: [] }; aufrufe.push(a);
    let rows = tabellen[t] || [], von = 0, bis = 999;
    /** @type {any} */ const q = {};
    for (const m of ['select', 'eq', 'not', 'is', 'or', 'lte', 'order', 'gt', 'limit']) q[m] = (/** @type {any[]} */ ...x) => { a.filter.push([m, ...x]); if (m === 'gt') rows = rows.filter((r) => r.id > x[1]); return q; };
    q.in = (/** @type {string} */ f, /** @type {any[]} */ w) => { if (w.length > 100) throw new Error('URL zu lang'); rows = rows.filter((r) => w.includes(r[f])); return q; };
    q.range = (/** @type {number} */ v, /** @type {number} */ b) => { von = v; bis = b; return q; };
    q.then = (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve(t === kaputt ? { data: null, error: { message: 'weg' } } : { data: rows.slice(von, bis + 1), error: null }).then(ok, nein);
    return q;
  } };
}

test('Laden: letzte Einheit über mehr als 1000 Zeilen, Podologie ohne Storno, junge und private Verordnungen fragen nichts ab', async () => {
  const alt = Array.from({ length: 90 }, (_, i) => ({ ...RX, id: `rx${i}` }));
  const sitzungen = alt.flatMap((r) => Array.from({ length: 30 }, (_, i) => ({ id: `${r.id}-${i}`, prescription_id: r.id, status: 'done', done_at: `2026-0${1 + (i % 3)}-1${i % 10}T10:00:00Z` })));
  const db = sb({ prescription_sessions: [...sitzungen, { id: 'z', prescription_id: 'ohne-datum', status: 'done', done_at: '2026-02-01T10:00:00Z' }], podologie_behandlungen: [{ id: 'b', verordnung_id: 'rx0', behandlungsdatum: '2026-05-04' }], prescriptions: [{ ...RX, id: 'fertig', status: 'completed' }] });
  const { letzte: geladen, fertige } = await ladeFristenDaten(db, { ownerId: 'o', rezepte: [...alt, { ...RX, id: 'ohne-datum', ausstellungsdatum: null }, { ...RX, id: 'jung', ausstellungsdatum: '2026-11-01' }, { ...RX, id: 'privat', rezeptart: 'privat' }], heute: '2026-12-01' });
  const letzte = /** @type {Map<string, string>} */ (geladen);
  assert.equal(letzte.size, 91, 'auch ohne Ausstellungsdatum');
  assert.equal(letzte.get('rx0'), '2026-05-04');
  assert.equal(letzte.get('rx89'), '2026-03-19');
  assert.deepEqual(fertige.map((/** @type {any} */ r) => r.id), ['fertig']);
  assert.ok(db.aufrufe.some((a) => a.t === 'podologie_behandlungen' && a.filter.some((/** @type {any} */ f) => f[0] === 'is' && f[1] === 'storniert_am')));
  assert.ok(db.aufrufe.find((a) => a.t === 'prescriptions').filter.some((/** @type {any} */ f) => f[0] === 'eq' && f[1] === 'owner_id' && f[2] === 'o'));
  const still = sb({});
  await ladeFristenDaten(still, { ownerId: 'o', rezepte: [{ ...RX, ausstellungsdatum: '2026-11-01' }], heute: '2026-12-01' });
  assert.deepEqual(still.aufrufe.map((a) => a.t), ['prescriptions']);
});

test('Laden schlägt fehl: keine halbe Auskunft', async () => {
  for (const t of ['prescription_sessions', 'podologie_behandlungen', 'prescriptions']) {
    const r = await ladeFristenDaten(sb({ prescription_sessions: [{ id: '1', prescription_id: 'a', status: 'done', done_at: '2026-01-05T10:00:00Z' }] }, t), { ownerId: 'o', rezepte: [RX], heute: '2026-12-01' });
    assert.equal(r.letzte?.size ?? null, t === 'prescriptions' ? 1 : null, t);
    assert.deepEqual(r.fertige, []);
  }
});

// Regelquelle der Ergotherapie: Pausen, Entlassfrist, Folgeverordnung (Vertrag § 7 Abs. 3a, 4 und 5; Blanko § 2 Abs. 6).
// Der letzte Test prüft, dass Browser und Server dieselbe Datei benutzen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  beginnAuswege, entlassEnde, folgeBeginnGilt, gleicheDiagnose, gleicherFall, letzterTerminDerVorherigen, pausenHinweis, sperrKurz, sperrSatz,
  tagPlus, tageZwischen, teileErbrachte, teileErgoTermine, verordnungsfall,
} from './ergo-gueltigkeit.js';
import { abgeleiteterBeginn } from './behandlungsbeginn.js';

const START = '2026-10-05';
/** Termine mit den genannten Abständen in Tagen ab dem 05.10.2026. @param {number[]} abstaende */
const termine = (...abstaende) => { let tag = START; return [{ tag }, ...abstaende.map((n) => ({ tag: (tag = tagPlus(tag, n)) }))]; };
/** Begründet die Pause vor Termin `nr` (ab 1 gezählt). @param {{ tag: string }[]} t @param {number} nr @param {string} grund */
const grund = (t, nr, grund) => ({ von: t[nr - 2].tag, bis: t[nr - 1].tag, grund });
/** [abrechenbar, verfallen, Grund, Summe] @param {{ tag: string }[]} t @param {any} [mehr] */
const kurz = (t, mehr = {}) => { const e = teileErgoTermine({ termine: t, ...mehr }); return [e.abrechenbar.length, e.gesperrt.length, e.sperre?.grund ?? null, e.summe]; };

test('Pause: 14 Tage ohne Folge, 15 Tage ohne Grund sperren nur die Termine danach', () => {
  assert.deepEqual(kurz(termine(7, 14, 7)), [4, 0, null, 0]);
  assert.deepEqual(kurz(termine(7, 15, 7)), [2, 2, 'pause', 0]);
  const { sperre } = teileErgoTermine({ termine: termine(7, 15, 7) });
  assert.deepEqual(sperre, { grund: 'pause', von: '2026-10-12', bis: '2026-10-27', tage: 15, summe: 0 });
});

test('Pause: Gründe T, K, F, U zählen, andere nicht; das Datum muss passen', () => {
  const t = termine(7, 20, 7);
  for (const g of ['T', 'K', 'F', 'U']) assert.deepEqual(kurz(t, { unterbrechungen: [grund(t, 3, g)] }), [4, 0, null, 20], g);
  for (const g of ['X', '', 't']) assert.equal(kurz(t, { unterbrechungen: [grund(t, 3, g)] })[2], 'pause', g);
  assert.equal(kurz(t, { unterbrechungen: [grund(t, 2, 'K')] })[2], 'pause', 'Grund für eine andere Pause');
});

test('Summe: 70 Tage gehen, 71 nicht; 14 Tage zählen nicht mit', () => {
  const t70 = termine(40, 14, 30, 7), t71 = termine(40, 14, 31, 7);
  assert.deepEqual(kurz(t70, { unterbrechungen: [grund(t70, 2, 'K'), grund(t70, 4, 'F')] }), [5, 0, null, 70]);
  assert.deepEqual(kurz(t71, { unterbrechungen: [grund(t71, 2, 'K'), grund(t71, 4, 'F')] }), [3, 2, 'pausensumme', 71]);
  const lang = termine(71);
  assert.deepEqual(kurz(lang, { unterbrechungen: [grund(lang, 2, 'T')] }), [1, 1, 'pausensumme', 71]);
});

test('Blanko: 40 Tage Pause ohne Folge', () => {
  assert.deepEqual(kurz(termine(7, 40, 7), { blanko: true }), [4, 0, null, 0]);
});

test('Entlassung: Tag 12 zählt, Tag 13 und alles danach nicht', () => {
  assert.equal(kurz([{ tag: '2026-10-08' }, { tag: '2026-10-13' }], { entlassung: '2026-10-01' })[2], null);
  assert.deepEqual(kurz([{ tag: '2026-10-06' }, { tag: '2026-10-13' }, { tag: '2026-10-14' }, { tag: '2026-10-15' }], { entlassung: '2026-10-01' }), [2, 2, 'entlassung', 0]);
  assert.equal(entlassEnde({ entlassmanagement: true, entlassungsdatum: '2026-10-01' }), '2026-10-13');
  for (const rx of [{ entlassmanagement: false, entlassungsdatum: '2026-10-01' }, { entlassmanagement: true, entlassungsdatum: null },
    { entlassmanagement: true, entlassungsdatum: '2026-10-01', rezeptart: 'privat' }]) assert.equal(entlassEnde(rx), null);
});

test('Entlassung, Beginn: Tag 7 zählt, ab Tag 8 ist die ganze Verordnung ungültig', () => {
  const entlassung = '2026-10-01';
  assert.deepEqual(kurz([{ tag: '2026-10-08' }, { tag: '2026-10-13' }], { entlassung }), [2, 0, null, 0]);
  assert.deepEqual(kurz([{ tag: '2026-10-09' }, { tag: '2026-10-13' }], { entlassung }), [0, 2, 'entlassbeginn', 0]);
  // Ohne Termin entscheidet „heute“: am 7. Tag geht es noch, am 8. nicht mehr. Ohne „heute“ bleibt es offen.
  assert.equal(kurz([], { entlassung })[2], null);
  assert.equal(kurz([], { entlassung, heute: '2026-10-08' })[2], null);
  assert.equal(kurz([], { entlassung, heute: '2026-10-09' })[2], 'entlassbeginn');
  // Im alten Programm begonnen: Es zählt der Beginn dort; ist er unbekannt, wird nicht geraten.
  assert.equal(kurz([{ tag: '2026-10-09' }], { entlassung, letzterTagDavor: '2026-10-06', ersterTagDavor: '2026-10-05' })[2], null);
  assert.equal(kurz([{ tag: '2026-10-12' }], { entlassung, letzterTagDavor: '2026-10-10', ersterTagDavor: '2026-10-09' })[2], 'entlassbeginn');
  assert.equal(kurz([{ tag: '2026-10-12' }], { entlassung, letzterTagDavor: '2026-10-10', ersterTagDavor: '' })[2], null);
  assert.equal(kurz([], { entlassung, ersterTagDavor: '', heute: '2026-10-10' })[2], null);
  // Ein erbrachter Termin ohne lesbares Datum: Der Beginn ist unbekannt.
  assert.equal(kurz(/** @type {any} */ ([{ tag: null }]), { entlassung, heute: '2026-10-10' })[2], null);
  assert.match(sperrSatz(/** @type {any} */ (teileErgoTermine({ termine: [], entlassung, heute: '2026-10-09' }).sperre)),
    /spätestens am 7\. Tag nach der Entlassung.*hier am 08\.10\.2026.*nicht mehr gültig.*neue Verordnung/);
});

test('Entlassung, Ende: Am 12. Tag kann noch ein Termin kommen, ab dem 13. ist der Rest verfallen', () => {
  const p = { entlassung: '2026-10-01' }, t = [{ tag: '2026-10-08' }];
  assert.deepEqual(kurz(t, { ...p, heute: '2026-10-13' }), [1, 0, null, 0]);
  assert.deepEqual(kurz(t, { ...p, heute: '2026-10-14' }), [1, 0, 'entlassung', 0]);
  assert.equal(teileErgoTermine({ ...p, termine: t, heute: '2026-12-28' }).sperre?.bis, '2026-10-14');
});

test('Laufende Pause: bis 70 Tage kann der Grund noch kommen, ab dem 71. ist der Rest verfallen', () => {
  const t = termine(7), letzter = t[1].tag;
  assert.equal(kurz(t, { heute: tagPlus(letzter, 70) })[2], null);
  assert.deepEqual(kurz(t, { heute: tagPlus(letzter, 71) }), [2, 0, 'pausensumme', 0]);
  assert.equal(kurz(t, { heute: tagPlus(letzter, 400), blanko: true })[2], null);
  // Mit 40 begründeten Tagen bleiben 30.
  const m = termine(40), nach = m[1].tag, unterbrechungen = [grund(m, 2, 'K')];
  assert.equal(kurz(m, { unterbrechungen, heute: tagPlus(nach, 30) })[2], null);
  assert.equal(kurz(m, { unterbrechungen, heute: tagPlus(nach, 31) })[2], 'pausensumme');
  // 70 Tage verbraucht: Eine Pause bis 14 Tage zählt nicht mit, also verfällt der Rest erst am 15. Tag.
  const v = termine(70), alles = [grund(v, 2, 'K')];
  assert.equal(kurz(v, { unterbrechungen: alles, heute: tagPlus(v[1].tag, 14) })[2], null);
  assert.equal(kurz(v, { unterbrechungen: alles, heute: tagPlus(v[1].tag, 15) })[2], 'pausensumme');
  // Letzter Termin im alten Programm; ein Termin ohne Datum macht den letzten Tag unbekannt.
  assert.equal(kurz([], { letzterTagDavor: START, ersterTagDavor: START, heute: tagPlus(START, 71) })[2], 'pausensumme');
  assert.equal(kurz(/** @type {any} */ ([...t, { tag: null }]), { heute: tagPlus(letzter, 90) })[2], null);
  assert.equal(teileErbrachte({ rezeptart: 'privat' }, [], { tagVon: String, heute: '2030-01-01' }).sperre, null);
  assert.match(sperrSatz(/** @type {any} */ (teileErgoTermine({ termine: t, heute: tagPlus(letzter, 90) }).sperre)),
    /^Seit dem letzten Termin am 12\.10\.2026 .*Auch mit Grund.*höchstens 70 Tage.*ab dem 22\.12\.2026.*neue Verordnung/);
});

test('Reihenfolge, Sommerzeit, altes Programm, fehlendes Datum', () => {
  const t = termine(7, 15, 7);
  assert.deepEqual(teileErgoTermine({ termine: [...t].reverse() }).gesperrt.map((x) => x.tag), ['2026-10-27', '2026-11-03']);
  assert.equal(tageZwischen('2026-10-18', '2026-11-01'), 14);   // Zeitumstellung am 25.10.2026
  assert.deepEqual(kurz(termine(7), { letzterTagDavor: '2026-09-21' }), [2, 0, null, 0]);
  assert.deepEqual(kurz(termine(7), { letzterTagDavor: '2026-09-20' }), [0, 2, 'pause', 0]);
  assert.deepEqual(kurz(/** @type {any} */ ([{ tag: null }, ...t])), [3, 2, 'pause', 0]);
});

test('Zeile aus der Datenbank: Berliner Tag, Reihenfolge des Aufrufers, Privat und BG nie gesperrt', () => {
  const s = [{ done_at: '2026-10-20T08:00:00Z' }, { done_at: '2026-10-05T08:00:00Z' }];
  const tagVon = (/** @type {string} */ z) => z.slice(0, 10);
  assert.deepEqual(teileErbrachte({}, s, { tagVon }).gesperrt, [s[0]]);
  assert.deepEqual(teileErbrachte({ rezeptart: 'Kassen' }, s, { tagVon }).gesperrt, [s[0]]);
  for (const rezeptart of ['privat', 'bg']) assert.deepEqual(teileErbrachte({ rezeptart }, s, { tagVon }).abrechenbar, s, rezeptart);
  const unterbrechungen = [{ von: '2026-10-05', bis: '2026-10-20', grund: 'U' }];
  assert.deepEqual(teileErbrachte({ unterbrechungen }, s, { tagVon }).gesperrt, []);
});

test('Sätze nennen Datum, Tage und nächsten Schritt', () => {
  const satz = (/** @type {any} */ e) => sperrSatz(/** @type {any} */ (teileErgoTermine(e).sperre));
  const pause = satz({ termine: termine(7, 15) });
  assert.match(pause, /^15 Tage Pause vom 12\.10\.2026 bis 27\.10\.2026/);
  assert.match(pause, /Grund \(T, K, F oder U\) auf der Verordnung.*Ohne Grund zahlt die Kasse Termine.*ab dem 27\.10\.2026.*neue Verordnung anfordern\.$/);
  assert.match(satz({ termine: [{ tag: '2026-10-05' }, { tag: '2026-10-14' }], entlassung: '2026-10-01' }), /hier bis 13\.10\.2026\. Termine ab dem 14\.10\.2026 .*neue Verordnung/);
  const t = termine(71);
  assert.match(satz({ termine: t, unterbrechungen: [grund(t, 2, 'K')] }), /zusammen 71 Tage, erlaubt sind 70/);
  assert.match(sperrKurz(/** @type {any} */ (teileErgoTermine({ termine: termine(15) }).sperre)), /^Pause zu lang: Termine ab dem 20\.10\.2026/);
  assert.equal(pausenHinweis('2026-10-05', '2026-10-19', true), null);
  assert.match(String(pausenHinweis('2026-10-05', '2026-10-20', true)), /15 Tage nach dem letzten.*Termin vorziehen/);
  assert.match(String(pausenHinweis('2026-10-05', '2026-10-20', false)), /Letzter Termin am 05\.10\.2026, seitdem 15 Tage/);
});

const FALL = { id: 'neu', ausstellungsdatum: '2026-11-02', icd10: 'G35.0', diagnosegruppe: 'EN2' };
const alt = (/** @type {any} */ mehr = {}) => ({ id: 'alt', ausstellungsdatum: '2026-08-03', icd10: 'G35.1', diagnosegruppe: 'EN2', tage: ['2026-10-26', '2026-11-09'], ...mehr });

test('Folgeverordnung: 28 Tage nach dem letzten Termin der vorherigen gehen, 29 nicht', () => {
  assert.equal(folgeBeginnGilt('2026-12-07', '2026-11-09'), true);
  assert.equal(folgeBeginnGilt('2026-12-08', '2026-11-09'), false);
  assert.equal(folgeBeginnGilt('2026-12-07', null), false);
  assert.equal(letzterTerminDerVorherigen(FALL, [alt()], '2026-12-07'), '2026-11-09');
  for (const [name, a] of /** @type {[string, any][]} */ ([['andere Diagnosegruppe', { diagnosegruppe: 'EN1' }], ['anderer Fall', { icd10: 'G20.0' }],
    ['später ausgestellt', { ausstellungsdatum: '2026-11-03' }], ['dieselbe', { id: 'neu' }], ['ohne Termine', { tage: [] }]])) {
    assert.equal(letzterTerminDerVorherigen(FALL, [alt(a)], '2026-12-07'), null, name);
  }
  // Vertrag § 125a § 2 Abs. 7 nimmt Blankoverordnungen aus; Privat, BG, Entwurf und Storno sind keine vorherige Kassenverordnung.
  for (const [name, a] of /** @type {[string, any][]} */ ([['vorherige Blanko', { is_blanko: true }], ['vorherige privat', { rezeptart: 'privat' }], ['vorherige BG', { rezeptart: 'bg' }],
    ['vorherige Entwurf', { status: 'parsed' }], ['vorherige storniert', { status: 'cancelled' }]])) assert.equal(letzterTerminDerVorherigen(FALL, [alt(a)], '2026-12-07'), null, name);
  assert.equal(letzterTerminDerVorherigen({ ...FALL, is_blanko: true }, [alt()], '2026-12-07'), null, 'neue Blanko');
  assert.equal(letzterTerminDerVorherigen({ ...FALL, rezeptart: 'privat' }, [alt()], '2026-12-07'), null, 'neue privat');
  assert.equal(gleicherFall(FALL, alt()), true);
  assert.equal(gleicheDiagnose(FALL, alt()), false, 'endstellig verschieden');
  assert.equal(gleicheDiagnose(FALL, alt({ icd10: 'x', icd10_2: 'g35.0' })), true);
  assert.match(beginnAuswege(false), /höchstens 28 Tage.*Absprache mit der Arztpraxis/);
  assert.doesNotMatch(beginnAuswege(true), /28 Tage|Absprache|Folgeverordnung/);
  assert.match(beginnAuswege(true), /^Bitte Datum und „dringlich“ prüfen\. Sonst eine neue Verordnung anfordern\.$/);
});

test('Server: Beginn der Folgeverordnung liest die vorherige nur nach der kürzesten Frist und nur in der Ergotherapie', async () => {
  /** @param {string} beginn @param {string} bereich @param {any} [eigene] @param {any} [vorige] */
  const lauf = async (beginn, bereich, eigene = {}, vorige = {}) => {
    let gelesen = 0;
    const antwort = (/** @type {any} */ data) => { const q = /** @type {any} */ ({ data, error: null }); q.eq = () => q; q.maybeSingle = async () => ({ data: { owner_id: 'o', patient_id: 'p', ...FALL, ...eigene }, error: null }); return q; };
    const supabase = { from: (/** @type {string} */ t) => ({ select: (/** @type {string} */ felder) => {
      if (t === 'prescription_sessions') return antwort([{ status: 'done', done_at: `${beginn}T09:00:00Z` }]);
      gelesen += 1;
      for (const f of ['is_blanko', 'rezeptart', ...(gelesen > 1 ? ['status'] : [])]) assert.ok(felder.split(/, ?/).includes(f), `${f} wird geladen`);
      return antwort([{ ...alt(vorige), prescription_sessions: [{ status: 'done', done_at: '2026-11-09T09:00:00Z' }, { status: 'planned', done_at: null }] }]);
    } }) };
    return [(await abgeleiteterBeginn(supabase, { ...FALL, bereich })).folge_letzter_termin ?? null, gelesen];
  };
  assert.deepEqual(await lauf('2026-12-07', 'ergo'), ['2026-11-09', 2]);
  assert.deepEqual(await lauf('2026-11-16', 'ergo'), [null, 0]);
  assert.deepEqual(await lauf('2026-12-07', 'physio'), [null, 0]);
  assert.deepEqual(await lauf('2026-12-07', 'ergo', { is_blanko: true }), [null, 1], 'neue Blanko: keine zweite Abfrage');
  assert.deepEqual(await lauf('2026-12-07', 'ergo', {}, { rezeptart: 'privat' }), [null, 2]);
  assert.deepEqual(await lauf('2026-12-07', 'ergo', {}, { status: 'cancelled' }), [null, 2]);
});

test('Browser und Server benutzen dieselbe Regelquelle', () => {
  const lies = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.equal(lies('../../module/ergo-gueltigkeit.js'), lies('./ergo-gueltigkeit.js'));
});

test('Verordnungsfall (HeilM-RL § 7): sechs Monate seit der letzten Verordnung, je Verordner, ohne Entlassverordnung', () => {
  const v = (/** @type {string} */ tag, /** @type {any} */ mehr = {}) => ({ id: tag, ausstellungsdatum: tag, diagnosegruppe: 'EN2', icd10: 'G35.0', arzt_id: 'a', ...mehr });
  const fall = (/** @type {any[]} */ andere, /** @type {any} */ rx = v('2026-10-02')) => verordnungsfall(rx, andere);
  assert.deepEqual(fall([]), { seit: '2026-10-02', nummer: 1, unklar: 0 });
  assert.deepEqual(fall([v('2026-04-03', { icd10: 'G35.1' })]), { seit: '2026-04-03', nummer: 2, unklar: 0 }, 'ein Tag unter sechs Monaten, dreistellig gleich');
  assert.deepEqual(fall([v('2026-04-02')]), { seit: '2026-10-02', nummer: 1, unklar: 0 }, 'genau sechs Monate: neuer Fall');
  assert.deepEqual(fall([v('2025-12-01'), v('2026-05-20')]), { seit: '2025-12-01', nummer: 3, unklar: 0 }, 'gemessen von Verordnung zu Verordnung');
  assert.deepEqual(fall([v('2025-08-31')], v('2026-02-27')).nummer, 2, 'Monatsende: 31.08. plus sechs Monate ist der 28.02.');
  assert.deepEqual(fall([v('2025-08-31')], v('2026-02-28')).nummer, 1);
  for (const [name, mehr] of /** @type {[string, any][]} */ ([['anderer Arzt', { arzt_id: 'b' }], ['andere Diagnose', { icd10: 'G36.0' }], ['andere Gruppe', { diagnosegruppe: 'EN1' }],
    ['Entlassverordnung', { entlassmanagement: true }], ['später ausgestellt', { ausstellungsdatum: '2026-11-02' }]])) assert.deepEqual(fall([v('2026-07-01', mehr)]), { seit: '2026-10-02', nummer: 1, unklar: 0 }, name);
  for (const status of ['parsed', 'cancelled']) assert.equal(fall([v('2026-07-01', { status })])?.nummer, 1, status);
  assert.deepEqual(fall([v('2026-07-01', { arzt_id: null })]), { seit: '2026-10-02', nummer: 1, unklar: 1 }, 'ohne Arzt: nicht raten');
  assert.equal(fall([], v('2026-10-02', { icd10: null })), null, 'ohne Diagnose nicht berechenbar');
  assert.equal(fall([], v('2026-10-02', { entlassmanagement: true })), null, 'Entlassverordnung gehört zu keinem Fall');
});

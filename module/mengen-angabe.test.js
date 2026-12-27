/**
 * Nach „Höchstens X abrechnen“ (Ergotherapie und Logopädie): ruhige Angabe statt „Bitte prüfen“.
 * Sie darf keinen anderen Befund verdecken, und nach einer Änderung der Verordnung kommt die Frage wieder.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { mengenAngabe, vorrangigeMengen } from './sitzung-abgleich.js';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { mengenKnopfHtml } from './verordnung-klaerung.js';
import { verordnungDetailHtml } from './verordnung-detail.js';
import { kurzHtml } from './verordnung-ansicht.js';
import { rendereVerordnungsUebersicht } from './verordnung-uebersicht.js';

/** Wie escapeHtml() in dashboard.js: verträgt nur Text. */
const esc = (/** @type {any} */ s) => (s ? s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '');
const offen = { code: 'OVER_HOECHSTMENGE', msg: 'Von 12 …', art: 'klaerung' };
const bestaetigt = { ...offen, art: 'hinweis', bestaetigt: true };

/** @type {Record<string, { regeln: any, rx: any }>} */
const BEREICH = {
  Ergotherapie: { regeln: regelnFuerBereich('ergotherapie', [{ code: 'SB1', hoechstmenge: 10 }]), rx: { therapie_bereich: 'ergo', diagnosegruppe: 'SB1', icd10: 'M19.9',
    heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', heilmittel_items: [{ code: '54102', einheiten: 12, einheiten_zulaessig: 10 }] } },
  Logopädie: { regeln: regelnFuerBereich('logopaedie', [{ code: 'SP1', hoechstmenge: 10 }]), rx: { therapie_bereich: 'stimme', diagnosegruppe: 'SP1', icd10: 'R47.8',
    heilmittel: 'Sprachtherapie 45 Min.', heilmittel_position: '33103', heilmittel_items: [{ code: '33103', einheiten: 12, einheiten_zulaessig: 10 }] } },
};
/** @param {string} b @param {any} [ueber] */
const rx = (b, ueber = {}) => ({ id: 'rx1', status: 'confirmed', rezeptart: 'kassen', frequenz: '1x wöchentlich', anzahl_einheiten: 12, ausstellungsdatum: '2026-12-01',
  prescription_sessions: [], warnings: [bestaetigt], ...BEREICH[b].rx, ...ueber });
/** Mengenbefunde, die „Bitte prüfen“ auslösen. @param {string} b @param {any} row */
const mengenfragen = (b, row) => befunde(b, row).filter((/** @type {any} */ x) => ['UEBER_HOECHSTMENGE', 'LHB_UEBER_12_WOCHEN', 'LHB_BVB_ALTER'].includes(x.code));
/** @param {string} b @param {any} row */
const befunde = (b, row) => pruefeVerordnung(voAusGespeicherterVerordnung(row), BEREICH[b].regeln, { heute: '2026-12-02' }).befunde.filter((/** @type {any} */ x) => x.schwere !== 'hinweis');

for (const b of Object.keys(BEREICH)) {
  test(`${b}: bestätigt heißt „12 verordnet, 10 abrechenbar“, offen bleibt die Frage`, () => {
    assert.equal(mengenAngabe(rx(b)), '12 verordnet, 10 abrechenbar');
    assert.deepEqual(mengenfragen(b, rx(b)), []);
    const frage = rx(b, { warnings: [offen], status: 'parsed' });
    assert.equal(mengenAngabe(frage), '');
    assert.equal(mengenfragen(b, frage).length, 1);
  });

  test(`${b}: Bestätigung verdeckt nichts anderes`, () => {
    const ohneArzt = rx(b, { doctor_lanr: null, icd10: '' });
    const andere = befunde(b, ohneArzt).map((/** @type {any} */ x) => x.code);
    assert.ok(andere.length > 0, 'andere Befunde bleiben offen');
    assert.deepEqual(andere, befunde(b, { ...ohneArzt, warnings: [offen] }).map((/** @type {any} */ x) => x.code).filter((/** @type {string} */ c) => c !== 'UEBER_HOECHSTMENGE'));
    // Beide Angaben stehen nebeneinander, „Bitte prüfen“ zuerst.
    const html = verordnungDetailHtml(ohneArzt, { escapeHtml: esc, quelle: 'physio', pruefung: { bittePruefen: true, anzahl: 1 } });
    assert.match(html, /Bitte prüfen[\s\S]*12 verordnet, 10 abrechenbar/);
  });

  test(`${b}: Nach einer Änderung ist die Frage wieder da`, () => {
    // So speichert der Server: neuer Stand, neue Klärung. Eine alte Bestätigung daneben zählt nicht.
    for (const warnings of [[offen], [bestaetigt, offen], [bestaetigt, { ...offen, code: 'OVER_12_WEEKS_HEURISTIC' }], [bestaetigt, { ...offen, kreuz_fehlt: true }]]) {
      const neu = rx(b, { warnings, status: 'parsed' });
      assert.equal(mengenAngabe(neu), '', JSON.stringify(warnings));
      assert.equal(mengenfragen(b, neu).length, 1, JSON.stringify(warnings));
    }
    // Ein fremder Vermerk mit „bestaetigt“ bestätigt keine Menge.
    assert.equal(mengenfragen(b, rx(b, { warnings: [{ code: 'LS_FEHLT', art: 'hinweis', bestaetigt: true }] })).length, 1);
  });

  test(`${b}: Ansicht, Kurzansicht und Karte zeigen die Angabe in ruhiger Farbe`, () => {
    const html = verordnungDetailHtml(rx(b), { escapeHtml: esc, quelle: 'physio', pruefung: { bittePruefen: false, anzahl: 0 } });
    assert.match(html, /color:var\(--text-muted\);">12 verordnet, 10 abrechenbar</);
    assert.doesNotMatch(html, />Bitte prüfen</);
    const v = /** @type {any} */ ({ id: 'rx1', quelle: 'physio', ziel: 'verordnungen', vorname: 'Petra', nachname: 'Probe', erbracht: 0, verordnet: 12, offen: 10, mengenAngabe: '12 verordnet, 10 abrechenbar', pruefung: null, status: 'confirmed', rezeptart: 'kassen' });
    assert.match(kurzHtml(v, { satz: '', zuTun: false }), /<dt>Menge<\/dt><dd>12 verordnet, 10 abrechenbar<\/dd>/);
    assert.doesNotMatch(kurzHtml({ ...v, mengenAngabe: '' }, { satz: '', zuTun: false }), /<dt>Menge</);
    const el = /** @type {any} */ ({ innerHTML: '', querySelectorAll: () => [], querySelector: () => null });
    rendereVerordnungsUebersicht(el, [v], {});
    assert.match(el.innerHTML, /<span>12 verordnet, 10 abrechenbar<\/span>/);
  });
}

test('Physio und Podologie zeigen nie eine Angabe', () => {
  for (const therapie_bereich of ['physio', 'podo']) {
    assert.equal(mengenAngabe({ therapie_bereich, anzahl_einheiten: 12, warnings: [], heilmittel_items: [{ code: 'X0501', einheiten: 12 }] }), '');
  }
  assert.equal(mengenAngabe(null), '');
});

test('12 plus 1 ergänzendes Heilmittel oder Bedarfsanalyse: Knopf, Angabe und Befund nennen 10', () => {
  for (const code of ['54405', '54002']) {
    const items = [{ code: '54102', einheiten: 12, einheiten_zulaessig: 10 }, { code, einheiten: 1, einheiten_zulaessig: 1 }];
    const zeile = rx('Ergotherapie', { anzahl_einheiten: 13, heilmittel_items: items });
    assert.deepEqual(vorrangigeMengen(zeile), { verordnet: 12, abrechenbar: 10 }, code);
    assert.equal(mengenAngabe(zeile), '12 verordnet, 10 abrechenbar', code);
    const frage = { ...zeile, status: 'parsed', warnings: [offen] };
    assert.match(mengenKnopfHtml(frage, esc), />Höchstens 10 abrechnen</, code);
    assert.match(mengenfragen('Ergotherapie', frage)[0].text, /\b12\b[\s\S]*\b10\b/, code);
    assert.doesNotMatch(mengenfragen('Ergotherapie', frage)[0].text, /\b1[13]\b/, code);
  }
  assert.deepEqual(vorrangigeMengen(rx('Ergotherapie', { heilmittel_items: [{ code: '54102', einheiten: 7, einheiten_zulaessig: 5 }, { code: '54103', einheiten: 5, einheiten_zulaessig: 5 }] })), { verordnet: 12, abrechenbar: 10 });
  assert.equal(vorrangigeMengen({ heilmittel_items: null }), null);
});

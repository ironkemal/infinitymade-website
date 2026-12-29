// S6-vorab: gesperrte Zeilen im Vorschlagsmenü, Zeichenzähler und Meldung an der gespeicherten Gruppenposition.
import { test } from 'node:test';
import assert from 'node:assert/strict';

/** Kleine DOM-Attrappe: Kinder, Ereignisse und Attribute genügen hier. */
class El {
  constructor(id = '') {
    Object.assign(this, { id, value: '', style: {}, dataset: {}, children: [], attribute: {}, horcher: {}, textContent: '', className: '', html: '', isConnected: true, offsetParent: {}, hidden: false });
    this.klassen = new Set();
    this.classList = { add: (k) => this.klassen.add(k), remove: (k) => this.klassen.delete(k), toggle: (k, an) => (an ? this.klassen.add(k) : this.klassen.delete(k)) };
    this.ownerDocument = globalThis.document;
  }
  set innerHTML(h) { this.html = h; this.children = []; }
  get innerHTML() { return this.html; }
  setAttribute(k, v) { this.attribute[k] = v; }
  removeAttribute(k) { delete this.attribute[k]; }
  addEventListener(art, fn) { (this.horcher[art] ||= []).push(fn); }
  dispatchEvent(e) { this.feuer(e.type, e); return true; }
  feuer(art, e = {}) { const ereignis = { target: this, preventDefault() {}, stopPropagation() {}, ...e, type: art }; for (const fn of this.horcher[art] || []) fn(ereignis); }
  appendChild(k) { this.children.push(k); k.parentElement = this; return k; }
  getBoundingClientRect() { return { bottom: 0, left: 0, width: 300 }; }
  scrollIntoView() {}
  select() {}
  insertAdjacentHTML(_wo, h) { this.html += h; }
  querySelectorAll(sel) { return sel === '.icd10-dropdown-item' ? this.children.filter((k) => k.className.includes('icd10-dropdown-item')) : []; }
  querySelector(sel) { return sel === '.icd-title' ? this : this.children.find((k) => k.className === sel.slice(1)) || null; }
}

const felder = new Map();
const body = new El();
globalThis.document = /** @type {any} */ ({
  body, activeElement: null, createElement: () => new El(), querySelectorAll: () => [],
  getElementById: (/** @type {string} */ id) => felder.get(id) || null,
});
globalThis.window = /** @type {any} */ (globalThis.window || { addEventListener() {} });
if (!globalThis.window.addEventListener) globalThis.window.addEventListener = () => {};

const { attachHeilmittelSearch } = await import('../katalog-suche.js?v=20261228za');
const { initialisiereHeilmittelZeilen, aktualisiereAddBtnSichtbarkeit, heilmittelSperrgrund, diagnosetextStattIcd } = await import('./heilmittel-zeilen-ui.js?v=20261228za');

const warte = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });

test('Vorschlagsmenü: gesperrte Zeile bleibt sichtbar, nennt den Grund und lässt sich weder klicken noch mit Enter wählen', async () => {
  const feld = new El('x');
  const gewaehlt = [];
  document.activeElement = /** @type {any} */ (feld);
  const zeilen = [{ code: 'X3220', label: 'Gruppe 45 Min' }, { code: 'X3103', label: 'Einzel 45 Min' }];
  attachHeilmittelSearch(feld, { rpc: async () => ({ data: zeilen, error: null }) }, {
    sperrgrund: (it) => (it.code === 'X3220' ? 'Nicht wählbar: <Grund>' : ''), onSelect: (it) => gewaehlt.push(it.code),
  });
  feld.feuer('focus');
  await warte(5);
  const menue = body.children.at(-1);
  const [gruppe, einzel] = menue.children;
  assert.equal(gruppe.attribute['aria-disabled'], 'true');
  assert.ok(gruppe.klassen.has('is-gesperrt'));
  assert.match(gruppe.html, /Nicht wählbar: &lt;Grund&gt;/);
  assert.equal(einzel.attribute['aria-disabled'], undefined);
  gruppe.feuer('mousedown');
  feld.feuer('keydown', { key: 'ArrowDown' });
  feld.feuer('keydown', { key: 'Enter' });
  assert.deepEqual([feld.value, gewaehlt, menue.style.display], ['', [], 'block'], 'Liste bleibt offen');
  einzel.feuer('mousedown');
  assert.deepEqual([feld.value, gewaehlt], ['X3103 – Einzel 45 Min', ['X3103']]);
});

/** Maske mit einer Heilmittelzeile. @param {string} bereich @param {Record<string, string>} werte @param {string} [art] */
function maske(bereich, werte, art = 'kassen') {
  felder.clear();
  const wrap = new El('rzMaskeWrap');
  wrap.dataset.rezeptart = art;
  felder.set('rzMaskeWrap', wrap);
  for (const id of ['rzTherapieBereich', 'rzDg', 'rzIcd', 'rzIcd2', 'rzDiagnoseText', 'rzHm', 'rzHmPosition']) {
    const el = new El(id);
    el.value = werte[id] || '';
    new El(`zelle-${id}`).appendChild(el);
    felder.set(id, el);
  }
  const tabelle = new El('rzHmTable');
  tabelle.closest = () => wrap;
  felder.set('rzHmTable', tabelle);
  initialisiereHeilmittelZeilen(/** @type {any} */ ({ tableEl: tabelle, addBtnEl: null, bereichFn: () => bereich }));
  const hinweis = (/** @type {string} */ id) => {
    const el = felder.get(id).parentElement.querySelector('.m13-hm-hinweis');
    return el && !el.hidden ? el.textContent : '';
  };
  return { wrap, hinweis, setze: async (/** @type {string} */ id, /** @type {string} */ wert) => { felder.get(id).value = wert; wrap.feuer('input', { target: felder.get(id) }); await warte(1); } };
}

test('Zeichenzähler: nur Logopädie, Kasse, ohne ICD; folgt der Eingabe', async () => {
  const m = maske('logopaedie', { rzDiagnoseText: 'Late Talker' });
  assert.equal(m.hinweis('rzDiagnoseText'), '11 von 70 Zeichen');
  await m.setze('rzDiagnoseText', 'x'.repeat(71));
  assert.match(m.hinweis('rzDiagnoseText'), /^Der Diagnosetext hat 71 Zeichen, in die Kassendatei passen 70\./);
  assert.equal(felder.get('rzDiagnoseText').value.length, 71, 'nichts gekürzt');
  await m.setze('rzIcd2', 'F80.1');
  assert.equal(m.hinweis('rzDiagnoseText'), '');
  assert.equal(maske('logopaedie', { rzDiagnoseText: 'Text' }, 'privat').hinweis('rzDiagnoseText'), '');
  assert.equal(maske('physiotherapy', { rzDiagnoseText: 'Text' }).hinweis('rzDiagnoseText'), '');
  // Praxis mit mehreren Bereichen: das Kreuz auf der Verordnung zählt.
  const p = maske('physiotherapy', { rzDiagnoseText: 'Text' });
  felder.get('rzTherapieBereich').value = 'stimme';
  aktualisiereAddBtnSichtbarkeit();
  assert.equal(p.hinweis('rzDiagnoseText'), '4 von 70 Zeichen');
});

test('Gespeicherte Gruppenposition bei SPZ: Meldung am Feld, Wert bleibt; bei anderer Gruppe keine Meldung', async () => {
  const m = maske('logopaedie', { rzDg: 'SPZ', rzHm: 'X3220 – Gruppe 45 Min', rzHmPosition: 'X3220' });
  assert.match(m.hinweis('rzHm'), /^Bei SPZ ist nur Einzeltherapie möglich\./);
  assert.deepEqual([felder.get('rzHm').value, felder.get('rzHmPosition').value], ['X3220 – Gruppe 45 Min', 'X3220']);
  await m.setze('rzDg', 'SP1');
  assert.equal(m.hinweis('rzHm'), '');
});

test('Sperrgrund und Diagnosetext statt ICD gelten nur in der Logopädie', () => {
  const gruppe = { code: 'X3220', label: 'Gruppe' };
  maske('logopaedie', { rzDg: 'OFZ', rzDiagnoseText: 'Text' });
  assert.match(heilmittelSperrgrund(gruppe), /OFZ/);
  assert.equal(diagnosetextStattIcd(), true);
  felder.get('rzIcd').value = 'F80.1';
  assert.equal(diagnosetextStattIcd(), false);
  maske('physiotherapy', { rzDg: 'OFZ', rzDiagnoseText: 'Text' });
  assert.equal(heilmittelSperrgrund(gruppe), '');
  assert.equal(diagnosetextStattIcd(), false);
});

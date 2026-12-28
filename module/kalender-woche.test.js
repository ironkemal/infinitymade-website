import { test } from 'node:test';
import assert from 'node:assert/strict';

import { montagDerWoche, wochenTage, pixelFuerMinute, renderWoche, verteileWochenkarten, leseWochenUmfang, speichereWochenUmfang, zaehleWochenendTermine, WOCHEN_UMFANG_SPEICHER } from './kalender-woche.js';
import { mitDeckkraft } from './kalender-farben.js';
import { WV_SLOT_PX } from './kalender-raster.js';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('Wochenkarten überdecken sich auch bei aufeinanderfolgenden Kurzterminen nicht', () => {
  const [a, b, c, d] = verteileWochenkarten([
    ['08:15', '08:35'],
    ['08:00', '08:15'],
    ['08:30', '08:55'],
    ['09:00', '09:20'],
  ].map(([von, bis]) => ({ start_time: `2026-10-20T${von}:00`, end_time: `2026-10-20T${bis}:00` })));
  assert.deepEqual([a, b, c, d].map(k => [k.oben, k.hoehe, k.spur, k.spuren]), [
    [0, 28, 0, 2],
    [14, 28, 1, 2],
    [28, 28, 0, 2],
    [56, 28, 0, 1],
  ]);
});

test('M4: Woche zeigt nur gespeicherten Standort und Alttermine, ohne Standort alle', async (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => { if (vorher) Object.defineProperty(globalThis, 'document', vorher); else delete globalThis.document; });
  const element = () => ({ children: [], dataset: {}, style: { setProperty() {} }, classList: { add() {} },
    appendChild(child) { this.children.push(child); }, addEventListener() {}, setAttribute() {},
    set innerHTML(value) { this.children = []; },
  });
  const timeCol = element();
  const colsWrap = element();
  globalThis.document = { getElementById: id => id === 'wvTimeCol' ? timeCol : colsWrap, createElement: element };
  const rows = ['A', 'B', null].map((business_id, i) => ({ id: String(i), user_id: 'e', business_id,
    start_time: '2026-11-09T10:00:00Z', end_time: '2026-11-09T10:30:00Z' }));
  const supabase = { from(table) {
    let selected = '';
    const query = { select(value) { selected = value; return query; },
      then(resolve) { return Promise.resolve({ data: table === 'bookings' ? rows.map(row => {
        const copy = { ...row }; if (!selected.split(',').includes('business_id')) delete copy.business_id; return copy;
      }) : [] }).then(resolve); } };
    for (const method of ['eq', 'gte', 'lte', 'in', 'neq']) query[method] = () => query;
    return query;
  } };
  const ids = () => colsWrap.children.flatMap(col => col.children.flatMap(inner => inner.children || []))
    .filter(node => node._termin).map(node => node._termin.id);
  const options = { supabase, ownerId: 'o', dateStr: '2026-11-09', teamMembers: [{ id: 'e' }] };
  await renderWoche({ ...options, businessId: 'A' });
  assert.deepEqual(ids(), ['0', '2']);
  await renderWoche({ ...options, businessId: 'B' });
  assert.deepEqual(ids(), ['1', '2']);
  await renderWoche(options);
  assert.deepEqual(ids(), ['0', '1', '2']);
});

test('F8: langsame Termin- oder Abwesenheitsantwort darf neuere Woche nicht ergaenzen', async (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => { if (vorher) Object.defineProperty(globalThis, 'document', vorher); else delete globalThis.document; });
  for (const langsam of ['bookings', 'time_offs']) {
    const element = () => ({
      children: [], dataset: {}, style: {}, classList: { add() {} },
      appendChild(child) { this.children.push(child); }, addEventListener() {}, setAttribute() {},
      set innerHTML(value) { this.children = []; },
    });
    const timeCol = element();
    const colsWrap = element();
    globalThis.document = {
      getElementById: id => id === 'wvTimeCol' ? timeCol : colsWrap,
      createElement: element,
    };
    let freigeben;
    let erreicht;
    const wartet = new Promise(resolve => { erreicht = resolve; });
    const spaet = new Promise(resolve => { freigeben = resolve; });
    let erster = true;
    const supabase = { from(table) {
      const antwort = table === langsam && erster ? (erster = false, erreicht(), spaet) : Promise.resolve({ data: [] });
      const query = { then: antwort.then.bind(antwort) };
      for (const method of ['select', 'eq', 'gte', 'lte', 'in', 'neq']) query[method] = () => query;
      return query;
    } };
    let label;
    const optionen = { supabase, ownerId: 'synthetic', teamMembers: [{ id: 'synthetic-employee' }],
      setzeDatumsLabel: value => { label = value; } };
    const alt = renderWoche({ ...optionen, dateStr: '2026-11-09' });
    await wartet;
    await renderWoche({ ...optionen, dateStr: '2026-11-16' });
    freigeben({ data: [] });
    await alt;
    assert.equal(label, '16.11. – 22.11.');
    assert.deepEqual(colsWrap.children.map(col => col.children[0].dataset.datum),
      ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'], langsam);
  }
});

test('Montag einer Woche — Wochenmitte', () => {
  // 22.08.2026 ist ein Samstag.
  assert.equal(iso(montagDerWoche('2026-08-22')), '2026-08-17');
});

test('Montag bleibt Montag', () => {
  assert.equal(iso(montagDerWoche('2026-08-17')), '2026-08-17');
});

test('Sonntag gehoert zur Woche davor, nicht zur naechsten', () => {
  // getDay() liefert für Sonntag 0 — ohne Sonderfall landete man 6 Tage
  // in der Zukunft statt am Montag davor.
  assert.equal(iso(montagDerWoche('2026-08-23')), '2026-08-17');
});

test('Zeitumstellung verschiebt die Woche nicht', () => {
  // 29.03.2026 ist der Sonntag der Sommerzeitumstellung. Um Mitternacht
  // gerechnet kann der Tag lokal auf den Vortag rutschen — deshalb rechnet
  // montagDerWoche() mittags.
  assert.equal(iso(montagDerWoche('2026-03-29')), '2026-03-23');
  assert.equal(iso(montagDerWoche('2026-03-30')), '2026-03-30');
});

test('wochenTage liefert sieben Tage, Montag zuerst', () => {
  const tage = wochenTage('2026-08-22');
  assert.equal(tage.length, 7);
  assert.equal(iso(tage[0]), '2026-08-17');
  assert.equal(iso(tage[6]), '2026-08-23');
  assert.equal(tage[0].getDay(), 1); // Montag
  assert.equal(tage[6].getDay(), 0); // Sonntag
});

test('wochenTage ueberspringt keinen Tag ueber den Monatswechsel', () => {
  const tage = wochenTage('2026-08-31');
  assert.deepEqual(tage.map(iso), [
    '2026-08-31', '2026-09-01', '2026-09-02', '2026-09-03',
    '2026-09-04', '2026-09-05', '2026-09-06',
  ]);
});

test('pixelFuerMinute rechnet mit der Wochenhoehe, nicht mit der Tageshoehe', () => {
  assert.equal(pixelFuerMinute(8 * 60), 0);          // Rasteranfang
  assert.equal(pixelFuerMinute(8 * 60 + 30), WV_SLOT_PX);
  assert.equal(pixelFuerMinute(9 * 60), WV_SLOT_PX * 2);
  // Das war der Fehler vor dem 22.08.2026: die Zeitleiste rechnete mit 56 px
  // je halber Stunde, der Inhalt mit 28 — 09:00 lag doppelt so tief.
  assert.equal(pixelFuerMinute(9 * 60), 56);
});

test('pixelFuerMinute trifft auch zwischen den Rasterlinien', () => {
  // 09:20 liegt zwei Drittel im dritten Feld.
  assert.equal(Math.round(pixelFuerMinute(9 * 60 + 20)), Math.round(WV_SLOT_PX * 2 + WV_SLOT_PX * (20 / 30)));
});

test('mitDeckkraft: Hexfarbe bekommt das Alpha-Suffix', () => {
  assert.equal(mitDeckkraft('#22c55e'), '#22c55e22');
  assert.equal(mitDeckkraft('#22c55e', '25'), '#22c55e25');
});

test('mitDeckkraft: CSS-Variable wird nicht verstuemmelt', () => {
  // '#var(--primary)22' waere kein Farbwert — der Block haette keine Flaeche.
  // Das passiert, sobald ein Termin zu niemandem aus teamMembers gehoert.
  assert.equal(mitDeckkraft('var(--primary)'), 'color-mix(in srgb, var(--primary) 13%, transparent)');
});

test('mitDeckkraft: Kurzform und Grossbuchstaben', () => {
  assert.equal(mitDeckkraft('#ABCDEF'), '#ABCDEF22');
  // Dreistellige Kurzform ist kein sicherer Fall — dort ergaebe '#abc' + '22'
  // die Farbe '#abc22', also etwas voellig anderes.
  assert.equal(mitDeckkraft('#abc'), 'color-mix(in srgb, #abc 13%, transparent)');
});

test('früher Termin: das Raster beginnt früher, der Termin liegt nie über dem Rasteranfang', () => {
  const [frueh, spaeter] = verteileWochenkarten([
    { start_time: '2026-12-21T07:00:00', end_time: '2026-12-21T07:30:00' },
    { start_time: '2026-12-21T08:00:00', end_time: '2026-12-21T08:30:00' },
  ], 7);
  assert.equal(frueh.oben, 0);
  assert.equal(spaeter.oben, WV_SLOT_PX * 2);
  assert.equal(pixelFuerMinute(7 * 60, 7), 0);
});

test('wochenTage mit anzahlTage=5 liefert Mo–Fr', () => {
  const tage = wochenTage('2026-11-18', 5);
  assert.deepEqual(tage.map(iso), [
    '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20',
  ]);
});

test('Wochenumfang lesen und speichern fällt sicher auf 7 zurück', () => {
  const map = new Map();
  const s = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
  assert.equal(leseWochenUmfang(s), 7);
  assert.equal(speichereWochenUmfang(5, s), 5);
  assert.equal(map.get(WOCHEN_UMFANG_SPEICHER), '5');
  assert.equal(leseWochenUmfang(s), 5);
  assert.equal(speichereWochenUmfang(99, s), 7);
  assert.equal(leseWochenUmfang(s), 7);
  assert.equal(leseWochenUmfang(null), 7);
});

test('zaehleWochenendTermine zählt nur nicht abgesagte Termine am Samstag/Sonntag', () => {
  const montag = montagDerWoche('2026-11-16');
  const termine = [
    { start_time: '2026-11-20T10:00:00', status: 'confirmed' }, // Fr
    { start_time: '2026-11-21T09:00:00', status: 'confirmed' }, // Sa
    { start_time: '2026-11-22T11:00:00', status: 'pending' },   // So
    { start_time: '2026-11-22T12:00:00', status: 'cancelled' }, // So abgesagt
  ];
  assert.equal(zaehleWochenendTermine(termine, montag), 2);
  assert.equal(zaehleWochenendTermine([], montag), 0);
});

test('renderWoche mit anzahlTage=5 zeigt 5 Spalten, Mo–Fr-Label und streckt Raster nicht durch Samstagstermin', async (t) => {
  const vorher = Object.getOwnPropertyDescriptor(globalThis, 'document');
  t.after(() => { if (vorher) Object.defineProperty(globalThis, 'document', vorher); else delete globalThis.document; });
  const mk = (tag = 'div') => ({
    tag, children: [], dataset: {}, style: { setProperty() {} }, className: '', textContent: '', hidden: false,
    classList: { add() {} }, attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; },
    appendChild(child) { this.children.push(child); }, append(...cs) { this.children.push(...cs); },
    addEventListener() {}, after() {}, querySelector() { return null; },
    set innerHTML(value) { this.children = []; this._html = value; },
    get innerHTML() { return this._html || ''; },
  });
  const timeCol = mk();
  const colsWrap = mk();
  const btn5 = mk('button');
  const btn7 = mk('button');
  const toggle = mk('div');
  toggle.querySelector = (sel) => sel === '[data-umfang="5"]' ? btn5 : sel === '[data-umfang="7"]' ? btn7 : null;
  globalThis.document = {
    getElementById: (id) => id === 'wvTimeCol' ? timeCol : id === 'wvColsWrap' ? colsWrap : id === 'wvUmfangToggle' ? toggle : null,
    querySelector: () => null,
    createElement: mk,
  };
  const rows = [
    { id: 'fr', user_id: 'e', start_time: '2026-11-20T09:00:00', end_time: '2026-11-20T09:30:00', status: 'confirmed' },
    { id: 'sa-frueh', user_id: 'e', start_time: '2026-11-21T06:00:00', end_time: '2026-11-21T06:30:00', status: 'confirmed' },
    { id: 'so', user_id: 'e', start_time: '2026-11-22T10:00:00', end_time: '2026-11-22T10:30:00', status: 'confirmed' },
  ];
  const supabase = { from(table) {
    const antwort = Promise.resolve({ data: table === 'bookings' ? rows : [] });
    const query = { then: antwort.then.bind(antwort) };
    for (const method of ['select', 'eq', 'gte', 'lte', 'in', 'neq']) query[method] = () => query;
    return query;
  } };
  let label = '';
  await renderWoche({
    supabase, ownerId: 'o', dateStr: '2026-11-18', teamMembers: [{ id: 'e' }],
    anzahlTage: 5, setzeDatumsLabel: (v) => { label = v; },
  });
  assert.equal(label, '16.11. – 20.11.');
  assert.deepEqual(colsWrap.children.map((col) => col.children[0].dataset.datum), [
    '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20',
  ]);
  assert.equal(timeCol.children[0].children[0].textContent, '08:00', 'Samstagstermin um 06:00 darf Mo–Fr-Raster nicht strecken');
  assert.equal(btn5.attrs['aria-pressed'], 'true');
  assert.equal(btn7.attrs['aria-pressed'], 'false');
  assert.match(btn7.innerHTML, /wv-we-hinweis.*2/, 'Wochenendzähler muss sichtbar sein');
});

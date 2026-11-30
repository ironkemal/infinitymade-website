import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from './anamnese-beschwerden.js';
import { auswahlHtml, detailHtml, bogenHtml, herkunft } from './anamnese-beschwerden-ansicht.js';
import { FORMULARE } from './anamnese-formulare.js';
import { vorlageFuerNeu, vergleicheFassungen, kurzZeilen } from './anamnese-verlauf.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ziel = { patientId: 'P', ownerId: 'O', beschwerdeId: 'knie' };
let lfd = 0;
const zeile = (id, beschwerde_id, art, datum, daten, extra = {}) => ({ id, lfd: ++lfd, owner_id: 'O', lead_id: 'P', beschwerde_id, art, datum, daten,
  ersetzt: null, quelle: 'praxis', geprueft_am: '2026-11-30T10:00:00Z', created_at: '2026-11-30T10:00:00Z', created_by: 'U', ...extra });
const knie = () => [zeile('kz', 'knie', 'zuordnung', '2026-11-03', { region: 'Knie', seite: 'links', bezeichnung: '' }),
  zeile('k1', 'knie', 'angaben', '2026-11-03', { hauptbeschwerde: 'Treppe', schmerz_skala: 4 })];
const schulter = () => [zeile('sz', 'schulter', 'zuordnung', '2026-11-20', { region: 'Schulter', seite: 'rechts' }),
  zeile('s1', 'schulter', 'angaben', '2026-11-20', { hauptbeschwerde: 'Heben', schmerz_skala: 7, diagnose: 'Impingement' })];
const liste = (...rows) => B.ausZeilen(rows.flat());

/** Nachbau der Tabelle. `antwortWeg`: so viele INSERTs kommen an, aber die Antwort geht verloren. `spaet`: hängen, bis `spaetAn()`. */
function tabelle({ antwortWeg = 0, verworfen = 0, spaet = 0, nachlesen = true, alt = [], fehlt = false, altFehler = false } = {}) {
  const t = { rows: [], nachlesen, aufrufe: [], haengend: [] };
  t.einfuegen = (neu) => {
    if (neu.some((n) => t.rows.some((r) => r.id === n.id))) return { error: { code: '23505', message: 'duplicate' } };
    if (neu.some((n) => n.ersetzt && !t.rows.some((r) => r.id === n.ersetzt) && n.ersetzt !== 'k1')) return { error: { code: '23514', message: 'Ziel fehlt' } };
    neu.forEach((n) => t.rows.push({ ...structuredClone(n), lfd: t.rows.length + 1 }));
    return { error: null };
  };
  t.spaetAn = () => t.haengend.splice(0).map(t.einfuegen);
  t.sb = { from(name) {
    const f = {}; let grenzen = [0, 999];
    const q = {
      select: () => q, order: () => q, eq(k, v) { f[k] = v; return q; },
      range: async (a, b) => { grenzen = [a, b]; t.aufrufe.push([name, { ...f }]);
        return fehlt ? { data: null, error: { code: '42P01' } } : { data: t.rows.filter((r) => r.lead_id === f.lead_id && r.owner_id === f.owner_id).slice(grenzen[0], grenzen[1] + 1), error: null }; },
      limit: async () => (altFehler ? { data: null, error: { message: 'x' } } : { data: alt, error: null }),
      in: async (_k, ids) => (t.nachlesen ? { data: t.rows.filter((r) => ids.includes(r.id) && r.owner_id === f.owner_id && r.lead_id === f.lead_id), error: null } : { data: null, error: { message: 'weg' } }),
      insert: async (neu) => {
        if (verworfen-- > 0) throw new Error('Netz weg, nichts angekommen');
        if (spaet-- > 0) { t.haengend.push(structuredClone(neu)); throw new Error('Zeitüberschreitung, Anfrage hängt noch'); }
        const r = t.einfuegen(neu);
        if (r.error) return r;
        if (antwortWeg-- > 0) throw new Error('Netz weg, Antwort verloren');
        return { error: null };
      },
    };
    return q;
  } };
  return t;
}
const teile = (text, seite = 'links') => [{ art: 'zuordnung', datum: '2026-11-30', daten: { region: 'Knie', seite } },
  { art: 'angaben', datum: '2026-11-30', daten: { hauptbeschwerde: text } }];
const stand = (t) => B.zustand(B.ausZeilen(t.rows).find((b) => b.id === 'knie'));

test('Antwort verloren, gleicher Inhalt erneut: keine Dublette, Erfolg', async () => {
  const t = tabelle({ antwortWeg: 1 }); const v = {};
  const erster = await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  assert.equal(erster.unklar, true); assert.doesNotMatch(erster.error, /Nicht gespeichert/, 'sie ist ja gespeichert');
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('a'), v), { ok: true });
  assert.equal(t.rows.length, 2);
});

test('Antwort verloren, Text UND Seite geändert: der neue Stand gilt, der alte bleibt als berichtigt', async () => {
  const t = tabelle({ antwortWeg: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('b', 'rechts'), v), { ok: true });
  const z = stand(t);
  assert.equal(z.seite, 'rechts'); assert.equal(z.neueste.hauptbeschwerde, 'b');
  assert.equal(z.angaben.length, 1); assert.deepEqual(z.berichtigt.map((e) => e.hauptbeschwerde), ['a']);
});

test('a → b → a mit verlorenen Antworten: zuletzt gilt a, nicht b', async () => {
  const t = tabelle({ antwortWeg: 2 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v); await B.speichereEintraege(t.sb, ziel, teile('b'), v);
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('a'), v), { ok: true });
  assert.equal(stand(t).neueste.hauptbeschwerde, 'a');
  assert.equal(stand(t).angaben.length, 1);
});

test('Verspäteter erster Versuch: kommt er nach dem neuen Text an, wird er abgewiesen', async () => {
  const t = tabelle({ spaet: 1 }); const v = {};
  assert.match((await B.speichereEintraege(t.sb, ziel, teile('alt', 'links'), v)).error, /nicht bestätigt/);
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('neu', 'rechts'), v), { ok: true });
  assert.equal(t.spaetAn()[0].error.code, '23505');
  const z = stand(t);
  assert.deepEqual([z.seite, z.angaben.map((e) => e.hauptbeschwerde), z.berichtigt.length], ['rechts', ['neu'], 0]);
});

test('Verspäteter erster Versuch: kommt er vorher an, wird er vom neuen Text berichtigt', async () => {
  const t = tabelle({ spaet: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('alt', 'links'), v);
  t.spaetAn();
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('neu', 'rechts'), v), { ok: true });
  const z = stand(t);
  assert.deepEqual([z.seite, z.angaben.map((e) => e.hauptbeschwerde), z.berichtigt.map((e) => e.hauptbeschwerde)], ['rechts', ['neu'], ['alt']]);
});

test('Zufällige Störungen (verworfen, Antwort verloren, verspätet): nach Erfolg gilt genau der letzte Text', async () => {
  let saat = 20261130; const zufall = (n) => { saat = (saat * 1103515245 + 12345) % 2147483648; return Math.floor((saat / 2147483648) * n); };
  for (let lauf = 0; lauf < 3000; lauf++) {
    const t = tabelle(); const v = {}; let text; const echt = t.sb.from;
    const versuche = 1 + zufall(5);
    for (let i = 0; i <= versuche; i++) {
      text = 'abc'[zufall(3)]; const art = i === versuche ? 'ok' : ['weg', 'antwortweg', 'spaet'][zufall(3)];
      if (zufall(5) < 2 && t.haengend.length) t.einfuegen(t.haengend.shift());
      let erster = true;
      t.sb.from = (n) => { const q = echt(n); const insert = q.insert; q.insert = async (neu) => {
        if (!erster || art === 'ok') return insert(neu);
        erster = false;
        if (art === 'spaet') t.haengend.push(structuredClone(neu)); else if (art === 'antwortweg') t.einfuegen(neu);
        throw new Error(art);
      }; return q; };
      if ((await B.speichereEintraege(t.sb, ziel, teile(text), v)).ok) break;
    }
    t.spaetAn();
    assert.deepEqual(stand(t).angaben.map((e) => e.hauptbeschwerde), [text], `Lauf ${lauf}`);
  }
});

test('Offen bleibt nur, was unklar ist: eine eindeutige Ablehnung sperrt nichts', async () => {
  const mit = async (antwort, v = {}) => { await B.speichereEintraege({ from: () => ({ insert: antwort }) }, ziel, teile('a'), v); return v.offen; };
  assert.equal(await mit(async () => ({ error: { code: '23514', message: 'x' } })), false);
  assert.equal(await mit(async () => ({ error: { code: 'PGRST205', message: 'x' } })), false);
  assert.equal(await mit(async () => ({ error: { code: '', message: 'Failed to fetch' } })), true);
  assert.equal(await mit(async () => ({ error: { message: '502' } })), true);
  assert.equal(await mit(async () => { throw new Error('weg'); }), true);
  assert.equal(await mit(async () => ({ error: { code: '23514', message: 'x' } }), { offen: true }), true, 'ein früherer Versuch bleibt unklar');
});

test('Nicht angekommen und geändert: nur der neue Text, kein Verweis auf eine fehlende Zeile', async () => {
  const t = tabelle({ verworfen: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('b'), v), { ok: true });
  assert.deepEqual(t.rows.map((r) => r.ersetzt), [null, null]);
});

test('Angekommen, dann verworfen, dann geändert: berichtigt wird der wirklich gespeicherte Eintrag', async () => {
  const t = tabelle({ antwortWeg: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  const echt = t.sb.from; t.sb.from = (n) => { const q = echt(n); q.insert = async () => { throw new Error('weg'); }; return q; };
  await B.speichereEintraege(t.sb, ziel, teile('b'), v);
  t.sb.from = echt;
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('c'), v), { ok: true });
  assert.deepEqual(stand(t).angaben.map((e) => e.hauptbeschwerde), ['c']);
  assert.deepEqual(stand(t).berichtigt.map((e) => e.hauptbeschwerde), ['a']);
});

test('Unklar, ob der letzte Versuch ankam, und nicht prüfbar: nichts schreiben, später weiter', async () => {
  const t = tabelle({ antwortWeg: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  t.nachlesen = false;
  assert.equal((await B.speichereEintraege(t.sb, ziel, teile('b'), v)).unklar, true);
  assert.equal(t.rows.length, 2);
  t.nachlesen = true;
  assert.deepEqual(await B.speichereEintraege(t.sb, ziel, teile('b'), v), { ok: true });
  assert.equal(stand(t).neueste.hauptbeschwerde, 'b');
});

test('23505 durch eine fremde, nicht sichtbare Zeile gilt nie als gespeichert', async () => {
  const t = tabelle({ verworfen: 1 }); const v = {};
  await B.speichereEintraege(t.sb, ziel, teile('a'), v);
  t.rows.push({ id: v.ids.zuordnung, owner_id: 'FREMD', lead_id: 'P' });
  assert.equal((await B.speichereEintraege(t.sb, ziel, teile('a'), v)).unklar, true);
});

test('Berichtigung eines alten Eintrags behält ihr Ziel, solange kein eigener Versuch ankam', async () => {
  const t = tabelle({ verworfen: 1 }); const v = {};
  const k = (text) => [{ art: 'angaben', datum: '2026-11-03', daten: { hauptbeschwerde: text }, ersetzt: 'k1' }];
  await B.speichereEintraege(t.sb, ziel, k('a'), v); await B.speichereEintraege(t.sb, ziel, k('b'), v);
  assert.deepEqual(t.rows.map((r) => [r.daten.hauptbeschwerde, r.ersetzt]), [['b', 'k1']]);
});

test('Laden: Tabelle fehlt → wie zuvor; Fehler (auch bei Altangaben) → unbekannt, nie leer', async () => {
  assert.deepEqual(await B.ladeBeschwerden(tabelle({ fehlt: true }).sb, ziel), { liste: [], verfuegbar: false, fehler: false });
  assert.equal((await B.ladeBeschwerden(tabelle({ altFehler: true }).sb, ziel)).fehler, true);
  assert.equal((await B.ladeBeschwerden({ from() { throw new Error('x'); } }, ziel)).fehler, true);
  assert.equal(B.tabelleFehlt({ code: 'PGRST205' }), true); assert.equal(B.tabelleFehlt({ code: '42501' }), false);
});

test('Laden: mehr als 1000 Zeilen vollständig und immer mit Mandant und Patient', async () => {
  const t = tabelle();
  t.rows = Array.from({ length: 2300 }, (_, i) => ({ ...zeile(`x${i}`, 'knie', 'angaben', '2026-01-01', { hauptbeschwerde: `${i}` }), lfd: i }));
  const { liste: l } = await B.ladeBeschwerden(t.sb, ziel);
  assert.equal(l[0].eintraege.length, 2300);
  assert.ok(t.aufrufe.every(([, f]) => f.owner_id === 'O' && f.lead_id === 'P'));
});

test('Altangaben: je Änderung ein Eintrag mit echtem Datum; Kopie und ungefragte 0 zählen nicht', () => {
  const f = (version, felder, datum) => ({ id: `v${version}`, version, aufnahmedatum: datum, created_at: '2026-11-30T10:00:00Z', geprueft_am: 'x', ...felder });
  const [b] = B.bisherige([f(3, { hauptbeschwerde: 'Rücken' }, '2026-11-30'), f(1, { hauptbeschwerde: 'Rücken' }, '2026-05-02'),
    f(4, {}, '2026-11-30'), f(5, { schmerz_skala: 0 }, '2026-12-01'), f(6, { hauptbeschwerde: 'Nacken' }, '2026-12-02')]);
  assert.deepEqual(b.eintraege.map((e) => [e.hauptbeschwerde, e.datum]), [['Rücken', '2026-05-02'], ['Nacken', '2026-12-02']]);
  assert.equal(b.nurLesen, true); assert.equal(B.titel(b), 'Bisherige Beschwerde');
  assert.deepEqual(B.bisherige([]), []);
  assert.deepEqual([...detailHtml({ b, esc }).matchAll(/data-anam-be="(\w+)"/g)].map((m) => m[1]), ['status'], 'Inhalt nur lesen, aber abschließen');
});

test('Altangaben: es gilt die höchste alte Fassung — auch mit früherem Datum, entfernt oder bestätigt', () => {
  const f = (version, felder = {}, extra = {}) => ({ id: `v${version}`, version, form_version: 1, aufnahmedatum: '2026-05-10', created_at: '2026-05-11T10:00:00Z', geprueft_am: 'x', ...felder, ...extra });
  const [korrigiert] = B.bisherige([f(1, { hauptbeschwerde: 'Knie links' }), f(2, { hauptbeschwerde: 'Knie rechts' }, { aufnahmedatum: '2026-05-01' })]);
  const z = B.zustand(korrigiert);
  assert.deepEqual([z.neueste.hauptbeschwerde, z.angaben.length, z.berichtigt[0].hauptbeschwerde], ['Knie rechts', 1, 'Knie links']);
  assert.match(detailHtml({ b: korrigiert, eintragId: 'bisher-v1', esc }), /frühere Fassung[\s\S]*Frühere Fassung, sie gilt nicht mehr/);
  assert.doesNotMatch(B.alleZeilen(FORMULARE.physio, null, [korrigiert])[0].text, /links/, 'Akte und Druck nur mit dem gültigen Stand');
  assert.deepEqual(B.bisherige([f(1, { hauptbeschwerde: 'falscher Patient' }), f(2)]), [], 'in der Praxis entfernt');
  const [bestaetigt] = B.bisherige([f(1, { hauptbeschwerde: 'Knie' }, { quelle: 'kiosk', geprueft_am: null }), f(2, { hauptbeschwerde: 'Knie' })]);
  assert.equal(B.zustand(bestaetigt).ungeprueft, false);
  const datum = (a, b) => B.bisherige([f(1, { hauptbeschwerde: 'Knie' }, { aufnahmedatum: a }), f(2, { hauptbeschwerde: 'Knie' }, { aufnahmedatum: b })])[0].eintraege[0].datum;
  assert.deepEqual([datum('2026-05-10', '2026-05-01'), datum('2026-05-10', '2026-06-01')], ['2026-05-01', '2026-05-10'], 'Datumskorrektur zählt, eine spätere Bestätigung nicht');
});

test('Altangaben: neue allgemeine Fassungen (form_version 2) löschen nichts, ein altes Fenster danach auch nicht', () => {
  const f = (version, felder = {}, form_version = 1) => ({ id: `v${version}`, version, form_version, aufnahmedatum: '2026-05-10', created_at: '2026-05-11T10:00:00Z', geprueft_am: 'x', ...felder });
  const alt = f(1, { hauptbeschwerde: 'Schulter' });
  for (const rows of [[alt, f(2, {}, 2)], [alt, f(2, {}, 2), f(3)], [alt, f(2, {}, 2), f(3), f(4)]]) {
    assert.deepEqual(B.bisherige(rows).map((b) => B.zustand(b).neueste.hauptbeschwerde), ['Schulter']);
  }
  const gilt = (...rows) => B.bisherige([alt, f(2, {}, 2), ...rows]).map((b) => B.zustand(b).neueste.hauptbeschwerde ?? B.zustand(b).neueste.arzt_name);
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Hüfte' })), ['Schulter', 'Hüfte'], 'das alte Fenster sah „Schulter" nicht und löst sie nicht ab');
  assert.deepEqual(gilt(f(3, { arzt_name: 'Dr. X' })), ['Schulter', 'Dr. X']);
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Hüfte' }), f(4)), ['Schulter'], 'entfernt wird nur, was es gesehen hat');
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Hüfte' }), f(4, { hauptbeschwerde: 'Hüfte links' })), ['Schulter', 'Hüfte links']);
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Hüfte' }), f(4, {}, 2), f(5, { hauptbeschwerde: 'Fuß' })), ['Schulter', 'Hüfte', 'Fuß']);
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Schulter' })), ['Schulter', 'Schulter'], 'gleicher Text kann eine neue Angabe sein');
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Schulter' }), f(4, { hauptbeschwerde: 'Nacken' })), ['Schulter', 'Nacken'], 'auch danach verdrängt nichts die erste');
  assert.deepEqual(gilt(f(3, { hauptbeschwerde: 'Schulter' }), f(4)), ['Schulter']);
  const ids = B.bisherige([alt, f(2, {}, 2), f(3, { hauptbeschwerde: 'Hüfte' })]).map((b) => b.id);
  assert.deepEqual(ids, ['v1', 'v3'], 'je Strang eine eigene Kennung');
});

test('Altangaben: gleicher Text von einem alten Tablet bleibt als neue, ungeprüfte Angabe sichtbar', () => {
  const f = (version, extra = {}) => ({ id: `v${version}`, version, form_version: 1, aufnahmedatum: '2026-05-10', created_at: '2026-05-11T10:00:00Z', geprueft_am: 'x', hauptbeschwerde: 'Rücken', ...extra });
  const liste2 = B.fuehreZusammen([zeile('s1', 'v1', 'status', '2026-11-30', { status: 'abgeschlossen' })],
    [f(1), f(2, { form_version: 2, hauptbeschwerde: null }), f(3, { quelle: 'kiosk', geprueft_am: null, aufnahmedatum: '2026-12-01' })]);
  assert.deepEqual(liste2.map((b) => [b.id, B.zustand(b).status, B.zustand(b).ungeprueft]), [['v1', 'abgeschlossen', false], ['v3', 'aktiv', true]]);
  assert.equal(B.fuerTerminkarte(liste2).hauptbeschwerde, 'Bisherige Beschwerde: Rücken (Stand 01.12.2026, ungeprüft)');
});

test('Altangaben abschließen: genau dieser Inhalt; neuer Text ist wieder aktiv, keine leere Geisterbeschwerde', () => {
  const f = (version, hauptbeschwerde) => ({ id: `v${version}`, version, form_version: 1, aufnahmedatum: '2026-05-10', created_at: '2026-05-11T10:00:00Z', geprueft_am: 'x', hauptbeschwerde });
  const zu = [zeile('s1', 'v1', 'status', '2026-11-30', { status: 'abgeschlossen' })];
  const [b] = B.fuehreZusammen(zu, [f(1, 'Knie')]);
  assert.deepEqual([b.nurLesen, B.zustand(b).status, B.zustand(b).neueste.hauptbeschwerde], [true, 'abgeschlossen', 'Knie']);
  assert.equal(B.fuerTerminkarte([b]).hauptbeschwerde, null);
  assert.match(detailHtml({ b, esc }), /Wieder aufnehmen/);
  assert.equal(B.zustand(B.fuehreZusammen(zu, [f(1, 'Knie'), f(2, 'Knie')])[0]).status, 'abgeschlossen', 'eine Bestätigung ändert nichts');
  const danach = B.fuehreZusammen(zu, [f(1, 'Knie'), f(2, 'Knie rechts')]);
  assert.deepEqual(danach.map((x) => [x.id, B.zustand(x).status]), [['v2', 'aktiv']]);
  assert.deepEqual(B.fuehreZusammen([...zu, zeile('s2', 'v1', 'status', '2026-11-30', { status: 'aktiv' })], [f(1, 'Knie')]).map((x) => B.zustand(x).status), ['aktiv']);
});

test('Stand: Nachtrag, Berichtigung, Status und Zuordnung werden aus den Zeilen abgeleitet', () => {
  const [b] = liste(knie(), [zeile('alt', 'knie', 'angaben', '2026-10-01', { hauptbeschwerde: 'Nachtrag' }),
    zeile('neu', 'knie', 'angaben', '2026-11-03', { schmerz_skala: 5 }, { ersetzt: 'k1' }),
    zeile('st', 'knie', 'status', '2026-11-30', { status: 'abgeschlossen' }),
    zeile('z2', 'knie', 'zuordnung', '2026-11-30', { region: 'Knie', seite: 'rechts' })]);
  const z = B.zustand(b);
  assert.deepEqual(z.angaben.map((e) => e.id), ['neu', 'alt']); assert.deepEqual(z.berichtigt.map((e) => e.id), ['k1']);
  assert.equal(z.status, 'abgeschlossen'); assert.equal(B.titel(b), 'Knie rechts');
  assert.match(detailHtml({ b, eintragId: 'k1', esc }), /wurde berichtigt und gilt nicht mehr/);
  assert.doesNotMatch(detailHtml({ b, eintragId: 'k1', esc }), /data-anam-be="korrektur"/);
});

test('Reihenfolge folgt lfd, nicht der Antwortreihenfolge; daten überschreiben nie Kopffelder', () => {
  const [a, b] = [zeile('1', 'x', 'status', '2026-01-01', { status: 'abgeschlossen' }), zeile('2', 'x', 'status', '2026-01-01', { status: 'aktiv' })];
  assert.equal(B.zustand(B.ausZeilen([b, a])[0]).status, 'aktiv');
  assert.equal(B.ausZeilen([zeile('echt', 'x', 'angaben', '2026-01-01', { id: 'falsch', geprueft_am: 'falsch' }, { geprueft_am: null })])[0].eintraege[0].id, 'echt');
});

test('Prüfungen: Region, Seite, Bezeichnung, Datum, Schmerz; gleiche Beschwerde wird erkannt', () => {
  assert.match(B.pruefeZuordnung({ region: '' }), /Körperregion/);
  assert.match(B.pruefeZuordnung({ region: 'Knie', seite: '' }), /Seite/);
  assert.equal(B.pruefeZuordnung({ region: 'HWS' }), '');
  assert.match(B.pruefeZuordnung({ region: 'sonstige', bezeichnung: ' ' }), /benennen/);
  assert.equal(B.pruefeEintrag({ datum: '2025-01-01', schmerz_skala: 0 }, '2026-11-30'), '', 'Nachtrag und bewusste 0 sind erlaubt');
  assert.match(B.pruefeEintrag({ datum: '2026-12-01', hauptbeschwerde: 'x' }, '2026-11-30'), /Zukunft/);
  assert.match(B.pruefeEintrag({ datum: '0026-11-01', hauptbeschwerde: 'x' }, '2026-11-30'), /gültiges Datum/);
  assert.match(B.pruefeEintrag({ datum: '2026-11-01', hauptbeschwerde: 'ä'.repeat(8100) }, '2026-11-30'), /zu lang/);
  assert.match(B.pruefeEintrag({ datum: '2026-11-01', rezept_sitzungen: 1000 }, '2026-11-30'), /0 bis 999/);
  assert.match(B.pruefeEintrag({ datum: '2026-11-01' }, '2026-11-30'), /mindestens eine Angabe/);
  assert.match(B.pruefeEintrag({ datum: '2026-11-01', schmerz_skala: 11 }, '2026-11-30'), /0 und 10/);
  assert.match(B.pruefeEintrag({ datum: '2026-11-01', rezept_sitzungen: 2.5 }, '2026-11-30'), /ganze Zahl/);
  assert.equal(B.findeGleiche(liste(knie()), { region: 'Knie', seite: 'links' })?.id, 'knie');
  assert.equal(B.findeGleiche(liste(knie()), { region: 'Knie', seite: 'rechts' }), null);
  assert.equal(B.findeGleiche(liste(knie()), { region: 'Knie', seite: 'links' }, 'knie'), null);
});

test('Terminkarte: Schmerz immer mit Beschwerde und ihrem Datum, nie als Einzelwert', () => {
  assert.deepEqual([B.fuerTerminkarte(liste(knie())).hauptbeschwerde, B.fuerTerminkarte(liste(knie())).schmerz_skala], ['Knie links: Treppe (Schmerz 4/10, Stand 03.11.2026)', null]);
  assert.equal(B.fuerTerminkarte(liste(schulter())).diagnose, 'Impingement', 'einzeln ohne Vorsatz');
  const zwei = B.fuerTerminkarte(liste(knie(), schulter()));
  assert.equal(zwei.hauptbeschwerde, 'Schulter rechts: Heben (Schmerz 7/10, Stand 20.11.2026) · Knie links: Treppe (Schmerz 4/10, Stand 03.11.2026)');
  assert.equal(zwei.schmerz_skala, null); assert.equal(zwei.diagnose, 'Schulter rechts: Impingement');
  const mehr = liste(knie(), schulter(), ['HWS', 'LWS'].flatMap((r) => [zeile(`${r}z`, r, 'zuordnung', '2026-01-01', { region: r }), zeile(`${r}1`, r, 'angaben', '2026-01-01', { hauptbeschwerde: r })]));
  assert.match(B.fuerTerminkarte(mehr).hauptbeschwerde, /\+1 weitere$/);
  const ungeprueft = liste([zeile('u', 'u', 'angaben', '2026-11-30', { hauptbeschwerde: 'Nacken' }, { quelle: 'kiosk', geprueft_am: null })]);
  assert.match(B.fuerTerminkarte(ungeprueft).hauptbeschwerde, /, ungeprüft\)$/);
  assert.equal(B.fuerTerminkarte([]).hauptbeschwerde, null);
});

test('Terminkarte: Altangaben verschwinden nie neben neuen, abgeschlossenen oder vielen Beschwerden', () => {
  const [alt] = B.bisherige([{ id: 'v1', version: 1, aufnahmedatum: '2026-05-10', created_at: '2026-05-10T10:00:00Z', geprueft_am: 'x',
    hauptbeschwerde: 'Schulter nach OP', diagnose: 'Rotatorenmanschette', arzt_name: 'Dr. A', schmerz_skala: 8 }]);
  const zu = zeile('st', 'knie', 'status', '2026-11-30', { status: 'abgeschlossen' });
  const viele = ['HWS', 'LWS', 'BWS'].flatMap((r) => [zeile(`${r}z`, r, 'zuordnung', '2026-01-01', { region: r }), zeile(`${r}1`, r, 'angaben', '2026-01-01', { hauptbeschwerde: r })]);
  for (const neu of [liste(knie()), liste(knie(), [zu]), liste(knie(), viele)]) {
    const k = B.fuerTerminkarte([...neu, alt]);
    assert.match(k.hauptbeschwerde, /Bisherige Beschwerde: Schulter nach OP \(Schmerz 8\/10, Stand 10\.05\.2026\)/);
    assert.match(k.diagnose, /Rotatorenmanschette/); assert.match(k.arzt_name, /Dr\. A/);
  }
});

test('Terminkarte: ist der Patient nicht lesbar, steht das dort statt „keine Beschwerden"', async () => {
  const sb = { from: (name) => { const q = new Proxy({}, { get: (_, p) => (p === 'then' ? undefined
    : p === 'maybeSingle' ? async () => (name === 'leads' ? { data: null, error: { message: 'x' } } : { data: null, error: null }) : () => q) }); return q; } };
  assert.match((await B.ladeFuerTerminkarte(sb, 'P', 'physio')).data.hauptbeschwerde, /konnten nicht geladen/);
});

test('Akte und Druck: jede Beschwerde mit allen Daten, Altspalten nicht doppelt; ohne Tabelle wie zuvor', () => {
  const row = { hauptbeschwerde: 'Spiegel', allergien: 'Latex', felder: {} };
  const z = B.alleZeilen(FORMULARE.physio, row, liste(knie(), schulter()));
  assert.deepEqual(z.slice(0, 2).map((x) => x.label), ['Schulter rechts', 'Knie links']);
  assert.ok(!z.some((x) => x.id === 'hauptbeschwerde')); assert.ok(z.some((x) => x.id === 'allergien'));
  assert.ok(B.alleZeilen(FORMULARE.physio, row, null).some((x) => x.id === 'hauptbeschwerde'));
  assert.equal(B.alleZeilen(FORMULARE.physio, null, liste(knie())).length, 1);
});

test('Allgemeine Angaben: Vorlage, Übersicht und Vergleich ohne Beschwerdefelder — nur wenn einzeln gespeichert wird', () => {
  const a = { hauptbeschwerde: 'x', arzt_name: 'Dr.', allergien: 'Latex', felder: {} };
  assert.deepEqual([vorlageFuerNeu(FORMULARE.physio, a, true).arzt_name, vorlageFuerNeu(FORMULARE.physio, a).arzt_name], [null, 'Dr.']);
  assert.ok(!kurzZeilen(FORMULARE.physio, a, true).some((z) => /Hauptbeschwerde|Schmerz/.test(z.label)));
  assert.ok(kurzZeilen(FORMULARE.physio, a).some((z) => z.label === 'Hauptbeschwerde'));
  const b = { ...a, hauptbeschwerde: 'y', allergien: 'keine' };
  assert.deepEqual(vergleicheFassungen(FORMULARE.physio, a, b, true).map((x) => x.id), ['allergien']);
});

test('Ansicht: ungeprüft und doppelt sichtbar, Allergien immer da, alles maskiert, keine Wertung', () => {
  const doppelt = liste(knie(), knie().map((r) => ({ ...r, id: `${r.id}b`, beschwerde_id: 'knie2' })));
  assert.equal((auswahlHtml({ liste: doppelt, auswahl: 'knie', row: null, esc }).match(/doppelt angelegt/g) || []).length, 2);
  const kiosk = liste([zeile('u', 'u', 'angaben', '2026-11-29', { hauptbeschwerde: 'Nacken' }, { quelle: 'kiosk', geprueft_am: null })])[0];
  assert.match(detailHtml({ b: kiosk, esc }), /data-anam-be="pruefen"/);
  assert.match(herkunft(kiosk.eintraege[0], 'Ines'), /vom Patienten \(Kiosk\) · erfasst am 30\.11\.2026 von Ines \(Nachtrag\) · ungeprüft/);
  assert.match(auswahlHtml({ liste: [], auswahl: 'allgemein', row: { allergien: 'Latex' }, fehler: true, esc }), /konnten nicht geladen[\s\S]*Latex/);

  const boese = '<img src=x onerror=alert(1)>';
  const [b] = liste([zeile('z', boese, 'zuordnung', '2026-11-01', { region: 'sonstige', bezeichnung: boese }),
    zeile(boese, boese, 'angaben', '2026-11-01', { hauptbeschwerde: boese, arzt_name: `"${boese}`, diagnose: boese })]);
  const html = [auswahlHtml({ liste: [b], auswahl: b.id, row: { allergien: boese, medikamente: boese }, esc }), detailHtml({ b, esc }),
    ...['neu', 'eintrag', 'zuordnung', 'korrektur'].map((modus) => bogenHtml({ modus, b, eintrag: b.eintraege[1], heute: '2026-11-30', esc }))].join('');
  assert.doesNotMatch(html, /<img|""</);
  assert.doesNotMatch(html, /verbessert|verschlechtert|Trend|Risiko/i);
});

test('Neuer Eintrag übernimmt Arzt und Diagnose, aber nie Beschwerde oder Schmerz; Berichtigung alles', () => {
  const [b] = liste(schulter());
  const neu = bogenHtml({ modus: 'eintrag', b, heute: '2026-11-30', esc });
  assert.match(neu, /value="Impingement"/); assert.doesNotMatch(neu, /Heben|value="7" selected/);
  const [kiosk] = liste(schulter(), [zeile('k', 'schulter', 'angaben', '2026-11-29', { diagnose: 'SELBST', arzt_name: 'SELBST' }, { quelle: 'kiosk', geprueft_am: null })]);
  const ausGeprueft = bogenHtml({ modus: 'eintrag', b: kiosk, heute: '2026-11-30', esc });
  assert.match(ausGeprueft, /value="Impingement"/); assert.doesNotMatch(ausGeprueft, /SELBST/, 'Ungeprüftes wird nicht durch Speichern geprüft');
  const [zu] = liste(schulter(), [zeile('st', 'schulter', 'status', '2026-11-30', { status: 'abgeschlossen' })]);
  assert.match(bogenHtml({ modus: 'eintrag', b: zu, heute: '2026-11-30', esc }), /wird sie wieder aufgenommen/);
  assert.doesNotMatch(neu, /wieder aufgenommen/);
  const k = bogenHtml({ modus: 'korrektur', b, eintrag: b.eintraege[1], heute: '2026-11-30', esc });
  assert.match(k, /Heben/); assert.match(k, /value="7" selected/); assert.match(k, /value="2026-11-20"/);
});

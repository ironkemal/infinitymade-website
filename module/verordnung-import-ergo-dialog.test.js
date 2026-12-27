// Der echte Importdialog einer Ergo-Praxis: Bereich, Vorlage, Vorschau, Übernahme und halbe Fehler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { oeffneVerordnungImport } from './verordnung-import.js';
import { VO_VORLAGE_CSV_ERGO } from './verordnung-import-ergo.js';

const patienten = [{ id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'AOK' }];
const GRUND = {
  Nachname: 'Muster', Vorname: 'Erika', Geburtsdatum: '01.02.1950', Ausstellungsdatum: '01.10.2026', LANR: '123456601', BSNR: '123456700', Diagnosegruppe: 'SB1',
  'ICD-10': 'M18.1', Leitsymptomatik: 'a', 'Heilmittel 1': 'MFB', 'Einheiten 1': '10', Frequenz: '1x wöchentlich', Entlassmanagement: 'nein',
};
const csvAus = (...zeilen) => {
  const kopf = [...new Set(zeilen.flatMap(z => Object.keys({ ...GRUND, ...z })))];
  return `${kopf.join(';')}\n${zeilen.map(z => kopf.map(s => ({ ...GRUND, ...z })[s] ?? '').join(';')).join('\n')}\n`;
};
const BEGONNEN = { 'Schon erbracht 1': '3', 'Erster Behandlungstag': '05.10.2026', 'Letzter Behandlungstag': '14.10.2026', 'Zuzahlung kassiert': '27,79' };

function element() {
  const kinder = new Map(), hoerer = {};
  return {
    style: {}, dataset: {}, innerHTML: '', appendChild() {}, remove() {}, click() {}, querySelectorAll: () => [],
    querySelector(sel) { if (!kinder.has(sel)) kinder.set(sel, element()); return kinder.get(sel); },
    addEventListener(typ, f) { hoerer[typ] = f; }, loese: (typ, e = {}) => hoerer[typ](e),
  };
}
/** Dialog öffnen, Datei wählen und auf Wunsch übernehmen. `fehlerBei(tabelle, art)` lässt einzelne Schreibvorgänge scheitern. */
async function lauf(t, { csv, bereich = 'ergotherapie', uebernehmen = true, fehlerBei = () => false }) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T10:00:00Z') });
  const geschrieben = [], gesendet = [], toasts = [];
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'synthetisch' } } }) },
    from(tabelle) {
      let art = 'select', werte = null;
      const q = new Proxy({}, { get(_, name) {
        if (name === 'then') return (ok, nein) => {
          if (art !== 'select') geschrieben.push({ tabelle, art, werte });
          return Promise.resolve(fehlerBei(tabelle, art, werte) ? { data: null, error: { message: 'synthetischer Fehler' } } : { data: [], error: null }).then(ok, nein);
        };
        return (...a) => { if (['insert', 'update', 'delete', 'upsert'].includes(String(name))) { art = String(name); werte = a[0]; } return q; };
      } });
      return q;
    },
  };
  const modal = element(), alt = { document: globalThis.document, fetch: globalThis.fetch };
  globalThis.fetch = async (_url, { body }) => {
    gesendet.push(JSON.parse(body).parsed.rezept);
    return { ok: true, status: 200, json: async () => ({ success: true, prescription_id: `rx-${gesendet.length}` }) };
  };
  globalThis.document = { getElementById: () => null, createElement: () => modal, body: element(), addEventListener() {}, removeEventListener() {} };
  const warte = async (/** @type {() => boolean} */ fertig) => { for (let i = 0; i < 300 && !fertig(); i++) await new Promise(r => setTimeout(r, 0)); };
  try {
    oeffneVerordnungImport({ supabase, ownerId: 'praxis', apiBasis: '/api', bereich, katalog: null, bestehende: () => patienten, showToast: (text) => toasts.push(text), nachImport() {} });
    const inhalt = modal.querySelector('[data-pi="inhalt"]'), start = inhalt.innerHTML;
    if (!csv) return { toasts, start, titel: modal.innerHTML };
    await inhalt.querySelector('[data-pi="datei"]').loese('change', { target: { files: [new TextEncoder().encode(csv)] } });
    modal.querySelector('[data-pi="fuss"]').querySelector('[data-pi="weiter"]').loese('click');
    await warte(() => inhalt.innerHTML.includes('<tbody>'));
    const vorschau = inhalt.innerHTML;
    if (uebernehmen) {
      modal.querySelector('[data-pi="fuss"]').querySelector('[data-pi="los"]').loese('click');
      await warte(() => /übernommen\.<\/p>/.test(inhalt.innerHTML));
    }
    return { toasts, start, titel: modal.innerHTML, vorschau, ende: inhalt.innerHTML, gesendet, geschrieben };
  } finally { Object.assign(globalThis, alt); }
}
/** Nur die Dateiauswahl: welche Meldungen erscheinen? */
async function nurToast(csv, bereich) {
  const toasts = [], modal = element(), alt = globalThis.document;
  globalThis.document = { getElementById: () => null, createElement: () => modal, body: element(), addEventListener() {}, removeEventListener() {} };
  try {
    oeffneVerordnungImport({ supabase: {}, ownerId: 'praxis', apiBasis: '/api', bereich, katalog: null, bestehende: () => patienten, showToast: (text) => toasts.push(text), nachImport() {} });
    await modal.querySelector('[data-pi="inhalt"]').querySelector('[data-pi="datei"]').loese('change', { target: { files: [new TextEncoder().encode(csv)] } });
  } finally { globalThis.document = alt; }
  return toasts;
}
const sitzungen = (r) => r.geschrieben.filter(g => g.tabelle === 'prescription_sessions' && ['insert', 'upsert'].includes(g.art)).flatMap(g => g.werte);

test('Ohne Fachbereich öffnet der Import nicht und wird nie zur Podologie', async (t) => {
  for (const bereich of [null, '']) {
    const r = await lauf(t, { bereich });
    t.mock.timers.reset();
    assert.equal(r.toasts.length, 1);
    assert.match(r.toasts[0], /Fachbereich/);
    assert.equal(r.titel, '', 'kein Dialog gezeichnet');
  }
});

test('Ergo-Praxis: Titel, Erklärung und Vorlage nennen die Ergotherapie', async (t) => {
  const r = await lauf(t, {});
  assert.match(r.titel, /Ergotherapie/);
  assert.match(r.start, /Vorlage herunterladen \(Ergotherapie\)/);
  assert.match(r.start, /schon erbracht/);
  assert.doesNotMatch(r.titel + r.start, /Podologie|Physiotherapie/);
  assert.match(VO_VORLAGE_CSV_ERGO, /MFB|Motorisch/);
});

test('Begonnene Verordnung: Vorschau zeigt den Rest, geplant werden nur 7 Termine, die Zuzahlung ist vermerkt', async (t) => {
  const r = await lauf(t, { csv: csvAus(BEGONNEN) });
  assert.match(r.vorschau, /noch 7 von 10/);
  assert.match(r.vorschau, /Kassendatei hält diese Verordnung an/);
  assert.equal(r.gesendet[0].anzahl_einheiten, 10, 'die Verordnung behält ihre volle Menge');
  assert.equal(sitzungen(r).length, 7);
  assert.equal(r.geschrieben.find(g => g.tabelle === 'prescriptions').werte.zuzahlung_altsystem_eur, 27.79);
  assert.doesNotMatch(r.ende, /bitte prüfen/);
});

test('Blankoverordnung: übernommen ohne geplante Einheiten', async (t) => {
  const r = await lauf(t, { csv: csvAus({ Diagnosegruppe: 'PS3', 'ICD-10': 'F20.0', Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '', Frequenz: '' }) });
  assert.equal(r.gesendet[0].is_blanko, true);
  assert.match(r.vorschau, /Blankoverordnung Ergotherapie kann noch nicht abgerechnet werden/);
  assert.doesNotMatch(r.vorschau, /[Ff]requenz/, 'die Frequenz bestimmt bei Blanko die Praxis (§ 125a SGB V)');
  assert.equal(sitzungen(r).length, 0);
});

test('Halber Erfolg wird benannt: Zuzahlung oder Einheiten nicht gespeichert', async (t) => {
  const geld = await lauf(t, { csv: csvAus(BEGONNEN), fehlerBei: (tabelle, art) => tabelle === 'prescriptions' && art === 'update' });
  assert.match(geld.ende, /bitte prüfen[\s\S]*Zeile 2: Die schon kassierte Zuzahlung wurde nicht gespeichert/);
  t.mock.timers.reset();
  const plan = await lauf(t, { csv: csvAus({}), fehlerBei: (tabelle, art) => tabelle === 'prescription_sessions' && art !== 'select' });
  assert.match(plan.ende, /bitte prüfen[\s\S]*Einheiten nicht angelegt/);
});

test('Fehlerzeilen werden nicht gesendet, die gute Zeile schon', async (t) => {
  const r = await lauf(t, { csv: csvAus({}, { Diagnosegruppe: 'WS' }, { 'Einheiten 1': '' }, { 'Heilmittel 1': 'KG' }) });
  assert.equal(r.gesendet.length, 1);
  assert.match(r.vorschau, /„WS“ gibt es in der Ergotherapie nicht/);
  assert.match(r.vorschau, /Einheiten fehlen/);
  assert.match(r.vorschau, /„KG“ ist kein eindeutiges Heilmittel/);
});

test('Kaputte Datei: offenes Anführungszeichen wird mit Zeilennummer abgelehnt, bei Physio wie bisher gelesen', async () => {
  const csv = csvAus({ Diagnose: 'Handgelenk' }, { Diagnose: '"Rhizarthrose links' }, { Diagnose: 'Handgelenk' });
  assert.deepEqual(await nurToast(csv, 'ergotherapie'), ['Zeile 3: Anführungszeichen (") nicht geschlossen. Bitte in der Datei berichtigen und neu auswählen.']);
  assert.deepEqual(await nurToast(csv, 'physiotherapie'), []);
});

test('Zeile mit mehr Feldern als Kopfspalten ist ein Fehler, die übrigen laufen weiter', async (t) => {
  const [kopf, eins, zwei] = csvAus({}, {}).trim().split('\n');
  const r = await lauf(t, { csv: `${kopf}\n${eins}\n${zwei};\n` });
  assert.equal(r.gesendet.length, 1);
  assert.match(r.vorschau, new RegExp(`Zeile hat ${kopf.split(';').length + 1} Felder, die Kopfzeile nur ${kopf.split(';').length}`));
});

test('VO-Nr. mit Klammern zerreißt den Vermerk nicht: geplant wird nur der Rest', async (t) => {
  const r = await lauf(t, { csv: csvAus({ ...BEGONNEN, 'VO-Nr': '17 (alt)' }) });
  assert.match(JSON.stringify(r.gesendet[0]), /Aus Altsystem übernommen am \d\d\.\d\d\.\d{4} \(VO-Nr\. 17 alt\)\. Teilweise im Altsystem erbracht: 3 Einheit\(en\)/);
  assert.equal(sitzungen(r).length, 7);
});

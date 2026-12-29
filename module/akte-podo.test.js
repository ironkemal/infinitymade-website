import test from 'node:test';
import assert from 'node:assert/strict';
import { akteReiterPlan, setzeAkteReiter, erstelleAkteOeffner, PODO_AKTE_REITER, PODO_PANEL_UMZUG } from './akte-podo.js';

const sichtbarListe = (p) => Object.keys(p.sichtbar).filter(k => p.sichtbar[k]);

test('Podologie: genau die sechs Reiter, Rezepte heisst „Verordnungen"', () => {
  const p = akteReiterPlan({ isPhysio: true, isPodo: true });
  assert.deepEqual(sichtbarListe(p).sort(), [...PODO_AKTE_REITER].sort());
  assert.equal(PODO_AKTE_REITER.length, 6);
  assert.equal(p.rezepteText, 'Verordnungen');
  for (const weg of ['notes', 'einwilligung', 'ueberweisung', 'befund', 'messreihen', 'termine', 'mail']) assert.equal(p.sichtbar[weg], false, weg);
});

test('Physio: Rezepte + Messreihen + Dokumente sichtbar, Fußbefund nicht', () => {
  const p = akteReiterPlan({ isPhysio: true, isPodo: false });
  assert.equal(p.rezepteText, 'Verordnungen', 'ein Name in allen Fachbereichen');
  assert.deepEqual(sichtbarListe(p).sort(),
    ['verlauf', 'notes', 'anamnese', 'einwilligung', 'ueberweisung', 'rezepte', 'befund', 'messreihen', 'dokumente', 'rechnungen', 'termine', 'mail'].sort());
});

test('Nicht-Praxis-Sektor: kein Rezepte/Messreihen wie bisher, Dokumente sichtbar', () => {
  const p = akteReiterPlan({ isPhysio: false, isPodo: false });
  assert.equal(p.sichtbar.rezepte, false);
  assert.equal(p.sichtbar.befund, false);
  assert.equal(p.sichtbar.messreihen, false);
  assert.equal(p.sichtbar.fussbefund, false);
  assert.equal(p.sichtbar.dokumente, true);
});

// Minimales DOM: Elemente mit classList, style, hidden, parentElement, appendChild.
function el(id) {
  const klassen = new Set();
  return {
    id, hidden: false, style: {}, textContent: '', parentElement: null, children: [], _l: {},
    classList: { add: (...c) => c.forEach(x => klassen.add(x)), remove: (...c) => c.forEach(x => klassen.delete(x)), has: c => klassen.has(c) },
    appendChild(k) { k.parentElement = this; this.children.push(k); },
    addEventListener(t, f) { this._l[t] = f; },
  };
}
function fakeDoc(ids, tabs) {
  const byId = Object.fromEntries(ids.map(i => [i, el(i)]));
  const tabEl = Object.fromEntries(tabs.map(t => [t, el('tab-' + t)]));
  return { byId, tabEl,
    getElementById: (i) => byId[i] || null,
    querySelector: (s) => { const m = s.match(/data-tab="([^"]+)"/); return m ? tabEl[m[1]] || null : null; } };
}
const ALLE = ['verlauf', 'notes', 'anamnese', 'einwilligung', 'ueberweisung', 'rezepte', 'befund', 'messreihen', 'fussbefund', 'dokumente', 'rechnungen', 'termine', 'mail'];
const IDS = [...PODO_PANEL_UMZUG.flat(), 'pdVerlaufNotizenBox', 'pdVerlaufTermineBox', 'pdDokEinwilligungBox', 'pdDokUeberweisungBox', 'pdDokMailBox', 'pdRezLoading', 'pdRezLeer', 'pdKopfAktionen'];

test('setzeAkteReiter Podologie: Reiter, Umzug der Panels (ids bleiben), Abschnitte + Kopf frei', () => {
  const d = fakeDoc(IDS, ALLE);
  setzeAkteReiter({ isPhysio: true, isPodo: true }, d);
  assert.equal(d.tabEl.notes.style.display, 'none');
  assert.equal(d.tabEl.fussbefund.style.display, '');
  assert.equal(d.tabEl.dokumente.style.display, '');
  assert.equal(d.tabEl.rezepte.textContent, 'Verordnungen');
  for (const [panel, ziel] of PODO_PANEL_UMZUG) assert.equal(d.byId[panel].parentElement, d.byId[ziel], panel);
  assert.equal(d.byId.pdPanelNotes.classList.has('pd-unter'), true);
  assert.equal(d.byId.pdPanelNotes.classList.has('pd-panel'), false);
  assert.equal(d.byId.pdVerlaufNotizenBox.hidden, false);
  assert.equal(d.byId.pdRezLoading.hidden, true);
  assert.equal(d.byId.pdRezLeer.hidden, false);
  // idempotent: zweiter Aufruf verschiebt nichts doppelt
  setzeAkteReiter({ isPhysio: true, isPodo: true }, d);
  assert.equal(d.byId.pdDokMailHost.children.length, 1);
});

test('setzeAkteReiter Physio: nichts wird verschoben, Kopf-Knöpfe bleiben zu', () => {
  const d = fakeDoc(IDS, ALLE);
  d.byId.pdVerlaufNotizenBox.hidden = true; d.byId.pdRezLoading.hidden = false;
  setzeAkteReiter({ isPhysio: true, isPodo: false }, d);
  assert.equal(d.tabEl.rezepte.style.display, '');
  assert.equal(d.tabEl.rezepte.textContent, 'Verordnungen');
  assert.equal(d.tabEl.fussbefund.style.display, 'none');
  assert.equal(d.tabEl.dokumente.style.display, '');
  assert.equal(d.byId.pdPanelNotes.parentElement, null);
  assert.equal(d.byId.pdVerlaufNotizenBox.hidden, true);
  assert.equal(d.byId.pdRezLoading.hidden, false);
});

function oeffnerFixture() {
  const log = [];
  const merke = (name) => (id) => { log.push(name + ':' + id); };
  return { log, deps: { closeModal: merke('close'), prefillBookingModal: async (s) => { log.push('prefill:' + s); }, oeffneAnlegenWahl: merke('wahl'),
    rechnung: merke('rechnung'), anamnese: merke('anamnese'), fussbefund: merke('fussbefund'), notizen: merke('notizen') } };
}

test('Akte-Öffner: Termin schliesst die Akte, öffnet die Maske leer und setzt den Patienten', async () => {
  const { log, deps } = oeffnerFixture();
  globalThis._bkApplyLead = (id) => log.push('apply:' + id);
  await erstelleAkteOeffner(deps, fakeDoc([], []))('termin', 'L1');
  delete globalThis._bkApplyLead;
  assert.deepEqual(log, ['close:patientDetailModal', 'prefill:null', 'apply:L1']);
});

test('Akte-Öffner: jede Maske bekommt den Patienten der Akte; ohne Patient oder unbekannt passiert nichts', async () => {
  const { log, deps } = oeffnerFixture();
  const oeffne = erstelleAkteOeffner(deps, fakeDoc([], []));
  await oeffne('termin', null); await oeffne('gibtsnicht', 'L1');
  assert.deepEqual(log, []);
  for (const art of ['verordnung', 'rechnung', 'anamnese', 'fussbefund', 'notizen']) await oeffne(art, 'L1');
  assert.deepEqual(log.filter((z) => !z.startsWith('close')), ['wahl:L1', 'rechnung:L1', 'anamnese:L1', 'fussbefund:L1', 'notizen:L1']);
});

test('Akte-Öffner: Überweisung bleibt in der Akte und löst den vorhandenen Foto-Knopf aus', async () => {
  const { log, deps } = oeffnerFixture();
  const klicks = [];
  const reiter = (tab, display) => ({ style: { display }, click: () => klicks.push(tab) });
  const alle = { '.pd-tab[data-tab="ueberweisung"]': reiter('ueberweisung', 'none'), '.pd-tab[data-tab="dokumente"]': reiter('dokumente', '') };
  await erstelleAkteOeffner(deps, { querySelector: (s) => alle[s] || null, getElementById: (id) => ({ click: () => klicks.push(id) }) })('ueberweisung', 'L1');
  assert.deepEqual(klicks, ['dokumente', 'pdUeberAddBtn']);
  assert.deepEqual(log, []);
});

test('Ergo: keine Messreihen; Physio, Logo und gemischte Praxis unverändert', () => {
  const ergo = akteReiterPlan({ isPhysio: true, isPodo: false, sector: 'ergotherapie' });
  const physio = akteReiterPlan({ isPhysio: true, isPodo: false, sector: 'physiotherapy' });
  assert.equal(ergo.sichtbar.messreihen, false);
  assert.equal(ergo.sichtbar.befund, true);
  assert.deepEqual(sichtbarListe(ergo), sichtbarListe(physio).filter((t) => t !== 'messreihen'));
  assert.deepEqual(physio, akteReiterPlan({ isPhysio: true, isPodo: false }));
});

// S11 (E57/E54): Menü, Begriffe, Physio-Reste und Oberflächenfehler für Logopädie.
// „Fall NN“ = review/S11/abnahmefaelle.md. Physio, Ergo und Podologie bleiben, wie sie waren.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { NAV_REGISTRY, resolveSector } from '../nav-registry.js';
import { renderRbacModulZeilen, berechneScopeOverrides } from './mitarbeiter-rechte.js';
import { akteReiterPlan, zeigeLogoAltReiter } from './akte-podo.js';
import { ladeFuerTerminkarte } from './anamnese-beschwerden.js';
import { setzeKassenPosition } from './leistung-kassenposition.js';
import { logoContent, logoSeeds, vorlagenMusterZeilen, passeVorlagenFelderAn } from './vorlagen-logo.js';
import { DEFAULT_VORLAGE_SEEDS } from './vorlagen-seed.js';
import { leistungInfo, leistungGruppe, leistungenGruppieren, setzeLeistungsFachbereich } from './leistung-info.js';
import { passeAnfrageTexteAn } from './anfrage-logo-texte.js';
import { passeLogoTexteAn } from './logo-texte.js';
import { umsatzRetterAufbereiten } from './ueberblick-listen.js';
import { erstelleNotizenController } from './patient-notizen.js';
import { pruefeVerordnung } from './verordnung-pruefung.js';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const VERBOTEN = /Anatomiekarten|Zygote|\bROM\b|\bMFT\b|Neutral-Null|Fußpflege|\bHST\b|Krankengymnastik|Manuelle Therapie|\bWS2\b|\bEX3\b|X9922|X9950|X9951|Fußbefund|Physiotherap|Massage|Fango|Lumbago/i;
const sauber = (text, wo) => assert.doesNotMatch(String(text), VERBOTEN, wo);
const ANDERE = ['physiotherapy', 'ergotherapie', 'podologie'];

// ── Menü ─────────────────────────────────────────────────────────────────────
test('Fall 01: eigenes Logo-Menü ohne Anatomiekarten, mit Warteliste und Abrechnungsgruppe', () => {
  assert.equal(resolveSector('logopaedie'), 'logopaedie');
  const logo = NAV_REGISTRY.logopaedie;
  const ids = logo.map((e) => e.id);
  assert.deepEqual(ids, NAV_REGISTRY.physiotherapy.map((e) => e.id).filter((id) => id !== 'beispielmodus'));
  assert.ok(ids.includes('warteliste') && ids.includes('notizen'));
  for (const e of logo) assert.deepEqual(e, NAV_REGISTRY.physiotherapy.find((p) => p.id === e.id), e.id);
  sauber(logo.map((e) => e.label).join(' '), 'Menü');
});

test('Fall 33/34/35: Physio, Ergo und Podologie behalten ihr Menü', () => {
  assert.equal(resolveSector('ergotherapie'), 'physiotherapy');
  assert.equal(resolveSector('physiotherapy'), 'physiotherapy');
  for (const p of ['physiotherapy', 'podologie']) assert.ok(NAV_REGISTRY[p].some((e) => e.id === 'beispielmodus'), p);
});

test('Fall 02: die Admin-Sichtbarkeit kennt das Logo-Profil', () => {
  assert.match(lies('admin.js'), /id: 'logopaedie'/);
});

// ── Rechte ───────────────────────────────────────────────────────────────────
test('Fall 03: Logo-Rechte ohne Anatomiekarten und Fußbefund, Speichern sperrt nichts Verstecktes', () => {
  const logo = renderRbacModulZeilen({}, {}, { sektor: 'logopaedie' });
  sauber(logo, 'Rechte');
  assert.doesNotMatch(logo, /data-perm="(fussbefund|anatomiekarten)"/);
  const checkedMap = Object.fromEntries([...logo.matchAll(/data-perm="([^"]+)"/g)].map((m) => [m[1], false]));
  const module = berechneScopeOverrides({ checkedMap, groupAccess: {}, employeeId: 'e', businessId: 'b' }).map((o) => o.module);
  assert.ok(!module.includes('anatomiekarten') && !module.includes('fussbefund'));
  for (const sektor of ANDERE) assert.match(renderRbacModulZeilen({}, {}, { sektor }), /data-perm="anatomiekarten"/, sektor);
  assert.match(lies('dashboard.js'), /zeigeRechteFormular\(grid, overrideMap, groupAccess, \{ ausfallFrei: istAusfallFreigeschaltet\(\), sektor: getSector\(\) \}\)/);
});

// ── Akte ─────────────────────────────────────────────────────────────────────
test('Fall 04: Logo-Akte ohne leere Reiter Befund und Messreihen', () => {
  const logo = akteReiterPlan({ isPhysio: true, isPodo: false, isLogo: true });
  assert.equal(logo.sichtbar.befund, false);
  assert.equal(logo.sichtbar.messreihen, false);
  assert.equal(logo.sichtbar.rezepte, true);
  assert.equal(logo.sichtbar.notes, true);
  const physio = akteReiterPlan({ isPhysio: true, isPodo: false });
  assert.equal(physio.sichtbar.befund && physio.sichtbar.messreihen, true);
});

function reiterDoc() {
  const knopf = { befund: { style: { display: 'none' } }, messreihen: { style: { display: 'none' } } };
  return { knopf, querySelector: (s) => knopf[s.match(/data-tab="(\w+)"/)[1]] };
}
function zaehlDb(antworten) {
  const filter = [];
  return { filter, from: (t) => { const q = { select: () => q, eq: (k, v) => { filter.push([t, k, v]); return q; }, is: () => q, limit: () => Promise.resolve(antworten[t]) }; return q; } };
}

test('Fall 04/28: vorhandene Alteinträge bleiben erreichbar (nur eigener Mandant), ein Ladefehler versteckt nichts', async () => {
  const leer = reiterDoc();
  const db = zaehlDb({ physio_befunde: { data: [] }, messreihen: { data: [] } });
  await zeigeLogoAltReiter({ supabase: db, ownerId: 'o1', leadId: 'l1', nochOffen: () => true }, leer);
  assert.equal(leer.knopf.befund.style.display, 'none');
  assert.equal(leer.knopf.messreihen.style.display, 'none');
  assert.ok(db.filter.some(([t, k, v]) => t === 'messreihen' && k === 'owner_id' && v === 'o1'), 'Mandantenfilter');
  // Die Spalten müssen es in der Datenbank geben, sonst scheitert die Abfrage und leere Reiter bleiben stehen.
  const schema = readFileSync(new URL('../db/SCHEMA.sql', import.meta.url), 'utf8');
  for (const [t, k] of db.filter) assert.match(schema.split(`CREATE TABLE public.${t} (`)[1].split('\n);')[0], new RegExp(`^  ${k} `, 'm'), `${t}.${k}`);
  assert.ok(db.filter.some(([, k, v]) => k === 'lead_id' && v === 'l1'), 'Patientenfilter');

  const voll = reiterDoc();
  await zeigeLogoAltReiter({ supabase: zaehlDb({ physio_befunde: { data: [{ id: 1 }] }, messreihen: { error: new Error('x') } }), ownerId: 'o1', leadId: 'l1', nochOffen: () => true }, voll);
  assert.equal(voll.knopf.befund.style.display, '');
  assert.equal(voll.knopf.messreihen.style.display, '');

  const spaet = reiterDoc();
  await zeigeLogoAltReiter({ supabase: zaehlDb({ physio_befunde: { data: [{ id: 1 }] }, messreihen: { data: [{ id: 1 }] } }), ownerId: 'o1', leadId: 'l1', nochOffen: () => false }, spaet);
  assert.equal(spaet.knopf.befund.style.display, 'none', 'inzwischen andere Akte');
});

// ── Termin-Karte ─────────────────────────────────────────────────────────────
function anamneseDb(zeile) {
  const q = { select: () => q, eq: () => q, order: () => q, limit: () => q, maybeSingle: () => Promise.resolve({ data: { ...zeile }, error: null }) };
  return { from: () => q };
}
test('Fall 06: keine Schmerzskala in der Logo-Terminkarte, auch mit altem Wert', async () => {
  const zeile = { hauptbeschwerde: 'Heiserkeit', schmerz_skala: 7, schmerz_art: 'stechend' };
  const logo = await ladeFuerTerminkarte(anamneseDb(zeile), 'p', 'logo', { ownerId: 'o' });
  assert.equal(logo.data.schmerz_skala, null);
  assert.equal(logo.data.schmerz_art, null);
  assert.equal(logo.data.hauptbeschwerde, 'Heiserkeit');
  const podo = await ladeFuerTerminkarte(anamneseDb(zeile), 'p', 'podo', { ownerId: 'o' });
  assert.equal(podo.data.schmerz_skala, 7);
});

// ── Verordnungsmaske (schon in S3 gebaut) ────────────────────────────────────
test('Fall 05: ergänzendes Heilmittel bleibt bei Logo verborgen', () => {
  assert.match(lies('module/heilmittel-zeilen-ui.js'), /erg\.hidden = logo && !belegt/);
});

// ── Leistungen ───────────────────────────────────────────────────────────────
function el(tag, attrs = {}) {
  const e = { tag, value: '', textContent: '', hidden: false, placeholder: '', dataset: {}, children: [], parent: null, listener: {}, ...attrs };
  e.appendChild = (k) => { k.remove?.(); k.parent = e; e.children.push(k); return k; };
  e.remove = () => { if (e.parent) e.parent.children = e.parent.children.filter((c) => c !== e); e.parent = null; };
  e.addEventListener = (n, f) => { e.listener[n] = f; };
  return e;
}
function leistungsDoc() {
  const gruppe = el('optgroup', { label: 'Krankengymnastik' });
  gruppe.appendChild(el('option', { value: 'X0501', textContent: 'X0501 — KG' }));
  let wahl = '';
  const select = el('select');
  select.appendChild(el('option', { value: '', textContent: '— Keine GKV-Position (Privatleistung) —' }));
  select.appendChild(gruppe);
  const alle = () => select.children.flatMap((c) => (c.tag === 'optgroup' ? c.children : [c]));
  Object.defineProperty(select, 'options', { get: alle });
  // Wie im Browser: ein Wert ohne passende Auswahl wird leer.
  Object.defineProperty(select, 'value', { get: () => (alle().some((o) => o.value === wahl) ? wahl : ''), set: (v) => { wahl = v; } });
  select.querySelectorAll = () => select.children.filter((c) => c.tag === 'optgroup');
  select.querySelector = () => alle().find((o) => o.dataset.fremd) || null;
  const ids = {
    srvGkvPosition: select, srvKostentraegerTyp: el('select'), srvGkvRow: el('div'), srvPhysioTitel: el('span'),
    srvTitle: el('input', { placeholder: 'z. B. Medizinische Fußpflege' }), srvCode: el('input', { placeholder: 'HST' }),
  };
  return { select, ids, getElementById: (id) => ids[id] || null, createElement: (t) => el(t) };
}
const texte = (doc) => [...doc.select.options.map((o) => o.textContent), ...doc.select.children.map((c) => c.label || ''), doc.ids.srvTitle.placeholder, doc.ids.srvCode.placeholder].join(' ');

test('Fall 18: unbekannte Kassenposition bleibt in allen Bereichen als eigene Auswahl erhalten', () => {
  for (const sektor of ['logopaedie', ...ANDERE]) {
    const doc = leistungsDoc();
    setzeKassenPosition(doc, '33103', sektor);
    assert.equal(doc.select.value, '33103', sektor);
    assert.match(doc.select.options.find((o) => o.value === '33103').textContent, /33103/);
    setzeKassenPosition(doc, '', sektor);
    assert.equal(doc.select.value, '', sektor);
    assert.ok(!doc.select.options.some((o) => o.value === '33103'), 'kein Rest aus der vorigen Leistung');
  }
});

test('Fall 19: bekannte Position bleibt, bewusstes Leeren geht, keine zweite Auswahl', () => {
  const doc = leistungsDoc();
  setzeKassenPosition(doc, 'X0501', 'physiotherapy');
  assert.equal(doc.select.value, 'X0501');
  assert.equal(doc.select.options.filter((o) => o.value === 'X0501').length, 1);
  doc.select.value = '';
  assert.equal(doc.select.value, '');
});

test('Fall 08/13: Logo sieht keine Physio-Positionen und keine Fußpflege-Beispiele', () => {
  const doc = leistungsDoc();
  setzeKassenPosition(doc, '33103', 'logopaedie');
  sauber(texte(doc), 'Leistungsformular');
  for (const sektor of ANDERE) {
    const d = leistungsDoc();
    setzeKassenPosition(d, '', sektor);
    assert.ok(d.select.options.some((o) => o.value === 'X0501'), sektor);
    assert.equal(d.ids.srvTitle.placeholder, 'z. B. Medizinische Fußpflege', sektor);
  }
});

test('Fall 24: Privatleistung ohne Kassenbegriffe, Kassenleistung unverändert', () => {
  const doc = leistungsDoc();
  setzeKassenPosition(doc, '', 'physiotherapy');
  assert.equal(doc.ids.srvGkvRow.hidden, false);
  assert.match(doc.ids.srvPhysioTitel.textContent, /GKV/);
  for (const art of ['privat', 'selbstzahler']) {
    doc.ids.srvKostentraegerTyp.value = art;
    doc.ids.srvKostentraegerTyp.listener.change();
    assert.equal(doc.ids.srvGkvRow.hidden, true, art);
    assert.doesNotMatch(doc.ids.srvPhysioTitel.textContent, /GKV|Kasse/, art);
  }
  doc.ids.srvKostentraegerTyp.value = 'gkv';
  doc.ids.srvKostentraegerTyp.listener.change();
  assert.equal(doc.ids.srvGkvRow.hidden, false);
  for (const datei of ['module/leistungen-ansicht.js', 'module/leistungen-praxis.js']) assert.match(lies(datei), /istOhneKasse\(/, datei);
});

test('Fall 18: dashboard.js setzt die Position nur noch über den Baustein', () => {
  const d = lies('dashboard.js');
  assert.doesNotMatch(d, /getElementById\('srvGkvPosition'\)\.value =/);
  assert.match(d, /setzeKassenPosition\(document, s\.gkv_position_nr, getSector\(\)\)/);
  assert.match(d, /setzeKassenPosition\(document, '', getSector\(\)\)/);
});

test('Fall 30/32: Nur-Lesen wird benannt, Vorlagen speichern nur einmal', () => {
  const d = lies('dashboard.js');
  assert.match(d, /update error:', error\); showToast\(nurLesenMeldung\(error\) \|\| t\('err_generic'\), 'error'\)/);
  assert.match(d, /\[srvSave\] insert error:', error\); showToast\(nurLesenMeldung\(error\) \|\| t\('err_generic'\), 'error'\)/);
  assert.match(d, /vorlagenSaveBtn'\)\?\.addEventListener\('click', einKlick\(saveVorlage\)\)/);
  assert.match(d, /vorlagenAnsichtSaveBtn'\)\.onclick = einKlick\(async/);
});

test('Fall 29: ohne Recht „notes“ werden alte Sammelnotizen gar nicht erst geladen', () => {
  const d = lies('dashboard.js');
  assert.match(d, /if \(hasModuleAccess\('notes'\)\) loadPatientDetailNotes\(leadId\); else \{/);
  assert.equal(d.match(/loadPatientDetailNotes\(/g)?.length, 3, 'Aufruf, Funktion, Wiederholen — kein weiterer Weg an der Prüfung vorbei');
});

// ── Vorlagen ─────────────────────────────────────────────────────────────────
test('Fall 20: neue Logo-Praxis bekommt keine Physio-Vorlagen', () => {
  const logo = logoSeeds(DEFAULT_VORLAGE_SEEDS, 'logopaedie');
  assert.deepEqual(logo.map((s) => s.vorlage_type), DEFAULT_VORLAGE_SEEDS.map((s) => s.vorlage_type));
  sauber(JSON.stringify(logo), 'Saat');
  sauber(vorlagenMusterZeilen('logopaedie'), 'Musterzeilen');
  for (const sektor of ANDERE) {
    assert.deepEqual(logoSeeds(DEFAULT_VORLAGE_SEEDS, sektor), DEFAULT_VORLAGE_SEEDS, sektor);
    assert.match(vorlagenMusterZeilen(sektor), /Krankengymnastik 30 Min\./, sektor);
  }
});

test('Fall 21: nur der unveränderte Standardtext wird ersetzt', () => {
  const alt = DEFAULT_VORLAGE_SEEDS.find((s) => s.vorlage_type === 'rezeptvorderseite').content_json;
  assert.equal(logoContent('rezeptvorderseite', alt, 'logopaedie').praxis_zusatz, 'Logopädie');
  assert.equal(logoContent('rezeptvorderseite', alt, 'logopaedie').stempel_hinweis, alt.stempel_hinweis);
  const eigen = { praxis_zusatz: 'Physiotherapie & Manuelle Therapie und Stimme' };
  assert.deepEqual(logoContent('rezeptvorderseite', eigen, 'logopaedie'), eigen);
  assert.deepEqual(logoContent('rezeptvorderseite', alt, 'physiotherapy'), alt);
  assert.match(lies('module/vorlagen-ansicht.js'), /logoContent\(/);
  assert.match(lies('dashboard.js'), /renderVorlagenContentForm\(data\.vorlage_type, logoContent\(/);
});

test('Fall 13: Platzhalter im Vorlagen-Formular', () => {
  const felder = { praxis_zusatz: el('input', { placeholder: 'Physiotherapie & Manuelle Therapie' }), betreff: el('input', { placeholder: 'Privatrechnung Physiotherapie' }) };
  const doc = { querySelectorAll: () => Object.values(felder) };
  passeVorlagenFelderAn(doc, 'logopaedie');
  sauber(Object.values(felder).map((f) => f.placeholder).join(' '), 'Platzhalter');
  const physio = [el('input', { placeholder: 'Privatrechnung Physiotherapie' })];
  passeVorlagenFelderAn({ querySelectorAll: () => physio }, 'physiotherapy');
  assert.equal(physio[0].placeholder, 'Privatrechnung Physiotherapie');
});

// ── Leistungsinfo (Anfrageseite) und Zuordnung ───────────────────────────────
const NAMEN = ['Atemtherapie', 'Manuelle Therapie', 'Massage', 'Elektrotherapie', 'Schmerztherapie', 'Stimmtherapie', 'Podologische Behandlung', 'Traktion', 'Fango', 'Krankengymnastik', 'Lymphdrainage'];
test('Fall 12: für Logo keine Physio- oder Podo-Texte und -Gruppen', () => {
  setzeLeistungsFachbereich('logopaedie');
  for (const name of NAMEN) {
    assert.equal(leistungInfo({ name }), null, name);
    assert.equal(leistungGruppe({ name }), 'Weitere Leistungen', name);
  }
  assert.equal(leistungenGruppieren(NAMEN.map((name) => ({ name }))), null);
  assert.equal(leistungInfo({ name: 'x', description: 'Eigener Text' }).kurz, 'Eigener Text');
  sauber(JSON.stringify(['Erstberatung', 'Hausbesuch'].map((name) => leistungInfo({ name }))), 'neutrale Texte');
  assert.ok(leistungInfo({ name: 'Hausbesuch' }));
  setzeLeistungsFachbereich('physiotherapy');
  assert.match(leistungInfo({ name: 'Atemtherapie' }).kurz, /Krankengymnastik/);
  assert.match(leistungInfo({ name: 'Schmerztherapie' }).kurz, /physiotherapeutische/);
  setzeLeistungsFachbereich(null);
  assert.match(lies('dashboard.js'), /getSector\(\) === 'logopaedie' \? \[\] : HM_ALIAS_GROUPS/);
  assert.match(lies('booking-request.js'), /setzeLeistungsFachbereich\(state\.bereich\)/);
  assert.match(lies('dashboard.js'), /setzeLeistungsFachbereich\(getSector\(\)\)/);
});

// ── Anfrageseite ─────────────────────────────────────────────────────────────
function anfrageDoc() {
  const html = lies('booking-request.html');
  const attr = (id, a) => (html.match(new RegExp(`id="${id}"[^>]*?${a}="([^"]*)"`)) || [])[1] || '';
  const nach = (muster) => (html.match(muster) || [])[1] || '';
  const s = {
    '#leistungSuche': el('input', { placeholder: attr('leistungSuche', 'placeholder') }),
    '#gkvIcd10': el('input', { placeholder: attr('gkvIcd10', 'placeholder') }),
    '#bgDiagnose': el('input', { placeholder: attr('bgDiagnose', 'placeholder') }),
    '#gkvDiagnosegruppe': el('input', { placeholder: attr('gkvDiagnosegruppe', 'placeholder') }),
    '#gkvDiagnosegruppeHinweis': el('span', { textContent: nach(/id="gkvDiagnosegruppeHinweis">([^<]*)</) }),
    '#pay-gkv .card-desc': el('span', { textContent: nach(/id="pay-gkv">[\s\S]*?card-desc">([^<]*)</) }),
    '#pay-selbst .card-desc': el('span', { textContent: nach(/id="pay-selbst">[\s\S]*?card-desc">([^<]*)</) }),
  };
  return { s, querySelector: (w) => s[w] || null };
}
const anfrageText = (d) => Object.values(d.s).map((e) => `${e.placeholder} ${e.textContent}`).join(' ');
test('Fall 10: Anfrageseite einer Logo-Praxis ohne Physio-Beispiele, mit „Verordnung“', () => {
  const d = anfrageDoc();
  passeAnfrageTexteAn(d, 'logopaedie');
  sauber(anfrageText(d), 'Anfrageseite');
  assert.doesNotMatch(anfrageText(d), /Rezept/);
  assert.match(d.s['#pay-gkv .card-desc'].textContent, /Verordnung/);
  for (const bereich of [...ANDERE, null]) {
    const a = anfrageDoc(), vorher = anfrageText(a);
    passeAnfrageTexteAn(a, bereich);
    assert.equal(anfrageText(a), vorher, String(bereich));
  }
  assert.match(lies('booking-request.js'), /passeAnfrageTexteAn\(document, state\.bereich\)/);
});

test('Fall 11: Hinweis am Upload, keine Zugangscodes', () => {
  assert.match(lies('booking-request.html'), /Bitte keine Zugangscodes oder QR-Codes elektronischer Verordnungen hochladen\./);
});

// ── Statische Texte der App ──────────────────────────────────────────────────
function appDoc() {
  const ids = { settingsQuellenText: el('p', { textContent: 'Vergütungssätze Physiotherapie · Heilmittel-Katalog Podologie' }), notesEmpty: el('p', { textContent: 'Links eine Person auswählen.' }) };
  return { ids, documentElement: { dataset: {} }, getElementById: (id) => ids[id] || null };
}
test('Fall 08: Datenquellen nennen bei Logo die Logopädie', () => {
  const d = appDoc();
  passeLogoTexteAn(d, 'logopaedie');
  assert.match(d.ids.settingsQuellenText.textContent, /Stimm-, Sprech-, Sprach- und Schlucktherapie/);
  sauber(d.ids.settingsQuellenText.textContent, 'Datenquellen');
  assert.match(d.ids.notesEmpty.textContent, /Dokumentation/);
  assert.equal(d.documentElement.dataset.fachbereich, 'logo');
  for (const sektor of ANDERE) {
    const a = appDoc();
    passeLogoTexteAn(a, sektor);
    assert.match(a.ids.settingsQuellenText.textContent, /Physiotherapie/);
    assert.equal(a.documentElement.dataset.fachbereich, undefined);
  }
  assert.match(lies('dashboard.html'), /id="settingsQuellenText"/);
  assert.match(lies('dashboard.js'), /passeLogoTexteAn\(document, getSector\(\)\)/);
});

test('Fall 13: Raum- und Zertifikatsbeispiel für Logo neutral', () => {
  assert.match(lies('module/raum-verwaltung.js'), /dataset\?\.fachbereich === 'logo'/);
  assert.match(lies('module/itsg-zertifikat-assistent.js'), /dataset\?\.fachbereich === 'logo'/);
});

test('E57.6: Quelle der alten Diagnosegruppe nennt bei Logo nicht den Physio-Vertrag', () => {
  const regelsatz = { gruppen: {}, veraltet: new Set(['SP9']) };
  const quelle = (bereich) => pruefeVerordnung({ diagnosegruppe: 'SP9' }, { bereich, ...regelsatz }).befunde.find((b) => b.code === 'DG_VERALTET').quelle;
  for (const b of ['stimme', 'logopaedie']) {
    assert.match(quelle(b), /§ 13 Abs\. 1 Satz 3/);
    assert.doesNotMatch(quelle(b), /Physio/);
  }
  assert.match(quelle('physio'), /Physiotherapie/);
});

// ── Überblick ────────────────────────────────────────────────────────────────
function lauf(offen, extra = {}, bereich = 'stimme', mitTermin = true) {
  const rx = { id: 'r', therapie_bereich: bereich, status: 'in_therapy', behandlungsbeginn: '2026-12-01', anzahl_einheiten: 10, ...extra };
  const sitzungen = Array.from({ length: 10 - offen }, () => ({ prescription_id: 'r', status: 'done', done_at: '2026-12-20T10:00:00Z' }));
  const termine = mitTermin ? [{ verordnung_id: 'r', start_time: '2026-12-29T10:00:00Z', status: 'confirmed' }] : [];
  return umsatzRetterAufbereiten([rx], termine, sitzungen, '2026-12-27')[0];
}
test('Fall 22: Logo warnt bei 3 offenen Einheiten, mit Kreuz auch vor dem Bericht', () => {
  const ohne = lauf(3);
  assert.equal(ohne.etikett, 'Folgeverordnung');
  assert.match(ohne.hinweis, /Folgeverordnung anfordern/);
  assert.doesNotMatch(ohne.hinweis, /bericht/i);
  assert.match(lauf(3, { bericht_angefordert: true, bericht_status: 'offen' }).hinweis, /Therapiebericht/);
  assert.doesNotMatch(lauf(3, { bericht_angefordert: true, bericht_status: 'erledigt' }).hinweis, /bericht/i);
  const ohneTermin = lauf(3, {}, 'stimme', false);
  assert.equal(ohneTermin.art, 'ohne_folgetermin');
  assert.match(ohneTermin.hinweis, /Folgeverordnung anfordern/);
});
test('Fall 23: bei 4 offenen Einheiten nichts; Physio, Ergo, Podo warnen wie bisher erst ab 1', () => {
  assert.equal(lauf(4), undefined);
  assert.doesNotMatch(lauf(4, {}, 'stimme', false).hinweis, /Folgeverordnung/);
  for (const b of ['physio', 'ergo', 'podo']) {
    assert.equal(lauf(3, {}, b), undefined, b);
    assert.equal(lauf(1, {}, b).etikett, 'Folgerezept', b);
  }
});

test('Fall 31: Ladefehler der Fristen bietet „Erneut versuchen“', () => {
  assert.match(lies('module/ueberblick-ansicht.js'), /data-ubl-neu/);
});

// ── Notizen ──────────────────────────────────────────────────────────────────
function notizen(sektor) {
  const dom = Object.fromEntries(['notesPatient', 'notesPatientInput', 'notesPatientList', 'notesPatientWrap', 'notesDoctor', 'notesTherapist', 'aiReportBox', 'notesSaveBtn', 'aiGenBtn', 'notesSendBtn', 'notesForm', 'notesEmpty'].map((id) => [id, el('div', { style: {} })]));
  const writes = [];
  const supabase = { from() { const q = { select: () => q, eq: () => q, maybeSingle: () => Promise.resolve({ data: { therapist_notes: 'alt' }, error: null }),
    update() { writes.push('update'); return q; }, insert() { writes.push('insert'); return q; }, then: (r) => r({ data: [{ id: 1 }], error: null }) }; return q; } };
  const c = erstelleNotizenController({ document: { getElementById: (id) => dom[id] }, supabase, getOwnerId: () => 'o', getSector: () => sektor, showToast: () => {} });
  return { c, dom, writes };
}
test('Fall 16/17: patient_notes wird bei Logo auch per Direktaufruf nie geschrieben, Lesen bleibt', async () => {
  for (const [sektor, erwartet] of [['logopaedie', 0], ['physiotherapy', 1], ['ergotherapie', 1], ['podologie', 1]]) {
    const n = notizen(sektor);
    n.dom.notesPatient.value = 'p';
    await n.c.load('p');
    assert.equal(n.dom.notesTherapist.value, 'alt', `${sektor}: lesbar`);
    for (const nurBericht of [false, true]) {
      n.writes.length = 0;
      await n.c.save(nurBericht);
      assert.equal(n.writes.length, erwartet, `${sektor} ${nurBericht}`);
    }
  }
  assert.match(lies('dashboard.js'), /erstelleNotizenController\(\{[^}]*getSector,/);
});

test('Fall 15: die Notizen-Seite führt bei Logo in die Dokumentation', () => {
  assert.match(lies('module/notizen-ansicht.js'), /if \(ctx\.zurDoku\)/);
  assert.match(lies('dashboard.js'), /zurDoku: getSector\(\) === 'logopaedie' \? oeffneDoku : null/);
});

// ── Kalender und Überblick ───────────────────────────────────────────────────
test('Fall 25: Filter im Überblick zeigt die Person, nicht den Praxisnamen', () => {
  const d = lies('dashboard.js');
  assert.match(d.slice(d.indexOf('function renderOvEmpChips'), d.indexOf('function renderOvEmpChips') + 600), /name: anzeigeName\(emp\)/);
});

test('Fall 26/27: Sammelknopf gesperrt, Offline-Band fängt keine Klicks (Bestand)', () => {
  assert.match(lies('module/abrechnung-auswahl.js'), /id="abSammelBtn" class="btn-primary" disabled/);
  assert.match(lies('module/realtime-status.js'), /pointer-events:none/);
});

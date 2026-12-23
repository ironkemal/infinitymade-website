/**
 * anamnese-ablauf-probe.mjs — Ablauf des Anamnese-Panels im echten Browser, ohne Login.
 *
 * Patientensuche → Datum/Übersicht → Bogen (Melih 29.11.2026). Prüft, was module/anamnese-verlauf.test.js
 * nicht sehen kann: Sichtbarkeit, Zustandswechsel, Kiosk-DOM, Zielgrößen, Überlauf.
 *
 * Aufbau: tools/redesign-harness.mjs liefert den lokalen Server,
 * tauscht `/vendor/supabase-js.js` gegen tools/browser-probe/redesign-fixture.js und bricht jede fremde Anfrage ab.
 * Die Fixture-Datei bleibt unverändert; hier wird zur Laufzeit (fixtureAnpassen) ergänzt:
 *   · Sektor physiotherapy (Physio-Formular aus dem festen Markup),
 *   · Tabelle `anamnese` mit erfundenen Zeilen (Spalten laut db/SCHEMA.sql),
 *   · Schreibprotokoll mit Nutzlast (die Fixture lehnt jedes Schreiben ohnehin ab: kein Insert erreicht eine Datenbank).
 * Alle Daten erfunden. Bilder gehen nach ANAM_SHOTS (nie ins Repo). Ende mit Exit-Code 1 bei jeder Abweichung.
 *
 * Start: node tools/browser-probe/anamnese-ablauf-probe.mjs   (optional REDESIGN_PORT=…)
 */
import { mkdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { starteServer, starteBrowser, oeffneDashboard, wechsle, fixtureLog, ruhe } from '../redesign-harness.mjs';

const BILDER = process.env.ANAM_SHOTS || join(tmpdir(), 'praxura-anam-shots');
await mkdir(BILDER, { recursive: true });

const OWNER = '10000000-0000-4000-8000-000000000001';
const PAT_A = '20000000-0000-4000-8000-000000000001';   // Erika Musterfrau: vier Fassungen
const PAT_B = '20000000-0000-4000-8000-000000000002';   // Hans Beispiel: keine Anamnese
const NOTIZ = 'INTERN-NOTIZ-V4';
const ALT = 'ALT-BESCHWERDE-V1';

const zeile = (version, tag, extra = {}, fachbereich = 'physio') => ({
  id: `a0000000-0000-4000-8000-00000000000${version}`, owner_id: OWNER, patient_id: PAT_A, aufnahmedatum: tag,
  created_at: `${tag}T09:00:00Z`, updated_at: `${tag}T09:00:00Z`, created_by: null, updated_by: null, business_id: null,
  fachbereich, felder: {}, form_version: 1, version, ist_aktuell: false, quelle: 'praxis', geprueft_am: null,
  geprueft_von: null, uebernommen_von: null, hauptbeschwerde: null, beschwerde_seit: null, beschwerde_verlauf: null,
  schmerz_skala: null, schmerz_art: null, vorerkrankungen: null, operationen: null, medikamente: null, allergien: null,
  beruf: null, sport: null, raucher: null, diagnose: null, arzt_name: null, arzt_nummer: null, rezept_sitzungen: null,
  hausbesuch: false, besondere_wuensche: null, notizen: null, ...extra,
});
const ANAMNESEN = [
  zeile(1, '2026-09-01', { hauptbeschwerde: ALT, schmerz_skala: 8, medikamente: 'Ibuprofen', allergien: 'Latex', geprueft_am: '2026-09-02T08:00:00Z' }),
  zeile(2, '2026-10-05', { hauptbeschwerde: 'Mittlere Beschwerde', schmerz_skala: 6, medikamente: 'Ibuprofen', allergien: 'Latex' }),
  zeile(3, '2026-10-05', { hauptbeschwerde: 'Zweite Fassung am selben Tag', schmerz_skala: 5, medikamente: 'Ibuprofen', allergien: 'Latex' }),
  zeile(4, '2026-10-15', {
    hauptbeschwerde: 'Aktuell Schulter', schmerz_skala: 4, schmerz_art: 'dumpf', medikamente: 'Ibuprofen 400', allergien: 'Latex',
    besondere_wuensche: 'Keine Behandlung am Hals', notizen: NOTIZ, ist_aktuell: true, geprueft_am: '2026-10-16T08:00:00Z',
  }),
];
const ALT_ANLIEGEN = 'ALT-ANLIEGEN-V1';
const PODO_ANAMNESEN = [
  zeile(1, '2026-09-01', { hauptbeschwerde: ALT_ANLIEGEN, geprueft_am: '2026-09-02T08:00:00Z',
    felder: { diabetes: 'nein', gerinnung: ['nein'], allergien: ['keine'], infektion: 'mrsa', anliegen: ALT_ANLIEGEN } }, 'podo'),
  zeile(2, '2026-10-15', { hauptbeschwerde: 'Hornhaut', medikamente: 'Gerinnungshemmung: DOAK', allergien: 'Latex', ist_aktuell: true, geprueft_am: '2026-10-16T08:00:00Z',
    felder: { diabetes: 'typ2', diabetes_seit: 2015, gerinnung: ['doak'], allergien: ['latex'], infektion: 'andere', neuropathie: 'ja', pavk: 'nein',
      ulkus: 'nein', amputation: 'nein', niere: 'nein', anliegen: 'Hornhaut', hba1c_wert: 7.2, hba1c_datum: '2026-10-01' } }, 'podo'),
];

/**
 * Tabelle `anamnese_beschwerden` (Migration 0138):
 *  'fehlt' — jede Anfrage antwortet PGRST205: so läuft eine ältere Praxis-Box. Die alten Szenarien (lauf, A–R) laufen so,
 *            mit unveränderten Erwartungen.
 *  'da'    — Tabelle vorhanden (Szenarien K und KK).
 */
let TABELLE_MODUS = 'fehlt';
const modusName = () => (TABELLE_MODUS === 'da' ? '+tabelle' : '');

/** Zur Laufzeit ergänzte Fixture. schreiben: Insert in `anamnese` gelingt und wird übernommen (Trigger nachgebildet). */
function fixtureBauen({ sektor = 'physiotherapy', schreiben = false, tabelle = TABELLE_MODUS, beZeilen = [], anamnese = null, einwilligungPdf } = {}) {
  return (text) => {
    let neu = text.replace("sector: 'podologie'", `sector: '${sektor}'`);
    const rows = anamnese || (sektor === 'podologie' ? PODO_ANAMNESEN : ANAMNESEN);
    neu = neu.replace('const voll = {', `const ANAM_SCHREIBEN = ${schreiben};
function anamEinfuegen(d) {   // Nachbildung von anamnese_versionieren: neue Zeile gültig, alte nicht mehr, Version hochgezählt
  const arr = tabellen.anamnese;
  const gleich = (r) => r.patient_id === d.patient_id && r.fachbereich === d.fachbereich;
  const version = Math.max(0, ...arr.filter(gleich).map((r) => r.version)) + 1;
  arr.forEach((r) => { if (gleich(r)) r.ist_aktuell = false; });
  const zeile = { geprueft_am: null, felder: {}, ...d, id: 'b0000000-0000-4000-8000-' + String(arr.length + 10).padStart(12, '0'), version, ist_aktuell: true,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString() };
  zeile.geprueft_am = zeile.quelle === 'praxis' ? zeile.created_at : null;
  arr.push(zeile);
  return zeile;
}
window.__anamFremd = (d) => anamEinfuegen(clone(d));   // „jemand anderes hat gespeichert"
const BE_MODUS = ${JSON.stringify(tabelle)};
const BE_FEHLT = { code: 'PGRST205', message: 'Could not find the table public.anamnese_beschwerden in the schema cache' };
// Ereignisprotokoll wie die Migration: id eindeutig (23505), lfd fortlaufend, Kiosk-Zeilen ungeprüft, Insert eines Arrays atomar.
function beEinfuegen(rowsNeu) {
  const arr = tabellen.anamnese_beschwerden;
  const ids = new Set(arr.map((r) => r.id));
  if (rowsNeu.some((n, i) => ids.has(n.id) || rowsNeu.findIndex((m) => m.id === n.id) !== i)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "anamnese_beschwerden_pkey"' } };
  const jetzt = new Date().toISOString();
  for (const n of rowsNeu) arr.push({ ersetzt: null, ...n, lfd: Math.max(0, ...arr.map((r) => r.lfd)) + 1, created_at: jetzt, created_by: n.owner_id,
    geprueft_am: n.quelle === 'kiosk' ? null : jetzt });
  return { data: null, error: null };
}
window.__be = () => clone(tabellen.anamnese_beschwerden);
window.__anamZeilen = () => clone(tabellen.anamnese);
const voll = {
  anamnese_beschwerden: ${JSON.stringify(beZeilen)},
  anamnese: ${JSON.stringify(rows)},`);
    neu = neu.replace('log.writes.push({ tabelle: this.tabelle, art: this.schreib[0] });',
      'log.writes.push({ tabelle: this.tabelle, art: this.schreib[0], daten: clone(this.schreib[1]) });');
    neu = neu.replace('log.reads.push(this.tabelle);',
      `log.reads.push(this.tabelle);
    if (this.tabelle === 'anamnese_beschwerden') {
      if (BE_MODUS === 'fehlt') return { data: null, error: BE_FEHLT };
      if (window.__beLesefehler) return { data: null, error: { code: 'XX000', message: 'Fixture: Lesefehler' } };
    }`);
    neu = neu.replace("return { data: null, error: { message: 'Redesign-Fixture: nur lesend', code: 'RS_READONLY' } };",
      `if (this.tabelle === 'anamnese_beschwerden') {
        if (BE_MODUS === 'fehlt') return { data: null, error: BE_FEHLT };
        if (this.schreib[0] === 'insert' && window.__beInsFehler > 0) { window.__beInsFehler--; return { data: null, error: { code: window.__beInsCode || 'XX000', message: 'Fixture: Insert abgelehnt' } }; }
        if (this.schreib[0] === 'update' && window.__beUpdFehler > 0) { window.__beUpdFehler--; return { data: null, error: { message: 'Fixture: Update fehlgeschlagen' } }; }
        if (this.schreib[0] === 'insert') {
          const r = beEinfuegen(clone(Array.isArray(this.schreib[1]) ? this.schreib[1] : [this.schreib[1]]));
          if (!r.error && window.__beVerloren > 0) { window.__beVerloren--; return { data: null, error: { message: 'TypeError: Failed to fetch' } }; }   // angekommen, Antwort verloren
          return r;
        }
        if (this.schreib[0] === 'update') {   // Filter werden wirklich angewendet (eq/is); .select('id') liefert die getroffenen Zeilen
          const treffer = tabellen.anamnese_beschwerden.filter((r) => this.filter.every((f) => f(r)));
          for (const r of treffer) Object.assign(r, clone(this.schreib[1]));
          return { data: treffer.map((r) => ({ id: r.id })), error: null };
        }
      }
      if (this.tabelle === 'anamnese' && this.schreib[0] === 'insert' && window.__anamInsFehler > 0) { window.__anamInsFehler--; return { data: null, error: { code: 'XX000', message: 'Fixture: Insert fehlgeschlagen' } }; }
      if (ANAM_SCHREIBEN && this.tabelle === 'anamnese' && this.schreib[0] === 'insert') return { data: clone(anamEinfuegen(clone(this.schreib[1]))), error: null };
      return { data: null, error: { message: 'Redesign-Fixture: nur lesend', code: 'RS_READONLY' } };`);
    neu = neu.replace('log.rpc.push(name);', "log.rpc.push(name);\n      if (name === 'get_my_permissions' && window.__rpcVerz) await new Promise((r) => setTimeout(r, window.__rpcVerz));");
    neu = neu.replace('const warten = bremsen ?',
      "const anamV = this.tabelle === 'anamnese' ? (this.schreib ? window.__anamInsVerz : window.__anamVerz) : (this.tabelle === 'anamnese_beschwerden' && this.schreib ? window.__beInsVerz : 0);\n    const warten = anamV ? new Promise((r) => setTimeout(r, anamV)) : bremsen ?");
    if (einwilligungPdf) {
      neu = neu.replace('const voll = {', `const voll = {
  praxis_formulare: [{ id: 'QA-EW', owner_id: '${OWNER}', titel: 'QA-Einwilligung', aktiv: true, ist_einwilligung: true,
    storage_path: 'synthetisch.pdf', signatur_felder: [{ seite: 1, x: 10, y: 10, w: 70, h: 20 }] }],`);
      neu = neu.replace('download: async () => { log.storage.push(b); return { data: null, error: { message: \'Fixture\' } }; },',
        `download: async (pfad) => { log.storage.push(b); return pfad === 'synthetisch.pdf'
          ? { data: new Blob([Uint8Array.from(atob('${einwilligungPdf}'), z => z.charCodeAt(0))]), error: null }
          : { data: null, error: { message: 'Fixture' } }; },`);
    }
    for (const m of [`sector: '${sektor}'`, 'anamnese: [', 'daten: clone(this.schreib[1])', 'ANAM_SCHREIBEN && this.tabelle', 'window.__anamVerz', 'window.__anamInsVerz', 'window.__anamFremd', 'window.__rpcVerz', 'window.__beInsVerz', 'window.__beInsFehler', 'window.__beInsCode', 'window.__beUpdFehler', 'window.__anamInsFehler', 'BE_MODUS', 'beEinfuegen(clone', 'anamnese_beschwerden: [']) {
      if (!neu.includes(m)) throw new Error(`Fixture-Anpassung nicht angewendet: ${m}`);
    }
    return neu;
  };
}
const fixtureAnpassen = fixtureBauen();

// ── Ergebnisbuch ────────────────────────────────────────────────────────────
const alleProtokolle = [];
const buch = { bestanden: 0, fehlgeschlagen: 0, fehler: [] };
let konfig = '';
const hinweise = new Set();
function pruefe(name, ok, detail = '') {
  if (ok) { buch.bestanden++; return; }
  buch.fehlgeschlagen++;
  buch.fehler.push(`[${konfig}] ${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`FEHLER [${konfig}] ${name}${detail ? ` — ${detail}` : ''}`);
}

// ── Hilfen ──────────────────────────────────────────────────────────────────
const sichtbar = (page, sel) => page.locator(sel).first().isVisible();
const ansicht = (page) => page.evaluate(() => document.getElementById('panel-anamnese').dataset.anamAnsicht);
const warteAnsicht = (page, soll) => page.waitForFunction((s) => document.getElementById('panel-anamnese').dataset.anamAnsicht === s, soll, { timeout: 10000 });
const bild = (page, nr, name) => page.screenshot({ path: `${BILDER}/${konfig}-${nr}-${name}.png`, animations: 'disabled' });

// Handy (≤ 768 px): Liste und Inhalt stehen nacheinander. In der Übersicht führt der Zurück-Knopf zur Liste; bei offenem
// Bogen bleibt sie auf dem Handy verdeckt. Dann schaltet die Probe nur die Klasse um (wie ein gedrehtes Tablet).
async function links(page) {
  const lage = await page.evaluate(() => (innerWidth <= 768 && document.getElementById('anamGeteilt').classList.contains('ga--auf') ? document.getElementById('panel-anamnese').dataset.anamAnsicht : ''));
  if (lage === 'uebersicht') await page.locator('#anamDetail [data-ga-zurueck]').click();
  else if (lage) await page.evaluate(() => document.getElementById('anamGeteilt').classList.remove('ga--auf'));
}
const rechts = (page) => page.evaluate(() => { if (innerWidth <= 768) document.getElementById('anamGeteilt').classList.add('ga--auf'); });
async function klickLinks(page, ziel) { await links(page); await ziel.click(); }

async function waehlePatientSuche(page, text, id) {
  await links(page);
  const feld = page.locator('#anamPatientSuche');
  await feld.click(); await feld.fill(text);
  const eintrag = page.locator(`.patient-search-list li[data-id="${id}"]`);
  await eintrag.waitFor({ state: 'visible', timeout: 8000 });
  await eintrag.click();
}
/** Live-Fehler 30.11.2026: die folgende Karte lag über der offenen Patientenliste. Prüft sie auf ganzer Höhe. */
async function listeUnverdeckt(page) {
  await links(page);
  await page.evaluate(() => document.activeElement?.blur());
  await page.locator('#anamPatientSuche').click();
  await page.locator('#panel-anamnese .patient-search-list').first().waitFor({ state: 'visible' });
  await page.waitForTimeout(150);
  const r = await page.evaluate(() => {
    const l = document.querySelector('#panel-anamnese .patient-search-list');
    const k = l.getBoundingClientRect(); const verdeckt = []; let n = 0;
    for (let y = k.top + 4; y < Math.min(k.bottom - 2, innerHeight - 1); y += 12) {
      n++; const oben = document.elementFromPoint(k.left + 40, y);
      if (!l.contains(oben)) verdeckt.push(`${Math.round(y)}: ${oben?.id || oben?.className || '-'}`);
    }
    return { n, verdeckt };
  });
  pruefe('2 · offene Patientenliste auf ganzer Höhe sichtbar', r.n >= 5 && !r.verdeckt.length, `${r.n} Punkte, ${r.verdeckt.slice(0, 3).join(' | ')}`);
  pruefe('2 · Inhalt höchstens 1240 px breit', await page.evaluate(() =>
    ['anamPatientSuche', 'anamDatumKarte', 'anamUebersicht'].every((id) => (document.getElementById(id)?.getBoundingClientRect().width || 0) <= 1241)));
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.activeElement?.blur());
  await rechts(page);
}
async function verwerfenFalls(page) {
  if (await sichtbar(page, '#confirmModal')) { await page.locator('#confirmModalOk').click(); await page.waitForTimeout(250); }
}
async function zurueck(page) {
  await page.locator('#anamZurueckBtn').click();
  await page.waitForTimeout(200);
  await verwerfenFalls(page);
  await warteAnsicht(page, 'uebersicht');
}
async function schreibenAnamnese(page) { return (await fixtureLog(page)).writes.filter((w) => w.tabelle === 'anamnese'); }

async function ueberlaufUndZiele(page, schritt) {
  await ueberlaufUndZieleSpalte(page, schritt);
  if (page.viewportSize().width > 768 || (await page.evaluate(() => !!document.getElementById('kioskOverlay') && !document.getElementById('kioskOverlay').hidden))) return;
  const um = () => page.evaluate(() => document.getElementById('anamGeteilt').classList.toggle('ga--auf'));
  await um(); await ueberlaufUndZieleSpalte(page, `${schritt}, andere Spalte`); await um();
}
async function ueberlaufUndZieleSpalte(page, schritt) {
  const r = await page.evaluate(() => {
    const breite = innerWidth;
    const sel = ['.anam-tag', '.anam-version', '#anamNeuBtn', '#anamNeuLeerBtn', '#anamKorrekturBtn', '#anamPrintBtn', '#anamZurueckBtn',
      '#anamSkalaLeer', '.anam-alle > summary', '#anamSaveBtn', '#anamAbgleichZeile'];
    // Eingabefelder nur als Hinweis (die Vorgabe nennt Schaltflächen; .form-input ist designweit 38–41 px hoch).
    const felder = ['#anamAufnahme', '#anamVergleichWahl', '#anamPatientSuche'];
    const zu_klein = []; const ueber = []; const felder_klein = [];
    for (const s of felder) {
      for (const el of document.querySelectorAll(s)) {
        const b = el.getBoundingClientRect();
        if (b.width && b.height && b.height < 43.9) felder_klein.push(`${s} ${Math.round(b.height)}px`);
        if (b.width && b.right > breite + 1) ueber.push(`${s} rechts ${Math.round(b.right)}`);
      }
    }
    for (const s of sel) {
      for (const el of document.querySelectorAll(s)) {
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height || getComputedStyle(el).visibility === 'hidden') continue;
        if (b.height < 43.9) zu_klein.push(`${s} ${Math.round(b.height * 10) / 10}px`);
        if (b.right > breite + 1) ueber.push(`${s} rechts ${Math.round(b.right)}`);
      }
    }
    return { zu_klein, ueber, felder_klein, doc: document.documentElement.scrollWidth > breite + 1, docBreite: document.documentElement.scrollWidth, breite };
  });
  pruefe(`8 · kein Überlauf (${schritt})`, !r.doc && !r.ueber.length, `${r.docBreite}>${r.breite} ${r.ueber.join('; ')}`);
  pruefe(`8 · Schaltflächen ≥ 44 px (${schritt})`, !r.zu_klein.length, r.zu_klein.join('; '));
  if (r.felder_klein.length) hinweise.add(`[${konfig}] Eingabefelder < 44 px: ${[...new Set(r.felder_klein)].join(', ')}`);
}

// ── Ablauf je Konfiguration ─────────────────────────────────────────────────
async function lauf(browser, basis, { breite, theme, design }) {
  konfig = `${breite}-${theme}-${design}`;
  const { kontext, page, protokoll } = await oeffneDashboard(browser, { basis, breite, hoehe: 1000, theme, design, fixtureAnpassen });
  page.setDefaultTimeout(12000);
  try {
    pruefe('Panel anamnese wechselt', await wechsle(page, 'anamnese'));
    await page.waitForSelector('#anamPatientSuche', { state: 'visible' });
    await ruhe(page, 600);

    // 1 · Nach dem Öffnen
    pruefe('1 · Suchfeld sichtbar', await sichtbar(page, '#anamPatientSuche'));
    pruefe('1 · Ansicht „leer"', (await ansicht(page)) === 'leer', await ansicht(page));
    pruefe('1 · kein sichtbares Häkchen im Panel', (await page.locator('#panel-anamnese input[type="checkbox"]:visible').count()) === 0);
    pruefe('1 · kein Speichern-Knopf', !(await sichtbar(page, '#anamSaveBtn')));
    pruefe('1 · Bogen verborgen', !(await sichtbar(page, '#anamBogen')));
    pruefe('1 · Datumskarte verborgen', !(await sichtbar(page, '#anamDatumKarte')));
    pruefe('1 · Hinweis „Wählen Sie zuerst einen Patienten"', await sichtbar(page, '#anamLeer'));
    pruefe('1 · Abschnittsliste ohne Bogen nicht sichtbar', !(await sichtbar(page, '#anamAbschnitte')));
    await ueberlaufUndZiele(page, 'leer');
    await bild(page, '01', 'leer');

    // 2 · Patient über das Suchfeld
    await waehlePatientSuche(page, 'Erika', PAT_A);
    await warteAnsicht(page, 'uebersicht');
    await page.locator('#anamStandHost .anam-kurz').waitFor({ state: 'visible' });
    pruefe('2 · Datumskarte sichtbar', await sichtbar(page, '#anamDatumKarte'));
    await listeUnverdeckt(page);
    pruefe('2 · Datumsknöpfe: drei Tage (zwei Fassungen am 05.10. zusammen)', (await page.locator('.anam-tag').count()) === 3, String(await page.locator('.anam-tag').count()));
    pruefe('2 · Tag mit zwei Fassungen ausgewiesen', (await page.locator('.anam-tag', { hasText: '05.10.2026' }).innerText()).includes('2 Fassungen'));
    pruefe('2 · gültiger Tag gekennzeichnet', (await page.locator('.anam-tag', { hasText: '15.10.2026' }).innerText()).includes('gültig'));
    pruefe('2 · Kurzübersicht sichtbar', await sichtbar(page, '#anamStandHost'));
    const kurz = await page.locator('#anamStandHost').innerText();
    pruefe('2 · Kurzübersicht zeigt Angaben der gültigen Fassung', kurz.includes('Aktuell Schulter') && kurz.includes('4/10'), kurz.slice(0, 120));
    pruefe('2 · kein Bogen', !(await sichtbar(page, '#anamBogen')) && !(await sichtbar(page, '#anamSaveBtn')));
    pruefe('2 · weiterhin kein sichtbares Häkchen', (await page.locator('#panel-anamnese input[type="checkbox"]:visible').count()) === 0);
    pruefe('2 · Korrektur und Drucken beim gültigen Stand sichtbar', (await sichtbar(page, '#anamKorrekturBtn')) && (await sichtbar(page, '#anamPrintBtn')));
    pruefe('2 · Suchfeld zeigt den gewählten Patienten', (await page.locator('#anamPatientSuche').inputValue()).includes('Musterfrau'));
    await ueberlaufUndZiele(page, 'Übersicht');
    await bild(page, '02', 'uebersicht');

    // 3 · Anderes Datum (frühere Fassung)
    await klickLinks(page, page.locator('.anam-tag', { hasText: '01.09.2026' }));
    await page.locator('#anamStandHost', { hasText: 'Frühere Fassung vom 01.09.2026' }).waitFor({ state: 'visible' });
    const frueh = await page.locator('#anamStandHost').innerText();
    pruefe('3 · frühere Fassung als „nur zur Ansicht" gekennzeichnet', frueh.includes('Nur zur Ansicht'));
    pruefe('3 · Korrektur ausgeblendet', !(await sichtbar(page, '#anamKorrekturBtn')));
    pruefe('3 · Drucken ausgeblendet', !(await sichtbar(page, '#anamPrintBtn')));
    pruefe('3 · Kopfbox „Als geprüft markieren" nicht für die frühere Fassung', !(await sichtbar(page, '#anamKopfBox')));
    pruefe('3 · kein Bogen', !(await sichtbar(page, '#anamBogen')));
    await page.locator('#anamAlle > summary').click();
    await page.waitForFunction(() => document.querySelector('#anamAlle > div')?.innerText.includes('Hauptbeschwerde'));
    pruefe('3 · „Alle Angaben" klappt auf und zeigt die alte Fassung', (await page.locator('#anamAlle > div').innerText()).includes(ALT));
    await bild(page, '03', 'fruehere-fassung');
    await page.selectOption('#anamVergleichWahl', { index: 1 });   // jüngste andere Fassung = Version 4 (gültig)
    await page.locator('#anamVergleichErgebnis .anam-diff').waitFor({ state: 'visible' });
    const diff = await page.evaluate(() => [...document.querySelectorAll('#anamVergleichErgebnis .anam-diff tbody tr')].map((tr) => ({
      label: tr.querySelector('th').textContent.trim(), a: tr.children[1].textContent.trim(), b: tr.children[2].textContent.trim() })));
    pruefe('3 · Vergleich nur mit Unterschieden', diff.length > 0 && diff.every((z) => z.a !== z.b), JSON.stringify(diff));
    pruefe('3 · gleiche Angaben (Allergien) fehlen im Vergleich', !diff.some((z) => z.label === 'Allergien'));
    pruefe('3 · Hauptbeschwerde steht im Vergleich', diff.some((z) => z.label === 'Hauptbeschwerde'));
    const diffText = await page.locator('#anamVergleichErgebnis').innerText();
    pruefe('3 · Vergleich ohne wertende Wörter', !/verbessert|verschlechtert|trend|risiko steigt/i.test(diffText));
    await ueberlaufUndZiele(page, 'frühere Fassung + Vergleich');
    await bild(page, '03', 'vergleich');
    await klickLinks(page, page.locator('.anam-tag', { hasText: '05.10.2026' }));
    await page.locator('.anam-version').first().waitFor({ state: 'attached' });
    pruefe('3 · Versionsknöpfe für den Tag mit zwei Fassungen', (await page.locator('.anam-version').count()) === 2);
    await klickLinks(page, page.locator('.anam-tag', { hasText: '15.10.2026' }));
    await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
    pruefe('3 · zurück zum gültigen Stand: Korrektur wieder da', await sichtbar(page, '#anamKorrekturBtn'));

    // Patient ohne Anamnese
    await waehlePatientSuche(page, 'Hans', PAT_B);
    await page.waitForFunction(() => document.querySelectorAll('.anam-tag').length === 0 && document.getElementById('panel-anamnese').dataset.anamAnsicht === 'uebersicht');
    pruefe('B · ohne Anamnese: Datumskarte, kein Bogen, keine Fassungsknöpfe', (await sichtbar(page, '#anamDatumKarte')) && !(await sichtbar(page, '#anamBogen')));
    pruefe('B · ohne Anamnese: keine Übersicht, „Leer beginnen" verborgen', !(await sichtbar(page, '#anamStandHost')) && !(await sichtbar(page, '#anamNeuLeerBtn')));
    pruefe('B · ohne Anamnese: „Neue Anamnese" da', await sichtbar(page, '#anamNeuBtn'));
    await bild(page, '03b', 'ohne-anamnese');
    await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
    pruefe('B · Bogen leer geöffnet', (await page.locator('#anamHauptbeschwerde').inputValue()) === '' && (await page.locator('#anamSkalaVal').innerText()).trim() === '–');
    await zurueck(page);
    await waehlePatientSuche(page, 'Erika', PAT_A);
    await page.locator('.anam-tag').first().waitFor({ state: 'attached' });
    await warteAnsicht(page, 'uebersicht');

    // 4 · Neue Anamnese
    await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
    await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
    pruefe('4 · Bogen sichtbar', await sichtbar(page, '#anamBogen'));
    pruefe('4 · Hauptbeschwerde leer', (await page.locator('#anamHauptbeschwerde').inputValue()) === '');
    pruefe('4 · Schmerzskala zeigt „–"', (await page.locator('#anamSkalaVal').innerText()).trim() === '–');
    pruefe('4 · Beschwerden-Häkchen alle leer', (await page.locator('#anamChkBeschwerden input:checked').count()) === 0);
    const stamm = await page.evaluate(() => ({
      med: document.getElementById('anamMedikamente').value + '|' + [...document.querySelectorAll('#anamChkMedikamente input:checked')].map((c) => c.value).join(','),
      all: document.getElementById('anamAllergien').value + '|' + [...document.querySelectorAll('#anamChkAllergien input:checked')].map((c) => c.value).join(','),
      wunsch: document.getElementById('anamWuensche').value, notiz: document.getElementById('anamNotizen').value }));
    pruefe('4 · Medikamente vorausgefüllt', stamm.med.includes('Ibuprofen 400'), stamm.med);
    pruefe('4 · Allergien vorausgefüllt', stamm.all.includes('Latex'), stamm.all);
    pruefe('4 · Besondere Wünsche vorausgefüllt', stamm.wunsch.includes('Keine Behandlung am Hals'), stamm.wunsch);
    pruefe('4 · interne Notizen vorausgefüllt', stamm.notiz === NOTIZ, stamm.notiz);
    pruefe('4 · Abgleich-Häkchen sichtbar und leer', (await sichtbar(page, '#anamAbgleichZeile')) && !(await page.locator('#anamAbgleich').isChecked()));
    await ueberlaufUndZiele(page, 'Bogen');
    await bild(page, '04', 'bogen-neu');
    await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
    pruefe('4 · Speichern ohne Abgleich: kein Insert', (await schreibenAnamnese(page)).length === 0);
    pruefe('4 · Bogen bleibt nach abgelehntem Speichern offen', await sichtbar(page, '#anamBogen'));
    await page.locator('#anamAbgleich').check();
    await page.locator('#anamAufnahme').fill('2026-10-20');
    await page.evaluate(() => { const f = document.getElementById('anamAufnahme'); f.value = '2026-10-20'; f.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(700);
    const ins = await schreibenAnamnese(page);
    pruefe('4 · Speichern mit Abgleich: genau ein Insert', ins.length === 1 && ins[0].art === 'insert', JSON.stringify(ins.map((x) => x.art)));
    pruefe('4 · Insert trägt gewähltes aufnahmedatum', ins[0]?.daten?.aufnahmedatum === '2026-10-20', String(ins[0]?.daten?.aufnahmedatum));
    pruefe('4 · Insert: schmerz_skala null', ins[0] && Object.hasOwn(ins[0].daten, 'schmerz_skala') && ins[0].daten.schmerz_skala === null, JSON.stringify(ins[0]?.daten?.schmerz_skala));
    pruefe('4 · Insert: Hauptbeschwerde leer, Medikamente übernommen', ins[0]?.daten?.hauptbeschwerde == null && String(ins[0]?.daten?.medikamente || '').includes('Ibuprofen 400'));
    pruefe('4 · Insert: Patient, Fachbereich, Quelle', ins[0]?.daten?.patient_id === PAT_A && ins[0]?.daten?.fachbereich === 'physio' && ins[0]?.daten?.quelle === 'praxis');
    await zurueck(page);

    // 5 · Datum außerhalb des erlaubten Bereichs
    for (const [datum, erwartet, was] of [['2026-10-10', /Frühestens 15\.10\.2026/, 'vor dem gültigen Stand'], ['2026-10-24', /Zukunft/, 'in der Zukunft']]) {
      await page.evaluate((v) => { const f = document.getElementById('anamAufnahme'); f.value = v; f.dispatchEvent(new Event('change', { bubbles: true })); }, datum);
      await page.locator('#anamNeuBtn').click(); await page.waitForTimeout(300);
      pruefe(`5 · ${was}: Bogen öffnet nicht`, !(await sichtbar(page, '#anamBogen')) && (await ansicht(page)) === 'uebersicht');
      const hinweis = await page.locator('#anamDatumHinweis').innerText();
      pruefe(`5 · ${was}: Hinweis erscheint`, erwartet.test(hinweis), hinweis);
      pruefe(`5 · ${was}: Hinweis als Fehler markiert`, await page.locator('#anamDatumHinweis').evaluate((e) => e.classList.contains('is-fehler')));
      await bild(page, '05', `datum-${datum}`);
    }
    await page.evaluate(() => { const f = document.getElementById('anamAufnahme'); f.value = '2026-10-23'; f.dispatchEvent(new Event('change', { bubbles: true })); });

    // 6 · Entwurf und Patientenwechsel
    await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
    await page.locator('#anamHauptbeschwerde').fill('Entwurf-Eingabe synthetisch');
    await waehlePatientSuche(page, 'Hans', PAT_B);
    await page.locator('#confirmModal').waitFor({ state: 'visible' });
    pruefe('6 · Rückfrage erscheint', (await page.locator('#confirmModalTitle').innerText()).includes('Eingaben verwerfen'));
    await bild(page, '06', 'rueckfrage');
    await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(400); await rechts(page);
    pruefe('6 · „Weiter bearbeiten": Patient bleibt', (await page.locator('#anamPatientSelect').inputValue()) === PAT_A && (await page.locator('#anamPatientSuche').inputValue()).includes('Musterfrau'));
    pruefe('6 · „Weiter bearbeiten": Eingabe bleibt', (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Entwurf-Eingabe synthetisch' && (await sichtbar(page, '#anamBogen')));
    pruefe('6 · Rückfrage geschlossen', !(await sichtbar(page, '#confirmModal')));
    await wechsle(page, 'overview'); await wechsle(page, 'anamnese');
    await page.waitForTimeout(500);
    pruefe('6 · nach Panelwechsel: Entwurf und Bogen bleiben', (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Entwurf-Eingabe synthetisch' && (await sichtbar(page, '#anamBogen')));
    pruefe('6 · nach Panelwechsel: Patient bleibt', (await page.locator('#anamPatientSelect').inputValue()) === PAT_A);
    await bild(page, '06', 'nach-panelwechsel');
    await ueberlaufUndZiele(page, 'Entwurf');
    await page.locator('#anamZurueckBtn').click();
    await page.locator('#confirmModal').waitFor({ state: 'visible' });
    pruefe('6 · „Zurück zur Übersicht" mit Entwurf fragt nach', (await page.locator('#confirmModalTitle').innerText()).includes('Eingaben verwerfen'));
    await page.locator('#confirmModalOk').click(); await warteAnsicht(page, 'uebersicht');
    pruefe('6 · nach Verwerfen: Bogen weg, Eingabe weg', !(await sichtbar(page, '#anamBogen')) && (await page.locator('#anamHauptbeschwerde').inputValue()) === '');

    // 7 · Kiosk (simuliert: Panel in den Kiosk-Container, Overlay sichtbar, Ereignis)
    const kioskEin = () => page.evaluate(() => {
      document.getElementById('kioskFormContent').appendChild(document.getElementById('panel-anamnese'));
      document.getElementById('kioskOverlay').hidden = false;
      document.dispatchEvent(new CustomEvent('praxura:kiosk', { detail: { aktiv: true, modus: 'anamnese' } }));
    });
    const kioskAus = () => page.evaluate(() => {
      document.getElementById('mainArea').appendChild(document.getElementById('panel-anamnese'));
      document.getElementById('kioskOverlay').hidden = true;
      document.dispatchEvent(new CustomEvent('praxura:kiosk', { detail: { aktiv: false } }));
    });
    const leck = () => page.evaluate(({ NOTIZ, ALT }) => {
      const p = document.getElementById('panel-anamnese');
      const werte = [...p.querySelectorAll('input,textarea,select')].map((e) => `${e.value}|${e.getAttribute('value') || ''}`);
      const alles = [p.textContent, p.innerHTML, ...werte].join('\n');
      const marker = [NOTIZ, ALT, 'Letzter Stand', 'Alle Angaben', 'Frühere Fassung', 'Mit anderem Datum', 'Aufnahme am', 'anam-tag', 'anam-vergleich', 'anam-herkunft'];
      return {
        gefunden: marker.filter((m) => alles.includes(m)),
        hosts: ['anamVerlaufHost', 'anamStandHost', 'anamKopfBox'].filter((id) => document.getElementById(id).innerHTML.trim() !== ''),
        notizWert: document.getElementById('anamNotizen').value,
        notizSichtbar: !!document.getElementById('anamNotizen').offsetParent,
        imKiosk: document.getElementById('kioskFormContent').contains(p),
      };
    }, { NOTIZ, ALT });
    await kioskEin(); await warteAnsicht(page, 'formular');
    await page.waitForTimeout(400);
    pruefe('7 · Kiosk: Bogen offen', (await sichtbar(page, '#anamBogen')) && (await sichtbar(page, '#anamSaveBtn')));
    const k = await leck();
    pruefe('7 · Kiosk: Panel liegt im Overlay-Container', k.imKiosk);
    pruefe('7 · Kiosk: Verlauf, Übersicht und Notizen nicht im DOM', !k.gefunden.length, k.gefunden.join(', '));
    pruefe('7 · Kiosk: Verlauf-/Übersichts-/Kopf-Container leer', !k.hosts.length, k.hosts.join(', '));
    pruefe('7 · Kiosk: Notizfeld leer und verborgen', k.notizWert === '' && !k.notizSichtbar);
    pruefe('7 · Kiosk: Datumskarte und Abgleich-Zeile verborgen', !(await sichtbar(page, '#anamDatumKarte')) && !(await sichtbar(page, '#anamAbgleichZeile')));
    pruefe('7 · Kiosk: Bogenkopf („Zurück") verborgen', !(await sichtbar(page, '#anamBogenKopf')));
    await bild(page, '07', 'kiosk');
    await kioskAus();
    await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
    pruefe('7 · Kiosk beendet: Übersicht und Datumsleiste wieder da', (await page.locator('.anam-tag').count()) === 3 && (await sichtbar(page, '#anamUebersicht')));
    await page.locator('#anamAlle > summary').click();
    await page.waitForFunction(() => document.querySelector('#anamAlle > div')?.innerText.length > 5);
    pruefe('7 · Kiosk beendet: interne Notiz wieder da (Alle Angaben)', (await page.locator('#anamAlle > div').innerText()).includes(NOTIZ));
    await bild(page, '07', 'nach-kiosk');
    // Mit Eingabe im Kiosk: der Bogen bleibt stehen und das Notizfeld bekommt seinen Inhalt zurück.
    await kioskEin(); await warteAnsicht(page, 'formular'); await page.waitForTimeout(300);
    await page.locator('#anamHauptbeschwerde').fill('Kiosk-Eingabe synthetisch');
    await kioskAus(); await page.waitForTimeout(500);
    pruefe('7 · Kiosk mit Eingabe beendet: Bogen bleibt, Eingabe bleibt', (await sichtbar(page, '#anamBogen')) && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Kiosk-Eingabe synthetisch');
    pruefe('7 · Kiosk mit Eingabe beendet: Notizen wieder im Feld', (await page.locator('#anamNotizen').inputValue()) === NOTIZ && (await sichtbar(page, '#anamNotizen')));
    await ueberlaufUndZiele(page, 'nach Kiosk');

    // 8 · Fehler
    pruefe('8 · keine Seitenfehler', !protokoll.seitenfehler.length, protokoll.seitenfehler.join(' | '));
    pruefe('8 · keine fremden Anfragen', !protokoll.fremd.length, protokoll.fremd.join(', '));
    const fremdSchreiben = (await fixtureLog(page)).writes.filter((w) => w.tabelle !== 'anamnese');
    pruefe('8 · nur Schreibversuche auf `anamnese`', !fremdSchreiben.length, JSON.stringify(fremdSchreiben));
    if (protokoll.konsole.length) console.log(`Hinweis [${konfig}] Konsolenfehler (${protokoll.konsole.length}): ${[...new Set(protokoll.konsole)].slice(0, 4).join(' | ')}`);
  } catch (e) {
    pruefe('Ablauf ohne Ausnahme', false, String(e.message || e).split('\n').slice(0, 4).join(' '));
    await bild(page, '99', 'abbruch').catch(() => {});
  } finally { alleProtokolle.push([konfig, protokoll]); await kontext.close(); }
}

// ── Erweiterung: echter Kiosk, Podologie, erfolgreiches Speichern ───────────
const PIN = '1234';   // erfunden; nur die lokale Route kennt sie

async function frisch(browser, basis, cfg, name, opt = {}) {
  konfig = `${cfg.breite}-${cfg.theme}-${cfg.design}-${name}${modusName()}`;
  const o = await oeffneDashboard(browser, { basis, breite: cfg.breite, hoehe: 1000, theme: cfg.theme, design: cfg.design, rolle: opt.rolle, fixtureAnpassen: fixtureBauen(opt) });
  o.page.setDefaultTimeout(12000);
  o.pin = [];
  await o.page.route('**/api/kiosk/**', async (route) => {
    const req = route.request(); const pfad = new URL(req.url()).pathname;
    o.pin.push(`${req.method()} ${pfad}`);
    if (pfad.endsWith('/kiosk/pin/status')) return route.fulfill({ json: { pinSet: true, lockedUntil: null } });
    if (pfad.endsWith('/kiosk/pin/verify')) {
      const ok = JSON.parse(req.postData() || '{}').pin === PIN;
      return ok ? route.fulfill({ json: { ok: true } }) : route.fulfill({ status: 401, json: { ok: false, remainingAttempts: 2 } });
    }
    return route.fulfill({ json: { ok: true } });   // audit
  });
  pruefe('Panel anamnese wechselt', await wechsle(o.page, 'anamnese'));
  await o.page.waitForSelector('#anamPatientSuche', { state: 'visible' });
  return o;
}
async function ende(o) { o.protokoll.pin401 = !!o.page.__pin401; alleProtokolle.push([konfig, o.protokoll]); await o.kontext.close(); }

async function leckSeite(page, marker) {
  return page.evaluate((marker) => {
    const p = document.getElementById('panel-anamnese');
    const werte = [...p.querySelectorAll('input,textarea,select')].map((e) => `${e.value}|${e.getAttribute('value') || ''}`);
    const alles = [p.textContent, p.innerHTML, ...werte].join('\n');
    return {
      gefunden: marker.filter((m) => alles.includes(m)),
      hosts: ['anamVerlaufHost', 'anamStandHost', 'anamKopfBox'].filter((id) => document.getElementById(id).innerHTML.trim() !== ''),
      imKiosk: document.getElementById('kioskFormContent').contains(p),
    };
  }, marker);
}
const UI_MARKER = ['Letzter Stand', 'Alle Angaben', 'Frühere Fassung', 'Mit anderem Datum', 'Aufnahme am', 'anam-tag', 'anam-vergleich', 'anam-herkunft'];

async function kioskStart(page, modus = 'anamnese') {
  await page.locator(modus === 'einwilligung' ? '#kioskEinwilligungBtn' : '#kioskStartBtn').click();
  await page.locator('#kioskOverlay').waitFor({ state: 'visible' });
}
async function pinEnde(page, { falsch = false } = {}) {
  if (!(await sichtbar(page, '#kioskPinModal'))) {
    await page.locator('#kioskExitBtn').click({ timeout: 3000 }).catch(() => page.evaluate(() => document.getElementById('kioskExitBtn').click()));
  }
  await page.locator('#kioskPinModal').waitFor({ state: 'visible' });
  if (falsch) {
    page.__pin401 = true;
    for (const [i, z] of [...'0000'].entries()) await page.locator(`#kioskPin${i + 1}`).fill(z);
    await page.waitForTimeout(500);
    pruefe('PIN falsch: Kiosk bleibt zu', await sichtbar(page, '#kioskOverlay'));
    pruefe('PIN falsch: Fehlermeldung', (await page.locator('#kioskPinError').innerText()).trim().length > 0);
  }
  for (const [i, z] of [...PIN].entries()) await page.locator(`#kioskPin${i + 1}`).fill(z);
  await page.locator('#kioskOverlay').waitFor({ state: 'hidden' });
}
async function suchfeldBenutzbar(page, name, was) {
  await links(page);
  const feld = page.locator('#anamPatientSuche');
  const klick = await feld.click({ trial: true, timeout: 3000 }).then(() => true, () => false);
  const verdeckt = klick ? '' : await feld.evaluate((el) => {
    const b = el.getBoundingClientRect(); const t = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    const kette = []; for (let n = t; n && kette.length < 5; n = n.parentElement) kette.push(`${n.tagName}#${n.id}.${String(n.className).slice(0, 30)}`);
    const fest = [...document.body.children].filter((c) => { const cs = getComputedStyle(c); return cs.display !== 'none' && cs.position === 'fixed'; })
      .map((c) => `${c.tagName}#${c.id}.${String(c.className).slice(0, 20)} z=${getComputedStyle(c).zIndex}`);
    return `${el.disabled ? 'disabled ' : ''}${el.closest('[inert]') ? 'inert ' : ''}verdeckt von ${kette.join(' < ')}; feste Ebenen: ${fest.join(' | ')}; Liste offen: ${!!document.querySelector('.patient-search-list:not([hidden])')}`; });
  pruefe(`${was}: Suchfeld sichtbar, aktiv und anklickbar`, (await feld.isVisible()) && (await feld.isEnabled()) && klick, verdeckt);
  pruefe(`${was}: Suchfeld zeigt den richtigen Namen`, (await feld.inputValue()).includes(name), await feld.inputValue());
  pruefe(`${was}: „Verordnung erfassen" wieder da`, await sichtbar(page, '#anamRezeptBtn'));
  await rechts(page);
}
const NICHT_IM_KIOSK = ['#anamPatientSuche', '#anamDatumKarte', '#anamVerlaufHost', '#anamUebersicht', '#anamKopfBox', '#anamRezeptBtn', '#anamRxContext', '#anamGeteilt .ga-oben h2'];

async function szenarioA(browser, basis, cfg) {
  // A1 · ohne Patient
  let o = await frisch(browser, basis, cfg, 'A1');
  await o.page.locator('#kioskStartBtn').click();
  await o.page.getByText('Bitte zuerst einen Patienten auswählen').first().waitFor({ state: 'visible' });
  pruefe('A1 · ohne Patient: Hinweis erscheint', true);
  pruefe('A1 · ohne Patient: Kiosk startet nicht', !(await sichtbar(o.page, '#kioskOverlay')));
  pruefe('A1 · ohne Patient: keine PIN-Anfrage', o.pin.length === 0, o.pin.join(', '));
  await o.page.locator('#kioskEinwilligungBtn').click(); await o.page.waitForTimeout(400);
  pruefe('A1 · „Nur Einwilligung" ohne Patient startet ebenfalls nicht', !(await sichtbar(o.page, '#kioskOverlay')));
  pruefe('A1 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // A2 + A3 · Patient aus der Übersicht, PIN-Ausstieg
  o = await frisch(browser, basis, cfg, 'A2');
  const page = o.page;
  await waehlePatientSuche(page, 'Erika', PAT_A); await warteAnsicht(page, 'uebersicht');
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await kioskStart(page);
  await page.locator('#anamBogen').waitFor({ state: 'visible' });
  pruefe('A2 · echter Kiosk: Bogen offen und Speichern da', (await sichtbar(page, '#anamBogen')) && (await sichtbar(page, '#anamSaveBtn')));
  pruefe('A2 · PIN-Status wurde lokal beantwortet', o.pin.some((x) => x.endsWith('/kiosk/pin/status')), o.pin.join(', '));
  for (const sel of NICHT_IM_KIOSK) pruefe(`A2 · im Kiosk nicht sichtbar: ${sel}`, !(await sichtbar(page, sel)));
  pruefe('A2 · keine Datumsknöpfe im Kiosk', (await page.locator('.anam-tag, .anam-version').count()) === 0);
  const k = await leckSeite(page, [NOTIZ, ALT, ...UI_MARKER]);
  pruefe('A2 · Panel liegt im Kiosk-Container', k.imKiosk);
  pruefe('A2 · Notiz, frühere Fassung und Übersicht weder im DOM noch als Feldwert', !k.gefunden.length, k.gefunden.join(', '));
  pruefe('A2 · Verlauf-/Übersicht-/Kopf-Container leer', !k.hosts.length, k.hosts.join(', '));
  pruefe('A2 · Notizfeld leer', (await page.locator('#anamNotizen').inputValue()) === '');
  await ueberlaufUndZiele(page, 'echter Kiosk');
  await bild(page, 'A2', 'kiosk-echt');
  await pinEnde(page, { falsch: true });
  pruefe('A2 · PIN-Prüfung lief über die lokale Route', o.pin.filter((x) => x.endsWith('/kiosk/pin/verify')).length >= 2, o.pin.join(', '));
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  pruefe('A3 · nach PIN: Übersicht, Datumsleiste und Datumskarte wieder da', (await page.locator('.anam-tag').count()) === 3 && (await sichtbar(page, '#anamUebersicht')) && (await sichtbar(page, '#anamDatumKarte')));
  await links(page);
  pruefe('A3 · nach PIN: Kopfzeile des Panels wieder sichtbar', await sichtbar(page, '#anamGeteilt .ga-oben h2'));
  await rechts(page);
  pruefe('A3 · nach PIN: Panel wieder im Hauptbereich', await page.evaluate(() => document.getElementById('mainArea').contains(document.getElementById('panel-anamnese'))));
  pruefe('A3 · nach PIN: Verordnungskarte wieder sichtbar', await sichtbar(page, '#anamRxContext'));
  await suchfeldBenutzbar(page, 'Musterfrau', 'A3');
  await bild(page, 'A3', 'nach-pin');
  // A3b · Entwurf im Kiosk, PIN-Ausstieg
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk-Eingabe synthetisch');
  await pinEnde(page); await page.waitForTimeout(500);
  pruefe('A3b · Entwurf bleibt stehen', (await sichtbar(page, '#anamBogen')) && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Kiosk-Eingabe synthetisch');
  pruefe('A3b · Abgleich-Häkchen ist sichtbar', await sichtbar(page, '#anamAbgleichZeile'));
  pruefe('A3b · Notizen wieder im Feld', (await page.locator('#anamNotizen').inputValue()) === NOTIZ);
  await suchfeldBenutzbar(page, 'Musterfrau', 'A3b');
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('A3b · Speichern ohne Abgleich: kein Insert', (await schreibenAnamnese(page)).length === 0);
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(600);
  const ins = await schreibenAnamnese(page);
  pruefe('A3b · mit Abgleich: genau ein Insert mit der Eingabe', ins.length === 1 && ins[0].daten?.hauptbeschwerde === 'Kiosk-Eingabe synthetisch' && ins[0].daten?.quelle === 'praxis', JSON.stringify(ins.map((x) => x.daten?.quelle)));
  pruefe('A · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // A4 · „Nur Einwilligung" mit Patient
  const einwilligungPdf = (await readFile(new URL('./fixtures/m3/text-pdf-ohne-barcode.pdf', import.meta.url))).toString('base64');
  o = await frisch(browser, basis, cfg, 'A4', { einwilligungPdf });
  const p4 = o.page;
  await waehlePatientSuche(p4, 'Erika', PAT_A); await warteAnsicht(p4, 'uebersicht');
  await p4.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await kioskStart(p4, 'einwilligung');
  await p4.locator('#einwilligungOverlay').waitFor({ state: 'visible' });
  const k4 = await leckSeite(p4, [NOTIZ, ALT, ...UI_MARKER]);
  pruefe('A4 · Nur Einwilligung: keine Anamnese-Übersicht im DOM', !k4.gefunden.length && !k4.hosts.length, `${k4.gefunden.join(', ')} ${k4.hosts.join(',')}`);
  pruefe('A4 · Nur Einwilligung: Datumsleiste leer', (await p4.locator('.anam-tag').count()) === 0);
  await bild(p4, 'A4', 'nur-einwilligung');
  await p4.locator('#ewAbbrechen').click();
  await p4.locator('#confirmModalCancel').click();
  pruefe('A4 · zurück aus der Abbruchfrage: Einwilligung bleibt offen', await sichtbar(p4, '#einwilligungOverlay'));
  await p4.locator('#ewCanvas').click({ position: { x: 10, y: 10 } });
  pruefe('A4 · synthetischer Strich ist vor PIN im Entwurf', !(await sichtbar(p4, '#ewHinweis')));
  await p4.locator('#kioskExitBtn').click({ timeout: 3000 });
  pruefe('A4 · PIN-Dialog sperrt die Einwilligung für Tastatureingaben',
    await p4.locator('#kioskOverlay').evaluate(el => el.inert));
  await p4.locator('#kioskPinCancelBtn').click();
  pruefe('A4 · PIN-Abbruch: Einwilligung und Fokus am Kiosk-Ausstieg bleiben', await sichtbar(p4, '#einwilligungOverlay')
    && await p4.locator('#kioskExitBtn').evaluate(el => el === document.activeElement));
  await p4.locator('#kioskExitBtn').click({ timeout: 3000 });
  await pinEnde(p4, { falsch: true });
  pruefe('A4 · nach PIN: Einwilligung geschlossen und Entwurf entfernt', !(await sichtbar(p4, '#einwilligungOverlay'))
    && (await p4.locator('#ewCanvas').count()) === 0);
  pruefe('A4 · nach PIN: Fokus kehrt zur gestarteten Aktion zurück', await p4.locator('#kioskEinwilligungBtn').evaluate(el => el === document.activeElement));
  pruefe('A4 · PIN-Ausstieg schreibt keine Einwilligung und öffnet kein Folgeformular',
    !(await fixtureLog(p4)).writes.some(w => w.tabelle === 'patient_consents')
    && (await p4.locator('.formular-auswahl-overlay').count()) === 0);
  await p4.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  pruefe('A4 · nach PIN: Übersicht wieder da', (await p4.locator('.anam-tag').count()) === 3 && (await sichtbar(p4, '#anamUebersicht')));
  await suchfeldBenutzbar(p4, 'Musterfrau', 'A4');

  await kioskStart(p4, 'einwilligung');
  await p4.locator('#ewHinweis').waitFor({ state: 'visible' });
  await p4.locator('#ewAbbrechen').click();
  await p4.locator('#confirmModalOk').click();
  await p4.locator('.formular-kachel', { hasText: 'QA-Einwilligung' }).click();
  await p4.locator('.fu-signatur-kasten').click();
  await p4.locator('#padCanvas').click({ position: { x: 10, y: 10 } });
  pruefe('A4 · PIN-Ausstieg ist auch am kundeneigenen Signaturpad anklickbar',
    await p4.locator('#kioskExitBtn').click({ trial: true, timeout: 3000 }).then(() => true, () => false));
  await p4.locator('#padUebernehmenBtn').click();

  const signierPfad = '**/api/dokument/formular-signieren';
  let signaturAntwort;
  const signaturWartet = new Promise(resolve => { signaturAntwort = resolve; });
  await p4.route(signierPfad, async route => {
    await signaturWartet;
    await route.fulfill({ json: { ok: true } });
  });
  const anfrage = p4.waitForRequest(signierPfad);
  const antwort = p4.waitForResponse(signierPfad);
  await p4.locator('#fuAbschliessenBtn').click();
  await anfrage;
  try {
    await p4.locator('#kioskExitBtn').click({ timeout: 3000 });
    await pinEnde(p4);
    pruefe('A4 · PIN schließt Folgeauswahl und Signaturdialog bei laufender Signatur-Anfrage',
      (await p4.locator('.formular-auswahl-overlay, .formular-unterschrift-overlay, .formular-pad-overlay').count()) === 0);
  } finally {
    signaturAntwort();
  }
  await (await antwort).finished();
  await p4.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await p4.waitForFunction(() => document.getElementById('kioskFormContent').childElementCount === 0);
  pruefe('A4 · verspätete Signaturantwort öffnet kein Folgeformular und meldet nichts im Praxisbereich',
    (await p4.locator('.formular-auswahl-overlay, .formular-unterschrift-overlay').count()) === 0
    && (await p4.getByText('Unterschriebenes Formular in der Akte abgelegt.', { exact: true }).count()) === 0);

  const kiPfad = /\/api\/ai\/_(?:config|healthstate)$/;
  let kiAntwort;
  const kiWartet = new Promise(resolve => { kiAntwort = resolve; });
  await p4.route(kiPfad, async route => {
    await kiWartet;
    await route.fulfill({ json: { success: true, ok: true, mode: 'aus', active: false } });
  });
  const kiAnfrage = p4.waitForRequest(kiPfad);
  const kiAuskunft = p4.waitForResponse(kiPfad);
  await kioskStart(p4, 'einwilligung');
  await kiAnfrage;
  try {
    await p4.locator('#kioskExitBtn').click({ timeout: 3000 });
    await pinEnde(p4);
  } finally {
    kiAntwort();
  }
  await (await kiAuskunft).finished();
  await p4.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  pruefe('A4 · verspätete Initialisierung öffnet keine Einwilligung nach PIN-Ausstieg',
    !(await sichtbar(p4, '#einwilligungOverlay')) && (await p4.locator('#ewCanvas').count()) === 0);
  pruefe('A4 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // A5 · Kiosk starten, während der Patient noch lädt
  o = await frisch(browser, basis, cfg, 'A5');
  const p5 = o.page;
  await waehlePatientSuche(p5, 'Hans', PAT_B); await warteAnsicht(p5, 'uebersicht');
  await p5.evaluate(() => { window.__anamVerz = 2500; });
  await waehlePatientSuche(p5, 'Erika', PAT_A);
  await p5.waitForFunction((id) => document.getElementById('anamPatientSelect').value === id, PAT_A);
  // Neues Sollverhalten (Koordinator): Kiosk startet nicht, solange der Patient lädt; stattdessen ein Hinweis.
  await p5.locator('#kioskStartBtn').click(); await p5.waitForTimeout(600);
  pruefe('A5 · während des Ladens: Kiosk startet nicht', !(await sichtbar(p5, '#kioskOverlay')));
  pruefe('A5 · während des Ladens: Panel bleibt im Hauptbereich', await p5.evaluate(() => document.getElementById('mainArea').contains(document.getElementById('panel-anamnese'))));
  pruefe('A5 · während des Ladens: ein Hinweis erscheint', (await p5.locator('.toast, #toast, [class*="toast"]').filter({ hasText: /.+/ }).count()) > 0);
  await p5.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible', timeout: 9000 });
  await p5.evaluate(() => { window.__anamVerz = 0; });
  pruefe('A5 · nach dem Laden: Übersicht des richtigen Patienten', (await p5.locator('#anamPatientSelect').inputValue()) === PAT_A && (await p5.locator('#anamStandHost').innerText()).includes('Aktuell Schulter'));
  await bild(p5, 'A5', 'kiosk-laden');
  pruefe('A5 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);
}

async function szenarioB(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'B', { sektor: 'podologie' });
  const page = o.page;
  await waehlePatientSuche(page, 'Erika', PAT_A); await warteAnsicht(page, 'uebersicht');
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  const stand = await page.locator('#anamStandHost').innerText();
  for (const t of ['Gerinnungshemmung', 'Allergien', 'Fuß-Risiko', 'Hygiene-Hinweis vorhanden']) pruefe(`B · Übersicht zeigt „${t}"`, stand.includes(t), stand.replace(/\n/g, ' ').slice(0, 200));
  pruefe('B · Übersicht ohne MRSA/multiresistent', !/MRSA|multiresistent/i.test(stand));
  pruefe('B · Gerinnung nennt das Präparat', /DOAK/.test(stand));
  await page.selectOption('#anamVergleichWahl', { index: 1 });
  await page.locator('#anamVergleichErgebnis .anam-diff').waitFor({ state: 'visible' });
  const sicht = await page.locator('#anamUebersicht').innerText();
  const vgl = await page.locator('#anamVergleichErgebnis').innerText();
  pruefe('B · Übersicht und Vergleich (sichtbarer Text) ohne MRSA/multiresistent', !/MRSA|multiresistent/i.test(sicht + vgl));
  pruefe('B · Vergleich zeigt mrsa → andere als neutrale Änderung', /Hygiene/.test(vgl) && /Angabe geändert/.test(vgl), vgl.replace(/\n/g, ' ').slice(0, 200));
  pruefe('B · Vergleich beginnt mit Gerinnung', (await page.locator('#anamVergleichErgebnis tbody tr').first().locator('th').innerText()).includes('Gerinnung'));
  await bild(page, 'B1', 'podo-uebersicht');
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamDynForm [data-anf-feld="anliegen"]').waitFor({ state: 'attached' });
  const vor = await page.evaluate(() => ({
    anliegen: [...document.querySelectorAll('#anamDynForm [data-anf-feld="anliegen"] input, #anamDynForm [data-anf-feld="anliegen"] textarea')].map((e) => e.value).join(''),
    gerinnung: [...document.querySelectorAll('input[name="anf_gerinnung"]:checked')].map((e) => e.value),
    allergien: [...document.querySelectorAll('input[name="anf_allergien"]:checked')].map((e) => e.value),
    infektion: [...document.querySelectorAll('input[name="anf_infektion"]:checked')].map((e) => e.value),
    diabetes: [...document.querySelectorAll('input[name="anf_diabetes"]:checked')].map((e) => e.value),
  }));
  pruefe('B · neue Anamnese: anliegen leer', vor.anliegen === '', vor.anliegen);
  pruefe('B · neue Anamnese: Gerinnung, Allergien, Diabetes vorausgefüllt', vor.gerinnung.includes('doak') && vor.allergien.includes('latex') && vor.diabetes.includes('typ2'), JSON.stringify(vor));
  pruefe('B · neue Anamnese: Infektion vorausgefüllt (Praxis-Bogen)', vor.infektion.join() === 'andere', JSON.stringify(vor.infektion));
  await bild(page, 'B2', 'podo-neu');
  await page.locator('#anamDynForm [data-anf-feld="anliegen"] input, #anamDynForm [data-anf-feld="anliegen"] textarea').first().fill('Entwurf Anliegen');
  await page.locator('input[name="anf_infektion"][value="nein"]').check();
  await page.locator('#kioskStartBtn').click();
  pruefe('B · geänderte Infektion im Entwurf: Hinweis „Interne Angaben"', await warteToast(page, /Interne Angaben/));
  pruefe('B · geänderte Infektion im Entwurf: Kiosk startet nicht', !(await sichtbar(page, '#kioskOverlay')));
  await page.locator('input[name="anf_infektion"][value="andere"]').check();
  await kioskStart(page); await page.locator('#anamDynForm').waitFor({ state: 'visible' });
  pruefe('B · Kiosk: Infektion nicht im DOM', (await page.locator('input[name="anf_infektion"]').count()) === 0);
  const kb = await leckSeite(page, [ALT_ANLIEGEN, ...UI_MARKER, 'multiresistent', 'MRSA']);
  pruefe('B · Kiosk: frühere Fassung, Übersicht und Erreger nicht im DOM', !kb.gefunden.length && !kb.hosts.length, kb.gefunden.join(', '));
  pruefe('B · Kiosk: Entwurf bleibt erhalten', (await page.locator('#anamDynForm [data-anf-feld="anliegen"] input, #anamDynForm [data-anf-feld="anliegen"] textarea').first().inputValue()) === 'Entwurf Anliegen');
  await bild(page, 'B3', 'podo-kiosk');
  await pinEnde(page); await page.waitForTimeout(500);
  const nach = await page.evaluate(() => ({ infektion: [...document.querySelectorAll('input[name="anf_infektion"]:checked')].map((e) => e.value),
    anliegen: document.querySelector('#anamDynForm [data-anf-feld="anliegen"] input, #anamDynForm [data-anf-feld="anliegen"] textarea')?.value }));
  pruefe('B · nach PIN: Infektion bleibt erhalten', nach.infektion.join() === 'andere', JSON.stringify(nach.infektion));
  pruefe('B · nach PIN: Entwurf bleibt', nach.anliegen === 'Entwurf Anliegen' && (await sichtbar(page, '#anamBogen')));
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(700);
  const ins = await schreibenAnamnese(page);
  pruefe('B · Insert trägt infektion „andere"', ins.length === 1 && ins[0].daten?.felder?.infektion === 'andere' && ins[0].daten?.fachbereich === 'podo', JSON.stringify(ins[0]?.daten?.felder?.infektion));
  pruefe('B · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);
}

async function szenarioC(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'C', { schreiben: true });
  const page = o.page;
  const tag = (t) => page.locator('.anam-tag', { hasText: t });
  const neuSpeichern = async (datum, text) => {
    await page.evaluate((v) => { const f = document.getElementById('anamAufnahme'); f.value = v; f.dispatchEvent(new Event('change', { bubbles: true })); }, datum);
    await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
    await page.locator('#anamHauptbeschwerde').fill(text);
    await page.locator('#anamAbgleich').check();
    await page.locator('#anamSaveBtn').click();
    await warteAnsicht(page, 'uebersicht');
  };
  await waehlePatientSuche(page, 'Erika', PAT_A); await warteAnsicht(page, 'uebersicht');
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await neuSpeichern('2026-10-20', 'Neu Fassung eins');
  await tag('20.10.2026').waitFor({ state: 'attached' });
  pruefe('C · nach Speichern: Übersicht mit neuem Datum und „gültig"', (await tag('20.10.2026').innerText()).includes('gültig'));
  pruefe('C · altes Datum nicht mehr „gültig"', !(await tag('15.10.2026').innerText()).includes('gültig'));
  pruefe('C · Kurzübersicht zeigt die neue Fassung', (await page.locator('#anamStandHost').innerText()).includes('Neu Fassung eins'));
  await klickLinks(page, tag('15.10.2026'));
  await page.locator('#anamStandHost', { hasText: 'Frühere Fassung vom 15.10.2026' }).waitFor({ state: 'visible' });
  pruefe('C · altes Datum bleibt anklickbar (schreibgeschützt)', (await page.locator('#anamStandHost').innerText()).includes('Aktuell Schulter') && !(await sichtbar(page, '#anamKorrekturBtn')));
  await klickLinks(page, tag('20.10.2026'));
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await neuSpeichern('2026-10-22', 'Neu Fassung zwei');
  await tag('22.10.2026').waitFor({ state: 'attached' });
  pruefe('C · zweites Datum: 22.10. gültig, 20.10. nicht mehr gültig', (await tag('22.10.2026').innerText()).includes('gültig') && !(await tag('20.10.2026').innerText()).includes('gültig'));
  pruefe('C · fünf Datumsknöpfe', (await page.locator('.anam-tag').count()) === 5, String(await page.locator('.anam-tag').count()));
  await bild(page, 'C1', 'zwei-neue');
  pruefe('C · ohne Tabelle: neue Fassungen behalten form_version 1 (neu)', (await schreibenAnamnese(page)).every((x) => (x.daten.form_version ?? 1) === 1), JSON.stringify((await schreibenAnamnese(page)).map((x) => x.daten.form_version)));
  pruefe('C · zwei Inserts mit den gewählten Daten', JSON.stringify((await schreibenAnamnese(page)).map((w) => w.daten.aufnahmedatum)) === '["2026-10-20","2026-10-22"]');
  // Korrektur des gültigen Stands (22.10.): nicht vor die vorherige Aufnahme (20.10.)
  await page.locator('#anamKorrekturBtn').click(); await warteAnsicht(page, 'formular');
  pruefe('C · Korrektur: Titel nennt das Datum', (await page.locator('#anamBogenTitel').innerText()).includes('22.10.2026'));
  pruefe('C · Korrektur: Datum vorbelegt, Untergrenze = vorherige Aufnahme', (await page.locator('#anamAufnahme').inputValue()) === '2026-10-22' && (await page.locator('#anamAufnahme').getAttribute('min')) === '2026-10-20', String(await page.locator('#anamAufnahme').getAttribute('min')));
  pruefe('C · Korrektur: Hauptbeschwerde ist die der gültigen Fassung', (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Neu Fassung zwei');
  await bild(page, 'C2', 'korrektur');
  await page.evaluate(() => { const f = document.getElementById('anamAufnahme'); f.value = '2026-10-19'; f.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('C · Korrektur vor die vorherige Aufnahme: kein Insert', (await schreibenAnamnese(page)).length === 2);
  pruefe('C · Korrektur vor die vorherige Aufnahme: Bogen bleibt, Hinweis da', (await sichtbar(page, '#anamBogen')) && /Frühestens 20\.10\.2026/.test(await page.locator('#anamDatumHinweis').innerText()));
  await page.evaluate(() => { const f = document.getElementById('anamAufnahme'); f.value = '2026-10-21'; f.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.locator('#anamHauptbeschwerde').fill('Korrigiert');
  if (await sichtbar(page, '#anamAbgleichZeile')) await page.locator('#anamAbgleich').check();
  await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
  await tag('21.10.2026').waitFor({ state: 'attached' });
  const w = await schreibenAnamnese(page);
  pruefe('C · Korrektur: dritter Insert mit gewähltem Datum', w.length === 3 && w[2].daten.aufnahmedatum === '2026-10-21' && w[2].daten.hauptbeschwerde === 'Korrigiert', JSON.stringify(w.map((x) => x.daten.aufnahmedatum)));
  pruefe('C · Korrektur: 21.10. gültig, 22.10. nicht mehr gültig, beide anklickbar', (await tag('21.10.2026').innerText()).includes('gültig') && !(await tag('22.10.2026').innerText()).includes('gültig'));
  pruefe('C · Korrektur: Übersicht zeigt „Korrigiert"', (await page.locator('#anamStandHost').innerText()).includes('Korrigiert'));
  const lauf2 = await page.evaluate(() => ({ v: [...document.querySelectorAll('#anamVergleichWahl option')].length }));
  pruefe('C · Vergleichsauswahl kennt alle anderen Fassungen', lauf2.v === 1 + 6, String(lauf2.v));
  await ueberlaufUndZiele(page, 'nach Korrektur');
  await bild(page, 'C3', 'nach-korrektur');
  pruefe('C · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);
}

// ── Erweiterung 2: Kiosk-Speichern, offener Bogen, Sperre, neuere Fassung, Leer beginnen, Druck ──
const warteToast = (page, re) => page.waitForFunction((src) => [...document.querySelectorAll('#toastContainer .toast')].some((t) => new RegExp(src).test(t.textContent)), re.source, { timeout: 6000 }).then(() => true, () => false);
const V4 = 'a0000000-0000-4000-8000-000000000004';
const heuteTag = '2026-10-23';
const setzeDatum = (page, v) => page.evaluate((x) => { const f = document.getElementById('anamAufnahme'); f.value = x; f.dispatchEvent(new Event('change', { bubbles: true })); }, v);
async function uebersichtA(page) {
  await waehlePatientSuche(page, 'Erika', PAT_A); await warteAnsicht(page, 'uebersicht');
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
}

async function szenarioE(browser, basis, cfg) {
  // E1 · Kiosk-Speichern (Physio): Danke, Erhalt der Praxiswerte, Herkunft, Druckbereich
  let o = await frisch(browser, basis, cfg, 'E1', { schreiben: true });
  let page = o.page;
  await uebersichtA(page);
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator('#anamPrintBtn').click(); await page.waitForTimeout(900);
  const vorDruck = await page.locator('#anamPrintFields').textContent();
  pruefe('E1 · Vorbedingung: Druckbereich vor dem Kiosk gefüllt', vorDruck.includes('Aktuell Schulter'), vorDruck.slice(0, 60));
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  const druck = await page.evaluate(() => ({ ids: ['anamPrintPatient', 'anamPrintFields', 'anamPrintDate', 'anamPrintNotes'].map((i) => (document.getElementById(i)?.textContent || '').trim()),
    alles: document.getElementById('anamnesePrintArea').textContent }));
  pruefe('E1 · Kiosk: Druckbereich leer (kein Name, keine Angaben)', druck.ids.every((t) => t === '') && !/Musterfrau|Aktuell Schulter|INTERN-NOTIZ/.test(druck.alles), JSON.stringify(druck.ids));
  await page.locator('#anamHauptbeschwerde').fill('Kiosk Speicherung');
  await page.locator('#anamSaveBtn').click();
  await page.locator('#anamDanke').waitFor({ state: 'visible' });
  pruefe('E1 · Danke-Bildschirm sichtbar, Bogen geschlossen', (await sichtbar(page, '#anamDanke')) && !(await sichtbar(page, '#anamBogen')) && !(await sichtbar(page, '#anamSaveBtn')));
  pruefe('E1 · Bogen geleert', (await page.locator('#anamHauptbeschwerde').inputValue()) === '' && !(await page.locator('#anamAbgleich').isChecked()));
  const kd = await leckSeite(page, [NOTIZ, ALT, 'Kiosk Speicherung', ...UI_MARKER]);
  pruefe('E1 · Danke: nichts Internes oder Früheres im DOM', !kd.gefunden.length && !kd.hosts.length, kd.gefunden.join(', '));
  await page.evaluate(() => document.getElementById('anamSaveBtn').click()); await page.waitForTimeout(500);
  const w = await schreibenAnamnese(page);
  pruefe('E1 · kein zweites Speichern möglich', w.length === 1, String(w.length));
  pruefe('E1 · Insert: quelle kiosk, Datum heute, Eingabe', w[0]?.daten?.quelle === 'kiosk' && w[0]?.daten?.aufnahmedatum === heuteTag && w[0]?.daten?.hauptbeschwerde === 'Kiosk Speicherung', JSON.stringify([w[0]?.daten?.quelle, w[0]?.daten?.aufnahmedatum]));
  pruefe('E1 · Insert: interne Notiz aus dem gespeicherten Stand erhalten', w[0]?.daten?.notizen === NOTIZ, String(w[0]?.daten?.notizen));
  pruefe('E1 · Insert: uebernommen_von = bisher gültige Fassung', w[0]?.daten?.uebernommen_von === V4, String(w[0]?.daten?.uebernommen_von));
  await bild(page, 'E1', 'danke');
  await pinEnde(page);
  await page.locator('.anam-tag', { hasText: '23.10.2026' }).waitFor({ state: 'attached' });
  const tg = await page.locator('.anam-tag', { hasText: '23.10.2026' }).innerText();
  pruefe('E1 · nach PIN: Übersicht mit neuer Fassung (gültig, ungeprüft)', tg.includes('gültig') && tg.includes('ungeprüft'), tg.replace(/\n/g, ' '));
  const st = await page.locator('#anamStandHost').innerText();
  pruefe('E1 · Herkunftszeile: interne Praxisangaben übernommen', /interne Praxisangaben aus Fassung vom 15\.10\.2026 \(Version 4\) übernommen/.test(st), st.split('\n').find((z) => /Aufnahme am/.test(z)) || st.slice(0, 120));
  pruefe('E1 · nach PIN: Verordnungskarte wieder sichtbar', await sichtbar(page, '#anamRxContext'));
  await suchfeldBenutzbar(page, 'Musterfrau', 'E1');
  pruefe('E1 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // E2 · Kiosk aus offenem Bogen (neu und Korrektur)
  o = await frisch(browser, basis, cfg, 'E2'); page = o.page;
  await uebersichtA(page);
  await setzeDatum(page, '2026-10-20');
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamAbgleich').check();
  await kioskStart(page);
  pruefe('E2 · neu → Kiosk: Aufnahmedatum heute', (await page.locator('#anamAufnahme').inputValue()) === heuteTag, await page.locator('#anamAufnahme').inputValue());
  pruefe('E2 · neu → Kiosk: Abgleich-Häkchen leer', !(await page.locator('#anamAbgleich').isChecked()));
  await pinEnde(page); await page.waitForTimeout(400);
  pruefe('E2 · nach Kiosk: Bogen offen, Abgleich-Zeile sichtbar und leer', (await sichtbar(page, '#anamBogen')) && (await sichtbar(page, '#anamAbgleichZeile')) && !(await page.locator('#anamAbgleich').isChecked()));
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('E2 · Speichern ohne Abgleich nach Kiosk: kein Insert', (await schreibenAnamnese(page)).length === 0);
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(600);
  const ins2 = await schreibenAnamnese(page);
  pruefe('E2 · mit Abgleich: ein Insert, Datum heute, Quelle Praxis', ins2.length === 1 && ins2[0].daten.aufnahmedatum === heuteTag && ins2[0].daten.quelle === 'praxis', JSON.stringify(ins2.map((x) => [x.daten?.aufnahmedatum, x.daten?.quelle])));
  await zurueck(page);
  await page.locator('#anamKorrekturBtn').click(); await warteAnsicht(page, 'formular');
  pruefe('E2 · Vorbedingung Korrektur: Datum = Tag der gültigen Fassung', (await page.locator('#anamAufnahme').inputValue()) === '2026-10-15');
  await page.locator('#anamHauptbeschwerde').fill('Korrektur Entwurf');   // ohne Eingabe lädt der Ausstieg die Übersicht neu, kein offener Bogen
  await kioskStart(page);
  pruefe('E2 · Korrektur → Kiosk: Datum heute, Häkchen leer', (await page.locator('#anamAufnahme').inputValue()) === heuteTag && !(await page.locator('#anamAbgleich').isChecked()));
  await pinEnde(page); await page.waitForTimeout(400);
  pruefe('E2 · nach Kiosk (Korrektur): Abgleich Pflicht, Zeile sichtbar', (await sichtbar(page, '#anamAbgleichZeile')) && !(await page.locator('#anamAbgleich').isChecked()));
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('E2 · Korrektur nach Kiosk ohne Abgleich: kein weiterer Insert', (await schreibenAnamnese(page)).length === 1);
  await ende(o);

  // E3 · interne Entwurfswerte blockieren den Kiosk; unveränderter Wert bleibt nach Abbruch
  o = await frisch(browser, basis, cfg, 'E3'); page = o.page;
  await uebersichtA(page);
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamNotizen').fill('Geänderte interne Notiz');
  await page.locator('#kioskStartBtn').click();
  pruefe('E3 · geänderte Notiz: Hinweis „Interne Angaben"', await warteToast(page, /Interne Angaben/));
  pruefe('E3 · geänderte Notiz: Kiosk startet nicht', !(await sichtbar(page, '#kioskOverlay')));
  await bild(page, 'E3', 'intern-blockiert');
  await page.locator('#anamNotizen').fill(NOTIZ);
  await kioskStart(page);
  await pinEnde(page); await page.waitForTimeout(400);
  pruefe('E3 · unveränderte Notiz nach Kiosk-Abbruch erhalten', (await page.locator('#anamNotizen').inputValue()) === NOTIZ && (await sichtbar(page, '#anamBogen')));
  await ende(o);

  // E4 · Sperre beim Speichern
  o = await frisch(browser, basis, cfg, 'E4', { schreiben: true }); page = o.page;
  await uebersichtA(page);
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamAbgleich').check();
  await page.evaluate(() => { window.__anamInsVerz = 2500; });
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(300);
  const sp = await page.evaluate(() => ({ suche: document.getElementById('anamPatientSuche').disabled, wahl: document.getElementById('anamPatientSelect').disabled,
    bogen: document.getElementById('anamBogen').inert, datum: document.getElementById('anamDatumKarte').inert }));
  pruefe('E4 · beim Speichern: Suche gesperrt', sp.suche && sp.wahl, JSON.stringify(sp));
  pruefe('E4 · beim Speichern: Bogen und Datumskarte inert', sp.bogen && sp.datum, JSON.stringify(sp));
  await page.evaluate((id) => { const s = document.getElementById('anamPatientSelect'); s.value = id; s.dispatchEvent(new Event('change', { bubbles: true })); }, PAT_B);
  pruefe('E4 · Patientenwechsel beim Speichern: Hinweis', await warteToast(page, /gerade gespeichert/));
  pruefe('E4 · Patientenwechsel beim Speichern abgelehnt', (await page.locator('#anamPatientSelect').inputValue()) === PAT_A && (await page.locator('#anamPatientSuche').inputValue()).includes('Musterfrau'));
  await page.locator('#kioskStartBtn').click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300);
  pruefe('E4 · Kiosk startet beim Speichern nicht', !(await sichtbar(page, '#kioskOverlay')));
  await warteAnsicht(page, 'uebersicht'); await page.waitForTimeout(300);
  pruefe('E4 · danach: genau ein Insert, Sperre aufgehoben', (await schreibenAnamnese(page)).length === 1 && !(await page.locator('#anamPatientSuche').isDisabled()) && !(await page.evaluate(() => document.getElementById('anamUebersicht').inert)));
  await ende(o);

  // E5 · neuere Fassung mit späterem Aufnahmedatum
  o = await frisch(browser, basis, cfg, 'E5', { schreiben: true }); page = o.page;
  await uebersichtA(page);
  await setzeDatum(page, '2026-10-16');
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamAbgleich').check();
  await page.locator('#anamHauptbeschwerde').fill('Entwurf Konflikt');
  await page.evaluate((x) => window.__anamFremd({ owner_id: x.o, patient_id: x.p, fachbereich: 'physio', aufnahmedatum: '2026-10-22', quelle: 'praxis', hauptbeschwerde: 'Fremd' }), { o: OWNER, p: PAT_A });
  await page.locator('#anamSaveBtn').click();
  pruefe('E5 · späteres Datum der neuen Fassung: Speichern abgelehnt mit Hinweis', await warteToast(page, /Inzwischen gibt es eine Anamnese vom 22\.10\.2026/));
  pruefe('E5 · kein „Trotzdem"-Dialog, kein Insert, Entwurf bleibt', !(await sichtbar(page, '#confirmModal')) && (await schreibenAnamnese(page)).length === 0 && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Entwurf Konflikt' && (await sichtbar(page, '#anamBogen')));
  await setzeDatum(page, heuteTag);
  await page.locator('#anamSaveBtn').click();
  await page.locator('#confirmModal').waitFor({ state: 'visible' });
  pruefe('E5 · gleiches oder späteres Datum: Rückfrage „Neuere Anamnese vorhanden"', (await page.locator('#confirmModalTitle').innerText()).includes('Neuere Anamnese'));
  await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(400); await rechts(page);
  pruefe('E5 · Abbrechen: kein Insert, Entwurf bleibt', (await schreibenAnamnese(page)).length === 0 && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Entwurf Konflikt');
  await kioskStart(page);
  await page.locator('#anamHauptbeschwerde').fill('Kiosk Entwurf');
  await page.locator('#anamSaveBtn').click();
  pruefe('E5 · Kiosk bei zwischenzeitlich neuer Fassung: Hinweis ans Praxisteam', await warteToast(page, /Noch nicht gespeichert\. Bitte geben Sie das Tablet an das Praxisteam/));
  pruefe('E5 · Kiosk: kein Insert, Entwurf bleibt, kein Danke', (await schreibenAnamnese(page)).length === 0 && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Kiosk Entwurf' && !(await sichtbar(page, '#anamDanke')));
  await ende(o);

  // E6 · „Leer beginnen"
  o = await frisch(browser, basis, cfg, 'E6'); page = o.page;
  await uebersichtA(page);
  await page.locator('#anamNeuLeerBtn').click();
  await page.locator('#confirmModal').waitFor({ state: 'visible' });
  pruefe('E6 · Rückfrage vor „Leer beginnen"', (await page.locator('#confirmModalTitle').innerText()).includes('Ohne bisherige Angaben'));
  await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(300);
  pruefe('E6 · Abbrechen: Übersicht bleibt', (await ansicht(page)) === 'uebersicht' && !(await sichtbar(page, '#anamBogen')));
  await page.locator('#anamNeuLeerBtn').click();
  await page.locator('#confirmModal').waitFor({ state: 'visible' });
  await page.locator('#confirmModalOk').click(); await warteAnsicht(page, 'formular');
  pruefe('E6 · leerer Bogen (Medikamente, Wünsche, Notizen leer)', (await page.locator('#anamMedikamente').inputValue()) === '' && (await page.locator('#anamWuensche').inputValue()) === '' && (await page.locator('#anamNotizen').inputValue()) === '');
  pruefe('E6 · Abgleich-Zeile sichtbar und leer', (await sichtbar(page, '#anamAbgleichZeile')) && !(await page.locator('#anamAbgleich').isChecked()));
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('E6 · Speichern ohne Häkchen: kein Insert', (await schreibenAnamnese(page)).length === 0);
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(600);
  const i6 = await schreibenAnamnese(page);
  pruefe('E6 · mit Häkchen: ein Insert ohne übernommene Angaben', i6.length === 1 && i6[0].daten.medikamente == null && i6[0].daten.notizen == null, JSON.stringify([i6[0]?.daten?.medikamente, i6[0]?.daten?.notizen]));
  await ende(o);
}

async function szenarioB2(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'B2', { sektor: 'podologie', schreiben: true });
  const page = o.page;
  await uebersichtA(page);
  await kioskStart(page); await page.locator('#anamDynForm').waitFor({ state: 'visible' });
  pruefe('B2 · Kiosk-DOM ohne Infektion und ohne Erreger', (await page.locator('input[name="anf_infektion"]').count()) === 0 && !(await leckSeite(page, ['MRSA', 'multiresistent', ALT_ANLIEGEN])).gefunden.length);
  await page.locator('#anamSaveBtn').click();
  await page.locator('#anamDanke').waitFor({ state: 'visible' });
  const w = await schreibenAnamnese(page);
  pruefe('B2 · Kiosk-Insert: infektion „andere" erhalten, Quelle kiosk', w.length === 1 && w[0].daten?.felder?.infektion === 'andere' && w[0].daten?.quelle === 'kiosk', JSON.stringify([w[0]?.daten?.felder?.infektion, w[0]?.daten?.quelle]));
  pruefe('B2 · Podologie-Insert: form_version bleibt 1 (neu)', (w[0]?.daten?.form_version ?? 1) === 1, String(w[0]?.daten?.form_version));
  pruefe('B2 · Kiosk-Insert: uebernommen_von = bisher gültige Fassung', w[0]?.daten?.uebernommen_von === 'a0000000-0000-4000-8000-000000000002', String(w[0]?.daten?.uebernommen_von));
  pruefe('B2 · Danke: Bogen weg, kein Erreger im DOM', !(await sichtbar(page, '#anamBogen')) && !(await leckSeite(page, ['MRSA', 'multiresistent', 'Letzter Stand'])).gefunden.length);
  await bild(page, 'B2', 'podo-danke');
  await pinEnde(page);
  await page.locator('#anamStandHost', { hasText: 'interne Praxisangaben' }).waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  const st = await page.locator('#anamStandHost').innerText();
  pruefe('B2 · nach PIN: Herkunft „interne Praxisangaben aus Fassung vom 15.10.2026"', /interne Praxisangaben aus Fassung vom 15\.10\.2026/.test(st), st.split('\n').find((z) => /Aufnahme am/.test(z)) || '');
  pruefe('B2 · nach PIN: Übersicht neutral (kein MRSA im sichtbaren Text)', !/MRSA|multiresistent/i.test(await page.locator('#anamUebersicht').innerText()) && st.includes('Hygiene-Hinweis vorhanden'));
  await ende(o);
}

// ── Erweiterung 3: PIN-Ausstieg während des Inserts, Sprung zu Patient B bei verzögerter Rechteabfrage ──
async function szenarioE7(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'E7', { schreiben: true });
  const page = o.page;
  await uebersichtA(page);
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.evaluate(() => { window.__anamInsVerz = 2500; });
  await page.locator('#anamSaveBtn').click();                       // ohne eigene Eingabe: Bogen = gültiger Stand
  await page.waitForTimeout(200);
  await pinEnde(page);                                              // Ausstieg, während der Insert noch läuft
  pruefe('E7 · Kiosk beendet', !(await sichtbar(page, '#kioskOverlay')));   // der Fixture-Schreibeintrag erscheint erst nach der Verzögerung
  await page.locator('.anam-tag', { hasText: '23.10.2026' }).waitFor({ state: 'attached', timeout: 9000 }).catch(() => {});
  const tg = (await page.locator('.anam-tag', { hasText: '23.10.2026' }).count()) ? await page.locator('.anam-tag', { hasText: '23.10.2026' }).innerText() : '';
  pruefe('E7 · Übersicht zeigt die neue Fassung (gültig)', tg.includes('gültig'), tg.replace(/\n/g, ' ') || 'kein Datum 23.10.2026');
  pruefe('E7 · kein Danke-Bildschirm und kein Bogen nach dem Ausstieg', !(await sichtbar(page, '#anamDanke')) && !(await sichtbar(page, '#anamBogen')) && (await ansicht(page)) === 'uebersicht', await ansicht(page));
  pruefe('E7 · neue Fassung in der Kurzübersicht', (await page.locator('#anamStandHost').innerText()).includes('Letzter Stand (gültig)') && (await sichtbar(page, '#anamUebersicht')));
  await suchfeldBenutzbar(page, 'Musterfrau', 'E7');
  pruefe('E7 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);
}

async function szenarioR(browser, basis, cfg) {
  // Rechteabfrage (renderSidebar → get_my_permissions, nur Mitarbeiterrolle) verzögern, Sprung zu B über oeffneAnamneseFuer
  const modul = (await import('node:fs')).readFileSync(new URL('../../dashboard.js', import.meta.url), 'utf8').match(/from '\.\/module\/anamnese\.js\?v=([^']+)'/)?.[1];
  pruefe('R · Modul-Version aus dashboard.js gelesen', !!modul);
  const spring = (page) => page.evaluate(({ v, id }) => import(`/module/anamnese.js?v=${v}`).then((m) => m.oeffneAnamneseFuer(id)), { v: modul, id: PAT_B });
  // R1 · ohne Entwurf
  let o = await frisch(browser, basis, cfg, 'R1', { rolle: 'employee' }); let page = o.page;
  await uebersichtA(page);
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.evaluate(() => { window.__rpcVerz = 3000; });
  const t0 = Date.now(); spring(page); await page.waitForTimeout(400);
  const frueh = await page.evaluate(() => ({ sel: document.getElementById('anamPatientSelect').value, such: document.getElementById('anamPatientSuche').value,
    bogen: !document.getElementById('anamBogen').hidden, speichern: !document.getElementById('anamSaveBtn').disabled && !document.getElementById('anamBogen').hidden }));
  pruefe('R1 · ohne Entwurf: Patient A sofort weg (Auswahl, Suchfeld, Bogen)', frueh.sel === '' && frueh.such === '' && !frueh.bogen, `${JSON.stringify(frueh)} nach ${Date.now() - t0} ms`);
  await page.evaluate(() => document.getElementById('anamSaveBtn').click()); await page.waitForTimeout(300);
  pruefe('R1 · ohne Entwurf: A nicht mehr speicherbar', (await schreibenAnamnese(page)).length === 0 && !frueh.speichern);
  await page.waitForFunction((id) => document.getElementById('anamPatientSelect').value === id, PAT_B, { timeout: 9000 }).then(() => pruefe('R1 · danach ist B geladen', true), () => pruefe('R1 · danach ist B geladen', false, await0(page)));
  await ende(o);
  // R2 · mit Entwurf
  o = await frisch(browser, basis, cfg, 'R2', { rolle: 'employee' }); page = o.page;
  await uebersichtA(page);
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamHauptbeschwerde').fill('Entwurf R');
  await page.evaluate(() => { window.__rpcVerz = 3000; });
  spring(page);
  await page.locator('#confirmModal').waitFor({ state: 'visible', timeout: 9000 }).then(() => pruefe('R2 · mit Entwurf: Rückfrage kommt', true), () => pruefe('R2 · mit Entwurf: Rückfrage kommt', false, 'keine Rückfrage'));
  if (await sichtbar(page, '#confirmModal')) {
    await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(600);
    pruefe('R2 · „Weiter bearbeiten": A und Entwurf bleiben', (await page.locator('#anamPatientSelect').inputValue()) === PAT_A && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Entwurf R' && (await sichtbar(page, '#anamBogen')));
  }
  await ende(o);
}
const await0 = () => 'B nicht geladen';

// ── Szenarien K und KK: einzeln gespeicherte Beschwerden (Physio, Tabelle `anamnese_beschwerden` vorhanden) ──
// Die alten Szenarien oben laufen mit fehlender Tabelle; hier ist sie da. Erfundene Daten, Insert/Update nur in der Fixture.
const nurMitTabelle = async (fn) => { TABELLE_MODUS = 'da'; try { return await fn(); } finally { TABELLE_MODUS = 'fehlt'; } };
const schreibenBe = async (page) => (await fixtureLog(page)).writes.filter((w) => w.tabelle === 'anamnese_beschwerden');
const beLesen = (page) => page.evaluate(() => window.__rsFixture.reads.filter((t) => t === 'anamnese_beschwerden').length);
const beZeilen = (page) => page.evaluate(() => window.__be());
const punktNamen = (page) => page.locator('#anamListe .anam-punkt-name').allInnerTexts();
const punkt = (page, text) => page.locator('#anamListe .anam-punkt', { hasText: text });

async function beUebersicht(page, name = 'Erika', id = PAT_A) {
  await waehlePatientSuche(page, name, id);
  await warteAnsicht(page, 'uebersicht');
  await page.locator('#anamListe .anam-punkt').first().waitFor({ state: 'visible' });
  await page.waitForFunction(() => { const k = document.getElementById('anamBeschwerdeKarte'); return k && !k.hidden && !!k.querySelector('.anam-stand-titel'); });
  if (page.viewportSize().width <= 768) await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').click();   // Handy: erst die Liste, dann der Punkt
}
async function beNeu(page, { region, seite, datum, text, schmerz, bezeichnung }) {
  await klickLinks(page, page.locator('[data-anam-be="neu"]'));
  await page.locator('#anamBeRegion').waitFor({ state: 'visible' });
  await page.locator('#anamBeRegion').selectOption(region);
  if (seite) await page.locator('#anamBeSeite').selectOption(seite);
  if (bezeichnung != null) await page.locator('#anamBeBezeichnung').fill(bezeichnung);
  if (datum) await page.locator('#anamBeDatum').fill(datum);
  if (text != null) await page.locator('#anamBe_hauptbeschwerde').fill(text);
  if (schmerz != null) await page.locator('#anamBe_schmerz_skala').selectOption(String(schmerz));
}
const beSpeichern = (page) => page.locator('[data-anam-be="speichern"]').click();
const beFertig = (page) => page.waitForFunction(() => !document.getElementById('anamBeTitel') && !!document.querySelector('#anamBeschwerdeKarte .anam-detail-kopf'));
const beFehlerText = async (page) => (await page.locator('#anamBeFehler').textContent()).trim();
const kartenTitel = (page) => page.locator('#anamBeschwerdeKarte .anam-detail-kopf .anam-stand-titel').innerText();
const kartenDl = (page) => page.locator('#anamBeschwerdeKarte dl.anam-kurz').innerText();
const eintrag = (page, text) => page.locator('#anamBeschwerdeKarte .anam-tag', { hasText: text });

async function beZiele(page, schritt) {
  await beZieleSpalte(page, schritt);
  if (page.viewportSize().width > 768 || (await page.evaluate(() => !!document.getElementById('kioskOverlay') && !document.getElementById('kioskOverlay').hidden))) return;
  const um = () => page.evaluate(() => document.getElementById('anamGeteilt').classList.toggle('ga--auf'));
  await um(); await beZieleSpalte(page, `${schritt}, andere Spalte`); await um();
}
async function beZieleSpalte(page, schritt) {
  const r = await page.evaluate(() => {
    const zu = []; const ueber = [];
    for (const el of document.querySelectorAll('#anamListe button, #anamListe summary, #anamBeschwerdeKarte button, #anamBeschwerdeKarte summary')) {
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (b.height < 43.9) zu.push(`${(el.textContent || '').trim().slice(0, 24)} ${Math.round(b.height * 10) / 10}px`);
      if (b.right > innerWidth + 1) ueber.push(`${(el.textContent || '').trim().slice(0, 24)} rechts ${Math.round(b.right)}`);
    }
    for (const id of ['anamRaster', 'anamListe', 'anamDetail', 'anamBeschwerdeKarte']) {
      const b = document.getElementById(id)?.getBoundingClientRect(); if (b?.width && b.right > innerWidth + 1) ueber.push(`#${id} rechts ${Math.round(b.right)}`);
    }
    return { zu, ueber, doc: document.documentElement.scrollWidth > innerWidth + 1, docBreite: document.documentElement.scrollWidth, breite: innerWidth };
  });
  pruefe(`K · kein Überlauf (${schritt})`, !r.doc && !r.ueber.length, `${r.docBreite}>${r.breite} ${r.ueber.join('; ')}`);
  pruefe(`K · Beschwerde-Schaltflächen ≥ 44 px (${schritt})`, !r.zu.length, r.zu.join('; '));
}

async function szenarioK(browser, basis, cfg) {
  await nurMitTabelle(() => szenarioKInnen(browser, basis, cfg));
}
async function szenarioKInnen(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'K', { schreiben: true });
  const page = o.page;
  const anW = () => schreibenAnamnese(page);
  await beUebersicht(page);

  // K0/K1 · Aufbau und „Bisherige Beschwerde"
  const geo = await page.evaluate(() => { const l = document.getElementById('anamListe').getBoundingClientRect(); const k = document.getElementById('anamBeschwerdeKarte').getBoundingClientRect();
    return { lr: l.right, lb: l.bottom, kl: k.left, kt: k.top, w: innerWidth }; });
  pruefe('K0 · breit: Karte rechts neben der Liste; Handy: nach dem Antippen nur die Karte', (await sichtbar(page, '#anamBeschwerdeKarte'))
    && (geo.w > 768 ? (await sichtbar(page, '#anamListe')) && geo.kl >= geo.lr - 2 : !(await sichtbar(page, '#anamListe'))), JSON.stringify(geo));
  const gewaehlt = await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').allInnerTexts();
  pruefe('K1 · Patientenwahl: „Bisherige Beschwerde" ist gewählt (keine aktive vorhanden)', gewaehlt.length === 1 && /Bisherige Beschwerde/.test(gewaehlt[0]) && /Stand 15\.10\.2026 · nur Ansicht/.test(gewaehlt[0]), gewaehlt.join('|'));
  pruefe('K1 · Karte trägt den Titel und nennt „nur zur Ansicht"', (await kartenTitel(page)) === 'Bisherige Beschwerde' && /nur zur Ansicht/.test(await page.locator('#anamBeschwerdeKarte .anam-hinweis').first().innerText()));
  // alt: keine Aktionen. Neu: einzige Aktion „Abschließen" (bzw. „Wieder aufnehmen").
  pruefe('K1 · Bisherige Beschwerde: einzige Aktion „Abschließen"', (await page.locator('#anamBeschwerdeKarte [data-anam-be]').count()) === 1 && (await page.locator('#anamBeschwerdeKarte [data-anam-be="status"]').innerText()).trim() === 'Abschließen');
  pruefe('K1 · Hinweis: „Zum Berichtigen oder Ergänzen eine neue Beschwerde anlegen und diese hier abschließen."', /Zum Berichtigen oder Ergänzen eine neue Beschwerde anlegen und diese hier abschließen\./.test(await page.locator('#anamBeschwerdeKarte').innerText()));
  pruefe('K1 · vier Einträge mit eigenem Datum (05.10. zweimal)', (await page.locator('#anamBeschwerdeKarte .anam-tag').count()) === 4 && (await eintrag(page, '05.10.2026').count()) === 2);
  let dl = await kartenDl(page);
  pruefe('K1 · jüngster Eintrag mit richtigen Altdaten (Aktuell Schulter, 4/10, dumpf)', /Aktuell Schulter/.test(dl) && /4\/10/.test(dl) && /dumpf/.test(dl), dl.replace(/\n/g, ' '));
  await eintrag(page, '01.09.2026').click();
  dl = await kartenDl(page);
  pruefe('K1 · ältere Fassung: Tag „frühere Fassung", Hinweis „Frühere Fassung, sie gilt nicht mehr."', /frühere Fassung/.test(await eintrag(page, '01.09.2026').innerText()) && /Frühere Fassung, sie gilt nicht mehr\./.test(await page.locator('#anamBeschwerdeKarte').innerText()));
  pruefe('K1 · ältester Eintrag: ALT-BESCHWERDE-V1, 8/10', dl.includes(ALT) && /8\/10/.test(dl), dl.replace(/\n/g, ' '));
  pruefe('K1 · Herkunft: Datum 01.09.2026, geprüft am 02.09.2026, Praxis', /Datum 01\.09\.2026/.test(await page.locator('#anamBeHerkunft').innerText()) && /geprüft am 02\.09\.2026/.test(await page.locator('#anamBeHerkunft').innerText()) && /Praxis/.test(await page.locator('#anamBeHerkunft').innerText()), await page.locator('#anamBeHerkunft').innerText());
  for (const sel of ['#anamDatumKarte', '#anamNeuBtn', '#anamNeuLeerBtn', '#anamKorrekturBtn', '#anamPrintBtn', '#anamKopfBox', '#anamUebersicht', '#anamBogen', '#anamStandHost']) {
    pruefe(`K1 · bei Beschwerde-Auswahl nicht sichtbar: ${sel}`, !(await sichtbar(page, sel)));
  }
  const linksText = await page.locator('#anamListe').innerText();
  pruefe('K1 · links: Allergien und Medikamente immer sichtbar, „Neue Beschwerde" da', /Latex/.test(linksText) && /Ibuprofen 400/.test(linksText) && (await page.locator('[data-anam-be="neu"]').count()) === 1);
  await listeUnverdeckt(page);
  await beZiele(page, 'Bisherige Beschwerde');
  await bild(page, 'K1', 'bisherige');

  // K2 · neue Beschwerde Knie links, Nachtrag
  await beNeu(page, { region: 'Knie', seite: 'links', datum: '2026-10-03', text: 'Knie Treppe synthetisch', schmerz: 4 });
  pruefe('K2 · Beschwerde-Bogen: Ansicht „beschwerde", Liste, Datumsleiste und großer Bogen verborgen', (await ansicht(page)) === 'beschwerde' && !(await sichtbar(page, '#anamBogen')) && !(await sichtbar(page, '#anamDatumKarte')) && !(await sichtbar(page, '#anamListe')));
  await beZiele(page, 'Beschwerde-Bogen');
  await bild(page, 'K2', 'bogen');
  await beSpeichern(page); await beFertig(page);
  let be = await beZeilen(page);
  pruefe('K2 · genau zwei Zeilen (Zuordnung + Angaben) derselben Beschwerde', be.length === 2 && be[0].art === 'zuordnung' && be[1].art === 'angaben' && be[0].beschwerde_id === be[1].beschwerde_id, JSON.stringify(be.map((x) => x.art)));
  pruefe('K2 · Zuordnung Knie/links, Angaben mit gewähltem Datum, Quelle Praxis', be[0]?.daten?.region === 'Knie' && be[0]?.daten?.seite === 'links' && be[1]?.datum === '2026-10-03' && be[1]?.quelle === 'praxis' && be[1]?.daten?.hauptbeschwerde === 'Knie Treppe synthetisch' && be[1]?.daten?.schmerz_skala === 4, JSON.stringify(be[1]));
  pruefe('K2 · Anamnese nicht berührt', (await anW()).length === 0);
  pruefe('K2 · Titel „Knie links", in der Liste, Karte zeigt Angaben', (await kartenTitel(page)) === 'Knie links' && (await punktNamen(page)).includes('Knie links') && /Knie Treppe synthetisch/.test(await kartenDl(page)));
  pruefe('K2 · Nachtrag (Datum vor Erfassung) ausgewiesen', /\(Nachtrag\)/.test(await page.locator('#anamBeHerkunft').innerText()), await page.locator('#anamBeHerkunft').innerText());
  pruefe('K2 · Wahl nach dem Speichern: Knie links gewählt', /Knie links/.test((await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').innerText())));

  // K3 · weiterer Eintrag
  await page.locator('[data-anam-be="eintrag"]').click();
  pruefe('K3 · weiterer Eintrag: Beschwerde, Schmerz leer, Datum heute', (await page.locator('#anamBe_hauptbeschwerde').inputValue()) === '' && (await page.locator('#anamBe_schmerz_skala').inputValue()) === '' && (await page.locator('#anamBeDatum').inputValue()) === heuteTag && /Neuer Eintrag: Knie links/.test(await page.locator('#anamBeTitel').innerText()));
  await page.locator('#anamBe_hauptbeschwerde').fill('Etwas besser'); await page.locator('#anamBe_schmerz_skala').selectOption('2');
  await beSpeichern(page); await beFertig(page);
  be = await beZeilen(page);
  // alt: eine Zeile mehr (nur Angaben). Neu: „Neuer Eintrag" schickt im selben INSERT immer art=status/aktiv mit.
  pruefe('K3 · zwei Zeilen mehr: Angaben (nichts ersetzt) + status aktiv', be.length === 4 && be[2].art === 'angaben' && be[2].ersetzt == null && be[2].datum === heuteTag && be[3].art === 'status' && be[3].daten.status === 'aktiv', JSON.stringify(be.map((x) => x.art)));
  pruefe('K3 · zwei Daten, das jüngste „neuester"', (await page.locator('#anamBeschwerdeKarte .anam-tag').count()) === 2 && /23\.10\.2026/.test(await page.locator('#anamBeschwerdeKarte .anam-tag').first().innerText()) && /neuester/.test(await page.locator('#anamBeschwerdeKarte .anam-tag').first().innerText()));

  // K4 · zweite Beschwerde
  await beNeu(page, { region: 'Schulter', seite: 'rechts', datum: '2026-10-20', text: 'Heben über Kopf', schmerz: 7 });
  await beSpeichern(page); await beFertig(page);
  be = await beZeilen(page);
  pruefe('K4 · zwei Beschwerden, sechs Zeilen', be.length === 6 && new Set(be.map((x) => x.beschwerde_id)).size === 2, String(be.length));
  const namen = await punktNamen(page);
  pruefe('K4 · Liste: Knie links (neuester Eintrag 23.10.), Schulter rechts, Bisherige Beschwerde, Allgemeine Angaben', namen.join('|') === 'Knie links|Schulter rechts|Bisherige Beschwerde|Allgemeine Angaben', namen.join('|'));
  pruefe('K4 · Anamnese weiter nicht berührt', (await anW()).length === 0);
  await bild(page, 'K4', 'zwei-beschwerden');
  await beZiele(page, 'zwei Beschwerden');
  // Auf dem Handy springt die Auswahl zu den Details, breit bleibt die Seite stehen.
  await links(page);
  const sprung = await page.evaluate(async () => {
    document.getElementById('anamListe').scrollIntoView({ block: 'start' });
    await new Promise((r) => setTimeout(r, 100));
    return { liste: document.getElementById('anamListe').getBoundingClientRect().top, detail: document.getElementById('anamDetail').getBoundingClientRect().top, h: innerHeight };
  });
  await klickLinks(page, punkt(page, 'Knie links')); await page.waitForTimeout(700);
  const nach = await page.evaluate(() => ({ liste: document.getElementById('anamListe').getBoundingClientRect().top, detail: document.getElementById('anamDetail').getBoundingClientRect().top, h: innerHeight }));
  if (cfg.breite < 1000) pruefe('K4 · schmal: Auswahl zeigt die Details oben im Bild, die Liste ist weg', nach.detail < nach.h / 3 && nach.detail > -40 && !(await sichtbar(page, '#anamListe')), `nachher ${JSON.stringify(nach)}`);
  else pruefe('K4 · breit: Auswahl lässt die Seite stehen', Math.abs(nach.liste - sprung.liste) < 5, `vorher ${JSON.stringify(sprung)} nachher ${JSON.stringify(nach)}`);

  // K5 · Berichtigung
  const alterId = (await beZeilen(page)).filter((x) => x.art === 'angaben' && x.datum === heuteTag).at(-1).id;
  await page.locator('[data-anam-be="korrektur"]').click();
  pruefe('K5 · Berichtigung: Titel nennt „alter Eintrag bleibt sichtbar", Werte und Datum vorbelegt', /berichtigen/.test(await page.locator('#anamBeTitel').innerText()) && /alte Eintrag bleibt sichtbar/.test(await page.locator('#anamBeTitel').innerText())
    && (await page.locator('#anamBe_hauptbeschwerde').inputValue()) === 'Etwas besser' && (await page.locator('#anamBeDatum').inputValue()) === heuteTag && (await page.locator('#anamBe_schmerz_skala').inputValue()) === '2');
  await page.locator('#anamBe_schmerz_skala').selectOption('3');
  await beSpeichern(page); await beFertig(page);
  be = await beZeilen(page);
  pruefe('K5 · neue Zeile verweist auf den alten Eintrag (ersetzt), alter bleibt unverändert', be.length === 7 && be.at(-1).ersetzt === alterId && be.find((x) => x.id === alterId)?.daten?.schmerz_skala === 2, JSON.stringify(be.at(-1)));
  pruefe('K5 · Karte: neue Fassung 3/10, alter Eintrag als „berichtigt" sichtbar', /3\/10/.test(await kartenDl(page)) && (await eintrag(page, 'berichtigt').count()) === 1);
  await eintrag(page, 'berichtigt').click();
  pruefe('K5 · berichtigter Eintrag: Hinweis, alter Wert 2/10, keine Berichtigung nochmals', /berichtigt und gilt nicht mehr/.test(await page.locator('#anamBeschwerdeKarte').innerText()) && /2\/10/.test(await kartenDl(page)) && (await page.locator('[data-anam-be="korrektur"]').count()) === 0);
  await bild(page, 'K5', 'berichtigt');

  // K6 · Zuordnung ändern
  await page.locator('[data-anam-be="zuordnung"]').click();
  pruefe('K6 · Zuordnung: Region und Seite vorbelegt, keine Angabenfelder', (await page.locator('#anamBeRegion').inputValue()) === 'Knie' && (await page.locator('#anamBeSeite').inputValue()) === 'links' && (await page.locator('#anamBeDatum').count()) === 0);
  await page.locator('#anamBeSeite').selectOption('rechts');
  await beSpeichern(page); await beFertig(page);
  be = await beZeilen(page);
  pruefe('K6 · nur eine Zuordnungs-Zeile mehr, Angaben unverändert', be.length === 8 && be.at(-1).art === 'zuordnung' && be.at(-1).daten.seite === 'rechts' && be.filter((x) => x.art === 'angaben').length === 4);
  pruefe('K6 · Titel jetzt „Knie rechts", Einträge unverändert (zwei Daten + berichtigt)', (await kartenTitel(page)) === 'Knie rechts' && (await page.locator('#anamBeschwerdeKarte .anam-tag').count()) === 3);

  // K7 · abschließen und wieder aufnehmen
  await page.locator('[data-anam-be="status"]').click(); await page.waitForTimeout(900);
  pruefe('K7 · abgeschlossen: Gruppe „Abgeschlossen (1)", Karte kennzeichnet es', (await page.locator('#anamListe summary', { hasText: 'Abgeschlossen (1)' }).count()) === 1 && /abgeschlossen/.test(await page.locator('#anamBeschwerdeKarte .anam-detail-kopf').innerText()));
  pruefe('K7 · Status als Zeile gespeichert', (await beZeilen(page)).at(-1).art === 'status' && (await beZeilen(page)).at(-1).daten.status === 'abgeschlossen');
  await page.locator('[data-anam-be="status"]').click(); await page.waitForTimeout(900);
  pruefe('K7 · wieder aufgenommen: keine Abgeschlossen-Gruppe mehr', (await page.locator('#anamListe summary', { hasText: 'Abgeschlossen' }).count()) === 0 && (await beZeilen(page)).at(-1).daten.status === 'aktiv');
  pruefe('K7 · Anamnese weiter nicht berührt', (await anW()).length === 0);

  // K7b · „Neuer Eintrag" bei abgeschlossener Beschwerde nimmt sie wieder auf (neu)
  await page.locator('[data-anam-be="status"]').click(); await page.waitForTimeout(900);
  await page.locator('[data-anam-be="eintrag"]').click();
  pruefe('K7b · abgeschlossen: Bogen nennt „Beim Speichern wird sie wieder aufgenommen."', /Beim Speichern wird sie wieder aufgenommen\./.test(await page.locator('#anamBeschwerdeKarte').innerText()));
  await page.locator('#anamBe_hauptbeschwerde').fill('Rückfall synthetisch'); await beSpeichern(page); await beFertig(page);
  be = await beZeilen(page);
  pruefe('K7b · Rückfall: im selben INSERT Angaben + status aktiv, keine Abgeschlossen-Gruppe mehr', be.at(-1).art === 'status' && be.at(-1).daten.status === 'aktiv' && be.at(-2).art === 'angaben' && (await page.locator('#anamListe summary', { hasText: 'Abgeschlossen' }).count()) === 0);
  // K7c · Statuswechsel scheitert: Meldung und Neuladen (neu)
  const lesen0 = (await beLesen(page)); const n0 = (await beZeilen(page)).length;
  await page.evaluate(() => { window.__beInsFehler = 1; });
  await page.locator('[data-anam-be="status"]').click();
  pruefe('K7c · Statuswechsel scheitert: Fehlermeldung, nichts geändert, Beschwerden neu geladen', (await warteToast(page, /Speichern nicht bestätigt\. Der gespeicherte Stand wird neu geladen\./)) && (await beZeilen(page)).length === n0
    && (await beLesen(page)) > lesen0 && (await page.locator('#anamListe summary', { hasText: 'Abgeschlossen' }).count()) === 0);

  // K7d · eindeutig abgelehnt (SQLSTATE 23514): „Nicht gespeichert: …", ebenfalls neu geladen
  const lesen1 = await beLesen(page);
  await page.evaluate(() => { window.__beInsFehler = 1; window.__beInsCode = '23514'; });
  await page.locator('[data-anam-be="status"]').click();
  pruefe('K7d · Statuswechsel eindeutig abgelehnt: „Nicht gespeichert: …", neu geladen', (await warteToast(page, /Nicht gespeichert: Fixture: Insert abgelehnt/)) && (await beLesen(page)) > lesen1 && (await beZeilen(page)).length === n0);
  await page.evaluate(() => { window.__beInsCode = ''; });

  // K8 · Abgelehntes: Dublette, Sonstige ohne Bezeichnung, Zukunft, leer
  const vorher = (await beZeilen(page)).length; const vorherW = (await schreibenBe(page)).length;
  await beNeu(page, { region: 'Schulter', seite: 'rechts', datum: heuteTag, text: 'noch einmal Schulter' });
  await beSpeichern(page); await page.waitForTimeout(300);
  pruefe('K8 · Dublette (Schulter rechts) abgelehnt, Bogen bleibt; Hinweis „Neuer Eintrag" wählen', /gibt es schon/.test(await beFehlerText(page)) && /Bitte dort „Neuer Eintrag" wählen\./.test(await beFehlerText(page)) && (await ansicht(page)) === 'beschwerde', await beFehlerText(page));
  await page.locator('#anamBeRegion').selectOption('sonstige');
  // Auf den tatsächlichen Zustand warten, nicht auf eine feste Zeit.
  await page.waitForFunction(() => document.querySelector('[data-anam-be-seite]')?.hidden === true && /Bezeichnung/.test(document.querySelector('[data-anam-be-bez]')?.textContent || ''), null, { timeout: 4000 }).catch(() => {});
  const sg = await page.evaluate(() => { const d = document.querySelector('[data-anam-be-seite]'); const cs = getComputedStyle(d);
    return { hidden: d.hidden, display: cs.display, h: d.getBoundingClientRect().height, bez: document.querySelector('[data-anam-be-bez]').textContent,
    region: document.getElementById('anamBeRegion').value, ansicht: document.getElementById('panel-anamnese').dataset.anamAnsicht, selNochDa: !!document.getElementById('anamBeSeite') }; });
  pruefe('K8 · „Sonstige": Seite verborgen (nicht nur per Attribut)', !(await sichtbar(page, '#anamBeSeite')), JSON.stringify(sg));
  pruefe('K8 · „Sonstige": Feld heißt „Bezeichnung"', /Bezeichnung/.test(sg.bez), JSON.stringify(sg));
  await beSpeichern(page); await page.waitForTimeout(300);
  pruefe('K8 · „Sonstige" ohne Bezeichnung abgelehnt', /benennen/.test(await beFehlerText(page)), await beFehlerText(page));
  await page.locator('#anamBeRegion').selectOption('Hüfte'); await page.locator('#anamBeSeite').selectOption('links');
  await page.locator('#anamBeDatum').fill('2026-10-24'); await beSpeichern(page); await page.waitForTimeout(300);
  pruefe('K8 · Datum in der Zukunft abgelehnt', /Zukunft/.test(await beFehlerText(page)), await beFehlerText(page));
  await page.locator('#anamBeDatum').fill(heuteTag); await page.locator('#anamBe_hauptbeschwerde').fill(''); await beSpeichern(page); await page.waitForTimeout(300);
  pruefe('K8 · ohne jede Angabe abgelehnt', /mindestens eine Angabe/.test(await beFehlerText(page)), await beFehlerText(page));
  pruefe('K8 · nichts davon gespeichert: keine neue Zeile, kein Schreibversuch', (await beZeilen(page)).length === vorher && (await schreibenBe(page)).length === vorherW && (await anW()).length === 0);
  await page.locator('#anamBe_hauptbeschwerde').fill('Entwurf zum Abbrechen');
  await page.locator('[data-anam-be="abbrechen"]').click(); await page.locator('#confirmModal').waitFor({ state: 'visible' });
  await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(300);
  pruefe('K8 · Abbrechen mit Entwurf: Rückfrage, „Weiter bearbeiten" behält den Bogen', (await ansicht(page)) === 'beschwerde' && (await page.locator('#anamBe_hauptbeschwerde').inputValue()) === 'Entwurf zum Abbrechen');

  // K9 · Entwurf bei Patienten- und Panelwechsel
  await waehlePatientSuche(page, 'Hans', PAT_B);
  await page.locator('#confirmModal').waitFor({ state: 'visible' });
  pruefe('K9 · Patientenwechsel mit Entwurf: Rückfrage', (await page.locator('#confirmModalTitle').innerText()).includes('Eingaben verwerfen'));
  await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(400); await rechts(page);
  pruefe('K9 · „Weiter bearbeiten": Patient und Entwurf bleiben', (await page.locator('#anamPatientSelect').inputValue()) === PAT_A && (await page.locator('#anamBe_hauptbeschwerde').inputValue()) === 'Entwurf zum Abbrechen' && (await ansicht(page)) === 'beschwerde');
  await wechsle(page, 'overview'); await wechsle(page, 'anamnese'); await page.waitForTimeout(500);
  pruefe('K9 · nach Panelwechsel: Beschwerde-Entwurf und Patient bleiben', (await page.locator('#anamBe_hauptbeschwerde').inputValue()) === 'Entwurf zum Abbrechen' && (await page.locator('#anamPatientSelect').inputValue()) === PAT_A && (await ansicht(page)) === 'beschwerde');
  await waehlePatientSuche(page, 'Hans', PAT_B);
  await page.locator('#confirmModal').waitFor({ state: 'visible' }); await page.locator('#confirmModalOk').click();
  await warteAnsicht(page, 'uebersicht'); await page.waitForTimeout(400);
  pruefe('K9 · „Verwerfen": Patient B ohne Beschwerden, „Angaben erfassen", allgemeine Angaben gewählt', (await page.locator('#anamPatientSelect').inputValue()) === PAT_B && /Noch keine aktive Beschwerde/.test(await page.locator('#anamListe').innerText())
    && (await page.locator('#anamNeuBtn').innerText()).trim() === 'Angaben erfassen' && /Allgemeine Angaben/.test(await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').innerText()));
  pruefe('K9 · B: kein Beschwerde-Eintrag von A gespeichert', (await beZeilen(page)).length === vorher);
  await beUebersicht(page, 'Erika', PAT_A);

  // K10 · Sperre während eines verzögerten Inserts
  await beNeu(page, { region: 'Hüfte', seite: 'links', datum: heuteTag, text: 'Sperre synthetisch' });
  await page.evaluate(() => { window.__beInsVerz = 2500; });
  await beSpeichern(page); await page.waitForTimeout(300);
  const sp = await page.evaluate(() => ({ suche: document.getElementById('anamPatientSuche').disabled, wahl: document.getElementById('anamPatientSelect').disabled,
    liste: document.getElementById('anamListe').inert, karte: document.getElementById('anamBeschwerdeKarte').inert }));
  pruefe('K10 · beim Speichern: Suche gesperrt, Liste und Karte inert', sp.suche && sp.wahl && sp.liste && sp.karte, JSON.stringify(sp));
  await page.evaluate((id) => { const s = document.getElementById('anamPatientSelect'); s.value = id; s.dispatchEvent(new Event('change', { bubbles: true })); }, PAT_B);
  pruefe('K10 · Patientenwechsel beim Speichern: Hinweis und abgelehnt', (await warteToast(page, /gerade gespeichert/)) && (await page.locator('#anamPatientSelect').inputValue()) === PAT_A);
  await page.locator('#kioskStartBtn').click({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(300);
  pruefe('K10 · Kiosk startet beim Speichern nicht', !(await sichtbar(page, '#kioskOverlay')));
  await beFertig(page); await page.waitForTimeout(300);
  await page.evaluate(() => { window.__beInsVerz = 0; });
  be = await beZeilen(page);
  pruefe('K10 · danach: genau zwei neue Zeilen, Sperre aufgehoben', be.length === vorher + 2 && !(await page.locator('#anamPatientSuche').isDisabled()) && !(await page.evaluate(() => document.getElementById('anamListe').inert)));

  // K11 · INSERT kommt an, die Antwort geht verloren — gleicher Text erneut
  const ids = () => beZeilen(page).then((z) => new Set(z.map((x) => x.id)));
  const v11 = await ids();
  await page.evaluate(() => { window.__beVerloren = 1; });
  await beNeu(page, { region: 'OSG', seite: 'links', datum: heuteTag, text: 'Antwort verloren gleich', schmerz: 5 });
  await beSpeichern(page); await page.waitForFunction(() => document.getElementById('anamBeFehler')?.textContent.trim());
  pruefe('K11 · Antwort verloren: Meldung „Speichern nicht bestätigt …", nicht „Nicht gespeichert", Bogen bleibt', /Speichern nicht bestätigt\. Ihre Eingaben sind noch da\. Bitte Verbindung prüfen und erneut speichern\./.test(await beFehlerText(page)) && !/Nicht gespeichert/.test(await beFehlerText(page)) && (await ansicht(page)) === 'beschwerde', await beFehlerText(page));
  pruefe('K11 · die Zeilen sind aber angekommen (zwei)', (await beZeilen(page)).filter((x) => !v11.has(x.id)).length === 2);
  await beSpeichern(page); await beFertig(page);
  const neu11 = (await beZeilen(page)).filter((x) => !v11.has(x.id));
  pruefe('K11 · gleicher Text erneut: ok ohne Dublette (weiter zwei Zeilen, keine Berichtigung)', neu11.length === 2 && neu11.every((x) => !x.ersetzt) && (await eintrag(page, 'berichtigt').count()) === 0 && (await kartenTitel(page)) === 'OSG/Fuß links', `${neu11.length}`);
  pruefe('K11 · zwei Schreibversuche, der zweite als „schon da" erkannt (kein dritter Versuch nötig)', (await schreibenBe(page)).filter((w) => w.art === 'insert').length >= 2 && (await punktNamen(page)).filter((n) => n === 'OSG/Fuß links').length === 1);

  // K12 · Antwort verloren, danach anderer Text
  const v12 = await ids();
  await page.evaluate(() => { window.__beVerloren = 1; });
  await beNeu(page, { region: 'LWS', datum: heuteTag, text: 'Erster Text' });
  await beSpeichern(page); await page.waitForFunction(() => document.getElementById('anamBeFehler')?.textContent.trim());
  await page.locator('#anamBe_hauptbeschwerde').fill('Zweiter Text');
  await beSpeichern(page); await beFertig(page);
  const neu12 = (await beZeilen(page)).filter((x) => !v12.has(x.id));
  const ang12 = neu12.filter((x) => x.art === 'angaben');
  pruefe('K12 · anderer Text: zweite Angabe ersetzt die erste, eine Beschwerde', ang12.length === 2 && ang12[1].ersetzt === ang12[0].id && new Set(neu12.map((x) => x.beschwerde_id)).size === 1, JSON.stringify(neu12.map((x) => [x.art, x.daten?.hauptbeschwerde, !!x.ersetzt])));
  pruefe('K12 · neuer Text gilt', /Zweiter Text/.test(await kartenDl(page)) && !/Erster Text/.test(await kartenDl(page)));
  pruefe('K12 · alter Text steht als „berichtigt" da', (await eintrag(page, 'berichtigt').count()) === 1);
  await eintrag(page, 'berichtigt').click();
  pruefe('K12 · berichtigter Eintrag zeigt „Erster Text"', /Erster Text/.test(await kartenDl(page)));
  pruefe('K12 · keine Dublette in der Liste (nur eine LWS, kein „doppelt angelegt")', (await punktNamen(page)).filter((n) => n === 'LWS').length === 1 && !/doppelt angelegt/.test(await page.locator('#anamListe').innerText()));
  pruefe('K12 · Anamnese bis hier nicht berührt', (await anW()).length === 0);
  await bild(page, 'K12', 'verloren');

  // K12b · Antwort verloren, dann „Abbrechen": die Beschwerde erscheint, erneutes Anlegen ergibt keine zweite (neu)
  const v12b = await ids();
  await page.evaluate(() => { window.__beVerloren = 1; });
  await beNeu(page, { region: 'HWS', datum: heuteTag, text: 'Verloren dann Abbrechen' });
  await beSpeichern(page); await page.waitForFunction(() => document.getElementById('anamBeFehler')?.textContent.trim());
  await page.locator('[data-anam-be="abbrechen"]').click(); await page.locator('#confirmModal').waitFor({ state: 'visible' }); await page.locator('#confirmModalOk').click();
  await page.locator('#anamBeschwerdeKarte .anam-detail-kopf').waitFor({ state: 'visible' });
  pruefe('K12b · Abbrechen nach unklarem Versuch: die gespeicherte Beschwerde „HWS" erscheint (neu geladen)', (await kartenTitel(page)) === 'HWS' && (await punktNamen(page)).filter((n) => n === 'HWS').length === 1 && (await beZeilen(page)).filter((x) => !v12b.has(x.id)).length === 2);
  const n12b = (await beZeilen(page)).length;
  await beNeu(page, { region: 'HWS', datum: heuteTag, text: 'noch einmal' }); await beSpeichern(page); await page.waitForTimeout(300);
  pruefe('K12b · erneutes Anlegen: „gibt es schon", keine zweite Beschwerde', /gibt es schon/.test(await beFehlerText(page)) && (await beZeilen(page)).length === n12b);
  await page.locator('[data-anam-be="abbrechen"]').click(); await page.locator('#confirmModal').waitFor({ state: 'visible' }); await page.locator('#confirmModalOk').click();
  await page.locator('#anamBeschwerdeKarte .anam-detail-kopf').waitFor({ state: 'visible' });

  // K13 · allgemeine Angaben: neu erheben, korrigieren, leer beginnen, bestätigen — Beschwerden bleiben unberührt
  const beVorAllg = JSON.stringify(await beZeilen(page));
  await klickLinks(page, page.locator('[data-anam-auswahl="allgemein"]'));
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  for (const sel of ['#anamDatumKarte', '#anamNeuBtn', '#anamNeuLeerBtn', '#anamKorrekturBtn', '#anamPrintBtn', '#anamUebersicht']) pruefe(`K13 · bei „Allgemeine Angaben" sichtbar: ${sel}`, await sichtbar(page, sel));
  pruefe('K13 · Beschwerde-Karte verborgen, Knopf „Neu erheben", Titel „Allgemeine Angaben neu erheben"', !(await sichtbar(page, '#anamBeschwerdeKarte')) && (await page.locator('#anamNeuBtn').innerText()).trim() === 'Neu erheben' && (await page.locator('#anamDatumTitel').innerText()).includes('Allgemeine Angaben neu erheben'));
  await beZiele(page, 'Allgemeine Angaben'); await ueberlaufUndZiele(page, 'Allgemeine Angaben (Physio mit Liste)');
  await bild(page, 'K13', 'allgemein');
  await page.evaluate(() => { window.print = () => {}; });
  await page.locator('#anamPrintBtn').click(); await page.waitForTimeout(900);
  const druck = await page.locator('#anamPrintFields').textContent();
  pruefe('K13 · Druck: Beschwerden mit Einträgen, danach allgemeine Angaben', /Schulter rechts/.test(druck) && /Heben über Kopf/.test(druck) && /Knie rechts/.test(druck) && /Latex/.test(druck), druck.replace(/\s+/g, ' ').slice(0, 200));
  const unberuehrt = async (name) => pruefe(`K13 · ${name}: Beschwerden unberührt`, JSON.stringify(await beZeilen(page)) === beVorAllg);
  const beschwerdeSpaltenLeer = (w) => ['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art', 'diagnose', 'arzt_name', 'arzt_nummer', 'rezept_sitzungen'].every((f) => w?.daten?.[f] == null);
  // a) neu erheben
  await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
  const sichtKarten = await page.evaluate(() => [...document.querySelectorAll('[data-anam-teil="beschwerde"]')].filter((e) => e.getClientRects().length).length);
  pruefe('K13 · Bogen in der Praxis: die drei Beschwerde-Karten sind ausgeblendet, Allergien sichtbar', sichtKarten === 0 && (await sichtbar(page, '#anamChkAllergien')) && (await page.locator('#anamChkAllergien input[value="Latex"]').isChecked()), String(sichtKarten));
  pruefe('K13 · Titel nennt „Beschwerden speichern Sie einzeln"', /Beschwerden speichern Sie einzeln/.test(await page.locator('#anamBogenTitel').innerText()));
  await ueberlaufUndZiele(page, 'allgemeiner Bogen'); await bild(page, 'K13', 'bogen-allgemein');
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
  let w = await anW();
  pruefe('K13 · neu erheben: ein Insert, Beschwerdespalten leer, Medikamente übernommen', w.length === 1 && beschwerdeSpaltenLeer(w[0]) && String(w[0].daten.medikamente || '').includes('Ibuprofen 400'), JSON.stringify(w[0]?.daten));
  pruefe('K13 · neue allgemeine Fassung mit Tabelle: form_version 2 (neu)', w[0]?.daten?.form_version === 2, String(w[0]?.daten?.form_version));
  await unberuehrt('neu erheben');
  pruefe('K13 · danach „Allgemeine Angaben" gewählt', /Allgemeine Angaben/.test(await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').innerText()));
  // b) korrigieren
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await page.locator('#anamKorrekturBtn').click(); await warteAnsicht(page, 'formular');
  pruefe('K13 · Korrektur: Titel „allgemeinen Angaben", Beschwerde-Karten ausgeblendet', /Korrektur der allgemeinen Angaben/.test(await page.locator('#anamBogenTitel').innerText()) && (await page.evaluate(() => [...document.querySelectorAll('[data-anam-teil="beschwerde"]')].filter((e) => e.getClientRects().length).length)) === 0);
  await page.locator('#anamWuensche').fill('Neue Wünsche synthetisch');
  if (await sichtbar(page, '#anamAbgleichZeile')) await page.locator('#anamAbgleich').check();
  await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
  w = await anW();
  pruefe('K13 · korrigieren: zweiter Insert, Beschwerdespalten leer, Wunsch gespeichert', w.length === 2 && beschwerdeSpaltenLeer(w[1]) && w[1].daten.besondere_wuensche === 'Neue Wünsche synthetisch', JSON.stringify(w[1]?.daten));
  await unberuehrt('korrigieren');
  pruefe('K13 · Korrektur: form_version 2', w[1]?.daten?.form_version === 2);
  // c) leer beginnen
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await page.locator('#anamNeuLeerBtn').click(); await page.locator('#confirmModal').waitFor({ state: 'visible' });
  pruefe('K13 · Leer beginnen: Rückfrage nennt, dass Beschwerden bleiben', /Einzeln gespeicherte Beschwerden bleiben unverändert/.test(await page.locator('#confirmModalMessage').innerText().catch(() => page.locator('#confirmModal').innerText())));
  await page.locator('#confirmModalOk').click(); await warteAnsicht(page, 'formular');
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
  w = await anW();
  pruefe('K13 · leer beginnen: dritter Insert ohne übernommene Angaben, Beschwerdespalten leer', w.length === 3 && beschwerdeSpaltenLeer(w[2]) && w[2].daten.medikamente == null, JSON.stringify(w[2]?.daten));
  await unberuehrt('leer beginnen');
  pruefe('K13 · leer beginnen: form_version 2', w[2]?.daten?.form_version === 2);
  // d) bestätigen
  await page.locator('#anamKopfBox [data-anam-aktion="bestaetigen"]').waitFor({ state: 'visible' });
  await page.locator('#anamKopfBox [data-anam-aktion="bestaetigen"]').click(); await page.waitForFunction(() => document.querySelectorAll('.anam-tag').length >= 5 || true);
  await page.waitForTimeout(900);
  w = await anW();
  pruefe('K13 · bestätigen: vierter Insert, Beschwerdespalten leer', w.length === 4 && beschwerdeSpaltenLeer(w[3]), JSON.stringify(w.length));
  await unberuehrt('bestätigen');
  // e) Bisherige Beschwerde bleibt, wie sie war
  await klickLinks(page, punkt(page, 'Bisherige Beschwerde'));
  pruefe('K13 · „Bisherige Beschwerde" unverändert (vier Einträge, keine Aktionen) trotz vier neuer Anamnese-Fassungen', (await page.locator('#anamBeschwerdeKarte .anam-tag').count()) === 4 && (await page.locator('#anamBeschwerdeKarte [data-anam-be]').count()) === 1);

  // K13f · „Bisherige Beschwerde" abschließen und wieder aufnehmen: genau eine status-Zeile, kein INSERT in anamnese (neu)
  const altId = 'a0000000-0000-4000-8000-000000000004';
  const beVorStatus = (await beZeilen(page)).length; const anVorStatus = (await anW()).length;
  pruefe('K13f · Kennung der Bisherigen Beschwerde = id der Anamnese-Zeile (Version 4)', (await page.locator(`#anamListe [data-anam-auswahl="${altId}"]`).count()) === 1 && (await page.locator('#anamListe [data-anam-auswahl="bisher"]').count()) === 0);
  await page.locator('#anamBeschwerdeKarte [data-anam-be="status"]').click(); await page.waitForTimeout(900);
  let bz = await beZeilen(page);
  pruefe('K13f · Abschließen: genau eine status-Zeile (abgeschlossen) mit der Kennung, kein INSERT in anamnese', bz.length === beVorStatus + 1 && bz.at(-1).art === 'status' && bz.at(-1).beschwerde_id === altId && bz.at(-1).daten.status === 'abgeschlossen' && (await anW()).length === anVorStatus, JSON.stringify(bz.at(-1)));
  pruefe('K13f · danach unter „Abgeschlossen (…)", Karte „abgeschlossen", Aktion „Wieder aufnehmen"', (await page.locator('#anamListe summary', { hasText: /Abgeschlossen \(\d+\)/ }).count()) === 1 && /abgeschlossen/.test(await page.locator('#anamBeschwerdeKarte .anam-detail-kopf').innerText()) && (await page.locator('#anamBeschwerdeKarte [data-anam-be="status"]').innerText()).trim() === 'Wieder aufnehmen');
  await page.locator('#anamBeschwerdeKarte [data-anam-be="status"]').click(); await page.waitForTimeout(900);
  bz = await beZeilen(page);
  pruefe('K13f · Wieder aufnehmen: eine weitere status-Zeile (aktiv), nichts in anamnese', bz.length === beVorStatus + 2 && bz.at(-1).art === 'status' && bz.at(-1).daten.status === 'aktiv' && bz.at(-1).beschwerde_id === altId && (await anW()).length === anVorStatus);
  pruefe('K13f · wieder aktiv: keine Abgeschlossen-Gruppe', (await page.locator('#anamListe summary', { hasText: /Abgeschlossen \(\d+\)/ }).count()) === 0);

  // K14 · Termin- und Aktenkarte siehe terminUndAkte()

  pruefe('K · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  pruefe('K · keine fremden Anfragen', !o.protokoll.fremd.length, o.protokoll.fremd.join(', '));
  pruefe('K · Schreibversuche nur auf `anamnese` und `anamnese_beschwerden`', (await fixtureLog(page)).writes.every((x) => ['anamnese', 'anamnese_beschwerden'].includes(x.tabelle)));
  await ende(o);

  // K15 · Lesefehler
  const o2 = await frisch(browser, basis, cfg, 'K-lesefehler', { schreiben: true });
  const p2 = o2.page;
  await p2.evaluate(() => { window.__beLesefehler = true; });
  await waehlePatientSuche(p2, 'Erika', PAT_A); await warteAnsicht(p2, 'uebersicht');
  await p2.locator('#anamListe .is-fehler').waitFor({ state: 'visible' });
  pruefe('K15 · Lesefehler: Hinweis „konnten nicht geladen werden"', /konnten nicht geladen werden/.test(await p2.locator('#anamListe .is-fehler').innerText()));
  pruefe('K15 · Lesefehler: kein „Neue Beschwerde", keine „Bisherige Beschwerde", „Erneut laden" da', (await p2.locator('[data-anam-be="neu"]').count()) === 0 && (await p2.locator('#anamListe .anam-punkt', { hasText: 'Bisherige' }).count()) === 0 && (await sichtbar(p2, '[data-anam-be="neuladen"]')));
  pruefe('K15 · Lesefehler: Allgemeine Angaben bleiben benutzbar', await sichtbar(p2, '#anamListe [data-anam-auswahl="allgemein"]') && /Latex/.test(await p2.locator('#anamListe').innerText()));
  await klickLinks(p2, p2.locator('[data-anam-auswahl="allgemein"]')); await p2.waitForTimeout(400);
  for (const [knopf, was] of [['#anamNeuBtn', 'neue Anamnese'], ['#anamKorrekturBtn', 'Korrektur'], ['#anamNeuLeerBtn', 'Leer beginnen']]) {
    if (!(await sichtbar(p2, knopf))) { pruefe(`K15 · Lesefehler: ${was}: Knopf sichtbar`, false, knopf); continue; }
    await p2.locator(knopf).click(); await p2.waitForTimeout(300);
    const frage = await sichtbar(p2, '#confirmModal'); if (frage) { await p2.locator('#confirmModalOk').click().catch(() => {}); await p2.waitForTimeout(300); }
    pruefe(`K15 · Lesefehler: ${was} öffnet keinen Bogen, Hinweis „Bitte zuerst „Erneut laden" wählen."`, (await ansicht(p2)) !== 'formular' && !(await sichtbar(p2, '#anamBogen')) && (await warteToast(p2, /Bitte zuerst „Erneut laden" wählen\./)), `ansicht=${await ansicht(p2)} frage=${frage}`);
  }
  await p2.locator('#kioskStartBtn').click(); await p2.waitForTimeout(500);
  pruefe('K15 · Lesefehler: Kiosk startet nicht (Hinweis „noch nicht geladen")', !(await sichtbar(p2, '#kioskOverlay')) && (await warteToast(p2, /noch nicht geladen/)));
  pruefe('K15 · Lesefehler: nichts geschrieben', (await schreibenBe(p2)).length === 0);
  await beZiele(p2, 'Lesefehler'); await bild(p2, 'K15', 'lesefehler');
  await p2.evaluate(() => { window.__beLesefehler = false; });
  await klickLinks(p2, p2.locator('[data-anam-be="neuladen"]'));
  await p2.locator('[data-anam-be="neu"]').waitFor({ state: 'visible' });
  pruefe('K15 · „Erneut laden": Liste, „Bisherige Beschwerde" und „Neue Beschwerde" erscheinen', (await p2.locator('#anamListe .is-fehler').count()) === 0 && (await p2.locator('#anamListe .anam-punkt', { hasText: 'Bisherige' }).count()) === 1);
  pruefe('K15 · keine Seitenfehler', !o2.protokoll.seitenfehler.length, o2.protokoll.seitenfehler.join('|'));
  await ende(o2);
}

// ── KM: mehrere „Bisherige Beschwerden" (alt, neue Fassung form_version 2, wieder alt) ──
async function szenarioKM(browser, basis, cfg) { await nurMitTabelle(() => szenarioKMInnen(browser, basis, cfg)); }
async function szenarioKMInnen(browser, basis, cfg) {
  const H = zeile(3, '2026-10-10', { hauptbeschwerde: 'ALT-HUEFTE', ist_aktuell: true, geprueft_am: '2026-10-11T08:00:00Z' });
  const rows = [zeile(1, '2026-09-01', { hauptbeschwerde: 'ALT-SCHULTER', geprueft_am: '2026-09-02T08:00:00Z' }), zeile(2, '2026-10-05', { form_version: 2 }), H];
  const id1 = rows[0].id; const id3 = H.id;
  const o = await frisch(browser, basis, cfg, 'KM', { schreiben: true, anamnese: rows }); const page = o.page;
  await beUebersicht(page);
  pruefe('KM · nach „alt → neue Fassung (form_version 2) → alt mit anderem Text" stehen beide Bisherigen Beschwerden in der Liste', (await page.locator(`#anamListe [data-anam-auswahl="${id1}"]`).count()) === 1 && (await page.locator(`#anamListe [data-anam-auswahl="${id3}"]`).count()) === 1 && (await punktNamen(page)).filter((n) => n === 'Bisherige Beschwerde').length === 2, (await punktNamen(page)).join('|'));
  pruefe('KM · gewählt ist die jüngere (Hüfte), Inhalt je Kennung eigen', /ALT-HUEFTE/.test(await kartenDl(page)) && (await (async () => { await klickLinks(page, page.locator(`#anamListe [data-anam-auswahl="${id1}"]`)); return /ALT-SCHULTER/.test(await kartenDl(page)) && !/ALT-HUEFTE/.test(await kartenDl(page)); })()));
  await page.locator('#anamBeschwerdeKarte [data-anam-be="status"]').click(); await page.waitForTimeout(900);
  const bz = await beZeilen(page);
  pruefe('KM · nur die gewählte (Schulter) wird abgeschlossen: eine status-Zeile mit ihrer Kennung, die andere bleibt aktiv, anamnese unberührt', bz.length === 1 && bz[0].art === 'status' && bz[0].beschwerde_id === id1 && (await schreibenAnamnese(page)).length === 0
    && (await page.locator('#anamListe summary', { hasText: 'Abgeschlossen (1)' }).count()) === 1 && (await page.locator(`#anamListe > .anam-punkte [data-anam-auswahl="${id3}"], #anamListe [data-anam-auswahl="${id3}"]`).count()) === 1, JSON.stringify(bz));
  pruefe('KM · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);
}

// ── KK: echter Kiosk mit Beschwerden ────────────────────────────────────────
const KNIE_MARKER = 'KNIE-GEHEIM-EINTRAG';
const kneeRows = (() => {
  const b = 'c0000000-0000-4000-8000-0000000000b1';
  const z = (n, art, datum, daten) => ({ id: `c0000000-0000-4000-8000-0000000000${n}`, owner_id: OWNER, lead_id: PAT_A, beschwerde_id: b, art, datum, daten,
    quelle: 'praxis', ersetzt: null, lfd: n - 10, created_at: `${datum}T08:00:00Z`, created_by: OWNER, geprueft_am: `${datum}T08:30:00Z` });
  return [z(11, 'zuordnung', '2026-10-10', { region: 'Knie', seite: 'links', bezeichnung: '' }), z(12, 'angaben', '2026-10-10', { hauptbeschwerde: KNIE_MARKER, schmerz_skala: 6 })];
})();
const kioskKarten = (page) => page.evaluate(() => {
  const k = [...document.querySelectorAll('[data-anam-teil="beschwerde"]')];
  const nichtLeer = [];
  for (const c of k) for (const e of c.querySelectorAll('input,textarea,select')) {
    if (e.type === 'checkbox' || e.type === 'radio') { if (e.checked) nichtLeer.push(`${e.name || e.id}=an`); }
    else if (e.type !== 'range' && e.type !== 'hidden' && String(e.value).trim() !== '') nichtLeer.push(`${e.id || e.name}=${String(e.value).slice(0, 20)}`);
  }
  return { n: k.length, sichtbar: k.filter((c) => c.getClientRects().length).length, nichtLeer };
});
const kioskLeck = async (page, was) => {
  const m = await leckSeite(page, [NOTIZ, ALT, KNIE_MARKER, 'Knie links', 'Bisherige Beschwerde', 'Neue Beschwerde', 'Für alle Beschwerden', 'Abgeschlossen (', 'anam-punkt', ...UI_MARKER]);
  const ganz = await page.evaluate((x) => document.body.textContent.includes(x), KNIE_MARKER);
  const hosts = await page.evaluate(() => ['anamListe', 'anamBeschwerdeKarte'].filter((id) => document.getElementById(id).innerHTML.trim() !== ''));
  pruefe(`KK · ${was}: Beschwerdenliste, frühere Angaben und Notizen nicht im DOM`, !m.gefunden.length && !m.hosts.length && !hosts.length && !ganz, `${m.gefunden.join(', ')} ${m.hosts.join(',')} ${hosts.join(',')} ganzeSeite=${ganz}`);
};
async function szenarioKK(browser, basis, cfg) { await nurMitTabelle(() => szenarioKKInnen(browser, basis, cfg)); }
async function szenarioKKInnen(browser, basis, cfg) {
  // KK1 · Start mit ungespeichertem Entwurf, Kiosk-DOM, Patient speichert
  let o = await frisch(browser, basis, cfg, 'KK1', { schreiben: true, beZeilen: kneeRows });
  let page = o.page;
  await beUebersicht(page);
  pruefe('KK1 · Vorbedingung: Knie links ist gewählt', /Knie links/.test(await page.locator('#anamListe .anam-punkt[aria-pressed="true"]').innerText()));
  await klickLinks(page, page.locator('[data-anam-be="neu"]')); await page.locator('#anamBe_hauptbeschwerde').fill('Entwurf vor dem Kiosk');
  await page.locator('#kioskStartBtn').click();
  pruefe('KK1 · ungespeicherter Beschwerde-Entwurf: Hinweis, Kiosk startet nicht, keine PIN-Anfrage', (await warteToast(page, /eine Beschwerde sind noch nicht gespeichert/)) && !(await sichtbar(page, '#kioskOverlay')) && o.pin.length === 0, o.pin.join(','));
  await page.locator('[data-anam-be="abbrechen"]').click(); await page.locator('#confirmModal').waitFor({ state: 'visible' }); await page.locator('#confirmModalOk').click();
  await page.locator('#anamBeschwerdeKarte .anam-detail-kopf').waitFor({ state: 'visible' });
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  const kk = await kioskKarten(page);
  pruefe('KK1 · Kiosk: die drei Beschwerde-Karten sichtbar und leer', kk.n === 3 && kk.sichtbar === 3 && !kk.nichtLeer.length, JSON.stringify(kk));
  pruefe('KK1 · Kiosk: Hauptbeschwerde leer, Schmerz „–"', (await page.locator('#anamHauptbeschwerde').inputValue()) === '' && (await page.locator('#anamSkalaVal').innerText()).trim() === '–');
  await kioskLeck(page, 'Kiosk');
  for (const sel of [...NICHT_IM_KIOSK, '#anamListe', '#anamBeschwerdeKarte']) pruefe(`KK1 · im Kiosk nicht sichtbar: ${sel}`, !(await sichtbar(page, sel)));
  pruefe('KK1 · Notizfeld leer', (await page.locator('#anamNotizen').inputValue()) === '');
  await ueberlaufUndZiele(page, 'Kiosk mit Beschwerde-Karten'); await bild(page, 'KK1', 'kiosk');
  await page.locator('#anamHauptbeschwerde').fill('Kiosk meldet Nackenschmerz');
  await page.locator('#anamSaveBtn').click(); await page.locator('#anamDanke').waitFor({ state: 'visible' });
  const wr = (await fixtureLog(page)).writes.filter((x) => ['anamnese_beschwerden', 'anamnese'].includes(x.tabelle));
  pruefe('KK1 · Reihenfolge: zuerst Beschwerde, dann Anamnese', wr.length === 2 && wr[0].tabelle === 'anamnese_beschwerden' && wr[0].art === 'insert' && wr[1].tabelle === 'anamnese' && wr[1].art === 'insert', JSON.stringify(wr.map((x) => x.tabelle)));
  const b0 = [].concat(wr[0]?.daten || [])[0] || {};
  pruefe('KK1 · Beschwerde-Insert: Angaben, Quelle kiosk, Datum heute, Text', b0.art === 'angaben' && b0.quelle === 'kiosk' && b0.datum === heuteTag && b0.daten?.hauptbeschwerde === 'Kiosk meldet Nackenschmerz' && b0.beschwerde_id && b0.beschwerde_id !== kneeRows[0].beschwerde_id, JSON.stringify(b0));
  const a0 = wr[1]?.daten || {};
  pruefe('KK1 · Anamnese-Insert: Quelle kiosk, form_version 2, Beschwerdespalten leer', a0.quelle === 'kiosk' && a0.form_version === 2 && ['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art', 'diagnose', 'arzt_name', 'arzt_nummer', 'rezept_sitzungen'].every((f) => a0[f] == null), JSON.stringify(a0));
  await kioskLeck(page, 'Danke-Bildschirm');
  pruefe('KK1 · Danke: Eingabe nicht mehr im DOM', !(await leckSeite(page, ['Kiosk meldet Nackenschmerz'])).gefunden.length);
  await pinEnde(page);
  await punkt(page, 'Angabe vom').first().waitFor({ state: 'visible' });
  pruefe('KK1 · Praxis: eigene Beschwerde neben Knie links, als ungeprüft gekennzeichnet', (await punkt(page, 'Angabe vom').count()) === 1 && (await punkt(page, 'Knie links').count()) === 1 && /ungeprüft/.test(await punkt(page, 'Angabe vom').innerText()), (await punktNamen(page)).join('|'));
  await klickLinks(page, punkt(page, 'Angabe vom'));
  pruefe('KK1 · Herkunft: vom Patienten (Kiosk), ungeprüft; Hinweis ohne Körperregion', /vom Patienten \(Kiosk\)/.test(await page.locator('#anamBeHerkunft').innerText()) && /ungeprüft/.test(await page.locator('#anamBeHerkunft').innerText()) && /keiner Körperregion/.test(await page.locator('#anamBeschwerdeKarte').innerText()));
  await bild(page, 'KK1', 'praxis-ungeprueft');
  const lesenP = (await beLesen(page));
  await page.evaluate(() => { window.__beUpdFehler = 1; });
  await page.locator('[data-anam-be="pruefen"]').click();
  pruefe('KK1 · „Als geprüft markieren" scheitert: Meldung, Beschwerden neu geladen, Eintrag bleibt ungeprüft', (await warteToast(page, /Fixture: Update fehlgeschlagen|Fehlgeschlagen/)) && (await beLesen(page)) > lesenP && await sichtbar(page, '[data-anam-be="pruefen"]'));
  await page.locator('[data-anam-be="pruefen"]').click(); await page.waitForFunction(() => !document.querySelector('[data-anam-be="pruefen"]'));
  const upd = (await schreibenBe(page)).filter((x) => x.art === 'update');
  pruefe('KK1 · „Als geprüft markieren": zweiter Versuch gelingt, Eintrag geprüft, Kennzeichnung weg', upd.length === 2 && !!upd[1].daten?.geprueft_am && (await beZeilen(page)).filter((r) => r.quelle === 'kiosk').every((r) => r.geprueft_am) && !/ungeprüft/.test(await punkt(page, 'Angabe vom').innerText()));
  await page.locator('[data-anam-be="zuordnung"]').click();
  await page.locator('#anamBeRegion').selectOption('Schulter'); await page.locator('#anamBeSeite').selectOption('beidseits');
  await beSpeichern(page); await beFertig(page);
  const bz = await beZeilen(page);
  pruefe('KK1 · Körperregion zuordnen: Titel „Schulter beidseits", Angabe bleibt vom Kiosk', (await kartenTitel(page)) === 'Schulter beidseits' && bz.at(-1).art === 'zuordnung' && bz.at(-1).quelle === 'praxis' && bz.filter((r) => r.art === 'angaben' && r.quelle === 'kiosk').length === 1);
  pruefe('KK1 · Knie links unverändert (zwei Zeilen)', bz.filter((r) => r.beschwerde_id === kneeRows[0].beschwerde_id).length === 2);
  pruefe('KK1 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // KK2 · Anamnese-INSERT schlägt einmal fehl
  o = await frisch(browser, basis, cfg, 'KK2', { schreiben: true }); page = o.page;
  await beUebersicht(page);
  const anVor = (await page.evaluate(() => window.__anamZeilen())).length;
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk Versuch');
  await page.evaluate(() => { window.__anamInsFehler = 1; });
  await page.locator('#anamSaveBtn').click();
  pruefe('KK2 · Anamnese-Insert scheitert: Meldung, kein Danke, Bogen bleibt', (await warteToast(page, /Noch nicht alles gespeichert/)) && !(await sichtbar(page, '#anamDanke')) && (await sichtbar(page, '#anamBogen')) && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Kiosk Versuch');
  pruefe('KK2 · Beschwerde ist schon gespeichert (eine Gruppe), Anamnese nicht', (await beZeilen(page)).length === 1 && (await page.evaluate(() => window.__anamZeilen())).length === anVor);
  await page.waitForFunction(() => !document.getElementById('anamSaveBtn').disabled);
  await page.locator('#anamSaveBtn').click(); await page.locator('#anamDanke').waitFor({ state: 'visible' });
  const be2 = await beZeilen(page);
  pruefe('KK2 · erneutes Speichern: Danke, weiter genau eine Beschwerde-Zeile (keine Dublette), eine neue Anamnese', be2.length === 1 && (await page.evaluate(() => window.__anamZeilen())).length === anVor + 1 && (await schreibenBe(page)).filter((x) => x.art === 'insert').length === 2, `${be2.length}`);
  await pinEnde(page);
  await ende(o);

  // KK3 · Kiosk-Abbruch mit Entwurf, danach speichert die Praxis
  o = await frisch(browser, basis, cfg, 'KK3', { schreiben: true }); page = o.page;
  await beUebersicht(page);
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk-Entwurf Beschwerde');
  await pinEnde(page); await page.waitForTimeout(500);
  const ka = await kioskKarten(page);
  pruefe('KK3 · nach Abbruch: Bogen offen, Entwurf bleibt, Beschwerde-Karten bleiben sichtbar (Kiosk-Entwurf)', (await sichtbar(page, '#anamBogen')) && (await page.locator('#anamHauptbeschwerde').inputValue()) === 'Kiosk-Entwurf Beschwerde' && ka.sichtbar === 3, JSON.stringify(ka));
  pruefe('KK3 · Abgleich Pflicht: Zeile sichtbar, nicht gesetzt; Notizen wieder im Feld', (await sichtbar(page, '#anamAbgleichZeile')) && !(await page.locator('#anamAbgleich').isChecked()) && (await page.locator('#anamNotizen').inputValue()) === NOTIZ);
  await page.locator('#anamSaveBtn').click(); await page.waitForTimeout(500);
  pruefe('KK3 · ohne Abgleich: nichts gespeichert (weder Beschwerde noch Anamnese)', (await schreibenBe(page)).length === 0 && (await schreibenAnamnese(page)).length === 0);
  await page.locator('#anamAbgleich').check(); await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
  const w3 = (await fixtureLog(page)).writes.filter((x) => ['anamnese_beschwerden', 'anamnese'].includes(x.tabelle));
  const b3 = [].concat(w3[0]?.daten || [])[0] || {};
  pruefe('KK3 · Praxis speichert: Beschwerde zuerst, Quelle praxis, dann Anamnese, Quelle praxis', w3.length === 2 && w3[0].tabelle === 'anamnese_beschwerden' && b3.quelle === 'praxis' && b3.daten?.hauptbeschwerde === 'Kiosk-Entwurf Beschwerde' && w3[1].daten?.quelle === 'praxis' && w3[1].daten?.hauptbeschwerde == null, JSON.stringify(w3.map((x) => x.tabelle)));
  pruefe('KK3 · Beschwerde danach in der Liste, von der Praxis geprüft erfasst', (await punkt(page, 'Angabe vom').count()) === 1 && !/ungeprüft/.test(await punkt(page, 'Angabe vom').innerText()), (await punktNamen(page)).join('|'));
  pruefe('KK3 · keine Seitenfehler', !o.protokoll.seitenfehler.length, o.protokoll.seitenfehler.join('|'));
  await ende(o);

  // KK0 · „Neuer Eintrag" übernimmt Diagnose und Arzt nur aus GEPRÜFTEN Einträgen (neu)
  const bid = 'c0000000-0000-4000-8000-0000000000b2';
  const zz = (n, art, datum, daten, extra = {}) => ({ id: `c0000000-0000-4000-8000-0000000000${n}`, owner_id: OWNER, lead_id: PAT_A, beschwerde_id: bid, art, datum, daten,
    quelle: 'praxis', ersetzt: null, lfd: n, created_at: `${datum}T08:00:00Z`, created_by: OWNER, geprueft_am: `${datum}T08:30:00Z`, ...extra });
  o = await frisch(browser, basis, cfg, 'KK0', { schreiben: true, beZeilen: [zz(21, 'zuordnung', '2026-10-01', { region: 'LWS', seite: '', bezeichnung: '' }),
    zz(22, 'angaben', '2026-10-01', { hauptbeschwerde: 'geprüft', diagnose: 'DIAG-GEPRUEFT', arzt_name: 'Dr. Muster' }),
    zz(23, 'angaben', '2026-10-12', { hauptbeschwerde: 'vom Kiosk', diagnose: 'DIAG-KIOSK-UNGEPRUEFT', arzt_name: 'Dr. Kiosk' }, { quelle: 'kiosk', geprueft_am: null })] }); page = o.page;
  await beUebersicht(page);
  await page.locator('[data-anam-be="eintrag"]').click();
  pruefe('KK0 · Neuer Eintrag: Diagnose und Arzt aus dem geprüften Eintrag, nicht aus dem ungeprüften Kiosk-Eintrag', (await page.locator('#anamBe_diagnose').inputValue()) === 'DIAG-GEPRUEFT' && (await page.locator('#anamBe_arzt_name').inputValue()) === 'Dr. Muster', `${await page.locator('#anamBe_diagnose').inputValue()} / ${await page.locator('#anamBe_arzt_name').inputValue()}`);
  await ende(o);

  // KK4 · Kiosk: Rezept-Sitzungen über 999 werden vor dem Senden abgelehnt (neu)
  o = await frisch(browser, basis, cfg, 'KK4', { schreiben: true }); page = o.page;
  await beUebersicht(page);
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk Rezept zu hoch');
  await page.locator('#anamRezeptSitzungen').fill('1.00000000000000001');
  await page.locator('#anamSaveBtn').click();
  pruefe('KK4 · Präziser Dezimalwert: Feldfehler und keine Schreibanforderung', await sichtbar(page, '#anamRezeptSitzungenFehler')
    && (await schreibenBe(page)).length === 0 && (await schreibenAnamnese(page)).length === 0);
  await page.locator('#anamRezeptSitzungen').fill('1000');
  await page.locator('#anamSaveBtn').click();
  pruefe('KK4 · Rezept-Sitzungen 1000: Hinweis „0 bis 999", nichts gespeichert, kein Danke', (await warteToast(page, /von 0 bis 999/)) && (await schreibenBe(page)).length === 0 && (await schreibenAnamnese(page)).length === 0 && !(await sichtbar(page, '#anamDanke')));
  await ende(o);

  // KK5 · Anamnese-Insert scheitert nach gespeicherter Beschwerde; Beschwerde wird geleert: Speichern gesperrt (neu)
  o = await frisch(browser, basis, cfg, 'KK5', { schreiben: true }); page = o.page;
  await beUebersicht(page);
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk bleibt gueltig');
  await page.evaluate(() => { window.__anamInsFehler = 1; });
  await page.locator('#anamSaveBtn').click(); await warteToast(page, /Noch nicht alles gespeichert/);
  await page.waitForFunction(() => !document.getElementById('anamSaveBtn').disabled);
  await page.locator('#anamHauptbeschwerde').fill('');
  const anVor5 = (await schreibenAnamnese(page)).length; const beVor5 = (await schreibenBe(page)).length;
  await page.locator('#anamSaveBtn').click();
  pruefe('KK5 · Beschwerde nach Teil-Speichern geleert: Speichern gesperrt (Hinweis ans Praxisteam), keine weiteren Schreibversuche', (await warteToast(page, /Bitte geben Sie das Tablet an das Praxisteam/)) && (await schreibenAnamnese(page)).length === anVor5 && (await schreibenBe(page)).length === beVor5 && !(await sichtbar(page, '#anamDanke')));
  await page.locator('#anamHauptbeschwerde').fill('Kiosk bleibt gueltig');
  await page.locator('#anamSaveBtn').click(); await page.locator('#anamDanke').waitFor({ state: 'visible' });
  pruefe('KK5 · Text wieder eingetragen: Speichern gelingt, weiter genau eine Beschwerde', (await beZeilen(page)).length === 1);
  await pinEnde(page);
  await ende(o);

  // KK6 · Antwort verloren, dann Beschwerde geleert: ebenfalls gesperrt (neu)
  o = await frisch(browser, basis, cfg, 'KK6', { schreiben: true }); page = o.page;
  await beUebersicht(page);
  await kioskStart(page); await page.locator('#anamBogen').waitFor({ state: 'visible' });
  await page.locator('#anamHauptbeschwerde').fill('Kiosk Antwort verloren');
  await page.evaluate(() => { window.__beVerloren = 1; });
  await page.locator('#anamSaveBtn').click(); await warteToast(page, /Noch nicht gespeichert/);
  await page.waitForFunction(() => !document.getElementById('anamSaveBtn').disabled);
  await page.locator('#anamHauptbeschwerde').fill('');
  const w6 = (await schreibenAnamnese(page)).length;
  await page.locator('#anamSaveBtn').click();
  pruefe('KK6 · unklarer Versuch, dann geleert: Speichern gesperrt, keine Anamnese geschrieben', (await warteToast(page, /Bitte geben Sie das Tablet an das Praxisteam/)) && (await schreibenAnamnese(page)).length === w6 && w6 === 0);
  await ende(o);
}

async function szenarioPhysioQA(browser, basis, cfg) {
  const o = await frisch(browser, basis, cfg, 'Physio-QA', { schreiben: true });
  const page = o.page;
  try {
    await waehlePatientSuche(page, '1948-11-02', PAT_B);
    await page.locator('#anamNeuBtn').click(); await warteAnsicht(page, 'formular');
    const gruppen = [
      ['Operationen', 'Fraktur / Osteosynthese', 'keine OP'],
      ['Medikamente', 'Ibuprofen', 'keine Medikamente'],
      ['Allergien', 'Penicillin', 'keine Allergien'],
      ['Sport', 'Joggen', 'kein Sport'],
    ];
    for (const [feld, positiv, negativ] of gruppen) {
      const gruppe = page.locator('#anamChk' + feld);
      const ja = gruppe.getByRole('checkbox', { name: positiv, exact: true });
      const nein = gruppe.getByRole('checkbox', { name: negativ, exact: true });
      await ja.check(); await nein.check();
      pruefe(feld + ' · Negativoption ersetzt Positivoption', await nein.isChecked() && !(await ja.isChecked()));
      await ja.press('Space');
      pruefe(feld + ' · Positivoption ersetzt Negativoption per Tastatur', await ja.isChecked() && !(await nein.isChecked()));
    }

    const allergien = page.locator('#anamAllergien');
    const marker = 'QA-ALLERGIE, Zusatz\nzweite Zeile';
    await allergien.fill(marker);
    await page.getByRole('checkbox', { name: 'Latex', exact: true }).check();
    await page.getByRole('checkbox', { name: 'Penicillin', exact: true }).check();
    pruefe('Allergien · Freitext und beide positiven Angaben bleiben', (await allergien.inputValue()) === 'Penicillin, Latex, ' + marker);
    await page.getByRole('checkbox', { name: 'Penicillin', exact: true }).uncheck();
    pruefe('Allergien · Abwahl entfernt nur den einen Haken', (await allergien.inputValue()) === 'Latex, ' + marker);
    const andereAllergien = page.locator('#anamAllergienOther');
    await andereAllergien.fill('Latex, QA-Zusatz');
    pruefe('Allergien · aus Auswahl und kurzer Ergänzung erscheint Latex einmal', (await allergien.inputValue()) === 'Latex, QA-Zusatz, ' + marker);
    await andereAllergien.fill('');

    const medikamente = page.locator('#anamMedikamente');
    await medikamente.fill('QA-MEDIKATION-MANUELL');
    const andere = page.locator('#anamMedikamenteOther');
    await andere.fill('QA-ALT, Zusatz'); await andere.fill('QA-NEU, Zusatz');
    pruefe('Medikamente · Änderung in Andere erhält manuellen Text ohne Dopplung', (await medikamente.inputValue()) === 'QA-NEU, Zusatz, QA-MEDIKATION-MANUELL');
    await page.getByRole('checkbox', { name: 'keine Medikamente', exact: true }).check();
    await page.locator('#anamSaveBtn').click();
    pruefe('Widerspruch mit Freitext · Feldfehler und kein Insert', await sichtbar(page, '#anamMedikamenteFehler')
      && (await schreibenAnamnese(page)).length === 0 && (await medikamente.inputValue()).includes('QA-MEDIKATION-MANUELL'));
    await page.getByRole('checkbox', { name: 'keine Medikamente', exact: true }).uncheck();

    const anzahl = page.locator('#anamRezeptSitzungen');
    for (const wert of ['-1', '1.5', '32768', '1.00000000000000001']) {
      await anzahl.fill(wert); await page.locator('#anamSaveBtn').click();
      pruefe('Rezept-Sitzungen ' + wert + ' · Feldfehler, Fokus, kein Insert', await sichtbar(page, '#anamRezeptSitzungenFehler')
        && (await anzahl.getAttribute('aria-invalid')) === 'true'
        && (await anzahl.evaluate((el) => el === document.activeElement)) && (await schreibenAnamnese(page)).length === 0);
    }
    await bild(page, 'QA', 'sitzungsfehler');
    await anzahl.fill(''); await anzahl.press('Minus');
    await page.locator('#anamSaveBtn').click();
    pruefe('Ungültige Zahleneingabe · kein optionaler Leerwert', await sichtbar(page, '#anamRezeptSitzungenFehler')
      && (await schreibenAnamnese(page)).length === 0);
    await anzahl.fill('32767'); await page.locator('#anamSaveBtn').click(); await warteAnsicht(page, 'uebersicht');
    const [w] = await schreibenAnamnese(page);
    pruefe('Obergrenze und erhaltene Freitexte gespeichert', w?.daten.rezept_sitzungen === 32767
      && w.daten.allergien === 'Latex, ' + marker && w.daten.medikamente === 'QA-NEU, Zusatz, QA-MEDIKATION-MANUELL');
  } finally { await ende(o); }

  const alt = await frisch(browser, basis, cfg, 'Physio-QA-Alt', { schreiben: true });
  const p = alt.page; const altText = 'Latex, keine Allergien, Labor 1,\nZeile 2';
  try {
    await p.evaluate(({ allergien, patientId, ownerId }) => window.__anamFremd({
      patient_id: patientId, owner_id: ownerId, fachbereich: 'physio',
      quelle: 'praxis', aufnahmedatum: '2026-10-20', allergien, medikamente: 'Ibuprofen 400',
    }), { allergien: altText, patientId: PAT_A, ownerId: OWNER });
    await uebersichtA(p);
    await p.locator('[data-anam-aktion="bestaetigen"]').click();
    pruefe('Altbestand · unveränderte Bestätigung blockiert Widerspruch', await warteToast(p, /widersprüchliche Angaben/)
      && (await schreibenAnamnese(p)).length === 0);
    await p.locator('#anamKorrekturBtn').click(); await warteAnsicht(p, 'formular');
    const feld = p.locator('#anamAllergien');
    pruefe('Altbestand · ursprünglicher Text unverändert in Korrektur', (await feld.inputValue()) === altText && await sichtbar(p, '#anamAllergienFehler'));
    pruefe('Altbestand · einzeilige Ergänzung weiterhin unter Andere bearbeitbar', (await p.locator('#anamMedikamenteOther').inputValue()) === 'Ibuprofen 400');
    await p.locator('#anamSaveBtn').click();
    pruefe('Altbestand · ungültige Korrektur schreibt nichts', (await schreibenAnamnese(p)).length === 0);
    await p.getByRole('checkbox', { name: 'keine Allergien', exact: true }).uncheck();
    pruefe('Altbestand · Auflösen erhält restlichen Text', (await feld.inputValue()) === 'Latex, Labor 1,\nZeile 2');
    await p.locator('#anamRezeptSitzungen').fill('0'); await p.locator('#anamSaveBtn').click(); await warteAnsicht(p, 'uebersicht');
    pruefe('Korrektur · gültige Null unverändert', (await schreibenAnamnese(p))[0]?.daten.rezept_sitzungen === 0);

    await kioskStart(p);
    await p.locator('#anamRezeptSitzungen').fill('1.5'); await p.locator('#anamSaveBtn').click();
    pruefe('Kiosk · fehlerhafte Sitzungszahl blockiert Insert', await sichtbar(p, '#anamRezeptSitzungenFehler')
      && (await schreibenAnamnese(p)).length === 1);
    await p.locator('#anamRezeptSitzungen').fill(''); await p.locator('#anamSaveBtn').click();
    await p.locator('#anamDanke').waitFor({ state: 'visible' });
    const w = await schreibenAnamnese(p);
    pruefe('Kiosk · leere optionale Sitzungszahl bleibt leer', w.length === 2 && w[1]?.daten.rezept_sitzungen === null);
    await pinEnde(p);
  } finally { await ende(alt); }

  const neu = await frisch(browser, basis, cfg, 'Physio-QA-Einzeln', { tabelle: 'da', schreiben: true });
  const q = neu.page;
  try {
    await waehlePatientSuche(q, '1948-11-02', PAT_B);
    await q.locator('#anamListe .anam-punkt[aria-pressed="true"]').click();
    await q.locator('#anamNeuBtn').click(); await warteAnsicht(q, 'formular');
    const allergien = q.locator('#anamAllergien');
    await allergien.fill('QA-ERGÄNZUNG');
    await q.getByRole('checkbox', { name: 'keine Allergien', exact: true }).check();
    await q.locator('#anamSaveBtn').click();
    pruefe('Einzelbeschwerden aktiv · allgemeiner Widerspruch blockiert beide Schreibpfade', await sichtbar(q, '#anamAllergienFehler')
      && (await schreibenAnamnese(q)).length === 0 && (await schreibenBe(q)).length === 0);
    await q.getByRole('checkbox', { name: 'Latex', exact: true }).check();
    await q.locator('#anamSaveBtn').click(); await warteAnsicht(q, 'uebersicht');
    const [stand] = await schreibenAnamnese(q);
    pruefe('Einzelbeschwerden aktiv · allgemeine Angaben behalten Freitext und Versionsform', stand?.daten.allergien === 'Latex, QA-ERGÄNZUNG'
      && stand.daten.form_version === 2 && (await schreibenBe(q)).length === 0);
    await beNeu(q, { region: 'Knie', seite: 'links', text: 'QA-Beschwerde' });
    const rezeptAbschnitt = q.getByText('Diagnose, Arzt und Rezept', { exact: true });
    await rezeptAbschnitt.click();
    const anzahl = q.locator('#anamBe_rezept_sitzungen');
    for (const wert of ['-1', '1.00000000000000001', '1000']) {
      await anzahl.fill(wert);
      if (wert === '-1') await rezeptAbschnitt.click(); // Fehler muss auch nach dem Zuklappen sichtbar werden.
      await beSpeichern(q);
      pruefe('Einzelbeschwerde · Rezept-Sitzungen ' + wert + ' blockiert', await sichtbar(q, '#anamBe_rezept_sitzungenFehler')
        && (await anzahl.evaluate((el) => el === document.activeElement)) && (await schreibenBe(q)).length === 0);
    }
    await anzahl.fill('999'); await beSpeichern(q); await beFertig(q);
    pruefe('Einzelbeschwerde · gültige Obergrenze geschrieben', (await beZeilen(q)).some((zeile) => zeile.daten.rezept_sitzungen === 999)
      && (await schreibenAnamnese(q)).length === 1);
  } finally { await ende(neu); }
}

const server = await starteServer();
const browser = await starteBrowser();
try {
  for (const breite of [390, 1440, 2560]) for (const theme of ['hell', 'dunkel']) for (const design of ['alt', 'neu']) {
    if (breite === 2560 && theme === 'dunkel') continue;   // breiter Monitor: ein Farbschema genügt
    if (process.env.ANAM_NUR && !process.env.ANAM_NUR.split(',').includes('lauf')) continue;   // Einzelläufe nur für die Zusatzszenarien
    await lauf(browser, server.basis, { breite, theme, design });
  }
  for (const cfg of [{ breite: 1440, theme: 'hell', design: 'alt' }, { breite: 390, theme: 'dunkel', design: 'neu' }]) {
    for (const [name, fn] of [['A', szenarioA], ['B', szenarioB], ['B2', szenarioB2], ['C', szenarioC], ['E', szenarioE], ['E7', szenarioE7], ['R', szenarioR], ['QA', szenarioPhysioQA]]) {
      if (process.env.ANAM_NUR && !process.env.ANAM_NUR.split(',').includes(name)) continue;
      try { await fn(browser, server.basis, cfg); } catch (e) {
        pruefe(`Szenario ${name} ohne Ausnahme`, false, String(e.message || e).split('\n').slice(0, 4).join(' '));
      }
    }
  }
  // Neue Beschwerden (Tabelle vorhanden): dunkel/alt/390, hell/neu/1440, hell/alt/2560
  for (const cfg of [{ breite: 390, theme: 'dunkel', design: 'alt' }, { breite: 1440, theme: 'hell', design: 'neu' }, { breite: 2560, theme: 'hell', design: 'alt' }]) {
    for (const [name, fn] of [['K', szenarioK], ['KM', szenarioKM], ['KK', szenarioKK]]) {
      if (process.env.ANAM_NUR && !process.env.ANAM_NUR.split(',').includes(name)) continue;
      try { await fn(browser, server.basis, cfg); } catch (e) {
        pruefe(`Szenario ${name} ohne Ausnahme`, false, String(e.message || e).split('\n').slice(0, 4).join(' '));
      }
    }
  }
} finally { await browser.close(); await server.stop(); }

// D · Konsolenfehler (type=error). Ausnahme nur: „Failed to load resource … ERR_FAILED" in Kontexten, in denen die Probe
// fremde Anfragen selbst abgebrochen hat (protokoll.fremd nicht leer) — das ist dann die Folge des Abbruchs, kein Produktfehler.
konfig = 'D';
const konsoleZaehler = new Map();
for (const [k, pr] of alleProtokolle) {
  for (const t of pr.konsole) {
    const erklaert = /Failed to load resource.*ERR_FAILED/.test(t) && pr.fremd.length > 0;
    const pin401 = pr.pin401 && /status of 401/.test(t);   // von der Probe selbst provoziert: absichtlich falsche PIN, lokale Route antwortet 401
    if (pin401) { konsoleZaehler.set(`(ausgenommen: absichtlich falsche PIN → 401 der lokalen Route) ${t}`, 0); continue; }
    if (erklaert) { konsoleZaehler.set(`(ausgenommen: abgebrochene Fremdanfrage ${[...new Set(pr.fremd)].join(',')}) ${t}`, 0); continue; }
    pruefe('D · Konsolenfehler', false, `${k}: ${t}`);
  }
}
for (const [t] of konsoleZaehler) console.log(`Ausnahme D: ${t}`);
console.log(`D · Kontexte ausgewertet: ${alleProtokolle.length}, Konsolenfehler gesamt: ${alleProtokolle.reduce((n, [, pr]) => n + pr.konsole.length, 0)}`);
for (const h of [...hinweise].slice(0, 8)) console.log(`Hinweis ${h}`);
console.log(JSON.stringify({ bestanden: buch.bestanden, fehlgeschlagen: buch.fehlgeschlagen, bilder: BILDER }));
if (buch.fehlgeschlagen) { console.log(buch.fehler.join('\n')); process.exit(1); }

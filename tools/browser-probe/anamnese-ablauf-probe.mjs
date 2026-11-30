/**
 * anamnese-ablauf-probe.mjs — Ablauf des Anamnese-Panels im echten Browser, ohne Login.
 *
 * Patientensuche → Datum/Übersicht → Bogen (Melih 29.11.2026). Prüft, was module/anamnese-verlauf.test.js
 * nicht sehen kann: Sichtbarkeit, Zustandswechsel, Kiosk-DOM, Zielgrößen, Überlauf.
 *
 * Aufbau wie tools/browser-probe/p01-anamnese-sections.mjs: tools/redesign-harness.mjs liefert den lokalen Server,
 * tauscht `/vendor/supabase-js.js` gegen tools/browser-probe/redesign-fixture.js und bricht jede fremde Anfrage ab.
 * Die Fixture-Datei bleibt unverändert; hier wird zur Laufzeit (fixtureAnpassen) ergänzt:
 *   · Sektor physiotherapy (Physio-Formular aus dem festen Markup),
 *   · Tabelle `anamnese` mit erfundenen Zeilen (Spalten laut db/SCHEMA.sql),
 *   · Schreibprotokoll mit Nutzlast (die Fixture lehnt jedes Schreiben ohnehin ab: kein Insert erreicht eine Datenbank).
 * Alle Daten erfunden. Bilder gehen nach ANAM_SHOTS (nie ins Repo). Ende mit Exit-Code 1 bei jeder Abweichung.
 *
 * Start: node tools/browser-probe/anamnese-ablauf-probe.mjs   (optional REDESIGN_PORT=…)
 */
import { mkdir } from 'node:fs/promises';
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

/** Zur Laufzeit ergänzte Fixture. schreiben: Insert in `anamnese` gelingt und wird übernommen (Trigger nachgebildet). */
function fixtureBauen({ sektor = 'physiotherapy', schreiben = false } = {}) {
  return (text) => {
    let neu = text.replace("sector: 'podologie'", `sector: '${sektor}'`);
    const rows = sektor === 'podologie' ? PODO_ANAMNESEN : ANAMNESEN;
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
const voll = {
  anamnese: ${JSON.stringify(rows)},`);
    neu = neu.replace('log.writes.push({ tabelle: this.tabelle, art: this.schreib[0] });',
      'log.writes.push({ tabelle: this.tabelle, art: this.schreib[0], daten: clone(this.schreib[1]) });');
    neu = neu.replace("return { data: null, error: { message: 'Redesign-Fixture: nur lesend', code: 'RS_READONLY' } };",
      `if (ANAM_SCHREIBEN && this.tabelle === 'anamnese' && this.schreib[0] === 'insert') return { data: clone(anamEinfuegen(clone(this.schreib[1]))), error: null };
      return { data: null, error: { message: 'Redesign-Fixture: nur lesend', code: 'RS_READONLY' } };`);
    neu = neu.replace('log.rpc.push(name);', "log.rpc.push(name);\n      if (name === 'get_my_permissions' && window.__rpcVerz) await new Promise((r) => setTimeout(r, window.__rpcVerz));");
    neu = neu.replace('const warten = bremsen ?',
      "const anamV = this.tabelle === 'anamnese' ? (this.schreib ? window.__anamInsVerz : window.__anamVerz) : 0;\n    const warten = anamV ? new Promise((r) => setTimeout(r, anamV)) : bremsen ?");
    for (const m of [`sector: '${sektor}'`, 'anamnese: [', 'daten: clone(this.schreib[1])', 'ANAM_SCHREIBEN && this.tabelle', 'window.__anamVerz', 'window.__anamInsVerz', 'window.__anamFremd', 'window.__rpcVerz']) {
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
const altfehler = new Set();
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

async function waehlePatientSuche(page, text, id) {
  const feld = page.locator('#anamPatientSuche');
  await feld.click(); await feld.fill(text);
  const eintrag = page.locator(`.patient-search-list li[data-id="${id}"]`);
  await eintrag.waitFor({ state: 'visible', timeout: 8000 });
  await eintrag.click();
}
/** Live-Fehler 30.11.2026: die folgende Karte lag über der offenen Patientenliste. Prüft sie auf ganzer Höhe. */
async function listeUnverdeckt(page) {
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
    if (design === 'neu') pruefe('1 · Abschnittsnavigation ohne Bogen nicht sichtbar', (await page.locator('#panel-anamnese .px-abschnitte a:visible').count()) === 0);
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
    await page.locator('.anam-tag', { hasText: '01.09.2026' }).click();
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
    await page.locator('.anam-tag', { hasText: '05.10.2026' }).click();
    await page.locator('.anam-version').first().waitFor({ state: 'visible' });
    pruefe('3 · Versionsknöpfe für den Tag mit zwei Fassungen', (await page.locator('.anam-version').count()) === 2);
    await page.locator('.anam-tag', { hasText: '15.10.2026' }).click();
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
    await page.locator('.anam-tag').first().waitFor({ state: 'visible' });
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
    await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(400);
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
    pruefe('Ablauf ohne Ausnahme', false, String(e.message || e).split('\n')[0]);
    await bild(page, '99', 'abbruch').catch(() => {});
  } finally { alleProtokolle.push([konfig, protokoll]); await kontext.close(); }
}

// ── Erweiterung: echter Kiosk, Podologie, erfolgreiches Speichern ───────────
const PIN = '1234';   // erfunden; nur die lokale Route kennt sie

async function frisch(browser, basis, cfg, name, opt = {}) {
  konfig = `${cfg.breite}-${cfg.theme}-${cfg.design}-${name}`;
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
}
const NICHT_IM_KIOSK = ['#anamPatientSuche', '#anamDatumKarte', '#anamVerlaufHost', '#anamUebersicht', '#anamKopfBox', '#anamRezeptBtn', '#anamRxContext', '#panel-anamnese > .panel-header'];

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
  pruefe('A3 · nach PIN: Kopfzeile des Panels wieder sichtbar', await sichtbar(page, '#panel-anamnese > .panel-header'));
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
  o = await frisch(browser, basis, cfg, 'A4');
  const p4 = o.page;
  await waehlePatientSuche(p4, 'Erika', PAT_A); await warteAnsicht(p4, 'uebersicht');
  await p4.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await kioskStart(p4, 'einwilligung'); await p4.waitForTimeout(1200);
  const k4 = await leckSeite(p4, [NOTIZ, ALT, ...UI_MARKER]);
  pruefe('A4 · Nur Einwilligung: keine Anamnese-Übersicht im DOM', !k4.gefunden.length && !k4.hosts.length, `${k4.gefunden.join(', ')} ${k4.hosts.join(',')}`);
  pruefe('A4 · Nur Einwilligung: Datumsleiste leer', (await p4.locator('.anam-tag').count()) === 0);
  await bild(p4, 'A4', 'nur-einwilligung');
  await pinEnde(p4);
  // BEKANNTER ALTFEHLER (auch auf f43a53c6): #einwilligungOverlay bleibt nach dem PIN-Ausstieg über dem Dashboard stehen
  // (module/patienten-einwilligung.js hängt es ans Ende von body, module/kiosk.js exitKioskMode schließt es nicht).
  // Wird hier protokolliert, nicht als Fehler gezählt; danach über den eigenen Abbrechen-Knopf geschlossen.
  if (await sichtbar(p4, '#einwilligungOverlay')) {
    altfehler.add(`[${konfig}] BEKANNTER ALTFEHLER: #einwilligungOverlay bleibt nach PIN-Ausstieg offen und verdeckt das Panel`);
    await p4.locator('#ewAbbrechen').click();
    await p4.locator('#confirmModal').waitFor({ state: 'visible' });
    await p4.locator('#confirmModalOk').click();
    await p4.locator('#einwilligungOverlay').waitFor({ state: 'hidden' });
    pruefe('A4 · Einwilligungsfenster lässt sich über „Abbrechen" schließen', !(await sichtbar(p4, '#einwilligungOverlay')));
    await p4.waitForTimeout(500);
  }
  await p4.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  pruefe('A4 · nach PIN: Übersicht wieder da', (await p4.locator('.anam-tag').count()) === 3 && (await sichtbar(p4, '#anamUebersicht')));
  await suchfeldBenutzbar(p4, 'Musterfrau', 'A4');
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
  await tag('20.10.2026').waitFor({ state: 'visible' });
  pruefe('C · nach Speichern: Übersicht mit neuem Datum und „gültig"', (await tag('20.10.2026').innerText()).includes('gültig'));
  pruefe('C · altes Datum nicht mehr „gültig"', !(await tag('15.10.2026').innerText()).includes('gültig'));
  pruefe('C · Kurzübersicht zeigt die neue Fassung', (await page.locator('#anamStandHost').innerText()).includes('Neu Fassung eins'));
  await tag('15.10.2026').click();
  await page.locator('#anamStandHost', { hasText: 'Frühere Fassung vom 15.10.2026' }).waitFor({ state: 'visible' });
  pruefe('C · altes Datum bleibt anklickbar (schreibgeschützt)', (await page.locator('#anamStandHost').innerText()).includes('Aktuell Schulter') && !(await sichtbar(page, '#anamKorrekturBtn')));
  await tag('20.10.2026').click();
  await page.locator('#anamStandHost', { hasText: 'Letzter Stand (gültig)' }).waitFor({ state: 'visible' });
  await neuSpeichern('2026-10-22', 'Neu Fassung zwei');
  await tag('22.10.2026').waitFor({ state: 'visible' });
  pruefe('C · zweites Datum: 22.10. gültig, 20.10. nicht mehr gültig', (await tag('22.10.2026').innerText()).includes('gültig') && !(await tag('20.10.2026').innerText()).includes('gültig'));
  pruefe('C · fünf Datumsknöpfe', (await page.locator('.anam-tag').count()) === 5, String(await page.locator('.anam-tag').count()));
  await bild(page, 'C1', 'zwei-neue');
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
  await tag('21.10.2026').waitFor({ state: 'visible' });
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
  await page.locator('.anam-tag', { hasText: '23.10.2026' }).waitFor({ state: 'visible' });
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
  await page.locator('#confirmModalCancel').click(); await page.waitForTimeout(400);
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
  await page.locator('.anam-tag', { hasText: '23.10.2026' }).waitFor({ state: 'visible', timeout: 9000 }).catch(() => {});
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

const server = await starteServer();
const browser = await starteBrowser();
try {
  for (const breite of [390, 1440, 2560]) for (const theme of ['hell', 'dunkel']) for (const design of ['alt', 'neu']) {
    if (breite === 2560 && theme === 'dunkel') continue;   // breiter Monitor: ein Farbschema genügt
    if (process.env.ANAM_NUR) continue;   // Einzelläufe nur für die Zusatzszenarien
    await lauf(browser, server.basis, { breite, theme, design });
  }
  for (const cfg of [{ breite: 1440, theme: 'hell', design: 'alt' }, { breite: 390, theme: 'dunkel', design: 'neu' }]) {
    for (const [name, fn] of [['A', szenarioA], ['B', szenarioB], ['B2', szenarioB2], ['C', szenarioC], ['E', szenarioE], ['E7', szenarioE7], ['R', szenarioR]]) {
      if (process.env.ANAM_NUR && !process.env.ANAM_NUR.split(',').includes(name)) continue;
      try { await fn(browser, server.basis, cfg); } catch (e) {
        pruefe(`Szenario ${name} ohne Ausnahme`, false, String(e.message || e).split('\n')[0]);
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
for (const h of [...altfehler]) console.log(h);
for (const h of [...hinweise].slice(0, 8)) console.log(`Hinweis ${h}`);
console.log(JSON.stringify({ bestanden: buch.bestanden, fehlgeschlagen: buch.fehlgeschlagen, bilder: BILDER }));
if (buch.fehlgeschlagen) { console.log(buch.fehler.join('\n')); process.exit(1); }

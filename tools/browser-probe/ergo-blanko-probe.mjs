/**
 * Ergo, Scheibe E9a, im echten Dashboard mit erfundenen Daten:
 *   1. SB1 mit Blankoverordnung (Karte/Detail: „Blankoverordnung, gültig bis 22.06.2026“ + „Abrechnung folgt nach Freischaltung“, Prüfung ok)
 *   2. SB2 mit Blankoverordnung (Prüfung: Blocker mit Klartext für nicht zugelassene DG)
 *   3. PS3 ohne Wort „BLANKOVERORDNUNG“ und ohne Angaben (Prüfung: Rücksprache vor Beginn)
 *
 * Aufruf: node tools/browser-probe/ergo-blanko-probe.mjs
 *   (eigener Port 8191, PROBE_BILD=<Ordner> legt Screenshots ab, PROBE_BREITEN=1280,1280d,390,390d)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8210';
const UHR = '2026-03-10T10:15:00+01:00';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;
const VO = { sb1: vo(1), sb2: vo(2), ps3: vo(3) };
const PATIENT = { [VO.sb1]: pat(1), [VO.sb2]: pat(2), [VO.ps3]: pat(3) };

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));

const rx = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({
  id, patient_id: PATIENT[id], lead_id: PATIENT[id], therapie_bereich: 'ergo', status: 'confirmed',
  rezept_typ: 'blanko', is_blanko: true, is_lhb_bvb: false, rezeptart: 'kassen',
  heilmittel: 'BLANKOVERORDNUNG', heilmittel_position: null, heilmittel_items: null,
  diagnosegruppe: 'SB1', leitsymptomatik: '1000', icd10: 'M15.0',
  anzahl_einheiten: null, behandlungseinheiten: null, frequenz: null, doppelbehandlung: false,
  behandlungsbeginn: null, gueltig_bis: '2026-06-22', ausstellungsdatum: '2026-03-02',
  entlassmanagement: false, entlassungsdatum: null, hinweise: null,
  doctor_lanr: '123456601', doctor_bsnr: '987654321',
  updated_at: '2026-03-02T08:00:00Z', created_at: '2026-03-02T08:00:00Z', ...mehr,
});

const verordnungen = [
  rx(VO.sb1),
  rx(VO.sb2, { diagnosegruppe: 'SB2', status: 'parsed' }),
  rx(VO.ps3, {
    rezept_typ: 'standard', is_blanko: false, diagnosegruppe: 'PS3', icd10: 'F32.1',
    heilmittel: '', gueltig_bis: '2026-03-30', status: 'parsed',
  }),
];

const diagnosegruppen = [
  { code: 'SB1', label: 'Erkrankungen der Wirbelsäule, Gelenke und Extremitäten', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 },
  { code: 'SB2', label: 'Erkrankungen der Wirbelsäule, Gelenke und Extremitäten (SPB)', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b', 'c'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 2 },
  { code: 'PS3', label: 'Wahnhafte und affektive Störungen', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 20, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 3 },
];

const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: [], bookings: [], booking_leistungen: [], podologie_behandlungen: [], diagnosegruppen })});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  t.prescriptions = t.prescriptions.map((r) => {
    const l = leadVon(r.patient_id);
    return {
      owner_id: OWNER, user_id: OWNER, patient_name: l.name, abrechnung_status: null,
      zuzahlung_befreit: false, hausbesuch: false, is_dringend: false,
      krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
      versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden',
      leads: l, prescription_sessions: [], ...r,
    };
  });
}
window.__e9a = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e9a = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

if (process.env.PROBE_BILD) mkdirSync(process.env.PROBE_BILD, { recursive: true });

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => {
  if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' });
};

/** Kein seitlicher Überlauf, Textkontrast mindestens 4,5:1. */
async function lesbar(page, ort, name) {
  await ort.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await ruhe(page, 200);
  const r = await ort.evaluate((e) => {
    const zahl = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const hell = ([a, b, c]) => {
      const [x, y, z] = [a, b, c].map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * x + 0.7152 * y + 0.7152 * 0 + 0.0722 * z;
    };
    const lagen = [];
    for (let p = e; p; p = p.parentElement) {
      const c = zahl(getComputedStyle(p).backgroundColor);
      if (c.length === 3 || c[3] > 0) lagen.push(c);
      if (c.length === 3 || c[3] === 1) break;
    }
    let grund = [255, 255, 255];
    for (const c of lagen.reverse()) { const a = c.length === 3 ? 1 : c[3]; grund = grund.map((g, i) => g * (1 - a) + c[i] * a); }
    const [h1, h2] = [hell(zahl(getComputedStyle(e).color)), hell(grund)].sort((x, y) => y - x);
    return {
      ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      raus: e.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
      kontrast: (h1 + 0.05) / (h2 + 0.05),
    };
  });
  assert.ok(r.ueber <= 1 && !r.raus, `${name}: seitlicher Überlauf ${JSON.stringify(r)}`);
  assert.ok(r.kontrast >= 4.5, `${name}: Kontrast ${r.kontrast.toFixed(2)}`);
}

async function lauf({ breite, theme, name }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite, hoehe: 900, theme, uhr: UHR, fixtureAnpassen });
  const { page } = app;
  const beobachtung = konsoleBeobachten(page);
  page.setDefaultTimeout(20000);

  const detail = page.locator('#vordDetailContent');
  let offen = false;
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    if (offen) {
      for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) {
        if (await page.locator(knopf).isVisible().catch(() => false)) {
          await page.locator(knopf).click();
          await ruhe(page, 300);
        }
      }
    }
    offen = true;
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor();
    await ruhe(page, 500);
  };

  // 1. SB1 mit Blanko: Karte/Detail + Prüfung ok
  await oeffne(VO.sb1);
  const blankoKarte = detail.locator('.blanko-budget-card').first();
  await blankoKarte.waitFor();
  const karteText = await blankoKarte.innerText();
  assert.match(karteText, /Blankoverordnung, gültig bis 22\.06\.2026/, `${name}: SB1 Gültig-bis fehlt`);
  assert.match(karteText, /Abrechnung folgt nach Freischaltung/, `${name}: SB1 Sperrsatz fehlt`);
  await lesbar(page, blankoKarte.locator('p').first(), `${name}/sb1-karte`);
  const detailText = await detail.innerText();
  assert.doesNotMatch(detailText, /Gültig bis \(Behandlungsbeginn\)/, `${name}: falscher Zusatz Behandlungsbeginn`);
  await page.locator('#rzPruefBtn').click();
  await ruhe(page, 400);
  const ergebnis1 = await page.locator('#rzPruefErgebnis').innerText();
  assert.match(ergebnis1, /Die Angaben passen zusammen/, `${name}: SB1 Prüfung nicht grün: ${ergebnis1}`);
  await bild(page, `${name}-1-sb1-blanko`);
  ok(`${name}: SB1 mit Blanko (Karte + Prüfung grün)`);

  // 2. SB2 mit Blanko: Blocker mit Klartext
  await oeffne(VO.sb2);
  await page.locator('#rzPruefBtn').click();
  await ruhe(page, 400);
  const ergebnis2 = page.locator('#rzPruefErgebnis');
  const text2 = await ergebnis2.innerText();
  assert.match(text2, /SB1, PS3 und PS4/, `${name}: SB2 Klartext fehlt: ${text2}`);
  assert.match(text2, /§ 125/, `${name}: SB2 §125-Hinweis fehlt: ${text2}`);
  await lesbar(page, ergebnis2.locator('.preflight-check-item.error').first(), `${name}/sb2-blocker`);
  await bild(page, `${name}-2-sb2-blanko`);
  ok(`${name}: SB2 mit Blanko (Blocker + Klartext)`);

  // 3. PS3 ohne Wort „BLANKOVERORDNUNG“ und ohne Angaben: Rücksprache vor Beginn
  await oeffne(VO.ps3);
  await page.locator('#rzPruefBtn').click();
  await ruhe(page, 400);
  const ergebnis3 = page.locator('#rzPruefErgebnis');
  const text3 = await ergebnis3.innerText();
  assert.match(text3, /Rücksprache/, `${name}: PS3 Rücksprache-Klartext fehlt: ${text3}`);
  assert.match(text3, /Unterschrift und Datum/, `${name}: PS3 Unterschrift/Datum fehlt: ${text3}`);
  await lesbar(page, ergebnis3.locator('.preflight-check-item.warning').first(), `${name}/ps3-ohne-wort`);
  await bild(page, `${name}-3-ps3-ohne-wort`);
  ok(`${name}: PS3 ohne Wort (Rücksprache-Klartext)`);

  // 4. Verordnet von (E11b), zuletzt: danach fragt die Maske nach ungespeicherten Änderungen
  const von = detail.getByLabel('Verordnet von');
  const vonHinweis = detail.locator('#rzVerordnerHinweis');
  await von.selectOption('zahnarzt');
  assert.match(await vonHinweis.innerText(), /keine Ergotherapie verordnen/);
  await lesbar(page, vonHinweis, `${name}/verordner`);
  await lesbar(page, von, `${name}/verordner-feld`);
  await bild(page, `${name}-4-verordner`);
  await von.selectOption('psychotherapeut');
  assert.equal(await vonHinweis.innerText(), '', `${name}: PS3 ist psychotherapeutisch zulässig`);
  await von.selectOption('arzt');
  assert.equal(await vonHinweis.innerText(), '');
  ok(`${name}: Verordnet von mit Hinweisen`);

  assert.deepEqual(app.protokoll.seitenfehler, [], `${name}: Seitenfehler`);
  assert.deepEqual(beobachtung.fehler, [], `${name}: Konsolenfehler`);
  await app.kontext.close();
}

const ALLE = [
  { breite: 1280, theme: 'hell',   name: '1280-hell' },
  { breite: 1280, theme: 'dunkel', name: '1280-dunkel' },
  { breite: 390,  theme: 'hell',   name: '390-hell' },
  { breite: 390,  theme: 'dunkel', name: '390-dunkel' },
];
const auswahl = (process.env.PROBE_BREITEN || '').split(',').map(s => s.trim()).filter(Boolean);
const laeufe = auswahl.length
  ? ALLE.filter(a => auswahl.includes(String(a.breite) + (a.theme === 'dunkel' ? 'd' : '')))
  : ALLE;

try {
  for (const l of laeufe) await lauf(l);
  console.log(`\nPASS  ${anzahl} Prüfungen (Ergo E9a Blankoverordnung, Port 8191)`);
} finally {
  await browser.close();
  await server.stop();
}

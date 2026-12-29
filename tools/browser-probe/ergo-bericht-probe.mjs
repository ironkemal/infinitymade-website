/**
 * Ergo, Scheibe E12, Browserprobe im echten Dashboard mit synthetischen Daten:
 *   1) Ergo-Bericht (v:2, art:'ergo'): Ziele aus Ergo-Befund, Fortsetzung nein/ja blendet Prognose/Aenderungsvorschlaege ein/aus, keine Preise.
 *   2) Blanko-Bericht (is_blanko): zeigt „Unvollstaendig“ mit Klartext (fehlende ZI).
 *   3) Nachtraegliche Anforderung (D-25): Hinweis auf Einvernehmen + Datum bei fehlendem Kreuz.
 *   4) Erinnerung bei letzten Terminen (D-23) im Ueberblick-Tab „Berichte“.
 * Aufruf: node tools/browser-probe/ergo-bericht-probe.mjs   (eigener Port 8212)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { baueErgoSnapshot, erzeugeErgoBerichtPdf } from '../../api-backend/lib/ergo-bericht.js';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8212';
const UHR = '2026-11-20T10:15:00+01:00';
const OWNER = '10000000-0000-4000-8000-000000000001';
const PAT = '20000000-0000-4000-8000-000000000001';
const ARZT = '70000000-0000-4000-8000-000000000001';
const VO = {
  standard: '50000000-0000-4000-8000-000000001201',
  blanko:   '50000000-0000-4000-8000-000000001202',
  ohneKreuz:'50000000-0000-4000-8000-000000001203',
};

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000002${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));

const sitzungen = (id, anzahlDone) => Array.from({ length: 10 }, (_, i) => ({
  id: `6${id.slice(1, -4)}${id.slice(-2)}${String(i + 1).padStart(2, '0')}`,
  owner_id: OWNER, prescription_id: id, session_number: i + 1, heilmittel_index: 0,
  status: i < anzahlDone ? 'done' : 'planned',
  done_at: i < anzahlDone ? `2026-10-${String(5 + i * 2).padStart(2, '0')}T09:00:00Z` : null,
  booking_id: null, created_at: '2026-10-01T08:00:00Z',
}));

const rxBase = (id, mehr = {}) => ({
  id, patient_id: PAT, lead_id: PAT, arzt_id: ARZT, therapie_bereich: 'ergo', status: 'in_therapy',
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
  heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'SB1', leitsymptomatik: '1000',
  icd10: 'S52.50', anzahl_einheiten: 10, behandlungseinheiten: null, frequenz: '2x wöchentlich',
  doppelbehandlung: false, behandlungsbeginn: '2026-10-05', gueltig_bis: null,
  ausstellungsdatum: '2026-10-01', entlassmanagement: false, entlassungsdatum: null,
  bericht_angefordert: true, bericht_status: 'offen', is_blanko: false,
  doctor_lanr: '123456601', doctor_bsnr: '987654321',
  updated_at: '2026-10-02T08:00:00Z', created_at: '2026-10-02T08:00:00Z', ...mehr,
});

const verordnungen = [
  rxBase(VO.standard),
  rxBase(VO.blanko, { is_blanko: true, heilmittel: 'BLANKOVERORDNUNG', frequenz: null }),
  rxBase(VO.ohneKreuz, { bericht_angefordert: false, bericht_status: 'offen' }),
];
const zeilen = [
  ...sitzungen(VO.standard, 8),   // 8 von 10 -> 2 Termine uebrig (vorletzter Termin -> D-23!)
  ...sitzungen(VO.blanko, 2),
  ...sitzungen(VO.ohneKreuz, 3),
];

const ergoBefunde = [{
  id: 'bef-e12-1',
  prescription_id: VO.standard,
  fachbereich: 'ergo',
  befundart: 'zwischen',
  befund_datum: '2026-11-10',
  ist_aktuell: true,
  daten: {
    bericht: {
      betaetigungsprobleme: ['Brot schmieren'],
      ziele: [{ text: 'Brot selbst schmieren', erreicht: 'teilweise' }],
    },
  },
}];

const einschub = `
Object.assign(tabellen, ${JSON.stringify({
  prescriptions: verordnungen,
  prescription_sessions: zeilen,
  therapieberichte: [],
  bookings: [],
  booking_leistungen: [],
  podologie_behandlungen: [],
  diagnosegruppen: [{ code: 'SB1', label: 'Erkrankungen der Wirbelsäule', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 }],
})});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const nackt = t.prescriptions.map((r) => {
    const l = leadVon(r.patient_id);
    return { owner_id: OWNER, user_id: OWNER, patient_name: l.name, rezept_typ: 'standard', is_lhb_bvb: false, rezeptart: 'kassen',
      abrechnung_status: null, zuzahlung_befreit: false, hausbesuch: false, is_dringend: false,
      krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
      versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden', leads: l, ...r };
  });
  t.prescription_sessions = t.prescription_sessions.map((s) => ({ ...s, bookings: null, prescriptions: nackt.find((r) => r.id === s.prescription_id) || null }));
  t.prescriptions = nackt.map((r) => ({ ...r, prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id) }));
}
window.__e12 = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  assert.ok(neu.includes('window.__e12 = true'), 'Fixture-Anker fehlt');
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

async function lauf({ breite, theme, name }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite, hoehe: 900, uhr: UHR, fixtureAnpassen, theme });
  const { page } = app;
  const beobachtung = konsoleBeobachten(page);
  page.setDefaultTimeout(20000);

  /** @type {any[]} */
  const gesendeteAnfragen = [];
  await page.route('**/dokument/therapiebericht', async (route) => {
    const body = route.request().postDataJSON();
    gesendeteAnfragen.push(body);
    const rx = verordnungen.find((r) => r.id === body.prescription_id) || verordnungen[0];
    const snap = baueErgoSnapshot({
      profil: { business_name: 'Ergo Praxis Muster', sector: 'ergotherapie' },
      rx,
      lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1965-03-14' },
      arzt: { arzt_name: 'Dr. med. Erfunden', email: 'arzt@example.invalid' },
      sitzungen: zeilen.filter((s) => s.prescription_id === rx.id),
      ergoBefunde,
      angaben: body.angaben || {},
    });
    if (body.aktion === 'vorgaben') {
      return route.fulfill({ json: { snapshot: snap } });
    }
    const pdf = await erzeugeErgoBerichtPdf({ snapshot: snap, art: body.art, verlauf: body.verlauf, datum: '2026-11-20' });
    return route.fulfill({ json: { pdf_base64: pdf.toString('base64'), dateiname: 'Therapiebericht_2026-11-20.pdf' } });
  });

  const oeffneVo = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    const closeBtn = page.locator('#vordDetailClose');
    if (await closeBtn.isVisible().catch(() => false)) { await closeBtn.click(); await ruhe(page, 300); }
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await page.locator('#vordDetailContent #rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await page.locator('#vordDetailContent [data-tb-neu]').waitFor();
    await ruhe(page, 300);
  };

  // 1) Standard Ergo-Bericht
  await oeffneVo(VO.standard);
  await page.locator('#vordDetailContent [data-tb-neu]').click();
  await page.locator('#ebTitel').waitFor();
  await page.getByText('Angaben werden geladen').waitFor({ state: 'detached' });
  const modalText = await page.locator('.modal-overlay').last().innerText();
  assert.match(modalText, /Brot selbst schmieren/);
  assert.match(modalText, /teilweise/);
  assert.doesNotMatch(modalText, /1,25|€|EUR/, `${name}: keine Preise im Bericht`);
  assert.equal(await page.locator('[data-eb-fortsetzung-details]').isHidden(), true, `${name}: Prognose bei Nein versteckt`);
  await page.locator('[name="ebFortsetzung"][value="ja"]').check();
  assert.equal(await page.locator('[data-eb-fortsetzung-details]').isVisible(), true, `${name}: Prognose bei Ja sichtbar`);
  await page.locator('[data-eb="verlauf"]').fill('Gute Entwicklung der Feinmotorik.');
  await page.locator('[data-eb="prognose"]').fill('Zielerreichung in 6 Einheiten erwartet.');
  await page.locator('[data-tb-aktion="vorschau"]').click();
  await ruhe(page, 400);
  const vorschauReq = gesendeteAnfragen.find((a) => a.aktion === 'vorschau');
  assert.equal(vorschauReq?.vorlage, 'ergo');
  assert.equal(vorschauReq?.angaben?.fortsetzung_noetig, true);
  assert.equal(vorschauReq?.angaben?.prognose, 'Zielerreichung in 6 Einheiten erwartet.');
  await page.locator('.modal-overlay [data-tb-zu]').last().click();
  // Falls Rueckfrage erscheint, verwerfen bestaetigen
  const verwerfen = page.getByRole('button', { name: /Verwerfen|Ja/i }).last();
  if (await verwerfen.isVisible().catch(() => false)) await verwerfen.click();
  await ruhe(page, 300);
  ok(`${name}: Ergo-Bericht (Befundziele, Fortsetzung nein/ja, Vorschau v:2, keine Preise)`);

  // 2) Blanko-Bericht (unvollstaendig mit Klartext)
  await oeffneVo(VO.blanko);
  await page.locator('#vordDetailContent [data-tb-neu]').click();
  await page.locator('[data-eb-blanko-status]').waitFor();
  const blankoText = await page.locator('[data-eb-blanko-status]').innerText();
  assert.match(blankoText, /Unvollständig/i);
  assert.match(blankoText, /Zeitintervalle fehlen/i);
  await page.locator('.modal-overlay [data-tb-zu]').last().click();
  await ruhe(page, 300);
  ok(`${name}: Blanko-Bericht meldet Unvollständig mit Klartext`);

  // 3) D-25 Hinweis ohne Kreuz
  await oeffneVo(VO.ohneKreuz);
  await page.locator('#vordDetailContent [data-tb-neu]').click();
  await page.locator('[data-eb-d25]').waitFor();
  assert.match(await page.locator('[data-eb-d25]').innerText(), /Einvernehmen/);
  await page.locator('.modal-overlay [data-tb-zu]').last().click();
  await ruhe(page, 300);
  ok(`${name}: D-25 Hinweis bei fehlendem Kreuz`);

  assert.deepEqual(app.protokoll.seitenfehler, [], `${name}: Seitenfehler`);
  assert.deepEqual(beobachtung.fehler, [], `${name}: Konsolenfehler`);
  await app.kontext.close();
}

async function laufUeberblick({ breite, theme, name }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'alt', breite, hoehe: 900, uhr: UHR, fixtureAnpassen, theme });
  const { page } = app;
  const beobachtung = konsoleBeobachten(page);
  page.setDefaultTimeout(20000);

  await wechsle(page, 'ueberblick');
  await ruhe(page, 900);
  const berichteTab = page.locator('#ublDeadlineFilters [data-ubl-frist-filter="berichte"]');
  await berichteTab.waitFor();
  await berichteTab.click();
  await ruhe(page, 400);
  const listeText = await page.locator('#ublDeadlinesList').innerText();
  assert.match(listeText, /Bericht fällig/);
  assert.match(listeText, /Vorletzter Termin/);
  ok(`${name}: D-23 Erinnerung bei letzten Terminen im Überblick`);

  assert.deepEqual(app.protokoll.seitenfehler, [], `${name}: Seitenfehler`);
  assert.deepEqual(beobachtung.fehler, [], `${name}: Konsolenfehler`);
  await app.kontext.close();
}

const rot = /** @type {string[]} */ ([]);
try {
  for (const cfg of [
    { breite: 1280, theme: 'hell', name: '1280-hell' },
    { breite: 1280, theme: 'dunkel', name: '1280-dunkel' },
  ]) {
    await lauf(cfg).catch((e) => rot.push(`${cfg.name}: ${e.message}`));
  }
  await laufUeberblick({ breite: 1280, theme: 'hell', name: '1280-hell-ueberblick' }).catch((e) => rot.push(`ueberblick: ${e.message}`));
} finally {
  await browser.close();
  await server.stop();
}
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
if (rot.length) process.exitCode = 1;

/** Offene Posten (Ops #419, Restplan Schritt 5) am echten Dashboard mit gemischtem Testbestand.
 *  A  Kachel, Liste, Startseite und Auswertung zeigen dieselbe Summe (260,72 €). Die Antworten rechnet der echte Server-Code.
 *  B  „Zahlung buchen“ je Art: Rechnung → Zahlungseingang, Zuzahlung → Restbetrag, Ausfall → Kassieren + Status.
 *  C  Filter, Hinweis auf nicht berechenbare Verordnungen, kein seitliches Überlaufen am Handy.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/offene-posten-probe.mjs */
import { ID, bestand, db } from '../../api-backend/billing/offene-posten/testbestand.js';
import { ladeOffenePosten, offeneSummen } from '../../api-backend/billing/offene-posten/offene-posten.js';
import { API_ANTWORTEN, oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '0';
process.env.REDESIGN_SEKTOR = 'physiotherapy';
const SUMME = '260,72 €';
const stand = await ladeOffenePosten({ supabase: db(bestand()), tenantId: 'o', heute: '2026-12-14' });
const summen = offeneSummen(stand.posten);
const statistik = { ...API_ANTWORTEN['/api/billing/statistik']({ szenario: 'voll' }),
  offene_zuzahlungen: summen.zuzahlung.anzahl, offene_zuzahlungen_summe: summen.zuzahlung.summe, offene_rechnungen: summen.rechnung.anzahl, offene_rechnungen_summe: summen.rechnung.summe,
  offen_gesamt_summe: summen.gesamt.summe, zuzahlungen_ungeklaert: stand.ungeklaert.length, zuzahlung_extern: false, ausfallrechnungen: { offen: summen.ausfall.anzahl, offen_summe: summen.ausfall.summe, bezahlt: 0 } };

const server = await starteServer(); const browser = await starteBrowser();
const fehler = []; let geprueft = 0; let sauber = true;
const pruefe = (name, ok, info) => { geprueft++; if (!ok) fehler.push(info === undefined ? name : `${name}: ${JSON.stringify(info)}`); };

for (const breite of [1440, 390]) {
  const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: breite === 390 ? 'dunkel' : 'hell', szenario: 'voll', breite, rolle: 'owner', design: 'alt' });
  page.setDefaultTimeout(6000);
  const konsole = konsoleBeobachten(page);
  const rufe = [];
  await page.route('**/api/billing/**', async (route) => {
    const req = route.request(); const pfad = new URL(req.url()).pathname;
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (pfad.endsWith('/billing/offene-posten')) return json({ posten: stand.posten, summen, ungeklaert: stand.ungeklaert.length, zuzahlung_extern: false, nur_eigene_standorte: false, mehrere_standorte: false });
    if (pfad.endsWith('/billing/statistik')) return json(statistik);
    if (req.method() !== 'GET') { rufe.push([req.method(), pfad.replace(/.*\/billing/, ''), req.postDataJSON()]); return json({ ok: true, beleg_nr: 7 }); }
    if (pfad.endsWith('/zahlungen')) return json({ rechnung: { id: ID(1), invoice_number: 'RE-1', total_patient: 100 }, zahlungen: [], bereits_gebucht: 40, offen: 60, konten: [{ code: '1200', label: 'Bank', kategorie: 'ueberweisung', aktiv: true }] });
    return route.fallback();
  });
  const bild = async (name) => { if (process.env.PROBE_BILDER) await page.screenshot({ path: `${process.env.PROBE_BILDER}/op-${breite}-${name}.png`, fullPage: false }); };
  try {
    await wechsle(page, 'rechnungen'); await page.locator('#offenePostenInhalt table').waitFor();
    const liste = await page.locator('#offenePosten').innerText();
    pruefe(`${breite} A Liste`, liste.includes(SUMME), liste.slice(0, 80));
    pruefe(`${breite} C Hinweis nicht berechenbar`, /Bei 1 Verordnung lässt sich/.test(liste));
    pruefe(`${breite} Zeilen`, await page.locator('[data-op-zahlung]').count() === 7);
    await bild('liste');
    const knopf = await page.locator('[data-op-zahlung]').first().boundingBox();
    pruefe(`${breite} C Knopf sichtbar`, !!knopf && knopf.x + knopf.width <= breite, knopf);
    const ueber = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    pruefe(`${breite} C kein seitliches Überlaufen`, ueber <= 1, ueber);
    await page.click('#offenePosten [data-chip="zuzahlung"]');
    pruefe(`${breite} C Filter`, await page.locator('[data-op-zahlung]').count() === 3 && (await page.locator('#offenePosten').innerText()).includes('40,72 €'));
    await page.click('#offenePosten [data-chip="alle"]');

    await wechsle(page, 'statistik'); await ruhe(page, 400);
    pruefe(`${breite} A Auswertung`, (await page.locator('#statOffeneZuz').innerText()) === SUMME, await page.locator('#statOffeneZuz').innerText());
    pruefe(`${breite} A Auswertung Teile`, (await page.locator('#statOffeneZuzSub').innerText()) === '3 Rechnungen · 3 Zuzahlungen · 1 Ausfallrechnung · 1 nicht berechenbar', await page.locator('#statOffeneZuzSub').innerText());
    await bild('auswertung');
    await wechsle(page, 'ueberblick'); await ruhe(page, 900);
    const kachelText = await page.locator('[data-ubl-focus="rechnungen"]').first().innerText();
    pruefe(`${breite} A Kachel`, /Offene Posten/i.test(kachelText) && kachelText.includes(SUMME), kachelText);
    const seite = await page.locator('#panel-overview').innerText();
    pruefe(`${breite} A „Offen gesamt“ auf derselben Seite`, new RegExp(`Offen gesamt\\s*${SUMME}`, 'i').test(seite), seite.match(/Offen gesamt\s*\S+/i)?.[0]);
    await bild('ueberblick');

    if (breite === 1440) {
      await wechsle(page, 'rechnungen'); await page.locator('#offenePostenInhalt table').waitFor();
      await page.click(`[data-op-zahlung="ausfall:${ID(21)}"]`); await page.click('#_kassierenModal .zahlart-chip[data-zahlart="bar"]'); await ruhe(page, 400);
      pruefe('B Ausfall', JSON.stringify(rufe[0]) === JSON.stringify(['PATCH', `/ausfall/${ID(21)}/status`, { status: 'bezahlt', zahlart: 'bar' }]), rufe);
      await page.click(`[data-op-zahlung="zuzahlung:${ID(102)}"]`);
      const dialog = await page.locator('#_kassierenModal').innerText();
      pruefe('B Zuzahlung: Restbetrag', dialog.includes('8,88 €'), dialog);
      await page.locator('#_kassPrint').uncheck(); await page.click('#_kassierenModal .zahlart-chip[data-zahlart="bar"]'); await ruhe(page, 400);
      const b = rufe.find((r) => r[1] === '/belegliste');
      pruefe('B Zuzahlung: Beleg', b?.[2]?.amount_eur === 8.88 && b?.[2]?.prescription_id === ID(102), b);
      await page.click(`[data-op-zahlung="rechnung:${ID(1)}"]`); await ruhe(page, 400);
      pruefe('B Rechnung: Dialog mit Rest', /60,00/.test(await page.evaluate(() => document.body.innerText + [...document.querySelectorAll('input')].map((i) => i.value).join(' '))));
      await bild('zahlung');
    }
  } catch (e) { fehler.push(`${breite} ABBRUCH ` + String(e.message).split('\n').slice(0, 4).join(' | ')); await bild('abbruch'); }
  sauber = konsoleAuswerten(konsole, 'offene-posten') && sauber;
  await kontext.close().catch(() => {});
}
await browser.close(); await server.stop?.();
console.log(JSON.stringify({ probe: 'offene-posten', geprueft, fehler }));
process.exit(fehler.length || !sauber ? 1 : 0);

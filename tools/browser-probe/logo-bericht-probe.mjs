/** Berichte der Logopädie (Anhang A und C) im echten Dashboard mit erfundenen Daten (S9d-vorab): Maske in beiden Designs,
 *  Wechsel ohne Verlust, Dokumentation einfügen samt Ladefehler, Doppelklick, fehlendes Recht, Schließen, Physio unverändert.
 *  Aufruf: node tools/browser-probe/logo-bericht-probe.mjs   (eigener Port 8342, PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { baueLogoSnapshot } from '../../api-backend/lib/logo-bericht.js';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8342';
const OWNER = '10000000-0000-4000-8000-000000000001';
const KIND = '50000000-0000-4000-8000-000000000001', ERW = '50000000-0000-4000-8000-000000000002';
const RX = {
  [KIND]: { therapie_bereich: 'stimme', diagnosegruppe: 'SP1', icd10: 'F80.1', diagnose_freitext: 'Expressive Sprachstörung', heilmittel: 'Sprech- und Sprachtherapie: Einzel 45 Min', heilmittel_position: '33103',
    heilmittel_items: [], anzahl_einheiten: 10, frequenz: '1-2x wöchentlich', hausbesuch: true, bericht_angefordert: true, doppelbehandlung: false, ausstellungsdatum: '2026-10-01' },
  [ERW]: { therapie_bereich: 'stimme', diagnosegruppe: 'SP5', icd10: 'R47.0', diagnose_freitext: 'Aphasie nach Schlaganfall', heilmittel: 'Sprech- und Sprachtherapie', heilmittel_position: null,
    heilmittel_items: [], anzahl_einheiten: 20, frequenz: '2x wöchentlich', hausbesuch: false, bericht_angefordert: false, doppelbehandlung: false, ausstellungsdatum: '2026-09-15' },
};
const PERSON = { [KIND]: { first_name: 'Mia', last_name: 'Muster', geburtsdatum: '2021-03-04', krankenkasse: 'Testkasse Nord' }, [ERW]: { first_name: 'Hans', last_name: 'Beispiel', geburtsdatum: '1956-07-08', krankenkasse: 'Testkasse Süd' } };
const ARZT = { arzt_name: 'Dr. Erfunden', praxis_name: 'Praxis Beispiel', email: 'arzt@example.invalid', fax: '030 111111', telefon: '030 111110' };
const NOTIZ = 'Lautbildung /k/ in Silben geübt';

/** Attrappe: Notizen nur zu dieser Verordnung, und auf Wunsch ein Ladefehler beim Lesen der Notizen. */
const einschub = `
const rxNeu = ${JSON.stringify(RX)};
for (const rx of tabellen.prescriptions) if (rxNeu[rx.id]) Object.assign(rx, rxNeu[rx.id]);
tabellen.therapieberichte = [];
tabellen.behandlungsnotizen = [
  { id: 'n1', eintrag_id: 'n1', version: 1, ist_aktuell: true, owner_id: '${OWNER}', lead_id: tabellen.prescriptions[0].patient_id, prescription_id: '${KIND}', text: ${JSON.stringify(NOTIZ)}, kategorie: 'behandlung', datum: '2026-10-06', created_at: '2026-10-06T09:00:00Z' },
  { id: 'n2', eintrag_id: 'n2', version: 1, ist_aktuell: true, owner_id: '${OWNER}', lead_id: tabellen.prescriptions[0].patient_id, prescription_id: 'andere', text: 'Gehört zu einer anderen Verordnung', kategorie: 'behandlung', datum: '2026-10-07', created_at: '2026-10-07T09:00:00Z' },
];
window.__rsAntwort = ({ tabelle }) => {
  if (tabelle === 'behandlungsnotizen' && window.__notizFehler) return { data: null, error: { message: 'synthetisch' } };
};
`;
const anpassen = (/** @type {string} */ f, sektor = 'logopaedie') => {
  const neu = f.replace("sector: 'podologie'", `sector: '${sektor}'`).replace('const wertAn = ', `${sektor === 'logopaedie' ? einschub : einschub.replaceAll("'stimme'", "'physio'").replaceAll('"stimme"', '"physio"')}\nconst wertAn = `);
  assert.ok(neu.includes('window.__rsAntwort = ({ tabelle })') && neu.includes(`sector: '${sektor}'`), 'Fixture-Anker fehlt');
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const F = '.lb-fenster';

/** @param {any} o */
async function seite(o) {
  /** @type {any[]} */
  const post = [];
  /** Antwort auf alles außer „vorgaben"; eine Probe kann sie austauschen. @type {{ antwort: (b: any) => any }} */
  const stand = { antwort: (b) => ({ json: { ok: true, bericht_id: b.bericht_id, passwort: '123456', empfaenger: b.an_email, arzt: ARZT, gesendet: true } }) };
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', breite: 1280, hoehe: 900, ...o, fixtureAnpassen: (/** @type {string} */ f) => anpassen(f, o.sektor) });
  app.page.setDefaultTimeout(8000);
  await app.page.route('**/api/dokument/therapiebericht', async (/** @type {any} */ r) => {
    const b = r.request().postDataJSON(); post.push(b);
    if (b.aktion !== 'vorgaben') { await new Promise((f) => setTimeout(f, 150)); return r.fulfill(stand.antwort(b)); }
    if (o.ohneRecht) return r.fulfill({ status: 403, json: { error: 'Für diesen Bericht brauchen Sie das Recht auf die Dokumentation.', code: 'KEIN_RECHT' } });
    const s = baueLogoSnapshot({ vorlage: 'anhang_c', angaben: { anforderer: 'arzt' }, profil: {}, arzt: ARZT, rx: RX[b.prescription_id], lead: PERSON[b.prescription_id], sitzungen: b.prescription_id === KIND ? ['2026-10-06', '2026-10-13'].map((t) => ({ status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0 })) : [] });
    return r.fulfill({ json: { patient: s.patient, arzt: s.arzt, verordnung: s.verordnung, erbracht: s.erbracht } });
  });
  return Object.assign(app, { post, stand, beobachtung: konsoleBeobachten(app.page, { erlaubt: [{ muster: /Failed to load resource.*(403|409|502)/, grund: 'gewollte Ablehnung der Attrappe' }] }) });
}
const zu = async (/** @type {any} */ app, /** @type {string} */ was) => {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
};
/** Über die Verordnungsliste ins Detail, dort auf „Bericht erstellen". */
async function oeffne(/** @type {any} */ page, /** @type {string} */ id, fenster = F) {
  await wechsle(page, 'verordnungen');
  await page.locator(`#panel-verordnungen [data-vord-id="${id}"]`).first().click();
  await page.locator('#panel-verordnungen [data-ga-akt="oeffnen"]').first().click();
  await page.locator('#vordDetailContent [data-tb-neu]').click();
  await page.locator(fenster).waitFor();
  await ruhe(page, 200);
}
const vorlage = (/** @type {any} */ page, /** @type {string} */ v) => page.locator(`${F} input[name="lbVorlage"][value="${v}"]`).check();
const feld = (/** @type {any} */ page, /** @type {string} */ n) => page.locator(`${F} [data-lb="${n}"]`);

/** Überlauf, Tippflächen, Beschriftungen und Kontrast im Fenster. @param {any} page @param {string} name */
async function pruefe(page, name) {
  const r = await page.evaluate((/** @type {string} */ sel) => {
    const box = /** @type {HTMLElement} */ (document.querySelector(sel)), rand = document.documentElement.clientWidth;
    const da = (/** @type {Element} */ e) => e.getClientRects().length > 0;
    const c = /** @type {any} */ (document.createElement('canvas').getContext('2d', { willReadFrequently: true }));
    const lum = (/** @type {any} */ [r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const kontrast = (/** @type {Element} */ e) => {
      const kette = []; for (let n = /** @type {Element | null} */ (e); n; n = n.parentElement) kette.unshift(getComputedStyle(n).backgroundColor);
      c.fillStyle = '#fff'; c.fillRect(0, 0, 1, 1); for (const f of kette) { c.fillStyle = f; c.fillRect(0, 0, 1, 1); }
      const h = lum(c.getImageData(0, 0, 1, 1).data); c.fillStyle = getComputedStyle(e).color; c.fillRect(0, 0, 1, 1); const v = lum(c.getImageData(0, 0, 1, 1).data);
      return (Math.max(h, v) + 0.05) / (Math.min(h, v) + 0.05);
    };
    const ziele = [...box.querySelectorAll('button, .lb-wahl, input:not([type=radio]):not([type=checkbox]), textarea, select')].filter(da);
    const texte = [...box.querySelectorAll('label, legend, p, dt, dd, button, .modal-title, input, textarea, select')].filter((e) => da(e) && !(/** @type {any} */ (e).disabled));
    return {
      ueber: document.documentElement.scrollWidth - rand, innen: [...box.querySelectorAll('*')].filter((e) => da(e) && (e.getBoundingClientRect().right > rand + 1 || (e.matches('button') && e.scrollWidth > e.clientWidth))).length,
      klein: ziele.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => `${Math.round(e.getBoundingClientRect().height)} ${e.outerHTML.slice(0, 90)}`),
      stumm: [...box.querySelectorAll('input, textarea, select')].filter(da).filter((e) => !(/** @type {any} */ (e).labels?.length)).length,
      blass: texte.map((e) => [Math.round(kontrast(e) * 100) / 100, (e.textContent || e.outerHTML).trim().slice(0, 40)]).filter(([k]) => k < 4.5), anzahl: ziele.length,
    };
  }, F);
  assert.ok(r.anzahl > 10, `${name}: Maske ist gezeichnet`);
  assert.deepEqual({ ueber: r.ueber > 1, innen: r.innen, klein: r.klein, stumm: r.stumm, blass: r.blass }, { ueber: false, innen: 0, klein: [], stumm: 0, blass: [] }, name);
}
/** Das Fenster in voller Höhe. */
async function bild(/** @type {any} */ page, /** @type {string} */ name) {
  if (!process.env.PROBE_BILD) return;
  const alt = page.viewportSize();
  await page.setViewportSize({ width: alt.width, height: 3200 });
  await page.locator(`${F} [data-tb-body]`).evaluate((/** @type {HTMLElement} */ e) => { e.scrollTop = 0; });
  await page.locator(F).screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' });
  await page.setViewportSize(alt);
}

/** @param {{ breite: number, theme: string, design: string }} o */
async function maske(o) {
  const name = `maske-${o.breite}-${o.theme}-${o.design}`, app = await seite(o), { page } = app;
  await oeffne(page, KIND);
  assert.match(await page.locator(`${F} [data-lb-kreuz]`).innerText(), /Hier ist er angekreuzt/);
  assert.equal(await feld(page, 'einzel_minuten').inputValue(), '45');
  assert.equal(await page.locator(`${F} [data-lb-an="hausbesuch"]`).isChecked(), true);
  assert.equal(await feld(page, 'ziele').isVisible(), false);
  await feld(page, 'therapeutische_diagnose').fill('Phonologische Störung');
  await page.locator(`${F} [data-lb-empf="wiedervorstellung"]`).check();
  await feld(page, 'wiedervorstellung').fill('nach 10 Einheiten');
  await pruefe(page, `${name} A`); await bild(page, `${name}-A`);
  // Ende empfohlen, rechte Spalte noch gefüllt: Hinweis, geleert wird nur auf Klick
  const beides = page.locator(`${F} [data-lb-beides]`);
  assert.equal(await beides.isVisible(), false);
  await page.locator(`${F} [data-lb-empf="beendigung"]`).check(); await beides.waitFor();
  assert.equal(await feld(page, 'einzel_minuten').inputValue(), '45', 'nichts still gelöscht');
  await page.locator(`${F} [data-lb-empf="fortfuehrung"]`).check(); assert.equal(await beides.isVisible(), false);
  await page.locator(`${F} [data-lb-empf="fortfuehrung"]`).uncheck(); await beides.waitFor();
  await pruefe(page, `${name} Hinweis`); await bild(page, `${name}-A-hinweis`);
  await page.locator(`${F} [data-lb-leeren]`).click();
  assert.equal(await beides.isVisible(), false);
  for (const n of ['einzel_minuten', 'gruppe_minuten', 'frequenz']) assert.equal(await feld(page, n).inputValue(), '');
  assert.equal(await page.locator(`${F} [data-lb-an="hausbesuch"]`).isChecked(), false);
  assert.equal(await feld(page, 'einzel_minuten').evaluate((/** @type {Element} */ e) => e === document.activeElement), true, 'Fokus bleibt im Fenster');
  assert.equal(await feld(page, 'therapeutische_diagnose').inputValue(), 'Phonologische Störung');
  await vorlage(page, 'anhang_c');
  assert.equal(await beides.isVisible(), false);
  assert.match(await page.locator(`${F} .lb-auto`).innerText(), /2 \(diese Verordnung\)/); assert.doesNotMatch(await page.locator(`${F} .lb-auto`).innerText(), /Hausbesuch|1-2x/);
  await feld(page, 'ziele').fill('Verständliche Äußerungen');
  assert.equal(await feld(page, 'frequenz').isVisible(), false);
  await pruefe(page, `${name} C`); await bild(page, `${name}-C`);
  await vorlage(page, 'anhang_a');
  assert.equal(await feld(page, 'therapeutische_diagnose').inputValue(), 'Phonologische Störung');
  assert.equal(await feld(page, 'wiedervorstellung').inputValue(), 'nach 10 Einheiten');
  await vorlage(page, 'anhang_c');
  assert.equal(await feld(page, 'ziele').inputValue(), 'Verständliche Äußerungen');
  // Schließen fragt nach
  await page.locator(`${F} [data-tb-zu]`).click();
  await page.locator('#confirmModal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#confirmModal').waitFor({ state: 'hidden' });
  assert.equal(await feld(page, 'ziele').inputValue(), 'Verständliche Äußerungen');
  ok(`${name}: beide Vorlagen, Wechsel ohne Verlust, Rückfrage beim Schließen, Tippflächen und Kontrast`);
  await zu(app, name);
}

async function ablaeufe() {
  // Dokumentation: Ladefehler sichtbar, danach nur diese Verordnung; dann Doppelklick auf Senden
  let app = await seite({}); let { page } = app;
  await oeffne(page, KIND);
  const status = page.locator(`${F} [data-lb-doku-status]`), verlauf = page.locator(`${F} [data-lb-verlauf]`);
  await page.evaluate(() => { /** @type {any} */ (window).__notizFehler = true; });
  await page.locator(`${F} [data-lb-doku]`).click();
  await status.getByText('konnte nicht geladen werden').waitFor();
  assert.equal(await verlauf.inputValue(), '');
  await page.evaluate(() => { /** @type {any} */ (window).__notizFehler = false; });
  await page.locator(`${F} [data-lb-doku]`).click();
  await status.getByText('Eingefügt').waitFor();
  assert.match(await verlauf.inputValue(), new RegExp(NOTIZ)); assert.doesNotMatch(await verlauf.inputValue(), /anderen Verordnung/);
  await vorlage(page, 'anhang_c');
  await feld(page, 'anforderer').selectOption('md');
  assert.equal(await page.locator(`${F} [data-lb-mail]`).inputValue(), '', 'Arztadresse bleibt nicht für den Medizinischen Dienst stehen');
  await page.locator(`${F} [data-lb-mail]`).fill('md@example.invalid'); await feld(page, 'anforderer_name').fill('Medizinischer Dienst Testland');
  await page.locator(`${F} [data-tb-aktion="mail"]`).dblclick();
  await page.locator(F).getByText('Vom Mailserver angenommen').waitFor();
  let gesendet = app.post.filter((/** @type {any} */ b) => b.aktion === 'mail');
  assert.equal(gesendet.length, 1); assert.equal(gesendet[0].vorlage, 'anhang_c'); assert.equal(gesendet[0].an_email, 'md@example.invalid');
  assert.doesNotMatch(await page.locator(F).innerText(), /Arzt anrufen/, 'Passwort gehört nicht an die Arztpraxis');
  await bild(page, 'ergebnis-mail');
  ok('Dokumentation mit Ladefehler, nur diese Verordnung; Doppelklick sendet einmal'); await zu(app, 'Mail');

  // Ablehnung lässt den Text stehen, die Wiederholung nutzt dieselbe Kennung
  app = await seite({}); page = app.page;
  await oeffne(page, ERW);
  assert.match(await page.locator(`${F} [data-lb-kreuz]`).innerText(), /kein Kreuz erfasst/);
  assert.equal(await feld(page, 'einzel_minuten').inputValue(), ''); await page.locator(`${F} [data-lb-zeit]`).waitFor();
  await verlaufVon(page).fill('Benennen verbessert');
  app.stand.antwort = () => ({ status: 502, json: { error: 'Versand fehlgeschlagen. Der Bericht wurde nicht gespeichert.' } });
  await page.locator(`${F} [data-tb-aktion="mail"]`).click();
  await page.locator(`${F} [data-lb-fehler]`).getByText('Versand fehlgeschlagen').waitFor();
  assert.equal(await verlaufVon(page).inputValue(), 'Benennen verbessert');
  await pruefe(page, 'Fehlermeldung'); await bild(page, 'fehler-senden');
  await page.locator(`${F} [data-tb-aktion="mail"]`).click(); await ruhe(page, 400);
  gesendet = app.post.filter((/** @type {any} */ b) => b.aktion === 'mail');
  assert.equal(gesendet.length, 2); assert.equal(gesendet[0].bericht_id, gesendet[1].bericht_id);
  ok('Fehler beim Senden: Text bleibt, zweite Anfrage mit derselben Kennung; ohne Zeitangabe bleiben die Minuten leer'); await zu(app, 'Fehler');

  app = await seite({ ohneRecht: true }); page = app.page;
  await oeffne(page, KIND);
  await page.locator(`${F} [data-lb-fehler]`).getByText('Recht auf die Dokumentation').waitFor();
  assert.equal(await page.locator(`${F} [data-tb-aktion]:visible`).count(), 0);
  await bild(page, 'ohne-recht');
  ok('ohne Recht: Meldung, keine Knöpfe, keine Daten'); await zu(app, 'Recht');

  app = await seite({ sektor: 'physiotherapie' }); page = app.page;
  await oeffne(page, KIND, '[data-tb-body]');
  assert.equal(await page.locator(F).count(), 0); assert.equal(app.post.length, 0);
  ok('Physio: bisheriges Fenster'); await zu(app, 'Physio');
}
const verlaufVon = (/** @type {any} */ page) => page.locator(`${F} [data-lb-verlauf]`);

try {
  const lauf = [];
  for (const breite of [390, 1280]) for (const theme of ['hell', 'dunkel']) for (const design of ['neu', 'alt']) lauf.push(...await Promise.allSettled([maske({ breite, theme, design })]));
  lauf.push(...await Promise.allSettled([ablaeufe()]));
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(/** @type {any} */ (r).reason?.stack || /** @type {any} */ (r).reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }

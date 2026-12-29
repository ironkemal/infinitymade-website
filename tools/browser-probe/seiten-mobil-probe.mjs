/** Übrige Seiten am Handy (Kemal 26.12.2026): Einstellungen als Liste und Seite, Seltenes nur zur Ansicht, Listen statt Tabellen.
 *  Synthetische App ohne Login. Eine JSON-Zeile, Exit 1 bei Abweichung. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18767';
const server = await starteServer(), browser = await starteBrowser(), erg = [];
const sichtbar = (p, s) => p.locator(s).first().isVisible();
const titel = (p) => p.locator('.px-mobil-seite').textContent();
const passt = async (p, wo) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${wo}: ragt nicht heraus`);
const zurueck = async (p) => { await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 300); };
async function auf(rolle, breite, hoehe, theme) {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme, szenario: 'voll', breite, hoehe, rolle, design: 'neu' }), p = n.page;
  const konsole = konsoleBeobachten(p);
  if (breite < 1000) await p.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary' }); dispatchEvent(new Event('resize')); });
  return { n, p, name: `${rolle}-${breite}`, ende: async (w) => { assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole, ...konsole.fehler], [], w); erg.push(w); await n.kontext.close(); } };
}
async function einstellungen(rolle, breite, hoehe, theme) {
  const { p, name, ende } = await auf(rolle, breite, hoehe, theme), telefon = breite < 600;
  await wechsle(p, 'settings'); await ruhe(p, 600);
  const zeilen = p.locator('.em-liste .px-blatt-zeile'), zeile = (t) => zeilen.filter({ hasText: t }).first();
  assert.ok(await sichtbar(p, '.em-liste'), `${name}: Liste`); assert.equal(await p.locator('#panel-settings .settings-section').filter({ visible: true }).count(), 0, `${name}: kein Bereich offen`);
  assert.equal(await zeilen.count(), await p.locator('.einst-nav-eintrag:not([data-bereich=""])').count(), `${name}: gleiche Bereiche wie am Rechner`);
  await zeile('Mein Konto').click(); await ruhe(p, 300);
  assert.equal(await titel(p), 'Mein Konto'); assert.equal(await sichtbar(p, '.em-liste'), false); assert.equal(await sichtbar(p, '.em-hinweis'), false, `${name}: Konto immer bearbeitbar`);
  await passt(p, name); await zurueck(p); assert.ok(await sichtbar(p, '.em-liste'), `${name}: Pfeil führt zur Liste`); assert.equal(await titel(p), 'Einstellungen');
  if (rolle === 'owner') {
    await zeile('Praxisdaten').click(); await ruhe(p, 300);
    const knopf = p.locator('#profileSaveBtn'), feld = () => p.locator('#setBiz').evaluate((e) => getComputedStyle(e).pointerEvents);
    assert.equal(await sichtbar(p, '.em-hinweis'), telefon, `${name}: Hinweis nur am Telefon`); assert.equal(await knopf.isVisible(), !telefon); assert.equal(await feld(), telefon ? 'none' : 'auto');
    if (telefon) { await p.locator('.em-hinweis button').click(); await ruhe(p, 200); assert.ok(await knopf.isVisible(), `${name}: hier bearbeiten`); assert.equal(await feld(), 'auto'); }
    await p.goBack(); await ruhe(p, 400); assert.ok(await sichtbar(p, '.em-liste'), `${name}: Gerät-Zurück`);
    await p.locator('.einst-suche').fill('iban'); await ruhe(p, 300); assert.equal(await zeilen.count(), 1); await zeilen.first().click(); await ruhe(p, 300); assert.equal(await titel(p), 'Rechnung'); await zurueck(p);
    await p.locator('.einst-suche').fill(''); await ruhe(p, 200);
    if (telefon) { await zeile('Datenschutz').click(); await ruhe(p, 300); assert.equal(await sichtbar(p, '.em-hinweis'), false, 'Datenschutz ohne Umweg'); await zurueck(p); }
  }
  if (breite === 820) { await wechsle(p, 'services'); await ruhe(p, 400); assert.ok((await p.locator('.px-srv-workspace').boundingBox()).width > 740, 'Tablet: Leistungen füllen die Seite'); await passt(p, 'Tablet Leistungen'); }
  await wechsle(p, 'overview'); await ruhe(p, 200); await wechsle(p, 'settings'); await ruhe(p, 400); assert.ok(await sichtbar(p, '.em-liste'), `${name}: beginnt wieder mit der Liste`);
  await ende(`einstellungen-${name}`);
}
async function seiten(rolle, breite, hoehe, theme) {
  const { p, name, ende } = await auf(rolle, breite, hoehe, theme);
  for (const s of ['services', 'hours', 'rechnungen', 'abrechnung-start', 'abrechnung', 'belegliste', 'statistik', 'podologie-billing', 'fussstatus', 'doctors', 'fahrtenbuch', 'mahnwesen', 'feedback']) {
    await wechsle(p, s); await ruhe(p, 350); await passt(p, `${name} ${s}`);
    if (await p.locator('.panel.active').getAttribute('id') !== `panel-${s}`) continue;
    const klein = await p.locator('.panel.active button').evaluateAll((l) => l.filter((b) => { const r = b.getBoundingClientRect(); return r.width && r.height < 40 && !b.closest('.ar-schritte') && getComputedStyle(b).visibility !== 'hidden'; }).map((b) => b.id || b.className));
    assert.deepEqual(klein, [], `${name} ${s}: Tippziele`);
    if (s === 'services') {
      const w = await p.locator('.px-srv-workspace').boundingBox(); assert.ok(Math.abs(w.x - (breite - w.x - w.width)) < 2, 'Leistungen: links und rechts gleicher Rand');
      for (const x of ['.px-srv-tabs', '#pxSrvNeuBtn']) assert.equal(await sichtbar(p, x), false, `Leistungen ohne ${x}`);
      await p.locator('.px-srv-row').first().click(); await ruhe(p, 300); assert.equal(await sichtbar(p, '.px-srv-detail-acts'), false); await zurueck(p); assert.ok(await sichtbar(p, '.px-srv-row'), 'Leistungen: zurück zur Liste');
    }
    if (s === 'rechnungen') {
      const rolle1 = () => p.evaluate(() => Math.round(document.querySelector('#mainArea').scrollTop));
      await p.locator('.inv-view-btn').nth(3).scrollIntoViewIfNeeded(); const stand = await rolle1(); await p.locator('.inv-view-btn').nth(3).click(); await ruhe(p, 500);
      assert.equal(await rolle1(), 0, 'Rechnung beginnt oben'); await zurueck(p); assert.ok(stand > 0 && Math.abs(await rolle1() - stand) < 60, 'Liste steht, wo sie war');
      await p.locator('#invNewBtn').click(); await ruhe(p, 400); await p.locator('#invPatientSelect').selectOption({ index: 1 }); await p.locator('#invAddLineBtn').click(); await ruhe(p, 300);
      await p.getByText('Hornhautabtragung').filter({ visible: true }).last().click(); await ruhe(p, 400);
      assert.equal(await p.locator('#invLineBody tr').count(), 1); await passt(p, 'Rechnung schreiben'); if (process.env.BILD) await p.screenshot({ path: process.env.BILD });
      const r = await p.locator('#invLineBody tr').boundingBox(); for (const f of ['.inv-line-svc', '.inv-line-price', '.inv-line-amount', '.inv-del-line']) { const b = await p.locator(`#invLineBody ${f}`).boundingBox(); assert.ok(b && b.x >= r.x - 1 && b.x + b.width <= r.x + r.width + 1, `Position zeigt ${f} ganz`); }
      await zurueck(p);
    }
    if (s === 'abrechnung-start') { await p.locator('.ar-schritte li').nth(1).click({ position: { x: 60, y: 20 } }); await ruhe(p, 400); assert.equal(await p.locator('.panel.active').getAttribute('id'), 'panel-abrechnung', 'ganzer Schritt ist tippbar'); }
    if (s === 'abrechnung') assert.equal(await p.locator('#panel-abrechnung :is(#abSammelBtn, .ab-erstellen-btn)').filter({ visible: true }).count(), 0, 'Kassendateien nicht am Telefon');
  }
  await ende(`seiten-${name}`);
}
async function rechner() {
  const { p, ende } = await auf('owner', 1440, 900, 'hell');
  await wechsle(p, 'settings'); await ruhe(p, 500);
  assert.ok(await sichtbar(p, '.einst-nav-eintrag')); for (const s of ['.em-liste', '.em-griff', '.em-hinweis']) assert.equal(await sichtbar(p, s), false, `Rechner ohne ${s}`);
  await p.locator('.einst-nav-eintrag[data-bereich="praxis"]').click(); await ruhe(p, 300); assert.ok(await sichtbar(p, '#profileSaveBtn'));
  await wechsle(p, 'services'); await ruhe(p, 400); assert.ok(await sichtbar(p, '#pxSrvNeuBtn')); assert.equal(await sichtbar(p, '.px-srv-nur-computer'), false);
  await wechsle(p, 'rechnungen'); await ruhe(p, 400); assert.equal(await p.locator('#invListBody tr').first().evaluate((e) => getComputedStyle(e).display), 'table-row');
  await wechsle(p, 'abrechnung'); await ruhe(p, 400); assert.equal(await sichtbar(p, '.ab-nur-computer'), false);
  await ende('rechner');
}
const l = await Promise.allSettled([einstellungen('owner', 390, 844, 'hell'), einstellungen('employee', 360, 740, 'dunkel'), einstellungen('owner', 820, 1180, 'hell'), seiten('owner', 390, 844, 'hell'), rechner()]);
const fehler = l.filter((x) => x.status === 'rejected').map((x) => String(x.reason?.stack).slice(0, 700));
await browser.close(); await server.stop();
console.log(JSON.stringify({ probe: 'seiten-mobil', ok: !fehler.length, erg, ...(fehler.length ? { fehler } : {}) }, null, fehler.length ? 1 : 0));
process.exit(fehler.length ? 1 : 0);

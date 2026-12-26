/** Team am Handy (module/team-mobil.js; Kemal 26.12.2026): Liste, Person, eine Sache je Seite, Zurück stufenweise, Rechte.
 *  Synthetische App ohne Login. Eine JSON-Zeile, Exit 1 bei Abweichung. */
import assert from 'node:assert/strict';
import { konsoleBeobachten } from './konsole.mjs';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
process.env.REDESIGN_PORT ||= '18765';
const server = await starteServer(), browser = await starteBrowser(), erg = [];
const sichtbar = (p, s) => p.locator(s).first().isVisible();
const titel = (p) => p.locator('.px-mobil-seite').textContent();
const ueber = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
async function lauf(rolle, breite, hoehe, theme) {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme, szenario: 'voll', breite, hoehe, rolle, design: 'neu' }), p = n.page, name = `${rolle}-${breite}`;
  const konsole = konsoleBeobachten(p);
  await p.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary' }); dispatchEvent(new Event('resize')); });
  await wechsle(p, 'team'); await ruhe(p, 500);
  assert.equal(await sichtbar(p, '#employeeList'), false, `${name}: keine Rechnerkarten`);
  const zeilen = p.locator('.tm-leute .px-blatt-zeile'), inhaber = rolle === 'owner';
  assert.equal(await zeilen.count(), inhaber ? 3 : 2, `${name}: Personen${inhaber ? ' und Hinzufügen' : ''}`);
  await zeilen.filter({ hasText: 'Mitarbeiter' }).first().click(); await ruhe(p, 400);
  assert.ok(await sichtbar(p, '.tm-person')); assert.equal(await sichtbar(p, '.tm-leute'), false);
  const woerter = await p.locator('.tm-person .px-blatt-zeile .px-blatt-text').evaluateAll((l) => l.map((x) => x.firstChild.textContent));
  for (const w of ['Berechtigungen', 'Passwort zurücksetzen', 'Kiosk-PIN zurücksetzen', 'Aus dem Team entfernen', 'Behandelt Patienten']) assert.equal(woerter.includes(w), inhaber, `${name}: ${w}`);
  assert.deepEqual(await p.locator('.tm-person button').evaluateAll((l) => l.filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent)), [], `${name}: Tippziele`);
  for (const w of ['Arbeitszeiten', 'Urlaub und Abwesenheit', 'Anwesenheit', 'Leistungen', 'Zertifikate', 'Profil', ...(inhaber ? ['Berechtigungen'] : [])]) {
    await p.locator('.tm-person .px-blatt-zeile', { hasText: w }).first().click(); await ruhe(p, 250);
    assert.equal(await titel(p), w); assert.equal(await sichtbar(p, '.tm-person'), false); assert.equal(await p.locator('#teamDetailView .tab-content').filter({ visible: true }).count(), 1, `${name}: ${w} allein`);
    assert.ok(await ueber(p) <= 0, `${name}: ${w} ragt nicht heraus`);
    if (w === 'Arbeitszeiten') await p.goBack(); else await p.locator('#pxGlobalBackBtn').click();   // Gerät-Zurück und Pfeil
    await ruhe(p, 400);
    assert.ok(await sichtbar(p, '.tm-person'), `${name}: von ${w} zurück zur Person`); assert.equal(await titel(p), 'Team');
  }
  await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 300);
  assert.ok(await sichtbar(p, '.tm-leute'), `${name}: zurück zur Liste`);
  await zeilen.first().click(); await ruhe(p, 300); await p.locator('.tm-schnell button', { hasText: 'Kalender' }).click(); await ruhe(p, 500);
  assert.equal(await p.locator('.panel.active').getAttribute('id'), 'panel-calendar'); assert.notEqual(await p.locator('.px-kal-person span').textContent(), 'Alle', `${name}: Kalender dieser Person`);
  assert.deepEqual(n.protokoll.seitenfehler, [], name); assert.deepEqual([...n.protokoll.konsole, ...konsole.fehler], [], name); erg.push(name); await n.kontext.close();
}
async function rechner() {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, hoehe: 900, rolle: 'owner', design: 'neu' }), p = n.page;
  const konsole = konsoleBeobachten(p);
  await wechsle(p, 'team'); await ruhe(p, 400);
  assert.ok(await sichtbar(p, '#employeeList .emp-card')); assert.equal(await sichtbar(p, '.tm-leute'), false);
  await p.locator('.emp-ident').first().click(); await ruhe(p, 300);
  assert.ok(await sichtbar(p, '#teamDetailView .tab-bar')); assert.equal(await sichtbar(p, '.tm-person'), false);
  await p.locator('.tab-btn[data-tab="urlaub"]').click(); await ruhe(p, 300); assert.ok(await sichtbar(p, '#tab-urlaub .emp-urlaub-from'));
  await p.locator('#empDetailBack').click(); await ruhe(p, 300); assert.ok(await sichtbar(p, '#employeeList .emp-card'));
  assert.deepEqual(n.protokoll.seitenfehler, []); assert.deepEqual([...n.protokoll.konsole, ...konsole.fehler], [], 'rechner'); erg.push('rechner'); await n.kontext.close();
}
let fehler = null;
try { await Promise.all([lauf('owner', 390, 844, 'hell'), lauf('employee', 360, 740, 'dunkel'), lauf('owner', 820, 1180, 'hell'), rechner()]); } catch (e) { fehler = e; }
finally { await browser.close(); await server.stop(); }
console.log(JSON.stringify({ probe: 'team-mobil', ok: !fehler, erg, ...(fehler ? { fehler: String(fehler.stack).slice(0, 900) } : {}) }));
process.exit(fehler ? 1 : 0);

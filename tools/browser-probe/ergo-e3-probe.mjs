/** Ergo-Begriffe im echten Dashboard mit Attrappen-Daten (E3): jede Menüseite als Inhaberin ohne Fremdwörter,
 *  keine Anatomiekarten, keine Messreihen; Physio behält seine Wörter. Am Handy dazu Kamera, Team, Einstellungen, Zeichenblatt. Volllauf mit echtem Stapel: berichte/E3.md.
 *  Aufruf: node tools/browser-probe/ergo-e3-probe.mjs   (eigener Port 8192) */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleAuswerten, konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8192';

const FREMD = /Rezept(?!ion)|DMRZ|[Ss]itzung|Krankengymnastik|[Pp]hysiotherap|Manuelle Therapie|Lymphdrain|Anatomie|Messreihe|Fußpflege|Fußbefund/;

const server = await starteServer();
const browser = await starteBrowser();

/** @param {string} sektor @param {number} [breite] @param {(page: any, sammle: (wo: string) => Promise<void>) => Promise<void>} [mehr] weitere Ansichten */
async function lauf(sektor, breite = 1280, mehr = async () => {}) {
  const fixtureAnpassen = (/** @type {string} */ f) => {
    // Leistungsnamen sind Daten der Praxis, keine App-Wörter: die Podologie-Daten der Attrappe umbenennen.
    const neu = f.replace("sector: 'podologie'", `sector: '${sektor}'`).replaceAll('Medizinische Fußpflege', 'Alltagstraining');
    assert.ok(neu.includes(`sector: '${sektor}'`), 'Fixture-Anker fehlt: sector');
    return neu;
  };
  const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, breite, hoehe: breite < 600 ? 844 : 900, theme: 'hell', design: 'neu', fixtureAnpassen });
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /^Vorlage nicht angelegt: .*RS_READONLY/, grund: 'Attrappe ist nur lesend; die App will Standardvorlagen anlegen' }] });
  if (breite < 600) await page.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary' }); dispatchEvent(new Event('resize')); });
  const seiten = await page.$$eval('#sidebarNav .sidebar-item[data-panel]', (l) => l.filter((e) => !e.hidden && e.style.display !== 'none').map((e) => e.dataset.panel));
  /** @type {string[]} */
  const funde = [];
  const sammle = async (/** @type {string} */ seite) => {
    const text = await page.evaluate(() => [document.body.innerText,
      ...[...document.querySelectorAll('[placeholder],[title],[aria-label]')].filter((e) => e.getClientRects().length)
        .flatMap((e) => ['placeholder', 'title', 'aria-label'].map((a) => e.getAttribute(a) || ''))].join('\n'));
    for (const zeile of new Set(text.split('\n'))) if (FREMD.test(zeile.replaceAll('Medizinische Fußpflege', ''))) funde.push(`${seite}: ${zeile.trim().slice(0, 120)}`);
  };
  for (const seite of seiten) if (await wechsle(page, seite)) await sammle(seite);
  await mehr(page, sammle);
  konsoleAuswerten(konsole, `ergo-e3 ${sektor}`);
  await kontext.close();
  return { seiten, funde };
}

/** Handy-Teile, die nur auf Tippen erscheinen. @param {any} p @param {(wo: string) => Promise<void>} sammle */
async function handy(p, sammle) {
  await wechsle(p, 'settings');
  const bereiche = p.locator('.em-liste .px-blatt-zeile'), anzahl = await bereiche.count();
  assert.ok(anzahl >= 5, `Einstellungen am Handy: ${anzahl} Bereiche`);
  for (let i = 0; i < anzahl; i++) {
    await bereiche.nth(i).click(); await ruhe(p, 250); await sammle(`Einstellungen ${i + 1}`);
    await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 250);
  }
  await wechsle(p, 'team');
  await p.locator('.tm-leute .px-blatt-zeile', { hasText: 'Mitarbeiter' }).first().click(); await ruhe(p, 300); await sammle('Team Person');
  const sachen = await p.locator('.tm-person .px-blatt-zeile .px-blatt-text').evaluateAll((/** @type {any[]} */ l) => l.map((x) => x.firstChild.textContent));
  assert.equal(sachen.includes('Zertifikate'), false, 'Zertifikate sind Physiotherapie');
  for (const w of ['Arbeitszeiten', 'Leistungen', 'Profil', 'Berechtigungen']) {
    await p.locator('.tm-person .px-blatt-zeile', { hasText: w }).first().click(); await ruhe(p, 250); await sammle(`Team ${w}`);
    await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 300);
  }
  await p.evaluate(async () => {
    const quelle = async (/** @type {string} */ datei) => (await fetch(datei)).text();
    const marke = (await quelle('/module/kalender-mobil.js')).match(/kalender-status\.js(\?v=\w+)/)?.[1] || '';
    (await import(`/module/kalender-status.js${marke}`)).zeigeZeichenBlatt();
  });
  await p.waitForSelector('.px-blatt--zeichen'); await sammle('Farben und Zeichen');
  await p.keyboard.press('Escape'); await ruhe(p, 300);
  await p.evaluate(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('synthetisch', 'NotAllowedError'); }; });
  await p.locator('[data-ziel=plus]').click(); await ruhe(p, 250); await sammle('Plus');
  await p.locator('.px-blatt .px-blatt-zeile', { hasText: 'Verordnung' }).click();
  await p.waitForSelector('.px-kam[data-stufe="fehler"]', { timeout: 15000 }); await sammle('Kamera');
}

try {
  const ergo = await lauf('ergotherapie');
  assert.ok(ergo.seiten.length >= 10, `zu wenige Seiten: ${ergo.seiten.join(',')}`);
  assert.equal(ergo.seiten.includes('beispielmodus'), false, 'Anatomiekarten im Ergo-Menü');
  assert.deepEqual(ergo.funde, []);
  console.log(`ok   Ergo: ${ergo.seiten.length} Menüseiten ohne Fremdwörter`);
  const mobil = await lauf('ergotherapie', 390, handy);
  assert.deepEqual(mobil.funde, []);
  console.log(`ok   Ergo am Handy: ${mobil.seiten.length} Seiten, Einstellungen, Team, Zeichenblatt und Kamera ohne Fremdwörter`);
  const physio = await lauf('physiotherapy');
  assert.ok(physio.funde.some((f) => /Rezept|Sitzung|Krankengymnastik|Anatomie/.test(f)), 'Physio sollte seine Wörter behalten');
  console.log('ok   Physio behält seine Wörter');
} finally {
  await browser.close();
  await server.stop();
}

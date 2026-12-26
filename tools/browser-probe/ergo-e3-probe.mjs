/** Ergo-Begriffe im echten Dashboard mit Attrappen-Daten (E3): jede Menüseite als Inhaberin ohne Fremdwörter,
 *  keine Anatomiekarten, keine Messreihen; Physio behält seine Wörter. Volllauf mit echtem Stapel: berichte/E3.md.
 *  Aufruf: node tools/browser-probe/ergo-e3-probe.mjs   (eigener Port 8192) */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleAuswerten, konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT = '8192';

const FREMD = /Rezept(?!ion)|DMRZ|[Ss]itzung|Krankengymnastik|[Pp]hysiotherap|Manuelle Therapie|Lymphdrain|Anatomie|Messreihe|Fußpflege|Fußbefund/;

const server = await starteServer();
const browser = await starteBrowser();

/** @param {string} sektor */
async function lauf(sektor) {
  const fixtureAnpassen = (/** @type {string} */ f) => {
    // Leistungsnamen sind Daten der Praxis, keine App-Wörter: die Podologie-Daten der Attrappe umbenennen.
    const neu = f.replace("sector: 'podologie'", `sector: '${sektor}'`).replaceAll('Medizinische Fußpflege', 'Alltagstraining');
    assert.ok(neu.includes(`sector: '${sektor}'`), 'Fixture-Anker fehlt: sector');
    return neu;
  };
  const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, breite: 1280, theme: 'hell', design: 'neu', fixtureAnpassen });
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /^Vorlage nicht angelegt: .*RS_READONLY/, grund: 'Attrappe ist nur lesend; die App will Standardvorlagen anlegen' }] });
  const seiten = await page.$$eval('#sidebarNav .sidebar-item[data-panel]', (l) => l.filter((e) => !e.hidden && e.style.display !== 'none').map((e) => e.dataset.panel));
  /** @type {string[]} */
  const funde = [];
  for (const seite of seiten) {
    if (!await wechsle(page, seite)) continue;
    const text = await page.evaluate(() => [document.body.innerText,
      ...[...document.querySelectorAll('[placeholder],[title],[aria-label]')].filter((e) => e.getClientRects().length)
        .flatMap((e) => ['placeholder', 'title', 'aria-label'].map((a) => e.getAttribute(a) || ''))].join('\n'));
    for (const zeile of new Set(text.split('\n'))) if (FREMD.test(zeile.replaceAll('Medizinische Fußpflege', ''))) funde.push(`${seite}: ${zeile.trim().slice(0, 120)}`);
  }
  konsoleAuswerten(konsole, `ergo-e3 ${sektor}`);
  await kontext.close();
  return { seiten, funde };
}

try {
  const ergo = await lauf('ergotherapie');
  assert.ok(ergo.seiten.length >= 10, `zu wenige Seiten: ${ergo.seiten.join(',')}`);
  assert.equal(ergo.seiten.includes('beispielmodus'), false, 'Anatomiekarten im Ergo-Menü');
  assert.deepEqual(ergo.funde, []);
  console.log(`ok   Ergo: ${ergo.seiten.length} Menüseiten ohne Fremdwörter`);
  const physio = await lauf('physiotherapy');
  assert.ok(physio.funde.some((f) => /Rezept|Sitzung|Krankengymnastik|Anatomie/.test(f)), 'Physio sollte seine Wörter behalten');
  console.log('ok   Physio behält seine Wörter');
} finally {
  await browser.close();
  await server.stop();
}

// Teamdaten sind Text, nie HTML (29.11.2026). Komplettes Dashboard mit synthetischer Fixture:
// Namen, Bildadresse und Buchungslink beider Personen enthalten Markup. Kein Login, keine DB.
import { konsoleAuswerten, konsoleBeobachten } from './konsole.mjs';
import { PANELS, oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';

const ELEMENT = '<img class=px-fremd src=x onerror="window.__fremd=(window.__fremd||0)+1">';
const ATTRIBUT = 'x" onerror="window.__fremd=(window.__fremd||0)+1" data-px-fremd="1';
// Gültiger Anfang, damit die Adressprüfung sie durchlässt und wirklich das Escaping geprüft wird.
const BILD = 'https://bild.invalid/a.jpg' + ATTRIBUT.slice(1);
const ERLAUBT = [
  { muster: /^Failed to load resource: net::ERR_FAILED$/, grund: 'Fremde Bildadresse der Fixture wird von der Probe absichtlich blockiert' },
  { muster: /^Vorlage nicht angelegt: \w+ \{message: Redesign-Fixture: nur lesend, code: RS_READONLY\}$/, grund: 'Fixture lehnt das Anlegen fehlender Vorlagen absichtlich ab (nur lesend)' },
];
/** Eigenschaften direkt vor dem Ende des jeweiligen Profil-Objekts; ohne Treffer bricht die Probe ab. */
function praepariere(/** @type {string} */ fixture) {
  const felder = `business_name: ${JSON.stringify(ELEMENT + 'Name')}, owner_first_name: ${JSON.stringify(ELEMENT + 'Vor')}, `
    + `owner_last_name: ${JSON.stringify(ELEMENT + 'Nach')}, booking_slug: ${JSON.stringify(ATTRIBUT)}, avatar_url: ${JSON.stringify(BILD)},`;
  const inhaber = "betriebsart: 'test', avatar_url: null,\n};", mitarb = 'business_id: BIZ, business_name: null,\n};';
  for (const stelle of [inhaber, mitarb]) if (fixture.split(stelle).length !== 2) throw new Error('Fixture-Stelle nicht eindeutig: ' + stelle);
  return fixture.replace(inhaber, () => `betriebsart: 'test', ${felder}\n};`).replace(mitarb, () => `business_id: BIZ, ${felder}\n};`);
}

const server = await starteServer();
const browser = await starteBrowser();
let schlecht = 0;
try {
  for (const rolle of ['owner', 'employee']) for (const design of ['alt', 'neu']) {
    const { page, kontext, protokoll } = await oeffneDashboard(browser, {
      basis: server.basis, design, breite: 1440, theme: 'hell', rolle, szenario: 'voll', fixtureAnpassen: praepariere,
    });
    const konsole = konsoleBeobachten(page, { erlaubt: ERLAUBT });
    // Start vor dem Beobachter: Harness-Protokoll mit derselben Ausnahme übernehmen.
    konsole.fehler.push(...protokoll.konsole.filter(t => !ERLAUBT.some(e => e.muster.test(t))));
    /** @type {Record<string, string[]>} */ const funde = {};
    const suche = async (/** @type {string} */ wo) => {
      const treffer = await page.evaluate(() => [...document.querySelectorAll('.px-fremd, [data-px-fremd], [onerror*="__fremd"]')]
        .map(el => el.closest('[id]')?.id || el.parentElement?.className || el.tagName));
      if (treffer.length) funde[wo] = [...new Set(treffer)];
    };
    await suche('start');
    let erreicht = 0;
    for (const panel of PANELS) { if (await wechsle(page, panel)) erreicht++; await suche(panel); }

    // Auswahllisten und Detailansicht entstehen erst beim Öffnen.
    await wechsle(page, 'calendar');
    await page.evaluate(() => document.getElementById('calAddBookingBtn')?.click()); await ruhe(page);
    const optionen = await page.evaluate(() => [...(document.querySelectorAll('#bkEmployee option'))].map(o => o.textContent || ''));
    await suche('Terminmaske');
    await page.evaluate(() => document.querySelectorAll('.modal-overlay:not([hidden]) .modal-close').forEach(b => /** @type {HTMLElement} */ (b).click()));
    await wechsle(page, 'services');
    await page.evaluate(() => document.getElementById('srvAddBtn')?.click()); await ruhe(page);
    await suche('Leistungsformular');
    await wechsle(page, 'team');
    const karten = await page.evaluate(() => [...document.querySelectorAll('#employeeList .emp-card')].map(k => ({
      id: /** @type {HTMLElement} */ (k).dataset.empId, name: k.querySelector('.emp-name')?.textContent || '' })));
    for (const k of karten) {
      await page.evaluate(id => {
        document.getElementById('empDetailBack')?.click();
        /** @type {HTMLElement|null} */ (document.querySelector(`#employeeList .emp-card[data-emp-id="${id}"] .emp-ident`))?.click();
      }, k.id);
      await ruhe(page); await suche('Teamdetail');
    }
    const ausgefuehrt = await page.evaluate(() => /** @type {any} */ (window).__fremd || 0);
    const bilder = await page.evaluate(() => [...document.querySelectorAll('#employeeList .emp-avatar img, #empDetailAvatar img')].map(i => i.getAttribute('src') || ''));
    const alsText = bilder.length >= 2 && bilder.every(b => b === BILD) && karten.length >= 2 && karten.every(k => k.name.includes('<img class=px-fremd'))
      && optionen.length >= 2 && optionen.every(o => o.includes('<img class=px-fremd'));
    const ok = !ausgefuehrt && !Object.keys(funde).length && alsText && erreicht >= 10 && !protokoll.seitenfehler.length;
    if (!ok) schlecht++;
    console.log(`${ok ? '✓' : '✗'} ${rolle}/${design}: ${erreicht} Bereiche, ${karten.length} Teamkarten, ausgeführt=${ausgefuehrt}, als Text=${alsText}`
      + (Object.keys(funde).length ? `\n   Funde: ${JSON.stringify(funde)}` : '')
      + (protokoll.seitenfehler.length ? `\n   Seitenfehler: ${JSON.stringify(protokoll.seitenfehler.slice(0, 3))}` : ''));
    konsoleAuswerten(konsole, `teamnamen ${rolle}/${design}`);
    await kontext.close();
  }
} finally {
  await browser.close();
  await server.stop();
}
console.log(schlecht ? `FAIL teamnamen: ${schlecht} Kombination(en)` : 'PASS teamnamen');
if (schlecht) process.exitCode = 1;

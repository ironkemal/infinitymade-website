// Abwesenheit je Rolle im echten Browser (29.11.2026): echte Module, synthetische Daten, kein Login, keine DB.
// Prüft Krankheitsgrund, HTML-Einschleusung, RPC-Ausfall, schnelles Blättern und den Reiter „Urlaub“.
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

const WURZEL = new URL('../../', import.meta.url);
const BASIS = 'http://probe.invalid/';
const dashboardHtml = await readFile(new URL('dashboard.html', WURZEL), 'utf8');
const von = dashboardHtml.indexOf('<div class="tab-content" id="tab-urlaub">');
const reiterHtml = dashboardHtml.slice(von, dashboardHtml.indexOf('<!-- /ÜST -->', von));
const knopfHtml = dashboardHtml.match(/<button[^>]*id="calAddLeaveBtn"[^>]*>[^<]*<\/button>/)?.[0] || '';
if (von < 0 || !knopfHtml) throw new Error('Markup in dashboard.html nicht gefunden');

const browser = await chromium.launch();
let schlecht = 0;
/** @param {boolean} ok @param {string} name @param {unknown} [detail] */
const pruefe = (ok, name, detail) => {
  console.log(`   ${ok ? '✓' : '✗'} ${name}${ok ? '' : '\n       ' + JSON.stringify(detail)}`);
  if (!ok) schlecht++;
};

try {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  const konsole = konsoleBeobachten(page);
  // Nur Dateien aus dem Repo; jede andere Adresse wird abgebrochen.
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(BASIS).origin) return route.abort();
    if (url.pathname === '/') {
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><link rel="icon" href="data:,">
        <link rel="stylesheet" href="/dashboard.css">${knopfHtml}<div id="tag"></div>
        <div id="teamDetailView"><button class="tab-btn" data-tab="info"></button><button class="tab-btn active" data-tab="urlaub">Urlaub</button>${reiterHtml}</div>` });
    }
    if (!/^\/(module\/[\w-]+\.js|dashboard\.css)$/.test(url.pathname)) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({
      contentType: url.pathname.endsWith('.css') ? 'text/css' : 'text/javascript',
      body: await readFile(new URL('.' + url.pathname, WURZEL), 'utf8'),
    });
  });
  await page.goto(BASIS);

  const r = await page.evaluate(async () => {
    const w = /** @type {any} */ (window);
    const m = '/module/';
    const abw = await import(m + 'abwesenheit.js?v=20261201ab1');
    const { zeigeMitarbeiterTag } = await import(m + 'mitarbeiter-tagesplan.js?v=20261201ab1');
    const { bereiteUrlaubReiterVor } = await import(m + 'abwesenheit-team.js?v=20261201ab1');
    const liste = /** @type {HTMLElement} */ (document.getElementById('tag'));
    const $ = (/** @type {string} */ s) => /** @type {any} */ (document.querySelector(s));
    const warte = (/** @type {number} */ ms) => new Promise(ok => setTimeout(ok, ms));
    const boese = '<img src=x onerror="window.__xss=1">';
    w.__xss = 0;

    /** @param {any} o */
    const client = ({ rpcFehler = false, terminFehler = false, termine = true, grund = 'Bandscheibenvorfall', note = null, type = 'krank', verzug = 0, name = boese } = {}) => {
      /** @type {Array<[string, string]>} */ const gelesen = [];
      const zeile = { id: 't', employee_id: 'kollege', start_date: '2026-11-30T00:00:00Z', end_date: '2026-11-30T00:00:00Z' };
      return { gelesen,
        rpc: async () => (rpcFehler ? { data: null, error: { message: 'weg' } } : { data: [zeile], error: null }),
        from(/** @type {string} */ t) {
          let felder = '';
          const antwort = () => {
            if (t === 'bookings') return terminFehler ? { data: null, error: { message: 'weg' } }
              : { data: termine ? [{ id: 'b1', start_time: 'x', customer_name: name, services: { title: boese, code: boese, color: 'red;" onmouseover="window.__xss=1' } }] : [], error: null };
            // Wie unter geschlossener RLS: Ohne Grund-Spalten (Kollege) kommt keine Zeile zurück.
            return { data: felder.includes('reason') ? [{ ...zeile, reason: grund, note, type }] : [], error: null };
          };
          const q = /** @type {any} */ ({ select(/** @type {string} */ f) { felder = f; gelesen.push([t, f]); return q; },
            then: (/** @type {any} */ ok) => setTimeout(() => ok(antwort()), verzug) });
          for (const k of ['eq', 'in', 'lte', 'gte', 'neq', 'order']) q[k] = () => q;
          return q;
        } };
    };
    const rolle = (/** @type {boolean} */ inhaber) => {
      abw.setzeGrundSichtbar((/** @type {string} */ id) => inhaber || id === 'ich');
      abw.setzeAbwesenheitVerwaltung(() => inhaber);
    };
    const zeige = async (/** @type {any} */ sb, extra = {}) => {
      await zeigeMitarbeiterTag({ supabase: sb, liste, empId: 'kollege', datum: '2026-11-30', darfBearbeiten: false, fmtTime: () => '10:00', oeffneTermin() {}, ...extra });
      await warte(60);
      return { text: liste.innerText, bilder: liste.querySelectorAll('img, [onmouseover]').length, gelesen: sb.gelesen };
    };

    const aus = /** @type {any} */ ({});
    rolle(false);
    aus.kollege = await zeige(client());
    aus.ausfall = await zeige(client({ rpcFehler: true, termine: false }));
    aus.terminFehler = await zeige(client({ terminFehler: true }));
    rolle(true);
    aus.inhaber = await zeige(client({ grund: boese }));
    aus.nurNotiz = await zeige(client({ grund: null, note: '5 Arbeitstage', type: 'urlaub', termine: false }));
    let geoeffnet = '';
    await zeige(client(), { darfBearbeiten: true, oeffneTermin: (/** @type {any} */ b) => { geoeffnet = b.id; } });
    $('#tag [data-bk-id]').click();
    aus.geoeffnet = geoeffnet;
    const langsam = zeige(client({ verzug: 150, name: 'ALT' }));
    await zeige(client({ name: 'NEU' }));
    await langsam; await warte(200);
    aus.nachBlaettern = liste.innerText;
    aus.xss = w.__xss;

    const detail = $('#teamDetailView');
    const reiter = (/** @type {boolean} */ inhaber, /** @type {string} */ id) => {
      rolle(inhaber);
      $('#tab-urlaub .emp-urlaub-list').innerHTML = 'Krank von vorher';
      detail.querySelector('[data-tab="urlaub"]').classList.add('active');
      $('#tab-urlaub').classList.add('active');
      bereiteUrlaubReiterVor(detail, id);
      const dann = { aktiv: $('#tab-urlaub').classList.contains('active'), knopf: getComputedStyle(detail.querySelector('[data-tab="urlaub"]')).display !== 'none' };
      $('#tab-urlaub').classList.add('active'); // nur zum Messen der Sichtbarkeit
      const sichtbar = (/** @type {string} */ s) => getComputedStyle($(s)).display !== 'none';
      return { ...dann, alt: $('#tab-urlaub').textContent.includes('Krank von vorher'),
        formular: sichtbar('#empUrlaubSaveBtn') || getComputedStyle($('#tab-urlaub .emp-urlaub-from').parentElement).display !== 'none',
        hinweise: document.querySelectorAll('#tab-urlaub .emp-urlaub-hinweis').length };
    };
    aus.reiterInhaber = reiter(true, 'kollege');
    aus.reiterKollege = reiter(false, 'kollege');
    reiter(false, 'ich');
    aus.reiterSelbst = reiter(false, 'ich');
    aus.reiterZurueck = reiter(true, 'kollege');
    aus.kalenderKnopfStart = getComputedStyle($('#calAddLeaveBtn')).display;
    return aus;
  });

  console.log('\n══ ABWESENHEIT: RECHTE JE ROLLE');
  const k = r.kollege;
  pruefe(k.text.includes('Abwesend') && !/Bandscheibe|Krank/.test(k.text), 'Mitarbeiter sieht beim Kollegen nur „Abwesend“', k.text);
  pruefe(!k.gelesen.some((/** @type {any} */ x) => x[0] === 'time_offs'), 'und liest time_offs dafür nicht', k.gelesen);
  pruefe(r.xss === 0 && k.bilder === 0 && r.inhaber.bilder === 0, 'Name, Leistung, Code, Farbe und Grund schleusen nichts ein', [r.xss, k.bilder, r.inhaber.bilder]);
  pruefe(k.text.includes('<img src=x') && r.inhaber.text.split('<img src=x').length >= 4, 'sondern erscheinen als reiner Text', r.inhaber.text);
  const a = r.ausfall;
  pruefe(/nicht vollständig/.test(a.text) && !/Keine Termine/.test(a.text), 'RPC-Ausfall: Warnung statt „Keine Termine“', a.text);
  pruefe(a.gelesen.filter((/** @type {any} */ x) => x[0] === 'time_offs').every((/** @type {any} */ x) => !/reason|note|type|\*/.test(x[1])), 'RPC-Ausfall: keine Krankheitsfelder angefragt', a.gelesen);
  pruefe(/konnte nicht geladen/.test(r.terminFehler.text), 'Fehler bei den Terminen ist sichtbar', r.terminFehler.text);
  pruefe(/Urlaub/.test(r.nurNotiz.text) && !/Arbeitstage/.test(r.nurNotiz.text), 'Inhaber sieht die Art, nicht „5 Arbeitstage“', r.nurNotiz.text);
  pruefe(r.geoeffnet === 'b1', 'Termin lässt sich mit Recht weiter öffnen', r.geoeffnet);
  pruefe(/NEU/.test(r.nachBlaettern) && !/ALT/.test(r.nachBlaettern), 'späte Antwort überschreibt den neuen Plan nicht', r.nachBlaettern);
  pruefe(r.reiterInhaber.knopf && r.reiterInhaber.formular && r.reiterInhaber.hinweise === 0, 'Reiter Urlaub: Inhaber kann eintragen', r.reiterInhaber);
  pruefe(!r.reiterKollege.knopf && !r.reiterKollege.formular && !r.reiterKollege.alt && !r.reiterKollege.aktiv, 'Reiter Urlaub: beim Kollegen weg, keine alten Daten', r.reiterKollege);
  pruefe(r.reiterSelbst.knopf && !r.reiterSelbst.formular && r.reiterSelbst.hinweise === 1, 'Reiter Urlaub: eigener nur lesend, genau ein Hinweis', r.reiterSelbst);
  pruefe(r.reiterZurueck.formular && r.reiterZurueck.hinweise === 0, 'Reiter Urlaub: Wechsel zurück zum Inhaber sauber', r.reiterZurueck);
  pruefe(r.kalenderKnopfStart === 'none', 'Kalenderknopf ist vor der Rollenprüfung verborgen', r.kalenderKnopfStart);
  konsoleAuswerten(konsole, 'abwesenheit-rechte');
} finally {
  await browser.close();
}
if (schlecht) process.exitCode = 1;

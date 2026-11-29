// Öffentliche Buchungsseite: Namen und Leistungstitel sind Text, nie HTML.
// Echte booking.html + booking.js, synthetische Daten, kein Netz, keine DB, keine Buchung.
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { chromium } from 'playwright';
import { konsoleAuswerten, konsoleBeobachten } from './konsole.mjs';

const WURZEL = new URL('../../', import.meta.url);
const BASIS = 'http://probe.invalid';
const TYP = /** @type {Record<string, string>} */ ({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' });
const ELEMENT = '<img class=px-fremd src=x onerror="window.__fremd=(window.__fremd||0)+1">';
const ATTRIBUT = '" onmouseover="window.__fremd=(window.__fremd||0)+1" data-px-fremd="1';
const NAME = ELEMENT + ATTRIBUT + ' Name', TITEL = ELEMENT + ATTRIBUT + ' Titel';

const ERSATZ = /** @type {Record<string, string>} */ ({
  '/module/public-owner.js': `export async function ladeKennung() { return { ownerId: 'o1' }; }`,
  '/module/termin-rechtstexte.js': `export const NICHT_EINGERICHTET = ''; export async function praxisRechtstexteAnbringen() { return { vollstaendig: true }; }`,
  '/module/public-supabase.js': `
    const N = ${JSON.stringify(NAME)}, T = ${JSON.stringify(TITEL)};
    const profile = [{ id: 'o1', business_name: N, role: 'owner', accepts_bookings: true, owner_id: null },
      { id: 'm1', business_name: N, role: 'employee', owner_id: 'o1' }];
    export async function getPublicClient() {
      return { rpc: async () => ({ data: [], error: null }), from(tabelle) {
        const q = { select: () => q, eq: () => q, or: () => q, maybeSingle: async () => ({ data: profile[0] }),
          then: ok => ok({ data: tabelle === 'employee_services'
            ? [{ services: { id: 's1', title: T, duration_minutes: 45 } }] : profile }) };
        return q; } };
    }`,
});

const browser = await chromium.launch();
let schlecht = 0;
/** @param {boolean} ok @param {string} name @param {unknown} [detail] */
const pruefe = (ok, name, detail) => {
  console.log(`   ${ok ? '✓' : '✗'} ${name}${ok ? '' : '\n       ' + JSON.stringify(detail)}`);
  if (!ok) schlecht++;
};
try {
  for (const breite of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width: breite, height: 900 } });
    const konsole = konsoleBeobachten(page, { erlaubt: [
      { muster: /^Failed to load resource: net::ERR_FAILED$/, grund: 'Fremde Adressen (z. B. Schriften) blockiert die Probe absichtlich' },
    ] });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== BASIS) return route.abort();
      if (ERSATZ[url.pathname]) return route.fulfill({ contentType: TYP['.js'], body: ERSATZ[url.pathname] });
      if (url.pathname === '/api/config') return route.fulfill({ json: { supabaseUrl: 'https://s.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false } });
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { slots: [] } });
      const typ = TYP[extname(url.pathname)];
      if (!typ || url.pathname.includes('..')) return route.fulfill({ status: 204, body: '' });
      try { return await route.fulfill({ contentType: typ, body: await readFile(new URL('.' + url.pathname, WURZEL)) }); }
      catch { return route.fulfill({ status: 204, body: '' }); }
    });
    await page.goto(`${BASIS}/booking.html?u=probe`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.emp-btn', { timeout: 15000 });
    const personen = await page.$$eval('.emp-btn', els => els.map(e => ({ id: /** @type {HTMLElement} */ (e).dataset.id, name: /** @type {HTMLElement} */ (e).dataset.name, text: e.querySelector('.list-btn-title')?.textContent, rolle: e.querySelector('.list-btn-sub')?.textContent })));
    const monogramm = await page.$$eval('.emp-avatar', els => els.map(e => (e.textContent || '').trim()));
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelectorAll('.emp-btn')[1]).click());
    await page.waitForSelector('.srv-btn', { timeout: 15000 });
    const leistung = await page.$eval('.srv-btn', e => ({ ...(/** @type {HTMLElement} */ (e).dataset), text: e.querySelector('.list-btn-title')?.textContent }));
    await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('.srv-btn')).click());
    await page.waitForTimeout(500);
    const r = await page.evaluate(() => ({
      ausgefuehrt: /** @type {any} */ (window).__fremd || 0,
      fremd: document.querySelectorAll('.px-fremd, [data-px-fremd], [onmouseover], [onerror]').length,
      person: document.getElementById('selEmpVal')?.textContent, leistung: document.getElementById('selSrvVal')?.textContent,
    }));
    console.log(`\n══ BUCHUNGSSEITE ${breite} px`);
    pruefe(r.ausgefuehrt === 0 && r.fremd === 0, 'nichts ausgeführt, kein fremdes Element oder Attribut', r);
    pruefe(personen.length === 2 && personen.every(p => p.name === NAME && p.text === NAME), 'Personennamen erscheinen unverändert als Text', personen);
    pruefe(personen.map(p => `${p.id}:${p.rolle}`).join() === 'o1:Geschäftsführung,m1:Mitarbeiter', 'Zuordnung und Rollen stimmen', personen);
    pruefe(monogramm.length === 2 && monogramm.every(m => m === '<N'), 'Monogramm ist Text', monogramm);
    pruefe(leistung.title === TITEL && leistung.text === TITEL && leistung.id === 's1' && leistung.dur === '45', 'Leistung: Titel als Text, Kennung und Dauer stimmen', leistung);
    pruefe(r.person === NAME && r.leistung === TITEL, 'Auswahl übernimmt Person und Leistung unverändert', r);
    konsoleAuswerten(konsole, `buchung ${breite}`);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(schlecht ? `\nFAIL buchung-daten: ${schlecht}` : '\nPASS buchung-daten');
if (schlecht) process.exitCode = 1;

// Klickt das Cockpit (ops/) mit erfundenen Daten durch: node tools/browser-probe/cockpit-probe.mjs
// Kein Netz, kein Login: vendor/supabase-js.js wird durch cockpit-fixture.js ersetzt, das Backend antwortet leer.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { starteServer, starteBrowser, WURZEL } from '../redesign-harness.mjs';

const fixture = await readFile(`${WURZEL}/tools/browser-probe/cockpit-fixture.js`, 'utf8');
const server = await starteServer(), browser = await starteBrowser();
let gut = 0; const schlecht = [];

async function seite({ breite = 1440, rolle, leer, hash = '', lang = 'de' } = {}) {
  const c = await browser.newContext({ viewport: { width: breite, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  await c.route('**/*', (r) => {
    const u = new URL(r.request().url());
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (/\/cockpit\/kunden\/[0-9a-f-]+/.test(u.pathname)) {
      if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-methods': '*' } });
      const m = u.pathname.match(/zugaenge\/z1\/(.+)$/); if (m) { (c.aktionen ||= []).push(m[1]); return r.fulfill({ headers: cors, json: { ok: true } }); }
      return r.fulfill({ headers: cors, json: { zugaenge: [{ id: 'z1', email: 'jan@ahorn.example', name: '<b>Jan</b>', status: 'aktiv', selbst_registriert_at: '2026-12-20T10:00:00Z', vertrag_frei: (c.aktionen || []).at(-1) === 'vertrag-freigeben', passwort_at: null }], rechnungen: [], dokumente: [], kuendigungen: [] } });
    }
    if (u.origin !== server.basis) return r.fulfill({ headers: cors, json: /demo-bookings/.test(u.pathname) ? { ok: true, bookings: [{ id: 'b1', name: 'Jan Ahorn', email: 'jan@ahorn.example', company: 'Podologie Ahorn', booking_date: new Date(Date.now() + 864e5).toISOString().slice(0, 10), booking_time: '14:00' }] } : { ok: true, customers: [], praxen: [], items: [], zugaenge: [], rechnungen: [], dokumente: [], kuendigungen: [] } });
    if (u.pathname.endsWith('/vendor/supabase-js.js')) return r.fulfill({ contentType: 'text/javascript', body: fixture });
    return r.continue();
  });
  await c.addInitScript((o) => { if (o.leer) globalThis.__cockpitLeer = true; if (o.rolle) globalThis.__cockpitRolle = o.rolle; localStorage.setItem('praxura-ops-lang', o.lang); }, { leer, rolle, lang });
  const p = await c.newPage(); p.fehler = [];
  p.setDefaultTimeout(8000);
  p.on('pageerror', (e) => p.fehler.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(`${server.basis}/ops/index.html${hash}`);
  await p.waitForSelector('#app:not([hidden])');
  return p;
}
async function pruefe(name, optionen, fn) {
  const p = await seite(optionen);
  try { await fn(p); assert.deepEqual(p.fehler, [], 'Skriptfehler'); gut++; console.log('ok  ', name); }
  catch (e) { schlecht.push(name); console.log('FEHLT', name, '\n    ', String(e.message).split('\n').slice(0, 4).join('\n     '), p.fehler); }
  await p.context().close();
}
const db = (p, tabelle) => p.evaluate((x) => globalThis.__cockpitDb[x], tabelle);
const gehe = (p, h) => p.evaluate((x) => { location.hash = x; }, h);
const K = (n) => `10000000-0000-4000-8000-00000000000${n}`;

const faelle = [
  ['Sieben Seiten, alte Adressen führen auf neue', {}, async (p) => {
    assert.deepEqual(await p.$$eval('#tabs .nav-item', (l) => l.map((x) => x.dataset.view)), ['cockpit', 'kontakte', 'posteingang', 'calendar', 'todo', 'ausgaben', 'wissen']);
    for (const [alt, neu] of [['pipeline', 'kontakte'], ['customers', 'kontakte'], ['tickets', 'posteingang'], ['radar', 'cockpit'], ['finanzen', 'ausgaben'], ['ekip', 'ekip']]) { await gehe(p, alt); await p.waitForSelector(`#view-${neu}:not([hidden])`); }
  }],
  ['Heute öffnet Nachricht und Kontakt', {}, async (p) => {
    await p.click('.hm-zeile:has-text("Nachricht von Praxis Linde") button');
    await p.waitForSelector('#peKarte h2:has-text("Eva Linde")');
    assert.match(await p.getAttribute('#peAntwort', 'href'), /^mailto:eva@linde\.example\?subject=/);
    await p.click('#peKontakt'); await p.waitForSelector('#ktKarte h2:has-text("Praxis Linde")');
    assert.match(await p.textContent('.timeline-list'), /Interesse an Datenübernahme/);
  }],
  ['Nachricht erledigen und wieder öffnen', { hash: '#posteingang' }, async (p) => {
    await p.click('.lk-zeile:has-text("Praxis Linde")'); await p.click('#peFertig');
    await p.waitForFunction(() => globalThis.__cockpitDb.ops_anfragen.find((a) => a.id === 'a1').erledigt_at);
    await p.click('[data-offen-w="0"]'); await p.click('.lk-zeile:has-text("Praxis Linde")'); await p.click('#peFertig:has-text("Wieder öffnen")');
    await p.waitForFunction(() => !globalThis.__cockpitDb.ops_anfragen.find((a) => a.id === 'a1').erledigt_at);
  }],
  ['Fremder Text bleibt Text', { hash: '#posteingang' }, async (p) => {
    await p.click('[data-offen-w="0"]'); await p.click('.lk-zeile:has-text("Terminbuchung")');
    assert.match(await p.textContent('.pe-text'), /<img src=x/);
    assert.equal(await p.evaluate(() => globalThis.__xss), undefined);
  }],
  ['Dieselbe Person: zusammenführen', { hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Ahorn Podologie")'); await p.click('[data-ja]');
    await p.waitForSelector('#ktKarte h2:has-text("Podologie Ahorn")');
    assert.deepEqual((await p.evaluate(() => globalThis.__cockpitRpc.at(-1)))[1], { p_ziel: K(2), p_quelle: K(3) });
    assert.equal(await p.locator('.lk-zeile:has-text("Ahorn Podologie")').count(), 0);
  }],
  ['Dieselbe Person: Nein bleibt getrennt', { hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Ahorn Podologie")'); await p.click('[data-nein]');
    await p.waitForFunction(() => !document.querySelector('[data-vorschlag]'));
    assert.equal((await db(p, 'ops_customers')).length, 7);
  }],
  ['Vertrag angenommen macht aus dem Interessenten einen Kunden', { hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Physio Birke")'); await p.click('[data-tun="annehmen"]');
    await p.waitForSelector('[data-sicht="kunden"].is-on'); await p.waitForSelector('.kt-reiter .is-on:has-text("Einrichtung")');
    assert.equal((await db(p, 'ops_customers')).find((c) => c.id === K(4)).lifecycle_stage, 'onboarding');
  }],
  ['Nächster Schritt, Notiz und Daten speichern', { hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Praxis Linde")'); await p.click('[data-fu="7"]');
    await p.waitForFunction((id) => globalThis.__cockpitDb.ops_customers.find((c) => c.id === id).next_followup_at > new Date(Date.now() + 5 * 864e5).toISOString(), K(1));
    await p.fill('#ktNotiz', 'Rückruf vereinbart'); await p.press('#ktNotiz', 'Enter');
    await p.waitForSelector('.tl-sum:has-text("Rückruf vereinbart")');
    await p.click('[data-tab="stammdaten"]'); await p.fill('#s_city', 'Bonn'); await p.fill('#s_software', 'Papier');
    assert.ok(await p.$('#ktKarte[data-offen]'), 'Getipptes ist geschützt');
    await p.click('#dSaveStammdatenBtn');
    await p.waitForFunction((id) => globalThis.__cockpitDb.ops_customers.find((c) => c.id === id).address_city === 'Bonn', K(1));
    const c = (await db(p, 'ops_customers')).find((x) => x.id === K(1));
    assert.equal(c.bisherige_software, 'Papier'); assert.equal(c.lifecycle_stage, 'lead');
    await p.waitForFunction(() => !document.querySelector('#ktKarte[data-offen]'));
  }],
  ['Alle Reiter eines Kunden lassen sich öffnen', { hash: '#kontakte' }, async (p) => {
    await p.click('[data-sicht="kunden"]'); await p.click('.lk-zeile:has-text("Podologie Eiche")');
    for (const tab of ['onboarding', 'billing', 'kundenbereich', 'stammdaten', 'log']) { await p.click(`[data-tab="${tab}"]`); await p.waitForFunction((x) => document.querySelector(`[data-tab="${x}"].is-on`) && document.querySelector('#ktInhalt')?.textContent.trim().length > 20, tab); }
  }],
  ['Neuer Kontakt, gleiche E-Mail öffnet den vorhandenen', { hash: '#kontakte' }, async (p) => {
    await p.click('#ktNeu'); const felder = await p.$$eval('#modalBack input', (l) => l.map((x) => x.type)); assert.ok(felder.length <= 6, `${felder.length} Felder`);
    await p.fill('#modalBack input >> nth=0', 'Praxis Doppelt'); await p.fill('#modalBack input[type="email"]', 'EVA@linde.example');
    await p.click('#modalBack .btn-primary'); await p.waitForSelector('#ktKarte h2:has-text("Praxis Linde")');
    assert.equal((await db(p, 'ops_customers')).length, 7);
  }],
  ['Kostenloses Konto: in der Liste erkennbar, Vertrag gibt nur der Gründer frei', { hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Ahorn Podologie")'); await p.click('[data-nein]'); await p.waitForSelector('.lk-zeile:has-text("Ahorn Podologie"):has-text("· Konto")'); await p.click('[data-tab="kundenbereich"]'); await p.waitForSelector('#ktInhalt:has-text("sieht keinen Vertrag")'); assert.match(await p.innerText('#ktInhalt'), /<b>Jan<\/b>/);
    await p.click('[data-kb="z-vertrag"]'); await p.click('#modalBack .btn-primary'); await p.waitForFunction(() => !document.querySelector('#ktInhalt').innerText.includes('sieht keinen Vertrag'));
    assert.deepEqual(p.context().aktionen, ['vertrag-freigeben']);
  }],
  ['Kostenloses Konto: der Vertrieb sieht den Freigabeknopf nicht', { rolle: 'sales', hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Ahorn Podologie")'); await p.click('[data-nein]'); await p.waitForSelector('.lk-zeile:has-text("Ahorn Podologie"):has-text("· Konto")'); await p.click('[data-tab="kundenbereich"]'); await p.waitForSelector('#ktInhalt:has-text("sieht keinen Vertrag")'); assert.equal(await p.locator('[data-kb="z-vertrag"]').count(), 0);
  }],
  ['Ticket lesen und Status ändern', { hash: '#posteingang' }, async (p) => {
    await p.click('.lk-zeile:has-text("Podologie Eiche")'); await p.waitForSelector('#peInhalt:has-text("leeres Blatt")');
    assert.equal(await p.locator('.ck-drawer-back').count(), 0);
    await p.click('#tktKontakt'); await p.waitForSelector('#ktKarte h2:has-text("Podologie Eiche")');
  }],
  ['Handy: Liste, Karte, zurück', { breite: 390, hash: '#kontakte' }, async (p) => {
    await p.click('.lk-zeile:has-text("Praxis Linde")'); assert.equal(await p.isVisible('#ktListe'), false);
    await p.click('#ktZurueck'); assert.equal(await p.isVisible('#ktListe'), true); assert.equal(await p.isVisible('#ktKarte'), false);
    for (const v of ['cockpit', 'kontakte', 'posteingang', 'calendar', 'todo', 'ausgaben', 'fahrtenbuch', 'wissen', 'team', 'boxes']) { await gehe(p, v); await p.waitForTimeout(250); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${v} läuft über`); }
  }],
  ['Vertrieb und Support sehen nur ihre Bereiche', { rolle: 'support' }, async (p) => {
    assert.equal(await p.isVisible('#tabs [data-view="ausgaben"]'), false);
    await gehe(p, 'ausgaben'); await p.waitForSelector('#view-cockpit:not([hidden])');
    await gehe(p, 'kontakte'); await p.click('.lk-zeile:has-text("Praxis Linde")'); assert.equal(await p.locator('[data-tab="kundenbereich"]').count(), 0);
  }],
  ['Leerer Anfang', { leer: true }, async (p) => {
    await p.waitForSelector('.hm'); await gehe(p, 'kontakte'); await p.waitForSelector('#ktListe .empty:has-text("Noch keine Interessenten")');
    await gehe(p, 'posteingang'); await p.waitForSelector('#peListe .empty:has-text("Alles beantwortet")');
  }],
  ['Türkisch ohne rohe Schlüssel', { lang: 'tr' }, async (p) => {
    for (const v of ['cockpit', 'kontakte', 'posteingang', 'calendar', 'growth', 'todo', 'ausgaben', 'ki-costs', 'wissen', 'decisions', 'files', 'team', 'ekip', 'boxes', 'praxen']) { await gehe(p, v); await p.waitForTimeout(250); const roh = await p.evaluate(() => document.body.innerText.match(/\b(?:kt|pe|hm|crm|cust|page|tab|nav|home|tkt|cal|kb|ki|box|prx|gr|team|ek|common|ob|q)\.[a-z][\w.]+/g)); assert.equal(roh, null, `${v}: ${roh}`); }
  }],
];
const bahnen = Number(process.env.BAHNEN) || 4; // BAHNEN=1, wenn der Speicher knapp ist
await Promise.all([...Array(bahnen).keys()].map(async (n) => { for (let i = n; i < faelle.length; i += bahnen) await pruefe(...faelle[i]); }));
console.log(`${gut}/${faelle.length} bestanden`);
await browser.close(); await (server.stop?.() || server.ende?.() || server.close?.());
process.exit(schlecht.length ? 1 : 0);

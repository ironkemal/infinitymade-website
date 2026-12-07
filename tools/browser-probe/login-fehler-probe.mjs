/** Browserprobe: Login-Fehlermeldungen (S-77). Gesperrtes Konto muss wie falsches Passwort aussehen;
 *  Server-/Limit-Fehler bleiben eine eigene Meldung. Supabase-Auth wird nachgestellt, kein echtes Konto. */
import assert from 'node:assert/strict';
import { starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18215';
const server = await starteServer();
const browser = await starteBrowser();
let fehler = 0;
const pruefe = (name, fn) => { try { fn(); console.log('  ok   ' + name); } catch (e) { fehler++; console.log('  FAIL ' + name + '\n       ' + e.message); } };

const FALSCH = 'E-Mail oder Passwort ist falsch.';
const ALLG = 'Ein Fehler ist aufgetreten';

async function versuch(antwort) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /Failed to load resource.*(400|429|500)/, grund: 'nachgestellte Fehlerantwort von Supabase Auth ist der Testgegenstand' }] });
  let tokenAufrufe = 0;
  await page.route('**/api/config', (route) => route.fulfill({ json: { supabaseUrl: 'https://s.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false } }));
  await page.route('**/auth/v1/token**', (route) => { tokenAufrufe++; route.fulfill({ status: antwort.status, contentType: 'application/json', body: JSON.stringify(antwort.body) }); });
  await page.goto(server.basis + '/login.html');
  await page.fill('#email', 'person@example.test');
  await page.fill('#password', 'irgendein-passwort-123');
  await page.click('#submitBtn');
  await page.waitForFunction(() => /falsch|Fehler ist aufgetreten|noch nicht bestätigt/.test(document.body.innerText), null, { timeout: 8000 });
  const text = await page.evaluate(() => document.body.innerText);
  const banner = await page.evaluate(() => getComputedStyle(document.getElementById('confirmBanner')).display);
  await page.close();
  return { text, banner, tokenAufrufe, konsole };
}

try {
  const falsch = await versuch({ status: 400, body: { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials', message: 'Invalid login credentials' } });
  pruefe('Falsches Passwort: "E-Mail oder Passwort ist falsch."', () => { assert.ok(falsch.text.includes(FALSCH), falsch.text); assert.equal(falsch.tokenAufrufe, 1); });

  const gesperrt = await versuch({ status: 400, body: { code: 'user_banned', error_code: 'user_banned', msg: 'User is banned', message: 'User is banned' } });
  pruefe('Gesperrtes Konto: gleiche Meldung wie falsches Passwort', () => { assert.ok(gesperrt.text.includes(FALSCH), gesperrt.text); assert.ok(!/banned|gesperrt/i.test(gesperrt.text)); });

  const server500 = await versuch({ status: 500, body: { code: 'unexpected_failure', msg: 'Database error', message: 'Database error' } });
  pruefe('Serverfehler bleibt allgemeiner Fehler (nicht "falsches Passwort")', () => { assert.ok(server500.text.includes(ALLG), server500.text); assert.ok(!server500.text.includes(FALSCH)); });

  const limit = await versuch({ status: 429, body: { code: 'over_request_rate_limit', msg: 'Too many requests', message: 'Too many requests' } });
  pruefe('Rate-Limit bleibt allgemeiner Fehler', () => { assert.ok(limit.text.includes(ALLG), limit.text); assert.ok(!limit.text.includes(FALSCH)); });

  const unbest = await versuch({ status: 400, body: { code: 'email_not_confirmed', msg: 'Email not confirmed', message: 'Email not confirmed' } });
  pruefe('Unbestätigte E-Mail: Bestätigungs-Banner wie bisher', () => { assert.notEqual(unbest.banner, 'none'); });

  for (const r of [falsch, gesperrt, server500, limit, unbest]) pruefe('keine JS-/Konsolenfehler', () => assert.deepEqual(r.konsole.fehler, []));
} finally {
  await browser.close();
  await server.stop();
}
if (fehler) { console.log(`\n${fehler} Prüfung(en) FEHLGESCHLAGEN`); process.exit(1); }
console.log('\nALLE PROBEN OK');

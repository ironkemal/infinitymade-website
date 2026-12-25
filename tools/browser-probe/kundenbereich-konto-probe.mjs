// Kostenloses Konto im Kundenbereich durchklicken: node tools/browser-probe/kundenbereich-konto-probe.mjs [Ordner für Bilder]
// Der Server ist nachgebaut (/kunden-api); die echten Regeln prüft api-backend/kundenbereich/kundenbereich.test.js.
import assert from 'node:assert/strict';
import { randomInt, createHash } from 'node:crypto';
import { starteServer, starteBrowser } from '../redesign-harness.mjs';

const bilder = process.argv[2];
const server = await starteServer(), browser = await starteBrowser();
const TOKEN = 'T'.repeat(43);
let gut = 0; const schlecht = [];
async function pruefe(name, { breite = 1280, offen = true, angemeldet = false, frei = false, pfad = '' }, fn) {
  const c = await browser.newContext({ viewport: { width: breite, height: 900 }, locale: 'de-DE' });
  const s = { rufe: [], angemeldet, fragenOffen: true, frei };
  await c.route(/\/kundenbereich\.html/, async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, headers: { ...a.headers(), 'referrer-policy': 'no-referrer' } }); });
  await c.route(/\/kunden-api\//, async (r) => {
    const q = r.request(), weg = new URL(q.url()).pathname.replace('/kunden-api', ''), body = q.postDataJSON?.() ?? null;
    s.rufe.push([q.method(), weg, body, (await q.allHeaders()).referer || '']);
    const json = (j, status = 200) => r.fulfill({ status, json: j });
    if (weg === '/konto' && q.method() === 'GET') return json({ offen });
    if (weg === '/aufgabe') { const salt = `${'a'.repeat(32)}?expires=${Math.floor(Date.now() / 1000) + 600}&`; return json({ algorithm: 'SHA-256', challenge: createHash('sha256').update(salt + randomInt(0, 500)).digest('hex'), maxnumber: 500, salt, signature: 'b'.repeat(64) }); }
    if (weg === '/konto-bestaetigen') { if (body.passwort !== 'ein-langes-passwort') return json({ error: 'PASSWORT_FALSCH' }, 403); s.angemeldet = true; return json({ ok: true }); }
    if (weg === '/sitzung') return s.angemeldet ? json({ person: { name: '<img src=x onerror=alert(1)>', email: 'eva@linde.example' }, vertragFrei: s.frei, fragenOffen: s.fragenOffen }) : json({ error: 'NICHT_ANGEMELDET' }, 401);
    if (weg === '/fragen') { s.fragenOffen = false; return json({ ok: true }); }
    if (weg === '/ich') return s.frei ? json({ person: { name: 'Eva', email: 'eva@linde.example' }, praxis: { name: 'Podologie Linde' }, vertrag: { lizenzAbrufbar: true }, sepa: null, kuendigung: null }) : json({ error: 'KEIN_VERTRAG' }, 403);
    if (weg === '/rechnungen') return json({ rechnungen: [] });
    return json({ ok: true });
  });
  const p = await c.newPage(); p.setDefaultTimeout(6000); const fehler = [];
  p.on('pageerror', (e) => fehler.push(e.message)); p.on('dialog', (d) => { fehler.push(`Dialog ${d.message()}`); d.dismiss(); });
  await p.goto(`${server.basis}/kundenbereich.html${pfad}`);
  const bild = async (n) => { if (bilder) await p.screenshot({ path: `${bilder}/${n}.png`, fullPage: true }); };
  try { await fn(p, s, bild); assert.deepEqual(fehler, []); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'läuft über'); gut++; console.log('ok  ', name); }
  catch (e) { schlecht.push(name); console.log('FEHLT', name, '\n    ', String(e.message).split('\n').slice(0, 5).join('\n     '), fehler); }
  await c.close();
}
const faelle = [
  ['Schalter aus: nirgends ein Konto-Knopf', { offen: false }, async (p) => { await p.waitForSelector('h1:has-text("Anmelden")'); assert.equal(await p.locator('text=Konto anlegen').count(), 0); }],
  ['Anlegen → Postfach; Fehler bleiben im Formular', { pfad: '?utm_source=linkedin' }, async (p, s, bild) => {
    await bild('1-anmelden'); await p.click('button:has-text("Konto anlegen")'); await p.waitForSelector('h1:has-text("Kostenloses Konto")');
    assert.equal(await p.locator('form input:not([type=checkbox])').count(), 4, 'vier Felder');
    await p.fill('[name=name]', 'Eva Linde'); await p.fill('[name=praxis]', 'Podologie Linde'); await p.fill('[name=email]', 'eva@linde.example'); await p.fill('[name=passwort]', 'kurz');
    await p.click('button[type=submit]'); await p.waitForSelector('.kb-fehler:has-text("12 bis 128")');
    await p.fill('[name=passwort]', 'ein-langes-passwort'); await p.click('button[type=submit]'); await p.waitForSelector('.kb-fehler:has-text("für eine Praxis handeln")'); await bild('2-anlegen');
    assert.equal(await p.inputValue('[name=praxis]'), 'Podologie Linde');
    await p.check('[name=unternehmer]'); await p.click('button[type=submit]'); await p.waitForSelector('h1:has-text("Fast fertig")'); await bild('3-postfach');
    const [, , body, referer] = s.rufe.find((r) => r[0] === 'POST' && r[1] === '/konto');
    assert.equal(body.unternehmer, true); assert.ok(body.pow); assert.match(referer, /utm_source=linkedin/, 'Kampagne kommt über den Referer an');
    assert.ok(s.rufe.filter((r) => r[1] !== '/konto' || r[0] === 'GET').every((r) => !r[3]), 'sonst bleibt der Referer aus');
  }],
  ['Bestätigen, drei Fragen, Übersicht ohne Vertrag', { pfad: `#bestaetigen=${TOKEN}` }, async (p, s, bild) => {
    await p.waitForSelector('h1:has-text("Konto bestätigen")'); assert.equal(new URL(p.url()).hash, '', 'Token steht nicht mehr in der Adresse');
    await p.fill('[name=passwort]', 'falsch-geraten'); await p.click('button[type=submit]'); await p.waitForSelector('.kb-fehler:has-text("stimmt nicht")');
    await p.fill('[name=passwort]', 'ein-langes-passwort'); await p.click('button[type=submit]'); await p.waitForSelector('h1:has-text("Drei kurze Fragen")');
    await p.click('.kb-pille:has-text("Podologie")'); await p.click('.kb-pille:has-text("6 bis 10")'); await p.click('.kb-pille:has-text("Theorg")'); await bild('4-fragen');
    await p.click('button:has-text("Fertig")'); await p.waitForSelector('h1:has-text("Guten Tag, <img")'); await bild('5-uebersicht');
    assert.deepEqual(s.rufe.find((r) => r[1] === '/fragen')[2], { fachbereich: 'podologie', personen: '6-10', software: 'Theorg', telefon: '' });
    assert.deepEqual(await p.locator('#nav button').allInnerTexts(), ['Übersicht', 'Konto']); assert.ok(!s.rufe.some((r) => r[1] === '/ich' || r[1] === '/rechnungen'));
    await p.click('#nav button:has-text("Konto")'); await p.waitForSelector('h2:has-text("Konto löschen")');
  }],
  ['Handy: Fragen überspringen', { breite: 375, angemeldet: true }, async (p, s, bild) => { await p.waitForSelector('h1:has-text("Drei kurze Fragen")'); await bild('6-fragen-handy'); await p.click('button:has-text("Überspringen")'); await p.waitForSelector('h1:has-text("Guten Tag")'); assert.deepEqual(s.rufe.find((r) => r[1] === '/fragen')[2], {}); }],
  ['Handy: Anlegen passt', { breite: 375 }, async (p, _s, bild) => { await p.click('button:has-text("Konto anlegen")'); await p.waitForSelector('[name=praxis]'); await bild('7-anlegen-handy'); }],
  ['Direktlink #konto und Nutzungsbedingungen', { pfad: '#konto' }, async (p) => { await p.waitForSelector('h1:has-text("Kostenloses Konto")'); await p.evaluate(() => { location.hash = 'nutzungsbedingungen'; }); await p.waitForSelector('h1:has-text("Nutzungsbedingungen")'); }],
  ['Freigegebener Vertrag: alles wie bisher', { angemeldet: true, frei: true }, async (p) => { await p.waitForSelector('h2:has-text("Ihr Vertrag")'); assert.equal(await p.locator('#nav button').count(), 6); await p.click('#nav button:has-text("Konto")'); await p.waitForSelector('h2:has-text("Kontaktdaten der Praxis")'); await p.waitForSelector('h2:has-text("Passwort ändern")'); }],
];
await Promise.all([0, 1, 2].map(async (n) => { for (let i = n; i < faelle.length; i += 3) await pruefe(...faelle[i]); }));
console.log(`${gut}/${faelle.length} bestanden`);
await browser.close(); await server.stop?.(); process.exit(schlecht.length ? 1 : 0);

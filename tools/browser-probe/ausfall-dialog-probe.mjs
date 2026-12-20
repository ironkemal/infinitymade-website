// Browserprobe „Ausfall melden“: Dialog „Abwesenheit eintragen“ + Prüfbanner des Inhabers.
// Eigener statischer Server (Port 18094, nur 127.0.0.1), simulierte API, keine echten Daten.
// Prüft u. a.: Dialog während des Speicherns gesperrt (kein Schließen, kein zweites POST),
// anrufliste:null → Hinweis, frischer Token je Prüfen-Klick, Banner-Fehler sichtbar (Live-Prüfung 19.12.2026).
// Aufruf: node tools/browser-probe/ausfall-dialog-probe.mjs
import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); const PORT = 18094;
const srv = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/probe.html') { res.setHeader('Content-Type', 'text/html'); return res.end(`<!doctype html><meta charset=utf-8><body><div id="banner" hidden></div><script type="module">
    import * as m from '/module/ausfall-melden.js'; window.__m = m; window.__toasts = [];
    window.__tokNr = 0; window.__getToken = async () => 'tok' + (++window.__tokNr); window.__ready = true;</script>`); }
  const ziel = path.join(ROOT, path.normalize(u.pathname));
  if (!ziel.startsWith(ROOT + path.sep) || !/^\/module\/[\w.-]+\.js$/.test(u.pathname)) { res.statusCode = 404; return res.end(); }
  try { const f = await readFile(ziel); res.setHeader('Content-Type', u.pathname.endsWith('.js') ? 'text/javascript' : 'text/plain'); res.end(f); }
  catch { res.statusCode = 404; res.end(); }
});
await new Promise((r) => srv.listen(PORT, '127.0.0.1', r));
const b = await chromium.launch(); const p = await b.newPage();
const beob = konsoleBeobachten(p, { erlaubt: [{ muster: /status of 500/, grund: 'Szenario simuliert absichtlich einen Serverfehler beim Laden der Prüfhinweise' }] });
let fehler = 0; const ok = (n, c, i = '') => { console.log((c ? 'OK   ' : 'FEHL ') + n + (i ? '  — ' + i : '')); if (!c) fehler++; };
let postFreigeben; let postZahl = 0; const pruefTokens = []; let offenStatus = 200;
await p.route('**/api/ausfall-melden**', async (route) => {
  const u = new URL(route.request().url()); const m = route.request().method();
  if (u.pathname.endsWith('/tage')) return route.fulfill({ json: { ziel: { id: 'z1', name: 'Anna <b>X</b>' }, standorte: [{ id: 's1', name: 'Nord' }], heute: '2026-12-19', naechsterTag: '2026-12-21', tage: [{ datum: '2026-12-19', label: 'Heute' }, { datum: '2026-12-21', label: 'Nächster Arbeitstag' }] } });
  if (u.pathname.endsWith('/offen')) return offenStatus === 200
    ? route.fulfill({ json: { eintraege: [{ id: 'e1', personName: 'Anna', melderName: 'Empfang', datum: '2026-12-19', gemeldet_am: '2026-12-19T07:00:00Z' }] } })
    : route.fulfill({ status: offenStatus, json: { error: 'x' } });
  if (u.pathname.endsWith('/pruefen')) { pruefTokens.push(route.request().headers().authorization); return route.fulfill({ json: { ok: true } }); }
  if (m === 'POST' && u.pathname.endsWith('/ausfall-melden')) { postZahl++; await new Promise((r) => { postFreigeben = r; }); return route.fulfill({ status: 201, json: { ok: true, zielName: 'Anna', datum: '2026-12-19', anrufliste: null } }); }
  return route.fulfill({ status: 404, json: {} });
});
await p.goto(`http://127.0.0.1:${PORT}/probe.html`); await p.waitForFunction(() => window.__ready);
await p.evaluate(() => { window.__m.oeffneAusfallMeldenDialog({ apiBase: '/api', getToken: window.__getToken, showToast: (t) => window.__toasts.push(t), ziele: [{ id: 'z1', name: 'Anna <b>X</b>', standorte: [] }] }); });
await p.waitForSelector('#_ausfallZielSel');
ok('Name escaped im Auswahlfeld', (await p.locator('#_ausfallZielSel option').nth(1).innerHTML()).includes('&lt;b&gt;'));
await p.selectOption('#_ausfallZielSel', 'z1'); await p.waitForSelector('#_ausfallTagWrap:not([hidden])');
ok('Speichern aktiv nach Tagwahl', !(await p.locator('#_ausfallSubmitBtn').isDisabled()));
await p.click('#_ausfallSubmitBtn'); await p.waitForTimeout(150);
ok('während Speichern: Knopf gesperrt', await p.locator('#_ausfallSubmitBtn').isDisabled());
ok('während Speichern: Personen-/Tagauswahl gesperrt', (await p.locator('#_ausfallZielSel').isDisabled()) && (await p.locator('#_ausfallTagSel').isDisabled()));
await p.keyboard.press('Escape'); await p.mouse.click(5, 5); await p.waitForTimeout(100);
ok('Escape/Hintergrund schließen NICHT während Speichern', await p.locator('#_ausfallMeldenModal').count() === 1);
await p.evaluate(() => { const s = document.querySelector('#_ausfallTagSel'); s.value = '2026-12-21'; s.dispatchEvent(new Event('change')); });
ok('Tagwechsel gibt Speichern nicht frei', await p.locator('#_ausfallSubmitBtn').isDisabled());
await p.click('#_ausfallSubmitBtn', { force: true }).catch(() => {}); await p.waitForTimeout(100);
ok('kein zweites POST', postZahl === 1, String(postZahl));
postFreigeben(); await p.waitForSelector('#_ausfallErgebnis:not([hidden])');
ok('Ergebnis: Hinweis „nicht geladen“ bei anrufliste:null', (await p.locator('#_ausfallErgebnis').innerText()).includes('nicht geladen'));
await p.keyboard.press('Escape'); await p.waitForTimeout(50);
ok('nach Speichern schließt Escape wieder', await p.locator('#_ausfallMeldenModal').count() === 0);
// Zweimal öffnen: keine hängenden Escape-Listener (Dialog 2 bleibt nach Escape-Klick auf Dialog 1 nicht offen)
await p.evaluate(() => { const o = { apiBase: '/api', getToken: window.__getToken, ziele: [{ id: 'z1', name: 'A', standorte: [] }] }; window.__m.oeffneAusfallMeldenDialog(o); window.__m.oeffneAusfallMeldenDialog(o); });
await p.waitForTimeout(100); ok('erneutes Öffnen: genau ein Dialog', await p.locator('#_ausfallMeldenModal').count() === 1);
await p.keyboard.press('Escape'); await p.waitForTimeout(50); ok('Escape schließt ihn', await p.locator('#_ausfallMeldenModal').count() === 0);
// Banner: frischer Token je Klick
await p.evaluate(() => window.__m.ladeUndZeigePruefHinweise({ bannerEl: document.getElementById('banner'), apiBase: '/api', getToken: window.__getToken }));
await p.waitForSelector('[data-ausfall-pruefen]'); const vorKlick = await p.evaluate(() => window.__tokNr);
await p.click('[data-ausfall-pruefen]'); await p.waitForTimeout(150);
ok('Prüfen-Klick holt frischen Token', pruefTokens[0] === 'Bearer tok' + (vorKlick + 1), `${pruefTokens[0]} (Ladetoken tok${vorKlick})`);
offenStatus = 500;
await p.evaluate(() => window.__m.ladeUndZeigePruefHinweise({ bannerEl: document.getElementById('banner'), apiBase: '/api', getToken: window.__getToken }));
await p.waitForTimeout(100);
const bt = await p.locator('#banner').innerText(); ok('Banner bei Serverfehler sichtbar mit Hinweis', (await p.locator('#banner').isVisible()) && bt.includes('nicht geladen'), bt.slice(0, 60));
const sauber = konsoleAuswerten(beob, 'ausfall-dialog'); ok('keine Konsolen- oder Seitenfehler', sauber);
await b.close(); srv.close(); console.log(`ERGEBNIS: ${fehler ? 'FEHLER ' + fehler : 'OK'}`); process.exit(fehler ? 1 : 0);

#!/usr/bin/env node
/**
 * knopf-inventur.mjs — klickt jeden sichtbaren Knopf in jedem Bereich wirklich an und schreibt auf, was passiert.
 *
 *   node tools/browser-probe/knopf-inventur.mjs --lauf X [--design neu|alt] [--rolle owner|employee]
 *        [--breite 1440] [--theme hell|dunkel] [--szenario voll|leer|fehler] [--panels a,b] [--tiefe 2] [--schreiben ok|fehler]
 *   → .redesign-shots/inventur-<lauf>.json (eine Zeile je Knopf). Exit 0; Messwerkzeug, Auswertung siehe canli-test/PRUEFREGELN.md.
 *
 * Synthetische Praxis (tools/redesign-harness.mjs): kein Login, keine echte Datenbank, fremde Hosts werden abgebrochen.
 * Tiefe 1 = Knöpfe im Bereich, Tiefe 2 = Knöpfe, die erst nach einem Klick erscheinen (Dialog, Menü, Seitenpanel).
 * Urteil je Knopf: wirkt (sichtbare Änderung, Anfrage, Datei, Druck) · stumm (nichts davon) · fehler (Konsole/Seite)
 * · nicht-klickbar (verdeckt o. Ä.). „stumm“ ist ein Verdacht, kein Befund: z. B. ein bereits aktiver Filter.
 */
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { API_ANTWORTEN, PANELS, WURZEL } from '../redesign-harness.mjs';

const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const lauf = arg('lauf');
if (!lauf || !/^[\w.-]+$/.test(lauf)) { console.error('--lauf <name> fehlt'); process.exit(2); }
const design = arg('design', 'neu'), rolle = arg('rolle', 'owner'), breite = Number(arg('breite', '1440')), theme = arg('theme', 'hell');
const szenario = arg('szenario', 'voll'), tiefe = Number(arg('tiefe', '2')), schreiben = arg('schreiben', 'ok');
const panels = arg('panels') ? arg('panels').split(',') : PANELS;
const MAX = Number(arg('max', '160'));

/** Läuft in der Seite: sichtbare Bedienelemente mit stabiler Signatur. */
const SAMMELN = (pid) => {
  const SEL = 'button, a[href], [onclick], [role="button"], [role="tab"], summary, select, input[type="checkbox"], input[type="radio"]';
  const wurzelPanel = document.getElementById('panel-' + pid);
  const zaehler = {}, raus = [];
  for (const el of document.querySelectorAll(SEL)) {
    if (el.closest('#sidebar, .topbar, .skip-link, #sidebarNav')) continue;
    if (el.closest('.panel') && el.closest('.panel') !== wurzelPanel) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || !el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) continue;
    if (el.parentElement?.closest('button')) continue;
    const text = (el.getAttribute('aria-label') || (el.tagName === 'SELECT' ? el.id : el.innerText) || el.title || el.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    const oc = (el.getAttribute('onclick') || '').replace(/['"][0-9a-f]{8}-[0-9a-f-]+['"]|\d+/gi, 'N').slice(0, 60);
    const muster = (text.replace(/\d+/g, 'N')) + '|' + el.id.replace(/\d+|[0-9a-f]{8}-[0-9a-f-]{20,}/g, 'N') + '|' + [...el.classList].filter((k) => !/active|open|aktiv|sel/.test(k)).slice(0, 3).join('.') + '|' + oc;
    // Listenzeilen: gleiche Klasse + gleiche Handlung höchstens zweimal prüfen.
    const gruppe = el.tagName + '|' + [...el.classList].slice(0, 2).join('.') + '|' + (el.id ? el.id : oc) + '|' + (el.closest('tr, li, [class*="row"], [class*="slot"], [class*="card"]') ? '' : text);
    zaehler[gruppe] = (zaehler[gruppe] || 0) + 1;
    if (zaehler[gruppe] > 2 || (/^Farbe #/.test(text) && (zaehler.farbe = (zaehler.farbe || 0) + 1) > 2)) continue;
    zaehler[muster] = (zaehler[muster] || 0) + 1;
    const key = muster + '#' + zaehler[muster];
    el.dataset.inv = key;
    raus.push({ key, text, tag: el.tagName.toLowerCase(), id: el.id, kl: el.className?.toString?.().slice(0, 80) || '', oc: el.getAttribute('onclick')?.slice(0, 120) || '',
      aus: !!el.disabled || el.getAttribute('aria-disabled') === 'true', aktiv: /(^|\s)(active|aktiv|is-active)(\s|$)/.test(el.className) || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true',
      ohneName: !text, b: Math.round(r.width), h: Math.round(r.height) });
  }
  return raus;
};
const ABDRUCK = () => {
  const teile = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
    if (!el.checkVisibility?.({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
    let eigen = ''; for (const n of el.childNodes) if (n.nodeType === 3) eigen += n.data.trim();
    teile.push(el.tagName + (el.className?.baseVal ?? el.className) + '|' + eigen + '|' + (el.value ?? '') + (el.checked ?? '') + '|' + Math.round(r.x) + ',' + Math.round(r.y) + ',' + Math.round(r.width) + ',' + Math.round(r.height) + (el.getAttribute('aria-expanded') || ''));
  }
  return { n: teile.length, h: teile.join('\n') };
};

/**
 * Eigener Server statt page.route: jede abgefangene Anfrage kostet einen Umweg über Node, und die App lädt
 * mehrere hundert Module. Hier liegen Dateien im Speicher und dürfen im Browser gecacht werden; ein Neuladen
 * dauert dadurch Bruchteile. Fremde Hosts sind per Chromium-Schalter unerreichbar.
 */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const fixture = await readFile(join(WURZEL, 'tools/browser-probe/redesign-fixture.js'), 'utf8');
const speicher = new Map();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), pfad = decodeURIComponent(url.pathname);
  const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };
  if (pfad === '/vendor/supabase-js.js') { res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'max-age=3600' }); return res.end(fixture); }
  if (pfad === '/api/config') return json(200, { supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch-anon', apiBase: '/api', istKutu: false, telemetryEnabled: false, designVorschau: true });
  if (pfad.startsWith('/api/')) {
    if (szenario === 'fehler') return json(503, { error: 'Fixture: Szenario fehler', code: 'RS_FEHLER' });
    const antwort = API_ANTWORTEN[pfad];
    return json(200, typeof antwort === 'function' ? antwort({ szenario }, url) : (antwort ?? {}));
  }
  const datei = normalize(join(WURZEL, pfad));
  if (!datei.startsWith(normalize(WURZEL))) { res.writeHead(403); return res.end(); }
  try {
    if (!speicher.has(datei)) speicher.set(datei, await readFile(datei));
    res.writeHead(200, { 'Content-Type': MIME[extname(datei)] || 'application/octet-stream', 'Cache-Control': pfad.endsWith('.html') ? 'no-store' : 'max-age=3600' });
    res.end(speicher.get(datei));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const basis = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1', '--disable-gpu'] });
const zeilen = [];

async function arbeiter(schlangePanels) {
let ctx = null;
let schmutzig = false;
async function frisch() {
  if (ctx) await ctx.kontext.close().catch(() => {});
  const kontext = await browser.newContext({ viewport: { width: breite, height: breite < 600 ? 844 : 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const page = await kontext.newPage();
  const protokoll = { konsole: [], seitenfehler: [], api: [] };
  ctx = { kontext, page, protokoll, extra: [] };
  page.on('console', (m) => { if (m.type() === 'error') protokoll.konsole.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => protokoll.seitenfehler.push(String(e.message).slice(0, 300)));
  page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === basis && u.pathname.startsWith('/api/')) protokoll.api.push(r.method() + ' ' + u.pathname); });
  page.on('dialog', async (d) => { ctx.extra.push(`${d.type()}: ${d.message().slice(0, 140)}`); await (d.type() === 'prompt' ? d.accept('Test') : d.accept()).catch(() => {}); });
  page.on('download', (d) => ctx.extra.push('datei: ' + d.suggestedFilename()));
  kontext.on('page', (p) => { if (p !== page) { ctx.extra.push('fenster: ' + p.url().slice(0, 100)); p.close().catch(() => {}); } });
  page.on('filechooser', () => ctx.extra.push('dateiauswahl'));
  await page.clock.setFixedTime(new Date('2026-10-23T10:15:00+02:00'));
  await page.addInitScript(({ theme, rolle, szenario, modus }) => {
    try { localStorage.clear(); sessionStorage.clear(); localStorage.setItem('im-theme', theme === 'dunkel' ? 'dark' : 'light'); } catch { /* egal */ }
    window.__rsDay = '2026-10-23'; window.__rsRolle = rolle; window.__rsSzenario = szenario;
    window.print = () => { window.__invDruck = (window.__invDruck || 0) + 1; };
    window.__invKlemm = 0;
    const kopie = async () => { window.__invKlemm++; };
    try { Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: kopie, write: kopie, readText: async () => '' } }); } catch { /* egal */ }
    if (modus === 'ok') globalThis.__rsAntwort = (a) => {
      if (!a.schreib) return undefined;
      window.__rsFixture.writes.push({ tabelle: a.tabelle, art: a.schreib });
      const reihen = (Array.isArray(a.daten) ? a.daten : [a.daten || {}]).map((d, i) => ({ id: `90000000-0000-4000-8000-${String(9000 + i).padStart(12, '0')}`, ...d }));
      return { data: a.art === 'liste' ? reihen : reihen[0], error: null };
    };
  }, { theme, rolle, szenario, modus: schreiben });
  await laden();
}
async function laden() {
  const { page } = ctx;
  // Speicherknappheit des Rechners ist kein Befund: bis zu dreimal versuchen.
  for (let v = 0; ; v++) {
    try { await page.goto(`${basis}/dashboard.html?design=${design}`, { waitUntil: 'domcontentloaded' }); break; }
    catch (e) { if (v >= 2) throw e; await page.waitForTimeout(3000); }
  }
  await page.waitForFunction(() => { const a = document.getElementById('app'); return a && a.style.display !== 'none' && typeof window.switchPanel === 'function' && document.querySelector('#sidebarNav .sidebar-item'); }, null, { timeout: 12000 }).catch(async (e) => { throw new Error('Start: ' + JSON.stringify([ctx.protokoll, page.url()]).slice(0, 900) + e.message.slice(0, 80)); });
  await page.waitForTimeout(250);
  schmutzig = false;
}
/** Sauberer Ausgangszustand: neu laden nur, wenn der letzte Klick etwas verändert haben kann. */
async function zuruecksetzen(panel) { if (schmutzig) { await laden(); await zum(panel); } }
async function zum(panel) {
  const ok = await ctx.page.evaluate(async (pid) => {
    try { await window.switchPanel(pid); } catch { return false; }
    document.getElementById('mainArea')?.scrollTo(0, 0);
    return !!document.getElementById('panel-' + pid)?.classList.contains('active');
  }, panel).catch(() => false);
  await ctx.page.waitForTimeout(300);
  return ok;
}
const stand = () => ctx.page.evaluate(() => { const f = window.__rsFixture; return { w: f.writes.length, r: f.reads.length, p: f.rpc.length, s: f.storage.length + f.functions.length, d: window.__invDruck || 0, k: window.__invKlemm || 0, l: f.writes.slice(-3).map((x) => x.tabelle + '.' + x.art) }; });
/** Klickt ein Element über seine Signatur; liefert Beobachtung. */
async function klick(panel, key) {
  const { page, protokoll } = ctx;
  await page.evaluate(SAMMELN, panel);
  const ziel = page.locator(`[data-inv=${JSON.stringify(key)}]`).first();
  // Nachgeladene Knöpfe (freie Zeiten, Listen) kommen später: bis 2,5 s warten, bevor er als verschwunden gilt.
  for (let v = 0; v < 6 && !(await ziel.count()); v++) { await page.waitForTimeout(400); await page.evaluate(SAMMELN, panel); }
  if (!(await ziel.count())) return { weg: true };
  await ziel.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
  protokoll.konsole.length = 0; protokoll.seitenfehler.length = 0; protokoll.api.length = 0; ctx.extra.length = 0;
  const v = await page.evaluate(ABDRUCK), sv = await stand();
  let hindernis = null;
  const tag = await ziel.evaluate((e) => e.tagName);
  await page.evaluate(() => { window.__invFenster = new Set([...document.querySelectorAll('.modal-overlay, [role="dialog"], [id$="Modal"]')].filter((e) => e.checkVisibility())); });
  if (tag === 'SELECT') {
    await ziel.evaluate((e) => { const o = [...e.options].findIndex((x, i) => i !== e.selectedIndex && !x.disabled); if (o >= 0) { e.selectedIndex = o; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); } });
  } else await ziel.click({ timeout: 1500 }).catch((e) => { hindernis = (String(e.message).split('\n').find((z) => /intercepts|outside|not stable|not enabled/.test(z)) || String(e.message).split('\n')[0]).trim().slice(0, 200); });
  let n, i = 0;
  do { await page.waitForTimeout(i ? 350 : 220); n = await page.evaluate(ABDRUCK).catch(() => null); i++; } while (n && n.h === v.h && i < 3);
  const sn = await stand().catch(() => null);
  // Was sagt die App? Kurzmeldungen, Fehlertexte im Formular und der Titel des offenen Fensters.
  const sagt = await page.evaluate(() => {
    const da = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) && e.innerText?.trim()).map((e) => e.innerText.trim().replace(/\s+/g, ' ').slice(0, 140));
    // Neu aufgegangenes Fenster, das unter einem anderen liegt: der Klick „wirkt“, der Mensch sieht nichts.
    const vor = window.__invFenster || new Set();
    const verdeckt = [...document.querySelectorAll('.modal-overlay, [role="dialog"], [id$="Modal"]')].filter((e) => e.checkVisibility() && !vor.has(e)).filter((e) => { const r = (e.querySelector('.modal') || e).getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, Math.min(innerHeight - 5, r.y + 12)); return r.width > 50 && t && !e.contains(t) && !t.contains(e); }).map((e) => e.id || e.className.slice(0, 40));
    const oben = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('[role="dialog"], dialog, .modal, [id$="Modal"]');
    return { verdeckt: verdeckt.length ? verdeckt : undefined, meldung: [...new Set(da('.toast, #toast, [class*="toast"], .form-error, .field-error, [role="alert"]'))].slice(0, 4), fenster: oben ? (oben.querySelector('h1,h2,h3,.modal-title')?.innerText || oben.id).trim().slice(0, 80) : null };
  }).catch(() => ({}));
  schmutzig = true;
  return { geaendert: !n || n.h !== v.h, deltaElemente: n ? n.n - v.n : null, api: [...new Set(protokoll.api)].slice(0, 6), schreib: sn ? sn.l.slice(-(sn.w - sv.w) || 99) : [], lese: sn ? sn.r + sn.p - sv.r - sv.p : 0,
    speicher: sn ? sn.s - sv.s : 0, druck: sn ? sn.d - sv.d : 0, kopie: sn ? sn.k - sv.k : 0, extra: [...ctx.extra], ...sagt, konsole: [...protokoll.konsole, ...protokoll.seitenfehler.map((x) => 'pageerror: ' + x)].slice(0, 4), hindernis, neuGeladen: !sn };
}
try {
  await frisch();
  while (schlangePanels.length) {
    const panel = schlangePanels.shift();
    ctx.protokoll.konsole.length = 0; ctx.protokoll.seitenfehler.length = 0;
    await laden();
    if (!(await zum(panel))) { zeilen.push({ panel, urteil: 'panel-nicht-erreichbar' }); continue; }
    const fehlerBeimOeffnen = [...ctx.protokoll.konsole, ...ctx.protokoll.seitenfehler];
    if (fehlerBeimOeffnen.length) zeilen.push({ panel, urteil: 'fehler', text: '(Öffnen)', konsole: fehlerBeimOeffnen.slice(0, 5) });
    const gesehen = new Set(); const schlange = [];
    for (const e of await ctx.page.evaluate(SAMMELN, panel)) { gesehen.add(e.key); schlange.push({ ...e, pfad: [] }); }
    let n = 0;
    while (schlange.length && n < MAX) {
      const e = schlange.shift(); n++;
      if (e.aus) { zeilen.push({ panel, tiefe: e.pfad.length + 1, ...e, pfad: e.pfad.map((p) => p.split('|')[0]), urteil: 'gesperrt' }); continue; }
      let b;
      try {
        // Jeder Klick startet aus einem sauberen Bereich, sonst verfälscht der vorige Dialog das Ergebnis.
        if (n > 1) await zuruecksetzen(panel);
        let da = true;
        for (const p of e.pfad) { const x = await klick(panel, p); if (x.weg) { da = false; break; } }
        b = da ? await klick(panel, e.key) : { weg: true };
      } catch (err) { b = { absturz: String(err.message).slice(0, 200) }; await frisch().catch(() => {}); schmutzig = true; }
      const wirkt = b.geaendert || b.api?.length || b.schreib?.length || b.lese || b.speicher || b.druck || b.kopie || b.extra?.length || b.neuGeladen;
      const urteil = b.absturz ? 'absturz' : b.weg ? 'nicht-wieder-gefunden' : b.konsole?.length ? 'fehler' : b.hindernis ? 'nicht-klickbar' : wirkt ? 'wirkt' : 'stumm';
      zeilen.push({ panel, tiefe: e.pfad.length + 1, ...e, pfad: e.pfad.map((p) => p.split('|')[0]), urteil, ...b });
      if (!b.weg && !b.absturz && e.pfad.length + 1 < tiefe && b.geaendert) {
        for (const k of await ctx.page.evaluate(SAMMELN, panel).catch(() => [])) if (!gesehen.has(k.key)) { gesehen.add(k.key); schlange.push({ ...k, pfad: [...e.pfad, e.key] }); }
      }
    }
    if (schlange.length) zeilen.push({ panel, urteil: 'abgeschnitten', rest: schlange.length });
    await mkdir(join(WURZEL, '.redesign-shots'), { recursive: true });
    await writeFile(join(WURZEL, '.redesign-shots', `inventur-${lauf}.json`), JSON.stringify(zeilen, null, 1));
    const z = zeilen.filter((x) => x.panel === panel), a = (u) => z.filter((x) => x.urteil === u).length;
    console.log(`${panel}: ${z.length} · wirkt ${a('wirkt')} · stumm ${a('stumm')} · fehler ${a('fehler')} · nicht-klickbar ${a('nicht-klickbar')} · gesperrt ${a('gesperrt')}`);
  }
} finally { await ctx?.kontext.close().catch(() => {}); }
}
const beginn = Date.now(), offen = [...panels];
await Promise.all(Array.from({ length: Math.min(Number(arg('tabs', '3')), panels.length) }, () => arbeiter(offen)));
await browser.close(); server.close();
console.log(`${zeilen.length} Zeilen in ${Math.round((Date.now() - beginn) / 1000)} s`);

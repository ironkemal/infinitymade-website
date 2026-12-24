/**
 * redesign-harness.mjs — gemeinsamer Unterbau für tools/redesign-shots.mjs (T4)
 * und tools/redesign-smoke.mjs (T5), siehe redesign/AUFTRAG.md Abschnitt 6.
 *
 * Warum ohne Login
 * ────────────────
 * Die echte App hängt an der Produktivdatenbank. Für Optik-Vergleiche braucht es
 * aber feste, wiederholbare Daten — sonst zeigt jeder Pixel-Diff nur, dass sich
 * zwischen zwei Läufen ein Termin geändert hat. Darum:
 *   - eigener statischer Server auf einem freien Port, liefert DIESEN Checkout
 *     (Port 8081 kann vom Haupt-Checkout belegt sein — falscher Code im Bild),
 *   - `/vendor/supabase-js.js` wird gegen tools/browser-probe/redesign-fixture.js
 *     getauscht (synthetische Praxis, nur lesend),
 *   - `/api/config` und `/api/*` werden im Browser beantwortet,
 *   - jede Anfrage an einen fremden Host wird abgebrochen und protokolliert,
 *   - die Uhr steht fest (Fr 23.10.2026, 10:15 Berlin), damit „heute“ stabil ist.
 * Es fließt also weder ein Zugangsdatum noch ein Patientendatensatz, und kein
 * Klick kann etwas in eine echte Datenbank schreiben.
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
export const TAG = '2026-10-23';
const UHR = new Date('2026-10-23T10:15:00+02:00');
const berlinTag = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(d);

/** Erfundene Termin-Anfragen, Form wie GET /api/booking-request/list (mit patients/services aus dem Join). */
const anfrage = (n, felder) => ({ id: `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`, owner_id: '10000000-0000-4000-8000-000000000001',
  employee_id: '10000000-0000-4000-8000-000000000001', service_id: '30000000-0000-4000-8000-000000000001', session_count: 6, status: 'pending',
  preferred_date: null, preferred_time: null, dsgvo_consent: true, angebot_offen: false, alternativ_angeboten_at: null, dokument_pfad: null, ...felder });
const person = (vorname, nachname, geburtsdatum, n) => ({ vorname, nachname, geburtsdatum, email: `anfrage${n}@example.invalid`, telefon: `+49 000 11111${n}` });
const TESTANFRAGEN = [
  anfrage(1, { payment_type: 'gkv', patients: person('Jonas', 'Beispielmann', '1972-09-17', 1), services: { title: 'Podologische Komplexbehandlung', duration_minutes: 45 },
    behandlungsart: 'Podologische Komplexbehandlung', krankenkasse: 'TK Synthetisch', arzt_name: 'Dr. med. Erfunden', verordnung_datum: '2026-10-19', verordnung_sitzungen: 6, frequenz: '1x alle 4 Wochen',
    verordnung_typ: 'erst', icd10_diagnose: 'E11.74', notizen: 'Zeit: Di, Do · Vormittag\nWie bald: So bald wie möglich\nVerordnung liegt vor.', created_at: '2026-10-23T07:55:00Z' }),
  anfrage(2, { payment_type: 'pkv', patients: person('Lena', 'Vorlage', '1988-02-04', 2), services: { title: 'Hornhautabtragung', duration_minutes: 30 }, session_count: 1,
    pkv_versicherung: 'Privat Synthetisch', preferred_date: '2026-10-27', preferred_time: '16:20:00', notizen: 'Nach Möglichkeit immer dieselbe Person.', created_at: '2026-10-23T06:10:00Z' }),
  anfrage(3, { payment_type: 'selbstzahler', patients: person('Paul', 'Entwurf', '1951-06-11', 3), services: { title: 'Medizinische Fußpflege (privat)', duration_minutes: 45 }, session_count: 1,
    employee_id: null, notizen: null, created_at: '2026-10-22T09:00:00Z' }),
  anfrage(4, { payment_type: 'gkv', status: 'approved', patients: person('Greta', 'Fiktiv', '1944-12-24', 4), services: { title: 'Nagelbearbeitung', duration_minutes: 25 },
    krankenkasse: 'IKK Synthetisch', preferred_date: '2026-10-26', preferred_time: '09:00:00', notizen: null, created_at: '2026-10-20T09:00:00Z' }),
];

// 22.12.2026: erfundene Forderungen für das Mahnwesen; Form wie billing/api/mahnwesen.routes.js und
// offene-posten.js. Anzahl und Summen passen zu /api/billing/statistik unten (4 Zuzahlungen 60 €, 1 Ausfall 42 €).
const lead = (n) => '20000000-0000-4000-8000-' + String(n).padStart(12, '0');
const FORDERUNGEN = [ // [id, Patient, Vorname, Nachname, Rest, gezahlt, Verordnung vom, Mahnung]
  ['z1', 1, 'Erika', 'Musterfrau', 10, 0, '2026-09-20', null],
  ['z2', 2, 'Hans', 'Beispiel', 15, 5, '2026-08-20', { id: 'm2', level: 1, status: 'offen', sent_at: '2026-10-01T09:00:00Z' }],
  ['z3', 3, 'Petra', 'Probe', 20, 0, '2026-08-01', { id: 'm3', level: 2, status: 'offen', sent_at: '2026-10-19T09:00:00Z' }],
  ['z4', 4, 'Karl', 'Testmann', 15, 0, '2026-07-01', { id: 'm4', level: 3, status: 'offen', sent_at: '2026-10-05T09:00:00Z' }],
];
const AUSFALL = [
  { id: 'a1', rechnung_nr: 7, nummer: 'AF-0007', reason: 'no_show', amount_eur: 42, leistung_datum: '2026-09-28', service_name: 'Hornhautabtragung', status: 'offen', created_at: '2026-09-29T09:00:00Z', bezahlt_at: null, patient_name: 'Greta Fiktiv' },
  { id: 'a2', rechnung_nr: 6, nummer: 'AF-0006', reason: 'late_cancel', amount_eur: 30, leistung_datum: '2026-09-10', service_name: 'Nagelbearbeitung', status: 'bezahlt', created_at: '2026-09-11T09:00:00Z', bezahlt_at: '2026-09-20T09:00:00Z', patient_name: 'Maria Muster' },
  { id: 'a3', rechnung_nr: 5, nummer: 'AF-0005', reason: 'no_show', amount_eur: 30, leistung_datum: '2026-08-10', service_name: null, status: 'storniert', created_at: '2026-08-11T09:00:00Z', bezahlt_at: null, patient_name: 'Otto Platzhalter' },
];
const POSTEN = [
  ...FORDERUNGEN.map(([id, p, vn, nn, rest, gezahlt, datum]) => ({ art: 'zuzahlung', id, bezeichnung: 'Zuzahlung', nummer: null, patient_id: lead(p), patient: `${vn} ${nn}`, datum, tage: 30, gesamt: rest + gezahlt, bezahlt: gezahlt, betrag: rest, nachkassieren: gezahlt > 0 })),
  { art: 'ausfall', id: 'a1', bezeichnung: 'Ausfallrechnung', nummer: 'AF-0007', patient_id: lead(7), patient: 'Greta Fiktiv', datum: '2026-09-29', tage: 24, gesamt: 42, bezahlt: 0, betrag: 42 },
];
const summe = (art) => { const l = POSTEN.filter((p) => !art || p.art === art); return { anzahl: l.length, summe: l.reduce((s, p) => s + p.betrag, 0) }; };

/**
 * Antworten für `/api/*` (Express-Backend), je Pfad ein Objekt oder eine Funktion (o) => Objekt.
 * Unbekannte Pfade bekommen `{}`. Neue Endpunkte (z. B. Startseite, PLAN-V2 V6) hier eintragen.
 * Szenario 'fehler' → 503 für alle, 'langsam' → 2,5 s Verzögerung.
 */
export const API_ANTWORTEN = {
  '/api/attendance/report': { records: [] },
  '/api/mailversand/status': { aktiv: false, quelle: null, absender: null, fehler: null },
  '/api/ausfall-melden/berechtigung': { erlaubt: false, ziele: [], aktiv: false },
  // V9.04: Termin-Anfragen antworten leer statt gar nicht (vorher Konsolenfehler „Anfragen konnten nicht geladen werden“ in jedem Lauf).
  // 21.12.2026: mit erfundenen Anfragen (Spalten und Werte nach db/SCHEMA.sql booking_requests); leere Praxis bleibt leer.
  '/api/booking-request/list': (o, url) => ({ requests: o.szenario === 'leer' ? [] : TESTANFRAGEN.filter((r) => r.status === (url?.searchParams.get('status') || 'pending')) }),
  '/api/booking/get-slots': { slots: ['09:20', '11:00', '14:20', '16:20'] },
  '/api/booking/get-slots-praxis': { slots: ['09:20', '11:00', '14:20', '16:20'], businessId: null },
  // V6.B03 Abrechnungskarte (nur Inhaberin): erfundene Zahlen, Form wie billing/api/statistik.routes.js.
  // V9.04 (podoloji 16.11.): die leere Praxis bekommt Nullen, nicht die Zahlen der vollen.
  '/api/billing/statistik': (o) => (o.szenario === 'leer' ? {
    monatlich: [{ monat: '2026-10', umsatz: 0, bezahlt: 0, offen: 0 }],
    offene_zuzahlungen: 0, offene_zuzahlungen_summe: 0, offen_gesamt_summe: 0, offen_ausserhalb_fenster: 0,
    ausfallrechnungen: { offen: 0, offen_summe: 0, bezahlt: 0 }, mahnungen: { gesamt: 0, bezahlt: 0, offen: 0 },
  } : {
    monatlich: [{ monat: '2026-10', umsatz: 1230, bezahlt: 316.5, offen: 60 }],
    offene_zuzahlungen: 4, offene_zuzahlungen_summe: 60, offen_gesamt_summe: 102, offen_ausserhalb_fenster: 0,
    ausfallrechnungen: { offen: 1, offen_summe: 42, bezahlt: 0 }, mahnungen: { gesamt: 2, bezahlt: 0, offen: 2 },
  }),
  '/api/billing/mahnwesen/offene': (o) => (o.szenario === 'leer' ? [] : [
    ...FORDERUNGEN.map(([id, , vn, nn, rest, gezahlt, datum, mahnung]) => ({ art: 'zuzahlung', id, patient: { first_name: vn, last_name: nn }, zuzahlung_eur: rest, zuzahlung_gesamt: rest + gezahlt, bereits_gezahlt: gezahlt, ausstellungsdatum: datum, latest_mahnung: mahnung })),
    { art: 'ausfall', id: 'a1', patient: { first_name: 'Greta', last_name: 'Fiktiv' }, zuzahlung_eur: 42, zuzahlung_gesamt: 42, bereits_gezahlt: 0, rechnung_nr: 'AF-0007', leistung_datum: '2026-09-28', service_name: 'Hornhautabtragung', ausstellungsdatum: '2026-09-29T09:00:00Z', latest_mahnung: null },
  ]),
  '/api/billing/abrechnung/absetzung-sperren': { ok: true, sperren: {} },   // SK0: keine gesperrte Absetzung
  '/api/billing/ausfall/list': (o) => (o.szenario === 'leer' ? [] : AUSFALL),
  // Ops #419: den gemischten Bestand mit Rechnungen prüft offene-posten-probe.mjs.
  '/api/billing/offene-posten': (o) => { const leer = o.szenario === 'leer', nichts = { anzahl: 0, summe: 0 };
    return { posten: leer ? [] : POSTEN, summen: leer ? { gesamt: nichts, rechnung: nichts, ausfall: nichts, zuzahlung: nichts } : { gesamt: summe(), rechnung: summe('rechnung'), ausfall: summe('ausfall'), zuzahlung: summe('zuzahlung') },
      ungeklaert: 0, zuzahlung_extern: false, nur_eigene_standorte: false, mehrere_standorte: false }; },
};

/** Panels in der Reihenfolge von redesign/STATUS.md. */
export const PANELS = ['overview', 'calendar', 'anfragen', 'kunden', 'podologie-billing', 'fussstatus', 'verordnungen',
  'abrechnung', 'rechnungen', 'belegliste', 'mahnwesen', 'warteliste', 'ueberblick', 'anamnese', 'doctors',
  'fahrtenbuch', 'statistik', 'notizen', 'services', 'hours', 'team', 'vorlagen', 'settings', 'b2b', 'b2c',
  'feedback', 'beispielmodus'];

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };

/** Statischer Server nur für diesen Checkout. Fester Port (REDESIGN_PORT, Standard 18081), weil die
 *  Adresse in Bildern sichtbar wird (z. B. QR-Code der Mitarbeiter-App) — ein Zufallsport
 *  erzeugte bei jedem Lauf einen Pixel-Diff.
 *  `wurzel`: anderer Code-Stand, z. B. ein ausgepacktes `origin/main` (tools/redesign-basis.mjs)
 *  für die Alt-Referenz. Fixture und Werkzeuge kommen immer aus diesem Checkout. */
export async function starteServer({ wurzel = WURZEL } = {}) {
  const basisOrdner = normalize(wurzel);
  const server = createServer(async (req, res) => {
    try {
      const pfad = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const datei = normalize(join(basisOrdner, pfad === '/' ? '/dashboard.html' : pfad));
      if (!datei.startsWith(basisOrdner)) { res.writeHead(403); res.end(); return; }
      if (!(await stat(datei)).isFile()) throw new Error('kein File');
      res.writeHead(200, { 'Content-Type': MIME[extname(datei)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(await readFile(datei));
    } catch { res.writeHead(404); res.end('nicht gefunden'); }
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(Number(process.env.REDESIGN_PORT || 18081), '127.0.0.1', ok); });
  return { basis: `http://127.0.0.1:${server.address().port}`, stop: () => new Promise((ok) => server.close(ok)) };
}

export async function starteBrowser() { return chromium.launch(); }

/**
 * Öffnet dashboard.html in einem frischen Kontext.
 * @param {object} o  { basis, breite, hoehe, theme: 'hell'|'dunkel', design: 'alt'|'neu', rolle, szenario,
 *                      uhr?: ISO-Zeitpunkt (Standard Fr 23.10.2026 10:15 Berlin) }
 */
export async function oeffneDashboard(browser, o) {
  let fixture = await readFile(join(WURZEL, 'tools/browser-probe/redesign-fixture.js'), 'utf8');
  if (process.env.REDESIGN_SEKTOR) fixture = fixture.replace("sector: 'podologie'", `sector: '${process.env.REDESIGN_SEKTOR}'`);   // Fachbereich-Läufe (Phase 7)
  // Nur auf ausdrücklichen Wunsch einer Probe (z. B. gültige UUIDs für V2.09b); ohne Option bleibt die Fixture unverändert.
  if (typeof o.fixtureAnpassen === 'function') fixture = o.fixtureAnpassen(fixture);
  const kontext = await browser.newContext({ viewport: { width: o.breite, height: o.hoehe || 900 },
    deviceScaleFactor: 1, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  // Kein reducedMotion: 'reduce' — dashboard.css:7139 setzt dann `transform: none !important` auf alles,
  // und mobil bleibt die Seitenleiste offen über dem Inhalt (vorbestehend, STATUS.md Fehlerbuch R-01).
  // Bewegung stoppen die Bilder selbst (`animations: 'disabled'`).
  const page = await kontext.newPage();
  const protokoll = { konsole: [], seitenfehler: [], fremd: [], api: [] };
  page.on('console', (m) => { if (m.type() === 'error') protokoll.konsole.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => protokoll.seitenfehler.push(String(e.message).slice(0, 300)));

  const uhr = o.uhr ? new Date(o.uhr) : UHR;
  if (Number.isNaN(uhr.getTime())) throw new Error(`ungültige --uhr: ${o.uhr}`);
  await page.clock.setFixedTime(uhr);
  await page.addInitScript(({ theme, rolle, szenario, tag }) => {
    try {
      if (theme === 'dunkel') localStorage.setItem('im-theme', 'dark'); else localStorage.setItem('im-theme', 'light');
    } catch { /* egal */ }
    window.__rsDay = tag; window.__rsRolle = rolle; window.__rsSzenario = szenario;
  }, { theme: o.theme, rolle: o.rolle || 'owner', szenario: o.szenario || 'voll', tag: o.uhr ? berlinTag(uhr) : TAG });

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== o.basis) { protokoll.fremd.push(url.host); return route.abort(); }
    if (url.pathname === '/vendor/supabase-js.js') {
      return route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body: fixture });
    }
    if (url.pathname === '/api/config') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
        supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch-anon', apiBase: '/api',
        istKutu: o.istKutu === true, telemetryEnabled: false, designVorschau: true }) });
    }
    if (url.pathname.startsWith('/api/')) {
      protokoll.api.push(route.request().method() + ' ' + url.pathname);
      if (o.szenario === 'langsam') await new Promise((r) => setTimeout(r, 2500));
      if (o.szenario === 'fehler') {
        return route.fulfill({ status: 503, contentType: 'application/json',
          body: JSON.stringify({ error: 'Redesign-Fixture: Szenario fehler', code: 'RS_FEHLER' }) });
      }
      const antwort = API_ANTWORTEN[url.pathname];
      const body = typeof antwort === 'function' ? antwort(o, url) : (antwort ?? {});
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    }
    return route.continue();
  });

  const suche = o.design === 'neu' ? '?design=neu' : '?design=alt';
  await page.goto(`${o.basis}/dashboard.html${suche}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sidebarNav .sidebar-item', { state: 'attached', timeout: 20000 });
  await page.waitForFunction(() => { const a = document.getElementById('app'); return a && a.style.display !== 'none'; }, null, { timeout: 30000 });
  await ruhe(page);
  return { kontext, page, protokoll };
}

/** Wartet, bis das Netz ruhig ist (begrenzt) und ein Frame gezeichnet wurde. */
export async function ruhe(page, ms = 500) {
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
  await page.waitForTimeout(ms);
}

/** Bereich wechseln über die echte switchPanel-Funktion. Liefert false, wenn das Panel nicht aktiv wurde. */
export async function wechsle(page, id) {
  const ok = await page.evaluate(async (pid) => {
    if (typeof window.switchPanel !== 'function') return false;
    try { await window.switchPanel(pid); } catch { return false; }
    const el = document.getElementById('panel-' + pid);
    if (el) document.getElementById('mainArea')?.scrollTo(0, 0);
    return !!el?.classList.contains('active');
  }, id);
  await ruhe(page, 700);
  return ok;
}

/** Fixture-Protokoll aus der Seite (Lesen/Schreiben/unbekannte Tabellen). */
export async function fixtureLog(page) {
  return page.evaluate(() => {
    const l = window.__rsFixture || {};
    return { writes: l.writes || [], unbekannt: [...new Set(l.unbekannt || [])], rpc: [...new Set(l.rpc || [])],
      functions: l.functions || [], storage: l.storage || [] };
  });
}

// Führt die Funktionen aus api/ auf dem eigenen Server aus (früher Vercel).
// Bildet nur nach, was die Handler benutzen: req.query, req.body, res.status, res.json.
// Erreichbar nur über unseren Webserver (Traefik-IP-Liste), Adresse api.praxura.de/web/*.
import http from 'node:http';
import { isIP } from 'node:net';
import { pathToFileURL } from 'node:url';

const GRENZE = 256 * 1024;
/** Einmalige Kalender-Einrichtung; der Rückruf fragt kein Geheimnis ab und bleibt deshalb zu (guvenlik S-108). */
const GESPERRT = new Set(['setup-calendar', 'calendar-callback']);
/** Feste Liste: eine neue Datei in api/ wird erst mit einem Eintrag hier erreichbar. */
export const WEGE = Object.freeze({
  'config': () => import('../api/config.js'),
  'contact': () => import('../api/contact.js'),
  'demo-booking': () => import('../api/demo-booking.js'),
  'admin/data': () => import('../api/admin/data.js'),
  'admin/feedbacks': () => import('../api/admin/feedbacks.js'),
  'onboarding/check-email': () => import('../api/onboarding/check-email.js'),
  'onboarding/pending': () => import('../api/onboarding/pending.js'),
  'stripe/create-checkout-session': () => import('../api/stripe/create-checkout-session.js'),
  'stripe/portal-session': () => import('../api/stripe/portal-session.js'),
  'stripe/webhook': () => import('../api/stripe/webhook.js'),
});

/** @param {any} res @param {number} status @param {unknown} body */
function antwort(res, status, body) {
  if (res.headersSent) { res.end(); return; }
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

/**
 * Zu große Körper werden verworfen, aber zu Ende gelesen, damit die 413 ankommt; ab 5 MB wird getrennt.
 * @param {http.IncomingMessage} req @returns {Promise<string>}
 */
function lies(req) {
  return new Promise((ok, nein) => {
    /** @type {Buffer[]} */
    let teile = [];
    let n = 0;
    req.on('data', (/** @type {Buffer} */ t) => {
      n += t.length;
      if (n > 20 * GRENZE) req.destroy();
      else if (n > GRENZE) teile = [];
      else teile.push(t);
    });
    req.on('end', () => (n > GRENZE ? nein(Object.assign(new Error('zu gross'), { status: 413 })) : ok(Buffer.concat(teile).toString('utf8'))));
    req.on('error', nein);
  });
}

/** @param {string} roh @param {string} typ */
function koerper(roh, typ) {
  if (!roh) return undefined;
  if (typ.includes('application/json')) {
    try { return JSON.parse(roh); } catch { throw Object.assign(new Error('JSON'), { status: 400 }); }
  }
  if (typ.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(roh));
  return roh;
}

/** @param {Record<string, () => Promise<any>>} [wege] */
export function erzeugeServer(wege = WEGE) {
  const server = http.createServer(async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const url = new URL(req.url || '/', 'http://intern');
      if (url.pathname === '/gesund') return antwort(res, 200, { ok: true });
      const weg = url.pathname.replace(/^\/web\//, '').replace(/\.js$/, '').replace(/\/$/, '');
      if (!url.pathname.startsWith('/web/') || !Object.hasOwn(wege, weg)) return antwort(res, 404, { error: 'Nicht gefunden' });
      const modul = await wege[weg]();

      req.query = {};
      for (const k of new Set(url.searchParams.keys())) { const v = url.searchParams.getAll(k); req.query[k] = v.length > 1 ? v : v[0]; }
      if (weg === 'demo-booking' && [req.query.action].flat().some((a) => GESPERRT.has(a))) return antwort(res, 404, { error: 'Nicht gefunden' });
      req.url = '/api/' + weg + url.search;
      // Von außen kommende Vercel-Header zählen hier nie; die echte Adresse liefert nur unser Webserver.
      delete req.headers['x-vercel-forwarded-for'];
      const ip = req.headers['x-praxura-client-ip'];
      delete req.headers['x-real-ip'];
      delete req.headers['x-forwarded-for'];
      if (typeof ip === 'string' && isIP(ip.trim())) req.headers['x-forwarded-for'] = ip.trim();

      // Der Stripe-Webhook prüft die Signatur über die unveränderten Bytes und liest selbst.
      if (modul.config?.api?.bodyParser !== false && !['GET', 'HEAD'].includes(req.method)) {
        req.body = koerper(await lies(req), String(req.headers['content-type'] || ''));
      }
      res.status = (/** @type {number} */ c) => { res.statusCode = c; return res; };
      res.json = (/** @type {unknown} */ d) => {
        if (!res.hasHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(d));
        return res;
      };
      await modul.default(req, res);
    } catch (err) {
      const status = /** @type {any} */ (err)?.status || 500;
      if (status === 500) console.error('[web-api]', /** @type {any} */ (err)?.name); // Meldungstext kann Personendaten tragen
      antwort(res, status, { error: status === 413 ? 'Anfrage zu groß' : status === 400 ? 'Ungültige Anfrage' : 'Anfrage konnte nicht verarbeitet werden.' });
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 15_000;
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const server = erzeugeServer().listen(Number(process.env.PORT) || 3000, () => console.log('[web-api] bereit'));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

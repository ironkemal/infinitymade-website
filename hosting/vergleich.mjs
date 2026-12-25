// Vergleicht den neuen Webserver mit einer Referenz: Status, Ziel, Kopfzeilen, Inhalt.
// node hosting/vergleich.mjs <neu: http://127.0.0.1:18090 | https://IP> <referenz: https://IP> [jede n-te Datei]
import http from 'node:http';
import https from 'node:https';
import { createHash } from 'node:crypto';
import { dateien, opsDateien } from './erzeuge.mjs';

const [neu, alt, jede = '1'] = process.argv.slice(2);
/** @type {Record<string, any>} */
const agenten = { 'http:': new http.Agent({ keepAlive: true, maxSockets: 12 }), 'https:': new https.Agent({ keepAlive: true, maxSockets: 12, rejectUnauthorized: false }) };
const KOPF = ['content-type', 'location', 'cache-control', 'content-security-policy', 'permissions-policy', 'referrer-policy', 'strict-transport-security',
  'x-content-type-options', 'x-frame-options', 'x-xss-protection', 'x-robots-tag'];

/** @param {string} basis @param {string} host @param {string} pfad @param {number} [versuch] @returns {Promise<any>} */
function hole(basis, host, pfad, versuch = 0) {
  const b = new URL(basis);
  const m = /** @type {any} */ (b.protocol === 'http:' ? http : https);
  return new Promise((ok, nein) => {
    const r = m.request({ host: b.hostname, port: b.port, path: encodeURI(pfad), servername: host, headers: { Host: host }, agent: agenten[b.protocol], timeout: 15000 }, (/** @type {any} */ a) => {
      const h = createHash('sha1');
      let n = 0;
      a.on('data', (/** @type {Buffer} */ d) => { h.update(d); n += d.length; });
      a.on('end', () => ok({ status: a.statusCode, kopf: a.headers, hash: a.statusCode >= 300 && a.statusCode < 400 ? '' : h.digest('hex'), n }));
    });
    r.on('timeout', () => r.destroy(new Error('Zeit')));
    r.on('error', nein);
    r.end();
  }).catch((e) => { if (versuch < 2) return hole(basis, host, pfad, versuch + 1); throw e; });
}

/** Gleichbedeutendes gleich schreiben; auf Weiterleitungen dürfen wir mehr Schutzkopfzeilen senden als Vercel. @param {any} x */
function glaette(x) {
  const k = x.kopf;
  k['content-type'] = String(k['content-type'] || '').replace('application/javascript', 'text/javascript').replace('application/xml', 'text/xml; charset=utf-8').replace(/^(application\/x-font-type1|application\/octet-stream|text\/plain)$/, '');
  if (x.status >= 300 && x.status < 400) x.kopf = { location: k.location };
  if (x.status === 404) k['content-type'] = '';
}

/** @type {string[][]} */
const faelle = [];
const sonder = ['/', '/index.html', '/blog', '/blog/', '/daten/', '/daten/podologie', '/kundenbereich', '/kundenbereich/', '/kundenbereich.html', '/praxis', '/praxis/', '/installieren', '/installieren/',
  '/install.sh', '/install.ps1', '/datenschutz-app', '/ops', '/ops/a/b', '/ops/index.html', '/admin.html', '/login', '/login.html', '/dashboard', '/dashboard.html', '/dashboard/', '/onboarding.html', '/kalender.html',
  '/employee-signup.html', '/nichtda.html', '/module', '/module/', '/package.json', '/vercel.json', '/CLAUDE.md', '/setup.html', '/tools/', '/api-backend/server.js', '/.gitignore', '/index.html?x=1',
  '/daten/physiotherapie/langfristiger-heilmittelbedarf-g80.html', '/favicon.svg', '/widget/booking-widget.html'];
for (const h of ['praxura.de', 'www.praxura.de', 'app.praxura.de', 'admin.praxura.de']) for (const p of sonder) faelle.push([h, p]);
dateien().forEach((d, i) => { if (i % Number(jede) === 0) faelle.push(['praxura.de', '/' + d]); });
for (const p of ['/', '/nichtda', '/SETUP.md', '/schema.sql', ...opsDateien().map((d) => d.slice(3))]) faelle.push(['ops.infinitymade.de', p]);

let gut = 0;
/** @type {Map<string, string[]>} */
const anders = new Map();
await Promise.all([...Array(12).keys()].map(async (k) => {
  for (let i = k; i < faelle.length; i += 12) {
    const [h, p] = faelle[i];
    /** @type {any[]} */
    const [a, n] = await Promise.all([hole(alt, h, p), hole(neu, h, p)]).catch((e) => [{ status: 'Fehler' }, { status: e.message, kopf: {} }]);
    for (const x of [a, n]) if (x.kopf) glaette(x);
    const diff = a.status !== n.status ? [`status ${a.status} → ${n.status}`] : [
      ...(a.hash !== n.hash ? [`inhalt anders`] : []),
      ...KOPF.filter((x) => (a.kopf[x] || '') !== (n.kopf[x] || '')).map((x) => `${x}: ${String(a.kopf[x]).slice(0, 60)} → ${String(n.kopf[x]).slice(0, 60)}`)];
    if (!diff.length) gut++;
    for (const d of diff) anders.set(d, [...(anders.get(d) || []), h + p]);
  }
}));
console.log(`${gut}/${faelle.length} gleich`);
for (const [d, l] of [...anders].sort((x, y) => y[1].length - x[1].length)) console.log(`${l.length}× ${d}\n     ${l.slice(0, 5).join('  ')}`);
process.exit(anders.size ? 1 : 0);

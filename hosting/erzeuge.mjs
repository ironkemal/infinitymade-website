// Baut den Auslieferungsordner und das Caddyfile für den eigenen Webserver (kobi).
// Quelle bleibt vercel.json + .vercelignore: ein zweites Regelwerk würde auseinanderlaufen.
// Aufruf: node hosting/erzeuge.mjs <Zielordner>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const WEB_API = 'https://api.praxura.de';
/** Übergang: Vercel nimmt die Domain auch nach dem DNS-Wechsel an, solange sie im Projekt steht. */
const VERCEL = 'https://216.198.79.1';
const NIE = /^(api\/|package(-lock)?\.json$|vercel\.json$|\.|hosting\/)/;

/** @param {string[]} args */
const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter(Boolean);

/** Was Vercel heute ausliefert: versionierte Dateien ohne .vercelignore. */
export function dateien() {
  const gesperrt = new Set(git(['ls-files', '-z', '-i', '-c', '--exclude-from=.vercelignore']));
  return git(['ls-files', '-z']).filter((d) => !gesperrt.has(d) && !NIE.test(d) && !d.startsWith('ops/'));
}
/** Das Cockpit (eigene Wurzel ops/). Positivliste: Notizen, SQL und Workflow-JSON gehören nicht ins Netz. */
export const opsDateien = () => git(['ls-files', '-z', 'ops'])
  .filter((d) => (/\.(html|js|css|svg|png|ico|woff2)$/.test(d) || d === 'ops/fonts/OFL-IBM-Plex.txt') && !/\.test\.js$/.test(d) && !/^ops\/(tools|ingest)\//.test(d));

/**
 * Vercel-Pfadmuster → RE2. RE2 kennt kein (?!…), deshalb wird genau diese eine Form
 * als verneinter Matcher ausgedrückt; Unbekanntes bricht den Bau ab statt still zu fehlen.
 * @param {string} source
 */
export function muster(source) {
  const nicht = /^\/\(\(\?!(.+)\)\.\*\)$/.exec(source);
  if (nicht) return { nicht: `^/(${nicht[1]})` };
  const re = source
    .replace(/\/:([a-z]+)\*/g, '(?:/(.*))?')
    .replace(/:([a-z]+)\(([^)]*)\)/g, '($2)')
    .replace(/\.(html|sh|ps1|cmd|js|css|svg|png)(?![a-z])/g, (m, e, i, s) => (s[i - 1] === '\\' ? m : `\\.${e}`));
  if (/\(\?!|\(\?<|:[a-z]/.test(re.replace(/\(\?:/g, '('))) throw new Error('Muster nicht übersetzbar: ' + source);
  return { re: `^${re}$` };
}
/** @param {string} s */
const q = (s) => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
/** Regex-Argument: Caddy liest Backticks roh. @param {string} s */
const roh = (s) => '`' + s + '`';

/** @param {string} name @param {any} regel @param {string[]} [extra] */
function matcher(name, regel, extra = []) {
  const m = muster(regel.source), z = [`\t@${name} {`];
  z.push(m.nicht ? `\t\tnot path_regexp ${roh(m.nicht)}` : `\t\tpath_regexp ${name} ${roh(/** @type {string} */ (m.re))}`);
  for (const h of regel.has || []) { if (h.type !== 'host') throw new Error('has: ' + h.type); z.push(`\t\thost ${h.value}`); }
  for (const h of regel.missing || []) { if (h.type !== 'host') throw new Error('missing: ' + h.type); z.push(`\t\tnot host ${h.value}`); }
  return [...z, ...extra.map((e) => '\t\t' + e), '\t}'];
}

/** @param {any} v vercel.json @param {string} prefix */
function kopfzeilen(v, prefix) {
  return v.headers.flatMap((/** @type {any} */ r, /** @type {number} */ i) => {
    const paare = r.headers.filter((/** @type {any} */ h) => !h.key.startsWith('x-vercel-'));
    if (!paare.length) return [];
    return [...matcher(prefix + i, r), `\theader @${prefix}${i} {`, ...paare.map((/** @type {any} */ h) => `\t\t${h.key} ${q(h.value)}`), '\t}'];
  });
}

/** @param {any} v @param {any} ops */
export function caddyfile(v, ops) {
  const apiWeg = (/** @type {string} */ name, /** @type {string[]} */ innen) => [`(api_${name}) {`, '\t@api path /api/*', '\thandle @api {', '\t\theader ?Cache-Control "no-store"', ...innen, '\t}', '}', ''];
  const z = ['# ERZEUGT von hosting/erzeuge.mjs aus vercel.json — nicht von Hand ändern.', '{', '\tadmin off', '\tauto_https off', '\tpersist_config off',
    // Nur Traefik im selben Docker-Netz spricht uns an; es überschreibt X-Forwarded-For selbst.
    '\tservers {', '\t\ttrusted_proxies static private_ranges', '\t}', '}', '',
    '(aus) {', '\tencode zstd gzip', '\tfile_server {', '\t\tdisable_canonical_uris', '\t\tetag_file_extensions .etag', '\t\thide *.etag', '\t}', '}', ''];
  // Die Funktionen aus api/ laufen nicht hier; dieses Image trägt kein Geheimnis.
  const durch = (/** @type {string} */ host) => ['\t\theader_up Host ' + host, '\t\theader_up X-Praxura-Client-Ip {client_ip}',
    ...['X-Frame-Options', 'X-Content-Type-Options', 'X-Xss-Protection', 'Referrer-Policy', 'Strict-Transport-Security', 'Content-Security-Policy', 'Permissions-Policy', 'Cache-Control', 'Server'].map((k) => `\t\theader_down -${k}`)];
  const apiKopf = (/** @type {string} */ host) => durch(host).filter((x) => !/-Cache-Control/.test(x)).map((x) => '\t' + x);
  z.push(...apiWeg('eigen', ['\t\turi strip_prefix /api', '\t\trewrite * /web{uri}', `\t\treverse_proxy ${WEB_API} {`, ...apiKopf(new URL(WEB_API).host), '\t\t}']));
  z.push(...apiWeg('vercel', [`\t\treverse_proxy ${VERCEL} {`, ...apiKopf('{host}'), '\t\t\ttransport http {', '\t\t\t\ttls_server_name praxura.de', '\t\t\t}', '\t\t}']));
  z.push('http://ops.infinitymade.de:8080 {', '\troot * /srv/ops', '\troute {', '\theader Strict-Transport-Security "max-age=63072000"', '\theader Cache-Control "public, max-age=0, must-revalidate"',
    ...kopfzeilen(ops, 'o'), '\ttry_files {path} {path}/index.html =404', '\timport aus', '\t}', '}', '');
  z.push(':8080 {', '\troot * /srv/www', '\t@gesund path /-/gesund', '\t@seite not path /api/* /kunden-api/*', '\troute {', '\trespond @gesund "ok" 200', '\theader @seite Cache-Control "public, max-age=0, must-revalidate"', ...kopfzeilen(v, 'h'));
  v.redirects.forEach((/** @type {any} */ r, /** @type {number} */ i) => {
    const ziel = r.destination.replace(':bereich', `{re.r${i}.1}`);
    if (/:[a-z]/.test(ziel.replace(/^https?:/, ''))) throw new Error('Ziel: ' + r.destination);
    z.push(...matcher('r' + i, r), `\tredir @r${i} ${ziel}{?query} ${r.permanent ? 308 : 307}`);
  });
  const kunden = v.rewrites.find((/** @type {any} */ r) => r.source === '/kunden-api/:path*');
  const ku = new URL(kunden.destination.replace('/:path*', ''));
  z.push('\thandle_path /kunden-api/* {', `\t\trewrite * ${ku.pathname}{uri}`, `\t\treverse_proxy ${ku.origin} {`, ...durch(ku.host).map((x) => '\t' + x), '\t\t}', '\t}');
  // API_ZIEL=eigen, sobald der Dienst web-api seine Zugangsdaten hat; bis dahin antwortet Vercel.
  z.push('\timport api_{$API_ZIEL:vercel}');
  v.rewrites.filter((/** @type {any} */ r) => r !== kunden).forEach((/** @type {any} */ r, /** @type {number} */ i) => {
    if (/[:(*]/.test(r.source + r.destination)) throw new Error('Rewrite: ' + r.source);
    z.push(`\t@w${i} path ${r.source}`, `\trewrite @w${i} ${r.destination}`);
  });
  z.push('\ttry_files {path} {path}/index.html =404', '\timport aus', '\t}', '\thandle_errors 404 {', '\t\trewrite * /404.html', '\t\tfile_server {', '\t\t\tstatus 404', '\t\t}', '\t}', '}', '');
  return z.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const ziel = process.argv[2];
  if (!ziel) throw new Error('Zielordner fehlt');
  const kopie = (/** @type {string} */ von, /** @type {string} */ nach) => { mkdirSync(dirname(nach), { recursive: true }); copyFileSync(von, nach);
    // Kennung aus dem Inhalt: sonst lädt jeder Browser nach jedem Bau alles neu (Caddy nimmt sonst die Bauzeit).
    writeFileSync(nach + '.etag', `"${createHash('sha256').update(readFileSync(von)).digest('hex').slice(0, 20)}"`);
  };
  const www = dateien(), ops = opsDateien();
  if (www.length < 500 || ops.length < 20) throw new Error(`Zu wenige Dateien: ${www.length}/${ops.length}`);
  for (const d of www) kopie(d, join(ziel, 'www', d));
  for (const d of ops) kopie(d, join(ziel, d));
  writeFileSync(join(ziel, 'Caddyfile'), caddyfile(JSON.parse(readFileSync('vercel.json', 'utf8')), JSON.parse(readFileSync('ops/vercel.json', 'utf8'))));
  console.log(`www ${www.length}, ops ${ops.length} Dateien`);
}

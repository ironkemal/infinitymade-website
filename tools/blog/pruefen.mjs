// Qualitätstor für Blogartikel. Ein Fund = keine Veröffentlichung.
//   node tools/blog/pruefen.mjs [slug …]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ohneHtml, textstuecke, woerter } from './render.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ARTIKEL_DIR = join(ROOT, 'tools', 'blog', 'artikel');

const TEXTFELDER = ['slug', 'datum', 'stand', 'titel', 'ueberschrift', 'kurzname', 'beschreibung', 'suchphrase', 'rubrik', 'h1', 'h1_soft', 'lede', 'merksatz', 'cta_titel', 'cta_text', 'karte_titel', 'karte_text', 'llms'];

// Zusagen, die Praxura nicht macht oder nicht machen darf, und Floskeln.
const VERBOTEN = [
  /Cloud-Praxissoftware/i, /Praxura-Cloud/i, /gehostet von Praxura/i, /C5-zertifiziert/i, /DSGVO-zertifiziert/i, /393-konform/i,
  /100\s?% sicher/i, /rechtssicher/i, /garantiert/i, /InfinityMade/i, /WhatsApp/i, /immer aktuell/i,
  /Praxura (rechnet|übernimmt die Abrechnung|reicht)/i, /Praxura kostet/i, /revolution/i, /nahtlos/i, /in der heutigen/i, /Gamechanger/i,
];

export function ladeArtikel(dir = ARTIKEL_DIR) {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
    const a = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (`${a.slug}.json` !== f) throw new Error(`${f}: slug und Dateiname passen nicht zusammen`);
    return a;
  });
}

/** @param {string} text */
function fuenfer(text) {
  const w = text.toLowerCase().split(/[^\p{L}\p{N}§€%]+/u).filter(Boolean);
  const s = new Set();
  for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(' '));
  return s;
}

/** Anteil gleicher Fünf-Wort-Folgen, bezogen auf den kürzeren Text. @param {string} a @param {string} b */
export function ueberlappung(a, b) {
  const x = fuenfer(a), y = fuenfer(b);
  let gleich = 0;
  for (const k of x) if (y.has(k)) gleich++;
  return gleich / Math.max(1, Math.min(x.size, y.size));
}

/** @param {any} a @param {any[]} alle @param {string} [root] @returns {string[]} */
export function pruefeArtikel(a, alle, root = ROOT) {
  /** @type {string[]} */
  const f = [];
  for (const k of TEXTFELDER) if (typeof a[k] !== 'string' || !a[k].trim()) f.push(`Feld fehlt: ${k}`);
  if (!Array.isArray(a.abschnitte) || !Array.isArray(a.faq) || !Array.isArray(a.quellen) || !Array.isArray(a.cta_link)) f.push('abschnitte, faq, quellen und cta_link müssen Listen sein');
  if (f.length) return f;

  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(a.slug)) f.push('slug: nur a-z, 0-9 und Bindestrich');
  for (const k of ['datum', 'stand']) if (!/^20\d\d-\d\d-\d\d$/.test(a[k])) f.push(`${k}: JJJJ-MM-TT erwartet`);
  if (a.titel.length > 70) f.push(`titel zu lang (${a.titel.length} > 70)`);
  if (a.beschreibung.length < 90 || a.beschreibung.length > 170) f.push(`beschreibung: ${a.beschreibung.length} Zeichen, 90-170 erwartet`);
  if (a.abschnitte.length < 4 || a.abschnitte.length > 8) f.push('4 bis 8 Abschnitte erwartet');
  for (const [i, s] of a.abschnitte.entries()) {
    for (const k of ['nav', 'tag', 'titel', 'lede']) if (!s[k]) f.push(`Abschnitt ${i + 1}: ${k} fehlt`);
    if (!Array.isArray(s.bloecke) || s.bloecke.length < 1) f.push(`Abschnitt ${i + 1}: bloecke fehlen`);
    if (s.tabelle && s.tabelle.some((/** @type {string[]} */ r) => r.length !== s.tabelle[0].length)) f.push(`Abschnitt ${i + 1}: Tabelle hat ungleiche Spaltenzahl`);
  }
  if (f.length) return f;
  if (!a.abschnitte.some((/** @type {any} */ s) => s.tabelle)) f.push('mindestens eine Tabelle erwartet');
  if (a.faq.length < 3) f.push('mindestens 3 FAQ erwartet');
  const n = woerter(a);
  if (n < 800) f.push(`nur ${n} Wörter, mindestens 800 erwartet`);

  if (a.quellen.length < 2) f.push('mindestens 2 Quellen erwartet');
  for (const q of a.quellen) {
    if (!q.titel || !/^https:\/\//.test(q.url ?? '')) f.push(`Quelle ohne Titel oder https-Adresse: ${q.titel ?? '?'}`);
    if (/praxura\.de|infinitymade\.de/.test(q.url ?? '')) f.push('eigene Seite zählt nicht als Quelle');
  }

  const text = textstuecke(a).join('\n');
  for (const v of VERBOTEN) { const m = text.match(v); if (m) f.push(`verbotene Formulierung: „${m[0]}“`); }
  if (/ – | — /.test(text)) f.push('Gedankenstrich im Text, bitte Satz umbauen');

  const roh = JSON.stringify(a);
  const links = new Set([...roh.matchAll(/href=\\?["'](\/[^"'\\#?]*)/g)].map(m => m[1]).concat(a.cta_link[0]));
  for (const l of links) {
    if (l.endsWith('/index.html')) f.push(`Link bitte ohne index.html: ${l}`);
    const pfad = l === '/' ? 'index.html' : l.slice(1) + (l.endsWith('/') ? 'index.html' : '');
    if (existsSync(join(root, pfad))) continue;
    const ziel = alle.find(x => `/blog/${x.slug}.html` === l);
    if (!ziel) f.push(`interner Link ohne Ziel: ${l}`);
    else if (ziel.datum > a.datum) f.push(`Link auf späteren Artikel (${ziel.datum}): ${l}`);
  }
  if (links.size < 4) f.push(`nur ${links.size} interne Links, mindestens 4 erwartet`);

  for (const x of alle) {
    if (x.slug === a.slug) continue;
    if (x.datum === a.datum) f.push(`gleiches Datum wie ${x.slug}`);
    if (x.suchphrase?.toLowerCase() === a.suchphrase.toLowerCase()) f.push(`gleiche Suchphrase wie ${x.slug}`);
    const u = ueberlappung(text, textstuecke(x).join('\n'));
    if (u > 0.12) f.push(`${Math.round(u * 100)} % Textgleichheit mit ${x.slug}`);
  }
  for (const datei of readdirSync(join(root, 'blog')).filter(d => d.endsWith('.html') && d !== 'index.html' && d !== `${a.slug}.html`)) {
    if (alle.some(x => `${x.slug}.html` === datei)) continue;
    const html = readFileSync(join(root, 'blog', datei), 'utf8');
    const haupt = html.slice(html.indexOf('<h1'), html.indexOf('<!-- FOOTER -->')).replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ');
    const u = ueberlappung(text, ohneHtml(haupt));
    if (u > 0.15) f.push(`${Math.round(u * 100)} % Textgleichheit mit blog/${datei}`);
  }
  return f;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const alle = ladeArtikel();
  const nur = process.argv.slice(2);
  let fehler = 0;
  for (const a of alle.filter(x => !nur.length || nur.includes(x.slug))) {
    const f = pruefeArtikel(a, alle);
    fehler += f.length;
    console.log(`${f.length ? 'ROT ' : 'ok  '} ${a.datum} ${a.slug} (${f.length ? '' : `${woerter(a)} Wörter`})${f.map(x => `\n     - ${x}`).join('')}`);
  }
  process.exitCode = fehler ? 1 : 0;
}

#!/usr/bin/env node
// Veröffentlicht fällige Blogartikel: tools/blog/artikel/<slug>.json → blog/<slug>.html,
// dazu Karte im Blog-Index, sitemap.xml und llms.txt. Je Artikel nur einmal; ein zweiter Lauf ändert nichts.
//   node tools/blog/freigabe.mjs [--heute=JJJJ-MM-TT] [--dry] [--neu-bauen]
// --neu-bauen schreibt bereits veröffentlichte Artikel aus ihrer JSON neu (nach Korrekturen).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASIS_URL, ohneHtml, renderArtikel, renderKarte } from './render.mjs';
import { ARTIKEL_DIR, ROOT, ladeArtikel, pruefeArtikel } from './pruefen.mjs';

/** @param {string} text @param {string} anker @param {string} neu @param {'davor'|'danach'} wo */
function einfuegen(text, anker, neu, wo) {
  const i = text.indexOf(anker);
  if (i < 0) throw new Error(`Anker nicht gefunden: ${anker}`);
  const p = wo === 'davor' ? i : i + anker.length;
  return text.slice(0, p) + neu + text.slice(p);
}

/** @param {{heute: string, root?: string, artikelDir?: string, dry?: boolean, neuBauen?: boolean}} o */
export function freigabe({ heute, root = ROOT, artikelDir = ARTIKEL_DIR, dry = false, neuBauen = false }) {
  const lies = (/** @type {string} */ p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
  const alle = ladeArtikel(artikelDir);
  const vorlage = lies('blog/zuzahlung-podologie.html');
  const dateien = { index: lies('blog/index.html'), sitemap: lies('sitemap.xml'), llms: lies('llms.txt') };
  /** @type {string[]} */ const neu = [];
  /** @type {string[]} */ const gestoppt = [];
  /** @type {Array<[string, string]>} */ const seiten = [];

  for (const a of alle.filter(x => x.datum <= heute).sort((x, y) => x.datum.localeCompare(y.datum))) {
    const pfad = `blog/${a.slug}.html`;
    const url = `${BASIS_URL}/${pfad}`;
    const vorhanden = existsSync(join(root, pfad));
    if (vorhanden && !neuBauen) continue;
    const fehler = pruefeArtikel(a, alle, root);
    if (fehler.length) { gestoppt.push(`${a.slug}: ${fehler.join('; ')}`); continue; }
    seiten.push([pfad, renderArtikel(a, vorlage)]);
    if (vorhanden) continue;
    neu.push(url);
    dateien.index = einfuegen(dateien.index, '<div class="bi-posts">\n\n', renderKarte(a), 'danach');
    dateien.sitemap = einfuegen(dateien.sitemap, '</urlset>', `  <url><loc>${url}</loc><lastmod>${a.datum}</lastmod></url>\n`, 'davor');
    const zeilen = dateien.llms.split('\n');
    const letzte = zeilen.findLastIndex(z => z.startsWith('/blog/'));
    if (letzte < 0) throw new Error('llms.txt: Blogliste nicht gefunden');
    zeilen.splice(letzte + 1, 0, `/${pfad} — ${ohneHtml(a.llms)}`);
    dateien.llms = zeilen.join('\n');
  }

  if (!dry) {
    for (const [p, html] of seiten) writeFileSync(join(root, p), html);
    if (neu.length) {
      writeFileSync(join(root, 'blog/index.html'), dateien.index);
      writeFileSync(join(root, 'sitemap.xml'), dateien.sitemap);
      writeFileSync(join(root, 'llms.txt'), dateien.llms);
    }
  }
  const vorrat = alle.filter(x => x.datum > heute).length;
  return { datum: heute, neu, gestoppt, vorrat, gebaut: seiten.length };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (/** @type {string} */ n) => process.argv.find(a => a.startsWith(`--${n}=`))?.split('=')[1];
  const heute = arg('heute') ?? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const lauf = freigabe({ heute, dry: process.argv.includes('--dry'), neuBauen: process.argv.includes('--neu-bauen') });
  writeFileSync(join(ROOT, 'tools/blog/_lauf.json'), JSON.stringify(lauf, null, 2));
  console.log(JSON.stringify(lauf, null, 2));
}

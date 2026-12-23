#!/usr/bin/env node
// tools/bekci-ajan/mevzuat-fark.mjs --eski=DIR --neu=DIR --von=JJJJ-AA-GG --bis=JJJJ-AA-GG
// Ne: Prüfstand'daki bütün örnek reçeteleri eski ve yeni kuralla karşılaştırır.
// Niye: Prüfstand örneklerinin tarihi hep bugünkü dönemdedir; "yeni tarihten sonra denetimi atla" hilesini ya da
// hatasını görmez (guvenlik 23.12.2026). Kural: yürürlükten önce ve tarihsiz sonuç birebir aynı; sonrasında
// daha önce verilen hiçbir engel/uyarı türü bütünüyle kaybolamaz.
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const ALANLAR = ['ausstellungsdatum', 'behandlungsbeginn'];
const GUN = 86400000;
const zaman = (/** @type {any} */ t) => (/^\d{4}-\d{2}-\d{2}/.test(String(t || '')) ? Date.parse(`${String(t).slice(0, 10)}T00:00:00Z`) : NaN);

/**
 * Reçetedeki iki tarihi aradaki fark korunarak kaydırır.
 * @param {any} e @param {number} hedef @param {'once' | 'sonra'} yon once: en geç tarih = hedef · sonra: en erken tarih = hedef
 */
export function kaydir(e, hedef, yon) {
  const t = ALANLAR.map(a => zaman(e[a])).filter(Number.isFinite);
  if (!t.length) return null;
  const fark = hedef - (yon === 'once' ? Math.max(...t) : Math.min(...t));
  const y = { ...e };
  for (const a of ALANLAR) if (Number.isFinite(zaman(e[a]))) y[a] = new Date(zaman(e[a]) + fark).toISOString().slice(0, 10);
  return y;
}

/**
 * @param {{ eski: (e: any) => any, yeni: (e: any) => any, girdiler: any[], von: string, bis: string }} p
 * @returns {{ hatalar: string[], sonraDegisen: number, sayi: number }}
 */
export function karsilastir({ eski, yeni, girdiler, von, bis }) {
  /** @type {string[]} */
  const hatalar = [];
  /** @type {Set<string>} */ const kodEski = new Set();
  /** @type {Set<string>} */ const kodYeni = new Set();
  const kodlar = (/** @type {any} */ s) => [...(s?.blockers || []), ...(s?.warnings || [])].map(b => b.code);
  let sonraDegisen = 0;
  girdiler.forEach((g, i) => {
    const tarihsiz = { ...g };
    for (const a of ALANLAR) delete tarihsiz[a];
    for (const [ad, e] of /** @type {Array<[string, any]>} */ ([['tarihsiz', tarihsiz], ['yürürlükten önce', kaydir(g, zaman(von) - GUN, 'once')]])) {
      if (e && !isDeepStrictEqual(eski({ ...e }), yeni({ ...e }))) hatalar.push(`örnek ${i + 1}: ${ad} sonuç değişmiş`);
    }
    const s = kaydir(g, zaman(bis), 'sonra');
    if (!s) return;
    const a = eski({ ...s }), b = yeni({ ...s });
    if (!isDeepStrictEqual(a, b)) sonraDegisen++;
    kodlar(a).forEach(k => kodEski.add(k));
    kodlar(b).forEach(k => kodYeni.add(k));
  });
  for (const k of kodEski) if (!kodYeni.has(k)) hatalar.push(`yeni dönemde hiç verilmeyen denetim: ${k}`);
  return { hatalar, sonraDegisen, sayi: girdiler.length };
}

const YOL = 'api-backend/ai/validators';
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const f = Object.fromEntries(process.argv.slice(2).map(a => /** @type {[string, string]} */ (a.replace(/^--/, '').split(/=(.*)/s).slice(0, 2))));
  if (!f.eski || !f.neu || Number.isNaN(zaman(f.von)) || Number.isNaN(zaman(f.bis))) { console.error('eksik: --eski --neu --von --bis'); process.exit(2); }
  const al = async (/** @type {string} */ kok) => (await import(pathToFileURL(resolve(kok, YOL, 'validate.js')).href)).validateRezept;
  const dizin = join(f.eski, YOL, '__tests__/fixtures/pruefstand');
  const girdiler = readdirSync(dizin).filter(d => d.endsWith('.json')).flatMap(d => JSON.parse(readFileSync(join(dizin, d), 'utf8'))).map(x => x.eingabe).filter(Boolean);
  const s = karsilastir({ eski: await al(f.eski), yeni: await al(f.neu), girdiler, von: f.von, bis: f.bis });
  console.log(`${s.sayi} örnek reçete; yürürlükten sonra sonucu değişen: ${s.sonraDegisen}`);
  if (s.hatalar.length) { console.error(s.hatalar.slice(0, 20).join('\n')); process.exit(1); }
}

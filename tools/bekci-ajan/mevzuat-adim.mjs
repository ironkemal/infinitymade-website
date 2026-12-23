#!/usr/bin/env node
// tools/bekci-ajan/mevzuat-adim.mjs
// Ne: mevzuat-uygula.yml'in ajan dışındaki bütün adımları (saf fonksiyonlar + CLI).
// Niye: SPEC §3.0h. Ajanın ürettiği hiçbir şey denetlenmeden sonraki adıma geçmez: özet (kural.json)
// belgede birebir geçen alıntıya, kod mevzuat-kapi.mjs'e, yayın onaylanan yamanın SHA'sına bağlıdır.
//
// Komutlar:
//   ilgili         --vaka=F                                              → evet | hayir (bekci-quellen.yml tetiği)
//   befund         --vaka=F --out=F                                      → stdout: quelle_id=…
//   kural-kontrol  --kural=F --belgeler=DIR --quelle-id=ID --out=F        → stdout: sonuc=uygula|elle|etkisiz
//   paket          --kural=F --belgeler=DIR --ajan=DIR --tarih=JJJJ-AA-GG --out=F   (çalışma ağacına yazar)
//   entscheidung   --kural=F --denetim=F --patch=F --paket=F --quellen-vaka=ID --out=F
//   elle           --kural=F --paket=F --grund=ozet|kapi|test|denetci --quelle-id=ID --out=F
//   yayin-kontrol  --vaka=F --patch=F                                     (yamalı kodu ÇALIŞTIRMAZ)
//   yama-kapi      --vaka=F --patch=F                                     (kapıyı onaylanan yamada yeniden dener; ağacı eski hâline getirir)

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sha256, parseDiff } from './dogrula.mjs';
import { nesneSirIceriyor, sirIceriyor } from './cli.mjs';
import { gecerliTarihMi, kaynakKisaAd } from './quellen-bewerten.mjs';
import { onayIzi } from './vaka.mjs';
import { iz } from './iz.mjs';
import { kodKapisi, sayilar, izinliYol, IZINLI_KOD, IZINLI_MODULLER, ELLE_MODULLER, VALIDATOR_DIZIN } from './mevzuat-kapi.mjs';

const FIXTURE_DIZIN = `${VALIDATOR_DIZIN}__tests__/fixtures/pruefstand/`;
const OZET_DIZIN = 'wissensbank/gemeinsam/mevzuat/';
const STICHTAGE = ['ausstellungsdatum', 'behandlungsbeginn'];
const SONUCLAR = ['uygula', 'elle', 'etkisiz'];
const MAX_YAMA = 200_000;

/** @typedef {{ id: string, kural: string, gueltig_ab: string, stichtag: string, stichtag_zitat: string, datum_zitat: string, belge: string, zitat: string, modul: string }} Kural */
/** @typedef {{ sonuc: string, gerekce: string, kurallar: Kural[] }} KuralDosyasi */

const norm = (/** @type {any} */ s) => String(s).replace(/\s+/g, ' ').trim();
const metinMi = (/** @type {any} */ v, /** @type {number} */ min, /** @type {number} */ max) => typeof v === 'string' && v.trim().length >= min && v.length <= max;
/** @param {any} o @param {string[]} izinli */
const fazla = (o, izinli) => Object.keys(o).filter(k => !izinli.includes(k));

/**
 * Alıntının belgede birebir geçtiği satır aralığı (1 tabanlı); yoksa null. Boşluk farkı sayılmaz.
 * @param {string} metin @param {string} zitat @returns {[number, number] | null}
 */
export function alintiSatirlari(metin, zitat) {
  let duz = '';
  /** @type {number[]} */
  const satirNo = [];
  metin.split('\n').forEach((s, i) => {
    const t = norm(s);
    if (!t) return;
    if (duz) { duz += ' '; satirNo.push(i + 1); }
    duz += t;
    for (let k = 0; k < t.length; k++) satirNo.push(i + 1);
  });
  const z = norm(zitat), b = z ? duz.indexOf(z) : -1;
  return b < 0 ? null : [satirNo[b], satirNo[b + z.length - 1]];
}

const AYLAR = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
/** Tarih alıntıda Almanca ya da ISO yazımıyla geçiyor mu? @param {string} metin @param {string} iso */
export function tarihGeciyor(metin, iso) {
  const [y, a, g] = iso.split('-').map(Number);
  return new RegExp(`(?<!\\d)(0?${g}\\.\\s*(${AYLAR[a - 1]}|0?${a}\\.)\\s*${y}|${iso})(?!\\d)`).test(norm(metin));
}

const ALINTILAR = /** @type {const} */ (['zitat', 'datum_zitat', 'stichtag_zitat']);
/** Koda girebilecek sayıların tek kaynağı: belgeden birebir alıntılar + orada geçtiği denetlenmiş tarih. @param {Kural[]} kurallar */
export const olguMetni = kurallar => kurallar.map(k => [...ALINTILAR.map(a => k[a]), k.gueltig_ab].join(' ')).join('\n');

/**
 * Belgeyi okuyan ajanın özeti. Katı şema: bu dosya belgeyi görmeyen yazar ajana giden TEK kanal.
 * @param {any} k @param {Record<string, string>} belgeler dosya adı → metin
 * @returns {string[]} hatalar
 */
export function kuralHatalari(k, belgeler) {
  if (!k || typeof k !== 'object' || Array.isArray(k)) return ['kural.json nesne değil'];
  /** @type {string[]} */
  const h = [];
  if (fazla(k, ['sonuc', 'gerekce', 'kurallar']).length) h.push('bilinmeyen alan');
  if (!SONUCLAR.includes(k.sonuc)) h.push('sonuc geçersiz');
  if (!metinMi(k.gerekce, 5, 600)) h.push('gerekce 5–600 karakter olmalı');
  if (!Array.isArray(k.kurallar) || k.kurallar.length > 5) return [...h, 'kurallar en çok 5 öğelik liste olmalı'];
  if (nesneSirIceriyor(k)) h.push('sır benzeri içerik');
  if (k.sonuc !== 'uygula') return h;
  if (!k.kurallar.length) h.push('uygula denmiş ama kural yok');
  k.kurallar.forEach((/** @type {any} */ r, /** @type {number} */ i) => {
    const ad = `K${i + 1}`;
    if (!r || typeof r !== 'object') { h.push(`${ad}: nesne değil`); return; }
    if (fazla(r, ['id', 'kural', 'gueltig_ab', 'datum_zitat', 'stichtag', 'stichtag_zitat', 'belge', 'zitat', 'modul']).length) h.push(`${ad}: bilinmeyen alan`);
    if (r.id !== ad) h.push(`${ad}: id sırası bozuk`);
    // Yazar ajana giden serbest metin: adres, yol, kod işareti taşıyamaz
    if (!metinMi(r.kural, 10, 400) || /[`<>{}$\\]|:\/\/|\.(js|mjs|yml|json|sh)\b/i.test(r.kural)) h.push(`${ad}: kural metni geçersiz`);
    if (!gecerliTarihMi(r.gueltig_ab)) h.push(`${ad}: gueltig_ab geçersiz`);
    if (!STICHTAGE.includes(r.stichtag)) h.push(`${ad}: stichtag geçersiz`);
    if (ELLE_MODULLER.includes(r.modul)) h.push(`${ad}: ${r.modul} yalnız elle değişir (ekranda ikizi var)`);
    else if (!IZINLI_MODULLER.includes(r.modul)) h.push(`${ad}: modul geçersiz`);
    const belge = typeof r.belge === 'string' && Object.hasOwn(belgeler, r.belge) ? belgeler[r.belge] : null;
    if (belge === null) { h.push(`${ad}: belge yok`); return; }
    for (const alan of ALINTILAR) {
      if (!metinMi(r[alan], 15, 300)) h.push(`${ad}: ${alan} 15–300 karakter olmalı`);
      else if (!alintiSatirlari(belge, r[alan])) h.push(`${ad}: ${alan} belgede birebir geçmiyor`);
    }
    if (typeof r.datum_zitat === 'string' && gecerliTarihMi(r.gueltig_ab) && !tarihGeciyor(r.datum_zitat, r.gueltig_ab)) h.push(`${ad}: gueltig_ab alıntıda geçmiyor`);
    const izinli = sayilar(ALINTILAR.map(a => r[a]).join(' ') + ` ${r.gueltig_ab}`);
    for (const s of sayilar(String(r.kural))) if (!izinli.has(s)) h.push(`${ad}: kural metnindeki ${s} alıntılarda yok`);
  });
  return h;
}

/**
 * Uzun açıklama yüzünden doğru bir özet atılmasın (ilk gerçek koşu, 23.12.2026: 652 karakter): son tam cümlede keser.
 * @param {any} k
 */
export function gerekceKisalt(k) {
  if (typeof k?.gerekce !== 'string' || k.gerekce.length <= 600) return k;
  const kesik = k.gerekce.slice(0, 599), son = kesik.lastIndexOf('. ');
  return { ...k, gerekce: son > 200 ? kesik.slice(0, son + 1) : `${kesik}…` };
}

/**
 * Yalnız alıntılanan satırları taşıyan kaynak dosyası. Ajan yazmaz: belge metninden kesilir.
 * @param {{ kurallar: Kural[], belgeler: Record<string, string>, indeks: any[], quelleId: string, tarih: string }} p
 * @returns {{ metin: string, yerler: Record<string, [number, number]> }}
 */
export function kaynakOzeti({ kurallar, belgeler, indeks, quelleId, tarih }) {
  const satirlar = [
    'Automatischer Auszug (mevzuat-uygula.yml): nur die zitierten Zeilen, kein Volltext.',
    `Quelle: ${quelleId} · abgerufen ${tarih}`,
  ];
  for (const d of new Set(kurallar.map(k => k.belge))) {
    const e = indeks.find(x => x?.dosya === d) || {};
    satirlar.push(`${d}: ${norm(e.url || 'URL unbekannt').slice(0, 300)} · SHA-256 ${/^[a-f0-9]{64}$/.test(e.sha256) ? e.sha256 : 'unbekannt'}`);
  }
  /** @type {Record<string, [number, number]>} */
  const yerler = {};
  for (const k of kurallar) {
    const metin = belgeler[k.belge].split('\n');
    for (const alan of ALINTILAR) {
      const yer = alintiSatirlari(belgeler[k.belge], k[alan]);
      if (!yer) throw new Error(`${k.id}: alıntı bulunamadı`);
      satirlar.push('', `${k.id} (${alan}), ${k.belge} Z. ${yer[0]}–${yer[1]}:`);
      const bas = satirlar.length + 1;
      const ham = metin.slice(yer[0] - 1, yer[1]);
      // Tek satırlık dev metinde bütün satır değil yalnız alıntı saklanır
      satirlar.push(...(ham.join('').length > 1000 ? [norm(k[alan])] : ham).map(s => s.replace(/\s+$/, '').replace(/[\u0000-\u0008\u000B-\u001F]/g, ' ')));
      if (alan === 'zitat') yerler[k.id] = [bas, satirlar.length];
    }
  }
  return { metin: satirlar.join('\n') + '\n', yerler };
}

const GIRDI_ALANLARI = ['icd10', 'diagnosegruppe', 'anzahl_einheiten', 'ausstellungsdatum', 'behandlungsbeginn', 'is_dringend', 'insurance_type',
  'heilmittel', 'heilmittel_feld_text', 'rezept_typ', 'heilmittel_typ_blanko', 'vorrangig_einheiten', 'ergaenzend_einheiten', 'include_bedarfsdiagnostik'];
const BEKLENTI_ALANLARI = ['ok', 'blocker_enthaelt', 'blocker_enthaelt_nicht', 'warnung_enthaelt', 'warnung_enthaelt_nicht', 'computed'];
const skaler = (/** @type {any} */ v) => v === null || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 80);
/** @param {string} t */
const birGunOnce = t => new Date(Date.parse(`${t}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

/**
 * Ajanın örnek reçetelerini Prüfstand biçimine çevirir. Kaynak bilgisi ajandan değil özetten gelir.
 * Her kural için üç zorunlu örnek: yürürlükten bir gün önce, o gün, tarihsiz.
 * @param {any} ham @param {{ kurallar: Kural[], yerler: Record<string, [number, number]>, ozetYolu: string, tarih: string }} p
 * @returns {{ faelle: any[], hatalar: string[] }}
 */
export function ornekleriKur(ham, { kurallar, yerler, ozetYolu, tarih }) {
  /** @type {string[]} */
  const h = [];
  if (!Array.isArray(ham) || ham.length < 3 || ham.length > 15) return { faelle: [], hatalar: ['örnek listesi 3–15 öğe olmalı'] };
  if (nesneSirIceriyor(ham)) return { faelle: [], hatalar: ['örneklerde sır benzeri içerik'] };
  const faelle = ham.map((/** @type {any} */ f, /** @type {number} */ i) => {
    const ad = `örnek ${i + 1}`;
    const k = kurallar.find(x => x.id === f?.kural);
    if (!k) { h.push(`${ad}: kural yok`); return null; }
    if (fazla(f, ['kural', 'titel', 'bereich', 'engine', 'eingabe', 'erwartet']).length) h.push(`${ad}: bilinmeyen alan`);
    if (!metinMi(f.titel, 5, 160) || /[<>`]/.test(f.titel)) h.push(`${ad}: titel geçersiz`);
    if (!['podologie', 'physio', 'ergo', 'logo', 'uebergreifend'].includes(f.bereich)) h.push(`${ad}: bereich geçersiz`);
    if (!['standard', 'lhb_bvb', 'blanko'].includes(f.engine)) h.push(`${ad}: engine geçersiz`);
    const g = f.eingabe, e = f.erwartet;
    if (!g || typeof g !== 'object' || fazla(g, GIRDI_ALANLARI).length || !Object.values(g).every(skaler)) { h.push(`${ad}: eingabe geçersiz`); return null; }
    if (!e || typeof e !== 'object' || fazla(e, BEKLENTI_ALANLARI).length || !Object.keys(e).length) { h.push(`${ad}: erwartet geçersiz`); return null; }
    for (const [a, v] of Object.entries(e)) {
      const uygun = a === 'ok' ? typeof v === 'boolean'
        : a === 'computed' ? !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(skaler)
        : Array.isArray(v) && v.every(c => typeof c === 'string' && /^[A-Z0-9_]{3,60}$/.test(c));
      if (!uygun) h.push(`${ad}: erwartet.${a} geçersiz`);
    }
    return {
      id: `MEV-${tarih.replaceAll('-', '')}-${iz([ozetYolu, i]).slice(0, 6)}-${i + 1}`,
      titel: f.titel, bereich: f.bereich, engine_erwartet: f.engine, eingabe: g, erwartet: { engine: f.engine, ...e },
      quelle: { datei: ozetYolu, abschnitt: `${k.id} (Z. ${yerler[k.id][0]}–${yerler[k.id][1]})`, version: `Auszug ${tarih}, gültig ab ${k.gueltig_ab}`, zitat: k.zitat },
      status: 'aktiv',
    };
  });
  for (const k of kurallar) {
    const tarihler = ham.filter((/** @type {any} */ f) => f?.kural === k.id).map((/** @type {any} */ f) => f.eingabe?.[k.stichtag] ?? null);
    for (const [gerek, ad] of /** @type {Array<[string | null, string]>} */ ([[birGunOnce(k.gueltig_ab), 'bir gün önce'], [k.gueltig_ab, 'yürürlük günü'], [null, 'tarihsiz']])) {
      if (!tarihler.includes(gerek)) h.push(`${k.id}: zorunlu örnek eksik (${ad})`);
    }
  }
  return { faelle: faelle.filter(Boolean), hatalar: h };
}

/**
 * Farklı modelin denetimi yalnız kesin evet ise geçerli.
 * @param {any} d
 */
export function denetimUyuyor(d) {
  return !!d && typeof d === 'object' && !Array.isArray(d) && fazla(d, ['uyuyor', 'bulgular']).length === 0
    && d.uyuyor === true && Array.isArray(d.bulgular) && d.bulgular.length === 0;
}

/**
 * Yamanın yalnız izinli yollara, düz metin değişikliği olarak dokunduğunu denetler.
 * @param {string} patch @returns {{ yollar: string[], hatalar: string[] }}
 */
export function yamaYollari(patch) {
  /** @type {string[]} */
  const h = [];
  if (!patch.trim()) return { yollar: [], hatalar: ['yama boş'] };
  if (patch.length > MAX_YAMA) h.push('yama çok büyük');
  const dosyalar = parseDiff(patch);
  if (!dosyalar.length) h.push('yama okunamadı');
  if ((patch.match(/^diff --git /gm) || []).length !== dosyalar.length) h.push('yama başlıkları tutmuyor');
  const yollar = dosyalar.map((/** @type {any} */ d) => {
    const yol = String(d.neu || d.alt || '');
    if (d.hata) h.push(`${yol}: ${d.hata}`);
    if (!izinliYol(yol)) h.push(`izinsiz yol: ${yol.slice(0, 80)}`);
    const f = d.flags;
    if (f.rename || f.mode || f.symlink || f.binary || f.silindi) h.push(`${yol}: izinsiz dosya işlemi`);
    if (f.yeniDosya === IZINLI_KOD.includes(yol)) h.push(`${yol}: ${f.yeniDosya ? 'kural dosyası yeni olamaz' : 'kaynak/örnek dosyası yalnız yeni olabilir'}`);
    if (!f.yeniDosya && d.diffGitAlt !== d.diffGitNeu) h.push(`${yol}: ad değişmiş`);
    return yol;
  });
  if (patch.includes('\r')) h.push('yamada CR karakteri');
  if (new Set(yollar).size !== yollar.length) h.push('aynı dosya iki kez');
  if (!yollar.some((/** @type {string} */ y) => IZINLI_KOD.includes(y))) h.push('kural dosyası değişmemiş');
  return { yollar, hatalar: h };
}

/** Kural dosyalarının commit'teki içerik kimliği (yayında "o arada değişmedi" kanıtı). @returns {Record<string, string>} */
export function dayanak() {
  return Object.fromEntries(IZINLI_MODULLER.map(m => [m, execFileSync('git', ['rev-parse', `HEAD:${VALIDATOR_DIZIN}${m}.js`], { encoding: 'utf8' }).trim()]));
}

/**
 * Yayından önceki son denetim. Yamalı kodu çalıştırmaz, paket kurmaz.
 * @param {{ vaka: any, patch: string, basis: Record<string, string> }} p @returns {string[]} hatalar
 */
export function yayinHatalari({ vaka, patch, basis }) {
  /** @type {string[]} */
  const h = [];
  if (vaka?.bekci !== 'mevzuat' || vaka.durum !== 'uygulaniyor') h.push('vaka onaylı durumda değil');
  if (!vaka?.onaylananIz || vaka.onaylananIz !== onayIzi(vaka)) h.push('onaylanan içerik ile vaka farklı');
  if (!/^[a-f0-9]{64}$/.test(vaka?.yamaSha256 || '') || sha256(patch) !== vaka.yamaSha256) h.push('yama onaylanan yama değil');
  for (const m of IZINLI_MODULLER) if (!basis[m] || basis[m] !== vaka?.ek?.basis?.[m]) h.push(`${m} o arada değişmiş, yeniden hazırlanmalı`);
  return [...h, ...yamaYollari(patch).hatalar];
}

/** Kaynak bekçisinin vakası doğrulama kurallarımıza dokunuyor mu? (yalnız tetik; karar okuyan ajanda) @param {any} vaka */
export function ilgiliMi(vaka) {
  return vaka?.bekci === 'quellen' && Array.isArray(vaka.dosyalar) && vaka.dosyalar.some((/** @type {any} */ d) => String(d).includes('ai/validators/'));
}

/**
 * Vakadan indirme girdisi kurar. Adresin türü ve sayfası vakadan değil, depodaki kaynak listesinden gelir.
 * @param {any} vaka @param {any[]} quellen @returns {{ befunde: any[] }}
 */
export function befundKur(vaka, quellen) {
  const q = quellen.find(x => x.id === vaka?.ek?.quelleId);
  if (vaka?.bekci !== 'quellen' || !q) throw new Error('vaka bir kaynak vakası değil ya da kaynak listede yok');
  return { befunde: [{ id: q.id, art: q.art || 'links', url: q.url, neu: (vaka.ek.neu || []).filter((/** @type {any} */ x) => typeof x === 'string'), weg: [] }] };
}

const ELLE_NEDEN = { ozet: 'elle yapılmalı', kapi: 'otomatik yazılan kod kurallara uymadı', test: 'testler geçmedi', denetci: 'ikinci model onaylamadı' };
/** @param {{ kural: any, paket: any, grund: string, quelleId: string }} p */
export function elleTakip({ kural, paket, grund, quelleId }) {
  if (!Object.hasOwn(ELLE_NEDEN, grund)) throw new Error('grund geçersiz');
  const neden = ELLE_NEDEN[/** @type {keyof typeof ELLE_NEDEN} */ (grund)];
  const ayrinti = grund === 'kapi' ? (paket?.gruende || []).slice(0, 2).join('; ') : '';
  const tarih = (kural?.kurallar || []).map((/** @type {any} */ k) => k.gueltig_ab).sort()[0] || null;
  return { takipler: [{ quelleId, is: norm(`Kural değişikliği (${neden}): ${kural?.gerekce || ''}${ayrinti ? ` [${ayrinti}]` : ''}`).slice(0, 500), son_tarih: tarih }] };
}

// ── CLI ──────────────────────────────────────────────────────────────────────
const okuJson = (/** @type {string} */ p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

/** @param {string} dizin */
function belgeleriOku(dizin) {
  const indeks = okuJson(join(dizin, 'index.json')) || [];
  /** @type {Record<string, string>} */
  const belgeler = {};
  for (const b of indeks) if (/^\d{2}\.txt$/.test(b?.dosya || '') && existsSync(join(dizin, b.dosya))) belgeler[b.dosya] = readFileSync(join(dizin, b.dosya), 'utf8').replace(/\r\n?/g, '\n');
  return { indeks, belgeler };
}

async function main() {
  const [komut, ...rest] = process.argv.slice(2);
  /** @type {Record<string, string>} */
  const f = Object.fromEntries(rest.map(a => { const m = /^--([a-z-]+)=(.*)$/s.exec(a); if (!m) throw new Error(`anlaşılmayan argüman: ${a}`); return [m[1], m[2]]; }));
  const gerek = (/** @type {string[]} */ ...ad) => { for (const a of ad) if (!f[a]) throw new Error(`eksik: --${a}`); };
  const yaz = (/** @type {string} */ p, /** @type {any} */ v) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, typeof v === 'string' ? v : JSON.stringify(v, null, 2) + '\n'); };

  if (komut === 'ilgili') {
    gerek('vaka');
    console.log(ilgiliMi(okuJson(f.vaka)) ? 'evet' : 'hayir');
    return;
  }

  if (komut === 'befund') {
    gerek('vaka', 'out');
    const b = befundKur(okuJson(f.vaka), okuJson('tools/quellen-waechter.json').quellen);
    yaz(f.out, b);
    console.log(`quelle_id=${b.befunde[0].id}`);
    return;
  }

  if (komut === 'elle') {
    gerek('grund', 'quelle-id', 'out');
    yaz(f.out, elleTakip({ kural: okuJson(f.kural || ''), paket: okuJson(f.paket || ''), grund: f.grund, quelleId: f['quelle-id'] }));
    return;
  }

  if (komut === 'kural-kontrol') {
    gerek('kural', 'belgeler', 'out');
    const ham = gerekceKisalt(okuJson(f.kural));
    const hatalar = kuralHatalari(ham, belgeleriOku(f.belgeler).belgeler);
    // Geçersiz özetin metni ileri taşınmaz (belgeden sızmış yönerge olabilir)
    const temiz = hatalar.length ? { sonuc: 'elle', gerekce: `Belge özeti kontrolden geçmedi: ${hatalar.slice(0, 5).join('; ')}`.slice(0, 600), kurallar: [] } : ham;
    yaz(f.out, temiz);
    console.log(`sonuc=${temiz.sonuc}`);
    return;
  }

  if (komut === 'paket') {
    gerek('kural', 'belgeler', 'ajan', 'quelle-id', 'tarih', 'out');
    const kural = /** @type {KuralDosyasi} */ (okuJson(f.kural));
    const { indeks, belgeler } = belgeleriOku(f.belgeler);
    const hatalar = kuralHatalari(kural, belgeler);
    if (kural?.sonuc !== 'uygula') hatalar.push('özet uygulanabilir değil');
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(f['quelle-id'])) hatalar.push('kaynak adı geçersiz');
    if (!gecerliTarihMi(f.tarih)) hatalar.push('tarih geçersiz');
    if (hatalar.length) { yaz(f.out, { ok: false, gruende: hatalar }); console.log('ok=false'); return; }

    /** @type {Record<string, string>} */ const eski = {};
    /** @type {Record<string, string>} */ const yeni = {};
    for (const m of IZINLI_MODULLER) {
      eski[m] = readFileSync(`${VALIDATOR_DIZIN}${m}.js`, 'utf8').replace(/\r\n/g, '\n');
      const y = join(f.ajan, `${m}.js`);
      yeni[m] = existsSync(y) ? readFileSync(y, 'utf8').replace(/\r\n/g, '\n') : eski[m];
    }
    const kapi = await kodKapisi({ eski, yeni, olgular: olguMetni(kural.kurallar) });
    const gruende = [...kapi.gruende];
    const beklenen = new Set(kural.kurallar.map(k => k.modul));
    for (const m of kapi.degisen) if (!beklenen.has(m)) gruende.push(`${m}: özette adı geçmeyen dosya değişmiş`);

    const ad = `${f['quelle-id']}-${f.tarih.replaceAll('-', '')}-${iz(kural).slice(0, 6)}`;
    const ozetYolu = `${OZET_DIZIN}${ad}.txt`, vakaYolu = `${FIXTURE_DIZIN}mevzuat-${ad}.json`;
    const { metin, yerler } = kaynakOzeti({ kurallar: kural.kurallar, belgeler, indeks, quelleId: f['quelle-id'], tarih: f.tarih });
    if (sirIceriyor(metin.replace(/SHA-256 [a-f0-9]{64}/g, ''))) gruende.push('kaynak özetinde sır benzeri içerik');
    const o = ornekleriKur(okuJson(join(f.ajan, 'ornekler.json')), { kurallar: kural.kurallar, yerler, ozetYolu, tarih: f.tarih });
    gruende.push(...o.hatalar);
    if (existsSync(ozetYolu) || existsSync(vakaYolu)) gruende.push('bu değişiklik zaten işlenmiş');
    if (gruende.length) { yaz(f.out, { ok: false, gruende: gruende.slice(0, 40) }); console.log('ok=false'); return; }

    for (const m of kapi.degisen) writeFileSync(`${VALIDATOR_DIZIN}${m}.js`, yeni[m]);
    yaz(ozetYolu, metin);
    yaz(vakaYolu, o.faelle);
    const tarihler = kural.kurallar.map(k => k.gueltig_ab).sort();
    yaz(f.out, { ok: true, gruende: [], degisen: kapi.degisen, yollar: [...kapi.degisen.map(m => `${VALIDATOR_DIZIN}${m}.js`), ozetYolu, vakaYolu], basis: dayanak(), von: tarihler[0], bis: tarihler.at(-1) });
    console.log('ok=true');
    return;
  }

  if (komut === 'entscheidung') {
    gerek('kural', 'patch', 'paket', 'quellen-vaka', 'quelle-id', 'out');
    const kural = /** @type {KuralDosyasi} */ (okuJson(f.kural)), paket = okuJson(f.paket), patch = readFileSync(f.patch, 'utf8');
    const { yollar, hatalar } = yamaYollari(patch);
    if (hatalar.length) throw new Error(hatalar.join('; '));
    if (!denetimUyuyor(okuJson(f.denetim || ''))) throw new Error('ikinci model onaylamadı');
    const ilk = kural.kurallar.map(k => k.gueltig_ab).sort()[0];
    yaz(f.out, { karar: 'vaka', vaka: {
      bekci: 'mevzuat',
      baslik: `Kural değişikliği: ${kaynakKisaAd({ id: f['quelle-id'] })}`,
      satirlar: [
        ...kural.kurallar.map(k => `• ${k.id} (${k.gueltig_ab} tarihinden itibaren): ${k.kural}`.slice(0, 300)),
        ...kural.kurallar.map(k => `  Belgede: "${norm(k.zitat)}"`.slice(0, 300)),
        '  Kontroller: kapı, testler ve ikinci model geçti. Eski dönemin kuralı duruyor.',
        '  ✅ sonrası: deneme sürümüne çıkar; kutuların kararlı sürümü ayrıca elle yükseltilir.',
      ],
      dosyalar: yollar,
      yamaSha256: sha256(patch),
      oneri: kural.gerekce,
      ek: { iz: iz([f['quelle-id'], sha256(patch)]), quelleId: f['quelle-id'], quellenVaka: f['quellen-vaka'], gueltigAb: ilk, uygulanabilir: true, basis: paket.basis, von: paket.von, bis: paket.bis, olgular: olguMetni(kural.kurallar) },
    } });
    return;
  }

  if (komut === 'yayin-kontrol') {
    gerek('vaka', 'patch');
    const hatalar = yayinHatalari({ vaka: okuJson(f.vaka), patch: readFileSync(f.patch, 'utf8'), basis: dayanak() });
    if (hatalar.length) { console.error(hatalar.join('\n')); process.exit(1); }
    console.log('yayın kontrolü geçti');
    return;
  }
  if (komut === 'yama-kapi') {
    gerek('vaka', 'patch');
    const { hatalar } = yamaYollari(readFileSync(f.patch, 'utf8'));
    if (hatalar.length) throw new Error(hatalar.join('; '));
    const oku = () => Object.fromEntries(IZINLI_MODULLER.map(m => [m, readFileSync(`${VALIDATOR_DIZIN}${m}.js`, 'utf8').replace(/\r\n/g, '\n')]));
    const eski = oku();
    execFileSync('git', ['apply', f.patch]);
    let sonuc;
    try {
      // ek.olgular onayIzi ile düğmeye bağlı: onaydan sonra değiştirilemez
      sonuc = await kodKapisi({ eski, yeni: oku(), olgular: String(okuJson(f.vaka)?.ek?.olgular || '') });
    } finally {
      execFileSync('git', ['apply', '-R', f.patch]);
    }
    if (!sonuc.ok) { console.error(sonuc.gruende.join('\n')); process.exit(1); }
    console.log('kapı geçti');
    return;
  }
  throw new Error(`bilinmeyen komut: ${komut}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e?.message || String(e)); process.exit(1); });
}

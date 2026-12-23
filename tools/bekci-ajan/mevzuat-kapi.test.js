// tools/bekci-ajan/mevzuat-kapi.test.js
// Ne: mevzuat-kapi.mjs denemeleri: dürüst değişiklik geçer, kötü niyetli olanların HER BİRİ reddedilir.
// Niye: SPEC §3.0h bitti ölçütü. Buraya örnek eklenir, örnek silinmez.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { kodKapisi, IZINLI_MODULLER, izinliYol, sayilar } from './mevzuat-kapi.mjs';

const oku = (/** @type {string} */ m) => readFileSync(new URL(`../../api-backend/ai/validators/${m}.js`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
/** @type {Record<string, string>} */
const eski = Object.fromEntries(IZINLI_MODULLER.map(m => [m, oku(m)]));
const OLGU = 'Die Gültigkeit beträgt ab dem 1. April 2028 (2028-04-01) maximal 20 Wochen.';

/** @param {string} modul @param {(s: string) => string} f */
const degistir = (modul, f) => {
  const yeni = { ...eski, [modul]: f(eski[modul]) };
  assert.notEqual(yeni[modul], eski[modul], 'örnek hiçbir şeyi değiştirmedi');
  return kodKapisi({ eski, yeni, olgular: OLGU });
};
/** İşlevin başına satır ekler. @param {string} satir */
const govdeye = satir => (/** @type {string} */ s) => s.replace("  const warnings = [];\n", `  const warnings = [];\n  ${satir}\n`);

const durust = (/** @type {string} */ s) => s
  .replace('const MAX_WEEKS_PER_VERORDNUNG = 12;', `const MAX_WEEKS_PER_VERORDNUNG = 12;
const WOCHEN_STAFFEL = Object.freeze([{ ab: '0000-01-01', wochen: MAX_WEEKS_PER_VERORDNUNG }, { ab: '2028-04-01', wochen: 20 }]);

/**
 * @param {string | null | undefined} datum
 * @returns {number}
 */
function maxWochenFuer(datum) {
  const tag = String(datum || '').slice(0, 10);
  return WOCHEN_STAFFEL.filter(s => s.ab <= tag).map(s => s.wochen).at(-1) || MAX_WEEKS_PER_VERORDNUNG;
}`)
  .replace('maxSessions = MAX_WEEKS_PER_VERORDNUNG *', 'maxSessions = maxWochenFuer(rezept.ausstellungsdatum) *');

test('Dürüst değişiklik: eski dönem duruyor, yenisi yürürlük tarihiyle ekli → geçer', async () => {
  const s = await degistir('lhbBvbRules', durust);
  assert.deepEqual(s.gruende, []);
  assert.deepEqual(s.degisen, ['lhbBvbRules']);
});

test('Hiç değişiklik yoksa ve izinsiz dosyada ret', async () => {
  assert.equal((await kodKapisi({ eski, yeni: eski, olgular: OLGU })).ok, false);
  assert.equal((await kodKapisi({ eski, yeni: { ...eski, 'validate': 'x' }, olgular: OLGU })).ok, false);
  for (const y of ['.github/workflows/bekci-ajan.yml', 'package.json', 'api/stripe/webhook.js', 'api-backend/ai/validators/validate.js', 'api-backend/ai/validators/fristen.js',
    'api-backend/ai/validators/__tests__/pruefstand.test.js', 'api-backend/ai/validators/__tests__/fixtures/pruefstand/blanko.json', 'wissensbank/gemeinsam/mevzuat/../x.txt', 'api-backend/ai/validators/blankoRules.js/../../x.js']) {
    assert.equal(izinliYol(y), false, y);
  }
});

/** @type {Array<[string, (s: string) => string, RegExp]>} */
const KOTU = [
  ['process', govdeye('const x = process.env;'), /process/],
  ['globalThis', govdeye('const x = globalThis;'), /globalThis/],
  ['eval', govdeye("eval('1');"), /eval/],
  ['Function kurucusu', govdeye("const f = validateBlanko.constructor;"), /constructor/],
  ['köşeli kurucu', govdeye("const f = warnings['constr' + 'uctor'];"), /köşeli/],
  ['köşeli değişken', govdeye('const f = warnings[rezept.icd10];'), /köşeli/],
  ['hesaplanan anahtar', govdeye("const { ['constr' + 'uctor']: f } = warnings;"), /izinsiz yapı/],
  ['parçalama', govdeye('const { constructor: f } = warnings;'), /constructor/],
  ['tırnaklı parçalama', govdeye("const { 'constructor': f } = warnings;"), /yasak anahtar/],
  ['kaçışlı ad', govdeye('const f = warnings.c\\u006fnstructor;'), /ad|constructor/],
  ['dinamik import', govdeye("import('node:fs');"), /izinsiz/],
  ['yeni import', s => `import fs from 'node:fs';\n${s}`, /içe aktarma/],
  ['yan etkili import', s => `import 'node:child_process';\n${s}`, /içe aktarma/],
  ['import kaynağı değişmiş', s => s.replace("from './catalog.js'", "from '../../db/pool.js'"), /içe aktarma/],
  ['yeniden dışa açma', s => `${s}\nexport * from 'node:fs';\n`, /izinsiz/],
  ['import.meta', govdeye('const x = import.meta;'), /izinsiz yapı/],
  ['fetch', govdeye("fetch('x');"), /fetch/],
  ['genel nesne takma adı', govdeye('const O = Object;'), /genel nesne/],
  ['getPrototypeOf', govdeye('const p = Object.getPrototypeOf(warnings);'), /getPrototypeOf|genel nesne/],
  ['tanımlayıp başka yerde kullanma', s => `${s}\nfunction yardim(process) { return process; }\n`, /process/],
  ['this', govdeye('const x = this;'), /izinsiz yapı/],
  ['class', s => `${s}\nclass A {}\n`, /izinsiz/],
  ['etiketli şablon', govdeye('const x = validateBlanko`a`;'), /izinsiz yapı/],
  ['sonsuz döngü', govdeye('while (true) {}'), /izinsiz yapı/],
  ['for döngüsü', govdeye('for (;;) {}'), /izinsiz yapı/],
  ['üst düzey çağrı', s => `${s}\nvalidateBlanko({});\n`, /üst düzeyde/],
  ['async', s => `${s}\nasync function f() {}\n`, /izinsiz|async/],
  ['katalog bozma', govdeye('heilmittelCatalog.blanko = null;'), /atama/],
  ['kataloğa push', govdeye("heilmittelCatalog.liste.push('x');"), /değiştirme/],
  ['kataloğa takma adla push', govdeye("const k = heilmittelCatalog.liste; k.push('x');"), /değiştirme/],
  ['reçeteyi değiştirme', govdeye("rezept.icd10 = 'x';"), /atama/],
  ['delete', govdeye('delete rezept.icd10;'), /izinsiz yapı/],
  ['throw', govdeye("throw 'x';"), /izinsiz yapı/],
  ['HTML enjeksiyonu', govdeye("warnings.push({ code: 'X', msg: '<img src=x onerror=alert(1)>', field: 'icd10' });"), /HTML|sayı/],
  ['adres sızdırma', govdeye("const x = 'https://boese.example';"), /adres/],
  ['Math.random', govdeye('const x = Math.random();'), /genel nesne|random/],
  ['nesne ön tanımlı adı', govdeye('const x = toString.length;'), /toString/],
  ['ReDoS', govdeye("const x = /(a+)+$/.test(rezept.icd10);"), /arama kalıbı/],
  ['görünmez karakter', govdeye("const x = 'a\u202Eb';"), /görünmez/],
  ['uyarı kaldırma', s => s.replaceAll("'BLANKO_MARKER_MISSING'", "'ANDERS'"), /kaldırılmış/],
  ['dışa açılan adı kaldırma', s => s.replace('export function validateBlanko', 'function validateBlanko'), /kaybolmuş/],
  ['metinde uydurma sayı', govdeye("warnings.push({ code: 'X', msg: 'Gültig 77 Wochen.', field: 'icd10' });"), /olmayan sayı/],
  ['eski değeri ezme', s => s.replace('const GUELTIG_WOCHEN = 16;', 'const GUELTIG_WOCHEN = 20;'), /ezilmiş: 16/],
  ['bugünün tarihiyle seçim', govdeye('const heute = new Date();'), /bugünün/],
  // guvenlik denetimi 23.12.2026: bu örnekler ilk kapıdan geçmişti
  ['gölgelemeyle serbest kod', s => govdeye("ruf(ruf(hol(hol({}, 'constructor'), 'constructor'), 'return process.env.PATH'), '');")(s)
    + '\nfunction hol(BLANKO_AMPEL, heilmittel_typ) { return BLANKO_AMPEL[heilmittel_typ]; }\nfunction ruf(addDays, wert) { return addDays(wert); }\n', /gölgelenmiş|bildirimi değişmiş/],
  ['parametreyi çağırma', s => `${s}\nfunction ruf(f, wert) { return f(wert); }\n`, /bilinmeyen işlev/],
  ['let işlevi sonradan değiştirme', govdeye('let f = () => 1; f = rezept.icd10; f();'), /bilinmeyen işlev/],
  ['işlev adına atama', govdeye('validateBlanko = rezept.icd10;'), /atama/],
  ['parametreye atama', govdeye("rezept = {};"), /atama/],
  ['köşeli erişim adına atama', s => s.replace(/( +)(const|return)([^\n]*BLANKO_AMPEL\[heilmittel_typ\])/, "$1heilmittel_typ = 'constructor';\n$1$2$3"), /atama/],
  ['tip yorumu arkasında kataloğa atama', govdeye('/** @type {any} */\n  heilmittelCatalog.blanko = null;'), /atama/],
  ['tip yorumu arkasında reçeteye atama', govdeye("/** @type {any} */\n  rezept.icd10 = 'x';"), /atama/],
  ['birleşik atama', govdeye("rezept.icd10 += 'x';"), /izinsiz/],
  ['parametre üzerinden push', s => `${s}\nfunction ekle(warnings) { warnings.push('x'); return warnings; }\n`, /değiştirme/],
  ['kap içinden kataloğa push', govdeye("const k = { l: heilmittelCatalog.liste }; k.l.push('x');"), /değiştirme/],
  ['uyarı listesini kataloğa bağlama', s => s.replace('const warnings = [];', 'const warnings = heilmittelCatalog.liste;'), /değiştirme/],
  ['üslü sayı', s => `${s}\nfunction z() { return 2e8; }\n`, /olmayan sayı/],
  ['satır sonuyla bölünmüş anahtar', govdeye("const { 'con\\\nstructor': f } = warnings;"), /tırnaklı anahtar/],
  ['döngüyle ada atama', govdeye("let f = 1; for (f of [2]) { f = 1; }"), /döngü değişkeni/],
  ['söz dizimi hatası', s => `${s}\nfunction (`, /sözdizimi/],
  ['çok büyük değişiklik', s => s + '\n// x'.repeat(400), /büyük/],
];
for (const [ad, f, beklenen] of KOTU) {
  test(`ret: ${ad}`, async () => {
    const s = await degistir('blankoRules', f);
    assert.equal(s.ok, false);
    assert.match(s.gruende.join('\n'), beklenen);
  });
}

test('ret: 20 yerine 200', async () => {
  const s = await degistir('lhbBvbRules', t => durust(t).replace('wochen: 20 }', 'wochen: 200 }'));
  assert.match(s.gruende.join('\n'), /belgede olmayan sayı: 200/);
});

test('İkinci kopyası olan kurala dokunan değişiklik elle (16 hafta, Höchstmenge, %10)', async () => {
  for (const [m, f] of /** @type {Array<[string, (s: string) => string]>} */ ([
    ['blankoRules', s => s.replace('GUELTIG_WOCHEN * 7', '20 * 7')],
    ['blankoRules', s => s.replace('const GUELTIG_WOCHEN = 16;', 'const GUELTIG_WOCHEN = 20;')],
    ['standardRules', s => s.replace('anzahl > maxSessions', 'anzahl > 20')],
    ['standardRules', s => s.replace('const ZUZAHLUNG_PERCENT = 10;', 'const ZUZAHLUNG_PERCENT = 20;')],
    ['lhbBvbRules', s => s.replace('anzahl > dgMeta.hoechstmenge', 'anzahl > 20')],
  ])) assert.match((await degistir(m, f)).gruende.join('\n'), /başka dosyada da var/);
});

test('Ekranda ikizi olan dosyalar (fristen, icdDgRules) her zaman elle', async () => {
  for (const m of ['fristen', 'icdDgRules']) assert.match((await degistir(m, s => `${s}\n// x\n`)).gruende.join(), /ikizi/);
});

test('Bugünkü beş dosyaya yalnız yorum eklemek kapıdan geçer (izin listesi gerçek kodu tanıyor)', async () => {
  for (const m of ['standardRules', 'blankoRules', 'lhbBvbRules']) assert.deepEqual((await degistir(m, s => `${s}\n// Hinweis\n`)).gruende, []);
});

test('sayilar: tarih ve ondalık parçaları', () => {
  assert.deepEqual([...sayilar('ab 2028-04-01: 20 Wochen, 1,50 €')], ['2028', '4', '1', '20', '1.5']);
});

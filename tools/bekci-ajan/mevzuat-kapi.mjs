// tools/bekci-ajan/mevzuat-kapi.mjs
// Ne: mevzuat-ustasi'nın yazdığı kural kodunun kapısı (yol + AST izin listesi + rakam koruması).
// Niye: SPEC §3.0h (S-64'ün genişletilmesi, Kemal K-11, 23.12.2026). Kod ajan tarafından yazılır; bu kapı
// onu ÇALIŞTIRMADAN denetler. İzin listesiyle çalışır: listede olmayan her yapı rettir. Şüphede ret →
// iş oturumda elle yapılır. Kapı "kod doğru mu" sorusunu cevaplamaz (onu testler, ikinci model ve Kemal
// cevaplar); "bu kod kural hesabı dışında bir şey yapabilir mi" sorusunu cevaplar.

import { ayristir } from './js-ast.mjs';

/** @typedef {import('./js-ast.mjs').AstDugum} AstDugum */

export const VALIDATOR_DIZIN = 'api-backend/ai/validators/';
export const IZINLI_MODULLER = ['fristen', 'icdDgRules', 'standardRules', 'blankoRules', 'lhbBvbRules'];
/** Ekranda ikizi olan kurallar (module/heilmittel-fristen.js, icd-dg-match.js): tek taraflı değişiklik çelişki yaratır → elle (onprem O-293). */
export const ELLE_MODULLER = ['fristen', 'icdDgRules'];
/**
 * Aynı kuralın ikinci kopyası olan adlar; kullanımları değişirse → elle (23.12.2026'da koddan ölçüldü):
 * 16 hafta → billing/dta/physio-verfahren.js · Höchstmenge → module/verordnung-pruefung.js, verordnung-podo.js · %10 → billing/zuzahlung/
 * @type {Record<string, string[]>}
 */
const IKIZLI_ADLAR = {
  blankoRules: ['GUELTIG_WOCHEN', 'gueltig_wochen', 'validityEnd', 'gueltig_bis', 'zuzahlung_percent'],
  standardRules: ['hoechstmenge', 'maxSessions', 'ZUZAHLUNG_PERCENT', 'zuzahlung_percent'],
  lhbBvbRules: ['hoechstmenge', 'zuzahlung_percent'],
};
export const IZINLI_KOD = IZINLI_MODULLER.filter(m => !ELLE_MODULLER.includes(m)).map(m => `${VALIDATOR_DIZIN}${m}.js`);
export const VAKA_YOL_RE = /^api-backend\/ai\/validators\/__tests__\/fixtures\/pruefstand\/mevzuat-[a-z0-9-]{1,60}\.json$/;
export const OZET_YOL_RE = /^wissensbank\/gemeinsam\/mevzuat\/[a-z0-9-]{1,60}\.txt$/;

/** @param {string} yol */
export const izinliYol = yol => IZINLI_KOD.includes(yol) || VAKA_YOL_RE.test(yol) || OZET_YOL_RE.test(yol);

const MAX_SATIR_FARKI = 160;
const MAX_BUYUME = 10_000;

const IZINLI_TURLER = new Set(`SourceFile EndOfFile VariableStatement ExportKeyword VariableDeclarationList VariableDeclaration
Identifier CallExpression PropertyAccessExpression ElementAccessExpression ObjectLiteralExpression PropertyAssignment
ShorthandPropertyAssignment SpreadAssignment SpreadElement ArrayLiteralExpression NumericLiteral StringLiteral
NoSubstitutionTemplateLiteral TemplateExpression TemplateHead TemplateSpan TemplateMiddle TemplateTail
RegularExpressionLiteral TrueKeyword FalseKeyword NullKeyword FunctionDeclaration ArrowFunction EqualsGreaterThanToken
Parameter ObjectBindingPattern ArrayBindingPattern BindingElement OmittedExpression Block IfStatement ReturnStatement
ExpressionStatement ForOfStatement ContinueStatement BreakStatement BinaryExpression PrefixUnaryExpression
ConditionalExpression ParenthesizedExpression TypeOfExpression NewExpression ImportDeclaration ImportClause NamedImports
ImportSpecifier QuestionToken ColonToken QuestionDotToken EqualsToken PlusToken MinusToken AsteriskToken SlashToken
PercentToken LessThanToken LessThanEqualsToken GreaterThanToken GreaterThanEqualsToken EqualsEqualsToken
EqualsEqualsEqualsToken ExclamationEqualsToken ExclamationEqualsEqualsToken AmpersandAmpersandToken BarBarToken
QuestionQuestionToken InstanceOfKeyword AsExpression`.split(/\s+/));

// (AsExpression = JSDoc tip dönüşümü; gerçek "as" yazımı JS'te sözdizimi hatasıdır, test adımında düşer.)
// JSDoc tiplerinden gelen düğümler çalışmaz; alt ağaçlarına bakılmaz.
const TIP_TURLERI = new Set(`JSTypeAliasDeclaration TypeReference TypeLiteral PropertySignature UnionType LiteralType ArrayType
ParenthesizedType FunctionType ImportType TypeOperator NumberKeyword StringKeyword BooleanKeyword UndefinedKeyword
UnknownKeyword ObjectKeyword AnyKeyword TypeQuery TupleType IndexedAccessType JSDocTypeExpression`.split(/\s+/));

const YASAK_ADLAR = new Set(`constructor prototype __proto__ __defineGetter__ __defineSetter__ __lookupGetter__ __lookupSetter__
eval Function arguments callee caller require module exports process globalThis global window self Reflect Proxy Symbol
Buffer WebAssembly fetch async await yield getPrototypeOf setPrototypeOf defineProperty defineProperties
getOwnPropertyDescriptor getOwnPropertyDescriptors getOwnPropertyNames assign create apply call bind`.split(/\s+/));

const CAGRILABILIR_GLOBAL = new Set(['Number', 'String', 'Boolean', 'parseInt', 'parseFloat']);
const YENI_NESNE = new Set(['Date', 'Set', 'Map']);
/** @type {Record<string, Set<string>>} */
const GLOBAL_METOT = Object.assign(Object.create(null), {
  Object: new Set(['freeze', 'keys', 'entries', 'values']),
  Number: new Set(['isNaN', 'isInteger', 'isFinite']),
  Array: new Set(['isArray']),
  Date: new Set(['UTC']),
  Math: new Set(['floor', 'ceil', 'round', 'trunc', 'min', 'max', 'abs']),
});
const GLOBALLER = new Set([...CAGRILABILIR_GLOBAL, ...YENI_NESNE, ...Object.keys(GLOBAL_METOT), 'RegExp']);
const SABIT_GLOBAL = new Set(['undefined', 'NaN', 'Infinity']);

const METOTLAR = new Set(`trim toUpperCase toLowerCase slice includes startsWith endsWith at indexOf split match test padStart
replace map filter some every find findIndex join concat flatMap reduce has get keys values entries getTime toISOString toFixed
getFullYear getMonth getDate getUTCFullYear getUTCMonth getUTCDate getUTCDay`.split(/\s+/));
/** Alıcısı yalnız dosyada kurulmuş liste/küme olabilir (katalog ve reçete, takma adla da değiştirilemez). */
const DEGISTIREN_METOTLAR = new Set(['push', 'add', 'set']);

/** @param {string} s */
const sade = s => s.replace(/\s+/g, ' ').trim();

/** @param {AstDugum} kok @param {(d: AstDugum, ust: AstDugum | null) => void} f */
function gez(kok, f) {
  const git = (/** @type {AstDugum} */ d, /** @type {AstDugum | null} */ ust) => {
    if (TIP_TURLERI.has(d.tur)) return;
    f(d, ust);
    for (const c of d.cocuk) git(c, d);
  };
  git(kok, null);
}

/** Adın geçtiği her yerin bağlamı; biri değişse, eklense ya da çıksa farklı metin verir. @param {AstDugum} kok @param {string} ad */
function kullanim(kok, ad) {
  /** @type {string[]} */
  const l = [];
  gez(kok, (d, ust) => { if (d.tur === 'Identifier' && d.metin === ad) l.push(sade(ust?.metin || '')); });
  return l.join('\n');
}

/** Metindeki sayı parçaları ("2027-01-01" → 2027, 1, 1). @param {string} t */
export function sayilar(t) {
  return new Set((String(t).match(/\d+(?:[.,]\d+)?/g) || []).map(s => String(Number(s.replace(',', '.')))));
}

const KARSILASTIRMA = new Set(['EqualsEqualsToken', 'EqualsEqualsEqualsToken', 'ExclamationEqualsToken', 'ExclamationEqualsEqualsToken', 'LessThanEqualsToken', 'GreaterThanEqualsToken']);
const BILDIRIM_TURLERI = new Set(['FunctionDeclaration', 'Parameter', 'VariableDeclaration', 'BindingElement']);

/** Tip düğümlerini çocuk listesinden çıkarır (yoksa "ilk çocuk = atanan" gibi konumlar kayar). @param {AstDugum} d */
function tipsiz(d) {
  d.cocuk = d.cocuk.filter(c => !TIP_TURLERI.has(c.tur));
  d.cocuk.forEach(tipsiz);
}

/**
 * Eski dosyadan çıkarılan "zaten vardı" bilgisi.
 * @param {AstDugum} kok
 */
function envanter(kok) {
  const e = {
    /** @type {string[]} */ import: [],
    /** @type {Set<string>} */ export: new Set(),
    /** @type {Set<string>} */ metin: new Set(),
    /** @type {Set<string>} */ metot: new Set(),
    /** @type {Set<string>} */ kod: new Set(),
    /** @type {Map<string, number>} */ sayi: new Map(),
    /** @type {Set<string>} */ tanimli: new Set(),
    /** @type {Set<string>} */ ithal: new Set(),
    /** @type {Set<string>} */ fonksiyon: new Set(),
    /** @type {Set<string>} */ yerelKap: new Set(),
    /** @type {Set<string>} yalnız "let" ile açılan adlar */ let: new Set(),
    /** @type {Map<string, string[]>} ad → bildirimlerinin metni (gölgeleme denetimi) */ bildirim: new Map(),
    /** @type {Set<string>} köşeli erişimde geçen adlar */ koseli: new Set(),
  };
  /** @type {Set<string>} */
  const kapDegil = new Set(), letDegil = new Set();
  for (const s of kok.cocuk) {
    if (s.tur === 'ImportDeclaration') e.import.push(sade(s.metin));
    if (s.cocuk.some(c => c.tur === 'ExportKeyword')) {
      gez(s, (d, ust) => {
        if (d.tur !== 'Identifier' || !ust) return;
        if ((ust.tur === 'FunctionDeclaration' || ust.tur === 'VariableDeclaration') && ust.cocuk.find(c => c.tur === 'Identifier') === d
          && (ust === s || s.cocuk.some(c => c.cocuk.includes(ust)))) e.export.add(d.metin);
      });
    }
  }
  gez(kok, (d, ust) => {
    if (['ElementAccessExpression', 'NewExpression', 'RegularExpressionLiteral', 'CallExpression', 'BinaryExpression', 'StringLiteral', 'TemplateHead', 'TemplateMiddle', 'TemplateTail', 'NoSubstitutionTemplateLiteral'].includes(d.tur)) e.metin.add(sade(d.metin));
    if (d.tur === 'CallExpression' && d.cocuk[0]?.tur === 'PropertyAccessExpression') e.metot.add(d.cocuk[0].cocuk.at(-1)?.metin || '');
    if (d.tur === 'PropertyAssignment' && d.cocuk[0]?.metin === 'code' && d.cocuk[1]?.tur === 'StringLiteral') e.kod.add(d.cocuk[1].metin.slice(1, -1));
    if (d.tur === 'NumericLiteral') e.sayi.set(d.metin, (e.sayi.get(d.metin) || 0) + 1);
    if (d.tur !== 'Identifier' || !ust) return;
    if (ust.tur === 'ImportSpecifier' && ust.cocuk.at(-1) === d) { e.ithal.add(d.metin); e.tanimli.add(d.metin); e.fonksiyon.add(d.metin); }
    if (ust.tur === 'FunctionDeclaration') { e.tanimli.add(d.metin); e.fonksiyon.add(d.metin); }
    if (ust.tur === 'Parameter' && ust.cocuk.find(c => c.tur === 'Identifier') === d) e.tanimli.add(d.metin);
    if (ust.tur === 'VariableDeclaration' && ust.cocuk[0] === d) {
      e.tanimli.add(d.metin);
      const ilk = ust.cocuk.at(-1)?.tur || '';
      const sabit = /^const\b/.test(ust.ham.parent?.getText?.() || '');
      if (ilk === 'ArrowFunction' && sabit) e.fonksiyon.add(d.metin);
      if (sabit && ['ArrayLiteralExpression', 'ObjectLiteralExpression', 'NewExpression'].includes(ilk)) e.yerelKap.add(d.metin); else kapDegil.add(d.metin);
      if (sabit) letDegil.add(d.metin); else e.let.add(d.metin);
    }
    if (ust.tur === 'BindingElement' && ust.ham.name === d.ham) e.tanimli.add(d.metin);
    const bildirim = (ust.tur === 'ImportSpecifier' && ust.cocuk.at(-1) === d) || (BILDIRIM_TURLERI.has(ust.tur) && ust.ham.name === d.ham);
    if (bildirim) {
      e.bildirim.set(d.metin, [...(e.bildirim.get(d.metin) || []), `${ust.tur}|${ust.tur === 'FunctionDeclaration' ? '' : sade(ust.metin)}`]);
      if (ust.tur !== 'VariableDeclaration') { kapDegil.add(d.metin); letDegil.add(d.metin); }
    }
  });
  gez(kok, d => { if (d.tur === 'ElementAccessExpression') gez(d, x => { if (x.tur === 'Identifier') e.koseli.add(x.metin); }); });
  // Aynı ad bir yerde liste, başka yerde parametre ise liste sayılmaz
  for (const n of kapDegil) e.yerelKap.delete(n);
  for (const n of letDegil) e.let.delete(n);
  return e;
}

/**
 * Bir kural dosyasının eski ve yeni hâlini karşılaştırır.
 * @param {{ ad: string, eski: AstDugum, yeni: AstDugum, eskiMetin: string, yeniMetin: string, izinliSayilar: Set<string>, fristenExport: Set<string> }} p
 * @returns {string[]} ret gerekçeleri (boşsa geçer)
 */
function kodDenetle({ ad, eski, yeni, eskiMetin, yeniMetin, izinliSayilar, fristenExport }) {
  /** @type {Set<string>} */
  const ret = new Set();
  const r = (/** @type {string} */ s) => { ret.add(`${ad}: ${s}`); };
  const e = envanter(eski), y = envanter(yeni);
  const eskiSayilar = sayilar(eskiMetin);
  const sayiTamam = (/** @type {string} */ t) => [...sayilar(t)].every(s => s === '0' || s === '1' || izinliSayilar.has(s) || eskiSayilar.has(s));

  // Görünmez / yön değiştiren karakter: insan başka, makine başka kod görür
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/.test(yeniMetin)) r('görünmez karakter');
  if (yeniMetin.length - eskiMetin.length > MAX_BUYUME) r('dosya çok büyüdü');

  // İçe aktarma: aynı satırlar; yalnız ./fristen.js satırına, fristen'in dışa açtığı ad eklenebilir
  const fristenRe = /^import \{([^}]*)\} from '\.\/fristen\.js';$/;
  const kaba = (/** @type {string[]} */ l) => l.filter(s => !fristenRe.test(s)).join('\n');
  if (kaba(e.import) !== kaba(y.import)) r('içe aktarma satırları değişmiş');
  const fr = y.import.filter(s => fristenRe.test(s));
  if (fr.length > 1 || (e.import.some(s => fristenRe.test(s)) && !fr.length)) r('fristen içe aktarması bozulmuş');
  for (const a of (fr[0]?.match(fristenRe)?.[1] || '').split(',').map(s => s.trim()).filter(Boolean)) if (!fristenExport.has(a)) r(`fristen.js "${a.slice(0, 40)}" dışa açmıyor`);

  for (const x of e.export) if (!y.export.has(x)) r(`dışa açılan ad kaybolmuş: ${x}`);
  for (const k of e.kod) if (!y.kod.has(k)) r(`uyarı/engel kaldırılmış: ${k}`);

  // Eski dönem korunur: sabit ezilmez, yanına yürürlük tarihiyle yenisi eklenir (örnek: BLATTGEBUEHR_STAFFEL)
  for (const [n, adet] of e.sayi) if ((y.sayi.get(n) || 0) < adet) r(`eski değer silinmiş ya da ezilmiş: ${n}`);

  for (const s of yeni.cocuk) {
    if (TIP_TURLERI.has(s.tur)) continue;
    if (!['ImportDeclaration', 'FunctionDeclaration', 'VariableStatement', 'EndOfFile'].includes(s.tur)) r(`üst düzeyde izinsiz satır: ${s.tur}`);
    if (s.tur === 'VariableStatement' && !/^(export )?const /.test(sade(s.metin))) r('üst düzeyde const dışında değişken');
  }

  // Gölgeleme: denetim ada bakar; işlev, içe aktarılan, liste ya da köşeli erişim adı ikinci kez (başka anlamla) açılamaz
  for (const [n, l] of y.bildirim) {
    const once = e.bildirim.get(n) || [];
    if (l.length > 1 && l.length > once.length && [e, y].some(x => x.fonksiyon.has(n) || x.ithal.has(n) || x.yerelKap.has(n))) r(`ad gölgelenmiş: ${n}`);
  }
  for (const n of e.koseli) if (JSON.stringify(y.bildirim.get(n) || []) !== JSON.stringify(e.bildirim.get(n) || [])) r(`köşeli erişim adının bildirimi değişmiş: ${n}`);

  // Dosyada tanımlanan ad, Node'un genel adlarından biri olamaz (başka kapsamda gerçeğine ulaşılır)
  const nodeGenel = new Set(Object.getOwnPropertyNames(globalThis));
  for (const a of y.tanimli) if (nodeGenel.has(a)) r(`genel ad yeniden tanımlanmış: ${a}`);

  gez(yeni, (d, ust) => {
    const m = sade(d.metin);
    const eskideVar = e.metin.has(m);
    if (!IZINLI_TURLER.has(d.tur)) { r(`izinsiz yapı: ${d.tur}`); return; }

    if (d.tur === 'Identifier') {
      if (!/^[A-Za-z_$][\w$]*$/.test(d.metin)) r('sıra dışı ad (kaçış ya da ASCII dışı)');
      if (YASAK_ADLAR.has(d.metin)) r(`yasak ad: ${d.metin}`);
      if (!ust) return;
      const ozellikAdi = (ust.tur === 'PropertyAccessExpression' && ust.cocuk.at(-1) === d)
        || (ust.tur === 'PropertyAssignment' && ust.cocuk[0] === d)
        || (ust.tur === 'BindingElement' && ust.ham.propertyName === d.ham)
        || ust.tur === 'ImportSpecifier';
      if (ozellikAdi || y.tanimli.has(d.metin) || SABIT_GLOBAL.has(d.metin)) return;
      if (!GLOBALLER.has(d.metin)) { r(`bilinmeyen ad: ${d.metin}`); return; }
      const yerinde = (ust.tur === 'CallExpression' && ust.cocuk[0] === d && CAGRILABILIR_GLOBAL.has(d.metin))
        || (ust.tur === 'NewExpression' && ust.cocuk[0] === d && (YENI_NESNE.has(d.metin) || (d.metin === 'RegExp' && e.metin.has(sade(ust.metin)))))
        || (ust.tur === 'PropertyAccessExpression' && ust.cocuk[0] === d && d.metin in GLOBAL_METOT
          && (GLOBAL_METOT[d.metin]?.has(ust.cocuk.at(-1)?.metin || '') ?? true))
        || (ust.tur === 'BinaryExpression' && ust.cocuk[1]?.tur === 'InstanceOfKeyword' && ust.cocuk[2] === d);
      if (!yerinde) r(`genel nesne izinsiz yerde: ${d.metin}`);
      return;
    }

    if (d.tur === 'PropertyAccessExpression' && GLOBALLER.has(d.cocuk[0]?.metin) && !y.tanimli.has(d.cocuk[0].metin)
      && !(ust?.tur === 'CallExpression' && ust.cocuk[0] === d)) r(`genel nesne özelliği çağrılmadan kullanılmış: ${m.slice(0, 40)}`);

    if (d.tur === 'NewExpression' && !eskideVar && d.cocuk[0]?.metin === 'Date' && d.cocuk.length < 2) r('bugünün tarihiyle seçim (reçetenin tarihi kullanılmalı)');

    if (d.tur === 'ElementAccessExpression' && !eskideVar && d.cocuk.at(-1)?.tur !== 'NumericLiteral') r(`yeni köşeli erişim: ${m.slice(0, 60)}`);

    if (d.tur === 'ForOfStatement' && d.cocuk[0]?.tur !== 'VariableDeclarationList') r('döngü değişkeni yerinde açılmalı');
    if (d.tur === 'BindingElement' && ust?.tur === 'ObjectBindingPattern' && d.cocuk.length > 1 && d.cocuk[0].tur !== 'Identifier') r('parçalamada tırnaklı anahtar');

    if (d.tur === 'CallExpression') {
      const c = d.cocuk[0];
      if (c?.tur === 'Identifier') {
        if (!y.fonksiyon.has(c.metin) && !CAGRILABILIR_GLOBAL.has(c.metin)) r(`bilinmeyen işlev çağrısı: ${c.metin}`);
      } else if (c?.tur === 'PropertyAccessExpression') {
        const metot = c.cocuk.at(-1)?.metin || '', alici = c.cocuk[0];
        const genel = alici.metin in GLOBAL_METOT && !y.tanimli.has(alici.metin);
        if (DEGISTIREN_METOTLAR.has(metot)) {
          if (alici.tur !== 'Identifier' || !y.yerelKap.has(alici.metin)) r(`izinsiz değiştirme: ${m.slice(0, 60)}`);
        } else if (!genel && !eskideVar && !METOTLAR.has(metot)) r(`izinsiz metot: ${metot}`);
      } else if (!eskideVar) r(`izinsiz çağrı biçimi: ${m.slice(0, 60)}`);
    }

    if (d.tur === 'BinaryExpression' && /EqualsToken$/.test(d.cocuk[1]?.tur || '') && !KARSILASTIRMA.has(d.cocuk[1].tur)) {
      const hedef = d.cocuk[0];
      const yerelOzellik = eskideVar && hedef.tur === 'PropertyAccessExpression' && y.yerelKap.has(hedef.cocuk[0].metin);
      const letAdi = hedef.tur === 'Identifier' && y.let.has(hedef.metin) && !e.koseli.has(hedef.metin);
      if (!yerelOzellik && !letAdi) r(`izinsiz atama: ${m.slice(0, 60)}`);
    }
    if (d.tur === 'PrefixUnaryExpression' && !/^[!+-](?![+-])/.test(d.metin)) r(`izinsiz işleç: ${m.slice(0, 20)}`);
    if (d.tur === 'ShorthandPropertyAssignment' && d.cocuk.length > 1) r('izinsiz kısa atama');
    if ((d.tur === 'PropertyAssignment' || d.tur === 'BindingElement') && ['StringLiteral', 'NumericLiteral'].includes(d.cocuk[0]?.tur) && YASAK_ADLAR.has(d.cocuk[0].metin.replace(/^['"]|['"]$/g, ''))) r('yasak anahtar');
    if (['FunctionDeclaration', 'ArrowFunction'].includes(d.tur) && /^(export )?(async\b|function ?\*)/.test(m)) r('async/üreteç işlev');

    if (d.tur === 'RegularExpressionLiteral' && !eskideVar && (d.metin.length > 80 || /\)[*+{]/.test(d.metin))) r(`riskli arama kalıbı: ${m.slice(0, 40)}`);
    if (d.tur === 'NumericLiteral' && (!/^\d+(\.\d+)?$/.test(d.metin) || !sayiTamam(d.metin))) r(`belgede olmayan sayı: ${d.metin}`);
    if (['StringLiteral', 'NoSubstitutionTemplateLiteral', 'TemplateHead', 'TemplateMiddle', 'TemplateTail', 'RegularExpressionLiteral'].includes(d.tur) && !eskideVar) {
      if (d.metin.length > 500) r('çok uzun metin');
      if (/:\/\/|<[A-Za-z!/]|javascript:/i.test(d.metin) || (d.tur !== 'RegularExpressionLiteral' && /\\(?!n)/.test(d.metin))) r(`metinde adres/HTML/kaçış: ${m.slice(0, 40)}`);
      if (d.tur !== 'RegularExpressionLiteral' && !sayiTamam(d.metin)) r(`metinde belgede olmayan sayı: ${m.slice(0, 60)}`);
    }
  });
  return [...ret];
}

/** Kaba satır farkı (sıradan bağımsız, çoklu küme). @param {string} a @param {string} b */
function satirFarki(a, b) {
  /** @type {Map<string, number>} */
  const say = new Map();
  for (const s of a.split('\n')) say.set(s, (say.get(s) || 0) + 1);
  for (const s of b.split('\n')) say.set(s, (say.get(s) || 0) - 1);
  return [...say.values()].reduce((t, n) => t + Math.abs(n), 0);
}

/**
 * Beş kural dosyasının kapısı.
 * @param {{ eski: Record<string, string>, yeni: Record<string, string>, olgular: string }} p
 *   eski/yeni: modül adı → dosya içeriği (beşi de zorunlu); olgular: sayıların izinli kaynağı (yalnız belgeden birebir alıntılar + yürürlük tarihi)
 * @returns {Promise<{ ok: boolean, gruende: string[], degisen: string[] }>}
 */
export async function kodKapisi({ eski, yeni, olgular }) {
  /** @type {string[]} */
  const gruende = [];
  for (const a of Object.keys(yeni)) if (!IZINLI_MODULLER.includes(a)) gruende.push(`izinsiz dosya: ${a.slice(0, 60)}`);
  for (const a of IZINLI_MODULLER) if (typeof eski[a] !== 'string' || typeof yeni[a] !== 'string') gruende.push(`dosya eksik: ${a}`);
  if (gruende.length) return { ok: false, gruende, degisen: [] };

  const degisen = IZINLI_MODULLER.filter(a => eski[a] !== yeni[a]);
  for (const a of degisen) if (ELLE_MODULLER.includes(a)) gruende.push(`${a}: ekranda ikizi var, oturumda iki taraf birlikte değişmeli`);
  if (!degisen.length) return { ok: false, gruende: ['hiçbir dosya değişmemiş'], degisen };
  if (degisen.reduce((t, a) => t + satirFarki(eski[a], yeni[a]), 0) > MAX_SATIR_FARKI) gruende.push('değişiklik çok büyük, oturumda yapılmalı');

  /** @type {Record<string, string>} */
  const hepsi = {};
  for (const a of IZINLI_MODULLER) { hepsi[`eski_${a}.js`] = eski[a]; hepsi[`yeni_${a}.js`] = yeni[a]; }
  const agac = await ayristir(hepsi);
  for (const a of Object.values(agac)) tipsiz(a.kok);
  const fristenExport = envanter(agac['yeni_fristen.js'].kok).export;
  const izinliSayilar = sayilar(olgular);
  for (const a of degisen) {
    const y = agac[`yeni_${a}.js`];
    if (y.hataSayisi > 0) { gruende.push(`${a}: sözdizimi hatası`); continue; }
    for (const n of IKIZLI_ADLAR[a] || []) {
      if (kullanim(agac[`eski_${a}.js`].kok, n) !== kullanim(y.kok, n)) gruende.push(`${a}: ${n} başka dosyada da var, oturumda birlikte değişmeli`);
    }
    gruende.push(...kodDenetle({ ad: a, eski: agac[`eski_${a}.js`].kok, yeni: y.kok, eskiMetin: eski[a], yeniMetin: yeni[a], izinliSayilar, fristenExport }));
  }
  return { ok: gruende.length === 0, gruende: gruende.slice(0, 40), degisen };
}

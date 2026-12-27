// Physiotherapie: Die Kasse bekommt nie mehr Einheiten als zulässig (gkv-302, 27.12.2026; Vertrag § 125 Anlage 3a Ziffer 5 f, HeilM-RL § 7 Abs. 5–7).
//
// Wie bei Ergo hält die Kassendatei an, statt still zu kürzen. Die Grenze rechnet `mengenGrenze` (ai/validators), hier steht keine
// eigene Mengentabelle. Hausbesuche und Kompressionsbandagierungen zählen nicht mit. Ergänzende Heilmittel haben eine eigene Grenze:
// höchstens so oft, wie vorrangige Einheiten verordnet sind. Was die Regeln offen lassen, sperrt nicht, sondern wird als Hinweis gezeigt.
// Nicht geprüft: Blanko, Privat, BG und Diagnosegruppen, die nicht im geltenden Katalog stehen.
import { dgSchluessel, diagnosegruppen, icdFuerListe, lookupLhbBvb } from '../../ai/validators/catalog.js';
import { hoechsteFrequenzProWoche, lhbAnspruch, mengenGrenze, verordneteZeilen, verteileMenge } from '../../ai/validators/katalogRules.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { findPosition } from './physio_positions.js';

/** @typedef {{ anzahl: number, code: string, art: string, session?: { heilmittel_index?: number | null } }} Leistungszeile */

const KOMPRESSIONSBANDAGIERUNG = 'X0204';
const INHALATION = 'X1801';
/** Überall ergänzend (HeilM-RL, Heilmittelkatalog Physiotherapie). */
const IMMER_ERGAENZEND = new Set(['Traktion', 'Elektrotherapie', 'Kältetherapie', 'Wärmetherapie']);
/** Nur in dieser Diagnosegruppe ergänzend. @type {Record<string, string[]>} */
const ERGAENZEND_JE_GRUPPE = { AT: ['X0106'], LY: ['X0301', 'X0305', 'X0401', 'X0402', 'X0405'], SO4: ['X0107', 'X0108'], SO5: ['X0107'] };
/** In SO5 sind Warmpackung und Peloidbäder das vorrangige Heilmittel. */
const VORRANGIG_IN_SO5 = new Set(['X1501', 'X1532', 'X1533']);

/** Codes, mit denen `haltBeiHoechstmengePhysio` anhält. Die Vorschau nennt für Physio nur diese Sperren. */
export const PHYSIO_MENGENSPERREN = new Set(['PHYSIO_UEBER_HOECHSTMENGE', 'PHYSIO_ANTEIL_UEBERSCHRITTEN', 'PHYSIO_ERGAENZEND_UEBER_HOECHSTMENGE']);

/** Massage und standardisierte Kombination: höchstens 12 je Verordnungsfall, außer in diesen Gruppen (HeilM-RL § 12 Abs. 6). */
const OHNE_ZWOELFER_GRENZE = new Set(['AT', 'SO1', 'SO4', 'SO5']);
const ZWOELFER_ART = new Set(['Massage', 'Standard-HM-Kombination']);

const KLAEREN = 'Bitte mit der Arztpraxis oder der Krankenkasse klären.';

/**
 * Zählt eine Position in dieser Diagnosegruppe als vorrangig, als ergänzend oder gar nicht?
 * @param {unknown} code @param {string} dg
 * @returns {'vorrangig' | 'ergaenzend' | 'nicht'}
 */
function einordnung(code, dg) {
  const p = findPosition(String(code ?? ''));
  if (p?.x === KOMPRESSIONSBANDAGIERUNG) return 'nicht';
  if (!p || (dg === 'SO5' && VORRANGIG_IN_SO5.has(p.x))) return 'vorrangig';
  return IMMER_ERGAENZEND.has(p.kat) || ERGAENZEND_JE_GRUPPE[dg]?.includes(p.x) ? 'ergaenzend' : 'vorrangig';
}

/**
 * Verordnete Zeilen mit Menge und Einordnung.
 * @param {any} rx @param {string} dg
 */
function verordnet(rx, dg) {
  const items = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.some((/** @type {any} */ it) => it?.einheiten != null) ? rx.heilmittel_items : null;
  const zeilen = items
    ? verordneteZeilen(rx).map((menge, i) => ({ menge, code: items[i]?.code || items[i]?.position, name: items[i]?.bezeichnung || items[i]?.code || `Heilmittel ${i + 1}` }))
    : [{ menge: Number(rx.vorrangig_einheiten) || Number(rx.anzahl_einheiten) || 0, code: rx.heilmittel_position, name: rx.heilmittel || 'Heilmittel' }];
  const mitArt = zeilen.map((z) => ({ ...z, art: einordnung(z.code, dg) }));
  // Inhalation steht bei AT auf beiden Listen: neben einem anderen vorrangigen Heilmittel ist sie das ergänzende.
  const andere = mitArt.some((z) => z.art === 'vorrangig' && findPosition(String(z.code ?? ''))?.x !== INHALATION);
  return mitArt.map((z) => (dg === 'AT' && andere && findPosition(String(z.code ?? ''))?.x === INHALATION ? { ...z, art: /** @type {const} */ ('ergaenzend') } : z));
}

/**
 * Warum die Ausnahme LHB/BVB trotz gelisteter Diagnose nicht greift: Es fehlt nur ein Beleg.
 * @param {any} rezept @param {any} eintrag @param {number} hoechstmenge @param {number} anzahl
 * @returns {string}  leer = nichts nachzutragen
 */
function fehlenderBeleg(rezept, eintrag, hoechstmenge, anzahl) {
  if (!eintrag) return '';
  const a = lhbAnspruch(eintrag, rezept, hoechstmenge, anzahl);
  if (a.besteht || !a.dgPasst || a.alterErfuellt === false) return '';
  return a.alterErfuellt === null
    ? 'Die Diagnose steht auf der Liste für LHB/BVB, gilt dort aber nur ab oder bis zu einem bestimmten Alter. Dafür fehlt das Geburtsdatum. Bitte in der Patientenakte nachtragen.'
    : 'Die Diagnose steht auf der Liste für LHB/BVB, verlangt dort aber einen zweiten ICD-10-Code. Steht er auf der Verordnung, bitte nachtragen. Sonst bitte mit der Arztpraxis klären.';
}

/**
 * Urteil über die Menge: anhalten, nur hinweisen oder nichts.
 * @param {{ rx: any, zeilen: Leistungszeile[], geburtsdatum?: string | null }} p
 * @returns {{ halt: { code: string, kern: string, ausweg: string } | null, hinweise: string[] }}
 */
function pruefe({ rx, zeilen, geburtsdatum = null }) {
  const nichts = { halt: null, hinweise: [] };
  const dg = dgSchluessel(rx?.diagnosegruppe);
  const gruppe = Object.prototype.hasOwnProperty.call(diagnosegruppen.physio, dg) ? diagnosegruppen.physio[dg] : null;
  if (!gruppe?.hoechstmenge || rx.is_blanko || rx.rezept_typ === 'blanko' || !hatGesetzlicheZuzahlung(rx)) return nichts;

  const vo = verordnet(rx, dg);
  const erbracht = vo.map(() => 0);
  let ergaenzend = 0;
  for (const z of zeilen) {
    const i = vo.length > 1 ? Number(z.session?.heilmittel_index ?? 0) : 0;
    if (z.art === 'vorrangig' && vo[i]) erbracht[i] += z.anzahl;
    else if (z.art === 'ergaenzend' && einordnung(z.code, dg) !== 'nicht') ergaenzend += z.anzahl;
  }
  const summe = (/** @type {string} */ art, /** @type {(i: number) => number} */ wert) => vo.reduce((a, z, i) => a + (z.art === art ? wert(i) : 0), 0);
  const menge = summe('vorrangig', (i) => erbracht[i]);
  const alsHeilmittel = summe('ergaenzend', (i) => erbracht[i]);
  ergaenzend += alsHeilmittel;
  const verordneteMenge = summe('vorrangig', (i) => vo[i].menge);

  const rezept = { ...rx, diagnosegruppe: dg, patient_geburtsdatum: geburtsdatum };
  const eintrag = lookupLhbBvb(icdFuerListe(rx.icd10, dg), rx.ausstellungsdatum);
  const grenzeFuer = (/** @type {number} */ n) => mengenGrenze(rezept, gruppe, eintrag, n);
  const ueber = (/** @type {number} */ max, /** @type {number} */ n) => `Für ${dg} sind höchstens ${max} Einheiten abrechenbar, erbracht sind ${n}.`;
  const halt = (/** @type {string} */ code, /** @type {string} */ kern, /** @type {string} */ ausweg) => ({ halt: { code, kern, ausweg }, hinweise: [] });
  /** @type {string[]} */
  const hinweise = [];

  // Ein ergänzendes Heilmittel allein: Welche Menge dafür gilt, ist nicht eindeutig geregelt.
  if (!vo.some((z) => z.art === 'vorrangig')) {
    const { grenze } = grenzeFuer(alsHeilmittel);
    if (grenze !== null && alsHeilmittel > grenze) {
      hinweise.push(`Ein ergänzendes Heilmittel ist allein verordnet und ${alsHeilmittel} Mal erbracht. Die Höchstmenge für ${dg} ist ${grenze}. Ob sie hier gilt, ist nicht eindeutig geregelt. ${KLAEREN}`);
    }
    return { halt: null, hinweise };
  }

  const { max, grenze, lhb } = grenzeFuer(menge);
  if (max !== null && menge > max) {
    const beleg = fehlenderBeleg(rezept, eintrag, gruppe.hoechstmenge, menge);
    const ausweg = beleg || (!lhb
      ? 'Die Behandlungen darüber zahlt die Kasse nicht. Bitte Diagnose und Diagnosegruppe mit der Verordnung vergleichen. Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.'
      : !String(rx.frequenz ?? '').trim()
        ? 'Die Grenze gilt für 12 Wochen nach der Empfehlung des Heilmittelkatalogs, weil die Frequenz fehlt. Steht sie auf der Verordnung, bitte eintragen. Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.'
        : 'Die Grenze gilt für 12 Wochen mit der verordneten Frequenz. Bitte die Frequenz mit der Verordnung vergleichen. Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.');
    return halt('PHYSIO_UEBER_HOECHSTMENGE', ueber(max, menge), ausweg);
  }
  if (max === null && grenze !== null && menge > grenze) {
    hinweise.push(hoechsteFrequenzProWoche(rx.frequenz) === null
      ? `Die Frequenz der Verordnung ist nicht lesbar. Ob alle ${menge} erbrachten Einheiten in 12 Wochen zulässig sind, lässt sich so nicht prüfen. Bitte die Frequenz mit der Verordnung vergleichen.`
      : `„Täglich“ legt nicht fest, an wie vielen Tagen je Woche behandelt wird. Sicher abrechenbar sind ${grenze} Einheiten, erbracht sind ${menge}. ${KLAEREN}`);
  }

  // Mehrere vorrangige Heilmittel, zusammen über der Höchstmenge verordnet: Der Vertrag kürzt jedes anteilig.
  const zulaessig = grenzeFuer(verordneteMenge);
  const belegOffen = fehlenderBeleg(rezept, eintrag, gruppe.hoechstmenge, verordneteMenge) !== '';
  const teile = vo.flatMap((z, i) => (z.art === 'vorrangig' ? [i] : []));
  if (teile.length > 1 && zulaessig.max !== null && !belegOffen && verordneteMenge > zulaessig.max) {
    const grenzwert = zulaessig.max;
    const anteil = verteileMenge(teile.map((i) => vo[i].menge), grenzwert);
    const hoechstens = teile.map((i) => Math.ceil((vo[i].menge * grenzwert) / verordneteMenge));
    const zuViel = teile.flatMap((i, n) => (erbracht[i] > hoechstens[n] ? [`Von „${vo[i].name}“ sind ${erbracht[i]} Einheiten erbracht, abrechenbar sind höchstens ${hoechstens[n]}.`] : []));
    const zusammen = `Für ${dg} sind zusammen ${grenzwert} Einheiten zulässig, der Vertrag kürzt jedes Heilmittel anteilig.`;
    if (zuViel.length) return halt('PHYSIO_ANTEIL_UEBERSCHRITTEN', zuViel.join(' '), `${zusammen} Was darüber liegt, zahlt die Kasse nicht. ${KLAEREN}`);
    if (teile.some((i, n) => erbracht[i] > anteil[n])) {
      hinweise.push(`${zusammen} Wie dabei gerundet wird, ist nicht geregelt. Die Krankenkasse kann die Aufteilung anders sehen.`);
    }
  }

  if (ergaenzend > verordneteMenge) {
    return halt('PHYSIO_ERGAENZEND_UEBER_HOECHSTMENGE', `Das ergänzende Heilmittel ist ${ergaenzend} Mal erbracht, abrechenbar ist es höchstens ${verordneteMenge} Mal, `
      + 'so oft wie vorrangige Einheiten verordnet sind.', `Was darüber liegt, zahlt die Kasse nicht. ${KLAEREN}`);
  }
  if (zulaessig.max !== null && verordneteMenge > zulaessig.max && ergaenzend > zulaessig.max) {
    hinweise.push(`Das ergänzende Heilmittel ist ${ergaenzend} Mal erbracht, vom vorrangigen sind nur ${zulaessig.max} Einheiten abrechenbar. Ob die Kasse die übrigen bezahlt, ist nicht geregelt. ${KLAEREN}`);
  }

  if (!OHNE_ZWOELFER_GRENZE.has(dg)) {
    const begrenzt = vo.reduce((a, z, i) => a + (ZWOELFER_ART.has(findPosition(String(z.code ?? ''))?.kat ?? '') ? erbracht[i] : 0), 0);
    if (begrenzt > 12) hinweise.push(`Massage und standardisierte Heilmittelkombination sind auf 12 Einheiten je Verordnungsfall begrenzt, erbracht sind ${begrenzt}. ${KLAEREN}`);
  }
  return { halt: null, hinweise };
}

/**
 * Wirft 422, wenn mehr Einheiten erbracht sind als zulässig, und gibt sonst die offenen Punkte als Sätze zurück.
 * Warum: Bis zum 27.12.2026 ging jede erbrachte Einheit in die Physio-Kassendatei, auch über der Höchstmenge der Verordnung.
 * Zuerst benutzt: mapPrescriptionToDtaShape() (Kassendatei, Vorprüfung, Korrektur) und `betraegeDerKassendatei` (Vorschau).
 * @param {{ rx: any, zeilen: Leistungszeile[], geburtsdatum?: string | null }} p  zeilen: alles Erbrachte aus verordneteLeistungszeilen()
 * @returns {string[]}
 */
export function haltBeiHoechstmengePhysio(p) {
  const { halt, hinweise } = pruefe(p);
  if (!halt) return hinweise;
  // Mit Belegnummer ist die Verordnung festgeschrieben: Eine Aufforderung, sie zu ändern, liefe ins Leere.
  const satz = p.rx.belegnummer
    ? `Diese Verordnung wurde mit mehr Einheiten abgerechnet, als zulässig sind. ${halt.kern} Sie kann so nicht erneut eingereicht werden. `
      + 'Bitte mit der Krankenkasse klären und den Praxura-Support informieren.'
    : `${halt.kern} ${halt.ausweg}`;
  throw Object.assign(new Error(satz), { status: 422, code: halt.code });
}

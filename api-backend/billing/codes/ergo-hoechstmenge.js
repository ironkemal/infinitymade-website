// Ergotherapie: Die Kasse bekommt nie mehr Einheiten der vorrangigen Heilmittel als zulässig (gkv-302, E6d Korrektur 1).
//
// Geplant, kassiert und gerechnet wird höchstens die zulässige Menge (lib/mengendeckel.js). Diese Sperre greift, wenn trotzdem mehr
// erbracht wurde: Dann hält die Kassendatei an, statt still zu kürzen (E6e). Gerechnet wird mit den Funktionen der Rezeptprüfung (ai/validators), hier steht
// keine eigene Tabelle. Ergänzende Heilmittel, Hausbesuche, Schienen und die Bedarfsanalyse zählen nicht mit.
import { getKatalogGruppe, icdFuerListe, lookupLhbBvb } from '../../ai/validators/catalog.js';
import { heilmittelArt, mengenGrenze } from '../../ai/validators/katalogRules.js';
import { istErgoBlankoVerordnung } from '../../lib/ergo-blanko-behandlung.js';
import { mengenDeckel, vorrangigZulaessig } from '../../lib/mengendeckel.js';
import { therapiefrequenzAusText } from '../dta/zhe-kennzeichen.js';

/**
 * Zulässige Einheiten je Verordnung. `null` = keine Grenze bestimmbar: Gruppe unbekannt, Frequenz nicht lesbar oder mehr als „täglich“ sicher hergibt.
 * @param {any} rx @param {string | null | undefined} geburtsdatum @param {number} erbracht
 * @returns {{ max: number, dg: string, lhb: boolean, ohneFrequenz: boolean } | null}
 */
function zulaessig(rx, geburtsdatum, erbracht) {
  const katalog = getKatalogGruppe(rx?.diagnosegruppe, 'ergo');
  if (!katalog || katalog.gruppe.hoechstmenge == null) return null;
  const dg = katalog.code;
  const rezept = { ...rx, diagnosegruppe: dg, patient_geburtsdatum: geburtsdatum };
  const eintrag = lookupLhbBvb(icdFuerListe(rx.icd10, dg), rx.ausstellungsdatum);
  // Das Kreuz allein hebt die Grenze nicht auf (gkv-302, 25.4): `mengenGrenze` verlangt den Listeneintrag.
  const { max, lhb } = mengenGrenze(rezept, katalog.gruppe, eintrag, erbracht);
  return max === null ? null : { max, dg, lhb, ohneFrequenz: lhb && !String(rx.frequenz ?? '').trim() };
}

/**
 * Hält an, wenn der Mengendeckel bei einem Heilmittel Erbrachtes wegließe, obwohl die Summe passt: 6 + 4 erbracht, zulässig 5 + 5.
 * Der Vertrag kürzt jedes Heilmittel anteilig (V-49). Warum: `kuerzeAufDeckel` nähme sonst still eine Behandlung aus der Kassendatei.
 * Zuerst benutzt: `haltBeiHoechstmengeErgo()`.
 * @param {any} rx @param {Array<{ anzahl: number, art: string, session?: { heilmittel_index?: number | null } }>} zeilen @param {string | null} geburtsdatum
 * @param {boolean} geschaetzt  die Grenze war nicht bestimmbar, der Deckel rechnet dann vorsichtig
 */
function haltJeHeilmittel(rx, zeilen, geburtsdatum, geschaetzt) {
  const deckel = mengenDeckel({ ...rx, patient_geburtsdatum: geburtsdatum }, 'ergo');
  if (!deckel) return;
  const mehrere = deckel.zeilen.length > 1;
  const erbracht = deckel.zeilen.map(() => 0);
  for (const z of zeilen) if (z.art === 'vorrangig') erbracht[mehrere ? Number(z.session?.heilmittel_index ?? 0) : 0] += z.anzahl;
  const zuViel = deckel.zeilen.flatMap((max, i) => (erbracht[i] > max ? [{ max, i }] : []));
  if (!zuViel.length) return;
  // Ist die Frequenz nicht lesbar, ist sie die Ursache: derselbe Satz wie beim Bau der Datei.
  if (geschaetzt) therapiefrequenzAusText(rx.frequenz);
  const items = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : [];
  const saetze = zuViel.map(({ max, i }) => `Von „${items[i]?.bezeichnung || items[i]?.code || rx.heilmittel || 'Heilmittel'}“ sind ${erbracht[i]} Einheiten erbracht, abrechenbar sind höchstens ${max}.`);
  throw Object.assign(new Error(`${saetze.join(' ')} ${mehrere ? `Für ${rx.diagnosegruppe} sind zusammen ${vorrangigZulaessig(deckel, items)} Einheiten zulässig, der Vertrag kürzt jedes Heilmittel anteilig. ` : ''}`
    + 'Was darüber liegt, zahlt die Kasse nicht. Bitte mit der Arztpraxis oder der Krankenkasse klären.'), { status: 422, code: 'ERGO_ANTEIL_UEBERSCHRITTEN' });
}

/**
 * Wirft 422, wenn mehr vorrangige Einheiten erbracht sind als zulässig, insgesamt oder bei einem einzelnen Heilmittel.
 * @param {{ rx: any, zeilen: Array<{ code: string, anzahl: number, art: string, session?: { heilmittel_index?: number | null } }>, geburtsdatum?: string | null }} p
 *   zeilen: ungekürzte Leistungszeilen aus verordneteLeistungszeilen(); gekürzte sähen nie zu viel
 */
export function haltBeiHoechstmengeErgo({ rx, zeilen, geburtsdatum = null }) {
  if (istErgoBlankoVerordnung(rx)) return;   // Vertrag § 125a: keine Höchstmenge, dort gilt die Ampel und die Kasse zieht selbst ab
  const erbracht = zeilen.filter((z) => z.art === 'vorrangig' && !['SCHIENE', 'ANALYSE'].includes(String(heilmittelArt(z.code, ''))))
    .reduce((summe, z) => summe + z.anzahl, 0);
  const grenze = zulaessig(rx, geburtsdatum, erbracht);
  if (!grenze || erbracht <= grenze.max) return haltJeHeilmittel(rx, zeilen, geburtsdatum, !grenze);
  // Erbrachtes bleibt dokumentiert: Der Ausweg ist nie, einen Termin wieder auf „nicht erbracht“ zu setzen.
  const klaeren = 'Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.';
  const ausweg = !grenze.lhb
    ? `Die Behandlungen darüber zahlt die Kasse nicht. Bitte Diagnose und Diagnosegruppe mit der Verordnung vergleichen. ${klaeren}`
    : grenze.ohneFrequenz
      ? `Die Grenze gilt für 12 Wochen nach der Empfehlung des Heilmittelkatalogs, weil die Frequenz fehlt. Steht sie auf der Verordnung, bitte eintragen. ${klaeren}`
      : `Die Grenze gilt für 12 Wochen mit der verordneten Frequenz. Bitte die Frequenz mit der Verordnung vergleichen. ${klaeren}`;
  throw Object.assign(new Error(`Für ${grenze.dg} sind höchstens ${grenze.max} Einheiten abrechenbar, erbracht sind ${erbracht}. ${ausweg}`), {
    status: 422, code: 'ERGO_UEBER_HOECHSTMENGE',
  });
}

// Ergotherapie: Die Kasse bekommt nie mehr Einheiten der vorrangigen Heilmittel als zulässig (gkv-302, E6d Korrektur 1).
//
// Das Speichern hält eine zu große Menge schon als Entwurf fest. Diese Sperre greift für Zeilen, die trotzdem bestätigt in
// der Datenbank stehen, z. B. Altbestand. Gerechnet wird mit den Funktionen der Rezeptprüfung (ai/validators), hier steht
// keine eigene Tabelle. Ergänzende Heilmittel, Hausbesuche, Schienen und die Bedarfsanalyse zählen nicht mit.
import { getKatalogGruppe } from '../../ai/validators/catalog.js';
import { hatGueltigeLhbGenehmigung, heilmittelArt, lhbGrenze } from '../../ai/validators/katalogRules.js';
import { validateLhbBvb } from '../../ai/validators/lhbBvbRules.js';

/**
 * Zulässige Einheiten je Verordnung. `null` = keine Grenze bestimmbar: Gruppe unbekannt, Frequenz nicht lesbar oder mehr als „täglich“ sicher hergibt.
 * @param {any} rx @param {string | null | undefined} geburtsdatum @param {number} erbracht
 * @returns {{ max: number, dg: string, lhb: boolean, ohneFrequenz: boolean } | null}
 */
function zulaessig(rx, geburtsdatum, erbracht) {
  const katalog = getKatalogGruppe(rx?.diagnosegruppe, 'ergo');
  const regelmenge = katalog?.gruppe.hoechstmenge;
  if (!katalog || regelmenge == null) return null;
  const dg = katalog.code;
  // `standard` = Bedingung der Liste nicht erfüllt oder nicht belegt; ohne Eintrag fehlt `lhb_bvb_diagnose`.
  const { computed } = validateLhbBvb({ ...rx, diagnosegruppe: dg, patient_geburtsdatum: geburtsdatum, anzahl_einheiten: erbracht });
  const nachListe = 'lhb_bvb_diagnose' in computed && computed.verordnung_typ !== 'standard';
  // Das Kreuz allein hebt die Grenze nicht auf (gkv-302, 25.4).
  if (!nachListe && !hatGueltigeLhbGenehmigung(rx)) return { max: regelmenge, dg, lhb: false, ohneFrequenz: false };
  const grenze = lhbGrenze(dg, katalog.gruppe, rx.frequenz, erbracht);
  return grenze.max === null ? null : { max: grenze.max, dg, lhb: true, ohneFrequenz: !String(rx.frequenz ?? '').trim() };
}

/**
 * Wirft 422, wenn mehr vorrangige Einheiten erbracht sind als zulässig.
 * @param {{ rx: any, zeilen: Array<{ code: string, anzahl: number, art: string }>, geburtsdatum?: string | null }} p
 *   zeilen: Leistungszeilen aus physioLeistungszeilen()
 */
export function haltBeiHoechstmengeErgo({ rx, zeilen, geburtsdatum = null }) {
  const erbracht = zeilen.filter((z) => z.art === 'vorrangig' && !['SCHIENE', 'ANALYSE'].includes(String(heilmittelArt(z.code, ''))))
    .reduce((summe, z) => summe + z.anzahl, 0);
  const grenze = zulaessig(rx, geburtsdatum, erbracht);
  if (!grenze || erbracht <= grenze.max) return;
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

// Kreuz „LHB / BVB“ ohne Anspruch nach Liste: keine Kassendatei mit 04 und auch keine stille 03 (gkv-302, 25.4).
//
// Das Speichern hält solche Verordnungen schon als Entwurf fest. Diese Sperre greift für Zeilen, die trotzdem bestätigt in der
// Datenbank stehen (Altbestand), und für die Korrektur eingereichter Belege. Den Grund nennt lhbKreuzHindernis (katalogRules.js),
// dieselbe Stelle wie in der Prüfung. Ein fehlendes Geburtsdatum oder ein fehlender zweiter ICD-Code hält hier nicht an.
import { getKatalogGruppe, heilmittelCatalog } from '../../ai/validators/catalog.js';
import { hatGueltigeLhbGenehmigung, lhbKreuzHindernis } from '../../ai/validators/katalogRules.js';

/** Grund im Satz für festgeschriebene Belege: Dort lässt sich nichts mehr ändern. @type {Record<string, string>} */
const EINGEREICHT = {
  LHB_ICD_FEHLT: 'ein lesbarer ICD-10-Code fehlt aber',
  NOT_ON_LHB_BVB_LIST: 'die Diagnose steht aber nicht auf der Liste',
  DG_MISMATCH_LHB: 'die Diagnosegruppe passt aber nicht zum Eintrag der Liste',
  LHB_BVB_HINWEIS: 'die Altersbedingung der Liste war am Ausstellungstag aber nicht erfüllt',
};

/**
 * Wirft 422, wenn eine Physio- oder Ergo-Verordnung das Kreuz trägt, die Liste aber keinen Anspruch gibt.
 * @param {{ rx: any, bereich: string | null, geburtsdatum?: string | null }} p
 */
export function haltBeiKreuzOhneAnspruch({ rx, bereich, geburtsdatum = null }) {
  if (!rx?.is_lhb_bvb || rx.is_blanko || (bereich !== 'physio' && bereich !== 'ergo') || hatGueltigeLhbGenehmigung(rx)) return;
  const diagnosegruppe = getKatalogGruppe(rx.diagnosegruppe, bereich)?.code || rx.diagnosegruppe;
  const grund = lhbKreuzHindernis(heilmittelCatalog, { ...rx, diagnosegruppe, geburtsdatum });
  if (!grund) return;
  // Mit Belegnummer ist die Verordnung festgeschrieben: Ein Hinweis, das Kreuz zu entfernen, liefe ins Leere.
  const satz = rx.belegnummer
    ? `Diese Verordnung wurde mit LHB/BVB abgerechnet, ${EINGEREICHT[grund.code]}. Sie kann so nicht erneut eingereicht werden. `
      + 'Bitte mit der Krankenkasse klären, ob eine Genehmigung vorliegt, und den Praxura-Support informieren.'
    : grund.msg;
  throw Object.assign(new Error(satz), { status: 422, code: 'LHB_KREUZ_OHNE_ANSPRUCH' });
}

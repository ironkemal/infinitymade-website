// Podologie: Die Kasse bekommt nie mehr Behandlungen als zulässig (gkv-302, 27.12.2026; Podologie-Vertrag Anlage 3 Ziffer 3 f, HeilM-RL
// Heilmittelkatalog Podologie: DF, NF, QF je 6, UI1 8, UI2 4).
//
// Gezählt werden Behandlungstage: 78010/78020 bei DF, NF und QF, 78610 bei UI1 und UI2. Befundungen (78030, 78040, 78100, 78110),
// Kontrollen und Abschluss (78510, 78520, 78620) zählen nicht mit. Wie bei Ergo und Physio hält die Datei an, statt still zu kürzen.
import { getDiagnosegruppe, diagnosegruppen } from '../../ai/validators/catalog.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';

/**
 * Urteil über die Menge einer Podologie-Verordnung: anhalten, nur hinweisen oder nichts.
 * Warum: Bis zum 27.12.2026 ging jede dokumentierte Behandlung in die Datei, auch über der Höchstmenge der Verordnung.
 * Zuerst benutzt: `/abrechnung/create-podologie` und mapVerordnungToDtaShape() (Korrektur).
 * @param {{ rx: any, behandlungen: Array<{ behandlungsdatum?: string | null, hpnr_codes?: string[] | null }> }} p
 * @returns {{ satz: string | null, hinweise: string[] }}
 */
export function hoechstmengePodo({ rx, behandlungen }) {
  const dg = String(rx?.diagnosegruppe ?? '').replace(/\s+/g, '').toUpperCase().replace(/-[ABC]$/, '');
  const max = Object.prototype.hasOwnProperty.call(diagnosegruppen.podologie, dg) ? getDiagnosegruppe(dg)?.hoechstmenge : null;
  if (!max || !hatGesetzlicheZuzahlung(rx)) return { satz: null, hinweise: [] };

  const zaehlt = dg.startsWith('UI') ? ['78610'] : ['78010', '78020'];
  const tage = new Set();
  let leistungen = 0;
  for (const b of behandlungen || []) {
    const n = (b.hpnr_codes || []).filter((c) => zaehlt.includes(String(c).trim())).length;
    if (n) tage.add(String(b.behandlungsdatum).slice(0, 10));
    leistungen += n;
  }
  const kern = `Für ${dg} sind höchstens ${max} Behandlungen abrechenbar, erbracht sind ${tage.size}.`;
  if (tage.size > max) {
    // Eine Einzelgenehmigung für langfristigen Bedarf lässt sich nicht erfassen: Mit Kreuz bleibt es beim Hinweis.
    if (rx.is_lhb_bvb) {
      return { satz: null, hinweise: [`${kern} Mehr geht nur mit einer Genehmigung der Krankenkasse für langfristigen Heilmittelbedarf. Bitte prüfen, ob sie vorliegt.`] };
    }
    return { satz: rx.belegnummer
      ? `Diese Verordnung wurde mit mehr Behandlungen abgerechnet, als zulässig sind. ${kern} Sie kann so nicht erneut eingereicht werden. Bitte mit der Krankenkasse klären und den Praxura-Support informieren.`
      : `${kern} Die Behandlungen darüber zahlt die Kasse nicht. Bitte die Diagnosegruppe mit der Verordnung vergleichen. Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.`,
    hinweise: [] };
  }
  if (leistungen > max) {
    return { satz: null, hinweise: [`Für ${dg} sind höchstens ${max} Behandlungen abrechenbar, erfasst sind ${leistungen} an ${tage.size} Tagen. Ob zwei Spangen am selben Tag einzeln zählen, ist nicht geregelt. `
      + 'Bitte mit der Krankenkasse klären.'] };
  }
  return { satz: null, hinweise: [] };
}

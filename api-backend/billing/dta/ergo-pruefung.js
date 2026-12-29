/**
 * Ergotherapie vor der Kassendatei: Pflichtangaben der Verordnung (Vertrag § 125, Anlage 3). Die Regel und die Sätze stehen in
 * lib/ergo-gueltigkeit.js, die Auswahlliste im Browser zeigt dieselben. Hier wird daraus der Halt.
 *
 * Was hier fehlt, prüft ein anderer Ort: Name und Versichertennummer `preflight.js`, Entlassmanagement `entlass-pruefung.js`,
 * Menge `codes/ergo-hoechstmenge.js`, Pausen `lib/ergo-sperre.js`.
 */
import { fehlendeAngaben } from '../../lib/ergo-gueltigkeit.js';

/**
 * Zuerst benutzt: mapPrescriptionToDtaShape() in api/abrechnung.routes.js, also vor jeder Kassendatei.
 * @param {{ rx: Record<string, any>, lead?: { geburtsdatum?: string | null } | null }} angaben
 */
export function haltBeiErgo({ rx, lead }) {
  const errors = fehlendeAngaben(rx, lead).filter((a) => a.art === 'stop')
    .map(({ code, field, text }) => ({ code, field, message: text }));
  if (!errors.length) return;
  throw Object.assign(new Error(errors.map((e) => e.message).join(' ')), {
    status: 422, code: errors[0].code, validation: { ok: false, errors, warnings: [] },
  });
}

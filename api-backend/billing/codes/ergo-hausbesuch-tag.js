// Ergotherapie und Logopädie: höchstens ein Hausbesuch je Patient und Tag (Ergo: X9952 und X9953 nie am selben Tag,
// Anlage 2 zum Vertrag § 125 ab 01.07.2026, Teil B Abs. 6; Logo: eine Pauschale 39901 je Einsatz).
//
// Innerhalb einer Verordnung entsteht je Tag nur eine Zeile (physio-leistungszeilen.js). Hier geht es um zwei
// Verordnungen desselben Patienten: welcher der beiden Termine der Hausbesuch war, weiß nur die Praxis.
import { berlinHeute } from '../../lib/berlin-tag.js';
import { inBloecken } from '../../lib/praxis-nutzung.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { fachbereichDerVerordnung } from './fachbereich.js';
import { abrechenbareSitzungsIds } from './physio-leistungszeilen.js';

/**
 * Tage, an denen diese Verordnung einen Hausbesuch abrechnet.
 * @param {any} rx @param {string} bereich
 * @param {boolean} nurZaehlende  stornierte Verordnungen und Termine, die die Kasse nicht bezahlt, zählen nicht
 * @returns {Set<string>}
 */
function hausbesuchTage(rx, bereich, nurZaehlende) {
  if (!rx?.hausbesuch || (nurZaehlende && rx.status === 'cancelled')) return new Set();
  const erbracht = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.done_at || '').localeCompare(String(b.done_at || '')));
  let ids = null;
  try {
    if (nurZaehlende) ids = abrechenbareSitzungsIds(rx, erbracht, bereich);
  } catch (e) {
    // Fehlerhafte Daten einer anderen Verordnung: dann zählt jeder Termin, die eigene Abrechnung meldet ihren Fehler selbst.
    if (/** @type {any} */ (e)?.status !== 422) throw e;
  }
  return new Set(erbracht.filter((/** @type {any} */ s) => s.done_at && s.bookings?.hausbesuch && (!ids || ids.has(String(s.id))))
    .map((/** @type {any} */ s) => berlinHeute(new Date(s.done_at))));
}

/**
 * Fachbereiche, die bei zwei Hausbesuchen am Tag anhalten: Name der Verordnung und Ausweg. Die Grenze „einer je Tag“ steht
 * nur im Ergo-Vertrag, in der Logopädie entscheidet, ob es eine Anfahrt war. `true`: nur zählende Termine (E67.4, Ergo
 * bleibt wie bisher, G81); dafür braucht die Abfrage alle Angaben des Mengendeckels.
 */
const EINER_JE_TAG = /** @type {const} */ ([
  ['ergo', 'Ergo-Verordnung', 'Abrechenbar ist nur einer je Tag. Bitte bei einem der beiden Termine das Kreuz „Hausbesuch“ entfernen.', false],
  ['logo', 'Logopädie-Verordnung', 'War es eine Anfahrt, bitte bei einem der beiden Termine das Kreuz „Hausbesuch“ entfernen. Waren es zwei, bitte vorher mit der Krankenkasse klären.', true],
]);

/**
 * Welche der abzurechnenden Verordnungen tragen einen Hausbesuch an einem Tag, an dem schon eine andere Verordnung
 * desselben Fachbereichs und Patienten einen trägt? Ergo und Logo, andere Fachbereiche: leere Antwort ohne Datenbankabfrage.
 * @param {{ from: (tabelle: string) => any }} supabase
 * @param {{ rxRows: any[], tenantId: string, sektor: string | null }} p
 * @returns {Promise<Map<string, { status: number, code: string, message: string }>>}  Schlüssel: Verordnungsnummer (id)
 */
export async function hausbesuchKonflikteErgo(supabase, { rxRows, tenantId, sektor }) {
  const konflikte = new Map();
  for (const [bereich, name, ausweg, nurZaehlende] of EINER_JE_TAG) {
    const passt = (/** @type {any} */ rx) => fachbereichDerVerordnung(rx, sektor) === bereich;
    const eigene = rxRows.filter((rx) => rx.patient_id && passt(rx) && hausbesuchTage(rx, bereich, nurZaehlende).size);
    if (!eigene.length) continue;

    const patienten = [...new Set(eigene.map((rx) => rx.patient_id))];
    const alle = (await inBloecken(patienten, (teil, von, bis) => supabase.from('prescriptions')
      .select(nurZaehlende ? '*, leads:patient_id (geburtsdatum), prescription_sessions (id, status, done_at, heilmittel_index, ergaenzend_erbracht, bookings:booking_id (hausbesuch))'
        : 'id, patient_id, therapie_bereich, rezeptart, hausbesuch, prescription_sessions (status, done_at, bookings:booking_id (hausbesuch))')
      .eq('owner_id', tenantId).eq('hausbesuch', true).in('patient_id', teil).order('id', { ascending: true }).range(von, bis)))
      .filter((/** @type {any} */ rx) => passt(rx) && hatGesetzlicheZuzahlung(rx));

    for (const rx of eigene) {
      const tage = hausbesuchTage(rx, bereich, nurZaehlende);
      const doppelt = alle.filter((/** @type {any} */ a) => a.id !== rx.id && a.patient_id === rx.patient_id)
        .flatMap((/** @type {any} */ a) => [...hausbesuchTage(a, bereich, nurZaehlende)]).filter((/** @type {string} */ t) => tage.has(t)).sort()[0];
      if (!doppelt) continue;
      konflikte.set(rx.id, {
        status: 422, code: 'HAUSBESUCH_DOPPELT_AM_TAG',
        message: `Verordnung ${String(rx.id).slice(0, 8)}: Am ${doppelt.split('-').reverse().join('.')} steht für diesen Patienten auch auf einer anderen `
          + `${name} ein Hausbesuch. ${ausweg}`,
      });
    }
  }
  return konflikte;
}

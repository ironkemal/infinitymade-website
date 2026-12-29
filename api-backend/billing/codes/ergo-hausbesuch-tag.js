// Ergotherapie: höchstens ein Hausbesuch je Patient und Tag, X9952 und X9953 nie am selben Tag
// (Anlage 2 zum Vertrag § 125 ab 01.07.2026, Teil B Abs. 6).
//
// Innerhalb einer Verordnung entsteht je Tag nur eine Zeile (physio-leistungszeilen.js). Hier geht es um zwei
// Verordnungen desselben Patienten: welcher der beiden Termine der Hausbesuch war, weiß nur die Praxis.
import { berlinHeute } from '../../lib/berlin-tag.js';
import { sperreErgo } from '../../lib/ergo-sperre.js';
import { inBloecken } from '../../lib/praxis-nutzung.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { fachbereichDerVerordnung } from './fachbereich.js';

/** Tage, an denen diese Verordnung einen Hausbesuch abrechnet. @param {any} rx @returns {Set<string>} */
function hausbesuchTage(rx) {
  if (!rx?.hausbesuch) return new Set();
  // Verfallene Termine (Pause, Entlassfrist) stehen in keiner Kassendatei.
  return new Set(sperreErgo(rx, (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done' && s.done_at), 'ergo').abrechenbar
    .filter((/** @type {any} */ s) => s.bookings?.hausbesuch)
    .map((/** @type {any} */ s) => berlinHeute(new Date(s.done_at))));
}

/**
 * Welche der abzurechnenden Verordnungen tragen einen Hausbesuch an einem Tag, an dem schon eine andere
 * Ergo-Verordnung desselben Patienten einen trägt? Andere Fachbereiche: leere Antwort ohne Datenbankabfrage.
 * @param {{ from: (tabelle: string) => any }} supabase
 * @param {{ rxRows: any[], tenantId: string, sektor: string | null }} p
 * @returns {Promise<Map<string, { status: number, code: string, message: string }>>}  Schlüssel: Verordnungsnummer (id)
 */
export async function hausbesuchKonflikteErgo(supabase, { rxRows, tenantId, sektor }) {
  const istErgo = (/** @type {any} */ rx) => fachbereichDerVerordnung(rx, sektor) === 'ergo';
  const eigene = rxRows.filter((rx) => rx.patient_id && istErgo(rx) && hausbesuchTage(rx).size);
  const konflikte = new Map();
  if (!eigene.length) return konflikte;

  const patienten = [...new Set(eigene.map((rx) => rx.patient_id))];
  const alle = (await inBloecken(patienten, (teil, von, bis) => supabase.from('prescriptions')
    .select('id, patient_id, therapie_bereich, rezeptart, hausbesuch, is_blanko, hinweise, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), prescription_sessions (status, done_at, bookings:booking_id (hausbesuch))')
    .eq('owner_id', tenantId).eq('hausbesuch', true).in('patient_id', teil).order('id', { ascending: true }).range(von, bis)))
    .filter((/** @type {any} */ rx) => istErgo(rx) && hatGesetzlicheZuzahlung(rx));

  for (const rx of eigene) {
    const tage = hausbesuchTage(rx);
    const doppelt = alle.filter((/** @type {any} */ a) => a.id !== rx.id && a.patient_id === rx.patient_id)
      .flatMap((/** @type {any} */ a) => [...hausbesuchTage(a)]).filter((/** @type {string} */ t) => tage.has(t)).sort()[0];
    if (!doppelt) continue;
    konflikte.set(rx.id, {
      status: 422, code: 'HAUSBESUCH_DOPPELT_AM_TAG',
      message: `Verordnung ${String(rx.id).slice(0, 8)}: Am ${doppelt.split('-').reverse().join('.')} steht für diesen Patienten auch auf einer anderen `
        + 'Ergo-Verordnung ein Hausbesuch. Abrechenbar ist nur einer je Tag. Bitte bei einem der beiden Termine das Kreuz „Hausbesuch“ entfernen.',
    });
  }
  return konflikte;
}

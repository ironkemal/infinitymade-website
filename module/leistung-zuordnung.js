/**
 * leistung-zuordnung.js — Wer bietet eine Leistung an (`employee_services`), aus den Leistungsdialogen.
 *
 * Warum (guvenlik S-89, Migration 0177, 10.12.2026): Die Zuordnung von Kolleg:innen ändert nur
 * die Praxisleitung; Angestellte dürfen nur ihre eigene Zeile schreiben (RLS). Die Dialoge
 * schrieben vorher immer „alle löschen, dann neu einfügen“ — als Angestellte:r hätte das
 * die eigene Zeile gelöscht und das Einfügen für andere wäre stumm gescheitert.
 * Angestellte ändern im Dialog deshalb nur die Leistung selbst; die eigene Zuordnung
 * bleibt im Team-Reiter „Leistungen“ einstellbar.
 */

/**
 * Speichert die Zuordnung einer Leistung. Leere Liste = alle Mitarbeitenden (keine Zeile).
 * @param {any} supabase
 * @param {{ serviceId: string, empIds: string[], istInhaber: boolean, neu?: boolean }} p
 * @returns {Promise<{ ok: boolean, uebersprungen?: boolean, error?: any }>}
 */
export async function zuordnungSpeichern(supabase, { serviceId, empIds, istInhaber, neu = false }) {
  if (!istInhaber) return { ok: true, uebersprungen: true };
  if (!neu) {
    const { error } = await supabase.from('employee_services').delete().eq('service_id', serviceId);
    if (error) return { ok: false, error };
  }
  if (!empIds.length) return { ok: true };
  const { error } = await supabase.from('employee_services').insert(empIds.map((id) => ({ employee_id: id, service_id: serviceId })));
  return error ? { ok: false, error } : { ok: true };
}

/** Meldung, wenn die Zuordnung nicht gespeichert werden konnte (die Leistung selbst ist gespeichert). */
export const ZUORDNUNG_FEHLER = 'Leistung gespeichert, die Mitarbeiter-Zuweisung aber nicht. Bitte erneut speichern.';

// SG.6: Bei Gruppen wird jede Person über ihren eigenen Termin benachrichtigt, der Gruppen-Kopf nie.
const AUS = new Set(['cancelled', 'canceled', 'no_show']);
const aus = (/** @type {any} */ b) => AUS.has(String(b?.status || '').toLowerCase());

/**
 * @template {{ id?: string, start_time?: string, status?: string|null, lead_id?: string|null, group_parent_id?: string|null, is_group?: boolean|null }} T
 * @param {T[] | null | undefined} termine
 * @returns {T[]} aktive Termine; ohne Gruppen-Köpfe, ohne Kinder eines abgesagten Kopfes, je Person und Gruppe einmal
 */
export function empfaengerTermine(termine) {
  const liste = Array.isArray(termine) ? termine : [];
  const abgesagt = new Set(liste.filter(aus).map(b => b.id));
  // Der Erinnerungsjob lädt is_group nicht: Dort verrät sich der Kopf durch seine Kinder.
  const koepfe = new Set(liste.map(b => b?.group_parent_id).filter(Boolean));
  const gesehen = new Set();
  return liste.filter((b) => {
    if (aus(b) || (!b.group_parent_id && (b.is_group || koepfe.has(b.id)))) return false;
    if (!b.group_parent_id) return true;
    if (abgesagt.has(b.group_parent_id)) return false;
    if (!b.lead_id) return true;
    const schluessel = `${b.group_parent_id}|${b.lead_id}|${b.start_time}`;
    return !gesehen.has(schluessel) && !!gesehen.add(schluessel);
  });
}

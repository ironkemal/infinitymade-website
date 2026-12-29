/**
 * naechste-termine.js — nächster kommender Termin je Patient für eine ganze Liste.
 *
 * V9.14 (physio-Bildabnahme 17.11.2026, Empfang): die Patientenliste im neuen Design zeigt der
 * Inhaberin „Nächster Termin …“. Ein Abruf je 100 Patienten statt einer Abfrage pro Zeile.
 * Regel wie `ladeKommendeTermineDesPatienten` (termin-patient-bezug.js): ab jetzt − 1 h, nur
 * `confirmed`/`pending`, nur `owner_id`. Altbestand ohne `lead_id` fehlt bewusst (fonksiyon-ustasi).
 * Eigene Datei statt Ergänzung in termin-patient-bezug.js, weil jene von fünf Modulen mit fester
 * `?v=` geladen wird — eine Änderung hätte die Datei unter zwei URLs in die Seite gebracht.
 */

/**
 * @param {any} sb
 * @param {{ ownerId: string, leadIds: Array<string|null|undefined> }} p
 * @returns {Promise<{naechste: Map<string, string>, reserviert: Set<string>, error: object|null}>}  reserviert: Patienten, deren nächster Termin noch nicht zugesagt ist
 */
export async function ladeNaechsteTermineJePatient(sb, { ownerId, leadIds }) {
  /** @type {Map<string, string>} */
  const naechste = new Map();
  /** @type {Set<string>} */
  const reserviert = new Set();
  const ids = [...new Set((leadIds || []).filter(Boolean))];
  if (!ownerId || !ids.length) return { naechste, reserviert, error: null };
  const abISO = new Date(Date.now() - 3600000).toISOString();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await sb.from('bookings')
      .select('lead_id,start_time,status')
      .eq('owner_id', ownerId)
      .gte('start_time', abISO)
      .in('status', ['confirmed', 'pending'])
      .in('lead_id', ids.slice(i, i + 100))
      .order('start_time', { ascending: true })
      .limit(1000);
    if (error) return { naechste, reserviert, error };
    for (const b of data || []) {
      if (!b.lead_id || naechste.has(b.lead_id)) continue;
      naechste.set(b.lead_id, b.start_time);
      if (b.status === 'pending') reserviert.add(b.lead_id);
    }
  }
  return { naechste, reserviert, error: null };
}

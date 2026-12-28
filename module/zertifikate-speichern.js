/**
 * Zertifikate einer Person speichern (S8.4): nur Unterschiede, erst einfügen, dann abwählen.
 *
 * Werte, die die Maske nicht zeigt, bleiben. Scheitert das Lesen oder Einfügen, ist nichts gelöscht.
 * @param {any} supabase
 * @param {{ empId: string, ownerId: string, gewaehlt: string[], maske: string[] }} p
 */
export async function speichereZertifikate(supabase, { empId, ownerId, gewaehlt, maske }) {
  const { data, error } = await supabase.from('therapist_certificates').select('certificate').eq('profile_id', empId);
  if (error) throw error;
  const vorhanden = new Set((data || []).map((/** @type {any} */ z) => z.certificate));
  const neu = gewaehlt.filter(c => !vorhanden.has(c));
  if (neu.length) {
    const { error: e } = await supabase.from('therapist_certificates').insert(neu.map(certificate => ({ profile_id: empId, certificate, owner_id: ownerId })));
    if (e) throw e;
  }
  const weg = [...vorhanden].filter(c => maske.includes(c) && !gewaehlt.includes(c));
  if (weg.length) {
    const { error: e } = await supabase.from('therapist_certificates').delete().eq('profile_id', empId).in('certificate', weg);
    if (e) throw e;
  }
}

/**
 * behandlungsbeginn.js — `prescriptions.behandlungsbeginn` aus den dokumentierten Behandlungen ableiten.
 *
 * Warum es das gibt (19.09.2026, E2E-Lauf)
 * ───────────────────────────────────────
 * Wer in der Podologie eine Behandlung dokumentierte, schrieb nur eine Zeile in
 * `podologie_behandlungen` — `prescriptions.behandlungsbeginn` blieb NULL. Zwei
 * Folgen, beide falsch:
 *
 *   • Die Behandlungen-Liste zeigte „Behandlungsfrist abgelaufen (28-Tage-Regel)"
 *     an einer Verordnung, deren erste Behandlung längst im Zeitfenster lag.
 *   • Jede weitere Behandlung nach dem 28. Tag löste den Dialog „Datum nach
 *     Beginn spätestens" aus — obwohl die Frist nur für den BEGINN gilt
 *     (HeilM-RL § 15), und der war gemacht.
 *
 * Der Beginn ist das Datum der ERSTEN dokumentierten Behandlung, nicht der
 * zuletzt gespeicherten — wer nachträglich eine frühere erfasst, verschiebt ihn
 * nach vorn. Deshalb wird nach jedem Speichern das Minimum gelesen statt das
 * gerade gespeicherte Datum zu setzen.
 *
 * Ausnahme Altsystem (H2, 22.12.2026): der Import kennt den ersten Tag im alten Programm. Er bleibt stehen, bis alle
 * dort erbrachten Tage nachgetragen sind — sonst würde aus 10 € Verordnungspauschale (Beginn 2026) still 15 €.
 */

/**
 * @param {{ from: (tabelle: string) => any }} sb  Supabase-Client
 * @param {string} verordnungId  prescriptions.id
 * @param {string|null} [aktuell]  bisher bekannter Beginn (YYYY-MM-DD) oder null
 * @param {string} [tabelle]     Standard `prescriptions`
 * @param {string|null} [hinweise]  `prescriptions.hinweise` — trägt den Import-Vermerk
 * @returns {Promise<{ok:boolean, geaendert:boolean, beginn:string|null, fehler?:string}>}
 */
export async function leiteBehandlungsbeginnAb(sb, verordnungId, aktuell = null, tabelle = 'prescriptions', hinweise = null) {
  if (!sb || !verordnungId) return { ok: true, geaendert: false, beginn: aktuell };

  const { data, error } = await sb.from('podologie_behandlungen')
    .select('behandlungsdatum')
    .eq('verordnung_id', verordnungId)
    .is('storniert_am', null)          // stornierte Zeilen setzen keinen Behandlungsbeginn
    .order('behandlungsdatum', { ascending: true })
    .limit(1);
  if (error) return { ok: false, geaendert: false, beginn: aktuell, fehler: error.message };

  const erste = data?.[0]?.behandlungsdatum || null;
  if (!erste || erste === aktuell) return { ok: true, geaendert: false, beginn: aktuell || erste };

  const imAltsystem = Number(/Teilweise im Altsystem erbracht: (\d+)/.exec(String(hinweise || ''))?.[1]) || 0;
  if (aktuell && aktuell < erste && imAltsystem) {
    const { data: alte, error: e1 } = await sb.from('podologie_behandlungen')
      .select('behandlungsdatum').eq('verordnung_id', verordnungId).eq('herkunft', 'altsystem').is('storniert_am', null);
    if (e1) return { ok: false, geaendert: false, beginn: aktuell, fehler: e1.message };
    if (new Set((alte || []).map((/** @type {{ behandlungsdatum: string }} */ b) => b.behandlungsdatum)).size < imAltsystem) return { ok: true, geaendert: false, beginn: aktuell };
  }

  const { error: e2 } = await sb.from(tabelle).update({ behandlungsbeginn: erste }).eq('id', verordnungId);
  // Ein gesperrter Datensatz (eingereicht/abgerechnet) darf die Dokumentation
  // nicht scheitern lassen — die Behandlung ist da schon gespeichert.
  if (e2) return { ok: false, geaendert: false, beginn: aktuell, fehler: e2.message };
  return { ok: true, geaendert: true, beginn: erste };
}

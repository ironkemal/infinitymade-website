/**
 * Gruppentermin im Kalender: Kopf und Teilnehmer-Termine speichern (SG.1, SG.7, SG.10, Fall 19).
 *
 * Die Notiz steht nur am Kopf. Eine Meldung „gespeichert“ gibt es nur, wenn alles gespeichert ist.
 */
const istLogo = (/** @type {string} */ sector) => ['logopaedie', 'logo'].includes(String(sector || '').toLowerCase());

/** Logo hat keine Gruppenleistungen im Katalog: Dort darf jede Leistung als Gruppe laufen.
 *  @param {{ is_group?: boolean } | null | undefined} service @param {string} sector */
export const gruppeWaehlbar = (service, sector) => !!service?.is_group || (!!service && istLogo(sector));

/** @param {string} sector @param {boolean} gruppe @param {boolean} hausbesuch */
export function hausbesuchHinweis(sector, gruppe, hausbesuch) {
  return istLogo(sector) && gruppe && hausbesuch
    ? 'Gruppe als Hausbesuch: Praxura setzt die Hausbesuchspauschale (39901) nicht automatisch. Bitte vorher mit der Krankenkasse klären.'
    : '';
}

/**
 * @param {{ supabase: any, id?: string | null, ownerId: string, titel: string, sector: string,
 *   kopf: Record<string, any>, teilnehmer: Array<{ id: string, name: string, phone?: string | null }> }} p
 * @returns {Promise<{ ok: boolean, kopfGespeichert: boolean, meldung: string, error?: any }>}
 */
export async function speichereGruppentermin({ supabase, id, ownerId, titel, sector, kopf, teilnehmer }) {
  const gemeinsam = { user_id: kopf.user_id, service_id: kopf.service_id, start_time: kopf.start_time, end_time: kopf.end_time,
    hausbesuch: istLogo(sector) ? false : kopf.hausbesuch };
  if (id) {
    const { error } = await supabase.from('bookings').update(kopf).eq('id', id);
    if (error) return { ok: false, kopfGespeichert: false, meldung: '', error };
    const { error: e } = await supabase.from('bookings').update(gemeinsam).eq('group_parent_id', id);
    if (e) {
      return { ok: false, kopfGespeichert: true, error: e,
        meldung: 'Der Gruppentermin wurde geändert, die Termine der Teilnehmer aber nicht. Bitte noch einmal speichern.' };
    }
    return { ok: true, kopfGespeichert: true, meldung: 'Gruppentermin erfolgreich aktualisiert.' };
  }
  const { data, error } = await supabase.from('bookings').insert({ ...kopf, owner_id: ownerId, customer_name: `Gruppe: ${titel}`,
    customer_email: 'group@booking.com', status: 'confirmed', is_group: true }).select().single();
  if (error) return { ok: false, kopfGespeichert: false, meldung: '', error };
  if (teilnehmer.length) {
    const { error: e } = await supabase.from('bookings').insert(teilnehmer.map(p => ({ ...gemeinsam, owner_id: ownerId,
      customer_name: p.name, customer_phone: p.phone || null, status: 'confirmed', group_parent_id: data.id, lead_id: p.id })));
    if (e) {
      return { ok: false, kopfGespeichert: true, error: e,
        meldung: 'Der Gruppentermin ist angelegt, die Teilnehmer wurden aber nicht gespeichert. Bitte den Termin öffnen und sie dort hinzufügen.' };
    }
  }
  return { ok: true, kopfGespeichert: true, meldung: 'Gruppentermin erfolgreich erstellt.' };
}

/** Hinweis im Terminfenster nachführen. @param {string} sector */
export function zeigeHausbesuchHinweis(sector) {
  const feld = document.getElementById('bkGroupHausbesuchHinweis');
  if (!feld) return;
  const an = (/** @type {string} */ id) => !!(/** @type {HTMLInputElement | null} */ (document.getElementById(id)))?.checked;
  feld.textContent = hausbesuchHinweis(sector, an('bkIsGroup'), an('bkHausbesuch'));
  feld.hidden = !feld.textContent;
}

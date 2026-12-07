// Patientenakte (leads) zu einer bestätigten Terminanfrage finden oder anlegen.
//
// Warum (canli-test 21.10.2026): Termine aus Online-Anfragen entstanden ohne
// bookings.lead_id. Der Anfragende liegt in `patients` (öffentliche Buchung);
// in „Patienten" tauchte er nie auf — Akte, Verordnung, Fußbefund waren für ihn
// nicht erreichbar. `patients` bleibt bestehen (öffentliche Strecke), verknüpft
// wird beim Annehmen: laut db/REGISTER.md darf der Anfragende erst nach Annahme
// in `leads` (db-ustasi 21.10.2026).
//
// Abgleich NUR über Name + Geburtsdatum innerhalb der Praxis — nicht über
// E-Mail/Telefon allein (Familien teilen sich beides; booking/create macht das
// anders, dort bewusst nicht übernommen). Mehrere Treffer: nicht raten → null.
//
// Liegt ausserhalb von server.js, damit es testbar ist (wie from-request.js).

/** @type {Record<string, string>} */
const VERSICHERUNG = { gkv: 'gkv', pkv: 'privat' };   // leads.insurance_type CHECK: gkv | privat

/**
 * ilike-Muster ohne Platzhalter aus dem Namen.
 * @param {unknown} s
 * @returns {string}
 */
const wortlich = (s) => String(s ?? '').trim().replace(/[\\%_]/g, (c) => '\\' + c);

/**
 * Die eine Akte zu Name + Geburtsdatum in dieser Praxis — oder null. Gemeinsam für
 * Anfrage-Annahme und POST /api/rezept/confirm (fonksiyon-ustasi 21.10.2026: dort
 * stand `.ilike('first_name', fn || '%')` — fehlte der Vorname, passte jeder, und
 * `%`/`_` im Namen wirkten als Platzhalter).
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ ownerId?: string | null, vorname?: string | null, nachname?: string | null, geburtsdatum?: string | null }} a
 * @returns {Promise<{id:string, krankenkasse_ik:?string}|null|'mehrdeutig'>}
 */
export async function findeLeadNachNameGeburt(supabase, { ownerId, vorname, nachname, geburtsdatum }) {
  const vor = String(vorname ?? '').trim();
  const nach = String(nachname ?? '').trim();
  if (!ownerId || !vor || !nach || !geburtsdatum) return null;
  const { data: treffer, error } = await supabase.from('leads')
    .select('id, krankenkasse_ik')
    .eq('owner_id', ownerId).eq('geburtsdatum', geburtsdatum)
    .ilike('first_name', wortlich(vor)).ilike('last_name', wortlich(nach))
    .limit(2);
  if (error || !treffer?.length) return null;
  return treffer.length > 1 ? 'mehrdeutig' : treffer[0];
}

/**
 * @param {{ from: (table: string) => any }} supabase  service-role-Client
 * @param {object} [a]
 * @param {string | null} [a.ownerId]
 * @param {?{vorname?:string|null,nachname?:string|null,geburtsdatum?:string|null,email?:string|null,telefon?:string|null}} [a.patient]
 * @param {?string} [a.paymentType]   booking_requests.payment_type (gkv|pkv|selbstzahler|bg)
 * @param {?string} [a.krankenkasse]  Freitext der Anfrage
 * @returns {Promise<?string>} lead_id oder null (Patient unvollständig / mehrdeutig / Fehler)
 */
export async function leadAusAnfrage(supabase, { ownerId, patient, paymentType = null, krankenkasse = null } = {}) {
  const vor = String(patient?.vorname ?? '').trim();
  const nach = String(patient?.nachname ?? '').trim();
  const geb = patient?.geburtsdatum || null;
  if (!ownerId || !vor || !nach || !geb) return null;

  const treffer = await findeLeadNachNameGeburt(supabase, { ownerId, vorname: vor, nachname: nach, geburtsdatum: geb });
  if (treffer === 'mehrdeutig') return null;   // mehrdeutig — lieber ohne Akte als in der falschen
  if (treffer) return treffer.id;

  const { data: neu, error: anlegeFehler } = await supabase.from('leads')
    .insert({
      owner_id: ownerId,
      first_name: vor,
      last_name: nach,
      title: `${vor} ${nach}`,
      geburtsdatum: geb,
      email: /** @type {{ email?: string | null }} */ (patient).email || null,
      phone: /** @type {{ telefon?: string | null }} */ (patient).telefon || null,
      insurance_type: VERSICHERUNG[/** @type {string} */ (paymentType)] || null,
      krankenkasse: krankenkasse || null,
      // Befund A3 (01.12.2026): erst nach angelegtem Termin „booked“ (leadAlsGebuchtMarkieren) —
      // vorher zeigte die Patientenpost „Termin vereinbart“, obwohl die Anfrage noch offen war.
      status: 'new',
      metadata: { quelle: 'online-anfrage' },
    })
    .select('id')
    .single();
  if (anlegeFehler) return null;
  return neu?.id || null;
}

/**
 * Nach erfolgreich angelegtem Termin: Akte auf „Termin vereinbart“. Nur aus new/contacted —
 * won/lost und Handentscheidungen bleiben stehen. Fehler sind nicht fatal (Termin steht schon).
 * @param {{ from: (table: string) => any }} supabase  service-role-Client
 * @param {?string} leadId
 */
export async function leadAlsGebuchtMarkieren(supabase, leadId) {
  if (!leadId) return;
  try {
    const { error } = await supabase.from('leads').update({ status: 'booked' }).eq('id', leadId).in('status', ['new', 'contacted']);
    if (error) console.error('[lead-aus-anfrage] Status booked:', error.message);
  } catch (e) { console.error('[lead-aus-anfrage] Status booked:', /** @type {Error} */ (e).message); }
}

/**
 * Nur suchen, nichts anlegen: die eindeutige Akte des Anfragenden, sonst null.
 * Wird vor der atomaren Annahme mit dem Termin gespeichert.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ ownerId?: string | null, patient?: { vorname?: string | null, nachname?: string | null, geburtsdatum?: string | null } | null }} a
 * @returns {Promise<string | null>}
 */
export async function vorhandeneAkte(supabase, { ownerId, patient }) {
  const treffer = await findeLeadNachNameGeburt(supabase, {
    ownerId, vorname: patient?.vorname, nachname: patient?.nachname, geburtsdatum: patient?.geburtsdatum,
  });
  return treffer && treffer !== 'mehrdeutig' ? treffer.id : null;
}

/**
 * Neue Akte erst NACH der atomaren Annahme anlegen und an deren Termine hängen. Vorher
 * angelegt, erzeugten zwei gleichzeitige Klicks auf dieselbe Anfrage zwei Akten (01.12.2026,
 * 15 von 15 Läufen mit echter Datenbank); der Patient wäre danach „mehrdeutig" und bekäme keine mehr.
 * Wirft nie: Der Termin ist schon gespeichert und bleibt notfalls ohne Akte (wie bisher).
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ ownerId: string, bookingIds: string[], patient: any, paymentType?: string | null, krankenkasse?: string | null }} a
 * @returns {Promise<string | null>}
 */
export async function akteNachAnnahme(supabase, { ownerId, bookingIds, patient, paymentType, krankenkasse }) {
  try {
    const leadId = await leadAusAnfrage(supabase, { ownerId, patient, paymentType, krankenkasse });
    if (!leadId || !bookingIds?.length) return null;
    const { data, error } = await supabase.from('bookings').update({ lead_id: leadId })
      .in('id', bookingIds).eq('owner_id', ownerId).is('lead_id', null).select('id');
    if (error || data?.length !== bookingIds.length) {
      console.error('[lead-aus-anfrage] Akte nicht an alle Termine gehängt', error?.code || `${data?.length || 0}/${bookingIds.length}`);
    }
    return leadId;
  } catch (e) {
    console.error('[lead-aus-anfrage] Akte nach Annahme fehlgeschlagen', /** @type {any} */ (e)?.code || '');
    return null;
  }
}

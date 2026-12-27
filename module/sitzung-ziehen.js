/**
 * sitzung-ziehen.js — eine offene Einheit aus der Verordnung in den Kalender ziehen.
 *
 * Warum: Der Ablauf stand in dashboard.js (`handleSessionDrop`). Er schreibt einen Termin UND eine Einheit,
 * war dort aber nicht prüfbar. Zuerst benutzt: Ablegen auf der Zeitachse in dashboard.js.
 */

import { ergoDauer, heilmittelDerVerordnung } from './termin-dauer.js?v=20261226s3';
import { bindeSitzungenAnTermin } from './sitzung-bindung.js?v=20261226s3';
import { logoVorTermin } from './logo-termin.js?v=20261226s3';
import { istLogoVerordnung, logoMehrzeilig, logoZeilen } from './logo-zeilen-termin.js?v=20261226s3';

/**
 * @param {string} sessionId
 * @param {string | number | Date} timeStr
 * @param {string} empId
 * @param {any} deps
 */
export async function zieheSitzungInKalender(sessionId, timeStr, empId, deps) {
  const { supabase, getOwnerId, showToast, showConfirmModal, findMatchingServiceId, refreshBookingViews, ownerServices, pufferMin: HAUSBESUCH_BUFFER_MIN } = deps;
  try {
    const { data: sess, error: sessErr } = await supabase
      .from('prescription_sessions')
      .select('*, prescriptions!prescription_id(id,patient_id,hausbesuch,heilmittel,heilmittel_position,heilmittel_items,doppelbehandlung,therapie_bereich,ausstellungsdatum)')
      .eq('id', sessionId)
      .single();

    if (sessErr || !sess) {
      showToast('Fehler beim Laden der Sitzung: ' + (sessErr?.message || 'Nicht gefunden'), 'error');
      return;
    }

    const patientId = sess.prescriptions?.patient_id;
    if (!patientId) {
      showToast('Diese Verordnung hat keinen verknüpften Patienten.', 'error');
      return;
    }

    const { data: lead, error: leadErr } = await supabase
      .from('leads')
      .select('*')
      .eq('id', patientId)
      .single();

    if (leadErr || !lead) {
      showToast('Fehler beim Laden des Patienten: ' + (leadErr?.message || 'Nicht gefunden'), 'error');
      return;
    }

    // Logopädie: Leistung, Dauer und Notiz kommen aus der Zeile dieser Einheit, nicht aus dem Kopf der Verordnung.
    const rx = sess.prescriptions, logo = istLogoVerordnung(rx);
    const zeile = heilmittelDerVerordnung(rx, sess.heilmittel_index);
    const zeilenName = logoMehrzeilig(rx) ? logoZeilen(rx)[sess.heilmittel_index ?? 0]?.name : null;
    const serviceId = await findMatchingServiceId(zeilenName ? { ...zeile, heilmittel: zeilenName } : rx);
    if (!serviceId) {
      showToast(zeilenName ? `Für „${zeilenName}“ ist keine passende Leistung eingerichtet.` : 'Kein passender Service für dieses Heilmittel gefunden.', 'error');
      return;
    }

    const isHausbesuch = sess.prescriptions.hausbesuch || false;
    let dur = 30;
    const srv = ownerServices.find(s => s.id === serviceId);
    if (srv && srv.duration_minutes) dur = srv.duration_minutes;
    dur = (await ergoDauer({ supabase, ownerId: getOwnerId(), dienst: srv, rx: zeile }))?.minuten || dur;

    let totalBlockMin = dur;
    if (isHausbesuch && lead.duration_min != null) {
      totalBlockMin = Number(lead.duration_min) * 2 + dur + HAUSBESUCH_BUFFER_MIN;
    }

    const startIso = new Date(timeStr).toISOString();
    const endIso = new Date(new Date(timeStr).getTime() + totalBlockMin * 60 * 1000).toISOString();
    const custName = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || lead.title || 'Patient';

    const payload = {
      owner_id: getOwnerId(),
      user_id: empId,
      service_id: serviceId,
      start_time: startIso,
      end_time: endIso,
      customer_name: custName,
      customer_email: lead.email || '',
      customer_phone: lead.phone || null,
      notes: `Sitzung ${sess.session_number} — ${zeilenName || sess.prescriptions.heilmittel || ''}`,
      hausbesuch: isHausbesuch,
      status: 'confirmed',
      lead_id: lead.id
    };

    if (logo && !await logoVorTermin({
      supabase, sessionIds: [sessionId], terminZeit: startIso, dialog: showConfirmModal, logoPraxis: true,
      fehler: (text) => showToast(text, 'error', 8000),
    })) return;

    const { data: newBooking, error: insErr } = await supabase
      .from('bookings')
      .insert(payload)
      .select('id')
      .single();

    if (insErr || !newBooking) {
      showToast('Fehler beim Erstellen des Termins: ' + (insErr?.message || 'Unbekannt'), 'error');
      return;
    }

    if (logo) {
      const bindung = await bindeSitzungenAnTermin(supabase, newBooking.id, [sessionId], { terminZeit: startIso, ausstellungsdatum: rx.ausstellungsdatum });
      if (bindung.ok) showToast('Termin erfolgreich für Sitzung ' + sess.session_number + ' erstellt.');
      else showToast(bindung.meldung, 'error', 8000);
      await refreshBookingViews();
      return;
    }

    const { error: updErr } = await supabase
      .from('prescription_sessions')
      .update({ booking_id: newBooking.id })
      .eq('id', sessionId);

    if (updErr) {
      showToast('Termin erstellt, aber Verknüpfung fehlgeschlagen: ' + updErr.message, 'warning');
    } else {
      showToast('Termin erfolgreich für Sitzung ' + sess.session_number + ' erstellt.');
    }

    await refreshBookingViews();

  } catch (err) {
    console.error('[handleSessionDrop]', err);
    showToast('Ein unerwarteter Fehler ist aufgetreten: ' + err.message, 'error');
  }
}

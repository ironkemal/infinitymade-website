/**
 * serie-verknuepfen.js — gerade angelegte Serientermine den Einheiten einer Verordnung zuordnen.
 *
 * Warum: Der Ablauf stand in dashboard.js (`linkBookingsToPrescriptionSessions`) und war nur über einen
 * Textausschnitt prüfbar. Zuerst benutzt: Terminserie und bestätigte KI-Vorschläge in dashboard.js.
 */

import { gleicheSitzungenAb as abgleichen, istGedeckelt, terminZielToplam } from './sitzung-abgleich.js?v=20261226s3';
import { meldePodoSerienBindung as podoBinden } from './podo-einheiten.js?v=20261227s11';
import { heilmittelText } from './heilmittel-anzeige.js?v=20261226s3';
import { rxGeschlossen } from './termin-verordnung.js?v=20261227s7';
import { pruefeTerminVoDatum } from './termin-vo-datum.js?v=20261102a';
import { frageTag, zeilenAmTag } from './logo-termin.js?v=20261227s7';
import { istLogoVerordnung, logoZeilen, pruefeTag, zeileFuerTermin } from './logo-zeilen-termin.js?v=20261227s7';

/**
 * Serie einer Logopädie-Verordnung: Jeder Termin geht an die Zeile, zu der seine Leistung oder Dauer passt.
 * Warum: Der gemeinsame Weg füllt der Nummer nach. Eine 45-Minuten-Serie hätte zuerst die 30-Minuten-Zeile verbraucht.
 * Was nicht eindeutig passt, bleibt ohne Zuordnung und wird genannt. Zuerst benutzt: `verknuepfeSerie()`.
 * @param {any} rx mit `id` @param {string[]} bookingIds @param {any} deps
 */
async function verknuepfeLogoSerie(rx, bookingIds, { supabase, emit, showToast, showConfirmModal }) {
  const { data: termine, error: terminFehler } = await supabase.from('bookings')
    .select('id,start_time,end_time,hausbesuch,service_id,services(gkv_position_nr,code)').in('id', bookingIds);
  if (terminFehler) throw terminFehler;
  const { data: sitzungen, error: sitzFehler } = await supabase.from('prescription_sessions')
    .select('id,session_number,heilmittel_index,status,booking_id,done_at,bookings(status,start_time)').eq('prescription_id', rx.id);
  if (sitzFehler) throw sitzFehler;

  const zeilen = logoZeilen(rx, sitzungen || []);
  /** @type {{ termin: any, einheit: any }[]} */ const plan = [];
  /** @type {{ termin: any, einheit: any }[]} */ const rueckfrage = [];
  /** @type {Set<string>} */ const gruende = new Set();
  /** @type {any[]} */ const neu = [];
  let frage = '';
  for (const termin of [...(termine || [])].sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)))) {
    const minuten = Math.round((Date.parse(termin.end_time) - Date.parse(termin.start_time)) / 60000);
    const zeile = zeileFuerTermin(zeilen, { dienst: termin.services, minuten, hausbesuch: termin.hausbesuch });
    const datum = pruefeTerminVoDatum(termin.start_time, rx.ausstellungsdatum);
    if (!zeile) { gruende.add('Die Leistung passt zu keinem Heilmittel der Verordnung eindeutig.'); continue; }
    if (!datum.ok) { gruende.add(String(datum.fehler)); continue; }
    if (!zeile.offen.length) { gruende.add(`${zeile.name}: alle ${zeile.ziel} Termine sind vergeben.`); continue; }
    const tag = pruefeTag(rx, zeilen, zeile.index, zeilenAmTag([...(sitzungen || []), ...neu], termin.start_time));
    if (tag.halt) { gruende.add(tag.halt); continue; }
    const einheit = zeile.offen.shift();
    (tag.frage ? rueckfrage : plan).push({ termin, einheit });
    frage ||= tag.frage || '';
    neu.push({ status: 'planned', heilmittel_index: zeile.index, bookings: { status: 'confirmed', start_time: termin.start_time } });
  }
  if (rueckfrage.length) {
    if (await frageTag(showConfirmModal, rueckfrage.length === 1 ? frage : `Betrifft ${rueckfrage.length} Termine: ${frage}`)) plan.push(...rueckfrage);
    else gruende.add('Zweite Behandlung am selben Tag nicht zugeordnet.');
  }

  let gebunden = 0;
  for (const { termin, einheit } of plan) {
    const { data, error } = await supabase.from('prescription_sessions').update({ booking_id: termin.id, status: 'planned' })
      .eq('id', einheit.id).is('booking_id', null).eq('status', 'planned').select('id');
    if (error) console.warn('[prescription_sessions update]', error);
    if (error || !data?.length) gruende.add('Eine Einheit war nicht mehr frei.');
    gebunden += data?.length || 0;
  }
  if (gebunden) emit('verordnungen:changed');
  if (gebunden !== bookingIds.length) {
    showToast(`${gebunden} von ${bookingIds.length} Serienterminen der Verordnung zugeordnet. ${[...gruende].join(' ')} Bitte fehlende Zuordnungen prüfen.`, 'warning', 10000);
  }
}

/**
 * @param {string} prescriptionId
 * @param {any[]} created
 * @param {any} deps  `gleicheSitzungenAb` und `meldePodoSerienBindung` sind nur für Tests austauschbar
 */
export async function verknuepfeSerie(prescriptionId, created, deps) {
  const { supabase, getOwnerId, emit, showToast, showConfirmModal, gleicheSitzungenAb = abgleichen, meldePodoSerienBindung = podoBinden } = deps;
  try {
    const bookingIds = (created || [])
      .map(b => (typeof b === 'string' ? b : b?.id || b?.booking_id))
      .filter(Boolean);
    if (!bookingIds.length) return;

    // Fetch prescription cap
    const { data: rx, error: rxErr } = await supabase
      .from('prescriptions')
      .select('id, anzahl_einheiten, heilmittel, heilmittel_position, status, doppelbehandlung, heilmittel_items, therapie_bereich, diagnosegruppe, ausstellungsdatum, extern_abgerechnet_am, abrechnung_status')
      .eq('id', prescriptionId)
      .maybeSingle(); if (rxErr) throw rxErr;

    if (await meldePodoSerienBindung(supabase, { ownerId: getOwnerId(), prescriptionId, created, emit, toast: showToast })) return;
    if (rx?.status === 'parsed') {
      showToast('Terminserie ohne Zuordnung: Bitte zuerst die Verordnung bestätigen.', 'warning'); return;
    }
    // Vor dem Abgleich: Er legt sonst an einer abgerechneten Verordnung wieder offene Einheiten an.
    const zu = rxGeschlossen(rx);
    if (zu) { showToast(`Terminserie ohne Zuordnung: Die Verordnung ist ${zu}.`, 'warning'); return; }
    const _abgl = await gleicheSitzungenAb({
      supabase, prescriptionId, anzahlEinheiten: rx?.anzahl_einheiten, status: rx?.status, doppelbehandlung: rx?.doppelbehandlung, items: rx?.heilmittel_items,
    });
    if (_abgl.fehler) console.warn('[sitzung-abgleich/link]', _abgl.fehler);

    if (istLogoVerordnung(rx)) {
      if (_abgl.fehler) throw _abgl.fehler;
      await verknuepfeLogoSerie({ ...rx, id: prescriptionId }, bookingIds, { supabase, emit, showToast, showConfirmModal });
      return;
    }

    // Count only filled sessions (booking_id IS NOT NULL) for capacity check
    const { count: existingCount, error: zaehlErr } = await supabase
      .from('prescription_sessions')
      .select('id', { count: 'exact', head: true })
      .eq('prescription_id', prescriptionId)
      .not('booking_id', 'is', null);
    if (zaehlErr) throw zaehlErr;   // ohne Zählung keine Warnung vor zu vielen Einheiten
    const cap = terminZielToplam(rx);
    const used = existingCount || 0; const ueber = istGedeckelt(rx) ? bookingIds.splice(Math.max(0, cap - used)).length : 0;
    if (ueber) showToast(`${ueber} ${ueber === 1 ? 'Termin' : 'Termine'} ohne Verordnung: Mit der Kasse sind höchstens ${cap} Termine abrechenbar.`, 'warning'); const adding = bookingIds.length; if (!adding) return;

    if (cap && used + adding > cap) {
      const hm = rx?.heilmittel ? ` (${heilmittelText(rx.heilmittel)})` : '';
      const ok = await showConfirmModal({
        title: 'Verordnung würde überschritten',
        message: `Diese Verordnung${hm} erlaubt ${cap} Einheit${cap === 1 ? '' : 'en'}. Bereits verplant: ${used}. Neue Termine: ${adding}. Gesamt wäre ${used + adding} — ${used + adding - cap} zu viel.\n\nTrotzdem fortfahren?`,
        confirmText: 'Trotzdem eintragen',
        cancelText: 'Abbrechen',
        variant: 'warning',
      });
      if (!ok) return;
    }

    // Fetch empty slots (booking_id IS NULL) ordered by session_number ASC
    const { data: emptySlots, error: emptyErr } = await supabase
      .from('prescription_sessions')
      .select('id, session_number')
      .eq('prescription_id', prescriptionId)
      .is('booking_id', null).eq('status', 'planned')
      .order('session_number', { ascending: true });
    if (emptyErr) throw emptyErr;

    const slots = emptySlots || [];
    const remaining = [...bookingIds]; let gebunden = 0;

    // Step 1: Fill existing empty slots via UPDATE (preserves session_number)
    for (let i = 0; i < slots.length && remaining.length > 0; i++) {
      const bid = remaining.shift();
      const { data: aktualisiert, error: upErr } = await supabase
        .from('prescription_sessions')
        .update({ booking_id: bid, status: 'planned' })
        .eq('id', slots[i].id).is('booking_id', null).eq('status', 'planned').select('id');
      if (upErr) console.warn('[prescription_sessions update]', upErr);
      gebunden += aktualisiert?.length || 0;
    }

    // Step 2: Insert new rows for any leftover bookingIds beyond empty slots
    if (remaining.length > 0) {
      const { data: highRow, error: hoeErr } = await supabase
        .from('prescription_sessions')
        .select('session_number')
        .eq('prescription_id', prescriptionId)
        .order('session_number', { ascending: false })
        .limit(1); if (hoeErr) throw hoeErr;
      let next = (highRow?.[0]?.session_number || 0) + 1;

      const rows = remaining.map((bid, i) => ({
        prescription_id: prescriptionId,
        booking_id: bid,
        session_number: next + i,
        status: 'planned'
      }));
      const { data: eingefuegt, error: insErr } = await supabase.from('prescription_sessions').insert(rows).select('id');
      if (insErr) console.warn('[prescription_sessions insert]', insErr);
      gebunden += eingefuegt?.length || 0;
    }
    if (gebunden) emit('verordnungen:changed');
    if (gebunden !== bookingIds.length) showToast(`${gebunden} von ${bookingIds.length} Serienterminen der Verordnung zugeordnet. Bitte fehlende Zuordnungen prüfen.`, 'warning');
  } catch (e) {
    console.warn('[linkBookingsToPrescriptionSessions]', e); showToast('Serientermine konnten der Verordnung nicht zugeordnet werden.', 'error');
  }
}

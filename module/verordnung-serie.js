/**
 * verordnung-serie.js — „Termine buchen" von der Seite „Verordnungen" aus.
 *
 * Kein neuer Planungsweg: gerechnet wird hier nur frisch, wie viele Einheiten noch keinen Termin
 * haben, danach übernimmt `verteileOffeneSitzungen` (module/termin-aktionen.js) mit derselben Maske
 * wie im Kalender. Frisch, weil die Liste Minuten alt sein kann und ein alter Stand doppelt plant.
 */
import { gleicheSitzungenAb, MENGE_VERALTET_TEXT, planbareSitzungen, SPERR_FELDER, verfallenText } from './sitzung-abgleich.js?v=20261230of2';
import { aktiveSitzungszeilen } from './sitzung-aktiv.js?v=20260914';
import { ladePodoTermine, ladeVerordnungsBehandlungen, podoBelegung } from './verordnung-termine.js?v=20261102a';
import { alsBerlinDatum } from './berlin-datum.js';
import { rxGeschlossen } from './termin-verordnung.js?v=20261230of2';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261230of2';
import { verteileOffeneSitzungen } from './termin-aktionen.js?v=20261230of2';

const FELDER = `id, patient_id, heilmittel, heilmittel_items, heilmittel_position, anzahl_einheiten, status, abrechnung_status, extern_abgerechnet_am, frequenz, doppelbehandlung, hausbesuch, ${SPERR_FELDER}`;

/**
 * Wie viele Einheiten sind jetzt ohne Termin? Wirft bei Ladefehlern — „0" oder „alle" wäre geraten.
 * @param {any} supabase @param {string} ownerId @param {any} rx
 * @returns {Promise<{ offen: number, verfallen: string }>}  verfallen: Satz, wenn die Kasse weitere Termine nicht zahlt (Ergotherapie)
 */
async function offeneEinheiten(supabase, ownerId, rx) {
  const melder = mitFehlerMelder(supabase);
  let offen = 0, verfallen = '';
  if (rx.therapie_bereich === 'podo') {
    const [{ vergeben }, behandlungen] = await Promise.all([
      ladePodoTermine(melder.client, { ownerId, vordId: rx.id, leadId: undefined }),
      ladeVerordnungsBehandlungen(melder.client, { ownerId, vordId: rx.id }),
    ]);
    offen = podoBelegung(rx.anzahl_einheiten, vergeben, behandlungen, alsBerlinDatum).offen || 0;
  } else {
    // Fehlende Sitzungszeilen zuerst anlegen, sonst plant die Serie zu wenige (module/sitzung-abgleich.js).
    const { fehler } = await gleicheSitzungenAb({ supabase, prescriptionId: rx.id, anzahlEinheiten: rx.anzahl_einheiten, status: rx.status, doppelbehandlung: rx.doppelbehandlung, items: rx.heilmittel_items, rx });
    if (fehler) throw new Error(fehler);
    const { data, error } = await supabase.from('prescription_sessions').select('id, session_number, heilmittel_index, status, booking_id, done_at, bookings(status)').eq('prescription_id', rx.id);
    if (error) throw error;
    verfallen = verfallenText(rx, data);
    offen = planbareSitzungen(rx, aktiveSitzungszeilen(data || [])).filter((/** @type {any} */ s) => !s.booking_id && !['done', 'completed'].includes(s.status)).length;
  }
  if (melder.fehler()) throw new Error('Termine nicht geladen');
  return { offen, verfallen };
}

/**
 * @param {object} o
 * @param {any} o.supabase
 * @param {string} o.ownerId
 * @param {{ id: string, vorname: string, nachname: string }} o.v  Zeile der Liste
 * @param {(preset: any) => Promise<any>} o.starteSerienplanung
 * @param {(text: string, art?: string) => void} o.toast
 * @returns {Promise<boolean>} true, wenn die Planung geöffnet wurde; sonst ist die Liste veraltet
 */
export async function planeOffeneTermine({ supabase, ownerId, v, starteSerienplanung, toast }) {
  try {
    const { data: rx, error } = await supabase.from('prescriptions').select(FELDER).eq('owner_id', ownerId).eq('id', v.id).maybeSingle();
    if (error) throw error;
    const zu = rx ? rxGeschlossen(rx) : 'gelöscht';
    if (zu) { toast(`Keine Termine buchbar: Die Verordnung ist ${zu}.`, 'info'); return false; }
    if (rx.status === 'parsed') { toast('Die Verordnung ist noch ein Entwurf. Bitte zuerst prüfen und speichern.', 'info'); return false; }
    const { offen, verfallen } = await offeneEinheiten(supabase, ownerId, rx);
    if (verfallen) { toast(verfallen, 'warning'); return false; }
    if (!offen) { toast('Alle Einheiten haben schon einen Termin.', 'info'); return false; }
    await verteileOffeneSitzungen({
      rx, offen, patientId: rx.patient_id, starteSerienplanung, toast, schliessePanel: undefined,
      booking: { customer_name: [v.vorname, v.nachname].filter(Boolean).join(' '), hausbesuch: !!rx.hausbesuch },
    });
    return true;
  } catch (e) {
    console.error('[verordnung-serie]', e);
    toast(e instanceof Error && e.message === MENGE_VERALTET_TEXT ? MENGE_VERALTET_TEXT : 'Offene Einheiten konnten nicht geladen werden. Bitte erneut versuchen.', 'error');
    return false;
  }
}

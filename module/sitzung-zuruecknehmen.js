// @ts-check
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { emit } from './signal.js?v=20260813';
import { pruefeBehandlungsbeginn } from './heilmittel-fristen.js?v=20261230uf1';
import { alsBerlinDatum } from './berlin-datum.js';

/**
 * sitzung-zuruecknehmen.js — „Abschluss zurücknehmen" (Ops #419, B-18).
 *
 * Gegenstück zu „Sitzung abschließen". Rechte, Sperren und Schreiben liegen in der
 * Datenbankfunktion `sitzung_zuruecknehmen` (0182); hier stehen nur Sichtbarkeit und Rückfrage.
 * Die Podologie hat ihren eigenen Rückweg (module/podo-storno.js).
 */

/**
 * Wer sieht den Menüpunkt? Therapeut: eigener Termin, heute. Inhaber: immer. Die Datenbank prüft erneut.
 * Ohne verknüpfte Verordnungseinheit (Selbstzahler) gibt es nichts zurückzunehmen; fehlt der Join, entscheidet die Datenbank.
 * @param {{status?: string|null, start_time?: string, user_id?: string, is_group?: boolean|null, group_parent_id?: string|null, prescription_sessions?: Array<any>|null}|null|undefined} termin
 * @param {{userId?: string|null, isOwner?: boolean, podologie?: boolean, heute?: string}} opts
 */
export function ruecknahmeSichtbar(termin, { userId, isOwner = false, podologie = false, heute = alsBerlinDatum(new Date()) } = {}) {
  if (!termin || podologie || termin.status !== 'completed') return false;
  const istGruppenKopf = Boolean(termin.is_group && !termin.group_parent_id);
  if (!istGruppenKopf && Array.isArray(termin.prescription_sessions) && !termin.prescription_sessions.length) return false;
  if (isOwner) return true;
  return Boolean(userId) && termin.user_id === userId && Boolean(termin.start_time)
    && alsBerlinDatum(termin.start_time) === heute;
}

/**
 * Menüpunkt einblenden; an einem erledigten Termin tritt er an die Stelle von „Absagen", das dort nichts bewirkt.
 * @param {any} termin
 * @param {{userId?: string|null, isOwner?: boolean, podologie?: boolean}} opts
 */
export function zeigeRuecknahme(termin, opts) {
  const zurueck = document.getElementById('bkActionZurueckBtn');
  const absagen = document.getElementById('bkActionDeleteBtn');
  if (zurueck) zurueck.hidden = !ruecknahmeSichtbar(termin, opts);
  if (absagen) absagen.hidden = termin?.status === 'completed' && !opts.podologie;
}

/**
 * Was die Praxis vor der Rücknahme wissen muss.
 * @param {{kassiert_eur?: number, notiz_bleibt?: boolean, doku_bleibt?: boolean, rechnung_entwurf?: boolean, verordnungen?: Array<any>}} a  Antwort von `nurPruefen`
 * @param {{datum: string, formatEur: (n: number) => string}} deps
 */
export function rueckfrage(a, { datum, formatEur }) {
  const teile = [`${fb('Die Sitzung vom ')}${datum} ist danach wieder offen. Die Einheit zählt nicht mehr als erbracht.`];
  if (Number(a.kassiert_eur) > 0) teile.push(`Zuzahlung: ${formatEur(Number(a.kassiert_eur))} sind kassiert und bleiben gebucht.`);
  if (a.notiz_bleibt) teile.push(fb('Die Sitzungsnotiz bleibt erhalten und bekommt einen Vermerk mit Datum und Uhrzeit.'));
  if (a.doku_bleibt) teile.push('Die Dokumentation zu diesem Termin bleibt in der Patientenakte stehen.');
  if (a.rechnung_entwurf) teile.push(fb('Zu dieser Verordnung gibt es einen offenen Rechnungsentwurf. Bitte die Sitzung dort entfernen.'));
  let warnung = false;
  for (const v of a.verordnungen || []) {
    if (!v.erste_sitzung) continue;
    const frist = pruefeBehandlungsbeginn({ ersterTermin: v.naechster_beginn, ausstellungsdatum: v.ausstellungsdatum, istDringend: v.is_dringend });
    if (frist.ok) continue;
    warnung = true;
    teile.push(`Achtung, das war die erste Behandlung. Wird sie nicht erneut abgeschlossen, gilt: ${frist.meldung}`);
  }
  return { text: teile.join('\n\n'), warnung };
}

let laeuft = false;

/**
 * Ablauf: prüfen → Rückfrage (heute) oder Pflichtgrund (später) → zurücknehmen.
 * @param {any} ctx  { apiBase, supabase, showToast, showConfirmModal, showInputModal, formatEur, schliessePanel }
 * @param {any} termin
 * @returns {Promise<boolean>}
 */
export async function nimmAbschlussZurueck(ctx, termin) {
  if (!termin || laeuft) return false;
  laeuft = true;
  try {
    const istGruppenKopf = Boolean(termin.is_group && !termin.group_parent_id);
    const pfad = istGruppenKopf ? 'gruppe-zuruecknehmen' : 'sitzung-zuruecknehmen';
    const ruf = async (/** @type {object} */ zusatz) => {
      const { data: { session } } = await ctx.supabase.auth.getSession();
      if (!session?.access_token) throw new Error('Bitte erneut anmelden.');
      const res = await fetch(`${ctx.apiBase}/booking/${encodeURIComponent(termin.id)}/${pfad}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ startzeit: termin.start_time, ...zusatz }),
      }).catch(() => null);
      const antwort = await res?.json().catch(() => null);
      if (istGruppenKopf && (res?.status === 404 || antwort?.code === 'UPDATE_NOETIG')) {
        throw new Error('Für die Gruppenrücknahme ist zuerst das Praxis-Update nötig.');
      }
      if (!res?.ok || !antwort) throw new Error(antwort?.error || 'Die Rücknahme konnte nicht bestätigt werden. Bitte den Termin neu öffnen und prüfen.');
      return antwort;
    };

    const angaben = await ruf({ nurPruefen: true });
    // Einträge der Zeitleiste (0190). Scheitert die Abfrage, fehlt nur der Hinweis.
    try {
      const { data } = await ctx.supabase.from('behandlungsnotizen').select('id').eq('booking_id', termin.id).eq('ist_aktuell', true).is('storniert_am', null).limit(1);
      angaben.doku_bleibt = !!data?.length;
    } catch { /* ohne Hinweis weiter */ }
    const datum = new Date(termin.start_time).toLocaleDateString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric' });
    const { text, warnung } = rueckfrage(angaben, { datum, formatEur: ctx.formatEur });
    const dialog = { title: 'Abschluss zurücknehmen', confirmText: 'Zurücknehmen', variant: warnung ? 'danger' : 'primary' };
    let grund = null;
    if (angaben.selber_tag) {
      if (await ctx.showConfirmModal({ ...dialog, message: text }) !== true) return false;
    } else {
      grund = '';
      while (grund.length < 3) {
        const eingabe = await ctx.showInputModal({ ...dialog, message: `${text}\n\nBitte den Grund angeben. Er wird mit Namen und Uhrzeit gespeichert.`, placeholder: 'z. B. falscher Termin abgeschlossen' });
        if (eingabe == null || eingabe === false) return false;
        grund = String(eingabe).trim();
        if (grund.length < 3) ctx.showToast('Bitte einen Grund mit mindestens 3 Zeichen angeben.', 'warning');
      }
    }

    await ruf({ grund });
    termin.status = 'confirmed';
    if (termin.fahrt_status === 'fahrt_return_pending') termin.fahrt_status = 'fahrt_arrived';
    ctx.schliessePanel?.();
    ctx.showToast('Abschluss zurückgenommen. Der Termin ist wieder offen.', 'success');
    emit('bookings:changed', { id: termin.id });
    emit('verordnungen:changed', { quelle: 'abschluss-zurueck' });
    return true;
  } catch (error) {
    ctx.showToast(error instanceof Error ? error.message : 'Die Rücknahme konnte nicht bestätigt werden.', 'error');
    return false;
  } finally {
    laeuft = false;
  }
}

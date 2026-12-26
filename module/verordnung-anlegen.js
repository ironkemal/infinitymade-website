/**
 * verordnung-anlegen.js — „wie soll die Verordnung ins Programm kommen?"
 *
 * Warum es das gibt
 * ─────────────────
 * Es gibt drei Wege, eine Verordnung zu erfassen: fotografieren, eine Datei
 * hochladen, oder von Hand eintippen. Zwei davon standen im Scan-Fenster, der
 * dritte hing an einer ganz anderen Stelle — und im Seitenbereich des Termins
 * gab es ueberhaupt keinen Weg: stand dort schon eine Verordnung, fehlte der
 * Knopf zum Anlegen komplett (`rendereVeroKarten` zeichnete ihn nur im leeren
 * Fall, und der Seitenbereich reichte `onAnlegen` gar nicht erst durch).
 *
 * Kemal, 06.09.2026: der „+" gehoert dorthin, ob eine Verordnung da ist oder
 * nicht — und dahinter dieselben drei Wege, die am Ende ohnehin in derselben
 * Maske landen.
 *
 * Diese Datei haelt nur die WAHL. Was die drei Wege dann tun, bleibt beim
 * Aufrufer: fotografieren und hochladen fuehren in den OCR-Pfad
 * (`dashboard.js`), von Hand fuehrt in die Muster-13-Maske. Der Patient wird
 * dabei durchgereicht, damit „von Hand" nicht wieder bei der leeren
 * Patientensuche anfaengt — er steht ja schon fest, wenn man aus dem Termin
 * kommt.
 */

import { bindePodoSerieVonRezept } from './podo-einheiten.js?v=20261225sa4';

/** Patient, fuer den die Wahl geoeffnet wurde — `null` heisst „noch offen". */
let _leadId = null;
/** Termin, aus dem heraus angelegt wird (Seitenbereich) — sonst `null`. */
let _terminId = null;

const g = (id) => document.getElementById(id);

/** Am Handy statt der Wahl gleich die Kamera; meldet `true`, wenn sie übernimmt (module/rezept-barcode-dialog.js). */
let _kameraWeg = /** @type {(() => boolean) | null} */ (null);
export function setzeKameraWeg(/** @type {() => boolean} */ fn) { _kameraWeg = fn; }

/**
 * Die Wahl oeffnen.
 *
 * @param {?string} leadId  Patient aus dem Zusammenhang (Termin, Akte) oder
 *                          `null`, wenn ohne Bezug angelegt wird.
 * @param {?string} [terminId]  Termin, aus dessen Seitenbereich angelegt wird —
 *                          die neue Verordnung wird ihm danach zugeordnet.
 */
export function oeffneAnlegenWahl(leadId = null, terminId = null) {
  _leadId = leadId || null;
  _terminId = terminId || null;
  if (_kameraWeg?.()) return;
  const fehler = g('rxScanError');
  if (fehler) fehler.style.display = 'none';
  const wahl = g('rxScanChooser');
  if (wahl) wahl.style.display = '';
  const kamera = g('rxScanCamera');
  if (kamera) kamera.style.display = 'none';
  const arbeit = g('rxScanProcessing');
  if (arbeit) arbeit.style.display = 'none';
  const modal = g('rezeptScanModal');
  if (modal) modal.hidden = false;
}

/** Die Wahl schliessen. Der gemerkte Patient bleibt — der naechste Weg braucht ihn. */
export function schliesseAnlegenWahl() {
  const modal = g('rezeptScanModal');
  if (modal) modal.hidden = true;
}

/** Der Patient, fuer den die Wahl zuletzt geoeffnet wurde. */
export function anlegenFuerLead() { return _leadId; }

/**
 * Den dritten Weg verdrahten: „von Hand eintippen".
 *
 * @param {(leadId:?string)=>void} oeffneMaske  meist `openRezeptModal(null, id)`
 */
export function verdrahteAnlegenWahl(oeffneMaske) {
  g('rxScanManuellBtn')?.addEventListener('click', () => {
    schliesseAnlegenWahl();
    oeffneMaske(_leadId);
  });
}

/**
 * Nach dem Anlegen: kam die Wahl aus einem Termin, wird die neue Verordnung
 * diesem Termin und den folgenden, noch unzugeordneten Terminen desselben
 * Patienten zugeordnet — gedeckelt auf die verordnete Menge
 * (`bindePodoSerieVonRezept`). Vorher landete man nach dem Speichern in
 * „Neuer Termin" + KI-Vorschlag, und jeder Serientermin musste einzeln über
 * „Ändern" verknüpft werden (canli-test 20.10.2026).
 *
 * Nur Podologie (Zuordnung über `bookings.verordnung_id`); Physio/Ergo/Logo
 * führen ein Sitzungsbuch und gehen ihren eigenen Weg — dann `{ podo:false }`.
 *
 * @returns {Promise<null|{podo:boolean, gebunden?:number, meldung?:string, warnung?:boolean}>}
 *          `null` = nicht aus einem Termin heraus angelegt.
 */
export async function bindeAnTerminNachAnlage(sb, { ownerId, rxId, patientId, emit } = {}) {
  const terminId = _terminId;
  _terminId = null;
  if (!terminId || !sb || !rxId) return null;
  const { data: quelle } = await sb.from('bookings').select('id,start_time,lead_id').eq('id', terminId).maybeSingle();
  if (!quelle) return null;
  const { data: folgende } = await sb.from('bookings')
    .select('id,start_time')
    .eq('lead_id', patientId || quelle.lead_id).eq('status', 'confirmed').is('verordnung_id', null)
    .gte('start_time', quelle.start_time).order('start_time', { ascending: true });
  const ids = [quelle.id, ...(folgende || []).map(b => b.id).filter(id => id !== quelle.id)];
  const created = ids.map(id => ({ id, start_time: id === quelle.id ? quelle.start_time : (folgende || []).find(b => b.id === id)?.start_time }));
  const erg = await bindePodoSerieVonRezept(sb, { ownerId, prescriptionId: rxId, created, emit });
  if (erg.podo && !erg.meldung && erg.gebunden) {
    erg.meldung = erg.gebunden === 1 ? 'Verordnung dem Termin zugeordnet.' : `Verordnung ${erg.gebunden} Terminen zugeordnet.`;
  }
  return erg;
}

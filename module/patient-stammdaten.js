// @ts-check
/**
 * patient-stammdaten.js — Rufname und „verstorben“ am Patienten (Konsey 3a, 28.12.2026).
 *
 * Warum ein eigenes Modul: Formular, Akte, Liste, Suche und Terminfenster brauchen dieselben Texte, und dashboard.js
 * darf nicht wachsen. Der Rufname steht immer NEBEN dem amtlichen Namen, nie an seiner Stelle, und kommt in kein
 * Dokument (gkv-302). „Verstorben“ warnt und stoppt neue Schreiben auf dem Server (api-backend/lib/verstorben.js);
 * es löscht nichts und sagt keine Termine ab.
 * Erste Verwendung: dashboard.js (Patientenfenster, Terminfenster), patientenkarte.js, patientenliste.js.
 */
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { fuelleEmpfaenger, ladeEinwilligung, empfaengerFehler } from './rechnungsempfaenger.js?v=20261231re1';

export { speichereEmpfaenger } from './rechnungsempfaenger.js?v=20261231re1';

const berlinHeute = () => alsBerlinDatum(new Date()) || '';

export const RUFNAME_MAX = 80;

/** @typedef {{ id?: string, rufname?: string | null, verstorben?: boolean | null, verstorben_am?: string | null, first_name?: string | null, last_name?: string | null }} Person */

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);
const feld = (/** @type {string} */ id) => /** @type {HTMLInputElement | null} */ (document.getElementById(id));

/** Rufname, wenn er etwas Neues sagt (nicht bloß der Vorname noch einmal). @param {Person | null | undefined} p */
export function rufnameVon(p) {
  const r = String(p?.rufname || '').trim();
  return r && r.toLowerCase() !== String(p?.first_name || '').trim().toLowerCase() ? r : '';
}

/** @param {Person | null | undefined} p */
export const istVerstorben = (p) => p?.verstorben === true;

/** @param {Person | null | undefined} p */
export const verstorbenText = (p) => (!istVerstorben(p) ? '' : p?.verstorben_am ? `Verstorben am ${datumDe(p.verstorben_am)}` : 'Verstorben');

/** Kurzer Zusatz hinter dem amtlichen Namen in Auswahllisten. @param {Person} p */
export const namensZusatz = (p) => [rufnameVon(p) && `Rufname ${rufnameVon(p)}`, istVerstorben(p) && 'verstorben'].filter(Boolean).join(' · ');

/** @param {Person} p @param {string} q klein geschrieben */
export function rufnamePasst(p, q) {
  const r = String(p?.rufname || '').trim().toLowerCase();
  return !!r && (r.includes(q) || `${r} ${String(p.last_name || '').toLowerCase()}`.includes(q));
}

/**
 * Formularwerte prüfen. Ohne „verstorben“ wird der Sterbetag geleert, sonst lehnt die Datenbank ab.
 * @param {{ rufname: string, verstorben: boolean, verstorbenAm: string, ungueltig?: boolean, geburtsdatum?: string | null }} e
 * @param {string} [heute]
 * @returns {{ fehler: string | null, werte: { rufname: string | null, verstorben: boolean, verstorben_am: string | null } }}
 */
export function pruefeZusatz(e, heute = berlinHeute()) {
  const rufname = e.rufname.trim().replace(/\s+/g, ' ') || null;
  const am = e.verstorben ? e.verstorbenAm || null : null;
  const fehler = rufname && rufname.length > RUFNAME_MAX ? `Der Rufname darf höchstens ${RUFNAME_MAX} Zeichen haben.`
    : e.verstorben && e.ungueltig ? 'Der Sterbetag ist kein gültiges Datum. Bitte prüfen oder leer lassen.'
      : am && am > heute ? 'Der Sterbetag darf nicht in der Zukunft liegen.'
        : am && e.geburtsdatum && am < e.geburtsdatum ? 'Der Sterbetag liegt vor dem Geburtsdatum.' : null;
  return { fehler, werte: { rufname, verstorben: e.verstorben, verstorben_am: am } };
}

/** Felder im Patientenfenster füllen. „Verstorben“ nur bei vorhandenen Patienten. @param {Person | null} [lead] @param {any} [sb] */
export function fuelleZusatz(lead, sb) {
  fuelleEmpfaenger(lead); if (sb) void ladeEinwilligung(sb, lead?.id);
  const ruf = feld('lead-rufname'), tot = feld('lead-verstorben'), am = feld('lead-verstorben-am'), zeile = document.getElementById('lead-verstorben-row'), datum = document.getElementById('lead-verstorben-am-feld');
  if (!ruf || !tot || !am || !datum) return;
  ruf.value = lead?.rufname || '';
  tot.checked = istVerstorben(lead);
  am.value = lead?.verstorben_am || '';
  am.max = berlinHeute();
  if (zeile) zeile.hidden = !lead?.id;
  datum.hidden = !tot.checked;
  tot.onchange = () => { datum.hidden = !tot.checked; };
}

/** Felder lesen und prüfen. @param {string} geburtsdatum */
export const leseZusatz = (geburtsdatum) => {
  const z = pruefeZusatz({
    rufname: feld('lead-rufname')?.value || '', verstorben: feld('lead-verstorben')?.checked === true,
    verstorbenAm: feld('lead-verstorben-am')?.value || '', ungueltig: feld('lead-verstorben-am')?.validity?.badInput, geburtsdatum,
  });
  return { ...z, fehler: z.fehler || empfaengerFehler(geburtsdatum) };
};

/** Beim Wählen im Termin- oder Wartelistenfenster warnen, nicht sperren. @param {Person} p @param {(text: string, art?: string) => void} melde */
export function warneVerstorben(p, melde) {
  if (istVerstorben(p)) melde(`${verstorbenText(p)}. Bitte prüfen, ob die Auswahl stimmt.`, 'error');
}

/**
 * Hinweis über den Stammdaten der Akte, mit noch eingetragenen künftigen Terminen zum Absagen.
 * @param {HTMLElement} grid @param {Person} lead @param {{ sb?: any, ownerId?: string }} [deps]
 */
export async function zeigeVerstorbenHinweis(grid, lead, { sb, ownerId } = {}) {
  document.getElementById('pdVerstorben')?.remove();
  if (!istVerstorben(lead)) return;
  const box = document.createElement('div');
  box.id = 'pdVerstorben'; box.className = 'pd-verstorben'; box.setAttribute('role', 'note');
  const kopf = `<b>${esc(verstorbenText(lead))}</b><span>Erinnerungen, Warteliste, Mahnungen und Ausfallrechnungen ab dem Sterbetag sind gestoppt. Akte und Abrechnung bleiben.</span>`;
  box.innerHTML = kopf;
  grid.before(box);
  if (!sb || !ownerId || !lead.id) return;
  const { data, error } = await sb.from('bookings').select('id,start_time').eq('owner_id', ownerId).eq('lead_id', lead.id)
    .in('status', ['confirmed', 'pending']).gte('start_time', new Date().toISOString()).order('start_time', { ascending: true }).limit(50);
  if (!box.isConnected) return;
  const zeit = (/** @type {string} */ iso) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  const termine = /** @type {Array<{ start_time: string }>} */ (data || []);
  box.innerHTML = kopf + (error ? '<span>Künftige Termine konnten nicht geprüft werden. Bitte im Kalender nachsehen.</span>'
    : termine.length ? `<span>${termine.length === 1 ? 'Ein künftiger Termin steht' : `${termine.length} künftige Termine stehen`} noch im Kalender, bitte absagen: ${termine.slice(0, 5).map((t) => `${esc(zeit(t.start_time))} Uhr`).join(', ')}${termine.length > 5 ? ' …' : ''}</span>` : '');
}

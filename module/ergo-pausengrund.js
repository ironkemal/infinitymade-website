/**
 * ergo-pausengrund.js — Grund einer Behandlungspause über 14 Tage eintragen und entfernen (E8b).
 *
 * Warum: Nach einer solchen Pause zahlt die Kasse die Termine danach nur, wenn einer der Buchstaben T, K, F oder U auf
 * der Verordnung steht; begründete Pausen zusammen höchstens 70 Tage (Ergo-Vertrag nach § 125, § 7 Abs. 3a). Steht der Grund
 * hier, zählen Kassendatei, Zuzahlung und Planung die Termine wieder. Die Regel selbst steht in ergo-gueltigkeit.js.
 * Zuerst benutzt: verordnung-detail.js, Kasten „Termine“.
 *
 * Es wird nichts vorausgewählt: Ob ein Grund vorliegt und das Therapieziel nicht gefährdet ist, entscheidet nur die Praxis.
 */
import { PAUSE_OHNE_GRUND, PAUSEN_SUMME, tageZwischen } from './ergo-gueltigkeit.js?v=20261229e18';
import { alsBerlinDatum } from './berlin-datum.js';
import { pausenLage } from './sitzung-abgleich.js?v=20261229e18';

/** Buchstaben und Bedeutung wie im Vertrag. */
export const PAUSEN_GRUENDE = /** @type {const} */ ({
  T: 'Therapie: Pause war therapeutisch sinnvoll',
  K: 'Krankheit: Patient oder Praxis',
  F: 'Ferien: Patient oder Praxis',
  U: 'Urlaub: Patient oder Praxis',
});

const datumDe = (/** @type {string} */ tag) => tag.split('-').reverse().join('.');

/** Nach der Abrechnung sperrt die Datenbank jede Änderung (Trigger prescription_unterbrechungen_schutz). @param {any} rx */
const istFest = (rx) => !!(rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || rx.status === 'billed');

/**
 * Eine Schiene nach dem letzten Termin zählt hier wie ein Termin: Liegt ihre Abgabe über 14 Tage später, braucht auch
 * diese Pause einen Grund (api-backend/billing/codes/ergo-schienen-zeilen.js). @param {any} rx
 */
function mitSchienentag(rx) {
  const sitzungen = rx.prescription_sessions || [];
  const letzter = sitzungen.filter((/** @type {any} */ s) => s.status === 'done' && s.done_at).map((/** @type {any} */ s) => alsBerlinDatum(s.done_at)).sort().at(-1);
  const tag = (Array.isArray(rx.schienen) ? rx.schienen : []).map((/** @type {any} */ sc) => String(sc?.abgegeben_am || '').slice(0, 10)).sort().at(-1);
  if (!letzter || !tag || tag <= letzter) return rx;
  return { ...rx, prescription_sessions: [...sitzungen, { id: 'schiene', status: 'done', done_at: `${tag}T12:00:00Z` }] };
}

/**
 * Pausen der Verordnung samt Eingabe, leer ohne lange Pause.
 * @param {any} rx  ganze Zeile aus `prescriptions` mit prescription_sessions und unterbrechungen
 * @param {(s: string) => string} esc
 */
export function pausengrundHtml(rx, esc) {
  const lage = pausenLage(mitSchienentag(rx));
  if (!lage) return '';
  const fest = istFest(rx);
  /** @type {{ von: string, bis: string, grund: string }[]} */
  const eintraege = rx.unterbrechungen || [];
  // Wurde ein Termin danach geändert, passt der Eintrag nicht mehr. Er bleibt sichtbar, sonst wäre er still wirkungslos.
  const verwaist = eintraege.filter((u) => !lage.pausen.some((/** @type {{ von: string, bis: string, tage: number, grund: string | null }} */ p) => p.von === u.von && p.bis === u.bis));
  if (!lage.pausen.length && !verwaist.length) return '';
  const weg = (/** @type {string} */ von, /** @type {string} */ was) => (fest ? '' : `<button type="button" class="btn-ghost btn-sm" data-pause-weg="${esc(von)}" aria-label="Grund entfernen, ${esc(was)}">Entfernen</button>`);
  const spanne = (/** @type {{ von: string, bis: string }} */ p) => `${datumDe(p.von)} bis ${datumDe(p.bis)}`;
  const zeilen = lage.pausen.map((/** @type {{ von: string, bis: string, tage: number, grund: string | null }} */ p) => {
    const kopf = `<div style="font-weight:600;">${esc(spanne(p))}: ${p.tage} Tage</div>`;
    if (p.grund) return `<div data-pause="${esc(p.von)}" style="margin-top:8px;">${kopf}<div>${esc(p.grund)} · ${esc(PAUSEN_GRUENDE[/** @type {keyof typeof PAUSEN_GRUENDE} */ (p.grund)] || '')}</div>${weg(p.von, spanne(p))}</div>`;
    if (fest) return `<div data-pause="${esc(p.von)}" style="margin-top:8px;">${kopf}<div>Kein Grund eingetragen. Nach der Abrechnung ist das nicht mehr änderbar.</div></div>`;
    const id = `pausengrund-${esc(p.von)}`;
    return `<div data-pause="${esc(p.von)}" style="margin-top:8px;">${kopf}
      <label for="${id}" style="display:block;margin:4px 0 2px;">Grund auf der Verordnung</label>
      <select id="${id}" class="form-select" data-pause-grund style="width:100%;">
        <option value="">Bitte wählen</option>
        ${Object.entries(PAUSEN_GRUENDE).map(([k, t]) => `<option value="${k}">${k} · ${esc(t)}</option>`).join('')}
      </select>
      <button type="button" class="btn-primary btn-sm" data-pause-eintragen data-von="${esc(p.von)}" data-bis="${esc(p.bis)}" style="margin-top:6px;">Grund eintragen</button>
    </div>`;
  }).join('');
  const alt = verwaist.map((u) => `<div data-pause="${esc(u.von)}" style="margin-top:8px;"><div style="font-weight:600;">${esc(spanne(u))}: ${esc(u.grund)}</div>
      <div>Zählt nicht mehr: Die Termine haben sich geändert.</div>${weg(u.von, spanne(u))}</div>`).join('');
  return `<section data-pausengrund style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px;font-size:12px;color:var(--text-main);">
    <div style="font-size:13px;font-weight:700;">Pausen über ${PAUSE_OHNE_GRUND} Tage</div>
    ${zeilen}${alt}
    ${lage.summe ? `<div data-pausen-summe style="margin-top:8px;">Begründet: ${lage.summe} von höchstens ${PAUSEN_SUMME} Tagen</div>` : ''}
    <div style="margin-top:8px;">Der Buchstabe muss auch auf der Verordnung stehen.</div>
  </section>`;
}

/** Antwort der Datenbank in Klartext. @param {any} error */
function fehlerText(error) {
  if (error?.message === 'ABGERECHNET') return 'Die Verordnung ist schon abgerechnet. Der Grund lässt sich nicht mehr ändern.';
  if (error?.code === '23505') return 'Für diese Pause steht schon ein Grund. Bitte die Seite neu laden.';
  if (['42P01', 'PGRST205'].includes(error?.code)) return 'Zuerst braucht Praxura ein Update. Danach lässt sich der Grund eintragen.';
  return 'Der Grund konnte nicht gespeichert werden. Bitte noch einmal versuchen.';
}

/**
 * Einen Grund speichern. `von` und `bis` sind die beiden Termine um die Pause.
 * @param {any} supabase @param {{ prescriptionId: string, von: string, bis: string, grund: string }} p
 * @returns {Promise<{ ok: boolean, fehler?: string }>}
 */
export async function pausengrundEintragen(supabase, { prescriptionId, von, bis, grund }) {
  if (!Object.hasOwn(PAUSEN_GRUENDE, grund)) return { ok: false, fehler: 'Bitte zuerst einen Grund wählen.' };
  if (tageZwischen(von, bis) <= PAUSE_OHNE_GRUND) return { ok: false, fehler: `Bis ${PAUSE_OHNE_GRUND} Tage braucht es keinen Grund.` };
  // Ein alter Eintrag mit demselben Beginn, aber anderem Ende zählt nicht mehr und belegt nur den Platz.
  const { error: altFehler } = await supabase.from('prescription_unterbrechungen').delete().eq('prescription_id', prescriptionId).eq('von', von).neq('bis', bis);
  if (altFehler) { console.error('[pausengrund]', altFehler); return { ok: false, fehler: fehlerText(altFehler) }; }
  const { error } = await supabase.from('prescription_unterbrechungen').insert({ prescription_id: prescriptionId, von, bis, grund });
  if (error) { console.error('[pausengrund]', error); return { ok: false, fehler: fehlerText(error) }; }
  return { ok: true };
}

/** @param {any} supabase @param {{ prescriptionId: string, von: string }} p @returns {Promise<{ ok: boolean, fehler?: string }>} */
export async function pausengrundEntfernen(supabase, { prescriptionId, von }) {
  const { data, error } = await supabase.from('prescription_unterbrechungen').delete().eq('prescription_id', prescriptionId).eq('von', von).select('id');
  if (error) { console.error('[pausengrund]', error); return { ok: false, fehler: fehlerText(error) }; }
  return data?.length ? { ok: true } : { ok: false, fehler: 'Der Eintrag wurde nicht gefunden. Bitte die Seite neu laden.' };
}

/**
 * Knöpfe verdrahten. `lauf` sperrt den Knopf, zeigt den Fehler und lädt danach neu (verordnung-detail.js).
 * @param {HTMLElement} wurzel
 * @param {{ supabase: any, vord: any, lauf: (knopf: HTMLButtonElement, arbeit: () => Promise<{ ok: boolean, fehler?: string }>) => Promise<void> }} p
 */
export function verdrahtePausengrund(wurzel, { supabase, vord, lauf }) {
  for (const knopf of /** @type {NodeListOf<HTMLButtonElement>} */ (wurzel.querySelectorAll('[data-pause-eintragen]'))) {
    knopf.addEventListener('click', () => lauf(knopf, () => pausengrundEintragen(supabase, { prescriptionId: vord.id, von: knopf.dataset.von || '', bis: knopf.dataset.bis || '',
      grund: /** @type {HTMLSelectElement | null} */ (knopf.closest('[data-pause]')?.querySelector('[data-pause-grund]'))?.value || '' })));
  }
  for (const knopf of /** @type {NodeListOf<HTMLButtonElement>} */ (wurzel.querySelectorAll('[data-pause-weg]'))) {
    knopf.addEventListener('click', () => lauf(knopf, () => pausengrundEntfernen(supabase, { prescriptionId: vord.id, von: knopf.dataset.pauseWeg || '' })));
  }
}

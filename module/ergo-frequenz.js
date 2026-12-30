/**
 * ergo-frequenz.js — mit der Arztpraxis vereinbarte Änderung der Frequenz eintragen und entfernen (E18c).
 *
 * Warum: Von der verordneten Frequenz darf die Praxis nur im Einvernehmen abweichen, mit Vermerk auf der Vorderseite der
 * Verordnung (Ergo-Vertrag § 125, Anlage 3 Buchst. i). Zur Kasse geht dann die geänderte Frequenz. Die Regeln prüft der
 * Server (api-backend/lib/frequenz-aenderung.js), hier wird nichts vorgeschlagen.
 * Zuerst benutzt: verordnung-detail.js, Kasten „Termine“.
 */
import { istErgoVerordnung } from './sitzung-abgleich.js?v=20261230of5';
import { istKassenVerordnung } from './ergo-gueltigkeit.js?v=20261230of5';
import { istVeraendert, sendeAnServer } from './verordnung-maske.js?v=20261230of5';

const datumDe = (/** @type {string} */ tag) => tag.split('-').reverse().join('.');
const heuteIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/** @param {any} rx  ganze Zeile aus `prescriptions` @param {(s: string) => string} esc */
export function frequenzAenderungHtml(rx, esc) {
  if (!istErgoVerordnung(rx) || !istKassenVerordnung(rx) || rx.is_blanko) return '';
  const fest = !!(rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || rx.status === 'billed');
  const kasten = (/** @type {string} */ inhalt) => `<section data-frequenz-aenderung style="border-top:1px solid var(--border);margin-top:8px;padding-top:8px;font-size:12px;color:var(--text-main);">${inhalt}</section>`;
  if (rx.frequenz_geaendert) {
    return kasten(`<div style="font-size:13px;font-weight:700;">Frequenz geändert</div>
      <div data-frequenz-stand style="margin-top:4px;">${esc(rx.frequenz_geaendert)}, mit der Arztpraxis vereinbart am ${esc(datumDe(rx.frequenz_geaendert_am || ''))}. Verordnet: ${esc(rx.frequenz || 'keine Angabe')}.</div>
      <div style="margin-top:4px;">Die Änderung muss auch auf der Vorderseite der Verordnung stehen, mit Datum und Unterschrift.</div>
      ${fest ? '' : '<button type="button" class="btn-ghost btn-sm" data-frequenz-weg style="margin-top:6px;">Änderung entfernen</button>'}`);
  }
  if (fest) return '';
  const feld = 'width:100%;min-height:44px;box-sizing:border-box;';
  return kasten(`<details><summary style="font-size:13px;font-weight:700;cursor:pointer;">Frequenz mit der Arztpraxis geändert?</summary>
    <label style="display:block;margin-top:8px;">Neue Frequenz<input type="text" class="form-input" data-frequenz-neu maxlength="100" autocomplete="off" style="${feld}"></label>
    <label style="display:block;margin-top:8px;">Vereinbart am<input type="date" class="form-input" data-frequenz-am min="${esc(rx.ausstellungsdatum || '')}" max="${esc(heuteIso())}" style="${feld}"></label>
    <div style="margin-top:8px;">Die Gesamtzahl der Einheiten bleibt gleich.</div>
    <button type="button" class="btn-primary btn-sm" data-frequenz-speichern style="margin-top:6px;">Änderung eintragen</button>
  </details>`);
}

/**
 * Knöpfe verdrahten. `lauf` sperrt den Knopf, zeigt den Fehler und lädt danach neu (verordnung-detail.js).
 * @param {HTMLElement} wurzel
 * @param {{ supabase: any, vord: any, lauf: (knopf: HTMLButtonElement, arbeit: () => Promise<{ ok: boolean, fehler?: string }>) => Promise<void> }} p
 */
export function verdrahteFrequenzAenderung(wurzel, { supabase, vord, lauf }) {
  const sende = async (/** @type {string | null} */ frequenz, /** @type {string | null} */ am) => {
    // Das Neuladen danach überschriebe, was in der Maske noch nicht gespeichert ist.
    if (istVeraendert()) return { ok: false, fehler: 'Bitte zuerst die Änderungen an der Verordnung speichern.' };
    try {
      await sendeAnServer(supabase, { methode: 'POST', pfad: `/rezept/${vord.id}/frequenz-aenderung`, rumpf: { frequenz, am, expected_updated_at: vord.updated_at || null } });
      return { ok: true };
    } catch (e) {
      return { ok: false, fehler: e instanceof Error ? e.message : 'Die Frequenz konnte nicht gespeichert werden.' };
    }
  };
  const wert = (/** @type {string} */ s) => /** @type {HTMLInputElement | null} */ (wurzel.querySelector(s))?.value.trim() || '';
  const speichern = /** @type {HTMLButtonElement | null} */ (wurzel.querySelector('[data-frequenz-speichern]'));
  speichern?.addEventListener('click', () => lauf(speichern, async () => {
    const frequenz = wert('[data-frequenz-neu]'), am = wert('[data-frequenz-am]');
    return frequenz && am ? sende(frequenz, am) : { ok: false, fehler: 'Bitte die neue Frequenz und das Datum der Absprache eintragen.' };
  }));
  const weg = /** @type {HTMLButtonElement | null} */ (wurzel.querySelector('[data-frequenz-weg]'));
  weg?.addEventListener('click', () => lauf(weg, () => sende(null, null)));
}

/**
 * „+ Hinzufügen“ in der Patientenakte: EIN Knopf, ein Menü, der Patient ist schon gewählt (Kemal, 25.12.2026).
 * Ersetzt die verstreuten Knöpfe „+ Termin“, „+ Verordnung“, „+ Neue Verordnung“, „Anamnese bearbeiten“,
 * „Notiz schreiben“ und „Fußbefund erfassen“. Gilt in beiden Designs.
 * Löst nur vorhandene Öffner aus: keine eigenen Abfragen, keine Schreibwege.
 * Auflagen guvenlik (14.11.2026, gelten weiter):
 *  1. Rechte kommen aus derselben Zuordnung wie der Panelwechsel: darfPanel(panelId) bildet switchPanel ab.
 *     Anamnese → anamnese, Fußbefund → fussstatus (Recht anamnese, nicht abrechnung), Notiz → notizen.
 *  2. Geprüft wird beim Öffnen des Menüs UND beim Klick (Kontext-Schnappschuss): nach Patienten-, Rollen- oder
 *     Rechtewechsel öffnet ein alter Eintrag nichts.
 *  3. „Notiz“ nur für Inhaber (Datenbank-Policy erlaubt Angestellten keine Notizen).
 *  4. Keine neuen Abfragen/Schreibwege.
 */
import { kopfMenue } from './kopf-menue.js?v=20261110p01shell3';

/**
 * @typedef {'termin' | 'verordnung' | 'doku' | 'fussbefund' | 'anamnese' | 'notizen' | 'dokument' | 'ueberweisung' | 'einwilligung' | 'rechnung' | 'mail'} AkteAktionsart
 * @typedef {object} AkteAktionskontext
 * @property {string | null | undefined} role
 * @property {string | null | undefined} uid
 * @property {string | null | undefined} ownerId
 * @property {string | null | undefined} leadId
 * @property {string | null} businessId
 * @property {boolean} sharing
 * @property {string} sector
 * @typedef {object} AkteAktion
 * @property {AkteAktionsart} art
 * @property {string} text
 * @property {string} gruppe
 * @property {string} [ziel]      Panel, dessen Recht nötig ist (wie switchPanel)
 * @property {string[]} [reiter]  mindestens einer dieser Akte-Reiter muss sichtbar sein
 * @property {boolean} [nurOwner]
 * @property {boolean} [podo]     true: nur Podologie, false: nur die anderen Fachbereiche
 * @typedef {object} AkteDeps
 * @property {() => AkteAktionskontext} kontext
 * @property {(panelId: string) => boolean} darfPanel
 * @property {(reiter: string) => boolean} [reiterSichtbar]
 * @property {(art: AkteAktionsart, leadId: AkteAktionskontext['leadId']) => unknown} oeffnen
 * @property {() => void} [fehler]
 */

/** Reihenfolge = Häufigkeit am Empfang. @type {readonly AkteAktion[]} */
export const AKTE_AKTIONEN = Object.freeze([
  { art: 'termin', text: 'Termin', gruppe: '', ziel: 'calendar' },
  { art: 'verordnung', text: 'Verordnung', gruppe: '', ziel: 'verordnungen', reiter: ['rezepte'] },
  { art: 'doku', text: 'Behandlung dokumentieren', gruppe: 'Dokumentieren', reiter: ['notes'], podo: false },
  { art: 'fussbefund', text: 'Fußbefund', gruppe: 'Dokumentieren', ziel: 'fussstatus', podo: true },
  { art: 'anamnese', text: 'Anamnese', gruppe: 'Dokumentieren', ziel: 'anamnese' },
  { art: 'notizen', text: 'Notiz', gruppe: 'Dokumentieren', ziel: 'notizen', nurOwner: true, podo: true },
  { art: 'dokument', text: 'Dokument hochladen', gruppe: 'Unterlagen', reiter: ['dokumente'] },
  { art: 'ueberweisung', text: 'Überweisung fotografieren', gruppe: 'Unterlagen', reiter: ['ueberweisung', 'dokumente'] },
  { art: 'einwilligung', text: 'Einwilligung einholen', gruppe: 'Unterlagen', reiter: ['einwilligung', 'dokumente'] },
  { art: 'rechnung', text: 'Rechnung schreiben', gruppe: 'Geld', ziel: 'rechnungen' },
  { art: 'mail', text: 'E-Mail schreiben', gruppe: 'Kontakt', ziel: 'b2c' },
]);

/** @param {AkteAktionskontext | null | undefined} k */
function kontextSchluessel(k) {
  if (!k || !/** @type {readonly unknown[]} */ (['owner', 'employee']).includes(k.role) || !k.uid || !k.ownerId || !k.leadId) return null;
  return JSON.stringify([k.role, k.uid, k.ownerId, k.leadId, k.businessId, k.sharing, k.sector]);
}

/** @param {AkteDeps} deps */
function lies(deps) {
  try { const k = deps.kontext(); return { k, schluessel: kontextSchluessel(k) }; } catch { return { k: null, schluessel: null }; }
}

/** @param {AkteAktion} a @param {AkteAktionskontext} k @param {AkteDeps} deps */
function erlaubt(a, k, deps) {
  if (a.nurOwner && k.role !== 'owner') return false;
  if (a.podo !== undefined && a.podo !== (k.sector === 'podologie')) return false;
  try {
    if (a.reiter && !a.reiter.some((r) => deps.reiterSichtbar?.(r) === true)) return false;
    return !a.ziel || deps.darfPanel(a.ziel) === true;
  } catch { return false; }
}

/**
 * Reine Hilfe (testbar): Einträge, die diese Person bei diesem Patienten sieht.
 * @param {AkteDeps} deps
 * @returns {AkteAktion[]}
 */
export function akteEintraege(deps) {
  const { k, schluessel } = lies(deps);
  return k && schluessel ? AKTE_AKTIONEN.filter((a) => erlaubt(a, k, deps)) : [];
}

let laeuft = false;
/**
 * Klick auf einen Eintrag. `gesehen` = Schlüssel beim Öffnen des Menüs; weicht er ab, passiert nichts.
 * @param {AkteAktion} a @param {string | null} gesehen @param {AkteDeps} deps
 */
export async function fuehreAkteAktionAus(a, gesehen, deps) {
  const { k, schluessel } = lies(deps);
  if (laeuft || !k || !schluessel || schluessel !== gesehen || !erlaubt(a, k, deps)) return;
  laeuft = true;
  try { await deps.oeffnen(a.art, k.leadId); }
  catch { deps.fehler?.(); }
  finally { laeuft = false; }
}

/**
 * Weg zu einer Aktion der GEÖFFNETEN Akte für Stellen außerhalb des Menüs (leerer Anamnese-Reiter, Warnmarken).
 * Gleiche Rechte und gleicher Kontext-Schnappschuss wie im Menü.
 * @param {AkteAktionsart} art @param {string} leadId  Patient, für den die Stelle gezeichnet wird
 * @returns {null | (() => Promise<void>)}  null: kein Recht, keine Akte oder inzwischen ein anderer Patient
 */
export function akteZugriff(art, leadId) {
  const deps = aktuell;
  if (!deps || !leadId) return null;
  const { k, schluessel } = lies(deps); const a = AKTE_AKTIONEN.find((x) => x.art === art);
  if (!a || !k || !schluessel || k.leadId !== leadId || !erlaubt(a, k, deps)) return null;
  return () => fuehreAkteAktionAus(a, schluessel, deps);
}

/** @type {AkteDeps | null} */
let aktuell = null;
/** @type {ReturnType<typeof kopfMenue> | null} */
let menue = null;

/**
 * Bei jedem Öffnen der Akte, nach setzeAkteReiter. Hängt den Knopf einmal in #pdKopfAktionen ein.
 * @param {AkteDeps} deps
 */
export function montiereAkteAktionen(deps) {
  aktuell = deps;
  const host = document.getElementById('pdKopfAktionen');
  if (!host) return;
  if (!menue) {
    menue = kopfMenue({ klasse: 'pd-hinzu', id: 'pdHinzuMenue', fuellen });
    menue.knopf.classList.add('btn-primary');
    menue.knopf.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>Hinzufügen</span>';
    host.append(menue.wrap);
  }
  menue.schliesse();
  host.hidden = !akteEintraege(deps).length;
}

/** @param {{ menue: HTMLElement, eintrag: (text: string, symbol?: string, handeln?: ((e: Event) => void) | null) => HTMLElement }} api */
function fuellen({ menue: feld, eintrag }) {
  const deps = aktuell;
  if (!deps) return;
  const { schluessel } = lies(deps);
  let gruppe = '';
  for (const a of akteEintraege(deps)) {
    if (a.gruppe !== gruppe) {
      gruppe = a.gruppe;
      const titel = document.createElement('div');
      titel.className = 'pd-hinzu-gruppe';
      titel.textContent = gruppe;
      feld.append(titel);
    }
    const el = eintrag(a.text, '', () => { fuehreAkteAktionAus(a, schluessel, deps); });
    el.dataset.art = a.art;
    feld.append(el);
  }
}

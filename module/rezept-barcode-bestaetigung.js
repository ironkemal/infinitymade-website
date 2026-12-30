/** Paper remains authoritative. One review inside the existing recipe mask. */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { fb } from './fachbereich-begriffe.js?v=20261229e13';

/**
 * @typedef {{
 *   korrigiert: boolean;
 *   bestaetigt: boolean;
 *   quelle: 'barcode' | 'lokaltext';
 *   blankoOffen?: boolean;
 *   check?: (() => void) | null;
 *   neuerStand?: (() => void) | null;
 * }} BarcodeState
 */

/** @type {BarcodeState | null} */
let state = null;
/** @type {(() => void) | null} */
let teardown = null;
/** @type {(() => void)[]} */
let aufraeumer = [];
const g = (/** @type {string} */ id) => document.getElementById(id);
const critical = ['rzDg', 'rzIcd', 'rzIcd2', 'rzHm', 'rzHmPosition', 'rzAnzahl', 'rzAusstDate', 'rzHausbesuch'];

export function entferneBarcodeBestaetigung() {
  teardown?.(); teardown = null; state = null;
  const offen = aufraeumer; aufraeumer = []; for (const fn of offen) fn();
  if (typeof document !== 'undefined') g('rzBarcodeBestaetigungWrap')?.remove();
}
/** Läuft, sobald der Block verschwindet (andere Verordnung, geschlossene Maske). @param {() => void} fn */
export function beiEntfernen(fn) { aufraeumer.push(fn); }
/**
 * Das Häkchen lösen, weil nachträglich ein Unterschied auftauchte. Die Angaben gelten nicht als korrigiert.
 * Während des Speicherns bleibt alles stehen; der Stand war da schon bestätigt.
 */
export function nimmBestaetigungZurueck() {
  const cb = /** @type {HTMLInputElement | null} */ (g('rzBarcodeBestaetigt'));
  if (!state || !cb || cb.closest('[inert]')) return;
  state.bestaetigt = false; cb.checked = false;
}
/**
 * Leere Maskenfelder mit Angaben füllen, die erst nach dem Barcode vom Papier gelesen wurden (Anschrift). Das ist keine
 * Korrektur des Barcodes, die Herkunft bleibt „barcode“. Wer schon bestätigt hat, sah die Werte nicht: Das Häkchen fällt.
 * Alles oder nichts: Steht in einem der Felder schon etwas, gehört es womöglich zu einer anderen Anschrift.
 * @param {Record<string, string>} werte Feld-ID → Wert @returns {boolean} eingetragen?
 */
export function ergaenzeVomPapier(werte) {
  const cb = g('rzBarcodeBestaetigt');
  if (!state || !cb || cb.closest('[inert]')) return false;
  const paare = Object.entries(werte).filter(([, wert]) => wert);
  const felder = Object.keys(werte).map((id) => /** @type {HTMLInputElement | null} */ (g(id)));
  if (!paare.length || felder.some((f) => !f || f.disabled || f.value.trim() || f === document.activeElement)) return false;
  state.check?.();   // eine Änderung von Hand kurz zuvor zählt weiter als Korrektur
  for (const [id, wert] of paare) /** @type {HTMLInputElement} */ (g(id)).value = wert;
  nimmBestaetigungZurueck();
  state.neuerStand?.();
  return true;
}
export function istBarcodeAktiv() { return !!state; }
export function istLokalerRezepttextAktiv() { return state?.quelle === 'lokaltext'; }
export function markiereBarcodeMaskeVeraendert() {
  if (!state) return;
  state.korrigiert = true; state.bestaetigt = false;
  const cb = /** @type {HTMLInputElement | null} */ (g('rzBarcodeBestaetigt'));
  if (cb) cb.checked = false;
}
export function barcodeErfassung() {
  return state && !istLokalerRezepttextAktiv() ? {
    quelle: state.korrigiert ? 'barcode+korrigiert' : 'barcode',
    format: 'PDF417',
    parser_version: 'KBV-BFB-4.80-M13-10',
    bestaetigt: state.bestaetigt,
  } : null;
}
export function pruefeBarcodeBestaetigung() {
  if (!state) return null;
  state.check?.();
  if (state.blankoOffen) throw new Error('Bitte am Papier prüfen und angeben, ob es eine Blankoverordnung ist.');
  if (!state.bestaetigt) throw new Error(istLokalerRezepttextAktiv()
    ? 'Bitte Angaben mit der Vorlage vergleichen und bestätigen.'
    : fb('Bitte Angaben mit dem Papierrezept vergleichen und bestätigen.'));
  return barcodeErfassung();
}

/** „Blankoverordnung?“ steht weder sicher im Barcode noch im Text: Der Mensch sagt es, ohne Vorauswahl. */
function blankoFrage() {
  if (state) state.blankoOffen = true;
  const frage = document.createElement('fieldset'); frage.id = 'rzBlankoFrage';
  frage.style.cssText = 'border:0;margin:0;padding:6px 0;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:0 20px;';
  const text = document.createElement('legend'); text.textContent = 'Ist es laut Papier eine Blankoverordnung?';
  text.style.cssText = 'padding:0;font-size:14px;font-weight:600;'; frage.append(text);
  for (const [wert, name] of [['ja', 'Ja'], ['nein', 'Nein']]) {
    const label = document.createElement('label'); label.style.cssText = 'display:flex;align-items:center;gap:10px;min-height:44px;padding-right:12px;cursor:pointer;';
    const input = document.createElement('input'); input.type = 'radio'; input.name = 'rzBlankoPapier'; input.value = wert; input.id = `rzBlankoPapier_${wert}`;
    const caption = document.createElement('span'); caption.textContent = name; label.append(input, caption); frage.append(label);
    input.addEventListener('change', () => {
      if (state) state.blankoOffen = false;
      const haken = /** @type {HTMLInputElement | null} */ (g('rzBlanko'));
      if (!haken || haken.checked === (wert === 'ja')) return;
      haken.checked = wert === 'ja';
      haken.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  return frage;
}

/**
 * @param {{
 *   container?: HTMLElement | null;
 *   parsed?: Record<string, any>;
 *   hinweise?: string[];
 *   korrigiert?: boolean;
 *   quelle?: 'barcode' | 'lokaltext';
 * }} [options]
 */
export function mountBarcodeBestaetigung({ container, parsed = {}, hinweise = [], korrigiert = false, quelle = 'barcode' } = {}) {
  entferneBarcodeBestaetigung();
  const root = container || g('rzMaskeWrap');
  if (!root) throw new Error(fb('Rezeptmaske nicht verfügbar.'));
  state = { korrigiert: !!korrigiert, bestaetigt: false, quelle };
  const lokaltext = quelle === 'lokaltext';
  const wrap = document.createElement('section'); wrap.id = 'rzBarcodeBestaetigungWrap';
  wrap.style.cssText = 'padding:14px;margin-bottom:14px;border:1px solid var(--border);border-radius:10px;background:var(--bg-card-solid);color:var(--text-main);';
  const title = document.createElement('strong');
  title.textContent = lokaltext ? 'Verordnungsangaben erkannt' : fb('Barcode gelesen — mit Papierrezept vergleichen');
  wrap.append(title);
  const fields = document.createElement('div'); fields.className = 'rz-bb-werte';
  fields.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(180px,100%),1fr));gap:12px;padding:14px 0;';
  /** @type {HTMLElement[]} */
  const values = [];
  for (const label of ['Diagnosegruppe', 'ICD-10', 'Heilmittel / Anzahl', 'Ausstellungsdatum', 'Hausbesuch']) {
    const cell = document.createElement('div'); cell.style.cssText = 'min-width:0;overflow-wrap:anywhere;';
    const name = document.createElement('div'); name.textContent = label; name.style.cssText = 'font-size:12px;color:var(--text-muted);';
    const value = document.createElement('strong'); value.style.fontSize = '16px';
    cell.append(name, value); fields.append(cell); values.push(value);
  }
  wrap.append(fields);
  const pruefhinweise = lokaltext
    ? ['Patient auswählen. Fehlende Felder, Unterschrift und alle Kästchen anhand der Vorlage prüfen und ergänzen.']
    : ['Die Anschrift steht nicht im Barcode. Sie wird vom gedruckten Text gelesen und kann Lesefehler haben. Anschrift und Unterschrift bitte am Papier prüfen.',
      'Handschriftliche Korrekturen benötigen Arztunterschrift und Datum auf dem Original.'];
  // Am Handy eingeklappt: Erst die Werte und die Häkchen, die Erklärung auf einen Tipp. Am Rechner steht sie offen da.
  const mehr = document.createElement('details'); mehr.className = 'rz-bb-mehr'; mehr.open = !document.documentElement?.dataset?.pxMobil;
  const kopf = document.createElement('summary'); kopf.textContent = 'Am Papier selbst prüfen'; mehr.append(kopf); wrap.append(mehr);
  for (const text of [...hinweise, ...pruefhinweise]) {
    const p = document.createElement('p'); p.textContent = text; p.style.cssText = 'font-size:13px;color:var(--text-muted);'; mehr.append(p);
  }
  function checkbox(/** @type {string} */ id, /** @type {string} */ text) {
    const label = document.createElement('label'); label.style.cssText = 'display:flex;align-items:center;gap:10px;min-height:44px;cursor:pointer;';
    const input = document.createElement('input'); input.type = 'checkbox'; input.id = id;
    const caption = document.createElement('span'); caption.textContent = text; label.append(input, caption); wrap.append(label); return input;
  }
  const hand = lokaltext ? null : checkbox('rzBarcodePapierGeaendert', 'Papier handschriftlich geändert?');
  const p = parsed.rezept || {}, a = parsed.arzt || {};
  if (p.therapiebereich === 'ergo' && p.is_blanko === null) wrap.append(blankoFrage());
  const confirm = checkbox('rzBarcodeBestaetigt', lokaltext ? 'Angaben mit Vorlage verglichen' : 'Angaben mit Papier verglichen');
  /** @type {Record<string, any>} */
  const initial = {
    rzDg: p.diagnosegruppe,
    rzIcd: p.icd10,
    rzIcd2: p.icd10_2,
    rzHm: p.heilmittel,
    rzAnzahl: p.anzahl_einheiten,
    rzAusstDate: a.ausstellungsdatum,
    rzHausbesuch: p.hausbesuch,
  };
  const val = (/** @type {string} */ id) => {
    const el = g(id);
    if (el) {
      return id === 'rzHausbesuch' ? /** @type {HTMLInputElement} */ (el).checked : /** @type {HTMLInputElement} */ (el).value;
    }
    return initial[id];
  };
  const snapshot = () => [
    ...critical.map(id => id === 'rzHausbesuch' ? !!val(id) : String(val(id) ?? '')),
    ...Array.from(root.querySelectorAll('input,select,textarea'))
      // Die eigene IK kommt aus den Einstellungen und kann später eintreffen. Sie ist keine Angabe vom Rezept.
      .filter(el => !wrap.contains(el) && el.id !== 'rzIkLE')
      .map(el => [el.id, /** @type {HTMLInputElement} */ (el).value, /** @type {HTMLInputElement} */ (el).checked]),
  ];
  /** @type {any[] | null} */
  let accepted = null;
  let previous = snapshot();
  function refresh() {
    values[0].textContent = val('rzDg') || 'Bitte ergänzen';
    values[1].textContent = [val('rzIcd'), val('rzIcd2')].filter(Boolean).join(', ') || 'Bitte ergänzen';
    values[2].textContent = `${val('rzHm') || 'Bitte wählen'} · ${val('rzAnzahl') || '—'} Einheiten`;
    values[3].textContent = String(val('rzAusstDate') || '').replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$3.$2.$1') || 'Bitte ergänzen';
    // Der Haken in der Maske zählt; die Frage zeigt denselben Stand.
    const haken = /** @type {HTMLInputElement | null} */ (g('rzBlanko'));
    if (state && haken?.checked) state.blankoOffen = false;
    if (state?.blankoOffen === false && haken) {
      const wahl = /** @type {HTMLInputElement | null} */ (g(`rzBlankoPapier_${haken.checked ? 'ja' : 'nein'}`));
      if (wahl) wahl.checked = true;
    }
    values[4].textContent = val('rzHausbesuch') ? 'Ja' : (lokaltext ? 'Bitte prüfen' : 'Nein');
  }
  function changed(/** @type {Event} */ event) {
    if (event.target && wrap.contains(/** @type {Node} */ (event.target))) return;
    markiereBarcodeMaskeVeraendert(); accepted = null; previous = snapshot(); refresh();
  }
  hand?.addEventListener('change', () => { markiereBarcodeMaskeVeraendert(); accepted = null; });
  confirm.addEventListener('change', () => {
    const selected = confirm.checked;
    check();
    confirm.checked = selected; if (state) state.bestaetigt = selected; accepted = selected ? snapshot() : null;
  });
  root.addEventListener('input', changed); root.addEventListener('change', changed);
  // Catalogue choices may change hidden position values without firing input.
  const check = () => {
    const current = snapshot();
    if (JSON.stringify(current) !== JSON.stringify(previous)
      || (accepted && JSON.stringify(current) !== JSON.stringify(accepted))) {
      markiereBarcodeMaskeVeraendert(); accepted = null;
    }
    previous = current;
    refresh();
  };
  const timer = setInterval(check, 200);
  teardown = () => { clearInterval(timer); root.removeEventListener('input', changed); root.removeEventListener('change', changed); };
  if (state) { state.check = check; state.neuerStand = () => { accepted = null; previous = snapshot(); refresh(); }; }
  root.prepend(wrap); refresh(); return wrap;
}

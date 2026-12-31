// @ts-check
/**
 * leitsymptomatik-feld.js — Kästchen a, b, c, „patientenindividuell“ und die Textzeile darunter in der Muster-13-Maske.
 *
 * Die Zeile sieht immer gleich aus wie auf dem Papier, nichts erscheint oder verschwindet (Kemal, 30.12.2026).
 * Das Kreuz „patientenindividuell“ setzt nur der Mensch oder ein gelesenes Kreuz, nie ein vorhandener Text: Viele
 * Arztprogramme drucken den Katalogtext auch neben a, b oder c. Dort genügt der Buchstabe (HeilM-RL § 13 Abs. 2,
 * FAK Podologie Nr. 19), die Textzeile ist dann gesperrt. Nur Text ohne jedes Kreuz ist zulässig und geht als „0000“
 * mit Text in die Datei (Anlage 1 TP5 V21, 5.5.3.3).
 */
const g = (/** @type {string} */ id) => /** @type {HTMLInputElement | null} */ (document.getElementById(id));
const BUCHSTABEN = ['A', 'B', 'C', 'D'];

/** @param {string} prefix @returns {{ code: string | null, patText: string | null }} */
export function lsCollect(prefix) {
  const code = BUCHSTABEN.map((b) => (g(`${prefix}Ls${b}`)?.checked ? '1' : '0')).join('');
  const patText = g(`${prefix}LsDText`)?.value.replace(/\s+/g, ' ').trim() || null;
  return { code: code === '0000' && !patText ? null : code, patText };
}

/**
 * Gespeicherter Wert als Kreuze. Ohne vierstelligen Kode (alte Einträge) steht ein Text für das vierte Kreuz.
 * @param {any} value „0110“, „ac“ oder „DF-c“ @param {string | null} [patText]
 * @param {Record<string, boolean> | null} [boxes] die vier Kästchen einzeln, geht vor
 */
export function lsFlags(value, patText, boxes) {
  // Präfix abschneiden: "df-c" ist Diagnosegruppe + Buchstabe c, nicht d und c.
  const v = String(value || '').toLowerCase().trim().replace(/^[a-z]{2}\d?[\s\-–—:.]+/, '');
  if (boxes && typeof boxes === 'object' && ['a', 'b', 'c', 'd'].some((l) => typeof boxes[l] === 'boolean')) return ['a', 'b', 'c', 'd'].map((l) => boxes[l] === true);
  if (/^[01]{4}$/.test(v)) return v.split('').map((x) => x === '1');
  const flags = ['a', 'b', 'c', 'd'].map((l) => /[abcd]/.test(v) && v.includes(l));
  if (patText) flags[3] = true;
  return flags;
}

/** So viele Zeichen fasst das Feld in der Abrechnungsdatei (Anlage 1 TP5 V21, Leitsymptomatik ..70 AN). */
const MAX_DATEI = 70;

/** Die Zeile so hoch wie ihr Text, damit alles auf einen Blick zu lesen ist. @param {string} prefix */
function lsHoehe(prefix) {
  const txt = g(`${prefix}LsDText`), hinweis = document.getElementById(`${prefix}LsDHinweis`);
  if (!txt) return;
  const n = txt.value.trim().length;
  txt.toggleAttribute?.('data-lang', n > MAX_DATEI);
  if (txt.style && txt.scrollHeight) { txt.style.height = 'auto'; txt.style.height = `${txt.scrollHeight + 2}px`; }
  if (hinweis) hinweis.textContent = n > MAX_DATEI ? `${n} Zeichen. In die Abrechnung passen höchstens ${MAX_DATEI}, ${['A', 'B', 'C'].some((x) => g(`${prefix}Ls${x}`)?.checked) ? 'bitte kürzen oder leeren, der Buchstabe genügt' : 'bitte sinngemäß kürzen'}.` : '';
}

/** @param {string} prefix */
function lsTextzeile(prefix) {
  const txt = g(`${prefix}LsDText`);
  if (!txt) return;
  const [a, b, c, d] = BUCHSTABEN.map((x) => !!g(`${prefix}Ls${x}`)?.checked);
  txt.disabled = (a || b || c) && !d && !txt.value.trim();
  txt.placeholder = txt.disabled ? 'nicht nötig, der Buchstabe genügt' : '';
  lsHoehe(prefix);
}

/** @param {string} prefix @param {any} value @param {string | null} [patText] @param {Record<string, boolean> | null} [boxes] */
export function lsApply(prefix, value, patText, boxes) {
  lsFlags(value, patText, boxes).forEach((an, i) => { const el = g(`${prefix}Ls${BUCHSTABEN[i]}`); if (el) el.checked = an; });
  const txt = g(`${prefix}LsDText`);
  if (txt) txt.value = patText || '';
  lsTextzeile(prefix);
}

/** @param {string} prefix */
export function lsWireToggle(prefix) {
  const txt = g(`${prefix}LsDText`);
  if (!txt || txt.dataset.lsWired) return;
  txt.dataset.lsWired = '1';
  for (const b of BUCHSTABEN) g(`${prefix}Ls${b}`)?.addEventListener('change', () => lsTextzeile(prefix));
  txt.addEventListener('change', () => lsTextzeile(prefix));
  txt.addEventListener('input', () => lsHoehe(prefix));
  // Gefüllt wird oft, bevor die Maske zu sehen ist; und am Telefon ändert Drehen die Breite.
  if (typeof ResizeObserver === 'function') { let breit = 0; new ResizeObserver(([e]) => { const b = Math.round(e.contentRect.width); if (b !== breit) { breit = b; lsHoehe(prefix); } }).observe(txt); }
}

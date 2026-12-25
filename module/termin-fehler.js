/**
 * termin-fehler.js — Fehlermeldung der Terminmaske IN der Maske
 *
 * Reform S3.5 (canli-test 28.09.2026, B-078): Die Fehler beim Speichern
 * (Ueberschneidung, fehlende Pflichtangabe, Beginn-Frist ...) kamen als Toast in
 * der Bildschirmecke, weit weg vom Modal, und waren nach wenigen Sekunden
 * verschwunden. Jetzt steht die Meldung ueber dem Speichern-Knopf und bleibt,
 * bis erneut gespeichert oder die Maske geschlossen wird.
 *
 * Erfolgsmeldungen bleiben Toasts — dieses Modul kennt nur Fehler.
 */

/** Rein: Text -> Anzeigezustand der Fehlerbox.
 * @param {string | null | undefined} text
 */
export function fehlerAnzeige(text) {
  const t = String(text ?? '').trim();
  return { sichtbar: t.length > 0, text: t };
}

function box() { return document.getElementById('bkSaveError'); }

/** Befund B4 (01.12.2026): Prüft, ob die Ursache der sichtbaren Meldung noch besteht.
 * Nur Pflichtfeld-Meldungen geben eine Prüfung mit; Serverfehler bleiben bis zum nächsten Speichern.
 * @type {(() => boolean) | null} */
let bestehtNoch = null;

/**
 * @param {string | null | undefined} text
 * @param {() => boolean} [pruefe] true, solange der Fehler noch besteht
 */
export function zeigeTerminFehler(text, pruefe) {
  const el = box();
  if (!el) return;
  const a = fehlerAnzeige(text);
  el.textContent = a.text;
  el.hidden = !a.sichtbar;
  bestehtNoch = a.sichtbar && typeof pruefe === 'function' ? pruefe : null;
  // 'center': am Rand läge die Meldung unter der festen Fußleiste mit „Speichern“.
  if (a.sichtbar) el.scrollIntoView?.({ block: 'center' });
}

export function loescheTerminFehler() { zeigeTerminFehler(''); }

function nachEingabe() {
  const pruefe = bestehtNoch;
  if (!pruefe) return;
  // Erst nach den Handlern der Felder prüfen (Auswahl aus der Liste setzt versteckte Werte im Klick).
  setTimeout(() => {
    if (bestehtNoch !== pruefe) return;
    let besteht = true;
    try { besteht = pruefe(); } catch { besteht = true; }
    if (!besteht) loescheTerminFehler();
  }, 0);
}

/** Box leeren, sobald die Maske auf- oder zugeht; Pflichtfeld-Meldungen nach Korrektur. */
export function verdrahteTerminFehler() {
  const modal = document.getElementById('bookingModal');
  if (!modal) return;
  for (const art of ['input', 'change', 'click', 'keyup']) modal.addEventListener(art, nachEingabe);
  if (typeof MutationObserver === 'undefined') return;
  new MutationObserver(loescheTerminFehler).observe(/** @type {Node} */ (/** @type {unknown} */ (modal)), { attributes: true, attributeFilter: ['hidden'] });
}

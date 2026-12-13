/**
 * m13-kaestchen.js — die Papierkästchen „Therapiebereich“ und „Hausbesuch“ der Muster-13-Maske.
 *
 * Aus `dashboard.js` (wireM13Toggles) hierher, weil die Kästchen per Tastatur nicht bedienbar waren
 * (Ops #419, M-30): `<span>` ohne Rolle und ohne Tab-Station. Klasse `on` und `data-th`/`data-hb`
 * bleiben, daran hängen andere Module.
 */

const TH = '.m13-chk[data-th]';
const HB = '.m13-chk[data-hb]';

/** @param {Element} box */
const spiegle = (box) => box.setAttribute('aria-checked', String(box.classList.contains('on')));

/**
 * Einmal je Maske verdrahten (der Aufrufer merkt sich das).
 * @param {HTMLElement} root
 * @param {{ Observer?: typeof MutationObserver }} [deps]
 */
export function verdrahteM13Kaestchen(root, { Observer = globalThis.MutationObserver } = {}) {
  const doc = root.ownerDocument;
  const feld = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (doc.getElementById(id));
  const gruppe = (/** @type {string} */ sel) => /** @type {HTMLElement[]} */ ([...root.querySelectorAll(sel)]);

  // Therapiebereich — Einzelauswahl, erneuter Klick nimmt sie zurück.
  gruppe(TH).forEach((box) => box.addEventListener('click', () => {
    const warAn = box.classList.contains('on');
    gruppe(TH).forEach((o) => o.classList.remove('on'));
    if (!warAn) box.classList.add('on');
    feld('rzTherapieBereich').value = warAn ? '' : (box.dataset.th || '');
    // Anderer Bereich, andere ICD↔DG-Regeln: die Verdrahtung neu auswerten lassen.
    const icd = feld('rzIcd');
    if (icd?.value.trim()) icd.dispatchEvent(new Event('change', { bubbles: true }));
  }));

  // Hausbesuch ja / nein
  gruppe(HB).forEach((box) => box.addEventListener('click', () => {
    gruppe(HB).forEach((o) => o.classList.remove('on'));
    box.classList.add('on');
    feld('rzHausbesuch').checked = box.dataset.hb === 'ja';
  }));

  // Tastatur und Vorleseprogramm. Der Haken wird auch von außen gesetzt (Scan, Akte, Reset),
  // deshalb folgt `aria-checked` der Klasse statt dem Klick.
  const wacht = new Observer((liste) => liste.forEach((m) => spiegle(/** @type {Element} */ (m.target))));
  for (const box of [...gruppe(TH), ...gruppe(HB)]) {
    const text = box.parentElement?.textContent?.trim() || '';
    box.setAttribute('role', 'checkbox');
    box.setAttribute('aria-label', box.dataset.hb ? `Hausbesuch ${text}` : text);
    box.tabIndex = 0;
    spiegle(box);
    wacht.observe(box, { attributes: true, attributeFilter: ['class'] });
    box.addEventListener('keydown', (e) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      box.click();
    });
  }
}

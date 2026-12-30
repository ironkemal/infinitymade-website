// @ts-check
/**
 * rezept-feld-marken.js — an jedem Feld der Maske sehen, woher der Wert kommt (Kemal 30.12.2026).
 *
 *   gleich  grüner Haken: Barcode und gedruckter Text stimmen überein
 *   papier  gelb: nur vom Papier gelesen, bitte prüfen
 *   anders  gelb: Barcode und Papier weichen ab, eingetragen ist der Barcode
 *
 * Die Marke ist nur Anzeige. Sie verschwindet, sobald jemand den Wert ändert; Gelb auch, sobald die Angaben bestätigt
 * sind. Aussehen: dashboard.css, `[data-rz-marke]`.
 *
 * @typedef {'gleich' | 'papier' | 'anders'} Marke
 */
/** @type {Record<Marke, string>} */
const TEXT = {
  gleich: 'Barcode und Papier stimmen überein',
  papier: 'Vom Papier gelesen, bitte prüfen',
  anders: 'Barcode und Papier weichen ab, bitte prüfen',
};
/** @type {Map<HTMLInputElement | HTMLSelectElement, { wert: string, titel: string | null, beschrieben: string | null }>} */
const markiert = new Map();

/** @param {HTMLInputElement | HTMLSelectElement} feld */
function entferne(feld) {
  const alt = markiert.get(feld);
  if (!alt) return;
  markiert.delete(feld);
  feld.removeAttribute('data-rz-marke');
  if (alt.titel == null) feld.removeAttribute('title'); else feld.title = alt.titel;
  if (alt.beschrieben == null) feld.removeAttribute('aria-describedby'); else feld.setAttribute('aria-describedby', alt.beschrieben);
}

/** @param {Event} e */
function geaendert(e) {
  const ziel = /** @type {HTMLInputElement} */ (e.target);
  if (ziel.id === 'rzBarcodeBestaetigt' && ziel.checked) { for (const f of [...markiert.keys()]) if (f.dataset.rzMarke !== 'gleich') entferne(f); return; }
  const alt = markiert.get(ziel);
  if (alt && alt.wert !== ziel.value) entferne(ziel);
}

export function entferneMarken() {
  for (const f of [...markiert.keys()]) entferne(f);
  for (const art of ['input', 'change']) document.removeEventListener(art, geaendert);
  document.getElementById('rzMarkenTexte')?.remove();
}

/** Leere Felder bekommen keine Marke. @param {Record<string, Marke | undefined>} marken Feld-ID → Marke */
export function markiereFelder(marken) {
  let texte = document.getElementById('rzMarkenTexte');
  if (!texte) {
    texte = document.createElement('div'); texte.id = 'rzMarkenTexte'; texte.hidden = true;
    for (const [art, text] of Object.entries(TEXT)) { const s = document.createElement('span'); s.id = `rzMarke_${art}`; s.textContent = text; texte.append(s); }
    document.body.append(texte);
    for (const art of ['input', 'change']) document.addEventListener(art, geaendert);
  }
  for (const [id, marke] of Object.entries(marken)) {
    const feld = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
    if (!feld || !marke) continue;
    entferne(feld);
    if (!feld.value.trim()) continue;
    // „⚠“ ist der Hinweis der Prüfung (verordnung-feldmarker.js); der darf nach einer Korrektur nicht zurückkommen.
    markiert.set(feld, { wert: feld.value, titel: /^⚠/.test(feld.title) ? null : feld.getAttribute('title'), beschrieben: feld.getAttribute('aria-describedby') });
    feld.dataset.rzMarke = marke; feld.title = TEXT[marke]; feld.setAttribute('aria-describedby', `rzMarke_${marke}`);
  }
}

/** Eine Zeile, die die Zeichen erklärt. @param {Marke[]} arten */
export function markenErklaerung(arten) {
  const p = document.createElement('p'); p.className = 'rz-marken-erklaerung';
  for (const art of arten) {
    const s = document.createElement('span'), bild = document.createElement('i');
    bild.dataset.rzMarke = art; bild.setAttribute('aria-hidden', 'true');
    s.append(bild, art === 'gleich' ? 'Barcode und Papier gleich' : 'bitte prüfen'); p.append(s);
  }
  return p;
}

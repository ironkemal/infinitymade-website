/**
 * leistung-kassenposition.js — Kassenposition im Formular „Eigene Leistung“ setzen (S11).
 *
 * Warum: Die Auswahl kennt nur die Physio-Positionen. Trug eine Leistung eine andere Nummer (z. B. 33103), zeigte
 * der Browser sie leer und „Speichern“ schrieb `null` — Datenverlust. Ein unbekannter Wert bleibt deshalb als
 * eigene Auswahl stehen. Logopädie bekommt die Physio-Positionen und die Podo-Beispiele nicht zu sehen;
 * Privatleistungen kommen ohne Kassenfeld aus.
 *
 * Erste Verwendung: dashboard.js (resetServiceForm, openServiceEdit).
 */

const OHNE_KASSE = ['privat', 'selbstzahler'];
const PHYSIO_TITEL = 'Dauern und Privatpreise (GKV-Preise kommen aus dem Bundestarif)';
/** @type {WeakMap<object, any[]>} */
const beiseite = new WeakMap();

/** @param {any} doc */
function zeigeArt(doc) {
  const privat = OHNE_KASSE.includes(doc.getElementById('srvKostentraegerTyp')?.value);
  const reihe = doc.getElementById('srvGkvRow');
  if (reihe) reihe.hidden = privat;
  const titel = doc.getElementById('srvPhysioTitel');
  if (titel) titel.textContent = privat ? 'Dauern und Preise' : PHYSIO_TITEL;
}

/**
 * @param {any} doc
 * @param {string | null | undefined} wert    gespeicherte `services.gkv_position_nr`
 * @param {string | null | undefined} sektor
 */
export function setzeKassenPosition(doc, wert, sektor) {
  const wahl = doc.getElementById('srvGkvPosition');
  if (!wahl) return;
  wahl.querySelector('option[data-fremd]')?.remove();
  const logo = sektor === 'logopaedie';
  const gruppen = [...wahl.querySelectorAll('optgroup')];
  if (logo && gruppen.length) { beiseite.set(wahl, gruppen); gruppen.forEach((g) => g.remove()); }
  if (!logo && !gruppen.length) beiseite.get(wahl)?.forEach((g) => wahl.appendChild(g));
  if (wert && ![...wahl.options].some((o) => o.value === wert)) {
    const eigen = doc.createElement('option');
    eigen.value = wert;
    eigen.textContent = `${wert} (gespeicherte Position)`;
    eigen.dataset.fremd = '1';
    wahl.appendChild(eigen);
  }
  wahl.value = wert || '';
  if (logo) {
    const name = doc.getElementById('srvTitle'), kuerzel = doc.getElementById('srvCode');
    if (name) name.placeholder = 'z. B. Beratung für Angehörige';
    if (kuerzel) kuerzel.placeholder = 'Kürzel';
  }
  const art = doc.getElementById('srvKostentraegerTyp');
  if (art && !art.dataset.kasse) { art.dataset.kasse = '1'; art.addEventListener('change', () => zeigeArt(doc)); }
  zeigeArt(doc);
}

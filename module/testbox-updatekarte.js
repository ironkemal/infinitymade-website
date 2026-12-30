/**
 * testbox-updatekarte.js — vorübergehende Karte „Update ist angekommen“ auf der Startseite (Kemal 30.12.2026).
 *
 * Nur auf Kemals eigenen Testboxen, sonst bleibt die Startseite unverändert. Die Karte zeigt, dass das nächtliche
 * Update durch ist und ob es das Mikrofon mitgebracht hat. Nach dem Test wieder entfernen, zusammen mit dem
 * Block TESTBOX-DIKTAT in onprem/update.sh (O-302).
 */
export const TESTBOXEN = Object.freeze(['tinte-baum-60.box.praxura.de', 'hafer-turm-9.box.praxura.de']);
export const TESTSTAND = '30.12.2026, Test 1';

/** @param {string} host */
export function istTestbox(host) { return TESTBOXEN.includes(String(host || '').toLowerCase()); }

/** Der Mikrofon-Knopf entsteht erst, wenn der Server das lokale Diktat gemeldet hat. @param {Document} doc */
export function mikrofonDa(doc) { return Boolean(/** @type {any} */ (doc.getElementById('notesTherapist'))?._diktatController); }

/**
 * @param {HTMLElement} vor Element, vor dem die Karte steht
 * @param {{ host?: string, doc?: Document, versuche?: number, abstandMs?: number }} [o]
 */
export function zeigeUpdatekarte(vor, { host = globalThis.location?.hostname, doc = document, versuche = 20, abstandMs = 1000 } = {}) {
  if (!vor || !istTestbox(host || '')) return null;
  const karte = doc.createElement('section');
  karte.id = 'pxTestUpdate';
  karte.setAttribute('role', 'status');
  karte.style.cssText = 'margin:16px 0;padding:16px 20px;border:2px solid var(--accent);border-radius:var(--radius);background:var(--bg-card-solid);color:var(--text-main)';
  const titel = doc.createElement('strong');
  titel.textContent = `Update ist angekommen (${TESTSTAND})`;
  const zeile = doc.createElement('p');
  zeile.style.margin = '6px 0 0';
  zeile.textContent = 'Mikrofon wird geprüft …';
  karte.append(titel, zeile);
  vor.before(karte);
  let n = 0;
  const pruefe = () => {
    if (mikrofonDa(doc)) { zeile.textContent = 'Mikrofon ist eingeschaltet. Sie finden es an den Notizfeldern.'; return; }
    if (++n >= versuche) { zeile.textContent = 'Mikrofon ist auf diesem Server nicht eingeschaltet.'; return; }
    setTimeout(pruefe, abstandMs);
  };
  pruefe();
  return karte;
}

/**
 * neue-version.js — „Neue Version ist da“ mit Knopf (Kemal 22.12.2026: jede App meldet sich selbst).
 *
 * Die App bleibt am Praxisgerät tagelang offen; ohne Hinweis arbeitet dort der alte Stand weiter.
 * Geprüft wird die eigene Seite (gleiche Adresse, also auch auf der Praxis-Box, kein fremder Dienst):
 * Steht dort eine andere `dashboard.js?v=…` als die laufende, gibt es eine neue Version.
 * `cache: 'no-cache'` fragt nur nach („geändert?“) und lädt die Seite nicht jedes Mal neu.
 */

const ABSTAND_MS = 10 * 60 * 1000;

/** Versionsmarke aus HTML oder Skript-Adresse. Reine Hilfe (testbar). @param {string | null | undefined} text */
export function versionAus(text) {
  return /dashboard\.js\?v=([\w-]+)/.exec(text || '')?.[1] || '';
}

/** Hinweis nur bei zwei bekannten, verschiedenen Marken. @param {string} laufend @param {string} server */
export function istNeuer(laufend, server) {
  return !!laufend && !!server && laufend !== server;
}

/** @param {{ gesperrt: () => boolean, verlassenErlaubt?: () => Promise<boolean> }} k */
export function wacheNeueVersion({ gesperrt, verlassenErlaubt }) {
  const laufend = versionAus(/** @type {HTMLScriptElement | null} */ (document.querySelector('script[src*="dashboard.js?v="]'))?.src);
  if (!laufend) return;
  let zuletzt = Date.now();
  /** @type {HTMLElement | null} */ let hinweis = null;

  function zeige() {
    if (hinweis || gesperrt()) return;
    hinweis = document.createElement('div');
    hinweis.className = 'px-version';
    hinweis.setAttribute('role', 'status');
    const text = document.createElement('p');
    text.textContent = 'Neue Version von Praxura ist da.';
    const spaeter = document.createElement('button'), jetzt = document.createElement('button');
    spaeter.type = jetzt.type = 'button';
    spaeter.className = 'btn-ghost'; spaeter.textContent = 'Später';
    jetzt.className = 'btn-primary'; jetzt.textContent = 'Jetzt aktualisieren';
    spaeter.addEventListener('click', () => { hinweis?.remove(); hinweis = null; });
    // Ungespeichertes geht nicht still verloren: dieselbe Rückfrage wie beim Seitenwechsel.
    jetzt.addEventListener('click', async () => { if (!verlassenErlaubt || await verlassenErlaubt()) location.reload(); });
    hinweis.append(text, spaeter, jetzt);
    document.body.append(hinweis);
  }

  async function pruefe() {
    if (document.visibilityState !== 'visible' || Date.now() - zuletzt < ABSTAND_MS) return;
    zuletzt = Date.now();
    try {
      const antwort = await fetch(location.pathname, { cache: 'no-cache', credentials: 'same-origin' });
      if (antwort.ok && istNeuer(laufend, versionAus(await antwort.text()))) zeige();
    } catch { /* offline: beim nächsten Öffnen wieder */ }
  }
  document.addEventListener('visibilitychange', pruefe);
  setInterval(pruefe, ABSTAND_MS);
}

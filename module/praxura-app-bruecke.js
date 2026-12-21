// Praxura-App (Android, Play Store) ↔ Box-Oberfläche (21.12.2026).
//
// Die App hängt „PraxuraApp/<Version>" an ihren User-Agent (praxura-app/capacitor.config.json).
// Daran erkennen Box-Seiten, dass sie in der App laufen, und zeigen „Praxis wechseln".
// Der Knopf führt auf praxura://liste — die App fängt das ab (PraxuraWebViewClient.java) und
// lädt ihre lokale Praxis-Liste. Keine Brücke zur App (guvenlik S-65), kein Netzaufruf:
// außerhalb der App erscheint nichts.

export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=de.praxura.app';
export const PRAXEN_LISTE_URL = 'praxura://liste';

/** @param {string} [ua] */
export function istPraxuraApp(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  return /\bPraxuraApp\//.test(String(ua || ''));
}

/** @param {string} [ua] */
export function istAndroid(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')) {
  return /Android/i.test(String(ua || ''));
}

const PFEIL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" '
  + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>';

/**
 * Hängt „Praxis wechseln" vor `vor` ein — nur in der App.
 * @param {Element|null} vor
 * @param {{ klasse?: string, text?: string, doc?: Document, ua?: string }} [opt]
 * @returns {HTMLAnchorElement|null}
 */
export function praxisWechselnEinhaengen(vor, opt = {}) {
  const doc = opt.doc || document;
  if (!vor || !istPraxuraApp(opt.ua)) return null;
  if (doc.getElementById('praxisWechseln')) return null;
  const a = doc.createElement('a');
  a.id = 'praxisWechseln';
  a.href = PRAXEN_LISTE_URL;
  a.className = opt.klasse || '';
  a.innerHTML = PFEIL + '<span></span>';
  /** @type {HTMLElement} */ (a.lastChild).textContent = opt.text || 'Praxis wechseln';
  a.style.display = 'inline-flex';
  a.style.alignItems = 'center';
  a.style.gap = '4px';
  vor.before(a);
  return a;
}

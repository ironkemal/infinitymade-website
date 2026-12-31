// @ts-check
/**
 * scan-version.js — welcher Stand der Texterkennung gerade wirklich läuft (Kemal 31.12.2026: „teste ich überhaupt das Neue?“).
 * Die Marke kommt aus der eigenen Adresse (`?v=20261231f`), also aus der geladenen Datei. Niemand muss sie von Hand hochzählen.
 */

/** @param {string} adresse @returns {string} */
export function scanVersionAus(adresse) {
  const m = /[?&]v=(\d{4})(\d\d)(\d\d)(\w*)/.exec(adresse || '');
  return m ? `${m[3]}.${m[2]}.${m[1]}${m[4] ? `-${m[4]}` : ''}` : 'lokal';
}

export const SCAN_VERSION = scanVersionAus(import.meta.url);

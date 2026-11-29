// praxis-code.js — Praxis-Code ↔ Box-Adresse (Konsey 2026-11-29, tutanak/2026-11-29-mobil-app.md).
//
// Warum: Box-Namen sind absichtlich zufällig (wort-wort-NN, merkez/namen.js, K2b.2) und
// niemand merkt sich "https://hafer-turm-9.box.praxura.de". Der Name selbst ist aber
// diktierbar: "hafer turm 9". Diese Datei übersetzt das in die Adresse — rein lokal,
// KEINE Abfrage beim Merkez (onprem G1/G8), es gibt also kein Verzeichnis, das jemand
// abfragen könnte.
//
// Zwei Nutzer, eine Logik: app.html auf praxura.de (Code eingeben → zur Box) und die
// Store-App `praxura-app` (QR/Code → Box). Die App hält eine wortgleiche Kopie
// (www/praxis-code.js) — wer hier etwas ändert, ändert es dort mit.
//
// Sicherheit (guvenlik, Konsey 2026-11-29 Bedingung 1): geprüft wird der GEPARSTE
// Hostname gegen ein striktes Muster, nie ein Teilstring — "box.praxura.de.evil.com"
// und "evil.com/x.box.praxura.de" fallen durch. Nur https.

export const BOX_DOMAIN = 'box.praxura.de';
// Gleiches Format wie merkez/namen.js NAME_FORMAT — Test hält beide synchron.
const BOX_HOST = /^[a-z]{2,8}-[a-z]{2,8}-[1-9][0-9]?\.box\.praxura\.de$/;

/** Ist das ein Box-Hostname im Format von merkez/namen.js? */
export function istBoxHost(hostname) {
  return BOX_HOST.test(String(hostname || '').toLowerCase());
}

/**
 * Freitext → Box-Name ("hafer-turm-9") oder null.
 * Akzeptiert: "hafer turm 9", "Hafer-Turm-09", "hafer.turm.9", "  HAFER  TURM 9 ",
 * eine eingefügte Adresse ("hafer-turm-9.box.praxura.de", auch mit https:// und Pfad).
 */
export function boxNameAusCode(eingabe) {
  let s = String(eingabe || '').trim().toLowerCase();
  if (!s) return null;
  // Eingefügte Adresse: über den echten URL-Parser, nicht per Teilstring.
  if (s.includes('praxura.de')) {
    const origin = boxOriginAusUrl(/^[a-z]+:\/\//.test(s) ? s : 'https://' + s);
    return origin ? new URL(origin).hostname.slice(0, -(BOX_DOMAIN.length + 1)) : null;
  }
  s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  const teile = s.split(/[\s\-_.,/]+/).filter(Boolean);
  if (teile.length !== 3) return null;
  const [a, b, n] = teile;
  if (!/^[a-z]+$/.test(a) || !/^[a-z]+$/.test(b) || !/^[0-9]{1,3}$/.test(n)) return null;
  const zahl = Number(n);
  if (zahl < 1 || zahl > 99) return null;
  const name = `${a}-${b}-${zahl}`;
  return istBoxHost(`${name}.${BOX_DOMAIN}`) ? name : null;
}

/** Freitext → "https://hafer-turm-9.box.praxura.de" oder null. */
export function boxOriginAusCode(eingabe) {
  const name = boxNameAusCode(eingabe);
  return name ? `https://${name}.${BOX_DOMAIN}` : null;
}

/**
 * QR-Inhalt / Link → Box-Origin oder null. Der QR aus „App für Mitarbeiter"
 * (mitarbeiter-app-einstellungen.js, O-214) enthält `<origin>/app.html` — dieses
 * Format ist ab jetzt ein Vertrag (onprem, Konsey 2026-11-29).
 * @param {string} text
 * @param {string[]} [weitereHosts] zusätzlich erlaubte Hosts (z. B. ein Demo-Host der App)
 */
export function boxOriginAusUrl(text, weitereHosts = []) {
  let url;
  try { url = new URL(String(text || '').trim()); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (istBoxHost(host) || weitereHosts.includes(host)) return `https://${host}`;
  return null;
}

/** Box-Name für die Anzeige: "hafer-turm-9" → "hafer turm 9". */
export function codeAnzeige(origin) {
  try {
    const host = new URL(origin).hostname;
    if (!istBoxHost(host)) return host;
    return host.slice(0, -(BOX_DOMAIN.length + 1)).replace(/-/g, ' ');
  } catch { return ''; }
}

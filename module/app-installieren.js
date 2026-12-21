// app.html — „App für Mitarbeiter" (22.10.2026, onprem O-214). Ziel des QR-Codes aus
// Einstellungen: Die Mitarbeiterin scannt, diese Seite führt sie zum Symbol auf dem
// Startbildschirm. Automatisch anlegen darf keine Webseite ein Symbol (Apple wie
// Google) — Android: ein Knopf (beforeinstallprompt), iPhone: zwei Schritte im
// Teilen-Menü. Kein Service Worker (onprem O-214: Cache-Risiko bei Box-Updates,
// Ops #26 „keine PHI im SW-Cache").
//
// Der Praxisname kommt aus /manifest.json: in der Box liefert api ihn dort
// (routes/manifest.js), im SaaS steht „Praxura" — eine Quelle, keine Abfrage hier.
//
// 29.11.2026 (Konsey mobil-app, Schritt 0): Auf praxura.de selbst gibt es keine Box —
// dort fragt die Seite den Praxis-Code ab ("hafer turm 9") und leitet zur app.html der
// Box weiter. Übersetzung rein lokal (praxis-code.js), keine Abfrage beim Merkez.
import { boxOriginAusCode } from './praxis-code.js?v=20261129';
import { istAndroid } from './praxura-app-bruecke.js?v=20261221pa1';

/**
 * Läuft die Seite auf der Marketing-Domain (keine Box dahinter)? `?finden=1` zum Testen.
 * @param {string} hostname
 * @param {string} [suche]
 * @returns {boolean}
 */
export function istFindenSeite(hostname, suche = '') {
  return hostname === 'praxura.de' || hostname === 'www.praxura.de' || /(?:^|[?&])finden=1(?:&|$)/.test(suche);
}

function findenStarten() {
  zeige('wegFinden');
  zeige('wlanHinweis', false);
  zeige('ohneApp', false);
  zeige('findenPlay', istAndroid());
  const form = document.getElementById('findenForm');
  const feld = /** @type {HTMLInputElement|null} */ (document.getElementById('praxisCode'));
  if (!form || !feld) return;
  feld.addEventListener('input', () => zeige('codeFehler', false));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const origin = boxOriginAusCode(feld.value);
    if (!origin) { zeige('codeFehler'); feld.focus(); return; }
    location.href = origin + '/app.html';
  });
}

/** Welche Anleitung? 'installiert' | 'ios' | 'android' | 'andere'. */
export function plattform({ ua = '', standalone = false, touchPunkte = 0 } = {}) {
  if (standalone) return 'installiert';
  // iPadOS 13+ meldet sich als Mac — erkennbar nur an den Touchpunkten.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPunkte > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'andere';
}

/**
 * Manifest-JSON → Anzeigename; alles Unbrauchbare → „Praxura".
 * @param {{ name?: any } | null | undefined} [manifest]
 * @returns {string}
 */
export function praxisNameAus(manifest) {
  const n = typeof manifest?.name === 'string' ? manifest.name.trim() : '';
  return n || 'Praxura';
}

/**
 * @param {string} id
 * @param {boolean} [an]
 */
function zeige(id, an = true) { const el = document.getElementById(id); if (el) el.hidden = !an; }

async function nameLaden() {
  try {
    const res = await fetch('/manifest.json', { cache: 'no-store' });
    if (res.ok) return praxisNameAus(await res.json());
  } catch { /* Grundname */ }
  return 'Praxura';
}

/** @param {string} name */
function nameSetzen(name) {
  const el = document.getElementById('praxisName');
  if (el) el.textContent = name;
  document.title = name;
  // iOS nimmt den Namen unter dem Symbol aus diesem Meta (bzw. dem Titel).
  document.querySelector('meta[name="apple-mobile-web-app-title"]')?.setAttribute('content', name);
}

// Android: Seite in der Praxura-App einfügen (21.12.2026). Kopiert wird nur diese Adresse.
function linkKopierenVerdrahten() {
  const knopf = document.getElementById('linkKopieren');
  if (!knopf) return;
  const adresse = location.origin + '/app.html';
  knopf.addEventListener('click', async () => {
    try {
      if (!navigator.clipboard || !window.isSecureContext) throw new Error('kein Clipboard');
      await navigator.clipboard.writeText(adresse);
      zeige('linkKopiert');
    } catch {
      window.prompt('Link kopieren:', adresse);
    }
  });
}

export async function start() {
  if (istFindenSeite(location.hostname, location.search)) { findenStarten(); return; }
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)').matches ||
    ('standalone' in navigator && /** @type {any} */ (navigator).standalone === true)
  );
  const art = plattform({
    ua: navigator.userAgent,
    standalone: isStandalone,
    touchPunkte: navigator.maxTouchPoints || 0,
  });
  // Vom Startbildschirm geöffnet: gleich in die Anwendung (dashboard leitet ggf. zum Login).
  if (art === 'installiert') { location.replace('/dashboard.html'); return; }

  nameSetzen(await nameLaden());
  zeige('wegIos', art === 'ios');
  zeige('wegAndere', art === 'andere');

  if (art !== 'android') return;
  zeige('wegAndroid');
  linkKopierenVerdrahten();
  // Box mit eigener CA (tls internal): kein sicherer Kontext → nie ein Install-Angebot.
  if (!window.isSecureContext) { zeige('androidMenue'); zeige('unsicherHinweis'); return; }
  /** @type {any} */
  let angebot = null;
  const knopf = document.getElementById('installKnopf');
  if (!knopf) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    angebot = e;
    knopf.hidden = false;
    zeige('androidMenue', false);
  });
  window.addEventListener('appinstalled', () => {
    knopf.hidden = true;
    zeige('androidMenue', false);
    zeige('installiertMeldung');
  });
  knopf.addEventListener('click', async () => {
    if (!angebot) return;
    angebot.prompt();
    const { outcome } = await angebot.userChoice;
    angebot = null;
    knopf.hidden = true;
    if (outcome !== 'accepted') zeige('androidMenue');
  });
  // Kein Angebot vom Browser (schon installiert, anderer Browser, Kriterien nicht
  // erfüllt): der Weg über das Menü funktioniert trotzdem.
  setTimeout(() => { if (!angebot) zeige('androidMenue'); }, 2500);
}

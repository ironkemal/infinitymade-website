// @ts-check
/**
 * hilfe.js — „Wie geht das?“: Suche + Helfer, der den richtigen Knopf auf dem echten Bildschirm zeigt (31.12.2026).
 *
 * Läuft ganz im Browser (Box und Beta gleich): keine KI, kein Netzaufruf. Die Frage kann einen Patientennamen
 * enthalten → sie wird nirgends gespeichert, geloggt oder an den Support weitergereicht.
 * Der Helfer drückt nie selbst: Der Rahmen lässt Klicks durch, die Person bedient den echten Knopf.
 */
import { HILFE_THEMEN, sucheHilfe } from './hilfe-themen.js?v=20261231ak2';

/** @typedef {import('./hilfe-themen.js').HilfeThema} HilfeThema */

const inLeiste = (/** @type {string} */ p) => !!document.querySelector(`#sidebarNav .sidebar-item[data-panel="${p}"]`);
const amHandy = () => !!document.documentElement.dataset.pxMobil;
/** Schritte für dieses Gerät. @param {HilfeThema} t */
export const schritteFuer = (t, mobil = amHandy()) => (mobil && t.schritteMobil) || t.schritte;

/** Themen, deren Bereich diese Person überhaupt hat. @param {{ istKutu: boolean, hat: (panel: string) => boolean }} o */
export function erlaubteThemen({ istKutu, hat }) {
  return /** @type {HilfeThema[]} */ (HILFE_THEMEN).filter((t) => (!t.nurKutu || istKutu) && (!t.panel || hat(t.panel)) && (!t.einstellung || hat('settings')));
}

/** Erstes wirklich sichtbares Element (mit `enthaelt` nur eines mit diesem Text). @param {string | undefined} selektor @param {string} [enthaelt] @returns {HTMLElement | null} */
function sichtbar(selektor, enthaelt = '') {
  if (!selektor) return null;
  for (const e of document.querySelectorAll(selektor)) {
    if (e.getClientRects().length && (e.textContent || '').includes(enthaelt) && getComputedStyle(e).visibility !== 'hidden') return /** @type {HTMLElement} */ (e);
  }
  return null;
}

/** @param {string} tag @param {string} klasse @param {string} [text] */
function bau(tag, klasse, text) {
  const e = document.createElement(tag); e.className = klasse;
  if (text !== undefined) e.textContent = text;
  if (e instanceof HTMLButtonElement) e.type = 'button';
  return e;
}

/** @type {(() => void) | null} */
let beendeLauf = null;

/** @param {HilfeThema} thema @param {{ zurListe: () => void, zumSupport: () => void }} o */
export async function starteHelfer(thema, { zurListe, zumSupport }) {
  beendeLauf?.();
  const w = /** @type {any} */ (window);
  if (thema.einstellung) await w.gehZuEinstellung?.(thema.einstellung);
  else if (thema.panel) {
    await w.switchPanel?.(thema.panel);
    // Abgebrochen (ungespeicherte Eingaben behalten) → nichts zeigen, was nicht da ist.
    if (!document.getElementById(`panel-${thema.panel}`)?.classList.contains('active')) return;
  }

  let nr = 0, bild = 0, fehltSeit = 0;
  /** @type {HTMLElement | null} */ let gezeigt = null;
  const rahmen = bau('div', 'hilfe-rahmen'); rahmen.hidden = true; rahmen.setAttribute('aria-hidden', 'true');
  const karte = bau('section', 'hilfe-karte'); karte.setAttribute('role', 'dialog'); karte.setAttribute('aria-label', `Hilfe: ${thema.titel}`);
  const kopf = bau('div', 'hilfe-karte-kopf');
  const zaehler = bau('span', 'hilfe-zaehler');
  const zu = bau('button', 'hilfe-zu', '✕'); zu.setAttribute('aria-label', 'Hilfe beenden');
  kopf.append(zaehler, zu);
  const text = bau('p', 'hilfe-text'); text.setAttribute('aria-live', 'polite'); text.tabIndex = -1;
  const tipp = bau('p', 'hilfe-tipp');
  const fehlt = bau('p', 'hilfe-tipp');
  const fuss = bau('div', 'hilfe-fuss');
  const zurueck = bau('button', 'btn-ghost', 'Zurück'), weiter = bau('button', 'btn-primary', 'Weiter');
  fuss.append(zurueck, weiter);
  const ende = bau('div', 'hilfe-fuss hilfe-ende'), support = bau('button', 'hilfe-link', 'Klappt nicht? Support fragen');
  ende.append(support);
  karte.append(kopf, text, tipp, fehlt, fuss, ende);
  document.body.append(rahmen, karte);

  const schritte = schritteFuer(thema);
  const schritt = () => schritte[nr];
  const beende = () => {
    cancelAnimationFrame(bild); document.removeEventListener('click', klick, true);
    rahmen.remove(); karte.remove(); if (beendeLauf === beende) beendeLauf = null;
  };
  beendeLauf = beende;

  const zeichne = (fokus = true) => {
    const s = schritt(), letzter = nr === schritte.length - 1;
    zaehler.textContent = `Schritt ${nr + 1} von ${schritte.length}`;
    text.textContent = s.text;
    tipp.textContent = s.tipp || ''; tipp.hidden = !s.tipp;
    fehlt.hidden = true; fehltSeit = 0; gezeigt = null;
    zurueck.textContent = nr ? 'Zurück' : 'Andere Frage';
    weiter.textContent = letzter ? 'Fertig' : 'Weiter';
    ende.hidden = !letzter;
    if (fokus) text.focus({ preventScroll: true });
  };
  const vor = (fokus = true) => { if (nr >= schritte.length - 1) beende(); else { nr++; zeichne(fokus); } };

  /** Klick auf den gezeigten Knopf = Schritt erledigt; der Klick selbst läuft normal weiter. @param {MouseEvent} ev */
  function klick(ev) {
    if (!gezeigt || !(ev.target instanceof Node) || !gezeigt.contains(ev.target) || !gezeigt.matches('button, a, summary')) return;
    // Letzter Schritt bleibt stehen: Speichern kann noch eine Meldung zeigen.
    if (nr < schritte.length - 1) setTimeout(() => { if (beendeLauf === beende) vor(false); }, 0);
  }
  document.addEventListener('click', klick, true);
  zu.addEventListener('click', beende);
  weiter.addEventListener('click', () => vor());
  zurueck.addEventListener('click', () => { if (nr) { nr--; zeichne(); } else { beende(); zurListe(); } });
  support.addEventListener('click', () => { beende(); zumSupport(); });
  karte.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); beende(); } });

  // Der Rahmen folgt dem Knopf (Scrollen, Nachladen, Fenster, das erst nach dem Klick aufgeht).
  const folge = () => {
    const wahl = schritt().ziel, ziel = sichtbar(wahl, schritt().zielText);
    // Ein modales <dialog> (Blatt am Handy) sperrt alles außerhalb → Karte zieht hinein und danach wieder heraus.
    const heim = [...document.querySelectorAll('dialog:modal')].pop() || document.body;
    if (karte.parentElement !== heim) heim.append(rahmen, karte);
    if (ziel) {
      if (ziel !== gezeigt) { gezeigt = ziel; ziel.scrollIntoView({ block: 'center', inline: 'nearest' }); }
      const r = ziel.getBoundingClientRect(), p = 6;
      rahmen.hidden = false;
      Object.assign(rahmen.style, { left: `${r.left - p}px`, top: `${r.top - p}px`, width: `${r.width + 2 * p}px`, height: `${r.height + 2 * p}px` });
      platziere(r); fehlt.hidden = true; fehltSeit = 0;
    } else {
      rahmen.hidden = true; gezeigt = null; platziere(null);
      if (wahl) {
        fehltSeit ||= performance.now();
        if (fehlt.hidden && performance.now() - fehltSeit > 2500) {
          fehlt.textContent = thema.nurInhaber
            ? 'Sie sehen die Stelle nicht? Dann darf das in Ihrer Praxis nur die Inhaberin oder der Inhaber. Sonst gehen Sie einen Schritt zurück.'
            : 'Die Stelle ist gerade nicht zu sehen. Gehen Sie einen Schritt zurück und versuchen Sie es noch einmal.';
          fehlt.hidden = false;
        }
      }
    }
    bild = requestAnimationFrame(folge);
  };
  /** Karte neben den Knopf, nie darüber. @param {DOMRect | null} r */
  function platziere(r) {
    const b = karte.offsetWidth, h = karte.offsetHeight, vw = innerWidth, vh = innerHeight, a = 16;
    let x = vw - b - a, y = vh - h - a;
    if (vw < 600) { x = (vw - b) / 2; y = (r ? r.top + r.height / 2 > vh / 2 : karte.parentElement !== document.body) ? a : vh - h - a; }
    else if (r) {
      x = Math.min(Math.max(a, r.left), vw - b - a);
      if (r.bottom + a + h < vh) y = r.bottom + a;
      else if (r.top - a - h > 0) y = r.top - a - h;
      else { y = Math.max(a, vh - h - a); x = r.left - b - a > 0 ? r.left - b - a : Math.min(r.right + a, vw - b - a); }
    }
    karte.style.left = `${x}px`; karte.style.top = `${y}px`;
  }
  zeichne(); folge();
}

/** @param {{ istKutu?: boolean, zumSupport?: () => void }} [o] */
export function oeffneHilfe({ istKutu = false, zumSupport = () => {} } = {}) {
  beendeLauf?.();
  document.getElementById('hilfeDialog')?.remove();
  const d = /** @type {HTMLDialogElement} */ (document.createElement('dialog'));
  d.id = 'hilfeDialog'; d.className = 'hilfe-dialog'; d.setAttribute('aria-labelledby', 'hilfeTitel');
  const kopf = bau('div', 'hilfe-karte-kopf'), titel = bau('h2', '', 'Wobei brauchen Sie Hilfe?'); titel.id = 'hilfeTitel';
  const zu = bau('button', 'hilfe-zu', '✕'); zu.setAttribute('aria-label', 'Schließen');
  kopf.append(titel, zu);
  const feld = document.createElement('input');
  Object.assign(feld, { type: 'text', id: 'hilfeSuche', className: 'form-input', placeholder: 'z. B. Drucker druckt nicht', autocomplete: 'off' });
  feld.setAttribute('aria-label', 'Frage oder Stichwort');
  const stand = bau('p', 'hilfe-stand'); stand.setAttribute('role', 'status');
  const liste = bau('div', 'hilfe-liste');
  const support = bau('button', 'hilfe-link', 'Nichts dabei? Support fragen');
  d.append(kopf, feld, stand, liste, support);
  const schliesse = () => d.close();
  const themen = erlaubteThemen({ istKutu, hat: inLeiste });
  const zeichne = () => {
    const treffer = /** @type {HilfeThema[]} */ (sucheHilfe(feld.value, themen));
    stand.textContent = !feld.value.trim() ? 'Häufige Fragen' : treffer.length ? 'Meinen Sie das?' : 'Dazu haben wir noch keine Anleitung. Versuchen Sie ein anderes Wort oder fragen Sie den Support.';
    liste.replaceChildren(...treffer.map((t) => {
      const b = bau('button', 'hilfe-eintrag', t.titel); b.dataset.hilfe = t.id;
      if (t.nurInhaber) b.append(bau('span', 'hilfe-marke', 'Inhaber'));
      b.addEventListener('click', () => { schliesse(); void starteHelfer(t, { zurListe: () => oeffneHilfe({ istKutu, zumSupport }), zumSupport }); });
      return b;
    }));
  };
  feld.addEventListener('input', zeichne);
  feld.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && feld.value.trim()) { ev.preventDefault(); /** @type {HTMLElement | null} */ (liste.querySelector('button'))?.click(); } });
  zu.addEventListener('click', schliesse);
  support.addEventListener('click', () => { schliesse(); zumSupport(); });
  d.addEventListener('click', (ev) => { if (ev.target === d) schliesse(); });
  d.addEventListener('close', () => d.remove());
  zeichne();
  document.body.append(d); d.showModal(); feld.focus();
}

/** Knopf „Hilfe“ in der Kopfleiste und oben im Support-Bereich. @param {{ istKutu?: boolean, zeigeSupport?: () => void }} [o] */
export function montiereHilfe({ istKutu = false, zeigeSupport = () => {} } = {}) {
  const zumSupport = () => { void Promise.resolve(/** @type {any} */ (window).switchPanel?.('feedback')).then(zeigeSupport); };
  const auf = () => oeffneHilfe({ istKutu, zumSupport });
  const thema = document.getElementById('themeToggle');
  if (thema && !document.getElementById('hilfeKnopf')) {
    const k = bau('button', 'hilfe-knopf', '?'); k.id = 'hilfeKnopf'; k.title = 'Hilfe: Wie geht das?'; k.setAttribute('aria-label', 'Hilfe: Wie geht das?');
    k.addEventListener('click', auf); thema.before(k);
  }
  const kopf = document.querySelector('#panel-feedback .panel-header');
  if (kopf && !document.getElementById('supHilfeBtn')) {
    const k = bau('button', 'btn-primary btn-sm', 'Wie geht das?'); k.id = 'supHilfeBtn';
    k.addEventListener('click', auf); kopf.append(k);
  }
}

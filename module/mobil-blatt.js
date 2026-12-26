/**
 * mobil-blatt.js — ein Blatt, das am Handy von unten hereinfährt („+“, Profil, Kalenderansicht, Person).
 *
 * Natives <dialog> mit showModal(): Fokus bleibt darin, Escape schließt, der Rest der Seite ist gesperrt
 * und der Fokus kehrt danach zum Auslöser zurück. Es ist immer nur ein Blatt offen.
 * Wichtig: Ein modaler <dialog> liegt über ALLEM, auch über #confirmModal und den Meldungen. Darum
 * schließt jede Zeile zuerst das Blatt und handelt danach (Ausnahme: `bleibt`, z. B. Hell/Dunkel).
 */

const HAKEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const PFEIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5.5 6.5 6.5L9 18.5"/></svg>';
const KREUZ = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
/** Ab dieser Strecke (px) oder Geschwindigkeit (px/ms) gilt Ziehen nach unten als Schließen. */
const ZIEH_WEG = 96, ZIEH_TEMPO = 0.6;

/** Reine Hilfe (testbar): schließt diese Ziehbewegung das Blatt? */
export function ziehenSchliesst(weg, dauerMs) {
  if (weg <= 8) return false;
  return weg > ZIEH_WEG || weg / Math.max(1, dauerMs) > ZIEH_TEMPO;
}

/** @type {{ dialog: HTMLDialogElement, schliesse: (danach?: () => void) => void } | null} */
let offen = null;

/** Ist ein Blatt offen? */
export const blattOffen = () => !!offen;
/** Offenes Blatt schließen (z. B. Zurück-Taste). @returns {boolean} ob eines offen war */
export function schliesseBlatt() {
  if (!offen) return false;
  offen.schliesse();
  return true;
}

/**
 * Baut eine Zeile: Symbol, Text, optional zweite Zeile, optional Haken/Schalter rechts.
 * @param {{ text: string, zusatz?: string, symbol?: string, gewaehlt?: boolean, schalter?: boolean, wert?: string, weiter?: boolean, art?: 'gefahr', bleibt?: boolean, tun?: () => unknown }} o
 *   `weiter`: Pfeil rechts, die Zeile führt auf eine Seite; `wert`: kurzer Wert davor. Außerhalb eines Blatts löst die Zeile `tun` selbst aus.
 */
export function baueSeitenzeile(o) {
  const zeile = baueZeile(o);
  zeile.addEventListener('click', () => { void o.tun?.(); });
  return zeile;
}
/** @param {Parameters<typeof baueSeitenzeile>[0]} o */
function baueZeile(o) {
  const knopf = document.createElement('button');
  knopf.type = 'button';
  knopf.className = 'px-blatt-zeile' + (o.art === 'gefahr' ? ' px-blatt-zeile--gefahr' : '');
  if (o.symbol) {
    const symbol = document.createElement('span');
    symbol.className = 'px-blatt-symbol';
    symbol.innerHTML = o.symbol;
    knopf.append(symbol);
  }
  const text = document.createElement('span');
  text.className = 'px-blatt-text';
  text.append(o.text);
  if (o.zusatz) {
    const zusatz = document.createElement('small');
    zusatz.textContent = o.zusatz;
    text.append(zusatz);
  }
  knopf.append(text);
  if (o.wert) { const w = document.createElement('span'); w.className = 'px-blatt-wert'; w.textContent = o.wert; knopf.append(w); }
  if (o.weiter) knopf.insertAdjacentHTML('beforeend', `<span class="px-blatt-weiter">${PFEIL}</span>`);
  if (o.gewaehlt !== undefined) {
    knopf.setAttribute('aria-pressed', String(o.gewaehlt));
    if (o.gewaehlt) knopf.insertAdjacentHTML('beforeend', `<span class="px-blatt-haken">${HAKEN}</span>`);
  }
  if (o.schalter !== undefined) {
    knopf.setAttribute('role', 'switch');
    knopf.setAttribute('aria-checked', String(o.schalter));
    knopf.insertAdjacentHTML('beforeend', '<span class="px-blatt-schalter" aria-hidden="true"></span>');
  }
  return knopf;
}

/**
 * Öffnet ein Blatt.
 * @param {{ titel: string, klasse?: string, fuellen: (api: {
 *   inhalt: HTMLElement,
 *   gruppe: (titel?: string) => HTMLElement,
 *   zeile: (ziel: HTMLElement, o: Parameters<typeof baueZeile>[0]) => HTMLButtonElement,
 *   schliesse: (danach?: () => void) => void }) => void }} o
 */
export function oeffneBlatt({ titel, klasse = '', fuellen }) {
  schliesseBlatt();
  const dialog = document.createElement('dialog');
  dialog.className = `px-blatt ${klasse}`.trim();
  dialog.setAttribute('aria-labelledby', 'pxBlattTitel');
  dialog.innerHTML = `<div class="px-blatt-kopf"><span class="px-blatt-griff" aria-hidden="true"></span><h2 id="pxBlattTitel" tabindex="-1"></h2><button type="button" class="px-blatt-zu" aria-label="Schließen">${KREUZ}</button></div><div class="px-blatt-inhalt"></div>`;
  const kopf = /** @type {HTMLElement} */ (dialog.querySelector('.px-blatt-kopf'));
  const ueberschrift = /** @type {HTMLElement} */ (dialog.querySelector('h2'));
  const inhalt = /** @type {HTMLElement} */ (dialog.querySelector('.px-blatt-inhalt'));
  ueberschrift.textContent = titel;

  let zu = false;
  const schliesse = (/** @type {(() => void) | undefined} */ danach) => {
    if (zu) return;
    zu = true;
    if (offen?.dialog === dialog) offen = null;
    const ende = () => { dialog.close(); dialog.remove(); };
    if (danach) { ende(); danach(); return; }   // Es geht woanders weiter: ohne Ausblenden, sonst wartet der Tipp.
    dialog.dataset.zu = '';
    const dauer = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160;
    setTimeout(ende, dauer);
  };

  dialog.querySelector('.px-blatt-zu')?.addEventListener('click', () => schliesse());
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); schliesse(); });
  // Der Browser darf ein zweites Escape ohne `cancel` durchsetzen: dann hier aufräumen.
  dialog.addEventListener('close', () => { zu = true; if (offen?.dialog === dialog) offen = null; dialog.remove(); });
  // Tipp neben das Blatt: Ziel ist dann der <dialog> selbst, sein Inhalt füllt ihn sonst ganz aus.
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right) schliesse();
  });

  // Ziehen am Kopf nach unten (touch-action: none in design/mobil.css).
  let start = /** @type {{ y: number, t: number } | null} */ (null);
  kopf.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || (e.target instanceof Element && e.target.closest('button'))) return;
    start = { y: e.clientY, t: e.timeStamp };
    kopf.setPointerCapture?.(e.pointerId);
  });
  kopf.addEventListener('pointermove', (e) => { if (start) dialog.style.translate = `0 ${Math.max(0, e.clientY - start.y)}px`; });
  const loslassen = (/** @type {PointerEvent} */ e) => {
    if (!start) return;
    const weg = e.type === 'pointercancel' ? 0 : e.clientY - start.y, dauer = e.timeStamp - start.t;
    start = null;
    if (ziehenSchliesst(weg, dauer)) schliesse(); else dialog.style.translate = '';
  };
  kopf.addEventListener('pointerup', loslassen);
  kopf.addEventListener('pointercancel', loslassen);

  fuellen({
    inhalt, schliesse,
    gruppe(name) {
      const g = document.createElement('div');
      g.className = 'px-blatt-gruppe';
      if (name) {
        g.setAttribute('role', 'group'); g.setAttribute('aria-label', name);
        const h = document.createElement('p'); h.className = 'px-blatt-gruppentitel'; h.textContent = name; inhalt.append(h);
      }
      inhalt.append(g);
      return g;
    },
    zeile(ziel, eintrag) {
      const knopf = baueZeile(eintrag);
      knopf.addEventListener('click', () => {
        if (eintrag.bleibt) { eintrag.tun?.(); return; }
        schliesse(() => { void eintrag.tun?.(); });
      });
      ziel.append(knopf);
      return knopf;
    },
  });
  document.body.append(dialog);
  offen = { dialog, schliesse };
  dialog.showModal();
  ueberschrift.focus({ preventScroll: true });   // Titel zuerst vorlesen, kein Rahmen um die erste Zeile
}

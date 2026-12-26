/**
 * mobil-shell.js — die Handy-Ansicht: Leiste unten, schlanker Kopf, Menü als Seite (Kemal 25.12.2026).
 *
 * Gilt am Telefon und am hochkant gehaltenen Tablet (module/mobil-lage.js), nur im neuen Design.
 * Unten: Heute · Kalender · + · Patienten · Menü. Oben: Seitentitel mit Standort, Suche, Profil.
 *
 * Nichts davon ist eine zweite Logik: Jeder Knopf löst das Original aus, das hier nur ausgeblendet ist.
 *   Reiter          → Eintrag in #sidebarNav (Rechte, Plan und Rückfragen bleiben in switchPanel)
 *   Menü            → #hamburger (Schublade; design/mobil.css zeigt sie als ganze Seite)
 *   „+“             → neuAktionen() aus module/kopf-neu.js
 *   Profil/Standort → #bizSwitcherMenu, #themeToggle, #einrichtungRing, #topbarAdminLink, #praxisWechseln, #logoutBtn
 * Fehlt jemandem ein Bereich, steht er nicht in #sidebarNav und damit auch nicht unten; ein anderer rückt nach.
 */
import { liesMobilArt, mobilJetzt } from './mobil-lage.js?v=20261225mo1';
import { oeffneBlatt, schliesseBlatt } from './mobil-blatt.js?v=20261226tm1';
import { verdrahteMobilZurueck } from './mobil-zurueck.js?v=20261226tm1';
import { neuAktionen } from './kopf-neu.js?v=20261226rx1';
import { panelName } from './zurueck-navigation.js?v=20261225sa2';

const SVG = (/** @type {string} */ pfad) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfad}</svg>`;
const SYMBOL = {
  overview: SVG('<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/><path d="M9.5 20.5V14h5v6.5"/>'),
  calendar: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
  kunden: SVG('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.6a6.5 6.5 0 0 1 3.5 5.4"/>'),
  verordnungen: SVG('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
  notizen: SVG('<path d="M5 4h14v11l-5 5H5z"/><path d="M14 20v-5h5M9 9h6M9 13h3"/>'),
  fahrtenbuch: SVG('<path d="M4 16v-4l2-5h12l2 5v4z"/><circle cx="7.5" cy="16.5" r="1.8"/><circle cx="16.5" cy="16.5" r="1.8"/><path d="M4 12h16"/>'),
  menue: SVG('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  standort: SVG('<path d="M12 21s7-6.1 7-11.5a7 7 0 0 0-14 0C5 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  dunkel: SVG('<path d="M20 13.5A8 8 0 1 1 10.5 4 6.5 6.5 0 0 0 20 13.5z"/>'),
  einrichtung: SVG('<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.4 2.4 4.6-5"/>'),
  einstellungen: SVG('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  admin: SVG('<path d="M12 21s7-3.5 7-9V6l-7-3-7 3v6c0 5.5 7 9 7 9z"/>'),
  praxen: SVG('<path d="M7 4 3.5 7.5 7 11M3.5 7.5H16M17 13l3.5 3.5L17 20M20.5 16.5H8"/>'),
  abmelden: SVG('<path d="M10 20.5H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2h4M15.5 16l4-4-4-4M19.5 12H9.5"/>'),
};
/** Kurze Namen für unten und den Titel; alles andere heißt wie im Menü. @type {Record<string, string>} */
const NAME = { overview: 'Heute', calendar: 'Kalender', kunden: 'Patienten', verordnungen: 'Verordn.', notizen: 'Notizen', fahrtenbuch: 'Fahrten' };
/** @type {Record<string, string>} */
const TITEL = { overview: 'Heute', calendar: 'Kalender' };
const WUNSCH = ['overview', 'calendar', 'kunden'];
const ERSATZ = ['verordnungen', 'notizen', 'fahrtenbuch'];

/**
 * Reine Hilfe (testbar): welche drei Bereiche stehen unten?
 * @param {(panel: string) => boolean} erlaubt
 */
export function leistenPlan(erlaubt) {
  const da = WUNSCH.filter(erlaubt);
  for (const p of ERSATZ) if (da.length < WUNSCH.length && erlaubt(p)) da.push(p);
  return da;
}

const $ = (/** @type {string} */ id) => document.getElementById(id);
const navEintrag = (/** @type {string} */ panel) => /** @type {HTMLElement | null} */ (document.querySelector(`#sidebarNav .sidebar-item[data-panel="${panel}"]:not([hidden])`));
/** Vom Original selbst freigeschaltet? (inline display / hidden — nicht das, was unser CSS ausblendet) */
const frei = (/** @type {HTMLElement | null} */ el) => !!el && !el.hidden && el.style.display !== 'none';
const menueOffen = () => !!$('sidebar')?.classList.contains('open');
const standorte = () => (frei($('bizSwitcher')) ? /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#bizSwitcherMenu .biz-switcher-item')]) : []);
const standortName = () => (frei($('bizSwitcher')) ? $('bizSwitcherCurrent') : $('bizName'))?.textContent?.trim() || '';

/** @type {{ aktualisieren: () => void } | null} */
let instanz = null;
/** Titel einer Unterseite (z. B. eine Person im Team): gilt nur, solange dieser Bereich offen ist. */
let unterseite = { panel: '', titel: '', unter: '' };
/** @param {string} panel @param {string} titel leer = wieder der Name des Bereichs @param {string} [unter] zweite Zeile statt des Standorts */
export function setzeSeitentitel(panel, titel, unter = '') {
  if (!titel && unterseite.panel !== panel) return;
  if (unterseite.titel === titel && unterseite.unter === unter && unterseite.panel === (titel ? panel : '')) return;
  unterseite = { panel: titel ? panel : '', titel, unter };
  instanz?.aktualisieren();
}

/**
 * Einmal nach der Shell einhängen (module/shell-ansicht.js).
 * @param {{ aktiv: () => boolean, name: () => string, verlassenErlaubt?: () => Promise<boolean>, nachWechsel?: () => void }} k
 */
export function montiereMobil(k) {
  if (instanz) return instanz;
  const html = document.documentElement, app = $('app');
  const links = document.querySelector('.topbar .topbar-left'), rechts = document.querySelector('.topbar .topbar-right');
  if (!app || !links || !rechts) return null;

  // ── Kopf: Titel + Standort ──
  const titel = document.createElement('button');
  titel.type = 'button'; titel.className = 'px-mobil-titel';
  titel.innerHTML = '<span class="px-mobil-seite"></span><span class="px-mobil-ort"><span></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg></span>';
  const seite = /** @type {HTMLElement} */ (titel.querySelector('.px-mobil-seite')), ort = /** @type {HTMLElement} */ (titel.querySelector('.px-mobil-ort > span'));
  $('pxGlobalBackBtn')?.after(titel);
  titel.addEventListener('click', () => (standorte().length > 1 ? oeffneStandorte() : oeffneProfil()));

  // ── Leiste unten ──
  const leiste = document.createElement('nav');
  leiste.className = 'px-mobil-leiste'; leiste.setAttribute('aria-label', 'Hauptbereiche');
  leiste.inert = !!(/** @type {HTMLElement | null} */ (document.querySelector('#app > header.topbar'))?.inert);   // Kiosk schon an (module/kiosk.js)
  app.append(leiste);
  let gebaut = '';
  const knopf = (/** @type {string} */ id, /** @type {string} */ symbol, /** @type {string} */ text) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'px-mobil-reiter'; b.dataset.ziel = id;
    b.innerHTML = `<span class="px-mobil-symbol">${symbol}</span><span class="px-mobil-wort"></span>`;
    /** @type {HTMLElement} */ (b.lastElementChild).textContent = text;
    return b;
  };
  function baueLeiste() {
    const plan = leistenPlan((p) => !!navEintrag(p)), plus = neuAktionen().length > 0;
    const zeichen = plan.join() + plus;
    if (zeichen === gebaut) return;
    gebaut = zeichen;
    html.dataset.pxUnten = plan.join(' ');
    const teile = plan.map((p) => knopf(p, SYMBOL[/** @type {'overview'} */ (p)], NAME[p]));
    if (plus) {
      const b = knopf('plus', SYMBOL.plus, 'Neu');
      b.classList.add('px-mobil-plus'); b.setAttribute('aria-label', 'Neu anlegen'); b.setAttribute('aria-haspopup', 'dialog');
      teile.splice(Math.min(2, teile.length), 0, b);
    }
    const menue = knopf('menue', SYMBOL.menue, 'Menü');
    menue.id = 'pxMobilMenue'; menue.setAttribute('aria-controls', 'sidebar'); menue.setAttribute('aria-expanded', 'false');
    menue.insertAdjacentHTML('beforeend', '<span class="px-mobil-zahl" hidden></span>');
    teile.push(menue);
    leiste.replaceChildren(...teile);
    leiste.style.setProperty('--px-reiter', String(teile.length));
  }
  leiste.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('[data-ziel]')) : null;
    if (!b || !k.aktiv()) return;
    const ziel = b.dataset.ziel || '';
    if (ziel === 'plus') { oeffneNeu(); return; }
    if (ziel === 'menue') { $('hamburger')?.click(); return; }
    if (html.dataset.pxPanel === ziel) {
      if (menueOffen()) $('sidebarOverlay')?.click();
      else $('mainArea')?.scrollTo({ top: 0, behavior: 'smooth' });   // zweiter Tipp: nach oben
      return;
    }
    navEintrag(ziel)?.click();
  });

  // ── Blätter ──
  function oeffneNeu() {
    if (menueOffen()) $('sidebarOverlay')?.click();
    oeffneBlatt({ titel: 'Neu anlegen', fuellen: ({ gruppe, zeile }) => {
      const g = gruppe();
      for (const a of neuAktionen()) zeile(g, { text: a.text, symbol: a.symbol, tun: a.tun });
    } });
  }
  /** Lädt die Seite neu bzw. meldet ab: vorher dieselbe Rückfrage wie beim Seitenwechsel. */
  const nachRueckfrage = async (/** @type {() => void} */ tun) => { if (!k.verlassenErlaubt || await k.verlassenErlaubt()) tun(); };
  function standortZeilen(/** @type {Parameters<Parameters<typeof oeffneBlatt>[0]['fuellen']>[0]} */ { gruppe, zeile }, /** @type {string | undefined} */ name) {
    const g = gruppe(name);
    for (const s of standorte()) {
      const hier = s.getAttribute('aria-selected') === 'true';
      zeile(g, { text: s.querySelector('span')?.textContent?.trim() || '', zusatz: s.querySelector('.biz-switcher-item-meta')?.textContent || undefined,
        symbol: SYMBOL.standort, gewaehlt: hier, tun: () => { if (!hier) void nachRueckfrage(() => s.click()); } });
    }
    const neu = $('bizSwitcherAdd');
    if (neu) zeile(g, { text: 'Neuen Standort hinzufügen', symbol: SYMBOL.plus, tun: () => neu.click() });
  }
  const oeffneStandorte = () => oeffneBlatt({ titel: 'Standort wählen', fuellen: (api) => standortZeilen(api, undefined) });
  function oeffneProfil() {
    oeffneBlatt({ titel: k.name() || 'Profil', klasse: 'px-blatt--profil', fuellen: (api) => {
      const { gruppe, zeile } = api;
      if (standorte().length > 1 || $('bizSwitcherAdd')) standortZeilen(api, 'Standort');
      else if (standortName()) { const p = document.createElement('p'); p.className = 'px-blatt-unter'; p.textContent = standortName(); api.inhalt.append(p); }
      const g = gruppe();
      const ring = $('einrichtungRing');
      if (frei(ring)) zeile(g, { text: 'Einrichtung abschließen', zusatz: ring?.querySelector('.einrichtung-ring-text')?.textContent?.trim() || undefined, symbol: SYMBOL.einrichtung,
        tun: () => setTimeout(() => ring?.click()) });   // nach dem Tipp, sonst schließt der Außenklick des Rings es gleich wieder
      const einstellungen = navEintrag('settings');
      if (einstellungen) zeile(g, { text: 'Einstellungen', symbol: SYMBOL.einstellungen, tun: () => navEintrag('settings')?.click() });
      const dunkel = zeile(g, { text: 'Dunkles Design', symbol: SYMBOL.dunkel, schalter: html.dataset.theme === 'dark', bleibt: true,
        tun: () => { $('themeToggle')?.click(); dunkel.setAttribute('aria-checked', String(html.dataset.theme === 'dark')); } });
      const admin = /** @type {HTMLAnchorElement | null} */ ($('topbarAdminLink'));
      if (frei(admin)) zeile(g, { text: 'Admin', symbol: SYMBOL.admin, tun: () => admin?.click() });
      const ende = gruppe();
      if ($('praxisWechseln')) zeile(ende, { text: 'Andere Praxis öffnen', symbol: SYMBOL.praxen, tun: () => $('praxisWechseln')?.click() });
      zeile(ende, { text: 'Abmelden', symbol: SYMBOL.abmelden, art: 'gefahr', tun: () => void nachRueckfrage(() => $('logoutBtn')?.click()) });
    } });
  }
  // Der Profilknopf öffnet hier das Blatt statt des kleinen Menüs (module/kopf-profil.js).
  rechts.addEventListener('click', (e) => {
    if (!mobilJetzt() || !(e.target instanceof Element) || !e.target.closest('.px-profil')) return;
    e.stopImmediatePropagation(); e.preventDefault();
    oeffneProfil();
  }, true);

  // ── Tastatur offen: Leiste weg, sonst steht sie über der Tastatur und nimmt dem Formular den Platz. ──
  let ruhehoehe = window.innerHeight;
  const tippt = () => {
    const el = document.activeElement;
    const feld = el instanceof HTMLElement && el.matches('input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, [contenteditable="true"]');
    if (!feld) ruhehoehe = window.innerHeight;
    html.toggleAttribute('data-px-tippt', !!feld && ruhehoehe - window.innerHeight > 120);
  };
  document.addEventListener('focusout', () => setTimeout(tippt, 80));

  function aktualisieren() {
    const art = k.aktiv() ? liesMobilArt() : null, war = mobilJetzt();
    if (art) html.dataset.pxMobil = art; else delete html.dataset.pxMobil;
    leiste.hidden = titel.hidden = !art;
    if (war !== art) {
      if (!art) schliesseBlatt();
      if (menueOffen()) $('sidebarOverlay')?.click();
      k.nachWechsel?.();
    }
    if (!art) return;
    baueLeiste();
    const panel = html.dataset.pxPanel || 'overview', offen = menueOffen();
    const eigener = leiste.querySelector(`[data-ziel="${panel}"]`);
    for (const b of leiste.querySelectorAll('.px-mobil-reiter')) {
      const an = offen || !eigener ? b.id === 'pxMobilMenue' : b === eigener;
      b.classList.toggle('ist-an', an);
      if (an && b.id !== 'pxMobilMenue') b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    const plakette = $('anfragenNavBadge'), zahl = /** @type {HTMLElement | null} */ (leiste.querySelector('.px-mobil-zahl'));
    const text = plakette && plakette.style.display !== 'none' ? plakette.textContent?.trim() || '' : '';
    if (zahl && zahl.textContent !== text) zahl.textContent = text;
    if (zahl) zahl.hidden = !text;
    $('pxMobilMenue')?.setAttribute('aria-label', text ? `Menü, ${text} offene Anfragen` : 'Menü');
    const eigen = !offen && unterseite.panel === panel ? unterseite : null;
    const name = offen ? 'Menü' : eigen?.titel || TITEL[panel] || navEintrag(panel)?.querySelector('span:not(.icon):not(.nav-badge)')?.textContent?.trim() || panelName(panel);
    if (seite.textContent !== name) seite.textContent = name;
    const zweite = eigen?.unter || standortName();
    if (ort.textContent !== zweite) ort.textContent = zweite;
    titel.toggleAttribute('data-wahl', !eigen?.unter && standorte().length > 1);
    const reiter = /** @type {HTMLElement | null} */ (document.querySelector('.ar-reiter[aria-current]')), reihe = reiter?.parentElement;
    if (reiter && reihe) reihe.scrollLeft = reiter.offsetLeft - (reihe.clientWidth - reiter.offsetWidth) / 2;   // aktiven Abrechnungs-Reiter ins Bild
    html.toggleAttribute('data-px-reiterseite', !!eigener || offen);   // oberste Ebene: Zurück-Pfeil nur bei offenem Detail
  }
  // Suche aus dem Menü heraus: Menü zuerst zu, sonst läge es nach dem Treffer noch offen darunter.
  document.querySelector('.px-suche-knopf')?.addEventListener('click', () => { if (mobilJetzt() && menueOffen()) $('sidebarOverlay')?.click(); }, true);
  let geplant = false;
  const plane = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; aktualisieren(); }); } };
  window.addEventListener('resize', () => { tippt(); plane(); });
  window.screen?.orientation?.addEventListener?.('change', plane);
  // Praxisname, Standortliste und Anfragenzahl kommen nach dem Laden.
  const spaeter = new MutationObserver(plane);
  for (const id of ['bizName', 'bizSwitcher']) { const el = $(id); if (el) spaeter.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] }); }
  const nav = $('sidebarNav');
  if (nav) spaeter.observe(nav, { childList: true, subtree: true, characterData: true });
  verdrahteMobilZurueck(() => !!mobilJetzt());
  instanz = { aktualisieren };
  aktualisieren();
  return instanz;
}

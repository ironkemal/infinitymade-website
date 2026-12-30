/**
 * kalender-mobil.js — der Terminkalender am Handy (Kemal 25.12.2026): ein Tag, darüber die Woche als Streifen.
 *
 * Kopf in zwei Zeilen statt vier: Monat (öffnet die Monatsansicht) · Heute · Person · Ansicht, darunter Mo–So.
 * Tipp auf einen Tag öffnet ihn; Wischen im Raster = ein Tag, Wischen im Streifen = eine Woche.
 * Gezeichnet wird weiter von dashboard.js (Tag), kalender-woche.js und kalender-monat.js. Dieses Modul
 * bekommt nur Zustand und Handlungen übergeben (`k`) und blendet per design/mobil.css die alten Leisten aus.
 * Ihre Knöpfe bleiben im DOM: Heute, Abwesenheit und Buchungslink werden hier nur ausgelöst.
 */
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { mobilJetzt } from './mobil-lage.js?v=20261225mo1';
import { zeigeZeichenBlatt } from './kalender-status.js?v=20261230pp1';
import { oeffneBlatt } from './mobil-blatt.js?v=20261226tm1';
import { wochenTage, leseWochenUmfang, speichereWochenUmfang } from './kalender-woche.js?v=20261230pp1';
import { heuteBerlinIso, datumIso, WOCHENTAGE_KURZ_MO } from './termin-picker-karte.js?v=20261127tpk1';

const SVG = (/** @type {string} */ pfad) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfad}</svg>`;
const SYMBOL = {
  runter: SVG('<path d="m7 10 5 5 5-5"/>'), links: SVG('<path d="m14.5 6-6 6 6 6"/>'), rechts: SVG('<path d="m9.5 6 6 6-6 6"/>'),
  person: SVG('<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>'),
  ansicht: SVG('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  tag: SVG('<rect x="5" y="4.5" width="14" height="15" rx="2.5"/><path d="M5 9h14"/>'),
  woche: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9h17M9.2 9v10.5M14.8 9v10.5"/>'),
  monat: SVG('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 9h17M3.5 14.2h17M9.2 9v10.5M14.8 9v10.5"/>'),
  zeichen: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'),
  frei: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  link: SVG('<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>'),
};
const ANSICHTEN = /** @type {const} */ ([['day', 'Tag'], ['week', 'Woche'], ['month', 'Monat']]);

/**
 * Reine Hilfe (testbar): Wischen erkannt? -1 = nach rechts gewischt (zurück), 1 = nach links (weiter), 0 = keins.
 * Deutlich waagerecht und zügig, damit senkrechtes Rollen nie den Tag wechselt.
 */
export function wischRichtung(dx, dy, dauerMs) {
  if (Math.abs(dx) < 56 || Math.abs(dx) < Math.abs(dy) * 2 || dauerMs > 700) return 0;
  return dx < 0 ? 1 : -1;
}

/** Reine Hilfe (testbar): ISO-Tag um n Tage verschieben (mittags gerechnet, siehe montagDerWoche). */
export function tagPlus(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return datumIso(d);
}

const RAND = 24;   // px am Bildschirmrand: dort gehört das Wischen dem System (Zurück)
/** @param {HTMLElement} el @param {() => boolean} erlaubt @param {(richtung: 1 | -1) => void} tun */
function aufWischen(el, erlaubt, tun) {
  let start = /** @type {{ x: number, y: number, t: number } | null} */ (null);
  el.addEventListener('touchstart', (e) => {
    const f = e.touches[0];
    start = e.touches.length === 1 && f.clientX > RAND && f.clientX < innerWidth - RAND && erlaubt() ? { x: f.clientX, y: f.clientY, t: e.timeStamp } : null;
  }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (!start) return;
    const f = e.changedTouches[0], r = wischRichtung(f.clientX - start.x, f.clientY - start.y, e.timeStamp - start.t);
    start = null;
    if (r) tun(/** @type {1 | -1} */ (r));
  }, { passive: true });
  el.addEventListener('touchcancel', () => { start = null; }, { passive: true });
}

/**
 * @param {{ tag: () => string, monat: () => Date, ansicht: () => string, geheZu: (iso: string, ansicht?: string) => void, setzeAnsicht: (a: string) => void,
 *   personen: () => { id: string, name: string }[], person: () => string, waehlePerson: (id: string) => void }} k
 * @param {{ uid: string, rolle: string }} wer
 */
export function montiereKalenderMobil(k, { uid, rolle }) {
  const panel = document.getElementById('panel-calendar'), raster = document.getElementById('dayViewGrid');
  const spalten = document.getElementById('dvColsWrap'), datum = document.getElementById('dayViewDateLabel');
  if (!panel || !raster || !spalten || !datum) return null;
  const el = (/** @type {string} */ id) => document.getElementById(id);
  const merkName = `px-mobil-person:${uid}`;

  const kopf = document.createElement('div');
  kopf.className = 'px-kal'; kopf.hidden = true;
  kopf.innerHTML = `<div class="px-kal-kopf">
      <button type="button" class="px-kal-monat"><span></span>${SYMBOL.runter}</button>
      <button type="button" class="px-kal-heute">Heute</button>
      <button type="button" class="px-kal-person" aria-haspopup="dialog">${SYMBOL.person}<span></span></button>
      <button type="button" class="px-kal-ansicht" aria-haspopup="dialog" aria-label="Ansicht und mehr">${SYMBOL.ansicht}</button>
    </div>
    <div class="px-kal-blaettern"><button type="button" data-schritt="-1">${SYMBOL.links}</button><span></span><button type="button" data-schritt="1">${SYMBOL.rechts}</button></div>
    <div class="px-kal-streifen" role="group" aria-label="Tag wählen"></div>`;
  panel.prepend(kopf);
  const q = (/** @type {string} */ s) => /** @type {HTMLElement} */ (kopf.querySelector(s));
  const streifen = q('.px-kal-streifen');
  streifen.append(...WOCHENTAGE_KURZ_MO.map((name) => {
    const b = document.createElement('button');
    b.type = 'button'; b.innerHTML = '<small></small><span></span>';
    /** @type {HTMLElement} */ (b.firstElementChild).textContent = name[0] + name.slice(1).toLowerCase();
    return b;
  }));

  const imVerschieben = () => !el('calMoveBanner')?.hidden;
  const blaettern = (/** @type {number} */ n) => el(n < 0 ? 'dayViewPrev' : 'dayViewNext')?.click();

  q('.px-kal-monat').addEventListener('click', () => (k.ansicht() === 'month' ? k.geheZu(k.tag(), startAnsicht()) : k.geheZu(k.tag(), 'month')));
  q('.px-kal-heute').addEventListener('click', () => { rollen = true; el('calTodayBtn')?.click(); });
  q('.px-kal-blaettern').addEventListener('click', (e) => { const b = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('[data-schritt]')) : null; if (b) blaettern(Number(b.dataset.schritt)); });
  streifen.addEventListener('click', (e) => { const b = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('[data-tag]')) : null; if (b?.dataset.tag) k.geheZu(b.dataset.tag, 'day'); });
  aufWischen(streifen, () => true, (r) => k.geheZu(tagPlus(k.tag(), 7 * r)));
  // Nur wenn das Raster nicht selbst seitlich rollt (mehrere Personen nebeneinander) und nichts verschoben wird.
  aufWischen(raster, () => !!mobilJetzt() && raster.scrollWidth <= raster.clientWidth + 1 && !imVerschieben(), (r) => k.geheZu(tagPlus(k.tag(), r)));

  const startAnsicht = () => (mobilJetzt() === 'telefon' ? 'day' : 'week');

  q('.px-kal-person').addEventListener('click', () => oeffneBlatt({ titel: 'Kalender von', fuellen: ({ gruppe, zeile }) => {
    const g = gruppe(), jetzt = k.person();
    const waehle = (/** @type {string} */ id) => { try { localStorage.setItem(merkName, id); } catch { /* privat: dann ohne Merken */ } k.waehlePerson(id); };
    zeile(g, { text: 'Alle', symbol: SYMBOL.person, gewaehlt: jetzt === 'all', tun: () => waehle('all') });
    for (const p of k.personen()) zeile(g, { text: p.name, zusatz: p.id === uid ? 'Mein Kalender' : undefined, symbol: SYMBOL.person, gewaehlt: jetzt === p.id, tun: () => waehle(p.id) });
  } }));

  q('.px-kal-ansicht').addEventListener('click', () => oeffneBlatt({ titel: 'Kalender', fuellen: ({ gruppe, zeile }) => {
    const g = gruppe('Ansicht'), jetzt = k.ansicht();
    for (const [id, text] of ANSICHTEN) zeile(g, { text, symbol: SYMBOL[id === 'day' ? 'tag' : id === 'week' ? 'woche' : 'monat'], gewaehlt: jetzt === id, tun: () => k.geheZu(k.tag(), id) });
    const umfang = leseWochenUmfang();
    zeile(g, {
      text: umfang === 5 ? 'Ganze Woche (Mo–So)' : 'Arbeitswoche (Mo–Fr)',
      zusatz: umfang === 5 ? 'Samstag und Sonntag wieder einblenden' : 'Nur Montag bis Freitag anzeigen',
      symbol: SYMBOL.woche,
      tun: () => { speichereWochenUmfang(umfang === 5 ? 7 : 5); k.geheZu(k.tag(), 'week'); },
    });
    zeile(g, { text: 'Farben und Zeichen', symbol: SYMBOL.zeichen, tun: zeigeZeichenBlatt });
    const abwesend = [el('calAddLeaveBtn'), el('calAusfallMeldenBtn')].find((b) => b && !b.hidden && b.style.display !== 'none');
    const rezepte = el('calRezepteBtn');
    const mitRezepte = !!rezepte && !rezepte.hidden;
    const blocker = el('calBlockerBtn');
    const buchung = el('myBookingLink');
    const mitLink = !!buchung && buchung.style.display !== 'none';
    if (!abwesend && !mitRezepte && !blocker && !mitLink) return;
    const m = gruppe('Mehr');
    if (mitRezepte) zeile(m, { text: fb('Zu planende Rezepte'), zusatz: rezepte.querySelector('.cal-rezepte-badge')?.textContent?.trim() ? `${rezepte.querySelector('.cal-rezepte-badge')?.textContent?.trim()} offen` : undefined, symbol: SYMBOL.woche, tun: () => rezepte.click() });
    if (blocker) zeile(m, { text: 'Blocker / Intern', zusatz: 'Teamsitzung, Fahrtzeit, Verwaltung', symbol: SYMBOL.tag, tun: () => blocker.click() });
    if (abwesend) zeile(m, { text: abwesend.textContent?.trim() || 'Abwesenheit eintragen', symbol: SYMBOL.frei, tun: () => abwesend.click() });
    if (mitLink) zeile(m, { text: 'Buchungslink kopieren', zusatz: 'Für Patienten, die online buchen', symbol: SYMBOL.link, tun: () => el('myBookingCopy')?.click() });
  } }));

  /** Zuletzt gewählte Person dieses Geräts; ohne Wahl sieht die Mitarbeiterin zuerst ihren eigenen Kalender. */
  let personGesetzt = false;
  function setzePerson() {
    if (personGesetzt || mobilJetzt() !== 'telefon') return;
    const leute = k.personen();
    if (!leute.length) return;
    personGesetzt = true;
    let wunsch = null;
    try { wunsch = localStorage.getItem(merkName); } catch { /* privat */ }
    if (!wunsch && rolle === 'employee') wunsch = uid;
    if (wunsch && wunsch !== k.person() && leute.length > 1 && (wunsch === 'all' || leute.some((p) => p.id === wunsch))) k.waehlePerson(wunsch);
  }

  /** Beim Öffnen und bei „Heute“ zur richtigen Uhrzeit rollen; beim Blättern bleibt die Höhe stehen. */
  let rollen = true;
  function zurUhrzeit() {
    if (!rollen || !mobilJetzt() || k.ansicht() !== 'day' || !raster?.clientHeight) return;
    rollen = false;
    const linie = /** @type {HTMLElement | null} */ (raster.querySelector('.dv-now-line'));
    const oben = [.../** @type {NodeListOf<HTMLElement>} */ (raster.querySelectorAll('.dv-booking-block'))].map((b) => b.offsetTop);
    raster.scrollTop = linie ? linie.offsetTop - raster.clientHeight * 0.3 : oben.length ? Math.min(...oben) - 28 : 0;
  }

  function zeichne() {
    if (kopf.hidden) return;
    const ansicht = k.ansicht(), tag = k.tag(), heute = heuteBerlinIso();
    panel?.setAttribute('data-px-ansicht', ansicht);
    const bezug = ansicht === 'month' ? k.monat() : new Date(`${tag}T12:00:00`);
    const monat = bezug.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    q('.px-kal-monat span').textContent = monat;
    q('.px-kal-monat').setAttribute('aria-label', ansicht === 'month' ? `${monat}, Monatsansicht schließen` : `${monat}, Monatsansicht öffnen`);
    q('.px-kal-monat').setAttribute('aria-expanded', String(ansicht === 'month'));
    q('.px-kal-blaettern span').textContent = datum?.textContent || '';
    for (const [n, text] of [[-1, 'Vorheriger'], [1, 'Nächster']]) q(`[data-schritt="${n}"]`).setAttribute('aria-label', ansicht === 'week' ? `${text === 'Nächster' ? 'Nächste' : 'Vorherige'} Woche` : `${text} ${ansicht === 'month' ? 'Monat' : 'Tag'}`);
    const leute = k.personen(), wer = leute.find((p) => p.id === k.person());
    q('.px-kal-person').hidden = leute.length < 2;
    q('.px-kal-person span').textContent = wer ? wer.name.split(/\s+/)[0] : 'Alle';
    q('.px-kal-person').setAttribute('aria-label', `Kalender von: ${wer ? wer.name : 'Alle'}`);
    const tage = wochenTage(tag);
    [...streifen.children].forEach((b, i) => {
      const iso = datumIso(tage[i]), knopf = /** @type {HTMLElement} */ (b);
      knopf.dataset.tag = iso;
      /** @type {HTMLElement} */ (knopf.lastElementChild).textContent = String(tage[i].getDate());
      knopf.classList.toggle('ist-heute', iso === heute);
      if (iso === tag && ansicht === 'day') knopf.setAttribute('aria-current', 'date'); else knopf.removeAttribute('aria-current');
      knopf.setAttribute('aria-label', tage[i].toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }) + (iso === heute ? ', heute' : ''));
    });
  }
  let geplant = false;
  const plane = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; zeichne(); }); } };
  const waechter = new MutationObserver(plane);
  waechter.observe(datum, { childList: true, characterData: true, subtree: true });
  const umschalter = panel.querySelector('.cal-view-toggle'), personen = el('calEmpChips');
  if (umschalter) waechter.observe(umschalter, { subtree: true, attributes: true, attributeFilter: ['class'] });
  if (personen) waechter.observe(personen, { childList: true });
  new MutationObserver(zurUhrzeit).observe(spalten, { childList: true });   // erst wenn der Tag gezeichnet ist
  // Woche am Telefon ist breiter als der Schirm: heute (bzw. den gewählten Tag) ins Bild holen.
  const woche = el('weekViewGrid'), wochenSpalten = el('wvColsWrap');
  let wocheVon = '';
  if (woche && wochenSpalten) new MutationObserver(() => {
    if (!mobilJetzt() || k.ansicht() !== 'week' || wochenSpalten.children.length < 5) return;
    const tage = [...wochenSpalten.querySelectorAll('.dv-col-header')].map((h) => /** @type {HTMLElement} */ (h).dataset.datum || ''), schluessel = `${tage[0]}|${tage.length}`;
    if (schluessel === wocheVon) return;   // nur beim Wechsel der Woche, nicht bei jedem Auffrischen
    wocheVon = schluessel;
    const spalte = /** @type {HTMLElement | undefined} */ (wochenSpalten.children[Math.max(0, tage.indexOf(tage.includes(heuteBerlinIso()) ? heuteBerlinIso() : k.tag()))]);
    if (spalte) woche.scrollLeft = spalte.offsetLeft + spalte.offsetWidth > woche.clientWidth ? spalte.offsetLeft - 50 - (woche.clientWidth - 50 - spalte.offsetWidth) / 2 : 0;
  }).observe(wochenSpalten, { childList: true });

  let offen = false;
  return {
    /** Kalender dieser Person zeigen (Team → Person → Kalender). @param {string} id */
    zeigePerson(id) {
      personGesetzt = true;
      try { localStorage.setItem(merkName, id); } catch { /* privat */ }
      if (k.person() !== id) k.waehlePerson(id);
    },
    aktualisieren() {
      const an = !!mobilJetzt(), hier = document.documentElement.dataset.pxPanel === 'calendar';
      kopf.hidden = !an;
      if (!an) panel.removeAttribute('data-px-ansicht');
      if (hier !== offen) { offen = hier; rollen = true; if (hier && an) setzePerson(); }
      if (an && hier) plane();
    },
  };
}

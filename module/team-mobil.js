// @ts-check
/**
 * team-mobil.js — Mitarbeiter am Handy: eine Liste von Menschen, ein Tipp öffnet die Person (Kemal, 26.12.2026).
 *
 * Vorher standen am Telefon dieselben Karten wie am Rechner: je Person bis zu sechs Knöpfe und ein Link,
 * beim Öffnen neun Reiter übereinander. Jetzt: Liste → Person mit ihren Handlungen → eine Sache je Seite.
 *
 * Keine zweite Logik. Karten (#employeeList) und Reiter (#teamDetailView) baut weiter dashboard.js; am Handy sind
 * sie nur nicht zu sehen (design/mobil-seiten.css). Diese Ansicht liest sie und löst deren Knöpfe aus. Darum gelten
 * Rechte, Rückfragen und Meldungen unverändert, und ein Knopf, den es dort nicht gibt, fehlt auch hier.
 */
import { mobilJetzt } from './mobil-lage.js?v=20261225mo1';
import { baueSeitenzeile } from './mobil-blatt.js?v=20261226tm1';
import { setzeSeitentitel } from './mobil-shell.js?v=20261226ss1';

const SVG = (/** @type {string} */ pfad) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfad}</svg>`;
const SYMBOL = {
  plus: SVG('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7M18.5 14v6M15.5 17h6"/>'),
  kalender: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
  zeiten: SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  frei: SVG('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>'),
  anwesend: SVG('<path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M4 12h11M11 8l4 4-4 4"/>'),
  leistung: SVG('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>'),
  zertifikat: SVG('<circle cx="12" cy="9" r="5.5"/><path d="m8.5 13.5-1.5 7 5-2.5 5 2.5-1.5-7"/>'),
  behandler: SVG('<path d="M12 20.5S4 15.8 4 9.9A4.4 4.4 0 0 1 12 7.3a4.4 4.4 0 0 1 8 2.6c0 5.9-8 10.6-8 10.6z"/>'),
  azubi: SVG('<path d="m2.5 9.5 9.5-4.5 9.5 4.5-9.5 4.5z"/><path d="M6.5 11.5V16c1.5 1.5 3.5 2 5.5 2s4-.5 5.5-2v-4.5"/>'),
  person: SVG('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>'),
  rechte: SVG('<path d="M12 21s7-3.5 7-9V6l-7-3-7 3v6c0 5.5 7 9 7 9z"/><path d="m9 12 2.2 2.2L15.2 10"/>'),
  standort: SVG('<path d="M12 21s7-6.1 7-11.5a7 7 0 0 0-14 0C5 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  code: SVG('<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16 7l3 3"/>'),
  pin: SVG('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  link: SVG('<path d="M9.5 14.5 14.5 9.5M10.5 6.5 12 5a4.2 4.2 0 0 1 6 6l-1.5 1.5M13.5 17.5 12 19a4.2 4.2 0 0 1-6-6l1.5-1.5"/>'),
  weg: SVG('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20a6.5 6.5 0 0 1 11-4.7M16 17h5.5"/>'),
};

/** Reiter der Person, in der Reihenfolge, in der man sie im Alltag braucht. @type {[string, [string, string, string, string?][]][]} */
export const BEREICHE = [
  ['Arbeit', [['hours', 'Arbeitszeiten', SYMBOL.zeiten], ['urlaub', 'Urlaub und Abwesenheit', SYMBOL.frei], ['anwesenheit', 'Anwesenheit', SYMBOL.anwesend, 'Beginn, Ende, Pausen'], ['standorte', 'Standorte', SYMBOL.standort, 'Wer ist wann wo']]],
  ['Behandlung', [['services', 'Leistungen', SYMBOL.leistung], ['certificates', 'Zertifikate', SYMBOL.zertifikat]]],
  ['Konto', [['info', 'Profil', SYMBOL.person, 'Bild, Anrede, Anstellung'], ['permissions', 'Berechtigungen', SYMBOL.rechte]]],
];

const $ = (/** @type {string} */ id) => document.getElementById(id);
const text = (/** @type {Element | null | undefined} */ el) => el?.textContent?.trim() || '';

/** Reine Hilfe (testbar): Satz unter dem Namen aus Rolle und Anwesenheit. */
export function unterzeile(/** @type {string} */ rolle, /** @type {string} */ marke, /** @type {string} */ zeiten) {
  if (!marke || marke === 'Nicht gestartet') return rolle;
  return `${rolle} · ${marke}${/^seit /.test(zeiten) ? ` ${zeiten.split(' (')[0].split(' · ')[0]}` : ''}`;
}

/** @param {{ verlassenErlaubt?: () => Promise<boolean>, kalenderVon?: (id: string) => void }} k */
export function montiereTeamMobil(k) {
  const panel = $('panel-team'), liste = $('employeeList'), detail = $('teamDetailView'), zurueck = $('empDetailBack');
  if (!panel || !liste || !detail || !zurueck) return null;
  const html = document.documentElement;

  const leute = document.createElement('div');
  leute.className = 'tm-leute';
  liste.before(leute);
  const person = document.createElement('div');
  person.className = 'tm-person';
  detail.prepend(person);

  const karte = (/** @type {string} */ id) => /** @type {HTMLElement | null} */ (liste.querySelector(`.emp-card[data-emp-id="${CSS.escape(id)}"]`));
  const reiter = (/** @type {string} */ name) => /** @type {HTMLButtonElement | null} */ (detail.querySelector(`.tab-btn[data-tab="${name}"]`));
  /** Anwesenheit einer Karte; die eigene steht oben in #anwSelbst. */
  const stand = (/** @type {HTMLElement | null} */ k2) => /** @type {HTMLElement | null} */ (k2?.querySelector('.emp-anw') || (k2?.querySelector('.emp-badge') ? $('anwSelbst') : null));

  function zeichneListe() {
    const zeilen = /** @type {HTMLElement[]} */ ([...liste?.querySelectorAll('.emp-card') || []]).map((k2) => {
      const an = stand(k2), marke = an?.querySelector('.anw-marke');
      const z = baueSeitenzeile({ text: text(k2.querySelector('.emp-name')), zusatz: unterzeile(text(k2.querySelector('.emp-role')), text(marke), text(an?.querySelector('.anw-zeiten'))), symbol: ' ', weiter: true,
        tun: () => /** @type {HTMLElement | null} */ (k2.querySelector('.emp-ident'))?.click() });
      const bild = /** @type {HTMLElement} */ (z.querySelector('.px-blatt-symbol'));
      bild.className = 'tm-bild'; bild.innerHTML = k2.querySelector('.emp-avatar')?.innerHTML || '';
      if (marke?.classList.contains('anw-marke--anwesend')) bild.dataset.da = '';
      return z;
    });
    const neu = $('teamAddBtn');
    if (neu && !neu.hidden) zeilen.push(baueSeitenzeile({ text: 'Mitarbeiter hinzufügen', symbol: SYMBOL.plus, tun: () => neu.click() }));
    leute.replaceChildren(...zeilen);
  }

  function zeichnePerson() {
    const id = detail?.dataset.empId || '', k2 = karte(id);
    const kopf = document.createElement('div');
    kopf.className = 'tm-kopf';
    kopf.innerHTML = '<span class="tm-bild"></span><h3></h3><p></p>';
    /** @type {HTMLElement} */ (kopf.firstElementChild).innerHTML = $('empDetailAvatar')?.innerHTML || '';
    /** @type {HTMLElement} */ (kopf.querySelector('h3')).textContent = text($('empDetailName'));
    /** @type {HTMLElement} */ (kopf.querySelector('p')).textContent = text($('empDetailRole'));
    const teile = [kopf];

    const an = stand(k2), marke = an?.querySelector('.anw-marke'), stempel = /** @type {HTMLButtonElement | null} */ (an?.querySelector('.anw-knopf'));
    if (marke) {
      const z = document.createElement('div');
      z.className = 'tm-stand';
      z.append(marke.cloneNode(true));
      const zeit = document.createElement('span'); zeit.className = 'tm-zeit'; zeit.textContent = text(an?.querySelector('.anw-zeiten')); z.append(zeit);
      if (stempel) { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn-ghost'; b.textContent = text(stempel); b.setAttribute('aria-label', stempel.getAttribute('aria-label') || text(stempel)); b.addEventListener('click', () => stempel.click()); z.append(b); }
      teile.push(z);
    }

    const schnell = document.createElement('div');
    schnell.className = 'tm-schnell';
    const kachel = (/** @type {string} */ wort, /** @type {string} */ symbol, /** @type {() => unknown} */ tun) => {
      const b = document.createElement('button');
      b.type = 'button'; b.innerHTML = `${symbol}<span></span>`; /** @type {HTMLElement} */ (b.lastElementChild).textContent = wort;
      b.addEventListener('click', () => { void tun(); });
      schnell.append(b);
    };
    if (k.kalenderVon) kachel('Kalender', SYMBOL.kalender, () => k.kalenderVon?.(id));
    if (reiter('urlaub')?.hidden === false) kachel('Abwesenheit', SYMBOL.frei, () => oeffne('urlaub'));
    kachel('Buchungslink', SYMBOL.link, () => teileLink());
    teile.push(schnell);

    const gruppe = (/** @type {string} */ titel, /** @type {HTMLElement[]} */ zeilen) => {
      if (!zeilen.length) return;
      const t = document.createElement('h4'); t.className = 'tm-gruppentitel'; t.textContent = titel;
      const g = document.createElement('div'); g.className = 'tm-gruppe'; g.append(...zeilen);
      teile.push(t, g);
    };
    const knopf = (/** @type {string} */ sel) => /** @type {HTMLButtonElement | null} */ (k2?.querySelector(sel) || null);
    for (const [titel, reihen] of BEREICHE) {
      const zeilen = reihen.filter(([name]) => reiter(name) && !reiter(name)?.hidden)
        .map(([name, wort, symbol, zusatz]) => baueSeitenzeile({ text: wort, zusatz, symbol, weiter: true, tun: () => oeffne(name) }));
      if (titel === 'Behandlung') {
        const b = knopf('.emp-behandler'), a = knopf('.emp-azubi');
        if (b) zeilen.push(baueSeitenzeile({ text: 'Behandelt Patienten', zusatz: 'Zählt für das Lizenzpaket', symbol: SYMBOL.behandler, schalter: b.dataset.ist === '1', tun: () => b.click() }));
        if (a) zeilen.push(baueSeitenzeile({ text: 'Azubi oder Praktikum', symbol: SYMBOL.azubi, schalter: a.dataset.azubi === '1', tun: () => a.click() }));
      }
      if (titel === 'Konto') {
        const c = knopf('.emp-neuer-code'), p = knopf('.emp-kiosk-pin');
        if (c) zeilen.push(baueSeitenzeile({ text: 'Passwort zurücksetzen', zusatz: 'Neuer Einrichtungscode', symbol: SYMBOL.code, tun: () => c.click() }));
        if (p) zeilen.push(baueSeitenzeile({ text: 'Kiosk-PIN zurücksetzen', symbol: SYMBOL.pin, tun: () => p.click() }));
      }
      gruppe(titel, zeilen);
    }
    const weg = $('empRemoveBtn');
    if (weg && !weg.hidden) { const g = document.createElement('div'); g.className = 'tm-gruppe'; g.append(baueSeitenzeile({ text: 'Aus dem Team entfernen', symbol: SYMBOL.weg, art: 'gefahr', tun: () => weg.click() })); teile.push(g); }
    person.replaceChildren(...teile);
  }

  /** Buchungslink: am Handy das Teilen-Menü des Geräts, sonst wie bisher kopieren. */
  async function teileLink() {
    const url = /** @type {HTMLInputElement | null} */ ($('empBookingLink'))?.value || '';
    if (url && typeof navigator.share === 'function') {
      try { await navigator.share({ title: 'Termin online buchen', url }); return; } catch (e) { if (/** @type {Error} */ (e)?.name === 'AbortError') return; }
    }
    $('empCopyLinkBtn')?.click();
  }

  let seite = '';   // '' = Übersicht der Person, sonst Name des Reiters
  function zeigeSeite(/** @type {string} */ name) {
    seite = name;
    if (name) html.dataset.tmSeite = name; else delete html.dataset.tmSeite;
    titel();
  }
  function titel() {
    const offen = !detail?.hidden;
    const wort = BEREICHE.flatMap(([, r]) => r).find(([n]) => n === seite)?.[1] || '';
    setzeSeitentitel('team', offen ? wort : '', offen && wort ? text($('empDetailName')) : '');
  }
  function oeffne(/** @type {string} */ name) {
    reiter(name)?.click();
    zeigeSeite(name);
    $('mainArea')?.scrollTo({ top: 0 });
  }
  // Wer den Reiter anders öffnet (z. B. Link „Anstellung ändern“), landet auf derselben Seite.
  detail.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? /** @type {HTMLElement | null} */ (e.target.closest('.tab-btn')) : null;
    if (b?.dataset.tab && mobilJetzt() && b.dataset.tab !== seite) zeigeSeite(b.dataset.tab);
  });
  // Zurück geht eine Stufe: Sache → Person → Liste. Erst danach greift das Original.
  detail.addEventListener('click', (e) => {
    if (!seite || !mobilJetzt() || !(e.target instanceof Element) || !e.target.closest('#empDetailBack')) return;
    e.stopImmediatePropagation(); e.preventDefault();
    void (async () => { if (k.verlassenErlaubt && !(await k.verlassenErlaubt())) return; zeigeSeite(''); zeichnePerson(); $('mainArea')?.scrollTo({ top: 0 }); })();
  }, true);

  let geplant = false, war = '';
  const plane = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; aktualisieren(); }); } };
  function aktualisieren() {
    if (!mobilJetzt()) { if (seite) zeigeSeite(''); return; }
    const offen = detail?.hidden ? '' : detail?.dataset.empId || '';
    if (offen !== war) { war = offen; zeigeSeite(''); $('mainArea')?.scrollTo({ top: 0 }); }
    zeichneListe();
    if (offen) zeichnePerson();
    titel();
  }
  const waechter = new MutationObserver(plane);
  waechter.observe(liste, { childList: true, subtree: true });
  waechter.observe(detail, { attributes: true, attributeFilter: ['hidden', 'data-emp-id'] });
  const leiste = detail.querySelector('.tab-bar'), selbst = $('anwSelbst'), neu = $('teamAddBtn');
  if (leiste) waechter.observe(leiste, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  if (selbst) waechter.observe(selbst, { childList: true, subtree: true });
  if (neu) waechter.observe(neu, { attributes: true, attributeFilter: ['hidden'] });
  plane();
  return { aktualisieren: plane };
}

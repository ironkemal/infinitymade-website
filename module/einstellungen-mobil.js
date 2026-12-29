// @ts-check
/**
 * einstellungen-mobil.js — Einstellungen am Handy: erst die Liste der Bereiche, dann ein Bereich je Seite (Kemal, 26.12.2026).
 *
 * Vorher stand ein Knopf „Alle Einstellungen“ über dem zuletzt offenen Bereich. Jetzt wie in jeder App: Liste → Seite → zurück.
 * Keine zweite Logik: Bereiche, Rechte, Suche und Rückfragen kommen aus module/einstellungen-nav.js; eine Zeile hier
 * öffnet den Bereich über dessen Eintrag.
 *
 * Seltene Praxis-Einstellungen zeigt das Telefon nur an (von Kemal freigegeben: „seltene Arbeiten am Computer“).
 * „Hier bearbeiten“ hebt das für den offenen Bereich auf, damit niemand ohne Computer feststeckt. Das Tablet bleibt frei.
 */
import { mobilJetzt } from './mobil-lage.js?v=20261225mo1';
import { baueSeitenzeile } from './mobil-blatt.js?v=20261226tm1';
import { setzeSeitentitel } from './mobil-shell.js?v=20261229e13';
import { beiBereich, einstellungenDirtyZuruecksetzen } from './einstellungen-nav.js?v=20261227st5';

const SVG = (/** @type {string} */ pfad) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${pfad}</svg>`;
/** @type {Record<string, string>} */
const SYMBOL = {
  konto: SVG('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>'),
  praxis: SVG('<path d="M4 20V9l8-5 8 5v11"/><path d="M9.5 20v-6h5v6M3 20h18"/>'),
  termine: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'),
  leistungen: SVG('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2"/>'),
  dokumentation: SVG('<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1M8.5 10h7M8.5 14h7M8.5 17.5h4"/>'),
  briefkopf: SVG('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>'),
  team: SVG('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M17.5 14a6.5 6.5 0 0 1 4 6"/>'),
  kasse: SVG('<path d="M12 21s7-3.5 7-9V6l-7-3-7 3v6c0 5.5 7 9 7 9z"/><path d="M12 8.5v7M8.5 12h7"/>'),
  rechnung: SVG('<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z"/><path d="M9 8h6M9 12h6"/>'),
  buchhaltung: SVG('<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7h7M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01"/>'),
  kommunikation: SVG('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 8 6 8-6"/>'),
  aerzte: SVG('<path d="M6 3v5a4 4 0 0 0 8 0V3M10 12v3a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>'),
  ki: SVG('<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8 1.2 2.8L16 12l-2.8 1.2L12 16l-1.2-2.8L8 12l2.8-1.2z"/>'),
  datenschutz: SVG('<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>'),
  abo: SVG('<path d="m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>'),
  system: SVG('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>'),
};
/** Persönliches ändert man unterwegs, Praxisdaten am Computer. Auskunft und Löschen der eigenen Daten bleiben überall ohne Umweg erreichbar (DSGVO, Play-Regel). */
export const IMMER_BEARBEITBAR = new Set(['konto', 'datenschutz']);

/** Reine Hilfe (testbar): zeigt das Gerät diesen Bereich nur an? */
export function nurAnsicht(/** @type {string} */ slug, /** @type {string} */ geraet, freigegeben = '') {
  return geraet === 'telefon' && !!slug && !IMMER_BEARBEITBAR.has(slug) && slug !== freigegeben;
}
/** „SYSTEM & DATENSCHUTZ“ → „System & Datenschutz“ (Versalien gehören zur Leiste am Rechner). */
export const ruhig = (/** @type {string} */ t) => t.toLocaleLowerCase('de-DE').replace(/(^|\s)(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase('de-DE'));

const text = (/** @type {Element | null | undefined} */ el) => el?.textContent?.trim() || '';

/** @param {{ verlassenErlaubt?: () => Promise<boolean> }} k */
export function montiereEinstellungenMobil(k) {
  const panel = document.getElementById('panel-settings');
  if (!panel) return null;
  const html = document.documentElement, rolle = document.getElementById('mainArea');
  let seite = '', frei = '';
  /** @type {HTMLElement | null} */ let liste = null;
  /** @type {HTMLElement | null} */ let hinweis = null;
  const eintraege = () => /** @type {HTMLElement | null} */ (panel.querySelector('.einst-nav-liste'));
  const suche = () => /** @type {HTMLInputElement | null} */ (panel.querySelector('.einst-suche'));
  const gruppe = (/** @type {string} */ slug) => panel.querySelector(`.settings-group[data-einst="${CSS.escape(slug)}"]`);

  function baue() {
    const layout = panel?.querySelector('.einst-layout'), nav = panel?.querySelector('.einst-nav');
    if (liste || !layout || !nav) return !!liste;
    liste = document.createElement('div'); liste.className = 'em-liste';
    nav.after(liste);
    hinweis = document.createElement('div'); hinweis.className = 'em-hinweis';
    hinweis.innerHTML = '<p>Nur zur Ansicht. Ändern Sie das am besten am Computer.</p><button type="button" class="btn-ghost">Hier bearbeiten</button>';
    hinweis.querySelector('button')?.addEventListener('click', () => { frei = seite; zeichne(); });
    // Derselbe Griff wie auf den geteilten Seiten: Kopfpfeil und Geräte-Zurück (zurueck-navigation.js) finden ihn von selbst.
    const griff = document.createElement('div'); griff.className = 'em-griff';
    griff.innerHTML = '<button type="button" class="ga-zurueck">Einstellungen</button>';
    griff.firstElementChild?.addEventListener('click', () => { void zurListe(); });
    liste.after(griff, hinweis);
    suche()?.addEventListener('input', () => requestAnimationFrame(zeichne));
    const e = eintraege();
    if (e) new MutationObserver(plane).observe(e, { childList: true });
    return true;
  }

  function zeichneListe() {
    const q = suche()?.value.trim() || '';
    /** @type {HTMLElement[]} */ const teile = [];
    /** @type {HTMLElement | null} */ let g = null;
    let ober = '';
    for (const el of eintraege()?.children || []) {
      if (!(el instanceof HTMLElement)) continue;
      const slug = el.dataset.bereich;
      if (slug === '') continue;   // „Übersicht“: am Handy ist diese Liste selbst die Übersicht
      if (!slug) { ober = text(el); g = null; continue; }
      const bereich = gruppe(slug);
      if (q && bereich?.hasAttribute('data-einst-leer')) continue;
      if (!g) {
        if (ober) { const t = document.createElement('h3'); t.className = 'tm-gruppentitel'; t.textContent = ruhig(ober); teile.push(t); }
        g = document.createElement('div'); g.className = 'tm-gruppe'; teile.push(g);
      }
      const treffer = q ? [...bereich?.querySelectorAll('.settings-section:not([data-einst-aus]):not([hidden]) > .settings-section-title') || []].map(text).join(', ') : '';
      g.append(baueSeitenzeile({ text: text(el), zusatz: treffer || undefined, symbol: SYMBOL[slug] || SYMBOL.system, weiter: true, tun: () => el.click() }));
    }
    if (!teile.length && q) { const p = document.createElement('p'); p.className = 'em-leer'; p.textContent = 'Keine Einstellung passt zur Suche.'; teile.push(p); }
    liste?.replaceChildren(...teile);
  }

  function zeichne() {
    if (!baue()) return;
    const an = mobilJetzt();
    if (!an) { seite = ''; frei = ''; }
    if (an && seite) html.dataset.emSeite = seite; else delete html.dataset.emSeite;
    panel?.querySelector('.em-griff')?.classList.toggle('ga--auf', !!an && !!seite);
    html.toggleAttribute('data-em-lesen', !!an && nurAnsicht(seite, html.dataset.pxMobil || '', frei));
    if (!an) return;
    if (!seite) zeichneListe();
    setzeSeitentitel('settings', seite ? text(eintraege()?.querySelector(`[data-bereich="${CSS.escape(seite)}"]`)) || text(gruppe(seite)?.querySelector('.settings-group-label')) : '', seite ? 'Einstellungen' : '');
  }
  let geplant = false;
  const plane = () => { if (!geplant) { geplant = true; requestAnimationFrame(() => { geplant = false; zeichne(); }); } };

  async function zurListe() {
    if (k.verlassenErlaubt && !(await k.verlassenErlaubt())) return;
    einstellungenDirtyZuruecksetzen();
    seite = ''; frei = '';
    zeichne(); rolle?.scrollTo({ top: 0 });
  }
  beiBereich((slug) => { if (!mobilJetzt()) return; if (seite !== slug) frei = ''; seite = slug; zeichne(); rolle?.scrollTo({ top: 0 }); }, () => plane());
  /** Nach jedem Seitenwechsel: Wer die Einstellungen verlässt, beginnt beim nächsten Mal wieder mit der Liste. */
  function aktualisieren() { if (!panel?.classList.contains('active')) { seite = ''; frei = ''; } plane(); }
  plane();
  return { aktualisieren };
}

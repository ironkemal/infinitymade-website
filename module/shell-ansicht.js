/** Auth-nachgelagerter Adapter der bestätigten Shell. Originalnavigation bleibt Autorität.
 * Keine Datenabfrage, keine neue Rechtepolitik, kein Startseiten-/Formular-Autostart.
 * `uid`, `rolle`, `scope`, `name` sind Getter des aktuell geprüften Appkontexts.
 * Scopeabweichung sperrt den Adapter bis zum nächsten Seitenstart.
 */
import { verdrahteFlyout, kopfRollen, schliesseFlyout } from './leiste-flyout.js?v=20261110p01shell3';
import { verdrahteProfil, profilAuffrischen } from './kopf-profil.js?v=20261110p01shell3';
import { verdrahteNeu } from './kopf-neu.js?v=20261226rx1';
import { verdrahteSchublade } from './schublade-neu.js?v=20261225mo1';
import { montierePatientensuche } from './kopf-suche-ansicht.js?v=20261225sa4';
import { emojisAus } from './ohne-emoji.js?v=20261123hw1';
import { planeUmzug } from './leiste-zuordnung.js?v=20261201nav1';
import { montiereFormularAbschnitte } from './formular-abschnitte.js?v=20261114v402';
import { montiereMobil } from './mobil-shell.js?v=20261226ss1';
import { montiereEinstellungenMobil } from './einstellungen-mobil.js?v=20261226ss1';
import { montiereTeamMobil } from './team-mobil.js?v=20261226ss1';
import { montiereKalenderMobil } from './kalender-mobil.js?v=20261226tm1';
import { wacheNeueVersion } from './neue-version.js?v=20261225mo1';

const KURZ = { termine: 'Termine', patienten: 'Patienten', abrechnung: 'Abrechn.', team: 'Praxis', einstellungen: 'Verwalt.' };
/** @type {Record<string, string>} */
const KURZ_DIREKT = { settings: 'Einstell.', calendar: 'Kalender', warteliste: 'Warten', verordnungen: 'Verordn.', fahrtenbuch: 'Fahrten', 'abrechnung-start': 'Abrechn.' };
let instanz = null;

export function montiereShellansicht(k) {
  if (instanz) return instanz;
  const html = document.documentElement, nav = document.getElementById('sidebarNav');
  const leiste = document.getElementById('sidebar'), main = document.getElementById('mainArea');
  if (!nav || !leiste || !main || !k?.uid?.() || !['owner', 'employee'].includes(k.rolle?.()) || !k.scope?.()) return null;
  const scope = String(k.scope());
  const uid = String(k.uid()), rolle = k.rolle();
  let gesperrt = false;
  const aktiv = () => !gesperrt && html.dataset.design === 'neu' && String(k.uid?.()) === uid && k.rolle?.() === rolle && String(k.scope?.()) === scope;
  const originale = new WeakMap();
  const merke = node => {
    if (!originale.has(node)) originale.set(node, { title: node.getAttribute('title'), kurz: node.getAttribute('data-kurz') });
  };
  const herkunft = new Map(), versteckt = new Set(), beruehrt = new Set(), geoeffnet = new Set();
  const gruppeVon = n => n.closest('.nav-group');
  const kopfNachziehen = g => g.querySelector(':scope > .nav-group-header')?.classList.toggle('has-active', !!g.querySelector('.sidebar-item.active'));
  /** Neu-Design: einzelne Einträge in andere Gruppen hängen (leiste-zuordnung.js); aus: exakt zurück. */
  function umzug(an) {
    for (const [node, ph] of herkunft) if (!node.isConnected || !ph.isConnected) herkunft.delete(node);
    for (const g of [...beruehrt, ...versteckt, ...geoeffnet]) if (!g.isConnected) { beruehrt.delete(g); versteckt.delete(g); geoeffnet.delete(g); }
    if (an) {
      const eintraege = [...nav.querySelectorAll('.nav-group .sidebar-item[data-panel]')].map(n => ({ panel: n.dataset.panel, gruppe: gruppeVon(n).dataset.groupId }));
      for (const { panel, nach, hinter } of planeUmzug(eintraege)) {
        const node = nav.querySelector(`.sidebar-item[data-panel="${panel}"]`);
        const ziel = nav.querySelector(`.nav-group[data-group-id="${nach}"] .nav-group-items`);
        if (!node || !ziel) continue;
        const anker = hinter && [...ziel.children].find(c => c.dataset?.panel === hinter);
        beruehrt.add(gruppeVon(node)); beruehrt.add(ziel.closest('.nav-group'));
        const ph = document.createComment('px-zuordnung');
        node.before(ph); herkunft.set(node, ph);
        if (anker) anker.after(node); else ziel.append(node);
      }
    } else {
      for (const [node, ph] of herkunft) ph.replaceWith(node);
      herkunft.clear();
    }
    for (const g of nav.querySelectorAll('.nav-group')) {
      if (an && !g.querySelector('.sidebar-item')) { g.hidden = true; versteckt.add(g); } else if (versteckt.delete(g)) g.hidden = false;
    }
    for (const g of beruehrt) {
      kopfNachziehen(g);
      if (an && g.querySelector('.sidebar-item.active') && !g.classList.contains('open')) { g.classList.add('open'); geoeffnet.add(g); }
    }
    if (!an) { for (const g of geoeffnet) g.classList.remove('open'); geoeffnet.clear(); beruehrt.clear(); }
  }
  const brand = document.querySelector('.topbar .brand');
  const marke = document.createElement('a');
  marke.className = 'px-leiste-marke'; marke.href = brand?.getAttribute('href') || '/';
  marke.textContent = brand?.textContent.trim() || 'Praxura'; leiste.prepend(marke);
  const einklappen = document.createElement('button');
  einklappen.type = 'button'; einklappen.className = 'px-einklappen';
  einklappen.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/><path d="m15 10-2 2 2 2"/></svg><span>Menü einklappen</span>';
  einklappen.addEventListener('click', () => { if (aktiv()) document.getElementById('sidebarCollapseBtn')?.click(); });
  leiste.append(einklappen);
  verdrahteFlyout(aktiv);
  const profil = verdrahteProfil(() => k.name?.() || '', aktiv);
  const neu = verdrahteNeu(aktiv);
  const schublade = verdrahteSchublade(aktiv);
  const suche = montierePatientensuche(k.suche, aktiv);
  // Telefon und Tablet hochkant: Leiste unten, eigener Kalenderkopf (Kemal 25.12.2026).
  const kalenderMobil = k.kalender ? montiereKalenderMobil(k.kalender, { uid, rolle }) : null;
  let team = /** @type {ReturnType<typeof montiereTeamMobil>} */ (null);   // montiereMobil ruft nachWechsel schon beim Einhängen
  let einst = /** @type {ReturnType<typeof montiereEinstellungenMobil>} */ (null);
  const mobil = montiereMobil({ aktiv, name: () => k.name?.() || '', verlassenErlaubt: k.verlassenErlaubt, nachWechsel: () => { kalenderMobil?.aktualisieren(); team?.aktualisieren(); einst?.aktualisieren(); } });
  einst = montiereEinstellungenMobil({ verlassenErlaubt: k.verlassenErlaubt });
  team = montiereTeamMobil({ verlassenErlaubt: k.verlassenErlaubt, kalenderVon: kalenderMobil ? (id) => { kalenderMobil.zeigePerson(id); /** @type {HTMLElement | null} */ (document.querySelector('.px-mobil-leiste [data-ziel="calendar"]'))?.click(); } : undefined });
  wacheNeueVersion({ gesperrt: () => gesperrt || !!document.querySelector('#kioskOverlay:not([hidden])')?.getClientRects().length, verlassenErlaubt: k.verlassenErlaubt });
  // Einstellungen nutzt module/einstellungen-nav.js (design/praxis-seiten.css) — keine doppelte px-abschnitte-Leiste.
  const abschnitte = [];
  const widgets = [marke, einklappen, profil?.wrap, neu?.wrap].filter(Boolean);

  function aktualisieren() {
    if (String(k.uid?.()) !== uid || k.rolle?.() !== rolle || String(k.scope?.()) !== scope) gesperrt = true;
    const an = aktiv();
    // Kemal 23.11.2026 (redesign/HANDWERK-LOGIK.md, Regel 4): keine Emojis in BEIDEN Designs.
    emojisAus();
    if (an) html.dataset.pxShell = 'v2'; else delete html.dataset.pxShell;
    html.classList.toggle('px-profil-bereit', an && !!profil);
    html.classList.toggle('px-neu-bereit', an && !!neu);
    for (const node of widgets) node.hidden = !an;
    if (!an) { profil?.schliesse(); neu?.schliesse(); schliesseFlyout(); }
    try { umzug(an); } catch (fehler) { console.error('[shell] zuordnung', fehler); }
    for (const node of nav.querySelectorAll('.nav-group-header, .sidebar-item')) {
      merke(node);
      if (an) {
        if (node.matches('.nav-group-header')) {
          const lang = node.querySelector('.nav-group-label')?.textContent?.trim() || '';
          node.dataset.kurz = KURZ[node.closest('.nav-group')?.dataset.groupId] || (lang.length > 9 ? lang.slice(0, 8) + '.' : lang);
          node.title = lang;
        } else {
          if (!node.title) node.title = node.textContent.trim();
          const kurz = node.parentElement === nav && KURZ_DIREKT[node.dataset.panel];   // 72-px-Leiste: lange Namen direkter Einträge
          if (kurz) node.dataset.kurz = kurz;
        }
      } else {
        const original = originale.get(node);
        for (const [attr, value] of [['title', original.title], ['data-kurz', original.kurz]]) {
          if (value === null) node.removeAttribute(attr); else node.setAttribute(attr, value);
        }
      }
    }
    const zu = leiste.classList.contains('collapsed');
    einklappen.setAttribute('aria-expanded', String(!zu));
    einklappen.title = zu ? 'Menü ausklappen' : 'Menü einklappen';
    einklappen.querySelector('span').textContent = einklappen.title;
    kopfRollen(); schublade?.aktualisieren(); profilAuffrischen();
    suche?.aktualisieren();
    const panel = document.querySelector('.panel.active')?.id.replace(/^panel-/, '');
    if (an && /^[a-z0-9-]{1,40}$/.test(panel || '')) html.dataset.pxPanel = panel;
    else delete html.dataset.pxPanel;
    mobil?.aktualisieren(); kalenderMobil?.aktualisieren();
  }
  const designObserver = new MutationObserver(aktualisieren);
  designObserver.observe(html, { attributes: true, attributeFilter: ['data-design'] });
  const navObserver = new MutationObserver(() => { schliesseFlyout(); aktualisieren(); });
  navObserver.observe(nav, { childList: true, subtree: true });
  const sidebarObserver = new MutationObserver(aktualisieren);
  sidebarObserver.observe(leiste, { attributes: true, attributeFilter: ['class'] });
  const panelObserver = new MutationObserver(() => { schliesseFlyout(); aktualisieren(); });
  main.querySelectorAll('.panel').forEach(panel => panelObserver.observe(panel, { attributes: true, attributeFilter: ['class'] }));
  instanz = { aktualisieren, patientenAuffrischen: () => suche?.auffrischen(), deaktivieren() { gesperrt = true; aktualisieren(); for (const a of abschnitte) a.zerstoeren(); } };
  aktualisieren();
  return instanz;
}

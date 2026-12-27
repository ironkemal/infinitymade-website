/**
 * post-ansicht.js — Seiten „Zuweiser" und „Patientenpost": links der Mail-Assistent und die Kontakte,
 * rechts genau eine Sache.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Laden, Speichern, Löschen, der Assistent
 * und das Schreibfenster bleiben in dashboard.js (module/box-nur-saas-tabellen.test.js zählt dort die
 * Zugriffe auf b2b_contacts). Hier steht nur, was beide Seiten gleich zeichnen.
 */

'use strict';

import { startZeileHtml, verdrahteStart, zeigeFilter } from './start-ansicht.js?v=20261227st5';
import { esc, eintragHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';

const assistent = (/** @type {string} */ art) => `${art}-assistent`;   // Zeile „Mail-Assistent" (dashboard.html)
const OHNE_MAIL = 'Ohne E-Mail-Adresse';
const STATUS = /** @type {Record<string, string>} */ ({ prospect: 'Interessent', contacted: 'Kontaktiert', partner: 'Partner', inactive: 'Inaktiv' });

/** @typedef {{ zurueck: string, name: (r: any) => string, satz: (r: any) => [string, boolean], unter: (r: any) => string, paare: (r: any) => any[],
 *   suchtext: (r: any) => string, leer: string, knoepfe: (r: any) => any, mehr: (r: any) => boolean }} Art */

/** @type {Record<string, Art>} */
export const ARTEN = {
  b2b: {
    zurueck: 'Zuweiser', leer: 'Noch keine Kontakte.',
    name: (r) => r.company_name || 'Ohne Namen',
    satz: (r) => [[r.contact_name, STATUS[r.status] || r.status].filter(Boolean).join(', '), false],
    unter: (r) => STATUS[r.status] || r.status || '',
    paare: (r) => [['Ansprechpartner', r.contact_name], ['Telefon', r.phone], ['E-Mail', r.email], ['Notiz', r.notes]],
    suchtext: (r) => `${r.company_name || ''} ${r.contact_name || ''}`,
    knoepfe: (r) => (r.email ? { haupt: { akt: 'schreiben', text: 'E-Mail schreiben' }, neben: [{ akt: 'bearbeiten', text: 'Bearbeiten' }] } : { haupt: { akt: 'bearbeiten', text: 'Bearbeiten' } }),
    mehr: () => true,
  },
  b2c: {
    zurueck: 'Patientenpost', leer: 'Noch keine Patienten.',
    name: (r) => r.title || 'Ohne Namen',
    satz: (r) => (r.email ? [r.email, false] : ['Keine E-Mail-Adresse', true]),
    unter: (r) => r.statusText || '',
    paare: (r) => [['E-Mail', r.email || 'Nicht hinterlegt', !r.email], ['Telefon', r.phone]],
    suchtext: (r) => `${r.title || ''} ${r.email || ''} ${r.phone || ''}`,
    knoepfe: () => ({ haupt: { akt: 'schreiben', text: 'E-Mail schreiben' } }),
    mehr: () => false,
  },
};

/** @type {Record<string, { zeilen: any[], gewaehlt: string, tun: any, ohneMail: boolean, mehr: ReturnType<typeof mehrMenue> | null }>} */
const stand = {};
const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

/**
 * Liste neu zeichnen; die Auswahl bleibt. Verschwindet der gewählte Kontakt (gelöscht), steht wieder der Assistent da.
 * @param {'b2b' | 'b2c'} art @param {any[]} zeilen
 * @param {{ schreiben: (r: any) => void, bearbeiten?: (r: any) => void, loeschen?: (r: any) => void }} tun
 */
export function zeichnePost(art, zeilen, tun) {
  const s = stand[art] ||= { zeilen, gewaehlt: assistent(art), tun, ohneMail: false, mehr: null };
  Object.assign(s, { zeilen, tun });
  verdrahten(art);
  const a = ARTEN[art], q = String(el(`${art}Search`).value || '').trim().toLowerCase();
  if (s.gewaehlt !== assistent(art) && !zeilen.some((r) => r.id === s.gewaehlt)) { s.gewaehlt = assistent(art); zeigePerson(el(`${art}MainContent`), false); }
  const fehlt = zeilen.filter((r) => !r.email);
  if (!fehlt.length || q) s.ohneMail = false;
  const treffer = q ? zeilen.filter((r) => a.suchtext(r).toLowerCase().includes(q)) : s.ohneMail ? fehlt : zeilen;
  zeigeFilter(el(`${art}MainContent`), s.ohneMail ? OHNE_MAIL : '', fehlt.length);
  el(`${art}OhneMail`).innerHTML = fehlt.length && !q && !s.ohneMail ? startZeileHtml({ schluessel: 'mail', zahl: fehlt.length, titel: OHNE_MAIL }) : '';
  el(`${art}TableBody`).innerHTML = treffer.map((r) => { const [unten, rot] = a.satz(r); return eintragHtml({ id: r.id, name: a.name(r), unten, rot }); }).join('');
  el(`${art}Empty`).hidden = treffer.length > 0;
  el(`${art}Empty`).textContent = zeilen.length ? 'Niemand passt zur Suche.' : a.leer;
  zeichneDetail(art);
}

/** @param {string} art */
function zeichneDetail(art) {
  const s = stand[art], a = ARTEN[art], r = s.zeilen.find((x) => x.id === s.gewaehlt), ziel = el(`${art}Person`);
  markiere(el(`${art}MainContent`), s.gewaehlt);
  el(`${art}Assistent`).hidden = !!r;
  ziel.hidden = !r;
  if (!r) { ziel.innerHTML = ''; return; }
  ziel.innerHTML = `${zurueckHtml(a.zurueck)}<h2>${esc(a.name(r))}</h2>${a.unter(r) ? `<p class="ga-unter">${esc(a.unter(r))}</p>` : ''}${paareHtml(a.paare(r))}${knoepfeHtml(a.knoepfe(r))}`;
  if (a.mehr(r)) s.mehr?.einsetzen(ziel);
}

/** @param {string} art */
function verdrahten(art) {
  const huelle = el(`${art}MainContent`), s = stand[art];
  if (huelle.dataset.gaVerdrahtet) return;
  const platz = document.createElement('div');
  platz.id = `${art}OhneMail`; platz.className = 'ga-start-kurz';
  el(`${art}TableBody`).before(platz);
  verdrahteStart(huelle, { filtere: (k) => { s.ohneMail = !!k; zeichnePost(/** @type {'b2b' | 'b2c'} */ (art), s.zeilen, s.tun); }, zurStart: () => { s.gewaehlt = assistent(art); zeichneDetail(art); } });
  verdrahteListe(huelle, { waehle: (zeile) => { s.gewaehlt = zeile.dataset.gaId || assistent(art); zeichneDetail(art); } });
  // Vor der Einrichtung ist die Liste verdeckt; Anlegen und Schreiben bleiben über die Einrichtungskarte erreichbar.
  el(`${art}SetupCard`)?.addEventListener('click', (/** @type {Event} */ e) => {
    const vorab = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-post-vorab]'))?.dataset.postVorab;
    if (vorab) el(vorab)?.click();
  });
  const gewaehlt = () => s.zeilen.find((x) => x.id === s.gewaehlt);
  s.mehr = mehrMenue(`${art}Mehr`, () => (s.tun.loeschen ? [{ text: 'Löschen', tun: () => s.tun.loeschen(gewaehlt()) }] : []));
  huelle.addEventListener('click', (/** @type {Event} */ e) => {
    const akt = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-ga-akt]'))?.dataset.gaAkt;
    if (akt && gewaehlt()) s.tun[akt]?.(gewaehlt());
  });
}

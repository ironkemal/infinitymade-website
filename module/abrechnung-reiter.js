/**
 * abrechnung-reiter.js — EIN Menüeintrag „Abrechnung“ mit Reitern und einer Übersicht (Kemal, 25.12.2026:
 * „passiert scheinbar an mehreren Stellen; wenn ein Kunde fragt, könnte ich es nicht erklären“).
 *
 * Leitgedanke: Wer zahlt? Krankenkasse oder Patient. Gilt in beiden Designs.
 * Ordnet nur an. Rechte, module_visibility und Plan hat renderSidebar vorher entschieden; Reiter und Schritte
 * entstehen ausschließlich aus dessen sichtbaren Einträgen. Nie eine feste Liste zeigen: switchPanel prüft nur
 * das Recht, nicht Rolle und Plan, ein fester Reiter „Krankenkasse“ würde §302 also für andere öffnen.
 * Die Bereiche selbst (Panel-IDs) sind unverändert. Ihre Leistenknöpfe bleiben verborgen im DOM, weil Startseite,
 * Kopfsuche und Tageszentrale daran ablesen, was erlaubt ist.
 */

export const START = 'abrechnung-start';

/** @typedef {{ id: string, group?: string, sidebarPosition?: string }} Eintrag */

/** Reihenfolge = Weg des Geldes, danach Nachschlagen. @type {readonly (readonly [string, string])[]} */
const REITER = Object.freeze([
  ['abrechnung', 'Krankenkasse (§302)'], ['rechnungen', 'Rechnungen'], ['mahnwesen', 'Mahnwesen'],
  ['belegliste', 'Zahlungsjournal'], ['statistik', 'Auswertungen'],
]);
/** Was sonst allein in der Gruppe übrig bliebe. Behandeln gehört zum Patienten, Preise zur Praxis. @type {Record<string, string>} */
const UMZUG = { services: 'team', verordnungen: 'patienten', 'podologie-billing': 'patienten' };

/**
 * Reine Hilfe (testbar). Unter zwei Reitern bleibt alles wie bisher (z. B. Empfang nur mit „Rechnungen“).
 * @template {Eintrag} E
 * @param {E[]} sichtbar
 * @returns {{ rest: E[], reiter: E[] }}
 */
export function planeAbrechnung(sichtbar) {
  const reiter = REITER.flatMap(([id]) => sichtbar.filter((e) => e.id === id && e.group === 'abrechnung'));
  if (reiter.length < 2) return { rest: sichtbar, reiter: [] };
  const rest = sichtbar.filter((e) => !reiter.includes(e))
    .map((e) => (e.group === 'abrechnung' && UMZUG[e.id] ? { ...e, group: UMZUG[e.id] } : e));
  // Verordnungen direkt hinter „Patienten“, wie im neuen Design schon immer (leiste-zuordnung.js).
  const von = rest.findIndex((e) => e.id === 'verordnungen'), vor = rest.findIndex((e) => e.id === 'kunden');
  if (von > vor && vor >= 0) rest.splice(vor + 1, 0, ...rest.splice(von, 1));
  return { rest, reiter };
}

/**
 * Schritte der Übersicht: [Überschrift, Erklärung, Ziel, Knopf]. Ein Schritt ohne erlaubtes Ziel entfällt.
 * @param {(id: string) => boolean} darf
 */
export function wege(darf) {
  const behandeln = darf('podologie-billing') ? 'podologie-billing' : 'verordnungen';
  /** @type {[string, string, string, string][]} */
  const kasse = [
    ['Behandeln', 'Jede Behandlung dokumentieren, bis die Verordnung fertig ist.', behandeln, behandeln === 'verordnungen' ? 'Verordnungen' : 'Behandlungen'],
    ['Datei für die Kasse vorbereiten', 'Fertige Verordnungen auswählen, prüfen und die Datei einreichen.', 'abrechnung', 'Krankenkasse'],
    ['Zahlung der Kasse buchen', 'Ist das Geld da, tragen Sie es bei derselben Abrechnung ein.', 'abrechnung', 'Krankenkasse'],
  ];
  /** @type {[string, string, string, string][]} */
  const patient = [
    ['Rechnung schreiben', 'Für Privatleistungen. Zuzahlung und Ausfallrechnung entstehen direkt am Termin.', 'rechnungen', 'Rechnungen'],
    ['Zahlung buchen', 'Was noch offen ist, steht unter „Offene Posten“.', 'rechnungen', 'Offene Posten'],
    ['Erinnern, wenn nichts kommt', 'Erinnerung und Mahnung für überfällige Rechnungen, Ausfallrechnungen und Zuzahlungen.', 'mahnwesen', 'Mahnwesen'],
  ];
  /** @type {[string, string, string, string][]} */
  const nachschlagen = [
    ['Zahlungsjournal', 'Jede Zahlung von Patienten, mit Export für die Steuerberatung.', 'belegliste', 'Öffnen'],
    ['Auswertungen', 'Umsatz und Auslastung der Praxis.', 'statistik', 'Öffnen'],
  ];
  return {
    kasse: darf('abrechnung') ? kasse.filter(([, , ziel]) => darf(ziel)) : [],
    patient: darf('rechnungen') ? patient.filter(([, , ziel]) => darf(ziel)) : [],
    nachschlagen: nachschlagen.filter(([, , ziel]) => darf(ziel)),
  };
}

const SYMBOL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>';

/** @param {string} tag @param {string} klasse @param {string} [text] */
function el(tag, klasse, text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text) e.textContent = text;
  return e;
}

/** @param {string} klasse @param {string} text @param {() => void} tun */
function knopf(klasse, text, tun) {
  const b = /** @type {HTMLButtonElement} */ (el('button', klasse, text));
  b.type = 'button';
  b.addEventListener('click', tun);
  return b;
}

/** @param {(id: string) => boolean} darf @param {(id: string) => unknown} wechsle */
function zeichneUebersicht(darf, wechsle) {
  const main = document.getElementById('mainArea');
  let panel = document.getElementById('panel-' + START);
  if (!panel) {
    panel = el('section', 'panel');
    panel.id = 'panel-' + START;
    main?.append(panel);
  }
  const w = wege(darf);
  const kopf = el('div', 'ar-kopf');
  kopf.append(el('h1', '', 'Wer zahlt die Behandlung?'));
  if (w.kasse.length) kopf.append(el('p', '', 'Entweder die Krankenkasse oder der Patient. Kassenpatienten zahlen meist zusätzlich eine Zuzahlung: Sie läuft über den Weg „Der Patient zahlt“.'));
  const karten = el('div', 'ar-karten');
  for (const [titel, schritte] of /** @type {const} */ ([['Die Krankenkasse zahlt', w.kasse], ['Der Patient zahlt', w.patient]])) {
    if (!schritte.length) continue;
    const karte = el('section', 'ar-karte');
    const liste = el('ol', 'ar-schritte');
    for (const [name, text, ziel, beschriftung] of schritte) {
      const li = el('li', '');
      const b = el('div', 'ar-text');
      b.append(el('strong', '', name), el('span', '', text));
      const k = knopf('btn-ghost btn-sm', beschriftung, () => wechsle(ziel));
      k.setAttribute('aria-label', `${name}: ${beschriftung} öffnen`);
      li.append(b, k);
      liste.append(li);
    }
    karte.append(el('h2', '', titel), liste);
    karten.append(karte);
  }
  const unten = el('div', 'ar-unten');
  for (const [name, text, ziel] of w.nachschlagen) {
    const b = knopf('ar-nachschlagen', '', () => wechsle(ziel));
    b.append(el('strong', '', name), el('span', '', text));
    unten.append(b);
  }
  panel.replaceChildren(kopf, karten, unten);
}

/**
 * Aus renderSidebar: bündelt die Einträge, zeichnet Reiterleiste und Übersicht.
 * @template {Eintrag} E
 * @param {{ sichtbar: E[], nav: HTMLElement, aktiv: string, renderItem: (e: E) => HTMLElement, wechsle: (id: string) => unknown }} o
 * @returns {{ rest: E[], eintrag: HTMLElement | null }}  eintrag ersetzt die Gruppe „Abrechnung“
 */
export function buendleAbrechnung({ sichtbar, nav, aktiv, renderItem, wechsle }) {
  const { rest, reiter } = planeAbrechnung(sichtbar);
  const main = document.getElementById('mainArea');
  let leiste = document.getElementById('abrechnungReiter');
  const drin = aktiv === START || reiter.some((e) => e.id === aktiv);
  if (leiste) leiste.hidden = !reiter.length || !drin;
  if (!reiter.length || !main) return { rest: sichtbar, eintrag: null };

  const ziele = el('div', '');
  ziele.hidden = true;
  ziele.dataset.pxReiterziele = '';
  for (const e of reiter) { const b = renderItem(e); b.classList.remove('active'); ziele.append(b); }
  nav.append(ziele);

  zeichneUebersicht((id) => sichtbar.some((e) => e.id === id), wechsle);
  if (!leiste) {
    leiste = el('nav', 'ar-leiste');
    leiste.id = 'abrechnungReiter';
    leiste.setAttribute('aria-label', 'Abrechnung');
    main.insertBefore(leiste, main.querySelector(':scope > .panel'));
  }
  leiste.hidden = !drin;
  const fokus = leiste.contains(document.activeElement);
  leiste.replaceChildren(...[/** @type {readonly [string, string]} */ ([START, 'Übersicht']), ...REITER.filter(([id]) => reiter.some((e) => e.id === id))].map(([id, text]) => {
    const b = knopf('ar-reiter', text, () => { if (id !== aktiv) wechsle(id); });
    b.dataset.reiter = id;
    if (id === aktiv) b.setAttribute('aria-current', 'page');
    return b;
  }));
  if (fokus) /** @type {HTMLElement | null} */ (leiste.querySelector('[aria-current]'))?.focus({ preventScroll: true });

  const eintrag = knopf('sidebar-item' + (drin ? ' active' : ''), '', () => wechsle(START));
  eintrag.dataset.panel = START;
  eintrag.innerHTML = `<span class="icon">${SYMBOL}</span><span>Abrechnung</span>`;
  return { rest, eintrag };
}

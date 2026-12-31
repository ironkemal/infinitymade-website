/**
 * doku-abschnitte.js — Abschnitte in einem Dokumentationseintrag: Kürzel (M, Z, BS …), Erkennen, Zeichnen, Eintippen.
 *
 * Warum (31.12.2026): Ein Termin soll sich mit einem Blick lesen lassen (Maßnahmen, Ziel, Besonderheiten), ohne dass jeder
 * Abschnitt ein eigener Eintrag mit eigenem Fenster wird. Ein Abschnitt ist deshalb nur eine Zeile „Name: Text“ im
 * vorhandenen Eintrag, wie Logopädie und Ergotherapie sie beim Abschließen schon schreiben. Keine neue Spalte; alte
 * Einträge bleiben, wie sie sind, und jeder Text ist auch ohne diese Datei lesbar.
 *
 * Kein `document` beim Laden. Erste Verwendung: behandlungsdoku.js (Zeitleiste, Eintrags- und Abschlussfenster),
 * behandlungsdoku-daten.js (was in den Arztbericht darf).
 */
'use strict';

/**
 * @typedef {{ kuerzel: string, name: string, bericht: boolean, haeufig?: boolean, auch?: string[], kategorie?: string }} Abschnitt
 *   bericht: darf in den Therapiebericht · haeufig: Knopf immer sichtbar · auch: ältere Schreibweisen
 *   kategorie: zählt beim Filtern der Zeitleiste zu dieser Kategorie
 */
/**
 * Reihenfolge der Knöpfe. Kürzel (physio, 31.12.2026): „MT“ ist im Heilmittelkatalog Manuelle Therapie, Messung und Tests heißen
 * deshalb „T“. „B“ allein gibt es nicht: Es könnte Befund oder Besonderheiten meinen, und nur eines davon darf in den Arztbericht.
 * @type {readonly Abschnitt[]}
 */
export const ABSCHNITTE = Object.freeze([
  { kuerzel: 'M', name: 'Maßnahmen', bericht: true, haeufig: true, auch: ['Maßnahme', 'Leistung'], kategorie: 'behandlung' },
  { kuerzel: 'R', name: 'Reaktion', bericht: true, haeufig: true, auch: ['Reaktion des Patienten', 'Wirkung'] },
  { kuerzel: 'BS', name: 'Besonderheiten', bericht: false, haeufig: true, auch: ['Besonderheit'], kategorie: 'besonderheit' },
  { kuerzel: 'Z', name: 'Ziel', bericht: true, haeufig: true, auch: ['Ziele', 'Therapieziel'], kategorie: 'ziel' },
  { kuerzel: 'H', name: 'Hilfsmittel', bericht: true, haeufig: true },
  { kuerzel: 'EÜ', name: 'Eigenübungen', bericht: false, haeufig: true, auch: ['Eigenübung'], kategorie: 'eigenuebung' },
  { kuerzel: 'A', name: 'Anamnese', bericht: false },
  { kuerzel: 'AB', name: 'Aufnahmebefund', bericht: true, kategorie: 'befund' },
  { kuerzel: 'BF', name: 'Befund', bericht: true, kategorie: 'befund' },
  { kuerzel: 'BE', name: 'Beschwerden und Einschränkungen', bericht: true, auch: ['Beschwerden', 'Einschränkungen'], kategorie: 'befund' },
  { kuerzel: 'D', name: 'Diagnose', bericht: true },
  { kuerzel: 'KU', name: 'Körperliche Untersuchung', bericht: true, kategorie: 'befund' },
  { kuerzel: 'T', name: 'Messung und Tests', bericht: true, auch: ['Tests', 'Messung', 'Messwerte'], kategorie: 'befund' },
  { kuerzel: 'MA', name: 'Medikation und Allergien', bericht: false, auch: ['Medikation', 'Allergien'] },
  { kuerzel: 'S', name: 'Sozialanamnese', bericht: false },
  { kuerzel: 'N', name: 'Nächste Behandlung', bericht: false, auch: ['Nächstes Mal'] },
  { kuerzel: 'AS', name: 'Absprache', bericht: false, auch: ['Absprachen'], kategorie: 'absprache' },
]);

const NACH_NAME = new Map(ABSCHNITTE.flatMap((a) => [a.name, ...(a.auch || [])].map((n) => [n.toLocaleLowerCase('de'), a])));
const NACH_KUERZEL = new Map(ABSCHNITTE.map((a) => [a.kuerzel, a]));
const RE_KOPF = /^\s*([A-ZÄÖÜ][A-Za-zÄÖÜäöüß ]{2,40}?)\s*:\s*(.*)$/;

const esc = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => /** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Text in Abschnitte teilen. Zeilen ohne bekannte Überschrift gehören zum Abschnitt darüber, vor der ersten zu keinem.
 * @param {string} text
 * @returns {Array<{ abschnitt: Abschnitt|null, name: string, text: string }>} name: so, wie er im Text steht
 */
export function zerlege(text) {
  /** @type {Array<{ abschnitt: Abschnitt|null, name: string, text: string }>} */
  const teile = [];
  for (const zeile of String(text || '').split('\n')) {
    const m = RE_KOPF.exec(zeile), abschnitt = m && NACH_NAME.get(m[1].toLocaleLowerCase('de'));
    if (m && abschnitt) teile.push({ abschnitt, name: m[1], text: m[2] });
    else if (teile.length) teile[teile.length - 1].text += `\n${zeile}`;
    else teile.push({ abschnitt: null, name: '', text: zeile });
  }
  return teile.map((t) => ({ ...t, text: t.text.trim() })).filter((t) => t.text || t.abschnitt);
}

/** Kategorien, unter denen der Text beim Filtern zusätzlich zu finden ist. @param {string} text */
export const kategorienImText = (text) => new Set(zerlege(text).filter((t) => t.text).map((t) => t.abschnitt?.kategorie).filter(Boolean));

/** Abschnitte, die nicht in den Therapiebericht gehören. @param {string} text @returns {string[]} */
export const nichtImBericht = (text) => [...new Set(zerlege(text).filter((t) => t.abschnitt && !t.abschnitt.bericht && t.text).map((t) => t.name))];

/** Text ohne die Abschnitte, die nicht in den Therapiebericht gehören; ohne solche Abschnitte unverändert. @param {string} text */
export function berichtTeil(text) {
  if (!nichtImBericht(text).length) return text;
  return zerlege(text).filter((t) => t.text && (!t.abschnitt || t.abschnitt.bericht)).map((t) => (t.name ? `${t.name}: ${t.text}` : t.text)).join('\n');
}

/**
 * Vorlage aus dem letzten Eintrag: Wie der Patient reagiert hat und was besonders war, gilt nur für jenen Tag.
 * @param {string} text
 */
export function alsVorlage(text) {
  const teile = zerlege(text), weg = new Set(['R', 'BS']);
  if (!teile.some((t) => t.abschnitt && weg.has(t.abschnitt.kuerzel))) return String(text || '');
  return teile.filter((t) => t.text && !(t.abschnitt && weg.has(t.abschnitt.kuerzel))).map((t) => (t.name ? `${t.name}: ${t.text}` : t.text)).join('\n');
}

/** Alle Schreibweisen, lange zuerst: „Reaktion des Patienten“ vor „Reaktion“. */
const NAMEN = [...NACH_NAME.keys()].sort((a, b) => b.length - a.length);
const RE_GESPROCHEN = new RegExp(`(^|[.!?;:]\\s+|\\n)(${NAMEN.join('|')})(?:\\s*[:,.]\\s*|\\s+)(?!(?:ist|sind|war|waren|wird|werden|wurde|wurden|bleibt|bleiben|hat|haben|bei|der|des|und|oder|gegen|keine?)\\b)(?=\\S)`, 'giu');

/**
 * Gesprochene Überschriften ohne KI erkennen: „Maßnahmen Treppensteigen. Ziel sicherer Gang.“ → zwei Abschnitte.
 * Nur am Satzanfang; „Ziel ist …“ bleibt ein Satz. Es kommen nur Zeilenumbruch und Doppelpunkt dazu, kein Wort ändert sich.
 * @param {string} text
 */
export function gliedere(text) {
  return String(text || '').replace(RE_GESPROCHEN, (_, davor, name) => {
    const satzende = davor.trim();
    return `${satzende}${davor === '' ? '' : '\n'}${name[0].toLocaleUpperCase('de')}${name.slice(1)}: `;
  });
}

/** Eintragstext als HTML. Ohne Abschnitte ein Absatz wie bisher. @param {string} text */
export function textHtml(text) {
  const teile = zerlege(text);
  if (!teile.some((t) => t.abschnitt)) return `<p class="doku-text">${esc(String(text || ''))}</p>`;
  return teile.filter((t) => t.text).map((t) => (t.abschnitt
    ? `<div class="doku-abschnitt"><span class="doku-plakette" aria-hidden="true">${t.abschnitt.kuerzel}</span><div><strong class="doku-abschnitt-name">${esc(t.name)}<span class="doku-nur-vorlesen">:</span></strong><p class="doku-text">${esc(t.text)}</p></div></div>`
    : `<p class="doku-text">${esc(t.text)}</p>`)).join('');
}

/** Knopfleiste über dem Textfeld. */
export function leisteHtml() {
  const knopf = (/** @type {Abschnitt} */ a) => `<button type="button" class="doku-kuerzel" data-abschnitt="${a.kuerzel}"><span class="doku-plakette" aria-hidden="true">${a.kuerzel}</span>${a.name}</button>`;
  return `<div class="doku-leiste" role="group" aria-label="Abschnitt einfügen">${ABSCHNITTE.filter((a) => a.haeufig).map(knopf).join('')}
    <details class="doku-leiste-mehr"><summary>Mehr</summary><div>${ABSCHNITTE.filter((a) => !a.haeufig).map(knopf).join('')}</div></details></div>
    <p class="doku-meta doku-leiste-hilfe">Schneller: am Zeilenanfang „M:“ tippen, daraus wird „Maßnahmen:“. <button type="button" class="btn-ghost btn-sm" data-gliedern hidden>In Abschnitte teilen</button></p>`;
}

/**
 * Knopf gedrückt: Steht der Abschnitt schon da, springt der Cursor an dessen Ende, sonst kommt eine neue Zeile ans Ende.
 * @param {string} text @param {string} kuerzel
 * @returns {{ text: string, cursor: number }}
 */
export function fuegeEin(text, kuerzel) {
  const a = NACH_KUERZEL.get(kuerzel);
  if (!a) return { text, cursor: text.length };
  const zeilen = text.split('\n');
  const kopf = (/** @type {string} */ z) => { const m = RE_KOPF.exec(z); return m ? NACH_NAME.get(m[1].toLocaleLowerCase('de')) : undefined; };
  const da = zeilen.findIndex((z) => kopf(z) === a);
  if (da >= 0) {
    let ende = da;
    while (ende + 1 < zeilen.length && !kopf(zeilen[ende + 1])) ende++;
    while (ende > da && !zeilen[ende].trim()) ende--;
    return { text, cursor: zeilen.slice(0, ende + 1).join('\n').length };
  }
  const davor = text.replace(/\s+$/, '');
  const neu = `${davor ? `${davor}\n` : ''}${a.name}: `;
  return { text: neu, cursor: neu.length };
}

/**
 * „M:“ am Zeilenanfang wird „Maßnahmen: “. Bewusst mit Doppelpunkt: „R Schulter“ heißt rechts und bleibt stehen.
 * @param {string} text @param {number} cursor  Stelle direkt hinter dem Doppelpunkt
 * @returns {{ text: string, cursor: number } | null}
 */
export function loeseKuerzelAuf(text, cursor) {
  const start = text.lastIndexOf('\n', cursor - 1) + 1;
  const m = /^([A-ZÄÖÜ]{1,2}):$/.exec(text.slice(start, cursor));
  const a = m && NACH_KUERZEL.get(m[1]);
  if (!a) return null;
  const rest = text.slice(cursor), kopf = `${a.name}:${rest.startsWith(' ') ? '' : ' '}`;
  return { text: text.slice(0, start) + kopf + rest, cursor: start + kopf.length };
}

/** @param {any} feld Textarea @param {any} wurzel  Element mit der Knopfleiste */
export function verdrahteAbschnitte(feld, wurzel) {
  if (!feld || !wurzel) return;
  feld._abschnitte = true;   // notiz-ki.js bietet nur hier „Kürzen“ an
  const setze = (/** @type {{ text: string, cursor: number }} */ r) => {
    if (r.text.length > (feld.maxLength > 0 ? feld.maxLength : Infinity)) return;
    const neu = r.text !== feld.value;
    if (neu) feld.value = r.text;
    feld.focus();
    feld.setSelectionRange(r.cursor, r.cursor);
    if (neu) feld.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const teilen = wurzel.querySelector('[data-gliedern]');
  const pruefe = () => { if (teilen) teilen.hidden = gliedere(feld.value) === feld.value; };
  pruefe();
  feld.addEventListener('input', (/** @type {any} */ e) => {
    pruefe();
    if (e.inputType !== 'insertText' || e.data !== ':' || e.isComposing) return;
    const r = loeseKuerzelAuf(feld.value, feld.selectionStart);
    if (r) setze(r);
  });
  wurzel.addEventListener('click', (/** @type {any} */ e) => {
    if (feld.disabled || feld.readOnly) return;
    if (e.target.closest?.('[data-gliedern]')) { const text = gliedere(feld.value); setze({ text, cursor: text.length }); return; }
    const k = e.target.closest?.('[data-abschnitt]')?.dataset.abschnitt;
    if (k) setze(fuegeEin(feld.value, k));
  });
}

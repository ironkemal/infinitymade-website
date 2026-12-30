// @ts-check
/**
 * rezept-abgleich.js — Barcode gegen den gedruckten Text derselben Verordnung.
 *
 * Der Barcode füllt die Maske. Danach liest der Browser im Hintergrund den Text auf dem Bild
 * (`rezept-text-scan.js`, ohne KI-Dienst). Der Barcode geht vor (Kemal 30.12.2026): Was er nicht enthält, kommt vom
 * Papier dazu; wo beide etwas anderes sagen, bleibt der Barcode stehen und das Feld wird gelb. Übereinstimmung ist keine
 * Bedingung. Am Ende gilt das Papier, die Bestätigung durch den Menschen bleibt Pflicht.
 *
 * Regeln (gkv-302 + legal-de, 25.12.2026):
 *   · Nicht lesbar ist kein Unterschied und wird auch so genannt.
 *   · Ein ICD-10-Kode wird nie gekürzt verglichen (E11.7 ist nicht E11.74).
 *   · Kästchen, Unterschrift, Stempel und Handschrift liest das Programm nicht; darauf weist es hin.
 *   · Gelesener Text geht nur in `textContent` und Feldwerte, nie in Protokoll oder Speicher.
 */

// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { normalizeIcd, normDgCode } from '../icd-dg-match.js?v=20261001b';
import { podologiePositionFuerText } from './podologie-heilmittel-position.js';
// @ts-ignore TS2307
import { beiEntfernen, ergaenzeVomPapier, nimmBestaetigungZurueck } from './rezept-barcode-bestaetigung.js?v=20261230bc1';

import { richteGerade, sucheInQuelle } from './blatt-erkennung.js?v=20261226ks1';
// @ts-ignore TS2307
import { ikAbweichung } from './rezept-ik.js?v=20261230of3';
// @ts-ignore TS2307
import { ocrAlsPatientkopf } from './verordnung-aus-ocr.js?v=20261228m3';
// @ts-ignore TS2307
import { entferneMarken, markenErklaerung, markiereFelder } from './rezept-feld-marken.js?v=20261230of3';

/** Maskenfeld je verglichener Angabe. @type {Record<string, string>} */
const FELD = { heilmittel: 'rzHm', einheiten: 'rzAnzahl', diagnosegruppe: 'rzDg', icd10: 'rzIcd', ausstellungsdatum: 'rzAusstDate', frequenz: 'rzFreq' };
/** Diese Angaben tragen eine Prüfziffer oder feste Form: Ein Unterschied ist einer. Namen und Straßen liest das Programm zu ungenau. */
const VERLAESSLICH = ['rzPatGeb', 'rzPatVersNr', 'rzPatKasseIk', 'rzLanr', 'rzBsnr'];

/**
 * @typedef {'gleich' | 'anders' | 'nachtrag' | 'ansehen' | 'unlesbar'} Stand
 * @typedef {{
 *   feld: string, name: string, stand: Stand, barcode: string, papier: string,
 *   ziel?: { id: string, wert: string }, eingetragen?: boolean,
 * }} Befund `ziel`: Maskenfeld für den Wert vom Papier; `eingetragen`: er steht schon darin, weil der Barcode dort leer war
 */

/** Diagnosesicherheit und Seite („E11.74 G R") sowie †, * und ! gehören nicht zum Vergleich. @param {any} wert */
const icd = (wert) => normalizeIcd(String(wert ?? '').trim().split(/\s+/)[0]).replace(/[†*!]$/, '');
/** @param {any} wert */
const wortlaut = (wert) => String(wert ?? '').toLowerCase().replace(/[^\p{L}\d]/gu, '');
/** „1-2x wöchentlich", „1 – 2" → „1-2" @param {any} wert */
const haeufigkeit = (wert) => {
  const m = String(wert ?? '').match(/(\d{1,2})(?:\s*(?:[-–]|bis)\s*(\d{1,2}))?/);
  return m ? [m[1], m[2]].filter(Boolean).map(Number).join('-') : '';
};
/** @param {any} iso */
const tag = (iso) => String(iso ?? '').replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3.$2.$1');

/**
 * Reiner Vergleich, ohne Oberfläche.
 * @param {any} barcode `parsed` aus dem Barcode
 * @param {any} text `parsed` aus dem gedruckten Text, `null` = nichts sicher lesbar
 * @returns {Befund[]}
 */
export function vergleicheVerordnung(barcode, text) {
  const b = barcode?.rezept || {}, t = text?.rezept || {};
  /** @type {Befund[]} */
  const befunde = [];
  /**
   * @param {string} feld @param {string} name @param {any} links @param {any} rechts
   * @param {(wert: any) => string} norm @param {{ id?: string, zeige?: (wert: any) => string }} [o]
   */
  const pruefe = (feld, name, links, rechts, norm, { id, zeige = String } = {}) => {
    const l = norm(links), r = norm(rechts);
    /** @type {Stand} */
    const stand = !r ? 'unlesbar' : !l ? 'nachtrag' : l === r ? 'gleich' : 'anders';
    /** @type {Befund} */
    const befund = { feld, name, stand, barcode: l ? zeige(links) : '', papier: r ? zeige(rechts) : '' };
    if (id && (stand === 'anders' || stand === 'nachtrag')) befund.ziel = { id, wert: String(rechts) };
    befunde.push(befund);
  };

  // Mehrere Heilmittelzeilen: Der Text wird nur bei genau einer Zeile gelesen, ein Vergleich wäre geraten.
  const mehrere = Array.isArray(b.heilmittel_items) && b.heilmittel_items.length > 1;
  const hmPapier = mehrere ? '' : t.heilmittel;
  const ergo = b.therapiebereich === 'ergo';
  const posB = ergo ? b.heilmittel_position : podologiePositionFuerText(b.heilmittel);
  const posT = ergo ? hmPapier && t.heilmittel_position : podologiePositionFuerText(hmPapier);
  /** @type {Stand} Bezeichnungen sind frei geschrieben („KG", „Krankengymnastik"): ungleicher Wortlaut ist kein Beweis. */
  const hmStand = !wortlaut(hmPapier) ? 'unlesbar'
    : wortlaut(b.heilmittel) === wortlaut(hmPapier) ? 'gleich'
      // Gleiche Position heißt nicht gleiches Heilmittel (Hornhautabtragung und Nagelbearbeitung teilen sich eine).
      : !wortlaut(b.heilmittel) ? 'nachtrag' : posB && posT && posB !== posT ? 'anders' : 'ansehen';
  befunde.push({ feld: 'heilmittel', name: 'Heilmittel', stand: hmStand, barcode: String(b.heilmittel || ''), papier: String(hmPapier || ''),
    ...(hmStand === 'nachtrag' ? { ziel: { id: 'rzHm', wert: String(hmPapier) } } : {}) });

  const zahl = (/** @type {any} */ n) => (Number(n) > 0 ? String(Number(n)) : '');
  pruefe('einheiten', 'Einheiten', b.anzahl_einheiten, mehrere ? '' : t.anzahl_einheiten, zahl, { id: 'rzAnzahl' });
  pruefe('diagnosegruppe', 'Diagnosegruppe', b.diagnosegruppe, t.diagnosegruppe, normDgCode, { id: 'rzDg' });

  // Zwei ICD-Felder als Menge: Gelesen wird ein Kode, er darf in jedem der beiden stehen.
  const zweiter = icd(b.icd10_2);
  if (icd(t.icd10) && icd(t.icd10) === zweiter) {
    befunde.push({ feld: 'icd10', name: 'ICD-10', stand: 'gleich', barcode: String(b.icd10_2), papier: String(t.icd10) });
  } else pruefe('icd10', 'ICD-10', b.icd10 || b.icd10_2, t.icd10, icd, zweiter ? {} : { id: 'rzIcd' });

  pruefe('ausstellungsdatum', 'Ausstellungsdatum', barcode?.arzt?.ausstellungsdatum, text?.arzt?.ausstellungsdatum,
    (wert) => String(wert ?? ''), { id: 'rzAusstDate', zeige: tag });
  pruefe('frequenz', 'Frequenz', b.frequenz, t.frequenz, haeufigkeit);
  return befunde;
}

const LAEUFT = 'Gedruckter Text wird zum Vergleich gelesen. Sie können schon weiterarbeiten.';
const NICHT_LESBAR = 'Der gedruckte Text war nicht sicher lesbar. Bitte alle Angaben mit der Papierverordnung vergleichen.';
const KEIN_UNTERSCHIED = 'In den verglichenen Feldern kein Unterschied erkannt. Bitte trotzdem prüfen.';
const UNTERSCHIED = 'Barcode und gedruckter Text weichen hier ab. Bitte mit der Papierverordnung vergleichen.';
const NACHTRAG = 'Steht nur auf dem Papier, nicht im Barcode. Nachtrag? Bitte Arztunterschrift und Datum prüfen.';
const EINGETRAGEN = 'Vom Papier eingetragen, im Barcode steht dazu nichts. Nachtrag von Hand? Dann bitte Arztunterschrift und Datum prüfen.';
const ANSEHEN = 'Anderer Wortlaut. Bitte prüfen, ob dasselbe Heilmittel gemeint ist.';
const SELBST = 'Kästchen, Unterschrift, Stempel und Handschrift liest Praxura nicht. Bitte am Papier prüfen.';

/** @param {string} text @param {string} [farbe] */
function satz(text, farbe = 'var(--text-main)') {
  const p = document.createElement('p'); p.textContent = text;
  p.style.cssText = `font-size:13px;margin:4px 0 0;color:${farbe};overflow-wrap:anywhere;`;
  return p;
}

/**
 * Wert vom Papier in die Maske schreiben. Zählt wie eine Eingabe von Hand: Die Bestätigung fällt zurück, die Herkunft heißt „korrigiert".
 * @param {{ id: string, wert: string }} ziel @param {boolean} nurLeer nie etwas überschreiben, auch keine laufende Eingabe
 */
function trageEin({ id, wert }, nurLeer) {
  const feld = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
  if (!feld || feld.disabled || feld.closest('[inert]') || (nurLeer && (feld.value.trim() || feld === document.activeElement))) return false;
  feld.value = wert;
  // Ohne `input`: Das öffnete beim stillen Eintragen die Vorschlagsliste.
  if (!nurLeer) feld.dispatchEvent(new Event('input', { bubbles: true }));
  feld.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** @param {Befund} b */
function befundZeile(b) {
  const el = document.createElement('div'); el.dataset.abgleich = b.feld;
  el.style.cssText = 'padding:10px 12px;margin-top:8px;border:1px solid var(--warning,#b45309);border-radius:8px;';
  const name = document.createElement('strong'); name.textContent = b.name; name.style.fontSize = '14px';
  const werte = document.createElement('div');
  werte.style.cssText = 'display:flex;gap:4px 18px;flex-wrap:wrap;margin-top:4px;font-size:14px;overflow-wrap:anywhere;';
  for (const [wo, wert] of [['Barcode', b.barcode || 'leer'], ['Gedruckter Text', b.papier]]) {
    const teil = document.createElement('span'); teil.textContent = `${wo}: `;
    const w = document.createElement('strong'); w.textContent = wert; teil.append(w); werte.append(teil);
  }
  el.append(name, werte, satz(b.eingetragen ? EINGETRAGEN : b.stand === 'nachtrag' ? NACHTRAG : b.stand === 'ansehen' ? ANSEHEN : UNTERSCHIED));
  const { ziel } = b;
  if (ziel && !b.eingetragen) {
    const knopf = document.createElement('button'); knopf.type = 'button'; knopf.className = 'btn btn-secondary btn-sm';
    knopf.textContent = 'Wert vom Papier übernehmen';
    knopf.style.cssText = 'min-height:44px;padding:0 14px;margin-top:8px;cursor:pointer;';
    knopf.addEventListener('click', () => {
      if (!trageEin(ziel, false)) return;
      markiereFelder({ [ziel.id]: 'papier' });
      knopf.replaceWith(satz(`Übernommen: ${b.papier}. Bitte erneut mit dem Papier vergleichen und bestätigen.`));
    });
    el.append(knopf);
  }
  return el;
}

/** @param {HTMLElement} host @param {Befund[]} befunde @returns {boolean} true = etwas zum Klären gefunden */
export function zeichneAbgleich(host, befunde) {
  const offen = befunde.filter((b) => b.stand === 'anders' || b.stand === 'nachtrag' || b.stand === 'ansehen');
  const verglichen = befunde.filter((b) => b.stand !== 'unlesbar').map((b) => b.name);
  const unlesbar = befunde.filter((b) => b.stand === 'unlesbar').map((b) => b.name);
  const teile = !verglichen.length ? [satz(NICHT_LESBAR)] : [
    ...(offen.length ? [] : [satz(KEIN_UNTERSCHIED)]),
    ...offen.map(befundZeile),
    satz(`Verglichen: ${verglichen.join(', ')}.${unlesbar.length ? ` Nicht lesbar: ${unlesbar.join(', ')}.` : ''}`, 'var(--text-muted)'),
    satz(SELBST, 'var(--text-muted)'),
  ];
  host.replaceChildren(ueberschrift(), ...teile);
  return offen.length > 0;
}

function ueberschrift() {
  const titel = document.createElement('strong'); titel.textContent = 'Abgleich mit dem gedruckten Text'; titel.style.fontSize = '14px';
  return titel;
}

/**
 * Text auf dem Scan lesen.
 * @param {Blob} blob @param {AbortSignal} signal
 * @returns {Promise<{ parsed: any, kopf?: { patient: any }, ik?: string }>}
 */
async function liesText(blob, signal) {
  // @ts-ignore TS2307
  const { liesRezeptSeite } = await import('./rezept-text-scan.js?v=20261230of3');
  const bild = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  try {
    signal.throwIfAborted();
    canvas.width = bild.width; canvas.height = bild.height;
    /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')).drawImage(bild, 0, 0);
    // Der Beleg einer Datei ist das ganze Foto, oft schräg und mit Tisch. Gelesen wird das begradigte Blatt; fehlt darin
    // die Anschrift, zählt das ganze Bild (ein Kasten im Formular kann wie ein Blattrand aussehen).
    const ecken = sucheInQuelle(canvas, canvas.width, canvas.height);
    const menge = (/** @type {any} */ g) => ['rezept', 'arzt', 'patient'].reduce((n, t) => n + Object.values(g.parsed?.[t] || {}).filter(Boolean).length, 0);
    let innen = null;
    if (ecken) {
      const seite = await richteGerade(canvas, ecken, { signal });
      try { innen = await liesRezeptSeite(seite, signal); } finally { seite.width = seite.height = 0; }
      if (menge(innen) >= 10) return innen;
    }
    const ganz = await liesRezeptSeite(canvas, signal);
    return innen && menge(innen) >= menge(ganz) ? innen : ganz;
  } finally { bild.close(); canvas.width = canvas.height = 0; }
}

/**
 * Den Abgleich im Hintergrund starten. Er hält nichts auf: Schlägt das Lesen fehl, bleibt der Barcode, wie er ist.
 * @param {{ wrap: HTMLElement, parsed: any, beleg: { blob: Blob } | null | undefined, lies?: typeof liesText }} o
 *   `wrap`: der Bestätigungsblock aus `mountBarcodeBestaetigung()`
 * @returns {Promise<void>}
 */
export async function starteAbgleich({ wrap, parsed, beleg, lies = liesText }) {
  if (!beleg) return;
  const host = document.createElement('div'); host.id = 'rzAbgleich'; host.setAttribute('role', 'status');
  host.style.cssText = 'padding:10px 0;margin:6px 0;border:solid var(--border);border-width:1px 0;';
  host.append(ueberschrift(), satz(LAEUFT, 'var(--text-muted)'));
  // Vor den Häkchen: erst den Unterschied sehen, dann bestätigen.
  wrap.insertBefore(host, wrap.querySelector(':scope > label'));
  const abbruch = new AbortController();
  beiEntfernen(() => abbruch.abort());
  /** @type {Awaited<ReturnType<typeof liesText>> | null} */ let text = null;
  try { text = await lies(beleg.blob, abbruch.signal); } catch { /* unlesbar oder Leser nicht verfügbar: gleicher Hinweis */ }
  if (abbruch.signal.aborted || !host.isConnected) return;
  const befunde = vergleicheVerordnung(parsed, text?.parsed);
  // Was der Barcode offen lässt, kommt vom Papier. Belegte Felder und laufende Eingaben bleiben unberührt.
  for (const b of befunde) if (b.stand === 'nachtrag' && b.ziel) b.eingetragen = trageEin(b.ziel, true);
  // Wer schon bestätigt hat, kannte den Unterschied nicht.
  if (zeichneAbgleich(host, befunde)) nimmBestaetigungZurueck();
  // Anschrift: Der Barcode kennt sie nicht, sie steht nur gedruckt im Feld oben links.
  const kopf = ocrAlsPatientkopf({ patient: text?.kopf?.patient });
  const anschrift = [kopf.rzPatStrasse, kopf.rzPatOrt].filter(Boolean).join(', ');
  if (ergaenzeVomPapier({ rzPatStrasse: kopf.rzPatStrasse, rzPatOrt: kopf.rzPatOrt })) {
    host.append(satz(`Anschrift vom Papier eingetragen: ${anschrift}. Bitte vergleichen.`));
  } else if (!anschrift && !/** @type {HTMLInputElement | null} */ (document.getElementById('rzPatOrt'))?.value) {
    host.append(satz('Die Anschrift war nicht sicher lesbar. Bitte vom Papier eintragen.'));
  }
  const ik = ikAbweichung(text?.ik, /** @type {HTMLInputElement | null} */ (document.getElementById('rzIkLE'))?.value);
  if (ik) host.append(satz(ik));
  zeigeMarken(host, befunde, parsed, text);
}

/**
 * Jedes Feld kennzeichnen: grüner Haken bei Übereinstimmung, gelb bei „nur vom Papier“ und bei Abweichung.
 * @param {HTMLElement} host @param {Befund[]} befunde @param {any} parsed Barcode @param {Awaited<ReturnType<typeof liesText>> | null} text
 */
function zeigeMarken(host, befunde, parsed, text) {
  /** @type {Record<string, import('./rezept-feld-marken.js').Marke | undefined>} */ const marken = {};
  for (const b of befunde) {
    // Der gelesene Kode kann der zweite sein.
    const id = b.feld === 'icd10' && b.stand === 'gleich' && icd(b.papier) !== icd(parsed?.rezept?.icd10) ? 'rzIcd2' : FELD[b.feld];
    marken[id] = b.stand === 'gleich' ? 'gleich' : b.eingetragen ? 'papier' : b.stand === 'anders' || b.stand === 'ansehen' ? 'anders' : undefined;
  }
  const arzt = text?.parsed?.arzt || {};
  const papier = { ...ocrAlsPatientkopf({ patient: text?.kopf?.patient }), rzLanr: arzt.lanr, rzBsnr: arzt.bsnr };
  const imBarcode = { ...ocrAlsPatientkopf(parsed), rzLanr: parsed?.arzt?.lanr, rzBsnr: parsed?.arzt?.bsnr };
  for (const [id, wert] of Object.entries(papier)) {
    if (!wortlaut(wert)) continue;
    const links = wortlaut(/** @type {any} */ (imBarcode)[id]), feld = /** @type {HTMLInputElement | null} */ (document.getElementById(id));
    // Kennt der Barcode die Angabe nicht, zählt, ob der Wert vom Papier im Feld steht.
    if (!links) marken[id] = wortlaut(feld?.value) === wortlaut(wert) ? 'papier' : undefined;
    else marken[id] = links === wortlaut(wert) ? 'gleich' : VERLAESSLICH.includes(id) ? 'anders' : undefined;
  }
  beiEntfernen(entferneMarken);
  markiereFelder(marken);
  const arten = new Set(Object.values(marken));
  if (arten.size > (arten.has(undefined) ? 1 : 0)) host.append(markenErklaerung([...(arten.has('gleich') ? [/** @type {const} */ ('gleich')] : []), ...(arten.has('papier') || arten.has('anders') ? [/** @type {const} */ ('papier')] : [])]));
}

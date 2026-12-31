/**
 * ki-vorschau-dialog.js — Pflichtvorschau-Modal vor der Mail-KI-Übertragung (Teil B3, O-284).
 *
 * - Zeigt die maskierte Nachricht als lesbaren Brief; Pflichthinweis (keine Anonymitätsgarantie),
 *   Anbieter + EU-Region und Abbruchgarantie bleiben immer sichtbar. Wortgenaue Nachrichten,
 *   Systemanweisung und Modellhinweis stehen unter „Technische Details“.
 * - Nach der Bestätigung bleibt das Fenster als Sende-Bühne offen, bis ki-client.js
 *   zeigeKiVorschauErfolg() oder schliesseKiVorschauDialog() aufruft.
 * - Ermöglicht bis zu 30 manuelle Nachschwärzungen mit Server-Aktualisierung (409 Re-Preview).
 * - Eigener Modal-Container (#kiVorschauModal, z-index 1200) oberhalb #htmlModal / #emailComposeModal.
 */

import { sendeStil, sendeBuehneHtml, kiArbeitetText } from './sende-animation.js?v=20261222ki1';
import { fokusHinein } from './fokus-falle.js?v=20261225bt4';

const MAX_SCHWAERZUNGEN = 30;
const MIN_SCHWAERZUNG_LEN = 3;
const MAX_SCHWAERZUNG_LEN = 200;
const DELIMITER_RE = /[⟦⟧]|<<|>>/;
const CTRL_RE = /[\u0000-\u001F\u007F]/;

/** @type {Record<string, string>} */
const REGION_LABELS = {
  germanywestcentral: 'EU (Ressource in Deutschland)',
  swedencentral: 'Schweden (EU)',
  westeurope: 'Westeuropa (Niederlande, EU)',
  northeurope: 'Nordeuropa (Irland, EU)',
  francecentral: 'Frankreich (EU)',
  italynorth: 'Italien (EU)',
  polandcentral: 'Polen (EU)',
  spaincentral: 'Spanien (EU)'
};

/** @param {unknown} v */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c] || c));
}

/**
 * Formatiert eine maskierte Nachricht sicher für die Anzeige (Platzhalter optisch hervorgehoben).
 * @param {string} text
 * @returns {string}
 */
export function formatiereVorschauTextHtml(text) {
  const safe = esc(text);
  return safe.replace(
    /⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧/g,
    (tok) => `<mark class="ki-vorschau-token" style="background:var(--primary-dim,rgba(37,99,235,.12));color:var(--text-main);border:1px solid var(--border);border-radius:4px;padding:0 4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.88em;">${tok}</mark>`
  );
}

const TOKEN_RE = /⟦([A-Z_]+)_[a-f0-9]{32}_([1-9][0-9]*)⟧/g;

/** @type {Record<string, string>} */
const PLATZHALTER_LABELS = {
  NAME: 'Name', EMAIL: 'E-Mail', PHONE: 'Telefon', DOB: 'Geburtsdatum', DATE: 'Datum', KVNR: 'Versichertennummer',
  ADDRESS: 'Adresse', LOCATION: 'Ort', ORGANIZATION: 'Einrichtung', ICD: 'Diagnose', NUMBER: 'Nummer',
  PRAXIS: 'Praxis', EMP: 'Behandler', ID: 'Kennung', SCHWAERZUNG: 'Verborgen'
};

/**
 * Wie formatiereVorschauTextHtml, aber mit kurzen Namen statt technischer Platzhalter („Name 1“).
 * @param {string} text
 * @param {string} [gesamt] ganze Nachricht: nummeriert wird nur, wenn es eine Art mehrfach gibt
 * @returns {string}
 */
export function formatiereVorschauTextLesbar(text, gesamt = text) {
  /** @type {Record<string, number>} */
  const hoechste = {};
  for (const [, typ, nr] of String(gesamt ?? '').matchAll(TOKEN_RE)) hoechste[typ] = Math.max(hoechste[typ] || 0, Number(nr));
  return esc(text).replace(TOKEN_RE, (_tok, typ, nr) => {
    const label = Object.prototype.hasOwnProperty.call(PLATZHALTER_LABELS, typ) ? PLATZHALTER_LABELS[typ] : 'Angabe';
    return `<mark class="ki-vd-platzhalter" title="Wird als Platzhalter gesendet">${label}${hoechste[typ] > 1 ? ` ${nr}` : ''}</mark>`;
  });
}

const MAIL_ASSIST_VORSPANN = 'Bearbeite die folgenden Praxis-E-Mail-Daten gemäß der Systemanweisung:';
const NOTIZ_VORSPANN = 'Korrigiere die folgende Notiz gemäß der Systemanweisung:';
const GLIEDERN_VORSPANN = 'Kürze und gliedere die folgende Notiz gemäß der Systemanweisung:';
const MAIL_ASSIST_AKTIONEN = ['schreiben', 'verbessern', 'kuerzen', 'zusammenfassen'];

/**
 * Zerlegt die Nachricht von `mail-assist` in lesbare Felder. Streng: bei jedem unbekannten Feld oder
 * Format `null`, dann zeigt der Dialog die Nachricht ungekürzt. So bleibt nie etwas unbemerkt verborgen.
 * @param {unknown} content
 * @returns {null | { aktion: string, betreff: string, text: string, anweisung: string, termine: string[] }}
 */
export function leseVorschauFelder(content) {
  let roh = String(content ?? '').trim();
  if (roh.startsWith(MAIL_ASSIST_VORSPANN)) roh = roh.slice(MAIL_ASSIST_VORSPANN.length).trim();
  else if (roh.startsWith(NOTIZ_VORSPANN)) roh = roh.slice(NOTIZ_VORSPANN.length).trim();
  else if (roh.startsWith(GLIEDERN_VORSPANN)) roh = roh.slice(GLIEDERN_VORSPANN.length).trim();
  /** @type {any} */
  let d;
  try { d = JSON.parse(roh); } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  // Behandlungsnotiz (notiz-korrektur): genau ein Feld
  if (typeof d.notiz === 'string' && d.notiz && Object.keys(d).length === 1) return { aktion: 'notiz', betreff: '', text: d.notiz, anweisung: '', termine: [] };
  const { aktion, betreff = '', text = '', anweisung = '', gepruefte_freie_termine: termine = [], ...rest } = d;
  if (Object.keys(rest).length || !MAIL_ASSIST_AKTIONEN.includes(aktion)) return null;
  if ([betreff, text, anweisung].some((v) => typeof v !== 'string')) return null;
  if (!Array.isArray(termine) || termine.some((t) => typeof t !== 'string')) return null;
  if (!betreff && !text && !anweisung && !termine.length) return null;
  return { aktion, betreff, text, anweisung, termine };
}

/** Felder der Terminbestätigung (appointment-confirm-draft) in Anzeigereihenfolge. @type {Record<string, [string, Record<string, string>]>} */
const TERMIN_FELDER = {
  patient: ['Patient', { name: 'Name', email: 'E-Mail', phone: 'Telefon' }],
  service: ['Leistung', { title: 'Leistung', duration: 'Dauer in Minuten' }],
  slots: ['Termine', { date: 'Datum', time: 'Uhrzeit', employeeName: 'Behandler', employeeId: 'Behandler-Kennung' }],
  owner_info: ['Praxis', { business_name: 'Praxisname', sender_name: 'Absender', city: 'Ort', phone: 'Telefon', sector: 'Fachbereich' }]
};

/**
 * Zerlegt die Nachricht der Terminbestätigung in Zeilen. Streng wie leseVorschauFelder: Unbekanntes ergibt `null`.
 * @param {unknown} content
 * @returns {null | Array<{ titel: string, zeilen: Array<Array<[string, string]>> }>}
 */
export function leseTerminFelder(content) {
  /** @type {any} */
  let d;
  try { d = JSON.parse(String(content ?? '')); } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d) || !Array.isArray(d.slots) || !d.slots.length) return null;
  if (Object.keys(d).some((k) => !Object.prototype.hasOwnProperty.call(TERMIN_FELDER, k))) return null;
  const teile = [];
  for (const [k, [titel, felder]] of Object.entries(TERMIN_FELDER)) {
    if (d[k] === undefined) continue;
    const zeilen = [];
    for (const o of k === 'slots' ? d[k] : [d[k]]) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
      if (Object.entries(o).some(([f, v]) => !Object.prototype.hasOwnProperty.call(felder, f) || !['string', 'number'].includes(typeof v))) return null;
      const zeile = /** @type {Array<[string, string]>} */ (Object.keys(felder).filter((f) => o[f] !== undefined && o[f] !== '').map((f) => [felder[f], String(o[f])]));
      if (zeile.length) zeilen.push(zeile);
    }
    if (zeilen.length) teile.push({ titel, zeilen });
  }
  return teile.length ? teile : null;
}

const EIN_TOKEN_RE = /^⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧$/;

/**
 * Fester Text, in dem einzelne Wörter maskiert sein dürfen: Heißt ein Patient „Max“, wird aus „(max. 30)“ ein
 * Platzhalter. Verdeckt nie Klartext, denn passen darf nur das Wort selbst oder ein Platzhalter.
 * @param {string} text @param {string} vor @param {string} [nach]
 */
const festMuster = (text, vor, nach = '') => new RegExp(vor + text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  .replace(/\p{L}+/gu, (w) => `(?:${w}|${EIN_TOKEN_RE.source.slice(1, -1)})`) + nach, 'gu');

// Feste Texte aus api-backend/ai/tasks/b2c-draft.js und b2b-draft.js. Weicht etwas ab, zeigt der Dialog den
// Rohtext. Den Abgleich mit dem Server prüft api-backend/ai/ki-vorschau-lesbar.test.js.
const ENTWURF_ANFANG = festMuster('Auftrag des Nutzers:\n"""', '^');
const ENTWURF_ARTEN = [
  { ende: festMuster('Wähle ggf. den passenden Kunden aus der Liste (id, name, email). Falls die Anfrage einen einzelnen Empfänger meint, gib dessen Daten zurück; sonst lasse to_name/to_email leer und entwirf eine Vorlage.', '\\n\\n', '$'),
    ohne: festMuster('Keine Kundenliste mitgegeben.', '\\n', '$'), liste: festMuster('Verfügbare Kunden (max. 30):\n', '\\n') },
  { ende: festMuster('Wähle ggf. den passenden Geschäftspartner aus der Liste (id, name, email). Falls die Anfrage einen einzelnen Empfänger meint, gib dessen Daten zurück; sonst lasse to_name/to_email leer und entwirf eine geschäftliche Vorlage.', '\\n\\n', '$'),
    ohne: festMuster('Keine Kontaktliste mitgegeben.', '\\n', '$'), liste: festMuster('Verfügbare Geschäftspartner/Kontakte (max. 30):\n', '\\n') }
];
const ENTWURF_TERMINE = 'Geprüfte freie Termine:\n';
/** Feste Formatzeile aus module/anfrage-nachricht.js; nie Nutzerdaten, bleibt unter „Technische Details“ sichtbar. */
const ENTWURF_FORMATZEILE = 'Format: Nur der Nachrichtentext. KEINE Anrede, KEINE Grußformel, KEINE Signatur und keinen Namen am Ende — die Praxis setzt Anrede und Gruß automatisch.';
/** @type {Array<[string, string]>} */
const ENTWURF_PRAXIS = [['Praxis: ', 'Praxisname'], ['Absender: ', 'Absender'], ['Stadt: ', 'Ort'], ['Behandler: ', 'Behandler'], ['Branche: ', 'Fachbereich']];
const KONTAKT_RE = /^- id=(\S*) name="(.*)" email="(.*?)"(?: firma="(.*)")? notizen="(.*)"$/;

/**
 * Zerlegt den Auftragstext der Mail-Entwürfe (b2c-draft, b2b-draft). Streng wie leseVorschauFelder: Jede Zeile ist
 * entweder ein bekannter fester Text oder steht im Ergebnis, sonst `null`.
 * @param {unknown} content
 * @returns {null | { auftrag: string, termine: string[], praxis: Array<[string, string]>, kontext: string, kontakte: Array<Array<[string, string]>> }}
 */
export function leseEntwurfFelder(content) {
  const roh = String(content ?? '').trim();
  const treffer = (/** @type {RegExp} */ muster, /** @type {string} */ text) => [...text.matchAll(muster)].pop();
  const anfang = treffer(ENTWURF_ANFANG, roh)?.[0].length;
  const art = ENTWURF_ARTEN.find((a) => treffer(a.ende, roh));
  const auftragEnde = roh.lastIndexOf('"""\n\n');
  if (!art || !anfang || auftragEnde < anfang) return null;
  const auftrag = roh.slice(anfang, auftragEnde).split('\n').filter((z) => z !== ENTWURF_FORMATZEILE).join('\n').trim();
  let rest = roh.slice(auftragEnde + 4, treffer(art.ende, roh)?.index);

  /** @type {Array<Array<[string, string]>>} */
  const kontakte = [];
  const ohne = treffer(art.ohne, rest);
  const liste = treffer(art.liste, rest);
  if (ohne) rest = rest.slice(0, ohne.index + 1);
  else if (liste) {
    for (const zeile of rest.slice(liste.index + liste[0].length).split('\n')) {
      const m = KONTAKT_RE.exec(zeile);
      if (!m) return null;
      kontakte.push([['Name', m[2]], ['E-Mail', m[3]], ['Firma', m[4] || ''], ['Notiz', m[5]], ['Kennung', m[1]]]);
    }
    rest = rest.slice(0, liste.index);
  } else return null;

  /** @type {string[]} */
  let termine = [];
  const termineAb = rest.lastIndexOf(`\n${ENTWURF_TERMINE}`);
  if (termineAb >= 0) {
    const zeilen = rest.slice(termineAb + 1 + ENTWURF_TERMINE.length).trim().split('\n');
    // Kein Terminblock, sondern Text der Praxis mit derselben Überschrift: bleibt im Rest stehen.
    if (zeilen.every((z) => z.startsWith('- '))) {
      termine = zeilen.map((z) => z.slice(2));
      rest = rest.slice(0, termineAb);
    }
  }

  /** @type {Array<[string, string]>} */
  const praxis = [];
  rest = rest.trim();
  for (const [vorsatz, name] of ENTWURF_PRAXIS) {
    if (!rest.startsWith(vorsatz)) continue;
    const ende = rest.indexOf('\n');
    praxis.push([name, rest.slice(vorsatz.length, ende < 0 ? undefined : ende)]);
    rest = ende < 0 ? '' : rest.slice(ende + 1);
  }
  if (rest && !rest.startsWith('Kontext: ')) return null;
  return auftrag ? { auftrag, termine, praxis, kontext: rest.slice('Kontext: '.length).trim(), kontakte } : null;
}

/** @param {NonNullable<ReturnType<typeof leseEntwurfFelder>>} f @param {(p: [string, string]) => string} wert @param {(t: string) => string} z */
function entwurfHtml(f, wert, z) {
  const teil = (/** @type {string} */ marke, /** @type {string} */ html) => (html ? `<div class="ki-vd-text"><span class="ki-vd-marke">${marke}</span>${html}</div>` : '');
  // Namen behalten ihre Nummer („Name 1“), damit sie zum Auftrag passen. Die Kennung steht nur da, wenn sie offen ist.
  const kontakt = (/** @type {Array<[string, string]>} */ k) => k
    .filter(([name, v]) => v && !(name === 'Kennung' && EIN_TOKEN_RE.test(v)))
    .map(([name, v]) => (name === 'Name' ? z(v) : wert([name, v]))).join(' ');
  const maskiert = f.kontakte.every((k) => k.every(([, v]) => !v || EIN_TOKEN_RE.test(v)));
  const anzahl = `${f.kontakte.length} ${f.kontakte.length === 1 ? 'Kontakt' : 'Kontakte'} aus Ihrer Liste`;
  return `<div class="ki-vd-brief">${[
    teil('Ihr Auftrag', z(f.auftrag)),
    teil('Geprüfte freie Termine', z(f.termine.join('\n'))),
    teil('Angaben zur Praxis', f.praxis.map(wert).join(' ')),
    teil('Hinweise Ihrer Praxis', z(f.kontext)),
    f.kontakte.length ? `<details class="ki-vd-mehr" style="padding:0 16px"${maskiert && f.kontakte.length > 3 ? '' : ' open'}><summary>${anzahl}${maskiert ? ', nur als Platzhalter' : ''}</summary><div class="ki-vd-kontakte" style="white-space:pre-wrap;overflow-wrap:anywhere;line-height:28px">${f.kontakte.map(kontakt).join('\n')}</div></details>` : ''
  ].join('')}</div>`;
}

/** @param {string} content */
function briefHtml(content) {
  // Platzhalter tragen hier den Feldnamen („Datum“), offene Werte stehen mit Feldnamen im Klartext da.
  const wert = (/** @type {[string, string]} */ [name, v]) => (EIN_TOKEN_RE.test(v)
    ? `<mark class="ki-vd-platzhalter" title="Wird als Platzhalter gesendet">${esc(name)}</mark>` : `${esc(name)}: ${formatiereVorschauTextLesbar(v, content)}`);
  const entwurf = leseEntwurfFelder(content);
  if (entwurf) return entwurfHtml(entwurf, wert, (t) => formatiereVorschauTextLesbar(t, content));
  const termin = leseTerminFelder(content);
  if (termin) {
    return `<div class="ki-vd-brief">${termin.map((t) => `<div class="ki-vd-text"><span class="ki-vd-marke">${t.titel}</span>${t.zeilen.map((z) => z.map(wert).join(' ')).join('\n')}</div>`).join('')}</div>`;
  }
  const f = leseVorschauFelder(content);
  const z = (/** @type {string} */ t) => formatiereVorschauTextLesbar(t, content);
  if (!f) return `<div class="ki-vd-brief"><div class="ki-vd-text">${z(content)}</div></div>`;
  const teil = (/** @type {string} */ marke, /** @type {string} */ t) => `<div class="ki-vd-text"><span class="ki-vd-marke">${marke}</span>${z(t)}</div>`;
  return `<div class="ki-vd-brief">${[
    f.betreff ? `<div class="ki-vd-betreff"><span class="ki-vd-marke">Betreff</span><span>${z(f.betreff)}</span></div>` : '',
    f.anweisung ? teil('Ihre Vorgabe', f.anweisung) : '',
    f.text ? (f.anweisung ? teil('Text', f.text) : `<div class="ki-vd-text">${z(f.text)}</div>`) : '',
    f.termine.length ? teil('Geprüfte freie Termine', f.termine.join('\n')) : ''
  ].join('')}</div>`;
}

const ICON_SCHILD = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l7 3v5.5c0 4.4-2.9 7.9-7 9.5-4.1-1.6-7-5.1-7-9.5V6z"/><path d="M9 12l2.2 2.2L15.2 10"/></svg>';
const ICON_ZU = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/** @typedef {HTMLElement & { _prevFocus?: HTMLElement | null, _aufraeumen?: (() => void) | null, _uhren?: any[] }} VorschauModal */

/** Blendet das Fenster sofort aus und gibt den Fokus zurück. @param {VorschauModal} modal */
function verberge(modal) {
  (modal._uhren || []).forEach(clearTimeout);
  modal._uhren = [];
  modal.classList.remove('open', 'ki-vd-neu', 'ki-vd-fertig', 'ki-vd-weg');
  modal.hidden = true;
  modal.style.display = 'none';
  const ziel = modal._prevFocus;
  modal._prevFocus = null;
  // Einen Takt später: der auslösende Knopf ist bis zum Ende des Vorgangs gesperrt und nähme keinen Fokus an.
  if (ziel) setTimeout(() => {
    const jetzt = modal.ownerDocument.activeElement;
    if (modal.hidden && (!jetzt || jetzt === modal.ownerDocument.body || modal.contains(jetzt))) ziel.focus?.();
  }, 0);
}

/** Tauscht den Dialog gegen die Sende-Bühne. @param {VorschauModal} modal @param {string} aktion */
function starteSendeBuehne(modal, aktion) {
  const doc = modal.ownerDocument;
  const karte = /** @type {HTMLElement | null} */ (modal.querySelector('.ki-vd-karte'));
  if (!karte) return;
  const vorher = karte.offsetHeight;
  modal.classList.remove('ki-vd-neu');
  karte.innerHTML = sendeBuehneHtml(aktion);
  const ruhig = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  if (!ruhig) karte.animate?.([{ height: `${vorher}px` }, { height: `${karte.offsetHeight}px` }], { duration: 320, easing: 'cubic-bezier(.16,1,.3,1)' });

  const ausblendenBtn = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauAusblendenBtn'));
  const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
    if (e.key === 'Tab') { e.preventDefault(); ausblendenBtn?.focus?.(); return; } // einzige Station der Bühne
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    schliesseKiVorschauDialog(doc);
  };
  doc.addEventListener('keydown', onKeyDown, true);
  modal._aufraeumen = () => doc.removeEventListener('keydown', onKeyDown, true);
  ausblendenBtn?.addEventListener('click', () => schliesseKiVorschauDialog(doc));
  /** @type {HTMLElement | null} */ (modal.querySelector('.ki-vd-buehne'))?.focus?.({ preventScroll: true });
  modal._uhren = [
    setTimeout(() => setzeStatus(modal, kiArbeitetText(aktion)), 1000),
    setTimeout(() => {
      const unter = modal.querySelector('[data-ki-unter]');
      if (unter) unter.textContent = 'Das dauert etwas länger. Sie können das Fenster ausblenden, der Vorgang läuft weiter.';
    }, 10000)
  ];
}

/** @param {VorschauModal} modal @param {string} text */
function setzeStatus(modal, text) {
  const alt = modal.querySelector('[data-ki-status]');
  if (!alt) return;
  const neu = /** @type {HTMLElement} */ (alt.cloneNode(false));
  neu.textContent = text;
  neu.classList.add('ki-vd-wort-neu');
  alt.replaceWith(neu);
}

/** Antwort ist da: Häkchen zeigen, dann ausblenden. Klicks gehen schon jetzt durch. @param {Document} [doc] @param {string} [kennung] siehe schliesseKiVorschauDialog */
export function zeigeKiVorschauErfolg(doc = globalThis.document, kennung = '') {
  const modal = /** @type {VorschauModal | null} */ (doc?.getElementById?.('kiVorschauModal') || null);
  if (!modal || modal.hidden || (kennung && modal.dataset.kennung !== kennung)) return;
  if (!modal.querySelector('.ki-vd-buehne')) {
    schliesseKiVorschauDialog(doc, kennung);
    return;
  }
  modal._aufraeumen?.();
  modal._aufraeumen = null;
  (modal._uhren || []).forEach(clearTimeout);
  modal.classList.add('ki-vd-fertig');
  setzeStatus(modal, 'Fertig');
  const unter = modal.querySelector('[data-ki-unter]');
  if (unter) unter.textContent = 'Bitte prüfen Sie das Ergebnis.';
  modal._uhren = [
    setTimeout(() => modal.classList.add('ki-vd-weg'), 760),
    setTimeout(() => verberge(modal), 960)
  ];
}

/**
 * Validiert eine einzelne Nachschwärzung vor dem Hinzufügen.
 * @param {string} raw
 * @param {string[]} bestehend
 * @returns {{ ok: true, wert: string } | { ok: false, fehler: string }}
 */
export function pruefeNachschwaerzung(raw, bestehend = []) {
  const wert = String(raw || '').trim();
  if (wert.length < MIN_SCHWAERZUNG_LEN) {
    return { ok: false, fehler: `Bitte mindestens ${MIN_SCHWAERZUNG_LEN} Zeichen eingeben.` };
  }
  if (wert.length > MAX_SCHWAERZUNG_LEN) {
    return { ok: false, fehler: `Höchstens ${MAX_SCHWAERZUNG_LEN} Zeichen pro Begriff.` };
  }
  if (CTRL_RE.test(wert) || DELIMITER_RE.test(wert)) {
    return { ok: false, fehler: 'Unzulässige Sonder- oder Steuerzeichen.' };
  }
  if (bestehend.includes(wert)) {
    return { ok: false, fehler: 'Dieser Begriff ist bereits geschwärzt.' };
  }
  if (bestehend.length >= MAX_SCHWAERZUNGEN) {
    return { ok: false, fehler: `Höchstens ${MAX_SCHWAERZUNGEN} Begriffe pro Anfrage möglich.` };
  }
  return { ok: true, wert };
}

/**
 * Öffnet oder aktualisiert den Pflichtvorschau-Dialog.
 *
 * Rückgabe:
 * - `null`: abgebrochen (keine Daten übertragen)
 * - `{ action: 'repreview', schwaerzungen: string[] }`: Vorschau serverseitig mit aktualisierten Schwärzungen neu laden
 * - `{ action: 'confirm', kennung: string, schwaerzungen: string[] }`: Nutzer bestätigt exakt diese Vorschau
 *
 * @param {{
 *   kennung: string,
 *   expiresAt: number,
 *   nachrichten: Array<{ role: string, content: string }>,
 *   schwaerzungen?: string[],
 *   anbieter: { name: string, region?: string | null, modus: string, modellHinweis?: string | null, eigener?: boolean },
 *   hinweis: string,
 *   abbruchHinweis?: string
 * }} vorschau
 * @param {{ document?: Document, isSourceEdited?: () => boolean, fokusZurueck?: HTMLElement | null }} [deps] fokusZurueck: Auslöser, falls er beim Öffnen schon gesperrt ist
 * @returns {Promise<null | { action: 'repreview', schwaerzungen: string[] } | { action: 'confirm', kennung: string, schwaerzungen: string[] }>}
 */
export function zeigeKiVorschauDialog(vorschau, deps = {}) {
  const doc = deps.document || globalThis.document;
  if (!doc || !doc.body || !vorschau || typeof vorschau !== 'object') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    sendeStil(doc);
    let modal = /** @type {VorschauModal | null} */ (doc.getElementById('kiVorschauModal'));
    if (!modal) {
      modal = /** @type {VorschauModal} */ (doc.createElement('div'));
      modal.id = 'kiVorschauModal';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'kiVorschauTitle');
      modal.style.display = 'none';
      doc.body.appendChild(modal);
    }
    // Reste eines vorigen Vorgangs (ausblendendes Häkchen, Uhren, Tastenfänger) zuerst abräumen.
    modal._aufraeumen?.();
    modal._aufraeumen = null;
    (modal._uhren || []).forEach(clearTimeout);
    modal._uhren = [];
    modal.classList.remove('ki-vd-fertig', 'ki-vd-weg');
    // Fokus-Ursprung nur beim ersten Öffnen merken (nicht bei Re-Preview mit dem entfernten Button überschreiben)
    const active = /** @type {HTMLElement | null} */ (deps.fokusZurueck || doc.activeElement || null);
    const schonOffen = modal.classList.contains('open');
    if (!schonOffen && active && !modal.contains(active)) {
      modal._prevFocus = active;
    }
    modal.classList.toggle('ki-vd-neu', !schonOffen);
    modal.dataset.kennung = String(vorschau.kennung || '');

    const aktiveSchwaerzungen = Array.isArray(vorschau.schwaerzungen) ? [...vorschau.schwaerzungen] : [];
    const regionRaw = vorschau.anbieter?.region || '';
    const regionText = REGION_LABELS[regionRaw] || regionRaw || 'EU-Region';
    const userMsgs = (vorschau.nachrichten || []).filter((m) => m.role !== 'system');
    const sysMsgs = (vorschau.nachrichten || []).filter((m) => m.role === 'system');
    const abbruchText = vorschau.abbruchHinweis || 'Bei Abbruch werden keine Daten an den KI-Dienst übertragen.';
    const aktion = userMsgs.map((m) => leseVorschauFelder(m.content)?.aktion || (leseEntwurfFelder(m.content) ? 'schreiben' : '')).find(Boolean) || '';
    const roh = (/** @type {string} */ titel, /** @type {Array<{ content: string }>} */ msgs) => msgs.map((m) => (
      `<p class="ki-vd-rohtitel">${titel}</p><div class="ki-vd-roh" tabindex="0" role="group" aria-label="${titel}">${formatiereVorschauTextHtml(m.content)}</div>`
    )).join('');

    modal.innerHTML = `
      <div class="ki-vd-karte">
        <div class="ki-vd-kopf">
          <div>
            <h3 id="kiVorschauTitle" class="ki-vd-titel">Text für die KI prüfen</h3>
            <p class="ki-vd-unter">So geht Ihr Text an die KI. ${aktion === 'notiz' ? 'Ihre Notiz wird dabei nicht gespeichert.' : 'Eine E-Mail wird dabei nicht verschickt.'}</p>
          </div>
          <button type="button" id="kiVorschauCloseBtn" class="ki-vd-zu" data-modal="kiVorschauModal" aria-label="Vorschau abbrechen">${ICON_ZU}</button>
        </div>

        <div class="ki-vd-inhalt">
          <div id="kiVorschauNachrichten">${userMsgs.map((m) => briefHtml(m.content)).join('')}</div>

          <div class="ki-vd-hinweis">
            ${ICON_SCHILD}
            <div>
              <p>${esc(vorschau.hinweis)}</p>
              <p>${esc(vorschau.anbieter?.name || 'KI-Dienst')} · ${esc(regionText)}</p>
            </div>
          </div>

          <details class="ki-vd-mehr" id="kiVorschauSchwaerzBereich"${aktiveSchwaerzungen.length ? ' open' : ''}>
            <summary>Weiteres Wort verbergen <span id="kiVorschauSchwaerzCount" class="ki-vd-zahl"></span></summary>
            <div>
              <div class="ki-vd-zeile">
                <input type="text" id="kiVorschauSchwaerzInput" class="form-input" maxlength="${MAX_SCHWAERZUNG_LEN}" placeholder="Name oder Wort" aria-label="Name oder Wort, das verborgen werden soll (mindestens ${MIN_SCHWAERZUNG_LEN} Zeichen)" aria-describedby="kiVorschauSchwaerzFehler" autocomplete="off">
                <button type="button" id="kiVorschauAddSchwaerzBtn" class="btn-ghost">Verbergen</button>
              </div>
              <p id="kiVorschauSchwaerzFehler" class="ki-vd-fehler" role="status" aria-live="polite" hidden></p>
              <div id="kiVorschauChips" class="ki-vd-chips"></div>
            </div>
          </details>

          <details class="ki-vd-mehr">
            <summary>Technische Details</summary>
            <div>
              ${vorschau.anbieter?.modellHinweis ? `<p class="ki-vd-rohtitel" style="margin-bottom:12px">${esc(vorschau.anbieter.modellHinweis)}</p>` : ''}
              ${roh('Wortgenau gesendete Nachricht', userMsgs)}
              ${roh('Feste Anweisung an die KI', sysMsgs)}
            </div>
          </details>
        </div>

        <div class="ki-vd-fuss">
          <p>${esc(abbruchText)}</p>
          <button type="button" id="kiVorschauCancelBtn" class="btn-ghost">Abbrechen</button>
          <button type="button" id="kiVorschauRepreviewBtn" class="btn-primary" hidden>Ansicht aktualisieren</button>
          <button type="button" id="kiVorschauConfirmBtn" class="btn-primary">Geprüft – an KI senden</button>
        </div>
      </div>
    `;

    modal.hidden = false;
    modal.style.display = 'flex';
    modal.classList.add('open');

    const inputEl = /** @type {HTMLInputElement | null} */ (modal.querySelector('#kiVorschauSchwaerzInput'));
    const addBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauAddSchwaerzBtn'));
    const errEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauSchwaerzFehler'));
    const chipsEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauChips'));
    const countEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauSchwaerzCount'));
    const repreviewBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauRepreviewBtn'));
    const confirmBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauConfirmBtn'));
    const cancelBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauCancelBtn'));
    const closeBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauCloseBtn'));

    const initialKey = JSON.stringify([...aktiveSchwaerzungen].sort());
    let settled = false;

    const showErr = (msg) => {
      if (!errEl) return;
      errEl.textContent = msg || '';
      errEl.hidden = !msg;
    };

    const renderChips = () => {
      if (countEl) countEl.textContent = aktiveSchwaerzungen.length ? `${aktiveSchwaerzungen.length} von ${MAX_SCHWAERZUNGEN}` : '';
      const geaendert = JSON.stringify([...aktiveSchwaerzungen].sort()) !== initialKey;
      // Immer nur ein Hauptknopf: erst neu ansehen, dann senden.
      if (repreviewBtn) repreviewBtn.hidden = !geaendert;
      if (confirmBtn) {
        confirmBtn.disabled = geaendert;
        confirmBtn.hidden = geaendert;
      }
      if (!chipsEl) return;
      chipsEl.innerHTML = aktiveSchwaerzungen.map((term, idx) => (
        `<span class="ki-vd-chip">${esc(term)}<button type="button" data-rm-idx="${idx}" aria-label="${esc(term)} wieder anzeigen">${ICON_ZU}</button></span>`
      )).join('');
      chipsEl.querySelectorAll('[data-rm-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = Number(btn.getAttribute('data-rm-idx'));
          if (Number.isInteger(i) && i >= 0 && i < aktiveSchwaerzungen.length) {
            aktiveSchwaerzungen.splice(i, 1);
            showErr('');
            renderChips();
          }
        });
      });
    };

    const onBackdropClick = (/** @type {MouseEvent} */ e) => {
      if (e.target === modal) finish(null);
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      doc.removeEventListener('keydown', onKeyDown, true);
      modal?.removeEventListener('click', onBackdropClick);
      if (modal) {
        modal._aufraeumen = null;
        if (result?.action === 'confirm') starteSendeBuehne(modal, aktion);
        else if (result?.action !== 'repreview') verberge(modal);
      }
      resolve(result);
    };

    const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    const addTerm = () => {
      const check = pruefeNachschwaerzung(inputEl?.value || '', aktiveSchwaerzungen);
      if (!check.ok) {
        showErr(check.fehler);
        return;
      }
      aktiveSchwaerzungen.push(check.wert);
      if (inputEl) inputEl.value = '';
      showErr('');
      renderChips();
    };

    addBtn?.addEventListener('click', addTerm);
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTerm();
      }
    });
    repreviewBtn?.addEventListener('click', () => {
      repreviewBtn.disabled = true;
      repreviewBtn.textContent = 'Wird aktualisiert …';
      finish({ action: 'repreview', schwaerzungen: [...aktiveSchwaerzungen] });
    });
    confirmBtn?.addEventListener('click', () => {
      if (deps.isSourceEdited?.() === true) {
        finish(null);
        return;
      }
      finish({ action: 'confirm', kennung: vorschau.kennung, schwaerzungen: [...aktiveSchwaerzungen] });
    });
    cancelBtn?.addEventListener('click', () => finish(null));
    closeBtn?.addEventListener('click', () => finish(null));
    modal.addEventListener('click', onBackdropClick);
    doc.addEventListener('keydown', onKeyDown, true);
    // Schließt jemand von außen (Patientenwechsel, Mailfenster zu), gilt das als Abbruch.
    modal._aufraeumen = () => finish(null);

    renderChips();
    // Tab bleibt im Dialog. Sonst erreicht die Tastatur „Senden“ der E-Mail dahinter.
    fokusHinein(modal);
    try { confirmBtn?.focus?.(); } catch {}
  });
}

/**
 * Schließt Vorschau oder Sende-Bühne sofort.
 * @param {Document} [doc]
 * @param {string} [kennung] nur schließen, wenn das Fenster noch diese Vorschau zeigt. Nach „Ausblenden“ läuft
 *   der Vorgang weiter; seine späte Antwort darf die Vorschau eines anderen Vorgangs nicht abbrechen.
 */
export function schliesseKiVorschauDialog(doc = globalThis.document, kennung = '') {
  const modal = /** @type {VorschauModal | null} */ (doc?.getElementById?.('kiVorschauModal') || null);
  if (!modal || modal.hidden || (kennung && modal.dataset.kennung !== kennung)) return;
  const aufraeumen = modal._aufraeumen;
  modal._aufraeumen = null;
  aufraeumen?.();
  if (!modal.hidden) verberge(modal);
}

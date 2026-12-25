// Reine Regeln ohne Importe: Katalog-Nachschlag, LHB/BVB und Prüfungen je Diagnosegruppe.
//
// module/katalog-regeln.js ist eine erzeugte, bytegleiche Kopie — Backend-Image und
// Browser haben keinen gemeinsamen Pfad. Nur api-backend/ai/validators/katalogRules.js
// ändern, danach `node tools/ergo-regeln-erzeugen.mjs`.

export const BLANKO_ERGO_MELDUNG = 'Blankoverordnung Ergotherapie kann noch nicht abgerechnet werden.';

const LHB_WOCHEN = 12;

const text = (/** @type {unknown} */ v) => String(v ?? '').trim();

/** @param {...unknown} texte */
export function istBlankoText(...texte) {
  return texte.some(t => String(t || '').toUpperCase().includes('BLANKOVERORDNUNG'));
}

/**
 * Angekreuzte Leitsymptomatik auf eine Buchstabenliste bringen. Erlaubt sind
 * `['a','c']`, `{a:true,c:true}`, die Bitmaske `'1010'` und `'ac'`.
 * Spiegel von `api-backend/billing/dta/leitsymptomatik.js`.
 * @param {any} roh
 * @returns {string[]}
 */
export function leitsymptomatikListe(roh) {
  if (Array.isArray(roh)) return roh.map(x => String(x).toLowerCase()).filter(x => 'abcd'.includes(x));
  if (roh && typeof roh === 'object') return ['a', 'b', 'c', 'd'].filter(l => roh[l] === true);
  let s = String(roh || '').toLowerCase().trim();
  if (/^[01]{4}$/.test(s)) return ['a', 'b', 'c', 'd'].filter((_, i) => s[i] === '1');
  // „df-c" ist Diagnosegruppe + Buchstabe, keine Leitsymptomatik „d" und „c".
  // Ohne dieses Abschneiden meldete der Motor bei jeder DF-Verordnung eine
  // patientenindividuelle Leitsymptomatik, die niemand angekreuzt hatte —
  // und verlangte dann den Freitext dazu. In der Datenbank standen am
  // 06.09.2026 drei solche Zeilen.
  s = s.replace(/^[a-z]{2}\d?[\s\-–—:.]+/, '');
  return ['a', 'b', 'c', 'd'].filter(l => s.includes(l));
}

/**
 * ICD-10 in einer Katalog-Map nachschlagen: exakter Schlüssel, Stern-Partner
 * (`G73.6` <-> `G73.6*`), `XXX.Y-`, `XXX.-` und der Bereich `C00-C97`.
 * @param {Record<string, any> | null | undefined} entries
 * @param {unknown} icd
 * @returns {any}
 */
export function lookupCatalogEntry(entries, icd) {
  if (!entries || typeof icd !== 'string') return null;
  const raw = icd.trim().toUpperCase().replace(/\s+-$/, '-');
  if (!raw) return null;
  const hat = (/** @type {string} */ key) => Object.prototype.hasOwnProperty.call(entries, key);

  if (hat(raw)) return entries[raw];

  const base = raw.endsWith('*') ? raw.slice(0, -1) : raw;
  if (raw.endsWith('*') && hat(base)) return entries[base];
  if (!raw.endsWith('*') && hat(`${base}*`)) return entries[`${base}*`];

  if (/^[A-Z]\d{2}\.\d/.test(base)) {
    const subKey = `${base.slice(0, 5)}-`;
    if (hat(subKey)) return entries[subKey];
  }

  if (/^[A-Z]\d{2}(?:\.|$)/.test(base)) {
    const catKey = `${base.slice(0, 3)}.-`;
    if (hat(catKey)) return entries[catKey];
  }

  const cRangeMatch = base.match(/^C(\d{2})(?:\.|$)/);
  if (cRangeMatch && hat('C00-C97') && Number(cRangeMatch[1]) <= 97) return entries['C00-C97'];

  return null;
}

/**
 * LHB/BVB-Eintrag zum ICD. Diagnosen aus `lhb_bvb_kuenftig` zählen erst ab dessen
 * Stichtag und gehen dann der bisherigen Liste vor; ohne Ausstellungsdatum gilt nur diese.
 * @param {{ lhb_bvb: Record<string, any>, lhb_bvb_kuenftig?: { gueltig_ab: string, eintraege: Record<string, any> } }} katalog
 * @param {unknown} icd
 * @param {unknown} ausstellungsdatum
 * @returns {any}
 */
export function lhbEintrag(katalog, icd, ausstellungsdatum) {
  const neu = katalog.lhb_bvb_kuenftig;
  const tag = typeof ausstellungsdatum === 'string' ? ausstellungsdatum.slice(0, 10) : '';
  if (neu && /^\d{4}-\d{2}-\d{2}$/.test(tag) && tag >= neu.gueltig_ab) {
    const treffer = lookupCatalogEntry(neu.eintraege, icd);
    if (treffer) return treffer;
  }
  return lookupCatalogEntry(katalog.lhb_bvb, icd);
}

/**
 * @param {string[]} gruppen
 * @param {string} dg
 * @returns {boolean}
 */
export function lhbDgPasst(gruppen, dg) {
  return gruppen.some(g => dg.startsWith(g) || g.startsWith(dg));
}

/**
 * Altersgrenze aus dem Hinweistext der Diagnoseliste gegen den Ausstellungstag.
 * @param {string|null|undefined} hinweis
 * @param {string|null|undefined} geburt  JJJJ-MM-TT
 * @param {string|null|undefined} ausgestellt  JJJJ-MM-TT
 * @returns {boolean|null} `null`: keine Altersgrenze im Text oder Datum fehlt
 */
export function altersKriteriumErfuellt(hinweis, geburt, ausgestellt) {
  const m = altersgrenze(hinweis);
  const g = String(geburt || '').slice(0, 10), a = String(ausgestellt || '').slice(0, 10);
  if (!m || !/^\d{4}-\d\d-\d\d$/.test(g) || !/^\d{4}-\d\d-\d\d$/.test(a)) return null;
  const alter = Number(a.slice(0, 4)) - Number(g.slice(0, 4)) - (a.slice(5) < g.slice(5) ? 1 : 0);
  return m.ab ? alter >= m.jahre : alter < m.jahre;
}

/**
 * @param {string|null|undefined} hinweis
 * @returns {{ ab: boolean, jahre: number } | null}
 */
export function altersgrenze(hinweis) {
  const m = String(hinweis || '').match(/(bis zum|ab) vollendete[nm] (\d+)\. Lebensjahr/i);
  if (m) return { ab: m[1].toLowerCase() === 'ab', jahre: Number(m[2]) };
  return /bei Erwachsenen/.test(String(hinweis || '')) ? { ab: true, jahre: 18 } : null;
}

/**
 * Verlangt die Liste einen zweiten ICD-Code, muss einer davon auf der Verordnung stehen.
 * Verglichen wird der ganze Code ohne Punkt, Leerzeichen, Zusätze und Sicherheitskennzeichen;
 * Freitext wie „ohne G99.2“ zählt nicht.
 * @param {Record<string, any>} entry
 * @param {{ icd10?: unknown, icd10_2?: unknown }} rezept
 * @returns {boolean}
 */
export function zweiterIcdFehlt(entry, rezept) {
  const verlangt = [entry.second_icd, ...(entry.second_icds || [])].filter(c => c);
  if (!verlangt.length) return false;
  const vorhanden = [rezept.icd10, rezept.icd10_2].join(',').toUpperCase().split(/[,;|]/)
    .filter(teil => /^\s*(?:[A-Z]\s?\d{2}\s*\.?\s*\d{0,2}[*†+!\-]*(?:\s*[GVAZ](?![A-Z0-9]))?[*†+!\-]*\s*)+$/.test(teil))
    .join(' ').replace(/([A-Z])\s(?=\d)/g, '$1').replace(/[.*†+!\-]/g, '').replace(/\s+(?=[GVAZ]\b)/g, '')
    .split(/\s+/).map(c => c.replace(/(\d)[GVAZ]$/, '$1'));
  return !verlangt.some(soll => {
    const code = soll.replace(/[.*†+!\-]/g, '');
    return vorhanden.some(ist => soll.includes('-') ? ist.startsWith(code) : ist === code);
  });
}

/**
 * Höchste Frequenz eines Freitextes in Einheiten je Woche („1-3x wöchentlich" → 3,
 * „1x, ggf. 2x wtl." → 2, „alle 2 Wochen" → 0,5, „Flex (1–8 Wochen)" → 1). Bei einer Spanne zählt
 * der höchste Wert (HeilM-RL § 7 Abs. 6 S. 4). „Täglich" heißt hier 5 Behandlungstage je Woche,
 * „2x täglich" also 10. `null` heißt nicht lesbar — dann wird nicht geraten.
 * Wochenangaben liest `sitzungenProWoche` in module/frequenz-pruefung.js gleich (ein Test hält beide zusammen).
 * @param {string|null|undefined} text
 * @returns {number|null}
 */
export function hoechsteFrequenzProWoche(text) {
  const t = String(text || '').toLowerCase().replace(/[–—]/g, '-').replace(/×/g, 'x').trim();
  const span = t.match(/alle\s+(\d+)\s*(?:(?:-|bis)\s*\d+)?\s*wochen/)
    || t.match(/^flex\s*\((\d+)\s*(?:-|bis)\s*\d+\s*wochen\)$/);
  if (span) return Number(span[1]) > 0 ? 1 / Number(span[1]) : null;
  /** @param {string} einheit */
  const hoechste = einheit => Math.max(0, ...[...t.matchAll(new RegExp(`(\\d+)\\s*(?:(?:-|bis)\\s*(\\d+))?\\s*(?:${einheit})`, 'g'))]
    .map(m => Math.max(Number(m[1]), Number(m[2]) || 0)));
  const woche = hoechste('(?:x|mal)?\\s*(?:(?:pro|je|in der)\\s+woche|w[oö]chentl|w[oö]ch\\.|wtl|\\/\\s*w(?:oche)?(?![a-zäöü])|w(?![a-zäöü]))|x\\s*woche(?!n)');
  if (woche) return woche;
  const monat = hoechste('(?:x|mal)?\\s*(?:pro monat|im monat|monatl)');
  if (monat) return monat / 4;
  return /^2\s*x\s*t[äa]glich$/.test(t) ? 10 : /^t[äa]glich/.test(t) ? 5 : /^w[oö]chentlich/.test(t) ? 1 : null;
}

/**
 * Wert einer echten Wochenangabe. „täglich“, „alle 2 Wochen“ und „monatlich“ tragen keine Menge für 12 Wochen.
 * @param {string|null|undefined} text
 * @returns {number|null}
 */
function wochenwert(text) {
  const n = hoechsteFrequenzProWoche(text);
  return n !== null && n >= 1 && !/t[äa]gl/i.test(String(text)) ? n : null;
}

/** Diagnosegruppen der Logopädie, auch der zahnärztlichen Verordnung. */
const LOGO_DG = /^(?:ST\d|SP\d|SPZ|RE\d|SF|SC|SCZ|OFZ)/i;

/**
 * Menge je Verordnung bei LHB/BVB: 12 Wochen × höchste VERORDNETE Frequenz (HeilM-RL § 7 Abs. 6 S. 3–4).
 * Ohne Angabe zählt die Empfehlung des Katalogs. Unter die Regelhöchstmenge sinkt die Grenze nie: die gilt
 * auch ohne LHB/BVB. Ausnahme Logopädie: Was rechnerisch nicht in 12 Wochen passt, „darf nicht abgegeben
 * werden“ (Vertrag Logopädie, Anlage 3a f), und ohne Angabe ist die Empfehlung verbindlich (Anlage 3a i).
 * Nicht wöchentlich oder nicht lesbar: über der Regelhöchstmenge nachfragen, nicht rechnen (gkv-302, 23.12.2026).
 * @param {string | null | undefined} dg
 * @param {Record<string, any> | null | undefined} meta  Katalogeintrag der Diagnosegruppe
 * @param {string | null | undefined} frequenz  der Verordnung
 * @param {number} anzahl  verordnete Einheiten
 * @returns {{ max: number | null, ueber: boolean, text: string, nurEmpfehlung: boolean, feld: 'anzahl_einheiten' | 'frequenz' }}
 */
export function lhbGrenze(dg, meta, frequenz, anzahl) {
  const logo = LOGO_DG.test(text(dg));
  const angabe = text(frequenz);
  const proWoche = wochenwert(angabe);
  const katalog = angabe ? null : logo ? wochenwert(meta?.frequency_hint) : hoechsteFrequenzProWoche(meta?.frequency_hint);
  const jeWoche = proWoche ?? katalog;
  const regelmenge = meta?.hoechstmenge ?? null;
  const max = jeWoche ? Math.max(Math.ceil(LHB_WOCHEN * jeWoche), logo ? 0 : regelmenge ?? 0) : null;
  const nachfragen = !jeWoche && (!!angabe || logo);
  return {
    max,
    ueber: nachfragen ? regelmenge !== null && anzahl > regelmenge : max !== null && anzahl > max,
    text: zwoelfWochenText({ anzahl, proWoche, nachfragen, max }),
    nurEmpfehlung: !proWoche && !nachfragen && !logo,
    feld: proWoche ? 'anzahl_einheiten' : 'frequenz',
  };
}

/**
 * @param {{ anzahl: number, proWoche: number | null, nachfragen: boolean, max: number | null }} p
 * @returns {string}
 */
function zwoelfWochenText({ anzahl, proWoche, nachfragen, max }) {
  if (nachfragen) return `Ob alle ${anzahl} verordneten Einheiten in 12 Wochen passen, lässt sich aus der Frequenz nicht sicher bestimmen. Bitte Frequenz prüfen. Die Verordnung bleibt gültig.`;
  if (!proWoche) return `Die Frequenz der Verordnung fehlt oder ist nicht lesbar. Je Verordnung ist höchstens die Menge für 12 Wochen zulässig, nach der Empfehlung des Heilmittelkatalogs ${max} Einheiten (angegeben: ${anzahl}).`;
  const passen = LHB_WOCHEN * proWoche;
  const jeWoche = proWoche === 1 ? 'einer Behandlung' : `bis zu ${proWoche} Behandlungen`;
  return `Von ${anzahl} verordneten Einheiten sind höchstens ${max} abrechenbar, bei ${jeWoche} pro Woche passen ${passen} in 12 Wochen.${passen === max ? '' : ` ${max} ist die Höchstmenge der Diagnosegruppe.`} Die Verordnung bleibt gültig.`;
}

/** @type {Record<string, string>} */
const ART_NAME = {
  MFB: 'Motorisch-funktionelle Behandlung',
  SPB: 'Sensomotorisch-perzeptive Behandlung',
  HLT: 'Hirnleistungstraining',
  PFB: 'Psychisch-funktionelle Behandlung',
  THERMO: 'Thermische Anwendung',
};

// Positionsnummern Ergotherapie: 54xxx bzw. X4xxx, Kinderheim 64xxx, Kurzbehandlung 84xxx.
const ERGO_POSITION = /^(?:54|X4|64|84)(\d{3})$/;

/** @type {Record<string, string[]>} */
const ART_ENDUNGEN = {
  MFB: ['102', '122', '107', '127', '205', '225', '209', '229'],
  SPB: ['103', '123', '108', '128', '206', '226', '210', '230'],
  HLT: ['104', '124', '112', '132', '207', '227', '211', '231'],
  PFB: ['105', '125', '109', '129', '208', '228', '212', '232'],
  THERMO: ['301'],
  SCHIENE: ['405', '406'],
  ANALYSE: ['002'],
};

/**
 * @param {unknown} code
 * @param {unknown} bezeichnung
 * @returns {string | null}  Art der Positionsnummer
 */
function positionsEndung(code, bezeichnung) {
  const ausCode = ERGO_POSITION.exec(text(code).toUpperCase());
  if (ausCode) return ausCode[1];
  const ausText = ERGO_POSITION.exec(text(bezeichnung).split(/[\s–—-]/)[0].toUpperCase());
  return ausText ? ausText[1] : null;
}

/**
 * Gespeicherte Nummer, die es in der Ergotherapie nicht gibt (z. B. 24102 oder 21302 aus einer alten Erfassung).
 * @param {unknown} code
 * @returns {string | null}  die Nummer oder null
 */
function fremdePosition(code) {
  const c = text(code).toUpperCase();
  if (!/^(?:\d{5}|X\d{4})$/.test(c)) return null;
  const endung = ERGO_POSITION.exec(c)?.[1];
  return endung && Object.values(ART_ENDUNGEN).some(liste => liste.includes(endung)) ? null : c;
}

/**
 * Heilmittelzeilen einer Verordnung: mehrere Zeilen aus `heilmittelItems`, sonst die eine Angabe.
 * @param {{ heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any }} angaben
 * @returns {{ position: unknown, name: unknown }[]}
 */
function heilmittelZeilen(angaben) {
  const items = Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems.filter(Boolean) : [];
  return items.length > 1
    ? items.map(it => ({ position: it.code, name: it.bezeichnung }))
    : [{ position: angaben.heilmittelPosition || items[0]?.code, name: angaben.heilmittel || items[0]?.bezeichnung }];
}

/**
 * Positionsnummern, die es in der Ergotherapie nicht gibt. Das ist kein Kassenrecht: Es gilt für jede
 * Verordnungsart und auch ohne Diagnosegruppe (die Maske blendet sie bei Privat, Selbstzahler und BG aus).
 * Nur für Ergotherapie-Verordnungen aufrufen.
 * @param {{ heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any }} angaben
 * @returns {{code:string, msg:string, field:string}[]}
 */
export function pruefeErgoPositionen(angaben) {
  return heilmittelZeilen(angaben).map(z => fremdePosition(z.position)).filter(fremd => fremd !== null).map(fremd => ({
    code: 'HM_POSITION_UNGUELTIG',
    msg: `Position ${fremd} gibt es in der Ergotherapie nicht. Heilmittel bitte neu wählen, sonst lässt sich die Verordnung nicht abrechnen.`,
    field: 'heilmittel',
  }));
}

/**
 * Art eines Ergotherapie-Heilmittels aus Positionsnummer oder Text.
 * @param {unknown} code
 * @param {unknown} bezeichnung
 * @returns {string | null}  MFB, SPB, HLT, PFB, THERMO, SCHIENE, ANALYSE oder null (nicht erkannt)
 */
export function heilmittelArt(code, bezeichnung) {
  const endung = positionsEndung(code, bezeichnung);
  const ausCode = endung && Object.keys(ART_ENDUNGEN).find(art => ART_ENDUNGEN[art].includes(endung));
  if (ausCode) return ausCode;
  const t = text(bezeichnung).toLowerCase();
  if (/therm|wärme|kälte/.test(t)) return 'THERMO';
  if (/psychisch.?funktionell|\bpfb\b/.test(t)) return 'PFB';
  if (/sensomotorisch|perzeptiv|\bspb\b/.test(t)) return 'SPB';
  if (/motorisch.?funktionell|\bmfb\b/.test(t)) return 'MFB';
  if (/hirnleistung|neuropsycholog|\bhlt\b/.test(t)) return 'HLT';
  if (/schiene/.test(t)) return 'SCHIENE';
  if (/analyse/.test(t)) return 'ANALYSE';
  return null;
}

/**
 * @param {unknown} geburtsdatum
 * @param {unknown} stichtag
 * @returns {number | null}
 */
function alterAm(geburtsdatum, stichtag) {
  const g = /^(\d{4})-(\d{2}-\d{2})/.exec(text(geburtsdatum));
  const s = /^(\d{4})-(\d{2}-\d{2})/.exec(text(stichtag));
  if (!g || !s) return null;
  return Number(s[1]) - Number(g[1]) - (s[2] < g[2] ? 1 : 0);
}

/**
 * Prüft eine Verordnung gegen den Katalogeintrag ihrer Diagnosegruppe.
 * `leitsymptomatik === undefined` heißt „nicht erhoben“ — dann keine Aussage dazu.
 *
 * @param {string} dg
 * @param {Record<string, any>} gruppe  Eintrag mit `heilmittel_vorrangig` usw.
 * @param {{
 *   leitsymptomatik?: any, leitsymptomatikFreitext?: unknown,
 *   heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any,
 *   ergaenzendesHeilmittel?: unknown, ergaenzendPosition?: unknown, ergaenzendEinheiten?: unknown,
 *   anzahl?: unknown, ausstellungsdatum?: unknown, geburtsdatum?: unknown,
 *   frequenz?: unknown, lhb?: boolean
 * }} angaben  `lhb`: LHB/BVB greift für diese Gruppe
 * @returns {{ warnungen: {code:string, msg:string, field:string}[], hinweise: {code:string, msg:string, field:string}[] }}
 */
export function pruefeKatalog(dg, gruppe, angaben) {
  /** @type {{code:string, msg:string, field:string}[]} */
  const warnungen = [];
  /** @type {{code:string, msg:string, field:string}[]} */
  const hinweise = [];
  const warne = (/** @type {string} */ code, /** @type {string} */ msg, /** @type {string} */ field) =>
    warnungen.push({ code, msg, field });
  const notiere = (/** @type {string} */ code, /** @type {string} */ msg, /** @type {string} */ field) =>
    hinweise.push({ code, msg, field });
  const AENDERN = 'Bitte von der Arztpraxis mit Unterschrift und Datum ändern lassen.';

  const items = Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems.filter(Boolean) : [];
  const zeilen = heilmittelZeilen(angaben);
  warnungen.push(...pruefeErgoPositionen(angaben));

  /** @type {string[]} */
  const erlaubt = gruppe.heilmittel_vorrangig || [];
  const gemeldet = new Set();
  /** @type {(string | null)[]} */
  const arten = [];
  for (const z of zeilen) {
    if (!text(z.position) && !text(z.name)) continue;
    const art = heilmittelArt(z.position, z.name);
    arten.push(art);
    if (fremdePosition(z.position)) continue; // schon gemeldet
    if (!art) {
      notiere('HM_NICHT_ERKANNT',
        `„${text(z.name) || text(z.position)}“ wurde nicht erkannt und nicht geprüft. Bitte das Heilmittel aus dem Katalog wählen.`,
        'heilmittel');
      continue;
    }
    if (art === 'SCHIENE' || art === 'ANALYSE') continue;
    if (!erlaubt.includes(art) && !gemeldet.has(art)) {
      gemeldet.add(art);
      warne('HM_NICHT_ZULAESSIG',
        `${ART_NAME[art]} ist bei ${dg} nicht als vorrangiges Heilmittel möglich (möglich: ${erlaubt.map(a => ART_NAME[a]).join(', ')}). ${AENDERN}`,
        'heilmittel');
    }
    const gruppenBehandlung = /gruppe|parallel/i.test(text(z.name)) || !!positionsEndung(z.position, z.name)?.startsWith('2');
    if (gruppenBehandlung && /neuropsycholog/i.test(text(z.name))) {
      warne('HM_GRUPPE_NICHT_MOEGLICH',
        `Neuropsychologisch orientierte Behandlung gibt es nur als Einzelbehandlung. ${AENDERN}`,
        'heilmittel');
    }
  }

  // HeilM-RL § 40: Thermotherapie (Abs. 1) und temporäre Schiene (Abs. 2) gehören zur
  // motorisch-funktionellen (§ 36) oder sensomotorisch-perzeptiven Behandlung (§ 37).
  let thermo = false;
  if (text(angaben.ergaenzendesHeilmittel) || text(angaben.ergaenzendPosition)) {
    /** @type {string[]} */
    const ergaenzend = gruppe.heilmittel_ergaenzend || [];
    const art = heilmittelArt(angaben.ergaenzendPosition, angaben.ergaenzendesHeilmittel);
    if (!art || !ergaenzend.includes(art)) {
      warne('HM_ERGAENZEND_NICHT_ZULAESSIG', (ergaenzend.length
        ? `Ergänzend ist bei ${dg} nur die thermische Anwendung möglich. `
        : `Bei ${dg} ist kein ergänzendes Heilmittel möglich. `) + AENDERN, 'ergaenzendesHeilmittel');
    } else {
      thermo = art === 'THERMO';
      const vorrangig = items.length > 1
        ? items
          .filter(it => !['SCHIENE', 'ANALYSE'].includes(String(heilmittelArt(it.code, it.bezeichnung))))
          .reduce((summe, it) => summe + (Number(it.einheiten) || 0), 0)
        : Number(angaben.anzahl) || 0;
      const einheiten = Number(angaben.ergaenzendEinheiten) || 0;
      if (vorrangig > 0 && einheiten > vorrangig) {
        warne('HM_ERGAENZEND_ZU_VIEL',
          `${einheiten} ergänzende Einheiten bei ${vorrangig} vorrangigen: Abrechenbar sind höchstens ${vorrangig}. ${AENDERN}`,
          'ergaenzendEinheiten');
      }
    }
  }

  const gebunden = [thermo && 'Thermische Anwendung', arten.includes('SCHIENE') && 'Eine temporäre Schiene']
    .filter(Boolean);
  // Bei einer nicht erkannten Zeile bleibt offen, ob MFB oder SPB dabei ist.
  if (gebunden.length && arten.length && !arten.some(a => a === null || a === 'MFB' || a === 'SPB')) {
    warne('HM_ERGAENZEND_OHNE_MFB_SPB',
      `${gebunden.join(' und ')}: nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung möglich. ${AENDERN}`,
      thermo ? 'ergaenzendesHeilmittel' : 'heilmittel');
  }

  if (gruppe.frequency_hint && !text(angaben.frequenz)) {
    notiere('PFLICHT_FREQUENZ',
      `Frequenz fehlt: Es gilt ${gruppe.frequency_hint} laut Heilmittelkatalog. Bitte so vermerken.`,
      'frequenz');
  }

  const leitsymptome = Object.keys(gruppe.leitsymptomatik || {});
  if (leitsymptome.length && angaben.leitsymptomatik !== undefined) {
    const angekreuzt = leitsymptomatikListe(angaben.leitsymptomatik);
    const gewaehlt = angekreuzt.filter(l => l !== 'd');
    const fremd = gewaehlt.filter(l => !leitsymptome.includes(l));
    if (!gewaehlt.length) {
      if (text(angaben.leitsymptomatikFreitext)) {
        notiere('LS_INDIVIDUELL',
          'Patientenindividuelle Leitsymptomatik (Feld d) — kein Abgleich mit dem Heilmittelkatalog.',
          'leitsymptomatik');
      } else {
        warne('LS_FEHLT',
          (angekreuzt.includes('d')
            ? 'Patientenindividuelle Leitsymptomatik (Feld d) ohne Text.'
            : 'Keine Leitsymptomatik angegeben.')
            + ' Bitte von der Arztpraxis mit Unterschrift und Datum ergänzen lassen.',
          'leitsymptomatik');
      }
    } else if (fremd.length) {
      warne('LS_UNBEKANNT',
        `${dg} kennt nur die Leitsymptomatik ${leitsymptome.map(l => `${l})`).join(', ')}; ${fremd.map(l => `${l})`).join(', ')} gibt es hier nicht. ${AENDERN}`,
        'leitsymptomatik');
    }
  }

  if (gruppe.orientierende_menge && !angaben.lhb) {
    let menge = `${gruppe.orientierende_menge} Einheiten`;
    if (gruppe.orientierende_menge_bis_18) {
      const alter = alterAm(angaben.geburtsdatum, angaben.ausstellungsdatum);
      if (alter === null) menge += `, bis zum vollendeten 18. Lebensjahr ${gruppe.orientierende_menge_bis_18}`;
      else if (alter < 18) menge = `${gruppe.orientierende_menge_bis_18} Einheiten`;
    }
    notiere('ORIENTIERENDE_MENGE', `Orientierende Menge für ${dg}: ${menge} (Richtwert über alle Verordnungen).`, 'anzahl');
  }

  if (gruppe.eingangsdiagnostik) {
    notiere('EINGANGSDIAGNOSTIK', `Eingangsdiagnostik prüfen: ${gruppe.eingangsdiagnostik}`, 'diagnosegruppe');
  }

  return { warnungen, hinweise };
}

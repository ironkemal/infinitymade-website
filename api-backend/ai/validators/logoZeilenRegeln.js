// Heilmittelzeilen einer Logopädie-Verordnung: welche Zeit, einzeln oder Gruppe, was ist zu klären?
//
// Quellen: HeilM-RL § 12 Abs. 2, 3 und 8, Anlage 3a § 125 SGB V (Stimm-, Sprech-, Sprach- und Schlucktherapie) Buchst. g,
// Vergütungsliste ab 01.07.2026; Einteilung gkv-302 vom 26.12.2026.
// Dieselbe Datei liegt als module/logo-zeilen-regeln.js in der Oberfläche (tools/ergo-regeln-erzeugen.mjs, Gleichheitstest).
// Deshalb hier keine Importe.

/** @typedef {{ minuten: number, gruppe: boolean }} LogoZeit */

/** Behandlungen der Vergütungsliste: Endziffern → Minuten, Gruppe. Gesichert gegen LOGO_POSITIONS_2026. */
const ZEITEN = /** @type {Record<string, [number, boolean]>} */ ({
  '010': [60, false], '011': [30, false],
  102: [30, false], 103: [45, false], 104: [60, false], 122: [30, false], 123: [45, false], 124: [60, false],
  220: [45, true], 222: [45, true], 240: [45, true], 242: [45, true],
  223: [90, true], 224: [90, true], 243: [90, true], 244: [90, true],
});

/** Einzeltherapie nach Minuten. */
const EINZEL = /** @type {Record<number, string>} */ ({ 30: '33102', 45: '33103', 60: '33104' });

/** Diagnosegruppen, bei denen der Heilmittelkatalog nur Einzeltherapie kennt. */
const NUR_EINZEL = ['SF', 'SC', 'SPZ', 'SCZ', 'OFZ'];

/**
 * Diagnosegruppen der zahnärztlichen Verordnung. Quelle: Heilmittelkatalog Zahnärzte (HeilM-RL ZÄ), Abschnitt Stimm-,
 * Sprech-, Sprach- und Schlucktherapie. Sie stehen nicht unter den 44 ärztlichen Gruppen und gelten nur in der
 * Logopädie. Buchstaben für die Leitsymptomatik gibt es dort nicht.
 */
const zahnarzt = (/** @type {string} */ title) => Object.freeze({
  title, hoechstmenge: 10, orientierende_menge: 30, frequency_hint: '1-3 x wöchentlich', zeiten_einzel: [30, 45, 60], leitsymptomatik: {},
});
export const ZAHNARZT_GRUPPEN = Object.freeze({
  SPZ: zahnarzt('Störungen des Sprechens'),
  SCZ: zahnarzt('Störungen des oralen Schluckakts'),
  OFZ: zahnarzt('Orofaziale Funktionsstörungen'),
});

/**
 * Eintrag zu SPZ, SCZ oder OFZ. Warum: Ohne ihn meldete die Prüfung eine gültige Gruppe als unbekannt. Den Bereich prüft
 * der Aufrufer. Zuerst benutzt: validateStandard(), pruefeVerordnung() und preflight().
 * @param {unknown} dg
 */
export function zahnarztGruppe(dg) {
  const code = String(dg ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return Object.hasOwn(ZAHNARZT_GRUPPEN, code) ? ZAHNARZT_GRUPPEN[/** @type {keyof typeof ZAHNARZT_GRUPPEN} */ (code)] : null;
}

/** Solange Zahnarztnummer und Kennzeichen der Verordnung fehlen, geht nichts an die Kasse. @param {unknown} dg */
export const zahnarztGesperrtText = (dg) => `Zahnärztliche Verordnung (${String(dg).trim().toUpperCase()}): Praxura kann sie noch nicht mit der Kasse abrechnen. Sie bleibt als Entwurf gespeichert.`;

/** Diagnosetext in der Kassendatei: Anlage 1 TP5 V21 und V22, Kap. 5.5.3.3 (DIA, ..70 AN). */
const DIAGNOSETEXT_MAX = 70;

/**
 * Der Diagnosetext, der in die Kassendatei der Logopädie geht: nur, wenn kein ICD-10-Code da ist. Warum hier: Soll er
 * einmal neben dem ICD stehen, ist das die eine Stelle dafür. Gekürzt wird nie. Zuerst benutzt:
 * mapPrescriptionToDtaShape() und haltBeiLogo().
 * @param {ReadonlyArray<unknown>} kodes
 * @param {unknown} diagnosetext
 */
export const logoDiagnosetext = (kodes, diagnosetext) => (kodes.some((k) => String(k ?? '').trim()) ? '' : String(diagnosetext ?? '').trim());

/**
 * Zeichenzähler zum Diagnosetext. Zuerst benutzt: haltBeiLogo() (Kassendatei), pruefeVerordnung() und die Maske.
 * @param {ReadonlyArray<unknown>} kodes
 * @param {unknown} diagnosetext
 * @returns {{ text: string, zuLang: boolean } | null}  null: der Text geht nicht in die Datei
 */
export function diagnosetextZaehler(kodes, diagnosetext) {
  const n = [...logoDiagnosetext(kodes, diagnosetext)].length;
  if (!n) return null;
  return n > DIAGNOSETEXT_MAX
    ? { zuLang: true, text: `Der Diagnosetext hat ${n} Zeichen, in die Kassendatei passen ${DIAGNOSETEXT_MAX}. Bitte sinngleich kürzen. Die Verordnung selbst nicht ändern.` }
    : { zuLang: false, text: `${n} von ${DIAGNOSETEXT_MAX} Zeichen` };
}

export const LOGO_TEXT = Object.freeze({
  zuViele: 'Eine Logopädie-Verordnung kann höchstens drei verschiedene Heilmittel enthalten. Bitte mit der Verordnung vergleichen.',
  zeitAngenommen: 'Auf der Verordnung steht keine Behandlungszeit. Es gelten 30 Minuten.',
  zeitImport: 'In der übernommenen Liste steht keine Behandlungszeit. Bitte mit der Verordnung vergleichen. Steht dort auch keine, gelten 30 Minuten.',
  gruppeOhneZeit: 'Bei der Gruppentherapie fehlt die Behandlungszeit. Bitte 45 oder 90 Minuten von der Arztpraxis mit Unterschrift und Datum ergänzen lassen.',
  gruppenGroesse: 'Bei der Gruppentherapie bitte die Leistung aus der Liste wählen: 2 Patienten oder 3 bis 5 Patienten.',
  zeitEinzel: 'Einzeltherapie gibt es mit 30, 45 oder 60 Minuten. Bitte mit der Verordnung vergleichen. Steht es so dort, von der Arztpraxis mit Unterschrift und Datum ändern lassen.',
  zeitGruppe: 'Gruppentherapie gibt es mit 45 oder 90 Minuten. Bitte mit der Verordnung vergleichen. Steht es so dort, von der Arztpraxis mit Unterschrift und Datum ändern lassen.',
  mengeFehlt: 'Bei einem Heilmittel fehlt die Anzahl der Behandlungen. Bitte mit der Verordnung vergleichen.',
  ergaenzend: 'In der Logopädie gibt es kein ergänzendes Heilmittel. Falsch übernommen? Dann Feld leeren. Steht es so auf der Verordnung? Dann von der Arztpraxis mit Unterschrift und Datum ändern lassen.',
  selberTag: 'Für diesen Tag ist schon eine Einheit geplant. Zwei Einheiten am selben Tag gehen nur, wenn eine Doppelbehandlung verordnet ist.',
  empfang: 'Doppelbehandlung: Bitte zwei Zeilen auf der Verordnung ausfüllen und beide unterschreiben lassen.',
});

/** @param {string} dg */
export const nurEinzelText = (dg) => `Bei ${dg} ist nur Einzeltherapie möglich. Bitte von der Arztpraxis mit Unterschrift und Datum ändern lassen.`;

const text = (/** @type {unknown} */ wert) => String(wert ?? '').trim();

/**
 * „F801“ wie „F80.1“ schreiben. Warum: Manche Praxissoftware druckt den Kode ohne Punkt, und so fände ihn weder die
 * Diagnoseliste noch die Formprüfung. Nur für Logopädie aufrufen. Zuerst benutzt: icdFuerListe(),
 * parseMuster13Barcode() und zeileZuVerordnung().
 * @param {string} icd
 */
export const icdMitPunkt = (icd) => icd.trim().replace(/^([A-Z]\d{2})(\d{1,2})(?![\d.])/i, '$1.$2');

/**
 * Logopädie: ein Code ohne Punkt („F801“) wird für die Listensuche wie „F80.1“ gelesen.
 * „C70.0 G“ (gesichert, auch mit Seite) zählt wie „C70.0“. Verdacht, Zustand nach und Ausschluss (V, Z, A) bleiben
 * stehen: Sie belegen keinen besonderen Bedarf. Andere Bereiche bleiben unverändert.
 * @param {unknown} icd
 * @param {unknown} diagnosegruppe
 * @returns {unknown}
 */
export function icdFuerListe(icd, diagnosegruppe) {
  if (typeof icd !== 'string' || !/^\s*(?:ST[1-4]|SP[1-6]|RE[12]|SF|SC)\b/i.test(String(diagnosegruppe || ''))) return icd;
  return icdMitPunkt(icd).replace(/^([A-Z]\d{2}(?:\.\d{1,2})?[†*!]?)\s+G(?:\s+[RLB])?(?=\s|$)/i, '$1');
}

/**
 * Einheitliche Schreibweise: „33103“ und „X3103“ meinen dasselbe.
 * @param {unknown} code
 * @returns {string | null}  „X3…“ oder null, wenn es keine Logopädie-Position ist
 */
export function logoPosition(code) {
  const m = /^[3X]3(\d{3})$/.exec(text(code).toUpperCase());
  return m ? `X3${m[1]}` : null;
}

/**
 * @param {unknown} code
 * @returns {LogoZeit | null}  null: keine Behandlung mit fester Zeit
 */
export function logoZeit(code) {
  const treffer = ZEITEN[(logoPosition(code) || '').slice(2)];
  return treffer ? { minuten: treffer[0], gruppe: treffer[1] } : null;
}

/** Minuten aus dem Verordnungstext, „10x Sprachtherapie“ ist keine Zeit. @param {string} t @returns {number | null} */
function minutenAusText(t) {
  const m = /(\d{1,3})\s*(?:min|[’'′])/i.exec(t) || /[a-zäöü]\W{1,3}(\d{2,3})\b(?!\s*(?:x\b|×|mal\b|einheit|sitzung|behandlung|pat))/i.exec(t);
  return m ? Number(m[1]) : null;
}

/**
 * @typedef {object} LogoZeile
 * @property {string | null} position   Positionsnummer oder null
 * @property {number | null} minuten
 * @property {boolean} gruppe
 * @property {boolean} angenommen       ohne Zeit auf der Verordnung: 30 Minuten vorgegeben
 * @property {'gruppeOhneZeit' | 'gruppenGroesse' | 'zeitEinzel' | 'zeitGruppe' | null} klaerung
 */

/**
 * Eine Heilmittelzeile lesen. Warum: Die Zeit steht mal in der Positionsnummer, mal nur im Text; fehlt sie, gelten bei
 * Einzeltherapie 30 Minuten, bei Gruppen gibt es keinen Ersatzwert. Zuerst benutzt: lib/logo-eingabe.js und
 * module/heilmittel-zeilen-ui.js.
 * @param {{ code?: unknown, bezeichnung?: unknown, minuten_angenommen?: unknown }} zeile
 * @returns {LogoZeile | null}  null: nicht als Therapiezeile erkannt
 */
export function logoZeile(zeile) {
  const name = text(zeile?.bezeichnung) || text(zeile?.code);
  const code = [text(zeile?.code), name.split(/[\s–—-]/)[0]].find((c) => logoPosition(c)) || null;
  if (code) {
    const zeit = logoZeit(code);
    if (!zeit) return null;
    return { position: code.toUpperCase(), ...zeit, angenommen: zeile?.minuten_angenommen === true && logoPosition(code) === 'X3102', klaerung: null };
  }
  if (/^(?:\d{5}|X\d{4})$/i.test(text(zeile?.code)) || /diagnosti|bericht|hausbesuch|tele|video|blanko/i.test(name)) return null;
  const gruppe = /gruppe/i.test(name);
  if (!gruppe && !/stimm|sprech|sprach|schluck|einzel|logop[äa]/i.test(name)) return null;
  const minuten = minutenAusText(name);
  const offen = (/** @type {LogoZeile['klaerung']} */ klaerung) => ({ position: null, minuten, gruppe, angenommen: false, klaerung });
  if (gruppe) return offen(minuten === null ? 'gruppeOhneZeit' : [45, 90].includes(minuten) ? 'gruppenGroesse' : 'zeitGruppe');
  if (minuten !== null && !EINZEL[minuten]) return offen('zeitEinzel');
  return { position: EINZEL[minuten ?? 30], minuten: minuten ?? 30, gruppe, angenommen: minuten === null, klaerung: null };
}

/**
 * Warum eine Position bei SPZ, SCZ und OFZ nicht wählbar ist; leer heißt wählbar. Zuerst benutzt: heilmittelSperrgrund()
 * in module/heilmittel-zeilen-ui.js.
 * @param {unknown} dg
 * @param {{ code?: unknown, bezeichnung?: unknown }} zeile
 */
export const zahnarztSperrgrund = (dg, zeile) => (zahnarztGruppe(dg) && logoZeile(zeile)?.gruppe
  ? `Nicht wählbar: Bei ${text(dg).toUpperCase()} ist nur Einzeltherapie möglich.` : '');

/**
 * Passen zwei Einheiten auf einen Tag? Ohne verordnete Doppelbehandlung nicht; ST3 sieht mehrere am Tag vor.
 * @param {{ diagnosegruppe?: unknown, doppelbehandlung?: unknown }} p
 */
export const mehrereAmTag = (p) => !!p.doppelbehandlung || /^ST3$/i.test(text(p.diagnosegruppe).replace(/\s+/g, ''));

/**
 * @typedef {{ code: string, msg: string, field: string }} Befund
 */

/**
 * Alles, was an den Heilmittelzeilen einer Logopädie-Verordnung zu klären oder zu wissen ist. Zuerst benutzt:
 * validateRezept() (Server), pruefeVerordnung() (Maske) und haltBeiLogo() (Kassendatei).
 * @param {{
 *   diagnosegruppe?: unknown, heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any,
 *   anzahl?: unknown, doppelbehandlung?: unknown, ergaenzendesHeilmittel?: unknown, ergaenzendPosition?: unknown,
 *   ergaenzendEinheiten?: unknown, ausImport?: boolean
 * }} angaben
 * @returns {{ warnungen: Befund[], hinweise: Befund[] }}  Warnung = klären, Hinweis = sperrt nichts
 */
export function pruefeLogoZeilen(angaben) {
  /** @type {Befund[]} */
  const warnungen = [];
  /** @type {Befund[]} */
  const hinweise = [];
  const melder = (/** @type {Befund[]} */ liste) => (/** @type {string} */ code, /** @type {string} */ msg, /** @type {string} */ field) => {
    if (!liste.some((b) => b.msg === msg)) liste.push({ code, msg, field });
  };
  const warne = melder(warnungen);
  const notiere = melder(hinweise);
  const items = (Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems : []).filter((it) => it && typeof it === 'object');
  const code = angaben.heilmittelPosition;
  const zeilen = items.length ? items : [{
    code, bezeichnung: angaben.heilmittel, einheiten: angaben.anzahl, doppelbehandlung: angaben.doppelbehandlung,
  }];
  const dg = text(angaben.diagnosegruppe).toUpperCase().replace(/\s+/g, '');

  if (zeilen.length > 3) warne('HM_ZU_VIELE', LOGO_TEXT.zuViele, 'heilmittel');
  for (const it of zeilen) {
    const z = logoZeile(it);
    if (items.length > 1 && !(Number(it.einheiten) > 0)) warne('HM_MENGE_FEHLT', LOGO_TEXT.mengeFehlt, 'anzahl');
    if (it.doppelbehandlung && Number(it.einheiten) > 0) {
      const n = Number(it.einheiten);
      if (n % 2) {
        const doppelt = (n - 1) / 2;
        notiere('DOPPEL_UNGERADE',
          `Doppelbehandlung mit ${n} Einheiten: ${doppelt ? `${doppelt} ${doppelt === 1 ? 'doppelter Termin' : 'doppelte Termine'} und ` : ''}1 einfacher Termin.`, 'anzahl');
      }
      notiere('DOPPEL_EMPFANG', LOGO_TEXT.empfang, 'doppelbehandlung');
    }
    if (!z) continue;
    if (z.gruppe && NUR_EINZEL.includes(dg)) warne('HM_GRUPPE_NICHT_MOEGLICH', nurEinzelText(dg), 'heilmittel');
    if (z.klaerung) {
      // Die Gruppengröße steht nicht auf der Verordnung, nur die Position braucht sie: Hinweis.
      if (z.klaerung === 'gruppenGroesse') notiere('HM_GRUPPENGROESSE', LOGO_TEXT.gruppenGroesse, 'heilmittel');
      else if (z.klaerung === 'gruppeOhneZeit') warne('HM_ZEIT_FEHLT', LOGO_TEXT.gruppeOhneZeit, 'heilmittel');
      else warne('HM_ZEIT_UNGUELTIG', LOGO_TEXT[z.klaerung], 'heilmittel');
    }
    if (z.angenommen) {
      if (angaben.ausImport) warne('HM_ZEIT_FEHLT', LOGO_TEXT.zeitImport, 'heilmittel');
      else notiere('HM_ZEIT_ANGENOMMEN', LOGO_TEXT.zeitAngenommen, 'heilmittel');
    }
  }
  if (text(angaben.ergaenzendesHeilmittel) || text(angaben.ergaenzendPosition) || Number(angaben.ergaenzendEinheiten) > 0) {
    warne('HM_ERGAENZEND_NICHT_ZULAESSIG', LOGO_TEXT.ergaenzend, 'ergaenzendesHeilmittel');
  }
  return { warnungen, hinweise };
}

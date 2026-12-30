// Physio/Ergo/Logo: erbrachte Sitzungen → abrechenbare Leistungszeilen.
//
// EINE Quelle für den §302-Mapper (abrechnung.routes.js, mapPrescriptionToDtaShape)
// und die Zuzahlungs-Druckwege (zuzahlung/erbrachte-sitzungen.js). Bis 27.10.2026
// kannten beide nur „eine Sitzung = eine Zeile rx.heilmittel_position"; ergänzendes
// Heilmittel und Hausbesuch-Pauschale wurden nie abgerechnet, Doppelbehandlung gab
// es nicht. Würden DTA und ZU-Beleg getrennt rechnen, zöge die Kasse eine
// Zuzahlung ab, die der Patient nie quittiert bekam.
//
// Regeln (gkv-302, wissensbank/SPEC-RULES.md „Physio: Zusatzpositionen", 26./27.10.2026):
//   • vorrangig: je Sitzung rx.heilmittel_position; Doppelbehandlung → Anzahl 2
//     (HeilM-RL §12 Abs. 8; Anlage 1 TP5 V21 §5.5.3.3: gleiche Position am selben
//     Tag in EINER EHE zusammenfassen).
//   • ergänzend: eigene Zeile am selben Tag, wenn die Sitzung ergaenzend_erbracht
//     trägt; nie doppelt. Höchstens ergaenzend_einheiten (bzw. vorrangige Einheiten).
//   • Hausbesuch: Pauschale je Tag, an dem der Termin tatsächlich ein Hausbesuch war
//     (bookings.hausbesuch) UND die Verordnung „Hausbesuch: ja" trägt (Anlage 2
//     B(4)/(5)). Ort → X9950 häuslich / X9951 soziale Einrichtung / X9922 Tages-,
//     Kurzzeitpflege, betreutes Wohnen. Ohne Ort (Altbestand) häuslich.
//   • Hausbesuch Ergotherapie (Anlage 2 zum Vertrag § 125, ab 01.07.2026, Teil B Abs. 5 und 6): X9952 im häuslichen
//     Umfeld, X9953 in der sozialen Einrichtung, höchstens einer je Tag. Ohne Ort wird angehalten, nicht geraten.

import { analyseZeilen } from '../../lib/ergo-analyse.js';
import { istErgoBlankoVerordnung } from '../../lib/ergo-blanko-behandlung.js';
import { istKassenVerordnung } from '../../lib/ergo-gueltigkeit.js';
import { blankoLeistungszeilen } from './ergo-blanko-zeilen.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { sperreErgo } from '../../lib/ergo-sperre.js';
import { kuerzeAufDeckel, mengenDeckel } from '../../lib/mengendeckel.js';
import { ERGO_POSITIONS } from './ergo_positions.js';

/**
 * Zuordnung Einzel ↔ Gruppe je Ergotherapie-Heilmittel, abgeleitet aus den Bezeichnungstexten in `ergo_positions.js`
 * (vor dem Doppelpunkt, ohne Integrationsberatung). Schlüssel sind die 4 Ziffern nach dem Statuspräfix (`X`/`5`/`6`/`8`).
 */
const ERGO_GRUPPE_ZUORDNUNG = (() => {
  /** @type {Map<string, { einzel?: string, gruppe?: string }>} */
  const nachFamilie = new Map();
  /** @type {Map<string, string>} */
  const familieZuSuffix = new Map();
  for (const p of ERGO_POSITIONS) {
    if (!p?.x || !p?.label || /Integration/i.test(p.label)) continue;
    if (!['Einzeltherapie', 'Parallelbehandlung', 'Gruppentherapie'].includes(p.kat)) continue;
    const prefix = p.label.split(':')[0].trim();
    const schluessel = `${prefix}|${p.telemed ? 'tm' : 'pr'}`;
    const suffix = String(p.x).slice(1);
    const eintrag = nachFamilie.get(schluessel) || {};
    if (p.kat === 'Einzeltherapie') eintrag.einzel = suffix;
    if (p.kat === 'Gruppentherapie') eintrag.gruppe = suffix;
    nachFamilie.set(schluessel, eintrag);
    familieZuSuffix.set(suffix, schluessel);
  }
  return { nachFamilie, familieZuSuffix };
})();

/**
 * Löst die abrechenbare Positionsnummer einer Ergotherapie-Einheit anhand von `gruppe_teilnehmer` auf (Vertrag § 125
 * Anlage 1/2, HeilM-RL § 16 Abs. 6). Ohne `gruppe_teilnehmer` bleibt die Position unverändert.
 * @param {string} code
 * @param {number | string | null | undefined} gruppeTeilnehmer
 * @param {PhysioRxInput} rx
 * @returns {string}
 */
export function ergoGruppenPosition(code, gruppeTeilnehmer, rx) {
  if (gruppeTeilnehmer == null || gruppeTeilnehmer === '') return code;
  const n = Number(gruppeTeilnehmer);
  if (!Number.isInteger(n) || n < 1) {
    throw fehler(`Ungültige Teilnehmerzahl (${gruppeTeilnehmer}) an einer Gruppenbehandlung.`, 'ERGO_GRUPPE_UNGUELTIG');
  }
  if (n > 6) {
    throw fehler(
      `Gruppenbehandlung in der Ergotherapie ist nur mit 3 bis 6 Anwesenden zulässig (erfasst: ${n}). Bitte Teilnehmerzahl prüfen oder den Gruppenabschluss zurücknehmen.`,
      'ERGO_GRUPPE_ZU_GROSS',
    );
  }
  if (n === 2) {
    throw fehler(
      'Bei 2 Anwesenden liegt eine Parallelbehandlung vor. Parallelbehandlung hat eigene Voraussetzungen und ist noch nicht freigeschaltet.',
      'ERGO_PARALLEL_GESPERRT',
    );
  }
  const roh = String(code || '').trim();
  const praefix = roh.slice(0, 1);
  const suffix = roh.slice(1);
  const familie = ERGO_GRUPPE_ZUORDNUNG.familieZuSuffix.get(suffix);
  const paar = familie ? ERGO_GRUPPE_ZUORDNUNG.nachFamilie.get(familie) : null;
  if (n === 1) {
    // Im selben Feld stehen Therapieziele und Vermerke. Als Begründung zählt nur, was die Gruppe nennt.
    if (!/grupp|teilnehm/i.test(String(rx?.hinweise || ''))) {
      throw fehler(
        'Bei 1 Anwesendem statt Gruppe darf die Einzelposition nur mit Begründung auf der Verordnung abgerechnet werden (HeilM-RL § 16 Abs. 6). Bitte im Feld „Hinweise“ der Verordnung eintragen, warum die Gruppe nicht zustande kam, zum Beispiel „Gruppe: übrige Teilnehmende abgesagt“, und die Arztpraxis informieren.',
        'ERGO_EINZEL_OHNE_BEGRUENDUNG',
      );
    }
    if (!paar?.einzel) {
      throw fehler(`Position ${roh} hat keine zugehörige Einzelposition für die Ergotherapie.`, 'ERGO_GRUPPE_POSITION_UNZULAESSIG');
    }
    return praefix + paar.einzel;
  }
  if (!paar?.gruppe) {
    throw fehler(`Position ${roh} kann nicht als Ergotherapie-Gruppenbehandlung (3 bis 6 Personen) abgerechnet werden.`, 'ERGO_GRUPPE_POSITION_UNZULAESSIG');
  }
  return praefix + paar.gruppe;
}

export const HAUSBESUCH_POSITION = Object.freeze({
  haeuslich: 'X9950',
  soziale_einrichtung: 'X9951',
  tagespflege_kurzzeit_betreut: 'X9922',
});

/**
 * Ergotherapie kennt zwei Pauschalen. X9953 gilt laut Leistungsbeschreibung auch für Einrichtungen der Kurzzeit- und
 * Tagespflege und für Wohnformen, die auf die Betreuung älterer oder pflegebedürftiger Personen ausgelegt sind.
 */
export const HAUSBESUCH_POSITION_ERGO = Object.freeze({
  haeuslich: 'X9952',
  soziale_einrichtung: 'X9953',
  tagespflege_kurzzeit_betreut: 'X9953',
});

/**
 * Hausbesuch-Positionen je Fachbereich. Logo (X9901) folgt mit dem eigenen Auftrag; bis dahin hält die
 * Physio-Position dort beim Preis mit 422 an, statt eine falsche Zeile zu erzeugen.
 * @type {Record<string, Record<string, string>>}
 */
const HAUSBESUCH_JE_BEREICH = { physio: HAUSBESUCH_POSITION, ergo: HAUSBESUCH_POSITION_ERGO };

/**
 * @param {string} msg
 * @param {string} code
 * @returns {Error & { status?: number, code?: string }}
 */
function fehler(msg, code) {
  /** @type {Error & { status?: number, code?: string }} */
  const e = new Error(msg);
  e.status = 422; e.code = code;
  return e;
}

/**
 * @typedef {{
 *   code?: string | null,
 *   position?: string | null,
 *   bezeichnung?: string | null,
 *   einheiten?: number | string | null,
 *   doppelbehandlung?: boolean | null,
 * }} HeilmittelItemInput
 */

/**
 * @typedef {{
 *   id: string,
 *   done_at?: string | null,
 *   ergaenzend_erbracht?: boolean | null,
 *   heilmittel_index?: number | null,
 *   gruppe_teilnehmer?: number | null,
 *   leistungen?: any[] | null,
 *   bookings?: { hausbesuch?: boolean | null } | null,
 *   ohneTermin?: boolean,
 *   altsystem?: boolean,
 * }} PhysioSessionInput
 */

/**
 * @typedef {{
 *   id?: string,
 *   hinweise?: string | null,
 *   heilmittel_position?: string | null,
 *   ergaenzend_position?: string | null,
 *   ergaenzend_einheiten?: number | string | null,
 *   vorrangig_einheiten?: number | string | null,
 *   anzahl_einheiten?: number | string | null,
 *   doppelbehandlung?: boolean | null,
 *   hausbesuch?: boolean | null,
 *   hausbesuch_ort?: string | null,
 *   heilmittel_items?: HeilmittelItemInput[] | null,
 *   schienen?: Array<{
 *     id?: string, art?: string, koerperteil?: string, seite?: string, material?: string,
 *     minuten?: number | null, betrag_cent?: number | null, abgegeben_am?: string | null,
 *     vorgang?: string, kva?: any,
 *   }> | null,
 *   is_blanko?: boolean | null,
 *   diagnostik?: Array<{ id: string, art: string, status: string, done_at: string | null }> | null,
 * }} PhysioRxInput
 */

/**
 * @typedef {{
 *   id: string, sessionId: string, done_at: string | null, code: string,
 *   anzahl: number, art: 'vorrangig' | 'ergaenzend' | 'hausbesuch' | 'analyse',
 *   session: PhysioSessionInput,
 * }} Leistungszeile
 */

/**
 * @param {PhysioRxInput} rx prescriptions-Zeile
 * @param {PhysioSessionInput[]} sessions erbrachte Sitzungen, chronologisch
 * @param {string} [bereich]  Fachbereich der Verordnung (codes/fachbereich.js)
 * @returns {Leistungszeile[]}
 */
export function physioLeistungszeilen(rx, sessions, bereich = 'physio') {
  return teileLeistungen(rx, sessions, bereich).zeilen;
}

/**
 * Leistungszeilen und daneben das Erbrachte, das die Kasse nicht bezahlt (Logopädie und Ergotherapie: über der zulässigen
 * Menge, Logopädie auch nach Ablauf der Verordnung, Ergotherapie nach einer Pause oder dem Ende im Entlassmanagement). Warum: Es darf weder in Datei und Zuzahlung landen noch still verschwinden.
 * Zuerst benutzt: GET /zuzahlung/soll/:id (Anzeige „nicht mit der Kasse abrechenbar“) und der §302-Mapper.
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions @param {string} [bereich]
 * @returns {{ zeilen: ReturnType<typeof verordneteLeistungszeilen>, nicht: import('../../lib/mengendeckel.js').NichtAbrechenbar[] }}
 */
export function teileLeistungen(rx, sessions, bereich = 'physio') {
  const { abrechenbar, gesperrt, sperre } = sperreErgo(rx, sessions, bereich);
  const zeilen = verordneteLeistungszeilen(rx, abrechenbar, bereich);
  const deckel = mengenDeckel(rx, bereich);
  const geteilt = deckel ? kuerzeAufDeckel(zeilen, deckel, (t) => berlinHeute(new Date(t))) : { zeilen, nicht: [] };
  // Die Analyse verbraucht keine Einheit und steht deshalb neben Mengendeckel und Höchstmenge.
  const alle = bereich === 'ergo' ? [...geteilt.zeilen, ...analyseZeilen(rx, abrechenbar)] : geteilt.zeilen;
  return { zeilen: alle, nicht: sperre ? [...geteilt.nicht, ...verfalleneEinheiten(rx, zeilen, gesperrt, sperre)] : geteilt.nicht };
}

/**
 * Erbrachte Termine nach einer Sperre als Einträge für `nicht`. Eine Doppelbehandlung zählt zwei Einheiten, höchstens
 * den Rest der verordneten Menge.
 * @param {PhysioRxInput} rx @param {ReturnType<typeof verordneteLeistungszeilen>} zeilen  was abrechenbar ist
 * @param {PhysioSessionInput[]} gesperrt @param {import('../../lib/ergo-gueltigkeit.js').Sperre} sperre
 * @returns {import('../../lib/mengendeckel.js').NichtAbrechenbar[]}
 */
function verfalleneEinheiten(rx, zeilen, gesperrt, sperre) {
  const items = Array.isArray(rx?.heilmittel_items) && rx.heilmittel_items.some((it) => it?.einheiten != null) ? rx.heilmittel_items : null;
  const index = (/** @type {PhysioSessionInput} */ s) => (items ? Number(s.heilmittel_index ?? 0) : 0);
  const rest = (items || [{ einheiten: rx?.vorrangig_einheiten || rx?.anzahl_einheiten }]).map((it) => Number(it?.einheiten) || 0);
  for (const z of zeilen) if (z.art === 'vorrangig') rest[index(z.session)] -= z.anzahl;
  return gesperrt.map((s) => {
    const i = index(s);
    const je = (items ? items[i]?.doppelbehandlung : rx?.doppelbehandlung) ? 2 : 1;
    const einheiten = Math.max(1, Math.min(je, rest[i] ?? 1));
    if (i in rest) rest[i] -= einheiten;
    return { sessionId: s.id, done_at: s.done_at || null, einheiten, grund: sperre.grund, sperre };
  });
}

/**
 * Zeitstempel der Sitzungen, die in der Kassendatei stehen. Ohne Mengendeckel und ohne Sperre sind das alle, gerechnet wird dann nichts.
 * Zuerst benutzt: § 302-Mapper und `betraegeDerKassendatei`, beide für die Zuzahlung je Leistungstag.
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions @param {string} bereich
 * @returns {(string | null | undefined)[]}
 */
export function abrechenbareTage(rx, sessions, bereich) {
  if (!mengenDeckel(rx, bereich) && !sperreErgo(rx, sessions, bereich).sperre) return sessions.map((s) => s.done_at);
  const inDatei = new Set(teileLeistungen(rx, sessions, bereich).zeilen.map((z) => z.sessionId));
  return sessions.filter((s) => inDatei.has(String(s.id))).map((s) => s.done_at);
}

/**
 * Zeilen für `haltBeiHoechstmengeErgo`: alles Erbrachte ohne Mengendeckel, aber ohne Termine, die nach einer Pause oder
 * dem Ende im Entlassmanagement verfallen sind. Die kommen nicht in die Datei und dürfen sie nicht anhalten.
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions
 */
export function leistungszeilenVorDeckelErgo(rx, sessions) {
  return verordneteLeistungszeilen(rx, sperreErgo(rx, sessions, 'ergo').abrechenbar, 'ergo');
}

/**
 * Alles Erbrachte, ohne den Mengendeckel. Außerhalb dieser Datei nur für `haltBeiHoechstmengePhysio`, die wissen muss, ob zu viel erbracht wurde.
 * @param {PhysioRxInput} rx prescriptions-Zeile
 * @param {PhysioSessionInput[]} sessions erbrachte Sitzungen, chronologisch
 * @param {string} [bereich]  Fachbereich der Verordnung (codes/fachbereich.js)
 * @returns {Leistungszeile[]}
 */
export function verordneteLeistungszeilen(rx, sessions, bereich = 'physio') {
  if (bereich === 'ergo' && istErgoBlankoVerordnung(rx) && istKassenVerordnung(rx)) return blankoLeistungszeilen(rx, sessions);
  /** @type {Leistungszeile[]} */
  const zeilen = [];
  const ortKey = rx?.hausbesuch_ort;
  const hbMap = HAUSBESUCH_JE_BEREICH[bereich] || HAUSBESUCH_POSITION;
  const hbOrt = (ortKey && Object.hasOwn(hbMap, ortKey) && hbMap[ortKey]) || (bereich === 'ergo' ? null : hbMap.haeuslich);
  let ergAnzahl = 0;

  /** @type {Set<string>} */
  const hausbesuchTage = new Set();
  /**
   * Code der Hausbesuch-Pauschale für diese Sitzung oder null, wenn keine Zeile entsteht.
   * Hausbesuch ohne „ja" auf der Verordnung ist nicht abrechenbar.
   * @param {PhysioSessionInput} s
   */
  const hausbesuchCode = (s) => {
    if (!rx?.hausbesuch || !s.bookings?.hausbesuch) return null;
    if (!hbOrt) {
      throw fehler('Ort des Hausbesuchs fehlt. Bitte in der Verordnung beim Hausbesuch „Wohnung“ oder „Heim / soziale Einrichtung“ wählen und speichern.',
        'HAUSBESUCH_ORT_FEHLT');
    }
    // Ergotherapie: einmal je Tag. Verordnete Einheiten ohne Termin tragen alle dasselbe Ersatzdatum und zählen einzeln.
    if (bereich === 'ergo' && s.done_at && !s.ohneTermin) {
      const tag = berlinHeute(new Date(s.done_at));
      if (hausbesuchTage.has(tag)) return null;
      hausbesuchTage.add(tag);
    }
    return hbOrt;
  };

  const itemsList = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : null;
  const istMulti = !!itemsList &&
    itemsList.length > 0 &&
    itemsList.some(it => it && typeof it === 'object' && it.einheiten != null);

  if (istMulti && itemsList) {
    const items = itemsList;
    const verbrauchtJeItem = new Array(items.length).fill(0);
    const summeVerordnet = items.reduce((s, it) => s + (Number(it?.einheiten) || 0), 0);
    const ergMax = Number(rx?.ergaenzend_einheiten) || summeVerordnet || Infinity;

    for (const s of sessions || []) {
      const basis = { sessionId: s.id, done_at: s.done_at || null, session: s };
      const idx = s.heilmittel_index != null ? Number(s.heilmittel_index) : 0;

      if (!Number.isInteger(idx) || idx < 0 || idx >= items.length || !items[idx]) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: Sitzungsindex ${idx} hat kein passendes Heilmittel.`,
          'HEILMITTEL_INDEX_UNBEKANNT');
      }

      const item = items[idx];
      const verordnet = Number(item.einheiten) || 0;
      const verbraucht = verbrauchtJeItem[idx];
      const rest = verordnet - verbraucht;

      if (rest <= 0) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: Heilmittel ${item.code || item.bezeichnung || idx} über verordnete Menge (${verordnet}) erbracht.`,
          'HEILMITTEL_UEBER_MENGE');
      }

      const anzahlVorrangig = item.doppelbehandlung && !s.altsystem ? 2 : 1;   // altsystem: eine Zeile je Einheit
      const anzahl = Math.max(1, Math.min(anzahlVorrangig, rest));
      verbrauchtJeItem[idx] += anzahl;

      const basisCode = item.code || item.position;
      if (typeof basisCode !== 'string' || !basisCode.trim()) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ausgewähltes Heilmittel ${idx} hat keine Positionsnummer.`,
          'HEILMITTEL_POSITION_FEHLT');
      }
      const code = bereich === 'ergo' ? ergoGruppenPosition(basisCode, s.gruppe_teilnehmer, rx) : basisCode;
      zeilen.push({ ...basis, id: s.id, code, anzahl, art: 'vorrangig' });

      if (s.ergaenzend_erbracht) {
        if (!rx?.ergaenzend_position) {
          throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ergänzendes Heilmittel erbracht, aber ohne Positionsnummer. ` +
            'Bitte in der Verordnung die Position des ergänzenden Heilmittels eintragen.', 'ERGAENZEND_POSITION_FEHLT');
        }
        ergAnzahl += 1;
        if (ergAnzahl > ergMax) {
          throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ergänzendes Heilmittel ${ergAnzahl}× erbracht, verordnet ${ergMax}×.`,
            'ERGAENZEND_UEBER_MENGE');
        }
        zeilen.push({ ...basis, id: `${s.id}:erg`, code: rx.ergaenzend_position, anzahl: 1, art: 'ergaenzend' });
      }

      const hb = hausbesuchCode(s);
      if (hb) zeilen.push({ ...basis, id: `${s.id}:hb`, code: hb, anzahl: 1, art: 'hausbesuch' });
    }

    return zeilen;
  }

  const vorrangig = rx?.heilmittel_position || '';
  const anzahlVorrangig = rx?.doppelbehandlung ? 2 : 1;
  const ergMax = Number(rx?.ergaenzend_einheiten) || Number(rx?.vorrangig_einheiten) || Number(rx?.anzahl_einheiten) || Infinity;
  const verordnet = Number(rx?.vorrangig_einheiten) || Number(rx?.anzahl_einheiten) || Infinity;
  let verbraucht = 0;

  for (const s of sessions || []) {
    const basis = { sessionId: s.id, done_at: s.done_at || null, session: s };
    if (verbraucht >= verordnet) {
      throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: Heilmittel über verordnete Menge (${verordnet}) erbracht.`,
        'HEILMITTEL_UEBER_MENGE');
    }
    const anzahl = Math.max(1, Math.min(s.altsystem ? 1 : anzahlVorrangig, verordnet - verbraucht));
    verbraucht += anzahl;
    const code = bereich === 'ergo' ? ergoGruppenPosition(vorrangig, s.gruppe_teilnehmer, rx) : vorrangig;
    zeilen.push({ ...basis, id: s.id, code, anzahl, art: 'vorrangig' });

    if (s.ergaenzend_erbracht) {
      if (!rx?.ergaenzend_position) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ergänzendes Heilmittel erbracht, aber ohne Positionsnummer. ` +
          'Bitte in der Verordnung die Position des ergänzenden Heilmittels eintragen.', 'ERGAENZEND_POSITION_FEHLT');
      }
      ergAnzahl += 1;
      if (ergAnzahl > ergMax) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ergänzendes Heilmittel ${ergAnzahl}× erbracht, verordnet ${ergMax}×.`,
          'ERGAENZEND_UEBER_MENGE');
      }
      zeilen.push({ ...basis, id: `${s.id}:erg`, code: rx.ergaenzend_position, anzahl: 1, art: 'ergaenzend' });
    }

    const hb = hausbesuchCode(s);
    if (hb) zeilen.push({ ...basis, id: `${s.id}:hb`, code: hb, anzahl: 1, art: 'hausbesuch' });
  }
  return zeilen;
}

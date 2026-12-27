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
//   • Hausbesuch Logopädie (Anlage 2 zum Vertrag § 125 SSSST): eine Pauschale 39901 für jeden Ort. Nie bei Gruppe und
//     Telemedizin. Der Ort ändert weder Preis noch Datei, fehlt er, wird nicht angehalten. Zwei Termine mit Hausbesuch am selben Tag halten an (nie still zweimal).

import { LOGO_POSITIONS } from './logo_positions.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { kuerzeAufDeckel, mengenDeckel } from '../../lib/mengendeckel.js';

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

/** Logopädie: eine Pauschale für jeden Ort (Anlage 2 zum Vertrag § 125 SSSST, Position 39901). */
export const HAUSBESUCH_POSITION_LOGO = Object.freeze({
  haeuslich: 'X9901',
  soziale_einrichtung: 'X9901',
  tagespflege_kurzzeit_betreut: 'X9901',
});

/**
 * Hausbesuch-Regeln je Fachbereich. `ortPflicht`: ohne Ort anhalten statt „häuslich“ anzunehmen.
 * `jeTag`: 'einmal' = zweiter Termin am Tag ohne Pauschale, 'anhalten' = Praxis muss entscheiden.
 * `ohnePauschale`: Leistungen, bei denen nie eine Pauschale entsteht.
 * `nurAbrechenbare`: Termine, die die Kasse nicht bezahlt, zählen für „einer je Tag“ nicht.
 * @type {Record<string, { positionen: Record<string, string>, ortPflicht?: boolean, jeTag?: 'einmal' | 'anhalten', ohnePauschale?: Set<string>, nurAbrechenbare?: boolean }>}
 */
const HAUSBESUCH_REGEL = {
  physio: { positionen: HAUSBESUCH_POSITION },
  ergo: { positionen: HAUSBESUCH_POSITION_ERGO, ortPflicht: true, jeTag: 'einmal' },
  logo: {
    positionen: HAUSBESUCH_POSITION_LOGO, jeTag: 'anhalten', nurAbrechenbare: true,
    ohnePauschale: new Set(LOGO_POSITIONS.filter((p) => ('gruppe' in p && p.gruppe) || ('telemed' in p && p.telemed)).flatMap((p) => [p.x, p.hpnr])),
  },
};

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
 *   bookings?: { hausbesuch?: boolean | null } | null,
 *   ohneTermin?: boolean,
 * }} PhysioSessionInput
 */

/**
 * @typedef {{
 *   id?: string,
 *   heilmittel_position?: string | null,
 *   ergaenzend_position?: string | null,
 *   ergaenzend_einheiten?: number | string | null,
 *   vorrangig_einheiten?: number | string | null,
 *   anzahl_einheiten?: number | string | null,
 *   doppelbehandlung?: boolean | null,
 *   hausbesuch?: boolean | null,
 *   hausbesuch_ort?: string | null,
 *   heilmittel_items?: HeilmittelItemInput[] | null,
 * }} PhysioRxInput
 */

/**
 * @param {PhysioRxInput} rx prescriptions-Zeile
 * @param {PhysioSessionInput[]} sessions erbrachte Sitzungen, chronologisch
 * @param {string} [bereich]  Fachbereich der Verordnung (codes/fachbereich.js)
 * @returns {Array<{ id:string, sessionId:string, done_at:string|null, code:string,
 *                   anzahl:number, art:'vorrangig'|'ergaenzend'|'hausbesuch', session:PhysioSessionInput }>}
 */
export function physioLeistungszeilen(rx, sessions, bereich = 'physio') {
  return teileLeistungen(rx, sessions, bereich).zeilen;
}

/**
 * Leistungszeilen und daneben das Erbrachte, das die Kasse nicht bezahlt (Logopädie: über der zulässigen Menge oder
 * nach Ablauf der Verordnung). Warum: Es darf weder in Datei und Zuzahlung landen noch still verschwinden.
 * Zuerst benutzt: GET /zuzahlung/soll/:id (Anzeige „nicht mit der Kasse abrechenbar“) und der §302-Mapper.
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions @param {string} [bereich]
 * @returns {{ zeilen: ReturnType<typeof verordneteLeistungszeilen>, nicht: import('../../lib/mengendeckel.js').NichtAbrechenbar[] }}
 */
export function teileLeistungen(rx, sessions, bereich = 'physio') {
  const deckel = mengenDeckel(rx, bereich);
  const nurIds = HAUSBESUCH_REGEL[bereich]?.nurAbrechenbare ? abrechenbareSitzungsIds(rx, sessions, bereich) : null;
  const zeilen = verordneteLeistungszeilen(rx, sessions, bereich, nurIds);
  return deckel ? kuerzeAufDeckel(zeilen, deckel, (t) => berlinHeute(new Date(t))) : { zeilen, nicht: [] };
}

/**
 * Sitzungen, von denen die Kasse etwas bezahlt. Ohne Hausbesuche gerechnet: Ein Termin über der Menge oder nach Ablauf
 * darf keinen Hausbesuch-Halt auslösen (E67.4). Zuerst benutzt: teileLeistungen() und hausbesuchKonflikteErgo().
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions chronologisch @param {string} bereich
 * @returns {Set<string> | null}  null: kein Mengendeckel, alle zählen
 */
export function abrechenbareSitzungsIds(rx, sessions, bereich) {
  const deckel = mengenDeckel(rx, bereich);
  if (!deckel) return null;
  const zeilen = verordneteLeistungszeilen({ ...rx, hausbesuch: false }, sessions, bereich);
  return new Set(kuerzeAufDeckel(zeilen, deckel, (t) => berlinHeute(new Date(t))).zeilen.map((z) => z.sessionId));
}

/**
 * Zeitstempel der Sitzungen, die in der Kassendatei stehen. Ohne Mengendeckel sind das alle, gerechnet wird dann nichts.
 * Zuerst benutzt: § 302-Mapper und `betraegeDerKassendatei`, beide für die Zuzahlung je Leistungstag.
 * @param {PhysioRxInput} rx @param {PhysioSessionInput[]} sessions @param {string} bereich
 * @returns {(string | null | undefined)[]}
 */
export function abrechenbareTage(rx, sessions, bereich) {
  if (!mengenDeckel(rx, bereich)) return sessions.map((s) => s.done_at);
  const inDatei = new Set(teileLeistungen(rx, sessions, bereich).zeilen.map((z) => z.sessionId));
  return sessions.filter((s) => inDatei.has(String(s.id))).map((s) => s.done_at);
}

/**
 * @param {PhysioRxInput} rx prescriptions-Zeile
 * @param {PhysioSessionInput[]} sessions erbrachte Sitzungen, chronologisch
 * @param {string} [bereich]  Fachbereich der Verordnung (codes/fachbereich.js)
 * @param {Set<string> | null} [nurIds]  nur diese Sitzungen können eine Hausbesuchspauschale tragen
 * @returns {Array<{ id:string, sessionId:string, done_at:string|null, code:string,
 *                   anzahl:number, art:'vorrangig'|'ergaenzend'|'hausbesuch', session:PhysioSessionInput }>}
 */
function verordneteLeistungszeilen(rx, sessions, bereich = 'physio', nurIds = null) {
  /** @type {Array<{ id:string, sessionId:string, done_at:string|null, code:string, anzahl:number, art:'vorrangig'|'ergaenzend'|'hausbesuch', session:PhysioSessionInput }>} */
  const zeilen = [];
  const ortKey = rx?.hausbesuch_ort;
  const hbRegel = HAUSBESUCH_REGEL[bereich] || HAUSBESUCH_REGEL.physio;
  const hbOrt = (ortKey && Object.hasOwn(hbRegel.positionen, ortKey) && hbRegel.positionen[ortKey]) || (hbRegel.ortPflicht ? null : hbRegel.positionen.haeuslich);
  let ergAnzahl = 0;

  /** @type {Set<string>} */
  const hausbesuchTage = new Set();
  /**
   * Code der Hausbesuch-Pauschale für diese Sitzung oder null, wenn keine Zeile entsteht.
   * Hausbesuch ohne „ja" auf der Verordnung ist nicht abrechenbar.
   * @param {PhysioSessionInput & { geplant?: boolean }} s
   * @param {string} leistung  Position der vorrangigen Leistung dieser Sitzung
   */
  const hausbesuchCode = (s, leistung) => {
    if (!rx?.hausbesuch || !s.bookings?.hausbesuch || hbRegel.ohnePauschale?.has(leistung)) return null;
    if (nurIds && !nurIds.has(String(s.id))) return null;
    if (!hbOrt) {
      throw fehler('Ort des Hausbesuchs fehlt. Bitte in der Verordnung beim Hausbesuch „Wohnung“ oder „Heim / soziale Einrichtung“ wählen und speichern.',
        'HAUSBESUCH_ORT_FEHLT');
    }
    // Ergo und Logo: einmal je Tag. Verordnete Einheiten ohne Termin tragen alle dasselbe Ersatzdatum und zählen einzeln.
    if (hbRegel.jeTag && s.done_at && !s.ohneTermin) {
      const tag = berlinHeute(new Date(s.done_at));
      if (hausbesuchTage.has(tag)) {
        if (hbRegel.jeTag === 'anhalten' && !s.geplant) {
          throw fehler(`Am ${tag.split('-').reverse().join('.')} sind zwei Termine als Hausbesuch eingetragen. War es eine Anfahrt, `
            + 'bitte bei einem der beiden Termine das Kreuz „Hausbesuch“ entfernen. Waren es zwei, bitte vorher mit der Krankenkasse klären.', 'HAUSBESUCH_DOPPELT_AM_TAG');
        }
        return null;
      }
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

      const anzahlVorrangig = item.doppelbehandlung ? 2 : 1;
      const anzahl = Math.max(1, Math.min(anzahlVorrangig, rest));
      verbrauchtJeItem[idx] += anzahl;

      const code = item.code || item.position;
      if (typeof code !== 'string' || !code.trim()) {
        throw fehler(`Verordnung ${String(rx?.id || '').slice(0, 8)}: ausgewähltes Heilmittel ${idx} hat keine Positionsnummer.`,
          'HEILMITTEL_POSITION_FEHLT');
      }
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

      const hb = hausbesuchCode(s, code);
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
    const anzahl = Math.max(1, Math.min(anzahlVorrangig, verordnet - verbraucht));
    verbraucht += anzahl;
    zeilen.push({ ...basis, id: s.id, code: vorrangig, anzahl, art: 'vorrangig' });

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

    const hb = hausbesuchCode(s, vorrangig);
    if (hb) zeilen.push({ ...basis, id: `${s.id}:hb`, code: hb, anzahl: 1, art: 'hausbesuch' });
  }
  return zeilen;
}

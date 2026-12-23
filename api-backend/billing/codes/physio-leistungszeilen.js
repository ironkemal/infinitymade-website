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

export const HAUSBESUCH_POSITION = Object.freeze({
  haeuslich: 'X9950',
  soziale_einrichtung: 'X9951',
  tagespflege_kurzzeit_betreut: 'X9922',
});

/**
 * Hausbesuch-Positionen je Fachbereich. Ergo (X9952/X9953) und Logo (X9901) folgen mit den eigenen
 * Fachbereichs-Aufträgen; bis dahin hält die Physio-Position dort beim Preis mit 422 an, statt eine
 * falsche Zeile zu erzeugen.
 * @type {Record<string, Record<string, string>>}
 */
const HAUSBESUCH_JE_BEREICH = { physio: HAUSBESUCH_POSITION };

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
  /** @type {Array<{ id:string, sessionId:string, done_at:string|null, code:string, anzahl:number, art:'vorrangig'|'ergaenzend'|'hausbesuch', session:PhysioSessionInput }>} */
  const zeilen = [];
  const ortKey = rx?.hausbesuch_ort;
  const hbMap = HAUSBESUCH_JE_BEREICH[bereich] || HAUSBESUCH_POSITION;
  const hbOrt = (ortKey && Object.hasOwn(hbMap, ortKey) && hbMap[ortKey]) || hbMap.haeuslich;
  let ergAnzahl = 0;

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

      if (rx?.hausbesuch && s.bookings?.hausbesuch) {
        zeilen.push({ ...basis, id: `${s.id}:hb`, code: hbOrt, anzahl: 1, art: 'hausbesuch' });
      }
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

    // Hausbesuch ohne „ja" auf der Verordnung ist nicht abrechenbar — keine Zeile.
    if (rx?.hausbesuch && s.bookings?.hausbesuch) {
      zeilen.push({ ...basis, id: `${s.id}:hb`, code: hbOrt, anzahl: 1, art: 'hausbesuch' });
    }
  }
  return zeilen;
}

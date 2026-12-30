/**
 * Leistungszeilen einer Ergo-Blankoverordnung (Vertrag § 125a, Scheibe E9c).
 *
 * Warum: Dort gibt es keine verordneten Einheiten. Abgerechnet werden die Zeitintervalle, die am Termin erfasst sind
 * (prescription_sessions.leistungen); das Intervall für Vor- und Nachbereitung zählt bei der Leistung, bei der es steht
 * (Anlage 1, FAK § 125a). Der Preis bleibt ungekürzt, auch in der roten Phase: Den Abzug nimmt die Kasse vor.
 * Kassendatei, Zuzahlung und Soll nehmen dieselben Zeilen.
 * Zuerst benutzt: verordneteLeistungszeilen() in physio-leistungszeilen.js und berechneZuzahlungSoll().
 */
import { berlinHeute } from '../../lib/berlin-tag.js';
import { intervalleAmTag, istBeratung125a, istErgoBlankoVerordnung, istOhneZi125a, pruefeBlankoLeistungen, zaehleBeratungsTermine } from '../../lib/ergo-blanko-behandlung.js';
import { pruefeTherapieplan } from '../../lib/blanko-plan-pruefung.js';
import { ersterBehandlungstagAus } from '../zuzahlung/calculator.js';
import { ERGO_125A_POSITIONS_2026 } from './ergo-125a.js';

/** Einsatzpauschalen § 125a. 59974 gilt auch für Tagespflege und betreutes Wohnen (Anlage 2). @type {Record<string, string>} */
const HAUSBESUCH_125A = { haeuslich: 'X9973', soziale_einrichtung: 'X9974', tagespflege_kurzzeit_betreut: 'X9974' };

const halt = (/** @type {string} */ message, /** @type {string} */ code) => Object.assign(new Error(message), { status: 422, code });
const de = (/** @type {string} */ tag) => tag.split('-').reverse().join('.');

/** Mehraufwand der Beratung im Umfeld (Anlage 2): nur mit 54147, 54149 oder 54152 und nie bei verordnetem Hausbesuch. */
const MEHRAUFWAND_125A = 'X9972';

/** Behandlungsform nach der Zahl der Anwesenden: 1 Einzel, 2 parallel, 3 bis 6 Gruppe. @param {number} n */
const formFuer = (n) => (n >= 3 && n <= 6 ? 'Gruppentherapie' : n === 2 ? 'Parallelbehandlung' : n === 1 ? 'Einzeltherapie' : null);
const FORMEN = new Set(['Einzeltherapie', 'Parallelbehandlung', 'Gruppentherapie']);
/** @type {Map<string, string>} */
const FORM_JE_CODE = new Map(ERGO_125A_POSITIONS_2026.filter((p) => FORMEN.has(p.kat)).flatMap((p) => [[p.hpnr, p.kat], [p.x, p.kat]]));

/**
 * Steht die Zahl der Anwesenden fest, muss die Position dazu passen. Ohne Angabe gibt es nichts zu vergleichen.
 * @param {any} s @param {string} code @param {string | null} tag
 */
function haltBeiFalscherForm(s, code, tag) {
  const form = FORM_JE_CODE.get(code);
  if (s.gruppe_teilnehmer == null || !form || form === formFuer(Number(s.gruppe_teilnehmer))) return;
  throw halt(`${tag ? `Termin am ${de(tag)}` : 'Ein Termin'}: Position ${code} ist eine ${form}, anwesend waren aber ${s.gruppe_teilnehmer}. Bitte den Abschluss des Termins zurücknehmen und die passende Position eintragen.`, 'ERGO_BLANKO_FORM_PASST_NICHT');
}

/** Pauschale je Termin oder null: nur wenn der Hausbesuch verordnet ist. @param {any} rx */
function hausbesuchPosition(rx) {
  if (!rx?.hausbesuch) return null;
  const code = Object.hasOwn(HAUSBESUCH_125A, String(rx.hausbesuch_ort)) ? HAUSBESUCH_125A[rx.hausbesuch_ort] : null;
  if (!code) throw halt('Ort des Hausbesuchs fehlt. Bitte in der Verordnung beim Hausbesuch „Wohnung“ oder „Heim / soziale Einrichtung“ wählen und speichern.', 'HAUSBESUCH_ORT_FEHLT');
  return code;
}

/**
 * Erbrachte Leistungen als Zeilen. Gleiche Position am selben Tag wird eine Zeile mit Anzahl (Anlage 1 TP5, EHE je Tag und Position).
 * Fehlt an einem erledigten Termin die Zeit, hält alles an: nie ein Intervall annehmen, nie 0 Euro.
 * @param {any} rx @param {any[]} sessions  erbrachte, chronologisch
 * @returns {Array<{ id: string, sessionId: string, done_at: string | null, code: string, anzahl: number, art: 'vorrangig' | 'ergaenzend' | 'hausbesuch', session: any }>}
 */
export function blankoLeistungszeilen(rx, sessions) {
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  /** @type {Map<string, any>} */
  const zeilen = new Map();
  /** @type {any[]} */ const davor = [];
  for (const s of sessions || []) {
    const tag = s.done_at && !Number.isNaN(Date.parse(s.done_at)) ? berlinHeute(new Date(s.done_at)) : null;
    const pruefung = pruefeBlankoLeistungen(s.leistungen, {
      heilmittelItems: items, diagnosegruppe: rx?.diagnosegruppe,
      bisherigeBeratungsTermine: zaehleBeratungsTermine(davor, items), intervalleAmSelbenTag: tag ? intervalleAmTag(davor, tag) : 0,
    });
    davor.push({ ...s, status: 'done' });
    if (!pruefung.ok) {
      const wann = tag ? `Termin am ${de(tag)}` : 'Ein Termin';
      throw halt(Array.isArray(s.leistungen) && s.leistungen.length
        ? `${wann}: ${pruefung.error} Bitte den Abschluss des Termins zurücknehmen und die Leistungen neu eintragen.`
        : `${wann}: Leistungen und Minuten fehlen. Bitte den Abschluss des Termins zurücknehmen und die Leistungen eintragen.`, 'ERGO_BLANKO_LEISTUNGEN_FEHLEN');
    }
    const dazu = (/** @type {string} */ code, /** @type {number} */ anzahl, /** @type {'vorrangig' | 'ergaenzend' | 'hausbesuch'} */ art, /** @type {string} */ id) => {
      const schluessel = `${tag ?? s.id}|${code}`;
      const da = zeilen.get(schluessel);
      if (!da) zeilen.set(schluessel, { id, sessionId: s.id, done_at: s.done_at || null, code, anzahl, art, session: s });
      else if (art !== 'hausbesuch') da.anzahl += anzahl;   // Hausbesuch einmal je Tag
    };
    for (const l of pruefung.leistungen) {
      const code = String(items[l.heilmittel_index].code), ohneZeit = istOhneZi125a(code);
      haltBeiFalscherForm(s, code, tag);
      const anzahl = ohneZeit ? 1 : l.intervalle + (l.vor_nachbereitung ? 1 : 0);
      if (anzahl > 0) dazu(code, anzahl, ohneZeit ? 'ergaenzend' : 'vorrangig', `${s.id}:${l.heilmittel_index}`);
    }
    if (s.bookings?.hausbesuch) {
      const beratung = pruefung.leistungen.some((l) => l.intervalle > 0 && istBeratung125a(items[l.heilmittel_index].code));
      const hb = hausbesuchPosition(rx) || (beratung ? MEHRAUFWAND_125A : null);
      if (hb) dazu(hb, 1, 'hausbesuch', `${s.id}:hb`);
    }
  }
  return [...zeilen.values()];
}

/**
 * Geplante Leistungen als Einzelzeilen für die voraussichtliche Zuzahlung. Nie für die Kassendatei.
 * @param {any} rx @param {string} tag  JJJJ-MM-TT, Preis- und Blattgebührentag
 * @returns {Array<{ id: string, done_at: string, code: string, art: 'vorrangig' | 'ergaenzend' | 'hausbesuch' | 'analyse', geplant: true }> | null}  null = kein gültiger Plan
 */
export function blankoPlanZeilen(rx, tag) {
  const p = pruefeTherapieplan(rx?.therapieplan, rx?.heilmittel_items);
  if (!p.ok) return null;
  /** @type {any[]} */
  const zeilen = [];
  const dazu = (/** @type {string} */ code, /** @type {number} */ anzahl, /** @type {string} */ art) => {
    for (let i = 0; i < anzahl; i++) zeilen.push({ id: `geplant:${zeilen.length + 1}`, done_at: tag, code, art, geplant: true });
  };
  // Vor- und Nachbereitung ist ein Intervall der erbrachten Leistung (Anlage 1): hier bei der ersten Leistung mit Zeit.
  const mitZeit = p.plan.zeilen.find((z) => z.intervalle_je_termin > 0);
  for (const z of p.plan.zeilen) {
    const code = String(rx.heilmittel_items[z.heilmittel_index].code), ohneZeit = z.intervalle_je_termin === 0;
    dazu(code, z.termine * (ohneZeit ? 1 : z.intervalle_je_termin) + (z === mitZeit ? p.plan.termine : 0), ohneZeit ? 'ergaenzend' : 'vorrangig');
  }
  if (p.plan.analyse) dazu('X4003', 1, 'analyse');
  const hb = hausbesuchPosition(rx);
  if (hb) dazu(hb, p.plan.termine, 'hausbesuch');
  return zeilen;
}

/**
 * Tag, nach dem sich der Blattbetrag des Therapieplans richtet: erster erbrachter, sonst erster geplanter Termin, sonst heute.
 * Beginnt die Behandlung erst im neuen Jahr, gilt schon beim Druck im alten Jahr der neue Betrag.
 * @param {any} rx @param {string} heute JJJJ-MM-TT @returns {string}
 */
export function blankoErsterTag(rx, heute) {
  const alle = rx?.prescription_sessions || [];
  return ersterBehandlungstagAus(alle.filter((/** @type {any} */ s) => s.status === 'done').map((/** @type {any} */ s) => s.done_at))
    || ersterBehandlungstagAus(alle.filter((/** @type {any} */ s) => s.status === 'planned' && !['cancelled', 'no_show'].includes(s.bookings?.status))
      .map((/** @type {any} */ s) => s.bookings?.start_time)) || heute;
}

/** Abgerechnet wird erst die beendete Verordnung (Vertrag § 125a, § 9 Abs. 2). @param {any} rx */
export const istBlankoBeendet = (rx) => ['completed', 'billed'].includes(String(rx?.status));

/** Hält die Kassendatei an, solange die Behandlung läuft. @param {any} rx */
export function haltBeiLaufenderBlanko(rx) {
  if (istErgoBlankoVerordnung(rx) && !istBlankoBeendet(rx)) {
    throw halt('Eine Blankoverordnung wird erst nach dem Ende der Behandlung abgerechnet. Bitte in der Verordnung „Behandlung beenden“ wählen, wenn kein Termin mehr folgt.', 'ERGO_BLANKO_NICHT_BEENDET');
  }
}

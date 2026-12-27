/**
 * Logopädie vor der Abrechnung: Angaben, die nach der Einreichung nicht mehr zu heilen sind (Vertrag nach § 125,
 * Anlage 3a Ziffer 4), und der Behandlungsbeginn. Je Angabe steht der Weg dabei, den es dafür gibt.
 *
 * Was hier fehlt, prüft ein anderer Ort: Versichertennummer, Name und Therapiebericht `preflight.js`,
 * Entlassmanagement `entlass-pruefung.js`, Menge und Ablauf nach 7 oder 9 Monaten `lib/mengendeckel.js` (kürzt,
 * hält nicht an). Heilbare Angaben (Frequenz, Leitsymptomatik, Heilmittel) stehen nicht hier.
 */
import { sektorDerGruppe } from '../../ai/validators/catalog.js';
import { LOGO_POSITIONS } from '../codes/logo_positions.js';
import { LOGO_TEXT, logoPosition, logoZeit, mehrereAmTag, pruefeLogoZeilen } from '../../ai/validators/logoZeilenRegeln.js';
import { berlinHeute } from '../../lib/berlin-tag.js';

const DAY = 86400000;
const tagMonatJahr = (/** @type {string} */ iso) => iso.split('-').reverse().join('.');

/**
 * Letzter Tag für den Beginn: 28 Kalendertage, dringlich 14 (HeilM-RL § 15). Im Entlassmanagement gilt eine eigene
 * Frist, dann null.
 * @param {Record<string, any>} rx
 */
function spaetesterBeginn(rx) {
  if (rx.entlassmanagement === true || !rx.ausstellungsdatum) return null;
  return new Date(Date.parse(`${String(rx.ausstellungsdatum).slice(0, 10)}T00:00:00Z`) + (rx.is_dringend ? 14 : 28) * DAY).toISOString().slice(0, 10);
}

/** @typedef {{ code: string, field: string, message: string }} Halt */

/** Positionen, die nie ein verordnetes Heilmittel sind: Sie entstehen je Anlass, nicht je Behandlung. */
const KEIN_HEILMITTEL = new Map(LOGO_POSITIONS.filter((p) => ['Diagnostik', 'Bericht', 'Hausbesuch'].includes(p.kat) && p.hpnr !== '33303')
  .flatMap((p) => [[p.x, p.label], [p.hpnr, p.label]]));

/** @param {Halt[]} errors */
function halte(errors) {
  if (!errors.length) return;
  throw Object.assign(new Error(errors.map((e) => e.message).join(' ')), {
    status: 422, code: errors[0].code, validation: { ok: false, errors, warnings: [] },
  });
}

/**
 * Heilmittelzeilen, die so nicht in die Kassendatei dürfen: Entwurf, ergänzendes Heilmittel, Gruppe ohne Zeit, Gruppe bei
 * einer reinen Einzeldiagnose, vierte Zeile, Zeile ohne Menge oder Position, erbrachte Sitzung ohne bekannte Zeile. Warum
 * eigene Funktion: Sie läuft, bevor eine Position aufgelöst wird, und sieht auch Zeilen ohne erbrachte Sitzung. Zuerst
 * benutzt: mapPrescriptionToDtaShape(), also Anlegen, Vorprüfung und Korrektur.
 * @param {Record<string, any>} rx
 */
export function haltBeiLogoZeilen(rx) {
  if (rx.status === 'parsed') {
    throw Object.assign(new Error('Entwürfe können nicht abgerechnet werden. Bitte Verordnung ergänzen, erneut prüfen und speichern.'), { status: 409, code: 'VERORDNUNG_ENTWURF' });
  }
  const { warnungen, hinweise } = pruefeLogoZeilen({
    diagnosegruppe: rx.diagnosegruppe, heilmittel: rx.heilmittel, heilmittelPosition: rx.heilmittel_position,
    heilmittelItems: rx.heilmittel_items, anzahl: rx.anzahl_einheiten, doppelbehandlung: rx.doppelbehandlung,
    ergaenzendesHeilmittel: rx.ergaenzendes_heilmittel, ergaenzendPosition: rx.ergaenzend_position, ergaenzendEinheiten: rx.ergaenzend_einheiten,
  });
  // Eine Gruppe ohne Gruppengröße ist richtig verordnet, hat aber noch keine Position.
  halte([...warnungen, ...hinweise.filter((h) => h.code === 'HM_GRUPPENGROESSE')].map((w) => ({ code: w.code, field: w.field, message: w.msg })));
  /** @type {any[]} */
  const items = (Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : []).filter((/** @type {any} */ it) => it && typeof it === 'object');
  const jeZeile = items.some((it) => it.einheiten != null);
  if (!(jeZeile ? items.every((it) => Number(it.einheiten) > 0) : Number(rx.vorrangig_einheiten) > 0 || Number(rx.anzahl_einheiten) > 0)) {
    halte([{ code: 'HM_MENGE_FEHLT', field: 'anzahl', message: LOGO_TEXT.mengeFehlt }]);
  }
  if (jeZeile && !items.every((it) => logoPosition(it.code || it.position))) {
    halte([{ code: 'HEILMITTEL_POSITION_FEHLT', field: 'heilmittel', message: 'Bei einem Heilmittel fehlt die Positionsnummer. Bitte in der Verordnung die Leistung aus der Liste wählen.' }]);
  }
  // Sonst stünde z. B. die Diagnostik mit vollem Preis an jedem Termin in der Kassendatei (gkv-302, 27.12.2026).
  const fremd = (jeZeile ? items.map((it) => it.code || it.position) : [rx.heilmittel_position])
    .map((c) => KEIN_HEILMITTEL.get(String(c ?? '').trim().toUpperCase())).find(Boolean);
  if (fremd) {
    halte([{ code: 'LOGO_KEIN_HEILMITTEL', field: 'heilmittel', message: `„${fremd}“ steht in der Verordnung als Heilmittel und würde bei jeder Behandlung abgerechnet. `
      + 'Bitte dort die verordnete Einzel- oder Gruppentherapie wählen.' }]);
  }
  // Bei mehreren Zeilen wird eine Sitzung ohne Zeile nicht der ersten zugerechnet.
  const offen = items.length > 1 && (rx.prescription_sessions || []).find((/** @type {any} */ s) => s.status === 'done' && s.heilmittel_index == null);
  if (offen) {
    const am = offen.done_at && !Number.isNaN(Date.parse(offen.done_at)) ? ` am ${tagMonatJahr(berlinHeute(new Date(offen.done_at)))}` : '';
    halte([{ code: 'LOGO_ZEILE_UNBEKANNT', field: 'prescription_sessions', message: `Bei der Behandlung${am} ist nicht festgehalten, welches Heilmittel erbracht wurde. Bitte nicht abrechnen und den Support informieren.` }]);
  }
}

/**
 * Zuerst benutzt: mapPrescriptionToDtaShape() in api/abrechnung.routes.js, also vor jeder Kassendatei.
 * @param {{ rx: Record<string, any>, lead?: { geburtsdatum?: string | null } | null,
 *   sitzungen: { done_at?: string | null, heilmittel_index?: number | null }[] }} angaben  sitzungen: nur erbrachte
 */
export function haltBeiLogo({ rx, lead, sitzungen }) {
  /** @type {Halt[]} */
  const errors = [];
  const melde = (/** @type {string} */ code, /** @type {string} */ field, /** @type {string} */ message) => errors.push({ code, field, message });
  const nachEinreichung = 'Nach der Einreichung geht das nicht mehr.';

  if (!lead?.geburtsdatum) {
    melde('LOGO_GEBURTSDATUM_FEHLT', 'patient_geburtsdatum', 'Geburtsdatum fehlt in der Patientenakte. Bitte von der Versichertenkarte übernehmen. '
      + 'Ist es auf der Verordnung falsch: Auf dem Vordruck berichtigt es die Arztpraxis mit Unterschrift und Datum, ein Ausdruck aus der Arztsoftware braucht eine neue Verordnung. ' + nachEinreichung);
  }
  const dg = String(rx.diagnosegruppe || '').trim().toUpperCase();
  // Zahnärztliche Gruppen (SPZ, SCZ, OFZ) stehen nicht im Katalog der HeilM-RL, gehören aber zur Logopädie.
  if (!dg || (sektorDerGruppe(dg) !== 'logopaedie' && !['SPZ', 'SCZ', 'OFZ'].includes(dg))) {
    melde('LOGO_DIAGNOSEGRUPPE', 'diagnosegruppe', `${dg ? `Die Diagnosegruppe ${dg} gibt es in der Logopädie nicht.` : 'Die Diagnosegruppe fehlt.'} `
      + `Falsch übernommen: in der Verordnung berichtigen. Steht es so auf der Verordnung: von der Arztpraxis mit Unterschrift und Datum ändern lassen. ${nachEinreichung}`);
  }
  // Nicht geladen (undefined) heißt nicht „fehlt“: dann entscheidet V:01015 im Preflight.
  if (rx.diagnose_freitext !== undefined && ![rx.icd10, rx.icd10_2, rx.diagnose_freitext].some((w) => String(w || '').trim())) {
    melde('LOGO_DIAGNOSE_FEHLT', 'icd10', `Diagnose fehlt, weder ICD-10-Code noch Text. Bitte von der Arztpraxis mit Unterschrift und Datum ergänzen lassen. ${nachEinreichung}`);
  }
  if (rx.unterschrift_vorhanden === false) {
    melde('LOGO_ARZTUNTERSCHRIFT_FEHLT', 'unterschrift_vorhanden', `Stempel oder Unterschrift der Arztpraxis fehlt. Bitte dort nachholen lassen. ${nachEinreichung}`);
  }
  const erbracht = sitzungen.filter((s) => !!s.done_at && !Number.isNaN(Date.parse(s.done_at)))
    .map((s) => ({ tag: berlinHeute(new Date(String(s.done_at))), zeile: Number(s.heilmittel_index ?? 0) }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
  const erster = erbracht[0]?.tag;
  const frist = spaetesterBeginn(rx);
  if (erster && frist && erster > frist) {
    melde('LOGO_BEGINN_FRIST', 'behandlungsbeginn', `Die erste Behandlung (${tagMonatJahr(erster)}) liegt nach der Frist (${tagMonatJahr(frist)}). `
      + 'Falsches Datum oder falsches „dringlich“ berichtigen, sonst braucht es eine neue Verordnung.');
  }
  const items = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : [];
  const doppelt = erbracht.find((s, i) => erbracht.some((v, j) => j < i && v.tag === s.tag && v.zeile === s.zeile)
    && !mehrereAmTag({ diagnosegruppe: dg, doppelbehandlung: items[s.zeile]?.einheiten != null ? items[s.zeile].doppelbehandlung : rx.doppelbehandlung }));
  if (doppelt) {
    melde('LOGO_ZWEI_AM_TAG', 'prescription_sessions', `Am ${tagMonatJahr(doppelt.tag)} sind zwei Einheiten desselben Heilmittels erbracht. `
      + 'Zwei Einheiten am selben Tag gehen nur, wenn eine Doppelbehandlung verordnet ist. Bitte Termine und Verordnung prüfen.');
  }
  halte(errors);
}

/**
 * Was die Praxis vor der Abrechnung wissen muss, ohne dass die Datei anhält: Berichtskreuz, Gruppe als Hausbesuch,
 * Hausbesuchstermin ohne Kreuz. Zuerst benutzt: GET /zuzahlung/soll/:id, angezeigt in „Neue Abrechnung“.
 * @param {Record<string, any>} rx  mit `prescription_sessions` samt `bookings.hausbesuch`
 * @returns {string[]}
 */
export function logoHinweise(rx) {
  const texte = [];
  if (rx.bericht_angefordert) {
    texte.push('Therapiebericht angekreuzt, bitte gesondert klären: Den Bericht (33302) setzt Praxura noch nicht in die Kassendatei.');
  }
  const zuhause = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done' && s.bookings?.hausbesuch);
  if (!zuhause.length) return texte;
  if (!rx.hausbesuch) {
    texte.push('Termin als Hausbesuch eingetragen, aber „Hausbesuch“ ist auf der Verordnung nicht angekreuzt: keine Hausbesuchspauschale (39901). Dafür braucht es das Kreuz der Arztpraxis. In Kita oder Schule ist die Behandlung bis 18 oder bis zum Schulabschluss ohne Kreuz möglich, dann ohne Pauschale.');
    return texte;
  }
  const items = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.some((/** @type {any} */ it) => it?.einheiten != null) ? rx.heilmittel_items : null;
  const gruppe = zuhause.some((/** @type {any} */ s) => {
    const item = items?.[Number(s.heilmittel_index ?? 0)];
    return logoZeit(items ? item?.code || item?.position : rx.heilmittel_position)?.gruppe;
  });
  if (gruppe) texte.push('Gruppentherapie als Hausbesuch: Dafür setzt Praxura keine Hausbesuchspauschale (39901) an. Bitte prüfen.');
  return texte;
}

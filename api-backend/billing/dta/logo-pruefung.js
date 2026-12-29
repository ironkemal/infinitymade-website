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
import { LOGO_TEXT, diagnosetextZaehler, logoPosition, logoZeit, mehrereAmTag, pruefeLogoZeilen, zahnarztGruppe } from '../../ai/validators/logoZeilenRegeln.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { fachbereichDerVerordnung } from '../codes/fachbereich.js';
import { teileLeistungen } from '../codes/physio-leistungszeilen.js';
import { volljaehrigHinweis } from '../zuzahlung/tagesstatus.js';
import { hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';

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
 * Sonst stünde z. B. die Diagnostik mit vollem Preis an jedem Termin in der Kassendatei (gkv-302, 27.12.2026).
 * @param {Record<string, any>} rx
 */
function haltBeiFremdemHeilmittel(rx) {
  const items = (Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : []).filter((/** @type {any} */ it) => it && typeof it === 'object');
  const fremd = (items.some((/** @type {any} */ it) => it.einheiten != null) ? items.map((/** @type {any} */ it) => it.code || it.position) : [rx.heilmittel_position])
    .map((c) => KEIN_HEILMITTEL.get(String(c ?? '').trim().toUpperCase())).find(Boolean);
  if (fremd) {
    halte([{ code: 'LOGO_KEIN_HEILMITTEL', field: 'heilmittel', message: `„${fremd}“ steht in der Verordnung als Heilmittel und würde bei jeder Behandlung abgerechnet. `
      + 'Bitte dort die verordnete Einzel- oder Gruppentherapie wählen.' }]);
  }
}

/** @param {{ done_at?: string | null, heilmittel_index?: number | null }[]} sitzungen  erbrachte @returns chronologisch */
const behandlungsTage = (sitzungen) => sitzungen.filter((s) => !!s.done_at && !Number.isNaN(Date.parse(s.done_at)))
  .map((s) => ({ tag: berlinHeute(new Date(String(s.done_at))), zeile: Number(s.heilmittel_index ?? 0) }))
  .sort((a, b) => a.tag.localeCompare(b.tag));

/** Doppelbehandlung dieser Zeile, sonst der Verordnung. @param {Record<string, any>} rx @param {number} zeile */
const zeileDoppelt = (rx, zeile) => {
  const item = Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items[zeile] : null;
  return item?.einheiten != null ? item.doppelbehandlung : rx.doppelbehandlung;
};

/**
 * Zwei Termine derselben Zeile an einem Tag, ohne dass Gruppe oder Verordnung das erlauben.
 * @param {Record<string, any>} rx @param {{ tag: string, zeile: number }[]} erbracht
 * @returns {Halt | null}
 */
function zweiAmTag(rx, erbracht) {
  const dg = String(rx.diagnosegruppe || '').trim().toUpperCase();
  const doppelt = erbracht.find((s, i) => erbracht.some((v, j) => j < i && v.tag === s.tag && v.zeile === s.zeile)
    && !mehrereAmTag({ diagnosegruppe: dg, doppelbehandlung: zeileDoppelt(rx, s.zeile) }));
  return doppelt ? { code: 'LOGO_ZWEI_AM_TAG', field: 'prescription_sessions', message: `Am ${tagMonatJahr(doppelt.tag)} sind zwei Einheiten desselben Heilmittels erbracht. `
    + 'Zwei Einheiten am selben Tag gehen nur, wenn eine Doppelbehandlung verordnet ist. Bitte Termine und Verordnung prüfen.' } : null;
}

/** Ist für diese Sitzung eine Gruppe verordnet? Ihre Zeile zählt, ohne Zeilen mit Menge die Kopfposition.
 *  @param {Record<string, any>} rx @param {{ heilmittel_index?: number | null }} s */
const gruppeVerordnet = (rx, s) => {
  const items = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.some((/** @type {any} */ it) => it?.einheiten != null) ? rx.heilmittel_items : null;
  const item = items?.[Number(s.heilmittel_index ?? 0)];
  return !!logoZeit(items ? item?.code || item?.position : rx.heilmittel_position)?.gruppe;
};

/**
 * SG-vorab: Eine erbrachte Gruppe darf noch nicht in die Kasse, ob als Gruppentermin oder nur verordnet. Die Position
 * richtet sich nach der Zahl der Anwesenden (1 = Einzel, 2 = 33220/33223, 3 bis 5 = 33222/33224), und die hält Praxura nicht fest.
 * @param {Record<string, any>} rx
 * @param {any[]} sitzungen  erbrachte Sitzungen mit `bookings`
 * @returns {Halt | null}
 */
function gruppeOhneAbschluss(rx, sitzungen) {
  const s = sitzungen.find((x) => x.bookings?.is_group || x.bookings?.group_parent_id);
  // Nur Kassenverordnungen: Privat, Selbstzahler und BG rechnen nicht nach diesen Positionen ab.
  const verordnet = !s && hatGesetzlicheZuzahlung(rx) && sitzungen.find((x) => gruppeVerordnet(rx, x));
  if (!s && !verordnet) return null;
  const wann = (s || verordnet).done_at;
  const am = wann && !Number.isNaN(Date.parse(wann)) ? ` am ${tagMonatJahr(berlinHeute(new Date(wann)))}` : '';
  if (verordnet) {
    return { code: 'LOGO_GRUPPE_OHNE_TERMIN', field: 'prescription_sessions', message: `Für die Behandlung${am} ist Gruppentherapie verordnet, sie ist aber nicht als Gruppentermin eingetragen. `
      + 'Die Position richtet sich nach der Zahl der Anwesenden, und die kann Praxura noch nicht festhalten. Bitte die Zahl der Anwesenden in der Dokumentation notieren und diese Verordnung vorerst nicht über Praxura abrechnen.' };
  }
  return { code: 'LOGO_GRUPPE_OHNE_ABSCHLUSS', field: 'prescription_sessions', message: `Die Behandlung${am} war ein Gruppentermin. `
    + 'Praxura kann die Teilnehmerzahl noch nicht festhalten und damit die Gruppenposition nicht sicher bestimmen. Diese Verordnung bitte vorerst nicht über Praxura abrechnen.' };
}

/** Satz und Code für Datei und Betrag, wenn das Geburtsdatum fehlt oder kein Kalendertag ist. */
const GEBURTSDATUM_FEHLT = { code: 'LOGO_GEBURTSDATUM_FEHLT', field: 'patient_geburtsdatum', message: 'Geburtsdatum fehlt in der Patientenakte. Bitte von der Versichertenkarte übernehmen. '
  + 'Ist es auf der Verordnung falsch: Auf dem Vordruck berichtigt es die Arztpraxis mit Unterschrift und Datum, ein Ausdruck aus der Arztsoftware braucht eine neue Verordnung. '
  + 'Nach der Einreichung geht das nicht mehr.' };

/** @param {unknown} wert */
const istKalendertag = (wert) => {
  const tag = String(wert || '').slice(0, 10);
  const zeit = Date.parse(`${tag}T00:00:00Z`);
  return !Number.isNaN(zeit) && new Date(zeit).toISOString().startsWith(tag);
};

/**
 * Die Halte der Kassendatei, die auch den Betrag ändern (E67.2): Was so nicht abgerechnet wird, fordert Praxura auch
 * nicht vom Patienten. Nur Erbrachtes, geplante Termine halten nie an. Zuerst benutzt: Soll, Vorschau, Zuzahlungskorrektur.
 * @param {Record<string, any>} rx  mit `prescription_sessions`
 */
export function haltBeiLogoBetrag(rx) {
  haltBeiFremdemHeilmittel(rx);
  const erbracht = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.done_at || '').localeCompare(String(b.done_at || '')));
  // Ohne Geburtsdatum stünde still der Betrag für Erwachsene da, und viele Patienten sind Kinder.
  if (erbracht.length && !istKalendertag(rx.leads?.geburtsdatum)) halte([GEBURTSDATUM_FEHLT]);
  const gruppe = gruppeOhneAbschluss(rx, erbracht);
  if (gruppe) halte([gruppe]);
  const doppelt = zweiAmTag(rx, behandlungsTage(erbracht));
  if (doppelt) halte([doppelt]);
  fasseGleicheZusammen(teileLeistungen(/** @type {any} */ (rx), erbracht, 'logo').zeilen.map((z) => ({ positionsnummer: z.code, anzahl: z.anzahl,
    datumLeistung: z.done_at ? berlinHeute(new Date(z.done_at)) : null, einzelbetrag: 0, zuzahlungProPos: 0 })), rx.diagnosegruppe);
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
  haltBeiFremdemHeilmittel(rx);
  // Bei mehreren Zeilen wird eine Sitzung ohne Zeile nicht der ersten zugerechnet.
  const offen = items.length > 1 && (rx.prescription_sessions || []).find((/** @type {any} */ s) => s.status === 'done' && s.heilmittel_index == null);
  if (offen) {
    const am = offen.done_at && !Number.isNaN(Date.parse(offen.done_at)) ? ` am ${tagMonatJahr(berlinHeute(new Date(offen.done_at)))}` : '';
    halte([{ code: 'LOGO_ZEILE_UNBEKANNT', field: 'prescription_sessions', message: `Bei der Behandlung${am} ist nicht festgehalten, welches Heilmittel erbracht wurde. Bitte nicht abrechnen und den Support informieren.` }]);
  }
}

/**
 * Den Diagnosetext nur bei Logopädie-Verordnungen stehen lassen. Warum: Die Abfrage liest ihn für alle, Dateien und
 * Sperren von Physio und Ergo sollen aber bleiben, wie sie sind. Zuerst benutzt: Erstellen und Vorprüfung in
 * api/abrechnung.routes.js.
 * @template {Record<string, any>} T
 * @param {T[]} zeilen  werden verändert
 * @param {string} sektor  Fachbereich, wenn die Verordnung keinen nennt
 */
export function diagnosetextNurLogo(zeilen, sektor) {
  for (const rx of zeilen) if (fachbereichDerVerordnung(rx, sektor) !== 'logo') delete rx.diagnose_freitext;
  return zeilen;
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
    errors.push(GEBURTSDATUM_FEHLT);
  }
  const dg = String(rx.diagnosegruppe || '').trim().toUpperCase();
  // Zahnärztliche Gruppen (SPZ, SCZ, OFZ) stehen nicht im Katalog der HeilM-RL, gehören aber zur Logopädie.
  if (!dg || (sektorDerGruppe(dg) !== 'logopaedie' && !zahnarztGruppe(dg))) {
    melde('LOGO_DIAGNOSEGRUPPE', 'diagnosegruppe', `${dg ? `Die Diagnosegruppe ${dg} gibt es in der Logopädie nicht.` : 'Die Diagnosegruppe fehlt.'} `
      + `Falsch übernommen: in der Verordnung berichtigen. Steht es so auf der Verordnung: von der Arztpraxis mit Unterschrift und Datum ändern lassen. ${nachEinreichung}`);
  }
  // Nicht geladen (undefined) heißt nicht „fehlt“: dann entscheidet V:01015 im Preflight.
  if (rx.diagnose_freitext !== undefined && ![rx.icd10, rx.icd10_2, rx.diagnose_freitext].some((w) => String(w || '').trim())) {
    melde('LOGO_DIAGNOSE_FEHLT', 'icd10', `Diagnose fehlt, weder ICD-10-Code noch Text. Bitte von der Arztpraxis mit Unterschrift und Datum ergänzen lassen. ${nachEinreichung}`);
  }
  const zaehler = diagnosetextZaehler([rx.icd10, rx.icd10_2], rx.diagnose_freitext);
  if (zaehler?.zuLang) melde('LOGO_DIAGNOSETEXT_ZU_LANG', 'diagnose_freitext', zaehler.text);
  if (rx.unterschrift_vorhanden === false) {
    melde('LOGO_ARZTUNTERSCHRIFT_FEHLT', 'unterschrift_vorhanden', `Stempel oder Unterschrift der Arztpraxis fehlt. Bitte dort nachholen lassen. ${nachEinreichung}`);
  }
  const erbracht = behandlungsTage(sitzungen);
  const erster = erbracht[0]?.tag;
  const frist = spaetesterBeginn(rx);
  if (erster && frist && erster > frist) {
    melde('LOGO_BEGINN_FRIST', 'behandlungsbeginn', `Die erste Behandlung (${tagMonatJahr(erster)}) liegt nach der Frist (${tagMonatJahr(frist)}). `
      + 'Falsches Datum oder falsches „dringlich“ berichtigen, sonst braucht es eine neue Verordnung.');
  }
  const gruppe = gruppeOhneAbschluss(rx, sitzungen);
  if (gruppe) errors.push(gruppe);
  const doppelt = zweiAmTag(rx, erbracht);
  if (doppelt) errors.push(doppelt);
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
  // ST3 erlaubt mehrere Einheiten am Tag ohne Höchstzahl (E67.3).
  if (String(rx.diagnosegruppe || '').trim().toUpperCase() === 'ST3') {
    const jeTag = new Map();
    for (const s of behandlungsTage((rx.prescription_sessions || []).filter((/** @type {any} */ x) => x.status === 'done'))) {
      if (!zeileDoppelt(rx, s.zeile)) jeTag.set(s.tag, (jeTag.get(s.tag) || 0) + 1);
    }
    for (const [tag, n] of jeTag) {
      if (n >= 3) texte.push(`Am ${tagMonatJahr(tag)} sind ${n} Einheiten eingetragen. Bitte vergleichen Sie das mit der Therapiefrequenz auf der Verordnung.`);
    }
  }
  const zuhause = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done' && s.bookings?.hausbesuch);
  if (!zuhause.length) return texte;
  if (!rx.hausbesuch) {
    texte.push('Termin als Hausbesuch eingetragen, aber „Hausbesuch“ ist auf der Verordnung nicht angekreuzt: keine Hausbesuchspauschale (39901). Dafür braucht es das Kreuz der Arztpraxis. In Kita oder Schule ist die Behandlung bis 18 oder bis zum Schulabschluss ohne Kreuz möglich, dann ohne Pauschale.');
    return texte;
  }
  if (zuhause.some((/** @type {any} */ s) => gruppeVerordnet(rx, s))) texte.push('Gruppentherapie als Hausbesuch: Dafür setzt Praxura keine Hausbesuchspauschale (39901) an. Bitte prüfen.');
  return texte;
}

/**
 * Hinweise zur Zuzahlungsanfrage: alle für „Neue Abrechnung“, der Satz zum 18. Geburtstag zusätzlich einzeln für die
 * Geldzeile, weil dort kassiert wird. Zuerst benutzt: GET /zuzahlung/soll/:id.
 * @param {Record<string, any>} rx  wie logoHinweise, dazu `leads.geburtsdatum` und `befreiungen`
 * @returns {{ hinweise: string[], zuzahlungHinweis?: string }}
 */
export function logoSollHinweise(rx) {
  const alter = hatGesetzlicheZuzahlung(rx) ? volljaehrigHinweis(rx, rx.leads?.geburtsdatum,
    (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done').map((/** @type {any} */ s) => s.done_at), 'logo') : null;
  return { hinweise: [...logoHinweise(rx), ...(alter ? [alter] : [])], ...(alter ? { zuzahlungHinweis: alter } : {}) };
}

/**
 * Leistungen derselben Position am selben Tag zum selben Preis stehen in EINEM EHE mit Anzahl (TA1 § 5.5.3.3).
 * Kommt dabei eine Doppelbehandlung auf mehr als zwei Einheiten, wird angehalten: nie still vier.
 * Zuerst benutzt: mapPrescriptionToDtaShape() (nur Logopädie).
 * @template {{ positionsnummer: string, datumLeistung: string | null, anzahl: number, einzelbetrag: number, zuzahlungProPos: number, requiredCert?: unknown, hasCert?: boolean }} Z
 * @param {Z[]} zeilen
 * @param {string | null} [diagnosegruppe]  ST3 hat keine Höchstzahl je Tag, dort ohne den Satz dazu
 * @returns {Z[]}
 */
export function fasseGleicheZusammen(zeilen, diagnosegruppe = null) {
  /** @type {Map<string, Z & { doppelt: boolean }>} */
  const je = new Map();
  for (const z of zeilen) {
    const k = JSON.stringify([z.positionsnummer, z.datumLeistung, z.einzelbetrag, z.zuzahlungProPos, z.requiredCert, z.hasCert]);
    const da = je.get(k);
    if (!da) { je.set(k, { ...z, doppelt: z.anzahl > 1 }); continue; }
    da.anzahl += z.anzahl;
    da.doppelt ||= z.anzahl > 1;
    if (da.doppelt && da.anzahl > 2) {
      halte([{ code: 'LOGO_ZWEI_AM_TAG', field: 'prescription_sessions', message: `Am ${tagMonatJahr(String(z.datumLeistung))} sind ${da.anzahl} Einheiten desselben Heilmittels erbracht. `
        + (String(diagnosegruppe || '').trim().toUpperCase() === 'ST3' ? '' : 'Eine Doppelbehandlung ist ein Termin mit zwei Einheiten, mehr als zwei am Tag gibt es nicht. ')
        + 'Bitte Termine und Verordnung prüfen.' }]);
    }
  }
  return [...je.values()].map(({ doppelt, ...z }) => /** @type {Z} */ (/** @type {unknown} */ (z)));
}

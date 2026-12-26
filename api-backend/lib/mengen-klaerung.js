/**
 * Klärung „mehr verordnet als zulässig“ schließen: „Höchstens X abrechnen“, auf Wunsch mit dem Tag, an dem die
 * Arztpraxis informiert wurde. Nur für Fachbereiche mit `bereichsRegeln().mengeBestaetigen` (heute Logopädie).
 *
 * Die Bestätigung ändert nur den Status der Verordnung (Entwurf → bestätigt). Wie viel abgerechnet wird, rechnet
 * lib/mengendeckel.js jedes Mal neu: `prescription_validations` ist für angemeldete Clients beschreibbar, eine
 * gefälschte Zeile darf deshalb nie einen Betrag ändern.
 */
import { bereichsRegeln } from '../ai/validators/katalogRules.js';
import { befundArt } from '../ai/validators/befund-art.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { FACHBEREICHE, fachbereichKanon } from '../billing/codes/fachbereich.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn } from './behandlungsbeginn.js';
import { berlinHeute, istStichtag } from './berlin-tag.js';
import { itemsMitDeckel, mengenDeckel } from './mengendeckel.js';
import { entwurfStand, pruefungNachArt, standVeraltet } from './rezept-felder.js';

export const KLAERUNG_ENGINE = 'klaerung-bestaetigt';

/** Nur Befunde zur Menge. LHB_BVB_ALTER meldet in der Logopädie ebenfalls nur die Regel-Höchstmenge. */
const MENGEN_CODES = new Set(['OVER_HOECHSTMENGE', 'OVER_12_WEEKS_HEURISTIC', 'LHB_BVB_ALTER']);

/** @typedef {{ code: string, msg: string, art?: string, kreuz_fehlt?: boolean }} Befund */

/** @param {Befund} w  Fehlt zusätzlich das Kreuz, reicht die Bestätigung der Menge nicht. */
const istMengenklaerung = (w) => MENGEN_CODES.has(w.code) && !w.kreuz_fehlt && (w.art || befundArt(w)) !== 'hinweis';

/** @param {unknown} bereich */
function darfBestaetigen(bereich) {
  const kanon = fachbereichKanon(bereich);
  return !!kanon && bereichsRegeln(FACHBEREICHE[kanon].sektor).mengeBestaetigen;
}

const wert = (/** @type {unknown} */ v) => String(v ?? '').trim();

/**
 * Wofür die Bestätigung gilt. Ändert sich eine dieser Angaben, gilt sie nicht mehr.
 * @param {any} rx @param {unknown} bereich
 */
function bestaetigterStand(rx, bereich) {
  const deckel = mengenDeckel(rx, bereich);
  return deckel && {
    anzahl_einheiten: deckel.verordnet,
    frequenz: wert(rx.frequenz),
    icd10: wert(rx.icd10).toUpperCase(),
    icd10_2: wert(rx.icd10_2).toUpperCase(),
    diagnosegruppe: wert(rx.diagnosegruppe).toUpperCase(),
    zulaessig: deckel.max,
  };
}

/** @param {any} validation @returns {any}  bestätigte Mengenbefunde gelten als Hinweis */
const alsBestaetigt = (validation) => ({
  ...validation,
  warnings: (validation.warnings || []).map((/** @type {Befund} */ w) => (istMengenklaerung(w) ? { ...w, art: 'hinweis', bestaetigt: true } : w)),
});

/**
 * Gilt eine früher gespeicherte Bestätigung noch für den Stand, der jetzt gespeichert wird?
 * Warum: PATCH prüft jedes Mal neu und machte sonst bei jeder Kleinigkeit wieder einen Entwurf daraus.
 * Zuerst benutzt: PATCH /api/rezept/:id.
 * @template V
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ id: string, rx: any, bereich: unknown, validation: V }} p
 * @returns {Promise<V>}
 */
export async function mitGespeicherterBestaetigung(supabase, { id, rx, bereich, validation }) {
  if (!darfBestaetigen(bereich) || !(/** @type {any} */ (validation).warnings || []).some(istMengenklaerung)) return validation;
  const jetzt = bestaetigterStand(rx, bereich);
  if (!jetzt) return validation;
  const { data, error } = await supabase.from('prescription_validations').select('input_snapshot')
    .eq('prescription_id', id).eq('engine', KLAERUNG_ENGINE).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (error || !data?.input_snapshot) return validation;
  const gleich = Object.entries(jetzt).every(([k, v]) => data.input_snapshot[k] === v);
  return gleich ? alsBestaetigt(validation) : validation;
}

const KONFLIKT = { code: 'KONFLIKT_VERALTET', error: 'Diese Verordnung wurde zwischenzeitlich geändert. Bitte neu laden und erneut prüfen.' };

const RX_FELDER = 'id, owner_id, status, updated_at, therapie_bereich, rezeptart, abrechnung_status, belegnummer, icd10, icd10_2, diagnose_freitext, '
  + 'diagnosegruppe, leitsymptomatik, pat_leitsymptomatik, heilmittel, heilmittel_position, heilmittel_feld_text, heilmittel_items, '
  + 'ergaenzendes_heilmittel, ergaenzend_position, ergaenzend_einheiten, anzahl_einheiten, doppelbehandlung, frequenz, ausstellungsdatum, behandlungsbeginn, '
  + 'is_dringend, hausbesuch, is_blanko, is_lhb_bvb, entlassmanagement, entlassungsdatum, warnings, leads:patient_id (geburtsdatum)';

/**
 * Warum: Eine zu hohe Menge macht die Verordnung nicht ungültig, sie darf nur nicht ganz abgerechnet werden
 * (Anlage 3a f). Zuerst benutzt: POST /api/rezept/:id/menge-bestaetigen.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, userId: string, id: string, arztInformiertAm?: unknown, erwartetUpdatedAt?: unknown }} p
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function bestaetigeMenge(supabase, { tenantId, userId, id, arztInformiertAm = null, erwartetUpdatedAt = null }) {
  const { data: rx, error } = await supabase.from('prescriptions').select(RX_FELDER).eq('id', id).eq('owner_id', tenantId).maybeSingle();
  if (error) return { status: 500, body: { error: 'Die Verordnung konnte nicht gelesen werden.' } };
  if (!rx) return { status: 404, body: { error: 'Verordnung nicht gefunden.' } };
  if (standVeraltet(erwartetUpdatedAt, rx.updated_at)) return { status: 409, body: KONFLIKT };
  if (rx.belegnummer || ['abgerechnet', 'storniert', 'archiviert'].includes(statusAusAbrechnungStatus(rx.abrechnung_status))) {
    return { status: 409, body: { error: 'Diese Verordnung ist schon abgerechnet und kann nicht mehr geändert werden.' } };
  }
  if (!darfBestaetigen(rx.therapie_bereich)) {
    return { status: 422, body: { code: 'BESTAETIGUNG_NICHT_VORGESEHEN', error: 'Für diesen Fachbereich lässt sich die Menge nicht bestätigen.' } };
  }
  const tag = arztInformiertAm == null || arztInformiertAm === '' ? null : arztInformiertAm;
  if (tag !== null && (!istStichtag(tag) || tag > berlinHeute() || (rx.ausstellungsdatum && tag < rx.ausstellungsdatum))) {
    return { status: 422, body: { code: 'DATUM_UNGUELTIG', error: '„Arztpraxis informiert am“ muss zwischen Ausstellungsdatum und heute liegen.', field: 'arzt_informiert_am' } };
  }

  // Leere Leitsymptomatik wurde beim Speichern nur gemeldet, wenn die Eingabe das Feld kannte. Dabei bleibt es.
  const lsGemeldet = (rx.warnings || []).some((/** @type {Befund} */ w) => w.code === 'LS_FEHLT');
  const eingabe = rezeptEingabe({
    ...rx, rezept_typ: undefined, diagnose_text: rx.diagnose_freitext,
    leitsymptomatik: rx.leitsymptomatik ?? (lsGemeldet ? '' : undefined),
  }, { ausstellungsdatum: rx.ausstellungsdatum }, rx.leads?.geburtsdatum, rx);
  // Wie in PATCH /api/rezept/:id: Der erste Behandlungstag kommt aus den Sitzungen und wird nicht gespeichert. Ohne ihn
  // würde eine zu spät begonnene Verordnung hier bestätigt, die beim Speichern Entwurf bleibt.
  const beginn = await abgeleiteterBeginn(supabase, {
    id, bereich: rx.therapie_bereich, ausstellungsdatum: rx.ausstellungsdatum, behandlungsbeginn: rx.behandlungsbeginn,
  });
  const nurAbgeleitet = beginn.behandlungsbeginn !== rx.behandlungsbeginn ? beginn.behandlungsbeginn : null;
  const validation = pruefungNachArt(pruefeMitBeginn(validateRezept, eingabe, beginn, rx.therapie_bereich), { rezeptart: rx.rezeptart, anzahl: rx.anzahl_einheiten });
  const codes = validation.warnings.filter(istMengenklaerung).map((/** @type {Befund} */ w) => w.code);
  const stand = bestaetigterStand(rx, rx.therapie_bereich);
  if (!codes.length || !stand) {
    const kreuz = validation.warnings.find((/** @type {Befund} */ w) => MENGEN_CODES.has(w.code) && w.kreuz_fehlt);
    return { status: 409, body: { code: 'KEINE_MENGENKLAERUNG', error: kreuz?.msg || 'Zur Menge dieser Verordnung ist nichts zu bestätigen.' } };
  }

  const geprueft = alsBestaetigt(validation);
  const { entwurf, gruende } = entwurfStand({ proceedAnyway: false, validation: geprueft });
  const jetzt = new Date().toISOString();
  // Erst der Nachweis, dann der Status: Scheitert das Zweite, bleibt ein Entwurf mit Nachweis, nicht umgekehrt.
  const { error: nachweisErr } = await supabase.from('prescription_validations').insert({
    prescription_id: id,
    engine: KLAERUNG_ENGINE,
    input_snapshot: { ...stand, ...(tag ? { arzt_informiert_am: tag } : {}) },
    result: { codes, hoechstens: stand.zulaessig },
    ok: true,
    warnings_count: codes.length,
    blockers_count: 0,
    proceeded_anyway: false,
    validated_by: userId,
  });
  if (nachweisErr) return { status: 500, body: { error: 'Die Bestätigung konnte nicht gespeichert werden.' } };

  // Alte Entwürfe tragen den Deckel noch nicht, die Sitzungsplanung liest ihn aber aus den Zeilen.
  const aufteilung = (rx.heilmittel_items || []).map((/** @type {any} */ it) => it?.einheiten_zulaessig);
  const heilmittelItems = itemsMitDeckel(rx, rx.therapie_bereich, aufteilung);
  const status = !entwurf && rx.status === 'parsed' ? 'confirmed' : rx.status;
  const { data: upd, error: updErr } = await supabase.from('prescriptions').update({
    warnings: ohneAbgeleitetenBeginn(geprueft, nurAbgeleitet).warnings,
    heilmittel_items: heilmittelItems,
    updated_at: jetzt,
    ...(status !== rx.status ? { status, confirmed_by: userId, confirmed_at: jetzt } : {}),
  }).eq('id', id).eq('owner_id', tenantId).eq('updated_at', rx.updated_at).select('id');
  if (updErr) return { status: 500, body: { error: 'Die Verordnung konnte nicht aktualisiert werden.' } };
  if (!upd?.length) {
    return { status: 409, body: KONFLIKT };
  }
  return { status: 200, body: { success: true, prescription_id: id, status, hoechstens: stand.zulaessig, heilmittel_items: heilmittelItems, updated_at: jetzt, entwurf_gruende: gruende } };
}

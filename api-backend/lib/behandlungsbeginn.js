// Erster Behandlungstag für die Prüfung beim Speichern. `sitzung_abschliessen` setzt
// `behandlungsbeginn` nur bei Physio; bei Ergo und Logo wird der Tag beim Lesen abgeleitet und nie
// gespeichert (gkv-302, 25.12.2026). Physio leitet nur für die Prüfung ab, weil die Maske das Feld leer schickt. Zählt: Status `done` mit `done_at`, Kalendertag Berlin.
// Spiegel: module/behandlungsbeginn-pruefung.js (Parität in module/behandlungsbeginn-pruefung.test.js).

import { fachbereichKanon } from '../billing/codes/fachbereich.js';
import { kalendertag } from '../billing/zuzahlung/calculator.js';
import { ersterBehandlungstagDerVerordnung } from '../billing/zuzahlung/tagesstatus.js';
import { berlinHeute } from './berlin-tag.js';
import { letzterTerminDerVorherigen, mitFolgeregel, tagPlus } from './ergo-gueltigkeit.js';

/** Bereiche, in denen die Datenbank keinen Beginn speichert. @param {unknown} bereich */
export function istErgoOderLogo(bereich) {
  const kanon = fachbereichKanon(bereich);
  return kanon === 'ergo' || kanon === 'logo';
}

/** Podologie hat eine eigene Behandlungstabelle und leitet nicht ab. @param {unknown} bereich */
export function leitetBeginnAb(bereich) {
  return istErgoOderLogo(bereich) || fachbereichKanon(bereich) === 'physio';
}

/**
 * Prüfung mit abgeleitetem Beginn. Bei Physio kommen nur die Befunde daraus: `computed` wird gespeichert und bleibt
 * wie ohne Ableitung, den Physio-Beginn setzen die Datenbankfunktionen.
 * @param {(eingabe: any) => any} pruefe @param {any} eingabe
 * @param {{ behandlungsbeginn?: string | null }} beginn  aus abgeleiteterBeginn() @param {unknown} bereich
 */
export function pruefeMitBeginn(pruefe, eingabe, beginn, bereich) {
  const validation = pruefe({ ...eingabe, ...beginn });
  if (!beginn.behandlungsbeginn || beginn.behandlungsbeginn === eingabe.behandlungsbeginn || istErgoOderLogo(bereich)) return validation;
  return { ...validation, computed: pruefe(eingabe).computed };
}

/**
 * @param {any} rx  mit `therapie_bereich`, `ausstellungsdatum`, `behandlungsbeginn`
 * @param {Array<{ status?: string | null, done_at?: string | null }> | null | undefined} sitzungen
 * @param {string} [heute]  JJJJ-MM-TT
 * @returns {string}  '' = nicht begonnen
 */
export function behandlungsbeginnFuerPruefung(rx, sitzungen, heute = berlinHeute()) {
  const gespeichert = rx?.behandlungsbeginn || '';
  if (!leitetBeginnAb(rx?.therapie_bereich)) return gespeichert;
  const beginn = kalendertag(gespeichert);
  const ausstellung = kalendertag(rx.ausstellungsdatum);
  // Ein gespeicherter Tag vor der Ausstellung ist ein Fehler, den die Prüfung weiter melden soll.
  if (beginn && ausstellung && beginn < ausstellung) return gespeichert;
  const tage = (sitzungen || []).filter((s) => s?.status === 'done' && s.done_at).map((s) => s.done_at);
  return ersterBehandlungstagDerVerordnung(rx, tage, heute) || gespeichert;
}

/**
 * Beginn für den Regelmotor beim Ändern: gültiger Stand nach dem Speichern plus erbrachte Sitzungen.
 * Ohne Ableitung (Podologie) kommt `{}` zurück, die Eingabe bleibt dann unverändert.
 * Ergotherapie, Beginn nach der Frist: zusätzlich der letzte Termin der vorherigen Verordnung (Vertrag § 7 Abs. 5).
 * @param {any} supabase
 * @param {{ id: string, bereich: unknown, ausstellungsdatum?: string | null, behandlungsbeginn?: string | null,
 *   icd10?: string | null, icd10_2?: string | null, diagnosegruppe?: string | null,
 *   is_blanko?: boolean | null, rezeptart?: string | null }} rx  fehlt eine Angabe, gilt die gespeicherte
 * @returns {Promise<{ behandlungsbeginn?: string | null, folge_letzter_termin?: string }>}
 */
export async function abgeleiteterBeginn(supabase, rx) {
  if (!leitetBeginnAb(rx.bereich)) return {};
  const { data, error } = await supabase.from('prescription_sessions')
    .select('status, done_at').eq('prescription_id', rx.id).eq('status', 'done');
  // Ohne Sitzungen würde der Motor eine begonnene Verordnung falsch bewerten.
  if (error) throw new Error(`Behandlungstage konnten nicht geladen werden: ${error.message}`);
  const behandlungsbeginn = behandlungsbeginnFuerPruefung({ ...rx, therapie_bereich: rx.bereich }, data) || null;
  const vorher = await letzterTerminDavor(supabase, rx, behandlungsbeginn);
  return { behandlungsbeginn, ...(vorher ? { folge_letzter_termin: vorher } : {}) };
}

/**
 * Letzter Termin der vorherigen Ergo-Verordnung im selben Fall. Gelesen wird nur, wenn der Beginn nach der kürzesten Frist
 * liegt, sonst ändert er nichts. Für Blanko-, Privat- und BG-Verordnungen gilt der Ausweg nicht. Browser: module/verordnung-fristen-laden.js `ladeFolgeTermin`.
 * @param {any} supabase @param {any} rx @param {string | null} beginn
 * @returns {Promise<string | null>}
 */
async function letzterTerminDavor(supabase, rx, beginn) {
  const ausstellung = kalendertag(rx.ausstellungsdatum), start = kalendertag(beginn);
  if (fachbereichKanon(rx.bereich) !== 'ergo' || !ausstellung || !start || start <= tagPlus(ausstellung, 14)) return null;
  const eigene = await supabase.from('prescriptions').select('owner_id, patient_id, icd10, icd10_2, diagnosegruppe, is_blanko, rezeptart').eq('id', rx.id).maybeSingle();
  if (eigene.error) throw new Error(`Verordnung konnte nicht geladen werden: ${eigene.error.message}`);
  const { owner_id, patient_id } = eigene.data || {};
  if (!owner_id || !patient_id) return null;
  const eigen = { id: rx.id, ausstellungsdatum: ausstellung, icd10: rx.icd10 ?? eigene.data.icd10,
    icd10_2: rx.icd10_2 ?? eigene.data.icd10_2, diagnosegruppe: rx.diagnosegruppe ?? eigene.data.diagnosegruppe,
    is_blanko: rx.is_blanko ?? eigene.data.is_blanko, rezeptart: rx.rezeptart ?? eigene.data.rezeptart };
  if (!mitFolgeregel(eigen)) return null;
  const { data, error } = await supabase.from('prescriptions')
    .select('id, status, is_blanko, rezeptart, ausstellungsdatum, icd10, icd10_2, diagnosegruppe, prescription_sessions(status, done_at)')
    .eq('owner_id', owner_id).eq('patient_id', patient_id).eq('therapie_bereich', 'ergo');
  // Ohne die vorherige Verordnung würde eine gültige Folgeverordnung als verspätet gemeldet.
  if (error) throw new Error(`Vorherige Verordnungen konnten nicht geladen werden: ${error.message}`);
  const andere = (Array.isArray(data) ? data : []).map((/** @type {any} */ a) => ({ ...a, tage: (a.prescription_sessions || [])
    .filter((/** @type {any} */ s) => s?.status === 'done' && s.done_at).map((/** @type {any} */ s) => kalendertag(s.done_at)) }));
  return letzterTerminDerVorherigen(eigen, andere, start);
}

/**
 * Entfernt einen nur abgeleiteten Behandlungstag aus Meldungen vor dem Speichern in Verordnung und Prüfprotokoll.
 * @param {any} validation
 * @param {string | null | undefined} tag  JJJJ-MM-TT, nur wenn abgeleitet (nicht gespeichert)
 * @returns {any}
 */
export function ohneAbgeleitetenBeginn(validation, tag) {
  if (!validation || !tag) return validation;
  const bereinige = (/** @type {any} */ liste) => Array.isArray(liste) ? liste.map((e) => {
    if (!e || typeof e.msg !== 'string' || !e.msg.includes(tag)) return e;
    const msg = e.msg
      .replaceAll(` (${tag})`, '')
      .replaceAll(`Geplant: ${tag}, `, '')
      .replaceAll(tag, '(abgeleitet)');
    return { ...e, msg };
  }) : liste;
  return { ...validation, warnings: bereinige(validation.warnings), blockers: bereinige(validation.blockers) };
}

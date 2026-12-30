// ============================================================================
// Rezept-Felder — Positionsnummer + Kostenträger-IK auflösen
//
// Zwei kleine Auflösungen, die bis 07.09.2026 nur in `POST /api/rezept/confirm`
// im Routen-Rumpf standen (server.js, keine eigene Funktion — daher unsichtbar
// für `funktionen/INDEX.json`). Ops #289 brauchte dieselbe Auflösung ein
// zweites Mal für `PATCH /api/rezept/:id` (ÄNDERN, Rest der
// Schreibweg-Zusammenlegung). Zwei Kopien hätten eine dritte Regel für
// dieselben zwei Spalten geschaffen — `schreibeVerordnung()` (Update-Zweig,
// vor #289) schrieb sie roh, der Server löst sie auf. Kopie statt Extraktion
// hätte die Abweichung nur lautlos vermehrt.
//
// Reine Umsetzung — kein Netz (ausser der Kostenträger-Suche, die braucht den
// aufrufenden Supabase-Client), keine Route-spezifische Logik. Beide Routen
// rufen dieselben zwei Funktionen, unverändert im Verhalten übernommen aus
// `/rezept/confirm` (server.js, Stand vor #289).
// ============================================================================

import { defaultPositionForHeilmittel, resolvePositionsnummer } from '../billing/codes/physio_positions.js';
import { ergoSperre, ergoVerordnungSperre } from '../billing/codes/ergo-125a.js';
import { FACHBEREICHE, fachbereichAusSektor, fachbereichKanon, findeBereichPosition, normalizeBereich, positionsnummerFuer } from '../billing/codes/fachbereich.js';
import { leseAltsystemVermerk, leseImportVermerk } from './altsystem-vermerk.js';
import { berlinHeute, istStichtag } from './berlin-tag.js';
import { podologiePositionFuerText } from './podologie-heilmittel-position.js';
import { PODOLOGIE_POSITIONS_2025, PODOLOGIE_POSITIONS_2026 } from '../billing/codes/podologie_positions.js';
import { befundArt } from '../ai/validators/befund-art.js';
import { wortFuer } from './fachbereich-wort.js';
import { BLANKO_LOGO_MELDUNG, istBlankoText } from '../ai/validators/katalogRules.js';

/**
 * Ersatzbereich für heilmittelPositionAufloesen(), wenn die Maske keinen Bereich mitschickt: erst
 * die gespeicherte Verordnung, sonst der Sektor der Praxis. Liest nur dann, wenn es nötig ist.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, rezept?: any, gespeichert?: string | null }} opts
 * @returns {Promise<string | null>}
 */
export async function ersatzBereichLaden(supabase, { tenantId, rezept, gespeichert = null }) {
  if (rezept?.therapiebereich || rezept?.therapie_bereich) return null;
  if (gespeichert) return gespeichert;
  if (!rezept?.heilmittel_position && !rezept?.heilmittel) return null;
  const { data, error } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
  if (error) throw new Error(`Fachbereich der Praxis: ${error.message}`);
  return data?.sector || null;
}

/**
 * Alle Positionen einer Verordnung aus jedem Positionsfeld, in Grossschreibung.
 * @param {any} rx
 * @returns {string[]}
 */
function positionscodes(rx) {
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  return [rx?.heilmittel_position, rx?.ergaenzend_position,
    ...items.flatMap((/** @type {any} */ it) => (it && typeof it === 'object' ? [it.code, it.position] : [it]))]
    .map((c) => String(c ?? '').trim().toUpperCase()).filter(Boolean);
}

/** Für Logopädie gibt es keinen Vertrag nach § 125a: nicht speichern, nicht kassieren, nicht abrechnen. */
const BLANKO_LOGO_SPERRE = Object.freeze({ code: 'LOGO_BLANKO', message: BLANKO_LOGO_MELDUNG });

/** „Blanko“ steht im Text, der Haken fehlt: Erst klären, nach welchem Vertrag abgerechnet wird. */
const BLANKO_UNGEKLAERT = Object.freeze({ code: 'ERGO_BLANKO_NICHT_ABRECHENBAR',
  message: 'Auf der Verordnung steht „Blankoverordnung“, der Haken dazu fehlt. Bitte die Verordnung öffnen und das klären. Vorher kann nichts abgerechnet werden.' });

/** @param {any} rx  Verordnung oder Eingabe der Maske */
const traegtBlanko = (rx) => !!rx?.is_blanko || rx?.rezept_typ === 'blanko' || istBlankoText(rx?.heilmittel_feld_text, rx?.heilmittel);

/**
 * Darf auf dieser Verordnung Geld gefordert oder verrechnet werden? Prüft den Blanko-Haken und alle
 * Positionsfelder, auch wenn nichts zu rechnen ist (0 Einheiten, Betrag von Hand). Die Regel steht in
 * ergoSperre(). Logopädie: nur die Blankoverordnung ist gesperrt. Andere Fachbereiche: immer null.
 * @param {any} rx  mit therapie_bereich, is_blanko, heilmittel_position, ergaenzend_position, heilmittel_items
 * @param {string | null} [sector]  Sektor der Praxis, falls die Verordnung keinen Bereich trägt
 * @returns {{ code: string, message: string } | null}
 */
export function ergoGeldsperre(rx, sector = null) {
  const bereich = fachbereichKanon(rx?.therapie_bereich || sector);
  if (bereich === 'logo' && traegtBlanko(rx)) return BLANKO_LOGO_SPERRE;
  if (bereich !== 'ergo') return null;
  const blanko = traegtBlanko(rx);
  const ohnePosition = ergoSperre({ position: null, blanko });
  if (ohnePosition) return ohnePosition;
  if (blanko && rx.is_blanko !== true) return BLANKO_UNGEKLAERT;
  for (const code of positionscodes(rx)) {
    const position = findeBereichPosition('ergo', code);
    // Altbestand mit fremder Nummer ('24102', '21302'): nicht umdeuten, die Praxis wählt neu.
    if (!position) {
      return { code: /^(\d{5}|X\d{4})$/.test(code) ? 'PREIS_POSITION_UNBEKANNT' : 'POSITIONSNUMMER_UNGUELTIG', message: `Position ${code} gibt es in der Ergotherapie nicht. Heilmittel bitte neu wählen: Verordnung öffnen, Heilmittel aus der Liste wählen und speichern.` };
    }
    const sperre = ergoVerordnungSperre({ position, blanko });
    if (sperre) return sperre;
  }
  return null;
}

/**
 * ergoGeldsperre() für Buchungswege, die nur die Verordnungsnummer kennen (Rechnung abschließen, Zahlung,
 * Kassenbuch). Privat-, Selbstzahler- und BG-Verordnungen sind nicht betroffen. Lässt sich die Verordnung
 * nicht lesen, hält der Aufrufer an.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ prescriptionId: string, tenantId: string }} opts
 * @returns {Promise<{ status: number, error: string, code?: string } | null>}  fertige Antwort oder null = frei
 */
export async function geldsperreZurVerordnung(supabase, { prescriptionId, tenantId }) {
  const ungeprueft = { status: 503, error: 'Die Verordnung konnte gerade nicht geprüft werden. Es wurde nichts gebucht, bitte erneut versuchen.' };
  const { data: rx, error } = await supabase.from('prescriptions')
    .select('id, therapie_bereich, rezeptart, is_blanko, rezept_typ, heilmittel, heilmittel_feld_text, heilmittel_position, ergaenzend_position, heilmittel_items')
    .eq('id', prescriptionId).eq('owner_id', tenantId).maybeSingle();
  if (error) return ungeprueft;
  if (!rx) return { status: 404, error: 'Verordnung nicht gefunden.' };
  if (!hatGesetzlicheZuzahlung(rx)) return null;
  let sector = null;
  if (!rx.therapie_bereich) {
    const inhaber = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
    if (inhaber.error) return ungeprueft;
    sector = inhaber.data?.sector || null;
  }
  const sperre = ergoGeldsperre(rx, sector);
  return sperre && { status: 422, error: sperre.message, code: sperre.code };
}

/** Heilmittel-Richtlinie Zahnärzte § 2 Abs. 1 und 3: nur Physiotherapie und Sprech-, Sprach- und Schlucktherapie. */
const ZAHNARZT_ERGO_SPERRE = {
  code: 'VERORDNER_NICHT_ZULAESSIG',
  message: 'Zahnärztliche Praxen dürfen zulasten der Krankenkasse keine Ergotherapie verordnen. Bitte eine ärztliche Verordnung anfordern.',
};

/**
 * Tragen beide Stände dieselben Positionen und denselben Blanko-Haken? '54122' und 'X4122' sind dieselbe.
 * @param {any} a @param {any} b
 */
function gleicheErgoPositionen(a, b) {
  const schluessel = (/** @type {any} */ rx) => [...new Set(positionscodes(rx).map((c) => findeBereichPosition('ergo', c)?.x || c))].sort().join('|');
  return !!a?.is_blanko === !!b?.is_blanko && schluessel(a) === schluessel(b);
}

/**
 * Steht auf dieser Ergo-Verordnung eine Position, die nicht gespeichert werden darf (Telemedizin, 54503,
 * § 125 und § 125a gemischt)? Prüft alle Positionsfelder; die Regel selbst steht in ergoSperre().
 * Logopädie: eine Blankoverordnung der Kasse wird nie gespeichert, auch nicht unverändert (der Haken ist in der Maske
 * abwählbar). Andere Fachbereiche: immer null.
 *
 * Beim Ändern ist `rezept` der Stand, der danach in der Datenbank steht, und `vorher` der gespeicherte.
 * Tragen beide dieselben Positionen und denselben Blanko-Haken, blockiert ein Altbestand die Änderung nicht.
 * Kassenverordnung einer zahnärztlichen Praxis: für Ergotherapie nie zulässig, auch beim Ändern.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, rezept?: any, gespeichert?: string | null, vorher?: any }} opts
 * @returns {Promise<{ code: string, message: string } | null>}
 */
export async function ergoSperreBeimSpeichern(supabase, { tenantId, rezept, gespeichert = null, vorher = null }) {
  if (rezept?.verordner_art === 'zahnarzt' && hatGesetzlicheZuzahlung(rezept)) {
    const bereich = rezept.therapiebereich || rezept.therapie_bereich
      || await ersatzBereichLaden(supabase, { tenantId, gespeichert, rezept: { heilmittel: 'Verordnung' } });
    if (fachbereichKanon(bereich) === 'ergo') return ZAHNARZT_ERGO_SPERRE;
  }
  if (traegtBlanko(rezept) && hatGesetzlicheZuzahlung(rezept)) {
    const codes = positionscodes(rezept);
    // Den Praxissektor nur lesen, wenn es überhaupt Logopädie sein kann.
    const fremd = codes.length > 0 && !codes.some((c) => findeBereichPosition('logo', c));
    const bereich = rezept.therapiebereich || rezept.therapie_bereich
      || (fremd ? gespeichert : await ersatzBereichLaden(supabase, { tenantId, gespeichert, rezept: { heilmittel: 'Blanko' } }));
    if (fachbereichKanon(bereich) === 'logo') return BLANKO_LOGO_SPERRE;
  }
  if (vorher && gleicheErgoPositionen(rezept, vorher)) return null;
  for (const code of positionscodes(rezept)) {
    const sperre = ergoVerordnungSperre({ position: findeBereichPosition('ergo', code), blanko: !!rezept?.is_blanko, zweck: 'speichern' });
    if (!sperre) continue;
    // Erst bei einem Treffer den Fachbereich klären: sonst läse jedes Speichern den Praxissektor mit.
    const bereich = rezept.therapiebereich || rezept.therapie_bereich
      || await ersatzBereichLaden(supabase, { tenantId, gespeichert, rezept: { ...rezept, heilmittel_position: code } });
    return fachbereichKanon(bereich) === 'ergo' ? sperre : null;
  }
  return null;
}

/**
 * Heilmittel-Position auflösen. Bevorzugt eine vom Frontend mitgegebene
 * Positionsnummer (Katalogsuche-Treffer, z.B. "X0501"); ohne die wird aus dem
 * Heilmittel-Kurzcode (z.B. "KG") geraten.
 *
 * Kein Wurf bei unbekanntem Format: eine nicht auflösbare, aber vom Frontend
 * explizit gesetzte Position wird unverändert übernommen (der Therapeut hat
 * etwas eingetragen — das wegzuwerfen wäre falscher als es roh stehen zu
 * lassen). Nur der Rate-Zweig (ohne explizite Angabe) darf leer bleiben.
 *
 * @param {{heilmittel_position?: string | null, heilmittel?: string | null, heilmittel_feld_text?: string | null, therapiebereich?: string | null, therapie_bereich?: string | null}} rezept
 * @param {string | null} [ersatzBereich]  Bereich, falls die Maske keinen mitschickt: gespeicherte
 *   Verordnung oder Sektor der Praxis
 * @returns {?string}
 */
export function heilmittelPositionAufloesen(rezept, ersatzBereich = null) {
  const eigener = rezept?.therapiebereich || rezept?.therapie_bereich;
  const ersatz = fachbereichKanon(ersatzBereich);
  // Der Ersatz zählt nur für Ergo und Logo: Physio und Podologie lösen ohne Bereich auf wie bisher.
  const bereich = eigener ? fachbereichKanon(eigener) : (ersatz === 'ergo' || ersatz === 'logo' ? ersatz : null);
  if (bereich === 'podo') {
    if (rezept?.heilmittel_position) {
      const code = String(rezept.heilmittel_position).trim();
      return [...PODOLOGIE_POSITIONS_2025, ...PODOLOGIE_POSITIONS_2026].some(p => p.hpnr === code) ? code : null;
    }
    return podologiePositionFuerText(rezept?.heilmittel_feld_text || rezept?.heilmittel || undefined);
  }
  // Ergo und Logo: eigene erste Ziffer, und nie aus einem Kürzel raten — 'E' heisst in der Physio
  // Elektrotherapie.
  if (bereich === 'ergo' || bereich === 'logo') {
    if (!rezept?.heilmittel_position) return null;
    try { return positionsnummerFuer(bereich, String(rezept.heilmittel_position).trim()); }
    catch (_e) { return rezept.heilmittel_position; }
  }
  if (rezept?.heilmittel_position) {
    try { return resolvePositionsnummer(rezept.heilmittel_position, '22'); }
    catch (_e) { return rezept.heilmittel_position; }
  }
  const posTemplate = defaultPositionForHeilmittel(rezept?.heilmittel || '');
  if (!posTemplate) return null;
  try { return resolvePositionsnummer(posTemplate, '22'); }
  catch (_e) { return null; }
}

/**
 * Alle Kostenträger-Abfragen dieser Datei mit denselben Filtern wie die View
 * `kostentraeger_auswahl` (db/SCHEMA.sql): echter Datensatz, aktiv, GKV, nicht
 * abgelaufen, bereits gültig (valid_from, Berliner Datum). Ohne das löste der Server auf einen Satz auf, den die Auswahl im
 * Kassenfeld gar nicht anbietet (Testsatz, private Kasse, abgelaufene IK).
 * `heute` = Stichtag (YYYY-MM-DD, Standard Berliner Tag; O-139 — dieselbe
 * Stichtag-Regel wie ladeAnnahmestelle).
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {string} [heute]
 */
function kostentraegerAbfrage(supabase, heute = berlinHeute()) {
  return supabase
    .from('kostentraeger')
    .select('ik, abrechnender_kt_ik')
    .eq('datensatz_status', 'echt')
    .eq('active', true)
    .eq('payer_type', 'gkv')
    .or(`valid_to.is.null,valid_to.gte.${heute}`)
    // gkv-302 30.09.2026: noch nicht gültige Sätze (valid_from in der Zukunft)
    // sind ebenfalls keine Auswahl. Zwei .or() = UND (PostgREST).
    .or(`valid_from.is.null,valid_from.lte.${heute}`);
}

/**
 * `behandlungsbeginn` beim ÄNDERN. Die Maske schickt das Feld leer mit, das Leeren lässt es danach aus den erfassten
 * Tagen neu entstehen. Bei übernommenen Verordnungen kennt aber nur der Import den ersten Tag im alten Programm; an ihm
 * hängt die Verordnungspauschale (10 € / 15 €, H2 22.12.2026) — dort bleibt er stehen. In der Ergotherapie zählt dafür nur
 * der vollständige Vermerk des Imports, ein einzelner Satz im Text ändert kein Geld (altsystem-vermerk.js).
 * @param {{ behandlungsbeginn?: string | null }} rezept @param {{ hinweise?: string | null, therapie_bereich?: string | null }} bestehend
 * @returns {{ behandlungsbeginn?: string | null }}
 */
export function behandlungsbeginnFuerPatch(rezept, bestehend) {
  if (rezept?.behandlungsbeginn) return { behandlungsbeginn: rezept.behandlungsbeginn };
  const uebernommen = bestehend?.therapie_bereich === 'ergo' ? leseImportVermerk(bestehend.hinweise) : leseAltsystemVermerk(bestehend?.hinweise).uebernommen;
  return uebernommen ? {} : { behandlungsbeginn: null };
}

/**
 * `rezept_typ` beim ÄNDERN: Wird bei Physio oder Ergo das Kreuz „LHB / BVB“ entfernt, darf der beim Anlegen gespeicherte Typ
 * nicht stehen bleiben, sonst hält die Kassendatei am Widerspruch an. Jeder andere Wert und Bereich bleibt unberührt.
 * @param {{ is_lhb_bvb?: boolean | null, therapiebereich?: string | null }} rezept
 * @param {{ rezept_typ?: string | null, therapie_bereich?: string | null }} bestehend
 * @returns {{ rezept_typ?: 'standard' }}
 */
export function rezeptTypFuerPatch(rezept, bestehend) {
  const physioOderErgo = /^(physio|ergo)/i.test(String(bestehend?.therapie_bereich || rezept?.therapiebereich || ''));
  return bestehend?.rezept_typ === 'lhb_bvb' && !rezept?.is_lhb_bvb && physioOderErgo ? { rezept_typ: 'standard' } : {};
}

/** Höchstzahl der Verweis-Sprünge `abrechnender_kt_ik` → `abrechnender_kt_ik` → … */
const MAX_VERWEIS_SPRUENGE = 3;

/**
 * Jeden Treffer auf den Kostenträger zurückführen, an den er abrechnet. Ein
 * Treffer mit `abrechnender_kt_ik` verweist (VKG-Verknüpfungsart 01, Anhang 3
 * zu Anlage 1 TP5 § 5.1) auf einen anderen Satz; ohne Verweis ist er selbst der
 * Kostenträger. In der echten Datei stehen auch Ketten
 * (`109531476 → 104229606 → 103501080`), deshalb wird bis zum Endpunkt
 * gefolgt — und nicht nur einen Schritt weit.
 *
 * Bricht eine Bedingung, kommt `null` zurück (kein Raten): Abfragefehler, ein
 * Ziel, das nicht (mehr) aktiv in `kostentraeger` steht, oder eine Kette, die
 * nach `MAX_VERWEIS_SPRUENGE` nicht endet (Schleife).
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {Array<{ik: string, abrechnender_kt_ik?: ?string}>} treffer
 * @param {string} stichtag
 * @returns {Promise<?Set<string>>}
 */
async function kostentraegerEndzieleAufloesen(supabase, treffer, stichtag) {
  let ziele = new Set(treffer.map(t => t.abrechnender_kt_ik || t.ik));
  for (let sprung = 0; sprung <= MAX_VERWEIS_SPRUENGE; sprung++) {
    const { data: zeilen, error } = await kostentraegerAbfrage(supabase, stichtag)
      .in('ik', [...ziele]);
    if (error) return null;
    const bekannt = new Map((zeilen || []).map(z => [z.ik, z.abrechnender_kt_ik || z.ik]));
    if ([...ziele].some(ik => !bekannt.has(ik))) return null;
    const weiter = new Set([...ziele].map(ik => bekannt.get(ik) ?? ik));
    if ([...ziele].every(ik => bekannt.get(ik) === ik)) return ziele;
    ziele = weiter;
  }
  return null;
}

/**
 * Karten-IK normalisieren: 9 Ziffern oder `null`.
 *
 * Die Karten-IK ist die „IK der Krankenkasse von der KV-Karte bzw. der
 * ärztlichen Verordnung" (Anlage 1 TP5 V21 §5.5.2/§5.5.3.1, Mussfeld) und wird
 * in `prescriptions.krankenkasse_ik` gespeichert (CHECK: genau 9 Ziffern, kein
 * FK). Leerraum und Trennzeichen werden entfernt; was danach keine 9 Ziffern
 * sind, ist KEINE Karten-IK (`null`) — nichts wird aufgefüllt oder geraten.
 *
 * @param {unknown} roh
 * @returns {?string}
 */
export function kartenIkNormalisieren(roh) {
  const ziffern = String(roh ?? '').replace(/\D/g, '');
  return /^\d{9}$/.test(ziffern) ? ziffern : null;
}

/**
 * Kostenträger-IK auflösen — IMMER aus der Karten-IK abgeleitet.
 *
 * Zwei getrennte Felder (gkv-302, 30.09.2026): `patient.krankenkasse_ik` ist
 * die Karten-IK, `kostentraeger_ik` die IK des Kostenträgers, an den abgerechnet
 * wird (Kostenträgerdatei: `COALESCE(abrechnender_kt_ik, ik)`, Ketten werden
 * bis zum Endpunkt verfolgt). Ein vom Client mitgegebenes `kostentraeger_ik`
 * wird bewusst NICHT mehr übernommen — bis 30.09.2026 stand dort bei
 * Ersatzkassen die Karten-IK und ging als falscher Kostenträger in die Datei.
 *
 * Mit gültiger Karten-IK: Kostenträger-Zeile `kostentraeger.ik = Karten-IK`
 * (aktiv) suchen und auf den Endpunkt zurückführen; nicht gefunden oder
 * Kette bricht → `null` (kein Raten, das Rezept bleibt „Kostenträger fehlt").
 *
 * Ohne (gültige) Karten-IK: nur noch als Sichtbarkeitshilfe der Verordnungsliste
 * über den Kassennamen — eindeutig oder gar nicht (Ops #301, Konsey 21.09.2026:
 * 28 von 94 Namen mehrdeutig; das frühere `limit(1)` nahm einen zufälligen
 * Satz). Diese IK ersetzt die Karten-IK NIE: der DTA-Bau lehnt eine Verordnung
 * ohne Karten-IK ab (billing/dta/builder.js).
 *
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {{krankenkasse_ik?: string, krankenkasse?: string}} patient
 * @param {{stichtag?: string}} [opts]  YYYY-MM-DD; Standard: Berliner Tag
 * @returns {Promise<?string>}
 */
export async function kostentraegerIkAufloesen(supabase, patient, { stichtag } = {}) {
  const heute = stichtag ?? berlinHeute();
  if (!istStichtag(heute)) return null; // kein Raten bei kaputtem Stichtag
  const kartenIk = kartenIkNormalisieren(patient?.krankenkasse_ik);
  if (kartenIk) {
    const { data: zeile, error } = await kostentraegerAbfrage(supabase, heute)
      .eq('ik', kartenIk)
      .maybeSingle();
    if (error || !zeile) return null;
    const ziele = await kostentraegerEndzieleAufloesen(supabase, [zeile], heute);
    return ziele?.size === 1 ? [...ziele][0] : null;
  }
  const name = String(patient?.krankenkasse ?? '').trim();
  if (!name) return null;
  const { data: treffer, error } = await kostentraegerAbfrage(supabase, heute)
    .ilike('name', `%${name}%`);
  if (error || !treffer?.length) return null;
  const ziele = await kostentraegerEndzieleAufloesen(supabase, treffer, heute);
  return ziele?.size === 1 ? [...ziele][0] : null;
}

// ── Verordnungsart + podologische Zusatzfelder (KHS M2.1, PE-006 A) ─────────
//
// Bis 05.10.2026 schrieben `POST /rezept/confirm` und `PATCH /rezept/:id` weder
// `rezeptart` noch `nagel` noch `behandlungsanlass` — NULL war der Normalfall
// für Kassen-Verordnungen, und der Behandlungsanlass (Rechnungstext bei
// Privat/Selbstzahler/BG) ging beim Speichern aus der Maske verloren.
// Gespiegelt in `module/rezeptart.js` (Frontend: gleiche Wertelisten).

const ARTEN = ['kassen', 'privat', 'selbstzahler', 'bg'];
/** @type {Record<string, string>} */
const ART_ALIAS = { gkv: 'kassen', kasse: 'kassen', pkv: 'privat' };

/** @param {unknown} roh */
function artNormalisieren(roh) {
  const w = String(roh).trim().toLowerCase();
  return ARTEN.includes(w) ? w : (ART_ALIAS[w] || null);
}

/** @param {unknown} w */
const textOderNull = (w) => { const t = String(w ?? '').trim(); return t || null; };

/**
 * Die Spalten `rezeptart`, `behandlungsanlass`, `nagel` für INSERT/UPDATE.
 *
 * - `rezeptart`: Neuanlage ohne Angabe = ausdrücklich `kassen`; Ändern ohne
 *   Angabe = Spalte unberührt. Ein unbekannter Wert wirft (kein stilles Raten:
 *   NULL/kassen würde den §302-Guard passieren).
 * - `behandlungsanlass`/`nagel`: nur wenn der Schlüssel im Rumpf steht.
 * - `wagner_grad` wird nie geschrieben (Festschreibung 0020, Maske sendet es nicht).
 *
 * - `verordner_art`: arzt | zahnarzt | psychotherapeut | null (nicht erfasst); nur wenn der Schlüssel im Rumpf steht.
 *
 * @param {{ rezeptart?: unknown, behandlungsanlass?: unknown, nagel?: unknown, verordner_art?: unknown }} [rezept]  `parsed.rezept` des Rumpfes
 * @param {{neu?: boolean}} [opt]
 * @returns {{rezeptart?:string, behandlungsanlass?:?string, nagel?:?string, verordner_art?:?string}}
 */
export function artFelderAusRezept(rezept = {}, { neu = false } = {}) {
  /** @type {{rezeptart?:string, behandlungsanlass?:?string, nagel?:?string, verordner_art?:?string}} */
  const out = {};
  const roh = rezept?.rezeptart;
  if (roh !== undefined && roh !== null && String(roh).trim() !== '') {
    const art = artNormalisieren(roh);
    if (!art) throw new Error(`rezeptart ungültig: ${String(roh).slice(0, 20)}`);
    out.rezeptart = art;
  } else if (neu) {
    out.rezeptart = 'kassen';
  }
  if (rezept && rezept.behandlungsanlass !== undefined) out.behandlungsanlass = textOderNull(rezept.behandlungsanlass);
  if (rezept && rezept.nagel !== undefined) out.nagel = textOderNull(rezept.nagel);
  if (rezept && rezept.verordner_art !== undefined) {
    out.verordner_art = textOderNull(rezept.verordner_art);
    if (out.verordner_art && !['arzt', 'zahnarzt', 'psychotherapeut'].includes(out.verordner_art)) throw new Error('Angabe, wer verordnet hat, ist ungültig.');
  }
  return out;
}

/**
 * Darf die Art einer bestehenden Verordnung geändert werden?
 *
 * Die Festschreibung (Trigger 0020) greift erst ab `belegnummer` — die setzen
 * nur die DTA-Wege; Privat/Selbstzahler/BG bekommen nie eine. Deshalb hier die
 * zusätzliche Bedingung „es gibt eine festgeschriebene Rechnung" (Status ≠
 * draft/cancelled): sonst würde bei Rückwechsel auf Kasse still doppelt
 * abgerechnet (PE-006 A, gkv-302 F2). Die Belegnummer-Sperre steht schon in
 * der Route (409 davor).
 *
 * @param {{bestehend?: ?string, neu?: ?string, hatFestgeschriebeneRechnung: boolean}} a
 * @returns {{ok: true, statusZuruecksetzen: boolean} | {ok: false, status: number, error: string}}
 */
export function rezeptartWechselPruefen({ bestehend, neu, hatFestgeschriebeneRechnung }) {
  if (neu === undefined || neu === null) return { ok: true, statusZuruecksetzen: false };
  const alt = artNormalisieren(bestehend ?? 'kassen') || 'kassen';
  if (alt === neu) return { ok: true, statusZuruecksetzen: false };
  if (hatFestgeschriebeneRechnung) {
    return {
      ok: false, status: 409,
      error: 'Zu dieser Verordnung gibt es eine Rechnung. Bitte zuerst die Rechnung stornieren, danach lässt sich die Art ändern.',
    };
  }
  return { ok: true, statusZuruecksetzen: alt === 'kassen' && neu !== 'kassen' };
}

// ── BG-Angaben (KHS M2.2, PE-006 B, legal-de/gkv-302 05.10.2026) ────────────
//
// Nur belegt: UV-Träger (Rechnungsempfänger), Unfalltag, Aktenzeichen (optional),
// Kostenzusage (Datum/Zeichen), Einverständnis zur Übermittlung. Kein
// Aktenzeichen-Format (je Träger verschieden, nicht belegt). Keine Diagnose.
// Die Pflicht „Träger + Unfalltag" gilt erst beim Erstellen der Rechnung
// (Frontend, module/bg-angaben.js) — beim Speichern der Verordnung wird nur
// auf Gültigkeit geprüft (warnen, nicht blockieren).

/** @type {Array<[string, string, 'datum' | number]>} */
const BG_FELDER = [
  ['traeger_name', 'bg_traeger_name', 200],
  ['traeger_anschrift', 'bg_traeger_anschrift', 500],
  ['unfalltag', 'bg_unfalltag', 'datum'],
  ['aktenzeichen', 'bg_aktenzeichen', 80],
  ['kostenzusage_datum', 'bg_kostenzusage_datum', 'datum'],
  ['kostenzusage_zeichen', 'bg_kostenzusage_zeichen', 80],
  ['einverstaendnis_am', 'bg_einverstaendnis_am', 'datum'],
  ['einverstaendnis_version', 'bg_einverstaendnis_version', 60],
];

/**
 * @param {unknown} roh
 * @param {string} name
 */
function isoDatumPruefen(roh, name) {
  const t = String(roh ?? '').trim();
  if (!t) return null;
  const m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) throw new Error(`${name}: ungültiges Datum (JJJJ-MM-TT erwartet)`);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) {
    throw new Error(`${name}: ungültiges Datum (JJJJ-MM-TT erwartet)`);
  }
  return t;
}

/**
 * Die `bg_*`-Spalten für INSERT/UPDATE.
 *
 * @param {{ bg?: Record<string, unknown> | null }} [rezept]  `parsed.rezept` (`rezept.bg` = Objekt mit den sieben Feldern)
 * @param {{art?: string, explicitArt?: boolean}} [opt]
 *   `art`: wirksame Art. Nicht-BG schreibt nur dann (alle auf null), wenn die Art
 *   ausdrücklich gesetzt wurde — Verordnungsdaten ausserhalb von BG tragen keine
 *   Unfall-/Trägerangaben.
 */
export function bgFelderAusRezept(rezept = {}, { art, explicitArt = false } = {}) {
  if (art !== 'bg') {
    return explicitArt ? Object.fromEntries(BG_FELDER.map(([, sp]) => [sp, null])) : {};
  }
  const bg = rezept?.bg;
  if (!bg || typeof bg !== 'object') return {};
  /** @type {Record<string, string | null>} */
  const out = {};
  for (const [key, spalte, regel] of BG_FELDER) {
    if (bg[key] === undefined) continue;
    if (regel === 'datum') {
      const datumWert = isoDatumPruefen(bg[key], key);
      out[spalte] = datumWert;
      if (key === 'unfalltag' && datumWert && datumWert > berlinHeute()) {
        throw new Error('unfalltag: liegt in der Zukunft');
      }
    } else {
      const t = String(bg[key] ?? '').trim();
      if (t.length > regel) throw new Error(`${key}: zu lang (höchstens ${regel} Zeichen)`);
      out[spalte] = t || null;
    }
  }
  return out;
}

// Datum aus der Spalte kann als '2026-09-15' oder als Zeitstempel kommen — nur der Tag zählt.
/** @param {unknown} w */
const bgNorm = (w) => {
  if (w == null || String(w).trim() === '') return null;
  const t = String(w).trim();
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t;
};

/**
 * Würde dieses Update eine bestehende `bg_*`-Angabe inhaltlich ändern? (Sperre bei festgeschriebener Rechnung)
 * @param {Record<string, unknown>} [bestehend]
 * @param {Record<string, unknown>} [neu]
 */
export function bgAenderungGesperrt(bestehend = {}, neu = {}) {
  return Object.entries(neu).some(([spalte, wert]) => bgNorm(bestehend?.[spalte]) !== bgNorm(wert));
}

/**
 * Was für eine BG-Rechnung fehlt (Spiegel von `bgFehltFuerRechnung` in
 * `module/bg-angaben.js`): UV-Träger (Name + Anschrift) und Unfalltag.
 * @param {{ bg_traeger_name?: unknown, bg_traeger_anschrift?: unknown, bg_unfalltag?: unknown }} [rx]  Zeile aus `prescriptions` (bg_*-Spalten)
 * @returns {string[]}
 */
export function bgFehltFuerRechnung(rx = {}) {
  const fehlt = [];
  if (!String(rx?.bg_traeger_name ?? '').trim()) fehlt.push('UV-Träger (Name)');
  if (!String(rx?.bg_traeger_anschrift ?? '').trim()) fehlt.push('UV-Träger (Anschrift)');
  if (!bgNorm(rx?.bg_unfalltag)) fehlt.push('Unfalltag');
  return fehlt;
}

/** Antwort (422), wenn auf eine Privat-, Selbstzahler- oder BG-Verordnung eine Zuzahlung gebucht, korrigiert oder angerechnet werden soll. */
export const KEINE_GESETZLICHE_ZUZAHLUNG = 'Für Privat-, Selbstzahler- und BG-Verordnungen gibt es keine gesetzliche Zuzahlung. Bitte eine Rechnung schreiben.';

/**
 * Kassenrezept? Nur dann gibt es eine gesetzliche Zuzahlung (§ 32 Abs. 2, § 61 SGB V) und eine §302-Abrechnung.
 * NULL, 'kassen' und der Altwert 'gkv' gelten als Kasse (Altzeilen); privat, selbstzahler und bg nie (gkv-302 16.12.2026).
 * Das Frontend (module/rezeptinfo-geld.js `zahlerTyp`) fällt bei NULL zusätzlich auf die Versicherung zurück —
 * für die Anzeige; der Server bleibt bei „NULL = Kasse“ wie der §302-Riegel.
 * @param {{ rezeptart?: ?string } | null | undefined} rx
 * @returns {boolean}
 */
export function hatGesetzlicheZuzahlung(rx) {
  const art = String(rx?.rezeptart ?? '').trim().toLowerCase();
  return !art || art === 'kassen' || art === 'gkv';
}

/**
 * §302-Guard als Funktion (gkv-302 06.10.2026, KHS M2): eine Verordnung mit rezeptart ≠ kassen darf nie in eine Kassendatei.
 * NULL gilt als Kasse (Altzeilen). Der Physio-Weg `/abrechnung/create` hatte bisher KEINEN solchen Guard — nur die zufällige
 * Gleichheit der Kostenträger-IK hielt eine Privat-/BG-Verordnung heraus (BG kann eine Karten-IK tragen).
 * @param {{id: string, rezeptart?: ?string, therapie_bereich?: ?string}} rx
 * @returns {?string} deutsche Fehlermeldung oder null
 */
export function nichtGkvAbrechenbarMeldung(rx) {
  if (hatGesetzlicheZuzahlung(rx)) return null;
  const art = String(rx?.rezeptart ?? '').trim().toLowerCase();
  return `${wortFuer(rx.therapie_bereich, 'Rezept', 'Verordnung')} ${String(rx.id).slice(0, 8)}: Rezeptart „${art}" ist nicht GKV-abrechenbar und kann nicht per §302 eingereicht werden.`;
}

/**
 * Wert für `prescriptions.therapie_bereich` beim ANLEGEN: physio|podo|stimme|ergo|ernaehrung (COMMENT in
 * db/SCHEMA.sql). Andere Schreibweisen ('logo', 'physiotherapy') werden übersetzt, ohne Angabe bleibt es
 * bei null. Ernährungstherapie hat keinen Eintrag in FACHBEREICHE, ist auf Muster 13 aber ankreuzbar.
 * 'praxis' ist ein Alt-Sektor (`profiles.sector`), den der CSV-Import mitschickt: Physio wie überall.
 * @param {{ therapiebereich?: unknown }} [rezept]
 * @returns {string | null}
 */
export function therapieBereichAusRezept(rezept = {}) {
  const roh = String(rezept.therapiebereich ?? '').trim();
  if (!roh) return null;
  const kanon = fachbereichKanon(roh) || (roh.toLowerCase() === 'praxis' ? fachbereichAusSektor(roh) : null);
  if (kanon) return FACHBEREICHE[kanon].therapieBereich;
  if (normalizeBereich(roh) === 'ernaehrung') return 'ernaehrung';
  throw Object.assign(new Error('Der Therapiebereich der Verordnung ist nicht bekannt. Zulässig sind Physiotherapie, '
    + 'Podologie, Ergotherapie, Stimm-, Sprech-, Sprach- und Schlucktherapie sowie Ernährungstherapie.'),
  { code: 'THERAPIEBEREICH_UNBEKANNT' });
}

/**
 * Explicit discharge facts. Both fields form one atomic input pair.
 * Omitted pair preserves PATCH state and keeps legacy clients schema-compatible.
 * NULL means unreviewed; it must never be coerced to false.
 * @param {{ entlassmanagement?: unknown, entlassungsdatum?: unknown, is_blanko?: unknown, rezept_typ?: unknown }} [rezept]
 */
export function entlassFelderAusRezept(rezept = {}) {
  const marker = Object.hasOwn(rezept, 'entlassmanagement');
  const datum = Object.hasOwn(rezept, 'entlassungsdatum');
  if (!marker && !datum) return {};
  /** @type {(message: string) => never} */
  const reject = message => {
    /** @type {Error & { code?: string }} */
    const error = new Error(message);
    error.code = 'ENTLASSDATEN_UNGUELTIG';
    throw error;
  };
  if (!marker || !datum) reject('Entlassmerkmal und Entlassdatum müssen gemeinsam angegeben werden.');
  const status = rezept.entlassmanagement;
  const day = rezept.entlassungsdatum;
  if (status !== null && typeof status !== 'boolean') reject('Entlassmerkmal muss true, false oder null sein.');
  if (status === true) {
    if (typeof day !== 'string' || !istStichtag(day)) reject('Bestätigtes Entlassmanagement benötigt ein gültiges Entlassdatum (JJJJ-MM-TT).');
    if (rezept.is_blanko === true || rezept.rezept_typ === 'blanko') reject('Blankoverordnung und Entlassmanagement dürfen nicht kombiniert werden.');
  } else if (day !== null) reject('Ohne bestätigtes Entlassmanagement muss das Entlassdatum null sein.');
  return { entlassmanagement: status, entlassungsdatum: /** @type {string | null} */ (day) };
}

/**
 * Leitet den in `prescriptions.gueltig_bis` zu speichernden ISO-Tag aus dem
 * Validator-Ergebnis ab (F-01).
 *
 * - Blankoverordnungen liefern `computed.gueltig_bis` (16-Wochen-Gültigkeitsende).
 * - Standard- und LHB/BVB-Verordnungen liefern `computed.latest_start_date`
 *   (Beginnfrist 14/28 Tage nach HeilM-RL § 15), aber kein `gueltig_bis`.
 * - Bestätigtes Entlassmanagement: 7 Kalendertage ab Entlassung (§ 16a Abs. 3), gleiche Zählung
 *   wie billing/dta/physio-verfahren.js und im Browser module/heilmittel-fristen.js. Nur wo der
 *   Validator überhaupt eine Beginnfrist liefert (Privat/Selbstzahler haben keine).
 *
 * @param {{ gueltig_bis?: ?string, latest_start_date?: ?string, behandlungsbeginn_spaetestens?: ?string } | null | undefined} computed
 * @param {{ entlassmanagement?: ?boolean, entlassungsdatum?: ?string } | null} [entlass]
 * @returns {?string}
 */
export function ermittleGueltigBis(computed, entlass = null) {
  if (entlass?.entlassmanagement === true && computed?.latest_start_date) {
    const tag = String(entlass.entlassungsdatum || '').slice(0, 10);
    if (!istStichtag(tag)) return null;
    const d = new Date(`${tag}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 7);
    return d.toISOString().slice(0, 10);
  }
  return computed?.gueltig_bis || computed?.latest_start_date || null;
}

/** Befunde, die für jede Verordnungsart gelten; alles andere prüft Kassenrecht. Eine Position, die es im
 *  Fachbereich nicht gibt, ist auch auf einer Privatrechnung falsch (Rebase-Prüfung 24.12.2026). */
const GILT_IMMER = new Set(['INVALID_INPUT', 'ANZAHL_REQUIRED', 'AUSSTELLUNGSDATUM_INVALID', 'START_BEFORE_AUSSTELLUNG', 'HM_POSITION_UNGUELTIG']);
const BG_WARNUNGEN = new Set(['BG_BEGINN_VERSAEUMT', 'BG_GUELTIGKEIT_ABGELAUFEN', 'BG_LANGZEIT_KOSTENZUSAGE', 'BG_LANGZEIT_PAUSE', 'BG_PAUSE']);

/**
 * Prüfergebnis passend zur Verordnungsart. Diagnosegruppe, Höchstmenge, Beginnfrist und Zuzahlung
 * stehen in der Heilmittel-Richtlinie und gelten nur für die Kasse. Die Maske blendet die
 * Diagnosegruppe bei Privat, Selbstzahler und BG aus; bis 24.12.2026 machte ihr Fehlen jede solche
 * Verordnung zum Dauer-Entwurf (keine Serie, keine Sitzung, keine Rechnung).
 * BG behält das Fristdatum und die DGUV-Warnungen als Anzeige (DGUV Handlungsanleitung Teil B, Stand 2026-01).
 *
 * @template {{ok: boolean, blockers?: Array<{code: string, msg: string}>, warnings?: Array<{code: string, msg: string}>, computed?: any}} V
 * @param {V} validation
 * @param {{rezeptart?: ?string, anzahl?: unknown}} rx
 * @returns {V}
 */
export function pruefungNachArt(validation, { rezeptart, anzahl }) {
  if (hatGesetzlicheZuzahlung({ rezeptart })) return validation;
  const blockers = (validation.blockers || []).filter(b => GILT_IMMER.has(b.code));
  // Der Kassenprüfer bricht bei fehlender Diagnosegruppe ab, bevor er die Menge ansieht.
  if (!(Number(anzahl) > 0) && !blockers.some(b => b.code === 'ANZAHL_REQUIRED')) blockers.push({ code: 'ANZAHL_REQUIRED', msg: 'Anzahl der Behandlungseinheiten fehlt.' });
  const computed = { ...(validation.computed || {}), zuzahlung_required: false, zuzahlung_percent: null, zuzahlung_eur_per_blatt: null, max_sessions: null };
  if (rezeptart !== 'bg') Object.assign(computed, { latest_start_date: null, gueltig_bis: null });
  const warnings = (validation.warnings || []).filter(w => GILT_IMMER.has(w.code) || (rezeptart === 'bg' && BG_WARNUNGEN.has(w.code)));
  return { ...validation, ok: blockers.length === 0, blockers, warnings, computed };
}

/**
 * Entwurf oder bestätigt? Eine Regel für ANLEGEN (`POST /api/rezept/confirm`)
 * und ÄNDERN (`PATCH /api/rezept/:id`). Lücken dürfen gespeichert werden,
 * gelten aber nie als Bestätigung. Reine Hinweise zählen nicht: Sie lassen sich in der Maske durch
 * keine Eingabe ausräumen. Was Hinweis ist, legt ai/validators/befund-art.js fest.
 *
 * @param {{proceedAnyway?: unknown, validation: {ok: boolean, blockers?: Array<{code: string, msg: string}>, warnings?: Array<{code: string, msg: string, nur_hinweis?: boolean, art?: string}>}}} p
 * @returns {{entwurf: boolean, gruende: string[]}} `gruende` in Worten für die Oberfläche
 */
export function entwurfStand({ proceedAnyway, validation }) {
  const offen = [...(validation.blockers || []), ...(validation.warnings || []).filter(w => (w.art || befundArt(w)) !== 'hinweis')];
  return { entwurf: !!proceedAnyway || !validation.ok || offen.length > 0, gruende: offen.map(b => b.msg) };
}

/**
 * Hat jemand die Verordnung geändert, seit der Browser sie geladen hat? Verglichen wird der Zeitpunkt, nicht die Schreibweise.
 * Warum: Sonst überschreibt oder bestätigt ein alter Tab, was er nie gezeigt hat (K-4, #419).
 * Zuerst benutzt: PATCH /api/rezept/:id und bestaetigeMenge().
 * @param {unknown} erwartet  `updated_at` aus dem Browser; leer: keine Prüfung
 * @param {unknown} ist       gespeicherter Stand
 */
export function standVeraltet(erwartet, ist) {
  if (!erwartet || !ist) return false;
  const [soll, jetzt] = [Date.parse(String(erwartet)), Date.parse(String(ist))];
  return Number.isFinite(soll) && Number.isFinite(jetzt) ? soll !== jetzt : String(erwartet) !== String(ist);
}

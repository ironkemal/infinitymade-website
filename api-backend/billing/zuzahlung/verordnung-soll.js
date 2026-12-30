// Zuzahlungs-Soll einer Verordnung — EINE Quelle für Anzeige, Kasse und Beleg (Ops #419, M-18).
//
// Vorher galt überall die Podologie-Regel „nur Erbrachtes". Bei 3 × KG stand erst 18,88 € da, nach der
// ersten Sitzung 12,96 €: wer richtig kassiert hatte, las „5,92 € zu viel, Beleg stornieren".
//
// Regel je Fachbereich (gkv-302, 13.12.2026):
//   • Physio (Vertrag § 8 Abs. 4) und Ergo (§ 8 Abs. 3): fällig am ersten Behandlungstag, voller Betrag der
//     Verordnung — bis ein Abbruch feststeht. Danach nur Erbrachtes.
//   • Podologie (§ 8 Abs. 1) und Logopädie (keine Fälligkeitsregel belegt): nur Erbrachtes.
//   Positivliste, nicht „alles außer Podologie".
//
// Rangfolge der Quellen (Physio/Ergo):
//   1. `abrechnung_zeile` einer festgeschriebenen Abrechnung — das hat die Kasse abgezogen (ohne VKZ 03,
//      die fordert eine nicht gezahlte Zuzahlung nach).
//   2. neueste Zeile in `zuzahlung_korrekturen` — ein Mensch hat hingesehen. NICHT `prescriptions.zuzahlung_eur`.
//   3. Live-Berechnung.
// Die Zuzahlungsrechnung ist Beleg, keine Quelle. Guthaben-Verrechnung und Altsystem-Betrag sind ZAHLUNGEN:
// sie mindern die Forderung, nicht das Soll.

import { berlinHeute } from '../../lib/berlin-tag.js';
import { mengenDeckel } from '../../lib/mengendeckel.js';
import { sperrSatz } from '../../lib/ergo-gueltigkeit.js';
import { sperreErgo } from '../../lib/ergo-sperre.js';
import { inBloecken } from '../../lib/praxis-nutzung.js';
import { verordnungFestschreiben } from '../api/betriebsart.js';
import { haltBeiHoechstmengeErgo } from '../codes/ergo-hoechstmenge.js';
import { PHYSIO_MENGENSPERREN, haltBeiHoechstmengePhysio } from '../codes/physio-hoechstmenge.js';
import { haltBeiKreuzOhneAnspruch } from '../codes/lhb-anspruch.js';
import { abrechenbareTage, leistungszeilenVorDeckelErgo, physioLeistungszeilen, verordneteLeistungszeilen } from '../codes/physio-leistungszeilen.js';
import { FACHBEREICHE, abrechnungscodeFuerBereich, fachbereichDerVerordnung, fachbereichKanon, findeBereichPosition } from '../codes/fachbereich.js';
import { resolvePreis } from '../preise/resolver.js';
import { calcAbrechnungsfallZuzahlung, ersterBehandlungstagAus, kalendertag } from './calculator.js';
import { verrechnetesGuthaben, zuzahlungAbzug } from './bezahlt.js';
import { befreiungsgrundJeTag, ersterBehandlungstagDerVerordnung, haengeBefreiungenAn, zuzahlungFuerKassendatei } from './tagesstatus.js';
import { mitAltsystemSitzungen, pruefeAltsystemStand } from './altsystem-sitzungen.js';
import { istErgoBlankoVerordnung } from '../../lib/ergo-blanko-behandlung.js';
import { blankoErsterTag, blankoPlanZeilen, haltBeiLaufenderBlanko, istBlankoBeendet } from '../codes/ergo-blanko-zeilen.js';
import { erbrachteAusSitzungen, flacheBehandlungen, ladeErbrachteSitzungen } from './erbrachte-sitzungen.js';
import { ergoGeldsperre, hatGesetzlicheZuzahlung } from '../../lib/rezept-felder.js';
import { DIAGNOSTIK_FELDER } from '../../lib/ergo-analyse.js';
import { istFehlendeSchienenSpalte } from '../../lib/ergo-schiene.js';
import { haltBeiSchienen, schienenZeilen } from '../codes/ergo-schienen-zeilen.js';

/** Fachbereiche mit voller Zuzahlung ab dem ersten Termin. */
const VOLLE_MENGE = new Set(['physio', 'ergo']);

/** Spalten für `ladeVerordnungFuerSoll`; die Druckwege lesen dieselben Sitzungsfelder mit `*`. */
export const SOLL_SITZUNGSFELDER = 'id, session_number, status, done_at, heilmittel_index, ergaenzend_erbracht, gruppe_teilnehmer, leistungen, '
  + 'bookings:booking_id (hausbesuch, start_time, status)';

export const SOLL_FELDER = 'schienen, therapieplan, id, owner_id, patient_id, status, therapie_bereich, rezeptart, zuzahlung_befreit, zuzahlung_altsystem_eur, ausstellungsdatum, behandlungsbeginn, hinweise, '
  + 'icd10, icd10_2, diagnosegruppe, frequenz, is_lhb_bvb, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), belegnummer, '
  + 'heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, vorrangig_einheiten, doppelbehandlung, '
  + 'ergaenzend_position, ergaenzend_einheiten, hausbesuch, hausbesuch_ort, is_blanko, abrechnung_status, abrechnung_status_manuell_am, extern_abgerechnet_am, '
  + `leads:patient_id (geburtsdatum), ${DIAGNOSTIK_FELDER}, prescription_sessions (${SOLL_SITZUNGSFELDER})`;

/** Ältere Praxis-Box ohne Migration 0196. */
const SOLL_FELDER_OHNE_SCHIENEN = SOLL_FELDER.replace('schienen, therapieplan, ', '');

/** @param {unknown} v */
const r2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;

/** @param {{ message?: string } | null | undefined} error @param {string} wo */
function wirf(error, wo) {
  if (error) throw new Error(`${wo}: ${error.message || 'unbekannter Fehler'}`);
}

/**
 * @param {{ therapie_bereich?: string | null } | null | undefined} rx
 * @param {string | null} [sector]  Fachbereich der Praxis, falls die Verordnung keinen trägt (Altbestand)
 */
export function sollBereich(rx, sector = null) {
  // Der gespeicherte Wert zählt wörtlich: Oberfläche (istVolleMenge) und Datenbank kennen nur 'physio' und 'ergo'.
  if (rx?.therapie_bereich) return rx.therapie_bereich;
  const kanon = fachbereichKanon(sector);
  return kanon ? FACHBEREICHE[kanon].therapieBereich : '';
}

/** Gilt für diese Verordnung der volle Betrag ab dem ersten Termin? @param {any} rx @param {string | null} [sector] */
export function volleMengeAbErstemTermin(rx, sector = null) {
  return VOLLE_MENGE.has(sollBereich(rx, sector));
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient<any>} supabase
 * @param {string} id @param {string} tenantId
 * @returns {Promise<any | null>} null = gibt es bei diesem Mandanten nicht
 */
export async function ladeVerordnungFuerSoll(supabase, id, tenantId) {
  let { data, error } = await supabase.from('prescriptions').select(SOLL_FELDER)
    .eq('id', id).eq('owner_id', tenantId).maybeSingle();
  if (error && istFehlendeSchienenSpalte(error)) {
    ({ data, error } = await supabase.from('prescriptions').select(SOLL_FELDER_OHNE_SCHIENEN)
      .eq('id', id).eq('owner_id', tenantId).maybeSingle());
  }
  wirf(error, 'Verordnung');
  return data || null;
}

/**
 * Fehlt für eine Ergo- oder Logo-Verordnung der Vertragspreis? Dann darf weder ein Beleg über 0 €
 * entstehen noch ohne Obergrenze kassiert werden. Physio und Podologie: immer false, dort bleibt
 * das bisherige Verhalten. Logo rechnet nur Erbrachtes, deshalb zählen dort auch die verordneten
 * Positionen.
 * @param {ZuzahlungSoll} soll @param {any} rx @param {string | null} [sector]
 */
export function preisFehltErgoLogo(soll, rx, sector = null) {
  const bereich = fachbereichDerVerordnung(rx, sector);
  if (bereich !== 'ergo' && bereich !== 'logo') return false;
  if (soll.unbekannt) return true;
  if (bereich === 'ergo' || soll.totals.befreiungsgrund) return false;
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items.filter((/** @type {any} */ it) => it?.einheiten != null) : [];
  const codes = items.length ? items.map((/** @type {any} */ it) => it.code || it.position) : [rx?.heilmittel_position];
  return codes.some((/** @type {any} */ c) => !c || !findeBereichPosition(bereich, String(c)));
}

/**
 * Preis + Zuzahlung je Leistungszeile an ihrem eigenen Leistungsdatum (O-97).
 * @param {any} rx
 * @param {{ podo: boolean, sitzungen: Array<any> }} erbracht
 *   `podo` sagt, woher die Behandlungen stammen (podologie_behandlungen) — nur das macht sie zur Podologie, nicht der Sektor
 * @param {string | null | undefined} sector  Sektor der Praxis; gilt nur, wenn die Verordnung keinen Bereich trägt
 */
export function loeseSitzungenAuf(rx, erbracht, sector) {
  const bereich = erbracht.podo ? 'podo' : fachbereichDerVerordnung(rx, sector);
  const abrechnungscode = abrechnungscodeFuerBereich(bereich);
  return erbracht.sitzungen.map((s) => {
    // Leistungsdatum in Europe/Berlin wie die Kassendatei — done_at.slice(0,10) ist UTC: eine Sitzung am
    // 01.01. 00:00–01:00 bekäme sonst auf dem Beleg den Preis des Vorjahres, in der Kassendatei den neuen.
    const datum = s.done_at ? berlinHeute(new Date(s.done_at)) : (rx.ausstellungsdatum || berlinHeute());
    const { preis_eur, zuzahlung_eur, position_frei, katalogPosition } = resolvePreis({
      bereich,
      code: s.code,
      datum,
      verordnungsdatum: rx.ausstellungsdatum || null,
      abrechnungscode,
      blanko: rx.is_blanko,
      rezeptart: rx.rezeptart,
      betrag_eur: s.betrag_eur ?? null,
    });
    const katalogText = /** @type {{ label?: string } | null} */ (katalogPosition)?.label || '';
    const code = /** @type {{ hpnr?: string } | null} */ (katalogPosition)?.hpnr || s.code;
    // Podologie: Bezeichnung je HPNR aus dem Katalog, nicht das Heilmittel der Verordnung (canli-test 10.10.2026).
    const label = erbracht.podo || (s.art && s.art !== 'vorrangig') ? katalogText : '';
    return { session: s, code, preis_eur, zuzahlung_eur, position_frei, label, gefunden: !!katalogPosition };
  });
}

/** @param {any} rx @returns {Array<{ einheiten: number, jeSitzung: number }>} */
function verordnetePosten(rx) {
  const items = Array.isArray(rx?.heilmittel_items) ? rx.heilmittel_items : [];
  if (items.some((/** @type {any} */ it) => it && typeof it === 'object' && it.einheiten != null)) {
    return items.map((/** @type {any} */ it) => ({ einheiten: Number(it?.einheiten) || 0, jeSitzung: it?.doppelbehandlung ? 2 : 1 }));
  }
  return [{ einheiten: Number(rx?.vorrangig_einheiten) || Number(rx?.anzahl_einheiten) || 0, jeSitzung: rx?.doppelbehandlung ? 2 : 1 }];
}

/**
 * Erbrachte Sitzungen plus die noch ausstehenden bis zur verordneten Menge.
 *
 * Datum der ausstehenden: gebuchter Termin → Termindatum; ohne Termin → erster Behandlungstag, nie „heute",
 * solange einer bekannt ist (gkv-302: sonst wanderte der Betrag über den Jahreswechsel mit dem Kalender).
 * Hausbesuch: wie der Termin sagt; ohne Termin wie die Verordnung.
 *
 * @param {any} rx @param {string} heute JJJJ-MM-TT @param {unknown} [bereich] Fachbereich, wenn die Verordnung selbst keinen trägt
 * @returns {{ sitzungen: any[], erbrachteEinheiten: number, verordneteEinheiten: number, abrechenbareEinheiten: number, erreichbareEinheiten: number, sperre?: import('../../lib/ergo-gueltigkeit.js').Sperre, verfallen?: number }}
 *   abrechenbareEinheiten: Erbrachtes, das die Kasse bezahlt; nur Ergotherapie zieht je Heilmittel ab, was darüber liegt
 *   erreichbareEinheiten: abrechenbares Erbrachtes und was noch geplant werden kann. In der Ergotherapie eine weniger als
 *   zulässig, wenn die letzte Einheit keinen ganzen Doppeltermin ergibt (5 zulässig von 6: zwei Termine, vier Einheiten);
 *   sonst wartete die Verordnung ewig darauf und die Praxis kassierte sie mit (E6e, Korrektur 2)
 */
export function mitAusstehendenSitzungen(rx, heute, bereich = rx?.therapie_bereich) {
  const alle = rx?.prescription_sessions || [];
  const erbracht = alle.filter((/** @type {any} */ s) => s.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => (a.done_at || '').localeCompare(b.done_at || ''));
  const termine = alle.filter((/** @type {any} */ s) => s.status === 'planned' && s.bookings?.start_time
      && !['cancelled', 'no_show'].includes(s.bookings.status))
    .sort((/** @type {any} */ a, /** @type {any} */ b) => a.bookings.start_time.localeCompare(b.bookings.start_time));

  const posten = verordnetePosten(rx);
  const rest = posten.map(p => p.einheiten);
  /** @param {number} i @param {number} [je] */
  const verbrauche = (i, je = posten[i].jeSitzung) => { const n = Math.min(je, rest[i]); rest[i] -= n; return n; };
  let erbrachteEinheiten = 0, abrechenbareEinheiten = 0;
  // `heute` sperrt auch, was niemand mehr rechtzeitig erbringen kann (ergo-gueltigkeit.js).
  // Nach einer Sperre (Pause, Entlassfrist) kommt nichts Abrechenbares mehr hinzu: Verfallenes zählt als erbracht, Ausstehendes entfällt.
  const { gesperrt, sperre } = sperreErgo(rx, erbracht, String(bereich ?? ''), heute);
  const verfallen = new Set(gesperrt);
  // 6 + 4 erbracht bei zulässig 5 + 5 sind 9 abrechenbare Einheiten, nicht 10 (Ergotherapie, E6e Korrektur 1).
  const frei = bereich === 'ergo' ? [...(mengenDeckel(rx, 'ergo')?.zeilen || [])] : [];
  for (const s of erbracht) {
    const i = posten.length > 1 ? Number(s.heilmittel_index ?? 0) : 0;
    if (!(rest[i] > 0)) continue;   // ungültiger Index/Übermenge: physioLeistungszeilen meldet es
    const n = verbrauche(i, s.altsystem ? 1 : undefined), zahlt = verfallen.has(s) ? 0 : Math.min(n, frei[i] ?? n);
    erbrachteEinheiten += n; abrechenbareEinheiten += zahlt;
    if (i in frei) frei[i] -= zahlt;
  }
  const verordneteEinheiten = posten.reduce((sum, p) => sum + p.einheiten, 0);
  if (sperre) return { sitzungen: erbracht, erbrachteEinheiten, verordneteEinheiten, abrechenbareEinheiten, erreichbareEinheiten: abrechenbareEinheiten, sperre, verfallen: verfallen.size };
  // Gekürzte Doppelbehandlung: nur noch ganze Doppeltermine, gleich wie `zeilenTermine` in module/sitzung-abgleich.js.
  rest.forEach((n, i) => { if (i in frei && posten[i].jeSitzung === 2 && frei[i] < n) rest[i] = Math.floor(frei[i] / 2) * 2; });
  const erreichbareEinheiten = abrechenbareEinheiten + rest.reduce((sum, n, i) => sum + Math.min(n, frei[i] ?? n), 0);

  const ersterTag = ersterBehandlungstagAus(erbracht.map((/** @type {any} */ s) => s.done_at))
    || ersterBehandlungstagAus(termine.map((/** @type {any} */ s) => s.bookings.start_time)) || heute;
  let ergaenzendRest = rx?.ergaenzend_position
    ? (Number(rx.ergaenzend_einheiten) || verordneteEinheiten) - erbracht.filter((/** @type {any} */ s) => s.ergaenzend_erbracht).length
    : 0;

  /** @type {any[]} */
  const ausstehend = [];
  /** @param {number} index @param {string} datum @param {boolean} hausbesuch @param {boolean} [ohneTermin] */
  const ergaenze = (index, datum, hausbesuch, ohneTermin = false) => {
    verbrauche(index);
    ausstehend.push({
      id: `geplant:${ausstehend.length + 1}`, done_at: datum, heilmittel_index: index, geplant: true,
      ergaenzend_erbracht: ergaenzendRest-- > 0, bookings: { hausbesuch }, ohneTermin,
    });
  };
  for (const t of termine) {
    const i = posten.length > 1 ? Number(t.heilmittel_index ?? 0) : 0;
    if (rest[i] > 0) ergaenze(i, t.bookings.start_time, !!t.bookings.hausbesuch);
  }
  for (let i = 0; i < posten.length; i++) while (rest[i] > 0) ergaenze(i, ersterTag, !!rx?.hausbesuch, true);

  return { sitzungen: [...erbracht, ...ausstehend], erbrachteEinheiten, verordneteEinheiten, abrechenbareEinheiten, erreichbareEinheiten };
}

/**
 * Steht fest, dass die Serie nicht weitergeht? Dann zählt nur Erbrachtes.
 * Kein Abbruch: abgelaufene Gültigkeit, Pause, Absage, automatisches „bereit" (gkv-302 13.12.2026).
 * @param {any} rx @param {string | null} korrekturGrund @param {boolean} unvollstaendig
 */
function istAbgebrochen(rx, korrekturGrund, unvollstaendig) {
  if (korrekturGrund === 'abbruch' || rx?.status === 'cancelled') return true;
  const st = rx?.abrechnung_status;
  if (st && st !== 'bereit') return true;                                          // steckt in einer Abrechnung
  if (rx?.extern_abgerechnet_am) return unvollstaendig;                            // extern abgerechnet = beendet (0181)
  return st === 'bereit' && !!rx?.abrechnung_status_manuell_am && unvollstaendig;  // von Hand vorzeitig freigegeben
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient<any>} supabase
 * @param {string} rxId @param {string} tenantId
 */
async function ladeVorrangquellen(supabase, rxId, tenantId) {
  const [zeilen, korrekturen, guthaben] = await Promise.all([
    supabase.from('abrechnung_zeile')
      .select('zuzahlung_eur, created_at, abrechnung:abrechnung_id (betriebsart, verarbeitungskennzeichen, status)')
      .eq('owner_id', tenantId).eq('prescription_id', rxId).order('created_at', { ascending: false }),
    supabase.from('zuzahlung_korrekturen')
      .select('alt_betrag_eur, neu_betrag_eur, grund_code, erfasst_am')
      .eq('owner_id', tenantId).eq('prescription_id', rxId).order('erfasst_am', { ascending: false }),
    supabase.from('zuzahlung_guthaben').select('betrag_eur')
      .eq('owner_id', tenantId).eq('quelle_prescription_id', rxId),
  ]);
  wirf(zeilen.error, 'Abrechnungszeilen');
  wirf(korrekturen.error, 'Zuzahlungskorrekturen');
  wirf(guthaben.error, 'Guthaben');
  return ordneVorrangquellen(zeilen.data || [], korrekturen.data || [], guthaben.data || []);
}

/**
 * Welche gespeicherte Quelle gilt? Rein; `zeilen` und `korr` neueste zuerst.
 * @param {any[]} zeilen @param {any[]} korr @param {any[]} guthaben
 */
function ordneVorrangquellen(zeilen, korr, guthaben) {
  const zeile = zeilen.find((/** @type {any} */ z) => verordnungFestschreiben(z.abrechnung?.betriebsart)
    && z.abrechnung.verarbeitungskennzeichen !== '03' && !['verworfen', 'rejected'].includes(z.abrechnung.status));
  return {
    zeile: zeile || null,
    korrektur: korr.find((/** @type {any} */ k) => k.grund_code !== 'guthaben_verrechnung') || null,
    verrechnet: verrechnetesGuthaben(korr),
    guthaben: r2(guthaben.reduce((/** @type {number} */ s, /** @type {any} */ g) => s + Number(g.betrag_eur || 0), 0)),
  };
}

/**
 * @typedef {object} ZuzahlungSoll
 * @property {'abrechnung'|'korrektur'|'verordnet'|'erbracht'|'keine_gesetzliche'} quelle  keine_gesetzliche: Privat-/Selbstzahler-/BG-Verordnung
 * @property {boolean} volleMenge    Fachbereich mit vollem Betrag ab dem ersten Termin
 * @property {number} soll           Zuzahlung dieser Verordnung
 * @property {number} abzug          Altsystem + verrechnetes Guthaben (schon gezahlt)
 * @property {number} forderung      soll − abzug: höchstens so viel darf die Kasse buchen
 * @property {number} guthaben       aus dieser Verordnung entstandenes Guthaben
 * @property {number} einheiten
 * @property {boolean} unbekannt     eine Position steht nicht im Katalog — der Live-Betrag trägt nicht
 * @property {string | null} [sperreHinweis]  Ergotherapie: warum die Kasse den Rest oder die ganze Verordnung nicht mehr annimmt
 * @property {{ podo: boolean, sitzungen: any[] }} erbracht
 * @property {Array<ReturnType<typeof loeseSitzungenAuf>[number] & { tag_frei: boolean }>} zeilen  tag_frei: an diesem Tag befreit oder unter 18
 * @property {any} totals            wie calcAbrechnungsfallZuzahlung, gesZuzahlung = soll
 */

/**
 * @param {{ supabase: import('@supabase/supabase-js').SupabaseClient<any>, rx: any, tenantId: string, sector?: string | null, heute?: string }} p
 *   rx: `ladeVerordnungFuerSoll` oder `*` mit `prescription_sessions(SOLL_SITZUNGSFELDER)` und `leads(geburtsdatum)`
 * @returns {Promise<ZuzahlungSoll>}
 */
export async function ermittleZuzahlungSoll({ supabase, rx, tenantId, sector = null, heute = berlinHeute() }) {
  const vorrang = volleMengeAbErstemTermin(rx, sector)
    ? await ladeVorrangquellen(supabase, rx.id, tenantId)
    : OHNE_VORRANG;
  await haengeBefreiungenAn(supabase, tenantId, [rx]);
  haltBeiGeldsperre(rx, sector);   // vor den Leistungszeilen: die Sperre ist die Ursache
  return berechneZuzahlungSoll({ rx, vorrang, erbracht: await ladeErbrachteSitzungen({ supabase, rx, tenantId, sector }), sector, heute });
}

/**
 * Das Soll vieler Verordnungen mit wenigen Abfragen (offene Posten, Auswertung). Dieselbe Rechnung wie
 * `ermittleZuzahlungSoll`; eine nicht berechenbare Verordnung liefert `null` statt die ganze Liste zu kippen.
 *
 * @param {{ supabase: import('@supabase/supabase-js').SupabaseClient<any>, rxs: any[], tenantId: string, sector?: string | null, heute?: string }} p
 *   rxs: Zeilen mit `SOLL_FELDER`
 * @returns {Promise<Map<string, ZuzahlungSoll | null>>}
 */
export async function ermittleZuzahlungSollStapel({ supabase, rxs, tenantId, sector = null, heute = berlinHeute() }) {
  /** @param {string} tabelle @param {string} felder @param {string} spalte @param {string[]} ids @param {boolean} [ohneStorno] */
  const gesammelt = async (tabelle, felder, spalte, ids, ohneStorno = false) => {
    /** @type {Map<string, any[]>} */
    const map = new Map();
    const daten = await inBloecken(ids, (teil, von, bis) => {
      let q = supabase.from(tabelle).select(felder).eq('owner_id', tenantId).in(spalte, teil);
      if (ohneStorno) q = q.is('storniert_am', null);
      return q.order('id', { ascending: true }).range(von, bis);
    });
    for (const z of daten) {
      const liste = map.get(z[spalte]);
      if (liste) liste.push(z); else map.set(z[spalte], [z]);
    }
    return map;
  };
  const vorrangIds = rxs.filter((r) => volleMengeAbErstemTermin(r, sector)).map((r) => r.id);
  const podoIds = rxs.filter((r) => r.therapie_bereich === 'podo').map((r) => r.id);
  const [zeilen, korrekturen, guthaben, behandlungen] = await Promise.all([
    gesammelt('abrechnung_zeile', 'id, prescription_id, zuzahlung_eur, created_at, abrechnung:abrechnung_id (betriebsart, verarbeitungskennzeichen, status)', 'prescription_id', vorrangIds),
    gesammelt('zuzahlung_korrekturen', 'id, prescription_id, alt_betrag_eur, neu_betrag_eur, grund_code, erfasst_am', 'prescription_id', vorrangIds),
    gesammelt('zuzahlung_guthaben', 'id, quelle_prescription_id, betrag_eur', 'quelle_prescription_id', vorrangIds),
    gesammelt('podologie_behandlungen', 'id, verordnung_id, behandlungsdatum, hpnr_codes', 'verordnung_id', podoIds, true),
    haengeBefreiungenAn(supabase, tenantId, rxs),
  ]);
  /** @param {any[] | undefined} liste @param {string} feld */
  const neuesteZuerst = (liste, feld) => [...(liste || [])].sort((a, b) => String(b[feld] || '').localeCompare(String(a[feld] || '')));

  /** @type {Map<string, ZuzahlungSoll | null>} */
  const ergebnis = new Map();
  for (const rx of rxs) {
    try {
      const vorrang = volleMengeAbErstemTermin(rx, sector)
        ? ordneVorrangquellen(neuesteZuerst(zeilen.get(rx.id), 'created_at'), neuesteZuerst(korrekturen.get(rx.id), 'erfasst_am'), guthaben.get(rx.id) || [])
        : OHNE_VORRANG;
      const erbracht = rx.therapie_bereich === 'podo'
        ? { podo: true, sitzungen: flacheBehandlungen(behandlungen.get(rx.id)) }
        : erbrachteAusSitzungen(rx, sector);
      ergebnis.set(rx.id, berechneZuzahlungSoll({ rx, vorrang, erbracht, sector, heute }));
    } catch (e) {
      // Nur fachliche Widersprüche in EINER Verordnung (422). Programmfehler sollen laut scheitern.
      if (/** @type {any} */ (e)?.status !== 422) throw e;
      ergebnis.set(rx.id, null);
    }
  }
  return ergebnis;
}

const OHNE_VORRANG = { zeile: null, korrektur: null, verrechnet: 0, guthaben: 0 };

/**
 * Zuzahlung der Leistungszeilen: Preise, Befreiung je Tag, Verordnungsblatt. Auch die Zuzahlungskorrektur der
 * Ergotherapie rechnet hiermit, damit Soll und Erstattung nicht auseinanderlaufen.
 * @param {{ rx: any, erbracht: { podo: boolean, sitzungen: any[] }, sector: string | null, heute: string }} p
 */
export function rechneLeistungszeilen({ rx, erbracht, sector, heute }) {
  // Befreiung und Alter je Leistungstag, wie in der Kassendatei (tagesstatus.js). Ausstehendes trägt den Status von
  // heute: ob der Patient im nächsten Jahr befreit ist, steht erst dann fest (Verträge § 8: erneut prüfen).
  const grundAm = befreiungsgrundJeTag(rx, rx.leads?.geburtsdatum);
  const grundDer = (/** @type {any} */ s) => grundAm((!s.geplant && kalendertag(s.done_at)) || heute);
  const zeilen = loeseSitzungenAuf(rx, erbracht, sector)
    .map((z) => ({ ...z, tag_frei: grundDer(z.session) !== null }));
  const behandelt = erbracht.sitzungen.filter((/** @type {any} */ s) => s.art !== 'schiene');
  const geleistet = ersterBehandlungstagDerVerordnung(rx, behandelt.filter(s => !(/** @type {any} */ (s)).geplant).map(s => s.done_at), heute);
  const alleFrei = zeilen.length ? zeilen.every(z => z.tag_frei || z.session.art === 'schiene') : grundAm(heute) !== null;
  const live = /** @type {any} */ (calcAbrechnungsfallZuzahlung({
    sessions: zeilen.map(({ preis_eur, zuzahlung_eur, position_frei, tag_frei }) => ({
      preis_eur, zuzahlung_eur_position: (tag_frei || position_frei) ? 0 : zuzahlung_eur, position_frei: tag_frei || position_frei,
    })),
    // Blattgebühr 10/15 € (#415): erster Behandlungstag, sonst der erste geplante
    ersterBehandlungstag: geleistet || ersterBehandlungstagAus(behandelt.map(s => s.done_at)),
    // Die Pauschale hängt an der Verordnung, nicht an der Position — wie dta/builder.js.
    pauschaleFrei: grundAm(geleistet || heute) !== null,
    verordnung_zuzahlungsfrei: alleFrei,
  }));
  if (alleFrei) live.befreiungsgrund = zeilen.length ? grundDer(zeilen[0].session) : grundAm(heute);
  return { zeilen, live };
}

/**
 * Brutto und Zuzahlung, wie sie in der Kassendatei stehen: nur Erbrachtes, ohne Korrektur von Hand. Der Anspruch
 * an den Patienten (`soll`) kann davon abweichen — volle verordnete Menge oder ein korrigierter Betrag.
 * Befreiungen müssen an `rx` hängen (ermittleZuzahlungSoll erledigt das). Rein, ohne Datenbank.
 *
 * Hält die Kassendatei bei Zuzahlung, LHB/BVB-Kreuz oder Höchstmenge mit 422 an, gibt es keinen Betrag: `dateiGrund` trägt ihren Satz
 * (E6d, Korrektur 1). Andere Sperren der Datei (z. B. offenes Entlassmerkmal) ändern keinen Betrag und stehen in der Vorprüfung.
 * @param {{ rx: any, sector: string | null, heute?: string }} p
 * @returns {{ datei: { brutto: number, zuzahlung: number } | null, dateiGrund: string | null, dateiCode?: string, dateiHinweise?: string[] }}
 *   beide null: nichts erbracht oder eine Position ohne Preis. Nur Physio über der Höchstmenge: `dateiCode` der Sperre, `dateiHinweise`
 *   mit offenen Punkten, die nicht sperren
 */
export function betraegeDerKassendatei({ rx, sector, heute = berlinHeute() }) {
  const erbracht = erbrachteAusSitzungen(rx, sector);
  if (!erbracht.sitzungen.length) return { datei: null, dateiGrund: null };
  const geburtsdatum = rx.leads?.geburtsdatum ?? null;
  const fertig = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => new Date(a.done_at).getTime() - new Date(b.done_at).getTime());
  /** @type {string[]} */
  let hinweise = [];
  try {
    // Reihenfolge wie in mapPrescriptionToDtaShape: Bei mehreren offenen Fragen nennen beide dieselbe zuerst.
    const bereich = fachbereichDerVerordnung(rx, sector);
    if (bereich === 'ergo') haltBeiLaufenderBlanko(rx);
    if (bereich === 'ergo') haltBeiSchienen({ rx, fertig, heute });
    zuzahlungFuerKassendatei({ rx, geburtsdatum, tage: abrechenbareTage(rx, fertig, bereich) });
    haltBeiKreuzOhneAnspruch({ rx, bereich, geburtsdatum });
    if (bereich === 'ergo') haltBeiHoechstmengeErgo({ rx, zeilen: leistungszeilenVorDeckelErgo(rx, fertig), geburtsdatum });
    if (bereich === 'physio') hinweise = haltBeiHoechstmengePhysio({ rx, zeilen: verordneteLeistungszeilen(rx, fertig, bereich), geburtsdatum });
  } catch (e) {
    const fehler = /** @type {any} */ (e);
    if (fehler?.status !== 422) throw e;
    return { datei: null, dateiGrund: fehler.message, ...(PHYSIO_MENGENSPERREN.has(fehler.code) ? { dateiCode: fehler.code } : {}) };
  }
  // Schienen stehen nur in der Datei: zuzahlungsfrei und kein Behandlungstag (codes/ergo-schienen-zeilen.js).
  /** @type {any[]} */
  const inDatei = [...erbracht.sitzungen];
  if (fachbereichDerVerordnung(rx, sector) === 'ergo') {
    for (const z of schienenZeilen(rx)) for (let i = 0; i < z.anzahl; i++) inDatei.push({ id: `${z.id}:${i}`, done_at: z.done_at, code: z.code, art: z.art, betrag_eur: z.betrag_eur });
  }
  let gerechnet;
  try { gerechnet = rechneLeistungszeilen({ rx, erbracht: { podo: erbracht.podo, sitzungen: inDatei }, sector, heute }); } catch (e) {
    if (/** @type {any} */ (e)?.code !== 'PREIS_NICHT_FESTGELEGT') throw e;
    return { datei: null, dateiGrund: /** @type {Error} */ (e).message };
  }
  const { zeilen, live } = gerechnet;
  // Nur Ergotherapie: Dort entscheidet die Zahl der Anwesenden über die Position (Gruppe oder Einzel).
  const dateiPositionen = fachbereichDerVerordnung(rx, sector) !== 'ergo' ? [] : [...new Set(zeilen.filter((z) => !z.session.art || z.session.art === 'vorrangig').map((z) => z.code).filter(Boolean))];
  return { datei: zeilen.some((z) => !z.gefunden) ? null : { brutto: live.brutto, zuzahlung: live.gesZuzahlung }, dateiGrund: null,
    ...(dateiPositionen.length ? { dateiPositionen } : {}),
    ...(hinweise.length ? { dateiHinweise: hinweise } : {}) };
}

/**
 * Preis und Befreiung der Zeilen aus dem alten System an einem beliebigen Tag, für `pruefeAltsystemStand`.
 * @param {any} rx @param {{ podo: boolean, sitzungen: any[] }} erbracht @param {string | null} sector
 * @returns {(tag: string) => { stand: string, ohnePreis: boolean }}
 */
export function staendeDerAltenZeilen(rx, erbracht, sector) {
  const alte = erbracht.sitzungen.filter((s) => s.altsystem);
  const grundAm = befreiungsgrundJeTag(rx, rx.leads?.geburtsdatum);
  const bereich = fachbereichDerVerordnung(rx, sector);
  return (tag) => ({
    stand: JSON.stringify([grundAm(tag) !== null, ...loeseSitzungenAuf(rx, { podo: false, sitzungen: alte.map((s) => ({ ...s, done_at: tag })) }, sector)
      .map((z) => [z.preis_eur, z.zuzahlung_eur, z.position_frei])]),
    // Vor dem ältesten Preisfenster liefert der Katalog ersatzweise den neuen Preis.
    ohnePreis: bereich !== 'podo' && alte.some((s) => findeBereichPosition(bereich, String(s.code), abrechnungscodeFuerBereich(bereich), tag)?.ausserhalb_preisfenster),
  });
}

/** Ergo- und Logo-Sperren gegenüber der Kasse, mit 422. Privat und BG sind nicht betroffen. @param {any} rx @param {string | null} sector */
function haltBeiGeldsperre(rx, sector) {
  const sperre = hatGesetzlicheZuzahlung(rx) ? ergoGeldsperre(rx, sector) : null;
  if (sperre) throw Object.assign(new Error(sperre.message), { status: 422, code: sperre.code });
}

/**
 * Die Rechnung selbst: rein, ohne Datenbank.
 * @param {{ rx: any, vorrang: ReturnType<typeof ordneVorrangquellen>, erbracht: { podo: boolean, sitzungen: any[] }, sector: string | null, heute: string }} p
 * @returns {ZuzahlungSoll}
 */
function berechneZuzahlungSoll({ rx, vorrang, erbracht, sector, heute }) {
  // Privat-, Selbstzahler- und BG-Verordnungen tragen keine gesetzliche Zuzahlung — sie werden per Rechnung
  // abgerechnet (gkv-302 16.12.2026). Vor den Vorrangquellen, sonst gewänne eine ältere Korrektur.
  if (!hatGesetzlicheZuzahlung(rx)) {
    const abzug = zuzahlungAbzug(rx, vorrang.verrechnet);
    return {
      quelle: 'keine_gesetzliche', volleMenge: false, soll: 0, abzug, forderung: 0, guthaben: vorrang.guthaben, einheiten: 0,
      unbekannt: false, erbracht, zeilen: [],
      totals: { brutto: 0, netto: 0, gesZuzahlung: 0, prozZuzahlung: 0, pauschZuzahlung: 0, befreiungsgrund: null },
    };
  }
  // Auch ohne erbrachte Sitzung: eine gesperrte Verordnung (Ergo, Logo-Blanko) hat kein Soll, und eine ältere Korrektur gibt keins frei.
  haltBeiGeldsperre(rx, sector);
  const mitAlten = mitAltsystemSitzungen(rx);
  if (mitAlten !== rx) { rx = mitAlten; erbracht = erbrachteAusSitzungen(rx, sector); }
  const volleMenge = volleMengeAbErstemTermin(rx, sector);
  let einheiten = erbracht.sitzungen.length;
  let voll = false;
  /** @type {string | null} */
  let sperreHinweis = null;
  if (volleMenge && istErgoBlankoVerordnung(rx)) {
    // Bis zum Ende der Behandlung gilt der Therapieplan, danach das Erbrachte; der Unterschied wird erstattet oder nachgefordert (§ 3 Abs. 2).
    const fertig = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done');
    const { sperre: ende, gesperrt } = sperreErgo(rx, fertig, 'ergo', heute);
    if (ende && !vorrang.zeile && (gesperrt.length || !istBlankoBeendet(rx))) sperreHinweis = sperrSatz(ende);
    const plan = vorrang.zeile || ende || istBlankoBeendet(rx) || istAbgebrochen(rx, vorrang.korrektur?.grund_code || null, true) ? null
      : blankoPlanZeilen(rx, blankoErsterTag(rx, heute));
    // Schon mehr erbracht als geplant: Dann zählt das Erbrachte.
    const ohneAnalyse = (/** @type {any[]} */ z) => z.filter((x) => x.art !== 'analyse');
    if (plan && ohneAnalyse(plan).length >= ohneAnalyse(erbracht.sitzungen).length) {
      // Eine erbrachte Analyse zählt auch, wenn der Plan sie nicht vorsah.
      const sitzungen = plan.some((z) => z.art === 'analyse') ? plan : [...plan, ...erbracht.sitzungen.filter((z) => z.art === 'analyse')];
      erbracht = { podo: false, sitzungen }; einheiten = plan.length; voll = true;
    }
  } else if (volleMenge) {
    const bereich = fachbereichDerVerordnung(rx, sector);
    const plan = mitAusstehendenSitzungen(rx, heute, bereich);
    // Über der Höchstmenge ist nach den zulässigen Einheiten Schluss: 10 von 12 bei SB1 sind vollständig (Ergotherapie, E6e).
    const alle = bereich === 'ergo' ? plan.erreichbareEinheiten : mengenDeckel(rx, bereich)?.max ?? plan.verordneteEinheiten;
    const unvollstaendig = plan.abrechenbareEinheiten < alle;
    // Vollständig erbracht: Dass danach kein Termin mehr folgt, ist keine zu lange Pause.
    const allesErbracht = plan.erbrachteEinheiten >= plan.verordneteEinheiten && !plan.verfallen;
    if (plan.sperre && !vorrang.zeile && !allesErbracht) sperreHinweis = sperrSatz(plan.sperre);
    // Nach einer Sperre gibt es keine volle Menge mehr: Es zählt, was die Kasse vom Erbrachten bezahlt.
    voll = !vorrang.zeile && !plan.sperre && !istAbgebrochen(rx, vorrang.korrektur?.grund_code || null, unvollstaendig);
    einheiten = voll ? alle : Math.min(alle, plan.abrechenbareEinheiten);
    if (voll && unvollstaendig) {
      /** @type {any[]} */
      const sitzungen = [];
      for (const z of physioLeistungszeilen(rx, plan.sitzungen, bereich)) {
        for (let i = 0; i < z.anzahl; i++) {
          sitzungen.push({ id: i ? `${z.id}:${i + 1}` : z.id, done_at: z.done_at, code: z.code, art: z.art,
            ...(/** @type {any} */ (z.session).geplant ? { geplant: true } : {}), ...(z.session.altsystem ? { altsystem: true } : {}) });
        }
      }
      erbracht = { podo: false, sitzungen };
    }
  }

  const { zeilen, live } = rechneLeistungszeilen({ rx, erbracht, sector, heute });

  const fest = vorrang.zeile ? vorrang.zeile.zuzahlung_eur : vorrang.korrektur?.neu_betrag_eur;
  // Befreit oder unter 18 schlägt eine ältere Korrektur, nicht aber das, was die Kasse schon abgezogen hat.
  const gilt = fest != null && (vorrang.zeile || !live.befreiungsgrund);
  if (!gilt && !live.befreiungsgrund) pruefeAltsystemStand(rx, staendeDerAltenZeilen(rx, erbracht, sector));
  const soll = r2(gilt ? fest : live.gesZuzahlung);
  const abzug = zuzahlungAbzug(rx, vorrang.verrechnet);
  return {
    quelle: gilt ? (vorrang.zeile ? 'abrechnung' : 'korrektur') : voll ? 'verordnet' : 'erbracht',
    volleMenge, sperreHinweis, soll, abzug, forderung: Math.max(0, r2(soll - abzug)), guthaben: vorrang.guthaben, einheiten,
    unbekannt: !gilt && !live.befreiungsgrund && zeilen.some(z => !z.gefunden && !z.tag_frei),
    erbracht, zeilen,
    totals: { ...live, gesZuzahlung: soll, ...(gilt && soll !== live.gesZuzahlung ? { anpassung: r2(soll - live.gesZuzahlung) } : {}) },
  };
}

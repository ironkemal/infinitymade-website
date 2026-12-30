/**
 * Analyse des ergotherapeutischen Bedarfs (54002 nach § 125, 54003 nach § 125a, Scheibe E6b).
 *
 * Warum: Sie wird zusätzlich zur Behandlung abgerechnet, verbraucht aber keine verordnete Einheit. Sie steht deshalb in
 * `prescription_diagnostik` und nicht bei den Einheiten. 54002: je Verordnungsfall einmal, bei Therapiebeginn im Rahmen der
 * ersten Verordnung (Anlage 1 § 125). 54003: je Blankoverordnung einmal bei Therapiebeginn (Anlage 2 § 125a).
 * Praxura erinnert, hakt aber nie selbst an: Ob sie stattgefunden hat, weiß nur die Praxis.
 * Zuerst benutzt: booking/sitzung-abschliessen.js, billing/codes/physio-leistungszeilen.js.
 */
import { altsystemEinheiten } from './altsystem-vermerk.js';
import { berlinHeute } from './berlin-tag.js';
import { istErgoBlankoVerordnung } from './ergo-blanko-behandlung.js';
import { gleicherFall, istAusgestellt, istKassenVerordnung, verordnungsfall } from './ergo-gueltigkeit.js';

/** Eingebettete Lesespalten für jede Abfrage, aus der Geld gerechnet wird. */
export const DIAGNOSTIK_FELDER = 'diagnostik:prescription_diagnostik(id,art,status,done_at)';

const tagVon = (/** @type {any} */ s) => (s?.done_at && !Number.isNaN(Date.parse(s.done_at)) ? berlinHeute(new Date(s.done_at)) : null);

/** Erbrachte Analyse der Verordnung oder null. @param {any} rx */
const erbrachteAnalyse = (rx) => (Array.isArray(rx?.diagnostik) ? rx.diagnostik : []).find((/** @type {any} */ d) => d?.art === 'analyse' && d.status === 'done' && d.done_at) || null;

/**
 * Abrechnungszeile der Analyse, höchstens eine. Ohne einen abrechenbaren Termin entsteht keine.
 * @param {any} rx  mit `diagnostik` @param {any[]} sessions  abrechenbare erbrachte Termine
 * @returns {any[]}
 */
export function analyseZeilen(rx, sessions) {
  const a = erbrachteAnalyse(rx);
  if (!a || !istKassenVerordnung(rx)) return [];
  const erbracht = (sessions || []).filter((s) => !s.geplant && tagVon(s)).sort((x, y) => String(x.done_at).localeCompare(String(y.done_at)));
  if (!erbracht.length) return [];
  const tag = /** @type {string} */ (tagVon(a)), beginn = /** @type {string} */ (tagVon(erbracht[0]));
  if (beginn < tag) {
    throw Object.assign(new Error(`Die Analyse steht am ${tag.split('-').reverse().join('.')}, die Behandlung begann aber schon am ${beginn.split('-').reverse().join('.')}. Abrechenbar ist sie nur bei Therapiebeginn. `
      + 'Bitte den Abschluss des Termins mit der Analyse zurücknehmen und ohne Analyse neu abschließen.'), { status: 422, code: 'ERGO_ANALYSE_NICHT_BEI_BEGINN' });
  }
  const session = erbracht.find((s) => tagVon(s) === tag) || { id: `analyse:${a.id}`, done_at: a.done_at };
  return [{ id: `analyse:${a.id}`, sessionId: session.id, done_at: a.done_at, code: istErgoBlankoVerordnung(rx) ? 'X4003' : 'X4002', anzahl: 1, art: 'analyse', session }];
}

const UMFELD_HINWEIS = 'Beratung im Umfeld (54107, 54108, 54109, 54112) und ihren Mehraufwand (59932) kann Praxura noch nicht abrechnen. Dieser Termin wird als normale Behandlung abgerechnet.';

const RX_FELDER = 'id, patient_id, arzt_id, status, therapie_bereich, rezeptart, rezept_typ, is_blanko, hausbesuch, ausstellungsdatum, diagnosegruppe, icd10, icd10_2, entlassmanagement, hinweise';

/**
 * Darf an diesem Termin eine Analyse eingetragen werden? Läuft mit dem Nutzer-Client, RLS gilt.
 * @param {{ from: (table: string) => any }} client @param {string} bookingId
 * @returns {Promise<{ moeglich: boolean, gesetzt: boolean, grund: string | null, hinweis: string | null, umfeld: string | null, position: string | null, prescriptionId: string | null, freieId: string | null }>}
 *   freieId: Vormerkung, deren Termin abgesagt wurde. Sie zieht an den neuen Termin um, sonst bliebe die Analyse für immer blockiert
 *   umfeld: Hausbesuch ohne Verordnung nach § 125. Vermutlich eine Beratung im Umfeld, die Praxura noch nicht erfasst
 */
export async function leseAnalyseStand(client, bookingId) {
  /** @type {string | null} */ let umfeld = null;
  const nein = (/** @type {string | null} */ grund, mehr = {}) => ({ moeglich: false, gesetzt: false, grund, hinweis: null, umfeld, position: null, prescriptionId: null, freieId: null, ...mehr });
  const daten = async (/** @type {any} */ abfrage) => { const { data, error } = await abfrage; if (error) throw error; return data || []; };
  const hier = await daten(client.from('prescription_sessions').select('prescription_id, bookings:booking_id(start_time, hausbesuch)').eq('booking_id', bookingId).neq('status', 'cancelled'));
  const ids = [...new Set(hier.map((/** @type {any} */ s) => s.prescription_id))];
  if (ids.length !== 1) return nein(null);
  const [rx] = await daten(client.from('prescriptions').select(RX_FELDER).eq('id', ids[0]));
  if (!rx || rx.therapie_bereich !== 'ergo' || !istKassenVerordnung(rx)) return nein(null);
  const blanko = istErgoBlankoVerordnung(rx), position = blanko ? '54003' : '54002';
  if (!blanko && hier[0].bookings?.hausbesuch === true && !rx.hausbesuch) umfeld = UMFELD_HINWEIS;
  const [analysen, sitzungen] = await Promise.all([
    daten(client.from('prescription_diagnostik').select('id, booking_id, status').eq('prescription_id', rx.id).eq('art', 'analyse').neq('status', 'cancelled')),
    daten(client.from('prescription_sessions').select('booking_id, done_at').eq('prescription_id', rx.id).eq('status', 'done')),
  ]);
  const eigene = analysen.find((/** @type {any} */ a) => a.booking_id === bookingId);
  const frei = eigene ? null : analysen.find((/** @type {any} */ a) => a.status === 'planned' && !a.booking_id);
  const fremde = analysen.find((/** @type {any} */ a) => a !== eigene && a !== frei);
  if (fremde && !eigene) return nein(fremde.status === 'planned' ? `Die Analyse ${position} ist schon an einem anderen Termin dieser Verordnung vorgemerkt.` : null, { position });
  const tag = berlinHeute(new Date(hier[0].bookings?.start_time ?? NaN));
  const vorher = sitzungen.some((/** @type {any} */ s) => s.booking_id !== bookingId && s.done_at && berlinHeute(new Date(s.done_at)) < tag);
  if (vorher || altsystemEinheiten(rx).some((n) => n > 0)) return nein(null, { position });
  let hinweis = null;
  if (!blanko) {
    const andere = rx.patient_id ? (await daten(client.from('prescriptions').select(RX_FELDER).eq('patient_id', rx.patient_id).eq('therapie_bereich', 'ergo').neq('id', rx.id))).filter(istKassenVerordnung) : [];
    const fall = verordnungsfall(rx, andere);
    // Eine frühere Verordnung, auf der nie behandelt wurde, hat auch keine Analyse getragen: Dann entscheidet die Praxis.
    const imFall = fall && fall.nummer > 1 ? andere.filter((/** @type {any} */ a) => istAusgestellt(a) && gleicherFall(rx, a) && a.arzt_id === rx.arzt_id && a.ausstellungsdatum >= fall.seit && a.ausstellungsdatum <= rx.ausstellungsdatum) : [];
    const behandelt = await Promise.all(imFall.map(async (/** @type {any} */ a) => altsystemEinheiten(a).some((n) => n > 0)
      || (await daten(client.from('prescription_sessions').select('id').eq('prescription_id', a.id).eq('status', 'done'))).length > 0));
    if (fall && behandelt.some(Boolean)) return nein(`Analyse ${position}: nur bei der ersten Verordnung eines Verordnungsfalls. Diese gehört zum Fall seit ${fall.seit.split('-').reverse().join('.')}.`, { position });
    const verwandt = andere.some((/** @type {any} */ a) => istAusgestellt(a) && gleicherFall(rx, a) && String(a.ausstellungsdatum) <= String(rx.ausstellungsdatum));
    if (imFall.length) hinweis = 'Im selben Verordnungsfall gibt es eine frühere Verordnung ohne Behandlung in Praxura. Bitte prüfen, ob die Analyse dort schon abgerechnet wurde.';
    else if (verwandt && (!fall || fall.unklar)) hinweis = 'Es gibt eine frühere Verordnung mit derselben Diagnose. Bitte prüfen, ob ein neuer Verordnungsfall vorliegt.';
  }
  return { moeglich: true, gesetzt: !!eigene, grund: null, hinweis, umfeld, position, prescriptionId: rx.id, freieId: frei?.id ?? null };
}

/** Ältere Praxis-Box ohne die Tabelle (Migration 0202)? @param {any} e */
export const istOhneDiagnostik = (e) => ['42P01', 'PGRST205', 'PGRST200'].includes(e?.code);

/**
 * Trägt die Analyse vor dem Abschluss ein oder nimmt sie wieder weg. Der Abschluss selbst setzt sie auf erbracht
 * (sitzung_abschliessen). @returns {Promise<{ fehler?: { status: number, body: any }, zurueck?: () => Promise<void> }>}
 * @param {{ from: (table: string) => any }} client @param {string} bookingId @param {boolean} an
 */
export async function setzeAnalyse(client, bookingId, an) {
  if (!an) {
    const { error } = await client.from('prescription_diagnostik').delete().eq('booking_id', bookingId).eq('art', 'analyse').eq('status', 'planned');
    if (error && !istOhneDiagnostik(error)) throw error;
    return {};
  }
  let stand;
  try { stand = await leseAnalyseStand(client, bookingId); } catch (e) {
    if (istOhneDiagnostik(e)) return { fehler: { status: 409, body: { code: 'UPDATE_NOETIG', error: 'Für die Analyse ist zuerst das Datenbank-Update nötig. Es wurde nichts gespeichert.' } } };
    throw e;
  }
  if (!stand.moeglich) return { fehler: { status: 422, body: { code: 'ANALYSE_NICHT_MOEGLICH', error: stand.grund || 'Die Analyse ist an diesem Termin nicht abrechenbar. Bitte das Häkchen entfernen.' } } };
  if (stand.gesetzt) return {};
  if (stand.freieId) {
    const { data, error } = await client.from('prescription_diagnostik').update({ booking_id: bookingId }).eq('id', stand.freieId).eq('status', 'planned').is('booking_id', null).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('ANALYSE_UNBESTAETIGT');
    return { zurueck: async () => { await client.from('prescription_diagnostik').update({ booking_id: null }).eq('id', stand.freieId).eq('status', 'planned'); } };
  }
  const { data, error } = await client.from('prescription_diagnostik').insert({ prescription_id: stand.prescriptionId, booking_id: bookingId, art: 'analyse', status: 'planned' }).select('id');
  if (error?.code === '23505') return { fehler: { status: 409, body: { code: 'ANALYSE_NICHT_MOEGLICH', error: 'Die Analyse ist an dieser Verordnung schon eingetragen. Bitte neu laden.' } } };
  if (error) throw error;
  const id = data?.[0]?.id;
  if (!id) throw new Error('ANALYSE_UNBESTAETIGT');
  return { zurueck: async () => { await client.from('prescription_diagnostik').delete().eq('id', id).eq('status', 'planned'); } };
}

/**
 * Ist die angekreuzte Analyse nach dem Abschluss wirklich erbracht? Zwei gleichzeitige Abschlüsse können sich die Vormerkung
 * wegnehmen. Wirft nie: Der Termin ist dann schon abgeschlossen. Zuerst benutzt: createSitzungsabschluss().
 * @param {{ from: (table: string) => any }} client @param {string} bookingId @returns {Promise<string | null>}  Warnung oder null
 */
export async function warnungOhneAnalyse(client, bookingId) {
  try {
    const { data, error } = await client.from('prescription_diagnostik').select('id').eq('booking_id', bookingId).eq('art', 'analyse').eq('status', 'done');
    if (!error && data?.length) return null;
  } catch { /* unten */ }
  return 'Der Termin ist abgeschlossen, die Analyse ist aber nicht bestätigt. Bitte den Abschluss zurücknehmen und mit Analyse neu abschließen.';
}

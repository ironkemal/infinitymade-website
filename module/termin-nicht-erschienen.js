import { emit } from './signal.js?v=20260813';
import { pruefeVerordnungsfortschritt } from './sitzungsfortschritt.js?v=20261230pp1';

/**
 * termin-nicht-erschienen.js — „Patient nicht erschienen" an EINER Stelle.
 *
 * Warum es das gibt
 * ─────────────────
 * Bis zum 14.09.2026 gab es zwei Wege, einen Termin als nicht wahrgenommen zu
 * markieren, und sie taten verschiedene Dinge (Ops-Karte a8186cb8):
 *
 *   • dashboard.js `handlePatientNichtErschienen()` — schrieb status='no_show',
 *     no_show=true, den Grund, setzte die Sitzungszeile auf 'no_show' und bot
 *     die Ausfallrechnung an.
 *   • kalender.js „👻 Nicht erschienen" — schrieb NUR bookings.status. Kein
 *     no_show-Flag, kein Grund, keine Sitzungszeile, keine Ausfallrechnung.
 *     Derselbe Klick, zwei verschiedene Datenstände.
 *
 * Beide Wege hatten ausserdem denselben Kernfehler: die Sitzungszeile blieb am
 * Termin hängen (`booking_id` gesetzt). Damit galt die Einheit weiter als
 * „vergeben" — die Verordnung zeigte 3/6, obwohl nur 2 Einheiten erbracht
 * waren, und die ausgefallene Einheit tauchte nirgends wieder als buchbar auf.
 * Ein Nachholtermin liess sich nur anlegen, indem man die Zahl ignorierte.
 *
 * Die Regel jetzt (Nutzerentscheidung, 14.09.2026)
 * ───────────────────────────────────────────────
 *     bookings.status      = 'no_show'   ← die Spur, dauerhaft
 *     bookings.no_show     = true
 *     prescription_sessions.booking_id = NULL     ← Einheit ist wieder frei
 *     prescription_sessions.status     = 'planned'
 *
 * Die Einheit wurde nicht erbracht, also gehört sie zurück in den Topf. Dass
 * sie einmal ausgefallen ist, steht am TERMIN (`no_show`, `no_show_noted_at`,
 * `cancellation_reason`) und nicht an der Sitzungszeile — die Sitzungszeile ist
 * ein Zähler für erbrachte Leistung, kein Tagebuch.
 *
 * Dasselbe Muster wie die Absage (#192, 08.09.2026): auch dort wird
 * `booking_id` freigegeben und die alte Zuordnung als Momentaufnahme am Termin
 * aufbewahrt. Unterschied: die Absage macht das im DB-Trigger und legt sie in
 * `cancelled_session_links` ab — diese Spalte ist trigger-eigen, ein vom Client
 * mitgeschickter Wert wird dort überschrieben. Für no_show gibt es deshalb die
 * eigene, additive Spalte `bookings.no_show_session_links`
 * (Migration 0016).
 *
 * Warum die Momentaufnahme überhaupt nötig ist
 * ────────────────────────────────────────────
 * Weil es den Rückweg gibt: `korrigiereNoShow()` (module/booking-status-
 * korrektur.js) — „der Patient war doch da / Fehlklick". Der fand seine
 * Sitzungszeile bisher über `.eq('booking_id', …)`. Sobald die Zeile freigegeben
 * ist, findet er dort nichts mehr, und die erbrachte Einheit ginge lautlos
 * verloren. Genau dafür ist `no_show_session_links` da: sie ist die
 * Rückfahrkarte, nicht Historie zum Anschauen.
 *
 * Termin, Rückfahrkarte und Freigabe schreibt seit 0185 die Datenbankfunktion
 * `termin_nicht_erschienen` in einer Transaktion: entweder alles oder nichts,
 * und keine Abrechnung kommt dazwischen.
 *
 * Nicht Aufgabe dieses Moduls: die Ausfallgebühr. `offerAusfallrechnung()` ist
 * ein eigenes Feature (module/ausfallrechnung.js) und wird vom Aufrufer nach
 * dieser Funktion aufgerufen — hier nur der Status und die Einheiten.
 */

const FELD_LINKS = 'no_show_session_links';

/** Ablehnungen aus `termin_nicht_erschienen` (0185) und der Sperre aus 0182. Alles andere: allgemeiner Text. */
const MELDUNGEN = new Map([
  ['ANMELDUNG', 'Bitte erneut anmelden.'],
  ['TERMIN_FEHLT', 'Termin nicht gefunden oder keine Berechtigung.'],
  ['TERMIN_GEAENDERT', 'Der Termin wurde inzwischen geändert. Bitte neu laden und prüfen.'],
  ['ZUKUNFT', 'Termin liegt in der Zukunft'],
  ['ABGESCHLOSSEN', 'Der Termin ist inzwischen abgeschlossen. Bitte neu laden und bei Bedarf zuerst den Abschluss zurücknehmen.'],
  ['ABGERECHNET', 'Die Verordnung ist bereits abgerechnet oder in Abrechnung. Die erbrachte Einheit lässt sich nicht mehr freigeben.'],
  ['PHYSIO_CLAIMED_SESSION_FROZEN', 'Die Verordnung ist bereits abgerechnet oder in Abrechnung. Die erbrachte Einheit lässt sich nicht mehr freigeben.'],
  ['EXTERN', 'Die Verordnung ist als extern abgerechnet markiert. Bitte zuerst die Markierung zurücknehmen.'],
  ['RECHNUNG', 'Zu dieser Verordnung gibt es eine abgeschlossene Rechnung. Bitte zuerst die Rechnung stornieren.'],
  ['VERORDNUNG_FEHLT', 'Die verknüpfte Verordnung konnte nicht geprüft werden.'],
  ['PRAXIS_NUR_LESEN', 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts geändert.'],
  ['STANDORT_ARCHIVIERT', 'Der Standort dieses Termins ist archiviert. Es wurde nichts geändert.'],
]);

/** Doppelte Einträge (mehrfaches no_show am selben Termin) einmal zählen. */
function einmalJeSitzung(links = []) {
  const gesehen = new Set();
  const raus = [];
  for (const l of links || []) {
    const id = l?.session_id;
    if (!id || gesehen.has(id)) continue;
    gesehen.add(id);
    raus.push(l);
  }
  return raus;
}

/**
 * Sperrgrund für „Nicht erschienen“ bei Zukunftsterminen (C-02, #419):
 * analog zu `abschlussSperrgrund` in `module/termin-aktionsleiste.js` erst ab
 * Terminbeginn zulässig, damit vorab keine No-Shows oder Ausfallrechnungen entstehen.
 *
 * @param {string|null|undefined} startTime
 * @param {number} [jetzt]
 * @returns {string}
 */
export function nichtErschienenSperrgrund(startTime, jetzt = Date.now()) {
  return Date.parse(startTime || '') > jetzt ? 'Termin liegt in der Zukunft' : '';
}

/**
 * Termin als „Patient nicht erschienen" festschreiben und seine Einheiten
 * freigeben. Geschrieben wird in der Datenbank, alles oder nichts.
 *
 * @param {{supabase:object}} ctx
 * @param {{id:string, start_time:string}} booking
 * @param {{grund?:string, fortschritt?:Function, jetzt?:number}} opts
 * @returns {Promise<{freigegeben:number, rezepte:string[]}>}
 */
export async function markiereNichtErschienen(ctx, booking, opts = {}) {
  const { supabase } = ctx || {};
  const { grund = '', fortschritt = pruefeVerordnungsfortschritt, jetzt = Date.now() } = opts;
  if (!supabase) throw new Error('Datenbankzugang fehlt.');
  if (!booking?.id) throw new Error('Termin fehlt.');
  const sperrgrund = nichtErschienenSperrgrund(booking.start_time, jetzt);
  if (sperrgrund) throw new Error(sperrgrund);

  const { data, error } = await supabase.rpc('termin_nicht_erschienen', {
    p_booking_id: booking.id, p_startzeit: booking.start_time, p_grund: grund?.trim() || null,
  });
  if (error || !data) {
    throw new Error(MELDUNGEN.get(error?.message) || '„Nicht erschienen“ konnte nicht bestätigt werden. Bitte den Termin neu laden und prüfen.');
  }

  // Verordnungsfortschritt nachziehen: ein Rezept in `confirmed` gehört danach auf `in_therapy`. Ein
  // fälschliches „fertig" kann dabei nicht entstehen — `erbracht` zählt nur `done`. Die Gegenrichtung macht
  // diese Funktion bewusst nicht; warum, steht in module/sitzungsfortschritt.js. Fehler hier drehen den
  // Vorgang nicht zurück: der Termin ist geschrieben, die Prüfung läuft beim nächsten Abhaken erneut.
  const rezepte = data.verordnungen || [];
  for (const id of rezepte) {
    try { await fortschritt(supabase, id); }
    catch (e) { console.error('[nicht-erschienen] Fortschritt', id, e); }
  }

  if (rezepte.length) emit('verordnungen:changed', { quelle: 'no_show' });

  return { freigegeben: data.freigegeben, rezepte };
}

/**
 * Rueckfall-`prescription_id` fuer den Seitenbereich (`openBookingActionModal()`),
 * wenn der Termin no_show ist und der Live-Join (`booking.prescription_sessions`)
 * schon leer ist — `markiereNichtErschienen()` hat `booking_id` ja gerade
 * freigegeben. Ohne diesen Rueckfall verschwand die ganze
 * Rezeptinfo-/Sitzungsplan-Karte, sobald man einen ausgefallenen Termin ein
 * zweites Mal oeffnete — sichtbar sollte nur zusaetzlich „Status korrigieren"
 * werden, nicht das ganze Panel (Ops a8186cb8, Nachkontrolle 16.09.2026).
 *
 * Nimmt den JUENGSTEN Eintrag der Rueckfahrkarte — bei Mehrfachausfall (Ops-
 * Korrektur und erneutes no_show am selben Termin) ist das der aktuelle Stand.
 *
 * @param {{status?:string, no_show_session_links?:Array}} booking
 * @param {object|null} ps  der Live-Join, falls vorhanden (dann Vorrang, hier nichts zu tun)
 * @returns {string|null}
 */
export function rueckfahrkarteRxId(booking, ps) {
  if (ps || booking?.status !== 'no_show') return null;
  const links = booking?.no_show_session_links;
  if (!Array.isArray(links) || !links.length) return null;
  return links[links.length - 1]?.prescription_id || null;
}

/**
 * Welche der offenen Einheiten sind durch einen Ausfall wieder frei geworden —
 * und wann?
 *
 * Kemal, 31.08.2026, wörtlich: „Dieser Termin, weil er nicht stattgefunden hat,
 * soll sich zu [den] unvergebenen Terminen mit einer roten Markierung bewegen,
 * dass man das auch sieht." Die Bewegung selbst macht `markiereNichtErschienen()`
 * oben. Diese Funktion liefert das, was dafür noch fehlte: die Unterscheidung
 * zwischen „noch nie vergeben" und „ausgefallen, muss nachgeholt werden". Ohne
 * sie stehen beide als dieselbe graue Zeile da, und die Praxis weiss nicht,
 * welche der neun offenen Einheiten diejenige ist, für die sie anrufen muss.
 *
 * Gelesen wird `bookings.no_show_session_links` (Migration 0016) — die
 * Rückfahrkarte, die beim Ausfall geschrieben wird. Eine eigene Spalte an der
 * Sitzungszeile wäre der zweite Ort für dieselbe Aussage; genau das vermeidet
 * die Entscheidung vom 14.09.2026 („die Sitzungszeile ist ein Zähler, kein
 * Tagebuch").
 *
 * Eine inzwischen neu vergebene Einheit taucht hier trotzdem auf — der Aufrufer
 * zeigt ohnehin nur die offenen an, und ihn das entscheiden zu lassen ist
 * billiger als hier eine zweite Abfrage zu fahren.
 *
 * Fehler sind hier folgenlos: ohne Markierung ist die Liste wie vorher.
 *
 * @returns {Promise<Map<string, string>>} session_id → ISO-Zeit des Ausfalls
 */
export async function ausgefalleneEinheiten(supabase, { leadId } = {}) {
  const leer = new Map();
  if (!supabase || !leadId) return leer;
  const { data, error } = await supabase
    .from('bookings')
    .select(`id, start_time, ${FELD_LINKS}`)
    .eq('lead_id', leadId)
    .eq('status', 'no_show');
  if (error || !data?.length) return leer;

  const raus = new Map();
  for (const b of data) {
    for (const l of einmalJeSitzung(b?.[FELD_LINKS])) {
      // Der jüngste Ausfall gewinnt: dieselbe Einheit kann mehrfach ausgefallen
      // sein, und die Praxis interessiert der letzte Termin, nicht der erste.
      const bisher = raus.get(l.session_id);
      if (!bisher || new Date(b.start_time) > new Date(bisher)) raus.set(l.session_id, b.start_time);
    }
  }
  return raus;
}

/**
 * Rückweg: die bei einem no_show freigegebenen Einheiten wieder an den Termin
 * binden und als erbracht zählen. Gegenstück zu `markiereNichtErschienen()`, gerufen aus
 * `korrigiereNoShow()`.
 *
 * Gebunden wird nur, was noch frei ist (`booking_id IS NULL`). Zwischen no_show
 * und Korrektur können Tage liegen — ist die Einheit inzwischen auf einen
 * Nachholtermin gebucht, gehört sie dorthin und nicht zurück. Sie wird dann
 * übersprungen, nicht überschrieben.
 *
 * @returns {Promise<{wiederverbunden:number, uebersprungen:number}>}
 */
export async function rebindeNoShowSitzungen(supabase, booking, opts = {}) {
  const { fortschritt = pruefeVerordnungsfortschritt, offen = false } = opts;   // offen: nur wieder planen, nicht als erbracht zählen
  if (!supabase || !booking?.id) return { wiederverbunden: 0, uebersprungen: 0 };

  let links = Array.isArray(booking[FELD_LINKS]) ? booking[FELD_LINKS] : null;
  if (!links) {
    const { data, error } = await supabase
      .from('bookings').select(FELD_LINKS).eq('id', booking.id).maybeSingle();
    if (error) return { wiederverbunden: 0, uebersprungen: 0 };
    links = Array.isArray(data?.[FELD_LINKS]) ? data[FELD_LINKS] : [];
  }

  let wiederverbunden = 0;
  let uebersprungen = 0;
  const rezepte = new Set();
  for (const l of einmalJeSitzung(links)) {
    const { data, error } = await supabase
      .from('prescription_sessions')
      .update({ booking_id: booking.id, ...(offen ? { status: 'planned', done_at: null } : { status: 'done', done_at: booking.start_time || new Date().toISOString() }) })
      .eq('id', l.session_id)
      .is('booking_id', null)
      .select('id');
    if (error || !data || !data.length) { uebersprungen++; continue; }
    wiederverbunden++;
    if (l.prescription_id) rezepte.add(l.prescription_id);
  }

  // Dieselbe Nachprüfung wie beim Setzen des no_show: die wiedergewonnene Einheit
  // kann ein Rezept fertig behandelt machen (und damit abrechnungsbereit).
  for (const id of rezepte) {
    try { await fortschritt(supabase, id); }
    catch (e) { console.error('[nicht-erschienen] Fortschritt (Korrektur)', id, e); }
  }
  if (wiederverbunden) emit('verordnungen:changed', { quelle: 'no_show-korrektur' });

  return { wiederverbunden, uebersprungen };
}

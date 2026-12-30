/**
 * podo-einheiten.js — die Einheiten einer podologischen Verordnung im
 * Terminbereich: vergebene, offene, und was an jeder mitläuft.
 *
 * Anlass (Kemal, 18.09.2026)
 * ─────────────────────────
 * „Hastanın o verordnung için verilmemiş seanslarda gözükür olacak … #1
 *  numaralı seansında eingangsbefund + hizmet olacak, kalan seanslarda #2, #3
 *  hizmet + befund … #2 numaralı randevu şimdi olduğu gibi sürükle-bırak
 *  yapıldığında gene atanacak. … Şu an geriye dönüp her seans için tek tek
 *  ekleniyor."
 *
 * Physio/Ergo/Logo haben diese Liste: `prescription_sessions`, eine Zeile je
 * verordneter Einheit, ziehbar auf den Kalender. Die Podologie hatte im
 * Terminbereich bisher NICHTS — der Block sagte „Podologie führt kein
 * Einheiten-Hauptbuch" (`module/termin-panel.js`), und wer einen Termin einer
 * Verordnung zuordnen wollte, musste in die Verordnungsseite und „zuordnen"
 * drücken (`module/verordnung-termine.js`).
 *
 * Wichtigste Entscheidung: KEINE Zeilen in `prescription_sessions`
 * ────────────────────────────────────────────────────────────────
 * `db-ustasi` und `fonksiyon-ustasi` (18.09.2026) haben beide geprüft, was ein
 * Hauptbuch für die Podologie kosten würde: ein zweiter Zähler auf denselben
 * Statusspalten (`sitzungsfortschritt.js` gegen `podologie-abrechnung.js`), ein
 * zweiter Termin↔Verordnung-Bezug neben `bookings.verordnung_id`, und 24
 * Altzeilen, die im Panel plötzlich auftauchen. Und was eine gespeicherte Zeile
 * WISSEN könnte, ist nichts, was nicht schon dasteht: sie trüge keine
 * Positionsnummer (die hängt an der Geschichte des Patienten, nicht an der
 * Sitzung — `befundungFuerLeistung()`), und ihre Zahl wäre `anzahl_einheiten −
 * vergebene Termine`. Deshalb sind die offenen Einheiten hier BERECHNET, so wie
 * `terminZaehler()` es schon tut — nur mit einem Gesicht.
 *
 * Termin↔Verordnung bleibt EINE Spalte: `bookings.verordnung_id`, geschrieben
 * allein von `bindeTermin()` (`module/verordnung-termine.js`) — dort sind der
 * Owner-Riegel (42501) und die „0 Zeilen geändert"-Falle bereits gelöst. Kein
 * `verordnung_id` im Insert-Payload: das wäre ein zweiter, schwächerer
 * Schreibweg auf dieselbe Regel.
 *
 * Was hier NICHT passiert
 * ───────────────────────
 * Nichts wird abgerechnet und keine Position gesetzt. Die Befund-Beschriftung ist
 * eine Anzeige; sie kommt aus `sitzungsplan()` → `befundungFuerLeistung()`
 * (Regel und Fundstellen dort). Gesetzt werden die Positionen weiterhin allein in
 * der Podologie-Abrechnung, wo alle Sperren laufen (78040 nicht neben 78030, 78100
 * einmal je Kalenderjahr, Behandlungsbeginn-Frist).
 */

import { sitzungsplan } from './sitzungsplan.js?v=20261230of2';
import { ladeVorgeschichte } from './podo-vorgeschichte.js?v=20261021v';
import { positionVon } from './podo-geplant.js?v=20261010zc';
import { istVergeben, ladePodoTermine, bindeTermin, podoBelegung } from './verordnung-termine.js?v=20261102a';
import { zeigeSitzungenArbeit, setzeSitzungenKopf } from './termin-panel.js?v=20261230of2';
import { zeigeSitzungsSeiten, verdrahteSitzungsUmschalter } from './sitzungen-ansicht.js?v=20261225bt3';
import { serienAnzahl, serienKnopfText } from './serien-termine.js?v=20261230of2';
import { rxGeschlossen } from './termin-verordnung.js?v=20261230of2';

/** Klartext der Befundpositionen — dieselben Namen wie im Sitzungsplan. */
const BEFUND_NAME = Object.freeze({
  '78040': 'Eingangsbefundung',
  '78030': 'Befundung',
  '78100': 'Erstbefundung (groß)',
  '78110': 'Erstbefundung (klein)',
});

/**
 * „Eingangsbefundung (78040) + Behandlung" — die Zeile, die der Anwender liest.
 * Ohne Befund nur „Behandlung".
 */
export function einheitBeschriftung(befund) {
  if (!befund) return 'Behandlung';
  return `${BEFUND_NAME[befund] || 'Befund'} (${befund}) + Behandlung`;
}

/**
 * Der Plan aller Einheiten einer Verordnung.
 *
 * Reine Rechnung. Die vergebenen Termine belegen die Einheiten in zeitlicher
 * Reihenfolge (1..k), die offenen sind k+1..n — dieselbe Zählweise wie
 * `terminZaehler()`. Abgesagte Termine zählen nicht (`istVergeben`).
 *
 * Die Befundposition je Einheit kommt aus `sitzungsplan()` für die GANZE Serie
 * (1..n), nicht für die Restmenge: ist Einheit 1 gebucht, aber noch nicht
 * dokumentiert, steht sie weiter als Eingangsbefundung da — und die offenen
 * 2..n tragen richtig die Befundung. Würde man nur die Restmenge planen, bekäme
 * Einheit 2 ein zweites 78040.
 *
 * @param {object} opt
 * @param {?string} opt.diagnosegruppe
 * @param {*}       opt.anzahl            `prescriptions.anzahl_einheiten`
 * @param {Array}   [opt.termine]         Termine dieser Verordnung (`bookings`)
 * @param {Array}   [opt.behandlungen]    `podologie_behandlungen` des Patienten
 * @param {string}  opt.datum             `YYYY-MM-DD`, heute
 * @param {?boolean} [opt.podologieVor2023]
 * @param {?string} [opt.vordId]  gesetzt: dokumentierte Einheiten DIESER Verordnung ohne Termin zaehlen
 *        mit (`podoBelegung`, gkv-302 10.10.2026) — sie sind verbraucht, auch wenn kein Termin dranhaengt
 * @returns {{anwendbar:boolean, einheiten:Array<{nr:number, termin:?object,
 *           befund:?string}>, offen:?number, hinweis:string, rueckfrage:?string}}
 *   `offen` ist `null`, wenn die Einheitenzahl nicht erfasst ist — dann gibt es
 *   keine Restmenge, die man behaupten kann (`terminZaehler()`, Regel 1).
 */
export function einheitenPlan({
  diagnosegruppe, anzahl, termine = [], behandlungen = [], datum, podologieVor2023 = null, vordId = null,
} = {}) {
  const n = Number.parseInt(anzahl, 10);
  const gebucht = (termine || [])
    .filter(istVergeben)
    .slice()
    .sort((a, b) => String(a.start_time || '').localeCompare(String(b.start_time || '')));

  if (!Number.isFinite(n) || n < 1) {
    return { anwendbar: false, einheiten: [], offen: null, hinweis: '', rueckfrage: null };
  }

  const plan = sitzungsplan({ diagnosegruppe, anzahl: n, behandlungen, datum, podologieVor2023 });
  const befundVon = (nr) => plan.zeilen.find(z => nr >= z.von && nr <= z.bis)?.codes?.[0] || null;

  // Mehr Termine als verordnete Einheiten kommen vor (Nachtrag, Fehlzuordnung) —
  // sie bleiben sichtbar, statt zu verschwinden.
  // Dokumentierte Einheiten ohne Termin (nur mit vordId): belegen eine Zeile als `erbracht`.
  const bel = vordId ? podoBelegung(n, termine, (behandlungen || []).filter(b => b.verordnung_id === vordId), alsBerlinDatum) : null;
  const ohneTermin = bel ? Math.max(0, bel.erbracht - (gebucht.length - bel.undokumentiert.length)) : 0;
  const anzahlZeilen = Math.max(n, gebucht.length + ohneTermin);
  const einheiten = [];
  for (let nr = 1; nr <= anzahlZeilen; nr++) {
    const termin = gebucht[nr - 1] || null;
    einheiten.push({ nr, termin, befund: befundVon(nr), ...(!termin && nr <= gebucht.length + ohneTermin ? { erbracht: true } : {}) });
  }

  return {
    anwendbar: true,
    einheiten,
    offen: bel ? bel.offen : Math.max(0, n - gebucht.length),
    hinweis: plan.hinweis || '',
    rueckfrage: plan.rueckfrage || null,
  };
}

/**
 * Die Leistung, die eine Befundposition abbildet — aus dem Leistungskatalog der
 * Praxis. `null`, wenn sie dort nicht eingerichtet ist (dann fehlt die Zeile im
 * Termin, und der Aufrufer sagt es, statt still zu schweigen).
 *
 * @param {Array} dienste  `services` der Praxis
 * @param {?string} code   `'78040'` …
 * @returns {?string}      `services.id`
 */
export function befundDienstId(dienste, code) {
  if (!code) return null;
  return (dienste || []).find(d => d && positionVon(d) === code)?.id || null;
}

/**
 * Was beim Ziehen einer offenen Einheit auf den Kalender mitgeht.
 *
 * Bewusst dasselbe Format wie die Physio-Karten (`application/rx-session`,
 * `sessions[]`): beide Abwurfstellen des Kalenders (Monat/Tag und Tagesraster)
 * lesen es und rufen `handleRxSessionDropToModal()` — es entsteht kein dritter
 * Abwurfweg. `sessionId` bleibt `null`: es gibt keine Zeile, die gebunden werden
 * könnte; gebunden wird über `podoVordId` (`bindePodoAnTermin`).
 *
 * @returns {object}
 */
export function ziehNutzlast({ vord, einheit, patientName, leadId }) {
  const heilmittel = vord.heilmittel_feld_text || vord.heilmittel || '';
  return {
    prescriptionId: vord.id,
    podoVordId: vord.id,
    patientName: patientName || '',
    leadId: leadId || '',
    serviceId: '',
    befund: einheit.befund || null,
    bannerText: `Einheit #${einheit.nr}: ${einheitBeschriftung(einheit.befund)}`,
    sessions: [{ sessionId: null, sessionNum: einheit.nr, heilmittelIdx: 0, heilmittelName: heilmittel }],
    sessionId: null,
    sessionNum: einheit.nr,
    heilmittelIdx: 0,
    heilmittelName: heilmittel,
  };
}

/**
 * Nach dem Anlegen des Termins: ihn der Verordnung zuordnen.
 *
 * Aufgerufen vom Speichern der Terminmaske, wenn `_pendingRxSession` eine
 * `podoVordId` trägt. Schreibt über `bindeTermin()` — nicht per Insert-Payload
 * (siehe Kopf).
 *
 * Das Ergebnis hat dieselbe Form wie `bindeSitzungenAnTermin()`
 * (`module/sitzung-bindung.js`): das Speichern der Terminmaske entscheidet mit
 * `bindung.ok` zwischen „gespeichert" und der Fehlermeldung. „Termin gespeichert"
 * ohne Zuordnung wäre genau die Stille, die bei den Physio-Sitzungen vier Wochen
 * lang unbemerkt blieb.
 *
 * @param {object} sb
 * @param {string} bookingId
 * @param {{podoVordId?:string}} pend   `window._pendingRxSession`
 * @param {{emit?:Function}} [hilfen]
 * @returns {Promise<{ok:boolean, gebunden:number, erwartet:number, fehlend:string[], meldung:string}>}
 */
export async function bindePodoAnTermin(sb, bookingId, pend, { emit } = {}) {
  if (!pend?.podoVordId || !bookingId) {
    return { ok: true, gebunden: 0, erwartet: 0, fehlend: [], meldung: '' };
  }
  const r = await bindeTermin(sb, { bookingId, vordId: pend.podoVordId });
  if (!r.ok) {
    return {
      ok: false, gebunden: 0, erwartet: 1, fehlend: [bookingId],
      meldung: `Der Termin wurde angelegt, aber der Verordnung nicht zugeordnet: ${r.fehler} `
             + 'Bitte unter „Verordnungen" von Hand zuordnen.',
    };
  }
  emit?.('verordnungen:changed');
  return { ok: true, gebunden: 1, erwartet: 1, fehlend: [], meldung: '' };
}

/**
 * Der Sortierschlüssel eines neu angelegten Termins — für `bindePodoSerie()`,
 * damit bei einer Kappung (siehe dort) die ZEITLICH ersten Termine gebunden
 * werden, nicht die zuerst in der Antwort stehenden.
 *
 * Zwei Formen kommen vor: `POST /booking/batch-create` liefert `start_time`
 * (ISO), `POST /booking/batch-create-explicit` liefert `date` + `time` statt.
 */
function terminSortierschluessel(b) {
  if (b?.start_time) return b.start_time;
  if (b?.date && b?.time) return `${b.date}T${b.time}`;
  return b?.date || '';
}

/**
 * Serien-Zwilling zu `bindePodoAnTermin()`: bindet mehrere neu angelegte
 * Termine auf einmal an dieselbe podologische Verordnung.
 *
 * Aufgerufen vom Serienknopf (`aufSerie` oben) über den KI-Serienweg
 * (`aiSuggestConfirm`, dashboard.js) und vom manuellen Serienweg
 * (`batch-create`, dashboard.js) — beide münden in `linkBookingsToPrescriptionSessions()`
 * bzw. `bindePodoSerieVonRezept()`, die dort zwischen podologisch und
 * Physio/Ergo/Logo entscheiden.
 *
 * Kappung: übersteigen die neuen Termine zusammen mit den bereits vergebenen
 * die verordnete Menge, wird NICHT MEHR nachgefragt (S1.8-Nachbesserung,
 * 29.09.2026, podoloji-Denetim — vorher stand hier eine Rückfrage „Trotzdem
 * alle zuordnen?"). Grund: eine Kasse zahlt nur die verordnete Menge, „alle
 * zuordnen" hätte also nie eine gültige Wahl sein dürfen — es band Termine an
 * eine Verordnung, die sie gar nicht deckt, und genau das erzeugt später eine
 * Absetzung. Gebunden werden deshalb IMMER nur die ZEITLICH ersten Termine
 * bis zur Kapazitätsgrenze; der Rest bleibt ohne Verordnung (kein Fehler,
 * `meldung` sagt es) und braucht eine Folgeverordnung.
 *
 * @param {object} sb
 * @param {object} opt
 * @param {string} opt.ownerId
 * @param {string} opt.vordId          `prescriptions.id`
 * @param {*}      opt.anzahlEinheiten `prescriptions.anzahl_einheiten` — `null`/leer
 *        heisst „nicht erfasst": dann wird ohne Kappung gebunden, wie bei
 *        `einheitenPlan()` (Regel 1 dort).
 * @param {Array}  opt.created         `json.created` aus `batch-create(-explicit)`
 * @param {Function} [opt.emit]
 * @returns {Promise<{ok:boolean, gebunden:number, erwartet:number, fehlend:string[], meldung:string, warnung:boolean}>}
 *          `warnung` = true, wenn die Kappung gegriffen hat — der Aufrufer
 *          zeigt `meldung` dann als Warnung, nicht als reine Info.
 */
export async function bindePodoSerie(sb, { ownerId, vordId, anzahlEinheiten, created, emit, ausstellungsdatum } = {}) {
  const eintraege = (created || [])
    .map(b => ({ id: typeof b === 'string' ? b : (b?.id || b?.booking_id), schluessel: terminSortierschluessel(b) }))
    .filter(e => e.id)
    .sort((a, b) => String(a.schluessel).localeCompare(String(b.schluessel)));

  if (!eintraege.length || !vordId) {
    return { ok: true, gebunden: 0, erwartet: 0, fehlend: [], meldung: '', warnung: false };
  }

  let zuBinden = eintraege;
  let ueberschuss = 0;
  const kappe = Number.parseInt(anzahlEinheiten, 10);
  if (Number.isFinite(kappe) && kappe > 0) {
    const { vergeben } = await ladePodoTermine(sb, { ownerId, vordId, leadId: null });
    const belegt = (vergeben || []).filter(istVergeben).length;
    const frei = Math.max(0, kappe - belegt);
    if (eintraege.length > frei) {
      ueberschuss = eintraege.length - frei;
      zuBinden = eintraege.slice(0, frei);
    }
  }

  const fehlend = [];
  let gebunden = 0;
  for (const e of zuBinden) {
    const r = await bindeTermin(sb, { bookingId: e.id, vordId, terminZeit: e.schluessel, ausstellungsdatum });
    if (r.ok) gebunden++; else fehlend.push(e.id);
  }
  if (gebunden > 0) emit?.('verordnungen:changed');

  let meldung = '';
  if (fehlend.length) {
    meldung = `${gebunden} von ${zuBinden.length} Terminen der Verordnung zugeordnet — ${fehlend.length} `
      + 'fehlgeschlagen. Bitte unter „Verordnungen" von Hand nachtragen.';
  } else if (ueberschuss > 0) {
    const wort = ueberschuss === 1 ? 'Termin liegt' : 'Termine liegen';
    meldung = `${gebunden} ${gebunden === 1 ? 'Termin' : 'Termine'} der Verordnung zugeordnet. ${ueberschuss} ${wort} über der verordneten Menge `
      + 'und bleiben ohne Verordnung — Folgeverordnung nötig.';
  }

  return { ok: fehlend.length === 0, gebunden, erwartet: zuBinden.length, fehlend, meldung, warnung: ueberschuss > 0 };
}

/**
 * Selbstständiger Einstieg für `bindePodoSerie()`: prüft selbst, ob die
 * Verordnung überhaupt podologisch ist, und holt sich dafür `anzahl_einheiten`
 * gleich mit.
 *
 * Für den Aufrufer (dashboard.js, sowohl der KI-Serienweg als auch der manuelle
 * Serienweg über `batch-create`) heisst `{ podo: false }`: „das war keine
 * podologische Verordnung, mach mit deinem eigenen (Sitzungsbuch-)Weg weiter."
 * Die Entscheidung hängt an dieser einen DB-Spalte — nicht an einer
 * Fachbereich-Einstellung der Praxis (Kopf dieser Datei).
 *
 * @returns {Promise<{podo:boolean, ok?:boolean, gebunden?:number, erwartet?:number, fehlend?:string[], meldung?:string, warnung?:boolean}>}
 */
export async function bindePodoSerieVonRezept(sb, { ownerId, prescriptionId, created, emit } = {}) {
  if (!sb || !ownerId || !prescriptionId) return { podo: false };
  const { data: rx } = await sb.from('prescriptions')
    .select('anzahl_einheiten, therapie_bereich, ausstellungsdatum')
    .eq('id', prescriptionId).maybeSingle();
  if (rx?.therapie_bereich !== 'podo') return { podo: false };

  const ergebnis = await bindePodoSerie(sb, {
    ownerId, vordId: prescriptionId, anzahlEinheiten: rx.anzahl_einheiten, created, emit, ausstellungsdatum: rx.ausstellungsdatum,
  });
  return { podo: true, ...ergebnis };
}

/**
 * Dünner Serien-Einstieg für dashboard.js: bindet, meldet per Toast und kappt
 * `window._physioFlow.prescription_id` — alles, was `linkBookingsToPrescriptionSessions()`
 * und der manuelle Serienweg (`batch-create`) sonst je einzeln tun müssten.
 * `dashboard.js` wächst nicht (Konsey 2026-08-13) — diese Bündelung hält beide
 * Aufrufer bei einer Zeile.
 *
 * Rückgabe `true` heisst „war podologisch, ist erledigt" — der Aufrufer bricht
 * dort ab. `false` heisst „keine podologische Verordnung", er macht mit seinem
 * eigenen (Sitzungsbuch-)Weg weiter.
 *
 * @param {object} sb
 * @param {object} opt
 * @param {string} opt.ownerId
 * @param {string} opt.prescriptionId
 * @param {Array}  opt.created
 * @param {Function} [opt.emit]
 * @param {Function} [opt.toast]    `showToast`-kompatibel: (text, art, dauerMs)
 * @returns {Promise<boolean>}
 */
export async function meldePodoSerienBindung(sb, { ownerId, prescriptionId, created, emit, toast } = {}) {
  const bindung = await bindePodoSerieVonRezept(sb, { ownerId, prescriptionId, created, emit });
  if (!bindung.podo) return false;
  // Reihenfolge zählt: ein Schreibfehler (`ok:false`) ist wichtiger als die
  // Kappungswarnung — beide können theoretisch gleichzeitig eintreten.
  if (bindung.meldung) toast?.(bindung.meldung, bindung.ok === false ? 'error' : (bindung.warnung ? 'warning' : 'info'), 8000);
  // Der Physio-Zweig räumt `_physioFlow` erst später auf (`proceedToRechnungForPhysio`,
  // dashboard.js) — Podologie geht diesen Weg nie. Nur `prescription_id` kappen,
  // nicht das ganze Objekt: `dashboard.js` liest danach noch `_physioFlow?.patient_id`
  // als Fallback für den Patienten (~6833, E-Mail-Angebot nach KI-Bestätigung) —
  // ein komplettes `= null` hätte diesen Fallback mitgerissen. Beide Bindungs-
  // Aufrufer prüfen ohnehin `_physioFlow?.prescription_id`, also bleibt eine
  // spätere, unabhängige Serie weiter davor geschützt, sich an eine bayat
  // gewordene Verordnung zu binden.
  // `podo = true` (Reform S1.11b, 29.09.2026): einziger Ort, der noch weiss,
  // dass dieser Flow podologisch war, BEVOR `prescription_id` gleich darunter
  // gekappt wird. `proceedToRechnungForPhysio` und `openMailOfferModal` lesen
  // das danach — ohne dieses Flag gäbe es keinen Weg mehr, die Rechnung für
  // eine Serie zu überspringen, bei der noch keine einzige Sitzung stattfand.
  if (window._physioFlow) { window._physioFlow.prescription_id = null; window._physioFlow.podo = true; }
  return true;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Anzeige
   ═══════════════════════════════════════════════════════════════════════════ */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

import { alsBerlinDatum } from './berlin-datum.js';

const heute = () => alsBerlinDatum(new Date());   // YYYY-MM-DD
const datumKurz = (iso) => (iso
  ? new Date(iso).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' })
  : '—');

/**
 * Die laufende podologische Verordnung des Patienten — oder die gewünschte.
 * „Laufend" wie in `oeffnePodoBehandlungen()` (dashboard.js): aktiv (NULL) oder
 * abrechenbar (`bereit`); `.or()`, weil `.in()` NULL nicht trifft.
 */
async function ladeVerordnung(sb, { ownerId, leadId, vordId }) {
  // `frequenz` seit S1.8 (28.09.2026): die Serienverteilung
  // (`verteileOffeneSitzungen`, module/termin-aktionen.js) schlägt damit die
  // Wochentage vor (`uebernimmSerienfrequenzAusRx`, jetzt ebenfalls dort) —
  // ohne das Feld wäre die Vorbelegung leer und die Praxis müsste die
  // Wochentage jedes Mal von Hand ankreuzen.
  // `hausbesuch` seit S1.8-Nachbesserung (29.09.2026, podoloji-Denetim):
  // `verteileOffeneSitzungen` übernimmt es in den Serien-Preset, wenn der
  // laufende Termin selbst keinen Hausbesuch trägt — vorher stand dort immer
  // nur `booking?.hausbesuch`, und eine Verordnung "Hausbesuch: ja" wurde bei
  // der Serienverteilung ignoriert, sobald der Ausgangstermin keiner war.
  const spalten = 'id, heilmittel, heilmittel_feld_text, heilmittel_position, diagnosegruppe, '
                + 'anzahl_einheiten, ausstellungsdatum, patient_id, therapie_bereich, frequenz, hausbesuch, status, abrechnung_status, extern_abgerechnet_am';
  if (vordId) {
    const { data } = await sb.from('prescriptions').select(spalten)
      .eq('id', vordId).eq('owner_id', ownerId).eq('therapie_bereich', 'podo').maybeSingle();
    return data || null;
  }
  if (!leadId) return null;
  const { data } = await sb.from('prescriptions').select(spalten)
    .eq('owner_id', ownerId).eq('patient_id', leadId).eq('therapie_bereich', 'podo')
    .or('abrechnung_status.is.null,abrechnung_status.eq.bereit').is('extern_abgerechnet_am', null)
    .not('status', 'in', '("cancelled")')
    .order('ausstellungsdatum', { ascending: false, nullsFirst: false })
    .limit(1);
  return data?.[0] || null;
}

/** Alle dokumentierten Behandlungen des Patienten über ALLE seine Verordnungen. */
async function ladeBehandlungen(sb, { ownerId, leadId }) {
  if (!leadId) return [];
  // Vorgeschichte aus dem Altsystem ohne verordnung_id — belegt keine Einheit (podoBelegung filtert).
  const vorgeschichte = await ladeVorgeschichte(sb, { ownerId, leadId });
  const { data: vords } = await sb.from('prescriptions').select('id')
    .eq('owner_id', ownerId).eq('patient_id', leadId).eq('therapie_bereich', 'podo');
  if (!vords?.length) return vorgeschichte;
  const { data } = await sb.from('podologie_behandlungen')
    .select('behandlungsdatum, hpnr_codes, verordnung_id')
    // Stornierte Behandlungen verbrauchen keine Einheit (Migration 0026).
    .is('storniert_am', null)
    .eq('owner_id', ownerId).in('verordnung_id', vords.map(v => v.id));
  return [...(data || []), ...vorgeschichte];
}

async function ladeAltbestand(sb, { ownerId, leadId }) {
  if (!leadId) return null;
  const { data } = await sb.from('leads').select('podologie_altbestand_vor_2023')
    .eq('id', leadId).eq('owner_id', ownerId).maybeSingle();
  return data?.podologie_altbestand_vor_2023 ?? null;
}

/**
 * Den Einheitenblock im Terminbereich für eine podologische Verordnung zeichnen.
 *
 * Füllt dieselben Elemente wie die Physio-Fassung (`#bkRxUnvergebeneList`,
 * `#bkRxTermineList`, Umschalter) — der Block sieht für beide gleich aus, nur die
 * Zeilen kommen von woanders.
 *
 * @param {object} opt
 * @param {object} opt.sb
 * @param {string} opt.ownerId
 * @param {{lead_id?:string, customer_name?:string}} opt.booking  darf ein
 *        Ersatzkontext ohne `id` sein (Patient ohne Termin)
 * @param {?string} [opt.vordId]           gewünschte Verordnung (Blätterpfeile)
 * @param {Function} [opt.aufBehandlungen] Sprung in die Behandlungsdokumentation
 * @param {Function} [opt.aufSerie]        alle offenen Einheiten auf einmal verteilen
 *        (`verteileOffeneEinheiten` → `verteileOffeneSitzungen`, dashboard.js/
 *        module/termin-aktionen.js) — derselbe Ablauf wie bei Physio, nur ohne
 *        `prescription_sessions`: gebunden wird am Ende über `bindePodoSerie()`.
 *        Fehlt die Funktion, bleibt der Knopf verborgen (S1.8, 28.09.2026 —
 *        vorher immer verborgen, siehe Git-Historie dieser Datei).
 * @returns {Promise<boolean>}  `false` = keine podologische Verordnung — der
 *          Aufrufer zeigt seinen Leerzustand
 */
export async function zeichnePodoEinheiten({ sb, ownerId, booking, vordId = null, aufBehandlungen, aufSerie } = {}) {
  const panel    = document.getElementById('bkRxSessionsPanel');
  const unvList  = document.getElementById('bkRxUnvergebeneList');
  const termList = document.getElementById('bkRxTermineList');
  if (!panel || !unvList || !termList || !sb || !ownerId) return false;

  const leadId = booking?.lead_id || null;
  const vord = await ladeVerordnung(sb, { ownerId, leadId, vordId });
  if (!vord) return false;

  const patientId = vord.patient_id || leadId;
  const [{ vergeben }, behandlungen, altbestand] = await Promise.all([
    ladePodoTermine(sb, { ownerId, vordId: vord.id, leadId: null }),
    ladeBehandlungen(sb, { ownerId, leadId: patientId }),
    ladeAltbestand(sb, { ownerId, leadId: patientId }),
  ]);

  const plan = einheitenPlan({
    diagnosegruppe: vord.diagnosegruppe,
    anzahl: vord.anzahl_einheiten,
    termine: vergeben,
    behandlungen,
    datum: heute(),
    podologieVor2023: altbestand,
    vordId: vord.id,
  });

  zeigeSitzungenArbeit();

  // Eingereichte/stornierte Verordnung: ihre offenen Einheiten sind verfallen —
  // weder Serie noch Ziehen anbieten (canli-test 11.10.2026; gkv-302-Urteil PE-007:
  // abgerechnet/storniert = keine weitere Behandlung). `bereit` bleibt planbar.
  const geschlossen = rxGeschlossen(vord);
  setzeSitzungenKopf(geschlossen);

  const badge = document.getElementById('bkRxSessionsBadge');
  const offene = geschlossen ? [] : plan.einheiten.filter(e => !e.termin && !e.erbracht);
  const belegte = plan.einheiten.filter(e => e.termin);

  if (badge) {
    badge.textContent = geschlossen ? geschlossen : plan.offen === null
      ? `${belegte.length} vergeben`
      : `${plan.offen} offen / ${plan.einheiten.length} ges.`;
  }

  // Serienverteilung (S1.8, 28.09.2026): bis dahin stand hier "verteilt
  // `prescription_sessions`-Zeilen, die es hier nicht gibt" — richtig für den
  // WEG (Physio: Sitzungszeilen vorausfüllen), falsch als Grund, den Knopf ganz
  // zu verbergen. Das Ziel bleibt dieselbe Verordnung (`vord.id`); gebunden wird
  // am Ende nicht über Sitzungszeilen, sondern über `bindePodoSerie()`
  // (aufgerufen aus `linkBookingsToPrescriptionSessions`, dashboard.js, nach
  // REZEPT entschieden, nicht nach Fachbereich-Einstellung).
  const serieBtn = document.getElementById('bkRxSerieBtn');
  if (serieBtn) {
    const aktivierbar = !geschlossen && typeof aufSerie === 'function' && plan.offen > 0;
    serieBtn.hidden = !aktivierbar;
    if (aktivierbar) {
      // `serienAnzahl` fällt von selbst auf `plan.offen` zurück, wenn die Liste
      // keine (angehakten) `.rx-unv-cb`-Kästchen hat — heute der Regelfall hier,
      // die Podologie-Liste zeigt (noch) keine Checkboxen.
      const anzahl = serienAnzahl(unvList, plan.offen);
      serieBtn.textContent = serienKnopfText(anzahl, anzahl !== plan.offen);
      serieBtn.onclick = () => aufSerie({ rx: vord, offen: anzahl, booking });
    } else {
      serieBtn.onclick = null;
    }
  }

  const patientName = booking?.customer_name || '';
  const stil = 'display:flex;align-items:center;gap:6px;padding:6px 8px;background:var(--bg-card-solid);'
             + 'border:1px solid var(--border);border-radius:8px;font-size:12px;';

  if (geschlossen) {
    // Der Grund steht sichtbar über den Listen (`setzeSitzungenKopf`); die Liste
    // „Unvergebene" ist bei 0 offenen nie die gezeigte Seite.
    unvList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);font-style:italic;">Keine offen</span>';
  } else if (plan.offen === null) {
    // `anzahl_einheiten` fehlt: keine Restmenge behaupten (terminZaehler, Regel 1).
    unvList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);font-style:italic;">'
      + 'Einheitenzahl der Verordnung nicht erfasst — es lässt sich nichts vorplanen.</span>';
  } else if (!offene.length) {
    unvList.innerHTML = '<span style="font-size:12px;color:var(--text-muted);font-style:italic;">Alle vergeben ✓</span>';
  } else {
    unvList.innerHTML = offene.map(e => `
      <div class="rx-unv-item" draggable="true" data-podo-nr="${e.nr}"
        style="${stil}cursor:grab;user-select:none;"
        title="Auf den Kalender ziehen, um einen Termin zu erstellen — mit der Befundung, die an dieser Einheit fällig ist.">
        <span style="color:var(--text-muted);font-size:11px;min-width:16px;">#${e.nr}</span>
        <span style="color:var(--text-main);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">${esc(einheitBeschriftung(e.befund))}</span>
        <span style="font-size:16px;opacity:0.4;flex-shrink:0;">⠿</span>
      </div>`).join('')
      + (plan.hinweis ? `<div style="font-size:10px;color:var(--text-muted);line-height:1.45;margin-top:4px;">${esc(plan.hinweis)}</div>` : '')
      + (plan.rueckfrage ? `<div style="font-size:10px;color:var(--warning,#f59e0b);line-height:1.45;margin-top:4px;">${esc(plan.rueckfrage)} — in der Verordnung beantworten.</div>` : '');

    unvList.querySelectorAll('.rx-unv-item').forEach(el => {
      const einheit = offene.find(e => String(e.nr) === el.dataset.podoNr);
      el.addEventListener('dragstart', (ev) => {
        ev.dataTransfer.effectAllowed = 'copy';
        ev.dataTransfer.setData('application/rx-session', JSON.stringify(
          ziehNutzlast({ vord, einheit, patientName, leadId: patientId })));
        el.style.opacity = '0.4';
      });
      el.addEventListener('dragend', () => { el.style.opacity = '1'; });
    });
  }

  termList.innerHTML = belegte.length
    ? belegte.map(e => `<div style="${stil}">
        <span style="color:var(--text-muted);font-size:11px;min-width:16px;">#${e.nr}</span>
        <span style="color:var(--text-main);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(einheitBeschriftung(e.befund))}</span>
        <span style="color:var(--text-muted);flex-shrink:0;">${esc(datumKurz(e.termin.start_time))}</span>
      </div>`).join('')
    : '<span style="font-size:12px;color:var(--text-muted);font-style:italic;">Keine</span>';

  verdrahteSitzungsUmschalter();
  zeigeSitzungsSeiten({ offen: offene.length, vergeben: belegte.length });

  const leistBtn = document.getElementById('bkRxLeistungenBtn');
  if (leistBtn) {
    leistBtn.hidden = !patientId || typeof aufBehandlungen !== 'function';
    // Die gezeigte Verordnung öffnen, nicht „die neueste laufende" des Patienten:
    // bei einem Termin an einer abgerechneten VO landete die Behandlung sonst
    // still auf einer anderen VO (podoloji, PE-007 Nachtrag 11.10.2026). Ist sie
    // geschlossen, zeigt die Tagesbehandlung dort die PE-007-Sperre.
    const datum = booking?.start_time ? (alsBerlinDatum(booking.start_time) || undefined) : undefined;
    leistBtn.onclick = aufBehandlungen ? () => aufBehandlungen(patientId, { vordId: vord.id, datum }) : null;
  }

  panel.hidden = false;
  return true;
}

/**
 * behandlungsdoku-daten.js — Behandlungsdokumentation: laden, ordnen, speichern (Tabelle `behandlungsnotizen`, 0190).
 *
 * Warum: Bis 24.12.2026 gab es je Einheit eine freie Notiz ohne Verfasser und je Patient einen Sammeltext. Wer wissen
 * wollte, was bei den letzten Terminen war, musste Termin für Termin öffnen. Hier entsteht EINE Zeitleiste je Patient
 * über alle Verordnungen. Alte Sitzungsnotizen (`prescription_sessions.notes`) werden mitgelesen, nicht umkopiert.
 *
 * Verfasser, Zeitpunkt, Fassungsnummer und Storno-Person setzt die Datenbank. Ändern heißt neue Fassung, Löschen gibt es
 * nicht (§ 630f BGB). Das Recht „Notizen“ prüft die Datenbank; ohne Recht liefert sie nichts.
 * Zeichnen: behandlungsdoku.js. Erste Verwendung: Patientenakte, Termin-Panel, Sitzungsabschluss, Therapiebericht.
 */
'use strict';

import { terminZielToplam } from './sitzung-abgleich.js?v=20261231e';
import { ermittleSitzungKuerzel } from './heilmittel-kuerzel.js?v=20261231e';
import { alsBerlinDatum } from './berlin-datum.js';
import { berichtTeil, kategorienImText } from './doku-abschnitte.js?v=20261231k3';
import { personName } from './fahrtenbuch-ansicht.js?v=20261227st5';

/** Wert in der Datenbank → Beschriftung, in Anzeigereihenfolge. */
export const KATEGORIEN = Object.freeze({
  behandlung: 'Behandlung',
  befund: 'Befund',
  ziel: 'Therapieziel',
  eigenuebung: 'Eigenübungen',
  besonderheit: 'Besonderheit',
  absprache: 'Absprache',
});

/** Was in den Therapiebericht darf. Absprachen, Besonderheiten und Eigenübungen erscheinen nicht im Arztbericht, gehören aber zur Akte. */
const BERICHT_KATEGORIEN = ['behandlung', 'befund', 'ziel'];
/** @param {Eintrag} e */
export const darfInBericht = (e) => !e.storno && BERICHT_KATEGORIEN.includes(e.kategorie) && !!berichtTeil(e.text).trim();

export const MAX_TEXT = 8000;
export const DOKU_OFFEN_TAGE = 90;
export const WIRKUNG_OPTIONEN = Object.freeze([
  ['besser', 'Besser'],
  ['gleich', 'Gleich'],
  ['schlechter', 'Schlechter'],
]);
const SEITE = 1000;

/**
 * @typedef {{ id: string, eintragId: string, version: number, kategorie: string, text: string, wichtig: boolean,
 *   bookingId: string|null, prescriptionId: string|null, datum: string, verfasser: string|null, angelegt: string,
 *   geaendertVon: string|null, geaendertAm: string|null, storno: {am: string, von: string|null, grund: string}|null,
 *   fassungen: Array<{version: number, text: string, kategorie: string, von: string|null, am: string}>,
 *   anhaenge: any[], alt?: boolean }} Eintrag
 * @typedef {{ schluessel: string, datum: string, beginn: string|null, titel: string, bookingId: string|null, eintraege: Eintrag[] }} Gruppe
 */

/** Oberfläche schon neu, Datenbank noch ohne 0190 (kommt auf der Box vor): Die Akte läuft dann wie vorher. */
export const tabelleFehlt = (/** @type {any} */ error) => ['42P01', 'PGRST205'].includes(error?.code);

let tabelleBestaetigt = false;
/**
 * Gibt es die Tabelle aus 0190? Nur ein sicheres „fehlt“ zählt als Nein; hängt das Netz, wird nach 5 s weitergemacht und
 * das Speichern meldet den Fehler selbst.
 * @param {any} sb @param {string} ownerId
 */
export async function dokuTabelleDa(sb, ownerId) {
  if (tabelleBestaetigt) return true;
  try {
    const { error } = await mitFrist(sb.from('behandlungsnotizen').select('id').eq('owner_id', ownerId).limit(1), 5000);
    if (!error) tabelleBestaetigt = true;
    return !tabelleFehlt(error);
  } catch { return true; }
}

/** Heute in Berlin als JJJJ-MM-TT. */
export const heuteBerlin = () => alsBerlinDatum(new Date().toISOString());

/**
 * Fassungen zu Einträgen zusammenfassen: sichtbar ist die aktuelle, die älteren hängen daran.
 * @param {any[]} zeilen  Zeilen aus `behandlungsnotizen`, alle Fassungen
 * @param {any[]} [anhaenge]  Zeilen aus `patient_dokumente` mit `notiz_id`
 * @returns {Eintrag[]}
 */
export function baueEintraege(zeilen, anhaenge = []) {
  /** @type {Map<string, any[]>} */
  const nachEintrag = new Map();
  for (const z of zeilen || []) nachEintrag.set(z.eintrag_id, [...(nachEintrag.get(z.eintrag_id) || []), z]);
  const eintraege = [];
  for (const fassungen of nachEintrag.values()) {
    fassungen.sort((a, b) => a.version - b.version);
    const erste = fassungen[0];
    const jetzt = fassungen.find((f) => f.ist_aktuell) || fassungen[fassungen.length - 1];
    const ids = new Set(fassungen.map((f) => f.id));
    eintraege.push({
      id: jetzt.id, eintragId: jetzt.eintrag_id, version: jetzt.version, kategorie: jetzt.kategorie, text: jetzt.text,
      wichtig: !!jetzt.wichtig, bookingId: jetzt.booking_id || null, prescriptionId: jetzt.prescription_id || null,
      datum: jetzt.datum, verfasser: erste.verfasst_von || null, angelegt: erste.created_at,
      geaendertVon: jetzt.version > 1 ? jetzt.verfasst_von || null : null,
      geaendertAm: jetzt.version > 1 ? jetzt.created_at : null,
      storno: jetzt.storniert_am ? { am: jetzt.storniert_am, von: jetzt.storniert_von || null, grund: jetzt.storno_grund || '' } : null,
      fassungen: fassungen.filter((f) => f !== jetzt).reverse()
        .map((f) => ({ version: f.version, text: f.text, kategorie: f.kategorie, von: f.verfasst_von || null, am: f.created_at })),
      anhaenge: (anhaenge || []).filter((d) => ids.has(d.notiz_id)),
    });
  }
  return eintraege;
}

/** „KG · Einheit 3 von 6“, bei zwei Verordnungen im selben Termin beide. @param {any[]} sitzungen */
export function terminTitel(sitzungen) {
  const teile = (sitzungen || []).filter((s) => s.status !== 'cancelled').map((s) => {
    const rx = s.prescriptions || {};
    const ziel = terminZielToplam(rx);
    return [ermittleSitzungKuerzel(s, rx), s.session_number ? `Einheit ${s.session_number}${ziel ? ` von ${ziel}` : ''}` : '']
      .filter(Boolean).join(' · ');
  });
  return [...new Set(teile.filter(Boolean))].join(' + ');
}

/** Alte Sitzungsnotiz als Eintrag, nur zum Lesen. @param {any} s @param {string} datum @returns {Eintrag} */
const altEintrag = (s, datum) => ({ id: `alt:${s.id}`, eintragId: `alt:${s.id}`, version: 1, kategorie: 'behandlung', text: s.notes.trim(), wichtig: false,
  bookingId: s.booking_id || null, prescriptionId: s.prescription_id || null, datum, verfasser: null, angelegt: s.done_at || s.bookings?.start_time || '',
  geaendertVon: null, geaendertAm: null, storno: null, fassungen: [], anhaenge: [], alt: true });

/**
 * Zeitleiste: je Termin eine Gruppe, neueste zuerst; Einträge ohne Termin je Tag. Alte Sitzungsnotizen stehen beim Termin.
 * @param {{ eintraege: Eintrag[], sitzungen?: any[], termine?: any[] }} daten
 * @returns {Gruppe[]}
 */
export function gruppiere({ eintraege, sitzungen = [], termine = [] }) {
  /** @type {Map<string, any[]>} */
  const jeTermin = new Map();
  for (const s of sitzungen) if (s.booking_id) jeTermin.set(s.booking_id, [...(jeTermin.get(s.booking_id) || []), s]);
  const beginnVon = (/** @type {string} */ id) => termine.find((t) => t.id === id)?.start_time
    || (jeTermin.get(id) || []).find((s) => s.bookings?.start_time)?.bookings.start_time || null;

  /** @type {Map<string, Gruppe>} */
  const gruppen = new Map();
  const gruppe = (/** @type {string|null} */ bookingId, /** @type {string} */ datum) => {
    const schluessel = bookingId || `tag:${datum}`;
    let g = gruppen.get(schluessel);
    if (!g) {
      const beginn = bookingId ? beginnVon(bookingId) : null;
      const leistung = termine.find((t) => t.id === bookingId)?.services?.title;
      g = { schluessel, datum: beginn ? alsBerlinDatum(beginn) : datum, beginn, bookingId,
        titel: bookingId ? terminTitel(jeTermin.get(bookingId) || []) || leistung || 'Termin' : 'Ohne Termin', eintraege: [] };
      gruppen.set(schluessel, g);
    }
    return g;
  };
  for (const e of eintraege) gruppe(e.bookingId, e.datum).eintraege.push(e);
  for (const s of sitzungen) {
    const text = String(s.notes || '').trim();
    const datum = s.done_at || s.bookings?.start_time;
    if (!text || !(datum || s.booking_id)) continue;
    const g = gruppe(s.booking_id || null, alsBerlinDatum(datum || new Date().toISOString()));
    // Zwei Verordnungen im selben Termin tragen dieselbe Notiz doppelt.
    if (g.eintraege.some((e) => e.alt && e.text === text)) continue;
    g.eintraege.push(altEintrag(s, g.datum));
  }
  for (const g of gruppen.values()) g.eintraege.sort((a, b) => String(a.angelegt).localeCompare(String(b.angelegt)));
  return [...gruppen.values()].sort((a, b) => b.datum.localeCompare(a.datum) || String(b.beginn || '').localeCompare(String(a.beginn || '')));
}

/**
 * @param {Gruppe[]} gruppen
 * @param {{ filter?: string, suche?: string, von?: string, bis?: string }} [f]  filter: 'alle' | 'wichtig' | 'anhang' | Kategorie;
 *   von/bis: JJJJ-MM-TT, beide Tage zählen mit, leer = offen. Einträge ohne Datum passen zu keinem Zeitraum.
 * @returns {Gruppe[]}
 */
export function filtere(gruppen, { filter = 'alle', suche = '', von = '', bis = '' } = {}) {
  const wort = suche.trim().toLocaleLowerCase('de');
  const passt = (/** @type {Eintrag} */ e) => (filter === 'alle' || (filter === 'wichtig' ? e.wichtig && !e.storno : filter === 'anhang' ? e.anhaenge.length > 0 : e.kategorie === filter || (!e.storno && kategorienImText(e.text).has(filter))))
    && (!wort || e.text.toLocaleLowerCase('de').includes(wort));
  return gruppen.filter((g) => (!von && !bis) || (g.datum && (!von || g.datum >= von) && (!bis || g.datum <= bis)))
    .map((g) => ({ ...g, eintraege: g.eintraege.filter(passt) })).filter((g) => g.eintraege.length);
}

/** Zeilen „09.11.2026: Text“ für den Therapiebericht, älteste zuerst. @param {Gruppe[]} gruppen */
export function berichtText(gruppen) {
  return [...gruppen].reverse().flatMap((g) => g.eintraege.filter(darfInBericht)
    .map((e) => [g.datum.split('-').reverse().join('.'), e.kategorie === 'behandlung' ? '' : KATEGORIEN[/** @type {keyof typeof KATEGORIEN} */ (e.kategorie)], berichtTeil(e.text).trim().replace(/\s*\n\s*/g, ' ')]
      .filter(Boolean).join(': '))).join('\n');
}

/**
 * Dokumentation einer Verordnung zum Nachlesen neben dem Therapiebericht: Einträge ihrer Termine, neue wie alte, ohne Storniertes.
 * Fehlt die Tabelle noch (Box vor 0190), kommen die alten Sitzungsnotizen; solche ohne Datum stehen immer am Ende.
 * `fehler=true`: Stand unbekannt — nie „nichts dokumentiert“ anzeigen.
 * @param {any} sb @param {string} rxId
 * @returns {Promise<{ fehler: boolean, gruppen: Gruppe[], namen: Record<string, string> }>}
 */
export async function ladeBerichtDoku(sb, rxId) {
  const unbekannt = { fehler: true, gruppen: [], namen: {} };
  try {
    const [rx, alt] = await Promise.all([
      sb.from('prescriptions').select('owner_id, patient_id').eq('id', rxId).maybeSingle(),
      sb.from('prescription_sessions').select('id, prescription_id, booking_id, session_number, status, done_at, notes, heilmittel_index, bookings(id, start_time)')
        .eq('prescription_id', rxId).not('notes', 'is', null).order('session_number', { ascending: true }),
    ]);
    if (rx.error || alt.error) return unbekannt;
    const doku = rx.data?.patient_id ? await ladeDoku(sb, { ownerId: rx.data.owner_id, leadId: rx.data.patient_id }) : null;
    if (doku?.fehler) return unbekannt;
    const notizen = (alt.data || []).filter((/** @type {any} */ s) => s.notes?.trim());
    // Weder Abschluss noch Termin bekannt: ohne Datum zeigen, nicht mit dem heutigen.
    const datiert = (/** @type {any} */ s) => !!(s.done_at || s.bookings?.start_time);
    const ohneDatum = notizen.filter((/** @type {any} */ s) => !datiert(s)).map((/** @type {any} */ s) => altEintrag(s, ''));
    const termine = new Set((doku?.sitzungen || []).filter((s) => s.prescription_id === rxId && s.booking_id).map((s) => s.booking_id));
    // Erst auf die Verordnung eingrenzen, dann gruppieren: Beim Gruppieren fällt eine gleichlautende Notiz am selben Tag weg,
    // auch wenn sie zu einer anderen Verordnung gehört.
    const gruppen = gruppiere({
      eintraege: (doku?.gruppen || []).flatMap((g) => g.eintraege).filter((e) => !e.alt && !e.storno && (e.prescriptionId === rxId || termine.has(e.bookingId))),
      sitzungen: (doku?.verfuegbar ? doku.sitzungen.filter((s) => s.prescription_id === rxId || termine.has(s.booking_id)) : notizen).filter(datiert),
      termine: doku?.termine || [],
    });
    return { fehler: false, namen: doku?.namen || {},
      gruppen: [...gruppen, ...(ohneDatum.length ? [{ schluessel: 'ohne-datum', datum: '', beginn: null, titel: 'Ohne Datum', bookingId: null, eintraege: ohneDatum }] : [])] };
  } catch { return unbekannt; }
}

/**
 * Zeitleiste mit allen vergangenen Terminen: Was noch keinen Eintrag hat, steht als leere Gruppe an seinem Platz.
 * Abgesagte Termine fehlen schon in `termine`; „nicht erschienen“ ist gekennzeichnet und gilt nicht als offen.
 * @param {{ gruppen: Gruppe[], termine: any[], sitzungen: any[] }} daten
 * @returns {Array<Gruppe & { ausfall?: boolean }>} neueste zuerst
 */
export function mitLeerenTerminen({ gruppen, termine, sitzungen }) {
  const da = new Set(gruppen.map((g) => g.bookingId).filter(Boolean));
  const leere = termine.filter((t) => t.start_time && !da.has(t.id)).map((t) => ({
    schluessel: t.id, bookingId: t.id, datum: alsBerlinDatum(t.start_time), beginn: t.start_time, eintraege: [], ausfall: t.status === 'no_show',
    titel: terminTitel(sitzungen.filter((s) => s.booking_id === t.id)) || t.services?.title || 'Termin',
  }));
  return [...gruppen, ...leere].sort((a, b) => b.datum.localeCompare(a.datum) || String(b.beginn || '').localeCompare(String(a.beginn || '')));
}

/** Für die Terminkarte: erst Wichtiges, dann die zwei neuesten. @param {Gruppe[]} gruppen */
export function kurzfassung(gruppen) {
  const alle = gruppen.flatMap((g) => [...g.eintraege].reverse().map((e) => ({ ...e, datum: g.datum }))).filter((e) => !e.storno);
  const wichtig = alle.filter((e) => e.wichtig).slice(0, 3);
  const ids = new Set(wichtig.map((e) => e.id));
  return { wichtig, letzte: alle.filter((e) => !ids.has(e.id)).slice(0, 2), gesamt: alle.length };
}

/** Wer darf korrigieren und stornieren? Dieselbe Regel erzwingt die Datenbank. @param {Eintrag} e @param {{userId: string|null, ownerId: string|null}} wer */
export const darfAendern = (e, { userId, ownerId }) => !e.alt && !e.storno && !!userId && (userId === ownerId || userId === e.verfasser);

/** @param {(von: number, bis: number) => any} abfrage */
async function alleSeiten(abfrage) {
  const zeilen = [];
  for (let von = 0; ; von += SEITE) {
    const { data, error } = await abfrage(von, von + SEITE - 1);
    if (error) return { data: null, error };
    zeilen.push(...(data || []));
    if ((data || []).length < SEITE) return { data: zeilen, error: null };
  }
}

/**
 * Alles für die Zeitleiste eines Patienten.
 * `verfuegbar=false`: Tabelle fehlt noch. `fehler=true`: Stand unbekannt — nie „nichts dokumentiert“ anzeigen.
 * @param {any} sb
 * @param {{ ownerId: string, leadId: string }} wer
 * @returns {Promise<{ verfuegbar: boolean, fehler: boolean, anhangFehler: boolean, gruppen: Gruppe[], termine: any[], sitzungen: any[], namen: Record<string, string> }>}
 */
export async function ladeDoku(sb, { ownerId, leadId }) {
  const leer = { verfuegbar: true, fehler: false, anhangFehler: false, gruppen: [], termine: [], sitzungen: [], namen: {} };
  try {
    const [notizen, sitzungen, termine, dokumente] = await Promise.all([
      alleSeiten((von, bis) => sb.from('behandlungsnotizen').select('*').eq('owner_id', ownerId).eq('lead_id', leadId)
        .order('created_at', { ascending: true }).order('id', { ascending: true }).range(von, bis)),
      alleSeiten((von, bis) => sb.from('prescription_sessions')
        .select('id, prescription_id, booking_id, session_number, status, done_at, notes, heilmittel_index, prescriptions!inner(id, patient_id, owner_id, heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, doppelbehandlung, therapie_bereich, hinweise), bookings(id, start_time, status)')
        .eq('prescriptions.owner_id', ownerId).eq('prescriptions.patient_id', leadId).order('id', { ascending: true }).range(von, bis)),
      alleSeiten((von, bis) => sb.from('bookings').select('id, start_time, status, services:service_id (title)').eq('owner_id', ownerId).eq('lead_id', leadId)
        .neq('status', 'cancelled').lte('start_time', new Date().toISOString()).order('start_time', { ascending: false }).order('id', { ascending: false }).range(von, bis)),
      sb.from('patient_dokumente').select('id, notiz_id, dateiname, mime_type, storage_path, created_at').eq('owner_id', ownerId).eq('lead_id', leadId)
        .not('notiz_id', 'is', null).is('geloescht_at', null).order('created_at', { ascending: true }),
    ]);
    if (tabelleFehlt(notizen.error)) return { ...leer, verfuegbar: false };
    if (notizen.error || sitzungen.error || termine.error) return { ...leer, fehler: true };
    const eintraege = baueEintraege(notizen.data || [], dokumente.data || []);
    const ids = [...new Set((notizen.data || []).flatMap((/** @type {any} */ z) => [z.verfasst_von, z.storniert_von]).filter(Boolean))];
    /** @type {Record<string, string>} */
    const namen = {};
    if (ids.length) {
      const { data } = await sb.from('profiles').select('id, owner_first_name, owner_last_name, business_name').in('id', ids);
      for (const p of data || []) namen[p.id] = personName(p);
    }
    return { ...leer, anhangFehler: !!dokumente.error, namen, termine: termine.data || [], sitzungen: sitzungen.data || [],
      gruppen: gruppiere({ eintraege, sitzungen: sitzungen.data || [], termine: termine.data || [] }) };
  } catch { return { ...leer, fehler: true }; }
}

/** Ablehnungen der Datenbank (0190) → Satz für die Praxis. */
const MELDUNGEN = {
  NOTIZ_NUR_VERFASSER: 'Nur wer den Eintrag geschrieben hat oder die Praxisleitung kann ihn ändern.',
  NOTIZ_VERALTET: 'Der Eintrag wurde inzwischen von jemand anderem korrigiert. Ihr Text ist noch da. Bitte neu laden und vergleichen.',
  NOTIZ_ZUKUNFT: 'Das Datum liegt in der Zukunft.',
  DOKUMENTATION_STORNIERT: 'Dieser Eintrag wurde inzwischen storniert und kann nicht mehr geändert werden.',
  PRAXIS_NUR_LESEN: 'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.',
};
const WARTEZEIT = 30000;
const UNKLAR = 'Speichern nicht bestätigt. Ihr Text ist noch da. Bitte Verbindung prüfen und erneut speichern.';

/** Hängt das WLAN, soll das Fenster nicht für immer gesperrt bleiben. @param {any} abfrage @param {number} [ms] */
const mitFrist = (abfrage, ms = WARTEZEIT) => {
  /** @type {any} */
  let uhr;
  return Promise.race([Promise.resolve(abfrage), new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error('FRIST')), ms); })]).finally(() => clearTimeout(uhr));
};

/** @param {any} error */
export function fehlerText(error) {
  const bekannt = /** @type {Record<string, string>} */ (MELDUNGEN)[Object.keys(MELDUNGEN).find((k) => String(error?.message || '').includes(k)) || ''];
  if (bekannt) return bekannt;
  if (error?.code === '42501') return 'Nicht gespeichert: Für die Dokumentation fehlt das Recht „Notizen“.';
  if (/^(22|23|42|PGRST)/.test(error?.code || '')) return 'Nicht gespeichert. Ihr Text ist noch da, bitte Angaben prüfen.';
  return UNKLAR;
}

/**
 * Neuer Eintrag oder Korrektur (mit `basis`). Die `id` kommt vom offenen Formular und bleibt über Wiederholungen gleich:
 * Kam ein Versuch doch an, meldet die Datenbank 23505 und es entsteht kein zweiter Eintrag.
 * @param {any} sb
 * @param {{ id: string, ownerId: string, leadId: string, businessId?: string|null, bookingId?: string|null, datum: string,
 *   kategorie: string, text: string, wichtig: boolean, basis?: Eintrag|null }} e
 * `unklar`: Der Text kann schon angekommen sein. Wer wiederholt, muss denselben Text senden.
 * @returns {Promise<{ ok: true } | { ok: false, error: string, unklar?: boolean }>}
 */
export async function speichereEintrag(sb, e) {
  const text = e.text.trim();
  if (!text) return { ok: false, error: 'Bitte einen Text eingeben.' };
  const zeile = {
    id: e.id, owner_id: e.ownerId, lead_id: e.leadId, business_id: e.businessId || null, booking_id: e.bookingId || null,
    datum: e.datum, kategorie: e.kategorie, text, wichtig: !!e.wichtig,
    ...(e.basis ? { eintrag_id: e.basis.eintragId, version: e.basis.version + 1 } : { eintrag_id: e.id }),
  };
  try {
    const { error } = await mitFrist(sb.from('behandlungsnotizen').insert(zeile));
    if (!error) return { ok: true };
    if (error.code !== '23505') return { ok: false, error: fehlerText(error), unklar: fehlerText(error) === UNKLAR };
    const { data } = await mitFrist(sb.from('behandlungsnotizen').select('id, text, kategorie, wichtig').eq('id', e.id).maybeSingle());
    if (data && data.text === text && data.kategorie === e.kategorie && data.wichtig === !!e.wichtig) return { ok: true };
    return { ok: false, error: data ? 'Ein früherer Stand wurde schon gespeichert. Bitte neu laden und den Eintrag dort korrigieren.' : UNKLAR, unklar: !data };
  } catch { return { ok: false, error: UNKLAR, unklar: true }; }
}

/** Abfrage für `aendereMitGrund` (loeschen-geprueft.js): storniert, Zeit und Person setzt die Datenbank. @param {any} sb @param {Eintrag} e */
export const stornoAbfrage = (sb, e) => (/** @type {string} */ grund) =>
  sb.from('behandlungsnotizen').update({ storno_grund: grund }).eq('id', e.id);

/** Lange ID-Listen in handliche Blöcke teilen (vermeidet HTTP-414 bei `in(...)`). @template T @param {T[]} liste @param {number} [groesse] @returns {T[][]} */
export function inBloecken(liste, groesse = 100) {
  const out = [];
  for (let i = 0; i < (liste || []).length; i += groesse) out.push(liste.slice(i, i + groesse));
  return out;
}

/** Gregorische Datumsdifferenz für YYYY-MM-DD (immun gegen Sommer-/Winterzeitumstellung in Europe/Berlin). @param {string} heuteIso @param {number} tage */
export function datumVorTagenBerlin(heuteIso, tage) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(heuteIso || ''));
  if (!m) return '';
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) - Number(tage)));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

/**
 * Gemeinsames Muster für Verlaufsnotizen (`p_notiz`): nur Leistung/Maßnahmen und Wirkung.
 * Besonderheiten, Umfeldgespräch und Eigenübungen werden hier grundsätzlich nicht übernommen.
 * @param {{ massnahmen?: string, wirkung?: string, wirkungText?: string, kopf?: string }} [eingabe]
 */
export function formatiereVerlaufsNotiz({ massnahmen = '', wirkung = '', wirkungText = '', kopf = 'Maßnahmen' } = {}) {
  const m = String(massnahmen || '').trim();
  const wAuswahl = WIRKUNG_OPTIONEN.some(([k]) => k === wirkung) ? wirkung : '';
  const wText = String(wirkungText || '').trim();
  const zeilen = [];
  if (m) zeilen.push(`${kopf}: ${m}`);
  if (wAuswahl || wText) {
    const teil = [wAuswahl, wText].filter(Boolean).join(' — ');
    zeilen.push(`Wirkung: ${teil}`);
  }
  return zeilen.join('\n');
}

/**
 * Baut `p_notiz` für den Logopädie-Abschluss ausschließlich aus Maßnahmen und Wirkung.
 * Besonderheiten und Übungen für zu Hause werden hier grundsätzlich nicht übernommen.
 * @param {{ massnahmen?: string, wirkung?: string, wirkungText?: string }} [eingabe]
 */
export function formatiereLogoNotiz(eingabe = {}) {
  return formatiereVerlaufsNotiz({ ...eingabe, kopf: 'Maßnahmen' });
}

/**
 * Baut `p_notiz` für den Ergotherapie-Abschluss (Anlage 1 Nr. 3: erbrachte Leistung + Wirkung).
 * Nutzt dasselbe Muster wie Logopädie; Besonderheiten, Umfeldgespräch und Eigenübungen bleiben getrennt.
 * @param {{ leistung?: string, wirkung?: string, wirkungText?: string }} [eingabe]
 */
export function formatiereErgoNotiz({ leistung = '', wirkung = '', wirkungText = '' } = {}) {
  return formatiereVerlaufsNotiz({ massnahmen: leistung, wirkung, wirkungText, kopf: 'Leistung' });
}

/**
 * Vorschlag für „erbrachte Leistung“ aus dem bereits zugeordneten Heilmittel des Termins (nie aus der Diagnose).
 * @param {any} booking
 */
export function leistungVorschlagFuerTermin(booking) {
  const ausVo = [...new Set((booking?.prescription_sessions || [])
    .filter((/** @type {any} */ s) => s?.status !== 'cancelled')
    .map((/** @type {any} */ s) => String(s?.prescriptions?.heilmittel || '').trim())
    .filter(Boolean))];
  if (ausVo.length) return ausVo.join(' + ');
  return String(booking?.services?.title || '').trim();
}

/**
 * Vollständigkeitsprüfung Ergotherapie (D-02, D-03): Leistung oder Wirkung leer → unvollständig, Speichern bleibt möglich.
 * @param {{ leistung?: string, wirkung?: string, wirkungText?: string }} [eingabe]
 */
export function ergoVerlaufStatus({ leistung = '', wirkung = '', wirkungText = '' } = {}) {
  const fehlt = [];
  if (!String(leistung || '').trim()) fehlt.push('Leistung');
  if (!(WIRKUNG_OPTIONEN.some(([k]) => k === wirkung) || String(wirkungText || '').trim())) fehlt.push('Wirkung');
  return { unvollstaendig: fehlt.length > 0, fehlt };
}

/**
 * Extrahiert bei „Letzten Eintrag übernehmen“ ausschließlich Maßnahmen/Leistung.
 * Die Wirkung (Auswahl und Freitext) bleibt immer leer.
 * @param {string} text
 */
export function massnahmenAusNotiz(text) {
  const roh = String(text || '').trim();
  if (!roh) return '';
  const ohneWirkung = roh.replace(/(?:^|\n)Wirkung\s*:[\s\S]*$/i, '').trim();
  return ohneWirkung.replace(/^(?:Maßnahmen|Leistung)\s*:\s*/i, '').trim();
}

const datumDe = (/** @type {string} */ iso) => String(iso || '').split('-').reverse().join('.');
const patientAusRx = (/** @type {any} */ rx) => {
  const l = rx?.leads || {};
  return [l.first_name, l.last_name].filter(Boolean).join(' ').trim() || 'Patient';
};

/**
 * Wertet offene Behandlungsdokumentation ausschließlich für `stimme`-Verordnungen aus.
 * Als dokumentiert zählt NUR eine nicht-leere alte Sitzungsnotiz (`notes`) oder ein gültiger,
 * nicht stornierter `behandlung`-Eintrag am selben Termin (`befund`, `ziel`, `besonderheit`, `eigenuebung`, `absprache` zählen nicht).
 * Einheiten ohne Termin (gelöscht: die Datenbank leert `booking_id` in Sitzung und Eintrag) zählen als dokumentiert, wenn derselbe
 * Patient am selben Berliner Tag einen solchen Eintrag ohne Termin hat. Zwei Einheiten ohne Termin am selben Tag gelten damit
 * bewusst durch einen Eintrag als dokumentiert: Welche gemeint war, ist nach dem Löschen nicht mehr feststellbar.
 * Bereits abgerechnete Verordnungen bleiben ausdrücklich enthalten.
 * @param {{ sitzungen?: any[], notizen?: any[], heuteIso?: string, tage?: number, ohneZeitgrenze?: boolean, nurUserId?: string|null, bereiche?: string[] }} opts
 */
export function offeneDokuAuswerten({ sitzungen = [], notizen = [], heuteIso = heuteBerlin(), tage = DOKU_OFFEN_TAGE, ohneZeitgrenze = false, nurUserId = null, bereiche = ['stimme'] }) {
  const bereicheSet = new Set(Array.isArray(bereiche) && bereiche.length ? bereiche : ['stimme']);
  const dokumentierteTermine = new Set();
  const dokumentierteTage = new Set();   // `Patient|Datum`, nur Einträge ohne Termin
  for (const n of notizen || []) {
    if (!n || n.ist_aktuell === false || n.storniert_am) continue;
    if (n.kategorie === 'behandlung' && String(n.text || '').trim() !== '') {
      if (n.booking_id) dokumentierteTermine.add(n.booking_id);
      else if (n.lead_id && n.datum) dokumentierteTage.add(`${n.lead_id}|${n.datum}`);
    }
  }
  const startIso = ohneZeitgrenze ? '' : datumVorTagenBerlin(heuteIso, tage);
  const ergebnis = [];
  for (const s of sitzungen || []) {
    if (s?.status !== 'done') continue;
    const rx = s.prescriptions || {};
    if (!bereicheSet.has(rx.therapie_bereich)) continue;
    const userId = s.bookings?.user_id || null;
    if (nurUserId && userId !== nurUserId) continue;
    const datum = alsBerlinDatum(s.bookings?.start_time || s.done_at);
    if (!datum) continue;
    if (!ohneZeitgrenze && ((startIso && datum < startIso) || datum > heuteIso)) continue;
    if (String(s.notes || '').trim() !== '') continue;
    const leadId = rx.patient_id || rx.leads?.id || null;
    if (s.booking_id ? dokumentierteTermine.has(s.booking_id) : dokumentierteTage.has(`${leadId}|${datum}`)) continue;
    const abgerechnet = rx.status === 'billed' || rx.abrechnung_status === 'abgerechnet' || rx.abrechnung_status === 'gesendet';
    ergebnis.push({
      sessionId: s.id,
      bookingId: s.booking_id || null,
      prescriptionId: s.prescription_id || rx.id || null,
      leadId,
      patientName: patientAusRx(rx),
      datum,
      datumDe: datumDe(datum),
      heilmittel: rx.heilmittel || '',
      userId,
      abgerechnet,
    });
  }
  return ergebnis.sort((a, b) => b.datum.localeCompare(a.datum) || String(a.patientName).localeCompare(String(b.patientName), 'de'));
}

const OFFEN_SPALTEN = 'id, prescription_id, booking_id, session_number, status, done_at, notes, '
  + 'prescriptions!inner(id, owner_id, patient_id, therapie_bereich, status, abrechnung_status, heilmittel, leads!patient_id(id, first_name, last_name)), ';

/**
 * EINE Datenfunktion für „Dokumentation offen“ (Überblick, Startseite und Abrechnung).
 * Geladen wird nur, was gebraucht wird: erbrachte `stimme`-Einheiten im Zeitraum (`done_at` ist die Startzeit des Termins,
 * 0190), für Mitarbeitende nur eigene Termine. Mit `prescriptionIds` (Abrechnung) nur diese Verordnungen.
 * `fehler=true`: Stand unbekannt — nie „alles dokumentiert“ anzeigen.
 * @param {any} sb
 * @param {{ ownerId: string, heuteIso?: string, tage?: number, ohneZeitgrenze?: boolean, nurUserId?: string|null, prescriptionIds?: string[]|null, bereiche?: string[] }} opts
 */
export async function ladeOffeneDoku(sb, { ownerId, heuteIso = heuteBerlin(), tage = DOKU_OFFEN_TAGE, ohneZeitgrenze = false, nurUserId = null, prescriptionIds = null, bereiche = ['stimme'] }) {
  const bereicheListe = [...new Set(Array.isArray(bereiche) && bereiche.length ? bereiche : ['stimme'])];
  const leer = { verfuegbar: true, fehler: false, eintraege: [], tage, ohneZeitgrenze, bereiche: bereicheListe };
  const rxIds = prescriptionIds ? [...new Set(prescriptionIds.filter(Boolean))] : null;
  if (!sb || !ownerId || (rxIds && !rxIds.length)) return leer;
  try {
    // Ein Tag Luft für den Abstand Berlin–UTC; genau begrenzt offeneDokuAuswerten.
    const ab = ohneZeitgrenze ? '' : `${datumVorTagenBerlin(heuteIso, tage + 1)}T00:00:00Z`;
    const sitzungen = [];
    for (const block of rxIds ? inBloecken(rxIds) : [null]) {
      const res = await alleSeiten((von, bis) => {
        let q = sb.from('prescription_sessions')
          .select(`${OFFEN_SPALTEN}bookings${nurUserId ? '!inner' : ''}(id, start_time, user_id, status)`)
          .eq('status', 'done').eq('prescriptions.owner_id', ownerId);
        q = bereicheListe.length === 1
          ? q.eq('prescriptions.therapie_bereich', bereicheListe[0])
          : q.in('prescriptions.therapie_bereich', bereicheListe);
        if (block) q = q.in('prescription_id', block);
        if (ab) q = q.or(`done_at.gte.${ab},done_at.is.null`);
        if (nurUserId) q = q.eq('bookings.user_id', nurUserId);
        return mitFrist(q.order('id', { ascending: true }).range(von, bis));
      });
      if (res.error) return { ...leer, fehler: true };
      sitzungen.push(...(res.data || []));
    }
    const offen = (/** @type {any[]} */ notizen) => offeneDokuAuswerten({ sitzungen, notizen, heuteIso, tage, ohneZeitgrenze, nurUserId, bereiche: bereicheListe });
    const kandidaten = offen([]);
    const termine = [...new Set(kandidaten.map((e) => e.bookingId).filter(Boolean))];
    // Einheiten ohne Termin: Einträge ohne Termin dieser Patienten im betroffenen Zeitraum. Ohne solche Einheiten keine Abfrage.
    const ohneTermin = kandidaten.filter((e) => !e.bookingId && e.leadId);
    const tageOhne = ohneTermin.map((e) => e.datum).sort();
    const bloecke = [
      ...inBloecken(termine).map((ids) => (/** @type {any} */ q) => q.in('booking_id', ids)),
      ...inBloecken([...new Set(ohneTermin.map((e) => e.leadId))]).map((ids) => (/** @type {any} */ q) => q.is('booking_id', null)
        .in('lead_id', ids).gte('datum', tageOhne[0]).lte('datum', tageOhne[tageOhne.length - 1])),
    ];

    const notizen = [];
    for (const eingrenzen of bloecke) {
      const res = await alleSeiten((von, bis) => mitFrist(eingrenzen(sb.from('behandlungsnotizen')
        .select('id, booking_id, lead_id, datum, kategorie, text, ist_aktuell, storniert_am')
        .eq('owner_id', ownerId).eq('ist_aktuell', true).eq('kategorie', 'behandlung').is('storniert_am', null))
        .order('id', { ascending: true }).range(von, bis)));
      if (tabelleFehlt(res.error)) return { ...leer, verfuegbar: false };
      if (res.error) return { ...leer, fehler: true };
      notizen.push(...(res.data || []));
    }
    return { ...leer, eintraege: offen(notizen) };
  } catch { return { ...leer, fehler: true }; }
}

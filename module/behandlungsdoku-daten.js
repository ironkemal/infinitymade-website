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

import { terminZielToplam } from './sitzung-abgleich.js?v=20261103q';
import { ermittleSitzungKuerzel } from './heilmittel-kuerzel.js?v=20261103q';
import { alsBerlinDatum } from './berlin-datum.js';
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

/** Was in den Therapiebericht darf. Absprachen und Besonderheiten sind intern und gehen nicht an die Arztpraxis. */
const BERICHT_KATEGORIEN = ['behandlung', 'befund', 'ziel'];
/** @param {Eintrag} e */
export const darfInBericht = (e) => !e.storno && BERICHT_KATEGORIEN.includes(e.kategorie);

export const MAX_TEXT = 8000;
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
  const passt = (/** @type {Eintrag} */ e) => (filter === 'alle' || (filter === 'wichtig' ? e.wichtig && !e.storno : filter === 'anhang' ? e.anhaenge.length > 0 : e.kategorie === filter))
    && (!wort || e.text.toLocaleLowerCase('de').includes(wort));
  return gruppen.filter((g) => (!von && !bis) || (g.datum && (!von || g.datum >= von) && (!bis || g.datum <= bis)))
    .map((g) => ({ ...g, eintraege: g.eintraege.filter(passt) })).filter((g) => g.eintraege.length);
}

/** Zeilen „09.11.2026: Text“ für den Therapiebericht, älteste zuerst. @param {Gruppe[]} gruppen */
export function berichtText(gruppen) {
  return [...gruppen].reverse().flatMap((g) => g.eintraege.filter(darfInBericht)
    .map((e) => [g.datum.split('-').reverse().join('.'), e.kategorie === 'behandlung' ? '' : KATEGORIEN[/** @type {keyof typeof KATEGORIEN} */ (e.kategorie)], e.text.trim().replace(/\s*\n\s*/g, ' ')]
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
        .select('id, prescription_id, booking_id, session_number, status, done_at, notes, heilmittel_index, prescriptions!inner(id, patient_id, owner_id, heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, doppelbehandlung), bookings(id, start_time, status)')
        .eq('prescriptions.owner_id', ownerId).eq('prescriptions.patient_id', leadId).order('id', { ascending: true }).range(von, bis)),
      sb.from('bookings').select('id, start_time, status, services:service_id (title)').eq('owner_id', ownerId).eq('lead_id', leadId)
        .neq('status', 'cancelled').lte('start_time', new Date().toISOString()).order('start_time', { ascending: false }).limit(200),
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

/** Hängt das WLAN, soll das Fenster nicht für immer gesperrt bleiben. @param {any} abfrage */
const mitFrist = (abfrage) => {
  /** @type {any} */
  let uhr;
  return Promise.race([Promise.resolve(abfrage), new Promise((_, nein) => { uhr = setTimeout(() => nein(new Error('FRIST')), WARTEZEIT); })]).finally(() => clearTimeout(uhr));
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
 * @returns {Promise<{ ok: true } | { ok: false, error: string }>}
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
    if (error.code !== '23505') return { ok: false, error: fehlerText(error) };
    const { data } = await mitFrist(sb.from('behandlungsnotizen').select('id, text, kategorie, wichtig').eq('id', e.id).maybeSingle());
    if (data && data.text === text && data.kategorie === e.kategorie && data.wichtig === !!e.wichtig) return { ok: true };
    return { ok: false, error: data ? 'Ein früherer Stand wurde schon gespeichert. Bitte neu laden und den Eintrag dort korrigieren.' : UNKLAR };
  } catch { return { ok: false, error: UNKLAR }; }
}

/** Abfrage für `aendereMitGrund` (loeschen-geprueft.js): storniert, Zeit und Person setzt die Datenbank. @param {any} sb @param {Eintrag} e */
export const stornoAbfrage = (sb, e) => (/** @type {string} */ grund) =>
  sb.from('behandlungsnotizen').update({ storno_grund: grund }).eq('id', e.id);

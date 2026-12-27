/**
 * sitzung-abgleich.js — die Sitzungszeilen einer Verordnung auf die verordnete
 * Zahl der Einheiten nachziehen.
 *
 * Warum es das gibt
 * ─────────────────
 * `prescription_sessions` hält je verordneter Einheit eine Zeile. Angelegt
 * werden diese Zeilen aber an ZWEI Stellen, mit zwei verschiedenen Regeln:
 *
 *   • `saveRezept()`          — eine Zeile je `anzahl_einheiten`, nur beim
 *                               Anlegen der Verordnung.
 *   • `linkBookingsToPrescriptionSessions()` — eine Zeile je *Termin*, wenn
 *                               eine Serie gebucht wird.
 *
 * Läuft die zweite zuerst (oder die erste gar nicht, weil die Verordnung über
 * einen anderen Weg entstanden ist), bekommt die Verordnung genau so viele
 * Zeilen, wie zufällig Termine gebucht wurden — und niemand gleicht das je
 * wieder ab.
 *
 * Am 16.08.2026 in den Echtdaten gefunden: eine Verordnung über **18**
 * Einheiten mit **13** Sitzungszeilen, alle 13 in einem Rutsch fünf Minuten
 * nach dem Anlegen der Verordnung entstanden — die Handschrift des
 * Serien-Buchungspfads.
 *
 * Der sichtbare Schaden war der harmlose Teil: im Seitenbereich fehlten fünf
 * Einheiten, die man nicht auf den Kalender ziehen konnte. Der teure Teil ist
 * unsichtbar — nach der Regel in `sitzungsfortschritt.js` gilt eine Verordnung
 * erst als fertig, wenn die verordneten Einheiten auch erbracht sind. Fehlen
 * die Zeilen, wird sie nie `completed`, nie `abrechnung_status = 'bereit'`,
 * taucht nie in der §302-Liste auf und wird **nie abgerechnet — ohne
 * Fehlermeldung.** Dasselbe Muster wie am 12.08.2026 (siehe dort).
 *
 * Die Regel hier
 * ──────────────
 *     Sollzahl = `prescriptions.anzahl_einheiten`
 *     Fehlende Nummern aus 1…Soll werden ergänzt.
 *     Abgesagte Sitzungen zählen nicht: für sie kommt ein Ersatz mit neuer Nummer.
 *     Es wird NIE etwas gelöscht.
 *     Abgeschlossene Verordnungen werden NICHT angefasst.
 *
 * Die letzte Zeile ist keine Vorsicht, sondern Notwehr: im Bestand steckt eine
 * bereits abgerechnete Verordnung ohne Sitzungszeilen. Würde der Abgleich ihr
 * offene Sitzungen nachlegen, stünde eine abgeschlossene Abrechnung plötzlich
 * wieder als „in Behandlung" da. Die Ausschlussliste ist dieselbe, mit der die
 * App überall aktive Verordnungen abgrenzt (`completed`, `billed`,
 * `cancelled`).
 *
 * Nicht löschen ist Absicht. Eine Zeile oberhalb der Sollzahl kann ein echter,
 * bereits stattgefundener Termin sein (Nachbehandlung, Korrektur der
 * Einheitenzahl nach unten). Eine zu viel gezeigte Sitzung kostet einen Blick;
 * eine gelöschte Sitzung mit Termin kostet die Abrechnung.
 *
 * Das Ergänzen läuft über `upsert` auf den vorhandenen Eindeutigkeitsschlüssel
 * `(prescription_id, session_number)` — öffnen zwei Mitarbeiter dieselbe
 * Verordnung gleichzeitig, gewinnt der erste und der zweite läuft ins Leere,
 * statt dass ein Duplikat entsteht oder ein Fehler hochblubbert.
 */

import { istAktiveSitzung } from './sitzung-aktiv.js?v=20261226s3';

/**
 * @typedef {{ einheiten?: number | string | null, einheiten_zulaessig?: number | null, doppelbehandlung?: boolean | null, code?: string, bezeichnung?: string }} HeilmittelItemInput
 * @typedef {{
 *   heilmittel_items?: Array<HeilmittelItemInput | string> | null,
 *   anzahl_einheiten?: number | string | null,
 *   doppelbehandlung?: boolean | null,
 * }} RxTerminZielInput
 * @typedef {{
 *   session_number: number,
 *   status?: string | null,
 *   heilmittel_index?: number | null,
 *   bookings?: { status?: string | null } | null,
 * }} VorhandeneSitzung
 * @typedef {{
 *   prescription_id: string,
 *   session_number: number,
 *   status: string,
 *   heilmittel_index: number,
 * }} NeueSitzungsZeile
 * @typedef {{
 *   from: (table: string) => {
 *     select: (cols: string) => { eq: (col: string, val: string) => Promise<{ data: VorhandeneSitzung[] | null, error: { message: string } | null }> },
 *     upsert: (zeilen: NeueSitzungsZeile[], opts: { onConflict: string, ignoreDuplicates: boolean }) => Promise<{ error: { message: string } | null }>,
 *   }
 * }} SitzungSupabase
 */

/**
 * Welche Sitzungsnummern fehlen? Rein rechnerisch, ohne Datenbank — damit
 * prüfbar.
 *
 * @param {Array<{session_number:number}> | null | undefined} vorhandene
 * @param {number | string | null | undefined} anzahlEinheiten
 * @returns {number[]} fehlende Nummern, aufsteigend
 */
export function fehlendeSitzungsnummern(vorhandene, anzahlEinheiten) {
  const soll = Number(anzahlEinheiten);
  if (!Number.isFinite(soll) || soll < 1) return [];
  const da = new Set((vorhandene || []).map(s => Number(s.session_number)));
  /** @type {number[]} */
  const fehlt = [];
  for (let n = 1; n <= soll; n++) if (!da.has(n)) fehlt.push(n);
  return fehlt;
}

/**
 * Gleicht die Sitzungszeilen einer Verordnung an `anzahl_einheiten` an.
 *
 * Bewusst fehlertolerant: schlägt das Lesen oder Schreiben fehl, wird das
 * gemeldet, aber nichts geworfen. Der Abgleich hängt an einer Anzeige — er
 * darf den Seitenbereich niemals verhindern.
 *
 * @returns {Promise<{ergaenzt:number, fehler:string|null}>}
 */
export const ABGESCHLOSSEN = ['completed', 'billed', 'cancelled'];

/**
 * Wie viele Termine braucht eine Verordnung? Bei Doppelbehandlung zählt ein
 * Termin zwei verordnete Einheiten (HeilM-RL §12 Abs. 8 S. 6, gkv-302 27.10.2026):
 * 6 Einheiten = 3 Termine. Ungerade Menge → der letzte Termin ist einfach.
 *
 * @param {number | string | null | undefined} anzahlEinheiten
 * @param {boolean} [doppelbehandlung]
 * @returns {number | string | null | undefined}
 */
export function terminZiel(anzahlEinheiten, doppelbehandlung = false) {
  const n = Number.parseInt(String(anzahlEinheiten ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return anzahlEinheiten;
  return doppelbehandlung ? Math.ceil(n / 2) : n;
}

/**
 * Nur die neue Form { code, einheiten, … } meint mehrere Heilmittel. Altbestand
 * (Strings oder Objekte ohne `einheiten`) läuft über anzahl_einheiten — sonst
 * entstünden null Sitzungen und eine Kapazität von null.
 *
 * @param {unknown} items
 * @returns {boolean}
 */
export function istMehrfachItems(items) {
  return Array.isArray(items) && items.some(it => it && typeof it === 'object' && 'einheiten' in it && it.einheiten != null);
}

/**
 * Wie viele Einheiten einer Zeile geplant werden dürfen: die verordneten, höchstens die zulässigen.
 * `einheiten_zulaessig` setzt nur der Server (api-backend/lib/mengendeckel.js), heute nur in der Logopädie; die
 * Kassenabrechnung rechnet den Deckel selbst neu und verlässt sich nicht auf dieses Feld.
 * @param {HeilmittelItemInput | null | undefined} it
 */
export function zeilenMenge(it) {
  const max = it?.einheiten_zulaessig;
  return Number.isInteger(max) && Number(max) >= 0 ? Math.min(Number(it?.einheiten) || 0, Number(max)) : it?.einheiten;
}

/** Hat der Server eine zulässige Menge gesetzt? @param {RxTerminZielInput | null | undefined} rx */
export function istGedeckelt(rx) {
  return istMehrfachItems(rx?.heilmittel_items) && !!rx?.heilmittel_items?.some((it) => typeof it === 'object' && Number.isInteger(it?.einheiten_zulaessig));
}

/**
 * Verordnung so, wie die Kasse sie bezahlt: Menge je Zeile höchstens die zulässige, dazu nur so viele erbrachte
 * Sitzungen, die frühesten zuerst. Warum: Die Zuzahlung im Browser rechnete sonst 14 statt 10 Einheiten.
 * Ohne Deckel kommt dieselbe Verordnung zurück. Zuerst benutzt: zuzahlung-rechnen.js `zuzahlungFuerRezept()`.
 * @param {any} rx
 * @returns {any}
 */
export function aufZulaessigeMenge(rx) {
  if (!istGedeckelt(rx)) return rx;
  const items = rx.heilmittel_items.map((/** @type {any} */ it) => ({ ...it, einheiten: Number(zeilenMenge(it)) || 0 }));
  const frei = items.map((/** @type {any} */ it) => (it.doppelbehandlung ? Math.ceil(it.einheiten / 2) : it.einheiten));
  const erbracht = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s?.status === 'done')
    .sort((/** @type {any} */ a, /** @type {any} */ b) => String(a.done_at || '').localeCompare(String(b.done_at || '')))
    .filter((/** @type {any} */ s) => frei[s.heilmittel_index ?? 0]-- > 0);
  return {
    ...rx, heilmittel_items: items, prescription_sessions: erbracht,
    anzahl_einheiten: items.reduce((/** @type {number} */ a, /** @type {any} */ it) => a + it.einheiten, 0),
  };
}

/**
 * Aktive Sitzungen ohne die freien Zeilen über der zulässigen Menge. Solche Zeilen gibt es, wenn die Verordnung
 * angelegt wurde, bevor der Deckel galt oder bevor die Menge sank; gelöscht wird nie. Ohne Deckel unverändert.
 * Zuerst benutzt: Terminmaske (termin-verordnung.js), Seitenbereich im Kalender, Terminserie.
 * @template {{ status?: string | null, booking_id?: string | null, heilmittel_index?: number | null, session_number?: number }} S
 * @param {RxTerminZielInput | null | undefined} rx @param {S[]} aktive
 * @returns {S[]}
 */
export function planbareSitzungen(rx, aktive) {
  if (!istGedeckelt(rx)) return aktive;
  const zeilen = rx?.heilmittel_items || [];
  const zeile = (/** @type {S} */ s) => (zeilen.length > 1 ? s.heilmittel_index ?? 0 : 0);
  const belegt = (/** @type {S} */ s) => !!s.booking_id || ['done', 'completed'].includes(s.status || '');
  const frei = zeilen.map((roh, i) => {
    const it = typeof roh === 'object' ? roh : null;
    return Math.max(0, (Number(terminZiel(zeilenMenge(it), Boolean(it?.doppelbehandlung))) || 0) - aktive.filter((s) => zeile(s) === i && belegt(s)).length);
  });
  const behalten = new Set([...aktive].sort((a, b) => (a.session_number || 0) - (b.session_number || 0)).filter((s) => belegt(s) || frei[zeile(s)]-- > 0));
  return aktive.filter((s) => behalten.has(s));
}

/**
 * Gesamt-Terminziel einer Verordnung (bei mehreren Heilmittel-Items: Summe
 * der Terminziele je Item; sonst: terminZiel(anzahl_einheiten, doppelbehandlung)).
 *
 * @param {RxTerminZielInput | null | undefined} rx
 * @returns {number}
 */
export function terminZielToplam(rx) {
  if (!rx) return 0;
  if (istMehrfachItems(rx.heilmittel_items)) {
    let sum = 0;
    for (const rawIt of rx.heilmittel_items || []) {
      const it = rawIt && typeof rawIt === 'object' ? rawIt : null;
      const z = terminZiel(zeilenMenge(it), Boolean(it?.doppelbehandlung));
      const n = Number.parseInt(String(z ?? ''), 10);
      if (Number.isFinite(n) && n > 0) sum += n;
    }
    return sum;
  }
  const z = terminZiel(rx.anzahl_einheiten, Boolean(rx.doppelbehandlung));
  const n = Number.parseInt(String(z ?? ''), 10);
  return (Number.isFinite(n) && n > 0) ? n : (Number.parseInt(String(rx.anzahl_einheiten ?? ''), 10) || 0);
}

/**
 * @param {{
 *   supabase: SitzungSupabase | null | undefined,
 *   prescriptionId: string | null | undefined,
 *   anzahlEinheiten?: number | string | null,
 *   status?: string | null,
 *   heilmittelIndex?: number,
 *   doppelbehandlung?: boolean,
 *   items?: Array<HeilmittelItemInput | string> | null,
 * }} params
 * @returns {Promise<{ergaenzt:number, fehler:string|null}>}
 */
export async function gleicheSitzungenAb({ supabase, prescriptionId, anzahlEinheiten, status = null, heilmittelIndex = 0, doppelbehandlung = false, items = null }) {
  if (!supabase || !prescriptionId) return { ergaenzt: 0, fehler: null };
  if (status === 'parsed' || (status && ABGESCHLOSSEN.includes(status))) return { ergaenzt: 0, fehler: null };

  const { data: vorhandene, error: leseFehler } = await supabase
    .from('prescription_sessions')
    .select('session_number, status, heilmittel_index, bookings(status)')
    .eq('prescription_id', prescriptionId);
  if (leseFehler) return { ergaenzt: 0, fehler: leseFehler.message };

  const benutzte = new Set((vorhandene || []).map(s => Number(s.session_number)).filter(n => Number.isFinite(n) && n > 0));
  let naechsteNummer = 1;
  function naechsteFreieNummer() {
    while (benutzte.has(naechsteNummer)) {
      naechsteNummer++;
    }
    benutzte.add(naechsteNummer);
    return naechsteNummer;
  }

  /** @type {NeueSitzungsZeile[]} */
  const zeilen = [];

  if (istMehrfachItems(items)) {
    const itemsListe = Array.isArray(items) ? items : [];
    /** @type {Array<{ index: number, count: number }>} */
    const itemSlots = [];
    for (let i = 0; i < itemsListe.length; i++) {
      const rawIt = itemsListe[i];
      const it = rawIt && typeof rawIt === 'object' ? rawIt : null;
      const count = terminZiel(zeilenMenge(it), Boolean(it?.doppelbehandlung));
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
        itemSlots.push({ index: i, count });
      }
    }

    /** @param {VorhandeneSitzung} s @returns {number} */
    function getSessionIndex(s) {
      if (s.heilmittel_index !== undefined && s.heilmittel_index !== null) return s.heilmittel_index;
      if (itemSlots.length > 0) {
        let offset = 0;
        for (const slot of itemSlots) {
          if (s.session_number <= offset + slot.count) return slot.index;
          offset += slot.count;
        }
        return itemSlots[itemSlots.length - 1].index;
      }
      return 0;
    }

    for (let i = 0; i < itemsListe.length; i++) {
      const rawIt = itemsListe[i];
      const it = rawIt && typeof rawIt === 'object' ? rawIt : null;
      const ziel = terminZiel(zeilenMenge(it), Boolean(it?.doppelbehandlung));
      if (typeof ziel !== 'number' || !Number.isFinite(ziel) || ziel <= 0) continue;

      const vorhandenFuerItem = (vorhandene || []).filter(s =>
        istAktiveSitzung(s) && getSessionIndex(s) === i
      ).length;

      const bedarf = Math.max(0, ziel - vorhandenFuerItem);
      for (let k = 0; k < bedarf; k++) {
        zeilen.push({
          prescription_id: prescriptionId,
          session_number: naechsteFreieNummer(),
          status: 'planned',
          heilmittel_index: i,
        });
      }
    }
  } else {
    const soll = terminZiel(anzahlEinheiten, doppelbehandlung);
    const fehlt = fehlendeSitzungsnummern(vorhandene, soll);
    for (const n of fehlt) {
      zeilen.push({
        prescription_id: prescriptionId,
        session_number: n,
        status: 'planned',
        heilmittel_index: heilmittelIndex,
      });
      benutzte.add(n);
    }
    // Eine abgesagte Sitzung behält ihre Nummer, oben fehlt also nichts. Ersatz gibt es wie bei mehreren
    // Heilmitteln mit der nächsten freien Nummer, bis die verordnete Zahl wieder erreicht ist.
    const aktive = (vorhandene || []).filter(istAktiveSitzung).length;
    for (let n = aktive + fehlt.length; n < Number(soll); n++) {
      zeilen.push({
        prescription_id: prescriptionId,
        session_number: naechsteFreieNummer(),
        status: 'planned',
        heilmittel_index: heilmittelIndex,
      });
    }
  }

  if (!zeilen.length) return { ergaenzt: 0, fehler: null };

  const { error: schreibFehler } = await supabase
    .from('prescription_sessions')
    .upsert(zeilen, { onConflict: 'prescription_id,session_number', ignoreDuplicates: true });
  if (schreibFehler) return { ergaenzt: 0, fehler: schreibFehler.message };

  return { ergaenzt: zeilen.length, fehler: null };
}

/**
 * Zwei offene Einheiten tauschen ihr Heilmittel. Beide Zeilen gehen in EINEM Schreibvorgang.
 * Warum: Zwei einzelne Schreibvorgänge ließen bei einem Abbruch dazwischen eine Heilmittelzeile mit einer Einheit zu viel
 * und eine mit einer zu wenig stehen. Zuerst benutzt: Heilmittelwahl je Sitzung in verordnung-detail.js.
 * @param {{ supabase: any, a: any, b: any }} p  die Einheiten, wie der Bildschirm sie zeigt
 * @returns {Promise<void>} wirft mit Meldung; dann ist nichts geändert
 */
export async function tauscheHeilmittel({ supabase, a, b }) {
  const { data, error } = await supabase.from('prescription_sessions')
    .select('id,prescription_id,session_number,heilmittel_index,status').in('id', [a.id, b.id]);
  if (error) throw error;
  const stand = (/** @type {any} */ s) => (data || []).find((/** @type {any} */ x) => x.id === s.id && x.status === 'planned' && (x.heilmittel_index ?? 0) === (s.heilmittel_index ?? 0));
  const [neuA, neuB] = [stand(a), stand(b)];
  if (!neuA || !neuB) throw new Error('Die Sitzungen wurden inzwischen geändert. Bitte die Verordnung neu öffnen.');
  const zeile = (/** @type {any} */ s, /** @type {any} */ index) => ({ id: s.id, prescription_id: s.prescription_id, session_number: s.session_number, heilmittel_index: index ?? 0 });
  const { error: schreibFehler } = await supabase.from('prescription_sessions')
    .upsert([zeile(neuA, b.heilmittel_index), zeile(neuB, a.heilmittel_index)], { onConflict: 'id' });
  if (schreibFehler) throw schreibFehler;
}

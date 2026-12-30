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
import { aufteilungGilt, zaehltZurHoechstmenge } from './katalog-regeln.js?v=20261230of2';
import { istKassenVerordnung, sperrKurz, teileErbrachte } from './ergo-gueltigkeit.js?v=20261230of2';
import { istErgo } from './fachbereich-begriffe.js?v=20261229e13';

/**
 * @typedef {{ einheiten?: number | string | null, einheiten_zulaessig?: number | null, doppelbehandlung?: boolean | null, code?: string, bezeichnung?: string }} HeilmittelItemInput
 * @typedef {{
 *   heilmittel_items?: Array<HeilmittelItemInput | string> | null,
 *   anzahl_einheiten?: number | string | null,
 *   doppelbehandlung?: boolean | null,
 *   therapie_bereich?: string | null,
 *   hinweise?: string | null,
 *   behandlungsbeginn?: string | null,
 *   rezeptart?: string | null,
 *   rezept_typ?: string | null,
 *   is_blanko?: boolean | null,
 *   entlassmanagement?: boolean | null,
 *   entlassungsdatum?: string | null,
 *   prescription_sessions?: any[] | null,
 * }} RxTerminZielInput
 * @typedef {{
 *   session_number: number,
 *   status?: string | null,
 *   heilmittel_index?: number | null,
 *   done_at?: string | null,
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
 * Ist das eine Ergo-Verordnung? Trägt sie keinen Fachbereich (Altbestand), gilt der der Praxis, wie auf dem Server
 * (`fachbereichDerVerordnung`). Warum: Sonst zählte der Browser sechs Termine, wo die Kassendatei vier enthält.
 * Zuerst benutzt: `ergoSperre()`.
 * @param {{ therapie_bereich?: string | null } | null | undefined} rx
 */
export const istErgoVerordnung = (rx) => (rx?.therapie_bereich ? rx.therapie_bereich === 'ergo' : !!rx && istErgo());
/** Fachbereich für die Terminrechnung, siehe `istErgoVerordnung()`. @param {{ therapie_bereich?: string | null } | null | undefined} rx */
export const bereichVon = (rx) => (istErgoVerordnung(rx) ? 'ergo' : rx?.therapie_bereich);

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
 * `einheiten_zulaessig` setzt nur der Server (api-backend/lib/mengendeckel.js), in der Logopädie und der Ergotherapie; die
 * Kassenabrechnung rechnet den Deckel selbst neu und verlässt sich nicht auf dieses Feld.
 * @param {HeilmittelItemInput | null | undefined} it
 */
export function zeilenMenge(it) {
  const max = it?.einheiten_zulaessig;
  return Number.isInteger(max) && Number(max) >= 0 ? Math.min(Number(it?.einheiten) || 0, Number(max)) : it?.einheiten;
}

/** Doppelbehandlung mit einer zulässigen Menge unter der verordneten, nur Ergotherapie. @param {HeilmittelItemInput | null | undefined} it @param {string | null | undefined} bereich */
const gekuerztDoppelt = (it, bereich) => bereich === 'ergo' && !!it?.doppelbehandlung && Number.isInteger(it.einheiten_zulaessig) && Number(it.einheiten_zulaessig) < Number(it.einheiten);

/**
 * Termine für eine Heilmittelzeile. Kürzt die Höchstmenge eine Doppelbehandlung in der Ergotherapie auf eine ungerade Zahl,
 * wird abgerundet: Der Server rechnet jeden Doppeltermin mit zwei Einheiten, solange die verordnete Menge reicht, der letzte
 * wäre also eine Einheit zu viel und die Kassendatei hielte an (5 zulässig von 6: zwei Termine, nicht drei). Ohne Kürzung ist
 * der letzte Termin wie bisher einfach. Zuerst benutzt: `terminZielToplam()` und `gleicheSitzungenAb()`.
 * @param {HeilmittelItemInput | null | undefined} it  ohne die Einheiten aus dem alten System
 * @param {string | null | undefined} bereich  `therapie_bereich` der Verordnung
 * @returns {number}
 */
export function zeilenTermine(it, bereich) {
  if (gekuerztDoppelt(it, bereich)) return Math.floor(Number(zeilenMenge(it)) / 2);
  const n = Number.parseInt(String(terminZiel(zeilenMenge(it), Boolean(it?.doppelbehandlung)) ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Der Vermerk genau so, wie ihn der Import schreibt: beide Sätze hintereinander am Anfang der Hinweise. Ein einzelner Satz
// irgendwo im Text plant nichts um. Gleich wie api-backend/lib/altsystem-vermerk.js (`leseImportVermerk`), Test dort.
const IMPORT_VERMERK = new RegExp('^\\s*Aus Altsystem übernommen am \\d{2}\\.\\d{2}\\.\\d{4}(?: \\(VO-Nr\\. [^()]*\\))?\\.\\s+'
  + 'Teilweise im Altsystem erbracht: (\\d+) Einheit\\(en\\)(?: \\((Zeile \\d+: \\d+(?:, Zeile \\d+: \\d+)*)\\))?(?:, zuletzt am (\\d{2})\\.(\\d{2})\\.(\\d{4}))?\\.');
/** Höchstzahl der Einheiten einer Verordnung, falls die Menge fehlt. */
const MAX_EINHEITEN = 60;
const BERLIN_TAG = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/** Nur Ergotherapie. @param {RxTerminZielInput | null | undefined} rx */
function leseImportVermerk(rx) {
  const m = rx?.therapie_bereich === 'ergo' ? IMPORT_VERMERK.exec(String(rx.hinweise || '')) : null;
  if (!m) return null;
  return {
    einheiten: Number(m[1]), letzterTag: m[3] ? `${m[5]}-${m[4]}-${m[3]}` : null,
    zeilen: [...(m[2] || '').matchAll(/Zeile (\d+): (\d+)/g)].map((z) => ({ nr: Number(z[1]), einheiten: Number(z[2]) })),
  };
}

/**
 * Einheiten, die schon das alte System erbracht hat, je Heilmittelzeile. Nur Ergotherapie: Dort übernimmt der Import
 * begonnene Verordnungen und vermerkt die Zahl in `hinweise` (verordnung-import-ergo.js). Physio übernimmt keine
 * begonnenen, die Podologie trägt die alten Tage einzeln nach.
 * @param {RxTerminZielInput | null | undefined} rx
 * @returns {number[]}  leer = nichts aus dem alten System
 */
export function altsystemEinheiten(rx) {
  const v = leseImportVermerk(rx);
  if (!v) return [];
  return v.zeilen.length ? v.zeilen.map((z) => z.einheiten) : v.einheiten ? [v.einheiten] : [];
}

/** Gibt es diesen Kalendertag? @param {string} tag JJJJ-MM-TT */
const gibtEs = (tag) => { const d = new Date(`${tag}T12:00:00Z`); return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(tag); };
/** @param {string} tag */
const deutsch = (tag) => tag.split('-').reverse().join('.');

/** Zulässige Einheiten je Zeile, wie der Server sie gespeichert hat; null = kein Deckel. @param {any} items @returns {number[] | null} */
const gespeicherteGrenze = (items) => (Array.isArray(items) && items.length && items.every((/** @type {any} */ it) => Number.isInteger(it?.einheiten_zulaessig))
  ? items.map((/** @type {any} */ it) => Math.min(Number(it.einheiten) || 0, it.einheiten_zulaessig)) : null);

/**
 * Mehr alte Einheiten, als die Kasse bezahlt (E6e)? Warum: 11 von 12 im alten System bei zulässig 10 heißt, hier ist nichts mehr zu
 * planen und die Verordnung gehört ins alte System. Zuerst benutzt: `altsystemVermerkFehler()`.
 * @param {{ einheiten: number, zeilen: { nr: number, einheiten: number }[] }} vermerk
 * @param {number[] | null} zulaessig  je Heilmittelzeile; null = keine Grenze überschritten
 * @returns {string | null}
 */
function ueberZulaessig({ einheiten, zeilen }, zulaessig) {
  if (!zulaessig) return null;
  const max = zulaessig.reduce((a, b) => a + b, 0);
  if (einheiten > max) return `im alten System sind ${einheiten} Einheiten erbracht, abrechenbar sind höchstens ${max}`;
  const zuViel = zulaessig.length > 1 ? (zeilen.length ? zeilen : [{ nr: 1, einheiten }]).find((z, i) => z.einheiten > zulaessig[i]) : null;
  return zuViel ? `Zeile ${zuViel.nr}: im alten System sind ${zuViel.einheiten} Einheiten erbracht, abrechenbar sind dort höchstens ${zulaessig[zuViel.nr - 1]}` : null;
}

/**
 * Kann der Vermerk stimmen? Dieselbe Prüfung wie im Server (altsystem-vermerk.js, dort steht das Warum); hier entscheidet
 * sie, dass nichts Zusätzliches geplant wird. Zuerst benutzt: `ohneAltsystem()`.
 * @param {RxTerminZielInput | null | undefined} rx
 * @param {string} [heute]  JJJJ-MM-TT (Berlin)
 * @returns {string | null}  Grund als Satzteil; null = möglich oder kein Vermerk des Imports
 */
export function altsystemVermerkFehler(rx, heute = BERLIN_TAG.format(new Date())) {
  const v = leseImportVermerk(rx);
  if (!rx || !v) return null;
  const { einheiten, zeilen, letzterTag } = v;
  const items = Array.isArray(rx.heilmittel_items) ? /** @type {any[]} */ (rx.heilmittel_items) : null;
  const summe = zeilen.reduce((a, z) => a + z.einheiten, 0), verordnet = Number(rx.anzahl_einheiten) || 0;
  if (zeilen.length && summe !== einheiten) return `die Zeilen ergeben ${summe} Einheiten, angegeben sind ${einheiten}`;
  if (zeilen.some((z, i) => z.nr !== i + 1)) return 'die Zeilen sind nicht der Reihe nach nummeriert (Zeile 1, Zeile 2 …)';
  if (items && zeilen.length > Math.max(1, items.length)) return `${zeilen.length} Zeilen im alten System, verordnet ist nur ${Math.max(1, items.length)} Heilmittel`;
  if (verordnet && einheiten > verordnet) return `${einheiten} Einheiten im alten System, verordnet sind ${verordnet}`;
  if (einheiten > MAX_EINHEITEN) return `${einheiten} Einheiten im alten System, möglich sind höchstens ${MAX_EINHEITEN}`;
  if (items && items.length > 1) {
    const zuViel = (zeilen.length ? zeilen : [{ nr: 1, einheiten }]).find((z, i) => items[i]?.einheiten != null && z.einheiten > Number(items[i].einheiten));
    if (zuViel) return `Zeile ${zuViel.nr}: ${zuViel.einheiten} Einheiten im alten System, verordnet sind ${items[zuViel.nr - 1].einheiten}`;
  }
  const zuViele = ueberZulaessig(v, gespeicherteGrenze(items));
  if (zuViele) return zuViele;
  if (!einheiten || !letzterTag) return null;
  if (!gibtEs(letzterTag)) return `den letzten Behandlungstag ${deutsch(letzterTag)} gibt es nicht`;
  if (letzterTag > heute) return `der letzte Behandlungstag (${deutsch(letzterTag)}) liegt in der Zukunft`;
  const beginn = String(rx.behandlungsbeginn || '').slice(0, 10);
  if (beginn && letzterTag < beginn) return `der letzte Behandlungstag (${deutsch(letzterTag)}) liegt vor dem ersten (${deutsch(beginn)})`;
  return null;
}

/**
 * Summe der alten Einheiten (0 = keine). Warum: „erbracht“-Zähler zeigten sonst 2 von 10, obwohl 5 erbracht sind.
 * Zuerst benutzt: Zuzahlungskorrektur (zuzahlung-korrektur.js) und die Zähler in Akte, Panel und Listen.
 * @param {RxTerminZielInput | null | undefined} rx
 */
export const altsystemSumme = (rx) => altsystemEinheiten(rx).reduce((a, b) => a + b, 0);

/** Letzter Behandlungstag im alten System (JJJJ-MM-TT) oder null. @param {RxTerminZielInput | null | undefined} rx */
export const altsystemLetzterTag = (rx) => (altsystemSumme(rx) ? leseImportVermerk(rx)?.letzterTag ?? null : null);

/** Spalten, die `ergoSperre()` aus `prescriptions` braucht. Zuerst benutzt: `gleicheSitzungenAb()`. */
export const SPERR_FELDER = 'therapie_bereich, hinweise, is_blanko, rezeptart, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), behandlungsbeginn';

/**
 * Sind Termine dieser Ergo-Verordnung verfallen, weil die Pause zu lang war, weil sie nach dem 12. Tag im
 * Entlassmanagement lagen oder weil der erste dort nach dem 7. Tag kam? Die Regel steht in ergo-gueltigkeit.js; der Server rechnet damit Kassendatei und Zuzahlung
 * (api-backend/lib/ergo-sperre.js). Warum hier: Zähler, Planung und Betrag im Browser nennen so dieselben Termine.
 * Fehlt `is_blanko`, hat der Aufrufer die Spalten nicht geladen: Dann wird nichts gesperrt statt falsch gesperrt.
 * Zuerst benutzt: `planbareSitzungen()`.
 * @param {any} rx  mit SPERR_FELDER @param {any[] | null | undefined} [sitzungen]  mit status und done_at
 * @param {string | null} [heute]  JJJJ-MM-TT, nur für Beträge: Dann sperrt auch, was niemand mehr rechtzeitig erbringen kann.
 *   Planung und Zähler lassen es weg, sonst ließe sich ein vergessener Termin nicht mehr nachtragen.
 * @returns {{ abrechenbar: any[], gesperrt: any[], sperre: import('./ergo-gueltigkeit.js').Sperre } | null}  null = nichts verfallen
 */
export function ergoSperre(rx, sitzungen = rx?.prescription_sessions, heute = null) {
  const teilung = teileErgo(rx, sitzungen, heute);
  return teilung?.sperre ? { abrechenbar: teilung.abrechenbar, gesperrt: teilung.gesperrt, sperre: teilung.sperre } : null;
}

/** @param {any} rx @param {any[] | null | undefined} sitzungen @param {string | null} heute  siehe `ergoSperre()`; null = keine Ergo-Verordnung oder nicht geladen */
function teileErgo(rx, sitzungen, heute) {
  if (!istErgoVerordnung(rx) || rx.is_blanko === undefined || !Array.isArray(sitzungen)) return null;
  return teileErbrachte(rx, sitzungen.filter((s) => s?.status === 'done'), {
    tagVon: (/** @type {string} */ z) => (Number.isNaN(Date.parse(z)) ? null : BERLIN_TAG.format(new Date(z))), letzterTagDavor: altsystemLetzterTag(rx), heute,
    ersterTagDavor: altsystemSumme(rx) ? String(rx.behandlungsbeginn || '').slice(0, 10) : null,
  });
}

/**
 * Pausen über 14 Tage bis zur ersten Sperre und die Summe der begründeten Tage. null = Pausen spielen keine Rolle
 * (Blanko, privat, anderer Fachbereich). Zuerst benutzt: ergo-pausengrund.js `pausengrundHtml()`.
 * @param {any} rx  mit SPERR_FELDER und prescription_sessions
 * @returns {{ pausen: import('./ergo-gueltigkeit.js').Pause[], summe: number } | null}
 */
export function pausenLage(rx) {
  const teilung = rx?.is_blanko || !istKassenVerordnung(rx) ? null : teileErgo(rx, rx?.prescription_sessions, null);
  return teilung ? { pausen: teilung.pausen, summe: teilung.pausen.reduce((/** @type {number} */ n, /** @type {import('./ergo-gueltigkeit.js').Pause} */ p) => n + (p.grund ? p.tage : 0), 0) } : null;
}

/**
 * Kurzer Satz, wenn Termine verfallen sind, sonst leer. Zuerst benutzt: `ladeFreieSitzungen()` und Terminfenster.
 * @param {any} rx @param {any[] | null | undefined} [sitzungen]
 */
export const verfallenText = (rx, sitzungen = rx?.prescription_sessions) => {
  const t = ergoSperre(rx, sitzungen);
  return t ? sperrKurz(t.sperre) : '';
};

/**
 * Zahl der erbrachten Termine, die zählen: ohne die verfallenen. Warum: Neben „4 abrechenbar“ darf kein Zähler „10 von 4“
 * zeigen. Zuerst benutzt: Zähler in Akte, Panel und Listen, immer zusammen mit `gesamtMenge()`.
 * @param {any} rx @param {any[] | null | undefined} [sitzungen]
 */
export const erbrachteTermine = (rx, sitzungen = rx?.prescription_sessions) => (ergoSperre(rx, sitzungen)?.abrechenbar
  ?? (sitzungen || []).filter((/** @type {any} */ s) => ['done', 'completed'].includes(s?.status))).length;

/** Verordnung ohne die verfallenen Termine und ohne den Rest der Menge, den sie mitnehmen. @param {any} rx @param {NonNullable<ReturnType<typeof ergoSperre>>} t */
function ohneVerfallene(rx, t) {
  const alt = t.sperre.grund === 'entlassbeginn' ? [] : altsystemEinheiten(rx), items = istMehrfachItems(rx.heilmittel_items) ? rx.heilmittel_items : null;
  const kuerze = (/** @type {any} */ zeile, /** @type {any} */ menge, /** @type {number} */ i) => Math.min(Number(menge) || 0, (alt[i] || 0)
    + (zeile?.doppelbehandlung ? 2 : 1) * t.abrechenbar.filter((s) => !items || items.length < 2 || (s.heilmittel_index ?? 0) === i).length);
  const neu = items?.map((/** @type {any} */ it, /** @type {number} */ i) => (it && typeof it === 'object' ? { ...it, einheiten: kuerze(it, it.einheiten, i) } : it));
  return {
    ...rx, prescription_sessions: t.abrechenbar, ergo_sperre: t.sperre, ...(neu ? { heilmittel_items: neu } : {}),
    anzahl_einheiten: neu ? neu.reduce((/** @type {number} */ n, /** @type {any} */ it) => n + (Number(it?.einheiten) || 0), 0) : kuerze(rx, rx.anzahl_einheiten, 0),
  };
}

/**
 * Dieselbe Verordnung nur mit den Einheiten, die in Praxura noch zu planen sind. Warum: Die Verordnung behält ihre
 * volle Menge (danach richten sich Zuzahlung und Höchstmenge), Termine gibt es aber nur für den Rest — sonst würden
 * die alten Einheiten ein zweites Mal behandelt. Zuerst benutzt: `terminZielToplam()` und `gleicheSitzungenAb()`.
 * Die alten Einheiten gehen von der verordneten und von der zulässigen Menge ab: 12 verordnet, 10 zulässig, 3 erbracht heißt 7 geplant.
 * Kann der Vermerk nicht stimmen (30 von 10 Einheiten), bleibt nichts zu planen: lieber kein Termin als ein geratener.
 * @template {RxTerminZielInput | null | undefined} T
 * @param {T} rx @param {string} [heute] @returns {T}
 */
export function ohneAltsystem(rx, heute) {
  const alt = altsystemEinheiten(rx), halt = altsystemVermerkFehler(rx, heute) !== null;
  if (!rx || (!alt.length && !halt)) return rx;
  const summe = alt.reduce((a, b) => a + b, 0);
  const rest = (/** @type {unknown} */ menge, /** @type {number} */ weg) => (halt ? 0 : Math.max(0, (Number(menge) || 0) - weg));
  return {
    ...rx, anzahl_einheiten: rest(rx.anzahl_einheiten, summe),
    ...(istMehrfachItems(rx.heilmittel_items) ? {
      heilmittel_items: rx.heilmittel_items?.map((it, i) => (it && typeof it === 'object' ? {
        ...it, einheiten: rest(it.einheiten, alt[i] || 0),
        ...(Number.isInteger(it.einheiten_zulaessig) ? { einheiten_zulaessig: rest(it.einheiten_zulaessig, alt[i] || 0) } : {}),
      } : it)),
    } : {}),
  };
}

/** Hat der Server eine zulässige Menge gesetzt? @param {RxTerminZielInput | null | undefined} rx */
export function istGedeckelt(rx) {
  return istMehrfachItems(rx?.heilmittel_items) && !!rx?.heilmittel_items?.some((it) => typeof it === 'object' && Number.isInteger(it?.einheiten_zulaessig));
}

/** Sichtbar, solange die zulässige Menge nach einer Korrektur der Einheiten nicht neu berechnet ist. */
export const MENGE_VERALTET_TEXT = 'Die abrechenbare Menge ist nach der Änderung der Einheiten noch nicht neu berechnet. Bitte die Verordnung öffnen und „Neu berechnen“ wählen.';

/**
 * Passt die gespeicherte zulässige Menge nicht mehr zu den verordneten Einheiten? Warum: „Einheiten korrigieren“ senkt in der
 * Datenbank nur die Einheiten. Aus 6 + 6 (zulässig 5 + 5) wird 4 + 6 und der Browser plante 9 statt 10. Bis der Server neu
 * gerechnet hat, wird deshalb nicht geplant. Dieselbe Regel wie auf dem Server: `aufteilungGilt`, dort über `wunschGilt`.
 * Ein Heilmittel allein plant auch mit der alten Zahl richtig. Zuerst benutzt: `gleicheSitzungenAb()`.
 * @param {RxTerminZielInput | null | undefined} rx
 * @returns {boolean}
 */
export function mengeVeraltet(rx) {
  const items = /** @type {any[]} */ (rx?.heilmittel_items);
  if (!istErgoVerordnung(rx) || !istGedeckelt(rx) || items.length < 2) return false;
  const zulaessig = items.map((it) => it?.einheiten_zulaessig);
  return !aufteilungGilt(items, items.map((it) => Number(it?.einheiten) || 0), zulaessig.reduce((a, b) => a + (Number(b) || 0), 0), zulaessig);
}

/**
 * Satz zu Einheiten, die keinen ganzen Doppeltermin mehr ergeben, sonst leer. Warum: Von 10 zulässigen werden dann nur 9
 * geplant, und das soll niemand suchen müssen. Zuerst benutzt: verordnung-detail.js.
 * @param {(RxTerminZielInput & { prescription_sessions?: any[] | null }) | null | undefined} rx
 * @returns {string}
 */
export function restEinheitSatz(rx) {
  if (!istGedeckelt(rx) || mengeVeraltet(rx)) return '';
  const items = /** @type {any[]} */ (ohneAltsystem(rx)?.heilmittel_items);
  const erbracht = (/** @type {number} */ i) => (rx?.prescription_sessions || []).filter((s) => ['done', 'completed'].includes(s?.status) && (items.length < 2 || (s.heilmittel_index ?? 0) === i)).length;
  const n = items.filter((it, i) => gekuerztDoppelt(it, bereichVon(rx)) && Number(zeilenMenge(it)) % 2 === 1 && erbracht(i) <= zeilenTermine(it, 'ergo')).length;
  if (!n) return '';
  return n === 1 ? '1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin.'
    : `${n} Einheiten bleiben übrig, je Heilmittel eine. Sie ergeben keinen ganzen Doppeltermin.`;
}

/** Zählt der Zähler hier Termine statt Einheiten? Ergotherapie mit Deckel und Doppelbehandlung. @param {RxTerminZielInput | null | undefined} rx */
const zaehltTermine = (rx) => istErgoVerordnung(rx) && istGedeckelt(rx) && !!rx?.heilmittel_items?.some((it) => typeof it === 'object' && it?.doppelbehandlung);

/**
 * Verordnete und abrechenbare Einheiten, die zur Höchstmenge zählen: 12 Behandlungen und 1 Bedarfsanalyse sind 12, nicht 13.
 * Warum: Knopf, Angabe und Befundtext nennen so dieselbe Zahl. Zuerst benutzt: verordnung-klaerung.js `mengenKnopfHtml()`.
 * @param {RxTerminZielInput | null | undefined} rx
 * @returns {{ verordnet: number, abrechenbar: number } | null}  null, solange der Server keine zulässige Menge gesetzt hat
 */
export function vorrangigeMengen(rx) {
  if (!istGedeckelt(rx)) return null;
  const items = /** @type {any[]} */ (rx?.heilmittel_items);
  const zaehlt = items.filter((it) => items.length < 2 || zaehltZurHoechstmenge(it));
  const summe = (/** @type {(it: any) => unknown} */ von) => zaehlt.reduce((n, it) => n + (Number(von(it)) || 0), 0);
  return { verordnet: summe((it) => it?.einheiten), abrechenbar: summe(zeilenMenge) };
}

/** Dieselben Codes wie MENGEN_CODES in api-backend/lib/mengen-klaerung.js. */
export const MENGEN_CODES = ['OVER_HOECHSTMENGE', 'OVER_12_WEEKS_HEURISTIC', 'LHB_BVB_ALTER'];

/**
 * Hat die Praxis „Höchstens X abrechnen“ bestätigt und gilt das noch? Nach einer Änderung meldet der Server die Menge
 * wieder als offene Klärung, dann zählt eine ältere Bestätigung nicht. Zuerst benutzt: verordnung-pruefung.js.
 * @param {{ warnings?: unknown } | null | undefined} rx
 */
export function mengeBestaetigt(rx) {
  const mengen = (Array.isArray(rx?.warnings) ? rx.warnings : []).filter((/** @type {any} */ w) => MENGEN_CODES.includes(w?.code));
  return mengen.some((/** @type {any} */ w) => w.bestaetigt === true) && !mengen.some((/** @type {any} */ w) => w.art === 'klaerung');
}

/**
 * „12 verordnet, 10 abrechenbar“ nach der Bestätigung, sonst leer. Zuerst benutzt: verordnung-detail.js `_merkmale()`.
 * @param {any} rx
 */
export function mengenAngabe(rx) {
  const m = mengeBestaetigt(rx) ? vorrangigeMengen(rx) : null;
  return m && m.abrechenbar < m.verordnet ? `${m.verordnet} verordnet, ${m.abrechenbar} abrechenbar` : '';
}

/**
 * Einheiten der ganzen Verordnung für „9 von … erbracht“: bei Ergo höchstens die zulässige Menge, alte Einheiten eingeschlossen.
 * Warum: Bei 12 verordneten und 10 zulässigen stand nach der letzten Behandlung „noch 2 offen“ (E6e). Logopädie zeigt
 * weiter die verordnete Zahl. Mit Doppelbehandlung ist es die Zahl der planbaren Termine, denn gezählt werden Sitzungen: Sonst
 * wartete der Zähler nach 2 + 5 Terminen auf eine zehnte Einheit, die es nicht geben kann. Sind Termine verfallen, kommt
 * keiner mehr dazu: Dann ist es die Zahl der gültigen. Zuerst benutzt: termin-aktionen.js.
 * @param {RxTerminZielInput | null | undefined} rx
 * @returns {number | string | null | undefined}
 */
export function gesamtMenge(rx) {
  if (ergoSperre(rx)) return terminZielToplam(rx) + altsystemSumme(rx);
  if (!istErgoVerordnung(rx) || !istGedeckelt(rx)) return rx?.anzahl_einheiten;
  if (zaehltTermine(rx)) return terminZielToplam(rx) + altsystemSumme(rx);
  return rx?.heilmittel_items?.reduce((n, it) => n + (typeof it === 'object' ? Number(zeilenMenge(it)) || 0 : 0), 0);
}

/**
 * Zahl hinter „Sitzung 3 von …“: Sitzungen zählen in Praxura ab 1, also ohne die Einheiten aus dem alten System.
 * Zuerst benutzt: kalender-block.js.
 * @param {RxTerminZielInput | null | undefined} rx
 */
export const zaehlerMenge = (rx) => (zaehltTermine(rx) || ergoSperre(rx) ? terminZielToplam(rx) : gesamtMenge(ohneAltsystem(rx)));

/**
 * Verordnung so, wie die Kasse sie bezahlt: Menge je Zeile höchstens die zulässige, dazu nur so viele erbrachte
 * Sitzungen, die frühesten zuerst. Warum: Die Zuzahlung im Browser rechnete sonst 14 statt 10 Einheiten.
 * Eine Einheit, die keinen ganzen Doppeltermin ergibt, zählt nicht (Ergotherapie), außer sie ist schon erbracht.
 * Verfallene Termine (`ergoSperre`) fallen vorher weg, wie auf dem Server. Ohne Deckel und ohne Sperre kommt dieselbe
 * Verordnung zurück. Zuerst benutzt: zuzahlung-rechnen.js `zuzahlungFuerRezept()`.
 * @param {any} verordnung @param {string | null} [heute]  siehe `ergoSperre()`
 * @returns {any}
 */
export function aufZulaessigeMenge(verordnung, heute = null) {
  const verfallen = ergoSperre(verordnung, verordnung?.prescription_sessions, heute), rx = verfallen ? ohneVerfallene(verordnung, verfallen) : verordnung;
  if (!istGedeckelt(rx)) return rx;
  const alt = altsystemEinheiten(rx);
  const fertig = (/** @type {number} */ i) => (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s?.status === 'done' && (rx.heilmittel_items.length < 2 || (s.heilmittel_index ?? 0) === i)).length;
  const items = rx.heilmittel_items.map((/** @type {any} */ it, /** @type {number} */ i) => {
    const max = Number(zeilenMenge(it)) || 0, weg = alt[i] || 0;
    if (!gekuerztDoppelt(it, bereichVon(rx))) return { ...it, einheiten: max };
    return { ...it, einheiten: Math.min(max, weg + 2 * Math.max(Math.floor(Math.max(0, max - weg) / 2), fertig(i))) };
  });
  const frei = items.map((/** @type {any} */ zeile, /** @type {number} */ i) => ({ ...zeile, einheiten: Math.max(0, zeile.einheiten - (alt[i] || 0)) }))
    .map((/** @type {any} */ it) => (it.doppelbehandlung ? Math.ceil(it.einheiten / 2) : it.einheiten));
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
 * Sind schon Termine verfallen (`ergoSperre`), ist gar keine Zeile mehr frei.
 * Zuerst benutzt: Terminmaske (termin-verordnung.js), Seitenbereich im Kalender, Terminserie.
 * @template {{ status?: string | null, booking_id?: string | null, heilmittel_index?: number | null, session_number?: number }} S
 * @param {RxTerminZielInput | null | undefined} rx @param {S[]} aktive
 * @returns {S[]}
 */
export function planbareSitzungen(rx, aktive) {
  const belegt = (/** @type {S} */ s) => !!s.booking_id || ['done', 'completed'].includes(s.status || '');
  if (ergoSperre(rx, aktive)) return aktive.filter(belegt);
  if (!istGedeckelt(rx)) return aktive;
  const zeilen = ohneAltsystem(rx)?.heilmittel_items || [];
  const zeile = (/** @type {S} */ s) => (zeilen.length > 1 ? s.heilmittel_index ?? 0 : 0);
  const frei = zeilen.map((roh, i) => {
    const it = typeof roh === 'object' ? roh : null;
    return Math.max(0, zeilenTermine(it, bereichVon(rx)) - aktive.filter((s) => zeile(s) === i && belegt(s)).length);
  });
  const behalten = new Set([...aktive].sort((a, b) => (a.session_number || 0) - (b.session_number || 0)).filter((s) => belegt(s) || frei[zeile(s)]-- > 0));
  return aktive.filter((s) => behalten.has(s));
}

/**
 * Freie Sitzungen, die an Termine gebunden werden dürfen, nach Nummer.
 * Warum: Die Terminserie füllte auch Zeilen über der zulässigen Menge eines Heilmittels, 7 + 3 statt 6 + 4 (E6e Korrektur 3).
 * Zuerst benutzt: dashboard.js `linkBookingsToPrescriptionSessions()`.
 * @param {any} supabase @param {string} prescriptionId @param {RxTerminZielInput | null | undefined} rx
 * @returns {Promise<{ id: string, session_number: number }[]>}
 * @throws wenn die Sitzungen nicht lesbar sind oder Termine verfallen sind; dann steht der Satz für die Praxis in `verfallen`
 */
export async function ladeFreieSitzungen(supabase, prescriptionId, rx) {
  const { data, error } = await supabase.from('prescription_sessions').select('id, session_number, heilmittel_index, status, booking_id, done_at')
    .eq('prescription_id', prescriptionId).order('session_number', { ascending: true });
  if (error) throw error;
  const aktive = /** @type {any[]} */ (data || []).filter((s) => s.status !== 'cancelled');
  const verfallen = verfallenText(rx, aktive);
  if (verfallen) throw Object.assign(new Error(verfallen), { verfallen });
  return planbareSitzungen(rx, aktive)
    .filter((s) => !s.booking_id && s.status === 'planned');
}

/**
 * Gesamt-Terminziel einer Verordnung (bei mehreren Heilmittel-Items: Summe
 * der Terminziele je Item; sonst: terminZiel(anzahl_einheiten, doppelbehandlung)).
 * Ergotherapie: ohne die Einheiten, die schon das alte System erbracht hat (braucht `hinweise` und `therapie_bereich`), und
 * nach verfallenen Terminen nur die gültigen (`ergoSperre`, braucht die Sitzungen).
 *
 * @param {RxTerminZielInput | null | undefined} verordnung
 * @returns {number}
 */
export function terminZielToplam(verordnung) {
  const verfallen = ergoSperre(verordnung);
  if (verfallen) return Math.min(verfallen.abrechenbar.length, terminZielToplam({ ...verordnung, prescription_sessions: null }));
  const rx = ohneAltsystem(verordnung);
  if (!rx) return 0;
  if (istMehrfachItems(rx.heilmittel_items)) {
    let sum = 0;
    for (const rawIt of rx.heilmittel_items || []) {
      const it = rawIt && typeof rawIt === 'object' ? rawIt : null;
      sum += zeilenTermine(it, bereichVon(rx));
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
 *   rx?: RxTerminZielInput | null,
 * }} params  rx: die geladene Verordnung (therapie_bereich, hinweise, behandlungsbeginn), spart das Nachlesen
 * @returns {Promise<{ergaenzt:number, fehler:string|null}>}
 */
export async function gleicheSitzungenAb(params) {
  const { supabase, prescriptionId } = params;
  // Ergo-Blanko (§ 125a) plant keine feste Zahl von Terminen (B-10/E9b).
  if (istErgoVerordnung(params.rx) && (params.rx?.is_blanko === true || params.rx?.rezept_typ === 'blanko')) {
    return { ergaenzt: 0, fehler: null };
  }
  if (mengeVeraltet(params.rx ? { ...params.rx, heilmittel_items: params.items } : null)) return { ergaenzt: 0, fehler: MENGE_VERALTET_TEXT };
  const ergebnis = await fehlendeZeilen({ ...params, bereich: bereichVon(params.rx) });
  if (!supabase || !prescriptionId || !ergebnis.zeilen.length) return { ergaenzt: 0, fehler: ergebnis.fehler };

  // Aus dem alten System übernommen? Dann fehlt nur der Rest. Kennt der Aufrufer den Vermerk nicht, wird er hier
  // nachgelesen, aber nur wenn wirklich Zeilen fehlen: Zu viele Termine wären doppelt behandelte Einheiten.
  let vermerk = params.rx;
  if (!vermerk?.therapie_bereich || (vermerk.therapie_bereich === 'ergo' && [vermerk.hinweise, vermerk.behandlungsbeginn, vermerk.is_blanko].includes(undefined))) {
    /** @type {{ data: any, error: { message: string } | null }} */
    const { data, error } = await /** @type {any} */ (supabase).from('prescriptions').select(`id, ${SPERR_FELDER}`).eq('id', prescriptionId);
    if (error) return { ergaenzt: 0, fehler: error.message };
    vermerk = { ...vermerk, ...(Array.isArray(data) ? data.find((/** @type {any} */ r) => r?.id === prescriptionId) : data) };
  }
  // Verfallene Termine werden nicht nachgeplant: Auch der Ersatz würde nicht bezahlt.
  if (ergoSperre(vermerk, ergebnis.vorhandene)) return { ergaenzt: 0, fehler: null };
  let zeilen = ergebnis.zeilen;
  const wirksam = vermerk ? { ...vermerk, anzahl_einheiten: params.anzahlEinheiten, heilmittel_items: params.items } : null;
  if (mengeVeraltet(wirksam)) return { ergaenzt: 0, fehler: MENGE_VERALTET_TEXT };
  const rest = ohneAltsystem(wirksam);
  // Den Fachbereich kennt erst die nachgelesene Verordnung: Der erste Durchlauf plant ohne ihn höchstens zu viel.
  if (rest && (rest !== wirksam || zaehltTermine(rest))) {
    zeilen = (await fehlendeZeilen({ ...params, anzahlEinheiten: rest.anzahl_einheiten, items: rest.heilmittel_items, bereich: bereichVon(rest) }, ergebnis.vorhandene)).zeilen;
  }
  if (!zeilen.length) return { ergaenzt: 0, fehler: null };

  const { error: schreibFehler } = await supabase
    .from('prescription_sessions')
    .upsert(zeilen, { onConflict: 'prescription_id,session_number', ignoreDuplicates: true });
  if (schreibFehler) return { ergaenzt: 0, fehler: schreibFehler.message };

  return { ergaenzt: zeilen.length, fehler: null };
}

/**
 * Welche Sitzungszeilen fehlen bis zur verordneten Menge? Liest höchstens, schreibt nie.
 * @param {Parameters<typeof gleicheSitzungenAb>[0] & { bereich?: string | null }} params
 * @param {VorhandeneSitzung[] | null} [bekannte]  schon gelesene Zeilen
 * @returns {Promise<{ zeilen: NeueSitzungsZeile[], vorhandene: VorhandeneSitzung[] | null, fehler: string | null }>}
 */
async function fehlendeZeilen({ supabase, prescriptionId, anzahlEinheiten, status = null, heilmittelIndex = 0, doppelbehandlung = false, items = null, bereich = null }, bekannte = null) {
  if (!supabase || !prescriptionId) return { zeilen: [], vorhandene: null, fehler: null };
  if (status === 'parsed' || (status && ABGESCHLOSSEN.includes(status))) return { zeilen: [], vorhandene: null, fehler: null };

  const { data: vorhandene, error: leseFehler } = bekannte ? { data: bekannte, error: null } : await supabase
    .from('prescription_sessions')
    .select('session_number, status, heilmittel_index, done_at')
    .eq('prescription_id', prescriptionId);
  if (leseFehler) return { zeilen: [], vorhandene: null, fehler: leseFehler.message };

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
      const count = zeilenTermine(it, bereich);
      if (count > 0) itemSlots.push({ index: i, count });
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
      const ziel = zeilenTermine(it, bereich);
      if (ziel <= 0) continue;

      const vorhandenFuerItem = (vorhandene || []).filter(s =>
        s.status !== 'cancelled' && getSessionIndex(s) === i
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
    const aktive = (vorhandene || []).filter(s => s.status !== 'cancelled').length;
    for (let n = aktive + fehlt.length; n < Number(soll); n++) {
      zeilen.push({
        prescription_id: prescriptionId,
        session_number: naechsteFreieNummer(),
        status: 'planned',
        heilmittel_index: heilmittelIndex,
      });
    }
  }

  return { zeilen, vorhandene, fehler: null };
}

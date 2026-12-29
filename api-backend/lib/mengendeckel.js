/**
 * Mengendeckel einer Verordnung auf dem Server: wie viele Einheiten dürfen erbracht und mit der Kasse abgerechnet
 * werden, und bis wann? Die Regel steht in ai/validators/katalogRules.js (`zulaessigeMenge`, `letzterGueltigerTag`),
 * hier kommen nur Katalog, Diagnoseliste und Fachbereich dazu.
 *
 * Gerechnet wird jedes Mal aus den Angaben der Verordnung. Eine Bestätigung in `prescription_validations` spielt
 * keine Rolle: Die Tabelle ist für angemeldete Clients beschreibbar.
 */
import { aufteilungGilt, bereichsRegeln, letzterGueltigerTag, verordneteZeilen, zaehltZurHoechstmenge, zulaessigeMenge } from '../ai/validators/katalogRules.js';
import { getDiagnosegruppe, icdFuerListe, lookupLhbBvb, sektorDerGruppe } from '../ai/validators/catalog.js';
import { FACHBEREICHE, fachbereichKanon } from '../billing/codes/fachbereich.js';
import { hatGesetzlicheZuzahlung } from './rezept-felder.js';

/**
 * @typedef {object} Mengendeckel
 * @property {number} verordnet
 * @property {number} max        zulässige Einheiten, nie mehr als verordnet
 * @property {boolean} ueber     mehr verordnet als zulässig
 * @property {number[]} zeilen   zulässige Einheiten je Heilmittelzeile
 * @property {string | null} gueltigBis  letzter Leistungstag, JJJJ-MM-TT; null auch, wo `gueltigkeitAbAusstellung` nicht gilt
 */

/**
 * Darf die Praxis so aufteilen? Dieselbe Regel wie `mengeVeraltet` im Browser.
 * @param {any} rx @param {number} max @param {unknown} wunsch
 * @returns {wunsch is number[]}
 */
const wunschGilt = (rx, max, wunsch) => aufteilungGilt(rx.heilmittel_items, verordneteZeilen(rx), max, wunsch);

/**
 * Unter den erlaubten Aufteilungen die nächste, in die schon Belegtes passt. Warum: Bei 2 + 12 sind 1 + 9 und 2 + 8 erlaubt; sind vom
 * ersten Heilmittel schon zwei Einheiten erbracht, hielte die Kassendatei nur mit 1 + 9 an (E6e Korrektur 3).
 * Jede Zeile steht auf dem ab- oder aufgerundeten Anteil, es wandert also höchstens eine Einheit je Zeile.
 * Zuerst benutzt: lib/mengen-klaerung.js `passeAnTermineAn()`.
 * @param {any[]} items  Zeilen mit `einheiten` und `einheiten_zulaessig` @param {number[]} belegt  Einheiten je Zeile
 * @returns {number[] | null}  null: keine erlaubte Aufteilung passt
 */
export function passendeAufteilung(items, belegt) {
  const neu = items.map((it) => it.einheiten_zulaessig);
  const zaehlt = items.map((it) => items.length > 1 && zaehltZurHoechstmenge(it));
  const summe = items.reduce((a, it, i) => a + (zaehlt[i] ? it.einheiten : 0), 0);
  const max = neu.reduce((a, n, i) => a + (zaehlt[i] ? n : 0), 0);
  const bruch = items.map((it, i) => (zaehlt[i] ? (it.einheiten * max) % summe : 0));
  const ab = items.map((it, i) => (zaehlt[i] ? Math.floor((it.einheiten * max) / summe) : neu[i]));
  // Zuerst gibt ab, wer am weitesten aufgerundet wurde.
  const geber = items.map((_, i) => i).filter((i) => neu[i] > ab[i] && belegt[i] <= ab[i]).sort((a, b) => bruch[a] - bruch[b] || b - a);
  for (const i of items.keys()) {
    if (belegt[i] <= neu[i]) continue;
    const g = bruch[i] && belegt[i] <= ab[i] + 1 ? geber.shift() : undefined;
    if (g === undefined) return null;
    neu[i]++; neu[g]--;
  }
  return neu;
}

/**
 * Warum: Planung, Zuzahlung und Kassendatei müssen dieselbe Zahl benutzen. Zuerst benutzt:
 * billing/codes/physio-leistungszeilen.js und die Speicherwege in server.js.
 * @param {any} rx  Zeile aus `prescriptions` (mit `leads.geburtsdatum`) oder die Eingabe des Regelmotors
 * @param {unknown} bereich  Fachbereich in beliebiger Schreibweise
 * @returns {Mengendeckel | null}  null: Bereich ohne Deckel, keine Kassenverordnung oder Diagnosegruppe unbekannt
 */
export function mengenDeckel(rx, bereich) {
  const kanon = fachbereichKanon(bereich);
  const sektor = kanon && FACHBEREICHE[kanon].sektor;
  if (!rx || !bereichsRegeln(sektor).mengendeckel || !hatGesetzlicheZuzahlung(rx) || rx.is_blanko) return null;
  const gruppe = sektorDerGruppe(rx.diagnosegruppe) === sektor ? getDiagnosegruppe(rx.diagnosegruppe) : null;
  if (!gruppe) return null;
  const angaben = { ...rx, patient_geburtsdatum: rx.patient_geburtsdatum ?? rx.leads?.geburtsdatum ?? null };
  const m = zulaessigeMenge(angaben, gruppe, lookupLhbBvb(icdFuerListe(rx.icd10, rx.diagnosegruppe), rx.ausstellungsdatum));
  const gewaehlt = (Array.isArray(rx.heilmittel_items) ? rx.heilmittel_items : []).map((/** @type {any} */ it) => it?.einheiten_zulaessig);
  return {
    verordnet: m.verordnet,
    max: m.zulaessig,
    ueber: m.ueber,
    // Eine gespeicherte Aufteilung gilt nur, wenn sie zum heute gerechneten Deckel passt.
    zeilen: m.ueber && wunschGilt(rx, m.zulaessig, gewaehlt) ? gewaehlt : m.zeilen,
    gueltigBis: bereichsRegeln(sektor).gueltigkeitAbAusstellung ? letzterGueltigerTag(angaben, m.lhb) : null,
  };
}

/**
 * Zulässige Einheiten ohne ergänzende Heilmittel und Bedarfsanalyse, also die Zahl aus der Diagnosegruppe.
 * Zuerst benutzt: lib/mengen-klaerung.js `bestaetigeMenge()` und billing/codes/ergo-hoechstmenge.js.
 * @param {{ zeilen: number[] } | null} deckel @param {unknown} items  `heilmittel_items`
 * @returns {number}
 */
export function vorrangigZulaessig(deckel, items) {
  const zeilen = deckel?.zeilen || [];
  return zeilen.reduce((n, max, i) => n + (zeilen.length < 2 || zaehltZurHoechstmenge(Array.isArray(items) ? items[i] : null) ? max : 0), 0);
}

/**
 * Zeilen zum Speichern: verordnete Mengen unverändert, dazu `einheiten_zulaessig` je Zeile, wenn mehr verordnet als
 * zulässig ist. Ein einzelnes Heilmittel bekommt dafür eine Zeile, denn nur dort liest die Sitzungsplanung den Deckel
 * (Datenbankfunktion `heilmittel_sitzungen`). Ohne Überschreitung kommen die Zeilen unverändert zurück.
 * Zuerst benutzt: POST /api/rezept/confirm und PATCH /api/rezept/:id.
 * @param {any} rx  wie nach dem Speichern: heilmittel_position, heilmittel, anzahl_einheiten, heilmittel_items …
 * @param {unknown} bereich
 * @param {unknown} [wunsch]  von der Praxis gewählte Aufteilung, je Zeile eine Zahl
 * @returns {any[] | null}
 */
export function itemsMitDeckel(rx, bereich, wunsch) {
  const items = Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length ? rx.heilmittel_items : null;
  // Vom Client Mitgeschicktes zählt nie.
  const sauber = items && items.map((/** @type {any} */ it) => {
    if (!it || typeof it !== 'object' || !('einheiten_zulaessig' in it)) return it;
    const { einheiten_zulaessig: _verworfen, ...rest } = it;
    return rest;
  });
  const deckel = mengenDeckel({ ...rx, heilmittel_items: sauber }, bereich);
  if (!deckel?.ueber) return ohneDeckelzeile(sauber, rx, bereich);
  const mitEinheiten = sauber?.some((/** @type {any} */ it) => it?.einheiten != null);
  // Ohne Positionsnummer keine Zeile: Sie ließe sich beim nächsten Speichern nicht mehr prüfen, abgerechnet wird so nichts.
  if (!mitEinheiten && !rx.heilmittel_position) return sauber;
  const zeilen = mitEinheiten ? sauber : [{
    code: rx.heilmittel_position || null,
    bezeichnung: rx.heilmittel || null,
    einheiten: deckel.verordnet,
    doppelbehandlung: !!rx.doppelbehandlung,
  }];
  const je = wunschGilt({ ...rx, heilmittel_items: sauber }, deckel.max, wunsch) ? wunsch : deckel.zeilen;
  return /** @type {any[]} */ (zeilen).map((it, i) => ({ ...it, einheiten_zulaessig: je[i] }));
}

/**
 * Zeilen nach einer Änderung. Ohne mitgeschickte Zeilen bleibt der gespeicherte Stand, nur der Deckel wird neu
 * gerechnet; eine Zeile, die allein seinetwegen besteht, folgt der neuen Menge. Eine früher gewählte Aufteilung
 * bleibt, solange sie zum neuen Deckel passt. Zuerst benutzt: PATCH /api/rezept/:id.
 * @param {{ rx: any, bereich: unknown, gesendet?: any[] | null, gespeichert: any[] | null, wunsch?: unknown }} p
 *   rx: Stand nach dem Speichern ohne Zeilen; gesendet: undefined = nicht mitgekommen
 * @returns {{ heilmittel_items?: any[] | null }}  leer: Zeilen nicht anfassen
 */
export function itemsNachAenderung({ rx, bereich, gesendet, gespeichert, wunsch }) {
  const kanon = fachbereichKanon(bereich);
  if (!kanon || !bereichsRegeln(FACHBEREICHE[kanon].sektor).mengendeckel) {
    return gesendet === undefined ? {} : { heilmittel_items: itemsMitDeckel({ ...rx, heilmittel_items: gesendet }, bereich) };
  }
  const alt = Array.isArray(gespeichert) ? gespeichert : [];
  // Ergotherapie: Eine einzelne Zeile ohne Deckel stammt aus der Zeit davor und ist eine eigene Angabe, sie bleibt.
  const eigeneZeile = kanon === 'ergo' && alt.length === 1 && alt[0]?.einheiten != null && !('einheiten_zulaessig' in alt[0]);
  const basis = gesendet !== undefined ? gesendet : (alt.length > 1 || eigeneZeile ? alt : null);
  return { heilmittel_items: itemsMitDeckel({ ...rx, heilmittel_items: basis }, bereich, wunsch ?? alt.map((it) => it?.einheiten_zulaessig)) };
}

/**
 * Eine einzelne Zeile gibt es in Bereichen mit Deckel nur wegen des Deckels. Fällt er weg, fällt auch sie weg, sonst
 * trüge die Verordnung ihre Menge an zwei Stellen.
 * @param {any[] | null} items @param {any} rx @param {unknown} bereich
 */
function ohneDeckelzeile(items, rx, bereich) {
  const kanon = fachbereichKanon(bereich);
  const hatDeckel = kanon && bereichsRegeln(FACHBEREICHE[kanon].sektor).mengendeckel;
  const it = items?.length === 1 ? items[0] : null;
  const doppelt = it?.einheiten != null && it.code === rx.heilmittel_position
    && Number(it.einheiten) === Number(rx.anzahl_einheiten) && !!it.doppelbehandlung === !!rx.doppelbehandlung;
  return hatDeckel && doppelt ? null : items;
}

/**
 * @typedef {{ sessionId: string, done_at: string | null, einheiten: number, grund: 'menge' | 'gueltigkeit' | import('./ergo-gueltigkeit.js').Sperre['grund'],
 *   sperre?: import('./ergo-gueltigkeit.js').Sperre }} NichtAbrechenbar  sperre: nur Ergotherapie nach Pause oder Entlassfrist
 */

/**
 * Leistungszeilen auf das kürzen, was die Kasse bezahlt. Erbrachtes darüber geht nicht verloren, es kommt als
 * `nicht` zurück und bleibt als Sitzung gespeichert. Eine Sitzung ohne abrechenbare Einheit trägt auch keine
 * Pauschale. Zuerst benutzt: physioLeistungszeilen().
 * @template {{ sessionId: string, done_at: string | null, art: string, anzahl: number, session: { heilmittel_index?: number | null } }} Z
 * @param {Z[]} zeilen  chronologisch, je Sitzung die vorrangige Zeile zuerst
 * @param {Mengendeckel} deckel
 * @param {(zeitpunkt: string) => string} tagVon  Zeitpunkt → Berliner Kalendertag
 * @returns {{ zeilen: Z[], nicht: NichtAbrechenbar[] }}
 */
export function kuerzeAufDeckel(zeilen, deckel, tagVon) {
  const rest = [...deckel.zeilen];
  /** @type {Z[]} */
  const bleiben = [];
  /** @type {NichtAbrechenbar[]} */
  const nicht = [];
  let sitzungZaehlt = false;
  for (const z of zeilen) {
    if (z.art !== 'vorrangig') { if (sitzungZaehlt) bleiben.push(z); continue; }
    const abgelaufen = !!deckel.gueltigBis && !!z.done_at && tagVon(z.done_at) > deckel.gueltigBis;
    const i = rest.length > 1 ? Number(z.session.heilmittel_index ?? 0) : 0;
    const anzahl = abgelaufen ? 0 : Math.min(z.anzahl, rest[i]);
    sitzungZaehlt = anzahl > 0;
    if (sitzungZaehlt) { rest[i] -= anzahl; bleiben.push({ ...z, anzahl }); }
    if (anzahl < z.anzahl) {
      nicht.push({ sessionId: z.sessionId, done_at: z.done_at, einheiten: z.anzahl - anzahl, grund: abgelaufen ? 'gueltigkeit' : 'menge' });
    }
  }
  return { zeilen: bleiben, nicht };
}

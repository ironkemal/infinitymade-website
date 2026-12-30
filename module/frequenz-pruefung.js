/**
 * frequenz-pruefung.js — passt der Termin zur verordneten Frequenz?
 *
 * Warum es das gibt
 * ─────────────────
 * Die Frequenz auf der Verordnung ist keine Empfehlung: weicht die Praxis
 * davon ab, kann die Kasse die Leistung absetzen. Und zwar in BEIDE
 * Richtungen — zu dicht behandelt ist so absetzbar wie zu selten
 * (Kemal, 16.08.2026: „haftada iki kez, üç kez gelirse … reddedecek. Nasıl ki
 * gelmediğinde … beş haftada bir kez gelince … parasını ödemiyor").
 *
 * Bis hierher prüfte nichts davon. Die Terminvergabe nahm jedes Datum an.
 *
 * Woher die Zahlen kommen
 * ───────────────────────
 * NICHT geschätzt. Quelle ist der Fragen-Antworten-Katalog Podologie
 * (`wissensbank/podologie/20230524_Podologie_FAK_bf.txt`, Stand 24.05.2023):
 *
 *   Nr. 11 — „Frequenzabweichungen bis 2 Werktage sind ohne Information des
 *   Arztes möglich. Über Frequenzabweichungen aus therapeutischen Gründen
 *   über 2 Tage ist mit dem Arzt Einvernehmen herzustellen, dies ist auf der
 *   VO zu dokumentieren. Wird die Behandlung kürzer als 12 Wochen
 *   unterbrochen (z.B. wegen Krankheit oder Urlaub), bleibt die Verordnung
 *   gültig." (vgl. § 16 Abs. 4 Satz 5 Heilmittel-Richtlinie)
 *
 *   Nr. 36 — bei den Diagnosegruppen DF, NF und QF darf der Arzt von der
 *   4–6-wöchigen Frequenz nach unten oder oben abweichen.
 *
 * Daraus die zwei Schwellen:
 *
 *   • ±2 WERKTAGE Abweichung vom Sollabstand → unbedenklich, keine Meldung.
 *     Darüber: Absprache mit dem Arzt nötig, Dokumentation auf der VO.
 *   • Unterbrechung → eigener, deutlicherer Hinweis. Die Grenze hängt am
 *     Fachbereich: Physio/Ergo/Logo 14 Kalendertage (HeilM-RL § 16 Abs. 4 S. 1),
 *     Podologie 12 Wochen (Podologie-Vertrag § 7 Abs. 7, s. u.).
 *
 * Werktage, nicht Kalendertage — so steht es in der Quelle. Ein Termin, der
 * über ein Wochenende rutscht, ist deshalb kein Verstoss.
 *
 * ⚠️ Reform S1.9 (29.09.2026), Korrektur einer falsch herum gelesenen Quelle:
 * Nr. 11 sagt „unter 12 Wochen bleibt die Verordnung gültig" — sie sagt NICHT
 * das Gegenteil, dass eine LÄNGERE Unterbrechung die podologische Verordnung
 * ungültig macht. Diese Datei tat bis dahin genau das. Für Podologie wurde die
 * 12-Wochen-Unterbrechung deshalb nicht mehr geprüft.
 * ⚠ 21.10.2026: Der Podologie-Vertrag (wissensbank/podologie/) § 7 Abs. 7 nennt die
 * 12-Wochen-Grenze doch; gkv-302 21.10.2026: sie ist der Prüfmaßstab (HeilM-RL § 16
 * Abs. 4 S. 4 verweist auf den Vertrag). Bei Terminen HINWEIS, nie Sperre (PE-008). Die Frequenz­warnung
 * (die ±2-Werktage-Schwelle) bleibt unverändert ein Warn-, kein Block-Hinweis.
 *
 * Physio/Ergo/Logo (26.10.2026, Start Physio-Feinabstimmung): bis dahin galt
 * auch hier die unbelegte 12-Wochen-Schwelle. HeilM-RL § 16 Abs. 4 S. 1
 * (wissensbank Z-16, HeilM-RL Z.698-700): „Wird die Behandlung länger als
 * 14 Kalendertage ohne angemessene Begründung unterbrochen, verliert die
 * Verordnung ihre Gültigkeit." Begründete Unterbrechungen werden auf der VO
 * dokumentiert (S. 2) — deshalb auch hier HINWEIS, keine Sperre.
 * Annahme (nicht aus der Quelle): verordnet der Arzt selbst einen Abstand über
 * 14 Tagen, ist der planmässige Abstand keine Unterbrechung — die Grenze ist
 * dann der verordnete Höchstabstand.
 *
 * Ergo (28.12.2026): Vertrag § 7 Abs. 3a zählt starr über 14 Tage; nur die Termine nach der Pause verfallen. Eine
 * Blankoverordnung kennt keine Pausengrenze. Dazu der letzte Termin im Entlassmanagement (§ 7 Abs. 4). Auch hier HINWEIS.
 *
 * Blockiert wird bei der Frequenz NIE. Beta-2 hat das am 12.08.2026
 * ausdrücklich so gewollt, und es ist sachlich richtig: Nachholtermine,
 * Urlaub und Krankheit sind Alltag, und die Abweichung ist mit ärztlichem
 * Einvernehmen zulässig. Die Oberfläche widerspricht, die Praxis entscheidet.
 * (Die Behandlungsbeginn-Frist aus `heilmittel-fristen.js` ist davon getrennt
 * zu sehen — dort BLOCKIERT `pruefeErsttermin()` unten, siehe dort.)
 */

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { ladePodoTermine, istVergeben } from './verordnung-termine.js?v=20261102a';
import { pruefeBehandlungsbeginn } from './heilmittel-fristen.js?v=20261121f01';
import { PAUSE_GRUND_TEXT, regelnDerVerordnung } from './verordnung-gueltigkeit.js?v=20261230of2';
import { altsystemLetzterTag, istErgoVerordnung } from './sitzung-abgleich.js?v=20261230of2';
import { ENTLASS_ENDE, entlassEnde, istKassenVerordnung, PAUSE_OHNE_GRUND } from './ergo-gueltigkeit.js?v=20261230of2';
import { alsBerlinDatum } from './berlin-datum.js';

export const TOLERANZ_WERKTAGE = 2;
export const UNTERBRECHUNG_TAGE = 12 * 7;          // Podologie-Vertrag § 7 Abs. 7
export const UNTERBRECHUNG_TAGE_HEILM_RL = 14;      // Physio/Ergo/Logo, HeilM-RL § 16 Abs. 4 S. 1

/** Unterbrechungsgrenze in Kalendertagen für eine Verordnung (s. Dateikopf). */
export function unterbrechungsGrenze(istPodo, soll) {
  if (istPodo) return UNTERBRECHUNG_TAGE;
  return Math.max(UNTERBRECHUNG_TAGE_HEILM_RL, soll?.max ?? 0);
}

/**
 * Sollabstand zweier Sitzungen in Kalendertagen, als Spanne.
 *
 * Eine Spanne, weil Verordnungen selten eine Zahl nennen: „1-2x wöchentlich"
 * heisst alles zwischen 3,5 und 7 Tagen. Würde man daraus einen einzigen Wert
 * machen, warnte die Hälfte aller korrekten Termine.
 *
 * @returns {{min:number, max:number, label:string}|null}
 *          null = kein verwertbarer Text → NICHT prüfen.
 */
export function sollAbstand(frequenzText) {
  const txt = String(frequenzText || '').toLowerCase().trim()
    .replace(/[–—]/g, '-');           // Gedankenstrich → Bindestrich
  if (!txt) return null;

  // „alle 4-6 Wochen", „4 - 6 wöchig", „alle vier Wochen"
  const wochenSpanne = txt.match(/(?:alle\s+)?(\d+|zwei|drei|vier|fünf|sechs)\s*(?:-\s*(\d+)\s*)?(?:wochen|wöchig)/);
  if (wochenSpanne) {
    const a = zahl(wochenSpanne[1]);
    const b = zahl(wochenSpanne[2]) || a;
    if (a > 1 || b > 1) {
      return {
        min: Math.min(a, b) * 7,
        max: Math.max(a, b) * 7,
        label: a === b ? `alle ${a} Wochen` : `alle ${a}-${b} Wochen`,
      };
    }
  }

  if (/14\s*-?\s*tägig|zweiwöchentlich/.test(txt)) {
    return { min: 14, max: 14, label: '14-tägig' };
  }

  // „2x wöchentlich", „1-2x pro Woche", „2-3x wöchentl."
  const proWoche = txt.match(/(\d+)\s*(?:-\s*(\d+))?\s*x?\s*(?:mal)?\s*(?:pro\s+woche|w[oö]chentl|\/\s*woche)/);
  if (proWoche) {
    const n1 = Number(proWoche[1]) || 0;
    const n2 = Number(proWoche[2]) || n1;
    const hoch = Math.max(n1, n2);    // mehr Termine → kürzerer Abstand
    const tief = Math.min(n1, n2);
    if (tief > 0) {
      return {
        min: Math.round(7 / hoch),
        max: Math.round(7 / tief),
        label: n1 === n2 ? `${n1}× wöchentlich` : `${tief}-${hoch}× wöchentlich`,
      };
    }
  }

  // „2x monatlich"
  const proMonat = txt.match(/(\d+)\s*(?:-\s*(\d+))?\s*x?\s*(?:mal)?\s*(?:pro\s+monat|monatl)/);
  if (proMonat) {
    const n1 = Number(proMonat[1]) || 0;
    const n2 = Number(proMonat[2]) || n1;
    const hoch = Math.max(n1, n2);
    const tief = Math.min(n1, n2);
    if (tief > 0) {
      return {
        min: Math.round(30 / hoch),
        max: Math.round(30 / tief),
        label: n1 === n2 ? `${n1}× monatlich` : `${tief}-${hoch}× monatlich`,
      };
    }
  }

  // Tägliche Frequenzen und unverständlicher Freitext: nicht prüfen.
  return null;
}

function zahl(w) {
  const worte = { zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6 };
  return worte[String(w)] ?? (Number(w) || 0);
}

/**
 * Wie viele Sitzungen sieht die Verordnung pro Woche vor? Nur für Frequenzen,
 * die sich überhaupt in „N pro Woche" ausdrücken lassen — „alle 4 Wochen"
 * ergibt hier bewusst null, das plant die Serie über den Wochenabstand.
 */
export function sitzungenProWoche(frequenzText) {
  const txt = String(frequenzText || '').toLowerCase().trim();
  // Mehrwöchige Intervalle und Monatsangaben haben keine „pro Woche"-Zahl.
  if (/alle\s|w[oö]chig|tägig|t[äa]gl|monat|zweiw[oö]ch|jede\s*\d/.test(txt)) return null;
  if (!/(?:pro|je|in der)\s+woche|\/\s*w(?:oche)?(?![a-z])|x\s*woche|w[oö]chentl|w[oö]ch\.|wtl/.test(txt)) return null;
  // Höchster genannter Wert („1x, ggf. 2x wöchentlich" → 2). Die Zahl wird direkt gelesen,
  // nicht über den gerundeten Tagesabstand zurückgerechnet. Gleiche Regeln wie der Server
  // (api-backend/ai/validators/lhbBvbRules.js).
  const zahlen = txt.match(/\d+(?=\s*(?:x|×|mal|\/\s*w|pro\s+w|je\s+w|w[oö]ch|wtl))/g) || [];
  const n = Math.max(0, ...zahlen.map(Number));
  return n >= 1 && n <= 5 ? n : null;
}

/**
 * Verteilt `anzahl` Termine möglichst gleichmässig über die Arbeitswoche,
 * beginnend beim Wochentag des ersten Termins.
 *
 * Warum: die Serienplanung setzte bisher immer einen Termin pro Woche, egal
 * was auf der Verordnung stand (`frequenzToSeries` gibt für alles ausser
 * „täglich"/„alle N Wochen" sieben Tage zurück). Bei „3x pro Woche" musste die
 * Praxis die Wochentage von Hand ankreuzen — tat sie es nicht, entstand eine
 * Serie, die der eigenen Frequenzprüfung widerspricht.
 *
 * Mo als Start und 3 Termine ergibt Mo/Mi/Fr — der Abstand, den auch ein
 * Mensch wählen würde.
 *
 * @param {number} startTag 0=So … 6=Sa
 * @returns {number[]} Wochentage, aufsteigend
 */
export function verteileWochentage(startTag, anzahl) {
  const woche = [1, 2, 3, 4, 5];               // Mo–Fr
  const n = Math.max(1, Math.min(5, Number(anzahl) || 1));
  // Ein Wochenend-Starttag wird auf Montag gezogen: Serien über das Wochenende
  // zu verteilen ergibt in einer Praxis keinen Sinn.
  const start = woche.includes(startTag) ? startTag : 1;
  // F4 (14.12.2026): vorher zyklisch über Mo–Fr verschoben, 2×/Woche ab Di ergab Mo+Di.
  // Jetzt: alle Auswahlen mit dem Starttag, Abstände im 7-Tage-Kreis; gewinnt der größte
  // kleinste Abstand, dann der nächstgrößere, dann der längste Abstand nach dem Starttag.
  let best = null, bestKey = null;
  const wahl = (ab, rest, mit) => {
    if (!rest) {
      const tage = [...mit].sort((a, b) => a - b);
      const abst = tage.map((t, i) => (tage[(i + 1) % tage.length] - t + 7) % 7 || 7);
      const key = [...abst].sort((a, b) => a - b).concat(abst[tage.indexOf(start)]);
      const i = bestKey ? key.findIndex((k, j) => k !== bestKey[j]) : 0;
      if (!bestKey || (i >= 0 && key[i] > bestKey[i])) { best = tage; bestKey = key; }
      return;
    }
    for (let i = ab; i < woche.length; i++) if (woche[i] !== start) wahl(i + 1, rest - 1, [...mit, woche[i]]);
  };
  wahl(0, n - 1, [start]);
  return best;
}

/** Werktage (Mo–Fr) zwischen zwei Tagen, ohne Vorzeichen. */
export function werktageZwischen(a, b) {
  const von = new Date(Math.min(a.getTime(), b.getTime()));
  const bis = new Date(Math.max(a.getTime(), b.getTime()));
  let tage = 0;
  const lauf = new Date(Date.UTC(von.getFullYear(), von.getMonth(), von.getDate()));
  const ende = Date.UTC(bis.getFullYear(), bis.getMonth(), bis.getDate());
  while (lauf.getTime() < ende) {
    lauf.setUTCDate(lauf.getUTCDate() + 1);
    const wt = lauf.getUTCDay();
    if (wt !== 0 && wt !== 6) tage++;
  }
  return tage;
}

export function kalendertage(a, b) {
  const tagA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const tagB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((tagB - tagA) / 86400000);
}

/**
 * Bewertet EINEN Abstand gegen den Sollabstand.
 *
 * @param {boolean} [pruefeUnterbrechung=true]  false = nur Frequenz prüfen
 * @param {number} [grenzeTage=UNTERBRECHUNG_TAGE]  s. unterbrechungsGrenze()
 * @returns {'ok'|'zu_dicht'|'zu_selten'|'unterbrechung'}
 */
export function bewerteAbstand(abstandTage, werktage, soll, pruefeUnterbrechung = true, grenzeTage = UNTERBRECHUNG_TAGE) {
  if (pruefeUnterbrechung && abstandTage > grenzeTage) return 'unterbrechung';
  if (!soll) return 'ok';
  // Die Toleranz zählt in Werktagen (Quelle Nr. 11), der Sollabstand in
  // Kalendertagen. Verglichen wird deshalb der Werktage-Abstand gegen den
  // in Werktage umgerechneten Sollkorridor — grob, aber in dieselbe Richtung
  // konservativ: ein Wochenende macht aus einem korrekten Termin keinen Verstoss.
  const sollMinWt = Math.floor(soll.min * 5 / 7);
  const sollMaxWt = Math.ceil(soll.max * 5 / 7);
  if (werktage < sollMinWt - TOLERANZ_WERKTAGE) return 'zu_dicht';
  if (werktage > sollMaxWt + TOLERANZ_WERKTAGE) return 'zu_selten';
  return 'ok';
}

/**
 * Vollständige Prüfung eines geplanten Termins gegen seine Verordnung.
 *
 * Anders als der erste Anlauf sucht das hier den Termin DAVOR **und** den
 * Termin DANACH — genau das braucht die Praxis am Bildschirm: „vorher war der
 * 3., nachher ist der 10., du legst den 6. dazwischen".
 *
 * Podologie (Reform S1.9) führt kein Sitzungs-Hauptbuch
 * (`prescription_sessions`) — die Nachbartermine kommen dort über
 * `ladePodoTermine()` direkt aus `bookings.verordnung_id`, sonst wäre die
 * Prüfung für jede podologische Verordnung ein stilles `{ok:true}` gewesen
 * (`rx.id` existiert zwar, aber nie eine passende `prescription_sessions`-
 * Zeile). Und: bei Podologie zählt die 12-Wochen-Unterbrechung nicht mit,
 * siehe Dateikopf.
 *
 * @param {?string} [ownerId]  nötig für den Podologie-Zweig (`ladePodoTermine`)
 * @param {?string} [leadId]   Patient — eingrenzt, nicht zwingend
 * @returns {Promise<{ok:boolean, titel?:string, meldung?:string, befund?:object}>}
 */
export async function pruefeFrequenz({ supabase, rx, neuesDatum, ausserBookingId = null, ownerId = null, leadId = null }) {
  if (!supabase || !rx?.id || !neuesDatum) return { ok: true };
  const neu = new Date(neuesDatum);
  if (Number.isNaN(neu.getTime())) return { ok: true };

  // UI1/UI2 (Unguis incarnatus, Nagelspange): der Arzt darf hier frei von der
  // Frequenz abweichen (Anlage 3 Podologie lit. i) — eine Frequenzwarnung wäre falsch.
  // Die 12-Wochen-Pause gilt aber auch hier (Vertrag § 7 Abs. 7 nennt Nagelspangen
  // ausdrücklich; gkv-302 21.10.2026) — früher sprang die Prüfung hier ganz heraus.
  const dgWurzel = String(rx.diagnosegruppe || '').trim().toUpperCase();
  const freieFrequenz = dgWurzel === 'UI1' || dgWurzel === 'UI2';

  const istPodo = rx.therapie_bereich === 'podo';
  const soll = freieFrequenz ? null : sollAbstand(rx.frequenz);
  const istErgo = istErgoVerordnung(rx);
  const ende = istErgo ? entlassEnde(rx) : null;
  if (ende && alsBerlinDatum(neu) > ende) {
    return {
      ok: false,
      titel: 'Frist nach der Entlassung',
      meldung: `Entlassmanagement: Die Kasse zahlt Termine bis zum ${ENTLASS_ENDE}. Tag nach der Entlassung, hier bis ${ende.split('-').reverse().join('.')}. `
        + `Der Termin am ${datumStr(neu)} liegt danach und braucht eine neue Verordnung.\n\nSind Sie sicher, dass Sie diesen Termin so anlegen möchten?`,
      befund: { soll, seiten: [], urteil: 'entlassung' },
    };
  }

  let nachbarn; // [{start_time, nummer}]
  if (istPodo) {
    if (!ownerId) return { ok: true }; // ohne Standortkontext keine Abfrage möglich
    const { vergeben } = await ladePodoTermine(supabase, { ownerId, vordId: rx.id, leadId });
    nachbarn = (vergeben || [])
      .filter(b => b.id !== ausserBookingId && istVergeben(b) && b.start_time)
      .map(b => ({ start_time: b.start_time, nummer: null }));
  } else {
    const { data: sessions, error } = await supabase
      .from('prescription_sessions')
      .select('id,session_number,booking_id,bookings(start_time,status)')
      .eq('prescription_id', rx.id)
      .not('booking_id', 'is', null);
    // Ohne Datengrundlage nicht warnen — eine unbegründete Warnung wird
    // weggeklickt und entwertet alle übrigen.
    const alt = istErgo ? altsystemLetzterTag(rx) : null;   // letzter Termin im alten Programm zählt für die Pause
    if (error || (!sessions?.length && !alt)) return { ok: true };
    nachbarn = (sessions || [])
      .filter(s => !(ausserBookingId && s.booking_id === ausserBookingId))
      // Abgesagt oder nicht wahrgenommen heisst: es hat nichts stattgefunden.
      // Als Nachbarbehandlung zaehlt so ein Termin nicht, sonst warnt die
      // Frequenzpruefung beim Nachholtermin gegen einen Termin, den es fachlich
      // nie gab (Ops-Karte a8186cb8). Seit 14.09.2026 gibt no_show `booking_id`
      // frei und kommt durch den `.not()`-Filter oben ohnehin nicht mehr durch;
      // die Bedingung bleibt für den Altbestand und den Notfallpfad stehen.
      .filter(s => s.bookings?.start_time && s.bookings.status !== 'cancelled' && s.bookings.status !== 'no_show')
      .map(s => ({ start_time: s.bookings.start_time, nummer: s.session_number }));
    if (alt) nachbarn.push({ start_time: `${alt}T12:00:00`, nummer: null });
  }
  if (!nachbarn.length) return { ok: true };

  let vorher = null;
  let nachher = null;
  for (const n of nachbarn) {
    const d = new Date(n.start_time);
    if (Number.isNaN(d.getTime())) continue;
    const diff = kalendertage(d, neu);
    if (diff > 0 && (!vorher || diff < kalendertage(vorher.datum, neu))) {
      vorher = { datum: d, nummer: n.nummer };
    }
    if (diff < 0 && (!nachher || diff > kalendertage(nachher.datum, neu))) {
      nachher = { datum: d, nummer: n.nummer };
    }
  }
  if (!vorher && !nachher) return { ok: true };

  const mitPause = !istErgo || (!rx.is_blanko && istKassenVerordnung(rx));
  const grenze = istErgo ? PAUSE_OHNE_GRUND : unterbrechungsGrenze(istPodo, soll);
  const seiten = [];
  for (const [rolle, treffer] of [['vorher', vorher], ['nachher', nachher]]) {
    if (!treffer) continue;
    const kt = Math.abs(kalendertage(treffer.datum, neu));
    const wt = werktageZwischen(treffer.datum, neu);
    // Podologie: 12-Wochen-Pause als HINWEIS — Prüfmaßstab ist Podologie-Vertrag § 7 Abs. 7
    // (gkv-302 21.10.2026: kein Konflikt, HeilM-RL § 16 Abs. 4 S. 4 verweist auf den Vertrag).
    // Bei der Terminvergabe nie gesperrt: der Termin kann auf eine neue VO laufen (PE-008).
    seiten.push({ rolle, ...treffer, kalendertage: kt, werktage: wt, urteil: bewerteAbstand(kt, wt, soll, mitPause, grenze) });
  }

  const problem = seiten.find(s => s.urteil !== 'ok');
  if (!problem) return { ok: true };

  return {
    ok: false,
    titel: problem.urteil === 'unterbrechung'
      ? (istPodo ? 'Behandlungspause über 12 Wochen' : `Behandlungspause über ${grenze} Tage`)
      : 'Frequenz der Verordnung',
    meldung: baueMeldung({ soll, seiten, problem, neu, istPodo, grenze, istErgo, nurWarnung: regelnDerVerordnung(rx).pauseNurWarnung }),
    befund: { soll, seiten, urteil: problem.urteil },
  };
}

/**
 * Behandlungsbeginn-Frist (§ 15 HeilM-RL), NUR Podologie, NUR beim ersten
 * Termin einer Verordnung — anders als `pruefeFrequenz` oben ein BLOCK, keine
 * Alltagstoleranz (Reform S1.9). „Erster Termin" heisst hier: es gibt noch
 * keinen anderen vergebenen Termin an dieser Verordnung (`ladePodoTermine`) —
 * dann hat die Behandlung im Sinne der Frist noch nicht begonnen. Ist
 * `behandlungsbeginn` bereits gesetzt (dokumentierte erste Behandlung), lief
 * die Behandlung ohnehin schon und die Frist ist gegenstandslos.
 *
 * Holt sich die Verordnungsfelder selbst per `prescriptionId` — die Aufrufer
 * (Termin-Fenster, KI-Serienbestätigung) haben unterschiedlich reichhaltige
 * `rx`-Objekte im Zugriff, eines davon (KI-Weg) nur die ID.
 *
 * `ausserBookingId` schliesst den gerade bearbeiteten Termin selbst aus der
 * "gibt es schon einen anderen vergebenen Termin"-Prüfung aus — sonst würde
 * das Verschieben des EINZIGEN (ersten) Termins nach der Frist als "nicht der
 * erste Termin" durchgewunken, weil er sich selbst als Nachbarn zählt.
 *
 * @returns {Promise<{ok:boolean, meldung?:string}>}
 */
export async function pruefeErsttermin({ supabase, prescriptionId, ersterTermin, ownerId = null, leadId = null, ausserBookingId = null }) {
  if (!supabase || !prescriptionId || !ersterTermin) return { ok: true };
  const { data: rx } = await supabase.from('prescriptions')
    .select('id,therapie_bereich,ausstellungsdatum,is_dringend,behandlungsbeginn')
    .eq('id', prescriptionId).maybeSingle();
  if (!rx || rx.therapie_bereich !== 'podo' || rx.behandlungsbeginn) return { ok: true };
  if (!ownerId) return { ok: true };
  const { vergeben } = await ladePodoTermine(supabase, { ownerId, vordId: rx.id, leadId });
  const andereVergeben = (vergeben || []).filter(b => b.id !== ausserBookingId);
  if (andereVergeben.some(istVergeben)) return { ok: true }; // nicht der erste Termin
  return pruefeBehandlungsbeginn({
    ersterTermin, ausstellungsdatum: rx.ausstellungsdatum, istDringend: rx.is_dringend, behandlungsbeginn: rx.behandlungsbeginn,
  });
}

function datumStr(d) {
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function baueMeldung({ soll, seiten, problem, neu, istPodo = false, grenze = UNTERBRECHUNG_TAGE_HEILM_RL, istErgo = false, nurWarnung = false }) {
  const zeilen = [];

  // Bewusst ohne Spalten-Ausrichtung: der Dialog rendert in einer
  // Proportionalschrift, aufgefüllte Leerzeichen ergäben dort ein Zickzack.
  const vor = seiten.find(s => s.rolle === 'vorher');
  const nach = seiten.find(s => s.rolle === 'nachher');
  const spanne = (s) => `${s.kalendertage} ${s.kalendertage === 1 ? 'Tag' : 'Tage'}`
    + ` (${s.werktage} ${s.werktage === 1 ? 'Werktag' : 'Werktage'})`;

  if (vor) zeilen.push(`▸ Termin davor: ${datumStr(vor.datum)}${fb(' — Sitzung ')}${vor.nummer ?? '—'}`);
  zeilen.push(`▸ NEUER TERMIN: ${datumStr(neu)}`);
  if (nach) zeilen.push(`▸ Termin danach: ${datumStr(nach.datum)}${fb(' — Sitzung ')}${nach.nummer ?? '—'}`);
  zeilen.push('');
  if (vor) zeilen.push(`Abstand zum vorherigen Termin: ${spanne(vor)}`);
  if (nach) zeilen.push(`Abstand zum nächsten Termin: ${spanne(nach)}`);
  zeilen.push('');

  if (soll) {
    zeilen.push(`Verordnet: ${soll.label}`
      + (soll.min === soll.max ? ` (etwa alle ${soll.min} Tage)` : ` (etwa ${soll.min}–${soll.max} Tage Abstand)`));
  }

  if (problem.urteil === 'unterbrechung' && istPodo) {
    // podoloji 21.10.2026 (PE-008): für Podologie ist der Vertrag die Quelle, und die
    // Rückfrage „bei der Kasse nachfragen" schob eine Entscheidung auf die Praxis ab.
    zeilen.push('');
    zeilen.push(`Zwischen den Behandlungen liegen mehr als 12 Kalenderwochen.`);
    zeilen.push(`Nach dem Podologie-Vertrag (§ 7 Abs. 7) ist die Verordnung damit ungültig —`);
    zeilen.push(`für diesen Termin wird eine neue Verordnung benötigt.`);
  } else if (problem.urteil === 'unterbrechung' && istErgo) {
    zeilen.push('');
    zeilen.push(`Zwischen den Terminen liegen mehr als ${grenze} Kalendertage. Ohne einen Grund (T, K, F oder U) auf der`);
    zeilen.push(`Verordnung zahlt die Kasse den Termin nach der Pause und alle späteren nicht. Bitte den Grund auf der`);
    zeilen.push(`Verordnung eintragen oder den Termin vorziehen. Nach dem Termin den Grund auch in Praxura eintragen: Verordnung, Kasten „Termine“.`);
  } else if (problem.urteil === 'unterbrechung' && nurWarnung) {
    zeilen.push('');
    zeilen.push(`Zwischen den Terminen liegen mehr als ${grenze} Kalendertage. ${PAUSE_GRUND_TEXT}`);
  } else if (problem.urteil === 'unterbrechung') {
    zeilen.push('');
    zeilen.push(`Zwischen den Terminen liegen mehr als ${grenze} Kalendertage.`);
    zeilen.push(`Ohne angemessene Begründung verliert die Verordnung damit ihre`);
    zeilen.push(`Gültigkeit (HeilM-RL § 16 Abs. 4). Gibt es einen Grund (z. B. Krankheit,`);
    zeilen.push(`Urlaub), bitte auf der Verordnung dokumentieren.`);
  } else if (problem.urteil === 'zu_dicht') {
    zeilen.push('');
    zeilen.push(`Der Termin liegt DICHTER als verordnet. Abweichungen über 2 Werktage`);
    zeilen.push(`müssen mit dem Arzt abgestimmt und auf der Verordnung dokumentiert`);
    zeilen.push(`werden — sonst kann die Kasse die Leistung absetzen.`);
  } else {
    zeilen.push('');
    zeilen.push(`Der Termin liegt SELTENER als verordnet. Abweichungen über 2 Werktage`);
    zeilen.push(`müssen mit dem Arzt abgestimmt und auf der Verordnung dokumentiert`);
    zeilen.push(`werden — sonst kann die Kasse die Leistung absetzen.`);
  }

  zeilen.push('');
  zeilen.push('Sind Sie sicher, dass Sie diesen Termin so anlegen möchten?');
  return zeilen.join('\n');
}

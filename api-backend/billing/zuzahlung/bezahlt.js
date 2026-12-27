// Ist die Zuzahlung eines Rezepts bezahlt?
//
// Diese Frage wird an mehreren Stellen gestellt (Mahnwesen, Statistik, Oberfläche)
// und muss überall dieselbe Antwort geben. Vorher gab es zwei widersprüchliche
// Definitionen, wodurch dasselbe Rezept in der Statistik als offen und im
// Mahnwesen als bezahlt gelten konnte.
//
// Zwei Signale, in dieser Reihenfolge:
//
//   1. Der Kassenbuch-Saldo. Maßgeblich, sobald überhaupt Belege existieren.
//      Stornos liegen mit negativem Betrag in der Tabelle und rechnen sich damit
//      von selbst gegen.
//   2. Der Vermerk `zuzahlung_kassiert_am` am Rezept. Nötig für Altbestand: bis
//      August 2026 schrieb der Kassieren-Knopf im Termin-Panel nur diesen Vermerk
//      und legte KEINEN Beleg an. Ohne diesen Rückfall würde jede damals
//      kassierte Zuzahlung nach dem Umbau wieder als offen gelten — und der
//      Patient bekäme eine Mahnung für Geld, das er längst bezahlt hat.
//
// Der Vermerk wird beim Stornieren zurückgesetzt, ist also kein Dauerstempel.

/**
 * @param {object} opts
 * @param {number} opts.zuzahlungEur  Geforderter Betrag laut Rezept
 * @param {string|null} opts.kassiertAm  prescriptions.zuzahlung_kassiert_am
 * @param {number} opts.saldo  Summe aller Kassenbuch-Belege zu diesem Rezept
 *                             (zuzahlung positiv, storno und erstattung negativ)
 * @returns {boolean}
 */
export function istZuzahlungBezahlt({ zuzahlungEur, kassiertAm, saldo }) {
  const soll = Number(zuzahlungEur) || 0;
  const ist  = Number(saldo) || 0;

  // Voll bezahlt laut Kassenbuch. Toleranz von einem halben Cent gegen
  // Rundungsreste aus alten Belegen — bewusst kleiner als ein Cent, damit eine
  // echte Restforderung von 0,01 € nicht als bezahlt durchgeht.
  if (soll > 0 && ist >= soll - 0.005) return true;

  // Teilzahlung: der Rest ist weiter offen und darf gemahnt werden.
  // Auch ein negativer Saldo (Storno ohne Originalbeleg) landet hier.
  if (ist !== 0) return false;

  // Kein Beleg vorhanden → Altbestand über den Vermerk am Rezept.
  return !!kassiertAm;
}

/**
 * Belegarten, die zusammen den Zuzahlungs-Saldo eines Rezepts ergeben. Genau dieselbe Liste prüft die Datenbank
 * (`belegliste_storno_pruefen`, 0183). Ohne `erstattung` gilt zurückgezahltes Geld weiter als bezahlt.
 */
export const SALDO_BELEGARTEN = ['zuzahlung', 'storno', 'erstattung'];

/**
 * Baut aus Kassenbuch-Zeilen die Saldo-Zuordnung Rezept-ID → Betrag.
 *
 * @param {Array<{prescription_id: string|null, amount_eur: number|string}>} belege
 * @returns {Map<string, number>}
 */
export function saldoJeRezept(belege) {
  const saldo = new Map();
  for (const b of (belege || [])) {
    if (!b.prescription_id) continue;
    saldo.set(b.prescription_id, (saldo.get(b.prescription_id) || 0) + Number(b.amount_eur || 0));
  }
  return saldo;
}

/** @param {number} v */
const r2 = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** Summe der Guthaben, die auf diese Verordnung angerechnet wurden. @param {any[]} korrekturen  Zeilen aus `zuzahlung_korrekturen` */
export const verrechnetesGuthaben = (korrekturen) => r2(korrekturen.filter((k) => k.grund_code === 'guthaben_verrechnung')
  .reduce((s, k) => s + Math.max(0, Number(k.alt_betrag_eur || 0) - Number(k.neu_betrag_eur || 0)), 0));

/**
 * Was schon gezahlt ist, ohne im Kassenbuch zu stehen: Zuzahlung aus dem alten System und verrechnetes Guthaben.
 * Zuerst benutzt: verordnung-soll.js und `offeneZuzahlung()`.
 * @param {{ zuzahlung_altsystem_eur?: number | string | null }} rx @param {number} verrechnet
 */
export const zuzahlungAbzug = (rx, verrechnet) => r2((Number(rx.zuzahlung_altsystem_eur) || 0) + verrechnet);

/**
 * Was ist von der gespeicherten Zuzahlung (`prescriptions.zuzahlung_eur`) noch offen?
 * Warum: Die Mahnung forderte, was im alten System oder mit Guthaben schon bezahlt war. Zuerst benutzt: mahnwesen.routes.js.
 *
 * Eine Verrechnung senkt `zuzahlung_eur` sofort. Steht dieser gesenkte Betrag noch da, ist sie schon abgezogen. Eine spätere
 * Korrektur und die Podologie-Abrechnung schreiben wieder den vollen Betrag, dann fehlt der Abzug.
 * @param {{ rx: { therapie_bereich?: string | null, zuzahlung_eur?: number | string | null, zuzahlung_altsystem_eur?: number | string | null, zuzahlung_kassiert_am?: string | null },
 *   saldo: number, korrekturen: any[] }} p  saldo: Kassenbuch; korrekturen: alle Zeilen dieser Verordnung
 * @returns {{ gesamt: number, gezahlt: number, rest: number, bezahlt: boolean }}
 */
export function offeneZuzahlung({ rx, saldo, korrekturen }) {
  const gesamt = Number(rx.zuzahlung_eur) || 0;
  const alle = [...korrekturen].sort((a, b) => String(b.erfasst_am || '').localeCompare(String(a.erfasst_am || '')));
  // Abgebrochene Verrechnung: Das Protokoll entsteht vor dem Betrag. Gilt danach noch der alte, wurde nichts angerechnet.
  // Podologie: Dort schreibt die Abrechnung den vollen Betrag neu, der Abbruch ist nicht zu erkennen.
  const neueste = alle.filter((k, i) => rx.therapie_bereich === 'podo' || k.grund_code !== 'guthaben_verrechnung'
    || r2(Number(k.alt_betrag_eur) || 0) !== r2(i ? Number(alle[i - 1].alt_betrag_eur) || 0 : gesamt));
  const gesenkt = rx.therapie_bereich !== 'podo' && neueste.length > 0 && r2(Number(neueste[0].neu_betrag_eur) || 0) === r2(gesamt);
  const grenze = neueste.findIndex((k) => k.grund_code !== 'guthaben_verrechnung');
  const fehlend = gesenkt ? (grenze < 0 ? [] : neueste.slice(grenze)) : neueste;
  const abzug = zuzahlungAbzug(rx, verrechnetesGuthaben(fehlend));
  // Nicht bei 0 abschneiden: Wurde zu viel Gezahltes erstattet, gleicht der negative Saldo genau das wieder aus.
  const rest = gesamt - abzug - saldo;
  return {
    gesamt, gezahlt: r2(saldo + abzug), rest: Math.round(rest * 100) / 100,
    bezahlt: rest <= 0.005 || istZuzahlungBezahlt({ zuzahlungEur: gesamt - abzug, kassiertAm: rx.zuzahlung_kassiert_am ?? null, saldo }),
  };
}

// Ergotherapie, Vertrag nach § 125a SGB V (Blankoverordnung): Positionen, Preise und Abrechnungssperren.
//
// Quelle: wissensbank/ergotherapie/20260629_Vertrag_125a_Ergotherapie_Anlage_2.txt, Vergütungsliste ab 01.07.2026, S. 3–7.
// Nur Leistungserbringer nach § 124 Abs. 1 (erste Ziffer 5, LEGS 26 00 502): Krankenhaus und Kurbetrieb haben in
// diesem Vertrag keine Nummern.
//
// Warum getrennt von ergo_positions.js: Es ist ein eigener Vertrag, und § 125 und § 125a dürfen auf einer Verordnung
// nie gemischt werden. ergo_positions.js speist den Suchkatalog `heilmittel_katalog`, der Positionen für normale
// Verordnungen anbietet; diese Positionen gehören dort nicht hinein. sync_heilmittel_katalog.js liest diese Datei
// deshalb nicht (Beweis: sync_heilmittel_katalog.test.js), und eine Änderung hier braucht keine Seed-Migration.
//
// `heilmittel`: MFB motorisch-funktionell, HLT Hirnleistungstraining, PFB psychisch-funktionell, null = übergreifend.
export const ERGO_125A_POSITIONS_2026 = Object.freeze([
  // Diagnostik (S. 3)
  { hpnr: '54003', x: 'X4003', vertrag: '125a', heilmittel: null, label: 'Analyse des ergotherapeutischen Bedarfs', preis: 49.65, zuzahlung: 4.97, dauer: null, kat: 'Diagnostik', telemed: false },
  // Versorgungsbezogene Pauschale (S. 3), zuzahlungsfrei. Dauerhaft gesperrt, siehe ergoSperre().
  { hpnr: '54503', x: 'X4503', vertrag: '125a', heilmittel: null, label: 'Versorgungsbezogene Pauschale je Blankoverordnung', preis: 102.64, zuzahlung: null, dauer: null, kat: 'Pauschale', telemed: false },
  // Einzelbehandlung, je 15 Minuten
  { hpnr: '54142', x: 'X4142', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54162', x: 'X4162', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54144', x: 'X4144', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Einzelbehandlung (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54164', x: 'X4164', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Einzelbehandlung (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54145', x: 'X4145', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54165', x: 'X4165', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  // Beratung zur Integration in das häusliche und soziale Umfeld, je 15 Minuten
  { hpnr: '54147', x: 'X4147', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54167', x: 'X4167', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54149', x: 'X4149', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54169', x: 'X4169', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54152', x: 'X4152', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: false },
  { hpnr: '54172', x: 'X4172', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min, telemedizinisch)', preis: 19.76, zuzahlung: 1.98, dauer: '15', kat: 'Einzeltherapie', telemed: true },
  // Parallelbehandlung (2 Patienten), je 15 Minuten
  { hpnr: '54245', x: 'X4245', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: false, gruppe: true },
  { hpnr: '54265', x: 'X4265', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min, telemedizinisch)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: true, gruppe: true },
  { hpnr: '54247', x: 'X4247', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Parallelbehandlung (2 Patienten) (15 Min)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: false, gruppe: true },
  { hpnr: '54267', x: 'X4267', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Parallelbehandlung (2 Patienten) (15 Min, telemedizinisch)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: true, gruppe: true },
  { hpnr: '54248', x: 'X4248', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: false, gruppe: true },
  { hpnr: '54268', x: 'X4268', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) (15 Min, telemedizinisch)', preis: 15.80, zuzahlung: 1.58, dauer: '15', kat: 'Parallelbehandlung', telemed: true, gruppe: true },
  // Gruppenbehandlung (3-6 Patienten), je 15 Minuten
  { hpnr: '54249', x: 'X4249', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: false, gruppe: true },
  { hpnr: '54269', x: 'X4269', vertrag: '125a', heilmittel: 'MFB', label: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min, telemedizinisch)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: true, gruppe: true },
  { hpnr: '54251', x: 'X4251', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) (15 Min)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: false, gruppe: true },
  { hpnr: '54271', x: 'X4271', vertrag: '125a', heilmittel: 'HLT', label: 'Ergotherapeutisches Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) (15 Min, telemedizinisch)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: true, gruppe: true },
  { hpnr: '54252', x: 'X4252', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: false, gruppe: true },
  { hpnr: '54272', x: 'X4272', vertrag: '125a', heilmittel: 'PFB', label: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) (15 Min, telemedizinisch)', preis: 6.92, zuzahlung: 0.69, dauer: '15', kat: 'Gruppentherapie', telemed: true, gruppe: true },
  // Thermische Anwendung
  { hpnr: '54341', x: 'X4341', vertrag: '125a', heilmittel: null, label: 'Thermische Anwendung (Wärme oder Kälte)', preis: 8.86, zuzahlung: 0.89, dauer: null, kat: 'Thermische Anwendung', telemed: false },
  // Temporäre Schienen: kein Festpreis im Vertrag, zuzahlungsfrei
  { hpnr: '54445', x: 'X4445', vertrag: '125a', heilmittel: null, label: 'Ergotherapeutische temporäre Schiene (ohne Kostenvoranschlag bis 400,00 €)', preis: null, zuzahlung: null, dauer: null, kat: 'Schiene', telemed: false },
  { hpnr: '54446', x: 'X4446', vertrag: '125a', heilmittel: null, label: 'Ergotherapeutische temporäre Schiene (nach Kostenvoranschlag ab 400,01 €)', preis: null, zuzahlung: null, dauer: null, kat: 'Schiene', telemed: false },
  // Bericht (zuzahlungsfrei), Mehraufwand und Hausbesuche
  { hpnr: '59741', x: 'X9741', vertrag: '125a', heilmittel: null, label: 'Übermittlungsgebühr für Mitteilung/Bericht an Verordnende', preis: 1.25, zuzahlung: null, dauer: null, kat: 'Bericht', telemed: false },
  { hpnr: '59972', x: 'X9972', vertrag: '125a', heilmittel: null, label: 'Mehraufwand Beratung zur Integration in das häusliche/soziale Umfeld', preis: 28.69, zuzahlung: 2.87, dauer: null, kat: 'Hausbesuch', telemed: false, hausbesuch: true },
  { hpnr: '59973', x: 'X9973', vertrag: '125a', heilmittel: null, label: 'Hausbesuch inkl. Wegegeld (Einsatzpauschale)', preis: 28.69, zuzahlung: 2.87, dauer: null, kat: 'Hausbesuch', telemed: false, hausbesuch: true },
  { hpnr: '59974', x: 'X9974', vertrag: '125a', heilmittel: null, label: 'Hausbesuch in sozialer Einrichtung/Gemeinschaft inkl. Wegegeld (Einsatzpauschale)', preis: 18.71, zuzahlung: 1.87, dauer: null, kat: 'Hausbesuch', telemed: false, hausbesuch: true },
]);

/** Preisfenster des Vertrags nach § 125a, aufsteigend nach gueltig_ab. */
export const ERGO_125A_PREISFENSTER = Object.freeze([
  Object.freeze({ gueltig_ab: '2026-07-01', gueltig_bis: '9999-12-31', positionen: ERGO_125A_POSITIONS_2026 }),
  // ── AUTOUPDATE-ANKER: neue Fenster werden von preise_autoupdate.mjs genau HIER,
  //    vor dieser Zeile, eingefügt. Zeile/Kommentar nicht verschieben oder umbenennen.
]);

// ── Heilmittelwahl je Diagnosegruppe (§ 125a Anlage 1, Abschnitt B) ──────────

/**
 * Zulässige Blankoverordnungs-Diagnosegruppen und erlaubte Heilmittelarten.
 * Die konkrete Positionsliste wird immer direkt aus `ERGO_125A_POSITIONS_2026` abgeleitet (keine zweite Tabelle).
 * Enthält bewusst keine Empfehlung zu Maßnahme, Dauer, Menge oder Frequenz.
 */
export const ERGO_125A_DIAGNOSEGRUPPEN = Object.freeze({
  SB1: Object.freeze({ vorrangig: Object.freeze(['MFB']), thermo: true, schiene: true }),
  PS3: Object.freeze({ vorrangig: Object.freeze(['PFB', 'HLT']), thermo: false, schiene: false }),
  PS4: Object.freeze({ vorrangig: Object.freeze(['HLT', 'PFB']), thermo: false, schiene: false }),
});

/** @param {unknown} dg */
const normBlankoDg = (dg) => String(dg ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/-?[A-D]$/, '');

/**
 * Leitet die vertraglich zulässigen Heilmittel-Positionen für eine Ergo-Blankoverordnung direkt aus
 * `ERGO_125A_POSITIONS_2026` ab. Gibt `[]` zurück, wenn die Diagnosegruppe nicht für § 125a zugelassen ist.
 *
 * @param {unknown} diagnosegruppe  z. B. 'SB1', 'PS3', 'PS4'
 * @param {{ mitTelemed?: boolean, mitUebergreifend?: boolean, mitSchiene?: boolean }} [opt]  mitSchiene false: Auswahl für Termine, Schienen haben ihre eigene Erfassung
 */
export function blankoHeilmittelFuerDg(diagnosegruppe, { mitTelemed = false, mitUebergreifend = false, mitSchiene = true } = {}) {
  const regel = ERGO_125A_DIAGNOSEGRUPPEN[/** @type {'SB1' | 'PS3' | 'PS4'} */ (normBlankoDg(diagnosegruppe))];
  if (!regel) return [];
  return ERGO_125A_POSITIONS_2026.filter((p) => {
    if (p.hpnr === '54503') return false;
    if (!mitTelemed && p.telemed) return false;
    if (p.heilmittel && regel.vorrangig.includes(p.heilmittel)) return true;
    if (regel.thermo && p.kat === 'Thermische Anwendung') return true;
    if (mitSchiene && regel.schiene && p.kat === 'Schiene') return true;
    if (mitUebergreifend && ['Diagnostik', 'Bericht', 'Hausbesuch'].includes(p.kat)) return true;
    return false;
  });
}

/**
 * Prüft, ob ein Heilmittel (Art wie 'MFB'/'PFB'/'HLT'/'THERMO'/'SCHIENE' oder HPNR/X-Nummer)
 * für die angegebene Blankoverordnungs-Diagnosegruppe zulässig ist.
 *
 * @param {unknown} diagnosegruppe
 * @param {unknown} positionOderArt
 */
export function istBlankoHeilmittelZulaessig(diagnosegruppe, positionOderArt) {
  const wert = String(positionOderArt ?? '').trim().toUpperCase();
  if (!wert) return false;
  const liste = blankoHeilmittelFuerDg(diagnosegruppe, { mitTelemed: true, mitUebergreifend: false });
  if (!liste.length) return false;
  if (wert === 'THERMO') return liste.some((p) => p.kat === 'Thermische Anwendung');
  if (wert === 'SCHIENE') return liste.some((p) => p.kat === 'Schiene');
  return liste.some((p) => p.heilmittel === wert || p.hpnr === wert || p.x === wert);
}

// ── Abrechnungssperren ───────────────────────────────────────────────────────

/**
 * Einzige Stelle, an der die Abrechnung der Ergo-Blankoverordnung geöffnet wird (Scheibe E9c).
 * @type {boolean}
 */
export const ERGO_BLANKO_ABRECHENBAR = true;

/**
 * Darf diese Position auf dieser Ergo-Verordnung stehen bzw. abgerechnet werden? Einzige Quelle der Regel:
 * der Preis-Resolver fragt sie für jeden Geldweg, dazu Position setzen, Verordnung speichern und Auswahlliste.
 *
 * `zweck: 'speichern'` lässt eine Blankoverordnung als solche zu (sie darf erfasst werden), prüft ihre
 * Positionen aber genauso.
 *
 * @param {{ position: { hpnr?: string, telemed?: boolean, vertrag?: string } | null, blanko?: boolean | null,
 *   zweck?: 'abrechnung' | 'speichern', blankoAbrechenbar?: boolean }} p
 * @returns {{ code: string, message: string } | null}
 */
export function ergoSperre({ position, blanko = false, zweck = 'abrechnung', blankoAbrechenbar = ERGO_BLANKO_ABRECHENBAR }) {
  if (blanko && zweck === 'abrechnung' && !blankoAbrechenbar) {
    return { code: 'ERGO_BLANKO_NICHT_ABRECHENBAR', message: 'Blankoverordnungen der Ergotherapie können noch nicht abgerechnet werden.' };
  }
  if (!position) return null;
  if (position.telemed) {
    return { code: 'TELEMEDIZIN_NICHT_ABRECHENBAR', message: 'Telemedizin kann noch nicht abgerechnet werden. Bitte nicht als normale Behandlung eintragen.' };
  }
  if (position.hpnr === '54503') {
    return { code: 'POSITION_54503_ALTFALL', message: '54503 darf nur für Behandlungen abgerechnet werden, die vor dem 30.07.2026 begonnen haben. Bitte solche Altfälle im bisherigen Programm abrechnen.' };
  }
  const ist125a = position.vertrag === '125a';
  if (ist125a && !blanko) {
    return { code: 'ERGO_VERTRAG_GEMISCHT', message: `Position ${position.hpnr} gehört zum Vertrag für Blankoverordnungen (§ 125a) und gilt nicht für eine normale Verordnung. Bitte eine Position aus dem Vertrag nach § 125 wählen.` };
  }
  if (!ist125a && blanko) {
    return { code: 'ERGO_VERTRAG_GEMISCHT', message: `Position ${position.hpnr} gehört zum Vertrag nach § 125 und gilt nicht für eine Blankoverordnung. Dort gelten nur Positionen aus dem Vertrag nach § 125a.` };
  }
  return null;
}

/** Beratung zur Integration in das häusliche und soziale Umfeld (Anlage 1 § 125): einmal je Verordnungsfall. */
const UMFELDBERATUNG_125 = new Set(['54107', '54108', '54109', '54112']);

/**
 * ergoSperre() und dazu: Darf die Position als verordnetes Heilmittel auf der Verordnung stehen? Die Analyse (54002, 54003) und die
 * Beratung im Umfeld gibt es nur einmal je Fall, zusätzlich oder anstelle eines Termins. Als Heilmittel der Verordnung würde sie
 * für jeden Termin berechnet. Der Preis-Resolver fragt weiter ergoSperre(), weil die Analyse eine eigene Abrechnungszeile hat.
 * Zuerst benutzt: lib/rezept-felder.js, Positionsliste und Position setzen in billing/api/abrechnung.routes.js.
 * @param {Parameters<typeof ergoSperre>[0]} p
 */
export function ergoVerordnungSperre(p) {
  const sperre = ergoSperre(p);
  if (sperre || !p.position?.hpnr) return sperre;
  const { hpnr } = p.position;
  if (hpnr === '54002' || hpnr === '54003') {
    return { code: 'ERGO_POSITION_NUR_EINMAL', message: `Die Analyse (${hpnr}) ist kein Heilmittel der Verordnung. Bitte das verordnete Heilmittel wählen und die Analyse beim Abschluss des ersten Termins ankreuzen.` };
  }
  if (UMFELDBERATUNG_125.has(hpnr)) {
    return { code: 'ERGO_POSITION_NUR_EINMAL', message: `Die Beratung im Umfeld (${hpnr}) gibt es nur einmal je Verordnungsfall. Praxura kann sie noch nicht abrechnen. Bitte das verordnete Heilmittel wählen.` };
  }
  return null;
}

/**
 * Wie ergoSperre(), hält aber mit 422 an.
 * @param {Parameters<typeof ergoSperre>[0]} p
 */
export function pruefeErgoSperre(p) {
  const sperre = ergoSperre(p);
  if (sperre) throw Object.assign(new Error(sperre.message), { status: 422, code: sperre.code });
}

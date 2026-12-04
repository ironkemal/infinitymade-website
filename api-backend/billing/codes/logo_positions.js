// Logopädie (Stimm-, Sprech-, Sprach- und Schlucktherapie) Positionsnummern + Preise
// (§ 125 Abs. 1 SGB V, Anlage 2 Vergütungsvereinbarung i. d. F. vom 12.02.2026).
// Quelle: wissensbank/logopaedie/20260212_Vertrag_125_sssst_Anlage_2_Verguetungsvereinbarung.txt
// Abschnitt 6 „Vergütungsliste nach § 125 SGB V ab dem 01.07.2026“.
// Preise bundeseinheitlich (Bruttobeträge in Euro).
//
// Status / Präfixe laut Abschnitt 4 & 5:
//   3xxxx = Zugelassene Leistungserbringer (ZL, § 124 Abs. 1 i. V. m. Abs. 2 SGB V)  ← unser Standard
//           (LEGS 2300501 / 2400501 / 2500501)
//   6xxxx = Krankenhaus (KH, § 124 Abs. 5 SGB V; LEGS 2700521)
//   8xxxx = Kurbetrieb (KB, § 124 Abs. 5 SGB V; LEGS 2800521)
//
// Hier werden ausschließlich die ZL-Nummern geführt (KH-Nummern 63xxx/69901 und
// KB-Nummern 83xxx/89901 ergeben sich durch Ersetzen der ersten Ziffer '3' bzw. 'X').

// Bis zu welcher GKV-"Heilmittelpreisstammdatei"-Version (Dateiname-Suffix
// `Stand_TT-MM-JJ`) diese Datei geprüft/befüllt ist. `preise_pruefen.mjs`
// vergleicht dagegen.
export const LOGO_PREISSTAND = '01-07-26';

export const LOGO_POSITIONS_2026 = Object.freeze([
  // Diagnostik (Abschnitt 6, Seite 5 — ZL 33010–33011; KH 63010–63011, KB 83010–83011)
  { hpnr: '33010', x: 'X3010', label: 'Erstdiagnostik (60 Min)',                              preis: 120.86, zuzahlung: 12.09, dauer: '60', kat: 'Diagnostik' },
  { hpnr: '33011', x: 'X3011', label: 'Bedarfsdiagnostik (30 Min)',                            preis:  60.43, zuzahlung:  6.04, dauer: '30', kat: 'Diagnostik' },

  // Einzel-Therapie (Abschnitt 6, Seite 6 — ZL 33102–33124; KH 63102–63124, KB 83102–83124)
  // Zeitangabe `dauer` = Therapie-/Regelbehandlungszeit (ohne 15 Min Vor-/Nachbereitung und Doku).
  { hpnr: '33102', x: 'X3102', label: 'Einzeltherapie 30 Min',                                 preis:  57.06, zuzahlung:  5.71, dauer: '30', kat: 'Einzeltherapie' },
  { hpnr: '33122', x: 'X3122', label: 'Einzeltherapie 30 Min (telemedizinisch)',               preis:  57.06, zuzahlung:  5.71, dauer: '30', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '33103', x: 'X3103', label: 'Einzeltherapie 45 Min',                                 preis:  76.06, zuzahlung:  7.61, dauer: '45', kat: 'Einzeltherapie' },
  { hpnr: '33123', x: 'X3123', label: 'Einzeltherapie 45 Min (telemedizinisch)',               preis:  76.06, zuzahlung:  7.61, dauer: '45', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '33104', x: 'X3104', label: 'Einzeltherapie 60 Min',                                 preis:  95.10, zuzahlung:  9.51, dauer: '60', kat: 'Einzeltherapie' },
  { hpnr: '33124', x: 'X3124', label: 'Einzeltherapie 60 Min (telemedizinisch)',               preis:  95.10, zuzahlung:  9.51, dauer: '60', kat: 'Einzeltherapie', telemed: true },

  // Gruppen-Therapie (Abschnitt 6, Seite 7 — ZL 33220–33244; KH 63220–63244, KB 83220–83244)
  { hpnr: '33220', x: 'X3220', label: 'Gruppentherapie (2 Patienten) 45 Min',                  preis:  68.45, zuzahlung:  6.85, dauer: '45', kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '33240', x: 'X3240', label: 'Gruppentherapie (2 Patienten) 45 Min (telemedizinisch)', preis: 68.45, zuzahlung:  6.85, dauer: '45', kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '33223', x: 'X3223', label: 'Gruppentherapie (2 Patienten) 90 Min',                  preis: 119.83, zuzahlung: 11.98, dauer: '90', kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '33243', x: 'X3243', label: 'Gruppentherapie (2 Patienten) 90 Min (telemedizinisch)', preis: 119.83, zuzahlung: 11.98, dauer: '90', kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '33222', x: 'X3222', label: 'Gruppentherapie (3-5 Patienten) 45 Min',                preis:  34.24, zuzahlung:  3.42, dauer: '45', kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '33242', x: 'X3242', label: 'Gruppentherapie (3-5 Patienten) 45 Min (telemedizinisch)', preis: 34.24, zuzahlung: 3.42, dauer: '45', kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '33224', x: 'X3224', label: 'Gruppentherapie (3-5 Patienten) 90 Min',                preis:  59.91, zuzahlung:  5.99, dauer: '90', kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '33244', x: 'X3244', label: 'Gruppentherapie (3-5 Patienten) 90 Min (telemedizinisch)', preis: 59.91, zuzahlung: 5.99, dauer: '90', kat: 'Gruppentherapie', gruppe: true, telemed: true },

  // Hausbesuch & Berichte (Abschnitt 6, Seite 8 — ZL 39901, 33302, 33303; KH 69901/63302/63303, KB 89901/83302/83303)
  { hpnr: '39901', x: 'X9901', label: 'Hausbesuch (Einsatzpauschale inkl. Wegegeld)',          preis:  23.06, zuzahlung:  2.31, dauer: null, kat: 'Hausbesuch', hausbesuch: true },
  { hpnr: '33302', x: 'X3302', label: 'Bericht an verordnende Ärztin/Arzt (Anhang A)',         preis:   6.72, zuzahlung:  null, dauer: null, kat: 'Bericht' },
  { hpnr: '33303', x: 'X3303', label: 'Bericht auf besondere Anforderung (Anhang C)',          preis: 120.86, zuzahlung:  null, dauer: null, kat: 'Bericht' },
]);

/**
 * Alle bekannten Preisfenster, aufsteigend nach gueltig_ab.
 * Abschnitt 1: Gilt für Leistungen, die ab dem 01.07.2026 erbracht werden.
 */
export const LOGO_PREISFENSTER = Object.freeze([
  Object.freeze({
    gueltig_ab:  '2026-07-01',
    gueltig_bis: '9999-12-31',
    positionen:  LOGO_POSITIONS_2026,
  }),
  // ── AUTOUPDATE-ANKER: neue Fenster werden von preise_autoupdate.mjs genau HIER,
  //    vor dieser Zeile, eingefügt. Zeile/Kommentar nicht verschieben oder umbenennen.
]);

/** Aktuellstes Preisfenster. */
export const LOGO_POSITIONS = LOGO_PREISFENSTER[LOGO_PREISFENSTER.length - 1].positionen;

export const LOGO_POSITION_COUNT = LOGO_POSITIONS.length;

// Insgesamt 19 Positionen (ZL-Nummern laut Abschnitt 6, gültig ab 01.07.2026).

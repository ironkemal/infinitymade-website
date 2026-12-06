// Ergotherapie Positionsnummern + Preise
// (§ 125 Abs. 1 SGB V, Anlage 2 Vergütungsvereinbarung, Lesefassung Stand 01.07.2026;
// festgesetzt durch die Schiedsstelle 1 HE 12-26).
// Quelle: wissensbank/ergotherapie/20260629_Vertrag_125_Ergotherapie_Anlage_2.txt
// Abschnitt A „Vergütungsliste nach § 125 Absatz 1 SGB V“ (ab 01.07.2026).
// Preise bundeseinheitlich (Bruttobeträge in Euro).
//
// Status / Präfixe laut Abschnitt A (Seite 2):
//   5xxxx = Zugelassener Leistungserbringer gemäß § 124 Abs. 1 SGB V (ZL; LEGS 26 00 501)  ← unser Standard
//   6xxxx = Krankenhaus gemäß § 124 Abs. 5 SGB V (KH; LEGS 27 00 531)
//   8xxxx = Leistungserbringer von ambulanten Vorsorgeleistungen in anerkannten Kurorten
//           gemäß § 124 Abs. 5 SGB V (KB / Kurbetrieb; LEGS 28 00 531)
//
// Hier werden ausschließlich die ZL-Nummern geführt (KH-Nummern 64xxx/69xxx und
// KB-Nummern 84xxx/89xxx ergeben sich durch Ersetzen der ersten Ziffer '5' bzw. 'X').

// Bis zu welcher GKV-"Heilmittelpreisstammdatei"-Version (Dateiname-Suffix
// `Stand_TT-MM-JJ`) diese Datei geprüft/befüllt ist. `preise_pruefen.mjs`
// vergleicht dagegen.
export const ERGO_PREISSTAND = '01-07-26';

export const ERGO_POSITIONS_2026 = Object.freeze([
  // Diagnostik / Bedarfsanalyse (Abschnitt A, Seite 3 — ZL 54002; KH 64002, KB 84002)
  { hpnr: '54002', x: 'X4002', label: 'Analyse des ergotherapeutischen Bedarfs',                                                    preis:  43.16, zuzahlung:  4.32, dauer: null,  kat: 'Diagnostik' },

  // Einzelbehandlung (Abschnitt A, Seite 3 — ZL 54102–54125; KH 64102–64125, KB 84102–84125)
  // Zeitangabe `dauer` = Regelleistungszeit in Minuten (inkl. Vor-/Nachbereitung und Doku laut Abschnitt B (1)).
  { hpnr: '54102', x: 'X4102', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',                               preis:  59.27, zuzahlung:  5.93, dauer: '45',  kat: 'Einzeltherapie' },
  { hpnr: '54122', x: 'X4122', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min, telemedizinisch)',            preis:  59.27, zuzahlung:  5.93, dauer: '45',  kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54103', x: 'X4103', label: 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min)',                            preis:  79.03, zuzahlung:  7.90, dauer: '60',  kat: 'Einzeltherapie' },
  { hpnr: '54123', x: 'X4123', label: 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min, telemedizinisch)',         preis:  79.03, zuzahlung:  7.90, dauer: '60',  kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54104', x: 'X4104', label: 'Ergoth. Hirnleistungstraining: Einzelbehandlung (45 Min)',                                   preis:  59.27, zuzahlung:  5.93, dauer: '45',  kat: 'Einzeltherapie' },
  { hpnr: '54124', x: 'X4124', label: 'Ergoth. Hirnleistungstraining: Einzelbehandlung (45 Min, telemedizinisch)',                preis:  59.27, zuzahlung:  5.93, dauer: '45',  kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54105', x: 'X4105', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (75 Min)',                               preis:  98.79, zuzahlung:  9.88, dauer: '75',  kat: 'Einzeltherapie' },
  { hpnr: '54125', x: 'X4125', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (75 Min, telemedizinisch)',            preis:  98.79, zuzahlung:  9.88, dauer: '75',  kat: 'Einzeltherapie', telemed: true },

  // Einzelbehandlung bei Beratung zur Integration in das häusliche und soziale Umfeld
  // (Abschnitt A, Seiten 4–5 — ZL 54107–54132; KH 64107–64132, KB 84107–84132)
  // Hinweis: In der pdftotext-Ausgabe stehen die 4 Zuzahlungswerte pro Seite jeweils kompakt oben rechts neben den ersten Zeilen.
  { hpnr: '54107', x: 'X4107', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)',                  preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie' },
  { hpnr: '54127', x: 'X4127', label: 'Motorisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)', preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54108', x: 'X4108', label: 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung Integration (120 Min)',               preis: 182.51, zuzahlung: 18.25, dauer: '120', kat: 'Einzeltherapie' },
  { hpnr: '54128', x: 'X4128', label: 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)', preis: 182.51, zuzahlung: 18.25, dauer: '120', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54109', x: 'X4109', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)',                  preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie' },
  { hpnr: '54129', x: 'X4129', label: 'Psychisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min, telemedizinisch)', preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie', telemed: true },
  { hpnr: '54112', x: 'X4112', label: 'Ergoth. Hirnleistungstraining: Einzelbehandlung Integration (120 Min)',                      preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie' },
  { hpnr: '54132', x: 'X4132', label: 'Ergoth. Hirnleistungstraining: Einzelbehandlung Integration (120 Min, telemedizinisch)',   preis: 158.05, zuzahlung: 15.81, dauer: '120', kat: 'Einzeltherapie', telemed: true },

  // Parallelbehandlung bei gleichzeitiger Anwesenheit von zwei Patienten
  // (Abschnitt A, Seite 6 — ZL 54205–54228; KH 64205–64228, KB 84205–84228)
  { hpnr: '54205', x: 'X4205', label: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 45 Min',                 preis:  47.42, zuzahlung:  4.74, dauer: '45',  kat: 'Parallelbehandlung', gruppe: true },
  { hpnr: '54225', x: 'X4225', label: 'Motorisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 45 Min (telemedizinisch)', preis: 47.42, zuzahlung:  4.74, dauer: '45',  kat: 'Parallelbehandlung', gruppe: true, telemed: true },
  { hpnr: '54206', x: 'X4206', label: 'Sensomotorisch-perzeptive Behandlung: Parallelbehandlung (2 Patienten) 60 Min',              preis:  63.23, zuzahlung:  6.32, dauer: '60',  kat: 'Parallelbehandlung', gruppe: true },
  { hpnr: '54226', x: 'X4226', label: 'Sensomotorisch-perzeptive Behandlung: Parallelbehandlung (2 Patienten) 60 Min (telemedizinisch)', preis: 63.23, zuzahlung: 6.32, dauer: '60', kat: 'Parallelbehandlung', gruppe: true, telemed: true },
  { hpnr: '54207', x: 'X4207', label: 'Ergoth. Hirnleistungstraining: Parallelbehandlung (2 Patienten) 45 Min',                     preis:  47.42, zuzahlung:  4.74, dauer: '45',  kat: 'Parallelbehandlung', gruppe: true },
  { hpnr: '54227', x: 'X4227', label: 'Ergoth. Hirnleistungstraining: Parallelbehandlung (2 Patienten) 45 Min (telemedizinisch)',  preis:  47.42, zuzahlung:  4.74, dauer: '45',  kat: 'Parallelbehandlung', gruppe: true, telemed: true },
  { hpnr: '54208', x: 'X4208', label: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 75 Min',                 preis:  79.03, zuzahlung:  7.90, dauer: '75',  kat: 'Parallelbehandlung', gruppe: true },
  { hpnr: '54228', x: 'X4228', label: 'Psychisch-funktionelle Behandlung: Parallelbehandlung (2 Patienten) 75 Min (telemedizinisch)', preis: 79.03, zuzahlung:  7.90, dauer: '75',  kat: 'Parallelbehandlung', gruppe: true, telemed: true },

  // Gruppenbehandlung (3 - 6 Patienten) & Thermische Anwendung
  // (Abschnitt A, Seite 7 — ZL 54209–54232, 54301; KH 64209–64232, 64301; KB 84209–84232, 84301)
  // Hinweis: In der pdftotext-Ausgabe stehen die 9 Preis-/Zuzahlungspaare der Seite 7 vertikal verschoben
  // in Zeilen 268–280 und korrespondieren 1:1 in Reihenfolge mit X4209–X4232 und X4301.
  { hpnr: '54209', x: 'X4209', label: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min',                preis:  20.75, zuzahlung:  2.08, dauer: '45',  kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '54229', x: 'X4229', label: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min (telemedizinisch)', preis: 20.75, zuzahlung: 2.08, dauer: '45',  kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '54210', x: 'X4210', label: 'Sensomotorisch-perzeptive Behandlung: Gruppenbehandlung (3-6 Patienten) 60 Min',             preis:  27.66, zuzahlung:  2.77, dauer: '60',  kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '54230', x: 'X4230', label: 'Sensomotorisch-perzeptive Behandlung: Gruppenbehandlung (3-6 Patienten) 60 Min (telemedizinisch)', preis: 27.66, zuzahlung: 2.77, dauer: '60', kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '54211', x: 'X4211', label: 'Ergoth. Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) 60 Min',                    preis:  27.66, zuzahlung:  2.77, dauer: '60',  kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '54231', x: 'X4231', label: 'Ergoth. Hirnleistungstraining: Gruppenbehandlung (3-6 Patienten) 60 Min (telemedizinisch)', preis:  27.66, zuzahlung:  2.77, dauer: '60',  kat: 'Gruppentherapie', gruppe: true, telemed: true },
  { hpnr: '54212', x: 'X4212', label: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 105 Min',               preis:  48.41, zuzahlung:  4.84, dauer: '105', kat: 'Gruppentherapie', gruppe: true },
  { hpnr: '54232', x: 'X4232', label: 'Psychisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 105 Min (telemedizinisch)', preis: 48.41, zuzahlung: 4.84, dauer: '105', kat: 'Gruppentherapie', gruppe: true, telemed: true },

  // Thermische Anwendung (Abschnitt A, Seite 7 — ZL 54301; KH 64301, KB 84301)
  { hpnr: '54301', x: 'X4301', label: 'Thermische Anwendung (Wärme oder Kälte)',                                                    preis:   8.86, zuzahlung:  0.89, dauer: null,  kat: 'Thermische Anwendung' },

  // Temporäre Schienen (Abschnitt A, Seite 7 & Abschnitt B (2)/(4) — ZL 54405–54406; KH 64405–64406, KB 84405–84406)
  // UNKLAR: X4405 hat in der Vergütungsliste keinen Festpreis (ohne Kostenvoranschlag bis 400,00 €); laut Abschnitt B (4) zuzahlungsfrei.
  { hpnr: '54405', x: 'X4405', label: 'Ergotherapeutische temporäre Schiene (ohne Kostenvoranschlag bis 400,00 €)',                 preis:   null, zuzahlung:  null, dauer: null,  kat: 'Schiene' },
  // UNKLAR: X4406 hat in der Vergütungsliste keinen Festpreis (nach Kostenvoranschlag ab 400,01 €: Material- + Arbeitsaufwand je 15 Min laut B (2)); laut Abschnitt B (4) zuzahlungsfrei.
  { hpnr: '54406', x: 'X4406', label: 'Ergotherapeutische temporäre Schiene (nach Kostenvoranschlag ab 400,01 €)',                 preis:   null, zuzahlung:  null, dauer: null,  kat: 'Schiene' },

  // Bericht, Mehraufwand & Hausbesuche (Abschnitt A, Seite 8 — ZL 59702, 59932, 59952, 59953; KH 69702/69932/69952/69953, KB 89702/89932/89952/89953)
  // X9702 laut Abschnitt B (4) zuzahlungsfrei.
  { hpnr: '59702', x: 'X9702', label: 'Übermittlungsgebühr für Mitteilung/Bericht an Verordnende',                                 preis:   1.25, zuzahlung:  null, dauer: null,  kat: 'Bericht' },
  // X9932 laut Abschnitt B (7) nur für den Hausbesuch in Kombination mit X4107/X4108/X4109/X4112 (nicht bei als Hausbesuch verordneter Einzelbehandlung).
  { hpnr: '59932', x: 'X9932', label: 'Mehraufwand Beratung zur Integration in das häusliche/soziale Umfeld',                       preis:  28.69, zuzahlung:  2.87, dauer: null,  kat: 'Hausbesuch', hausbesuch: true },
  { hpnr: '59952', x: 'X9952', label: 'Hausbesuch inkl. Wegegeld (Einsatzpauschale)',                                               preis:  28.69, zuzahlung:  2.87, dauer: null,  kat: 'Hausbesuch', hausbesuch: true },
  { hpnr: '59953', x: 'X9953', label: 'Hausbesuch in sozialer Einrichtung/Gemeinschaft inkl. Wegegeld (Einsatzpauschale)',          preis:  18.71, zuzahlung:  1.87, dauer: null,  kat: 'Hausbesuch', hausbesuch: true },
]);

/**
 * Alle bekannten Preisfenster, aufsteigend nach gueltig_ab.
 * Abschnitt A / B (8): Gilt für Behandlungen, die ab dem 01.07.2026 erbracht werden.
 */
export const ERGO_PREISFENSTER = Object.freeze([
  Object.freeze({
    gueltig_ab:  '2026-07-01',
    gueltig_bis: '9999-12-31',
    positionen:  ERGO_POSITIONS_2026,
  }),
  // ── AUTOUPDATE-ANKER: neue Fenster werden von preise_autoupdate.mjs genau HIER,
  //    vor dieser Zeile, eingefügt. Zeile/Kommentar nicht verschieben oder umbenennen.
]);

/** Aktuellstes Preisfenster. */
export const ERGO_POSITIONS = ERGO_PREISFENSTER[ERGO_PREISFENSTER.length - 1].positionen;

export const ERGO_POSITION_COUNT = ERGO_POSITIONS.length;

// Insgesamt 40 Positionen (ZL-Nummern laut Abschnitt A, gültig ab 01.07.2026).

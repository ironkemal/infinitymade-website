/**
 * GKV-Leistungskatalog Ergotherapie und Logopädie (Diagnostik und einfache Einzelbehandlungen).
 *
 * Spiegel von api-backend/billing/codes/ergo_positions.js und logo_positions.js (ERGO_/LOGO_PREISFENSTER);
 * api-backend/ wird nicht ausgeliefert (.vercelignore), daher eine eigene Tabelle. Codes, Titel, Dauer und
 * Preise sichert module/ergo-logo-gkv-katalog.test.js gegen die Abrechnungsliste.
 *
 * Verwendet in dashboard.js (GKV_LEISTUNGSKATALOG): autoSeedGkvServices() legt daraus die Leistungen einer
 * neuen Ergo- oder Logo-Praxis an, applyGueltigePreise() setzt den am Tag gültigen Preis aus `preise`.
 *
 * Ergotherapie ohne Gruppen- und Parallelbehandlung, Telemedizin, Hausbesuch, Berichte und die temporären
 * Schienen X4405/X4406 (ohne Festpreis): keine buchbare Einzelleistung, abrechenbar über die Positionsliste.
 * Logopädie mit allen Positionen der Vertragsliste; Berichte, Hausbesuch und Telemedizin legt die Oberfläche nicht
 * von selbst an, Telemedizin und 33303 sind gesperrt (gleiche Sätze wie logoSperre() im Server).
 *
 * `kuerzel` sind eigene, beschreibende Kurztexte: amtliche Kürzel sind nicht belegt.
 */

/** @typedef {{ code: string, kuerzel: string, title: string, duration: number|null, price: number, price_min: number, price_max: number, locked: true, preise: Record<string, number>, nichtAnlegen?: true, keinHeilmittel?: true, gesperrt?: string, hinweis?: string }} KatalogEintrag */

/**
 * @param {string} code @param {string} kuerzel @param {string} title @param {number|null} duration
 * @param {Record<string, number>} preise  Preis je Fensterbeginn (JJJJ-MM-TT)
 * @param {{ nichtAnlegen?: true, keinHeilmittel?: true, gesperrt?: string }} [mehr]  keinHeilmittel: buchbar, aber nie
 *   verordnetes Heilmittel (Tabellenimport). nichtAnlegen: autoSeedGkvServices() legt die Leistung
 *   nicht von selbst an. gesperrt: Praxura rechnet sie noch nicht ab, mit diesem Grund.
 * @returns {KatalogEintrag}
 */
function eintrag(code, kuerzel, title, duration, preise, mehr = {}) {
  const price = preise[Object.keys(preise).sort()[0]];
  return { code, kuerzel, title, duration, price, price_min: price, price_max: price, locked: true, preise,
    ...mehr, ...(mehr.gesperrt ? { hinweis: mehr.gesperrt } : {}) };
}

export const ERGO_GKV_KATALOG = [
  eintrag('X4002', 'Analyse', 'Analyse des ergotherapeutischen Bedarfs', null, { '2026-07-01': 43.16 }),
  eintrag('X4102', 'Motorisch 45', 'Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', 45, { '2026-07-01': 59.27 }),
  eintrag('X4103', 'Sensomot. 60', 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min)', 60, { '2026-07-01': 79.03 }),
  eintrag('X4104', 'Hirnleist. 45', 'Ergoth. Hirnleistungstraining: Einzelbehandlung (45 Min)', 45, { '2026-07-01': 59.27 }),
  eintrag('X4105', 'Psychisch 75', 'Psychisch-funktionelle Behandlung: Einzelbehandlung (75 Min)', 75, { '2026-07-01': 98.79 }),
  eintrag('X4107', 'Motorisch 120', 'Motorisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)', 120, { '2026-07-01': 158.05 }),
  eintrag('X4108', 'Sensomot. 120', 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung Integration (120 Min)', 120, { '2026-07-01': 182.51 }),
  eintrag('X4109', 'Psychisch 120', 'Psychisch-funktionelle Behandlung: Einzelbehandlung Integration (120 Min)', 120, { '2026-07-01': 158.05 }),
  eintrag('X4112', 'Hirnleist. 120', 'Ergoth. Hirnleistungstraining: Einzelbehandlung Integration (120 Min)', 120, { '2026-07-01': 158.05 }),
  eintrag('X4301', 'Wärme/Kälte', 'Thermische Anwendung (Wärme oder Kälte)', null, { '2026-07-01': 8.86 }),
];

/**
 * Regelleistungszeit der Parallel- (X4205–X4208) und Gruppenbehandlung (X4209–X4212) in Minuten.
 * Keine Karten im Leistungskatalog, aber als Verordnungsposition möglich.
 */
const ERGO_MEHRERE_ZEIT = /** @type {Record<string, number>} */ ({
  X4205: 45, X4206: 60, X4207: 45, X4208: 75, X4209: 45, X4210: 60, X4211: 60, X4212: 105,
});

/**
 * Einheitliche Schreibweise einer Ergotherapie-Position: „54102“ und „X4102“ meinen dasselbe.
 * @param {unknown} code
 * @returns {string|null}  „X4…“ oder null, wenn es keine Ergotherapie-Position ist
 */
export function ergoPosition(code) {
  const m = /^[5X]4(\d{3})$/.exec(String(code ?? '').trim().toUpperCase());
  return m ? `X4${m[1]}` : null;
}

/**
 * Regelleistungszeit einer Ergotherapie-Position laut Vertrag. Die telemedizinische Fassung
 * (Endziffern + 20, z. B. X4122 zu X4102) dauert gleich lang.
 * @param {unknown} code
 * @returns {number|null|undefined}  Minuten · null = Analyse, ohne feste Zeit · undefined = keine Angabe
 */
export function ergoRegelzeit(code) {
  const x = ergoPosition(code);
  if (!x) return undefined;
  if (x === 'X4002') return null;
  const basis = /^X4[12][23]\d$/.test(x) ? `X${Number(x.slice(1)) - 20}` : x;
  return ERGO_GKV_KATALOG.find(e => e.code === basis)?.duration ?? ERGO_MEHRERE_ZEIT[basis];
}

/**
 * Suchwörter, die der Katalogtitel nicht enthält: „HLT“ und „neuropsychologisch orientierte Behandlung“
 * stehen für dieselbe Position 54104. Die neuropsychologisch orientierte Behandlung gibt es nur einzeln.
 * @param {unknown} suche
 * @returns {string}  Suchtext, der die Position im Katalog findet — sonst die Eingabe unverändert
 */
export function ergoSuchwort(suche) {
  const s = String(suche ?? '').trim();
  if (/^hlt\b/i.test(s)) return 'Hirnleistungstraining';
  const klein = s.toLowerCase();
  if (/neuropsycholog/.test(klein) || (klein.length >= 3 && 'neuropsychologisch'.startsWith(klein))) {
    return 'Hirnleistungstraining: Einzelbehandlung';
  }
  return s;
}

/** @type {{ nichtAnlegen: true, gesperrt: string }} */
const TELEMEDIZIN = { nichtAnlegen: true, gesperrt: 'Telemedizin kann in der Logopädie noch nicht abgerechnet werden: Praxura prüft die Bedingungen dafür noch nicht. Bitte nicht als normale Behandlung eintragen.' };
/** @type {{ nichtAnlegen: true, gesperrt: string }} */
const BERICHT_33303 = { nichtAnlegen: true, gesperrt: 'Der Bericht auf besondere Anforderung (33303) ist noch gesperrt: Praxura prüft die schriftliche Anforderung (Anhang B) noch nicht und zählt noch nicht, ob in diesem Kalenderjahr schon ein Bericht angefordert wurde.' };

export const LOGO_GKV_KATALOG = [
  eintrag('X3010', 'Erstdiagnostik', 'Erstdiagnostik (60 Min)', 60, { '2026-07-01': 120.86 }, { keinHeilmittel: true }),
  eintrag('X3011', 'Bedarfsdiagnostik', 'Bedarfsdiagnostik (30 Min)', 30, { '2026-07-01': 60.43 }, { keinHeilmittel: true }),
  eintrag('X3102', 'Einzel 30', 'Einzeltherapie 30 Min', 30, { '2026-07-01': 57.06 }),
  eintrag('X3103', 'Einzel 45', 'Einzeltherapie 45 Min', 45, { '2026-07-01': 76.06 }),
  eintrag('X3104', 'Einzel 60', 'Einzeltherapie 60 Min', 60, { '2026-07-01': 95.10 }),
  eintrag('X3122', 'Einzel 30 Tele', 'Einzeltherapie 30 Min (telemedizinisch)', 30, { '2026-07-01': 57.06 }, TELEMEDIZIN),
  eintrag('X3123', 'Einzel 45 Tele', 'Einzeltherapie 45 Min (telemedizinisch)', 45, { '2026-07-01': 76.06 }, TELEMEDIZIN),
  eintrag('X3124', 'Einzel 60 Tele', 'Einzeltherapie 60 Min (telemedizinisch)', 60, { '2026-07-01': 95.10 }, TELEMEDIZIN),
  eintrag('X3220', 'Gruppe 45 (2 Pat.)', 'Gruppentherapie (2 Patienten) 45 Min', 45, { '2026-07-01': 68.45 }),
  eintrag('X3240', 'Gruppe 45 (2) Tele', 'Gruppentherapie (2 Patienten) 45 Min (telemedizinisch)', 45, { '2026-07-01': 68.45 }, TELEMEDIZIN),
  eintrag('X3223', 'Gruppe 90 (2 Pat.)', 'Gruppentherapie (2 Patienten) 90 Min', 90, { '2026-07-01': 119.83 }),
  eintrag('X3243', 'Gruppe 90 (2) Tele', 'Gruppentherapie (2 Patienten) 90 Min (telemedizinisch)', 90, { '2026-07-01': 119.83 }, TELEMEDIZIN),
  eintrag('X3222', 'Gruppe 45 (3-5 Pat.)', 'Gruppentherapie (3-5 Patienten) 45 Min', 45, { '2026-07-01': 34.24 }),
  eintrag('X3242', 'Gruppe 45 (3-5) Tele', 'Gruppentherapie (3-5 Patienten) 45 Min (telemedizinisch)', 45, { '2026-07-01': 34.24 }, TELEMEDIZIN),
  eintrag('X3224', 'Gruppe 90 (3-5 Pat.)', 'Gruppentherapie (3-5 Patienten) 90 Min', 90, { '2026-07-01': 59.91 }),
  eintrag('X3244', 'Gruppe 90 (3-5) Tele', 'Gruppentherapie (3-5 Patienten) 90 Min (telemedizinisch)', 90, { '2026-07-01': 59.91 }, TELEMEDIZIN),
  eintrag('X9901', 'Hausbesuch', 'Hausbesuch (Einsatzpauschale inkl. Wegegeld)', null, { '2026-07-01': 23.06 }, { nichtAnlegen: true }),
  eintrag('X3302', 'Verordnungsbericht', 'Bericht an verordnende Ärztin/Arzt (Anhang A)', null, { '2026-07-01': 6.72 }, { nichtAnlegen: true }),
  eintrag('X3303', 'Bericht Anforderung', 'Bericht auf besondere Anforderung (Anhang C)', null, { '2026-07-01': 120.86 }, BERICHT_33303),
];

/** Gruppentherapie: keine Karte im Leistungskatalog, aber als Verordnungsposition wählbar (wie ERGO_MEHRERE_ZEIT). */
const LOGO_GRUPPEN = [
  { code: 'X3220', kuerzel: 'Gruppe 45 (2 Pat.)', label: 'Gruppentherapie (2 Patienten) 45 Min' },
  { code: 'X3222', kuerzel: 'Gruppe 45 (3-5 Pat.)', label: 'Gruppentherapie (3-5 Patienten) 45 Min' },
  { code: 'X3223', kuerzel: 'Gruppe 90 (2 Pat.)', label: 'Gruppentherapie (2 Patienten) 90 Min' },
  { code: 'X3224', kuerzel: 'Gruppe 90 (3-5 Pat.)', label: 'Gruppentherapie (3-5 Patienten) 90 Min' },
];

/**
 * Was eine Logopädie-Verordnung verordnen kann: Einzel 30/45/60, Gruppe 45/90. Warum: `heilmittel_katalog` hat für die
 * Logopädie noch keine Zeilen (db/entwuerfe/0190), die Heilmittelsuche bliebe leer. Zuerst benutzt: Heilmittelfelder
 * der Verordnungsmaske über heilmittelKatalogVorschlaege().
 * @returns {{ code: string, kuerzel: string, label: string }[]}
 */
export function logoHeilmittel() {
  return [
    ...LOGO_GKV_KATALOG.filter(e => e.code.startsWith('X31') && !e.nichtAnlegen).map(({ code, kuerzel, title }) => ({ code, kuerzel, label: title })),
    ...LOGO_GRUPPEN,
  ];
}

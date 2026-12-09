// GKV-Festpreise Physiotherapie je Preisfenster für den Rechnungs-Editor (GKV-Patient).
// Spiegel von api-backend/billing/codes/physio_positions.js (PHYSIO_PREISFENSTER) —
// api-backend/ wird nicht ausgeliefert (.vercelignore), daher eigene Tabelle;
// Gleichheit sichert module/physio-gkv-preise.test.js. Bis 09.12.2026 stand hier
// als GKV_PRICES in dashboard.js nur 2026 (Ops #132: Preisrunde ab 01.01.2027).

const STAFFEL = Object.freeze({
  'X0102': { '2026-01-01': 33.75, '2027-01-01': 34.71 },
  'X0106': { '2026-01-01': 21.63, '2027-01-01': 22.24 },
  'X0107': { '2026-01-01': 25.98, '2027-01-01': 26.72 },
  'X0108': { '2026-01-01': 21.63, '2027-01-01': 22.24 },
  'X0201': { '2026-01-01': 53.94, '2027-01-01': 55.47 },
  'X0202': { '2026-01-01': 71.94, '2027-01-01': 73.98 },
  'X0204': { '2026-01-01': 22.92, '2027-01-01': 23.57 },
  'X0205': { '2026-01-01': 35.97, '2027-01-01': 36.99 },
  'X0301': { '2026-01-01': 13.68, '2027-01-01': 14.07 },
  'X0305': { '2026-01-01': 32.88, '2027-01-01': 33.81 },
  'X0306': { '2026-01-01': 20.43, '2027-01-01': 21.01 },
  'X0401': { '2026-01-01': 8.43, '2027-01-01': 8.67 },
  'X0402': { '2026-01-01': 24.00, '2027-01-01': 24.68 },
  'X0405': { '2026-01-01': 16.28, '2027-01-01': 16.74 },
  'X0501': { '2026-01-01': 29.63, '2027-01-01': 30.47 },
  'X0521': { '2026-01-01': 29.63, '2027-01-01': 30.47 },
  'X0507': { '2026-01-01': 55.81, '2027-01-01': 57.39 },
  'X0601': { '2026-01-01': 13.26, '2027-01-01': 13.64 },
  'X0621': { '2026-01-01': 13.26, '2027-01-01': 13.64 },
  'X0902': { '2026-01-01': 33.87, '2027-01-01': 34.83 },
  'X1004': { '2026-01-01': 24.16, '2027-01-01': 24.84 },
  'X1005': { '2026-01-01': 15.97, '2027-01-01': 16.42 },
  'X0702': { '2026-01-01': 88.94, '2027-01-01': 91.46 },
  'X0722': { '2026-01-01': 88.94, '2027-01-01': 91.46 },
  'X0708': { '2026-01-01': 58.83, '2027-01-01': 60.49 },
  'X0709': { '2026-01-01': 58.83, '2027-01-01': 60.49 },
  'X0728': { '2026-01-01': 58.83, '2027-01-01': 60.49 },
  'X0805': { '2026-01-01': 16.57, '2027-01-01': 17.04 },
  'X0710': { '2026-01-01': 47.06, '2027-01-01': 48.39 },
  'X0711': { '2026-01-01': 47.06, '2027-01-01': 48.39 },
  'X0712': { '2026-01-01': 47.06, '2027-01-01': 48.39 },
  'X0720': { '2026-01-01': 47.06, '2027-01-01': 48.39 },
  'X1104': { '2026-01-01': 8.63, '2027-01-01': 8.87 },
  'X1201': { '2026-01-01': 35.59, '2027-01-01': 36.60 },
  'X1221': { '2026-01-01': 35.59, '2027-01-01': 36.60 },
  'X1302': { '2026-01-01': 8.43, '2027-01-01': 8.67 },
  'X1303': { '2026-01-01': 18.70, '2027-01-01': 19.23 },
  'X1310': { '2026-01-01': 14.48, '2027-01-01': 14.89 },
  'X1312': { '2026-01-01': 27.61, '2027-01-01': 28.39 },
  'X1501': { '2026-01-01': 16.16, '2027-01-01': 16.62 },
  'X1517': { '2026-01-01': 7.43, '2027-01-01': 7.64 },
  'X1530': { '2026-01-01': 13.47, '2027-01-01': 13.85 },
  'X1531': { '2026-01-01': 14.66, '2027-01-01': 15.07 },
  'X1532': { '2026-01-01': 55.39, '2027-01-01': 56.96 },
  'X1533': { '2026-01-01': 42.84, '2027-01-01': 44.05 },
  'X1534': { '2026-01-01': 11.95, '2027-01-01': 12.29 },
  'X1714': { '2026-01-01': 27.72, '2027-01-01': 28.50 },
  'X1732': { '2026-01-01': 26.30, '2027-01-01': 27.04 },
  'X1733': { '2026-01-01': 26.30, '2027-01-01': 27.04 },
  'X1801': { '2026-01-01': 12.34, '2027-01-01': 12.69 },
  'X1906': { '2026-01-01': 67.69, '2027-01-01': 69.61 },
  'X2001': { '2026-01-01': 70.45, '2027-01-01': 72.44 },
  'X9922': { '2026-01-01': 22.78, '2027-01-01': 23.42 },
  'X9950': { '2026-01-01': 22.78, '2027-01-01': 23.42 },
  'X9951': { '2026-01-01': 13.09, '2027-01-01': 13.46 },
});

/** Heutiges Datum in Europe/Berlin (JJJJ-MM-TT). */
function berlinHeute() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

/**
 * Preis je Code am Stichtag: das jüngste Fenster mit gueltig_ab <= datum.
 * @param {string} code @param {string} [datum] JJJJ-MM-TT, ohne Angabe heute (Berlin)
 * @returns {number | undefined}
 */
export function gkvPhysioPreis(code, datum) {
  const staffel = STAFFEL[code];
  if (!staffel) return undefined;
  const d = String(datum || berlinHeute()).slice(0, 10);
  let preis;
  for (const ab of Object.keys(staffel).sort()) if (ab <= d) preis = staffel[ab];
  return preis;
}

/** Code → Preis am Stichtag (Form des alten GKV_PRICES-Objekts). @param {string} [datum] */
export function gkvPhysioPreiseAm(datum) {
  return Object.fromEntries(Object.keys(STAFFEL).map(c => [c, gkvPhysioPreis(c, datum)]));
}

/**
 * Ersatz für das frühere statische GKV_PRICES: Lookup wertet bei JEDEM Zugriff das
 * heutige Datum aus — ein über Silvester offener Tab springt ohne Neuladen um.
 */
export const GKV_PHYSIO_PREISE_HEUTE = new Proxy({}, {
  get: (_, code) => (typeof code === 'string' ? gkvPhysioPreis(code) : undefined),
  has: (_, code) => typeof code === 'string' && code in STAFFEL,
});

export const GKV_PHYSIO_STAFFEL = STAFFEL;

// Berliner Kalendertag als 'YYYY-MM-DD' — EINE Stelle statt drei Inline-Kopien.
//
// Warum nicht UTC: zwischen 00:00 und 01:00/02:00 Berliner Zeit liegt UTC noch
// auf dem Vortag. Ein Stichtag-Vergleich (Gültigkeit der Datenannahmestelle,
// Quartalswechsel 01.10.) wäre in dieser Stunde um einen Tag falsch — die Datei
// ginge an den Empfänger des Vorquartals (O-139, gkv-302 30.09.2026).
// `Intl` statt Offset-Rechnung: DST-sicher, wie der Rest des Backends.

const FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit',
});

/** @param {Date} [jetzt]  nur für Tests */
export function berlinHeute(jetzt = new Date()) {
  return FORMAT.format(jetzt);
}

/**
 * Prüft einen Stichtag: echtes Kalenderdatum im Format YYYY-MM-DD.
 * @param {unknown} s
 * @returns {s is string}
 */
export function istStichtag(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * Berechnet das Jahresende in 'jahre' Jahren (YYYY-12-31) basierend auf dem Berliner Jahr.
 * @param {number} jahre
 * @param {Date} [jetzt]
 * @returns {string} 'YYYY-12-31'
 */
export function jahresendePlus(jahre, jetzt = new Date()) {
  const jahr = parseInt(berlinHeute(jetzt).slice(0, 4), 10) + jahre;
  return `${jahr}-12-31`;
}


const MIDNIGHT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23', era: 'short',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/**
 * UTC-Grenzen eines Berliner Kalendertags; Ende ist exklusiv, auch bei DST.
 * @param {unknown} tag
 */
export function berlinTagesgrenzen(tag) {
  if (!istStichtag(tag) || tag.startsWith('0000-')) return null;
  const target = new Date(`${tag}T00:00:00Z`);
  const next = new Date(target);
  next.setUTCDate(next.getUTCDate() + 1);
  const bounds = [target, next].map(day => {
    let ms = day.getTime();
    for (let i = 0; i < 6; i++) {
      const parts = Object.fromEntries(MIDNIGHT_FORMAT.formatToParts(new Date(ms))
        .filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
      const local = new Date(0);
      local.setUTCFullYear(parts.era === 'BC' ? 1 - Number(parts.year) : Number(parts.year), Number(parts.month) - 1, Number(parts.day));
      local.setUTCHours(Number(parts.hour), Number(parts.minute), Number(parts.second), 0);
      const delta = local.getTime() - day.getTime();
      if (delta === 0) return new Date(ms).toISOString();
      ms -= delta;
    }
    return null;
  });
  return bounds.every(Boolean) ? { tag, von: /** @type {string} */ (bounds[0]), bisExklusiv: /** @type {string} */ (bounds[1]) } : null;
}

/**
 * UTC-Grenzen des aktuellen Berliner Kalendermonats; Ende ist exklusiv.
 * Für die spätere Startseite; die bestehende UTC-Statistik bleibt unverändert.
 * @param {Date} [jetzt]
 * @returns {{monat: string, von: string, bisExklusiv: string} | null}
 */
export function berlinMonatsgrenzen(jetzt = new Date()) {
  if (!(jetzt instanceof Date) || !Number.isFinite(jetzt.getTime())) return null;
  const monat = berlinHeute(jetzt).slice(0, 7);
  const [jahr, nummer] = monat.split('-').map(Number);
  const folgejahr = String(nummer === 12 ? jahr + 1 : jahr).padStart(4, '0');
  const folgemonat = String(nummer === 12 ? 1 : nummer + 1).padStart(2, '0');
  const start = berlinTagesgrenzen(`${monat}-01`);
  const ende = berlinTagesgrenzen(`${folgejahr}-${folgemonat}-01`);
  return start && ende ? { monat, von: start.von, bisExklusiv: ende.von } : null;
}

/**
 * Abstand Berlin–UTC in Minuten zu einem Zeitpunkt (60 im Winter, 120 im Sommer).
 * Aus server.js hierher verschoben (10.12.2026), damit die Anwesenheitskorrektur dieselbe Rechnung nutzt.
 * @param {Date} utcDate
 */
export function berlinOffsetMin(utcDate) {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'shortOffset' })
    .formatToParts(utcDate).find(p => p.type === 'timeZoneName')?.value || ''; // "GMT+2"
  const m = part.match(/GMT([+-]?\d+)(?::(\d+))?/);
  if (!m) return 60;
  const h = parseInt(m[1], 10);
  const mm = m[2] ? parseInt(m[2], 10) : 0;
  return h * 60 + Math.sign(h || 1) * mm;
}

/**
 * Berliner Ortszeit "YYYY-MM-DD" + "HH:MM[:SS]" → UTC-Date. Der Abstand wird mittags gemessen:
 * am Tag der Zeitumstellung liegen Zeiten vor 03:00 eine Stunde daneben (Praxiszeiten nicht betroffen).
 * @param {string} dateStr
 * @param {string} timeStr
 */
export function berlinLocalToUTC(dateStr, timeStr) {
  const probe = new Date(`${dateStr}T12:00:00Z`);
  const offsetMin = berlinOffsetMin(probe);
  // Postgres liefert `time` als HH:MM:SS. Unverändert angehängt wurde daraus
  // „10:00:00:00Z" → Invalid Date → 500 beim Bestätigen einer Terminanfrage,
  // deren Uhrzeit der Inhaber nicht angefasst hat (canli-test 20.10.2026).
  const hhmm = String(timeStr ?? '').slice(0, 5);
  const naiveMs = new Date(`${dateStr}T${hhmm}:00Z`).getTime();
  return new Date(naiveMs - offsetMin * 60000);
}

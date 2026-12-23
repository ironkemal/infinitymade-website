/**
 * Kundenbereich: Vertragsende nach AGB §4 und §6 (legal-de 23.12.2026). Reine Kalenderrechnung mit 'JJJJ-MM-TT'.
 * Auslegung §6 Abs. 1 zugunsten des Kunden: rechtzeitige Kündigung wirkt zum Ende der Mindestlaufzeit.
 */
const TAG = 86400000;
/** @param {string} iso */
const zuUtc = (iso) => new Date(`${iso}T00:00:00Z`);
/** @param {Date} d */
const zuIso = (d) => d.toISOString().slice(0, 10);

/** Heutiges Datum in Deutschland. @param {Date} jetzt */
export const heuteBerlin = (jetzt) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(jetzt);

/** Monate addieren; fehlt der Tag im Zielmonat, gilt der Monatsletzte (§188 Abs. 3 BGB). @param {string} iso @param {number} n */
export function plusMonate(iso, n) {
  const d = zuUtc(iso);
  const letzter = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n + 1, 0));
  return zuIso(new Date(Date.UTC(letzter.getUTCFullYear(), letzter.getUTCMonth(), Math.min(d.getUTCDate(), letzter.getUTCDate()))));
}
/** @param {string} iso */
const monatsende = (iso) => { const d = zuUtc(iso); return zuIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))); };

/** Gesetzliche Feiertage NRW (Sitz Siegburg). @param {number} jahr */
function feiertage(jahr) {
  const a = jahr % 19, b = Math.floor(jahr / 100), c = jahr % 100, d = Math.floor(b / 4), e = b % 4;
  const g = Math.floor((8 * b + 13) / 25), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const monat = Math.floor((h + l - 7 * m + 114) / 31), tag = ((h + l - 7 * m + 114) % 31) + 1;
  const ostern = Date.UTC(jahr, monat - 1, tag);
  const beweglich = [-2, 1, 39, 50, 60].map((t) => zuIso(new Date(ostern + t * TAG)));
  return new Set([...beweglich, ...['01-01', '05-01', '10-03', '11-01', '12-25', '12-26'].map((t) => `${jahr}-${t}`)]);
}

/** Letzter Tag der 60-Tage-Regel; Wochenende/Feiertag → nächster Werktag (§193 BGB). @param {string | null} uebergabe */
export function geldZurueckBis(uebergabe) {
  if (!uebergabe) return null;
  let t = zuUtc(uebergabe).getTime() + 60 * TAG;
  for (;;) {
    const d = new Date(t), w = d.getUTCDay();
    if (w !== 0 && w !== 6 && !feiertage(d.getUTCFullYear()).has(zuIso(d))) return zuIso(d);
    t += TAG;
  }
}

/** Nächstmögliches ordentliches Vertragsende. @param {string | null} uebergabe @param {string} eingang */
export function naechstesEnde(uebergabe, eingang) {
  if (!uebergabe) return null;
  const mindest = plusMonate(uebergabe, 12);
  return plusMonate(eingang, 1) <= mindest ? mindest : monatsende(plusMonate(eingang, 1));
}

/**
 * @param {{ art: string, uebergabe: string | null, eingang: string, wunsch?: string | null }} p
 * @returns {{ ok: true, ende: string | null } | { ok: false, code: string }}
 */
export function berechneEnde({ art, uebergabe, eingang, wunsch = null }) {
  const naechstes = naechstesEnde(uebergabe, eingang);
  if (art === 'ordentlich') return { ok: true, ende: naechstes };
  if (art === 'ordentlich_spaeter') {
    if (!wunsch) return { ok: false, code: 'WUNSCHTERMIN_FEHLT' };
    if (wunsch < (naechstes || eingang)) return { ok: false, code: 'WUNSCHTERMIN_ZU_FRUEH' };
    return { ok: true, ende: naechstes ? monatsende(wunsch) : null };
  }
  if (art === 'geld_zurueck') {
    const bis = geldZurueckBis(uebergabe);
    if (bis && eingang > bis) return { ok: false, code: 'FRIST_ABGELAUFEN' };
    return { ok: true, ende: eingang };
  }
  return { ok: true, ende: null }; // umsatzsteuer, ausserordentlich: Ende klären wir persönlich
}

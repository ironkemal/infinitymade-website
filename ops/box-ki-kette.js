// Praxura Cockpit — KI-Kette je Box: Ops-Schalter → Merkez → signierte Lizenz → Box.
// „KI an“ in Ops heißt nur, dass ein Glied steht. Diese Funktion nennt das ERSTE Glied, das noch fehlt.
// Rein und ohne Browser-Importe (Test: tools/ops-box-ki-kette.test.js); Texte liegen in boxes-texte.js (box.kette.*).

/** Reihenfolge = Reihenfolge, in der man die Kette in Ops repariert. */
export const KI_KETTE_STUFEN = Object.freeze([
  'gesperrt', 'keine_lizenz', 'vertrag_beendet', 'aus', 'konfig_fehlt', 'global_aus', 'limit',
  'abruf_offen', 'unbekannt', 'bereit',
]);

/**
 * @param {any} box          Zeile aus GET /status (Merkez Admin-Bridge)
 * @param {{ kiGlobal?: string, kiKonfiguriert?: boolean, stdLimit: number, nowSec: number }} o
 *   kiKonfiguriert fehlt bei älterem Merkez → „unbekannt“ statt eines falschen „bereit“.
 * @returns {{ stufe: string, ton: 'ok'|'info'|'warn' }}
 */
export function kiKette(box, { kiGlobal, kiKonfiguriert, stdLimit, nowSec }) {
  const l = box?.lizenz || null;
  const warn = (stufe) => ({ stufe, ton: /** @type {'warn'} */ ('warn') });
  if (box?.status !== 'aktiv') return warn('gesperrt');
  // Abgeschaltet ist kein Fehler: ohne KI-Wunsch keine Warnung wegen fehlender Lizenz.
  if (box.ki_status !== 'aktiv') return { stufe: 'aus', ton: 'info' };
  if (!l) return warn('keine_lizenz');
  if (l.stand === 'beendet' || Number(l.gueltig_bis) < nowSec) return warn('vertrag_beendet');
  if (kiKonfiguriert === false) return warn('konfig_fehlt');
  if (kiGlobal !== 'an') return warn('global_aus');
  const limit = box.ki_limit != null ? Number(box.ki_limit) : Number(stdLimit);
  if (limit > 0 && Number(box.ki_ausgaben_monat) >= limit) return warn('limit');
  if (!l.abgerufen_am || Number(l.geaendert_am) > Number(l.abgerufen_am)) return warn('abruf_offen');
  // geaendert_am NULL = Altbestand seit vor der Umstellung: ob die Box den letzten Stand hat, ist nicht belegbar.
  if (kiKonfiguriert !== true || l.geaendert_am == null) return { stufe: 'unbekannt', ton: 'info' };
  return { stufe: 'bereit', ton: 'ok' };
}

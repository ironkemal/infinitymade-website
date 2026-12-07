// Löschfristen ohne Konto-Löschung (onprem O-182 + O-146, 09.10.2026).
//
// Warum: legal-de 09.10.2026 — nicht angenommene Terminanfragen dürfen nicht unbegrenzt liegen
// bleiben („gelöscht, sobald nicht mehr erforderlich"); data_access_log rotiert nach 12 Monaten
// (O-146). Die Fristen stehen NUR in dsgvo/klassifikation.js (Feld `loeschfrist`) — hier wird
// nichts festgelegt, nur ausgeführt.
//
// Abgrenzung: dsgvo/loeschen.js löscht ein ganzes Konto auf Antrag (Art. 17) mit Sperrbestand-
// Regeln. Dieses Modul löscht einzelne abgelaufene Zeilen, mandantenübergreifend, täglich.
// Idempotent (abgelaufene Zeilen sind beim zweiten Lauf weg) → kein Lock nötig.
// Box und SaaS gleich (G7); läuft lokal gegen Postgres, kein Außenaufruf.

import { TABELLEN } from './klassifikation.js';

const BATCH = 500;

/**
 * @typedef {object} LoeschfristConfig
 * @property {number} [monate]
 * @property {number} [tage]
 * @property {string} [feld]
 * @property {string[]} [status]
 * @property {{ table: string, spalte: string }} [nurOhneVerweis]
 */

/**
 * @typedef {object} FristTabellenEintrag
 * @property {string} table
 * @property {string} [kategorie]
 * @property {LoeschfristConfig} [loeschfrist]
 */

/**
 * Stichtag: jetzt minus `monate` Kalendermonate (ISO). Rein.
 * @param {number} monate
 * @param {number | string | Date} [jetzt]
 * @returns {string}
 */
export function grenzeIso(monate, jetzt = Date.now()) {
  const d = new Date(jetzt);
  d.setUTCMonth(d.getUTCMonth() - monate);
  return d.toISOString();
}

/**
 * Stichtag aus Loeschfrist-Konfiguration (`tage` oder `monate`). Rein.
 * @param {LoeschfristConfig} frist
 * @param {number | string | Date} [jetzt]
 * @returns {string}
 */
export function fristGrenzeIso(frist, jetzt = Date.now()) {
  if (typeof frist.tage === 'number') {
    const d = new Date(jetzt);
    d.setUTCDate(d.getUTCDate() - frist.tage);
    return d.toISOString();
  }
  return grenzeIso(frist.monate ?? 0, jetzt);
}

/**
 * Einträge mit Löschfrist, in TABELLEN-Reihenfolge (Abhängige zuerst).
 * @param {FristTabellenEintrag[]} [tabellen]
 * @returns {Array<FristTabellenEintrag & { loeschfrist: LoeschfristConfig }>}
 */
export function fristEintraege(tabellen = TABELLEN) {
  return /** @type {Array<FristTabellenEintrag & { loeschfrist: LoeschfristConfig }>} */ (
    tabellen.filter((t) => t.loeschfrist)
  );
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {FristTabellenEintrag & { loeschfrist: LoeschfristConfig }} eintrag
 * @param {string} grenze
 * @returns {Promise<number>}
 */
async function loescheEintrag(supabase, eintrag, grenze) {
  const f = eintrag.loeschfrist;
  const feld = f.feld || 'created_at';

  if (f.nurOhneVerweis) {
    // Nur Zeilen löschen, auf die nichts mehr zeigt (z. B. patients ← booking_requests.patient_id).
    let summe = 0;
    for (let runde = 0; runde < 20; runde++) {
      const { data: kandidaten, error: kErr } = await supabase.from(eintrag.table)
        .select('id').lt(feld, grenze).order('id').range(runde * BATCH, runde * BATCH + BATCH - 1);
      if (kErr) throw new Error(`${eintrag.table}: ${kErr.message}`);
      if (!kandidaten?.length) break;
      const ids = kandidaten.map((/** @type {{ id: string }} */ k) => k.id);
      const { table: refTab, spalte } = f.nurOhneVerweis;
      const { data: refs, error: rErr } = await supabase.from(refTab).select(spalte).in(spalte, ids);
      if (rErr) throw new Error(`${refTab}: ${rErr.message}`);
      const belegt = new Set((refs || []).map((/** @type {Record<string, string>} */ r) => r[spalte]));
      const frei = ids.filter((/** @type {string} */ id) => !belegt.has(id));
      if (frei.length) {
        const { error: dErr, count } = await supabase.from(eintrag.table).delete({ count: 'exact' }).in('id', frei);
        if (dErr) throw new Error(`${eintrag.table}: ${dErr.message}`);
        summe += count ?? frei.length;
      }
      if (kandidaten.length < BATCH) break;
    }
    return summe;
  }

  let q = supabase.from(eintrag.table).delete({ count: 'exact' }).lt(feld, grenze);
  if (Array.isArray(f.status) && f.status.length) q = q.in('status', f.status);
  const { error, count } = await q;
  if (error) throw new Error(`${eintrag.table}: ${error.message}`);
  return count ?? 0;
}

/**
 * Ein Lauf über alle Fristen. Ein Fehler in einer Tabelle stoppt die anderen nicht.
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tabellen?: FristTabellenEintrag[], jetzt?: number | string | Date }} [opts]
 * @returns {Promise<Array<{table:string, geloescht?:number, fehler?:string}>>}
 */
export async function fristenSchritt(supabase, { tabellen = TABELLEN, jetzt = Date.now() } = {}) {
  const ergebnis = [];
  for (const e of fristEintraege(tabellen)) {
    try {
      ergebnis.push({ table: e.table, geloescht: await loescheEintrag(supabase, e, fristGrenzeIso(e.loeschfrist, jetzt)) });
    } catch (err) {
      ergebnis.push({ table: e.table, fehler: /** @type {Error} */ (err)?.message || String(err) });
    }
  }
  return ergebnis;
}

/**
 * A4/A5 (0163): Leert abgelaufene HMAC-Prüfwerte (`inhalt_hmac`, `empfaenger_hmac`) in
 * `mail_versandprotokoll` für abgeschlossene Zeilen, sobald `pruefwert_bis < jetzt`.
 * Vor Anwendung von 0163 sauber ohne Fehler übersprungen.
 *
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ jetzt?: number | string | Date }} [opts]
 * @returns {Promise<{ table: string, geleert: number, uebersprungen?: boolean, fehler?: string }>}
 */
export async function bereinigeMailPruefwerte(supabase, { jetzt = Date.now() } = {}) {
  const t = supabase.from('mail_versandprotokoll');
  if (!t || typeof t.update !== 'function') {
    return { table: 'mail_versandprotokoll.pruefwerte', geleert: 0, uebersprungen: true };
  }
  try {
    const stichtag = new Date(jetzt).toISOString();
    let q = t.update({ inhalt_hmac: null, empfaenger_hmac: null }, { count: 'exact' });
    if (typeof q.neq === 'function') q = q.neq('status', 'in_arbeit');
    if (typeof q.or === 'function') q = q.or('inhalt_hmac.not.is.null,empfaenger_hmac.not.is.null');
    q = q.lt('pruefwert_bis', stichtag);
    const { error, count } = await q;
    if (error) {
      if (error.code === '42P01' || error.code === 'PGRST205' || /mail_versandprotokoll/i.test(String(error.message || ''))) {
        return { table: 'mail_versandprotokoll.pruefwerte', geleert: 0, uebersprungen: true };
      }
      return { table: 'mail_versandprotokoll.pruefwerte', geleert: 0, fehler: error.message || String(error) };
    }
    return { table: 'mail_versandprotokoll.pruefwerte', geleert: count ?? 0 };
  } catch (err) {
    return { table: 'mail_versandprotokoll.pruefwerte', geleert: 0, fehler: /** @type {Error} */ (err)?.message || String(err) };
  }
}

/**
 * Konsey 29.11.2026 §7: Leert `time_offs.gemeldet_von` spätestens nach 12 Monaten,
 * auch falls eine Meldung vom Inhaber noch nicht als geprüft markiert wurde.
 * Vor Anwendung der additiven Migration (Spalte fehlt) sauber ohne Fehler übersprungen.
 *
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ jetzt?: number | string | Date, monate?: number }} [opts]
 * @returns {Promise<{ table: string, geleert: number, uebersprungen?: boolean, fehler?: string }>}
 */
export async function bereinigeAusfallMelder(supabase, { jetzt = Date.now(), monate = 12 } = {}) {
  const t = supabase.from('time_offs');
  if (!t || typeof t.update !== 'function') {
    return { table: 'time_offs.gemeldet_von', geleert: 0, uebersprungen: true };
  }
  try {
    const grenze = grenzeIso(monate, jetzt);
    let q = t.update({ gemeldet_von: null }, { count: 'exact' });
    if (typeof q.not === 'function') q = q.not('gemeldet_von', 'is', null);
    q = q.lt('gemeldet_am', grenze);
    const { error, count } = await q;
    if (error) {
      if (error.code === '42703' || /gemeldet_(von|am)/i.test(String(error.message || ''))) {
        return { table: 'time_offs.gemeldet_von', geleert: 0, uebersprungen: true };
      }
      return { table: 'time_offs.gemeldet_von', geleert: 0, fehler: error.message || String(error) };
    }
    return { table: 'time_offs.gemeldet_von', geleert: count ?? 0 };
  } catch (err) {
    return { table: 'time_offs.gemeldet_von', geleert: 0, fehler: /** @type {Error} */ (err)?.message || String(err) };
  }
}

/**
 * Startet den täglichen Lauf (Muster: merkez-istemci/ip-abgleich.js). Einmal je Berliner Tag,
 * erster Versuch 45 s nach dem Start (holt nach, wenn die Box nachts aus war).
 * @param {object} [opts]
 * @param {{ from: (table: string) => any } | null} [opts.supabase]
 * @param {Record<string, string | undefined>} [opts.env]
 * @param {() => number | string | Date} [opts.jetzt]
 * @param {{ setTimeout: typeof setTimeout, setInterval: typeof setInterval, clearTimeout?: typeof clearTimeout, clearInterval?: typeof clearInterval }} [opts.timer]
 * @param {{ log: (...args: any[]) => void, warn?: (...args: any[]) => void }} [opts.log]
 * @param {string} [opts.tz]
 */
export function starteFristen({
  supabase,
  env = process.env,
  jetzt = Date.now,
  timer = { setTimeout, setInterval },
  log = console,
  tz = 'Europe/Berlin',
} = {}) {
  if (!supabase) return null;
  if (env.NODE_APP_INSTANCE !== undefined && env.NODE_APP_INSTANCE !== null && String(env.NODE_APP_INSTANCE) !== '0') return null;

  /** @type {string | null} */
  let erledigtFuer = null;
  let laeuft = false;
  const tick = async () => {
    if (laeuft) return;
    const heute = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(jetzt()));
    if (erledigtFuer === heute) return;
    laeuft = true;
    try {
      const r = await fristenSchritt(supabase, { jetzt: jetzt() });
      const melderRes = await bereinigeAusfallMelder(supabase, { jetzt: jetzt() });
      const mailRes = await bereinigeMailPruefwerte(supabase, { jetzt: jetzt() });
      const fehler = r.filter((x) => x.fehler);
      if (melderRes.fehler) fehler.push(melderRes);
      if (mailRes.fehler) fehler.push(mailRes);
      for (const x of r) log.log(`[fristen] ${x.table}: ${x.fehler ? 'FEHLER ' + x.fehler : `${x.geloescht} gelöscht`}`);
      for (const s of [melderRes, mailRes]) {
        if (!s.uebersprungen) {
          log.log(`[fristen] ${s.table}: ${s.fehler ? 'FEHLER ' + s.fehler : `${s.geleert} geleert`}`);
        }
      }
      if (!fehler.length) erledigtFuer = heute; // bei Fehler: nächste Minute erneut
    } catch (err) {
      try { (log.warn || log.log)(`[fristen] Unerwarteter Fehler: ${/** @type {Error} */ (err)?.message || err}`); } catch {}
    } finally {
      laeuft = false;
    }
  };

  const t1 = timer.setTimeout(tick, 45_000);
  const t2 = timer.setInterval(tick, 60_000);
  for (const t of [t1, t2]) if (t && typeof t.unref === 'function') { try { t.unref(); } catch {} }
  return { tick, stop() { (timer.clearTimeout || clearTimeout)(t1); (timer.clearInterval || clearInterval)(t2); } };
}

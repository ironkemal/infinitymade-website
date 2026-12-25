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
import { alleNachId } from './loeschen.js';
import { istPraxisPfad } from '../lib/storage-pfad.js';

const BATCH = 100; // IDs je URL

/**
 * @typedef {object} LoeschfristConfig
 * @property {number} [monate]
 * @property {number} [tage]
 * @property {string} [feld]
 * @property {string[]} [status]
 * @property {{ table: string, spalte: string }} [nurOhneVerweis]
 * @property {{ bucket: string, spalte: string, ordner: string }} [datei] Datei je Zeile: `<owner_id>/<ordner>/<id>.<endung>`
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
 * Abgelaufene Zeilen MIT Datei: erst die Datei, dann die Zeile. Scheitert die Datei, bleibt die Zeile stehen und
 * der nächste Lauf versucht es erneut (eine schon gelöschte Datei ist für Storage kein Fehler).
 * Gelöscht wird nur die eigene Datei der Zeile; zeigt der Pfad woandershin, bleibt die Zeile und der Lauf meldet es.
 * Fehler hält die übrigen Pakete nicht auf, er wird am Ende geworfen.
 * @param {{ from: (table: string) => any, storage?: any }} supabase
 * @param {string} table
 * @param {{ bucket: string, spalte: string, ordner: string }} datei
 * @param {(q: any) => any} abgelaufen setzt Stichtag und Status
 * @returns {Promise<number>}
 */
async function loescheMitDatei(supabase, table, { bucket, spalte, ordner }, abgelaufen) {
  let summe = 0;
  let fremd = 0;
  /** @type {string | null} */
  let ersterFehler = null;
  let nachId = null;
  while (true) {
    let q = abgelaufen(supabase.from(table).select(`id, owner_id, ${spalte}`)).not(spalte, 'is', null);
    if (nachId !== null) q = q.gt('id', nachId);
    const { data, error } = await q.order('id').limit(100);
    if (error) throw new Error(`${table}: ${error.message}`);
    if (!data?.length) break;
    nachId = data[data.length - 1].id;

    const eigene = data.filter((/** @type {Record<string, any>} */ z) => istPraxisPfad(z[spalte], z.owner_id, ordner)
      && z[spalte].startsWith(`${z.owner_id}/${ordner}/${z.id}.`));
    fremd += data.length - eigene.length;
    if (!eigene.length) continue;

    const { error: sErr } = await supabase.storage.from(bucket).remove(eigene.map((/** @type {Record<string, any>} */ z) => z[spalte]));
    if (sErr) {
      ersterFehler ??= `Datei nicht gelöscht: ${sErr.message}`;
      continue;
    }
    const { error: dErr, count } = await abgelaufen(supabase.from(table).delete({ count: 'exact' }))
      .in('id', eigene.map((/** @type {Record<string, any>} */ z) => z.id));
    if (dErr) throw new Error(`${table}: ${dErr.message}`);
    summe += count ?? eigene.length;
  }
  if (ersterFehler) throw new Error(`${table}: ${ersterFehler}`);
  if (fremd) throw new Error(`${table}: ${fremd} Zeile(n) mit unerwartetem Dateipfad nicht gelöscht`);
  return summe;
}

/**
 * @param {{ from: (table: string) => any, storage?: any }} supabase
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
    const { table: refTab, spalte } = f.nurOhneVerweis;
    const lies = (/** @type {string} */ tab, /** @type {() => any} */ baue) => alleNachId(baue)
      .catch((e) => { throw new Error(`${tab}: ${e.message}`); });
    const kandidaten = await lies(eintrag.table, () => supabase.from(eintrag.table).select('id').lt(feld, grenze));
    for (let i = 0; i < kandidaten.length; i += BATCH) {
      const ids = kandidaten.slice(i, i + BATCH).map((/** @type {{ id: string }} */ k) => k.id);
      const refs = await lies(refTab, () => supabase.from(refTab).select(`id, ${spalte}`).in(spalte, ids));
      const belegt = new Set(refs.map((/** @type {Record<string, string>} */ r) => r[spalte]));
      const frei = ids.filter((/** @type {string} */ id) => !belegt.has(id));
      if (frei.length) {
        const { error: dErr, count } = await supabase.from(eintrag.table).delete({ count: 'exact' }).in('id', frei);
        if (dErr) throw new Error(`${eintrag.table}: ${dErr.message}`);
        summe += count ?? frei.length;
      }
    }
    return summe;
  }

  const abgelaufen = (/** @type {any} */ q) => {
    const mitFrist = q.lt(feld, grenze);
    return Array.isArray(f.status) && f.status.length ? mitFrist.in('status', f.status) : mitFrist;
  };
  let q = abgelaufen(supabase.from(eintrag.table).delete({ count: 'exact' }));
  // Zeilen mit Datei nie hier löschen, sonst bliebe die Datei ohne Zeile liegen.
  if (f.datei) q = q.is(f.datei.spalte, null);
  const { error, count } = await q;
  if (error) throw new Error(`${eintrag.table}: ${error.message}`);
  return (count ?? 0) + (f.datei ? await loescheMitDatei(supabase, eintrag.table, f.datei, abgelaufen) : 0);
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
 * @param {(tabellen: string[]) => void} [opts.melde] einmal je Fehlerstrecke, beim dritten fehlerhaften Lauf in Folge (gut zwei Stunden)
 */
export function starteFristen({
  supabase,
  env = process.env,
  jetzt = Date.now,
  timer = { setTimeout, setInterval },
  log = console,
  tz = 'Europe/Berlin',
  melde,
} = {}) {
  if (!supabase) return null;
  if (env.NODE_APP_INSTANCE !== undefined && env.NODE_APP_INSTANCE !== null && String(env.NODE_APP_INSTANCE) !== '0') return null;

  /** @type {string | null} */
  let erledigtFuer = null;
  let laeuft = false;
  let wartenBis = 0;
  let fehlerFolge = 0;
  const tick = async () => {
    if (laeuft || Number(new Date(jetzt())) < wartenBis) return;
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
      if (!fehler.length) {
        erledigtFuer = heute;
        fehlerFolge = 0;
      } else {
        wartenBis = Number(new Date(jetzt())) + 3_600_000; // bei Fehler: in einer Stunde erneut
        fehlerFolge += 1;
        if (fehlerFolge === 3) melde?.(fehler.map((x) => x.table));
      }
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

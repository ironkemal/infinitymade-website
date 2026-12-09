/**
 * lizenz-zaehler.js — Uhr-Stand und Zähler für Vertretung/Azubi (O-33 Punkt 4, Migration 0176). Nur Box.
 *
 * Warum: Die DB-Trigger sehen nur die Box-Uhr. Hier kommt der Hochwasserstand aus zeit.json nach
 * box_lizenz_status.uhr_stand. Die Zähler stehen zusätzlich in zaehler.json neben der Lizenzdatei; es gilt
 * der strengere Wert, damit ein zurückgespielter DB-Dump nichts zurücksetzt.
 *
 * Erste Verwendung: merkez-istemci/lizenz.js (stündlicher Lauf) und routes/lizenz.js (nach Freischaltung).
 */
import fs from 'fs';
import path from 'path';

const zaehlerPfad = (/** @type {string} */ pfad) => path.join(path.dirname(pfad), 'zaehler.json');

/** @param {string} pfad Lizenzdatei */
export function leseZaehler(pfad) {
  try {
    const z = JSON.parse(fs.readFileSync(zaehlerPfad(pfad), 'utf8'));
    return { vertretung: z.vertretung ?? null, azubi: z.azubi ?? {} };
  } catch { return { vertretung: null, azubi: {} }; }
}

function schreibeZaehler(/** @type {string} */ pfad, /** @type {object} */ inhalt) {
  const ziel = zaehlerPfad(pfad);
  fs.mkdirSync(path.dirname(ziel), { recursive: true, mode: 0o700 });
  const tmp = `${ziel}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ v: 1, ...inhalt }), { mode: 0o600 });
  fs.renameSync(tmp, ziel);
}

const ms = (/** @type {any} */ t) => (t ? Date.parse(t) : NaN);

/**
 * Strengerer Vertretungsstand: späteres Jahr, darin die höhere Anzahl; das spätere Ende.
 * @param {{ jahr?: number|null, anzahl?: number|null, bis?: string|null }|null} a
 * @param {{ jahr?: number|null, anzahl?: number|null, bis?: string|null }|null} b
 */
export function strengereVertretung(a, b) {
  const x = a ?? {}; const y = b ?? {};
  const [xj, yj] = [x.jahr ?? 0, y.jahr ?? 0];
  const zaehl = xj === yj ? { jahr: xj, anzahl: Math.max(x.anzahl ?? 0, y.anzahl ?? 0) }
    : xj > yj ? { jahr: xj, anzahl: x.anzahl ?? 0 } : { jahr: yj, anzahl: y.anzahl ?? 0 };
  const bis = (ms(x.bis) || 0) >= (ms(y.bis) || 0) ? x.bis ?? null : y.bis ?? null;
  return { jahr: zaehl.jahr || null, anzahl: zaehl.anzahl, bis };
}

/**
 * @param {object} o
 * @param {any} o.supabase
 * @param {string} o.pfad                          Lizenzdatei
 * @param {number} o.uhrSek                        Hochwasserstand in Sekunden
 * @param {(m: string) => void} [o.warn]
 */
export async function zaehlerAbgleichen({ supabase, pfad, uhrSek, warn = () => {} }) {
  const { data: zeile, error } = await supabase.from('box_lizenz_status')
    .select('vertretung_jahr, vertretung_anzahl, vertretung_bis').eq('id', true).maybeSingle();
  if (error || !zeile) return;
  const datei = leseZaehler(pfad);
  const v = strengereVertretung({ jahr: zeile.vertretung_jahr, anzahl: zeile.vertretung_anzahl, bis: zeile.vertretung_bis }, datei.vertretung);
  const { error: e1 } = await supabase.from('box_lizenz_status').update({
    uhr_stand: new Date(uhrSek * 1000).toISOString(),
    vertretung_jahr: v.jahr, vertretung_anzahl: v.anzahl, vertretung_bis: v.bis,
  }).eq('id', true);
  if (e1) warn('Uhr-Stand nicht schreibbar: ' + (e1.message || e1.code));

  const { data: konten, error: e2 } = await supabase.from('profiles').select('id, azubi_bis').not('azubi_bis', 'is', null);
  if (e2 || !Array.isArray(konten)) return;
  /** @type {Record<string, string>} */
  const azubi = { ...datei.azubi };
  const inDb = new Map(konten.map((k) => [k.id, k.azubi_bis]));
  for (const [id, bis] of inDb) if (!azubi[id] || ms(bis) < ms(azubi[id])) azubi[id] = bis;
  for (const [id, bis] of Object.entries(azubi)) {
    const db = inDb.get(id);
    if (db && ms(db) <= ms(bis)) continue;
    const { error: e3 } = await supabase.from('profiles').update({ azubi_bis: bis }).eq('id', id);
    if (e3) warn('Azubi-Frist nicht wiederhergestellt: ' + (e3.message || e3.code));
  }
  try { schreibeZaehler(pfad, { vertretung: v, azubi }); } catch (e) { warn('zaehler.json nicht schreibbar: ' + /** @type {Error} */ (e)?.message); }
}

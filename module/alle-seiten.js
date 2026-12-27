// Liest alle Zeilen einer PostgREST-Abfrage seitenweise. PostgREST endet still nach max_rows
// (1000 Zeilen); ohne Blättern fehlen Zeilen, ohne dass ein Fehler kommt.
// Frontend-Gegenstück zu api-backend/lib/praxis-nutzung.js `alleSeiten`.

const SEITE = 1000;
const MAX_SEITEN = 100;

/**
 * Blättert bis zur leeren Seite. Nie eine Teilmenge: beim ersten Lesefehler `{ data: [], error }`.
 * Die Abfrage braucht eine eindeutige Sortierung (z. B. zuletzt nach `id`), sonst verschieben sich Seiten.
 * @param {(von: number, bis: number) => any} baue  liefert eine Abfrage mit `.range(von, bis)`
 * @returns {Promise<{ data: any[], error: any }>}
 */
export async function ladeAlleSeiten(baue) {
  /** @type {any[]} */
  const alle = [];
  for (let s = 0; s < MAX_SEITEN; s += 1) {
    const { data, error } = await baue(alle.length, alle.length + SEITE - 1);
    if (error) return { data: [], error };
    if (!data || data.length === 0) return { data: alle, error: null };
    alle.push(...data);
  }
  return { data: [], error: new Error('Zu viele Zeilen für eine Liste.') };
}

/** So viele IDs passen sicher in eine Abfrage-URL. */
const BLOCK = 100;

/**
 * Liest zu vielen IDs alle Zeilen, in Blöcken und seitenweise. Nie eine Teilmenge, wie `ladeAlleSeiten`.
 * @param {string[]} ids
 * @param {(teil: string[], von: number, bis: number) => any} baue
 * @returns {Promise<{ data: any[], error: any }>}
 */
export async function ladeInBloecken(ids, baue) {
  /** @type {Promise<{ data: any[], error: any }>[]} */
  const bloecke = [];
  for (let i = 0; i < ids.length; i += BLOCK) {
    const teil = ids.slice(i, i + BLOCK);
    bloecke.push(ladeAlleSeiten((von, bis) => baue(teil, von, bis)));
  }
  const teile = await Promise.all(bloecke);
  const error = teile.find((t) => t.error)?.error || null;
  return { data: error ? [] : teile.flatMap((t) => t.data), error };
}

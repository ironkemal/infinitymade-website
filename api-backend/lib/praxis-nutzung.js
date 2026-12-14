/**
 * praxis-nutzung.js — EINE Zählregel für Mitarbeiter, Behandler:innen und Standorte einer Praxis (Phase A8, 09.12.2026).
 *
 * Warum: Betreiber-Cockpit und Kundenansicht zählten verschieden (Cockpit ohne Inhaber:in, `ist_behandler` NULL zählte
 * mit) und `.limit(20000)` wird von PostgREST still auf 1000 Zeilen gekappt. Maßgeblich ist die Datenbank:
 *   - Behandler:in   = Profil mit `id = owner` ODER `owner_id = owner`, `ist_behandler = true`, `is_active IS NOT FALSE`
 *                      (Trigger `profiles_behandler_grenze`, Migration 0147),
 *   - Mitarbeiter:in = `role = 'employee'`, `owner_id = owner`, `is_active IS NOT FALSE` (`mitarbeiter_zuordnen`, 0147/0164),
 *   - Standort       = `businesses.owner_id = owner`, archivierte nicht mitgezählt, wenn die Spalte existiert (0153).
 *
 * Erste Verwendung: api-backend/routes/entitlements.js (Kundenansicht) und api-backend/routes/cockpit-praxen.js
 * (Liste, Detail, Downgrade-Vorschau).
 */

const SEITE = 1000;
const MAX_SEITEN = 100;

/** @param {{ ist_behandler?: boolean|null, is_active?: boolean|null } | null | undefined} z */
export const zaehltAlsBehandler = (z) => z?.ist_behandler === true && z?.is_active !== false;

/** @param {{ role?: string|null, is_active?: boolean|null } | null | undefined} z */
export const zaehltAlsMitarbeiter = (z) => z?.role === 'employee' && z?.is_active !== false;

/**
 * Zählende Behandler:innen einer Praxis nach der EINEN DB-Regel behandler_zahl() (0176: Azubis in der Frist
 * zählen nicht). Fehlt die Funktion oder kann der Client keine RPC, gilt die Zählung wie bisher.
 * @param {any} supabase
 * @param {string} ownerId
 * @returns {Promise<{ count: number|null, error: any }>}
 */
export async function behandlerZahl(supabase, ownerId) {
  if (typeof supabase.rpc === 'function') {
    const r = await supabase.rpc('behandler_zahl', { p_owner: ownerId });
    if (!r?.error && Number.isInteger(r?.data)) return { count: r.data, error: null };
  }
  const { count, error } = await supabase.from('profiles').select('id', { count: 'exact', head: true })
    .not('is_active', 'is', false).or(`id.eq.${ownerId},owner_id.eq.${ownerId}`).eq('ist_behandler', true);
  return { count, error };
}

/**
 * Zählt für eine Praxis per `count: 'exact', head: true` (keine Zeilen, keine Kappung).
 * @param {any} supabase  serverseitiger Client
 * @param {string} ownerId
 * @param {{ archivFilter?: boolean }} [o]  archivierte Standorte ausnehmen (SaaS mit 0153); fehlt die Spalte → alle
 * @returns {Promise<{ mitarbeiter: number, behandler: number, standorte: number }>}
 */
export async function zaehleNutzung(supabase, ownerId, { archivFilter = true } = {}) {
  const aktiv = () => supabase.from('profiles').select('id', { count: 'exact', head: true }).not('is_active', 'is', false);
  const standorte = () => supabase.from('businesses').select('id', { count: 'exact', head: true }).eq('owner_id', ownerId);
  const [mit, beh, std0] = await Promise.all([
    aktiv().eq('owner_id', ownerId).eq('role', 'employee'),
    behandlerZahl(supabase, ownerId),
    archivFilter ? standorte().is('archiviert_am', null) : standorte(),
  ]);
  const std = std0?.error?.code === '42703' ? await standorte() : std0;
  const fehler = mit.error || beh.error || std.error;
  if (fehler) throw fehler;
  return { mitarbeiter: mit.count ?? 0, behandler: beh.count ?? 0, standorte: std.count ?? 0 };
}

/**
 * Liest alle Zeilen einer Abfrage seitenweise bis zur leeren Seite (PostgREST kappt still).
 * @param {(von: number, bis: number) => any} baue  liefert eine Abfrage mit `.range(von, bis)`
 * @returns {Promise<any[]>}
 */
export async function alleSeiten(baue) {
  /** @type {any[]} */
  const zeilen = [];
  for (let s = 0; s < MAX_SEITEN; s += 1) {
    const { data, error } = await baue(zeilen.length, zeilen.length + SEITE - 1);
    if (error) throw error;
    if (!data || data.length === 0) return zeilen;
    zeilen.push(...data);
  }
  throw new Error('NUTZUNG_ZU_GROSS');
}

const BLOCK = 100;
/** So viele Blöcke einer Tabelle laufen gleichzeitig: genug gegen die Wartezeit, wenig genug für die Datenbank. */
const PARALLEL = 4;

/**
 * Liest zu vielen IDs alle Zeilen, in Blöcken (URL-Länge) und seitenweise. Reihenfolge wie `ids`.
 * Wirft beim ersten Lesefehler: nie eine Teilmenge.
 * @param {string[]} ids @param {(teil: string[], von: number, bis: number) => any} baue
 * @returns {Promise<any[]>}
 */
export async function inBloecken(ids, baue) {
  /** @type {string[][]} */
  const bloecke = [];
  for (let i = 0; i < ids.length; i += BLOCK) bloecke.push(ids.slice(i, i + BLOCK));
  /** @type {any[][]} */
  const teile = new Array(bloecke.length);
  let naechster = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, bloecke.length) }, async () => {
    while (naechster < bloecke.length) {
      const i = naechster++;
      teile[i] = await alleSeiten((von, bis) => baue(bloecke[i], von, bis));
    }
  }));
  return teile.flat();
}

/**
 * Reine Auswertung für viele Praxen auf einmal (Betreiber-Liste). Gleiche Regel wie zaehleNutzung.
 * @param {Array<{ id: string, ist_behandler?: boolean|null, is_active?: boolean|null }>} inhaber
 * @param {Array<{ owner_id: string, role?: string, ist_behandler?: boolean|null, is_active?: boolean|null }>} mitarbeiter
 * @param {Array<{ owner_id: string }>} standorte  bereits ohne archivierte
 * @returns {Map<string, { mitarbeiter: number, behandler: number, standorte: number }>}
 */
export function werteNutzungAus(inhaber, mitarbeiter, standorte) {
  const map = new Map();
  for (const o of inhaber) map.set(o.id, { mitarbeiter: 0, behandler: zaehltAlsBehandler(o) ? 1 : 0, standorte: 0 });
  for (const z of mitarbeiter) {
    const n = map.get(z.owner_id);
    if (!n || !zaehltAlsMitarbeiter({ role: z.role ?? 'employee', is_active: z.is_active })) continue;
    n.mitarbeiter += 1;
    if (zaehltAlsBehandler(z)) n.behandler += 1;
  }
  for (const b of standorte) {
    const n = map.get(b.owner_id);
    if (n) n.standorte += 1;
  }
  return map;
}

/**
 * Was läge nach einem Planwechsel über der Grenze? Rein. Nichts wird gesperrt oder gelöscht (Konsey 05.12.:
 * bei Überschreitung nur keine Neuanlage; Lesen, Export, Bestand bleiben).
 * @param {{ max_mitarbeiter: number|null, mehrere_standorte: boolean }} ziel  entitlementsFuer(...) des Zielplans
 * @param {{ mitarbeiter: number, behandler: number, standorte: number }} nutzung
 */
export function planUeberschreitung(ziel, nutzung) {
  /** @type {Array<{ art: 'mitarbeiter'|'standorte', genutzt: number, grenze: number, folge: string }>} */
  const punkte = [];
  if (ziel.max_mitarbeiter != null && nutzung.mitarbeiter > ziel.max_mitarbeiter) {
    punkte.push({ art: 'mitarbeiter', genutzt: nutzung.mitarbeiter, grenze: ziel.max_mitarbeiter,
      folge: 'Bestehende Zugänge bleiben; neue Mitarbeiter:innen können erst unter der Grenze angelegt werden.' });
  }
  if (!ziel.mehrere_standorte && nutzung.standorte > 1) {
    punkte.push({ art: 'standorte', genutzt: nutzung.standorte, grenze: 1,
      folge: 'Zusätzliche Standorte bleiben mit allen Daten erhalten; keine Neuanlage. Zum Abbau archivieren, nie löschen.' });
  }
  return { ueberschreitung: punkte.length > 0, punkte };
}

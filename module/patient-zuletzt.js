// @ts-check
/**
 * patient-zuletzt.js — zuletzt geöffnete Patienten dieses Geräts (nur UUIDs, keine PHI).
 *
 * Warum (26.12.2026, BuchnerFlow-Abgleich Phase 1): In der Patientenliste fehlte ein schneller
 * Rücksprung zu den zuletzt geöffneten Akten. Gespeichert werden ausschließlich max. 5 UUIDs
 * getrennt nach `ownerId` in `localStorage` — keine Namen, Geburtsdaten oder Telefonnummern.
 * Beim Abmelden (`SIGNED_OUT`) wird der Schlüssel entfernt.
 * Erste Verwendung: `module/patientenkarte.js` (Merken), `module/patientenliste.js` (Anzeige).
 */

export const MAX_ZULETZT = 5;

const PRAEFIX = 'praxura_pat_zuletzt_';

/** @typedef {{ getItem(k: string): string | null, setItem(k: string, v: string): void, removeItem(k: string): void }} Speicher */

/** @returns {Speicher | null} */
function defaultSpeicher() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/**
 * Speicher-Schlüssel je Mandant (`ownerId`). Leerer String, wenn kein Mandant feststeht.
 * @param {string | null | undefined} ownerId
 * @returns {string}
 */
export function speicherSchluessel(ownerId) {
  const id = String(ownerId ?? '').trim();
  return id ? `${PRAEFIX}${id}` : '';
}

/**
 * Liest die gemerkten Patienten-IDs (neueste zuerst, dedupliziert, max. `MAX_ZULETZT`).
 * @param {string | null | undefined} ownerId
 * @param {Speicher | null} [speicher]
 * @returns {string[]}
 */
export function ladeZuletztPatienten(ownerId, speicher = defaultSpeicher()) {
  const key = speicherSchluessel(ownerId);
  if (!key || !speicher) return [];
  try {
    const raw = speicher.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    /** @type {string[]} */
    const out = [];
    for (const item of parsed) {
      if (typeof item !== 'string') continue;
      const id = item.trim();
      if (!id || out.includes(id)) continue;
      out.push(id);
      if (out.length >= MAX_ZULETZT) break;
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Setzt `leadId` an erste Stelle, dedupliziert, kürzt auf `MAX_ZULETZT` und speichert die Liste.
 * @param {string | null | undefined} ownerId
 * @param {string | null | undefined} leadId
 * @param {Speicher | null} [speicher]
 * @returns {string[]}
 */
export function merkeZuletztPatient(ownerId, leadId, speicher = defaultSpeicher()) {
  const key = speicherSchluessel(ownerId);
  const id = String(leadId ?? '').trim();
  if (!key || !id || !speicher) return [];
  const aktuell = ladeZuletztPatienten(ownerId, speicher);
  const neu = [id, ...aktuell.filter((x) => x !== id)].slice(0, MAX_ZULETZT);
  try {
    speicher.setItem(key, JSON.stringify(neu));
  } catch { /* privater Modus oder voller Speicher: ohne Merken weiterarbeiten */ }
  return neu;
}

/**
 * Entfernt die gemerkten Patienten-IDs für `ownerId`.
 * @param {string | null | undefined} ownerId
 * @param {Speicher | null} [speicher]
 */
export function loescheZuletztPatienten(ownerId, speicher = defaultSpeicher()) {
  const key = speicherSchluessel(ownerId);
  if (!key || !speicher) return;
  try { speicher.removeItem(key); } catch { /* ignorieren */ }
}

/**
 * Löst gemerkte IDs in Reihenfolge gegen die geladenen Zeilen auf.
 * Gelöschte oder mandantenfremde IDs fallen still weg.
 * @template {{ id: string }} T
 * @param {string[]} ids
 * @param {T[]} zeilen
 * @returns {T[]}
 */
export function loeseZuletztAuf(ids, zeilen) {
  if (!Array.isArray(ids) || !ids.length || !Array.isArray(zeilen) || !zeilen.length) return [];
  /** @type {Map<string, T>} */
  const nachId = new Map();
  for (const z of zeilen) {
    if (z && typeof z.id === 'string') nachId.set(z.id, z);
  }
  /** @type {T[]} */
  const out = [];
  for (const id of ids) {
    const treffer = nachId.get(id);
    if (treffer) out.push(treffer);
  }
  return out;
}

/** @type {WeakMap<object, Set<string>>} */
const abmeldeBindungen = new WeakMap();

/**
 * Bindet idempotent pro `(supabase, ownerId)` das Löschen bei `SIGNED_OUT`.
 * @param {any} supabase
 * @param {string | null | undefined} ownerId
 * @param {Speicher | null} [speicher]
 */
export function bindeAbmeldeLoeschung(supabase, ownerId, speicher = defaultSpeicher()) {
  const key = speicherSchluessel(ownerId);
  if (!key || !supabase || typeof supabase !== 'object') return;
  const onAuth = supabase.auth?.onAuthStateChange;
  if (typeof onAuth !== 'function') return;
  let gebunden = abmeldeBindungen.get(supabase);
  if (!gebunden) {
    gebunden = new Set();
    abmeldeBindungen.set(supabase, gebunden);
  }
  if (gebunden.has(key)) return;
  gebunden.add(key);
  try {
    onAuth.call(supabase.auth, (/** @type {string} */ event) => {
      if (event === 'SIGNED_OUT') loescheZuletztPatienten(ownerId, speicher);
    });
  } catch { /* ohne Listener kein Abbruch */ }
}

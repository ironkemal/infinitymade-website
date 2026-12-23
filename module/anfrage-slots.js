/**
 * anfrage-slots.js — geprüfte freie Termine für den KI-Entwurf einer Terminanfrage.
 *
 * Das Modell darf keine Zeiten erfinden. Darum lädt der Client die tatsächlich freien Zeiten
 * (POST /booking/get-slots, derselbe Endpunkt wie die Bestätigungsmaske) für die Wunschtage der
 * Anfrage und gibt sie als `slots: [{ label }]` an /api/ai/b2c-draft. Fehler/Timeout → leere Liste:
 * der Entwurf nennt dann keine Zeiten, sondern bittet um Rückmeldung. Blockiert nie.
 */
'use strict';

import { wunschTageAus, tageszeitAus } from './serien-vorschlag.js?v=20261220p2';

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const TAGE_MAX = 3;
const SLOTS_JE_TAG = 3;
const KANDIDATEN_MAX = 6;
const SUCH_TAGE = 14;
const TIMEOUT_MS = 3500;

/** @param {string} iso YYYY-MM-DD @param {number} n */
const plusTage = (iso, n) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** @param {string} iso */
const wochentagNr = (iso) => new Date(`${iso}T12:00:00Z`).getUTCDay();

/** Heutiges Datum in Berlin (YYYY-MM-DD), unabhängig von der Browser-Zeitzone. */
export function heuteBerlin(jetzt = new Date()) {
  return jetzt.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}

/** „Dienstag, 08.12., 09:30 Uhr“ — exakt das Format, das ki-schema.js (RE_SLOT_LABEL) erlaubt. */
export function formatTerminLabel(iso, zeit) {
  const [, monat, tag] = String(iso).split('-');
  return `${WOCHENTAGE[wochentagNr(iso)]}, ${tag}.${monat}., ${String(zeit).slice(0, 5)} Uhr`;
}

/** @param {string} zeit HH:MM @param {{ fenster: [number, number][] } | null} tageszeit Fenster aus serien-vorschlag.tageszeitAus */
export function passtZurTageszeit(zeit, tageszeit) {
  if (!tageszeit?.fenster?.length) return true;
  const h = Number(zeit.slice(0, 2)) + Number(zeit.slice(3, 5)) / 60;
  return tageszeit.fenster.some(([von, bis]) => h >= von && h < bis);
}

/**
 * Kandidatentage ab `start`: nur die genannten Wochentage (leer = alle), höchstens bis `bis`,
 * höchstens 14 Tage voraus, höchstens 6 Tage.
 * @param {{ start: string, wochentage?: number[], bis?: string | null }} o
 * @returns {string[]}
 */
export function tageAb({ start, wochentage = [], bis = null }) {
  const liste = [];
  for (let i = 0; i < SUCH_TAGE && liste.length < KANDIDATEN_MAX; i++) {
    const iso = plusTage(start, i);
    if (bis && iso > bis) break;
    if (!wochentage.length || wochentage.includes(wochentagNr(iso))) liste.push(iso);
  }
  return liste;
}

/** Morgen in Berlin (YYYY-MM-DD). */
export const morgenBerlin = (jetzt = new Date()) => plusTage(heuteBerlin(jetzt), 1);

/**
 * Welche Tage werden abgefragt: ab frühestens morgen bzw. dem Wunschdatum, nur Wunschwochentage
 * (falls angegeben), höchstens 14 Tage voraus, höchstens 6 Kandidaten.
 * @param {{ preferred_date?: string | null, notizen?: string | null }} req
 * @param {string} heute YYYY-MM-DD
 * @returns {string[]}
 */
export function kandidatenTage(req, heute) {
  const morgen = plusTage(heute, 1);
  const wunsch = String(req?.preferred_date || '').slice(0, 10);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(wunsch) && wunsch > morgen ? wunsch : morgen;
  return tageAb({ start, wochentage: wunschTageAus(req?.notizen) });
}

/** Bis zu `n` Zeiten gleichmäßig über den Tag verteilt (erste, mittlere, letzte). */
export function waehleZeiten(zeiten, n = SLOTS_JE_TAG) {
  if (zeiten.length <= n) return zeiten;
  const ergebnis = [];
  for (let i = 0; i < n; i++) ergebnis.push(zeiten[Math.round((i * (zeiten.length - 1)) / (n - 1))]);
  return [...new Set(ergebnis)];
}

/**
 * Geprüfte freie Zeiten für den KI-Entwurf — nur die Beschriftung, mehr braucht das Modell nicht.
 * @returns {Promise<Array<{ label: string }>>} leer bei Fehler, Timeout oder fehlendem Therapeuten
 */
export async function ladeSlotsFuerAnfrage(o) {
  return (await ladeFreieZeiten(o)).map(({ label }) => ({ label }));
}

/**
 * Lädt geprüfte freie Zeiten für eine Anfrage, mit Datum und Uhrzeit (Seite „Termin-Anfragen").
 * `passt` = die Zeit liegt in der gewünschten Tageszeit (ohne Angabe immer wahr).
 * `fehlerMelden`: wirft, wenn wegen eines Fehlers nichts gefunden wurde, statt eine leere Liste zu liefern.
 * `wunschZuerst`: ist die gewünschte Uhrzeit am gewünschten Tag frei, steht sie an erster Stelle.
 * `tage`, `passt`: Wunschtage und Wunschzeit, wenn sie nicht aus den Notizen der Anfrage kommen (Warteliste).
 * `token`: fragt die angemeldete Praxis-Route und beachtet damit Standort (`req.business_id`) und Standortplan.
 * @returns {Promise<Array<{ datum: string, zeit: string, label: string, passt: boolean }>>} leer bei Fehler, Timeout oder fehlendem Therapeuten
 */
export async function ladeFreieZeiten({ req, API, fetchImpl = globalThis.fetch, jetzt = new Date(), timeoutMs = TIMEOUT_MS, wunschZuerst = false, fehlerMelden = false, tage: tageWunsch = null, passt = null, token = null }) {
  const empId = req?.employee_id;
  if (!empId || !API || typeof fetchImpl !== 'function') return [];
  const dauer = Number(req?.services?.duration_minutes) || 30;
  const tageszeit = tageszeitAus(req?.notizen);
  const tage = tageWunsch || kandidatenTage(req, heuteBerlin(jetzt));
  const passend = passt || ((/** @type {string} */ z) => passtZurTageszeit(z, tageszeit));

  const wunschTag = String(req?.preferred_date || '').slice(0, 10);
  const wunschZeit = String(req?.preferred_time || '').slice(0, 5);

  const abbruch = new AbortController();
  const timer = setTimeout(() => abbruch.abort(), timeoutMs);
  try {
    const antworten = await Promise.all(tage.map(async (datum) => {
      try {
        const res = await fetchImpl(`${API}/booking/get-slots${token ? '-praxis' : ''}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ userId: empId, date: datum, duration: dauer, ...(token ? { businessId: req?.business_id || null } : { serviceId: req?.service_id || undefined }) }),
          signal: abbruch.signal,
        });
        if (!res?.ok) return { datum, zeiten: [], fehler: true };
        const json = await res.json().catch(() => ({}));
        const zeiten = (Array.isArray(json?.slots) ? json.slots : [])
          .map((s) => String(typeof s === 'string' ? s : s?.time || s?.start || '').slice(0, 5))
          .filter((z) => /^\d{2}:\d{2}$/.test(z));
        return { datum, zeiten };
      } catch {
        return { datum, zeiten: [], fehler: true };
      }
    }));
    const slots = [];
    for (const { datum, zeiten } of antworten) {
      if (slots.length >= TAGE_MAX * SLOTS_JE_TAG) break;
      const gut = zeiten.filter(passend);
      const auswahl = waehleZeiten(gut.length ? gut : zeiten);
      if (wunschZuerst && datum === wunschTag && zeiten.includes(wunschZeit)) {
        auswahl.splice(0, auswahl.length, ...[wunschZeit, ...auswahl.filter((z) => z !== wunschZeit)].slice(0, SLOTS_JE_TAG));
      }
      if (!auswahl.length) continue;
      if (new Set(slots.map((s) => s.datum)).size >= TAGE_MAX) break;
      for (const z of auswahl) slots.push({ datum, zeit: z, label: formatTerminLabel(datum, z), passt: passend(z) });
    }
    if (fehlerMelden && !slots.length && antworten.some((a) => a.fehler)) throw new Error('Freie Zeiten nicht geladen');
    return slots;
  } finally {
    clearTimeout(timer);
  }
}

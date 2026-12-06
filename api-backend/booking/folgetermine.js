/**
 * folgetermine.js — Prüfung der Folgetermine, die die Bestätigungsmaske mitschickt.
 * Reine Eingabeprüfung; ob ein Termin frei ist, entscheidet from-request.js.
 */
'use strict';

const MAX_FOLGETERMINE = 98; // Anfragebestätigung erlaubt höchstens 99 Termine (approve_booking_request_atomic)

/** @param {string} datum */
function istKalenderdatum(datum) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) return false;
  const d = new Date(datum + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === datum;
}

/**
 * @param {unknown} roh  req.body.folgetermine
 * @returns {{ liste?: { date: string, time: string }[], fehler?: string }}
 *   liste undefined = Feld fehlt (alte Clients: Frequenz-Automatik bleibt)
 */
export function folgeterminePruefen(roh) {
  if (roh === undefined || roh === null) return {};
  if (!Array.isArray(roh)) return { fehler: 'Folgetermine ungültig.' };
  if (roh.length > MAX_FOLGETERMINE) return { fehler: `Höchstens ${MAX_FOLGETERMINE} Folgetermine möglich.` };
  /** @type {Map<string, { date: string, time: string }>} */
  const eindeutig = new Map();
  for (const eintrag of roh) {
    const date = typeof eintrag?.date === 'string' ? eintrag.date : '';
    const time = typeof eintrag?.time === 'string' ? eintrag.time.slice(0, 5) : '';
    if (!istKalenderdatum(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { fehler: 'Folgetermin mit ungültigem Datum oder ungültiger Uhrzeit.' };
    eindeutig.set(date + 'T' + time, { date, time });
  }
  return { liste: [...eindeutig.values()].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) };
}

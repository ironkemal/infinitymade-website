/**
 * patient-dublette.js — Ist dieser Patient schon da?
 *
 * Eine Regel für den Patienten-Import (20.10.2026). Sie folgt der Regel aus
 * `POST /api/rezept/confirm` (server.js): gleicher Nachname, Vorname und
 * Geburtsdatum — dazu die Versichertennummer, wo beide eine haben.
 * Ein eindeutiger Index ginge nicht: live sind KVNR schon doppelt und
 * vielen Patienten fehlt das Geburtsdatum (db-ustasi, 20.10.2026).
 *
 * ⚠️ Schnellerfassung (dashboard.js), rezept/confirm und booking/create haben
 * je eine eigene Regel. Zusammenführen ist offen — fonksiyon-ustasi, Kemal
 * entscheidet. Diese Datei ist der Ort, an dem sie zusammenlaufen sollen.
 */

/** @param {any} s */
const klein = (s) => String(s ?? '').trim().toLocaleLowerCase('de-DE');

/**
 * Schlüssel aus Name + Geburtsdatum, oder null wenn etwas fehlt.
 * @param {{ last_name?: string|null, first_name?: string|null, geburtsdatum?: string|null, metadata?: Record<string, any>|null }|null|undefined} p
 * @returns {string|null}
 */
export function nameGeburtSchluessel(p) {
  const nach = klein(p?.last_name), vor = klein(p?.first_name), geb = p?.geburtsdatum || p?.metadata?.geburtsdatum;
  return nach && vor && geb ? `${nach}|${vor}|${geb}` : null;
}

/**
 * @param {{ versichertennummer?: string|null }|null|undefined} p
 * @returns {string|null}
 */
function kvnr(p) {
  const k = String(p?.versichertennummer ?? '').replace(/\s+/g, '').toUpperCase();
  return k || null;
}

/**
 * Sucht einen passenden Patienten.
 * @template {{ last_name?: string|null, first_name?: string|null, geburtsdatum?: string|null, versichertennummer?: string|null, metadata?: Record<string, any>|null }} T
 * @param {T|null|undefined} p neuer Patient (leads-Felder)
 * @param {T[]} bestehende vorhandene leads
 * @returns {T|null} der gefundene Patient
 */
export function findePatientDublette(p, bestehende) {
  const k = kvnr(p);
  const s = nameGeburtSchluessel(p);
  if (!k && !s) return null;
  const geb = p?.geburtsdatum || null;
  // Name + Geburtsdatum zuerst. Die KVNR allein reicht nicht: live sind
  // Nummern doppelt vergeben (Tippfehler, Familienversicherung) — canli-test
  // 21.10.2026 fand so eine Verordnung beim falschen Patienten.
  if (s) for (const b of bestehende || []) if (nameGeburtSchluessel(b) === s) return b;
  if (k) for (const b of bestehende || []) {
    const bGeb = b?.geburtsdatum || b?.metadata?.geburtsdatum || null;
    if (kvnr(b) === k && (!geb || !bGeb || geb === bGeb)) return b;
  }
  return null;
}

// Geburtsdatum kann bei älteren Akten noch in metadata liegen.
// P5: Geburtsdatum wird nicht mehr per .or(...) in die PostgREST-GET-URL geschrieben;
// stattdessen werden die Akten des Mandanten über bizScope geladen und lokal verglichen.
/** @param {{sb: any, bizScope: (query: any, scope: string) => PromiseLike<any>,
 * patient: {owner_id: string, geburtsdatum: string, first_name?: string, last_name?: string},
 * bestaetige: (dialog: object) => Promise<boolean>}} deps */
export async function bestaetigePatientNeuanlage({ sb, bizScope, patient, bestaetige }) {
  if (!nameGeburtSchluessel(patient)) return true;
  const erstelle = () => sb.from('leads')
    .select('first_name,last_name,geburtsdatum,altgeburt:metadata->>geburtsdatum')
    .eq('owner_id', patient.owner_id);
  const probe = erstelle();
  /** @type {any[]} */
  const alle = [];
  if (typeof probe?.range === 'function') {
    const SEITE = 1000;
    for (let von = 0; ; von += SEITE) {
      const q = (von === 0 ? probe : erstelle()).range(von, von + SEITE - 1);
      const { data, error } = await bizScope(q, 'patients');
      if (error) throw new Error('Dublettenprüfung fehlgeschlagen. Bitte erneut versuchen.');
      if (Array.isArray(data)) alle.push(...data);
      if (!data || data.length < SEITE) break;
    }
  } else {
    const { data, error } = await bizScope(probe, 'patients');
    if (error) throw new Error('Dublettenprüfung fehlgeschlagen. Bitte erneut versuchen.');
    if (Array.isArray(data)) alle.push(...data);
  }
  /** @type {Array<{ first_name?: string, last_name?: string, geburtsdatum?: string }>} */
  const kandidaten = alle.map((/** @type {{first_name?: string, last_name?: string, geburtsdatum?: string, altgeburt?: string}} */ p) => ({
    first_name: p.first_name,
    last_name: p.last_name,
    geburtsdatum: p.geburtsdatum || p.altgeburt,
  }));
  if (!findePatientDublette(patient, kandidaten)) return true;
  return bestaetige({ title: 'Mögliches Duplikat gefunden',
    message: 'Eine Akte mit gleichem Namen und Geburtsdatum ist vorhanden. Eine weitere Patientenakte anlegen?',
    confirmText: 'Weitere Akte anlegen', cancelText: 'Abbrechen', variant: 'warning' });
}

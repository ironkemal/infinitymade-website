/**
 * loeschen-geprueft.js — Löschen mit Rücklesen.
 *
 * Warum (07.12.2026): RLS lehnt ein DELETE ohne Recht nicht mit einem Fehler ab,
 * sondern trifft still 0 Zeilen. Viele Löschknöpfe im Dashboard prüften nur
 * `error` und meldeten dann „Gelöscht“, obwohl nichts gelöscht war (live geprüft
 * mit db-ustasi, nur lesend). Hier wird die gelöschte Zeile zurückgelesen:
 * ohne Zeile keine Erfolgsmeldung. Dasselbe Muster wie `loescheAbwesenheit`
 * (abwesenheit-team.js) und `loescheLeistung` (leistungen-feinschliff.js).
 *
 * Voraussetzung je Tabelle (vor jedem neuen Einsatz prüfen): Spalte `id`, die
 * SELECT-Policy lässt jede löschbare Zeile durch, und kein BEFORE-DELETE-Trigger
 * gibt still NULL zurück. Sonst meldet das Rücklesen fälschlich einen Fehler.
 *
 * Erste Verwendung: dashboard.js (Ärzte, Vorlagen, Fahrtenbuch u. a.).
 */

/** Meldung, wenn RLS still 0 Zeilen gelöscht hat. */
export const NICHT_GELOESCHT = 'Nicht gelöscht – keine Berechtigung oder bereits entfernt. Bitte Ansicht neu laden.';

/**
 * Fehler beim Löschen → Satz für die Meldung. Rein, damit prüfbar.
 * Live geprüft 07.12.2026 (db-ustasi): 23503 aus Fremdschlüsseln (z. B.
 * `leads.arzt_id`), `PHYSIO_…` vom Mandanten-Wächter, `STANDORT_ARCHIVIEREN`
 * (42501, Migration 0153), `STANDORT_HAT_DATEN` (42501, Migration 0164: Standort mit
 * Termin-/Patienten-/Rechnungsdaten, auch auf der Box), `PATIENT_HAT_DOKUMENTATION` und
 * `DOKUMENTATION_UNLOESCHBAR`/`_UNVERAENDERBAR` (42501, Migration 0165, § 630f BGB) und die GoBD-Festschreibung eingereichter
 * Verordnungen (über SET NULL beim Löschen eines Arztes oder einer Befreiung).
 * @param {{ code?: string, message?: string } | null | undefined} error
 * @param {{ verwendet?: string }} [texte]  eigener Satz für „noch verwendet“
 */
export function loeschFehlerText(error, texte = {}) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  if (msg === 'STANDORT_HAT_DATEN') return 'Dieser Standort hat Termine, Patienten-, Verordnungs- oder Rechnungsdaten und kann nicht gelöscht werden. Die Daten bleiben erhalten.';
  if (msg === 'PATIENT_HAT_DOKUMENTATION') return 'Zu diesem Patienten gibt es Behandlungsdokumentation oder Belege (z. B. Notizen, Fußbefund, Verordnung). Diese müssen aufbewahrt werden, deshalb kann der Patient nicht gelöscht werden.';
  if (msg === 'DOKUMENTATION_UNLOESCHBAR') return 'Behandlungsdokumentation muss aufbewahrt werden und kann nicht gelöscht werden (§ 630f BGB). Bitte stattdessen korrigieren — der Verlauf bleibt erhalten.';
  if (msg === 'DOKUMENTATION_UNVERAENDERBAR') return 'Behandlungsdokumentation kann nicht nachträglich verändert werden. Bitte die Korrektur als neue Fassung speichern.';
  if (msg === 'STANDORT_ARCHIVIEREN') return 'Dieser Standort wird bereits genutzt und kann nicht gelöscht werden.';
  if (msg.includes('festgeschrieben')) return 'Nicht möglich: Eine zugehörige Verordnung ist bereits eingereicht und festgeschrieben.';
  if (code === '23503' && !msg.startsWith('PHYSIO_')) return texte.verwendet || 'Eintrag wird noch verwendet und kann deshalb nicht gelöscht werden.';
  if (code === '40001' || code === 'PT409') return 'Eintrag wird gerade bearbeitet. Bitte gleich erneut versuchen.';
  if (code === '42501') return 'Löschen nicht erlaubt.';
  return 'Löschen fehlgeschlagen. Bitte erneut versuchen.';
}

/**
 * Führt eine fertige Lösch-Abfrage aus und liest die gelöschten Zeilen zurück.
 * @param {any} abfrage  z. B. `supabase.from('aerzte').delete().eq('id', id)` (noch nicht abgewartet)
 * @param {(meldung: string, art?: string) => void} showToast
 * @param {{ verwendet?: string }} [texte]
 * @returns {Promise<boolean>} true nur, wenn mindestens eine Zeile gelöscht wurde
 */
export async function loescheGeprueft(abfrage, showToast, texte = {}) {
  const { data, error } = await abfrage.select('id');
  if (error) {
    console.error('[löschen]', error);
    showToast(loeschFehlerText(error, texte), 'error');
    return false;
  }
  if (!data?.length) {
    showToast(NICHT_GELOESCHT, 'error');
    return false;
  }
  return true;
}

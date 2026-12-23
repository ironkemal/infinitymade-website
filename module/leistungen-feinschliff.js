/**
 * leistungen-feinschliff.js — Ladefehler und Löschen auf der Seite „Leistungen".
 *
 * Die Liste zeichnet seit 22.12.2026 module/leistungen-ansicht.js. Bewusst nicht in `leistungen-liste.js`:
 * jene hängt über `anfrage-anliegen.js` an der öffentlichen Buchungsseite.
 */
import { fehlerHtml } from './liste-werkzeug.js?v=20261206lw1';

/**
 * Ladefehler der Leistungen sichtbar machen (vorher: Konsole, Seite leer).
 * @param {() => unknown} neuLaden
 */
export function zeigeLeistungenLadefehler(neuLaden) {
  const grid = document.getElementById('servicesGrid');
  if (!grid) return;
  grid.innerHTML = fehlerHtml('Leistungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
  grid.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
}

/**
 * Fehler beim Löschen einer Leistung → verständlicher Satz. Rein, damit prüfbar.
 * Live geprüft 07.12.2026 (db-ustasi, nur lesend): 23503 kommt aus `bookings` und
 * `booking_leistungen` (NO ACTION/RESTRICT) — also „in Terminen verwendet“.
 * Derselbe Code kommt aber auch vom Mandanten-Wächter-Trigger
 * (`PHYSIO_SOURCE_OWNER_MISSING`); der ist kein Terminbezug.
 * @param {{ code?: string, message?: string } | null | undefined} error
 */
export function leistungLoeschFehlerText(error) {
  const code = String(error?.code || '');
  const msg = String(error?.message || '');
  if (code === '23503' && !msg.startsWith('PHYSIO_')) {
    return 'Leistung wird bereits in Terminen verwendet und kann deshalb nicht gelöscht werden.';
  }
  if (code === '40001' || code === 'PT409') return 'Leistung wird gerade bearbeitet. Bitte gleich erneut versuchen.';
  return 'Leistung konnte nicht gelöscht werden.';
}

/**
 * Löscht eine Leistung und meldet jeden Misserfolg.
 * Warum: RLS lässt nur Ersteller/in und Inhaber/in löschen — für alle anderen
 * trifft das Löschen still 0 Zeilen, ohne Fehler (live geprüft 07.12.2026).
 * Deshalb wird die gelöschte Zeile zurückgelesen (Muster wie
 * `loescheAbwesenheit` in abwesenheit-team.js). Zuordnungen in
 * `employee_services` löscht die DB selbst mit (ON DELETE CASCADE); vorab von
 * Hand gelöscht gingen sie verloren, wenn die Leistung danach nicht gelöscht
 * werden darf.
 * Erste Verwendung: dashboard.js — Liste (`onLoeschen`) und GKV-Formular.
 * @param {{ supabase: any, id: string, showToast: (meldung: string, art?: string) => void }} deps
 * @returns {Promise<boolean>}
 */
export async function loescheLeistung({ supabase, id, showToast }) {
  const { data, error } = await supabase.from('services').delete().eq('id', id).select('id');
  if (error) { console.error('[services] löschen', error); showToast(leistungLoeschFehlerText(error), 'error'); return false; }
  if (!data?.length) { showToast('Löschen nicht möglich — keine Berechtigung. Löschen dürfen Inhaber/in und wer die Leistung angelegt hat.', 'error'); return false; }
  return true;
}

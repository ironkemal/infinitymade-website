// Passwort ändern mit Abfrage des aktuellen Passworts (Befund C1, 06.12.2026).
// Vorher: nur „Neues Passwort“ -> supabase.auth.updateUser. Die Auth-Einstellung
// security_update_password_require_reauthentication ist live aus, d. h. wer eine offene Sitzung
// (unbeaufsichtigter Rechner, abgegriffenes Token) in der Hand hat, konnte das Passwort ohne
// Kenntnis des alten ändern und das Konto dauerhaft übernehmen. Jetzt wird das aktuelle Passwort
// vorher über einen eigenen, nicht gespeicherten Client geprüft (die laufende Sitzung bleibt
// unberührt, kein SIGNED_IN-Ereignis). Der Server-Schalter bleibt als eigene Empfehlung offen.
import { pruefePasswort } from './passwort-regel.js?v=20261006';

/**
 * @param {{ auth: any, pruefeAktuell: (pw: string) => Promise<{ error?: any }>, rolle?: string | null,
 *           aktuell: unknown, neu: unknown }} p
 * @returns {Promise<{ ok: true } | { ok: false, fehler: string }>}
 */
export async function passwortAendern({ auth, pruefeAktuell, rolle, aktuell, neu }) {
  if (typeof aktuell !== 'string' || aktuell === '') return { ok: false, fehler: 'Bitte geben Sie Ihr aktuelles Passwort ein.' };
  const regel = pruefePasswort(rolle, neu);
  if (regel) return { ok: false, fehler: regel };
  if (aktuell === neu) return { ok: false, fehler: 'Das neue Passwort muss sich vom aktuellen unterscheiden.' };
  let pruefung;
  try { pruefung = await pruefeAktuell(aktuell); } catch { pruefung = { error: { message: 'netz' } }; }
  if (pruefung?.error) {
    const status = pruefung.error.status;
    if (status === 429) return { ok: false, fehler: 'Zu viele Versuche. Bitte warten Sie einen Moment.' };
    if (status >= 500 || pruefung.error.message === 'netz') return { ok: false, fehler: 'Die Prüfung ist gerade nicht möglich. Bitte versuchen Sie es erneut.' };
    return { ok: false, fehler: 'Das aktuelle Passwort ist nicht korrekt.' };
  }
  const { error } = await auth.updateUser({ password: neu });
  if (error) return { ok: false, fehler: 'Das Passwort konnte nicht geändert werden. Bitte wählen Sie ein anderes.' };
  return { ok: true };
}

/**
 * Verdrahtet das Formular in den Einstellungen.
 * @param {{ supabase: any, erzeugePruefClient: () => any, getEmail: () => string, getRolle: () => string | null | undefined,
 *           showToast: (t: string, art?: string) => void }} k
 */
export function verdrahtePasswortAendern({ supabase, erzeugePruefClient, getEmail, getRolle, showToast }) {
  const btn = document.getElementById('pwChangeBtn');
  if (!btn) return;
  /** @type {any} */ let pruefClient = null;
  btn.addEventListener('click', async () => {
    const alt = /** @type {HTMLInputElement | null} */ (document.getElementById('setPwCurrent'));
    const neu = /** @type {HTMLInputElement | null} */ (document.getElementById('setPw'));
    btn.setAttribute('disabled', '');
    try {
      const r = await passwortAendern({
        auth: supabase.auth, rolle: getRolle(), aktuell: alt?.value, neu: neu?.value,
        pruefeAktuell: (pw) => { pruefClient ||= erzeugePruefClient(); return pruefClient.auth.signInWithPassword({ email: getEmail(), password: pw }); },
      });
      if (!r.ok) { showToast(r.fehler, 'error'); return; }
      if (alt) alt.value = ''; if (neu) neu.value = '';
      showToast('Passwort geändert.');
    } finally { btn.removeAttribute('disabled'); }
  });
}
